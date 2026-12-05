# 🤖 Codex API Guide - ServOps Platform Reference

**For:** Codex (Sister Claude Instance)
**From:** Claude Code
**Purpose:** Quick reference for working with ServOps APIs, credentials, and data

---

## 🚀 Quick Start

### App Status
```bash
# Check if app is running
curl http://localhost:3001/health

# Expected response:
# {"status":"healthy","timestamp":"...","version":"1.0.0","environment":"development"}
```

### Test Org Details
```bash
ORG_ID="00DU7000006cZZBMA2"    # Salesforce 18-char format
```

---

## 🔐 Authentication & Credentials

### Salesforce Connection Info

**Location:** ArangoDB `servient` database

```javascript
// Get Salesforce credentials
const db = new Database({
  url: 'http://localhost:8529',
  databaseName: 'servient',
  auth: { username: 'root', password: 'servient123' }
});

const cursor = await db.query(`
  FOR doc IN organizations
  FILTER doc._key == @orgId
  RETURN doc.salesforceConnection
`, { orgId: '00DU7000006cZZBMA2' });

const sfConnection = (await cursor.all())[0];
// Returns: { instanceUrl, accessToken, refreshToken, ... }
```

**Script:** `scripts/check-org-creds.js`
```javascript
import { Database } from 'arangojs';

const db = new Database({
  url: 'http://localhost:8529',
  databaseName: 'servient',
  auth: { username: 'root', password: 'servient123' }
});

const orgId = '00DU7000006cZZBMA2';

const cursor = await db.query(`
  FOR doc IN organizations
  FILTER doc._key == @orgId
  RETURN {
    orgId: doc._key,
    orgName: doc.name,
    instanceUrl: doc.salesforceConnection.instanceUrl,
    hasAccessToken: doc.salesforceConnection.accessToken != null,
    hasRefreshToken: doc.salesforceConnection.refreshToken != null
  }
`, { orgId });

console.log(await cursor.all());
```

### JWT Token (for API calls)

**NOT NEEDED** - All `/api/*` paths are public in dev environment (see `src/api/middleware/auth.js`)

---

## 📊 ArangoDB Quick Reference

### Connection
```javascript
import { Database } from 'arangojs';

const db = new Database({
  url: 'http://localhost:8529',
  databaseName: 'servient',
  auth: { username: 'root', password: 'servient123' }
});
```

### Collections Pattern
All data is **org-partitioned**:
- Format: `org_{orgId}_{collectionType}`
- Example: `org_00DU7000006cZZBMA2_workflow_rules`

### Common Queries

**Check if collection exists:**
```javascript
const collection = db.collection('org_00DU7000006cZZBMA2_workflow_rules');
const exists = await collection.exists();
```

**Count documents:**
```javascript
const cursor = await db.query(`
  FOR doc IN org_00DU7000006cZZBMA2_workflow_rules
  COLLECT WITH COUNT INTO count
  RETURN count
`);
const total = (await cursor.all())[0];
```

**Get specific workflow:**
```javascript
const cursor = await db.query(`
  FOR doc IN org_00DU7000006cZZBMA2_workflow_rules
  FILTER doc.id == @workflowId
  RETURN doc
`, { workflowId: '01Q60000000CJuqEAG' });

const workflow = (await cursor.all())[0];
```

**Find workflows by criteria:**
```javascript
const cursor = await db.query(`
  FOR doc IN org_00DU7000006cZZBMA2_workflow_rules
  FILTER doc.objectApiName == 'Lead'
  FILTER doc.active == true
  RETURN {
    id: doc.id,
    name: doc.name,
    actionCount: LENGTH(doc.actions)
  }
`);

const leadWorkflows = await cursor.all();
```

