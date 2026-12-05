/**
 * BusinessServiceRegistry → UniversalEntityRegistry Adapter
 *
 * Backward-compatible wrapper that:
 * - Uses Redis for fast caching (existing behavior)
 * - Stores service metadata in UER for queryability (new capability)
 * - Keeps API identical - zero breaking changes
 */

import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';

export class BusinessServiceRegistryAdapter extends EventEmitter {
  constructor(entityRegistry, redisClient, orgRegistry, config = {}) {
    super();

    this.entityRegistry = entityRegistry;
    this.redisClient = redisClient;
    this.orgRegistry = orgRegistry;
    this.config = {
      keyPrefix: 'business_service',
      defaultTtl: 3600,
      ...config
    };

    this.serviceId = `BSR001_${Date.now().toString().slice(-6)}_${Math.random().toString(36).substring(2, 4).toUpperCase()}`;
    this.logger = new Logger('BusinessServiceRegistry');
    this.initialized = false;
  }

  async initialize() {
    this.logger.info('Initializing Business Service Registry (UER-backed)...');

    try {
      if (!this.entityRegistry) {
        throw new Error('UniversalEntityRegistry required');
      }
      if (!this.redisClient) {
        throw new Error('Redis client required');
      }
      if (!this.orgRegistry) {
        throw new Error('OrgRegistry required');
      }

      // Test Redis connection
      await this.redisClient.ping();

      this.initialized = true;
      this.logger.info('✅ Business Service Registry initialized (UER-backed)');

    } catch (error) {
      this.logger.error('Failed to initialize business service registry:', error);
      throw error;
    }
  }

  async loadFromRedis() {
    try {
      const stats = await this.getStats();
      this.logger.info(`Loaded business service registry: ${stats.totalEntries} cached entries across ${stats.uniqueOrgs} orgs`);
    } catch (error) {
      this.logger.warn('No existing data, starting fresh');
    }
  }

  generateCacheKey(orgId, serviceType, subKey = '') {
    const baseKey = `${this.config.keyPrefix}:${orgId}:${this.serviceId}:${serviceType}`;
    return subKey ? `${baseKey}:${subKey}` : baseKey;
  }

  /**
   * Cache service metadata (dual storage: Redis + UER)
   */
  async cacheServiceMetadata(orgId, serviceType, data, options = {}) {
    // Check org registration
    let isRegistered = false;
    try {
      isRegistered = await this.orgRegistry.isRegistered(orgId);
    } catch (error) {
      this.logger.warn(`Error checking org registration for ${orgId}, proceeding:`, error);
      isRegistered = true;
    }

    if (!isRegistered) {
      try {
        await this.orgRegistry.autoRegisterOrg(orgId, { source: 'business_service_cache' });
      } catch (error) {
        // Continue anyway
      }
    }

    // Check caching enabled
    let isCacheEnabled = false;
    try {
      isCacheEnabled = await this.isCachingEnabledForOrg(orgId, serviceType);
    } catch (error) {
      isCacheEnabled = true; // Default to enabled
    }

    if (!isCacheEnabled) {
      this.logger.debug(`Caching disabled for org ${orgId}, service ${serviceType}`);
      return { cached: false, reason: 'caching_disabled' };
    }

    const {
      ttl = this.config.defaultTtl,
      subKey = '',
      metadata = {}
    } = options;

    const cacheKey = this.generateCacheKey(orgId, serviceType, subKey);
    const cacheData = {
      orgId,
      serviceType,
      subKey,
      data,
      metadata,
      cachedAt: new Date().toISOString(),
      ttl
    };

    try {
      // Store in Redis (fast cache)
      await this.redisClient.setEx(cacheKey, ttl, JSON.stringify(cacheData));

      // Store metadata in UER (queryable)
      const serviceId = `service:business:${orgId}:${serviceType}${subKey ? ':' + subKey : ''}`;

      try {
        const existing = await this.entityRegistry.get('service', serviceId);
        if (existing) {
          await this.entityRegistry.update('service', serviceId, {
            metadata: {
              ...existing.metadata,
              lastCached: new Date().toISOString(),
              cacheKey,
              ...metadata
            }
          });
        } else {
          await this.entityRegistry.create('service', {
            id: serviceId,
            name: `${serviceType}${subKey ? ' - ' + subKey : ''}`,
            category: 'business',
            capabilities: [`business:${serviceType}`],
            config: { ttl },
            metadata: {
              orgId,
              serviceType,
              subKey,
              cacheKey,
              cachedAt: cacheData.cachedAt,
              ...metadata
            },
            status: 'active'
          });
        }
      } catch (uerError) {
        // UER storage failed, but Redis succeeded - log and continue
        this.logger.warn(`Failed to store service metadata in UER: ${uerError.message}`);
      }

      this.emit('service:cached', { orgId, serviceType, subKey });

      return {
        cached: true,
        cacheKey,
        ttl,
        expiresAt: new Date(Date.now() + ttl * 1000).toISOString()
      };

    } catch (error) {
      this.logger.error(`Failed to cache service metadata for ${orgId}/${serviceType}:`, error);
      throw error;
    }
  }

