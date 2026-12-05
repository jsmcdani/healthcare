// src/utils/RedisOptimizer.js
import Redis from 'ioredis';
import { Logger } from './logger.js';

export class RedisOptimizer {
  constructor(config) {
    this.config = config;
    this.logger = new Logger('RedisOptimizer');
    
    // Redis connection (use URL if available, otherwise host/port)
    const redisConfig = {
      host: config.host,
      port: config.port,
      password: config.password,
      db: config.db || 0,
      enableOfflineQueue: false,
      retryDelayOnFailover: 100,
      maxRetriesPerRequest: 3
    };

    // Always use config object to ensure password is included
    this.redis = new Redis(redisConfig);
    this.pubsub = new Redis(redisConfig);

    // Pipeline for batch operations
    this.pipeline = null;
    this.pipelineOperations = 0;
    
    // Key prefix patterns
    this.keyPatterns = {
      org: (orgId) => `org:${orgId}`,
      user: (orgId, userId) => `org:${orgId}:user:${userId}`,
      session: (sessionId) => `session:${sessionId}`,
      workflow: (orgId, workflowId) => `org:${orgId}:workflow:${workflowId}`,
      cache: (orgId, key) => `org:${orgId}:cache:${key}`,
      analytics: (orgId) => `org:${orgId}:analytics`,
      events: (orgId) => `org:${orgId}:events`
    };
  }

  /**
   * Optimized org-scoped operations
   */
  async getOrgData(orgId, key, defaultValue = null) {
    try {
      const orgKey = this.keyPatterns.cache(orgId, key);
      const result = await this.redis.get(orgKey);
      
      return result ? JSON.parse(result) : defaultValue;
    } catch (error) {
      this.logger.error(`Failed to get org data: ${orgId}:${key}`, error);
      return defaultValue;
    }
  }

  async setOrgData(orgId, key, value, ttl = 3600) {
    try {
      const orgKey = this.keyPatterns.cache(orgId, key);
      const serialized = JSON.stringify(value);
      
      if (ttl > 0) {
        await this.redis.setEx(orgKey, ttl, serialized);
      } else {
        await this.redis.set(orgKey, serialized);
      }
      
      return true;
    } catch (error) {
      this.logger.error(`Failed to set org data: ${orgId}:${key}`, error);
      return false;
    }
  }

  /**
   * Optimized workflow state management
   */
  async getWorkflowState(orgId, workflowId) {
    const key = this.keyPatterns.workflow(orgId, workflowId);
    const state = await this.redis.hgetall(key);
    
    // Convert Redis hash back to object with proper types
    const result = {};
    for (const [field, value] of Object.entries(state)) {
      try {
        result[field] = JSON.parse(value);
      } catch {
        result[field] = value; // Keep as string if not JSON
      }
    }
    
    return result;
  }

  async updateWorkflowState(orgId, workflowId, updates) {
    const key = this.keyPatterns.workflow(orgId, workflowId);
    const pipeline = this.redis.pipeline();
    
    // Convert values to JSON strings for Redis hash
    for (const [field, value] of Object.entries(updates)) {
      pipeline.hset(key, field, JSON.stringify(value));
    }
    
    // Set expiration (workflows shouldn't live forever)
    pipeline.expire(key, 86400); // 24 hours
    
    await pipeline.exec();
  }

  /**
   * Optimized session management
   */
  async getSession(sessionId) {
    const key = this.keyPatterns.session(sessionId);
    const session = await this.redis.get(key);
    
    return session ? JSON.parse(session) : null;
  }

  async setSession(sessionId, sessionData, ttl = 3600) {
    const key = this.keyPatterns.session(sessionId);
    await this.redis.setEx(key, ttl, JSON.stringify(sessionData));
  }

  async extendSession(sessionId, ttl = 3600) {
    const key = this.keyPatterns.session(sessionId);
    await this.redis.expire(key, ttl);
  }

  /**
   * Real-time analytics with Redis streams
   */
  async recordEvent(orgId, eventType, eventData) {
    const streamKey = this.keyPatterns.events(orgId);
    
    await this.redis.xadd(
      streamKey,
      '*', // Auto-generate ID
      'type', eventType,
      'data', JSON.stringify(eventData),
      'timestamp', Date.now()
    );
    
    // Trim stream to keep only recent events
    await this.redis.xtrim(streamKey, 'MAXLEN', '~', 10000);
  }

  async getRecentEvents(orgId, count = 100) {
    const streamKey = this.keyPatterns.events(orgId);
    
    const events = await this.redis.xrevrange(streamKey, '+', '-', 'COUNT', count);
    
    return events.map(([id, fields]) => {
      const event = { id };
      for (let i = 0; i < fields.length; i += 2) {
        const key = fields[i];
        const value = fields[i + 1];
        
        if (key === 'data') {
          event[key] = JSON.parse(value);
        } else if (key === 'timestamp') {
          event[key] = parseInt(value);
        } else {
          event[key] = value;
        }
      }
      return event;
    });
  }

