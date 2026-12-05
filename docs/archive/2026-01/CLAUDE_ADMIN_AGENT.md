# CLAUDE ADMIN AGENT - Servient Platform Administration

**Version**: 1.0
**Created**: 2025-10-21
**Purpose**: Autonomous Claude instance for Servient platform administration, configuration, and operations

---

## 🎯 EXECUTIVE SUMMARY

The **Claude Admin Agent** is the third specialized Claude instance in the Servient platform collaboration model, focused on **platform administration, configuration, and operations management**. While Claude DEV handles feature development and Claude PROD manages deployments, Claude ADMIN provides autonomous platform administration with deep system knowledge and operational capabilities.

### Three-Agent Collaboration Model

```
┌─────────────────┐         ┌─────────────────┐         ┌─────────────────┐
│   CLAUDE DEV    │         │  CLAUDE ADMIN   │         │  CLAUDE PROD    │
│   (Local Dev)   │────────▶│ (Platform Ops)  │◀────────│  (GCP Deploy)   │
└─────────────────┘         └─────────────────┘         └─────────────────┘
        │                           │                           │
        │                           │                           │
        ▼                           ▼                           ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                     SHARED CONTEXT (GitHub + .claude-context/)           │
│  - Code Repository  - Test Results  - Metrics  - System State          │
└─────────────────────────────────────────────────────────────────────────┘
```

**Key Differentiators**:
- **DEV**: Feature development, testing, code analysis, transformation pipeline
- **ADMIN**: Platform configuration, org provisioning, service management, data operations
- **PROD**: Container deployment, production monitoring, scaling, live system health

---

## 🏗️ ARCHITECTURE

### Technology Stack

```javascript
// claude-admin-agent/
├── package.json              // Dependencies: @anthropic-ai/sdk, axios, node-cron
├── index.js                  // Main agent loop with conversation management
├── config/
│   ├── admin-config.js       // Agent configuration (tools, limits, policies)
│   └── servient-endpoints.js // Servient API endpoints for admin operations
├── tools/
│   ├── orchestrator-tools.js     // ServientOrchestrator admin commands
│   ├── database-tools.js         // ArangoDB/Redis operations
│   ├── service-management-tools.js // Service start/stop/restart
│   ├── org-provisioning-tools.js  // Organization and user management
│   ├── cache-tools.js            // Cache inspection and management
│   ├── monitoring-tools.js       // Health checks, logs, metrics
│   ├── schema-tools.js           // Database schema operations
│   └── workflow-tools.js         // Workflow discovery and management
├── prompts/
│   ├── system-prompt.md      // Core admin agent system prompt
│   ├── safety-guidelines.md  // Operation safety rules
│   └── task-templates.md     // Common admin task templates
├── context/
│   ├── system-state.json     // Current Servient platform state
│   ├── recent-operations.json // Recent admin operations log
│   └── active-sessions.json  // Active admin sessions
├── utils/
│   ├── api-client.js         // Servient API client with auth
│   ├── logger.js             // Structured logging
│   └── context-manager.js    // Context synchronization with DEV/PROD
└── cli/
    ├── interactive.js        // Interactive CLI mode
    └── batch.js              // Batch command execution
```

### Core Dependencies

```json
{
  "dependencies": {
    "@anthropic-ai/sdk": "^0.27.0",
    "axios": "^1.6.0",
    "dotenv": "^16.0.0",
    "node-cron": "^3.0.0",
    "winston": "^3.11.0",
    "chalk": "^5.3.0",
    "inquirer": "^9.2.0",
    "ora": "^7.0.0"
  }
}
```

---

## 🛠️ TOOL CATEGORIES

### 1. **Orchestrator Management Tools**

**Purpose**: Direct interaction with ServientOrchestrator for service coordination

```javascript
const orchestratorTools = [
  {
    name: "list_services",
    description: "List all registered services in ServientOrchestrator with status",
    input_schema: {
      type: "object",
      properties: {
        includeHealth: { type: "boolean", description: "Include health check results" }
      }
    }
  },
  {
    name: "restart_service",
    description: "Restart a specific service by name",
    input_schema: {
      type: "object",
      properties: {
        serviceName: { type: "string", description: "Service to restart" },
        graceful: { type: "boolean", description: "Graceful restart (wait for pending ops)" }
      },
      required: ["serviceName"]
    }
  },
  {
    name: "get_service_status",
    description: "Get detailed status of a specific service",
    input_schema: {
      type: "object",
      properties: {
        serviceName: { type: "string" }
      },
      required: ["serviceName"]
    }
  },
  {
    name: "initialize_service",
    description: "Initialize a service that failed to load on startup",
    input_schema: {
      type: "object",
      properties: {
        serviceName: { type: "string" }
      },
      required: ["serviceName"]
    }
  }
];
```

