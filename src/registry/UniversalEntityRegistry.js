/**
 * Universal Entity Registry (UER)
 *
 * Single unified registry supporting multiple entity types through polymorphic design:
 * - Organizations
 * - Services
 * - Agents
 * - Capabilities
 * - Policies
 * - Connections
 *
 * Features:
 * - Dual storage (ArangoDB + Redis)
 * - Dynamic discovery
 * - Dependency resolution
 * - Policy inheritance
 * - Health monitoring
 * - Event system
 */

import EventEmitter from 'events';
import { ArangoStorage } from './storage/ArangoStorage.js';
import { RedisStorage } from './storage/RedisStorage.js';
import { PolicyEvaluator } from './policies/PolicyEvaluator.js';
import { EntityValidator } from './validation/EntityValidator.js';

export class UniversalEntityRegistry extends EventEmitter {
  constructor(config = {}) {
    super();

    this.config = {
      arangoUrl: config.arangoUrl || process.env.ARANGODB_URL || 'http://localhost:8529',
      arangoDatabase: config.arangoDatabase || 'servient',
      arangoUsername: config.arangoUsername || 'root',
      arangoPassword: config.arangoPassword || process.env.ARANGO_PASSWORD || 'servient123',
      redisUrl: config.redisUrl || process.env.REDIS_URL || 'redis://localhost:6379',
      cacheTTL: config.cacheTTL || 3600, // 1 hour default
      enableEvents: config.enableEvents !== false,
      ...config
    };

    // Storage layers
    this.arangoStorage = null;
    this.redisStorage = null;

    // Policy evaluator
    this.policyEvaluator = null;

    // Entity validator
    this.entityValidator = new EntityValidator();

    // Supported entity types
    this.entityTypes = [
      'organization',
      'service',
      'agent',
      'capability',
      'policy',
      'connection'
    ];

    // Initialization state
    this.initialized = false;
  }

  /**
   * Initialize the registry
   */
  async initialize() {
    if (this.initialized) {
      return;
    }

    console.log('🚀 Initializing UniversalEntityRegistry...');

    try {
      // Initialize storage layers
      this.arangoStorage = new ArangoStorage({
        url: this.config.arangoUrl,
        database: this.config.arangoDatabase,
        username: this.config.arangoUsername,
        password: this.config.arangoPassword
      });

      this.redisStorage = new RedisStorage({
        url: this.config.redisUrl,
        password: this.config.password || this.config.redisPassword,
        ttl: this.config.cacheTTL
      });

      await this.arangoStorage.initialize();
      await this.redisStorage.initialize();

      // Initialize policy evaluator
      this.policyEvaluator = new PolicyEvaluator(this);

      console.log('✅ UniversalEntityRegistry initialized');
      this.initialized = true;

      // Emit initialization event
      if (this.config.enableEvents) {
        this.emit('registry:initialized');
      }

    } catch (error) {
      console.error('❌ Failed to initialize UniversalEntityRegistry:', error);
      throw error;
    }
  }

  /**
   * Create a new entity
   *
   * @param {string} entityType - Type of entity (organization, service, agent, etc.)
   * @param {object} entityData - Entity data
   * @returns {object} Created entity
   */
  async create(entityType, entityData) {
    this._ensureInitialized();
    this._validateEntityType(entityType);

    // Validate entity data
    const validation = this.entityValidator.validate(entityType, entityData);
    if (!validation.valid) {
      throw new Error(`Invalid entity data: ${validation.errors.join(', ')}`);
    }

    // Generate ID if not provided
    if (!entityData.id) {
      entityData.id = this._generateEntityId(entityType);
    }

    // Add timestamps
    const now = new Date().toISOString();
    const entity = {
      type: entityType,
      ...entityData,
      createdAt: entityData.createdAt || now,
      updatedAt: now
    };

    try {
      // Store in ArangoDB (source of truth)
      await this.arangoStorage.create(entityType, entity);

      // Cache in Redis
      await this.redisStorage.set(entityType, entity.id, entity);

      // Update indexes
      await this._updateIndexes(entityType, entity);

      // Emit event
      if (this.config.enableEvents) {
        this.emit('entity:created', { entityType, entity });
      }

      console.log(`✅ Created ${entityType}: ${entity.id}`);
      return entity;

    } catch (error) {
      console.error(`❌ Failed to create ${entityType}:`, error);
      throw error;
    }
  }

