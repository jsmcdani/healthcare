// src/cache/user-cache.js
import crypto from 'crypto';
import { Logger } from '../utils/logger.js';
import { CacheError } from '../utils/errors.js';

export class UserCacheManager {
  constructor(redisClient, config = {}) {
    this.redis = redisClient;
    this.logger = new Logger('UserCache');
    this.config = {
      ttl: {
        user: config.ttl?.user || 600,           // 10 minutes
        generated: config.ttl?.generated || 7200, // 2 hours
        query: config.ttl?.query || 600,         // 10 minutes
        analysis: config.ttl?.analysis || 1800    // 30 minutes
      },
      ...config
    };
  }
  
  // Generate cache key with user, org, and request context
  generateCacheKey(userId, orgId, requestType, params, sessionContext = {}) {
    const keyData = {
      userId,
      orgId,
      requestType,
      params,
      // Include last 5 messages for context awareness
      recentContext: sessionContext.messages?.slice(-5).map(m => ({
        role: m.role,
        content: m.content?.substring(0, 100) // First 100 chars only
      })) || []
    };
    
    const hash = crypto
      .createHash('sha256')
      .update(JSON.stringify(keyData))
      .digest('hex')
      .substring(0, 16);
    
    return `org:${orgId}:user:${userId}:${requestType}:${hash}`;
  }
  
  // Get cached response
  async getCachedResponse(userId, orgId, requestType, params, sessionContext = {}) {
    const cacheKey = this.generateCacheKey(userId, orgId, requestType, params, sessionContext);
    
    try {
      const cached = await this.redis.getJSON(cacheKey);
      
      if (cached) {
        // Update hit statistics
        await this.incrementStat(orgId, userId, 'cache_hits');
        
        this.logger.debug('Cache hit', {
          userId,
          orgId,
          requestType,
          cacheKey
        });
        
        return {
          ...cached,
          fromCache: true,
          cachedAt: cached.timestamp,
          cacheKey
        };
      }
      
      // Update miss statistics
      await this.incrementStat(orgId, userId, 'cache_misses');
      
      return null;
      
    } catch (error) {
      this.logger.error('Cache get error:', error);
      return null;
    }
  }
  
  // Set cached response
  async setCachedResponse(userId, orgId, requestType, params, sessionContext, response) {
    const cacheKey = this.generateCacheKey(userId, orgId, requestType, params, sessionContext);
    const ttl = this.config.ttl[requestType] || this.config.ttl.user;
    
    const cacheData = {
      response,
      timestamp: new Date().toISOString(),
      requestType,
      userId,
      orgId,
      sessionId: sessionContext.sessionId,
      ttl
    };
    
    try {
      await this.redis.setJSON(cacheKey, cacheData, ttl);
      
      this.logger.debug('Response cached', {
        userId,
        orgId,
        requestType,
        cacheKey,
        ttl
      });
      
    } catch (error) {
      this.logger.error('Cache set error:', error);
      // Don't throw - caching failures shouldn't break the app
    }
  }
  
  // Get cache statistics
  async getCacheStats(orgId, userId = null) {
    const stats = {
      orgId,
      userId,
      hits: 0,
      misses: 0,
      hitRate: 0
    };
    
    try {
      if (userId) {
        stats.hits = parseInt(await this.redis.get(`stats:${orgId}:${userId}:cache_hits`) || '0');
        stats.misses = parseInt(await this.redis.get(`stats:${orgId}:${userId}:cache_misses`) || '0');
      }
      
      // Calculate hit rate
      const total = stats.hits + stats.misses;
      stats.hitRate = total > 0 ? (stats.hits / total * 100).toFixed(2) + '%' : '0%';
      
      return stats;
      
    } catch (error) {
      this.logger.error('Failed to get cache stats:', error);
      return stats;
    }
  }
  
  // Increment statistics
  async incrementStat(orgId, userId, stat) {
    const key = `stats:${orgId}:${userId}:${stat}`;
    try {
      await this.redis.incr(key);
      await this.redis.expire(key, 86400 * 7); // Keep stats for 7 days
    } catch (error) {
      this.logger.error('Failed to increment stat:', error);
    }
  }
}