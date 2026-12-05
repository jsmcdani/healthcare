/**
 * ConfidenceCache
 *
 * Redis caching layer for confidence models and packs.
 * Implements TTL based on governance status.
 */

import { Logger } from '../../../utils/logger.js';

/**
 * TTL by governance status (in seconds)
 */
const TTL_BY_STATUS = {
  PUBLISHED: 86400 * 7,  // 7 days - stable, long cache
  APPROVED: 86400,       // 1 day - approved but not yet active
  PROPOSED: 3600,        // 1 hour - in review, may change
  DRAFT: 300             // 5 minutes - actively being edited
};

/**
 * Default TTL for items without governance status
 */
const DEFAULT_TTL = 3600; // 1 hour

export class ConfidenceCache {
  /**
   * @param {Object} redis - Redis client instance
   */
  constructor(redis) {
    this.redis = redis;
    this.logger = new Logger('ConfidenceCache');
  }

  /**
   * Key patterns for different cache entries
   */
  keys = {
    // Pack by tenant and version
    pack: (tenant, version) => `confPack:${tenant}:${version}`,

    // Model by tenant, modelId, and version
    model: (tenant, modelId, version) => `confModel:${tenant}:${modelId}:${version}`,

    // Active pack pointer (which version is currently active)
    activePointer: (tenant) => `confPack:${tenant}:active`,

    // Active registry pointer
    registry: (tenant) => `confRegistry:${tenant}:active`,

    // Model lookup by context (intentId, intentMode, decisionType)
    contextLookup: (tenant, intentId, intentMode, decisionType) => {
      const parts = ['confLookup', tenant];
      if (intentId) parts.push(`i:${intentId}`);
      if (intentMode) parts.push(`m:${intentMode}`);
      if (decisionType) parts.push(`d:${decisionType}`);
      return parts.join(':');
    }
  };

  /**
   * Get TTL for a given governance status
   */
  getTTL(status) {
    return TTL_BY_STATUS[status] || DEFAULT_TTL;
  }

  /**
   * Cache a confidence pack
   */
  async cachePack(tenant, pack) {
    if (!this.redis) {
      this.logger.warn('Redis not available, skipping cache');
      return;
    }

    const key = this.keys.pack(tenant, pack.pack.packVersion);
    const ttl = this.getTTL(pack.governance.status);

    try {
      await this.redis.setEx(key, ttl, JSON.stringify(pack));

      // Update active pointer if PUBLISHED
      if (pack.governance.status === 'PUBLISHED') {
        await this.redis.set(
          this.keys.activePointer(tenant),
          pack.pack.packVersion
        );

        // Also cache the registry for quick access
        await this.cacheRegistry(tenant, pack.pack.registryIndex);

        // Cache individual models
        for (const model of pack.pack.models) {
          await this.cacheModel(tenant, model);
        }
      }

      this.logger.debug(`Cached pack ${pack.pack.packId}:${pack.pack.packVersion} with TTL ${ttl}s`);

    } catch (error) {
      this.logger.error('Failed to cache pack', error);
      // Don't throw - caching is optional
    }
  }

  /**
   * Get the active pack for a tenant
   */
  async getActivePack(tenant) {
    if (!this.redis) return null;

    try {
      // Get active version pointer
      const activeVersion = await this.redis.get(this.keys.activePointer(tenant));
      if (!activeVersion) return null;

      // Get the pack
      const packJson = await this.redis.get(this.keys.pack(tenant, activeVersion));
      return packJson ? JSON.parse(packJson) : null;

    } catch (error) {
      this.logger.error('Failed to get active pack from cache', error);
      return null;
    }
  }

  /**
   * Get a specific pack version
   */
  async getPack(tenant, version) {
    if (!this.redis) return null;

    try {
      const packJson = await this.redis.get(this.keys.pack(tenant, version));
      return packJson ? JSON.parse(packJson) : null;

    } catch (error) {
      this.logger.error('Failed to get pack from cache', error);
      return null;
    }
  }

  /**
   * Cache a model definition
   */
  async cacheModel(tenant, model) {
    if (!this.redis) return;

    const key = this.keys.model(tenant, model.modelId, model.modelVersion);
    const ttl = TTL_BY_STATUS.PUBLISHED; // Models from published packs get long TTL

    try {
      await this.redis.setEx(key, ttl, JSON.stringify(model));
      this.logger.debug(`Cached model ${model.modelId}:${model.modelVersion}`);

    } catch (error) {
      this.logger.error('Failed to cache model', error);
    }
  }

  /**
   * Get a model from cache
   */
  async getModel(tenant, modelId, modelVersion) {
    if (!this.redis) return null;

    try {
      const key = this.keys.model(tenant, modelId, modelVersion);
      const modelJson = await this.redis.get(key);
      return modelJson ? JSON.parse(modelJson) : null;

    } catch (error) {
      this.logger.error('Failed to get model from cache', error);
      return null;
    }
  }

