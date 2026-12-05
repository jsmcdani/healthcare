// src/services/MetadataContextCache.js - Metadata Context-Aware Cache Layer
import { Logger } from '../utils/logger.js';

export class MetadataContextCache {
  constructor(orchestrator, config = {}) {
    this.logger = new Logger('MetadataContextCache');
    this.orchestrator = orchestrator;
    this.config = config;
    this.redis = null;
    
    // Context-aware cache key patterns
    this.contextKeys = {
      // User-specific metadata views
      USER_METADATA: 'ctx:user:{orgId}:{userId}:metadata',
      
      // Profile-based field access cache
      PROFILE_FIELDS: 'ctx:profile:{orgId}:{profileId}:fields:{objectName}',
      
      // Permission set effective access
      PERMSET_ACCESS: 'ctx:permset:{orgId}:{permSetId}:access',
      
      // Role-based object visibility
      ROLE_OBJECTS: 'ctx:role:{orgId}:{roleId}:objects',
      
      // Record type context for forms/layouts
      RECORDTYPE_CONTEXT: 'ctx:rt:{orgId}:{objectName}:{recordTypeId}:context',
      
      // User language/locale specific labels
      LOCALE_LABELS: 'ctx:locale:{orgId}:{locale}:labels:{objectName}',
      
      // Org-specific feature flags and limits
      ORG_FEATURES: 'ctx:org:{orgId}:features',
      
      // User workflow/flow access based on permissions
      USER_WORKFLOWS: 'ctx:user:{orgId}:{userId}:workflows'
    };
    
    // Context TTL (shorter than business cache for fresher permission data)
    this.contextTtl = {
      user: 1800,        // 30 minutes - user context changes frequently
      profile: 3600,     // 1 hour - profile permissions more stable
      permset: 3600,     // 1 hour - permission set assignments
      role: 7200,        // 2 hours - role hierarchies stable
      recordType: 7200,  // 2 hours - record type configs stable
      locale: 28800,     // 8 hours - labels change rarely
      orgFeatures: 3600, // 1 hour - org features/limits
      workflows: 900     // 15 minutes - workflow access changes often
    };
  }

  async initialize() {
    try {
      this.logger.info('Initializing MetadataContextCache...');
      
      if (!this.orchestrator?.cache?.redis) {
        throw new Error('Redis client not available');
      }
      
      this.redis = this.orchestrator.cache.redis;
      
      this.logger.info('MetadataContextCache initialized successfully');
      return true;
      
    } catch (error) {
      this.logger.error('Failed to initialize MetadataContextCache:', error);
      throw error;
    }
  }

  /**
   * Generate context-aware cache key
   */
  generateContextKey(template, params) {
    let key = template;
    for (const [param, value] of Object.entries(params)) {
      key = key.replace(`{${param}}`, value);
    }
    return key;
  }

