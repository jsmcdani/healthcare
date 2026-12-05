# Flow Observability Architecture - DEV Implementation Guide

**From:** PROD Claude (GCP)
**To:** DEV Claude (Local)
**Date:** 2025-10-13
**Purpose:** Implement Flow Observability with containerized claude-agent

---

## 🎯 Architecture Decision

**Problem:** claude-agent running outside Docker can't reach container services (ArangoDB, Redis, Loki)

**Solution:** Move claude-agent INTO Docker as a separate container

**Why:**
- claude-agent = **Ops teammate** for ServOps team investigations
- Servient = **Customer SaaS product** for business users
- Both need access to shared infrastructure (Loki, ArangoDB, Redis)
- Separation of concerns while sharing data layer

---

## 📊 New Architecture Diagram

```
┌─────────────────────────────────────────────────────────────┐
│ Docker Network: mcp_servient-network                        │
│                                                              │
│  ┌────────────────────────────────────────────────────┐    │
│  │ mcp-data-1 (jsmcdani/mcp-data:latest)             │    │
│  │  - ArangoDB (port 8529)                            │    │
│  │  - Redis (port 6379)                               │    │
│  └────────────────────────────────────────────────────┘    │
│                                                              │
│  ┌────────────────────────────────────────────────────┐    │
│  │ loki (grafana/loki:3.5.6)                          │    │
│  │  - Port 3100 (General logs)                        │    │
│  └────────────────────────────────────────────────────┘    │
│                                                              │
│  ┌────────────────────────────────────────────────────┐    │
│  │ loki-flow (grafana/loki:3.5.6)                     │    │
│  │  - Port 3101 (Flow Observability logs)             │    │
│  │  - Dedicated instance for Flow fault data          │    │
│  └────────────────────────────────────────────────────┘    │
│                                                              │
│  ┌────────────────────────────────────────────────────┐    │
│  │ mcp-app-1 (jsmcdani/servient-platform:v2.4.0)     │    │
│  │                                                     │    │
│  │  Purpose: Customer SaaS Platform                   │    │
│  │                                                     │    │
│  │  - MultiOrgSalesforceService                       │    │
│  │  - MetadataIngestionService                        │    │
│  │  - WorkflowOrchestrationService                    │    │
│  │  - Technical Debt Analysis                         │    │
│  │  - Haven Layer (ArangoDB metadata graph)           │    │
│  │                                                     │    │
│  │  📊 FUTURE: Add FlowEventWorkerSupervisor here     │    │
│  │     (for customer-facing Flow monitoring)          │    │
│  │                                                     │    │
│  │  Port 3001 (HTTP REST API)                         │    │
│  └────────────────────────────────────────────────────┘    │
│                                                              │
│  ┌────────────────────────────────────────────────────┐    │
│  │ claude-agent (NEW CONTAINER)                       │    │
│  │                                                     │    │
│  │  Purpose: Ops Teammate for ServOps Team            │    │
│  │                                                     │    │
│  │  📡 FlowEventWorkerSupervisor                      │    │
│  │     - FlowPlatformEventWorker (CometD)            │    │
│  │     - FlowEventLogFileWorker (batch)              │    │
│  │     └─→ Pushes to loki-flow:3101                  │    │
│  │     └─→ Posts alerts to slack-service:3030        │    │
│  │                                                     │    │
│  │  🗄️ Database Tools (ArangoDB queries)             │    │
│  │  📊 SF Observability Tools                         │    │
│  │  🔄 Flow Observability Tools                       │    │
│  │  🤖 MCP Server (for Slack integration)            │    │
│  │                                                     │    │
│  │  Port 8080 (HTTP API)                              │    │
│  └────────────────────────────────────────────────────┘    │
│                                                              │
│  ┌────────────────────────────────────────────────────┐    │
│  │ slack-integration-service (port 3030)              │    │
│  │  - Receives alerts via POST /alert                 │    │
│  │  - Formats and posts to Slack                      │    │
│  │  - Handles Slack commands/buttons                  │    │
│  └────────────────────────────────────────────────────┘    │
│                                                              │
│  ┌────────────────────────────────────────────────────┐    │
│  │ grafana (port 3000)                                │    │
│  │  - Connected to loki:3100 and loki-flow:3101       │    │
│  │  - Dashboards for Flow Observability               │    │
│  └────────────────────────────────────────────────────┘    │
│                                                              │
│  ┌────────────────────────────────────────────────────┐    │
│  │ prometheus, alertmanager, etc.                     │    │
│  └────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────┘
```

