// src/services/ConfigurationService.js - Dynamic Configuration Management Service
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import { ValidationError } from '../utils/errors.js';

export class ConfigurationService {
  constructor(config = {}) {
    this.logger = new Logger('ConfigurationService');
    this.baseConfig = config;
    this.configCache = new Map();
    this.configWatchers = new Map();
    this.featureFlags = new Map();
    this.orgConfigs = new Map();
    this.encryptionKey = config.encryptionKey || 'default-key-change-in-production';
    
    // Configuration scopes
    this.configScopes = new Set([
      'global', 'organization', 'user', 'environment', 'feature', 'integration'
    ]);
    
    // Configuration types
    this.configTypes = new Set([
      'string', 'number', 'boolean', 'object', 'array', 'encrypted'
    ]);

    this.initializeDefaultConfigs();
  }

  /**
   * Initialize default system configurations
   */
  initializeDefaultConfigs() {
    // Global system defaults
    this.setConfig('global', 'system', {
      maxConcurrentWorkflows: 50,
      defaultTimeout: 30000,
      logLevel: 'info',
      enableMetrics: true,
      enableHealthChecks: true,
      maintenanceMode: false
    });

    // Default feature flags
    this.setFeatureFlag('ai_analysis_v2', false);
    this.setFeatureFlag('advanced_analytics', true);
    this.setFeatureFlag('cross_org_reporting', false);
    this.setFeatureFlag('beta_workflows', false);
    this.setFeatureFlag('enhanced_security', true);

    // Integration defaults
    this.setConfig('global', 'integrations', {
      salesforce: {
        apiVersion: '59.0',
        maxRetries: 3,
        timeoutMs: 15000,
        enableBulkAPI: true
      },
      openai: {
        model: process.env.DEFAULT_MODEL_OPENAI,
        maxTokens: 4000,
        temperature: 0.3
      },
      anthropic: {
        model: process.env.DEFAULT_MODEL_CLAUDE,
        maxTokens: 4000,
        temperature: 0.3
      }
    });

    this.logger.info('Default configurations initialized');
  }

  /**
   * Get configuration value with scope and fallback
   */
  async getConfig(scope, key, orgId = null, userId = null) {
    try {
      const configKey = this.buildConfigKey(scope, key, orgId, userId);
      
      // Check cache first
      if (this.configCache.has(configKey)) {
        const cached = this.configCache.get(configKey);
        if (!this.isCacheExpired(cached)) {
          return cached.value;
        }
      }

      // Retrieve from storage with fallback hierarchy
      const value = await this.retrieveConfigWithFallback(scope, key, orgId, userId);
      
      // Cache the result
      this.cacheConfig(configKey, value);
      
      return value;

    } catch (error) {
      this.logger.error('Failed to get configuration:', error);
      throw new AppError(
        `Failed to get configuration: ${error.message}`,
        500,
        'CONFIG_RETRIEVAL_FAILED'
      );
    }
  }

