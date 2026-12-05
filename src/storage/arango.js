// src/storage/arango.js
import { Database } from 'arangojs';
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class ArangoStore {
  constructor(config) {
    this.config = config;
    this.logger = new Logger('ArangoStore');
    this.db = null;
    this.collections = new Map();
    this.baseCollections = Array.isArray(config?.baseCollections)
      ? config.baseCollections
      : [
          'sessions',
          'analytics',
          'generated_code',
          'salesforce_metadata',
          'request_logs',
          'error_logs'
        ];
  }
  
  async initialize() {
    try {
      this.logger.info('Initializing ArangoDB connection...');
      
      // Create database instance
      this.db = new Database({
        url: this.config.url,
        auth: {
          username: this.config.username,
          password: this.config.password
        },
        databaseName: '_system' // Connect to system first
      });
      
      // Check if database exists, create if not
      const databases = await this.db.listDatabases();
      if (!databases.includes(this.config.database)) {
        this.logger.info(`Creating database: ${this.config.database}`);
        await this.db.createDatabase(this.config.database);
      }
      
      // Switch to application database
      this.db = this.db.database(this.config.database);
      
      // Initialize base collections
      await this.initializeCollections();
      
      this.logger.info('ArangoDB initialized successfully');
      
    } catch (error) {
      this.logger.error('Failed to initialize ArangoDB:', error);
      throw new AppError('Database initialization failed', 500, 'DB_INIT_ERROR', {
        error: error.message
      });
    }
  }
  
  async initializeCollections() {
    if (!Array.isArray(this.baseCollections) || this.baseCollections.length === 0) {
      return;
    }

    for (const collectionName of this.baseCollections) {
      await this.ensureCollection(collectionName);
    }
  }
  
  async ensureCollection(name, type = 'document') {
    try {
      const collection = this.db.collection(name);
      const exists = await collection.exists();
      
      if (!exists) {
        this.logger.info(`Creating collection: ${name}`);
        
        if (type === 'edge') {
          await this.db.createEdgeCollection(name);
        } else {
          await this.db.createCollection(name);
        }
        
        // Create indexes
        await this.createCollectionIndexes(name);
      }
      
      this.collections.set(name, collection);
      return collection;
      
    } catch (error) {
      this.logger.error(`Failed to ensure collection ${name}:`, error);
      throw error;
    }
  }
  
  async createCollectionIndexes(collectionName) {
    const collection = this.db.collection(collectionName);
    
    // Common indexes for all collections
    const commonIndexes = [
      { type: 'persistent', fields: ['createdAt'] },
      { type: 'persistent', fields: ['updatedAt'] }
    ];
    
    // Collection-specific indexes
    const specificIndexes = {
      sessions: [
        { type: 'persistent', fields: ['userId'] },
        { type: 'persistent', fields: ['orgId'] },
        { type: 'persistent', fields: ['sessionId'], unique: true },
        { type: 'ttl', fields: ['expiresAt'], expireAfter: 0 }
      ],
      analytics: [
        { type: 'persistent', fields: ['userId'] },
        { type: 'persistent', fields: ['orgId'] },
        { type: 'persistent', fields: ['eventType'] },
        { type: 'persistent', fields: ['timestamp'] }
      ],
      generated_code: [
        { type: 'persistent', fields: ['userId'] },
        { type: 'persistent', fields: ['orgId'] },
        { type: 'persistent', fields: ['codeType'] },
        { type: 'fulltext', fields: ['description'] }
      ]
    };
    
    // Apply indexes
    const indexes = [...commonIndexes, ...(specificIndexes[collectionName] || [])];
    
    for (const index of indexes) {
      try {
        await collection.ensureIndex(index);
        this.logger.debug(`Created index on ${collectionName}:`, index);
      } catch (error) {
        this.logger.warn(`Failed to create index on ${collectionName}:`, error.message);
      }
    }
  }
  
  // Basic CRUD operations
  async save(collectionName, document) {
    try {
      const collection = await this.ensureCollection(collectionName);
      
      const doc = {
        ...document,
        createdAt: document.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      
      const result = await collection.save(doc);
      return { ...doc, _id: result._id, _key: result._key, _rev: result._rev };
      
    } catch (error) {
      this.logger.error(`Failed to save document to ${collectionName}:`, error);
      throw new AppError('Failed to save document', 500, 'DB_SAVE_ERROR', {
        collection: collectionName,
        error: error.message
      });
    }
  }
  
  async findById(collectionName, id) {
    try {
      const collection = await this.ensureCollection(collectionName);
      return await collection.document(id);
    } catch (error) {
      if (error.isArangoError && error.errorNum === 1202) {
        return null; // Document not found
      }
      throw error;
    }
  }
  
  async find(collectionName, filter = {}, options = {}) {
    try {
      const collection = await this.ensureCollection(collectionName);
      
      const {
        limit = 100,
        offset = 0,
        sort = { createdAt: -1 }
      } = options;
      
      // Build AQL query
      const filterConditions = Object.entries(filter)
        .map(([key, value]) => `doc.${key} == @${key}`)
        .join(' AND ');
      
      const sortClause = Object.entries(sort)
        .map(([key, dir]) => `doc.${key} ${dir > 0 ? 'ASC' : 'DESC'}`)
        .join(', ');
      
      const query = `
        FOR doc IN ${collectionName}
        ${filterConditions ? `FILTER ${filterConditions}` : ''}
        ${sortClause ? `SORT ${sortClause}` : ''}
        LIMIT @offset, @limit
        RETURN doc
      `;
      
      const bindVars = {
        ...filter,
        offset,
        limit
      };
      
      const cursor = await this.db.query(query, bindVars);
      return await cursor.all();
      
    } catch (error) {
      this.logger.error(`Failed to query ${collectionName}:`, error);
      throw new AppError('Query failed', 500, 'DB_QUERY_ERROR', {
        collection: collectionName,
        error: error.message
      });
    }
  }
  
  // Raw AQL query execution
  async query(aql, bindVars = {}) {
    try {
      const cursor = await this.db.query(aql, bindVars);
      return await cursor.all();
    } catch (error) {
      this.logger.error('Raw AQL query failed:', { aql: aql.substring(0, 200), error: error.message });
      throw new AppError('AQL query failed', 500, 'DB_QUERY_ERROR', {
        error: error.message
      });
    }
  }

  // Health check
  async ping() {
    try {
      await this.db.query('RETURN 1');
      return true;
    } catch (error) {
      this.logger.error('Database ping failed:', error);
      return false;
    }
  }
  
  // Cleanup
  async disconnect() {
    try {
      if (this.db) {
        await this.db.close();
        this.logger.info('ArangoDB connection closed');
      }
    } catch (error) {
      this.logger.error('Error closing database connection:', error);
    }
  }
}