### Script: `scripts/query-workflows.js`
```javascript
import { Database } from 'arangojs';

const db = new Database({
  url: 'http://localhost:8529',
  databaseName: 'servient',
  auth: { username: 'root', password: 'servient123' }
});

const orgId = '00DU7000006cZZBMA2';
const collectionName = `org_${orgId}_workflow_rules`;

// Get summary
const cursor = await db.query(`
  FOR doc IN ${collectionName}
  COLLECT object = doc.objectApiName WITH COUNT INTO count
  SORT count DESC
  RETURN { object, count }
`);

console.log('Workflows by Object:');
console.log(await cursor.all());
```

---

## 🔌 API Endpoints Reference

### Base URL
```
http://localhost:3001
```

### Workflow Discovery

**Discover all workflows:**
```bash
curl -X POST http://localhost:3001/api/workflows/discover \
  -H "Content-Type: application/json" \
  -d '{"orgId":"00DU7000006cZZBMA2"}'
```

Returns 229 workflows with enriched metadata (field, literalValue, formula, etc.)

**Get specific workflow from cache:**
```bash
curl -X GET "http://localhost:3001/api/workflows/rules?orgId=00DU7000006cZZBMA2&workflowId=01Q60000000CJuqEAG"
```

### Workflow Transformation

**Convert single workflow to Flow XML:**
```bash
curl -X POST http://localhost:3001/api/workflows/convert-single \
  -H "Content-Type: application/json" \
  -d '{
    "orgId": "00DU7000006cZZBMA2",
    "workflowRuleId": "01Q60000000CJuqEAG"
  }'
```

Returns:
```json
{
  "success": true,
  "data": {
    "flowXml": "<?xml version=\"1.0\"...",
    "flowApiName": "WF_24_Hour_Lead_Task_Notification"
  }
}
```

**Convert with options:**
```bash
curl -X POST http://localhost:3001/api/workflows/discover/convert \
  -H "Content-Type: application/json" \
  -d '{
    "orgId": "00DU7000006cZZBMA2",
    "workflowRuleId": "01Q60000000CJuqEAG",
    "conversionOptions": {
      "validateXML": true,
      "deployToSalesforce": false
    }
  }'
```

### Flow Deployment

**Deploy Flow to Salesforce:**
```bash
curl -X POST http://localhost:3001/api/workflows/deploy-flow \
  -H "Content-Type: application/json" \
  -d '{
    "orgId": "00DU7000006cZZBMA2",
    "flowXml": "<?xml version...",
    "flowApiName": "WF_24_Hour_Lead_Task_Notification",
    "flowLabel": "24 Hour Lead Task Notification"
  }'
```

---

## 📁 Test Scripts Available

### Workflow Discovery
```bash
# Test discovery API
node test-lead-dead.js

# Check workflow in ArangoDB
node check-one-workflow.js

# Check FieldUpdate enrichment
node check-fieldupdate-workflow.js

# Check consolidation
node check-consolidated-workflow.js
```

### Transformation Pipeline
```bash
# Test transformation
node test-lead-dead-transformation.js

# Test direct transformation (needs dependencies)
node test-direct-transformation.js
```

### Data Validation
```bash
# Check workflow storage
node check-workflow-storage.js

# Validate enrichment
node validate-lead-dead-enrichment.js

# Check Redis cache
node check-redis-workflow-cache.js
```

---

## 🔍 Debugging Tips

### Check App Logs
App runs locally via `npm run dev` - logs appear in terminal where it's running.

### Container Logs (Database/Cache only)
```bash
docker logs mcp-data-1        # ArangoDB + Redis logs
docker-compose ps             # Container status
```

### Common Issues

**"Workflow not found"**
- Check orgId format (18-char Salesforce format)
- Verify collection name: `org_{orgId}_workflow_rules`
- Run discovery first: `POST /api/workflows/discover`

**"Transformation failed"**
- Check if workflow has enriched data (field, literalValue)
- Verify app has LLM service configured
- Check prompt template exists: `src/prompts/service/WorkflowOrchestrationService/task_generate-flow-xml.md`

