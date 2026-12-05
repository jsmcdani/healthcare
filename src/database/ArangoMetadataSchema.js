// src/database/ArangoMetadataSchema.js - ArangoDB Schema Definition
import { Database } from 'arangojs';
import { Logger } from '../utils/logger.js';

export class ArangoMetadataSchema {
  constructor(config = {}) {
    this.logger = new Logger('ArangoMetadataSchema');
    this.config = config;
    
    // Database connection
    this.db = new Database({
      url: config.url || 'http://localhost:8529',
      databaseName: config.database || 'servient_platform',
      auth: {
        username: config.username || 'root',
        password: config.password
      }
    });
    
    // Collection definitions
    this.globalCollections = {
      customers: 'document',
      organizations: 'document', 
      ingestion_jobs: 'document',
      system_config: 'document',
      api_usage_tracking: 'document'
    };
    
    this.customerCollectionTemplates = {
      metadata: 'document',      // customer_{id}_metadata
      analytics: 'document',     // customer_{id}_analytics  
      changes: 'document',       // customer_{id}_changes
      workflows: 'document'      // customer_{id}_workflows
    };
    
    this.graphCollections = {
      metadata_dependencies: 'edge',
      org_relationships: 'edge',
      customer_org_hierarchy: 'edge'
    };
  }

  /**
   * Initialize database schema
   */
  async initializeSchema() {
    try {
      this.logger.info('Initializing ArangoDB metadata schema');

      // Ensure database exists
      await this.ensureDatabase();

      // Create global collections
      await this.createGlobalCollections();

      // Create graph collections
      await this.createGraphCollections();

      // Create indexes for performance
      await this.createIndexes();

      // Setup database functions
      await this.setupDatabaseFunctions();

      this.logger.info('ArangoDB schema initialized successfully');

      return {
        success: true,
        collections: await this.getCollectionInfo(),
        indexes: await this.getIndexInfo()
      };

    } catch (error) {
      this.logger.error('Failed to initialize ArangoDB schema:', error);
      throw error;
    }
  }

  /**
   * Create customer-specific collections
   */
  async createCustomerCollections(customerId) {
    try {
      this.logger.info(`Creating collections for customer: ${customerId}`);

      const createdCollections = [];

      for (const [templateName, collectionType] of Object.entries(this.customerCollectionTemplates)) {
        const collectionName = `customer_${customerId}_${templateName}`;
        
        try {
          const collection = this.db.collection(collectionName);
          
          if (!(await collection.exists())) {
            await collection.create();
            createdCollections.push(collectionName);
            
            // Create customer-specific indexes
            await this.createCustomerCollectionIndexes(collectionName, templateName);
          }
          
        } catch (error) {
          this.logger.error(`Failed to create collection ${collectionName}:`, error);
        }
      }

      this.logger.info(`Created ${createdCollections.length} collections for customer ${customerId}`);
      return createdCollections;

    } catch (error) {
      this.logger.error(`Failed to create customer collections for ${customerId}:`, error);
      throw error;
    }
  }

  /**
   * Global collection schemas
   */
  async createGlobalCollections() {
    const collections = [
      {
        name: 'customers',
        schema: this.getCustomerSchema(),
        indexes: [
          { fields: ['tier'], type: 'hash' },
          { fields: ['created_at'], type: 'skiplist' },
          { fields: ['org_count'], type: 'skiplist' }
        ]
      },
      {
        name: 'organizations',
        schema: this.getOrganizationSchema(),
        indexes: [
          { fields: ['customer_id'], type: 'hash' },
          { fields: ['salesforce_org_id'], type: 'hash', unique: true },
          { fields: ['org_type'], type: 'hash' },
          { fields: ['intent_mode'], type: 'hash' },
          { fields: ['customer_id', 'intent_mode'], type: 'hash' },
          { fields: ['last_ingested'], type: 'skiplist' }
        ]
      },
      {
        name: 'ingestion_jobs',
        schema: this.getIngestionJobSchema(),
        indexes: [
          { fields: ['customer_id'], type: 'hash' },
          { fields: ['status'], type: 'hash' },
          { fields: ['created_at'], type: 'skiplist' },
          { fields: ['org_ids[*]'], type: 'hash' }
        ]
      },
      {
        name: 'system_config',
        schema: this.getSystemConfigSchema(),
        indexes: [
          { fields: ['config_type'], type: 'hash' },
          { fields: ['updated_at'], type: 'skiplist' }
        ]
      },
      {
        name: 'api_usage_tracking',
        schema: this.getApiUsageSchema(),
        indexes: [
          { fields: ['org_id'], type: 'hash' },
          { fields: ['customer_id'], type: 'hash' },
          { fields: ['timestamp'], type: 'skiplist' },
          { fields: ['usage_date'], type: 'hash' }
        ]
      }
    ];

    for (const collectionDef of collections) {
      await this.createCollection(collectionDef);
    }
  }

