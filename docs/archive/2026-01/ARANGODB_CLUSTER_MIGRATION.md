# ArangoDB Cluster Migration Plan

## Executive Summary

**Current State:** Single-node ArangoDB with per-org collections (`org_{orgId}_{type}`)
**Target State:** Multi-node cluster with shared collections sharded by `orgId`

**Decision Required:** Migrate now vs later

---

## 1. Current Architecture Analysis

### Collection Pattern (Per-Org)
```
org_00DU7000006cZZBMA2_apex_classes
org_00DU7000006cZZBMA2_flows
org_00DU7000006cZZBMA2_validation_rules
org_00DU7000006cZZBMA2_technical_debt_items
... (one set per org)
```

### Problems with Current Approach
- **Scalability**: Each new org creates N new collections
- **Cross-Org Queries**: Impossible to analyze patterns across tenants
- **Schema Management**: Must update all org collections for schema changes
- **Resource Inefficiency**: Each collection has separate indexes/cache
- **No HA**: Single point of failure

### What Works Today
- ✅ Simple to understand and debug
- ✅ Perfect physical isolation
- ✅ No query complexity
- ✅ Working in production

---

## 2. Proposed Cluster Architecture

### Shared Multi-Tenant Collections
```
metadata_vertices (sharded by orgId)
  - Stores: Apex Classes, Flows, Validation Rules, Objects, Fields
  - Shard Key: ["orgId", "_key"]
  - Documents include: type, orgId, metadata

metadata_edges (sharded by orgId)
  - Stores: All relationships (Flow→Apex, Field→Object, etc.)
  - Shard Key: ["orgId", "_from"]
  - Edge types: CALLS, REFERENCES, USES, CONTAINS

technical_debt_items (sharded by orgId)
  - Current structure, just sharded
  - Shard Key: ["orgId", "_key"]

technical_debt_history (sharded by orgId)
technical_debt_remediation (sharded by orgId)
```

### Physical Shard Distribution
```
Org 00DU7000006cZZBMA2:
  - All metadata → Shard Group A (DBServer 1)
  - Queries hit only Shard Group A (fast, local)

Org 00Dcf000002TDjzEAG:
  - All metadata → Shard Group B (DBServer 2)
  - Queries hit only Shard Group B (fast, local)

Cross-org aggregation:
  - Coordinator fans out to all shards
  - Parallel aggregation across tenants
```

### Cluster Topology

**Local Development (Docker Compose):**
```
1 Agency (single container for dev)
1 Coordinator
2 DBServers
```

**Production (Your Custom Deployment):**
```
3 Agencies (RAFT quorum)
2+ Coordinators (load balanced)
3+ DBServers (with replication)
```

---

## 3. Code Changes Required

### 3.1 MultiOrgArangoStore Refactor

**CURRENT (arango-multi-org.js):**
```javascript
async getOrgCollection(orgId, collectionType) {
  const collectionName = `org_${orgId}_${collectionType}`;
  return await this.ensureCollection(collectionName);
}

async saveOrgDocument(orgId, collectionType, document) {
  const collection = await this.getOrgCollection(orgId, collectionType);
  return await collection.save({ ...document, orgId });
}
```

**PROPOSED (shard-aware):**
```javascript
async saveOrgDocument(orgId, collectionType, document) {
  // Map collection type to shared collection
  const sharedCollection = this.mapToSharedCollection(collectionType);
  const collection = await this.getCollection(sharedCollection);

  return await collection.save({
    ...document,
    orgId,          // Shard key
    type: collectionType,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });
}

async findOrgDocuments(orgId, collectionType, filter = {}) {
  const sharedCollection = this.mapToSharedCollection(collectionType);

  const query = `
    FOR doc IN ${sharedCollection}
      FILTER doc.orgId == @orgId
      FILTER doc.type == @type
      ${this.buildFilterAQL(filter)}
      RETURN doc
  `;

  return await this.query(query, { orgId, type: collectionType, ...filter });
}

// Collection mapping
mapToSharedCollection(type) {
  const mapping = {
    'apex_classes': 'metadata_vertices',
    'flows': 'metadata_vertices',
    'validation_rules': 'metadata_vertices',
    'objects': 'metadata_vertices',
    'fields': 'metadata_vertices',

    'technical_debt_items': 'technical_debt_items',
    'technical_debt_history': 'technical_debt_history',
    'technical_debt_remediation': 'technical_debt_remediation'
  };

  return mapping[type] || 'metadata_vertices';
}
```

