// src/services/MetadataBusinessCache.js - Redis Business-Service Cache (fast access layer)
import { Logger } from '../utils/logger.js';

export class MetadataBusinessCache {
  constructor(orchestrator, config = {}) {
    this.logger = new Logger('MetadataBusinessCache');
    this.orchestrator = orchestrator;
    this.config = config;
    this.redis = null;
    
    // Cache key families (hot, denormalized slices)
    this.keyFamilies = {
      // Business objects list with quick facts
      OBJECTS_LIST: 'biz:objects:{orgId}:list',
      
      // Field catalog for an object (categorized for UI)
      FIELDS_CATALOG: 'biz:fields:{orgId}:{objectApiName}',
      
      // Precomputed impact set for a component
      DEPS_IMPACTS: 'biz:deps:{orgId}:{componentId}:impacts',
      
      // Active automations catalog (flows/processes by trigger object)
      WORKFLOWS_ACTIVE: 'biz:workflows:{orgId}:active',
      
      // Effective object/field grants snapshot
      PERMISSIONS: 'biz:permissions:{orgId}:{profileOrPermSetId}',
      
      // Record-type–scoped picklist values
      PICKLISTS: 'biz:picklists:{orgId}:{objectApiName}:{recordTypeId}',
      
      // Operational counters/limits for guardrails
      API_LIMITS: 'biz:api:{orgId}:limits'
    };
    
    // Default TTL for cache entries (in seconds)
    this.defaultTtl = {
      objects: 3600,      // 1 hour
      fields: 3600,       // 1 hour  
      impacts: 1800,      // 30 minutes
      workflows: 900,     // 15 minutes
      permissions: 1800,  // 30 minutes
      picklists: 7200,    // 2 hours
      limits: 300         // 5 minutes
    };
  }

  async initialize() {
    try {
      this.logger.info('Initializing MetadataBusinessCache...');
      
      if (!this.orchestrator?.cache?.redis) {
        throw new Error('Redis client not available');
      }
      
      this.redis = this.orchestrator.cache.redis;
      
      this.logger.info('MetadataBusinessCache initialized successfully');
      return true;
      
    } catch (error) {
      this.logger.error('Failed to initialize MetadataBusinessCache:', error);
      throw error;
    }
  }

  /**
   * Generate cache key from template and parameters
   */
  generateKey(template, params) {
    let key = template;
    for (const [param, value] of Object.entries(params)) {
      key = key.replace(`{${param}}`, value);
    }
    return key;
  }

  /**
   * Cache objects list with quick facts
   */
  async cacheObjectsList(orgId, objectsData, ttl = null) {
    try {
      const key = this.generateKey(this.keyFamilies.OBJECTS_LIST, { orgId });
      
      // Denormalize for fast UI access
      const denormalized = {
        totalObjects: objectsData.length,
        customObjects: objectsData.filter(obj => obj.custom).length,
        standardObjects: objectsData.filter(obj => !obj.custom).length,
        queryableObjects: objectsData.filter(obj => obj.queryable).length,
        createableObjects: objectsData.filter(obj => obj.createable).length,
        objects: objectsData.map(obj => ({
          name: obj.qualifiedApiName,
          label: obj.label,
          keyPrefix: obj.keyPrefix,
          custom: obj.custom,
          capabilities: {
            queryable: obj.queryable,
            createable: obj.createable,
            updateable: obj.updateable,
            deleteable: obj.deleteable,
            searchable: obj.searchable,
            triggerable: obj.triggerable
          },
          recordTypeCount: obj.recordTypes?.length || 0
        })),
        lastUpdated: new Date().toISOString()
      };
      
      await this.orchestrator.cache.setJSON(
        key, 
        denormalized, 
        ttl || this.defaultTtl.objects
      );
      
      this.logger.debug(`Cached objects list for org ${orgId}`, {
        key,
        objectCount: objectsData.length,
        ttl: ttl || this.defaultTtl.objects
      });
      
      return key;
      
    } catch (error) {
      this.logger.error(`Failed to cache objects list for org ${orgId}:`, error);
      throw error;
    }
  }

