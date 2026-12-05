// src/services/BusinessServiceRegistry.js
import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';

export class BusinessServiceRegistry extends EventEmitter {
  constructor(redisClient, orgRegistry, config = {}) {
    super();
    
    this.redisClient = redisClient;
    this.orgRegistry = orgRegistry;
    this.config = {
      keyPrefix: 'business_service',
      defaultTtl: 3600, // 1 hour
      ...config
    };
    
    // Generate readable unique service registry instance ID  
    this.serviceId = `BSR001_${Date.now().toString().slice(-6)}_${Math.random().toString(36).substring(2, 4).toUpperCase()}`;
    
    this.logger = new Logger('BusinessServiceRegistry');
    this.initialized = false;
  }
  
  async initialize() {
    this.logger.info('Initializing Business Service Registry with Redis persistence...');
    
    try {
      if (!this.redisClient) {
        throw new Error('Redis client required for business service registry');
      }
      
      if (!this.orgRegistry) {
        throw new Error('OrgRegistry required for business service registry');
      }
      
      // Test Redis connection
      await this.redisClient.ping();
      
      // Load existing registry stats from Redis
      await this.loadFromRedis();
      
      this.initialized = true;
      this.logger.info('Business Service Registry initialized with Redis persistence');
      
    } catch (error) {
      this.logger.error('Failed to initialize business service registry:', error);
      throw error;
    }
  }
  
  /**
   * Load registry stats from Redis
   */
  async loadFromRedis() {
    try {
      const stats = await this.getStats();
      this.logger.info(`Loaded business service registry from Redis: ${stats.totalEntries} cached entries across ${stats.uniqueOrgs} orgs`);
    } catch (error) {
      this.logger.warn('No existing business service registry data in Redis, starting fresh');
    }
  }
  
  /**
   * Generate cache key for org-scoped business service data
   */
  generateCacheKey(orgId, serviceType, subKey = '') {
    const baseKey = `${this.config.keyPrefix}:${orgId}:${this.serviceId}:${serviceType}`;
    return subKey ? `${baseKey}:${subKey}` : baseKey;
  }
  
  /**
   * Cache business service metadata for an organization
   */
  async cacheServiceMetadata(orgId, serviceType, data, options = {}) {
    // Check org registration with fallback
    let isRegistered = false;
    try {
      isRegistered = await this.orgRegistry.isRegistered(orgId);
    } catch (error) {
      this.logger.warn(`Error checking org registration for ${orgId}, proceeding with caching:`, error);
      // If registration check fails, assume registered and continue
      isRegistered = true;
    }
    
    if (!isRegistered) {
      this.logger.warn(`Organization ${orgId} not found in org registry, attempting auto-registration`);
      try {
        await this.orgRegistry.autoRegisterOrg(orgId, { source: 'business_service_cache' });
        this.logger.info(`Auto-registered org ${orgId} for business service caching`);
      } catch (regError) {
        this.logger.error(`Failed to auto-register org ${orgId}:`, regError);
        // Continue with caching anyway - org may exist but registration check is broken
      }
    }
    
    // Check if caching is enabled for this org (with fallback to allow caching)
    let isCacheEnabled = false;
    try {
      isCacheEnabled = await this.isCachingEnabledForOrg(orgId, serviceType);
    } catch (error) {
      this.logger.warn(`Error checking cache policy for ${orgId}, defaulting to enabled:`, error);
      isCacheEnabled = true; // Default to enabled when policy check fails
    }
    
    if (!isCacheEnabled) {
      this.logger.debug(`Caching disabled for org ${orgId} service ${serviceType}`);
      return false;
    }
    
    const cacheKey = this.generateCacheKey(orgId, serviceType, options.subKey);
    const ttl = options.ttl || this.config.defaultTtl;
    
    const cacheEntry = {
      orgId,
      serviceType,
      data,
      cachedAt: new Date().toISOString(),
      ttl,
      metadata: {
        version: options.version || '1.0',
        source: options.source || 'unknown',
        ...options.metadata
      }
    };
    
    try {
      await this.redisClient.set(cacheKey, JSON.stringify(cacheEntry), { EX: ttl });
      
      this.logger.debug(`Cached business service data: ${serviceType} for org ${orgId}`, {
        cacheKey,
        dataSize: JSON.stringify(data).length,
        ttl
      });
      
      this.emit('service:cached', { orgId, serviceType, cacheKey, size: JSON.stringify(data).length });
      return true;
      
    } catch (error) {
      this.logger.error(`Failed to cache service data for ${orgId}:${serviceType}:`, error);
      throw error;
    }
  }
  
  /**
   * Retrieve cached business service metadata
   */
  async getCachedServiceMetadata(orgId, serviceType, subKey = '') {
    const cacheKey = this.generateCacheKey(orgId, serviceType, subKey);
    
    try {
      const cachedData = await this.redisClient.get(cacheKey);
      if (!cachedData) {
        return null;
      }
      
      const cacheEntry = JSON.parse(cachedData);
      
      this.logger.debug(`Retrieved cached service data: ${serviceType} for org ${orgId}`, {
        cacheKey,
        cachedAt: cacheEntry.cachedAt,
        age: Date.now() - new Date(cacheEntry.cachedAt).getTime()
      });
      
      this.emit('service:retrieved', { orgId, serviceType, cacheKey });
      return cacheEntry;
      
    } catch (error) {
      this.logger.error(`Failed to retrieve cached service data for ${orgId}:${serviceType}:`, error);
      return null;
    }
  }
  