  /**
   * Set configuration value
   */
  async setConfig(scope, key, value, orgId = null, userId = null, options = {}) {
    try {
      this.logger.info('Setting configuration', { scope, key, orgId, userId });

      // Validate scope and configuration
      this.validateConfigScope(scope);
      this.validateConfigValue(key, value, options);

      // Handle encryption if needed
      const processedValue = options.encrypted ? this.encryptValue(value) : value;

      // Store configuration
      const configRecord = {
        scope,
        key,
        value: processedValue,
        orgId,
        userId,
        type: this.inferConfigType(value),
        encrypted: !!options.encrypted,
        version: this.generateConfigVersion(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: options.createdBy || 'system',
        metadata: options.metadata || {}
      };

      await this.storeConfig(configRecord);

      // Update cache
      const configKey = this.buildConfigKey(scope, key, orgId, userId);
      this.cacheConfig(configKey, value);

      // Notify watchers
      await this.notifyConfigWatchers(scope, key, value, orgId, userId);

      this.logger.info('Configuration set successfully', { scope, key });

      return {
        success: true,
        configKey,
        version: configRecord.version
      };

    } catch (error) {
      this.logger.error('Failed to set configuration:', error);
      throw new AppError(
        `Failed to set configuration: ${error.message}`,
        500,
        'CONFIG_SET_FAILED'
      );
    }
  }

  /**
   * Delete configuration
   */
  async deleteConfig(scope, key, orgId = null, userId = null) {
    try {
      this.logger.info('Deleting configuration', { scope, key, orgId, userId });

      const configKey = this.buildConfigKey(scope, key, orgId, userId);
      
      // Remove from storage
      await this.removeConfigFromStorage(scope, key, orgId, userId);
      
      // Remove from cache
      this.configCache.delete(configKey);
      
      // Notify watchers
      await this.notifyConfigWatchers(scope, key, null, orgId, userId);

      return { success: true };

    } catch (error) {
      this.logger.error('Failed to delete configuration:', error);
      throw new AppError(
        `Failed to delete configuration: ${error.message}`,
        500,
        'CONFIG_DELETE_FAILED'
      );
    }
  }

  /**
   * Get organization-specific configuration
   */
  async getOrgConfig(orgId, key = null) {
    try {
      if (key) {
        return await this.getConfig('organization', key, orgId);
      }

      // Get all org configs
      const orgConfig = await this.getAllOrgConfigs(orgId);
      return orgConfig;

    } catch (error) {
      this.logger.error('Failed to get org configuration:', error);
      throw error;
    }
  }

  /**
   * Set organization-specific configuration
   */
  async setOrgConfig(orgId, key, value, options = {}) {
    return await this.setConfig('organization', key, value, orgId, null, options);
  }

  /**
   * Feature flag management
   */
  async getFeatureFlag(flagName, orgId = null, userId = null) {
    try {
      // Check for user-specific override
      if (userId) {
        const userFlag = await this.getConfig('user', `feature_${flagName}`, orgId, userId);
        if (userFlag !== undefined) {
          return userFlag;
        }
      }

      // Check for org-specific override
      if (orgId) {
        const orgFlag = await this.getConfig('organization', `feature_${flagName}`, orgId);
        if (orgFlag !== undefined) {
          return orgFlag;
        }
      }

      // Check global feature flag
      const globalFlag = await this.getConfig('feature', flagName);
      if (globalFlag !== undefined) {
        return globalFlag;
      }

      // Default to false if not found
      return false;

    } catch (error) {
      this.logger.error('Failed to get feature flag:', error);
      return false; // Safe default
    }
  }

  /**
   * Set feature flag
   */
  async setFeatureFlag(flagName, enabled, scope = 'global', orgId = null, userId = null) {
    try {
      let configScope, configKey;

      switch (scope) {
        case 'user':
          configScope = 'user';
          configKey = `feature_${flagName}`;
          break;
        case 'organization':
          configScope = 'organization';
          configKey = `feature_${flagName}`;
          break;
        default:
          configScope = 'feature';
          configKey = flagName;
      }

      await this.setConfig(configScope, configKey, enabled, orgId, userId);
      
      this.logger.info('Feature flag updated', { flagName, enabled, scope, orgId, userId });

      return { success: true };

    } catch (error) {
      this.logger.error('Failed to set feature flag:', error);
      throw error;
    }
  }

  /**
   * Get all feature flags for context
   */
  async getFeatureFlags(orgId = null, userId = null) {
    try {
      const flags = {};
      
      // Get global feature flags
      const globalFlags = await this.getConfigsByScope('feature');
      
      for (const [key, value] of globalFlags) {
        flags[key] = await this.getFeatureFlag(key, orgId, userId);
      }

      return flags;

    } catch (error) {
      this.logger.error('Failed to get feature flags:', error);
      return {};
    }
  }

  /**
   * Configuration validation
   */
  validateConfigScope(scope) {
    if (!this.configScopes.has(scope)) {
      throw new ValidationError(
        `Invalid configuration scope: ${scope}`,
        'INVALID_CONFIG_SCOPE'
      );
    }
  }

  validateConfigValue(key, value, options = {}) {
    if (key === undefined || key === null || key === '') {
      throw new ValidationError(
        'Configuration key cannot be empty',
        'INVALID_CONFIG_KEY'
      );
    }

    if (value === undefined) {
      throw new ValidationError(
        'Configuration value cannot be undefined',
        'INVALID_CONFIG_VALUE'
      );
    }

    // Type-specific validation
    if (options.type) {
      this.validateConfigType(value, options.type);
    }

    // Size validation
    if (options.maxSize && JSON.stringify(value).length > options.maxSize) {
      throw new ValidationError(
        `Configuration value exceeds maximum size of ${options.maxSize} characters`,
        'CONFIG_VALUE_TOO_LARGE'
      );
    }
  }

  validateConfigType(value, expectedType) {
    const actualType = this.inferConfigType(value);
    
    if (actualType !== expectedType) {
      throw new ValidationError(
        `Configuration type mismatch. Expected ${expectedType}, got ${actualType}`,
        'CONFIG_TYPE_MISMATCH'
      );
    }
  }

  /**
   * Configuration retrieval with fallback hierarchy
   */
  async retrieveConfigWithFallback(scope, key, orgId, userId) {
    const fallbackOrder = this.getFallbackOrder(scope, key, orgId, userId);
    
    for (const fallback of fallbackOrder) {
      try {
        const value = await this.retrieveConfigFromStorage(
          fallback.scope, 
          fallback.key, 
          fallback.orgId, 
          fallback.userId
        );
        
        if (value !== undefined) {
          return fallback.encrypted ? this.decryptValue(value) : value;
        }
      } catch (error) {
        this.logger.debug('Fallback config not found', fallback);
      }
    }

    // Return default if available
    return this.getDefaultValue(scope, key);
  }

  /**
   * Get fallback order for configuration resolution
   */
  getFallbackOrder(scope, key, orgId, userId) {
    const fallbacks = [];

    // User-specific (highest priority)
    if (userId) {
      fallbacks.push({ scope: 'user', key, orgId, userId });
    }

    // Organization-specific
    if (orgId) {
      fallbacks.push({ scope: 'organization', key, orgId, userId: null });
    }

    // Environment-specific
    fallbacks.push({ scope: 'environment', key, orgId: null, userId: null });

    // Global (lowest priority)
    fallbacks.push({ scope: 'global', key, orgId: null, userId: null });

    return fallbacks;
  }

  /**
   * Configuration watching and notifications
   */
  watchConfig(scope, key, callback, orgId = null, userId = null) {
    const watchKey = this.buildConfigKey(scope, key, orgId, userId);
    
    if (!this.configWatchers.has(watchKey)) {
      this.configWatchers.set(watchKey, new Set());
    }
    
    this.configWatchers.get(watchKey).add(callback);
    
    this.logger.debug('Configuration watcher added', { watchKey });

    // Return unwatch function
    return () => {
      const watchers = this.configWatchers.get(watchKey);
      if (watchers) {
        watchers.delete(callback);
        if (watchers.size === 0) {
          this.configWatchers.delete(watchKey);
        }
      }
    };
  }

  /**
   * Notify configuration watchers
   */
  async notifyConfigWatchers(scope, key, value, orgId, userId) {
    const watchKey = this.buildConfigKey(scope, key, orgId, userId);
    const watchers = this.configWatchers.get(watchKey);
    
    if (watchers && watchers.size > 0) {
      this.logger.debug('Notifying configuration watchers', { watchKey, watcherCount: watchers.size });
      
      for (const callback of watchers) {
        try {
          await callback(scope, key, value, orgId, userId);
        } catch (error) {
          this.logger.error('Configuration watcher callback failed:', error);
        }
      }
    }
  }

  /**
   * Bulk configuration operations
   */
  async setBulkConfig(configs, options = {}) {
    try {
      const results = [];
      
      for (const config of configs) {
        try {
          const result = await this.setConfig(
            config.scope,
            config.key,
            config.value,
            config.orgId,
            config.userId,
            { ...options, ...config.options }
          );
          results.push({ ...config, success: true, result });
        } catch (error) {
          results.push({ ...config, success: false, error: error.message });
        }
      }

      return {
        success: true,
        results,
        processed: results.length,
        successful: results.filter(r => r.success).length,
        failed: results.filter(r => !r.success).length
      };

    } catch (error) {
      this.logger.error('Bulk configuration update failed:', error);
      throw new AppError(
        `Bulk configuration update failed: ${error.message}`,
        500,
        'BULK_CONFIG_FAILED'
      );
    }
  }

  /**
   * Configuration export/import
   */
  async exportConfig(scope, orgId = null, options = {}) {
    try {
      const configs = await this.getConfigsByScope(scope, orgId);
      
      const exportData = {
        scope,
        orgId,
        exportedAt: new Date().toISOString(),
        version: '1.0.0',
        configs: Array.from(configs.entries()).map(([key, value]) => ({
          key,
          value: options.includeEncrypted ? value : this.maskEncryptedValue(value),
          type: this.inferConfigType(value)
        }))
      };

      return exportData;

    } catch (error) {
      this.logger.error('Configuration export failed:', error);
      throw new AppError(
        `Configuration export failed: ${error.message}`,
        500,
        'CONFIG_EXPORT_FAILED'
      );
    }
  }

  async importConfig(importData, options = {}) {
    try {
      const results = [];
      
      for (const config of importData.configs) {
        try {
          await this.setConfig(
            importData.scope,
            config.key,
            config.value,
            importData.orgId,
            null,
            { ...options, type: config.type }
          );
          results.push({ key: config.key, success: true });
        } catch (error) {
          results.push({ key: config.key, success: false, error: error.message });
        }
      }

      return {
        success: true,
        results,
        imported: results.filter(r => r.success).length,
        failed: results.filter(r => !r.success).length
      };

    } catch (error) {
      this.logger.error('Configuration import failed:', error);
      throw new AppError(
        `Configuration import failed: ${error.message}`,
        500,
        'CONFIG_IMPORT_FAILED'
      );
    }
  }

  /**
   * Utility methods
   */
  buildConfigKey(scope, key, orgId, userId) {
    const parts = [scope, key];
    if (orgId) parts.push(`org:${orgId}`);
    if (userId) parts.push(`user:${userId}`);
    return parts.join(':');
  }

  generateConfigVersion() {
    return `v${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  inferConfigType(value) {
    if (typeof value === 'string') return 'string';
    if (typeof value === 'number') return 'number';
    if (typeof value === 'boolean') return 'boolean';
    if (Array.isArray(value)) return 'array';
    if (typeof value === 'object') return 'object';
    return 'unknown';
  }

  cacheConfig(key, value, ttl = 300000) { // 5 minutes default TTL
    this.configCache.set(key, {
      value,
      cachedAt: Date.now(),
      ttl
    });
  }

  isCacheExpired(cached) {
    return Date.now() - cached.cachedAt > cached.ttl;
  }

  encryptValue(value) {
    // Simple encryption - in production, use proper encryption
    return Buffer.from(JSON.stringify(value)).toString('base64');
  }

  decryptValue(encryptedValue) {
    // Simple decryption - in production, use proper decryption
    return JSON.parse(Buffer.from(encryptedValue, 'base64').toString());
  }

  maskEncryptedValue(value) {
    return typeof value === 'string' && value.length > 10 ? '***ENCRYPTED***' : value;
  }

  getDefaultValue(scope, key) {
    const defaults = {
      'global:maxConcurrentWorkflows': 50,
      'global:defaultTimeout': 30000,
      'global:logLevel': 'info',
      'feature:ai_analysis_v2': false,
      'feature:advanced_analytics': true
    };
    
    return defaults[`${scope}:${key}`];
  }

  /**
   * Storage integration methods (placeholders)
   */
  async storeConfig(configRecord) {
    this.logger.debug('Storing configuration', { key: configRecord.key, scope: configRecord.scope });
    // Integration with your storage service
  }

  async retrieveConfigFromStorage(scope, key, orgId, userId) {
    this.logger.debug('Retrieving configuration from storage', { scope, key, orgId, userId });
    // Integration with your storage service
    return undefined;
  }

  async removeConfigFromStorage(scope, key, orgId, userId) {
    this.logger.debug('Removing configuration from storage', { scope, key, orgId, userId });
    // Integration with your storage service
  }

  async getConfigsByScope(scope, orgId = null) {
    this.logger.debug('Getting configurations by scope', { scope, orgId });
    // Integration with your storage service
    return new Map();
  }

  async getAllOrgConfigs(orgId) {
    this.logger.debug('Getting all org configurations', { orgId });
    // Integration with your storage service
    return {};
  }
}