  /**
   * Document schemas
   */
  getCustomerSchema() {
    return {
      type: 'object',
      properties: {
        _key: { type: 'string' }, // customer_123
        name: { type: 'string' },
        tier: { 
          type: 'string',
          enum: ['small_customer', 'medium_customer', 'enterprise_customer', 'enterprise_large']
        },
        org_count: { type: 'integer' },
        partition_strategy: {
          type: 'string', 
          enum: ['functional', 'geographic', 'business_unit', 'size_based']
        },
        api_budget: {
          type: 'object',
          properties: {
            daily_limit: { type: 'integer' },
            hourly_limit: { type: 'integer' },
            budget_percentage: { type: 'number' }
          }
        },
        scheduling_strategy: {
          type: 'object',
          properties: {
            incremental_frequency: { type: 'string' },
            full_sync_frequency: { type: 'string' },
            concurrent_org_limit: { type: 'integer' }
          }
        },
        detection_confidence: { type: 'number' },
        created_at: { type: 'string', format: 'date-time' },
        updated_at: { type: 'string', format: 'date-time' },
        last_activity: { type: 'string', format: 'date-time' }
      },
      required: ['name', 'tier', 'org_count', 'created_at']
    };
  }

  getOrganizationSchema() {
    return {
      type: 'object',
      properties: {
        _key: { type: 'string' }, // org_abc123
        customer_id: { type: 'string' },
        salesforce_org_id: { type: 'string' },
        name: { type: 'string' },
        org_type: {
          type: 'string',
          enum: ['production', 'sandbox', 'development', 'staging', 'trial']
        },
        intent_mode: {
          type: 'string',
          enum: ['default', 'homogeneous', 'heterogeneous', 'acquisition'],
          default: 'default'
        },
        intent_mode_config: {
          type: 'object',
          properties: {
            partition_key: { type: 'string' },   // e.g., 'region', 'business_unit'
            partition_value: { type: 'string' }, // e.g., 'US', 'Sales'
            parent_org_id: { type: 'string' },   // For acquisitions
            metadata_mapping: { type: 'object' } // Legacy field mappings
          }
        },
        partition_name: { type: 'string' }, // production, staging, region_us, etc.
        license_type: {
          type: 'string', 
          enum: ['professional', 'enterprise', 'unlimited', 'developer']
        },
        api_limits: {
          type: 'object',
          properties: {
            daily_api_limit: { type: 'integer' },
            monthly_api_limit: { type: 'integer' }
          }
        },
        user_count: { type: 'integer' },
        custom_object_count: { type: 'integer' },
        last_ingested: { type: 'string', format: 'date-time' },
        ingestion_enabled: { type: 'boolean' },
        metadata_stats: {
          type: 'object',
          properties: {
            total_components: { type: 'integer' },
            last_change_detected: { type: 'string', format: 'date-time' },
            change_velocity: { type: 'string', enum: ['low', 'medium', 'high'] }
          }
        },
        connection_details: {
          type: 'object',
          properties: {
            instance_url: { type: 'string' },
            api_version: { type: 'string' },
            connected_at: { type: 'string', format: 'date-time' }
          }
        },
        created_at: { type: 'string', format: 'date-time' },
        updated_at: { type: 'string', format: 'date-time' }
      },
      required: ['customer_id', 'salesforce_org_id', 'name', 'org_type', 'created_at']
    };
  }

  getMetadataComponentSchema() {
    return {
      type: 'object',
      properties: {
        _key: { type: 'string' }, // org_abc_CustomObject_Account  
        customer_id: { type: 'string' },
        org_id: { type: 'string' },
        metadata_type: {
          type: 'string',
          enum: [
            'CustomObject', 'CustomField', 'ValidationRule', 'WorkflowRule',
            'Flow', 'ApexClass', 'ApexTrigger', 'PermissionSet', 'Profile',
            'Layout', 'RecordType', 'CustomTab', 'Report', 'Dashboard'
          ]
        },
        component_name: { type: 'string' },
        component_fullname: { type: 'string' },
        partition: { type: 'string' },
        salesforce_data: { type: 'object' }, // Raw Salesforce metadata
        processed_data: {
          type: 'object',
          properties: {
            complexity_score: { type: 'number' },
            dependency_count: { type: 'integer' },
            usage_frequency: { type: 'string', enum: ['low', 'medium', 'high'] },
            last_modified_by: { type: 'string' },
            size_estimate: { type: 'integer' }
          }
        },
        ingestion_metadata: {
          type: 'object',
          properties: {
            ingested_at: { type: 'string', format: 'date-time' },
            ingestion_job_id: { type: 'string' },
            hash: { type: 'string' },
            previous_hash: { type: 'string' },
            change_type: { type: 'string', enum: ['created', 'updated', 'deleted', 'unchanged'] }
          }
        },
        analytics_data: {
          type: 'object',
          properties: {
            usage_patterns: { type: 'array' },
            performance_metrics: { type: 'object' },
            compliance_flags: { type: 'array' }
          }
        }
      },
      required: ['customer_id', 'org_id', 'metadata_type', 'component_name', 'salesforce_data']
    };
  }