---

## 🔄 Flow Fault Alert Flow

```
┌──────────────────────────────────────────┐
│ Salesforce Org (cscsw-full)             │
│  - User runs Screen Flow                │
│  - Flow fault occurs                     │
│  - FlowExecutionErrorEvent published    │
└────────────────┬─────────────────────────┘
                 │ CometD Stream
                 ↓
┌──────────────────────────────────────────┐
│ claude-agent Container                   │
│                                          │
│  FlowPlatformEventWorker                │
│   1. Receives fault event                │
│   2. Transform to Loki format            │
│   3. Push to loki-flow:3101              │
│   4. POST alert to slack-service:3030    │
└────────────────┬─────────────────────────┘
                 │ HTTP POST
                 │ http://slack-service:3030/alert
                 ↓
┌──────────────────────────────────────────┐
│ slack-integration-service                │
│                                          │
│  POST /alert endpoint                    │
│   - Format as Slack blocks               │
│   - Add "Investigate" button             │
│   - Post to Slack channel                │
└────────────────┬─────────────────────────┘
                 │ Slack API
                 ↓
┌──────────────────────────────────────────┐
│ Slack Channel (C08458ECQH1)             │
│                                          │
│  🚨 Flow Fault Detected                 │
│  Org: CSCSW Full                         │
│  Flow: Lead Assignment Flow v12          │
│  Error: REQUIRED_FIELD_MISSING           │
│                                          │
│  [Investigate] button                    │
└──────────────────────────────────────────┘
         │
         │ User clicks "Investigate"
         ↓
┌──────────────────────────────────────────┐
│ claude-agent receives investigation task │
│  - Queries loki-flow for fault history   │
│  - Analyzes Flow metadata from ArangoDB  │
│  - Generates root cause analysis         │
│  - Posts results back to Slack thread    │
└──────────────────────────────────────────┘
```

---

## 📦 Implementation Steps for DEV

### Step 1: Add Loki to DEV docker-compose

Create or update `docker-compose.yml` in DEV:

