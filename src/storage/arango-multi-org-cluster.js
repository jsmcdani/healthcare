// src/storage/arango-multi-org-cluster.js
import { ArangoStore } from './arango.js';
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

/**
 * MultiOrgArangoStore - Cluster-aware multi-tenant storage
 *
 * TWO MODES:
 * - PER_ORG_COLLECTIONS (clusterMode=false): org_{orgId}_{type} - legacy
 * - SHARED_SHARDED (clusterMode=true): Shared collections sharded by orgId
 */
export class MultiOrgArangoStore extends ArangoStore {
  constructor(config) {
    super(config);
    this.logger = new Logger('MultiOrgArangoStore');
    this.orgCollections = new Map();

    // Cluster mode flag
    this.clusterMode = config.clusterMode || false;
    this.logger.info(`MultiOrgArangoStore mode: ${this.clusterMode ? 'SHARED_SHARDED' : 'PER_ORG_COLLECTIONS'}`);
  }

  async initialize() {
    await super.initialize();

    if (this.clusterMode) {
      await this.initializeSharedCollections();
    }
  }

  /**
   * Initialize shared collections with shard configuration
   */
  async initializeSharedCollections() {
    this.logger.info('Initializing shared collections for cluster mode...');

    const shardConfig = {
      numberOfShards: this.config.numberOfShards || 6,
      replicationFactor: this.config.replicationFactor || 2,
      writeConcern: this.config.writeConcern || 1
    };

    // Metadata collections
    await this.createShardedCollection('metadata_vertices', {
      ...shardConfig,
      shardKeys: ['orgId', '_key'],
      indexes: [
        { type: 'persistent', fields: ['orgId'] },
        { type: 'persistent', fields: ['type'] },
        { type: 'persistent', fields: ['orgId', 'type'] }
      ]
    });

    await this.createShardedCollection('metadata_edges', {
      ...shardConfig,
      type: 'edge',
      shardKeys: ['orgId', '_from'],
      indexes: [
        { type: 'persistent', fields: ['orgId'] },
        { type: 'persistent', fields: ['edgeType'] }
      ]
    });

    // Technical debt collections
    await this.createShardedCollection('technical_debt_items', {
      ...shardConfig,
      shardKeys: ['orgId', '_key'],
      indexes: [
        { type: 'persistent', fields: ['orgId'] },
        { type: 'persistent', fields: ['category'] },
        { type: 'persistent', fields: ['status'] }
      ]
    });

    await this.createShardedCollection('technical_debt_history', {
      ...shardConfig,
      shardKeys: ['orgId', 'snapshotDate']
    });

    await this.createShardedCollection('technical_debt_remediation', {
      ...shardConfig,
      shardKeys: ['orgId', '_key']
    });

    this.logger.info('✅ Shared collections initialized');
  }

  async createShardedCollection(name, options = {}) {
    try {
      const collection = this.db.collection(name);
      const exists = await collection.exists();

      if (!exists) {
        this.logger.info(`Creating sharded collection: ${name}`);

        const config = {
          numberOfShards: options.numberOfShards || 6,
          shardKeys: options.shardKeys || ['orgId', '_key'],
          replicationFactor: options.replicationFactor || 2,
          writeConcern: options.writeConcern || 1
        };

        if (options.type === 'edge') {
          await this.db.createEdgeCollection(name, config);
        } else {
          await this.db.createCollection(name, config);
        }

        this.logger.info(`Created: ${name}`, config);
      }

      // Create indexes
      if (options.indexes) {
        const collection = this.db.collection(name);
        for (const index of options.indexes) {
          try {
            await collection.ensureIndex(index);
          } catch (error) {
            if (!error.message.includes('duplicate')) {
              this.logger.warn(`Index creation warning for ${name}:`, error.message);
            }
          }
        }
      }

      this.collections.set(name, collection);
      return collection;

    } catch (error) {
      this.logger.error(`Failed to create sharded collection ${name}:`, error);
      throw error;
    }
  }

  /**
   * Map collection type to shared collection name
   */
  mapToSharedCollection(collectionType) {
    // Technical debt collections map to themselves
    if (collectionType === 'technical_debt_items') return 'technical_debt_items';
    if (collectionType === 'technical_debt_history') return 'technical_debt_history';
    if (collectionType === 'technical_debt_remediation') return 'technical_debt_remediation';

    // All metadata types go to metadata_vertices
    const metadataTypes = [
      'apex_classes', 'flows', 'validation_rules',
      'objects', 'fields', 'workflows', 'process_builders'
    ];

    if (metadataTypes.includes(collectionType)) {
      return 'metadata_vertices';
    }

    return 'metadata_vertices';
  }

  // ============================================================================
  // CRUD Operations - Routes to cluster or legacy mode
  // ============================================================================

  async saveOrgDocument(orgId, collectionType, document) {
    if (this.clusterMode) {
      return await this.saveOrgDocumentSharded(orgId, collectionType, document);
    } else {
      return await this.saveOrgDocumentLegacy(orgId, collectionType, document);
    }
  }

