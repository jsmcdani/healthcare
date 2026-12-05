/**
 * Abstract base class for all metadata collectors.
 * Defines the contract that all collectors must implement.
 *
 * CRITICAL: All data stored to org_{orgId}_* collections (NOT metadata_*)
 *
 * Graph Edge Creation:
 * - After storing nodes, creates edges from fieldReferences
 * - Enables traversal for hypotheticals, blast radius, dependency analysis
 */
import { EdgeBuilder } from '../../utils/EdgeBuilder.js';

export class BaseCollector {
  constructor(orchestrator, logger, config = {}) {
    this.orchestrator = orchestrator;
    this.logger = logger;
    this.config = config;
    this.stats = { collected: 0, stored: 0, edges: 0, errors: [] };
    this.edgeBuilder = new EdgeBuilder(orchestrator, logger);
  }

  // MUST be implemented by subclasses
  get name() { throw new Error('Collector must define name'); }
  get metadataType() { throw new Error('Collector must define metadataType'); }

  /**
   * Returns the collection suffix (e.g., 'apex_classes', 'flows')
   * Will be prefixed with org_{orgId}_ automatically
   */
  get collectionName() { throw new Error('Collector must define collectionName'); }

  /**
   * Get the full collection name for an org
   */
  getOrgCollection(orgId) {
    return `org_${orgId}_${this.collectionName}`;
  }

  /**
   * Main entry point - executes the collector
   */
  async execute(orgId, snapshotId, options = {}) {
    this.logger.info(`[${this.name}] Starting collection for org ${orgId}`);
    this.stats = { collected: 0, stored: 0, edges: 0, errors: [] };

    try {
      // Step 1: Collect metadata from Salesforce
      const items = await this.collect(orgId, options);
      this.stats.collected = items.length;
      this.logger.info(`[${this.name}] Collected ${items.length} items`);

      if (items.length === 0) {
        return this.stats;
      }

      // Step 2: Transform items for storage
      const transformed = await this.transform(items, orgId, snapshotId);

      // Step 3: Store in Haven layer (org_{orgId}_* collection)
      const stored = await this.store(transformed, orgId, snapshotId);
      this.stats.stored = stored;
      this.logger.info(`[${this.name}] Stored ${stored} items to ${this.getOrgCollection(orgId)}`);

      // Step 4: Build graph edges from fieldReferences
      const edgeResult = await this.edgeBuilder.buildEdges(
        orgId,
        this.metadataType,
        transformed,
        snapshotId
      );
      this.stats.edges = edgeResult.created;

      return this.stats;
    } catch (error) {
      this.logger.error(`[${this.name}] Failed:`, error.message);
      this.stats.errors.push({ type: this.metadataType, error: error.message });
      throw error;
    }
  }

  /**
   * Collect metadata from Salesforce - MUST be implemented
   */
  async collect(orgId, options) {
    throw new Error('Collector must implement collect()');
  }

  /**
   * Transform items for storage - can be overridden
   */
  async transform(items, orgId, snapshotId) {
    return items;
  }

  /**
   * Store items to org_{orgId}_* collection
   */
  async store(items, orgId, snapshotId) {
    const db = this.orchestrator.arango.db;
    const collectionName = this.getOrgCollection(orgId);

    // Ensure collection exists
    let collection;
    try {
      collection = db.collection(collectionName);
      const exists = await collection.exists();
      if (!exists) {
        await db.createCollection(collectionName);
        this.logger.info(`[${this.name}] Created collection ${collectionName}`);
      }
    } catch (error) {
      this.logger.error(`[${this.name}] Failed to access/create collection:`, error.message);
      throw error;
    }

    let stored = 0;
    const batchSize = this.config.batchSize || 100;

    // Batch insert for performance
    for (let i = 0; i < items.length; i += batchSize) {
      const batch = items.slice(i, i + batchSize);
      const docs = batch.map(item => ({
        _key: this.generateKey(item, snapshotId),
        orgId,
        snapshotId,
        metadataType: this.metadataType,
        ...item,
        _ingestedAt: new Date().toISOString()
      }));

      try {
        // Use insert with overwriteMode to handle duplicates
        const result = await collection.import(docs, {
          onDuplicate: 'update',
          complete: true
        });
        stored += result.created + result.updated;
      } catch (error) {
        // Fall back to individual inserts on batch failure
        for (const doc of docs) {
          try {
            await collection.save(doc, { overwriteMode: 'update' });
            stored++;
          } catch (saveError) {
            if (saveError.errorNum !== 1210) { // Ignore unique constraint
              this.stats.errors.push({ item: doc._key, error: saveError.message });
            }
          }
        }
      }
    }

    return stored;
  }

  /**
   * Generate document key - can be overridden
   */
  generateKey(item, snapshotId) {
    const id = item.Id || item.id || item.fullName || item.name;
    return `${id}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  }
}
