// src/cache/redis.js
import { createClient } from 'redis';
import { Logger } from '../utils/logger.js';
import { CacheError } from '../utils/errors.js';

export class RedisClient {
  constructor(config) {
    this.config = config;
    this.logger = new Logger('RedisCache');
    this.client = null;
    this.isConnected = false;
  }
  
  async connect() {
    try {
      this.client = createClient({
        socket: {
          host: this.config.host,
          port: this.config.port
        },
        password: this.config.password,
        database: this.config.db,
        keyPrefix: this.config.keyPrefix
      });
      
      // Error handling
      this.client.on('error', (err) => {
        this.logger.error('Redis Client Error:', err);
        this.isConnected = false;
      });
      
      this.client.on('connect', () => {
        this.logger.info('Redis Client Connected');
        this.isConnected = true;
      });
      
      this.client.on('ready', () => {
        this.logger.info('Redis Client Ready');
      });
      
      this.client.on('reconnecting', () => {
        this.logger.warn('Redis Client Reconnecting');
      });
      
      await this.client.connect();
      
    } catch (error) {
      this.logger.error('Failed to connect to Redis:', error);
      throw new CacheError('Redis connection failed', { error: error.message });
    }
  }
  
  async disconnect() {
    if (this.client) {
      await this.client.quit();
      this.isConnected = false;
      this.logger.info('Redis Client Disconnected');
    }
  }
  
  // Basic operations
  async get(key) {
    try {
      return await this.client.get(key);
    } catch (error) {
      this.logger.error(`Redis GET error for key ${key}:`, error);
      throw new CacheError(`Failed to get key: ${key}`, { error: error.message });
    }
  }
  
  async set(key, value, ttl = null) {
    try {
      const options = {};
      if (ttl) {
        options.EX = ttl;
      }
      return await this.client.set(key, value, options);
    } catch (error) {
      this.logger.error(`Redis SET error for key ${key}:`, error);
      throw new CacheError(`Failed to set key: ${key}`, { error: error.message });
    }
  }
  
  async del(key) {
    try {
      return await this.client.del(key);
    } catch (error) {
      this.logger.error(`Redis DEL error for key ${key}:`, error);
      throw new CacheError(`Failed to delete key: ${key}`, { error: error.message });
    }
  }
  
  async exists(key) {
    try {
      return await this.client.exists(key) === 1;
    } catch (error) {
      this.logger.error(`Redis EXISTS error for key ${key}:`, error);
      throw new CacheError(`Failed to check key existence: ${key}`, { error: error.message });
    }
  }
  
  async expire(key, seconds) {
    try {
      return await this.client.expire(key, seconds);
    } catch (error) {
      this.logger.error(`Redis EXPIRE error for key ${key}:`, error);
      throw new CacheError(`Failed to set expiration for key: ${key}`, { error: error.message });
    }
  }
  
  // Increment operations
  async incr(key) {
    try {
      return await this.client.incr(key);
    } catch (error) {
      this.logger.error(`Redis INCR error for key ${key}:`, error);
      throw new CacheError(`Failed to increment key: ${key}`, { error: error.message });
    }
  }
  
  // JSON operations
  async getJSON(key) {
    try {
      const value = await this.get(key);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      if (error instanceof CacheError) throw error;
      this.logger.error(`Failed to get JSON for key ${key}:`, error);
      return null;
    }
  }
  
  async setJSON(key, value, ttl = null) {
    try {
      return await this.set(key, JSON.stringify(value), ttl);
    } catch (error) {
      this.logger.error(`Failed to set JSON for key ${key}:`, error);
      throw new CacheError(`Failed to set JSON: ${key}`, { error: error.message });
    }
  }
  
  // Pattern operations
  async keys(pattern) {
    try {
      return await this.client.keys(pattern);
    } catch (error) {
      this.logger.error(`Redis KEYS error for pattern ${pattern}:`, error);
      throw new CacheError(`Failed to get keys for pattern: ${pattern}`, { error: error.message });
    }
  }
  
  async scan(pattern, count = 100) {
    try {
      const results = [];
      for await (const key of this.client.scanIterator({
        MATCH: pattern,
        COUNT: count
      })) {
        results.push(key);
      }
      return results;
    } catch (error) {
      this.logger.error(`Redis SCAN error for pattern ${pattern}:`, error);
      throw new CacheError(`Failed to scan keys: ${pattern}`, { error: error.message });
    }
  }

  /**
   * Delete all keys matching a pattern
   * Uses SCAN to find keys (non-blocking) then DEL to remove them
   * @param {string} pattern - Redis glob pattern (e.g., "td:*", "*Case*")
   * @returns {number} - Count of deleted keys
   */
  async deletePattern(pattern) {
    try {
      const keys = await this.scan(pattern, 1000);
      if (keys.length === 0) {
        this.logger.info(`No keys found matching pattern: ${pattern}`);
        return 0;
      }

      // Delete keys in batches to avoid blocking
      let deleted = 0;
      const batchSize = 100;
      for (let i = 0; i < keys.length; i += batchSize) {
        const batch = keys.slice(i, i + batchSize);
        const result = await this.client.del(batch);
        deleted += result;
      }

      this.logger.info(`Deleted ${deleted} keys matching pattern: ${pattern}`);
      return deleted;
    } catch (error) {
      this.logger.error(`Redis deletePattern error for ${pattern}:`, error);
      throw new CacheError(`Failed to delete keys matching: ${pattern}`, { error: error.message });
    }
  }

  /**
   * Flush all keys in current database (FLUSHDB)
   * Use with caution - clears everything
   * @returns {string} - "OK" on success
   */
  async flushDb() {
    try {
      const result = await this.client.flushDb();
      this.logger.warn('Flushed all keys from Redis database');
      return result;
    } catch (error) {
      this.logger.error('Redis FLUSHDB error:', error);
      throw new CacheError('Failed to flush database', { error: error.message });
    }
  }
  
  // Pub/Sub operations
  async publish(channel, message) {
    try {
      return await this.client.publish(channel, message);
    } catch (error) {
      this.logger.error(`Redis PUBLISH error for channel ${channel}:`, error);
      throw new CacheError(`Failed to publish to channel: ${channel}`, { error: error.message });
    }
  }
  
  // Health check
  async ping() {
    try {
      return await this.client.ping();
    } catch (error) {
      this.logger.error('Redis PING error:', error);
      return false;
    }
  }
  
  // Get client for session store
  getClient() {
    return this.client;
  }
}