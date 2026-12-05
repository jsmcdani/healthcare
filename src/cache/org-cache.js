// cache/org-cache.js
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class OrgCacheManager {
  constructor(redisClient, config = {}) {
    this.redis = redisClient;
    this.logger = new Logger('OrgCache');
    this.config = {
      keyPrefix: config.keyPrefix || 'org:',
      defaultTTL: config.defaultTTL || 3600,
      maxRetries: config.maxRetries || 3,
      retryDelay: config.retryDelay || 100
    };
  }
  
  generateKey(orgId, key) {
    return `${this.config.keyPrefix}${orgId}:${key}`;
  }
  
  async setOrgConfig(orgId, config, ttl) {
    const cacheKey = this.generateKey(orgId, 'config');
    const cacheTTL = ttl || this.config.defaultTTL;
    
    try {
      const configData = {
        ...config,
        lastUpdated: new Date().toISOString(),
        orgId
      };
      
      await this.redis.setEx(cacheKey, cacheTTL, JSON.stringify(configData));
      
      this.logger.debug('Org config cached', { orgId, key: cacheKey });
      return true;
      
    } catch (error) {
      this.logger.error('Failed to cache org config:', error, { orgId });
      return false;
    }
  }
  
  async getOrgConfig(orgId) {
    const cacheKey = this.generateKey(orgId, 'config');
    
    try {
      const cached = await this.redis.get(cacheKey);
      
      if (cached) {
        const config = JSON.parse(cached);
        this.logger.debug('Org config cache hit', { orgId });
        return config;
      }
      
      this.logger.debug('Org config cache miss', { orgId });
      return null;
      
    } catch (error) {
      this.logger.error('Failed to get org config from cache:', error, { orgId });
      return null;
    }
  }
  
  async setSalesforceMetadata(orgId, objectType, metadata, ttl) {
    const cacheKey = this.generateKey(orgId, `sf:metadata:${objectType}`);
    const cacheTTL = ttl || 86400;
    
    try {
      const metadataData = {
        metadata,
        cachedAt: new Date().toISOString(),
        objectType,
        orgId
      };
      
      await this.redis.setEx(cacheKey, cacheTTL, JSON.stringify(metadataData));
      
      this.logger.debug('SF metadata cached', { orgId, objectType });
      return true;
      
    } catch (error) {
      this.logger.error('Failed to cache SF metadata:', error, { orgId, objectType });
      return false;
    }
  }
  
  async getSalesforceMetadata(orgId, objectType) {
    const cacheKey = this.generateKey(orgId, `sf:metadata:${objectType}`);
    
    try {
      const cached = await this.redis.get(cacheKey);
      
      if (cached) {
        const data = JSON.parse(cached);
        this.logger.debug('SF metadata cache hit', { orgId, objectType });
        return data.metadata;
      }
      
      return null;
      
    } catch (error) {
      this.logger.error('Failed to get SF metadata from cache:', error, { orgId, objectType });
      return null;
    }
  }
  
  async setSalesforceQuery(orgId, queryHash, result, ttl) {
    const cacheKey = this.generateKey(orgId, `sf:query:${queryHash}`);
    const cacheTTL = ttl || 300;
    
    try {
      const queryData = {
        result,
        cachedAt: new Date().toISOString(),
        queryHash,
        orgId,
        recordCount: result.records ? result.records.length : 0
      };
      
      await this.redis.setEx(cacheKey, cacheTTL, JSON.stringify(queryData));
      
      this.logger.debug('SF query cached', { 
        orgId, 
        queryHash: queryHash.substring(0, 8),
        recordCount: queryData.recordCount
      });
      
      return true;
      
    } catch (error) {
      this.logger.error('Failed to cache SF query:', error, { orgId, queryHash });
      return false;
    }
  }
  
  async getSalesforceQuery(orgId, queryHash) {
    const cacheKey = this.generateKey(orgId, `sf:query:${queryHash}`);
    
    try {
      const cached = await this.redis.get(cacheKey);
      
      if (cached) {
        const data = JSON.parse(cached);
        this.logger.debug('SF query cache hit', { 
          orgId, 
          queryHash: queryHash.substring(0, 8),
          recordCount: data.recordCount
        });
        return data.result;
      }
      
      return null;
      
    } catch (error) {
      this.logger.error('Failed to get SF query from cache:', error, { orgId, queryHash });
      return null;
    }
  }
  
  async setLogAnalysis(orgId, logId, analysis, ttl) {
    const cacheKey = this.generateKey(orgId, `log:analysis:${logId}`);
    const cacheTTL = ttl || 3600;
    
    try {
      const analysisData = {
        analysis,
        cachedAt: new Date().toISOString(),
        logId,
        orgId
      };
      
      await this.redis.setEx(cacheKey, cacheTTL, JSON.stringify(analysisData));
      
      this.logger.debug('Log analysis cached', { orgId, logId });
      return true;
      
    } catch (error) {
      this.logger.error('Failed to cache log analysis:', error, { orgId, logId });
      return false;
    }
  }
  
  async getLogAnalysis(orgId, logId) {
    const cacheKey = this.generateKey(orgId, `log:analysis:${logId}`);
    
    try {
      const cached = await this.redis.get(cacheKey);
      
      if (cached) {
        const data = JSON.parse(cached);
        this.logger.debug('Log analysis cache hit', { orgId, logId });
        return data.analysis;
      }
      
      return null;
      
    } catch (error) {
      this.logger.error('Failed to get log analysis from cache:', error, { orgId, logId });
      return null;
    }
  }
  
  async setOrgSession(orgId, sessionId, sessionData, ttl) {
    const cacheKey = this.generateKey(orgId, `session:${sessionId}`);
    const cacheTTL = ttl || 3600;
    
    try {
      const sessionInfo = {
        ...sessionData,
        sessionId,
        orgId,
        lastAccess: new Date().toISOString()
      };
      
      await this.redis.setEx(cacheKey, cacheTTL, JSON.stringify(sessionInfo));
      
      this.logger.debug('Org session cached', { orgId, sessionId });
      return true;
      
    } catch (error) {
      this.logger.error('Failed to cache org session:', error, { orgId, sessionId });
      return false;
    }
  }
  
  async getOrgSession(orgId, sessionId) {
    const cacheKey = this.generateKey(orgId, `session:${sessionId}`);
    
    try {
      const cached = await this.redis.get(cacheKey);
      
      if (cached) {
        const sessionData = JSON.parse(cached);
        this.logger.debug('Org session cache hit', { orgId, sessionId });
        return sessionData;
      }
      
      return null;
      
    } catch (error) {
      this.logger.error('Failed to get org session from cache:', error, { orgId, sessionId });
      return null;
    }
  }
  
  async invalidateOrgCache(orgId, pattern) {
    const searchPattern = pattern ? 
      this.generateKey(orgId, pattern) : 
      this.generateKey(orgId, '*');
    
    try {
      const keys = await this.redis.keys(searchPattern);
      
      if (keys.length > 0) {
        await this.redis.del(...keys);
        this.logger.info('Org cache invalidated', { 
          orgId, 
          pattern, 
          keysDeleted: keys.length 
        });
      }
      
      return keys.length;
      
    } catch (error) {
      this.logger.error('Failed to invalidate org cache:', error, { orgId, pattern });
      return 0;
    }
  }
  
  async getOrgCacheStats(orgId) {
    const basePattern = this.generateKey(orgId, '*');
    
    try {
      const keys = await this.redis.keys(basePattern);
      const stats = {
        totalKeys: keys.length,
        keysByType: {}
      };
      
      for (const key of keys) {
        const keyParts = key.split(':');
        const keyType = keyParts[2] || 'unknown';
        
        if (!stats.keysByType[keyType]) {
          stats.keysByType[keyType] = 0;
        }
        stats.keysByType[keyType]++;
      }
      
      return stats;
      
    } catch (error) {
      this.logger.error('Failed to get org cache stats:', error, { orgId });
      return { totalKeys: 0, keysByType: {} };
    }
  }
  
  async deleteOrgSession(orgId, sessionId) {
    const cacheKey = this.generateKey(orgId, `session:${sessionId}`);
    
    try {
      const result = await this.redis.del(cacheKey);
      this.logger.debug('Org session deleted', { orgId, sessionId, deleted: result > 0 });
      return result > 0;
      
    } catch (error) {
      this.logger.error('Failed to delete org session:', error, { orgId, sessionId });
      return false;
    }
  }
  
  async getAllOrgSessions(orgId) {
    const sessionPattern = this.generateKey(orgId, 'session:*');
    
    try {
      const keys = await this.redis.keys(sessionPattern);
      const sessions = [];
      
      for (const key of keys) {
        const sessionData = await this.redis.get(key);
        if (sessionData) {
          sessions.push(JSON.parse(sessionData));
        }
      }
      
      return sessions;
      
    } catch (error) {
      this.logger.error('Failed to get org sessions:', error, { orgId });
      return [];
    }
  }
}