  /**
   * Cache field catalog for an object (categorized for UI)
   */
  async cacheFieldsCatalog(orgId, objectApiName, fieldsData, ttl = null) {
    try {
      const key = this.generateKey(this.keyFamilies.FIELDS_CATALOG, { 
        orgId, 
        objectApiName 
      });
      
      // Categorize fields for UI presentation
      const categorized = {
        objectName: objectApiName,
        totalFields: fieldsData.length,
        categories: {
          required: fieldsData.filter(f => !f.nillable && f.createable),
          optional: fieldsData.filter(f => f.nillable && f.createable),
          readonly: fieldsData.filter(f => !f.createable && !f.updateable),
          calculated: fieldsData.filter(f => f.calculated),
          lookups: fieldsData.filter(f => f.type === 'reference'),
          picklists: fieldsData.filter(f => f.type === 'picklist' || f.type === 'multipicklist'),
          formulas: fieldsData.filter(f => f.calculated && f.type === 'formula'),
          custom: fieldsData.filter(f => f.custom),
          standard: fieldsData.filter(f => !f.custom)
        },
        fieldDetails: fieldsData.map(field => ({
          name: field.name,
          label: field.label,
          type: field.type,
          length: field.length,
          custom: field.custom,
          nillable: field.nillable,
          updateable: field.updateable,
          createable: field.createable,
          unique: field.unique,
          externalId: field.externalId,
          calculated: field.calculated,
          referenceTo: field.referenceTo,
          relationshipName: field.relationshipName,
          picklistValues: field.picklistValues?.length || 0
        })),
        lastUpdated: new Date().toISOString()
      };
      
      await this.orchestrator.cache.setJSON(
        key,
        categorized,
        ttl || this.defaultTtl.fields
      );
      
      this.logger.debug(`Cached fields catalog for ${objectApiName}`, {
        key,
        fieldCount: fieldsData.length,
        ttl: ttl || this.defaultTtl.fields
      });
      
      return key;
      
    } catch (error) {
      this.logger.error(`Failed to cache fields catalog for ${objectApiName}:`, error);
      throw error;
    }
  }

  /**
   * Cache precomputed impact analysis
   */
  async cacheImpactAnalysis(orgId, componentId, impactData, ttl = null) {
    try {
      const key = this.generateKey(this.keyFamilies.DEPS_IMPACTS, { 
        orgId, 
        componentId 
      });
      
      // Optimize for business service access
      const optimized = {
        component: componentId,
        totalImpacts: impactData.totalImpacts,
        riskLevel: this.calculateRiskLevel(impactData.totalImpacts),
        impactSummary: {
          objects: impactData.impacts?.filter(i => i.vertexKind === 'object').length || 0,
          fields: impactData.impacts?.filter(i => i.vertexKind === 'field').length || 0,
          flows: impactData.impacts?.filter(i => i.vertexKind === 'flow').length || 0,
          code: impactData.impacts?.filter(i => i.vertexKind === 'apex').length || 0
        },
        criticalPaths: impactData.impacts?.filter(i => i.depth <= 2) || [],
        allImpacts: impactData.impacts || [],
        lastUpdated: new Date().toISOString()
      };
      
      await this.orchestrator.cache.setJSON(
        key,
        optimized,
        ttl || this.defaultTtl.impacts
      );
      
      this.logger.debug(`Cached impact analysis for ${componentId}`, {
        key,
        totalImpacts: impactData.totalImpacts,
        riskLevel: optimized.riskLevel,
        ttl: ttl || this.defaultTtl.impacts
      });
      
      return key;
      
    } catch (error) {
      this.logger.error(`Failed to cache impact analysis for ${componentId}:`, error);
      throw error;
    }
  }

