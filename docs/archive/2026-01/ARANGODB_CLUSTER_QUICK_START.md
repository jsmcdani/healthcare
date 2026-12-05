# ArangoDB Cluster Quick Start Guide

## 🚀 What We Built

Complete ArangoDB cluster support with:
- ✅ **Shard-aware storage layer** - Dual-mode MultiOrgArangoStore
- ✅ **Local cluster testing** - 6-node docker-compose setup
- ✅ **Data migration script** - Zero-downtime migration from per-org to shared collections
- ✅ **Admin Agent tools** - 11 conversational database tools
- ✅ **Automated backups** - Hot backups with cloud upload
- ✅ **No re-ingestion needed** - Migrates existing ArangoDB data

---

## 🎯 Key Concepts

### Automatic Replication (NO Manual Cloning)
```javascript
// When you write a document with replicationFactor: 2
await collection.save({ orgId: '00DU...', data: 'value' });

// ArangoDB AUTOMATICALLY:
// 1. Writes to primary DBServer
// 2. Copies to secondary DBServer
// 3. Returns success only when BOTH writes complete

// NO manual node cloning required!
```

### Migration (NO Re-ingestion from Salesforce)
```javascript
// Migration reads EXISTING ArangoDB collections
// From: org_00DU7000006cZZBMA2_apex_classes
// To:   metadata_vertices (with type='apex_classes', orgId='00DU7000006cZZBMA2')

// NO Salesforce API calls!
```

---

## 🧪 Testing the Implementation

### 1. Test Single-Node Mode (Current Setup)
```bash
# Make sure containers are running
docker-compose up -d

# Run comprehensive tests
npm run test:cluster
```

**Expected Output:**
```
📊 TEST 1: Cluster Health Check
✅ ArangoDB Version: 3.11.x
✅ Cluster Mode: SINGLE-NODE

📦 TEST 2: Shared Collection Creation
✅ Created metadata_vertices (single-node)
✅ Created metadata_edges (single-node)
✅ Created technical_debt_items (single-node)

🔄 TEST 3: Data Migration Test
⚠️  No per-org collections found (fresh install)

📋 TEST SUMMARY
✅ Cluster Health: PASSED
✅ Shared Collections: PASSED
✅ Data Migration: SKIPPED
✅ Admin Agent Tools: PASSED
```

### 2. Test Local Cluster Mode (Optional)
```bash
# Stop single-node setup
docker-compose down

# Start 6-node cluster
docker-compose -f docker-compose-cluster.yml up -d

# Wait 30 seconds for cluster to stabilize
sleep 30

# Run tests against cluster
npm run test:cluster
```

**Expected Output:**
```
📊 TEST 1: Cluster Health Check
✅ ArangoDB Version: 3.11.x
✅ Cluster Mode: ENABLED
✅ Cluster Health: HEALTHY
   - Coordinators: 1
   - DB Servers: 2

📦 TEST 2: Shared Collection Creation
✅ Created metadata_vertices (sharded)
   - Shards: 6
   - Replication: 2
   - Shard Keys: orgId, _key
```

---

## 🤖 Admin Agent Usage

### Via Web UI
Navigate to: `http://localhost:3001/admin-panel.html`

**Natural Language Commands:**
```
User: "Show me database statistics"

Claude Admin Agent:
📊 Database Statistics:
- Mode: SINGLE-NODE
- Collections: 15
- Total Documents: 4,105
- Organizations: 1

---

User: "Create a backup before I migrate to cluster mode"

Claude Admin Agent:
✅ Backup created: backup_20251116_143022
- Size: 125 MB
- Location: /opt/servient/backups/backup_20251116_143022
- Cloud: gs://servient-backups/backup_20251116_143022.tar.gz

---

User: "Do a dry run migration to cluster mode for org 00DU7000006cZZBMA2"

Claude Admin Agent:
🔍 Dry Run Results:
- Collections to migrate: 3
- Documents to migrate: 4,105
- Estimated time: 2 minutes
- No errors detected

Ready to proceed with actual migration?

---

User: "Yes, proceed with migration"

Claude Admin Agent:
✅ Migration Complete!
- Migrated 4,105 documents
- All data verified
- No errors

The shared collections are now ready.
```

### Via API
```bash
# Login
TOKEN=$(curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin@servient.com","password":"admin123"}' \
  | jq -r '.token')

# Ask Admin Agent to create backup
curl -X POST http://localhost:3001/api/admin/agent/command \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "message": "Create a database backup and upload to cloud",
    "context": {"userId": "admin@servient.com"}
  }'

# Ask Admin Agent for database stats
curl -X POST http://localhost:3001/api/admin/agent/command \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "message": "Show me database statistics",
    "context": {"userId": "admin@servient.com"}
  }'
```

---

## 🛠️ Admin Agent Tools Available

### Database Management (6 tools)
1. **create_database_backup** - Create full ArangoDB backup with optional cloud upload
2. **list_backups** - List all local and cloud backups
3. **restore_database_backup** - Restore from backup (requires confirmation)
4. **migrate_to_cluster_mode** - Migrate from per-org to shared collections
5. **get_database_stats** - Comprehensive database statistics
6. **enable_cluster_mode** - Enable cluster mode in config

### Metadata Ingestion (5 tools)
1. **trigger_metadata_ingestion** - Start Salesforce metadata fetch
2. **get_ingestion_status** - Check ingestion job status
3. **analyze_technical_debt** - Run technical debt analysis
4. **get_metadata_summary** - Get org metadata counts
5. **clear_metadata_cache** - Clear Redis cache for org

---

## 📋 Migration Workflow (Production)

