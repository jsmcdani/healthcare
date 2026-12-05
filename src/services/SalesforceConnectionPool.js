/**
 * Salesforce Connection Pool
 * Manages parallel Metadata API calls with proper concurrency limits
 *
 * Design principles from your original spec:
 * - Cap concurrent long jobs at 3-6 to start (per org)
 * - Keep packages small (finish <20s when possible to dodge concurrent cap)
 * - Exponential backoff + jitter on rate limits
 * - Circuit breaker on consecutive errors
 */

import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';

export class SalesforceConnectionPool extends EventEmitter {
  constructor(config = {}) {
    super();

    this.config = {
      maxConcurrentPerOrg: config.maxConcurrentPerOrg || 6, // Safe default, can ramp to 8-12
      metadataChunkSize: config.metadataChunkSize || 10, // Salesforce metadata.read() limit
      maxRetries: config.maxRetries || 3,
      baseRetryDelay: config.baseRetryDelay || 1000, // 1s base
      maxRetryDelay: config.maxRetryDelay || 30000, // 30s ceiling
      circuitBreakerThreshold: config.circuitBreakerThreshold || 2, // Consecutive errors before halving concurrency
      circuitBreakerCooldown: config.circuitBreakerCooldown || 300000, // 5 minutes
      ...config
    };

    this.logger = new Logger('SalesforceConnectionPool');

    // Per-org state
    this.orgState = new Map(); // orgId -> { activeCalls, errorCount, lastError, circuitOpen }
  }

  /**
   * Initialize org state if not exists
   */
  initOrgState(orgId) {
    if (!this.orgState.has(orgId)) {
      this.orgState.set(orgId, {
        activeCalls: 0,
        errorCount: 0,
        lastError: null,
        circuitOpen: false,
        currentConcurrency: this.config.maxConcurrentPerOrg
      });
    }
    return this.orgState.get(orgId);
  }

  /**
   * Parallel metadata fetch with concurrency control
   * @param {Array} items - Items to fetch (e.g., action fullNames)
   * @param {string} metadataType - Salesforce metadata type (e.g., 'WorkflowFieldUpdate')
   * @param {Object} connection - JSForce connection
   * @param {string} orgId - Organization ID
   * @returns {Object} Map of fullName -> metadata
   */
  async parallelMetadataFetch(items, metadataType, connection, orgId) {
    const state = this.initOrgState(orgId);
    const results = {};

    if (items.length === 0) {
      return results;
    }

    // Check circuit breaker
    if (state.circuitOpen) {
      this.logger.warn(`Circuit breaker open for org ${orgId}, using reduced concurrency`);
    }

    // Split into chunks
    const chunks = [];
    for (let i = 0; i < items.length; i += this.config.metadataChunkSize) {
      chunks.push(items.slice(i, i + this.config.metadataChunkSize));
    }

    this.logger.info(`Fetching ${items.length} ${metadataType} in ${chunks.length} chunks with concurrency ${state.currentConcurrency}`);

    // Process chunks in parallel batches (respecting concurrency limit)
    const concurrency = state.currentConcurrency;
    for (let i = 0; i < chunks.length; i += concurrency) {
      const batch = chunks.slice(i, i + concurrency);

      const batchPromises = batch.map(async (chunk, batchIndex) => {
        const absoluteIndex = i + batchIndex;
        return this.fetchWithRetry(
          () => this.fetchChunk(chunk, metadataType, connection, orgId),
          orgId,
          `${metadataType} batch ${absoluteIndex + 1}/${chunks.length}`
        );
      });

      const batchResults = await Promise.allSettled(batchPromises);

      // Aggregate results
      batchResults.forEach((result, idx) => {
        if (result.status === 'fulfilled' && result.value) {
          Object.assign(results, result.value);
        } else if (result.status === 'rejected') {
          this.logger.error(`Batch ${i + idx + 1} failed:`, result.reason);
        }
      });
    }

    this.logger.info(`Successfully fetched ${Object.keys(results).length}/${items.length} ${metadataType} items`);
    return results;
  }