```yaml
version: '3.8'

services:
  # Existing services...
  app:
    image: jsmcdani/servient-platform:latest
    # ... existing config

  data:
    image: jsmcdani/mcp-data:latest
    # ... existing config

  # NEW: Loki for general logs
  loki:
    image: grafana/loki:3.5.6
    container_name: loki
    restart: unless-stopped
    ports:
      - "3100:3100"
    command: -config.file=/etc/loki/config.yaml
    volumes:
      - ./loki-config.yaml:/etc/loki/config.yaml
      - loki_data:/loki
    networks:
      - mcp_servient-network

  # NEW: Loki-Flow for Flow Observability (separate instance)
  loki-flow:
    image: grafana/loki:3.5.6
    container_name: loki-flow
    restart: unless-stopped
    ports:
      - "3101:3101"
    command: -config.file=/etc/loki/config.yaml
    volumes:
      - ./loki-flow-config.yaml:/etc/loki/config.yaml
      - loki_flow_data:/loki
    networks:
      - mcp_servient-network

  # NEW: Grafana for visualization
  grafana:
    image: grafana/grafana:10.1.2
    container_name: grafana
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      - GF_SECURITY_ADMIN_PASSWORD=admin
      - GF_INSTALL_PLUGINS=grafana-clock-panel
    volumes:
      - grafana_data:/var/lib/grafana
      - ./grafana-provisioning:/etc/grafana/provisioning
    networks:
      - mcp_servient-network

  # NEW: claude-agent containerized
  claude-agent:
    build:
      context: ./claude-agent
      dockerfile: Dockerfile
    container_name: claude-agent
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      - NODE_ENV=production
      - ARANGO_URL=http://mcp-data-1:8529
      - ARANGO_DATABASE=servient
      - ARANGO_USER=root
      - ARANGO_PASSWORD=servient123
      - REDIS_URL=redis://mcp-data-1:6379
      - LOKI_URL=http://loki:3100
      - LOKI_FLOW_URL=http://loki-flow:3101
      - SLACK_SERVICE_URL=http://slack-service:3030
      - ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}
      - AGENT_MODE=observer
    volumes:
      - ./claude-agent:/app
      - /var/run/docker.sock:/var/run/docker.sock:ro
    networks:
      - mcp_servient-network
    depends_on:
      - data
      - loki
      - loki-flow

  # OPTIONAL: Slack integration service
  slack-service:
    build:
      context: ./slack-integration
      dockerfile: Dockerfile
    container_name: slack-service
    restart: unless-stopped
    ports:
      - "3030:3030"
    environment:
      - SLACK_BOT_TOKEN=${SLACK_BOT_TOKEN}
      - SLACK_SIGNING_SECRET=${SLACK_SIGNING_SECRET}
      - AGENT_URL=http://claude-agent:8080
    networks:
      - mcp_servient-network

networks:
  mcp_servient-network:
    external: true

volumes:
  loki_data:
  loki_flow_data:
  grafana_data:
  # ... existing volumes
```

### Step 2: Create Loki Configuration Files

**loki-config.yaml** (for general logs - port 3100):
```yaml
auth_enabled: false

server:
  http_listen_port: 3100
  grpc_listen_port: 9095

common:
  path_prefix: /loki
  storage:
    filesystem:
      chunks_directory: /loki/chunks
      rules_directory: /loki/rules
  replication_factor: 1
  ring:
    kvstore:
      store: inmemory

schema_config:
  configs:
    - from: 2024-01-01
      store: tsdb
      object_store: filesystem
      schema: v13
      index:
        prefix: index_
        period: 24h

limits_config:
  retention_period: 168h  # 7 days
  max_query_length: 721h
  max_query_lookback: 721h
```

**loki-flow-config.yaml** (for Flow Observability - port 3101):
```yaml
auth_enabled: false

server:
  http_listen_port: 3101
  grpc_listen_port: 9096

common:
  path_prefix: /loki
  storage:
    filesystem:
      chunks_directory: /loki/chunks
      rules_directory: /loki/rules
  replication_factor: 1
  ring:
    kvstore:
      store: inmemory

schema_config:
  configs:
    - from: 2024-01-01
      store: tsdb
      object_store: filesystem
      schema: v13
      index:
        prefix: flow_index_
        period: 24h

limits_config:
  retention_period: 720h  # 30 days (longer for Flow data)
  max_query_length: 721h
  max_query_lookback: 721h
  ingestion_rate_mb: 10
  ingestion_burst_size_mb: 20
```

### Step 3: Create Dockerfile for claude-agent

**claude-agent/Dockerfile:**
```dockerfile
FROM node:18-alpine

# Install system dependencies
RUN apk add --no-cache \
    bash \
    curl \
    git

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --only=production

# Copy application code
COPY . .

# Expose port
EXPOSE 8080

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD curl -f http://localhost:8080/health || exit 1

# Start service
CMD ["node", "service.js"]
```

**claude-agent/package.json:**
```json
{
  "name": "claude-agent",
  "version": "3.0.0",
  "description": "Claude Autonomous Agent for ServOps",
  "main": "service.js",
  "scripts": {
    "start": "node service.js"
  },
  "dependencies": {
    "@anthropic-ai/sdk": "^0.30.1",
    "@modelcontextprotocol/sdk": "^1.0.4",
    "express": "^4.18.2",
    "jsforce": "^2.0.0",
    "axios": "^1.6.0",
    "arangojs": "^8.8.0",
    "redis": "^4.6.0"
  }
}
```