  /**
   * Check if caching is enabled for this org and service type
   */
  async isCachingEnabledForOrg(orgId, serviceType) {
    try {
      const orgPolicy = await this.orgRegistry.getOrgPolicy(orgId);
      
      // Check general business service cache setting
      if (!orgPolicy.businessServiceCache) {
        return false;
      }
      
      // Check service-specific cache settings
      const serviceSettings = orgPolicy.serviceSettings || {};
      const serviceCacheSettings = serviceSettings[serviceType];
      
      if (serviceCacheSettings && serviceCacheSettings.cacheEnabled === false) {
        return false;
      }
      
      return true;
      
    } catch (error) {
      this.logger.warn(`Error checking cache policy for ${orgId}:${serviceType}:`, error);
      return false;
    }
  }
  
  /**
   * Invalidate cached data for org and service type
   */
  async invalidateServiceCache(orgId, serviceType, subKey = '') {
    const pattern = subKey 
      ? this.generateCacheKey(orgId, serviceType, subKey)
      : `${this.generateCacheKey(orgId, serviceType)}*`;
    
    try {
      const keys = await this.redisClient.keys(pattern);
      if (keys.length > 0) {
        await this.redisClient.del(keys);
        this.logger.info(`Invalidated ${keys.length} cache entries for ${orgId}:${serviceType}`);
        this.emit('cache:invalidated', { orgId, serviceType, keysInvalidated: keys.length });
      }
      
      return keys.length;
      
    } catch (error) {
      this.logger.error(`Failed to invalidate cache for ${orgId}:${serviceType}:`, error);
      throw error;
    }
  }
  
  /**
   * Invalidate all cached data for an organization
   */
  async invalidateOrgCache(orgId) {
    const pattern = `${this.config.keyPrefix}:${orgId}:*`;
    
    try {
      const keys = await this.redisClient.keys(pattern);
      if (keys.length > 0) {
        await this.redisClient.del(keys);
        this.logger.info(`Invalidated ${keys.length} cache entries for org ${orgId}`);
        this.emit('org:cache:invalidated', { orgId, keysInvalidated: keys.length });
      }
      
      return keys.length;
      
    } catch (error) {
      this.logger.error(`Failed to invalidate org cache for ${orgId}:`, error);
      throw error;
    }
  }
  
  /**
   * Get all cached service types for an organization
   */
  async getOrgServiceTypes(orgId) {
    const pattern = `${this.config.keyPrefix}:${orgId}:*`;
    
    try {
      const keys = await this.redisClient.keys(pattern);
      const serviceTypes = new Set();
      
      keys.forEach(key => {
        const parts = key.split(':');
        if (parts.length >= 4) {
          serviceTypes.add(parts[3]); // service type is 4th part
        }
      });
      
      return Array.from(serviceTypes);
      
    } catch (error) {
      this.logger.error(`Failed to get service types for org ${orgId}:`, error);
      return [];
    }
  }
  
  /**
   * Get registry statistics
   */
  async getStats() {
    const pattern = `${this.config.keyPrefix}:*`;
    
    try {
      const keys = await this.redisClient.keys(pattern);
      const orgIds = new Set();
      const serviceTypes = new Set();
      
      keys.forEach(key => {
        const parts = key.split(':');
        if (parts.length >= 4) {
          orgIds.add(parts[2]); // org ID is 3rd part
          serviceTypes.add(parts[3]); // service type is 4th part
        }
      });
      
      return {
        totalEntries: keys.length,
        uniqueOrgs: orgIds.size,
        serviceTypes: Array.from(serviceTypes),
        serviceTypeCount: serviceTypes.size
      };
      
    } catch (error) {
      this.logger.error('Failed to get business service registry stats:', error);
      return {
        totalEntries: 0,
        uniqueOrgs: 0,
        serviceTypes: [],
        serviceTypeCount: 0
      };
    }
  }
  
  /**
   * Bulk cache operation for multiple service entries
   */
  async bulkCacheServiceMetadata(orgId, entries) {
    if (!await this.orgRegistry.isRegistered(orgId)) {
      throw new Error(`Organization ${orgId} not registered in org registry`);
    }
    
    const results = [];
    
    for (const entry of entries) {
      try {
        const success = await this.cacheServiceMetadata(
          orgId, 
          entry.serviceType, 
          entry.data, 
          entry.options || {}
        );
        results.push({ serviceType: entry.serviceType, success });
      } catch (error) {
        this.logger.error(`Bulk cache failed for ${orgId}:${entry.serviceType}:`, error);
        results.push({ serviceType: entry.serviceType, success: false, error: error.message });
      }
    }
    
    return results;
  }
  
  /**
   * Health check for business service registry
   */
  async healthCheck() {
    try {
      // Test Redis connection
      await this.redisClient.ping();
      
      // Get stats
      const stats = await this.getStats();
      
      // Test a simple cache operation
      const testKey = this.generateCacheKey('health-check', 'test');
      const testData = { timestamp: Date.now() };
      
      await this.redisClient.set(testKey, JSON.stringify(testData), { EX: 10 });
      const retrieved = await this.redisClient.get(testKey);
      await this.redisClient.del(testKey);
      
      const testSuccess = retrieved && JSON.parse(retrieved).timestamp === testData.timestamp;
      
      return {
        status: 'healthy',
        redis: {
          connected: true,
          testWrite: true,
          testRead: testSuccess
        },
        stats,
        initialized: this.initialized
      };
      
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error.message,
        redis: {
          connected: false,
          testWrite: false,
          testRead: false
        },
        initialized: this.initialized
      };
    }
  }
}