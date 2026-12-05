/**
 * Base class for collectors using Salesforce Metadata API.
 * Handles the list() -> read() pattern with batching.
 *
 * Uses config settings for retry:
 * - maxRetries: number of retry attempts (default 3)
 * - retryDelayMs: base delay between retries (default 1000ms, exponential backoff)
 */
import { BaseCollector } from './BaseCollector.js';

export class MetadataAPICollector extends BaseCollector {
  get apiVersion() { return '60.0'; }
  get batchSize() { return 10; } // Salesforce limit for metadata.read()
  get maxRetries() { return this.config.maxRetries || 3; }
  get retryDelayMs() { return this.config.retryDelayMs || 1000; }

  /**
   * Collect via Metadata API list + read
   */
  async collect(orgId, options = {}) {
    const { connection } = await this.orchestrator.salesforceService.getIntegrationToken(orgId);

    // Step 1: List all items of this type
    const listResult = await connection.metadata.list(
      [{ type: this.metadataType }],
      this.apiVersion
    );
    const items = Array.isArray(listResult) ? listResult : (listResult ? [listResult] : []);

    this.logger.info(`[${this.name}] Found ${items.length} ${this.metadataType} items to fetch`);

    if (items.length === 0) return [];

    // Step 2: Read full metadata in batches
    const fullNames = items.map(i => i.fullName);
    return await this.batchRead(connection, fullNames);
  }

  /**
   * Retry helper with exponential backoff
   */
  async withRetry(operation, context) {
    let lastError;
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;
        const isRetryable = this.isRetryableError(error);

        if (!isRetryable || attempt === this.maxRetries) {
          throw error;
        }

        const delay = this.retryDelayMs * Math.pow(2, attempt - 1);
        this.logger.info(`[${this.name}] ${context} - Attempt ${attempt}/${this.maxRetries} failed, retrying in ${delay}ms...`);
        await this.sleep(delay);
      }
    }
    throw lastError;
  }

  /**
   * Check if error is retryable (network issues, rate limits, etc.)
   */
  isRetryableError(error) {
    const retryableCodes = ['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE'];
    const retryableMessages = ['socket hang up', 'UNKNOWN_EXCEPTION', 'REQUEST_LIMIT_EXCEEDED'];

    if (error.code && retryableCodes.includes(error.code)) return true;
    if (error.message) {
      return retryableMessages.some(msg => error.message.includes(msg));
    }
    return false;
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Batch read metadata (Salesforce limits to 10 per call)
   * With retry logic for transient errors
   */
  async batchRead(connection, fullNames) {
    const results = [];
    const totalBatches = Math.ceil(fullNames.length / this.batchSize);

    for (let i = 0; i < fullNames.length; i += this.batchSize) {
      const batchNum = Math.floor(i / this.batchSize) + 1;
      const batch = fullNames.slice(i, i + this.batchSize);

      try {
        const metadata = await this.withRetry(
          () => connection.metadata.read(this.metadataType, batch),
          `Batch ${batchNum}/${totalBatches}`
        );
        const items = Array.isArray(metadata) ? metadata : [metadata];
        results.push(...items.filter(item => item && item.fullName));
      } catch (error) {
        this.logger.warn(`[${this.name}] Batch ${batchNum}/${totalBatches} failed after ${this.maxRetries} attempts: ${error.message}`);
        this.stats.errors.push({ batch: batchNum, items: batch, error: error.message });
        // Continue to next batch - partial results are better than none
      }
    }

    this.logger.info(`[${this.name}] Completed ${results.length}/${fullNames.length} items (${this.stats.errors.length} batch errors)`);
    return results;
  }
}