  /**
   * Cache the registry index
   */
  async cacheRegistry(tenant, registry) {
    if (!this.redis) return;

    const key = this.keys.registry(tenant);
    const ttl = TTL_BY_STATUS.PUBLISHED;

    try {
      await this.redis.setEx(key, ttl, JSON.stringify(registry));
      this.logger.debug(`Cached registry for tenant ${tenant}`);

    } catch (error) {
      this.logger.error('Failed to cache registry', error);
    }
  }

  /**
   * Get the active registry
   */
  async getRegistry(tenant) {
    if (!this.redis) return null;

    try {
      const key = this.keys.registry(tenant);
      const registryJson = await this.redis.get(key);
      return registryJson ? JSON.parse(registryJson) : null;

    } catch (error) {
      this.logger.error('Failed to get registry from cache', error);
      return null;
    }
  }

  /**
   * Cache a context-to-model lookup result
   */
  async cacheContextLookup(tenant, context, modelKey) {
    if (!this.redis) return;

    const key = this.keys.contextLookup(
      tenant,
      context.intentId,
      context.intentMode,
      context.decisionType
    );

    try {
      // Short TTL for lookups - registry may change
      await this.redis.setEx(key, 3600, JSON.stringify(modelKey));

    } catch (error) {
      this.logger.error('Failed to cache context lookup', error);
    }
  }

  /**
   * Get cached context lookup
   */
  async getContextLookup(tenant, context) {
    if (!this.redis) return null;

    const key = this.keys.contextLookup(
      tenant,
      context.intentId,
      context.intentMode,
      context.decisionType
    );

    try {
      const result = await this.redis.get(key);
      return result ? JSON.parse(result) : null;

    } catch (error) {
      this.logger.error('Failed to get context lookup from cache', error);
      return null;
    }
  }

  /**
   * Invalidate all cache entries for a tenant
   */
  async invalidateTenant(tenant) {
    if (!this.redis) return;

    try {
      const patterns = [
        `confPack:${tenant}:*`,
        `confModel:${tenant}:*`,
        `confRegistry:${tenant}:*`,
        `confLookup:${tenant}:*`
      ];

      let deletedCount = 0;

      for (const pattern of patterns) {
        const keys = await this.redis.keys(pattern);
        if (keys.length > 0) {
          await this.redis.del(...keys);
          deletedCount += keys.length;
        }
      }

      this.logger.info(`Invalidated ${deletedCount} cache entries for tenant ${tenant}`);
      return deletedCount;

    } catch (error) {
      this.logger.error('Failed to invalidate tenant cache', error);
      throw error;
    }
  }

  /**
   * Invalidate a specific pack version
   */
  async invalidatePack(tenant, version) {
    if (!this.redis) return;

    try {
      const key = this.keys.pack(tenant, version);
      await this.redis.del(key);
      this.logger.debug(`Invalidated pack ${tenant}:${version}`);

    } catch (error) {
      this.logger.error('Failed to invalidate pack', error);
    }
  }

  /**
   * Get cache statistics for a tenant
   */
  async getStats(tenant) {
    if (!this.redis) {
      return { available: false };
    }

    try {
      const stats = {
        available: true,
        tenant,
        entries: {
          packs: 0,
          models: 0,
          lookups: 0
        },
        activeVersion: null
      };

      // Count pack entries
      const packKeys = await this.redis.keys(`confPack:${tenant}:*`);
      stats.entries.packs = packKeys.filter(k => !k.endsWith(':active')).length;

      // Count model entries
      const modelKeys = await this.redis.keys(`confModel:${tenant}:*`);
      stats.entries.models = modelKeys.length;

      // Count lookup entries
      const lookupKeys = await this.redis.keys(`confLookup:${tenant}:*`);
      stats.entries.lookups = lookupKeys.length;

      // Get active version
      stats.activeVersion = await this.redis.get(this.keys.activePointer(tenant));

      return stats;

    } catch (error) {
      this.logger.error('Failed to get cache stats', error);
      return { available: false, error: error.message };
    }
  }

  /**
   * Warm the cache with a pack
   * Used when a pack is published to pre-populate cache
   */
  async warmCache(tenant, pack) {
    if (!this.redis) return;

    this.logger.info(`Warming cache for pack ${pack.pack.packId}:${pack.pack.packVersion}`);

    try {
      // Cache the pack
      await this.cachePack(tenant, pack);

      // Cache each model individually
      for (const model of pack.pack.models) {
        await this.cacheModel(tenant, model);
      }

      // Pre-compute and cache common context lookups
      // (Could be enhanced to read from registry mappings)
      const { selectConfidenceModelKey } = await import('../core/selectConfidenceModel.js');

      for (const mapping of pack.pack.registryIndex.mappings) {
        const context = {
          intentId: mapping.intentId,
          intentMode: mapping.intentMode,
          decisionType: mapping.decisionType
        };

        const modelKey = selectConfidenceModelKey(pack.pack.registryIndex, context);
        await this.cacheContextLookup(tenant, context, modelKey);
      }

      this.logger.info('Cache warming complete');

    } catch (error) {
      this.logger.error('Failed to warm cache', error);
      throw error;
    }
  }
}

export default ConfidenceCache;