  /**
   * Cache active automations catalog
   */
  async cacheActiveWorkflows(orgId, workflowsData, ttl = null) {
    try {
      const key = this.generateKey(this.keyFamilies.WORKFLOWS_ACTIVE, { orgId });
      
      // Group by trigger object for fast lookup
      const byTriggerObject = {};
      const byWorkflowType = {};
      
      for (const workflow of workflowsData) {
        const triggerObject = workflow.triggerObject || 'Unknown';
        const workflowType = workflow.type || 'Unknown';
        
        if (!byTriggerObject[triggerObject]) {
          byTriggerObject[triggerObject] = [];
        }
        byTriggerObject[triggerObject].push(workflow);
        
        if (!byWorkflowType[workflowType]) {
          byWorkflowType[workflowType] = [];
        }
        byWorkflowType[workflowType].push(workflow);
      }
      
      const organized = {
        totalWorkflows: workflowsData.length,
        byTriggerObject,
        byWorkflowType,
        summary: {
          flows: workflowsData.filter(w => w.type === 'Flow').length,
          processBuilders: workflowsData.filter(w => w.type === 'ProcessBuilder').length,
          workflowRules: workflowsData.filter(w => w.type === 'WorkflowRule').length,
          triggers: workflowsData.filter(w => w.type === 'ApexTrigger').length
        },
        lastUpdated: new Date().toISOString()
      };
      
      await this.orchestrator.cache.setJSON(
        key,
        organized,
        ttl || this.defaultTtl.workflows
      );
      
      this.logger.debug(`Cached active workflows for org ${orgId}`, {
        key,
        totalWorkflows: workflowsData.length,
        triggerObjects: Object.keys(byTriggerObject).length,
        ttl: ttl || this.defaultTtl.workflows
      });
      
      return key;
      
    } catch (error) {
      this.logger.error(`Failed to cache active workflows for org ${orgId}:`, error);
      throw error;
    }
  }

  /**
   * Cache picklist values by record type
   */
  async cachePicklistValues(orgId, objectApiName, recordTypeId, picklistData, ttl = null) {
    try {
      const key = this.generateKey(this.keyFamilies.PICKLISTS, {
        orgId,
        objectApiName,
        recordTypeId: recordTypeId || 'default'
      });
      
      // Optimize picklist data for UI consumption
      const optimized = {
        objectName: objectApiName,
        recordTypeId: recordTypeId || 'default',
        fields: {},
        lastUpdated: new Date().toISOString()
      };
      
      // Organize by field name
      if (picklistData?.fields) {
        for (const [fieldName, fieldData] of Object.entries(picklistData.fields)) {
          optimized.fields[fieldName] = {
            values: fieldData.values || [],
            defaultValue: fieldData.defaultValue,
            controllerValues: fieldData.controllerValues || {},
            totalValues: fieldData.values?.length || 0
          };
        }
      }
      
      await this.orchestrator.cache.setJSON(
        key,
        optimized,
        ttl || this.defaultTtl.picklists
      );
      
      this.logger.debug(`Cached picklist values for ${objectApiName}:${recordTypeId}`, {
        key,
        fieldCount: Object.keys(optimized.fields).length,
        ttl: ttl || this.defaultTtl.picklists
      });
      
      return key;
      
    } catch (error) {
      this.logger.error(`Failed to cache picklist values for ${objectApiName}:`, error);
      throw error;
    }
  }

  /**
   * Get cached objects list
   */
  async getObjectsList(orgId) {
    try {
      const key = this.generateKey(this.keyFamilies.OBJECTS_LIST, { orgId });
      return await this.orchestrator.cache.getJSON(key);
    } catch (error) {
      this.logger.error(`Failed to get cached objects list for org ${orgId}:`, error);
      return null;
    }
  }

  /**
   * Get cached fields catalog
   */
  async getFieldsCatalog(orgId, objectApiName) {
    try {
      const key = this.generateKey(this.keyFamilies.FIELDS_CATALOG, {
        orgId,
        objectApiName
      });
      return await this.orchestrator.cache.getJSON(key);
    } catch (error) {
      this.logger.error(`Failed to get cached fields catalog for ${objectApiName}:`, error);
      return null;
    }
  }

  /**
   * Get cached impact analysis
   */
  async getImpactAnalysis(orgId, componentId) {
    try {
      const key = this.generateKey(this.keyFamilies.DEPS_IMPACTS, {
        orgId,
        componentId
      });
      return await this.orchestrator.cache.getJSON(key);
    } catch (error) {
      this.logger.error(`Failed to get cached impact analysis for ${componentId}:`, error);
      return null;
    }
  }