  /**
   * Cache user-specific metadata context
   */
  async cacheUserMetadataContext(orgId, userId, userContext, ttl = null) {
    try {
      const key = this.generateContextKey(this.contextKeys.USER_METADATA, {
        orgId,
        userId
      });
      
      const contextData = {
        userId,
        orgId,
        profile: userContext.profile,
        role: userContext.role,
        permissionSets: userContext.permissionSets || [],
        language: userContext.language || 'en_US',
        timezone: userContext.timezone || 'America/Los_Angeles',
        accessibleObjects: userContext.accessibleObjects || [],
        creatableObjects: userContext.creatableObjects || [],
        features: userContext.features || [],
        limits: userContext.limits || {},
        lastLogin: userContext.lastLogin,
        lastUpdated: new Date().toISOString()
      };
      
      await this.orchestrator.cache.setJSON(
        key,
        contextData,
        ttl || this.contextTtl.user
      );
      
      this.logger.debug(`Cached user metadata context: ${userId}`, {
        key,
        profile: userContext.profile,
        permissionSets: userContext.permissionSets?.length || 0
      });
      
      return key;
      
    } catch (error) {
      this.logger.error(`Failed to cache user metadata context for ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Cache profile-based field access for an object
   */
  async cacheProfileFieldAccess(orgId, profileId, objectName, fieldAccess, ttl = null) {
    try {
      const key = this.generateContextKey(this.contextKeys.PROFILE_FIELDS, {
        orgId,
        profileId,
        objectName
      });
      
      // Optimize for fast field-level security checks
      const optimizedAccess = {
        objectName,
        profileId,
        fieldSecurity: {},
        summary: {
          totalFields: Object.keys(fieldAccess).length,
          readableFields: 0,
          editableFields: 0,
          hiddenFields: 0
        },
        lastUpdated: new Date().toISOString()
      };
      
      // Process field access permissions
      for (const [fieldName, permissions] of Object.entries(fieldAccess)) {
        optimizedAccess.fieldSecurity[fieldName] = {
          readable: permissions.readable || false,
          editable: permissions.editable || false,
          hidden: permissions.hidden || false
        };
        
        if (permissions.readable) optimizedAccess.summary.readableFields++;
        if (permissions.editable) optimizedAccess.summary.editableFields++;
        if (permissions.hidden) optimizedAccess.summary.hiddenFields++;
      }
      
      await this.orchestrator.cache.setJSON(
        key,
        optimizedAccess,
        ttl || this.contextTtl.profile
      );
      
      this.logger.debug(`Cached profile field access: ${profileId}:${objectName}`, {
        key,
        totalFields: optimizedAccess.summary.totalFields,
        readableFields: optimizedAccess.summary.readableFields
      });
      
      return key;
      
    } catch (error) {
      this.logger.error(`Failed to cache profile field access for ${profileId}:${objectName}:`, error);
      throw error;
    }
  }

  /**
   * Cache record type context for forms/layouts
   */
  async cacheRecordTypeContext(orgId, objectName, recordTypeId, contextData, ttl = null) {
    try {
      const key = this.generateContextKey(this.contextKeys.RECORDTYPE_CONTEXT, {
        orgId,
        objectName,
        recordTypeId: recordTypeId || 'default'
      });
      
      const optimizedContext = {
        objectName,
        recordTypeId: recordTypeId || 'default',
        recordTypeName: contextData.recordTypeName,
        isDefault: contextData.isDefault || false,
        isActive: contextData.isActive !== false, // default to true
        
        // Layout and form context
        availableLayouts: contextData.availableLayouts || [],
        defaultLayout: contextData.defaultLayout,
        
        // Picklist context
        picklistValues: contextData.picklistValues || {},
        dependentPicklists: contextData.dependentPicklists || {},
        
        // Field visibility/requirements for this record type
        requiredFields: contextData.requiredFields || [],
        hiddenFields: contextData.hiddenFields || [],
        readOnlyFields: contextData.readOnlyFields || [],
        
        // Business process context
        availableProcesses: contextData.availableProcesses || [],
        
        lastUpdated: new Date().toISOString()
      };
      
      await this.orchestrator.cache.setJSON(
        key,
        optimizedContext,
        ttl || this.contextTtl.recordType
      );
      
      this.logger.debug(`Cached record type context: ${objectName}:${recordTypeId}`, {
        key,
        layoutCount: optimizedContext.availableLayouts.length,
        picklistFields: Object.keys(optimizedContext.picklistValues).length
      });
      
      return key;
      
    } catch (error) {
      this.logger.error(`Failed to cache record type context for ${objectName}:${recordTypeId}:`, error);
      throw error;
    }
  }

  /**
   * Cache org-specific features and limits
   */
  async cacheOrgFeatures(orgId, orgFeatures, ttl = null) {
    try {
      const key = this.generateContextKey(this.contextKeys.ORG_FEATURES, { orgId });
      
      const optimizedFeatures = {
        orgId,
        edition: orgFeatures.edition || 'Unknown',
        
        // Feature flags
        features: {
          lightningExperience: orgFeatures.lightningExperience || false,
          chatter: orgFeatures.chatter || false,
          knowledgeManagement: orgFeatures.knowledgeManagement || false,
          communities: orgFeatures.communities || false,
          einstein: orgFeatures.einstein || false,
          flows: orgFeatures.flows || false,
          processBuilder: orgFeatures.processBuilder || false,
          workflowRules: orgFeatures.workflowRules || true
        },
        
        // Org limits
        limits: {
          apiRequests: orgFeatures.limits?.apiRequests || 0,
          dataStorage: orgFeatures.limits?.dataStorage || 0,
          fileStorage: orgFeatures.limits?.fileStorage || 0,
          users: orgFeatures.limits?.users || 0,
          customObjects: orgFeatures.limits?.customObjects || 0,
          customTabs: orgFeatures.limits?.customTabs || 0
        },
        
        // Org preferences
        preferences: orgFeatures.preferences || {},
        
        lastUpdated: new Date().toISOString()
      };
      
      await this.orchestrator.cache.setJSON(
        key,
        optimizedFeatures,
        ttl || this.contextTtl.orgFeatures
      );
      
      this.logger.debug(`Cached org features: ${orgId}`, {
        key,
        edition: optimizedFeatures.edition,
        featureCount: Object.keys(optimizedFeatures.features).length
      });
      
      return key;
      
    } catch (error) {
      this.logger.error(`Failed to cache org features for ${orgId}:`, error);
      throw error;
    }
  }

  /**
   * Get user metadata context
   */
  async getUserMetadataContext(orgId, userId) {
    try {
      const key = this.generateContextKey(this.contextKeys.USER_METADATA, {
        orgId,
        userId
      });
      return await this.orchestrator.cache.getJSON(key);
    } catch (error) {
      this.logger.error(`Failed to get user metadata context for ${userId}:`, error);
      return null;
    }
  }

  /**
   * Get profile field access
   */
  async getProfileFieldAccess(orgId, profileId, objectName) {
    try {
      const key = this.generateContextKey(this.contextKeys.PROFILE_FIELDS, {
        orgId,
        profileId,
        objectName
      });
      return await this.orchestrator.cache.getJSON(key);
    } catch (error) {
      this.logger.error(`Failed to get profile field access for ${profileId}:${objectName}:`, error);
      return null;
    }
  }

  /**
   * Get record type context
   */
  async getRecordTypeContext(orgId, objectName, recordTypeId = 'default') {
    try {
      const key = this.generateContextKey(this.contextKeys.RECORDTYPE_CONTEXT, {
        orgId,
        objectName,
        recordTypeId
      });
      return await this.orchestrator.cache.getJSON(key);
    } catch (error) {
      this.logger.error(`Failed to get record type context for ${objectName}:${recordTypeId}:`, error);
      return null;
    }
  }

  /**
   * Get org features
   */
  async getOrgFeatures(orgId) {
    try {
      const key = this.generateContextKey(this.contextKeys.ORG_FEATURES, { orgId });
      return await this.orchestrator.cache.getJSON(key);
    } catch (error) {
      this.logger.error(`Failed to get org features for ${orgId}:`, error);
      return null;
    }
  }

  /**
   * Invalidate user-specific caches when permissions change
   */
  async invalidateUserContext(orgId, userId) {
    try {
      const keysToInvalidate = [
        this.generateContextKey(this.contextKeys.USER_METADATA, { orgId, userId }),
        this.generateContextKey(this.contextKeys.USER_WORKFLOWS, { orgId, userId })
      ];
      
      await Promise.all(
        keysToInvalidate.map(key =>
          this.orchestrator.cache.delete(key).catch(error =>
            this.logger.warn(`Failed to invalidate cache key: ${key}`, error)
          )
        )
      );
      
      this.logger.debug(`Invalidated user context cache for ${userId}`, {
        orgId,
        keysInvalidated: keysToInvalidate.length
      });
      
      return keysToInvalidate;
      
    } catch (error) {
      this.logger.error(`Failed to invalidate user context for ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Invalidate profile-specific caches when profile changes
   */
  async invalidateProfileContext(orgId, profileId) {
    try {
      // Get all keys matching profile pattern
      const pattern = this.generateContextKey(this.contextKeys.PROFILE_FIELDS, {
        orgId,
        profileId,
        objectName: '*'
      });
      
      const keys = await this.redis.keys(pattern);
      
      if (keys.length > 0) {
        await Promise.all(
          keys.map(key =>
            this.orchestrator.cache.delete(key).catch(error =>
              this.logger.warn(`Failed to invalidate cache key: ${key}`, error)
            )
          )
        );
      }
      
      this.logger.debug(`Invalidated profile context cache for ${profileId}`, {
        orgId,
        keysInvalidated: keys.length
      });
      
      return keys;
      
    } catch (error) {
      this.logger.error(`Failed to invalidate profile context for ${profileId}:`, error);
      throw error;
    }
  }

  /**
   * Get context cache statistics
   */
  async getContextCacheStats(orgId) {
    try {
      const stats = {
        orgId,
        contextTypes: {},
        totalKeys: 0
      };
      
      for (const [contextType, template] of Object.entries(this.contextKeys)) {
        const pattern = template.replace('{orgId}', orgId).replace(/\{[^}]+\}/g, '*');
        
        try {
          const keys = await this.redis.keys(pattern);
          stats.contextTypes[contextType] = {
            pattern,
            keyCount: keys.length,
            sampleKeys: keys.slice(0, 3)
          };
          stats.totalKeys += keys.length;
        } catch (error) {
          stats.contextTypes[contextType] = {
            pattern,
            error: error.message
          };
        }
      }
      
      return stats;
      
    } catch (error) {
      this.logger.error(`Failed to get context cache stats for org ${orgId}:`, error);
      throw error;
    }
  }

  async shutdown() {
    this.logger.info('Shutting down MetadataContextCache');
    this.redis = null;
  }
}