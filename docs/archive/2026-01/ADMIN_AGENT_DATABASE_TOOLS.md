# Admin Agent Database Management Tools

## ✅ Complete Integration

Database backup, restore, and cluster migration tools are now fully integrated into the **Claude Admin Agent**.

---

## Available Tools

The Admin Agent now has **6 new database management tools**:

### 1. `create_database_backup`
Create full ArangoDB backup with optional cloud upload.

**Example conversational use:**
```
User: "Create a backup before we migrate to cluster mode"

Claude Admin Agent:
- Creates backup with label "pre-migration"
- Compresses backup
- Optionally uploads to Google Cloud Storage
- Returns backup location and size
```

**Direct API:**
```javascript
POST /api/admin/agent/command
{
  "message": "Create a database backup and upload it to GCS",
  "context": {
    "userId": "admin@servient.com"
  }
}
```

---

### 2. `list_backups`
List all available backups from local storage and cloud.

**Example:**
```
User: "Show me all available backups"

Claude Admin Agent:
- Lists local backups in /opt/servient/backups
- Lists cloud backups in gs://servient-prod-backups/arangodb
- Shows size, date, location for each
```

---

### 3. `restore_database_backup`
Restore database from a backup (with safety confirmation).

**Example:**
```
User: "Restore the backup from yesterday"

Claude Admin Agent:
- Asks for confirmation (because this overwrites data)
- Downloads from cloud if needed
- Restores database
- Logs action to audit trail
```

---

### 4. `migrate_to_cluster_mode`
Migrate from per-org collections to shared sharded collections.

**Example:**
```
User: "Migrate organization 00DU7000006cZZBMA2 to cluster mode"

Claude Admin Agent:
- Runs migration script
- Creates shared collections with shard config
- Migrates data from org_00DU..._apex_classes → metadata_vertices
- Verifies migration
- Returns summary
```

---

### 5. `get_database_stats`
Get comprehensive database statistics.

**Example:**
```
User: "Show me database statistics"

Claude Admin Agent:
- Collection counts
- Document counts per org
- Storage size
- Cluster health (if applicable)
```

---

### 6. `enable_cluster_mode`
Enable cluster mode in application config.

**Example:**
```
User: "Enable cluster mode now that migration is complete"

Claude Admin Agent:
- Updates config to clusterMode=true
- Logs configuration change
- Reminds you to restart application
```

---

## How to Use

### Via Web UI

```
1. Navigate to Admin Panel: http://localhost:3001/admin-panel.html
2. Open Admin Agent chat
3. Type natural language commands:
   - "Create a backup before migration"
   - "List all backups"
   - "Migrate org 00DU7000006cZZBMA2 to cluster mode"
   - "Show database stats"
```

### Via API

```bash
# Login and get token
TOKEN=$(curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin@servient.com","password":"admin123"}' \
  | jq -r '.token')

# Send command to Admin Agent
curl -X POST http://localhost:3001/api/admin/agent/command \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "message": "Create a database backup and upload to cloud",
    "context": {"userId": "admin@servient.com"}
  }'
```

### Via CLI (Future)

```bash
# Interactive admin shell
npm run admin-shell

admin> create backup pre-migration upload-to-cloud
admin> list backups
admin> migrate to cluster org 00DU7000006cZZBMA2
```

---

## Complete Migration Workflow Example

**Conversational flow with Admin Agent:**

```
👤 User: "I want to migrate to cluster mode. What do I need to do?"

🤖 Admin Agent: "I'll help you migrate to cluster mode safely. Here's what we'll do:

1. Create a full backup first (safety measure)
2. Migrate your organization data to cluster collections
3. Verify the migration
4. Enable cluster mode

Let me start by creating a backup. One moment..."

[Admin Agent calls create_database_backup tool]

🤖 Admin Agent: "✅ Backup created: backup_20251116_100530
- Size: 125 MB
- Location: /opt/servient/backups/backup_20251116_100530
- Cloud: gs://servient-prod-backups/arangodb/backup_20251116_100530.tar.gz

Now let's do a dry run migration first to see what will happen..."

[Admin Agent calls migrate_to_cluster_mode with dryRun=true]

🤖 Admin Agent: "Dry run complete. Migration would affect:
- 3 collections
- 4,105 documents
- Estimated time: 2 minutes

Ready to proceed with actual migration?"

👤 User: "Yes, proceed"

[Admin Agent calls migrate_to_cluster_mode with dryRun=false]

🤖 Admin Agent: "✅ Migration complete!
- Migrated 4,105 documents
- All data verified
- No errors

The shared collections are now ready. To enable cluster mode, I need to update the configuration. This requires an application restart. Proceed?"

👤 User: "Yes"

[Admin Agent calls enable_cluster_mode]

🤖 Admin Agent: "✅ Cluster mode enabled in configuration.

**Next steps:**
1. Restart the application: `docker-compose restart servient`
2. Verify cluster mode is active
3. Test your workflows

I'll monitor the restart and verify cluster health. Ready to restart?"
```

