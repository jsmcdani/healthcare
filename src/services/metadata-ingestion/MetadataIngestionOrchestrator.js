/**
 * MetadataIngestionOrchestrator - Coordinates modular metadata collection
 *
 * Features:
 * - Config-driven collector enable/disable
 * - Parallel execution of same-priority collectors
 * - Pass-based organization
 * - Runtime enable/disable
 * - CHECKPOINT/RESUME: Tracks progress in ArangoDB, resumes from where it left off
 * - RETRY: Uses maxRetries and retryDelayMs from config (passed to collectors)
 */
import { CollectorRegistry } from './utils/CollectorRegistry.js';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ingestionConfig = require('./config/ingestion-config.json');

const PROGRESS_COLLECTION = 'ingestion_progress';

export class MetadataIngestionOrchestrator {
  constructor(orchestrator, logger) {
    this.orchestrator = orchestrator;
    this.logger = logger || console;
    this.registry = new CollectorRegistry();
    this.config = JSON.parse(JSON.stringify(ingestionConfig)); // Deep clone
    this.initialized = false;
    this.metrics = {
      totalRuns: 0,
      successfulRuns: 0,
      failedRuns: 0,
      lastRunTime: null,
      collectorStats: {}
    };
  }

  async initialize() {
    if (this.initialized) return;

    this.logger.info('[MetadataIngestionOrchestrator] Initializing...');
    await this.registry.loadCollectors(this.orchestrator, this.logger);
    await this.ensureProgressCollection();
    this.initialized = true;
    this.logger.info('[MetadataIngestionOrchestrator] Ready');
  }

  /**
   * Ensure progress tracking collection exists
   */
  async ensureProgressCollection() {
    const db = this.orchestrator.arango?.db;
    if (!db) return;

    try {
      const collection = db.collection(PROGRESS_COLLECTION);
      const exists = await collection.exists();
      if (!exists) {
        await db.createCollection(PROGRESS_COLLECTION);
        this.logger.info(`[MetadataIngestionOrchestrator] Created ${PROGRESS_COLLECTION} collection`);
      }
    } catch (error) {
      this.logger.warn(`[MetadataIngestionOrchestrator] Could not create progress collection:`, error.message);
    }
  }

  /**
   * Save checkpoint after collector completes
   */
  async saveCheckpoint(orgId, snapshotId, passName, collectorName, stats) {
    const db = this.orchestrator.arango?.db;
    if (!db) return;

    try {
      const collection = db.collection(PROGRESS_COLLECTION);
      const key = `${orgId}_${snapshotId}`.replace(/[^a-zA-Z0-9_-]/g, '_');

      let progress;
      try {
        progress = await collection.document(key);
      } catch (e) {
        progress = {
          _key: key,
          orgId,
          snapshotId,
          startedAt: new Date().toISOString(),
          completed: {},
          status: 'in_progress'
        };
      }

      if (!progress.completed[passName]) {
        progress.completed[passName] = {};
      }
      progress.completed[passName][collectorName] = {
        completedAt: new Date().toISOString(),
        collected: stats.collected || 0,
        stored: stats.stored || 0,
        errors: stats.errors?.length || 0
      };
      progress.lastUpdated = new Date().toISOString();

      await collection.save(progress, { overwriteMode: 'update' });
      this.logger.debug(`[Checkpoint] Saved ${passName}/${collectorName}`);
    } catch (error) {
      this.logger.warn(`[Checkpoint] Save failed:`, error.message);
    }
  }