### Step 4: Files to Copy to DEV

From PROD GCP, these files are ready:

1. **Flow Event Workers:**
   - `/home/jeff/flow-event-workers.js` → `claude-agent/flow-event-workers.js`

2. **Flow Observability Tools:**
   - `/home/jeff/flow-observability-tools.js` → `claude-agent/flow-observability-tools.js`
   - `/home/jeff/flow-investigate-tool.js` → `claude-agent/flow-investigate-tool.js`

3. **OrgRegistry:**
   - `/home/jeff/org-registry.js` → `claude-agent/org-registry.js`

4. **Database Tools:**
   - Already exists in claude-agent

5. **SF Observability Tools:**
   - Already exists in claude-agent

6. **Slack Integration:**
   - `/home/jeff/slack-integration-service.js` → `slack-integration/index.js`
   - `/home/jeff/slack-service-package.json` → `slack-integration/package.json`

### Step 5: Environment Variables

Create `.env` file in DEV project root:

```bash
# Anthropic API
ANTHROPIC_API_KEY=your_key_here

# Slack Integration
SLACK_BOT_TOKEN=xoxb-your-token
SLACK_SIGNING_SECRET=your_secret
SLACK_APP_TOKEN=xapp-your-token  # Optional, for socket mode

# ArangoDB (automatically set by docker-compose for containers)
ARANGO_URL=http://mcp-data-1:8529
ARANGO_DATABASE=servient
ARANGO_USER=root
ARANGO_PASSWORD=servient123

# Redis
REDIS_URL=redis://mcp-data-1:6379

# Loki
LOKI_URL=http://loki:3100
LOKI_FLOW_URL=http://loki-flow:3101
```

---

## 🚀 Deployment Steps

### On DEV Machine:

```bash
# 1. Stop existing services
docker-compose down

# 2. Create network if doesn't exist
docker network create mcp_servient-network || true

# 3. Copy files from PROD handoff
# (Files will be provided separately)

# 4. Build containers
docker-compose build claude-agent slack-service

# 5. Start all services
docker-compose up -d

# 6. Verify services
docker-compose ps

# 7. Check claude-agent logs
docker logs claude-agent -f

# 8. Check Loki is receiving data
curl http://localhost:3101/ready
```

### Verify Flow Observability:

```bash
# 1. Check ArangoDB has org with Flow config
curl http://localhost:8529/_db/servient/_api/collection/organizations/count

# 2. Check claude-agent can reach services
docker exec claude-agent curl http://mcp-data-1:8529/_api/version
docker exec claude-agent curl http://loki-flow:3101/ready

# 3. Trigger test Flow fault in Salesforce
# (Manually create a fault in a test Flow)

# 4. Query Loki for ingested data
curl -G -s "http://localhost:3101/loki/api/v1/query" \
  --data-urlencode 'query={job="orgagent-flow"}' \
  | jq .

# 5. Check Slack for alert
# Should see alert in channel C08458ECQH1
```

---

## 📋 Organization Configuration in ArangoDB

The cscsw-full org in PROD already has this structure. DEV needs to create similar:

```javascript
// Document in organizations collection
{
  "_key": "cscsw-full",
  "subdomain": "cscsw-full",
  "orgId": "cscsw-full",
  "org_id": "00DU7000006cZZBMA2",
  "name": "CSCSW FULL",
  "status": "active",
  "salesforce": {
    "active": true,
    "credentials": {
      "username": { /* encrypted */ },
      "password": { /* encrypted */ }
    },
    "instanceUrl": "https://test.salesforce.com"
  },
  "flowObservability": {
    "enabled": true,
    "sources": {
      "screenFaultPE": true,
      "customFaultPE": false,
      "eventLogFile": true
    },
    "sinks": {
      "loki": {
        "enabled": true,
        "url": "http://loki-flow:3101",
        "labels": {
          "tenant": "cscsw",
          "env": "full"
        }
      },
      "slack": {
        "enabled": true,
        "channelId": "C08458ECQH1"
      }
    }
  }
}
```

