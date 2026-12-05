/**
 * IntentModeCache - Layer 2: Intent Mode Cache
 *
 * Mode-specific data for heterogeneous orgs within same customer.
 * Different org types (by domain, by acquisition) have different KPIs and analysis patterns.
 *
 * Key prefix: imode:{customerId}:*
 *
 * Intent Modes:
 * - default: Standard single-org or homogeneous customer
 * - homogeneous: Split by region (same domain, cross-org patterns apply)
 * - heterogeneous: Split by business domain (different KPIs per org)
 * - acquisition: Acquired company (legacy handling, mapping required)
 *
 * Source of truth: Sharded ArangoDB graph database + intent_mode_config collection
 * Cache location: Same Redis instance as Haven
 */

import { Logger } from '../utils/logger.js';

export class IntentModeCache {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('IntentModeCache');
    this.redis = null;
    this.db = null;

    // TTLs in seconds
    this.TTL = {
      CONFIG: 3600,              // 1 hour - config rarely changes
      KPIS: 1800,                // 30 minutes
      ACQUISITION_MAPPINGS: 3600, // 1 hour
      RECIPES: 900,              // 15 minutes - fast routing
      HOMOGENEOUS_INSIGHTS: 1800, // 30 minutes
      HETEROGENEOUS_DOMAINS: 1800 // 30 minutes
    };

