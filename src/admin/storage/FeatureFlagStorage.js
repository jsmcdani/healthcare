/**
 * Feature Flag Storage
 *
 * Hybrid storage: Redis (fast reads) + ArangoDB (persistent backup)
 * Supports global flags, org-specific flags, and gradual rollouts
 */

export class FeatureFlagStorage {
  constructor(arangoClient, redisClient, logger) {
    this.db = arangoClient;
    this.redis = redisClient;
    this.logger = logger;
    this.collection = null;
  }

  async initialize() {
    this.collection = this.db.collection('admin_feature_flags');

    // Verify collection exists
    const exists = await this.collection.exists();
    if (!exists) {
      throw new Error('admin_feature_flags collection not found. Run schema initialization.');
    }

    // Load all flags into Redis cache
    await this.syncAllToRedis();

    this.logger.info('✅ FeatureFlagStorage initialized');
  }

  /**
   * List all feature flags
   */
  async listFlags(orgId = null) {
    try {
      const query = `
        FOR flag IN admin_feature_flags
          SORT flag.featureName ASC
          RETURN flag
      `;

      const cursor = await this.db.query(query);
      const flags = await cursor.all();

      // If orgId provided, annotate with org-specific status
      if (orgId) {
        return flags.map(flag => ({
          ...flag,
          enabledForOrg: this.isEnabledForOrg(flag, orgId)
        }));
      }

      return flags;

    } catch (error) {
      this.logger.error('Failed to list feature flags:', error);
      throw error;
    }
  }

  /**
   * Get specific feature flag
   */
  async getFlag(featureName) {
    try {
      // Try Redis first (fast path)
      const cached = await this.redis.get(`feature_flag:${featureName}`);
      if (cached) {
        return JSON.parse(cached);
      }

      // Fallback to ArangoDB
      const flag = await this.collection.document(featureName);

      // Cache in Redis
      await this.redis.setEx(
        `feature_flag:${featureName}`,
        3600, // 1 hour TTL
        JSON.stringify(flag)
      );

      return flag;

    } catch (error) {
      if (error.code === 404 || error.errorNum === 1202) {
        return null; // Flag doesn't exist
      }
      throw error;
    }
  }

  /**
   * Enable feature globally or for specific org
   */
  async enableFeature({ featureName, global = false, orgId = null }) {
    try {
      const flag = await this.getFlag(featureName);

      if (!flag) {
        throw new Error(`Feature flag '${featureName}' not found`);
      }

      const updates = {
        updatedAt: new Date().toISOString()
      };

      if (global) {
        updates.globalEnabled = true;
        updates.rolloutPercentage = 100;
      } else if (orgId) {
        // Add to enabledOrgs if not already there
        if (!flag.enabledOrgs.includes(orgId)) {
          updates.enabledOrgs = [...flag.enabledOrgs, orgId];
        }
        // Remove from disabledOrgs if present
        if (flag.disabledOrgs.includes(orgId)) {
          updates.disabledOrgs = flag.disabledOrgs.filter(id => id !== orgId);
        }
      }

      // Update in ArangoDB
      await this.collection.update(featureName, updates);

      // Update Redis cache
      const updatedFlag = { ...flag, ...updates };
      await this.syncToRedis(featureName, updatedFlag);

      this.logger.info(`✅ Enabled feature: ${featureName}`, {
        global, orgId
      });

      return updatedFlag;

    } catch (error) {
      this.logger.error(`Failed to enable feature ${featureName}:`, error);
      throw error;
    }
  }

  /**
   * Disable feature globally or for specific org
   */
  async disableFeature({ featureName, global = false, orgId = null }) {
    try {
      const flag = await this.getFlag(featureName);

      if (!flag) {
        throw new Error(`Feature flag '${featureName}' not found`);
      }

      const updates = {
        updatedAt: new Date().toISOString()
      };

      if (global) {
        updates.globalEnabled = false;
        updates.rolloutPercentage = 0;
      } else if (orgId) {
        // Remove from enabledOrgs
        if (flag.enabledOrgs.includes(orgId)) {
          updates.enabledOrgs = flag.enabledOrgs.filter(id => id !== orgId);
        }
        // Add to disabledOrgs if not already there
        if (!flag.disabledOrgs.includes(orgId)) {
          updates.disabledOrgs = [...flag.disabledOrgs, orgId];
        }
      }

      // Update in ArangoDB
      await this.collection.update(featureName, updates);

      // Update Redis cache
      const updatedFlag = { ...flag, ...updates };
      await this.syncToRedis(featureName, updatedFlag);

      this.logger.info(`✅ Disabled feature: ${featureName}`, {
        global, orgId
      });

      return updatedFlag;

    } catch (error) {
      this.logger.error(`Failed to disable feature ${featureName}:`, error);
      throw error;
    }
  }

