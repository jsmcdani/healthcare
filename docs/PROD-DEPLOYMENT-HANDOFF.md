# Production Deployment Handoff Guide

**Date:** January 26, 2026
**Branch:** `feature/capability-ui-v1`
**Last Commit:** `20c2cb730` - ADD: Cross-org comparison UI with Full/Code tabs

---

## Executive Summary

This release introduces **multi-org comparison capabilities** with a new UI, restructured database collections using per-org ID patterns, new caching layers, and enhanced ingestion pipelines. Major changes affect the database schema, API routes, and frontend apps.

---

## Table of Contents

1. [Database Changes](#1-database-changes)
2. [New Per-Org Collection Pattern](#2-new-per-org-collection-pattern)
3. [Org Registry & Hot Load Cache](#3-org-registry--hot-load-cache)
4. [CrossOrgIndexCache (New Layer)](#4-crossorgindexcache-new-layer)
5. [New UI Components](#5-new-ui-components)
6. [API Route Changes](#6-api-route-changes)
7. [Background Services](#7-background-services)
8. [Deployment Steps](#8-deployment-steps)
9. [Verification Checklist](#9-verification-checklist)

---

## 1. Database Changes

### Export Before Deployment
Before deploying, export the current database:
```bash
arangodump --server.endpoint tcp://127.0.0.1:8529 \
  --server.database servient \
  --server.username root \
  --server.password <password> \
  --output-directory ./backup-$(date +%Y%m%d)
```

### New Collections Pattern
The system now uses **per-org collections** instead of a single `vertices` collection:

| Old Pattern | New Pattern |
|-------------|-------------|
| `vertices` with `orgId` filter | `org_{orgId}_objects` |
| `vertices` with `orgId` filter | `org_{orgId}_fields` |
| `vertices` with `orgId` filter | `org_{orgId}_flows` |
| `vertices` with `orgId` filter | `org_{orgId}_permissions` |
| `vertices` with `orgId` filter | `org_{orgId}_apex_classes` |
| `vertices` with `orgId` filter | `org_{orgId}_apex_triggers` |
| `vertices` with `orgId` filter | `org_{orgId}_dashboards` |

### Expected Collections for Each Org
For org ID `00D60000000Js55EAC` (CSCSW Production):
```
org_00D60000000Js55EAC_objects
org_00D60000000Js55EAC_fields
org_00D60000000Js55EAC_flows
org_00D60000000Js55EAC_apex_classes
org_00D60000000Js55EAC_apex_triggers
org_00D60000000Js55EAC_permissions
org_00D60000000Js55EAC_dashboards
```

For org ID `00Dcf000002TDjzEAG` (CSCSW Full Sandbox):
```
org_00Dcf000002TDjzEAG_objects
org_00Dcf000002TDjzEAG_fields
org_00Dcf000002TDjzEAG_flows
org_00Dcf000002TDjzEAG_apex_classes
org_00Dcf000002TDjzEAG_apex_triggers
org_00Dcf000002TDjzEAG_permissions
org_00Dcf000002TDjzEAG_dashboards
```

---

## 2. New Per-Org Collection Pattern

### Why the Change
- **Performance:** Queries are faster without `orgId` filters on massive collections
- **Isolation:** Each org's data is cleanly separated
- **Cross-org:** Enables efficient comparison queries between orgs

### Field Naming Convention
Collections use Salesforce API field names with mixed case:
```javascript
// Example from org_{orgId}_objects
{
  "QualifiedApiName": "Account",
  "Label": "Account",
  "IsCustom": false
}

// Example from org_{orgId}_apex_classes
{
  "Name": "AccountTriggerHandler",
  "LengthWithoutComments": 245,
  "ApiVersion": "58.0",
  "NamespacePrefix": null
}
```

### AQL Query Pattern
```javascript
// Old pattern (no longer works)
FOR v IN vertices FILTER v.orgId == @orgId ...

// New pattern
FOR v IN @@collection RETURN v
// With bind: { '@collection': `org_${orgId}_objects` }
```

---

## 3. Org Registry & Hot Load Cache

### Org Registry (Redis)
Stores org metadata for quick lookup without hitting ArangoDB.

**Redis Keys:**
```
org_registry:inbound:{orgId}     -> Org details JSON
org_registry:all_orgs            -> Set of all org IDs
```

**Org Info Structure:**
```javascript
{
  orgId: "00D60000000Js55EAC",
  name: "CSCSW Production",
  customerName: "CSC ServiceWorks, Inc.",
  type: "inbound",
  status: "active",
  isPrimary: true
}
```

### Key Methods
- `OrgRegistry.getOrgInfo(orgId)` - Get single org details
- `OrgRegistry.getAllOrgsWithPrimary()` - Get all orgs (for multi-org selector)
- `OrgRegistry.registerOrg(orgData)` - Add/update org in registry

### Verify Org Registry in PROD
```bash
redis-cli
> KEYS org_registry:*
> GET org_registry:inbound:00D60000000Js55EAC
```

---

## 4. CrossOrgIndexCache (New Layer)

### Purpose
Pre-computes cross-org comparison data during nightly ingestion, avoiding expensive real-time diff queries.

### File Location
`src/services/CrossOrgIndexCache.js`

### Redis Keys
```
xorg:{customerId}:orgs                    -> Set of org IDs for customer
xorg:{customerId}:objects:index           -> Object comparison index
xorg:{customerId}:automation:index        -> Automation comparison index
xorg:{customerId}:fields:{objectName}     -> Field-level comparison
xorg:{customerId}:patterns                -> Common patterns across orgs
```

### Cache Structure Example
```javascript
// xorg:CSC ServiceWorks, Inc.:objects:index
{
  objects: {
    "Account": {
      orgs: ["00D60000000Js55EAC", "00Dcf000002TDjzEAG"],
      isCustom: false,
      fieldCount: { "00D60000000Js55EAC": 85, "00Dcf000002TDjzEAG": 92 }
    },
    "Lead_Score__c": {
      orgs: ["00Dcf000002TDjzEAG"],  // Only in sandbox
      isCustom: true,
      fieldCount: { "00Dcf000002TDjzEAG": 12 }
    }
  },
  commonObjects: ["Account", "Contact", "Opportunity", ...],
  summary: {
    totalObjects: 1460,
    commonCount: 1277,
    prodOnly: 50,
    sandboxOnly: 188
  }
}
```

### Nightly Refresh
Registered as background job in `ServientOrchestrator.js`:
```javascript
await this.backgroundServiceManager.registerProcess({
  name: 'nightly_cross_org_cache',
  service: this.crossOrgIndexCache,
  method: 'runScheduledRefresh',
  schedule: 'daily',
  priority: 'medium',
  enabled: true
});
```

### Manual Cache Population
```bash
node scripts/populate-cross-org-cache.js
```

Or via API:
```bash
curl -X POST http://localhost:3001/api/cross-org/refresh-cache \
  -H "Content-Type: application/json" \
  -d '{"customerId": "CSC ServiceWorks, Inc."}'
```

---

## 5. New UI Components

### app.html - Main Dashboard
**Location:** `public/app.html`

**New Features:**
- Multi-org selector (checkbox dropdown)
- Dynamic capability cards based on selection:
  - Single org: Standard capability cards
  - Multiple orgs: Cross-org comparison cards appear
- Org pills showing selected orgs
- Mode detection (homogeneous = same customer)

### org-comparison.html - Cross-Org Comparison App
**Location:** `public/org-comparison.html`

**Tabs:**
| Tab | Intent | What It Compares |
|-----|--------|------------------|
| Full | `xorg:full` | All metadata categories combined |
| Schema | `xorg:schema` | Objects and fields |
| Automation | `xorg:automation` | Flows, triggers, validation rules |
| Code | `xorg:code` | Apex classes and triggers |
| Permissions | `xorg:permissions` | Profiles and permission sets |

**URL Pattern:**
```
/org-comparison.html?orgIds=00D60000000Js55EAC,00Dcf000002TDjzEAG&mode=homogeneous&intent=xorg:full
```

### DiffTable Component
**Location:** `public/js/components/diff-table.js`

Reusable component for rendering comparison data:
- Collapsible category rows
- Status badges (Match/Drift/Org A Only/Org B Only)
- Filters by status, category, search
- CSV export

### main.js - State Management
**Location:** `public/js/app/main.js`

**New State Properties:**
```javascript
state = {
  orgId: null,              // Primary org (backward compat)
  selectedOrgIds: [],       // Array for multi-org
  multiOrgMode: 'single',   // 'single' | 'homogeneous'
  allOrgs: [],              // All available orgs
  customerName: null        // For grouping orgs
}
```

**Key Functions:**
- `loadAllOrgs()` - Fetches orgs from `/api/org/context`
- `detectMultiOrgMode()` - Determines if homogeneous/heterogeneous
- `navigateToCrossOrg(intent)` - Opens org-comparison with params

---

## 6. API Route Changes

### New Route File
**Location:** `src/api/routes/cross-org.js`

### Endpoints

#### POST /api/cross-org/compare
Compare two orgs using specified intent.

**Request:**
```json
{
  "orgIds": ["00D60000000Js55EAC", "00Dcf000002TDjzEAG"],
  "intentType": "xorg:schema",
  "mode": "homogeneous"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "intentType": "xorg:schema",
    "orgs": {
      "orgA": { "id": "00D...", "name": "CSCSW Production" },
      "orgB": { "id": "00D...", "name": "CSCSW Full Sandbox" }
    },
    "summary": {
      "matchCount": 1277,
      "driftCount": 45,
      "orgAOnlyCount": 50,
      "orgBOnlyCount": 188,
      "overlapPercent": 87
    },
    "items": [
      {
        "key": "Account",
        "category": "Standard Object",
        "status": "DRIFT",
        "orgA": { "value": "85 fields" },
        "orgB": { "value": "92 fields" },
        "driftReason": "7 more fields in CSCSW Full Sandbox"
      }
    ]
  }
}
```

#### GET /api/cross-org/patterns
Get cached patterns for a customer.

**Request:**
```
GET /api/cross-org/patterns?customerId=CSC%20ServiceWorks%2C%20Inc.
```

### Route Registration
In `src/api/routes.js`:
```javascript
import crossOrgRoutes from './routes/cross-org.js';
router.use('/cross-org', crossOrgRoutes(orchestrator));
```

---

## 7. Background Services

### BackgroundServiceManager
**Location:** `src/core/BackgroundServiceManager.js`

### Registered Processes
| Name | Service | Schedule | Purpose |
|------|---------|----------|---------|
| `nightly_cross_org_cache` | CrossOrgIndexCache | daily | Rebuild comparison indices |
| (existing) | MetadataIngestion | daily | Sync Salesforce metadata |

### Check Background Job Status
```bash
curl http://localhost:3001/api/admin/background-jobs
```

---

## 8. Deployment Steps

### Pre-Deployment
1. **Backup Database**
   ```bash
   arangodump --server.database servient --output-directory ./backup-pre-deploy
   ```

2. **Check Redis**
   ```bash
   redis-cli PING
   ```

3. **Pull Latest Code**
   ```bash
   git pull origin feature/capability-ui-v1
   npm install
   ```

### Deployment
4. **Stop Current Server**
   ```bash
   pm2 stop servient  # or however you manage the process
   ```

5. **Start Server**
   ```bash
   npm start
   # or
   pm2 start npm --name servient -- start
   ```

6. **Verify Startup Logs**
   Look for:
   ```
   CrossOrgIndexCache initialized
   Registered background process: nightly_cross_org_cache
   ```

### Post-Deployment
7. **Populate Org Registry** (if empty)
   ```bash
   # Check current state
   redis-cli KEYS "org_registry:*"

   # If empty, orgs should auto-register on first Salesforce sync
   # Or manually via admin API
   ```

8. **Populate Cross-Org Cache**
   ```bash
   node scripts/populate-cross-org-cache.js
   ```

9. **Verify API**
   ```bash
   # Test org context
   curl http://localhost:3001/api/org/context

   # Test cross-org compare
   curl -X POST http://localhost:3001/api/cross-org/compare \
     -H "Content-Type: application/json" \
     -d '{"orgIds":["00D60000000Js55EAC","00Dcf000002TDjzEAG"],"intentType":"xorg:schema"}'
   ```

---

## 9. Verification Checklist

### Database
- [ ] Per-org collections exist for each org ID
- [ ] Collections have data (run count queries)
```bash
curl -X POST http://localhost:8529/_db/servient/_api/cursor \
  -u root:<password> \
  -d '{"query":"RETURN LENGTH(org_00D60000000Js55EAC_objects)"}'
```

### Redis
- [ ] Org registry has entries
- [ ] Cross-org cache has data for customer
```bash
redis-cli SMEMBERS "xorg:CSC ServiceWorks, Inc.:orgs"
redis-cli GET "xorg:CSC ServiceWorks, Inc.:objects:index"
```

### UI
- [ ] app.html loads with org selector
- [ ] Selecting multiple orgs shows cross-org cards
- [ ] org-comparison.html loads with tabs
- [ ] Each tab returns different data
- [ ] Back button goes to app.html (not capability-gallery.html)

### API
- [ ] `/api/org/context` returns allOrgs array
- [ ] `/api/cross-org/compare` works for all intent types
- [ ] `/api/cross-org/patterns` returns cached data

---

## Known Org IDs

| Org | ID | Type |
|-----|-----|------|
| CSCSW Production | `00D60000000Js55EAC` | Production |
| CSCSW Full Sandbox | `00Dcf000002TDjzEAG` | Sandbox |

---

## Troubleshooting

### "Collection not found" Errors
The per-org collections may not exist. Run ingestion:
```bash
curl -X POST http://localhost:3001/api/admin/ingest \
  -H "Content-Type: application/json" \
  -d '{"orgId": "00D60000000Js55EAC"}'
```

### Empty Cross-Org Cache
Run manual population:
```bash
node scripts/populate-cross-org-cache.js
```

### Org Registry Empty
Orgs auto-register during Salesforce connection. Or manually:
```javascript
// Via orchestrator
await orchestrator.orgRegistry.registerOrg({
  orgId: '00D60000000Js55EAC',
  name: 'CSCSW Production',
  customerName: 'CSC ServiceWorks, Inc.',
  type: 'inbound',
  isPrimary: true
});
```

### UI Shows Wrong Orgs
Check sessionStorage:
```javascript
// In browser console
sessionStorage.getItem('selectedOrgIds')
sessionStorage.getItem('selectedOrgId')
```

---

## Files Changed Summary

### New Files
| File | Purpose |
|------|---------|
| `src/api/routes/cross-org.js` | Cross-org comparison API |
| `public/org-comparison.html` | Comparison UI |
| `public/js/org-comparison.js` | Comparison app logic |
| `public/js/components/diff-table.js` | Reusable diff table |
| `public/css/org-comparison.css` | Comparison styles |

### Modified Files
| File | Changes |
|------|---------|
| `src/core/ServientOrchestrator.js` | Added CrossOrgIndexCache init & background job |
| `src/services/CrossOrgIndexCache.js` | Fixed OrgRegistry methods, added refresh |
| `src/api/routes.js` | Mounted cross-org routes |
| `public/js/app/main.js` | Multi-org selection, navigation |

---

*Generated by Claude Code - January 26, 2026*