    // Valid intent modes
    this.VALID_MODES = ['default', 'homogeneous', 'heterogeneous', 'acquisition'];
  }

  async initialize() {
    // Try cache.redis first, fall back to direct redisClient
    this.redis = this.orchestrator.cache?.redis || this.orchestrator.redisClient;
    // Try arango.db first, fall back to metadataGraph.db
    this.db = this.orchestrator.arango?.db || this.orchestrator.metadataGraph?.db;

    if (!this.redis) {
      this.logger.warn('Redis not available - cache operations will be no-ops');
    }
    if (!this.db) {
      this.logger.warn('ArangoDB not available - cannot populate from source');
    }

    // Ensure ArangoDB collections exist
    await this.ensureCollections();

    this.logger.info('IntentModeCache initialized', {
      hasRedis: !!this.redis,
      hasDb: !!this.db,
      dbSource: this.orchestrator.arango?.db ? 'arango' : (this.orchestrator.metadataGraph?.db ? 'metadataGraph' : 'none')
    });
    return { success: true };
  }

  /**
   * Ensure required ArangoDB collections exist
   */
  async ensureCollections() {
    if (!this.db) return;

    const collections = [
      { name: 'intent_mode_config', type: 'document' },
      { name: 'acquisition_mappings', type: 'document' }
    ];

    for (const col of collections) {
      try {
        const collection = this.db.collection(col.name);
        if (!(await collection.exists())) {
          await this.db.createCollection(col.name);
          this.logger.info(`Created collection: ${col.name}`);

          // Add indexes
          if (col.name === 'intent_mode_config') {
            await collection.ensureIndex({ type: 'persistent', fields: ['customerId'], unique: true });
          } else if (col.name === 'acquisition_mappings') {
            await collection.ensureIndex({ type: 'persistent', fields: ['customerId', 'orgId'], unique: true });
            await collection.ensureIndex({ type: 'persistent', fields: ['customerId'] });
          }
        }
      } catch (error) {
        this.logger.warn(`Collection ${col.name}: ${error.message}`);
      }
    }
  }

  // ============ KEY BUILDERS ============

  _key(customerId, ...parts) {
    return `imode:${customerId}:${parts.join(':')}`;
  }

  // ============ MODE CONFIGURATION ============

  /**
   * Get intent mode configuration for customer
   */
  async getModeConfig(customerId) {
    if (!this.redis) return null;

    const key = this._key(customerId, 'config');
    const cached = await this.redis.get(key);

    if (cached) {
      return JSON.parse(cached);
    }

    return await this.populateModeConfig(customerId);
  }

  /**
   * Populate mode config from ArangoDB
   */
  async populateModeConfig(customerId) {
    if (!this.db) return null;

    try {
      const collection = this.db.collection('intent_mode_config');
      const config = await collection.document(customerId);

      const result = {
        customerId,
        defaultMode: config.defaultMode || 'default',
        orgModes: config.orgModes || {},
        modeConfigs: config.modeConfigs || {},
        lastUpdated: new Date().toISOString()
      };

      // Cache result
      if (this.redis) {
        const key = this._key(customerId, 'config');
        await this.redis.set(key, JSON.stringify(result), { EX: this.TTL.CONFIG });
      }

      return result;
    } catch (error) {
      if (error.code === 404 || error.message.includes('document not found')) {
        // Return default config if not found
        return {
          customerId,
          defaultMode: 'default',
          orgModes: {},
          modeConfigs: {},
          lastUpdated: new Date().toISOString()
        };
      }
      this.logger.warn(`Error loading mode config: ${error.message}`);
      return null;
    }
  }

  /**
   * Save/update mode configuration
   */
  async saveModeConfig(customerId, config) {
    if (!this.db) return null;

    const doc = {
      _key: customerId,
      customerId,
      defaultMode: config.defaultMode || 'default',
      orgModes: config.orgModes || {},
      modeConfigs: config.modeConfigs || {},
      updatedAt: new Date().toISOString(),
      updatedBy: config.updatedBy || 'system'
    };

    try {
      const collection = this.db.collection('intent_mode_config');
      await collection.save(doc, { overwriteMode: 'update' });

      // Invalidate cache
      if (this.redis) {
        await this.redis.del(this._key(customerId, 'config'));
      }

      this.logger.info(`Saved mode config for ${customerId}`);
      return doc;
    } catch (error) {
      this.logger.error(`Error saving mode config: ${error.message}`);
      throw error;
    }
  }

  /**
   * Set intent mode for a specific org
   */
  async setOrgMode(customerId, orgId, intentMode) {
    if (!this.VALID_MODES.includes(intentMode)) {
      throw new Error(`Invalid intent mode: ${intentMode}`);
    }

    const config = await this.getModeConfig(customerId) || {
      defaultMode: 'default',
      orgModes: {},
      modeConfigs: {}
    };

    config.orgModes[orgId] = intentMode;

    await this.saveModeConfig(customerId, config);

    // Also update OrgRegistry
    const orgRegistry = this.orchestrator.orgRegistry;
    if (orgRegistry) {
      await orgRegistry.setOrgIntentMode(orgId, intentMode);
    }

    return config;
  }

  // ============ MODE-SPECIFIC KPIS ============

  /**
   * Get KPIs for a specific intent mode
   */
  async getModeKpis(customerId, intentMode) {
    if (!this.redis) return null;

    const key = this._key(customerId, intentMode, 'kpis');
    const cached = await this.redis.get(key);

    if (cached) {
      return JSON.parse(cached);
    }

    return await this.populateModeKpis(customerId, intentMode);
  }

  /**
   * Populate mode-specific KPIs
   */
  async populateModeKpis(customerId, intentMode) {
    const config = await this.getModeConfig(customerId);
    if (!config) return null;

    // Get orgs with this mode
    const orgsWithMode = Object.entries(config.orgModes)
      .filter(([_, mode]) => mode === intentMode)
      .map(([orgId]) => orgId);

    const kpis = {
      intentMode,
      orgs: orgsWithMode,
      kpiDefinitions: {},
      lastUpdated: new Date().toISOString()
    };

    // Define KPIs based on mode type
    for (const orgId of orgsWithMode) {
      switch (intentMode) {
        case 'heterogeneous':
          // Different KPIs based on inferred domain
          const domain = await this.inferOrgDomain(orgId);
          kpis.kpiDefinitions[orgId] = this.getKpisForDomain(domain);
          break;

        case 'acquisition':
          // Migration-focused KPIs
          kpis.kpiDefinitions[orgId] = {
            primaryKpis: ['MigrationProgress', 'LegacyDataQuality', 'MappingCoverage'],
            thresholds: { automationComplexity: 'high', acceptable: true }
          };
          break;

        case 'homogeneous':
          // Cross-org comparison KPIs
          kpis.kpiDefinitions[orgId] = {
            primaryKpis: ['SchemaDivergence', 'AutomationParity', 'DataQuality'],
            thresholds: { automationComplexity: 'medium', acceptable: true }
          };
          break;

        default:
          kpis.kpiDefinitions[orgId] = {
            primaryKpis: ['TechnicalDebt', 'AutomationComplexity', 'SecurityScore'],
            thresholds: { automationComplexity: 'low', acceptable: true }
          };
      }
    }

    // Cache result
    if (this.redis) {
      const key = this._key(customerId, intentMode, 'kpis');
      await this.redis.set(key, JSON.stringify(kpis), { EX: this.TTL.KPIS });
    }

    return kpis;
  }

  /**
   * Infer org domain from metadata
   */
  async inferOrgDomain(orgId) {
    if (!this.db) return 'general';

    try {
      // Check for domain-specific objects
      const query = `
        FOR o IN org_${orgId}_objects
          FILTER o.name IN ['Opportunity', 'Quote', 'Lead']
          RETURN o.name
      `;
      const cursor = await this.db.query(query);
      const salesObjects = await cursor.all();

      if (salesObjects.length >= 2) return 'sales';

      const serviceQuery = `
        FOR o IN org_${orgId}_objects
          FILTER o.name IN ['Case', 'Knowledge', 'Entitlement']
          RETURN o.name
      `;
      const serviceCursor = await this.db.query(serviceQuery);
      const serviceObjects = await serviceCursor.all();

      if (serviceObjects.length >= 2) return 'service';

      const marketingQuery = `
        FOR o IN org_${orgId}_objects
          FILTER o.name IN ['Campaign', 'CampaignMember', 'Lead']
          RETURN o.name
      `;
      const marketingCursor = await this.db.query(marketingQuery);
      const marketingObjects = await marketingCursor.all();

      if (marketingObjects.length >= 2) return 'marketing';

      return 'general';
    } catch (error) {
      return 'general';
    }
  }

  /**
   * Get KPIs for a specific domain
   */
  getKpisForDomain(domain) {
    const domainKpis = {
      sales: {
        primaryKpis: ['OpportunityWinRate', 'PipelineVelocity', 'QuoteAccuracy'],
        thresholds: { automationComplexity: 'high', acceptable: true }
      },
      service: {
        primaryKpis: ['CaseResolutionTime', 'CustomerSatisfaction', 'FirstContactResolution'],
        thresholds: { automationComplexity: 'medium', acceptable: true }
      },
      marketing: {
        primaryKpis: ['LeadConversionRate', 'CampaignROI', 'EngagementScore'],
        thresholds: { automationComplexity: 'medium', acceptable: true }
      },
      general: {
        primaryKpis: ['TechnicalDebt', 'AutomationComplexity', 'DataQuality'],
        thresholds: { automationComplexity: 'low', acceptable: true }
      }
    };

    return domainKpis[domain] || domainKpis.general;
  }

  // ============ ACQUISITION MAPPINGS ============

  /**
   * Get acquisition mappings for an org
   */
  async getAcquisitionMappings(customerId, orgId) {
    if (!this.redis) return null;

    const key = this._key(customerId, 'acquisition', orgId, 'mappings');
    const cached = await this.redis.get(key);

    if (cached) {
      return JSON.parse(cached);
    }

    return await this.populateAcquisitionMappings(customerId, orgId);
  }

  /**
   * Populate acquisition mappings from ArangoDB
   */
  async populateAcquisitionMappings(customerId, orgId) {
    if (!this.db) return null;

    try {
      const collection = this.db.collection('acquisition_mappings');
      const doc = await collection.document(`${customerId}:${orgId}`);

      const result = {
        orgId,
        customerId,
        sourceSystem: doc.sourceSystem,
        objectMappings: doc.objectMappings || {},
        fieldMappings: doc.fieldMappings || {},
        unmappedObjects: doc.unmappedObjects || [],
        migrationStatus: doc.migrationStatus || { complete: 0, pending: 0, failed: 0 },
        lastUpdated: new Date().toISOString()
      };

      // Cache result
      if (this.redis) {
        const key = this._key(customerId, 'acquisition', orgId, 'mappings');
        await this.redis.set(key, JSON.stringify(result), { EX: this.TTL.ACQUISITION_MAPPINGS });
      }

      return result;
    } catch (error) {
      if (error.code === 404 || error.message.includes('document not found')) {
        return null;
      }
      this.logger.warn(`Error loading acquisition mappings: ${error.message}`);
      return null;
    }
  }

  /**
   * Save acquisition mappings
   */
  async saveAcquisitionMappings(customerId, orgId, mappings) {
    if (!this.db) return null;

    const doc = {
      _key: `${customerId}:${orgId}`,
      customerId,
      orgId,
      sourceSystem: mappings.sourceSystem || 'Unknown',
      objectMappings: mappings.objectMappings || {},
      fieldMappings: mappings.fieldMappings || {},
      unmappedObjects: mappings.unmappedObjects || [],
      migrationStatus: mappings.migrationStatus || { complete: 0, pending: 0, failed: 0 },
      createdAt: mappings.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      const collection = this.db.collection('acquisition_mappings');
      await collection.save(doc, { overwriteMode: 'update' });

      // Invalidate cache
      if (this.redis) {
        await this.redis.del(this._key(customerId, 'acquisition', orgId, 'mappings'));
      }

      this.logger.info(`Saved acquisition mappings for ${orgId}`);
      return doc;
    } catch (error) {
      this.logger.error(`Error saving acquisition mappings: ${error.message}`);
      throw error;
    }
  }

  // ============ RECIPE OVERRIDES ============

  /**
   * Get recipe overrides for intent mode
   */
  async getRecipeOverrides(customerId, intentMode) {
    if (!this.redis) return null;

    const key = this._key(customerId, intentMode, 'recipes');
    const cached = await this.redis.get(key);

    if (cached) {
      return JSON.parse(cached);
    }

    // Get from mode config
    const config = await this.getModeConfig(customerId);
    if (!config?.modeConfigs?.[intentMode]?.recipeOverrides) {
      return { intentMode, recipeOverrides: {} };
    }

    const result = {
      intentMode,
      recipeOverrides: config.modeConfigs[intentMode].recipeOverrides,
      lastUpdated: new Date().toISOString()
    };

    // Cache result
    if (this.redis) {
      const key = this._key(customerId, intentMode, 'recipes');
      await this.redis.set(key, JSON.stringify(result), { EX: this.TTL.RECIPES });
    }

    return result;
  }

  /**
   * Set recipe override for intent mode
   */
  async setRecipeOverride(customerId, intentMode, intentId, recipeId) {
    const config = await this.getModeConfig(customerId) || {
      defaultMode: 'default',
      orgModes: {},
      modeConfigs: {}
    };

    if (!config.modeConfigs[intentMode]) {
      config.modeConfigs[intentMode] = { recipeOverrides: {} };
    }
    if (!config.modeConfigs[intentMode].recipeOverrides) {
      config.modeConfigs[intentMode].recipeOverrides = {};
    }

    config.modeConfigs[intentMode].recipeOverrides[intentId] = recipeId;

    await this.saveModeConfig(customerId, config);

    // Invalidate recipe cache
    if (this.redis) {
      await this.redis.del(this._key(customerId, intentMode, 'recipes'));
    }

    return config.modeConfigs[intentMode].recipeOverrides;
  }

  // ============ HOMOGENEOUS INSIGHTS ============

  /**
   * Get aggregated insights for homogeneous orgs
   */
  async getHomogeneousInsights(customerId) {
    if (!this.redis) return null;

    const key = this._key(customerId, 'homogeneous', 'insights');
    const cached = await this.redis.get(key);

    if (cached) {
      return JSON.parse(cached);
    }

    return await this.populateHomogeneousInsights(customerId);
  }

  /**
   * Populate homogeneous insights aggregation
   */
  async populateHomogeneousInsights(customerId) {
    if (!this.db) return null;

    const config = await this.getModeConfig(customerId);

    // Get orgs with homogeneous mode
    const homogeneousOrgs = Object.entries(config?.orgModes || {})
      .filter(([_, mode]) => mode === 'homogeneous')
      .map(([orgId]) => orgId);

    if (homogeneousOrgs.length === 0) {
      // If no explicit homogeneous orgs, use all customer orgs
      const crossOrgCache = new (await import('./CrossOrgIndexCache.js')).CrossOrgIndexCache(this.orchestrator);
      await crossOrgCache.initialize();
      homogeneousOrgs.push(...await crossOrgCache.getCustomerOrgs(customerId));
    }

    const insights = {
      aggregatedMetrics: {
        totalObjects: 0,
        totalAutomations: 0,
        totalFields: 0,
        sharedSchemaScore: 0
      },
      perOrgMetrics: {},
      recommendations: [],
      lastUpdated: new Date().toISOString()
    };

    // Gather metrics from each org
    for (const orgId of homogeneousOrgs) {
      try {
        const objectCount = await this.db.query(`RETURN LENGTH(org_${orgId}_objects)`);
        const fieldCount = await this.db.query(`RETURN LENGTH(org_${orgId}_fields)`);
        const flowCount = await this.db.query(`RETURN LENGTH(org_${orgId}_flows)`);
        const triggerCount = await this.db.query(`RETURN LENGTH(org_${orgId}_apex_triggers)`);

        const objects = (await objectCount.all())[0] || 0;
        const fields = (await fieldCount.all())[0] || 0;
        const flows = (await flowCount.all())[0] || 0;
        const triggers = (await triggerCount.all())[0] || 0;

        insights.perOrgMetrics[orgId] = {
          objects,
          fields,
          automations: flows + triggers
        };

        insights.aggregatedMetrics.totalObjects += objects;
        insights.aggregatedMetrics.totalFields += fields;
        insights.aggregatedMetrics.totalAutomations += flows + triggers;
      } catch (error) {
        this.logger.warn(`Error getting metrics for ${orgId}: ${error.message}`);
      }
    }

    // Calculate shared schema score from cross-org cache
    try {
      const crossOrgCache = new (await import('./CrossOrgIndexCache.js')).CrossOrgIndexCache(this.orchestrator);
      await crossOrgCache.initialize();
      const objectIndex = await crossOrgCache.getObjectIndex(customerId);

      if (objectIndex) {
        const totalUniqueObjects = Object.keys(objectIndex.objects).length;
        const commonObjects = objectIndex.commonObjects.length;
        insights.aggregatedMetrics.sharedSchemaScore =
          totalUniqueObjects > 0 ? commonObjects / totalUniqueObjects : 0;

        // Generate recommendations
        if (insights.aggregatedMetrics.sharedSchemaScore < 0.5) {
          insights.recommendations.push({
            type: 'SCHEMA_DIVERGENCE',
            priority: 'high',
            description: 'Schema divergence detected - consider standardization'
          });
        }

        // Check for consolidation opportunities
        for (const [orgId, uniqueObjects] of Object.entries(objectIndex.uniqueToOrg || {})) {
          if (uniqueObjects.length > 10) {
            insights.recommendations.push({
              type: 'CONSOLIDATION_CANDIDATE',
              org: orgId,
              count: uniqueObjects.length,
              description: `${uniqueObjects.length} objects unique to this org`
            });
          }
        }
      }
    } catch (error) {
      this.logger.warn(`Error calculating schema score: ${error.message}`);
    }

    // Cache result
    if (this.redis) {
      const key = this._key(customerId, 'homogeneous', 'insights');
      await this.redis.set(key, JSON.stringify(insights), { EX: this.TTL.HOMOGENEOUS_INSIGHTS });
    }

    return insights;
  }

  // ============ HETEROGENEOUS DOMAINS ============

  /**
   * Get domain breakdown for heterogeneous orgs
   */
  async getHeterogeneousDomains(customerId) {
    if (!this.redis) return null;

    const key = this._key(customerId, 'heterogeneous', 'domains');
    const cached = await this.redis.get(key);

    if (cached) {
      return JSON.parse(cached);
    }

    return await this.populateHeterogeneousDomains(customerId);
  }

  /**
   * Populate domain breakdown for heterogeneous customer
   */
  async populateHeterogeneousDomains(customerId) {
    const config = await this.getModeConfig(customerId);

    // Get orgs with heterogeneous mode
    const heteroOrgs = Object.entries(config?.orgModes || {})
      .filter(([_, mode]) => mode === 'heterogeneous')
      .map(([orgId]) => orgId);

    if (heteroOrgs.length === 0) return null;

    const domains = {
      domains: {},
      sharedObjects: [],
      domainBoundaries: {},
      lastUpdated: new Date().toISOString()
    };

    // Infer domain for each org
    for (const orgId of heteroOrgs) {
      const domain = await this.inferOrgDomain(orgId);

      if (!domains.domains[domain]) {
        domains.domains[domain] = { orgs: [], primaryObjects: [] };
      }
      domains.domains[domain].orgs.push(orgId);

      // Add primary objects for domain
      if (domain === 'sales') {
        domains.domains[domain].primaryObjects = ['Opportunity', 'Quote', 'Lead'];
      } else if (domain === 'service') {
        domains.domains[domain].primaryObjects = ['Case', 'Knowledge', 'Entitlement'];
      } else if (domain === 'marketing') {
        domains.domains[domain].primaryObjects = ['Campaign', 'CampaignMember', 'Lead'];
      }
    }

    // Find shared objects across domains
    domains.sharedObjects = ['Account', 'Contact', 'User'];

    // Identify domain boundaries (objects that span domains)
    for (const obj of ['Lead']) {
      const domainsWithObj = Object.entries(domains.domains)
        .filter(([_, d]) => d.primaryObjects.includes(obj))
        .map(([name]) => name);

      if (domainsWithObj.length > 1) {
        domains.domainBoundaries[obj] = {
          sharedBy: domainsWithObj,
          conflictRisk: 'medium',
          description: `${obj} is used by multiple domains - may have conflicting automations`
        };
      }
    }

    // Cache result
    if (this.redis) {
      const key = this._key(customerId, 'heterogeneous', 'domains');
      await this.redis.set(key, JSON.stringify(domains), { EX: this.TTL.HETEROGENEOUS_DOMAINS });
    }

    return domains;
  }

  // ============ CACHE INVALIDATION ============

  /**
   * Invalidate all intent mode caches for a customer
   */
  async invalidateCustomer(customerId) {
    if (!this.redis) return;

    const patterns = await this.redis.keys(`imode:${customerId}:*`);

    if (patterns.length > 0) {
      await this.redis.del(...patterns);
    }

    this.logger.info(`Invalidated ${patterns.length} intent mode cache keys for ${customerId}`);
  }

  /**
   * Refresh all intent mode caches for a customer
   */
  async refreshAll(customerId) {
    await this.invalidateCustomer(customerId);

    const config = await this.populateModeConfig(customerId);

    // Refresh mode-specific caches based on org modes
    const modes = new Set(Object.values(config?.orgModes || {}));

    for (const mode of modes) {
      await this.populateModeKpis(customerId, mode);

      if (mode === 'homogeneous') {
        await this.populateHomogeneousInsights(customerId);
      } else if (mode === 'heterogeneous') {
        await this.populateHeterogeneousDomains(customerId);
      } else if (mode === 'acquisition') {
        // Refresh acquisition mappings for each acquisition org
        const acquisitionOrgs = Object.entries(config.orgModes)
          .filter(([_, m]) => m === 'acquisition')
          .map(([orgId]) => orgId);

        for (const orgId of acquisitionOrgs) {
          await this.populateAcquisitionMappings(customerId, orgId);
        }
      }
    }

    this.logger.info(`Refreshed all intent mode caches for ${customerId}`);
  }
}