  /**
   * Get an entity by ID
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   * @returns {object|null} Entity or null if not found
   */
  async get(entityType, entityId) {
    this._ensureInitialized();
    this._validateEntityType(entityType);

    try {
      // Try Redis cache first
      let entity = await this.redisStorage.get(entityType, entityId);

      if (entity) {
        return entity;
      }

      // Fall back to ArangoDB
      entity = await this.arangoStorage.get(entityType, entityId);

      if (entity) {
        // Cache for next time
        await this.redisStorage.set(entityType, entityId, entity);
      }

      return entity;

    } catch (error) {
      console.error(`❌ Failed to get ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Update an entity
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   * @param {object} updates - Updates to apply
   * @returns {object} Updated entity
   */
  async update(entityType, entityId, updates) {
    this._ensureInitialized();
    this._validateEntityType(entityType);

    try {
      // Get current entity
      const currentEntity = await this.get(entityType, entityId);
      if (!currentEntity) {
        throw new Error(`${entityType} ${entityId} not found`);
      }

      // Apply updates
      const updatedEntity = {
        ...currentEntity,
        ...updates,
        updatedAt: new Date().toISOString()
      };

      // Validate
      const validation = this.entityValidator.validate(entityType, updatedEntity);
      if (!validation.valid) {
        throw new Error(`Invalid entity data: ${validation.errors.join(', ')}`);
      }

      // Update in ArangoDB
      await this.arangoStorage.update(entityType, entityId, updatedEntity);

      // Update Redis cache
      await this.redisStorage.set(entityType, entityId, updatedEntity);

      // Update indexes
      await this._updateIndexes(entityType, updatedEntity);

      // Emit event
      if (this.config.enableEvents) {
        this.emit('entity:updated', {
          entityType,
          entityId,
          before: currentEntity,
          after: updatedEntity
        });
      }

      console.log(`✅ Updated ${entityType}: ${entityId}`);
      return updatedEntity;

    } catch (error) {
      console.error(`❌ Failed to update ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Delete an entity
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   * @returns {boolean} Success
   */
  async delete(entityType, entityId) {
    this._ensureInitialized();
    this._validateEntityType(entityType);

    try {
      // Get entity for event
      const entity = await this.get(entityType, entityId);
      if (!entity) {
        throw new Error(`${entityType} ${entityId} not found`);
      }

      // Check for dependents
      const dependents = await this.getDependents(entityType, entityId);
      if (dependents.length > 0) {
        throw new Error(
          `Cannot delete ${entityType} ${entityId}: ${dependents.length} dependents exist`
        );
      }

      // Delete from ArangoDB
      await this.arangoStorage.delete(entityType, entityId);

      // Delete from Redis
      await this.redisStorage.delete(entityType, entityId);

      // Remove from indexes
      await this._removeFromIndexes(entityType, entity);

      // Emit event
      if (this.config.enableEvents) {
        this.emit('entity:deleted', { entityType, entityId, entity });
      }

      console.log(`✅ Deleted ${entityType}: ${entityId}`);
      return true;

    } catch (error) {
      console.error(`❌ Failed to delete ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Find entities by filters
   *
   * @param {string} entityType - Type of entity
   * @param {object} filters - Filter criteria
   * @returns {array} Matching entities
   */
  async find(entityType, filters = {}) {
    this._ensureInitialized();
    this._validateEntityType(entityType);

    try {
      // Query ArangoDB for complex filters
      const entities = await this.arangoStorage.find(entityType, filters);

      // Cache results
      for (const entity of entities) {
        await this.redisStorage.set(entityType, entity.id, entity);
      }

      return entities;

    } catch (error) {
      console.error(`❌ Failed to find ${entityType}:`, error);
      throw error;
    }
  }

  /**
   * Find entities by capability
   *
   * @param {string} capability - Capability to search for
   * @returns {array} Entities providing this capability
   */
  async findByCapability(capability) {
    this._ensureInitialized();

    try {
      // Check Redis index first
      const entityIds = await this.redisStorage.getIndex('capability', capability);

      if (entityIds && entityIds.length > 0) {
        // Get entities from cache/storage
        const entities = [];
        for (const id of entityIds) {
          // ID format is "type:identifier" (e.g., "service:test-workflow-service")
          // Split only on first colon to get type
          const colonIndex = id.indexOf(':');
          if (colonIndex > 0) {
            const entityType = id.substring(0, colonIndex);
            const entity = await this.get(entityType, id);
            if (entity) {
              entities.push(entity);
            }
          }
        }
        return entities;
      }

      // Fall back to ArangoDB query
      const entities = await this.arangoStorage.findByCapability(capability);

      // Update index (store full entity.id)
      const indexData = entities.map(e => e.id);
      await this.redisStorage.setIndex('capability', capability, indexData);

      return entities;

    } catch (error) {
      console.error(`❌ Failed to find by capability ${capability}:`, error);
      throw error;
    }
  }

  /**
   * Find entities by tag
   *
   * @param {string} tag - Tag to search for
   * @returns {array} Entities with this tag
   */
  async findByTag(tag) {
    this._ensureInitialized();

    try {
      // Check Redis index first
      const entityIds = await this.redisStorage.getIndex('tag', tag);

      if (entityIds && entityIds.length > 0) {
        const entities = [];
        for (const id of entityIds) {
          // ID format is "type:identifier" (e.g., "service:test-workflow-service")
          // Split only on first colon to get type
          const colonIndex = id.indexOf(':');
          if (colonIndex > 0) {
            const entityType = id.substring(0, colonIndex);
            const entity = await this.get(entityType, id);
            if (entity) {
              entities.push(entity);
            }
          }
        }
        return entities;
      }

      // Fall back to ArangoDB query
      const entities = await this.arangoStorage.findByTag(tag);

      // Update index (store full entity.id)
      const indexData = entities.map(e => e.id);
      await this.redisStorage.setIndex('tag', tag, indexData);

      return entities;

    } catch (error) {
      console.error(`❌ Failed to find by tag ${tag}:`, error);
      throw error;
    }
  }

  /**
   * Get entity dependencies
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   * @returns {array} Dependencies
   */
  async getDependencies(entityType, entityId) {
    this._ensureInitialized();

    try {
      const entity = await this.get(entityType, entityId);
      if (!entity) {
        throw new Error(`${entityType} ${entityId} not found`);
      }

      const dependencies = [];

      // Get service dependencies
      if (entity.dependencies?.services) {
        for (const serviceId of entity.dependencies.services) {
          const service = await this.get('service', serviceId);
          if (service) {
            dependencies.push(service);
          }
        }
      }

      // Get agent dependencies
      if (entity.dependencies?.agents) {
        for (const agentId of entity.dependencies.agents) {
          const agent = await this.get('agent', agentId);
          if (agent) {
            dependencies.push(agent);
          }
        }
      }

      // Get capability dependencies
      if (entity.dependencies?.capabilities) {
        for (const capability of entity.dependencies.capabilities) {
          const providers = await this.findByCapability(capability);
          dependencies.push(...providers);
        }
      }

      return dependencies;

    } catch (error) {
      console.error(`❌ Failed to get dependencies for ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Get entities that depend on this entity
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   * @returns {array} Dependent entities
   */
  async getDependents(entityType, entityId) {
    this._ensureInitialized();

    try {
      return await this.arangoStorage.findDependents(entityType, entityId);
    } catch (error) {
      console.error(`❌ Failed to get dependents for ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Get policies for an entity
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   * @returns {array} Policies
   */
  async getPolicies(entityType, entityId) {
    this._ensureInitialized();

    try {
      return await this.policyEvaluator.getPolicies(entityType, entityId);
    } catch (error) {
      console.error(`❌ Failed to get policies for ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Evaluate a policy in a context
   *
   * @param {string} policyType - Type of policy
   * @param {object} context - Evaluation context
   * @returns {object} Policy evaluation result
   */
  async evaluatePolicy(policyType, context) {
    this._ensureInitialized();

    try {
      return await this.policyEvaluator.evaluate(policyType, context);
    } catch (error) {
      console.error(`❌ Failed to evaluate policy ${policyType}:`, error);
      throw error;
    }
  }

  /**
   * Update entity health status
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   * @param {object} healthData - Health data
   */
  async updateHealth(entityType, entityId, healthData) {
    this._ensureInitialized();

    try {
      const entity = await this.get(entityType, entityId);
      if (!entity) {
        throw new Error(`${entityType} ${entityId} not found`);
      }

      const previousHealth = entity.health?.status;
      const updates = {
        health: {
          ...entity.health,
          ...healthData,
          lastChecked: new Date().toISOString()
        }
      };

      await this.update(entityType, entityId, updates);

      // Emit health changed event if status changed
      if (this.config.enableEvents && healthData.status && healthData.status !== previousHealth) {
        this.emit('health:changed', {
          entityType,
          entityId,
          previousStatus: previousHealth,
          currentStatus: healthData.status
        });
      }

    } catch (error) {
      console.error(`❌ Failed to update health for ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Get entity health
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   * @returns {object} Health data
   */
  async getHealth(entityType, entityId) {
    this._ensureInitialized();

    try {
      const entity = await this.get(entityType, entityId);
      return entity?.health || { status: 'unknown' };
    } catch (error) {
      console.error(`❌ Failed to get health for ${entityType} ${entityId}:`, error);
      throw error;
    }
  }

  /**
   * Find unhealthy entities of a type
   *
   * @param {string} entityType - Type of entity
   * @returns {array} Unhealthy entities
   */
  async findUnhealthy(entityType) {
    this._ensureInitialized();
    this._validateEntityType(entityType);

    try {
      return await this.arangoStorage.find(entityType, {
        'health.status': { $in: ['unhealthy', 'degraded', 'error'] }
      });
    } catch (error) {
      console.error(`❌ Failed to find unhealthy ${entityType}:`, error);
      throw error;
    }
  }

  /**
   * Close the registry
   */
  async close() {
    if (this.arangoStorage) {
      await this.arangoStorage.close();
    }
    if (this.redisStorage) {
      await this.redisStorage.close();
    }
    this.initialized = false;
    console.log('✅ UniversalEntityRegistry closed');
  }

  // Private helper methods

  _ensureInitialized() {
    if (!this.initialized) {
      throw new Error('UniversalEntityRegistry not initialized. Call initialize() first.');
    }
  }

  _validateEntityType(entityType) {
    if (!this.entityTypes.includes(entityType)) {
      throw new Error(`Unsupported entity type: ${entityType}`);
    }
  }

  _generateEntityId(entityType) {
    const prefix = entityType.substring(0, 3);
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 8);
    return `${prefix}:${timestamp}${random}`;
  }

  async _updateIndexes(entityType, entity) {
    try {
      // Index by capability
      // Store just the entity.id (which already includes type prefix)
      if (entity.capabilities && Array.isArray(entity.capabilities)) {
        for (const capability of entity.capabilities) {
          await this.redisStorage.addToIndex('capability', capability, entity.id);
        }
      }

      // Index by tags
      if (entity.metadata?.tags && Array.isArray(entity.metadata.tags)) {
        for (const tag of entity.metadata.tags) {
          await this.redisStorage.addToIndex('tag', tag, entity.id);
        }
      }
    } catch (error) {
      console.error('⚠️  Failed to update indexes:', error);
      // Don't fail the operation
    }
  }

  async _removeFromIndexes(entityType, entity) {
    try {
      // Remove from capability indexes
      if (entity.capabilities && Array.isArray(entity.capabilities)) {
        for (const capability of entity.capabilities) {
          await this.redisStorage.removeFromIndex('capability', capability, entity.id);
        }
      }

      // Remove from tag indexes
      if (entity.metadata?.tags && Array.isArray(entity.metadata.tags)) {
        for (const tag of entity.metadata.tags) {
          await this.redisStorage.removeFromIndex('tag', tag, entity.id);
        }
      }
    } catch (error) {
      console.error('⚠️  Failed to remove from indexes:', error);
      // Don't fail the operation
    }
  }
}