### Step 1: Create Backup
```bash
# Via Admin Agent
"Create a backup labeled pre-cluster-migration and upload to cloud"

# Or direct script
node scripts/create-backup.js --label pre-cluster-migration --upload
```

### Step 2: Dry Run Migration
```bash
# Via Admin Agent
"Do a dry run migration to cluster mode for all organizations"

# Or direct script
node scripts/migrate-to-cluster.mjs --all --dry-run --verify
```

### Step 3: Actual Migration
```bash
# Via Admin Agent
"Proceed with cluster migration for all organizations"

# Or direct script
node scripts/migrate-to-cluster.mjs --all --verify
```

**Expected Output:**
```
🔄 Migrating org 00DU7000006cZZBMA2...

   ✅ apex_classes: 245 documents → metadata_vertices
   ✅ flows: 89 documents → metadata_vertices
   ✅ validation_rules: 47 documents → metadata_vertices
   ✅ technical_debt_items: 3,771 documents → technical_debt_items

✅ Migration Complete: 4,152 total documents migrated
```

### Step 4: Enable Cluster Mode
```bash
# Via Admin Agent
"Enable cluster mode now that migration is complete"

# Or environment variable
CLUSTER_MODE=true npm run dev
```

### Step 5: Verify
```bash
# Via Admin Agent
"Show me database statistics and verify cluster health"

# Or test script
npm run test:cluster
```

---

## 🏗️ Architecture

### Collection Structure

**Before (Single-Node, Per-Org Collections):**
```
org_00DU7000006cZZBMA2_apex_classes
org_00DU7000006cZZBMA2_flows
org_00DU7000006cZZBMA2_validation_rules
org_00Dcf000002TDjzEAG_apex_classes
org_00Dcf000002TDjzEAG_flows
...
```
**Problem:** 1,000 orgs × 10 collections = 10,000 collections (ArangoDB limit: 4,096)

**After (Cluster, Shared Sharded Collections):**
```
metadata_vertices (sharded by orgId)
  ├── { orgId: '00DU7000006cZZBMA2', type: 'apex_classes', ... }
  ├── { orgId: '00DU7000006cZZBMA2', type: 'flows', ... }
  ├── { orgId: '00Dcf000002TDjzEAG', type: 'apex_classes', ... }
  └── ...

metadata_edges (sharded by orgId)
technical_debt_items (sharded by orgId)
```
**Solution:** Unlimited orgs in 3 collections with automatic sharding

### Shard Distribution
```
metadata_vertices:
  - numberOfShards: 6
  - replicationFactor: 2
  - shardKeys: ['orgId', '_key']

Each org's data is:
1. Co-located on same shard (query performance)
2. Replicated to 2 DBServers (high availability)
3. Physically isolated (tenant security)
```

---

## 📊 Performance Characteristics

### Single-Node (Current)
- ✅ **Simple**: Easy to manage
- ✅ **Fast Queries**: No network overhead
- ❌ **Limited Scale**: Max ~4,000 collections
- ❌ **Single Point of Failure**: No redundancy

### Cluster (After Migration)
- ✅ **Unlimited Scale**: Supports 10,000+ orgs
- ✅ **High Availability**: Automatic failover
- ✅ **Horizontal Scaling**: Add nodes as needed
- ⚠️ **Network Overhead**: Minimal with proper sharding

---

## 🔐 Security

### Tenant Isolation
Even though collections are shared, data is isolated:
```javascript
// All queries are org-scoped
FOR doc IN metadata_vertices
  FILTER doc.orgId == @orgId
  FILTER doc.type == @type
  RETURN doc

// Shard keys ensure physical separation
// Org A's data → Shard 1 (DBServer 1 + 2)
// Org B's data → Shard 3 (DBServer 1 + 2)
```

### Audit Logging
All Admin Agent operations are logged:
```javascript
{
  action: 'create_database_backup',
  actor: 'admin@servient.com',
  timestamp: '2025-11-16T14:30:22Z',
  details: {
    backupLabel: 'pre-cluster-migration',
    size: '125MB',
    cloudPath: 'gs://...'
  }
}
```

---

## 🚨 Important Notes

### 1. NO Manual Node Cloning
ArangoDB handles replication automatically. You NEVER need to manually clone data between nodes.

### 2. NO Re-ingestion from Salesforce
Migration reads existing ArangoDB collections. No Salesforce API calls required.

### 3. Dual-Mode Support
The code supports BOTH architectures:
```javascript
// Set CLUSTER_MODE=false for per-org collections (legacy)
// Set CLUSTER_MODE=true for shared sharded collections (new)
```

### 4. Zero-Downtime Migration
Run migration while application is running. It only affects ArangoDB storage.

### 5. Rollback Plan
Keep backups! You can always restore and switch back to single-node if needed.

---

## 📚 Related Documentation

- **ARANGODB_CLUSTER_ARCHITECTURE.md** - Technical architecture details
- **ARANGODB_CLUSTER_MIGRATION.md** - Migration process documentation
- **ARANGODB_BACKUP_STRATEGY.md** - Backup and disaster recovery
- **ADMIN_AGENT_DATABASE_TOOLS.md** - Admin Agent tool reference

---

## ✅ Checklist for Production

- [ ] Test cluster locally with `docker-compose-cluster.yml`
- [ ] Run `npm run test:cluster` and verify all tests pass
- [ ] Create pre-migration backup with cloud upload
- [ ] Run dry-run migration and review results
- [ ] Execute actual migration and verify document counts
- [ ] Enable cluster mode in production config
- [ ] Restart application
- [ ] Run post-migration verification tests
- [ ] Monitor cluster health for 24 hours
- [ ] Set up automated daily backups

---

**Ready to scale to 10,000+ organizations! 🚀**