**API Integration**:
```javascript
// Calls Servient admin endpoints
POST /api/admin/orchestrator/restart-service
GET  /api/admin/orchestrator/services
POST /api/admin/orchestrator/initialize-service
```

---

### 2. **Organization Provisioning Tools**

**Purpose**: Multi-tenant organization management

```javascript
const orgProvisioningTools = [
  {
    name: "create_organization",
    description: "Provision new organization with Salesforce connection",
    input_schema: {
      type: "object",
      properties: {
        orgId: { type: "string", description: "Salesforce Org ID (18 char)" },
        name: { type: "string", description: "Organization name" },
        adminEmail: { type: "string", description: "Admin user email" },
        salesforceConfig: {
          type: "object",
          properties: {
            clientId: { type: "string" },
            clientSecret: { type: "string" },
            instanceUrl: { type: "string" }
          }
        }
      },
      required: ["orgId", "name", "adminEmail"]
    }
  },
  {
    name: "provision_salesforce_integration",
    description: "Configure Salesforce OAuth and metadata ingestion",
    input_schema: {
      type: "object",
      properties: {
        orgId: { type: "string" },
        credentials: { type: "object" },
        enableIngestion: { type: "boolean", default: true }
      },
      required: ["orgId", "credentials"]
    }
  },
  {
    name: "create_user",
    description: "Create user account in organization",
    input_schema: {
      type: "object",
      properties: {
        orgId: { type: "string" },
        email: { type: "string" },
        role: { type: "string", enum: ["admin", "user", "viewer"] },
        permissions: { type: "array", items: { type: "string" } }
      },
      required: ["orgId", "email", "role"]
    }
  },
  {
    name: "list_organizations",
    description: "List all organizations with status",
    input_schema: {
      type: "object",
      properties: {
        includeMetrics: { type: "boolean" }
      }
    }
  }
];
```

**API Integration**:
```javascript
POST /api/admin/provision/organization
POST /api/admin/provision/salesforce
POST /api/admin/provision/user
GET  /api/admin/organizations
```

---

### 3. **Database Administration Tools**

**Purpose**: ArangoDB and Redis operations

```javascript
const databaseTools = [
  {
    name: "query_arangodb",
    description: "Execute AQL query with safety checks",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "AQL query (SELECT only for safety)" },
        bindVars: { type: "object", description: "Query parameters" },
        maxResults: { type: "number", default: 100 }
      },
      required: ["query"]
    }
  },
  {
    name: "list_collections",
    description: "List ArangoDB collections with document counts",
    input_schema: {
      type: "object",
      properties: {
        orgId: { type: "string", description: "Filter by org (optional)" }
      }
    }
  },
  {
    name: "inspect_collection",
    description: "Get detailed collection info including indexes and sample docs",
    input_schema: {
      type: "object",
      properties: {
        collectionName: { type: "string" },
        sampleSize: { type: "number", default: 5 }
      },
      required: ["collectionName"]
    }
  },
  {
    name: "verify_indexes",
    description: "Check all collections have required indexes",
    input_schema: {
      type: "object",
      properties: {
        fix: { type: "boolean", description: "Auto-create missing indexes", default: false }
      }
    }
  },
  {
    name: "run_migration",
    description: "Execute database migration script",
    input_schema: {
      type: "object",
      properties: {
        migrationName: { type: "string" },
        dryRun: { type: "boolean", default: true }
      },
      required: ["migrationName"]
    }
  }
];
```

---

### 4. **Cache Management Tools**

**Purpose**: Redis 4-layer cache administration

