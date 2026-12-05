# Staging Handoff Document - December 2025

**Last Container Push**: ~Nov 23, 2025
**Changes Since**: 14,000+ lines added, major architecture updates
**Target**: Build new app container v2.5.0 for staging/production

---

## Quick Start for AI Assistant

### Essential Docs to Read (in order)
1. `CLAUDE.md` - Critical rules, ArangoDB architecture, auth patterns
2. `GRAPH_DB_SCHEMA.md` - Complete ArangoDB schema with all collections
3. `AI_METADATA_ANALYTICS_ARCHITECTURE.md` - Recipe/intent system
4. `SERVIENT_ARCHITECTURE_COMPLETE.md` - Overall system architecture
5. `AI_CENTRIC_GRAPH_ARCHITECTURE.md` - Graph-first design philosophy

### Key Architecture Changes Since Nov 23

#### 1. Metadata Analytics Module (Major New Feature)
- **Intent-based recipe system** - Natural language commands mapped to JSON recipes
- **Scoped Apps** - Flow Optimizer as first scoped app with its own intents/recipes
- **StepRunner** - 3600+ lines of step handlers for graph queries, analysis, LLM calls
- **Files**:
  - `src/services/metadata-analytics/runtime/StepRunner.js` (main)
  - `src/services/metadata-analytics/config/steps.json` (step registry)
  - `src/services/metadata-analytics/config/apps/flow-optimizer/` (scoped app)

#### 2. Flow Optimizer App
- **New UI**: `public/flow-optimizer.html` - Record-triggered flow analysis
- **Commands**: `/summary`, `/coalesce`, `/paths`, `/simulate`, `/health-scan`, `/compare`, `/dependency-map`
- **Tab Integration**: Now a top-level tab in main app (`public/index.html`)
- **Recipes**: `src/services/metadata-analytics/config/apps/flow-optimizer/recipes/`

#### 3. Pass 3 Metadata Ingestion
- **Added**: Apex Triggers, Flows, User Infrastructure to graph
- **Files**:
  - `src/services/MetadataIngestionService.js` (refactored)
  - `src/services/FlowDefinitionService.js` (enhanced)
  - `src/services/ApexCodeService.js` (code quality metrics)

#### 4. Graph Database Schema Updates
- **New Collections**: See `GRAPH_DB_SCHEMA.md`
- **Edge Collections**: Field references, dependencies, impacts
- **Computed Fields**: Code quality scores, complexity metrics

---

## ArangoDB Schema Export

### Core Collections (per org)
```
org_{orgId}_metadata        - All Salesforce metadata documents
org_{orgId}_flows           - Flow definitions with parsed elements
org_{orgId}_apex_classes    - Apex classes with quality metrics
org_{orgId}_apex_triggers   - Apex triggers
org_{orgId}_validation_rules
org_{orgId}_fields          - Field metadata
org_{orgId}_profiles        - Profiles
org_{orgId}_permission_sets - Permission sets
org_{orgId}_users           - User records
org_{orgId}_capabilities    - Permission capabilities
```

### Edge Collections (per org)
```
org_{orgId}_field_references    - What references what field
org_{orgId}_object_dependencies - Object-level dependencies
org_{orgId}_flow_dependencies   - Flow-to-flow, flow-to-apex
org_{orgId}_permission_grants   - Who has access to what
```

### Global Collections
```
organizations    - Org registry (encrypted credentials)
users            - Platform users (multi-org support)
sessions         - Active sessions
ir_plans         - Intent IR execution plans
metadata_snapshots - Point-in-time snapshots
```

### Graphs
```
org_{orgId}_metadata_graph - Named graph for traversals
  - vertex: org_{orgId}_fields, org_{orgId}_flows, etc.
  - edges: org_{orgId}_field_references, etc.
```

---

## Database Initialization

### 1. Start Infrastructure
```bash
docker-compose up -d arangodb redis
```

### 2. Initialize Schema
```bash
# Creates all collections and indexes
node scripts/setup-v3-collections.mjs
```

### 3. Create Default Admin
```bash
node scripts/create-default-admin.js
# Creates: admin@servient.com / admin123
```

### 4. Register Org (OAuth)
```bash
node scripts/register-oauth-org.js
# Or via API after login
```

---

## Ingestion Pipeline

### Nightly Pipeline (4 passes)
1. **Pass 1**: Discovery - Find all metadata types in org
2. **Pass 2**: Bulk fetch - Download metadata XML/JSON
3. **Pass 3**: Transform & Store - Parse, enrich, store in ArangoDB
4. **Pass 4**: Graph Build - Create edges, relationships

### Manual Trigger
```bash
# Full ingestion
node trigger-metadata-ingestion.mjs

# Specific passes
node run-pass4-only.mjs
```

### Key Ingestion Files
- `src/services/MetadataIngestionService.js` - Main orchestrator
- `src/services/FlowDefinitionService.js` - Flow parsing
- `src/services/ApexCodeService.js` - Apex parsing + quality
- `src/services/PermissionIngestionService.js` - Permissions

