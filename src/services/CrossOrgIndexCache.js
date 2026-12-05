/**
 * CrossOrgIndexCache - Layer 1: Cross-Org Index Cache
 *
 * Lightweight output graph with custom index for cross-org queries.
 * Sits ON TOP of Haven (existing 5-layer org-specific cache).
 *
 * Key prefix: xorg:{customerId}:*
 *
 * Features:
 * - Cross-org object/field inventory
 * - Homogeneous org pattern detection
 * - Cross-org dependency graph
 * - Common vs unique object detection
 *
 * Source of truth: Sharded ArangoDB graph database
 * Cache location: Same Redis instance as Haven
 */

import { Logger } from '../utils/logger.js';

export class CrossOrgIndexCache {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('CrossOrgIndexCache');
    this.redis = null;
    this.db = null;

    // TTLs in seconds
    this.TTL = {
      ORGS: 3600,           // 1 hour - org membership rarely changes
      OBJECTS_INDEX: 1800,  // 30 minutes
      FIELDS: 1800,         // 30 minutes
      AUTOMATIONS: 900,     // 15 minutes
      DEPS_GRAPH: 1800,     // 30 minutes
      PATTERNS: 3600        // 1 hour
    };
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

    this.logger.info('CrossOrgIndexCache initialized', {
      hasRedis: !!this.redis,
      hasDb: !!this.db,
      dbSource: this.orchestrator.arango?.db ? 'arango' : (this.orchestrator.metadataGraph?.db ? 'metadataGraph' : 'none')
    });
    return { success: true };
  }

  // ============ KEY BUILDERS ============

  _key(customerId, type, subkey = null) {
    return subkey
      ? `xorg:${customerId}:${type}:${subkey}`
      : `xorg:${customerId}:${type}`;
  }

  // ============ CUSTOMER ORG MANAGEMENT ============

  /**
   * Get all orgs for a customer
   */
  async getCustomerOrgs(customerId) {
    if (!this.redis) return [];

    const key = this._key(customerId, 'orgs');
    const cached = await this.redis.sMembers(key);

    if (cached?.length > 0) {
      return cached;
    }

    // Populate from OrgRegistry if not cached
    return await this.populateCustomerOrgs(customerId);
  }

  /**
   * Add org to customer's org set
   */
  async addOrgToCustomer(customerId, orgId) {
    if (!this.redis) return;

    const key = this._key(customerId, 'orgs');
    await this.redis.sAdd(key, orgId);
    await this.redis.expire(key, this.TTL.ORGS);

    this.logger.info(`Added org ${orgId} to customer ${customerId}`);
  }

  /**
   * Populate customer orgs from OrgRegistry
   */
  async populateCustomerOrgs(customerId) {
    const orgRegistry = this.orchestrator.orgRegistry;
    if (!orgRegistry) return [];

    // Get all orgs and filter by customerName
    const allOrgs = await orgRegistry.getAllOrgsWithPrimary();
    const customerOrgs = allOrgs.filter(o => o.customerName === customerId);
    const orgIds = customerOrgs.map(o => o.orgId || o._key).filter(Boolean);

    if (orgIds.length > 0 && this.redis) {
      const key = this._key(customerId, 'orgs');
      await this.redis.sAdd(key, ...orgIds);
      await this.redis.expire(key, this.TTL.ORGS);
    }

    this.logger.debug(`Populated ${orgIds.length} orgs for customer ${customerId}`);
    return orgIds;
  }

  // ============ CROSS-ORG OBJECT INDEX ============

  /**
   * Get cross-org object index from cache
   * @param {string} customerId - Customer identifier
   * @param {Object} options - Options
   * @param {boolean} options.forceRefresh - Force rebuild from DB
   * @param {string[]} options.requiredOrgs - If provided, refresh if any org is missing
   */
  async getObjectIndex(customerId, options = {}) {
    if (!this.redis) return null;

    const key = this._key(customerId, 'objects', 'index');

    // Check if we need to force refresh
    if (!options.forceRefresh) {
      const cached = await this.redis.get(key);
      if (cached) {
        const parsed = JSON.parse(cached);

        // If requiredOrgs specified, check if all are present
        if (options.requiredOrgs?.length > 0) {
          const cachedOrgs = new Set();
          Object.values(parsed.objects || {}).forEach(obj => {
            obj.orgs?.forEach(o => cachedOrgs.add(o));
          });

          const missingOrgs = options.requiredOrgs.filter(o => !cachedOrgs.has(o));
          if (missingOrgs.length > 0) {
            this.logger.info(`Cache missing orgs ${missingOrgs.join(', ')} - refreshing`);
            // Fall through to rebuild
          } else {
            return parsed;
          }
        } else {
          return parsed;
        }
      }
    }

    // Populate if not cached or force refresh
    return await this.populateObjectIndex(customerId);
  }

  /**
   * Populate cross-org object index from ArangoDB
   */
  async populateObjectIndex(customerId) {
    if (!this.db) return null;

    const orgs = await this.getCustomerOrgs(customerId);
    if (orgs.length === 0) {
      this.logger.warn(`No orgs found for customer ${customerId}`);
      return null;
    }

    const objectIndex = {
      objects: {},
      commonObjects: [],
      uniqueToOrg: {},
      lastUpdated: new Date().toISOString()
    };

    // Query each org's objects
    for (const orgId of orgs) {
      try {
        const query = `
          FOR o IN org_${orgId}_objects
            RETURN {
              name: o.name,
              label: o.label,
              isCustom: o.isCustom,
              fieldCount: o.fieldCount
            }
        `;
        const cursor = await this.db.query(query);
        const objects = await cursor.all();

        for (const obj of objects) {
          if (!objectIndex.objects[obj.name]) {
            objectIndex.objects[obj.name] = {
              orgs: [],
              fieldCount: {},
              isCustom: obj.isCustom,
              label: obj.label
            };
          }
          objectIndex.objects[obj.name].orgs.push(orgId);
          objectIndex.objects[obj.name].fieldCount[orgId] = obj.fieldCount;
        }
      } catch (error) {
        this.logger.warn(`Error querying objects for org ${orgId}: ${error.message}`);
      }
    }

    // Calculate common objects (present in ALL orgs)
    objectIndex.commonObjects = Object.entries(objectIndex.objects)
      .filter(([_, data]) => data.orgs.length === orgs.length)
      .map(([name]) => name);

    // Calculate unique-to-org objects
    for (const orgId of orgs) {
      objectIndex.uniqueToOrg[orgId] = Object.entries(objectIndex.objects)
        .filter(([_, data]) => data.orgs.length === 1 && data.orgs[0] === orgId)
        .map(([name]) => name);
    }

    // Cache result
    if (this.redis) {
      const key = this._key(customerId, 'objects', 'index');
      await this.redis.set(key, JSON.stringify(objectIndex), { EX: this.TTL.OBJECTS_INDEX });
    }

    this.logger.info(`Populated object index for ${customerId}: ${Object.keys(objectIndex.objects).length} objects, ${objectIndex.commonObjects.length} common`);

    return objectIndex;
  }

  // ============ CROSS-ORG FIELD COMPARISON ============

  /**
   * Get field comparison for an object across orgs
   */
  async getFieldComparison(customerId, objectApiName) {
    if (!this.redis) return null;

    const key = this._key(customerId, 'fields', objectApiName);
    const cached = await this.redis.get(key);

    if (cached) {
      return JSON.parse(cached);
    }

    return await this.populateFieldComparison(customerId, objectApiName);
  }

  /**
   * Populate field comparison for an object across customer orgs
   */
  async populateFieldComparison(customerId, objectApiName) {
    if (!this.db) return null;

    const orgs = await this.getCustomerOrgs(customerId);
    if (orgs.length === 0) return null;

    const fieldComparison = {
      objectName: objectApiName,
      fieldsByOrg: {},
      commonFields: [],
      divergentFields: {
        onlyIn: {},
        typeMismatch: []
      },
      lastUpdated: new Date().toISOString()
    };

    const allFieldsByOrg = {};

    // Query fields from each org
    for (const orgId of orgs) {
      try {
        const query = `
          FOR f IN org_${orgId}_fields
            FILTER f.objectName == @objectName
            RETURN {
              name: f.name,
              label: f.label,
              type: f.type,
              isCustom: f.isCustom,
              isRequired: f.isRequired
            }
        `;
        const cursor = await this.db.query(query, { objectName: objectApiName });
        const fields = await cursor.all();

        allFieldsByOrg[orgId] = fields;
        fieldComparison.fieldsByOrg[orgId] = {
          fields: fields.map(f => f.name),
          customCount: fields.filter(f => f.isCustom).length,
          standardCount: fields.filter(f => !f.isCustom).length
        };
      } catch (error) {
        this.logger.warn(`Error querying fields for ${objectApiName} in ${orgId}: ${error.message}`);
        fieldComparison.fieldsByOrg[orgId] = { fields: [], customCount: 0, standardCount: 0 };
      }
    }

    // Calculate common fields (present in ALL orgs)
    const allFieldNames = new Set();
    Object.values(allFieldsByOrg).forEach(fields => {
      fields.forEach(f => allFieldNames.add(f.name));
    });

    for (const fieldName of allFieldNames) {
      const presentIn = orgs.filter(orgId =>
        allFieldsByOrg[orgId]?.some(f => f.name === fieldName)
      );

      if (presentIn.length === orgs.length) {
        fieldComparison.commonFields.push(fieldName);

        // Check for type mismatches
        const types = presentIn.map(orgId => {
          const field = allFieldsByOrg[orgId].find(f => f.name === fieldName);
          return { orgId, type: field?.type };
        });

        const uniqueTypes = [...new Set(types.map(t => t.type))];
        if (uniqueTypes.length > 1) {
          fieldComparison.divergentFields.typeMismatch.push({
            field: fieldName,
            types: Object.fromEntries(types.map(t => [t.orgId, t.type]))
          });
        }
      } else {
        // Field only in some orgs
        for (const orgId of presentIn) {
          if (!fieldComparison.divergentFields.onlyIn[orgId]) {
            fieldComparison.divergentFields.onlyIn[orgId] = [];
          }
          fieldComparison.divergentFields.onlyIn[orgId].push(fieldName);
        }
      }
    }

    // Cache result
    if (this.redis) {
      const key = this._key(customerId, 'fields', objectApiName);
      await this.redis.set(key, JSON.stringify(fieldComparison), { EX: this.TTL.FIELDS });
    }

    this.logger.info(`Populated field comparison for ${objectApiName}: ${fieldComparison.commonFields.length} common, ${fieldComparison.divergentFields.typeMismatch.length} mismatches`);

    return fieldComparison;
  }

  // ============ CROSS-ORG AUTOMATION INDEX ============

  /**
   * Get automation index across customer orgs
   * @param {string} customerId - Customer identifier
   * @param {Object} options - Options
   * @param {boolean} options.forceRefresh - Force rebuild from DB
   * @param {string[]} options.requiredOrgs - If provided, refresh if any org is missing
   */
  async getAutomationIndex(customerId, options = {}) {
    if (!this.redis) return null;

    const key = this._key(customerId, 'automations', 'index');

    if (!options.forceRefresh) {
      const cached = await this.redis.get(key);
      if (cached) {
        const parsed = JSON.parse(cached);

        // If requiredOrgs specified, check if all are present
        if (options.requiredOrgs?.length > 0) {
          const cachedOrgs = new Set(Object.keys(parsed.totalByOrg || {}));
          const missingOrgs = options.requiredOrgs.filter(o => !cachedOrgs.has(o));
          if (missingOrgs.length > 0) {
            this.logger.info(`Automation cache missing orgs ${missingOrgs.join(', ')} - refreshing`);
            // Fall through to rebuild
          } else {
            return parsed;
          }
        } else {
          return parsed;
        }
      }
    }

    return await this.populateAutomationIndex(customerId);
  }

  /**
   * Populate automation index from ArangoDB
   */
  async populateAutomationIndex(customerId) {
    if (!this.db) return null;

    const orgs = await this.getCustomerOrgs(customerId);
    if (orgs.length === 0) return null;

    const automationIndex = {
      byObject: {},
      totalByOrg: {},
      duplicatePatterns: [],
      lastUpdated: new Date().toISOString()
    };

    for (const orgId of orgs) {
      automationIndex.totalByOrg[orgId] = 0;

      try {
        // Count flows by trigger object (uses triggerObject field, not objectApiName)
        const flowsQuery = `
          FOR f IN org_${orgId}_flows
            FILTER f.triggerObject != null
            COLLECT obj = f.triggerObject WITH COUNT INTO cnt
            RETURN { object: obj, flows: cnt }
        `;
        const flowsCursor = await this.db.query(flowsQuery);
        const flowsByObject = await flowsCursor.all();

        // Count triggers (uses objectName)
        const triggersQuery = `
          FOR t IN org_${orgId}_apex_triggers
            FILTER t.objectName != null
            COLLECT obj = t.objectName WITH COUNT INTO cnt
            RETURN { object: obj, triggers: cnt }
        `;
        const triggersCursor = await this.db.query(triggersQuery);
        const triggersByObject = await triggersCursor.all();

        // Count validation rules (uses entityDefinitionId which contains the object API name)
        const validationQuery = `
          FOR v IN org_${orgId}_validation_rules
            FILTER v.entityDefinitionId != null
            COLLECT obj = v.entityDefinitionId WITH COUNT INTO cnt
            RETURN { object: obj, validationRules: cnt }
        `;
        const validationCursor = await this.db.query(validationQuery);
        const validationByObject = await validationCursor.all();

        // Aggregate by object
        const objects = new Set([
          ...flowsByObject.map(f => f.object),
          ...triggersByObject.map(t => t.object),
          ...validationByObject.map(v => v.object)
        ].filter(Boolean));

        for (const obj of objects) {
          if (!automationIndex.byObject[obj]) {
            automationIndex.byObject[obj] = {};
          }

          const flows = flowsByObject.find(f => f.object === obj)?.flows || 0;
          const triggers = triggersByObject.find(t => t.object === obj)?.triggers || 0;
          const validationRules = validationByObject.find(v => v.object === obj)?.validationRules || 0;

          automationIndex.byObject[obj][orgId] = { flows, triggers, validationRules };
          automationIndex.totalByOrg[orgId] += flows + triggers + validationRules;
        }
      } catch (error) {
        this.logger.warn(`Error querying automations for ${orgId}: ${error.message}`);
      }
    }

    // Cache result
    if (this.redis) {
      const key = this._key(customerId, 'automations', 'index');
      await this.redis.set(key, JSON.stringify(automationIndex), { EX: this.TTL.AUTOMATIONS });
    }

    this.logger.info(`Populated automation index for ${customerId}: ${Object.keys(automationIndex.byObject).length} objects with automations`);

    return automationIndex;
  }

  // ============ CROSS-ORG DEPENDENCY GRAPH ============

  /**
   * Get lightweight cross-org dependency graph
   */
  async getDependencyGraph(customerId) {
    if (!this.redis) return null;

    const key = this._key(customerId, 'deps', 'graph');
    const cached = await this.redis.get(key);

    if (cached) {
      return JSON.parse(cached);
    }

    return await this.populateDependencyGraph(customerId);
  }

  /**
   * Populate lightweight dependency graph
   */
  async populateDependencyGraph(customerId) {
    if (!this.db) return null;

    const orgs = await this.getCustomerOrgs(customerId);
    if (orgs.length === 0) return null;

    const depsGraph = {
      nodes: [],
      crossOrgEdges: [],
      lastUpdated: new Date().toISOString()
    };

    // Get high-impact objects from each org
    for (const orgId of orgs) {
      try {
        const query = `
          FOR o IN org_${orgId}_objects
            FILTER o.inboundCount > 10 OR o.outboundCount > 5
            SORT o.inboundCount DESC
            LIMIT 50
            RETURN {
              name: o.name,
              inboundCount: o.inboundCount,
              outboundCount: o.outboundCount
            }
        `;
        const cursor = await this.db.query(query);
        const objects = await cursor.all();

        for (const obj of objects) {
          depsGraph.nodes.push({
            id: `${orgId}:${obj.name}`,
            org: orgId,
            type: 'object',
            name: obj.name,
            edgeCount: (obj.inboundCount || 0) + (obj.outboundCount || 0)
          });
        }
      } catch (error) {
        this.logger.warn(`Error querying deps for ${orgId}: ${error.message}`);
      }
    }

    // Detect cross-org mapping candidates (same object name in multiple orgs)
    const objectsByName = {};
    for (const node of depsGraph.nodes) {
      if (!objectsByName[node.name]) {
        objectsByName[node.name] = [];
      }
      objectsByName[node.name].push(node);
    }

    for (const [name, nodes] of Object.entries(objectsByName)) {
      if (nodes.length > 1) {
        // Create MAPS_TO edges between same objects in different orgs
        for (let i = 0; i < nodes.length - 1; i++) {
          depsGraph.crossOrgEdges.push({
            from: nodes[i].id,
            to: nodes[i + 1].id,
            type: 'MAPS_TO',
            objectName: name
          });
        }
      }
    }

    // Cache result
    if (this.redis) {
      const key = this._key(customerId, 'deps', 'graph');
      await this.redis.set(key, JSON.stringify(depsGraph), { EX: this.TTL.DEPS_GRAPH });
    }

    this.logger.info(`Populated deps graph for ${customerId}: ${depsGraph.nodes.length} nodes, ${depsGraph.crossOrgEdges.length} cross-org edges`);

    return depsGraph;
  }

  // ============ CROSS-ORG PATTERN DETECTION ============

  /**
   * Get detected patterns across customer orgs
   */
  async getPatterns(customerId) {
    if (!this.redis) return null;

    const key = this._key(customerId, 'patterns');
    const cached = await this.redis.get(key);

    if (cached) {
      return JSON.parse(cached);
    }

    return await this.populatePatterns(customerId);
  }

  /**
   * Detect patterns across customer orgs
   */
  async populatePatterns(customerId) {
    const objectIndex = await this.getObjectIndex(customerId);
    const automationIndex = await this.getAutomationIndex(customerId);

    if (!objectIndex) return null;

    const orgs = await this.getCustomerOrgs(customerId);

    const patterns = {
      homogeneousPatterns: [],
      mergeOpportunities: [],
      lastUpdated: new Date().toISOString()
    };

    // Pattern: Shared Schema (high overlap in objects)
    const totalObjects = Object.keys(objectIndex.objects).length;
    const commonCount = objectIndex.commonObjects.length;
    const schemaOverlapScore = totalObjects > 0 ? commonCount / totalObjects : 0;

    if (schemaOverlapScore > 0.7) {
      patterns.homogeneousPatterns.push({
        type: 'SHARED_SCHEMA',
        objects: objectIndex.commonObjects.slice(0, 20),
        confidence: schemaOverlapScore,
        description: `${Math.round(schemaOverlapScore * 100)}% of objects are common across all orgs`
      });
    }

    // Pattern: Divergent Automation (same object, different automation counts)
    if (automationIndex) {
      for (const [objectName, orgAutomations] of Object.entries(automationIndex.byObject)) {
        const counts = Object.values(orgAutomations).map(a =>
          (a.flows || 0) + (a.triggers || 0) + (a.validationRules || 0)
        );

        if (counts.length > 1) {
          const max = Math.max(...counts);
          const min = Math.min(...counts);

          if (max > 0 && min > 0 && max / min > 2) {
            patterns.homogeneousPatterns.push({
              type: 'DIVERGENT_AUTOMATION',
              object: objectName,
              details: orgAutomations,
              confidence: 0.8,
              description: `Automation counts differ significantly (${min} to ${max})`
            });
          }
        }
      }
    }

    // Merge Opportunity: Unique objects in one org that could be consolidated
    for (const [orgId, uniqueObjects] of Object.entries(objectIndex.uniqueToOrg)) {
      if (uniqueObjects.length > 5) {
        patterns.mergeOpportunities.push({
          type: 'CONSOLIDATION_CANDIDATE',
          org: orgId,
          objects: uniqueObjects.slice(0, 10),
          count: uniqueObjects.length,
          description: `${uniqueObjects.length} objects unique to this org - consider consolidation`
        });
      }
    }

    // Cache result
    if (this.redis) {
      const key = this._key(customerId, 'patterns');
      await this.redis.set(key, JSON.stringify(patterns), { EX: this.TTL.PATTERNS });
    }

    this.logger.info(`Detected ${patterns.homogeneousPatterns.length} patterns, ${patterns.mergeOpportunities.length} merge opportunities`);

    return patterns;
  }

  // ============ CACHE INVALIDATION ============

  /**
   * Invalidate all cross-org caches for a customer
   */
  async invalidateCustomer(customerId) {
    if (!this.redis) return;

    const patterns = [
      this._key(customerId, 'orgs'),
      this._key(customerId, 'objects', 'index'),
      this._key(customerId, 'automations', 'index'),
      this._key(customerId, 'deps', 'graph'),
      this._key(customerId, 'patterns')
    ];

    // Also need to delete field keys (pattern match)
    const fieldKeys = await this.redis.keys(this._key(customerId, 'fields', '*'));

    const allKeys = [...patterns, ...fieldKeys];
    if (allKeys.length > 0) {
      await this.redis.del(...allKeys);
    }

    this.logger.info(`Invalidated ${allKeys.length} cache keys for customer ${customerId}`);
  }

  /**
   * Refresh all caches for a customer
   */
  async refreshAll(customerId) {
    await this.invalidateCustomer(customerId);
    await this.populateObjectIndex(customerId);
    await this.populateAutomationIndex(customerId);
    await this.populateDependencyGraph(customerId);
    await this.populatePatterns(customerId);

    // Populate field comparisons for common objects
    const objectIndex = await this.getObjectIndex(customerId);
    if (objectIndex?.commonObjects) {
      for (const objectName of objectIndex.commonObjects.slice(0, 20)) {
        await this.populateFieldComparison(customerId, objectName);
      }
    }

    this.logger.info(`Refreshed all cross-org caches for ${customerId}`);
  }

  // ============ SCHEDULED BACKGROUND TASK ============

  /**
   * Run scheduled refresh for ALL customers with multi-org setups
   * Called nightly by BackgroundServiceManager after ingestion completes
   */
  async runScheduledRefresh() {
    this.logger.info('Starting scheduled cross-org cache refresh...');

    const startTime = Date.now();
    const results = {
      customers: [],
      totalCustomers: 0,
      successCount: 0,
      errorCount: 0
    };

    try {
      // Get all customers from OrgRegistry
      const orgRegistry = this.orchestrator.orgRegistry;
      if (!orgRegistry) {
        this.logger.warn('OrgRegistry not available - cannot refresh cross-org caches');
        return results;
      }

      // Get unique customer names from all orgs
      const allOrgs = await orgRegistry.getAllOrgsWithPrimary();
      const customerNames = [...new Set(
        allOrgs
          .map(org => org.customerName)
          .filter(name => name && name !== 'Unknown')
      )];

      results.totalCustomers = customerNames.length;
      this.logger.info(`Found ${customerNames.length} customers to process`);

      // Refresh cache for each customer
      for (const customerId of customerNames) {
        try {
          // Check if customer has multiple orgs (cross-org mode)
          const customerOrgs = await this.getCustomerOrgs(customerId);

          if (customerOrgs.length < 2) {
            this.logger.debug(`Skipping ${customerId} - only ${customerOrgs.length} org(s)`);
            continue;
          }

          this.logger.info(`Refreshing cross-org cache for ${customerId} (${customerOrgs.length} orgs)`);
          await this.refreshAll(customerId);

          results.customers.push({
            customerId,
            orgCount: customerOrgs.length,
            status: 'success'
          });
          results.successCount++;

        } catch (error) {
          this.logger.error(`Failed to refresh cache for ${customerId}: ${error.message}`);
          results.customers.push({
            customerId,
            status: 'error',
            error: error.message
          });
          results.errorCount++;
        }
      }

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      this.logger.info(`Cross-org cache refresh complete in ${elapsed}s: ${results.successCount} success, ${results.errorCount} errors`);

    } catch (error) {
      this.logger.error('Scheduled cross-org cache refresh failed:', error);
      throw error;
    }

    return results;
  }
}