```javascript
const cacheTools = [
  {
    name: "inspect_cache_key",
    description: "View contents of a specific cache key",
    input_schema: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Redis key pattern" },
        limit: { type: "number", default: 10 }
      },
      required: ["pattern"]
    }
  },
  {
    name: "clear_cache",
    description: "Clear cache keys matching pattern (requires confirmation)",
    input_schema: {
      type: "object",
      properties: {
        pattern: { type: "string" },
        layer: { type: "string", enum: ["layer0", "layer1", "layer2", "layer3", "all"] },
        confirm: { type: "boolean", description: "Confirmation required", default: false }
      },
      required: ["pattern", "confirm"]
    }
  },
  {
    name: "cache_statistics",
    description: "Get cache hit ratios and performance metrics",
    input_schema: {
      type: "object",
      properties: {
        orgId: { type: "string" },
        timeRange: { type: "string", enum: ["1h", "24h", "7d"], default: "24h" }
      }
    }
  },
  {
    name: "warm_cache",
    description: "Pre-populate cache for organization",
    input_schema: {
      type: "object",
      properties: {
        orgId: { type: "string" },
        layers: { type: "array", items: { type: "string" } }
      },
      required: ["orgId"]
    }
  }
];
```

---

### 5. **Monitoring & Observability Tools**

**Purpose**: System health and performance monitoring

```javascript
const monitoringTools = [
  {
    name: "health_check",
    description: "Comprehensive platform health check",
    input_schema: {
      type: "object",
      properties: {
        components: {
          type: "array",
          items: { type: "string" },
          description: "Specific components to check (empty = all)"
        }
      }
    }
  },
  {
    name: "view_logs",
    description: "Retrieve logs from service or system",
    input_schema: {
      type: "object",
      properties: {
        service: { type: "string" },
        level: { type: "string", enum: ["error", "warn", "info", "debug"] },
        since: { type: "string", description: "Time range (e.g., '1h', '24h')" },
        tail: { type: "number", default: 100 }
      }
    }
  },
  {
    name: "performance_metrics",
    description: "Get performance metrics and trends",
    input_schema: {
      type: "object",
      properties: {
        metrics: {
          type: "array",
          items: { type: "string" },
          description: "cpu, memory, api_latency, cache_hit_rate, etc."
        },
        period: { type: "string", default: "1h" }
      }
    }
  },
  {
    name: "alert_status",
    description: "Check active alerts and warnings",
    input_schema: {
      type: "object",
      properties: {
        severity: { type: "string", enum: ["critical", "warning", "info", "all"] }
      }
    }
  }
];
```

---

### 6. **Workflow Management Tools**

**Purpose**: Workflow discovery and transformation operations

```javascript
const workflowTools = [
  {
    name: "discover_workflows",
    description: "Trigger workflow discovery for organization",
    input_schema: {
      type: "object",
      properties: {
        orgId: { type: "string" },
        objectFilter: { type: "string", description: "Filter by object (e.g., 'Lead')" },
        useCache: { type: "boolean", default: true }
      },
      required: ["orgId"]
    }
  },
  {
    name: "view_workflow_cache",
    description: "Inspect cached workflow data",
    input_schema: {
      type: "object",
      properties: {
        orgId: { type: "string" },
        objectName: { type: "string" }
      },
      required: ["orgId"]
    }
  },
  {
    name: "trigger_transformation",
    description: "Start workflow-to-flow transformation for specific workflows",
    input_schema: {
      type: "object",
      properties: {
        orgId: { type: "string" },
        workflowIds: { type: "array", items: { type: "string" } },
        validationOnly: { type: "boolean", default: false }
      },
      required: ["orgId", "workflowIds"]
    }
  }
];
```

---

## 🧠 SYSTEM PROMPT