  /**
   * Update rollout configuration
   */
  async updateRollout({ featureName, percentage = null, orgList = null, strategy = 'percentage' }) {
    try {
      const flag = await this.getFlag(featureName);

      if (!flag) {
        throw new Error(`Feature flag '${featureName}' not found`);
      }

      const updates = {
        updatedAt: new Date().toISOString()
      };

      if (strategy === 'percentage' && percentage !== null) {
        updates.rolloutPercentage = Math.max(0, Math.min(100, percentage));
        updates.metadata = {
          ...flag.metadata,
          rolloutStrategy: 'percentage'
        };
      } else if (strategy === 'org-list' && orgList) {
        updates.enabledOrgs = orgList;
        updates.metadata = {
          ...flag.metadata,
          rolloutStrategy: 'org-list'
        };
      }

      // Update in ArangoDB
      await this.collection.update(featureName, updates);

      // Update Redis cache
      const updatedFlag = { ...flag, ...updates };
      await this.syncToRedis(featureName, updatedFlag);

      this.logger.info(`✅ Updated rollout for feature: ${featureName}`, {
        strategy, percentage, orgListSize: orgList?.length
      });

      return updatedFlag;

    } catch (error) {
      this.logger.error(`Failed to update rollout for ${featureName}:`, error);
      throw error;
    }
  }

  /**
   * Check if feature is enabled for specific org
   */
  async isEnabled(featureName, orgId) {
    try {
      const flag = await this.getFlag(featureName);

      if (!flag) {
        return false; // Unknown features are disabled
      }

      return this.isEnabledForOrg(flag, orgId);

    } catch (error) {
      this.logger.error(`Failed to check feature ${featureName} for org ${orgId}:`, error);
      return false; // Fail closed
    }
  }

  /**
   * Determine if flag is enabled for specific org (internal logic)
   */
  isEnabledForOrg(flag, orgId) {
    // Explicit disable takes precedence
    if (flag.disabledOrgs.includes(orgId)) {
      return false;
    }

    // Explicit enable
    if (flag.enabledOrgs.includes(orgId)) {
      return true;
    }

    // Global enable
    if (flag.globalEnabled) {
      return true;
    }

    // Percentage rollout (hash-based deterministic)
    if (flag.rolloutPercentage > 0) {
      const hash = this.hashOrgId(orgId);
      return hash < flag.rolloutPercentage;
    }

    return false;
  }

  /**
   * Get source of enablement (for debugging)
   */
  async getEnabledSource(featureName, orgId) {
    const flag = await this.getFlag(featureName);

    if (!flag) return null;

    if (flag.disabledOrgs.includes(orgId)) {
      return 'explicit-disable';
    }

    if (flag.enabledOrgs.includes(orgId)) {
      return 'explicit-enable';
    }

    if (flag.globalEnabled) {
      return 'global';
    }

    if (flag.rolloutPercentage > 0) {
      const hash = this.hashOrgId(orgId);
      if (hash < flag.rolloutPercentage) {
        return `percentage-rollout-${flag.rolloutPercentage}`;
      }
    }

    return 'disabled';
  }

  /**
   * Hash org ID to percentage (0-100) for deterministic rollout
   */
  hashOrgId(orgId) {
    let hash = 0;
    for (let i = 0; i < orgId.length; i++) {
      const char = orgId.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash) % 100;
  }

  /**
   * Sync specific flag to Redis
   */
  async syncToRedis(featureName, flag = null) {
    try {
      if (!flag) {
        flag = await this.collection.document(featureName);
      }

      await this.redis.setEx(
        `feature_flag:${featureName}`,
        3600, // 1 hour TTL
        JSON.stringify(flag)
      );

      // Also set per-org keys for fast lookup
      if (flag.enabledOrgs.length > 0) {
        for (const orgId of flag.enabledOrgs) {
          await this.redis.setEx(
            `feature_flag:${featureName}:${orgId}`,
            3600,
            'true'
          );
        }
      }

    } catch (error) {
      this.logger.warn(`Failed to sync feature flag ${featureName} to Redis:`, error);
    }
  }

  /**
   * Sync all flags to Redis (initialization)
   */
  async syncAllToRedis() {
    try {
      const flags = await this.listFlags();

      for (const flag of flags) {
        await this.syncToRedis(flag.featureName, flag);
      }

      this.logger.info(`✅ Synced ${flags.length} feature flags to Redis`);

    } catch (error) {
      this.logger.error('Failed to sync all flags to Redis:', error);
    }
  }

  /**
   * Create new feature flag
   */
  async createFlag(flagData) {
    try {
      const flag = {
        _key: flagData.featureName,
        featureName: flagData.featureName,
        description: flagData.description || '',
        globalEnabled: flagData.globalEnabled || false,
        rolloutPercentage: flagData.rolloutPercentage || 0,
        enabledOrgs: flagData.enabledOrgs || [],
        disabledOrgs: flagData.disabledOrgs || [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        updatedBy: flagData.createdBy || 'system',
        metadata: flagData.metadata || {}
      };

      await this.collection.save(flag);
      await this.syncToRedis(flag.featureName, flag);

      this.logger.info(`✅ Created feature flag: ${flag.featureName}`);

      return flag;

    } catch (error) {
      this.logger.error(`Failed to create feature flag:`, error);
      throw error;
    }
  }
}

export default FeatureFlagStorage;
