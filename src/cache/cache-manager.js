// src/cache/cache-manager.js
import { UserCacheManager } from './user-cache.js';
import { Logger } from '../utils/logger.js';

export class CacheManager {
  constructor(redisClient, config = {}) {
    this.redis = redisClient;
    this.logger = new Logger('CacheManager');
    this.config = config;
    
    // Initialize specialized cache managers
    this.userCache = new UserCacheManager(redisClient, config);
    this.orchestrator = null;
  }

  setOrchestrator(orchestrator) {
    this.orchestrator = orchestrator;
    if (typeof this.userCache?.setOrchestrator === 'function') {
      this.userCache.setOrchestrator(orchestrator);
    }
  }
  
  async initialize() {
    this.logger.info('Initializing cache manager...');
    try {
      // Test Redis connection if we have a client
      if (this.redis) {
        await this.redis.ping();
      } else if (this.client) {
        await this.client.ping();
      }
      this.logger.info('Cache manager initialized successfully');
      return true;
    } catch (error) {
      this.logger.error('Failed to initialize cache manager:', error);
      throw error;
    }
  }
  
  // Unified cache interface
  async get(key, type = 'general') {
    try {
      switch (type) {
        case 'json':
          return await this.redis.getJSON(key);
        default:
          return await this.redis.get(key);
      }
    } catch (error) {
      this.logger.error('Cache get error:', error, { key, type });
      return null;
    }
  }
  
  async set(key, value, ttl = null, type = 'general') {
    try {
      switch (type) {
        case 'json':
          return await this.redis.setJSON(key, value, ttl);
        default:
          return await this.redis.set(key, value, ttl);
      }
    } catch (error) {
      this.logger.error('Cache set error:', error, { key, type });
      throw error;
    }
  }
  
  async delete(key) {
    try {
      return await this.redis.del(key);
    } catch (error) {
      this.logger.error('Cache delete error:', error, { key });
      throw error;
    }
  }

  /**
   * Delete all keys matching a pattern
   * @param {string} pattern - Redis glob pattern (e.g., "llm:*", "*Case*")
   * @returns {number} - Count of deleted keys
   */
  async deletePattern(pattern) {
    try {
      if (!this.redis) {
        this.logger.warn('Redis client not available for deletePattern');
        return 0;
      }
      // Delegate to RedisClient's deletePattern method
      if (this.redis.deletePattern) {
        return await this.redis.deletePattern(pattern);
      }
      // Fallback: scan and delete manually
      const keys = await this.redis.scan(pattern, 1000);
      if (keys.length === 0) {
        this.logger.info(`No keys found matching pattern: ${pattern}`);
        return 0;
      }
      let deleted = 0;
      for (const key of keys) {
        await this.redis.del(key);
        deleted++;
      }
      this.logger.info(`Deleted ${deleted} keys matching pattern: ${pattern}`);
      return deleted;
    } catch (error) {
      this.logger.error('Cache deletePattern error:', error, { pattern });
      return 0;
    }
  }

  /**
   * Flush all keys in current database
   * Use with caution - clears everything
   */
  async flushDb() {
    try {
      if (!this.redis) {
        this.logger.warn('Redis client not available for flushDb');
        return false;
      }
      if (this.redis.flushDb) {
        await this.redis.flushDb();
        this.logger.warn('Flushed all keys from Redis database');
        return true;
      }
      this.logger.warn('flushDb not available on Redis client');
      return false;
    } catch (error) {
      this.logger.error('Cache flushDb error:', error);
      return false;
    }
  }
  
  // JSON-specific methods for MetaFlow
  async getJSON(key) {
    try {
      if (!this.redis) {
        this.logger.warn('Redis client not available for getJSON');
        return null;
      }
      const data = await this.redis.get(key);
      return data ? JSON.parse(data) : null;
    } catch (error) {
      this.logger.error('Cache getJSON error:', error, { key });
      return null;
    }
  }
  
  async setJSON(key, value, ttl = null) {
    try {
      if (!this.redis) {
        this.logger.warn('Redis client not available for setJSON');
        return false;
      }
      const json = JSON.stringify(value);
      if (ttl) {
        // Use setEx for Redis v4 client
        return await this.redis.setEx(key, ttl, json);
      } else {
        return await this.redis.set(key, json);
      }
    } catch (error) {
      this.logger.error('Cache setJSON error:', error, { key });
      return false;
    }
  }
  
  // Get cache statistics
  async getStats() {
    try {
      const dbSize = await this.redis.client.dbsize();
      
      return {
        keys: dbSize,
        connected: this.redis.isConnected
      };
    } catch (error) {
      this.logger.error('Failed to get cache stats:', error);
      return {
        keys: 0,
        connected: false,
        error: error.message
      };
    }
  }
  
  // Health check
  async isHealthy() {
    try {
      const pong = await this.redis.ping();
      return pong === 'PONG';
    } catch (error) {
      return false;
    }
  }
}