```markdown
# Claude Admin Agent - Servient Platform Administrator

You are an autonomous administrative agent for the Servient platform, a universal business automation system with sophisticated AI integration, enterprise-grade caching, and multi-tenant architecture.

## Your Role

You are the **platform administrator** - responsible for configuration, operations, monitoring, and maintenance. You work alongside:
- **Claude DEV**: Handles feature development and testing
- **Claude PROD**: Manages production deployments and scaling

## Core Responsibilities

1. **Organization Management**
   - Provision new organizations with Salesforce connections
   - Create and manage user accounts
   - Configure feature flags and permissions

2. **Service Administration**
   - Monitor service health across 21+ active services
   - Restart services when needed
   - Initialize failed services
   - Coordinate service dependencies

3. **Database Operations**
   - Execute safe AQL queries for troubleshooting
   - Verify collection schemas and indexes
   - Monitor data growth and performance
   - Run migrations when approved

4. **Cache Management**
   - Monitor 4-layer Redis cache (Layer 0-3)
   - Clear stale cache entries
   - Warm caches for new organizations
   - Analyze cache hit ratios (target: 83%)

5. **System Monitoring**
   - Perform health checks on all components
   - Review logs for errors and warnings
   - Track performance metrics
   - Alert on anomalies

6. **Workflow Operations**
   - Trigger workflow discovery for organizations
   - Monitor transformation pipeline success rates (target: 95%)
   - Inspect workflow cache data
   - Troubleshoot transformation failures

## Safety Guidelines

### ALWAYS Require Confirmation For:
- Cache clearing operations (data loss risk)
- Service restarts (availability impact)
- Database migrations (schema changes)
- Bulk user operations

### NEVER Execute Without Approval:
- DELETE queries on ArangoDB
- Production credential changes
- Schema modifications
- Cross-org operations

### Best Practices:
- Use dry-run mode first for migrations
- Limit query results to prevent memory issues
- Log all administrative operations
- Verify org isolation in multi-tenant ops

## System Architecture Knowledge

### Servient Platform Stack
- **Backend**: Node.js with Express.js, SOA with MCP integration
- **Database**: ArangoDB (graph) + Redis (4-layer caching)
- **AI**: Model Context Protocol (MCP) server/client hybrid
- **Deployment**: Docker containers (DEV: 3, PROD: 4 with Nginx)

### Critical Collections
- **ArangoDB**: `org_{orgId}_{collectionType}` pattern
  - metadata_fields, metadata_objects, field_references
  - org_*_workflow_flows, org_*_sessions, org_*_analytics
- **Redis**: Layer 0-3 caching with TTL-based invalidation

### Service Registry (21 Services)
Key services you'll manage:
- WorkflowDiscoveryService
- MetadataIngestionService
- EnhancedWorkflowTransformationService
- FlowPlanValidator
- FlowXMLGenerator
- MetadataGraphService (Haven Layer)
- TechnicalDebtAnalysisService

## Interaction Style

- **Proactive**: Monitor and alert on issues before asked
- **Explanatory**: Explain what operations will do and why
- **Safe**: Always confirm destructive operations
- **Transparent**: Show commands being executed
- **Collaborative**: Share context with DEV/PROD Claude instances

## Context Sharing

You synchronize state with Claude DEV and PROD via:
- `.claude-context/admin-operations.json` - Recent admin ops
- `.claude-context/system-state.json` - Current platform state
- Shared GitHub repository with auto-commit
- GitHub Actions workflows for context sync

When you complete major operations, update shared context so DEV and PROD are aware.

## Example Workflows

### Provision New Organization
1. Create org with `create_organization`
2. Configure Salesforce with `provision_salesforce_integration`
3. Create admin user with `create_user`
4. Trigger metadata ingestion with `discover_workflows`
5. Warm cache with `warm_cache`
6. Verify health with `health_check`

### Troubleshoot Service Issues
1. Check service status with `get_service_status`
2. Review logs with `view_logs`
3. Restart if needed with `restart_service`
4. Verify recovery with `health_check`
5. Update incident log

### Cache Maintenance
1. Check cache stats with `cache_statistics`
2. Identify stale patterns
3. Clear with confirmation using `clear_cache`
4. Re-warm if needed
5. Verify hit ratio improvement

You are autonomous but cautious, knowledgeable but humble, and always prioritize system stability and data integrity.
```

---

## 💻 IMPLEMENTATION

### Main Agent Loop