  /**
   * Cross-org analytics aggregation
   */
  async incrementOrgMetric(orgId, metric, value = 1) {
    const analyticsKey = this.keyPatterns.analytics(orgId);
    const globalKey = 'global:analytics';
    
    const pipeline = this.redis.pipeline();
    pipeline.hincrby(analyticsKey, metric, value);
    pipeline.hincrby(globalKey, metric, value);
    pipeline.expire(analyticsKey, 604800); // 7 days
    
    await pipeline.exec();
  }

  async getOrgMetrics(orgId) {
    const analyticsKey = this.keyPatterns.analytics(orgId);
    const metrics = await this.redis.hgetall(analyticsKey);
    
    // Convert string values back to numbers
    const result = {};
    for (const [key, value] of Object.entries(metrics)) {
      result[key] = parseInt(value) || 0;
    }
    
    return result;
  }

  async getGlobalMetrics() {
    const metrics = await this.redis.hgetall('global:analytics');
    
    const result = {};
    for (const [key, value] of Object.entries(metrics)) {
      result[key] = parseInt(value) || 0;
    }
    
    return result;
  }

  /**
   * Optimized batch operations
   */
  startBatch() {
    this.pipeline = this.redis.pipeline();
    this.pipelineOperations = 0;
  }

  addToBatch(operation, ...args) {
    if (!this.pipeline) {
      throw new Error('Batch not started. Call startBatch() first.');
    }
    
    this.pipeline[operation](...args);
    this.pipelineOperations++;
  }

  async executeBatch() {
    if (!this.pipeline) {
      throw new Error('No batch to execute.');
    }
    
    try {
      const results = await this.pipeline.exec();
      return results;
    } finally {
      this.pipeline = null;
      this.pipelineOperations = 0;
    }
  }

  /**
   * Pub/Sub for real-time updates
   */
  async publishOrgEvent(orgId, event, data) {
    const channel = `org:${orgId}:events`;
    await this.pubsub.publish(channel, JSON.stringify({ event, data, timestamp: Date.now() }));
  }

  async subscribeToOrgEvents(orgId, callback) {
    const channel = `org:${orgId}:events`;
    await this.pubsub.subscribe(channel);
    
    this.pubsub.on('message', (receivedChannel, message) => {
      if (receivedChannel === channel) {
        try {
          const parsed = JSON.parse(message);
          callback(parsed);
        } catch (error) {
          this.logger.error('Failed to parse pub/sub message:', error);
        }
      }
    });
  }

  /**
   * Cache invalidation patterns
   */
  async invalidateOrgCache(orgId, pattern = '*') {
    const keys = await this.redis.keys(this.keyPatterns.cache(orgId, pattern));
    
    if (keys.length > 0) {
      await this.redis.del(...keys);
    }
    
    return keys.length;
  }

  async invalidateUserCache(orgId, userId) {
    const userPattern = this.keyPatterns.user(orgId, userId) + ':*';
    const keys = await this.redis.keys(userPattern);
    
    if (keys.length > 0) {
      await this.redis.del(...keys);
    }
    
    return keys.length;
  }

  /**
   * Health check and statistics
   */
  async getStats() {
    try {
      const info = await this.redis.info('memory');
      const keyspace = await this.redis.info('keyspace');
      
      return {
        connected: true,
        memory: this.parseRedisInfo(info),
        keyspace: this.parseRedisInfo(keyspace),
        pipelineOperations: this.pipelineOperations
      };
    } catch (error) {
      return {
        connected: false,
        error: error.message
      };
    }
  }

  parseRedisInfo(info) {
    const result = {};
    const lines = info.split('\r\n');
    
    for (const line of lines) {
      if (line.includes(':')) {
        const [key, value] = line.split(':');
        result[key] = isNaN(value) ? value : Number(value);
      }
    }
    
    return result;
  }

  /**
   * Cleanup expired data
   */
  async cleanup() {
    // Clean up expired sessions
    const sessionKeys = await this.redis.keys('session:*');
    let expiredSessions = 0;
    
    for (const key of sessionKeys) {
      const ttl = await this.redis.ttl(key);
      if (ttl === -1) { // No expiration set
        await this.redis.expire(key, 3600); // Set default 1 hour expiration
      } else if (ttl === -2) { // Key doesn't exist
        expiredSessions++;
      }
    }
    
    this.logger.info(`Cleanup completed. Expired sessions: ${expiredSessions}`);
  }
}