### 3.2 Collection Creation with Shard Config

```javascript
async createShardedCollection(name, options = {}) {
  const config = {
    numberOfShards: options.numberOfShards || 6,
    shardKeys: options.shardKeys || ['orgId', '_key'],
    replicationFactor: options.replicationFactor || 2,
    writeConcern: options.writeConcern || 1
  };

  await this.db.createCollection(name, config);

  // Create indexes
  await this.createShardedIndexes(name, options.indexes || []);
}
```

### 3.3 Services - No Changes Required!

**ApexCodeService, FlowDefinitionService, etc. remain unchanged:**
```javascript
// This code stays exactly the same
await this.arango.saveOrgDocument(orgId, 'apex_classes', document);
```

The abstraction layer handles the mapping internally.

---

## 4. Migration Path

### Option A: Migrate Now (Recommended)

**Pros:**
- Only 1-2 orgs ingested currently (small dataset)
- Sets proper foundation before scaling
- No future migration pain
- Clean architecture from day 1

**Cons:**
- 1-2 days of development work
- Need to test cluster locally
- Temporary dual-mode operation during migration

### Option B: Migrate Later

**Pros:**
- No immediate work required
- Current system is stable
- Can focus on features

**Cons:**
- Migration gets harder with each org
- Will eventually be forced to migrate at worst time
- Technical debt accumulates

---

## 5. Migration Steps (If We Do This Now)

### Step 1: Create New Cluster-Aware MultiOrgArangoStore
- [ ] Implement shard-aware collection mapping
- [ ] Add shared collection support
- [ ] Maintain backward compatibility flag

### Step 2: Local Cluster Setup
- [ ] Create docker-compose-cluster.yml
- [ ] Test locally with Agency + Coordinator + 2 DBServers
- [ ] Verify shard distribution

### Step 3: Data Migration Script
- [ ] Export from `org_{orgId}_{type}` collections
- [ ] Transform to shared collection format
- [ ] Import with orgId + type fields
- [ ] Verify data integrity

### Step 4: Code Deployment
- [ ] Deploy new MultiOrgArangoStore
- [ ] Run in dual-mode (read old, write new)
- [ ] Verify all services work
- [ ] Switch fully to new mode

### Step 5: Production Cluster Deployment
- [ ] Deploy cluster (your custom approach)
- [ ] Migrate data
- [ ] Cutover

**Estimated Time:** 2-3 days total

---

## 6. Immediate Action Items

### If Migrating Now:
1. Review and approve this plan
2. I'll create new `MultiOrgArangoStore` with shard support
3. I'll create `docker-compose-cluster.yml` for local testing
4. I'll write migration script
5. We test locally, then deploy

### If Deferring:
1. Document this plan for future reference
2. Continue with current architecture
3. Revisit when hitting scaling limits

---

## 7. Recommendation

**Migrate NOW** because:

1. **Small Dataset**: Only 1-2 orgs currently ingested
2. **Clean Slate**: No legacy baggage to carry forward
3. **Future-Proof**: Won't need to migrate later under pressure
4. **Better Architecture**: Proper multi-tenant foundation
5. **Low Risk**: Can test thoroughly in local cluster first

**Timeline:**
- Day 1: Code changes + local cluster setup
- Day 2: Testing + migration script
- Day 3: Production deployment (when you're ready)

---

## Decision Point

**Should we proceed with migration now?**

If YES:
- I'll create the new MultiOrgArangoStore implementation
- I'll create docker-compose-cluster.yml
- I'll write the migration script
- We test locally before touching production

If NO:
- We document this for future reference
- Continue with current per-org collections
- Revisit when scaling pressures arise

**Your call.**
