// src/storage/arango-multi-org.js
import { ArangoStore } from './arango.js';
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class MultiOrgArangoStore extends ArangoStore {
  constructor(config) {
    super(config);
    this.logger = new Logger('MultiOrgArangoStore');
    this.orgCollections = new Map();
  }
  
  // Get or create org-specific collection
  async getOrgCollection(orgId, collectionType) {
    const collectionName = `org_${orgId}_${collectionType}`;
    const cacheKey = `${orgId}:${collectionType}`;
    
    // Check cache
    if (this.orgCollections.has(cacheKey)) {
      return this.orgCollections.get(cacheKey);
    }
    
    try {
      // Ensure collection exists
      const collection = await this.ensureCollection(collectionName);
      
      // Create org-specific indexes
      await this.createOrgCollectionIndexes(collection, collectionType);
      
      // Cache collection reference
      this.orgCollections.set(cacheKey, collection);
      
      return collection;
      
    } catch (error) {
      this.logger.error(`Failed to get org collection ${collectionName}:`, error);
      throw new AppError('Failed to access organization data', 500, 'ORG_COLLECTION_ERROR', {
        orgId,
        collectionType,
        error: error.message
      });
    }
  }
  
  async createOrgCollectionIndexes(collection, collectionType) {
    // Base indexes for all org collections
    const baseIndexes = [
      { type: 'persistent', fields: ['userId'] },
      { type: 'persistent', fields: ['createdAt'] },
      { type: 'persistent', fields: ['updatedAt'] }
    ];
    
    // Type-specific indexes
    const typeIndexes = {
      sessions: [
        { type: 'persistent', fields: ['sessionId'], unique: true },
        { type: 'ttl', fields: ['expiresAt'], expireAfter: 0 }
      ],
      generated_code: [
        { type: 'persistent', fields: ['codeType'] },
        { type: 'fulltext', fields: ['description'] }
      ],
      analytics: [
        { type: 'persistent', fields: ['eventType'] },
        { type: 'persistent', fields: ['timestamp'] }
      ]
    };
    
    // Apply indexes
    const indexes = [...baseIndexes, ...(typeIndexes[collectionType] || [])];
    
    for (const index of indexes) {
      try {
        await collection.ensureIndex(index);
      } catch (error) {
        this.logger.warn(`Failed to create index on ${collection.name}:`, error.message);
      }
    }
  }
  
  // CRUD operations with org context
  async saveOrgDocument(orgId, collectionType, document) {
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
      this.logger.error(`Failed to save document to org ${orgId}:`, error);
      throw new AppError('Failed to save document', 500, 'ORG_SAVE_ERROR', {
        orgId,
        collectionType,
        error: error.message
      });
    }
  }
  
  async findOrgDocuments(orgId, collectionType, filter = {}, options = {}) {
    const collection = await this.getOrgCollection(orgId, collectionType);
    
    // Add orgId to filter
    const orgFilter = { ...filter, orgId };
    
    return await this.find(collection.name, orgFilter, options);
  }
  
  // Get org statistics
  async getOrgStats(orgId) {
    const stats = {
      orgId,
      collections: {},
      totalDocuments: 0,
      storageSize: 0
    };
    
    try {
      // Get all collections for this org
      const collections = await this.db.listCollections();
      const orgCollections = collections.filter(c => c.name.startsWith(`org_${orgId}_`));
      
      for (const col of orgCollections) {
        const collection = this.db.collection(col.name);
        const count = await collection.count();
        
        const collectionType = col.name.replace(`org_${orgId}_`, '');
        stats.collections[collectionType] = {
          count: count.count
        };
        
        stats.totalDocuments += count.count;
      }
      
      return stats;
      
    } catch (error) {
      this.logger.error(`Failed to get org stats for ${orgId}:`, error);
      throw error;
    }
  }
}