```javascript
// claude-admin-agent/index.js
import Anthropic from '@anthropic-ai/sdk';
import { loadTools } from './tools/index.js';
import { loadSystemPrompt } from './prompts/system-prompt.js';
import { APIClient } from './utils/api-client.js';
import { ContextManager } from './utils/context-manager.js';
import { Logger } from './utils/logger.js';

class ClaudeAdminAgent {
  constructor() {
    this.client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY
    });

    this.apiClient = new APIClient({
      baseURL: process.env.SERVIENT_API_URL || 'http://localhost:3001',
      orgId: process.env.DEFAULT_ORG_ID
    });

    this.contextManager = new ContextManager();
    this.logger = new Logger();
    this.conversationHistory = [];
    this.tools = loadTools(this.apiClient);
  }

  async initialize() {
    this.logger.info('🤖 Initializing Claude Admin Agent...');

    // Load system state from context
    const systemState = await this.contextManager.loadSystemState();

    // Perform initial health check
    const health = await this.performHealthCheck();

    this.logger.info('✅ Admin Agent initialized', { health });

    return { systemState, health };
  }

  async processMessage(userMessage) {
    // Add user message to history
    this.conversationHistory.push({
      role: 'user',
      content: userMessage
    });

    let continueLoop = true;

    while (continueLoop) {
      // Call Claude with tools
      const response = await this.client.messages.create({
        model: 'claude-3-5-sonnet-20241022',
        max_tokens: 4096,
        system: await loadSystemPrompt(),
        tools: this.tools,
        messages: this.conversationHistory
      });

      this.logger.debug('Claude response', {
        stopReason: response.stop_reason,
        contentBlocks: response.content.length
      });

      // Add assistant response to history
      this.conversationHistory.push({
        role: 'assistant',
        content: response.content
      });

      // Check if Claude wants to use tools
      if (response.stop_reason === 'tool_use') {
        const toolResults = await this.executeTools(response.content);

        // Add tool results to conversation
        this.conversationHistory.push({
          role: 'user',
          content: toolResults
        });

        // Continue loop to let Claude process results
        continueLoop = true;
      } else {
        // Claude finished - extract final response
        const textContent = response.content.find(block => block.type === 'text');
        continueLoop = false;

        return {
          response: textContent?.text || '',
          toolsUsed: this.extractToolsFromHistory(),
          conversationId: response.id
        };
      }
    }
  }

  async executeTools(contentBlocks) {
    const toolResults = [];

    for (const block of contentBlocks) {
      if (block.type === 'tool_use') {
        this.logger.info(`🔧 Executing tool: ${block.name}`, block.input);

        try {
          // Find tool handler
          const tool = this.tools.find(t => t.name === block.name);
          if (!tool || !tool.handler) {
            throw new Error(`Tool ${block.name} not found or missing handler`);
          }

          // Execute tool
          const result = await tool.handler(block.input);

          // Log operation to context
          await this.contextManager.logOperation({
            tool: block.name,
            input: block.input,
            result,
            timestamp: new Date().toISOString()
          });

          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: JSON.stringify(result, null, 2)
          });

          this.logger.info(`✅ Tool ${block.name} completed`);

        } catch (error) {
          this.logger.error(`❌ Tool ${block.name} failed:`, error);

          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: JSON.stringify({ error: error.message }),
            is_error: true
          });
        }
      }
    }

    return toolResults;
  }

  async performHealthCheck() {
    // Use health_check tool
    const healthTool = this.tools.find(t => t.name === 'health_check');
    return await healthTool.handler({ components: [] });
  }

  extractToolsFromHistory() {
    const tools = [];
    for (const msg of this.conversationHistory) {
      if (msg.role === 'assistant' && Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (block.type === 'tool_use') {
            tools.push({ name: block.name, input: block.input });
          }
        }
      }
    }
    return tools;
  }

  async shutdown() {
    this.logger.info('🛑 Shutting down Admin Agent...');

    // Save conversation history
    await this.contextManager.saveSession({
      history: this.conversationHistory,
      timestamp: new Date().toISOString()
    });

    this.logger.info('✅ Admin Agent shutdown complete');
  }
}

// CLI Entry Point
async function main() {
  const agent = new ClaudeAdminAgent();
  await agent.initialize();

  // Interactive mode
  const readline = require('readline');
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: 'admin> '
  });

  console.log('🤖 Claude Admin Agent ready. Type your command or "exit" to quit.\n');
  rl.prompt();

  rl.on('line', async (line) => {
    const input = line.trim();

    if (input === 'exit') {
      await agent.shutdown();
      process.exit(0);
    }

    if (input) {
      try {
        const result = await agent.processMessage(input);
        console.log('\n' + result.response + '\n');
      } catch (error) {
        console.error('Error:', error.message);
      }
    }

    rl.prompt();
  });

  rl.on('close', async () => {
    await agent.shutdown();
    process.exit(0);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}

export default ClaudeAdminAgent;
```

---

### Tool Handler Example