---

## Integration Points

### 1. Admin Agent Tool Registration

**File:** `src/admin/AdminAgent.js`

```javascript
async loadTools() {
  const { databaseManagementTools } = await import('./tools/database-management-tools.js');

  const allTools = [
    ...existingTools,
    ...databaseManagementTools  // ← New tools registered
  ];
}
```

### 2. Tool Definitions

**File:** `src/admin/tools/database-management-tools.js`

```javascript
export const databaseManagementTools = [
  {
    name: 'create_database_backup',
    description: '...',
    input_schema: {...},
    handler: async (orchestrator, input) => {
      // Tool implementation
    }
  },
  // ... 5 more tools
];
```

### 3. Audit Logging

All database operations are logged to audit trail:

```javascript
await orchestrator.adminAgent.auditLogger.log({
  action: 'create_database_backup',
  actor: 'claude-admin-agent',
  details: { backupLabel, size, cloudPath },
  timestamp: new Date().toISOString()
});
```

---

## Environment Configuration

```bash
# .env
BACKUP_DIR=/opt/servient/backups
ARANGO_CONTAINER=mcp-data-1
DOCKER_CONTAINER=true

# Google Cloud Storage (optional)
GCS_BACKUP_BUCKET=gs://servient-prod-backups/arangodb
```

---

## Safety Features

### 1. Confirmation Required for Destructive Operations

```javascript
restore_database_backup requires:
- confirmOverwrite: true

enable_cluster_mode requires:
- confirm: true
```

### 2. Dry Run Support

```javascript
migrate_to_cluster_mode supports:
- dryRun: true (default)  // Shows what would happen
```

### 3. Audit Trail

All operations logged:
- Who performed the action
- What tool was used
- Input parameters
- Result/outcome
- Timestamp

### 4. Error Handling

All tools return consistent format:
```javascript
{
  success: true/false,
  data: {...},
  error: "error message"  // if failed
}
```

---

## Production Deployment

### Setup Backup Automation

```bash
# On GCP VM
sudo nano /etc/cron.d/servient-backups

# Add daily backup via Admin Agent API
0 2 * * * curl -X POST http://localhost:3001/api/admin/agent/command \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message":"Create daily backup and upload to cloud"}' \
  >> /var/log/servient-backups.log 2>&1
```

### Monitor Backup Health

```bash
# Daily backup health check via Admin Agent
0 6 * * * curl -X POST http://localhost:3001/api/admin/agent/command \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message":"Check backup health and alert if last backup is older than 36 hours"}' \
  >> /var/log/backup-health.log 2>&1
```

---

## Benefits of Admin Agent Integration

### 1. Natural Language Interface ✅
```
"Create a backup" → Admin Agent knows exactly what to do
```

### 2. Safety Checks ✅
```
Admin Agent asks for confirmation before destructive operations
```

### 3. Conversational Workflows ✅
```
Admin Agent guides you through complex operations step-by-step
```

### 4. Audit Trail ✅
```
All operations logged automatically
```

### 5. Error Recovery ✅
```
Admin Agent can detect failures and suggest recovery steps
```

### 6. Multi-Channel Access ✅
```
Same tools available via:
- Web UI
- API
- CLI (future)
- Slack/Discord (future)
```

---

## Summary

**Database management is now fully integrated into the Admin Agent:**

✅ **6 new tools** for backup, restore, migration, and cluster management
✅ **Conversational interface** - just describe what you need
✅ **Safety features** - confirmations, dry runs, audit logging
✅ **Production-ready** - error handling, cloud integration
✅ **Accessible** - Web UI, API, and future CLI support

**You can now manage your entire database lifecycle through natural language conversations with the Admin Agent.**

---

## Next Steps

1. **Test locally:**
   ```bash
   npm run dev
   # Navigate to http://localhost:3001/admin-panel.html
   # Try: "Show me database stats"
   ```

2. **Try backup:**
   ```
   "Create a test backup"
   ```

3. **Test migration (dry run):**
   ```
   "Do a dry run migration to cluster mode for org 00Dcf000002TDjzEAG"
   ```

4. **Review audit log:**
   ```
   "Show me the last 10 admin operations"
   ```

**Ready to use! 🚀**