  /**
   * Fetch a single chunk with circuit breaker tracking
   */
  async fetchChunk(chunk, metadataType, connection, orgId) {
    const state = this.orgState.get(orgId);
    state.activeCalls++;

    try {
      const startTime = Date.now();
      const metadataResults = await connection.metadata.read(metadataType, chunk);
      const elapsed = Date.now() - startTime;

      // Reset error count on success
      state.errorCount = 0;

      // Log if call took >20s (counts toward Salesforce long-running limit)
      if (elapsed > 20000) {
        this.logger.warn(`${metadataType} fetch took ${elapsed}ms (>20s, counts toward long-running limit)`);
      }

      // Convert to map
      const results = {};
      const metadataArray = Array.isArray(metadataResults) ? metadataResults : [metadataResults];
      metadataArray.forEach(meta => {
        if (meta && meta.fullName) {
          results[meta.fullName] = meta;
        }
      });

      return results;

    } catch (error) {
      this.handleFetchError(error, orgId, metadataType);
      throw error;
    } finally {
      state.activeCalls--;
    }
  }

  /**
   * Handle fetch errors with circuit breaker logic
   */
  handleFetchError(error, orgId, metadataType) {
    const state = this.orgState.get(orgId);
    state.errorCount++;
    state.lastError = new Date();

    const errorMessage = error.message || '';
    const isRateLimit = errorMessage.includes('REQUEST_LIMIT_EXCEEDED') ||
                       errorMessage.includes('429') ||
                       errorMessage.includes('503');

    if (isRateLimit) {
      this.logger.warn(`Rate limit hit for org ${orgId} on ${metadataType}`);
    }

    // Circuit breaker: if consecutive errors hit threshold, reduce concurrency
    if (state.errorCount >= this.config.circuitBreakerThreshold) {
      const oldConcurrency = state.currentConcurrency;
      state.currentConcurrency = Math.max(1, Math.floor(state.currentConcurrency / 2));
      state.circuitOpen = true;

      this.logger.warn(`Circuit breaker triggered for org ${orgId}: reducing concurrency ${oldConcurrency} → ${state.currentConcurrency}`);

      // Reset after cooldown
      setTimeout(() => {
        state.circuitOpen = false;
        state.errorCount = 0;
        state.currentConcurrency = this.config.maxConcurrentPerOrg;
        this.logger.info(`Circuit breaker reset for org ${orgId}: concurrency restored to ${state.currentConcurrency}`);
      }, this.config.circuitBreakerCooldown);
    }
  }

  /**
   * Retry wrapper with exponential backoff + jitter
   */
  async fetchWithRetry(fetchFn, orgId, label) {
    let lastError;

    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      try {
        return await fetchFn();
      } catch (error) {
        lastError = error;

        if (attempt < this.config.maxRetries) {
          // Exponential backoff with full jitter
          const baseDelay = Math.min(
            this.config.baseRetryDelay * Math.pow(1.5, attempt),
            this.config.maxRetryDelay
          );
          const jitter = Math.random() * baseDelay;
          const delay = Math.floor(baseDelay + jitter);

          this.logger.warn(`${label} failed (attempt ${attempt + 1}/${this.config.maxRetries + 1}), retrying in ${delay}ms:`, error.message);
          await this.sleep(delay);
        }
      }
    }

    this.logger.error(`${label} failed after ${this.config.maxRetries + 1} attempts:`, lastError);
    throw lastError;
  }

  /**
   * Sleep utility
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Get pool statistics for monitoring
   */
  getStats() {
    const stats = {};
    this.orgState.forEach((state, orgId) => {
      stats[orgId] = {
        activeCalls: state.activeCalls,
        errorCount: state.errorCount,
        circuitOpen: state.circuitOpen,
        currentConcurrency: state.currentConcurrency,
        lastError: state.lastError
      };
    });
    return stats;
  }
}