  async saveOrgDocumentSharded(orgId, collectionType, document) {
    const sharedCollection = this.mapToSharedCollection(collectionType);
    const collection = this.db.collection(sharedCollection);

    const doc = {
      ...document,
      orgId,
      type: collectionType,
      createdAt: document.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      const result = await collection.save(doc);
      return { ...doc, _id: result._id, _key: result._key, _rev: result._rev };
    } catch (error) {
      this.logger.error(`Failed to save to ${sharedCollection}:`, error);
      throw new AppError('Failed to save document', 500, 'ORG_SAVE_ERROR', {
        orgId, collectionType, sharedCollection, error: error.message
      });
    }
  }

  async saveOrgDocumentLegacy(orgId, collectionType, document) {
    const collection = await this.getOrgCollection(orgId, collectionType);

    const doc = {
      ...document,
      orgId,
      createdAt: document.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      const result = await collection.save(doc);
      return { ...doc, _id: result._id, _key: result._key, _rev: result._rev };
    } catch (error) {
      this.logger.error(`Failed to save to org collection:`, error);
      throw new AppError('Failed to save document', 500, 'ORG_SAVE_ERROR', {
        orgId, collectionType, error: error.message
      });
    }
  }

  async findOrgDocuments(orgId, collectionType, filter = {}, options = {}) {
    if (this.clusterMode) {
      return await this.findOrgDocumentsSharded(orgId, collectionType, filter, options);
    } else {
      return await this.findOrgDocumentsLegacy(orgId, collectionType, filter, options);
    }
  }

  async findOrgDocumentsSharded(orgId, collectionType, filter = {}, options = {}) {
    const sharedCollection = this.mapToSharedCollection(collectionType);

    const query = `
      FOR doc IN ${sharedCollection}
        FILTER doc.orgId == @orgId
        FILTER doc.type == @type
        LIMIT 1000
        RETURN doc
    `;

    try {
      const cursor = await this.db.query(query, { orgId, type: collectionType });
      return await cursor.all();
    } catch (error) {
      this.logger.error(`Failed to query ${sharedCollection}:`, error);
      throw error;
    }
  }

  async findOrgDocumentsLegacy(orgId, collectionType, filter = {}, options = {}) {
    const collection = await this.getOrgCollection(orgId, collectionType);
    const orgFilter = { ...filter, orgId };
    return await this.find(collection.name, orgFilter, options);
  }

  // ============================================================================
  // Legacy per-org collection support
  // ============================================================================

  async getOrgCollection(orgId, collectionType) {
    const collectionName = `org_${orgId}_${collectionType}`;
    const cacheKey = `${orgId}:${collectionType}`;

    if (this.orgCollections.has(cacheKey)) {
      return this.orgCollections.get(cacheKey);
    }

    try {
      const collection = await this.ensureCollection(collectionName);
      await this.createOrgCollectionIndexes(collection, collectionType);
      this.orgCollections.set(cacheKey, collection);
      return collection;

    } catch (error) {
      this.logger.error(`Failed to get org collection ${collectionName}:`, error);
      throw new AppError('Failed to access organization data', 500, 'ORG_COLLECTION_ERROR', {
        orgId, collectionType, error: error.message
      });
    }
  }

  async createOrgCollectionIndexes(collection, collectionType) {
    const baseIndexes = [
      { type: 'persistent', fields: ['userId'] },
      { type: 'persistent', fields: ['createdAt'] },
      { type: 'persistent', fields: ['updatedAt'] }
    ];

    for (const index of baseIndexes) {
      try {
        await collection.ensureIndex(index);
      } catch (error) {
        if (!error.message.includes('duplicate')) {
          this.logger.warn(`Failed to create index on ${collection.name}:`, error.message);
        }
      }
    }
  }

  async getOrgStats(orgId) {
    if (this.clusterMode) {
      return await this.getOrgStatsSharded(orgId);
    } else {
      return await this.getOrgStatsLegacy(orgId);
    }
  }

  async getOrgStatsSharded(orgId) {
    const stats = { orgId, collections: {}, totalDocuments: 0 };

    try {
      const sharedCollections = [
        'metadata_vertices',
        'metadata_edges',
        'technical_debt_items',
        'technical_debt_history',
        'technical_debt_remediation'
      ];

      for (const collectionName of sharedCollections) {
        const query = `
          FOR doc IN ${collectionName}
            FILTER doc.orgId == @orgId
            COLLECT WITH COUNT INTO count
            RETURN count
        `;

        const cursor = await this.db.query(query, { orgId });
        const results = await cursor.all();
        const count = results[0] || 0;

        stats.collections[collectionName] = { count };
        stats.totalDocuments += count;
      }

      return stats;

    } catch (error) {
      this.logger.error(`Failed to get org stats:`, error);
      throw error;
    }
  }

  async getOrgStatsLegacy(orgId) {
    const stats = { orgId, collections: {}, totalDocuments: 0 };

    try {
      const collections = await this.db.listCollections();
      const orgCollections = collections.filter(c => c.name.startsWith(`org_${orgId}_`));

      for (const col of orgCollections) {
        const collection = this.db.collection(col.name);
        const count = await collection.count();

        const collectionType = col.name.replace(`org_${orgId}_`, '');
        stats.collections[collectionType] = {count: count.count };
        stats.totalDocuments += count.count;
      }

      return stats;

    } catch (error) {
      this.logger.error(`Failed to get org stats:`, error);
      throw error;
    }
  }
}
