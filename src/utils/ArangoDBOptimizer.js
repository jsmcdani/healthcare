// src/utils/ArangoDBOptimizer.js
import { Database } from 'arangojs';
import { Logger } from './logger.js';

export class ArangoDBOptimizer {
  constructor(config) {
    this.config = config;
    this.logger = new Logger('ArangoDBOptimizer');
    this.db = new Database({
      url: config.url,
      databaseName: config.database,
      auth: {
        username: config.username,
        password: config.password
      }
    });

    // Connection pool optimization
    this.db.useBasicAuth(config.username, config.password);
    
    // Query cache for frequently used patterns
    this.queryCache = new Map();
    this.indexCache = new Map();
  }

  /**
   * Optimized org-partitioned query with caching
   */
  async queryOrgData(orgId, collection, query, params = {}) {
    const cacheKey = `${orgId}:${collection}:${JSON.stringify(query)}:${JSON.stringify(params)}`;
    
    // Check cache first
    if (this.queryCache.has(cacheKey)) {
      const cached = this.queryCache.get(cacheKey);
      if (Date.now() - cached.timestamp < 300000) { // 5 minutes
        return cached.data;
      }
    }

    try {
      // Add org partitioning to query
      const partitionedQuery = this.addOrgPartitioning(query, orgId);
      
      const cursor = await this.db.query(partitionedQuery, {
        ...params,
        orgId
      });
      
      const result = await cursor.all();
      
      // Cache result
      this.queryCache.set(cacheKey, {
        data: result,
        timestamp: Date.now()
      });
      
      return result;
      
    } catch (error) {
      this.logger.error(`ArangoDB query failed for org ${orgId}:`, error);
      throw error;
    }
  }

  /**
   * Optimized graph traversal with org isolation
   */
  async traverseOrgGraph(orgId, startVertex, direction = 'OUTBOUND', maxDepth = 3, filter = null) {
    const traversalQuery = `
      FOR vertex, edge, path IN 1..${maxDepth} ${direction} @startVertex
      GRAPH @graphName
      FILTER vertex.orgId == @orgId
      ${filter ? `FILTER ${filter}` : ''}
      RETURN { vertex, edge, path }
    `;

    return await this.queryOrgData(orgId, 'traversal', traversalQuery, {
      startVertex,
      graphName: `org_${orgId}_graph`,
      orgId
    });
  }

  /**
   * Batch operations with org partitioning
   */
  async batchOrgOperation(orgId, operations) {
    const transaction = this.db.beginTransaction();
    
    try {
      const results = [];
      
      for (const operation of operations) {
        const { type, collection, data } = operation;
        const orgCollection = this.getOrgCollection(orgId, collection);
        
        // Add orgId to all data
        const orgData = Array.isArray(data) 
          ? data.map(item => ({ ...item, orgId }))
          : { ...data, orgId };
        
        let result;
        switch (type) {
          case 'insert':
            result = await transaction.run(() => 
              this.db.collection(orgCollection).save(orgData)
            );
            break;
          case 'update':
            result = await transaction.run(() =>
              this.db.collection(orgCollection).update(data._key, orgData)
            );
            break;
          case 'remove':
            result = await transaction.run(() =>
              this.db.collection(orgCollection).remove(data._key)
            );
            break;
        }
        
        results.push(result);
      }
      
      await transaction.commit();
      return results;
      
    } catch (error) {
      await transaction.abort();
      this.logger.error(`Batch operation failed for org ${orgId}:`, error);
      throw error;
    }
  }

  /**
   * Ensure org-specific indexes exist
   */
  async ensureOrgIndexes(orgId, collection, indexes) {
    const orgCollection = this.getOrgCollection(orgId, collection);
    const cacheKey = `${orgId}:${collection}:indexes`;
    
    if (this.indexCache.has(cacheKey)) {
      return; // Already ensured
    }
    
    try {
      const coll = this.db.collection(orgCollection);
      
      // Ensure collection exists
      try {
        await coll.get();
      } catch (error) {
        await coll.create();
      }
      
      // Create indexes
      for (const index of indexes) {
        try {
          await coll.ensureIndex({
            type: index.type || 'hash',
            fields: index.fields,
            name: index.name,
            unique: index.unique || false,
            sparse: index.sparse || false
          });
        } catch (error) {
          if (!error.message.includes('duplicate')) {
            throw error;
          }
        }
      }
      
      this.indexCache.set(cacheKey, true);
      
    } catch (error) {
      this.logger.error(`Failed to ensure indexes for org ${orgId}:`, error);
      throw error;
    }
  }

  /**
   * Optimized aggregation with org partitioning
   */
  async aggregateOrgData(orgId, collection, pipeline) {
    // Add org filter to pipeline
    const orgPipeline = [
      { $match: { orgId } },
      ...pipeline
    ];
    
    const query = `
      FOR doc IN ${this.getOrgCollection(orgId, collection)}
      FILTER doc.orgId == @orgId
      ${this.pipelineToAQL(pipeline)}
      RETURN doc
    `;
    
    return await this.queryOrgData(orgId, collection, query, { orgId });
  }

  /**
   * Helper methods
   */
  getOrgCollection(orgId, collection) {
    return `org_${orgId}_${collection}`;
  }

  addOrgPartitioning(query, orgId) {
    // Add org filtering to queries that don't have it
    if (!query.includes('orgId')) {
      return query.replace(
        /FOR\s+(\w+)\s+IN\s+(\w+)/g,
        `FOR $1 IN $2 FILTER $1.orgId == @orgId`
      );
    }
    return query;
  }

  pipelineToAQL(pipeline) {
    // Convert MongoDB-style pipeline to AQL
    return pipeline.map(stage => {
      const [operation, params] = Object.entries(stage)[0];
      switch (operation) {
        case '$match':
          return Object.entries(params)
            .map(([field, value]) => `FILTER doc.${field} == ${JSON.stringify(value)}`)
            .join(' ');
        case '$group':
          return `COLLECT ${Object.entries(params._id || {})
            .map(([key, field]) => `${key} = doc.${field.replace('$', '')}`)
            .join(', ')}`;
        case '$sort':
          return `SORT ${Object.entries(params)
            .map(([field, direction]) => `doc.${field} ${direction === 1 ? 'ASC' : 'DESC'}`)
            .join(', ')}`;
        case '$limit':
          return `LIMIT ${params}`;
        default:
          return '';
      }
    }).filter(Boolean).join(' ');
  }

  /**
   * Clean up caches periodically
   */
  clearExpiredCache() {
    const now = Date.now();
    
    for (const [key, value] of this.queryCache.entries()) {
      if (now - value.timestamp > 300000) { // 5 minutes
        this.queryCache.delete(key);
      }
    }
  }

  /**
   * Get database statistics
   */
  async getStats() {
    try {
      const collections = await this.db.listCollections();
      const stats = {
        collections: collections.length,
        queryCache: this.queryCache.size,
        indexCache: this.indexCache.size
      };
      
      return stats;
    } catch (error) {
      this.logger.error('Failed to get ArangoDB stats:', error);
      return null;
    }
  }
}