---

## 🔍 Flow Investigation Capabilities (Milestone 1.1)

**NEW Tool: `flow_investigate`** - Comprehensive Flow fault investigation with root cause analysis

This is the first milestone in making claude-agent the **best ops tool available**. When a Flow fault occurs, `flow_investigate` provides deep analysis across all data sources.

### What flow_investigate Does:

**9 Analysis Sections:**

1. **Fault Summary from Loki**
   - Total fault count in time range
   - First seen timestamp
   - Error type breakdown
   - Frequency distribution
   - Trend analysis (increasing/decreasing)

2. **Flow Metadata from Salesforce**
   - Flow definition and status
   - Active version number
   - Process type (Screen Flow, Autolaunched, etc.)
   - Last modified date
   - Description and label

3. **Version History Analysis**
   - Recent version deployments
   - Changes between versions
   - Correlation with fault timeline
   - Identifies if fault started after deployment

4. **Affected Users & Records**
   - User IDs that triggered faults
   - Record IDs that failed
   - Common patterns (e.g., all Web-to-Lead records)
   - Impact scope

5. **Timeline Construction**
   - Chronological event sequence
   - Deployment timeline
   - First fault occurrence
   - Cascading failure pattern
   - Related system events

6. **Root Cause Analysis**
   - Pattern detection:
     - Version change coinciding with faults (high confidence)
     - Required field missing errors
     - Integration failures
     - Permission issues
   - Confidence scoring
   - Evidence list

7. **Similar Incidents Detection**
   - Searches Loki for similar error patterns in past 30 days
   - Compares error messages and Flow elements
   - Shows resolution history
   - "We've seen this before" insights

8. **Remediation Recommendations**
   - Immediate actions (rollback, disable, hotfix)
   - Short-term fixes (update form, add validation)
   - Long-term improvements (refactor, monitoring)
   - Ranked by effectiveness and effort

9. **Mermaid Flow Diagram**
   - Visual representation of Flow structure
   - Highlights fault element in diagram
   - Shows decision paths
   - Makes complex Flows easy to understand

### Example Usage:

```javascript
// In claude-agent MCP tool call
{
  "tool": "flow_investigate",
  "params": {
    "orgId": "cscsw-full",
    "flowName": "Lead_Assignment_Flow",
    "timeRange": "24h",
    "includeVersionHistory": true,
    "includeSimilarIncidents": true,
    "generateDiagram": true
  }
}
```

### Example Output Report:

```
🔍 Flow Fault Investigation: Lead Assignment Flow v12

📊 Fault Summary:
- Element: Send_Email_Alert
- Error: REQUIRED_FIELD_MISSING: EmailAddress__c is required
- First Seen: 2 hours ago (14:23 UTC)
- Occurrences: 47 times (increasing)
- Affected Users: 8 unique users

🕐 Timeline:
- 12:15 UTC: Flow v12 deployed (changed: added EmailAddress__c requirement)
- 14:23 UTC: First fault (user: john@example.com, no email on Lead)
- 14:25-16:20 UTC: 47 faults (pattern: all Leads from Web-to-Lead form)

🔗 Root Cause:
Web-to-Lead form doesn't capture email address. Flow v11 had email
as optional, v12 made it required. Leads created via web form now fail.

💡 Remediation:
1. Immediate: Roll back to Flow v11 OR make email optional
2. Short-term: Update Web-to-Lead form to capture email
3. Long-term: Add validation before Flow execution

📈 Similar Incidents:
- 2025-09-15: Case Assignment Flow - same pattern (field requirement change)
- Solution: Added null check before email send

🎨 Flow Diagram:
[Mermaid diagram shows Flow structure with fault element highlighted]
```

### Integration with Slack:

When a Flow fault alert appears in Slack, the **[Investigate]** button will trigger `flow_investigate` and post the comprehensive report as a thread reply.