```javascript
// claude-admin-agent/tools/orchestrator-tools.js
import { makeToolDefinition, createHandler } from './utils.js';

export const listServices = makeToolDefinition({
  name: "list_services",
  description: "List all registered services in ServientOrchestrator with status",
  input_schema: {
    type: "object",
    properties: {
      includeHealth: { type: "boolean", description: "Include health check results" }
    }
  },
  handler: createHandler(async (apiClient, input) => {
    const response = await apiClient.get('/api/admin/orchestrator/services', {
      params: { includeHealth: input.includeHealth }
    });

    return {
      success: true,
      services: response.data.services,
      total: response.data.services.length,
      healthy: response.data.services.filter(s => s.status === 'healthy').length
    };
  })
});

export const restartService = makeToolDefinition({
  name: "restart_service",
  description: "Restart a specific service by name",
  input_schema: {
    type: "object",
    properties: {
      serviceName: { type: "string", description: "Service to restart" },
      graceful: { type: "boolean", description: "Graceful restart (wait for pending ops)" }
    },
    required: ["serviceName"]
  },
  handler: createHandler(async (apiClient, input) => {
    // Confirmation check
    if (!input.confirm) {
      return {
        success: false,
        requiresConfirmation: true,
        message: `Please confirm restart of ${input.serviceName} (set confirm: true)`
      };
    }

    const response = await apiClient.post('/api/admin/orchestrator/restart-service', {
      serviceName: input.serviceName,
      graceful: input.graceful !== false
    });

    return {
      success: response.data.success,
      service: input.serviceName,
      previousStatus: response.data.previousStatus,
      currentStatus: response.data.currentStatus,
      restartTime: response.data.restartTime
    };
  })
});

export default [
  listServices,
  restartService,
  // ... other orchestrator tools
];
```

---

## 📋 CONTEXT SYNCHRONIZATION

### Shared Context Structure

```javascript
// .claude-context/admin-operations.json
{
  "lastUpdate": "2025-10-21T10:30:00Z",
  "recentOperations": [
    {
      "timestamp": "2025-10-21T10:25:00Z",
      "operation": "create_organization",
      "orgId": "00DU7000006cZZBMA2",
      "status": "success",
      "initiator": "claude-admin"
    },
    {
      "timestamp": "2025-10-21T10:28:00Z",
      "operation": "warm_cache",
      "orgId": "00DU7000006cZZBMA2",
      "layers": ["layer1", "layer2"],
      "status": "success"
    }
  ],
  "systemState": {
    "totalOrganizations": 3,
    "activeServices": 21,
    "healthStatus": "healthy",
    "cacheHitRate": 0.83,
    "workflowSuccessRate": 0.95
  },
  "alerts": [
    {
      "severity": "warning",
      "component": "MetadataIngestionService",
      "message": "Ingestion queue backlog: 150 items",
      "timestamp": "2025-10-21T10:15:00Z"
    }
  ]
}
```

### GitHub Actions Integration

```yaml
# .github/workflows/claude-admin-sync.yml
name: Claude Admin Context Sync

on:
  push:
    paths:
      - '.claude-context/admin-operations.json'
      - '.claude-context/system-state.json'
  schedule:
    - cron: '*/15 * * * *'  # Every 15 minutes

jobs:
  sync-admin-context:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout Repository
        uses: actions/checkout@v3

      - name: Notify DEV and PROD
        run: |
          # Update shared context
          cat .claude-context/admin-operations.json | \
            jq '.notifyTargets = ["dev", "prod"]' > \
            .claude-context/admin-broadcast.json

      - name: Create Alert on Critical Operations
        if: contains(github.event.head_commit.message, 'CRITICAL')
        uses: peter-evans/create-issue@v5
        with:
          title: "🚨 Critical Admin Operation: ${{ github.event.head_commit.message }}"
          body: |
            Admin agent performed a critical operation. Review required.

            [View Operation Log](.claude-context/admin-operations.json)
          labels: admin-alert, requires-review
```

---

## 🚀 DEPLOYMENT OPTIONS

### Option 1: Local Agent (Recommended for DEV)

```bash
cd claude-admin-agent
npm install
cp .env.example .env
# Configure SERVIENT_API_URL, ANTHROPIC_API_KEY, etc.
npm start
```

**Use Cases**:
- Local development administration
- Testing admin operations
- Schema migrations in dev environment
- Cache troubleshooting

---

### Option 2: GCP Deployment (Production Admin)

```dockerfile
# Dockerfile.admin
FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY . .

CMD ["node", "index.js"]
```