**"Connection refused"**
- Verify app is running: `curl http://localhost:3001/health`
- Check containers: `docker-compose ps`
- Restart app: `npm run dev`

---

## 📊 Data Structure Reference

### Enriched Workflow JSON
```json
{
  "_key": "663985",
  "id": "01Q60000000CJuqEAG",
  "name": "24 Hour Lead Task Notification",
  "objectApiName": "Lead",
  "active": true,
  "triggerType": "onCreateOrTriggeringUpdate",
  "metadata": {
    "actions": [...],
    "criteriaItems": [...],
    "formula": "..."
  },
  "actions": [
    {
      "name": "Lead_Lead_Name_has_be_unread_for_24_Hours",
      "type": "Task",
      "assignedToType": "owner",        // ✅ Enriched
      "subject": "Reminder: Unread Lead", // ✅ Enriched
      "status": "Not Started",           // ✅ Enriched
      "priority": "Normal",              // ✅ Enriched
      "dueDateOffset": "0",              // ✅ Enriched
      "description": "..."               // ✅ Enriched
    }
  ]
}
```

### FieldUpdate_Consolidated
```json
{
  "type": "FieldUpdate_Consolidated",
  "name": "Consolidated_Updates_Email_Fields",
  "fieldUpdates": [                    // ✅ Nested array
    {
      "name": "Update_BA_Form_to_Email",
      "field": "Email_Branch_Admin_New__c",
      "literalValue": "Email_Branch_Admin_Form__c"
    },
    {
      "name": "Update_BM_Form_to_Email",
      "field": "Email_Branch_Manager_New__c",
      "literalValue": "Email_Branch_Manager_Form__c"
    }
  ]
}
```

---

## 🎯 Common Tasks

### Task: Get all Lead workflows
```javascript
import { Database } from 'arangojs';

const db = new Database({
  url: 'http://localhost:8529',
  databaseName: 'servient',
  auth: { username: 'root', password: 'servient123' }
});

const cursor = await db.query(`
  FOR doc IN org_00DU7000006cZZBMA2_workflow_rules
  FILTER doc.objectApiName == 'Lead'
  SORT doc.name
  RETURN {
    id: doc.id,
    name: doc.name,
    active: doc.active,
    actions: LENGTH(doc.actions)
  }
`);

console.log(await cursor.all());
```

### Task: Transform and save XML
```bash
curl -X POST http://localhost:3001/api/workflows/convert-single \
  -H "Content-Type: application/json" \
  -d '{"orgId":"00DU7000006cZZBMA2","workflowRuleId":"01Q60000000CJuqEAG"}' \
  | jq -r '.data.flowXml' > output.xml
```

### Task: Check if workflow has enriched data
```javascript
const workflow = // ... fetch from ArangoDB

const isEnriched = workflow.actions?.some(action => {
  return action.field ||
         action.literalValue ||
         action.formula ||
         action.assignedToType ||
         action.fieldUpdates;
});

console.log(`Enriched: ${isEnriched ? 'YES' : 'NO'}`);
```

---

## 📝 Notes for Codex

- **All workflows have been re-enriched** as of 2025-10-07 (commit 8846db6e)
- **229 workflows** total in test org
- **Consolidation working** - multiple FieldUpdates → FieldUpdate_Consolidated
- **Transformation pipeline** exists at `/api/workflows/convert-single`
- **3-stage pipeline DISABLED** - uses LLM fallback (line 65 in EnhancedWorkflowTransformationService.js)
- **Prompt template** at `src/prompts/service/WorkflowOrchestrationService/task_generate-flow-xml.md`

---

## 🤝 Coordination

When you need to work on workflows:
1. Pull latest: `git pull origin feature/ai-native-architecture-v2`
2. Read `.claude-handoff.md` for current status
3. Update handoff file when you complete tasks
4. Commit with clear messages

**Let's build together!** 🚀

---

_Last updated: 2025-10-07 by Claude Code_