  getIngestionJobSchema() {
    return {
      type: 'object', 
      properties: {
        _key: { type: 'string' }, // job_20250101_customer123
        customer_id: { type: 'string' },
        org_ids: { type: 'array', items: { type: 'string' } },
        job_type: {
          type: 'string',
          enum: ['full', 'incremental', 'selective', 'manual']
        },
        status: {
          type: 'string',
          enum: ['queued', 'running', 'completed', 'failed', 'cancelled']
        },
        progress: {
          type: 'object',
          properties: {
            total_orgs: { type: 'integer' },
            completed_orgs: { type: 'integer' },
            total_components: { type: 'integer' },
            ingested_components: { type: 'integer' },
            errors: { type: 'integer' }
          }
        },
        api_usage: {
          type: 'object',
          properties: {
            calls_made: { type: 'integer' },
            calls_remaining: { type: 'integer' },
            efficiency_score: { type: 'number' }
          }
        },
        timing: {
          type: 'object',
          properties: {
            created_at: { type: 'string', format: 'date-time' },
            started_at: { type: 'string', format: 'date-time' },
            completed_at: { type: 'string', format: 'date-time' },
            duration_ms: { type: 'integer' }
          }
        },
        configuration: {
          type: 'object',
          properties: {
            metadata_types: { type: 'array', items: { type: 'string' } },
            strategy: { type: 'string' },
            priority: { type: 'string' }
          }
        },
        results: {
          type: 'object',
          properties: {
            components_created: { type: 'integer' },
            components_updated: { type: 'integer' },
            components_deleted: { type: 'integer' },
            errors: { type: 'array' }
          }
        }
      },
      required: ['customer_id', 'org_ids', 'job_type', 'status']
    };
  }

  /**
   * Create customer collection indexes
   */
  async createCustomerCollectionIndexes(collectionName, templateName) {
    const collection = this.db.collection(collectionName);

    const indexConfigs = {
      metadata: [
        { fields: ['org_id'], type: 'hash' },
        { fields: ['metadata_type'], type: 'hash' },
        { fields: ['component_name'], type: 'hash' },
        { fields: ['partition'], type: 'hash' },
        { fields: ['ingestion_metadata.ingested_at'], type: 'skiplist' },
        { fields: ['ingestion_metadata.hash'], type: 'hash' },
        { fields: ['org_id', 'metadata_type'], type: 'hash' },
        { fields: ['org_id', 'metadata_type', 'component_name'], type: 'hash', unique: true }
      ],
      analytics: [
        { fields: ['org_id'], type: 'hash' },
        { fields: ['analysis_type'], type: 'hash' },
        { fields: ['created_at'], type: 'skiplist' },
        { fields: ['org_id', 'analysis_type'], type: 'hash' }
      ],
      changes: [
        { fields: ['org_id'], type: 'hash' },
        { fields: ['change_type'], type: 'hash' },
        { fields: ['timestamp'], type: 'skiplist' },
        { fields: ['component_id'], type: 'hash' }
      ],
      workflows: [
        { fields: ['org_id'], type: 'hash' },
        { fields: ['workflow_type'], type: 'hash' },
        { fields: ['status'], type: 'hash' },
        { fields: ['created_at'], type: 'skiplist' }
      ]
    };

    const indexes = indexConfigs[templateName] || [];
    
    for (const indexConfig of indexes) {
      try {
        await collection.ensureIndex(indexConfig);
        this.logger.debug(`Created index on ${collectionName}:`, indexConfig.fields);
      } catch (error) {
        this.logger.warn(`Failed to create index on ${collectionName}:`, error.message);
      }
    }
  }