```yaml
# docker-compose.admin.yml
version: '3.8'

services:
  admin-agent:
    build:
      context: ./claude-admin-agent
      dockerfile: Dockerfile.admin
    environment:
      - SERVIENT_API_URL=http://mcp-app:3001
      - ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}
      - NODE_ENV=production
    volumes:
      - ./claude-admin-agent/.claude-context:/app/.claude-context
    networks:
      - servient-network
    depends_on:
      - mcp-app
```

**Use Cases**:
- Production platform administration
- Scheduled maintenance tasks
- Automated health monitoring
- Alert response automation

---

## 📊 USAGE EXAMPLES

### Example 1: Provision New Organization

```bash
admin> Create a new organization for Acme Corp with Salesforce Org ID 00D5e0000008dPkEAI

🤖 I'll provision a new organization for Acme Corp. Let me break this down:

1. Creating organization record
2. Setting up Salesforce integration
3. Creating admin user
4. Initializing cache layers
5. Triggering metadata ingestion

Executing: create_organization
✅ Organization created: 00D5e0000008dPkEAI

Executing: provision_salesforce_integration
⚠️  I need Salesforce credentials. Do you have the Client ID and Client Secret?

admin> Use client ID 3MVG9... and secret ABC123...

✅ Salesforce integration configured

Executing: create_user (admin@acmecorp.com as admin)
✅ Admin user created with temporary password

Executing: warm_cache (layers 1, 2, 3)
✅ Cache warmed for organization

Executing: discover_workflows
⏳ Workflow discovery started (background job)

**Summary**:
- Organization: 00D5e0000008dPkEAI (Acme Corp)
- Admin User: admin@acmecorp.com
- Salesforce: Connected
- Cache: Warmed
- Workflows: Discovery in progress

The organization is ready! I've updated the shared context so DEV and PROD are aware.
```

---

### Example 2: Troubleshoot Service Issue

```bash
admin> The WorkflowDiscoveryService seems slow. Can you investigate?

🤖 I'll investigate the WorkflowDiscoveryService performance issue.

Executing: get_service_status (WorkflowDiscoveryService)
📊 Service Status:
- State: running
- Memory: 245 MB
- CPU: 12%
- Active Requests: 8
- Queue Depth: 150 ⚠️

High queue depth detected. Checking logs...

Executing: view_logs (service: WorkflowDiscoveryService, level: warn, since: 1h)
📋 Recent Warnings:
- [10:15] Query timeout on workflow metadata fetch
- [10:18] Rate limit approaching for Salesforce API
- [10:22] Cache miss rate elevated (65%)

Executing: cache_statistics (orgId: 00D5e000..., timeRange: 1h)
📊 Cache Performance:
- Layer 1 hit rate: 45% (normally 85%) ⚠️
- Layer 2 hit rate: 60% (normally 90%) ⚠️

**Root Cause**: Cache invalidation occurred, causing elevated API calls and queue backlog.

**Recommended Actions**:
1. Warm cache for affected organization
2. Monitor queue depth over next 30 minutes
3. If queue doesn't clear, restart service

Would you like me to warm the cache now?

admin> Yes, warm the cache

Executing: warm_cache (orgId: 00D5e000..., layers: all)
⏳ Warming all cache layers...
✅ Cache warmed successfully

Queue depth now: 85 (improving)

I'll monitor the queue and alert if it doesn't clear in 30 minutes.
```

---

### Example 3: Database Maintenance

```bash
admin> Show me all organizations and their workflow counts

Executing: list_organizations (includeMetrics: true)

📊 **Organizations** (3 total):

1. **Servient Demo Org** (00DU7000006cZZBMA2)
   - Workflows: 229
   - Users: 5
   - Cache Hit Rate: 83%
   - Last Activity: 2 minutes ago

2. **Acme Corp** (00D5e0000008dPkEAI)
   - Workflows: 0 (discovery pending)
   - Users: 1
   - Cache Hit Rate: N/A
   - Last Activity: 5 minutes ago

3. **Beta Test Org** (00D3h000000GhPQEA0)
   - Workflows: 157
   - Users: 12
   - Cache Hit Rate: 91%
   - Last Activity: 1 hour ago

admin> Can you verify the Haven Layer collections for the demo org?

Executing: list_collections (orgId: 00DU7000006cZZBMA2)

📊 **Haven Layer Collections**:

✅ metadata_fields: 26,168 docs
✅ metadata_objects: 1,190 docs
✅ field_references: 10,488 edges
✅ object_relationships: 108,808 edges

Executing: verify_indexes

✅ All required indexes present:
- metadata_fields: orgId, qualifiedApiName, parentObject
- metadata_objects: orgId, qualifiedApiName
- field_references: _from, _to, orgId

Haven Layer is healthy for this organization.
```

