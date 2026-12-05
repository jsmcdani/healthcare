# Cross-Org Cache Layers Design - Metalligent

## Overview

Two NEW cache layers that sit ON TOP of Haven (existing 5-layer org-specific cache).
These enable cross-org operations and intent mode routing for heterogeneous orgs.

- **Source of Truth**: Sharded ArangoDB graph database
- **Cache Location**: Same Redis instance as Haven
- **Key Prefix**: `xorg:` (cross-org) and `imode:` (intent mode)

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    INTENT MODE ROUTER                        │
│         (routes queries based on org's intent mode)          │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│              LAYER 2: INTENT MODE CACHE                      │
│   imode:{customerId}:{intentMode}:*                          │
│   - Mode-specific KPIs, thresholds, patterns                 │
│   - Heterogeneous org comparisons                            │
│   - Acquisition org legacy mappings                          │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│              LAYER 1: CROSS-ORG INDEX CACHE                  │
│   xorg:{customerId}:*                                        │
│   - Lightweight output graph (custom index)                  │
│   - Cross-org object/field inventory                         │
│   - Homogeneous org patterns                                 │
│   - Cross-org dependency graph                               │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                    HAVEN (5 layers)                          │
│              Existing org-specific cache                     │
│                     DON'T TOUCH                              │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│              SHARDED ARANGODB GRAPH                          │
│                   Source of Truth                            │
│         org_{orgId}_vertices, org_{orgId}_edges              │
└─────────────────────────────────────────────────────────────┘
```

---

## Layer 1: Cross-Org Index Cache

### Purpose
Lightweight output graph with custom index for cross-org queries.
Enables comparing, aggregating, and analyzing data across multiple orgs within a customer.

### Key Schemas (Redis)

```
# Customer org inventory - which orgs belong to customer
xorg:{customerId}:orgs
  → Set of orgIds

# Cross-org object index - objects across all customer orgs
xorg:{customerId}:objects:index
  → {
      objects: {
        "Account": { orgs: ["org1", "org2"], fieldCount: {org1: 45, org2: 52} },
        "CustomObj__c": { orgs: ["org1"], fieldCount: {org1: 23} }
      },
      commonObjects: ["Account", "Contact", "Opportunity", ...],
      uniqueToOrg: { org1: ["LegacyObj__c"], org2: ["NewObj__c"] },
      lastUpdated: ISO timestamp
    }

# Cross-org field comparison per object
xorg:{customerId}:fields:{objectApiName}
  → {
      objectName: "Account",
      fieldsByOrg: {
        org1: { fields: [...], customCount: 15, standardCount: 30 },
        org2: { fields: [...], customCount: 22, standardCount: 30 }
      },
      commonFields: ["Id", "Name", "Industry", ...],
      divergentFields: {
        onlyIn: { org1: ["Legacy__c"], org2: ["NewField__c"] },
        typeMismatch: [{ field: "Rating", org1: "Picklist", org2: "Text" }]
      },
      lastUpdated: ISO timestamp
    }

# Cross-org automation index
xorg:{customerId}:automations:index
  → {
      byObject: {
        "Account": {
          org1: { flows: 3, triggers: 1, validationRules: 5 },
          org2: { flows: 5, triggers: 2, validationRules: 8 }
        }
      },
      totalByOrg: { org1: 45, org2: 67 },
      duplicatePatterns: [...],  // Similar automations across orgs
      lastUpdated: ISO timestamp
    }

# Cross-org dependency graph (lightweight)
xorg:{customerId}:deps:graph
  → {
      nodes: [
        { id: "org1:Account", org: "org1", type: "object", edgeCount: 156 },
        { id: "org2:Account", org: "org2", type: "object", edgeCount: 203 }
      ],
      crossOrgEdges: [
        { from: "org1:Account.ExternalId__c", to: "org2:Account.ExternalId__c", type: "MAPS_TO" }
      ],
      lastUpdated: ISO timestamp
    }

# Cross-org pattern detection results
xorg:{customerId}:patterns
  → {
      homogeneousPatterns: [
        { type: "SHARED_SCHEMA", objects: ["Account", "Contact"], confidence: 0.95 },
        { type: "DIVERGENT_AUTOMATION", object: "Opportunity", details: {...} }
      ],
      mergeOpportunities: [...],
      lastUpdated: ISO timestamp
    }
```

### TTLs
- `xorg:*:orgs` - 1 hour (org membership rarely changes)
- `xorg:*:objects:index` - 30 minutes
- `xorg:*:fields:*` - 30 minutes
- `xorg:*:automations:index` - 15 minutes
- `xorg:*:deps:graph` - 30 minutes
- `xorg:*:patterns` - 1 hour

---

## Layer 2: Intent Mode Cache

### Purpose
Mode-specific data for heterogeneous orgs within same customer.
Different org types (by domain, by acquisition) have different KPIs and analysis patterns.

### Intent Modes
- `default` - Standard single-org or homogeneous customer
- `homogeneous` - Split by region (same domain, cross-org patterns apply)
- `heterogeneous` - Split by business domain (different KPIs per org)
- `acquisition` - Acquired company (legacy handling, mapping required)

### Key Schemas (Redis)

```
# Intent mode configuration for customer
imode:{customerId}:config
  → {
      defaultMode: "homogeneous",
      orgModes: {
        "org1": "homogeneous",
        "org2": "homogeneous",
        "org3": "acquisition"
      },
      modeConfigs: {
        homogeneous: { aggregateInsights: true, crossOrgPatterns: true },
        acquisition: { legacyMapping: true, migrationTracking: true }
      },
      lastUpdated: ISO timestamp
    }

# Mode-specific KPIs and thresholds per org
imode:{customerId}:{intentMode}:kpis
  → {
      intentMode: "heterogeneous",
      orgs: ["org1", "org2"],
      kpiDefinitions: {
        org1: {  // Sales domain
          primaryKpis: ["OpportunityWinRate", "PipelineVelocity"],
          thresholds: { automationComplexity: "high", acceptable: true }
        },
        org2: {  // Service domain
          primaryKpis: ["CaseResolutionTime", "CustomerSatisfaction"],
          thresholds: { automationComplexity: "medium", acceptable: true }
        }
      },
      lastUpdated: ISO timestamp
    }

# Acquisition org legacy mappings
imode:{customerId}:acquisition:{orgId}:mappings
  → {
      orgId: "acquired_org",
      sourceSystem: "LegacyCRM",
      objectMappings: {
        "LegacyAccount__c": { mapsTo: "Account", fieldMappings: {...} },
        "LegacyContact__c": { mapsTo: "Contact", fieldMappings: {...} }
      },
      unmappedObjects: ["LegacyCustom__c"],
      migrationStatus: { complete: 45, pending: 12, failed: 3 },
      lastUpdated: ISO timestamp
    }

# Mode-specific recipe routing cache
imode:{customerId}:{intentMode}:recipes
  → {
      intentMode: "acquisition",
      recipeOverrides: {
        "td:summary": "td:summary-legacy",
        "impact:blast": "impact:blast-with-legacy-mapping"
      },
      lastUpdated: ISO timestamp
    }

# Cross-org insights aggregation (for homogeneous mode)
imode:{customerId}:homogeneous:insights
  → {
      aggregatedMetrics: {
        totalObjects: 156,
        totalAutomations: 234,
        sharedSchemaScore: 0.87,
        divergenceAreas: ["ValidationRules", "Flows"]
      },
      perOrgMetrics: {
        org1: { objects: 78, automations: 112 },
        org2: { objects: 78, automations: 122 }
      },
      recommendations: [
        { type: "CONSOLIDATE", target: "ValidationRules", effort: "medium" }
      ],
      lastUpdated: ISO timestamp
    }

# Heterogeneous domain comparison
imode:{customerId}:heterogeneous:domains
  → {
      domains: {
        "sales": { orgs: ["org1"], primaryObjects: ["Opportunity", "Lead"] },
        "service": { orgs: ["org2"], primaryObjects: ["Case", "Knowledge"] },
        "marketing": { orgs: ["org3"], primaryObjects: ["Campaign", "Lead"] }
      },
      sharedObjects: ["Account", "Contact"],
      domainBoundaries: {
        "Lead": { sharedBy: ["sales", "marketing"], conflictRisk: "medium" }
      },
      lastUpdated: ISO timestamp
    }
```

### TTLs
- `imode:*:config` - 1 hour (config rarely changes)
- `imode:*:*:kpis` - 30 minutes
- `imode:*:acquisition:*:mappings` - 1 hour
- `imode:*:*:recipes` - 15 minutes (fast routing)
- `imode:*:homogeneous:insights` - 30 minutes
- `imode:*:heterogeneous:domains` - 30 minutes

---

## ArangoDB Indexes

### Cross-Org Views (for Layer 1 population)

```javascript
// View: cross_org_objects_view
// Aggregates objects across all orgs for a customer
{
  name: "cross_org_objects_view",
  type: "arangosearch",
  links: {
    "org_{orgId}_vertices": {
      includeAllFields: false,
      fields: {
        "vertexKind": {},
        "qualifiedApiName": {},
        "custom": {},
        "orgId": {}
      }
    }
  }
}

// Collection: cross_org_index
// Stores precomputed cross-org relationships
{
  collection: "cross_org_index",
  schema: {
    _key: "{customerId}:{indexType}",
    customerId: "string",
    indexType: "string",  // "objects", "fields", "automations", "deps"
    data: "object",
    orgsIncluded: ["array of orgIds"],
    computedAt: "datetime",
    validUntil: "datetime"
  },
  indexes: [
    { type: "persistent", fields: ["customerId"] },
    { type: "persistent", fields: ["customerId", "indexType"] },
    { type: "ttl", fields: ["validUntil"], expireAfter: 0 }
  ]
}
```

### Intent Mode Collections

```javascript
// Collection: intent_mode_config
// Stores customer intent mode configurations
{
  collection: "intent_mode_config",
  schema: {
    _key: "{customerId}",
    customerId: "string",
    defaultMode: "string",
    orgModes: { "orgId": "mode" },
    modeConfigs: "object",
    updatedAt: "datetime",
    updatedBy: "string"
  },
  indexes: [
    { type: "persistent", fields: ["customerId"] }
  ]
}

// Collection: acquisition_mappings
// Stores legacy system mappings for acquisition orgs
{
  collection: "acquisition_mappings",
  schema: {
    _key: "{customerId}:{orgId}",
    customerId: "string",
    orgId: "string",
    sourceSystem: "string",
    objectMappings: "object",
    fieldMappings: "object",
    migrationStatus: "object",
    createdAt: "datetime",
    updatedAt: "datetime"
  },
  indexes: [
    { type: "persistent", fields: ["customerId"] },
    { type: "persistent", fields: ["orgId"] },
    { type: "persistent", fields: ["customerId", "orgId"] }
  ]
}
```

---

## Population Methods

### Layer 1: Cross-Org Index Cache Population

```javascript
class CrossOrgIndexCache {

  // Populate cross-org object index from ArangoDB
  async populateObjectIndex(customerId) {
    const orgs = await this.getCustomerOrgs(customerId);

    const objectIndex = {
      objects: {},
      commonObjects: [],
      uniqueToOrg: {}
    };

    // Query each org's vertices for objects
    for (const orgId of orgs) {
      const objects = await this.db.query(`
        FOR v IN org_${orgId}_vertices
          FILTER v.vertexKind == 'object'
          RETURN { name: v.qualifiedApiName, custom: v.custom, fieldCount: v.fieldCount }
      `);

      for (const obj of objects) {
        if (!objectIndex.objects[obj.name]) {
          objectIndex.objects[obj.name] = { orgs: [], fieldCount: {} };
        }
        objectIndex.objects[obj.name].orgs.push(orgId);
        objectIndex.objects[obj.name].fieldCount[orgId] = obj.fieldCount;
      }
    }

    // Calculate common vs unique
    objectIndex.commonObjects = Object.entries(objectIndex.objects)
      .filter(([_, data]) => data.orgs.length === orgs.length)
      .map(([name]) => name);

    for (const orgId of orgs) {
      objectIndex.uniqueToOrg[orgId] = Object.entries(objectIndex.objects)
        .filter(([_, data]) => data.orgs.length === 1 && data.orgs[0] === orgId)
        .map(([name]) => name);
    }

    // Cache in Redis
    await this.redis.setex(
      `xorg:${customerId}:objects:index`,
      1800,  // 30 min TTL
      JSON.stringify({ ...objectIndex, lastUpdated: new Date().toISOString() })
    );

    return objectIndex;
  }

  // Populate cross-org field comparison
  async populateFieldComparison(customerId, objectApiName) {
    const orgs = await this.getCustomerOrgs(customerId);

    const fieldComparison = {
      objectName: objectApiName,
      fieldsByOrg: {},
      commonFields: [],
      divergentFields: { onlyIn: {}, typeMismatch: [] }
    };

    // Query fields from each org
    for (const orgId of orgs) {
      const fields = await this.db.query(`
        FOR v IN org_${orgId}_vertices
          FILTER v.vertexKind == 'field' AND v.objectApiName == @objectName
          RETURN { name: v.qualifiedApiName, type: v.type, custom: v.custom }
      `, { objectName: objectApiName });

      fieldComparison.fieldsByOrg[orgId] = {
        fields: fields,
        customCount: fields.filter(f => f.custom).length,
        standardCount: fields.filter(f => !f.custom).length
      };
    }

    // Calculate common and divergent
    // ... (similar logic to objects)

    await this.redis.setex(
      `xorg:${customerId}:fields:${objectApiName}`,
      1800,
      JSON.stringify({ ...fieldComparison, lastUpdated: new Date().toISOString() })
    );

    return fieldComparison;
  }
}
```

### Layer 2: Intent Mode Cache Population

```javascript
class IntentModeCache {

  // Populate intent mode config from ArangoDB
  async populateModeConfig(customerId) {
    // Load from intent_mode_config collection
    const config = await this.db.collection('intent_mode_config').document(customerId);

    await this.redis.setex(
      `imode:${customerId}:config`,
      3600,  // 1 hour TTL
      JSON.stringify({ ...config, lastUpdated: new Date().toISOString() })
    );

    return config;
  }

  // Populate acquisition mappings
  async populateAcquisitionMappings(customerId, orgId) {
    const mappings = await this.db.collection('acquisition_mappings')
      .document(`${customerId}:${orgId}`);

    await this.redis.setex(
      `imode:${customerId}:acquisition:${orgId}:mappings`,
      3600,
      JSON.stringify({ ...mappings, lastUpdated: new Date().toISOString() })
    );

    return mappings;
  }

  // Populate homogeneous insights aggregation
  async populateHomogeneousInsights(customerId) {
    const orgs = await this.getHomogeneousOrgs(customerId);

    const insights = {
      aggregatedMetrics: { totalObjects: 0, totalAutomations: 0 },
      perOrgMetrics: {},
      recommendations: []
    };

    for (const orgId of orgs) {
      const stats = await this.getOrgStats(orgId);
      insights.aggregatedMetrics.totalObjects += stats.objects;
      insights.aggregatedMetrics.totalAutomations += stats.automations;
      insights.perOrgMetrics[orgId] = stats;
    }

    // Calculate shared schema score
    const crossOrgIndex = await this.getCrossOrgObjectIndex(customerId);
    insights.aggregatedMetrics.sharedSchemaScore =
      crossOrgIndex.commonObjects.length / Object.keys(crossOrgIndex.objects).length;

    await this.redis.setex(
      `imode:${customerId}:homogeneous:insights`,
      1800,
      JSON.stringify({ ...insights, lastUpdated: new Date().toISOString() })
    );

    return insights;
  }
}
```

---

## Integration with IntentModeRouter

```javascript
// In IntentModeRouter.routeIntent()
async routeIntent(intent, context) {
  const { orgId, orchestrator, appId, customerId } = context;

  // Get org's intent mode
  const intentMode = await orchestrator.orgRegistry.getOrgIntentMode(orgId);

  // Check Layer 2 cache for mode-specific recipe overrides
  const recipeOverrides = await this.intentModeCache.get(
    `imode:${customerId}:${intentMode}:recipes`
  );

  if (recipeOverrides?.recipeOverrides[intent.id]) {
    return {
      intent,
      recipeId: recipeOverrides.recipeOverrides[intent.id],
      intentMode,
      overridden: true,
      source: 'intent-mode-cache'
    };
  }

  // For cross-org intents, check Layer 1 cache
  if (intent.crossOrg && intentMode === 'homogeneous') {
    const crossOrgData = await this.crossOrgCache.get(
      `xorg:${customerId}:${intent.dataType}:index`
    );
    context.crossOrgData = crossOrgData;
  }

  // Continue with normal routing...
}
```

---

## Population Script for New Org

When a new org (like CSCSW PROD) is added:

```javascript
async function populateCrossOrgCachesForNewOrg(customerId, newOrgId) {
  const crossOrgCache = new CrossOrgIndexCache(redis, db);
  const intentModeCache = new IntentModeCache(redis, db);

  // 1. Add org to customer's org set
  await redis.sadd(`xorg:${customerId}:orgs`, newOrgId);

  // 2. Invalidate and repopulate cross-org indexes
  await crossOrgCache.populateObjectIndex(customerId);

  // 3. Get objects from new org and populate field comparisons for common objects
  const objectIndex = await crossOrgCache.getObjectIndex(customerId);
  for (const objectName of objectIndex.commonObjects) {
    await crossOrgCache.populateFieldComparison(customerId, objectName);
  }

  // 4. Populate automation index
  await crossOrgCache.populateAutomationIndex(customerId);

  // 5. Set intent mode for new org (default or inherit from customer)
  const modeConfig = await intentModeCache.getModeConfig(customerId);
  const defaultMode = modeConfig?.defaultMode || 'default';
  await orchestrator.orgRegistry.setOrgIntentMode(newOrgId, defaultMode);

  // 6. Repopulate mode-specific caches
  if (defaultMode === 'homogeneous') {
    await intentModeCache.populateHomogeneousInsights(customerId);
  }

  console.log(`Cross-org caches populated for ${newOrgId} in customer ${customerId}`);
}
```

---

## Files to Create

1. `src/services/CrossOrgIndexCache.js` - Layer 1 implementation
2. `src/services/IntentModeCache.js` - Layer 2 implementation
3. `src/database/cross-org-schema.js` - ArangoDB collections/indexes
4. `scripts/populate-cross-org-cache.js` - Population script

---

## Summary

| Layer | Prefix | Purpose | Key Data |
|-------|--------|---------|----------|
| Layer 1 | `xorg:` | Cross-org lightweight index | Objects, fields, automations, deps across orgs |
| Layer 2 | `imode:` | Intent mode routing | KPIs, mappings, recipe overrides, insights |
| Haven | `org:` | Org-specific (existing) | DON'T TOUCH |

Both layers read from sharded ArangoDB, cache to same Redis, and integrate with IntentModeRouter.