  /**
   * Get cached service metadata
   */
  async getCachedServiceMetadata(orgId, serviceType, subKey = '') {
    const cacheKey = this.generateCacheKey(orgId, serviceType, subKey);

    try {
      const cachedData = await this.redisClient.get(cacheKey);

      if (!cachedData) {
        return null;
      }

      const parsed = JSON.parse(cachedData);
      this.emit('service:cache_hit', { orgId, serviceType, subKey });

      return {
        data: parsed.data,
        metadata: parsed.metadata,
        cachedAt: parsed.cachedAt,
        cacheKey
      };

    } catch (error) {
      this.logger.error(`Failed to get cached metadata for ${orgId}/${serviceType}:`, error);
      return null;
    }
  }

  /**
   * Check if caching enabled for org
   */
  async isCachingEnabledForOrg(orgId, serviceType) {
    try {
      const policy = await this.orgRegistry.getOrgPolicy(orgId);
      return policy.businessServiceCache !== false;
    } catch (error) {
      return true; // Default to enabled
    }
  }

  /**
   * Invalidate service cache
   */
  async invalidateServiceCache(orgId, serviceType, subKey = '') {
    const cacheKey = this.generateCacheKey(orgId, serviceType, subKey);

    try {
      await this.redisClient.del(cacheKey);
      this.emit('service:cache_invalidated', { orgId, serviceType, subKey });

      return { invalidated: true, cacheKey };

    } catch (error) {
      this.logger.error(`Failed to invalidate cache for ${orgId}/${serviceType}:`, error);
      throw error;
    }
  }

  /**
   * Invalidate all cache for org
   */
  async invalidateOrgCache(orgId) {
    const pattern = `${this.config.keyPrefix}:${orgId}:*`;

    try {
      const keys = await this.redisClient.keys(pattern);

      if (keys.length > 0) {
        await this.redisClient.del(...keys);
      }

      this.emit('org:cache_invalidated', { orgId, keysInvalidated: keys.length });

      return { invalidated: true, count: keys.length };

    } catch (error) {
      this.logger.error(`Failed to invalidate org cache for ${orgId}:`, error);
      throw error;
    }
  }

  /**
   * Get service types for org
   */
  async getOrgServiceTypes(orgId) {
    const pattern = `${this.config.keyPrefix}:${orgId}:*`;

    try {
      const keys = await this.redisClient.keys(pattern);
      const serviceTypes = new Set();

      for (const key of keys) {
        const parts = key.split(':');
        if (parts.length >= 4) {
          serviceTypes.add(parts[3]);
        }
      }

      return Array.from(serviceTypes);

    } catch (error) {
      this.logger.error(`Failed to get service types for ${orgId}:`, error);
      return [];
    }
  }

  /**
   * Get cache statistics
   */
  async getStats() {
    const pattern = `${this.config.keyPrefix}:*`;

    try {
      const keys = await this.redisClient.keys(pattern);
      const orgs = new Set();
      const serviceTypes = new Set();

      for (const key of keys) {
        const parts = key.split(':');
        if (parts.length >= 4) {
          orgs.add(parts[1]);
          serviceTypes.add(parts[3]);
        }
      }

      return {
        totalEntries: keys.length,
        uniqueOrgs: orgs.size,
        uniqueServiceTypes: serviceTypes.size,
        registryType: 'universal_entity_registry'
      };

    } catch (error) {
      this.logger.error('Failed to get stats:', error);
      return {
        totalEntries: 0,
        uniqueOrgs: 0,
        uniqueServiceTypes: 0,
        error: error.message
      };
    }
  }

  /**
   * Bulk cache service metadata
   */
  async bulkCacheServiceMetadata(orgId, entries) {
    const results = {
      successful: 0,
      failed: 0,
      errors: []
    };

    for (const entry of entries) {
      const { serviceType, data, options = {} } = entry;

      try {
        await this.cacheServiceMetadata(orgId, serviceType, data, options);
        results.successful++;
      } catch (error) {
        results.failed++;
        results.errors.push({
          serviceType,
          error: error.message
        });
      }
    }

    return results;
  }

  /**
   * Health check
   */
  async healthCheck() {
    const health = {
      status: 'healthy',
      checks: {}
    };

    try {
      // Check Redis
      await this.redisClient.ping();
      health.checks.redis = 'healthy';
    } catch (error) {
      health.checks.redis = 'unhealthy';
      health.status = 'degraded';
    }

    try {
      // Check UER
      if (this.entityRegistry && this.entityRegistry.initialized) {
        health.checks.entityRegistry = 'healthy';
      } else {
        health.checks.entityRegistry = 'not_initialized';
        health.status = 'degraded';
      }
    } catch (error) {
      health.checks.entityRegistry = 'unhealthy';
      health.status = 'degraded';
    }

    // Get stats
    try {
      const stats = await this.getStats();
      health.stats = stats;
    } catch (error) {
      health.stats = { error: error.message };
    }

    return health;
  }
}