  /**
   * Load existing progress for resume
   */
  async loadProgress(orgId, snapshotId) {
    const db = this.orchestrator.arango?.db;
    if (!db) return null;

    try {
      const collection = db.collection(PROGRESS_COLLECTION);
      const key = `${orgId}_${snapshotId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      return await collection.document(key);
    } catch (e) {
      return null;
    }
  }

  /**
   * Check if collector already completed in this run
   */
  isCompleted(progress, passName, collectorName) {
    return progress?.completed?.[passName]?.[collectorName] != null;
  }

  /**
   * Mark ingestion complete
   */
  async markComplete(orgId, snapshotId, results) {
    const db = this.orchestrator.arango?.db;
    if (!db) return;

    try {
      const collection = db.collection(PROGRESS_COLLECTION);
      const key = `${orgId}_${snapshotId}`.replace(/[^a-zA-Z0-9_-]/g, '_');

      let progress;
      try {
        progress = await collection.document(key);
      } catch (e) {
        progress = { _key: key, orgId, snapshotId };
      }

      progress.status = 'completed';
      progress.completedAt = new Date().toISOString();
      progress.summary = {
        totalCollectors: Object.keys(results.passes || {}).reduce((sum, p) =>
          sum + Object.keys(results.passes[p] || {}).length, 0),
        duration: results.totalDuration
      };

      await collection.save(progress, { overwriteMode: 'update' });
      this.logger.info(`[Checkpoint] Marked complete: ${orgId}/${snapshotId}`);
    } catch (error) {
      this.logger.warn(`[Checkpoint] Mark complete failed:`, error.message);
    }
  }

  /**
   * Run a single pass with parallel execution of same-priority collectors
   * With checkpoint support - skips already-completed collectors on resume
   */
  async runPass(passName, orgId, snapshotId, options = {}) {
    const passConfig = this.config.passes[passName];
    const progress = options.progress;

    if (!passConfig || !passConfig.enabled) {
      this.logger.info(`[${passName}] Disabled, skipping`);
      return { skipped: true };
    }

    const enabledCollectors = passConfig.collectors
      .filter(c => c.enabled)
      .sort((a, b) => a.priority - b.priority);

    this.logger.info(`[${passName}] Running ${enabledCollectors.length} collectors`);

    // Group by priority for parallel execution
    const priorityGroups = new Map();
    for (const c of enabledCollectors) {
      if (!priorityGroups.has(c.priority)) {
        priorityGroups.set(c.priority, []);
      }
      priorityGroups.get(c.priority).push(c);
    }

    const results = {};
    const priorities = Array.from(priorityGroups.keys()).sort((a, b) => a - b);

    for (const priority of priorities) {
      const group = priorityGroups.get(priority);
      this.logger.info(`[${passName}] Priority ${priority}: ${group.map(c => c.name).join(', ')}`);

      // Run collectors at same priority in parallel
      const promises = group.map(async (collectorConfig) => {
        const collectorName = collectorConfig.name;

        // CHECKPOINT: Skip if already completed in this run
        if (this.isCompleted(progress, passName, collectorName)) {
          const prev = progress.completed[passName][collectorName];
          this.logger.info(`[${collectorName}] Already completed (collected: ${prev.collected}, stored: ${prev.stored}) - skipping`);
          return { name: collectorName, skipped: true, ...prev };
        }

        const collector = this.registry.get(collectorName);
        if (!collector) {
          this.logger.warn(`Collector ${collectorName} not found`);
          return { name: collectorName, error: 'not found' };
        }

        try {
          const stats = await collector.execute(orgId, snapshotId, options);

          // CHECKPOINT: Save progress after successful completion
          await this.saveCheckpoint(orgId, snapshotId, passName, collectorName, stats);

          return { name: collectorName, ...stats };
        } catch (error) {
          this.logger.error(`[${collectorName}] Failed:`, error.message);
          if (options.failFast) throw error;
          return { name: collectorName, error: error.message };
        }
      });

      const groupResults = await Promise.allSettled(promises);

      for (const result of groupResults) {
        if (result.status === 'fulfilled') {
          results[result.value.name] = result.value;
        } else {
          // This shouldn't happen since we catch in the promise
          results[result.reason?.name || 'unknown'] = { error: result.reason?.message };
        }
      }
    }

    return results;
  }

  /**
   * Run full ingestion (all enabled passes)
   * With resume support - uses snapshotId to continue from where it left off
   *
   * Options:
   * - resume: true to resume from existing snapshotId (or auto-detect if autoResume=true in config)
   * - snapshotId: specific snapshot to resume (if resume=true)
   * - fresh: true to force a fresh start (ignores autoResume)
   */
  async runFullIngestion(orgId, options = {}) {
    await this.initialize();

    // Determine snapshotId - use existing for resume, or create new
    let snapshotId = options.snapshotId;
    let progress = null;
    let isResume = false;

    // Auto-resume: if enabled in config and not explicitly set to fresh
    const autoResume = this.config.defaults?.autoResume && !options.fresh;

    if (options.resume && snapshotId) {
      // Explicit resume with specific snapshotId
      progress = await this.loadProgress(orgId, snapshotId);
      if (progress) {
        isResume = true;
        const completedCount = Object.values(progress.completed || {})
          .reduce((sum, pass) => sum + Object.keys(pass).length, 0);
        this.logger.info(`[MetadataIngestionOrchestrator] RESUMING from snapshot ${snapshotId} (${completedCount} collectors already done)`);
      } else {
        this.logger.warn(`[MetadataIngestionOrchestrator] No progress found for ${snapshotId}, starting fresh`);
      }
    } else if (autoResume && !snapshotId) {
      // Auto-resume: find latest incomplete ingestion for this org
      const latestIncomplete = await this.getLatestIncomplete(orgId);
      if (latestIncomplete) {
        snapshotId = latestIncomplete.snapshotId;
        progress = latestIncomplete;
        isResume = true;
        const completedCount = Object.values(progress.completed || {})
          .reduce((sum, pass) => sum + Object.keys(pass).length, 0);
        this.logger.info(`[MetadataIngestionOrchestrator] AUTO-RESUMING from ${snapshotId} (${completedCount} collectors already done)`);
      }
    }

    if (!snapshotId) {
      snapshotId = `snapshot_${Date.now()}`;
    }

    this.logger.info(`[MetadataIngestionOrchestrator] ${isResume ? 'Resuming' : 'Starting'} ingestion for org ${orgId}`);
    this.logger.info(`[MetadataIngestionOrchestrator] Snapshot ID: ${snapshotId}`);

    this.metrics.totalRuns++;
    const results = {
      success: true,
      snapshotId,
      orgId,
      resumed: isResume,
      startTime: new Date().toISOString(),
      passes: {}
    };

    try {
      for (const passName of ['pass1', 'pass2', 'pass3', 'pass4']) {
        const startTime = Date.now();
        // Pass progress to runPass so it can skip completed collectors
        results.passes[passName] = await this.runPass(passName, orgId, snapshotId, { ...options, progress });
        results.passes[passName].duration = Date.now() - startTime;
      }

      results.endTime = new Date().toISOString();
      results.totalDuration = new Date(results.endTime) - new Date(results.startTime);

      this.metrics.successfulRuns++;
      this.metrics.lastRunTime = results.endTime;

      // CHECKPOINT: Mark as complete
      await this.markComplete(orgId, snapshotId, results);

      this.logger.info(`[MetadataIngestionOrchestrator] Complete in ${results.totalDuration}ms`);

      // Refresh cross-org cache for this org's customer (incremental update)
      await this.refreshCrossOrgCache(orgId);
    } catch (error) {
      results.success = false;
      results.error = error.message;
      this.metrics.failedRuns++;
      throw error;
    }

    return results;
  }

  /**
   * Get latest incomplete ingestion for resume
   * Returns the most recent in-progress snapshot for an org
   */
  async getLatestIncomplete(orgId) {
    const db = this.orchestrator.arango?.db;
    if (!db) return null;

    try {
      const query = `
        FOR doc IN ${PROGRESS_COLLECTION}
          FILTER doc.orgId == @orgId AND doc.status == 'in_progress'
          SORT doc.startedAt DESC
          LIMIT 1
          RETURN doc
      `;
      const cursor = await db.query(query, { orgId });
      const results = await cursor.all();
      return results[0] || null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Run a single collector by name
   */
  async runCollector(collectorName, orgId, options = {}) {
    await this.initialize();

    const collector = this.registry.get(collectorName);
    if (!collector) {
      throw new Error(`Collector ${collectorName} not found`);
    }

    const snapshotId = options.snapshotId || `snapshot_${orgId}_${Date.now()}`;

    this.logger.info(`[MetadataIngestionOrchestrator] Running ${collectorName} for org ${orgId}`);

    const stats = await collector.execute(orgId, snapshotId, options);

    return {
      collector: collectorName,
      snapshotId,
      orgId,
      ...stats
    };
  }

  /**
   * Enable a collector at runtime (searches all passes)
   */
  enableCollector(collectorName) {
    let found = false;
    for (const passName of Object.keys(this.config.passes)) {
      const pass = this.config.passes[passName];
      const collector = pass?.collectors?.find(c => c.name === collectorName);
      if (collector) {
        collector.enabled = true;
        found = true;
        this.logger.info(`Enabled ${collectorName} in ${passName}`);
      }
    }
    if (!found) {
      this.logger.warn(`Collector ${collectorName} not found in any pass`);
    }
  }

  /**
   * Disable a collector at runtime (searches all passes)
   */
  disableCollector(collectorName) {
    let found = false;
    for (const passName of Object.keys(this.config.passes)) {
      const pass = this.config.passes[passName];
      const collector = pass?.collectors?.find(c => c.name === collectorName);
      if (collector) {
        collector.enabled = false;
        found = true;
        this.logger.info(`Disabled ${collectorName} in ${passName}`);
      }
    }
    if (!found) {
      this.logger.warn(`Collector ${collectorName} not found in any pass`);
    }
  }

  /**
   * List all registered collectors
   */
  listCollectors() {
    return this.registry.list();
  }

  /**
   * Get collector status (enabled/disabled for each)
   */
  getCollectorStatus() {
    const status = {};
    for (const passName of Object.keys(this.config.passes)) {
      const pass = this.config.passes[passName];
      for (const collector of pass?.collectors || []) {
        status[collector.name] = {
          enabled: collector.enabled,
          pass: passName,
          priority: collector.priority
        };
      }
    }
    return status;
  }

  /**
   * Get current configuration
   */
  getConfig() {
    return {
      ...this.config,
      registeredCollectors: this.registry.list()
    };
  }

  /**
   * Get ingestion metrics
   */
  getMetrics() {
    return {
      ...this.metrics,
      registeredCollectorCount: this.registry.list().length,
      initialized: this.initialized
    };
  }

  /**
   * Refresh cross-org cache after ingestion completes
   * Incrementally updates the cache for the org's customer
   */
  async refreshCrossOrgCache(orgId) {
    try {
      // Get customer ID for this org
      const orgRegistry = this.orchestrator.orgRegistry;
      if (!orgRegistry) {
        this.logger.debug('[MetadataIngestionOrchestrator] No org registry, skipping cross-org cache refresh');
        return;
      }

      const orgInfo = await orgRegistry.getOrgInfo(orgId);
      const customerId = orgInfo?.customerId;

      if (!customerId) {
        this.logger.debug(`[MetadataIngestionOrchestrator] No customer ID for org ${orgId}, skipping cross-org cache refresh`);
        return;
      }

      // Initialize cache services
      const { CrossOrgIndexCache } = await import('../../services/CrossOrgIndexCache.js');
      const crossOrgCache = new CrossOrgIndexCache(this.orchestrator);
      await crossOrgCache.initialize();

      // Incrementally refresh key indexes for this customer
      this.logger.info(`[MetadataIngestionOrchestrator] Refreshing cross-org cache for customer ${customerId}`);

      // Refresh object index (includes this org's updated objects)
      await crossOrgCache.populateObjectIndex(customerId);

      // Refresh automation index
      await crossOrgCache.populateAutomationIndex(customerId);

      // Refresh patterns (detects new cross-org patterns)
      await crossOrgCache.populatePatterns(customerId);

      this.logger.info(`[MetadataIngestionOrchestrator] Cross-org cache refreshed for customer ${customerId}`);
    } catch (error) {
      // Don't fail ingestion if cache refresh fails
      this.logger.warn(`[MetadataIngestionOrchestrator] Cross-org cache refresh failed: ${error.message}`);
    }
  }
}
