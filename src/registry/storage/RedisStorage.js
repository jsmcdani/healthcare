/**
 * Redis Storage Adapter for UniversalEntityRegistry
 *
 * Fast caching layer with:
 * - Active entities cached
 * - Fast lookups by ID
 * - TTL-based expiration
 * - Indexes for capability/tag discovery
 * - Pub/sub for events
 */

import Redis from 'ioredis';

export class RedisStorage {
  constructor(config = {}) {
    this.config = {
      url: config.url || 'redis://localhost:6379',
      password: config.password || process.env.REDIS_PASSWORD,
      ttl: config.ttl || 3600, // 1 hour default
      keyPrefix: config.keyPrefix || 'registry:',
      ...config
    };

    this.client = null;
    this.subscriber = null;
    this.publisher = null;
    this.initialized = false;
  }

  /**
   * Initialize Redis storage
   */
  async initialize() {
    if (this.initialized) {
      return;
    }

    try {
      // Parse Redis URL
      const urlObj = new URL(this.config.url);

      // Redis connection options
      const connectionOptions = {
        host: urlObj.hostname,
        port: parseInt(urlObj.port) || 6379,
        maxRetriesPerRequest: 3,
        enableReadyCheck: true,
        lazyConnect: false
      };

      // Add password if provided (either from config or URL)
      const password = this.config.password || urlObj.password;
      if (password) {
        connectionOptions.password = password;
      }

      console.log(`  Connecting to Redis: ${connectionOptions.host}:${connectionOptions.port} (auth: ${!!password})`);

      // Create Redis clients
      this.client = new Redis(connectionOptions);

      // Add error handler
      this.client.on('error', (err) => {
        console.error('Redis client error:', err);
      });

      // Create separate clients for pub/sub
      this.subscriber = new Redis(connectionOptions);
      this.publisher = new Redis(connectionOptions);

      // Wait for connection
      await this.client.ping();

      console.log('✅ RedisStorage initialized');
      this.initialized = true;

    } catch (error) {
      console.error('❌ Failed to initialize RedisStorage:', error);
      throw error;
    }
  }

  /**
   * Set an entity in cache
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   * @param {object} entity - Entity data
   * @param {number} ttl - Optional TTL override
   */
  async set(entityType, entityId, entity, ttl = null) {
    this._ensureInitialized();

    const key = this._getEntityKey(entityType, entityId);
    const ttlValue = ttl || this.config.ttl;

    try {
      await this.client.setEx(
        key,
        ttlValue,
        JSON.stringify(entity)
      );
    } catch (error) {
      console.error(`Failed to cache ${entityType} ${entityId}:`, error);
      // Don't throw - caching failures shouldn't break operations
    }
  }

  /**
   * Get an entity from cache
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   * @returns {object|null} Entity or null if not found/expired
   */
  async get(entityType, entityId) {
    this._ensureInitialized();

    const key = this._getEntityKey(entityType, entityId);

    try {
      const data = await this.client.get(key);
      if (!data) {
        return null;
      }

      return JSON.parse(data);

    } catch (error) {
      console.error(`Failed to get ${entityType} ${entityId} from cache:`, error);
      return null;
    }
  }

  /**
   * Delete an entity from cache
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   */
  async delete(entityType, entityId) {
    this._ensureInitialized();

    const key = this._getEntityKey(entityType, entityId);

    try {
      await this.client.del(key);
    } catch (error) {
      console.error(`Failed to delete ${entityType} ${entityId} from cache:`, error);
      // Don't throw
    }
  }

  /**
   * Get all entities of a type from cache
   *
   * @param {string} entityType - Type of entity
   * @returns {array} Entities
   */
  async getAll(entityType) {
    this._ensureInitialized();

    const pattern = this._getEntityKey(entityType, '*');

    try {
      const keys = await this.client.keys(pattern);
      if (keys.length === 0) {
        return [];
      }

      const values = await this.client.mget(...keys);
      return values
        .filter(v => v !== null)
        .map(v => JSON.parse(v));

    } catch (error) {
      console.error(`Failed to get all ${entityType} from cache:`, error);
      return [];
    }
  }

  /**
   * Set an index (for capability/tag lookups)
   *
   * @param {string} indexType - Type of index (capability, tag)
   * @param {string} indexValue - Index value
   * @param {array} entityRefs - Array of entity references (type:id)
   */
  async setIndex(indexType, indexValue, entityRefs) {
    this._ensureInitialized();

    const key = this._getIndexKey(indexType, indexValue);

    try {
      // Store as a set for easy add/remove
      const pipeline = this.client.pipeline();

      // Clear existing index
      pipeline.del(key);

      // Add all entity references
      if (entityRefs.length > 0) {
        pipeline.sadd(key, ...entityRefs);
      }

      // Set TTL
      pipeline.expire(key, this.config.ttl);

      await pipeline.exec();

    } catch (error) {
      console.error(`Failed to set index ${indexType}:${indexValue}:`, error);
      // Don't throw
    }
  }

  /**
   * Get an index
   *
   * @param {string} indexType - Type of index
   * @param {string} indexValue - Index value
   * @returns {array} Entity references
   */
  async getIndex(indexType, indexValue) {
    this._ensureInitialized();

    const key = this._getIndexKey(indexType, indexValue);

    try {
      const members = await this.client.smembers(key);
      return members || [];

    } catch (error) {
      console.error(`Failed to get index ${indexType}:${indexValue}:`, error);
      return [];
    }
  }