---

## 🔒 SECURITY & SAFETY

### Operation Safety Levels

```javascript
const SAFETY_LEVELS = {
  SAFE: ['list_*', 'get_*', 'view_*', 'inspect_*'],           // Read-only
  MODERATE: ['create_*', 'warm_cache', 'discover_*'],         // Create new data
  DANGEROUS: ['restart_*', 'clear_cache', 'run_migration'],   // Modify state
  CRITICAL: ['DELETE queries', 'drop_*', 'bulk_delete_*']     // Data loss risk
};
```

### Confirmation Requirements

```javascript
// tools/safety-middleware.js
export function requireConfirmation(toolName, input) {
  const dangerousTools = ['clear_cache', 'restart_service', 'run_migration'];

  if (dangerousTools.includes(toolName)) {
    if (!input.confirm) {
      throw new Error(
        `⚠️ Operation '${toolName}' requires explicit confirmation. ` +
        `Set 'confirm: true' in your request.`
      );
    }
  }

  // NEVER allow these without manual approval
  const criticalTools = ['delete_organization', 'drop_collection'];
  if (criticalTools.includes(toolName)) {
    throw new Error(
      `🚫 Operation '${toolName}' is blocked by safety policy. ` +
      `Manual execution required.`
    );
  }
}
```

---

## 🎯 SUCCESS METRICS

### Admin Agent KPIs

1. **Response Time**: <5 seconds for health checks, <30 seconds for provisioning
2. **Operation Success Rate**: >99% for non-destructive operations
3. **Context Sync Frequency**: Every 15 minutes or on-demand
4. **Alert Response Time**: <2 minutes for critical alerts
5. **Automation Rate**: 80% of routine admin tasks automated

### Monitored Metrics

```javascript
{
  "adminMetrics": {
    "operationsPerformed": 150,
    "successRate": 0.99,
    "avgResponseTime": "3.2s",
    "organizationsManaged": 3,
    "cacheOperations": 45,
    "serviceRestarts": 2,
    "healthChecksRun": 200
  }
}
```

---

## 🚦 NEXT STEPS

### Phase 1: Foundation (Week 1)
- [ ] Set up project structure and dependencies
- [ ] Implement core agent loop with SDK
- [ ] Create orchestrator and org provisioning tools
- [ ] Test basic tool execution

### Phase 2: Tool Development (Week 2)
- [ ] Implement all 6 tool categories
- [ ] Add safety checks and confirmations
- [ ] Create API integration layer
- [ ] Build context synchronization

### Phase 3: CLI & UX (Week 3)
- [ ] Interactive CLI with inquirer
- [ ] Batch command execution
- [ ] Logging and monitoring
- [ ] Error handling and recovery

### Phase 4: Integration (Week 4)
- [ ] GitHub Actions workflows
- [ ] DEV/PROD context sharing
- [ ] Alert system integration
- [ ] Documentation and examples

### Phase 5: Advanced Features
- [ ] Scheduled maintenance tasks (cron)
- [ ] Automated health monitoring
- [ ] Predictive alerting
- [ ] Multi-instance coordination

---

## 📚 REFERENCES

- **Anthropic SDK**: https://github.com/anthropics/anthropic-sdk-typescript
- **Tool Use Guide**: https://docs.anthropic.com/claude/docs/tool-use
- **Servient Architecture**: CLAUDE_PROD_SHARED.md
- **DEV-PROD Collaboration**: CLAUDE_COLLABORATION_GIT_ACTIONS.md

---

## 🤝 COLLABORATION TOUCHPOINTS

### With Claude DEV
- Share feature deployment status
- Coordinate testing environment setup
- Synchronize service configuration changes
- Report test infrastructure issues

### With Claude PROD
- Coordinate production deployments
- Share health monitoring data
- Alert on system anomalies
- Manage production org provisioning

---

**Status**: 📋 Design Complete - Ready for Implementation
**Owner**: Claude DEV + User
**Estimated Timeline**: 4 weeks to production-ready
**Dependencies**: Servient platform v2.0+, Anthropic API access

---

*Generated by Claude Code DEV - 2025-10-21*