---

## User & Auth System

### Platform Users (Multi-Org)
```javascript
// User document structure
{
  _key: "user_uuid",
  email: "user@example.com",
  passwordHash: "bcrypt_hash",
  role: "platform_admin" | "org_admin" | "analyst" | "viewer",
  orgAccess: ["orgId1", "orgId2"],  // Multi-org support
  createdAt: "ISO_DATE",
  lastLogin: "ISO_DATE"
}
```

### Session Management
```javascript
// Session in ArangoDB
{
  _key: "session_uuid",
  userId: "user_id",
  orgId: "current_org",
  token: "jwt_token",
  expiresAt: "ISO_DATE"
}
```

### Auth Flow
1. POST `/api/auth/login` - Returns JWT
2. JWT contains: userId, orgId, role
3. All API calls require `Authorization: Bearer {token}`
4. Dev mode: `requireAuth: false` bypasses auth

---

## Config Files

### Environment Variables
```bash
# Required
ARANGODB_URL=http://localhost:8529
ARANGODB_DATABASE=servient
ARANGODB_USERNAME=root
ARANGODB_PASSWORD=password

REDIS_URL=redis://localhost:6379

JWT_SECRET=your-secret-key
ENCRYPTION_KEY=32-byte-hex-key

# Salesforce (per org, stored encrypted in DB)
# Set via OAuth flow, not env vars

# AI
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
```

### Key Config Files
- `src/config/intents.json` - Global intent patterns
- `src/services/metadata-analytics/config/steps.json` - Step registry
- `src/services/metadata-analytics/config/apps/*/intents.json` - App intents
- `docker-compose.yml` - Local dev infrastructure

---

## Container Build

### Dockerfile Requirements
```dockerfile
FROM node:20-alpine

WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production

COPY src/ ./src/
COPY public/ ./public/
COPY scripts/ ./scripts/

EXPOSE 3001
CMD ["node", "src/index.js"]
```

### Build & Push
```bash
# Build
docker build -t jsmcdani/servient:v2.5.0 .

# Test locally
docker run -p 3001:3001 --env-file .env jsmcdani/servient:v2.5.0

# Push to Docker Hub
docker push jsmcdani/servient:v2.5.0
docker tag jsmcdani/servient:v2.5.0 jsmcdani/servient:latest
docker push jsmcdani/servient:latest
```

---

## API Endpoints (New/Changed)

### Metadata Analytics
```
POST /api/analytics/intent     - Process natural language intent
POST /api/analytics/recipe/:id - Execute specific recipe
GET  /api/analytics/apps       - List available scoped apps
```

### Flow Optimizer
```
POST /api/analytics/recipe/flow-summary
POST /api/analytics/recipe/flow-paths
POST /api/analytics/recipe/flow-compare
POST /api/analytics/recipe/health-scan
POST /api/analytics/recipe/dependency-map
```

### Existing (unchanged)
```
POST /api/auth/login
GET  /api/admin/orgs
POST /api/workflows/discover
GET  /health
```

---

## Testing After Deploy

### Health Check
```bash
curl http://localhost:3001/health
```

### Test Analytics
```bash
curl -X POST http://localhost:3001/api/analytics/recipe/flow-summary \
  -H "Content-Type: application/json" \
  -d '{"orgId":"YOUR_ORG_ID","appId":"flow-optimizer"}'
```

### Test Flow Optimizer Tab
1. Open http://localhost:3001
2. Click "Flow Optimizer" tab
3. Run `/summary` command

---

## Known Issues / TODOs

1. **Graph section type** - Falls back to JSON in flow-optimizer (visual graph needs Cytoscape integration)
2. **Auth in iframes** - Flow Optimizer iframe may need auth token passing
3. **Recipe caching** - TTL-based, may need cache invalidation on schema changes

---

## File Changes Summary (since Nov 23)

### Major New Files
- `src/services/metadata-analytics/runtime/StepRunner.js` (+3600 lines)
- `src/services/metadata-analytics/config/steps.json` (+400 lines)
- `src/services/metadata-analytics/config/apps/flow-optimizer/*` (new scoped app)
- `public/flow-optimizer.html` (new UI)

### Major Modified Files
- `src/services/MetadataIngestionService.js` (refactored)
- `src/services/FlowDefinitionService.js` (+300 lines)
- `src/core/NaturalLanguageController.js` (+200 lines)
- `public/index.html` (Flow Optimizer tab)

### Architecture Docs to Reference
- `GRAPH_DB_SCHEMA.md` - **READ THIS** for schema
- `AI_METADATA_ANALYTICS_ARCHITECTURE.md` - Recipe system
- `FLOW_PATH_ANALYZER_DESIGN.md` - Flow analysis algorithms
- `SERVIENT_ARCHITECTURE_COMPLETE.md` - System overview

---

*Generated: December 13, 2025*
*For: Staging Environment Setup*