  /**
   * Add to an index
   *
   * @param {string} indexType - Type of index
   * @param {string} indexValue - Index value
   * @param {string} entityRef - Entity reference (type:id)
   */
  async addToIndex(indexType, indexValue, entityRef) {
    this._ensureInitialized();

    const key = this._getIndexKey(indexType, indexValue);

    try {
      await this.client.sadd(key, entityRef);
      await this.client.expire(key, this.config.ttl);

    } catch (error) {
      console.error(`Failed to add to index ${indexType}:${indexValue}:`, error);
      // Don't throw
    }
  }

  /**
   * Remove from an index
   *
   * @param {string} indexType - Type of index
   * @param {string} indexValue - Index value
   * @param {string} entityRef - Entity reference (type:id)
   */
  async removeFromIndex(indexType, indexValue, entityRef) {
    this._ensureInitialized();

    const key = this._getIndexKey(indexType, indexValue);

    try {
      await this.client.srem(key, entityRef);

    } catch (error) {
      console.error(`Failed to remove from index ${indexType}:${indexValue}:`, error);
      // Don't throw
    }
  }

  /**
   * Clear all indexes
   */
  async clearIndexes() {
    this._ensureInitialized();

    const pattern = `${this.config.keyPrefix}index:*`;

    try {
      const keys = await this.client.keys(pattern);
      if (keys.length > 0) {
        await this.client.del(...keys);
      }

    } catch (error) {
      console.error('Failed to clear indexes:', error);
      // Don't throw
    }
  }

  /**
   * Clear all cache
   */
  async clearAll() {
    this._ensureInitialized();

    const pattern = `${this.config.keyPrefix}*`;

    try {
      const keys = await this.client.keys(pattern);
      if (keys.length > 0) {
        await this.client.del(...keys);
        console.log(`  Cleared ${keys.length} cache keys`);
      }

    } catch (error) {
      console.error('Failed to clear cache:', error);
      // Don't throw
    }
  }

  /**
   * Publish an event
   *
   * @param {string} channel - Event channel
   * @param {object} message - Event message
   */
  async publish(channel, message) {
    this._ensureInitialized();

    try {
      await this.publisher.publish(
        `${this.config.keyPrefix}events:${channel}`,
        JSON.stringify(message)
      );
    } catch (error) {
      console.error(`Failed to publish event to ${channel}:`, error);
      // Don't throw
    }
  }

  /**
   * Subscribe to events
   *
   * @param {string} channel - Event channel
   * @param {function} callback - Event callback
   */
  async subscribe(channel, callback) {
    this._ensureInitialized();

    const fullChannel = `${this.config.keyPrefix}events:${channel}`;

    try {
      await this.subscriber.subscribe(fullChannel);

      this.subscriber.on('message', (ch, message) => {
        if (ch === fullChannel) {
          try {
            const data = JSON.parse(message);
            callback(data);
          } catch (error) {
            console.error(`Failed to parse event from ${channel}:`, error);
          }
        }
      });

    } catch (error) {
      console.error(`Failed to subscribe to ${channel}:`, error);
      // Don't throw
    }
  }

  /**
   * Unsubscribe from events
   *
   * @param {string} channel - Event channel
   */
  async unsubscribe(channel) {
    this._ensureInitialized();

    const fullChannel = `${this.config.keyPrefix}events:${channel}`;

    try {
      await this.subscriber.unsubscribe(fullChannel);
    } catch (error) {
      console.error(`Failed to unsubscribe from ${channel}:`, error);
      // Don't throw
    }
  }

  /**
   * Get cache statistics
   *
   * @returns {object} Cache stats
   */
  async getStats() {
    this._ensureInitialized();

    try {
      const info = await this.client.info('stats');
      const lines = info.split('\r\n');
      const stats = {};

      for (const line of lines) {
        const [key, value] = line.split(':');
        if (key && value) {
          stats[key] = value;
        }
      }

      // Get registry-specific stats
      const pattern = `${this.config.keyPrefix}*`;
      const keys = await this.client.keys(pattern);

      stats.registryKeys = keys.length;
      stats.entityKeys = keys.filter(k => k.includes(':entity:')).length;
      stats.indexKeys = keys.filter(k => k.includes(':index:')).length;

      return stats;

    } catch (error) {
      console.error('Failed to get cache stats:', error);
      return {};
    }
  }

  /**
   * Close Redis connections
   */
  async close() {
    if (this.client) {
      await this.client.quit();
    }
    if (this.subscriber) {
      await this.subscriber.quit();
    }
    if (this.publisher) {
      await this.publisher.quit();
    }

    this.initialized = false;
    console.log('✅ RedisStorage closed');
  }

  // Private helper methods

  _ensureInitialized() {
    if (!this.initialized) {
      throw new Error('RedisStorage not initialized. Call initialize() first.');
    }
  }

  _getEntityKey(entityType, entityId) {
    return `${this.config.keyPrefix}entity:${entityType}:${entityId}`;
  }

  _getIndexKey(indexType, indexValue) {
    return `${this.config.keyPrefix}index:${indexType}:${indexValue}`;
  }
}
