/**
 * ArangoDB Storage Adapter for UniversalEntityRegistry
 *
 * Source of truth storage with:
 * - Persistent storage for all entities
 * - Graph relationships (dependencies, inheritance)
 * - Full queryability
 * - Event sourcing support
 */

import { Database } from 'arangojs';

export class ArangoStorage {
  constructor(config = {}) {
    this.config = {
      url: config.url || 'http://localhost:8529',
      database: config.database || 'servient',
      username: config.username || 'root',
      password: config.password || 'servient123',
      ...config
    };

    this.db = null;
    this.collections = {};
    this.edgeCollections = {};
    this.initialized = false;
  }

  /**
   * Initialize ArangoDB storage
   */
  async initialize() {
    if (this.initialized) {
      return;
    }

    try {
      // Connect to ArangoDB with connection pooling
      this.db = new Database({
        url: this.config.url,
        databaseName: this.config.database,
        auth: {
          username: this.config.username,
          password: this.config.password
        },
        agentOptions: {
          maxSockets: 50,  // Allow 50 concurrent connections
          keepAlive: true,
          keepAliveMsecs: 30000
        }
      });

      // Create collections for entity types
      await this._createCollections();

      // Create edge collections for relationships
      await this._createEdgeCollections();

      // Create indexes
      await this._createIndexes();

      console.log('✅ ArangoStorage initialized');
      this.initialized = true;

    } catch (error) {
      console.error('❌ Failed to initialize ArangoStorage:', error);
      throw error;
    }
  }

  /**
   * Create entity collections
   */
  async _createCollections() {
    const entityTypes = [
      'organizations',
      'services',
      'agents',
      'capabilities',
      'policies',
      'connections'
    ];

    for (const collectionName of entityTypes) {
      try {
        const collection = this.db.collection(`registry_${collectionName}`);
        const exists = await collection.exists();

        if (!exists) {
          await collection.create();
          console.log(`  Created collection: registry_${collectionName}`);
        }

        this.collections[collectionName] = collection;

      } catch (error) {
        console.error(`  Failed to create collection ${collectionName}:`, error.message);
        // Continue with other collections
      }
    }
  }

  /**
   * Create edge collections for relationships
   */
  async _createEdgeCollections() {
    const edgeTypes = [
      'entity_dependencies',  // Service/Agent dependencies
      'policy_inheritance',   // Policy inheritance chains
      'capability_providers'  // Capability → Provider mappings
    ];

    for (const edgeName of edgeTypes) {
      try {
        const collection = this.db.collection(`registry_${edgeName}`);
        const exists = await collection.exists();

        if (!exists) {
          await collection.create({ type: 3 }); // Type 3 = edge collection
          console.log(`  Created edge collection: registry_${edgeName}`);
        }

        this.edgeCollections[edgeName] = collection;

      } catch (error) {
        console.error(`  Failed to create edge collection ${edgeName}:`, error.message);
        // Continue with other collections
      }
    }
  }