  /**
   * Setup AQL user functions for common queries
   */
  async setupDatabaseFunctions() {
    const functions = [
      {
        name: 'servient::getCustomerMetadata',
        code: `
          function(customerId, orgId, metadataType) {
            const collectionName = 'customer_' + customerId + '_metadata';
            let query = 'FOR doc IN @@collection';
            let bindVars = { '@collection': collectionName };
            
            if (orgId) {
              query += ' FILTER doc.org_id == @orgId';
              bindVars.orgId = orgId;
            }
            
            if (metadataType) {
              query += ' FILTER doc.metadata_type == @metadataType';
              bindVars.metadataType = metadataType;
            }
            
            query += ' RETURN doc';
            
            return db._query(query, bindVars).toArray();
          }
        `
      },
      {
        name: 'servient::getMetadataDependencies',
        code: `
          function(componentKey) {
            return db._query(
              'FOR edge IN metadata_dependencies FILTER edge._from == @component RETURN edge._to',
              { component: componentKey }
            ).toArray();
          }
        `
      }
    ];

    for (const func of functions) {
      try {
        await this.db.createFunction(func.name, func.code);
        this.logger.debug(`Created AQL function: ${func.name}`);
      } catch (error) {
        if (!error.message.includes('duplicate')) {
          this.logger.warn(`Failed to create function ${func.name}:`, error.message);
        }
      }
    }
  }

  /**
   * Utility methods
   */
  async ensureDatabase() {
    try {
      const databases = await this.db.listDatabases();
      if (!databases.includes(this.config.database || 'servient_platform')) {
        await this.db.createDatabase(this.config.database || 'servient_platform');
        this.logger.info('Created database:', this.config.database);
      }
    } catch (error) {
      this.logger.error('Failed to ensure database exists:', error);
      throw error;
    }
  }

  async createCollection(collectionDef) {
    try {
      const collection = this.db.collection(collectionDef.name);
      
      if (!(await collection.exists())) {
        await collection.create();
        this.logger.debug(`Created collection: ${collectionDef.name}`);
        
        // Create indexes
        if (collectionDef.indexes) {
          for (const indexConfig of collectionDef.indexes) {
            try {
              await collection.ensureIndex(indexConfig);
            } catch (error) {
              this.logger.warn(`Failed to create index on ${collectionDef.name}:`, error.message);
            }
          }
        }
      }
    } catch (error) {
      this.logger.error(`Failed to create collection ${collectionDef.name}:`, error);
    }
  }

  async createGraphCollections() {
    // Create graph collections for relationships
    const graphs = [
      {
        name: 'metadata_graph',
        edgeDefinitions: [
          {
            collection: 'metadata_dependencies',
            from: ['customer_*_metadata'],
            to: ['customer_*_metadata']
          }
        ]
      },
      {
        name: 'org_hierarchy',
        edgeDefinitions: [
          {
            collection: 'customer_org_hierarchy', 
            from: ['customers'],
            to: ['organizations']
          }
        ]
      }
    ];

    for (const graphDef of graphs) {
      try {
        const graph = this.db.graph(graphDef.name);
        if (!(await graph.exists())) {
          await graph.create(graphDef.edgeDefinitions);
          this.logger.debug(`Created graph: ${graphDef.name}`);
        }
      } catch (error) {
        this.logger.warn(`Failed to create graph ${graphDef.name}:`, error.message);
      }
    }
  }

  async createIndexes() {
    this.logger.debug('Creating additional performance indexes');
    
    // Cross-collection search indexes
    try {
      await this.db.ensureIndex({
        type: 'fulltext',
        fields: ['component_name', 'component_fullname'],
        minLength: 3
      });
    } catch (error) {
      this.logger.warn('Failed to create fulltext indexes:', error.message);
    }
  }

  async getCollectionInfo() {
    const collections = await this.db.listCollections();
    return collections.map(c => ({
      name: c.name,
      type: c.type,
      status: c.status
    }));
  }

  async getIndexInfo() {
    // Get index information for monitoring
    return { placeholder: 'index info' };
  }

  // Schema helper methods
  getSystemConfigSchema() {
    return {
      type: 'object',
      properties: {
        _key: { type: 'string' },
        config_type: { type: 'string' },
        config_data: { type: 'object' },
        updated_at: { type: 'string', format: 'date-time' }
      }
    };
  }

  getApiUsageSchema() {
    return {
      type: 'object',
      properties: {
        _key: { type: 'string' },
        org_id: { type: 'string' },
        customer_id: { type: 'string' },
        usage_date: { type: 'string' },
        api_calls: { type: 'integer' },
        timestamp: { type: 'string', format: 'date-time' }
      }
    };
  }
}