  /**
   * Get cached active workflows
   */
  async getActiveWorkflows(orgId) {
    try {
      const key = this.generateKey(this.keyFamilies.WORKFLOWS_ACTIVE, { orgId });
      return await this.orchestrator.cache.getJSON(key);
    } catch (error) {
      this.logger.error(`Failed to get cached active workflows for org ${orgId}:`, error);
      return null;
    }
  }

  /**
   * Get cached picklist values
   */
  async getPicklistValues(orgId, objectApiName, recordTypeId = 'default') {
    try {
      const key = this.generateKey(this.keyFamilies.PICKLISTS, {
        orgId,
        objectApiName,
        recordTypeId
      });
      return await this.orchestrator.cache.getJSON(key);
    } catch (error) {
      this.logger.error(`Failed to get cached picklist values for ${objectApiName}:`, error);
      return null;
    }
  }

  /**
   * Invalidate cache keys based on changed components
   */
  async invalidateByComponent(orgId, componentId, vertexKind) {
    try {
      const keysToInvalidate = [];
      
      // Always invalidate objects list when any metadata changes
      keysToInvalidate.push(
        this.generateKey(this.keyFamilies.OBJECTS_LIST, { orgId })
      );
      
      // Invalidate impact analysis for this component
      keysToInvalidate.push(
        this.generateKey(this.keyFamilies.DEPS_IMPACTS, { orgId, componentId })
      );
      
      // If it's a field change, invalidate parent object's field catalog
      if (vertexKind === 'field' && componentId.includes('.')) {
        const objectApiName = componentId.split('.')[0];
        keysToInvalidate.push(
          this.generateKey(this.keyFamilies.FIELDS_CATALOG, { 
            orgId, 
            objectApiName 
          })
        );
      }
      
      // If it's a workflow change, invalidate workflows cache
      if (vertexKind === 'flow') {
        keysToInvalidate.push(
          this.generateKey(this.keyFamilies.WORKFLOWS_ACTIVE, { orgId })
        );
      }
      
      // Execute deletions in parallel
      await Promise.all(
        keysToInvalidate.map(key => 
          this.orchestrator.cache.delete(key).catch(error =>
            this.logger.warn(`Failed to invalidate cache key: ${key}`, error)
          )
        )
      );
      
      this.logger.debug(`Invalidated ${keysToInvalidate.length} cache keys for ${componentId}`, {
        orgId,
        componentId,
        vertexKind,
        keys: keysToInvalidate
      });
      
      return keysToInvalidate;
      
    } catch (error) {
      this.logger.error(`Failed to invalidate cache for component ${componentId}:`, error);
      throw error;
    }
  }

  /**
   * Calculate risk level based on impact count
   */
  calculateRiskLevel(impactCount) {
    if (impactCount === 0) return 'none';
    if (impactCount <= 5) return 'low';
    if (impactCount <= 15) return 'medium';
    if (impactCount <= 50) return 'high';
    return 'critical';
  }

  /**
   * Get cache statistics
   */
  async getCacheStats(orgId) {
    try {
      const stats = {
        orgId,
        keyFamilies: {},
        totalKeys: 0
      };
      
      for (const [familyName, template] of Object.entries(this.keyFamilies)) {
        const pattern = template.replace('{orgId}', orgId).replace(/\{[^}]+\}/g, '*');
        
        try {
          // Get keys matching pattern (Redis KEYS command - use sparingly)
          const keys = await this.redis.keys(pattern);
          stats.keyFamilies[familyName] = {
            pattern,
            keyCount: keys.length,
            keys: keys.slice(0, 5) // Show first 5 keys only
          };
          stats.totalKeys += keys.length;
        } catch (error) {
          stats.keyFamilies[familyName] = {
            pattern,
            error: error.message
          };
        }
      }
      
      return stats;
      
    } catch (error) {
      this.logger.error(`Failed to get cache stats for org ${orgId}:`, error);
      throw error;
    }
  }

  async shutdown() {
    this.logger.info('Shutting down MetadataBusinessCache');
    this.redis = null;
  }
}