  /**
   * Create indexes for performance
   */
  async _createIndexes() {
    for (const [name, collection] of Object.entries(this.collections)) {
      try {
        // Index on entity ID
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['id'],
          unique: true,
          name: 'idx_entity_id'
        });

        // Index on entity type
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['type'],
          name: 'idx_entity_type'
        });

        // Index on status (for health queries)
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['status'],
          name: 'idx_status'
        });

        // Index on capabilities (for capability queries)
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['capabilities[*]'],
          name: 'idx_capabilities'
        });

        // Index on tags (for tag queries)
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['metadata.tags[*]'],
          name: 'idx_tags'
        });

      } catch (error) {
        // Indexes might already exist, that's ok
        if (!error.message.includes('duplicate')) {
          console.error(`  Failed to create indexes for ${name}:`, error.message);
        }
      }
    }
  }

  /**
   * Create an entity
   */
  async create(entityType, entity) {
    this._ensureInitialized();

    const collectionName = this._getCollectionName(entityType);
    const collection = this.collections[collectionName];

    if (!collection) {
      throw new Error(`Collection for ${entityType} not found`);
    }

    try {
      // Save entity
      const result = await collection.save(entity);

      // Store _key for future operations
      entity._key = result._key;
      entity._id = result._id;
      entity._rev = result._rev;

      // Create dependency edges if entity has dependencies
      if (entity.dependencies) {
        await this._createDependencyEdges(entity);
      }

      // Create capability provider edges if entity provides capabilities
      if (entity.capabilities && entity.capabilities.length > 0) {
        await this._createCapabilityEdges(entity);
      }

      return entity;

    } catch (error) {
      console.error(`Failed to create ${entityType}:`, error);
      throw error;
    }
  }

  /**
   * Get an entity by ID
   */
  async get(entityType, entityId) {
    this._ensureInitialized();

    const collectionName = this._getCollectionName(entityType);
    const collection = this.collections[collectionName];

    if (!collection) {
      throw new Error(`Collection for ${entityType} not found`);
    }

    try {
      const cursor = await this.db.query(
        `FOR doc IN @@collection
         FILTER doc.id == @entityId
         LIMIT 1
         RETURN doc`,
        {
          '@collection': `registry_${collectionName}`,
          entityId
        }
      );

      const results = await cursor.all();
      return results.length > 0 ? results[0] : null;

    } catch (error) {
      console.error(`Failed to get ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Update an entity
   */
  async update(entityType, entityId, updates) {
    this._ensureInitialized();

    const collectionName = this._getCollectionName(entityType);
    const collection = this.collections[collectionName];

    if (!collection) {
      throw new Error(`Collection for ${entityType} not found`);
    }

    try {
      // Find document by entity ID
      const cursor = await this.db.query(
        `FOR doc IN @@collection
         FILTER doc.id == @entityId
         LIMIT 1
         RETURN doc`,
        {
          '@collection': `registry_${collectionName}`,
          entityId
        }
      );

      const results = await cursor.all();
      if (results.length === 0) {
        throw new Error(`Entity ${entityId} not found`);
      }

      const doc = results[0];

      // Update document
      await collection.update(doc._key, updates);

      // Update dependency edges if dependencies changed
      if (updates.dependencies) {
        await this._updateDependencyEdges({ ...doc, ...updates });
      }

      // Update capability edges if capabilities changed
      if (updates.capabilities) {
        await this._updateCapabilityEdges({ ...doc, ...updates });
      }

      return { ...doc, ...updates };

    } catch (error) {
      console.error(`Failed to update ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Delete an entity
   */
  async delete(entityType, entityId) {
    this._ensureInitialized();

    const collectionName = this._getCollectionName(entityType);
    const collection = this.collections[collectionName];

    if (!collection) {
      throw new Error(`Collection for ${entityType} not found`);
    }

    try {
      // Find document
      const cursor = await this.db.query(
        `FOR doc IN @@collection
         FILTER doc.id == @entityId
         LIMIT 1
         RETURN doc`,
        {
          '@collection': `registry_${collectionName}`,
          entityId
        }
      );

      const results = await cursor.all();
      if (results.length === 0) {
        throw new Error(`Entity ${entityId} not found`);
      }

      const doc = results[0];

      // Delete all related edges
      await this._deleteDependencyEdges(doc._id);
      await this._deleteCapabilityEdges(doc._id);

      // Delete document
      await collection.remove(doc._key);

      return true;

    } catch (error) {
      console.error(`Failed to delete ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Find entities by filters
   */
  async find(entityType, filters = {}) {
    this._ensureInitialized();

    const collectionName = this._getCollectionName(entityType);

    try {
      // Build AQL query
      const conditions = [];
      const bindVars = { '@collection': `registry_${collectionName}` };

      for (const [key, value] of Object.entries(filters)) {
        if (typeof value === 'object' && value.$in) {
          conditions.push(`doc.${key} IN @${key}`);
          bindVars[key] = value.$in;
        } else {
          conditions.push(`doc.${key} == @${key}`);
          bindVars[key] = value;
        }
      }

      const whereClause = conditions.length > 0 ? `FILTER ${conditions.join(' AND ')}` : '';

      const query = `
        FOR doc IN @@collection
        ${whereClause}
        RETURN doc
      `;

      const cursor = await this.db.query(query, bindVars);
      return await cursor.all();

    } catch (error) {
      console.error(`Failed to find ${entityType}:`, error);
      throw error;
    }
  }

  /**
   * Find entities by capability
   */
  async findByCapability(capability) {
    this._ensureInitialized();

    try {
      // Query all entity collections for this capability
      const query = `
        FOR collName IN ['registry_services', 'registry_agents']
          FOR doc IN COLLECTION(collName)
            FILTER @capability IN doc.capabilities
            RETURN doc
      `;

      const cursor = await this.db.query(query, { capability });
      return await cursor.all();

    } catch (error) {
      console.error(`Failed to find by capability ${capability}:`, error);
      throw error;
    }
  }

  /**
   * Find entities by tag
   */
  async findByTag(tag) {
    this._ensureInitialized();

    try {
      // Query all entity collections for this tag
      const query = `
        FOR collName IN ['registry_organizations', 'registry_services', 'registry_agents',
                         'registry_capabilities', 'registry_policies', 'registry_connections']
          FOR doc IN COLLECTION(collName)
            FILTER @tag IN doc.metadata.tags
            RETURN doc
      `;

      const cursor = await this.db.query(query, { tag });
      return await cursor.all();

    } catch (error) {
      console.error(`Failed to find by tag ${tag}:`, error);
      throw error;
    }
  }

  /**
   * Find entities that depend on this entity
   */
  async findDependents(entityType, entityId) {
    this._ensureInitialized();

    try {
      // Get the document _id
      const entity = await this.get(entityType, entityId);
      if (!entity) {
        return [];
      }

      // Query dependency edges pointing to this entity
      const query = `
        FOR edge IN registry_entity_dependencies
          FILTER edge._to == @entityId
          FOR doc IN UNION(
            (FOR d IN registry_services FILTER d._id == edge._from RETURN d),
            (FOR d IN registry_agents FILTER d._id == edge._from RETURN d)
          )
          RETURN doc
      `;

      const cursor = await this.db.query(query, { entityId: entity._id });
      return await cursor.all();

    } catch (error) {
      console.error(`Failed to find dependents for ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Close the database connection
   */
  async close() {
    // ArangoJS doesn't require explicit closing
    this.initialized = false;
  }

  // Private helper methods

  _ensureInitialized() {
    if (!this.initialized) {
      throw new Error('ArangoStorage not initialized. Call initialize() first.');
    }
  }

  _getCollectionName(entityType) {
    // Map singular entity type to plural collection name
    const mapping = {
      organization: 'organizations',
      service: 'services',
      agent: 'agents',
      capability: 'capabilities',
      policy: 'policies',
      connection: 'connections'
    };

    return mapping[entityType] || `${entityType}s`;
  }

  async _createDependencyEdges(entity) {
    const edgeCollection = this.edgeCollections.entity_dependencies;
    if (!edgeCollection || !entity._id) {
      return;
    }

    try {
      // Create edges for service dependencies
      if (entity.dependencies?.services) {
        for (const serviceId of entity.dependencies.services) {
          const targetService = await this.get('service', serviceId);
          if (targetService && targetService._id) {
            await edgeCollection.save({
              _from: entity._id,
              _to: targetService._id,
              dependencyType: 'service',
              createdAt: new Date().toISOString()
            });
          }
        }
      }

      // Create edges for agent dependencies
      if (entity.dependencies?.agents) {
        for (const agentId of entity.dependencies.agents) {
          const targetAgent = await this.get('agent', agentId);
          if (targetAgent && targetAgent._id) {
            await edgeCollection.save({
              _from: entity._id,
              _to: targetAgent._id,
              dependencyType: 'agent',
              createdAt: new Date().toISOString()
            });
          }
        }
      }

    } catch (error) {
      console.error('Failed to create dependency edges:', error);
      // Don't fail the operation
    }
  }

  async _createCapabilityEdges(entity) {
    const edgeCollection = this.edgeCollections.capability_providers;
    if (!edgeCollection || !entity._id || !entity.capabilities) {
      return;
    }

    try {
      for (const capability of entity.capabilities) {
        // Find or create capability entity
        const capabilityEntity = await this._getOrCreateCapability(capability);

        if (capabilityEntity && capabilityEntity._id) {
          await edgeCollection.save({
            _from: capabilityEntity._id,
            _to: entity._id,
            providerType: entity.type,
            createdAt: new Date().toISOString()
          });
        }
      }

    } catch (error) {
      console.error('Failed to create capability edges:', error);
      // Don't fail the operation
    }
  }

  async _updateDependencyEdges(entity) {
    // Delete existing edges
    await this._deleteDependencyEdges(entity._id);

    // Create new edges
    await this._createDependencyEdges(entity);
  }

  async _updateCapabilityEdges(entity) {
    // Delete existing edges
    await this._deleteCapabilityEdges(entity._id);

    // Create new edges
    await this._createCapabilityEdges(entity);
  }

  async _deleteDependencyEdges(entityId) {
    const edgeCollection = this.edgeCollections.entity_dependencies;
    if (!edgeCollection) {
      return;
    }

    try {
      await this.db.query(
        `FOR edge IN registry_entity_dependencies
         FILTER edge._from == @entityId OR edge._to == @entityId
         REMOVE edge IN registry_entity_dependencies`,
        { entityId }
      );
    } catch (error) {
      console.error('Failed to delete dependency edges:', error);
    }
  }

  async _deleteCapabilityEdges(entityId) {
    const edgeCollection = this.edgeCollections.capability_providers;
    if (!edgeCollection) {
      return;
    }

    try {
      await this.db.query(
        `FOR edge IN registry_capability_providers
         FILTER edge._to == @entityId
         REMOVE edge IN registry_capability_providers`,
        { entityId }
      );
    } catch (error) {
      console.error('Failed to delete capability edges:', error);
    }
  }

  async _getOrCreateCapability(capabilityName) {
    const collection = this.collections.capabilities;
    if (!collection) {
      return null;
    }

    try {
      // Try to find existing capability
      const cursor = await this.db.query(
        `FOR doc IN registry_capabilities
         FILTER doc.id == @capabilityId
         LIMIT 1
         RETURN doc`,
        { capabilityId: `capability:${capabilityName}` }
      );

      const results = await cursor.all();
      if (results.length > 0) {
        return results[0];
      }

      // Create new capability
      const capability = {
        type: 'capability',
        id: `capability:${capabilityName}`,
        name: capabilityName,
        providers: [],
        createdAt: new Date().toISOString()
      };

      const result = await collection.save(capability);
      capability._key = result._key;
      capability._id = result._id;

      return capability;

    } catch (error) {
      console.error('Failed to get or create capability:', error);
      return null;
    }
  }
}