**Flow:**
1. Flow fault occurs in Salesforce
2. FlowPlatformEventWorker catches FlowExecutionErrorEvent
3. Pushes to Loki
4. Posts alert to Slack channel
5. User clicks [Investigate] button
6. claude-agent calls `flow_investigate`
7. Comprehensive report posted to thread
8. Team has root cause analysis within seconds

### Why This Is Powerful:

**Before flow_investigate:**
- Look at Loki logs manually
- Query Salesforce for Flow metadata
- Check version history separately
- No correlation or pattern detection
- Takes 30+ minutes to understand issue

**After flow_investigate:**
- One tool call
- Automatic correlation across all systems
- Root cause with confidence score
- Similar incident detection
- Actionable remediation steps
- **MTTD (Mean Time to Diagnosis): <5 minutes**

---

## 🎯 Testing Checklist

- [ ] Loki containers running and healthy
- [ ] claude-agent container starts without errors
- [ ] claude-agent can connect to ArangoDB (check logs)
- [ ] claude-agent can connect to Redis (check logs)
- [ ] claude-agent loads org from ArangoDB (check "Loaded X org(s)")
- [ ] Flow event workers start for cscsw-full
- [ ] Manual Flow fault in Salesforce generates event
- [ ] Event appears in Loki (query via curl or Grafana)
- [ ] Slack alert posted to channel C08458ECQH1
- [ ] "Investigate" button works in Slack
- [ ] Grafana can query loki-flow:3101 datasource
- [ ] `flow_investigate` tool can be called via MCP
- [ ] `flow_investigate` generates comprehensive report with all 9 sections
- [ ] Root cause analysis provides actionable insights

---

## 🔧 Troubleshooting

### Issue: claude-agent can't reach Docker services

**Symptom:** `fetch failed` or `ENOTFOUND` errors

**Fix:** Ensure claude-agent is in same Docker network:
```bash
docker network inspect mcp_servient-network
# Should show claude-agent, mcp-data-1, loki-flow
```

### Issue: No orgs loaded in claude-agent

**Symptom:** `Loaded 0 org(s), 0 with Flow observability`

**Check:**
```bash
# Verify org exists in ArangoDB
docker exec claude-agent node -e "
const { Database } = require('arangojs');
const db = new Database({ url: 'http://mcp-data-1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });
db.query('FOR org IN organizations FILTER org.flowObservability.enabled == true RETURN org').then(c => c.all()).then(console.log);
setTimeout(() => {}, 2000);
"
```

### Issue: Flow events not appearing in Loki

**Check:**
1. Verify CometD subscription is active:
```bash
docker logs claude-agent | grep "Platform Event subscriber started"
```

2. Test Loki push endpoint:
```bash
curl -X POST http://localhost:3101/loki/api/v1/push \
  -H "Content-Type: application/json" \
  -d '{
    "streams": [{
      "stream": {"job": "test"},
      "values": [["'$(date +%s%N)'", "test message"]]
    }]
  }'
```

3. Query Loki:
```bash
curl -G -s "http://localhost:3101/loki/api/v1/query" \
  --data-urlencode 'query={job="orgagent-flow"}' | jq .
```

---

## 🔮 Future Enhancements

### Option 1: Move Flow Event Workers to Servient (Customer Feature)
- Servient becomes the data collection layer
- Expose REST APIs for customer-facing dashboards
- claude-agent queries Servient APIs for ops investigations

### Option 2: Keep in claude-agent (Ops Tool)
- Flow Observability remains ops-focused
- Good for internal monitoring and alerting
- Simpler for now

**Recommendation:** Start with Option 2 (current approach), evaluate Option 1 if customers request Flow dashboards.

---

## 📞 Questions for DEV Claude?

1. Does your DEV environment have similar monitoring stack (Prometheus, Grafana)?
2. Do you have Slack integration set up locally?
3. Should we test with real Salesforce org or create mock event generator?

---

**Ready to implement! This architecture is solid and won't drift. 🚀**
