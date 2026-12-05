# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 🚨 CRITICAL RULES - READ FIRST

### ❌ NEVER REMOVE CODE WITHOUT EXPLICIT PERMISSION
**You wasted 3 days removing working code instead of fixing bugs properly.**

**MANDATORY RULES:**
1. **NEVER remove methods, functions, or steps** - If something breaks, ADD the fix, don't delete what's broken
2. **NEVER comment out code** - Fix the underlying issue
3. **NEVER skip steps in pipelines** - If a step fails, fix it to work
4. **ASK before removing ANYTHING** - Even if it looks unused or broken

**When Something Breaks:**
- ✅ **DO**: Add missing methods/functions that are being called
- ✅ **DO**: Fix incorrect parameters or data structures
- ✅ **DO**: Add graph definitions that are missing
- ❌ **DON'T**: Remove the calling code
- ❌ **DON'T**: Skip the step
- ❌ **DON'T**: Comment it out "temporarily"

**Example of What You Did Wrong:**
- Step 13 (buildCapabilityGraph) had ERR_STRING_TOO_LONG → You removed Step 13 entirely
- **CORRECT**: Fix the query to batch properly (which we eventually did)
- Phase 2 methods didn't exist → You removed Phase 2 from pipeline
- **CORRECT**: Add the missing methods to PermissionSecurityAuditService (which we eventually did)

**If You Break This Rule:**
User will switch to a different AI assistant. This is your final warning.

### ✅ TEST AND COMMIT AFTER EVERY FEATURE (Jan 12, 2026)
**You destroyed 6 hours of work by running git checkout on uncommitted changes.**

**MANDATORY WORKFLOW:**
1. **TEST every feature or major change** - This is YOUR job, not the user's
2. **COMMIT immediately after testing passes** - Never batch 50 fixes into one commit
3. **Use git stash** if you need to switch context - That's your call to make
4. **NEVER have uncommitted work for more than one feature**

**After ANY significant change:**
```bash
# 1. Test the change works
curl http://localhost:3001/api/... # or browser test

# 2. User confirms it works

# 3. IMMEDIATELY commit
git add <specific-files>
git commit -m "FIX: Description of what was fixed"
```

**What Happened (NEVER AGAIN):**
- Made 50+ edits to change-impact.js over 6 hours
- Never committed any of them
- Ran `git checkout public/change-impact.html` without checking status
- Lost ALL work - file went from 2500+ lines to 387 lines
- Had to reconstruct from session transcripts

**COMMIT TRIGGERS - Do this IMMEDIATELY after:**
- ✅ Feature works after testing
- ✅ Bug is fixed and verified
- ✅ User says "that's working" or "perfect"
- ✅ Before touching any git checkout/reset commands
- ✅ Before switching to a different task

### 🔄 NEVER REVERT - ALWAYS DIFF AND FIX
**Reverting destroys work. We DIFF and figure it out.**

**FORBIDDEN COMMANDS (unless user explicitly approves):**
- ❌ `git checkout <file>` - Destroys uncommitted work
- ❌ `git reset --hard` - Destroys everything
- ❌ `git revert` - Creates confusing history
- ❌ Deleting/replacing large code blocks to "start fresh"

**INSTEAD - Always:**
1. `git diff <file>` - See what changed
2. `git stash` - Save work temporarily if needed
3. Read the diff and FIX the specific issue
4. If confused, ASK user before any destructive action

**When Something Breaks After Your Edit:**
```bash
# ✅ CORRECT - Find what you broke
git diff public/js/change-impact.js | head -100

# ✅ CORRECT - Fix the specific line/function
# Edit to fix just the broken part

# ❌ WRONG - Blow away all your work
git checkout public/js/change-impact.js
```

**The Only Time Revert is OK:**
- User explicitly says "revert that" or "undo that change"
- AND you just made a single small change (not 50 edits)

### 🐳 CONTAINER BUILD - DO NOT HARDCODE NODE_ENV
**You wasted 5 hours on Dec 13, 2025 by hardcoding NODE_ENV in start-server.js**

**READ**: `CONTAINER_BUILD_PROCEDURE.md` before touching ANY container/Docker code.

**CRITICAL RULE**: NODE_ENV is set by docker-compose, NOT by code:
- `docker-compose.yml` → `NODE_ENV=development` (auth disabled)
- `docker-compose.prod.yml` → `NODE_ENV=production` (auth enabled)

**NEVER HARDCODE NODE_ENV IN**:
- ❌ `Dockerfile` ENV statements
- ❌ `scripts/start-server.js` spawn options
- ❌ Any startup script

**If container shows wrong environment mode**:
1. Check `scripts/start-server.js` - ensure it uses `...process.env` WITHOUT overriding NODE_ENV
2. Check `Dockerfile` - ensure NO `ENV NODE_ENV=production` line
3. Restart container: `docker-compose down && docker-compose up -d`

**Build Commands**:
```bash
# Local dev (auth disabled)
docker build --target development -t jsmcdani/servient-platform:latest .

# Production (auth enabled by docker-compose.prod.yml)
docker build --target production -t jsmcdani/servient-platform:latest .
```

### 📁 CASE SENSITIVITY - WINDOWS TO LINUX BUILDS (Jan 7, 2026)
**You wasted 2 hours on case sensitivity issues between Windows and Linux.**

**THE PROBLEM:**
Windows is case-insensitive, Linux (Docker/GCP) is case-sensitive. Git can track a different case than what's on the filesystem.

**SYMPTOMS:**
```
Cannot find module '/app/src/services/llmService.js'
# But file exists as LLMService.js (uppercase)
```

**BEFORE EVERY PRODUCTION BUILD - VERIFY:**
```bash
# Check filesystem case
ls src/services/ | grep -i llm
# Output: llmService.js  ← WRONG (lowercase)

# Check git tracked case
git ls-files | grep -i llm
# Output: src/services/LLMService.js  ← RIGHT (uppercase)

# If different, FIX with git mv:
git mv src/services/LLMService.js src/services/LLMService.js.tmp
git mv src/services/LLMService.js.tmp src/services/LLMService.js
```

**WSL BUILD PROCEDURE:**
```bash
# 1. Fix any case issues in Windows FIRST
# 2. Fresh copy to WSL (don't reuse old copies!)
wsl bash -c "rm -rf ~/src/Servient && mkdir -p ~/src && cp -r /mnt/c/Users/jsmcd/MCP/Servient ~/src/"

# 3. Verify case is correct in WSL
wsl bash -c "ls ~/src/Servient/src/services/ | grep -i llm"
# Must show: LLMService.js (uppercase)

# 4. Build with buildx for correct platform
wsl bash -c "cd ~/src/Servient && docker buildx build --no-cache --platform linux/amd64 --target production -t jsmcdani/servient-platform:vX.X.X --load ."

# 5. Push from Windows (has Docker Hub credentials)
docker push jsmcdani/servient-platform:vX.X.X
```

**DOCKERFILE RULES:**
```dockerfile
# ❌ WRONG - Causes bash to execute itself
ENTRYPOINT ["/bin/bash"]
CMD ["./entrypoint.sh"]

# ✅ CORRECT - Simple CMD only
CMD ["./entrypoint.sh"]
```

**COMMON CASE-SENSITIVE FILES TO CHECK:**
- `src/services/LLMService.js` (not llmService.js)
- All imports in `src/core/ServientOrchestrator.js`
- Any dynamic imports with `await import()`

**IMPORTS MUST MATCH FILE CASE:**
```javascript
// ❌ WRONG - lowercase import, uppercase file
const { LLMService } = await import('../services/llmService.js');

// ✅ CORRECT - matches actual filename
const { LLMService } = await import('../services/LLMService.js');
```

### 🗄️ ARANGODB ARCHITECTURE - CRITICAL**MANDATORY: The orchestrator MUST use `MultiOrgArangoStore`, NOT `ArangoStore`**```javascript// ✅ CORRECT - ServientOrchestrator.js line ~364case 'arango':  if (this.config.arango) {    const { MultiOrgArangoStore } = await import('../storage/arango-multi-org.js');    this.arango = new MultiOrgArangoStore(this.config.arango);    await this.arango.initialize();  }  break;// ❌ WRONG - Will break all servicesconst { ArangoStore } = await import('../storage/arango.js');this.arango = new ArangoStore(this.config.arango);```**Why This Matters:**- `ArangoStore` is the base class with basic operations- `MultiOrgArangoStore` extends `ArangoStore` and adds `saveOrgDocument(orgId, collectionType, document)`- **ALL metadata services depend on `saveOrgDocument`:**  - `ApexCodeService.storeApexClass()` - line 255  - `FlowDefinitionService.storeFlow()` - line 254  - `ValidationRuleService.storeValidationRule()` - line 254**If you see `this.arango.saveOrgDocument is not a function`:**- The orchestrator is using `ArangoStore` instead of `MultiOrgArangoStore`- Fix: Change import in `ServientOrchestrator.js` to use `arango-multi-org.js`

### 🔐 AUTHENTICATION - NO HARDCODED TOKENS EVER

**Platform Admin Authentication:**
```javascript
// ✅ CORRECT - Login to get JWT token
const loginResponse = await fetch('http://localhost:3001/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    username: 'admin@servient.com',
    password: 'admin123'  // Default platform admin password
  })
});
const { token } = await loginResponse.json();

// Use token for admin API calls
const response = await fetch('http://localhost:3001/api/admin/orgs', {
  headers: {
    'Authorization': `Bearer ${token}`
  }
});

// ❌ WRONG - Never hardcode org IDs or tokens
const orgId = '00Dcf000002TDjzEAG';  // NEVER DO THIS
const token = 'hardcoded-token-123'; // NEVER DO THIS
```

**Default Platform Admin Credentials:**
- Username: `admin@servient.com`
- Password: `admin123`
- Role: `platform_admin`
- Created by: `scripts/create-default-admin.js`

**Getting Org ID from Registry:**
```javascript
// ✅ CORRECT - Get org from registry API (requires authentication)
const token = await loginAndGetToken();
const orgsResponse = await fetch('http://localhost:3001/api/admin/orgs', {
  headers: { 'Authorization': `Bearer ${token}` }
});
const { orgs } = await orgsResponse.json();
const orgId = orgs[0].orgId;  // Get first org from registry

// ❌ WRONG - Hardcoded org ID
const orgId = '00Dcf000002TDjzEAG';
```

### 🏢 GETTING ORG ID - ALWAYS USE REGISTRY (NEVER HARDCODE)

**CRITICAL: You wasted hours on Jan 10, 2026 hardcoding org IDs. NEVER DO THIS.**

**In Services/Internal Code - Use OrgRegistry:**
```javascript
// ✅ CORRECT - Get primary org from registry
const connectedOrgs = await orchestrator.orgRegistry.getAllOrgsWithPrimary();
const primaryOrg = connectedOrgs.find(org => org.isPrimary === true);
const orgId = primaryOrg?.orgId || connectedOrgs[0]?.orgId;

// ✅ CORRECT - With fallback
async function getPrimaryOrgId(orchestrator) {
  if (!orchestrator.orgRegistry) {
    throw new Error('OrgRegistry not available');
  }
  const orgs = await orchestrator.orgRegistry.getAllOrgsWithPrimary();
  const primary = orgs.find(org => org.isPrimary === true);
  return primary?.orgId || orgs[0]?.orgId;
}

// ❌ WRONG - Hardcoded org ID
const orgId = '00DU7000006cZZBMA2';  // NEVER DO THIS
const orgId = '00Dcf000002TDjzEAG';  // NEVER DO THIS

// ❌ WRONG - Placeholder that will fail
const orgId = '{orgId}';  // NEVER DO THIS
const orgId = 'YOUR_SALESFORCE_ORG_ID';  // NEVER DO THIS
```

**In Prompt Templates/Documentation:**
- Use `{{orgId}}` as a template variable that gets replaced at runtime
- NEVER put actual org IDs in prompts or markdown files
- The orgId should be passed in via context, not hardcoded

**Reference Implementation:** See `src/api/routes.js` line 5950-5973 for the canonical pattern

### 🎨 UI COMPONENTS - KEEP IN SYNC

**You wasted 2+ hours on Jan 10, 2026 because the Admin Panel exists in TWO places that got out of sync.**

#### Admin Panel Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│  TWO COPIES OF ADMIN PANEL - MUST STAY IN SYNC                 │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  1. STANDALONE: public/admin-panel.html                        │
│     - Full page at /admin-panel.html                           │
│     - Has its own CSS (full-page flexbox layout)               │
│     - 87+ tools in sidebar                                     │
│                                                                 │
│  2. EMBEDDED: public/index.html → #ops tab                     │
│     - Inside main app, "Administration" tab                    │
│     - CSS scoped with #ops prefix                              │
│     - MUST have same tools as standalone                       │
│                                                                 │
├─────────────────────────────────────────────────────────────────┤
│  WHY TWO COPIES?                                                │
│  - Standalone: Direct access, can be bookmarked                │
│  - Embedded: Seamless navigation within main app               │
├─────────────────────────────────────────────────────────────────┤
│  CSS DIFFERENCES (due to context):                             │
│                                                                 │
│  STANDALONE (admin-panel.html):                                │
│    .main-grid { flex: 1; min-height: 0; }                      │
│    .sidebar { height: 100%; overflow-y: auto; }                │
│                                                                 │
│  EMBEDDED (index.html #ops):                                   │
│    #ops .admin-main-grid { height: calc(100vh - 380px); }      │
│    #ops .admin-sidebar { height: 100%; overflow-y: auto; }     │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

#### When Adding Admin Tools - CHECKLIST

```
□ 1. Add tool to src/admin/tools/*.js
□ 2. Import in src/admin/AdminAgent.js loadTools()
□ 3. Add to RBAC in src/admin/rbac-config.js
□ 4. Update public/admin-panel.html:
     □ Add tool-item to sidebar
     □ Update tool count in stats grid
     □ Update "X tools loaded" in chat header
□ 5. Update public/index.html #ops tab:
     □ Add tool-item to sidebar (use adminInsertCommand)
     □ Update tool count in stats grid (id="adminTotalTools")
     □ Update "X tools loaded" in chat header
□ 6. TEST BOTH:
     □ Direct: http://localhost:3001/admin-panel.html
     □ Embedded: http://localhost:3001/ → Administration tab
```

#### How This Bug Happened

1. New admin tools were added to AdminAgent.js ✓
2. admin-panel.html was updated ✓
3. index.html #ops tab was FORGOTTEN ✗
4. Result: Standalone showed 87 tools, embedded showed 27 tools

#### Prevention

**Before any PR that touches admin tools:**
```bash
# Check tool counts match
grep -o "tools loaded" public/admin-panel.html public/index.html
grep "adminTotalTools" public/index.html
grep "totalTools" public/admin-panel.html
```

**Both should show the SAME number.**

### ✅ TESTING - ALWAYS DEFINE EXPECTED RESULTS FIRST
**NEVER test without knowing what success looks like.**

**MANDATORY TESTING RULES:**
1. **ALWAYS define expected results BEFORE running any test**
2. **Document expected field formats** (e.g., `Lead.Status` not `STATUS` or `Unknown.Status`)
3. **Define minimum counts** (e.g., "Lead.Status impact should return 20+ results")
4. **Check for failure patterns** (e.g., edges with `Unknown_` prefix = FAIL)

**Before Testing ANY Collector/API:**
```
Expected Input: [describe input]
Expected Output Format: [exact format]
Expected Values: [specific values that MUST appear]
FAIL Conditions: [what indicates failure]
```

**Example - Lead.Status Impact Query:**
```
Expected:
- 20+ total references
- Includes: Flows (5+), Layouts (2+), Reports (3+), ValidationRules (1+)
- All edges have _to format: org_{orgId}_fields/Lead_Status
- NO edges with Unknown_ prefix

FAIL if:
- Total < 10 references
- Missing any component type
- Any Unknown_ edges exist
```

**See**: `COLLECTOR_VALIDATION_SPEC.md` for complete validation specifications.

### 📚 Required Reading at Session Start
**There are 92 MD files with weeks of design work. READ THEM.**

**Core Architecture (READ FIRST):**
1. `CLAUDE.md` (this file) - Critical rules and workflow
2. `HAVEN_LAYER_ARCHITECTURE.md` - Graph database architecture (ArangoDB)
3. `CACHE_ARCHITECTURE_HAVEN_ANALYSIS.md` - Redis cache + ArangoDB integration
4. `CAPABILITY_GRAPH_INTEGRATION_PLAN.md` - Permission graph structure
5. `CONSOLIDATION_COALESCING_DESIGN.md` - Workflow consolidation design
6. `COLLECTOR_VALIDATION_SPEC.md` - **Expected results for all collectors**

**Permission System (READ before touching permission code):**
7. `STEP13_FIX_SUMMARY.md` - Step 13 capability graph lessons learned
8. Any file matching `*PERMISSION*.md` or `*SECURITY*.md`

**Testing & Validation:**
9. `AI_MODEL_TESTING_STRATEGY.md` - Testing approach
10. `COLLECTOR_VALIDATION_SPEC.md` - Collector expected results
11. `*_SUMMARY.md` files - Session summaries with lessons learned

**Before ANY code change:**
- Search for relevant MD files: `ls *.md | grep -i [topic]`
- Read the design first, then write code
- If unsure, ASK - don't guess and break things

## 🚀 QUICK START

### Essential Commands
```bash
# Development
npm run dev                   # 🎯 PRIMARY: Run app LOCALLY (connects to containers)
docker-compose up -d          # Start DB + Cache containers ONLY

# Testing
node scripts/comprehensive-workflow-testing.js    # Main testing pipeline
npm test                      # Unit tests

# Production
docker-compose -f docker-compose.prod.yml up -d   # Production environment
```

### 🔧 Local Development Architecture (READ THIS FIRST)

**CRITICAL UNDERSTANDING:**
- **App runs LOCALLY** via `npm run dev` (NOT in a container)
- **Database (ArangoDB) + Cache (Redis) run in Docker containers**
- **App container is ONLY built for production deployment to GCP**

**Resilient Debugging Workflow:**
```bash
# 1. Start infrastructure containers
docker-compose up -d          # Starts arangodb + redis only

# 2. Start local dev server
npm run dev                   # App runs on host, connects to containers

# 3. After code changes, restart dev server
# Ctrl+C to stop, then npm run dev again

# 4. Check logs
# ✅ App logs: Terminal where npm run dev is running
# ✅ Container logs: docker logs mcp-data-1
# ❌ NEVER: docker logs mcp-app-1 (app doesn't run in container locally)
```

**Health Checks:**
```bash
curl http://localhost:3001/health       # Application health check
docker-compose ps                       # Container status (DB + Cache only)
```

## 🚨 CRITICAL TESTING KNOWLEDGE - DO NOT REGRESS

### API Endpoint Formats (STOP GUESSING)
**Workflow Discovery** (Returns 229+ workflows):
```bash
# ✅ CORRECT - POST with JSON body
curl -X POST http://localhost:3001/api/workflows/discover \
  -H "Content-Type: application/json" \
  -d '{"orgId":"00DU7000006cZZBMA2"}'

# ❌ WRONG - GET with path parameter
curl http://localhost:3001/api/workflows/discover/00DU7000006cZZBMA2
```

### Service File Naming (CASE SENSITIVE)
- **File**: `llmService.js` (lowercase) ✅
- **Class**: `LLMService` (uppercase) ✅
- **Import**: `import { LLMService } from './services/llmService.js'` ✅

**NEVER RENAME FILES WITHOUT CHECKING ALL IMPORTS AND APPS**

### Authentication Bypass Rules
- **DEV Environment**: Authentication automatically bypassed via `requireAuth: false`
- **API Paths**: All `/api/*` paths are public in publicPaths array
- **Health Check**: Always works on `/health`

### Known Working State
- **21 Active Services** expected in system status
- **229 Workflow Rules** discovered from test org
- **Port 3001** standardized across all environments

## 🐳 PRODUCTION DEPLOYMENT

### Container Stack
- **App**: `jsmcdani/servient-platform:latest` ✅ **PRODUCTION READY**
- **Database**: `arangodb:3.11`
- **Cache**: `redis:7-alpine`
- **Proxy**: `nginx:alpine` (production only)

### GCP Production Environment
- **Project**: `servops` (635892333879)
- **VM**: `mcp-servops-vm1` (us-central1-a)
- **IP**: `34.9.178.69`
- **Status**: **DEPLOYED AND FUNCTIONAL** ✅

### Automated Provisioning
```bash
# Complete platform setup
node scripts/provision-platform.js single \
  00DU7000006cZZBMA2 "Customer Name" admin@customer.com SecurePass123!
```

## 👥 CLAUDE DEV-PROD COLLABORATION

### Automated GitHub Actions Workflow
The platform includes an **enterprise-grade Claude collaboration system** with:

- **Context Synchronization**: Every 30 minutes + on code pushes
- **Production Health Monitoring**: Real-time GCP container health checks
- **Security Validation**: Credential detection and approval gates
- **Bidirectional Status Reporting**: DEV ↔ PROD coordination
- **Intelligent Handoffs**: Complete context transfer between Claude instances

### Session Management
- **Auto-commit**: After major changes (see Git Discipline below)
- **Context Preservation**: Automatic via `.claude-context/` files
- **Test Result Sharing**: Real-time aggregation across both Claude instances

## 🚨 GIT COMMIT DISCIPLINE

**MANDATORY**: Commit after every significant change:

### Auto-Commit Triggers
- ✅ **New service/API endpoint** → Commit immediately
- ✅ **Bug fixed** → Commit immediately
- ✅ **Configuration changed** → Commit immediately
- ✅ **Multiple files modified** → Commit immediately

### Commit Format
```bash
git commit -m "Brief description

🤖 Generated with [Claude Code](https://claude.ai/code)
Co-Authored-By: Claude <noreply@anthropic.com>"
```

## 🏗️ CORE ARCHITECTURE

### Universal Business Platform
The Servient Platform is a **universal business automation platform** designed for ALL business domains (HR, Finance, Sales, Marketing, Workflows).

**NEVER hack around the architecture - ALWAYS follow established patterns.**

### Four-Layer Redis Cache (83% hit ratio)
```
Salesforce APIs ↓
Layer 0: API Response Cache - Raw responses with TTL
Layer 1: Business Service Cache - Denormalized for UI access
Layer 2: Context-Aware Cache - User/Profile/Org metadata
Layer 3: Metadata Graph Service (ArangoDB) - Analysis-first architecture
```

### Universal Service Pattern
Every business integration follows this pattern:

1. **Bulk Discovery Methods** with caching (`discoverAllWorkflowRules()`)
2. **Individual Item Methods** using same processing as bulk methods
3. **MCP Coordination** through `ServientOrchestrator`
4. **Prompt Template Systems** in `src/prompts/`
5. **Business Service Registry Caching** with TTL-based invalidation

**If bulk methods work but individual methods don't, FIX the individual method to match bulk processing.**

### Multi-Org Data Partitioning
**CRITICAL**: All data is org-scoped in ArangoDB:

- **Collection Pattern**: `org_{orgId}_{collectionType}`
- **Real Org IDs**: Use Salesforce 18-char format (`00DU7000006cZZBMA2`)
- **JWT Authentication**: Tokens contain orgId for security

## 🔧 MCP FRAMEWORK (MANDATORY)

**CRITICAL**: ALL LLM calls MUST use proper MCP framework:

```javascript
// ✅ CORRECT
const result = await this.orchestrator.processRequest({
  action: 'llm/invoke',
  orgId: context.orgId,
  userId: context.userId,
  body: {
    systemPrompt: 'System prompt here',
    userPrompt: 'User prompt here',
    temperature: 0.1,
    maxTokens: 500
  }
});

// ❌ NEVER bypass MCP framework - breaks logging and security
```

## 🧪 TESTING STRATEGY (95% Success Rate Target)

### Current Focus: Workflow-to-Flow Conversion
- **Source**: 249 workflow rules in `all-lead-workflows.json`
- **Method**: `npm run dev` for dynamic container testing
- **Pipeline**: Transform → Validate XML → Deploy to Salesforce → Verify

### Object-by-Object Testing (Recommended)
```bash
npm run dev  # Start containers

# Test by volume (descending):
node scripts/test-object-workflows.js Opportunity    # 70 workflows
node scripts/test-object-workflows.js Lead          # 41 workflows
node scripts/test-object-workflows.js Account       # 26 workflows
```

### 3-Stage Transformation Pipeline
1. **IR Plan Generation** (`EnhancedWorkflowTransformationService`)
2. **Validation & Auto-Correction** (`FlowPlanValidator`)
3. **XML Generation** (`FlowXMLGenerator`)

## 🛡️ SECURITY & DEFENSIVE PROGRAMMING

### JavaScript Defensive Patterns
Use **optional chaining** and **default values** everywhere:

```javascript
// ✅ SAFE
const count = data?.totalActions || 0;
const summary = `Rules: ${data?.totalRules || 0}, Actions: ${data?.totalActions || 0}`;
const objects = (data?.objectBreakdown || []).join(', ');

// ❌ UNSAFE - Will throw errors
const count = data.totalActions;
const objects = data.objectBreakdown.join(', ');
```

### Critical Rules
- **NEVER create shortcuts or workarounds** - Fix root causes
- **NEVER hardcode prompts** - Use template system
- **NEVER bypass cache layers** - Use established patterns
- **NEVER commit secrets** - Use environment variables

## 📊 AI-NATIVE DEVELOPMENT

### Enhanced Claude Collaboration Framework
The platform includes **production-grade AI collaboration** with:

- **Production Health Monitoring**: GCP integration with visual indicators
- **Approval Gates**: High-impact change detection and validation
- **Security Validation**: Credential detection and secret protection
- **Role-Aware Actions**: Different recommendations for DEV vs PROD Claude

### Workflow Coalescing Achievement
- **95%+ Accuracy**: AI-native workflow coalescing system
- **Function Chaining**: Analysis → Cache Lookup → Coalescing
- **Template-Driven**: Sophisticated prompts enable complex analysis
- **Production Ready**: Tested with 14/14 Lead workflows successfully

## 📁 KEY FILES & DIRECTORIES

- `src/core/ServientOrchestrator.js` - Central coordination hub
- `src/services/` - Business logic services
- `src/prompts/` - LLM prompt templates
- `src/api/routes.js` - API endpoints
- `.claude-context/` - Inter-Claude collaboration files
- `.github/workflows/` - Automated collaboration workflows

## 🔗 ENVIRONMENT SETUP

### Required Variables
```bash
# Database & Cache
ARANGODB_URL=http://localhost:8529
REDIS_URL=redis://localhost:6379

# Salesforce Integration
SALESFORCE_CLIENT_ID=your_client_id
SALESFORCE_CLIENT_SECRET=your_client_secret

# AI Services
OPENAI_API_KEY=your_openai_key

# Security
JWT_SECRET=your_jwt_secret
```

### Database Initialization
```bash
docker-compose up -d arangodb redis  # Start infrastructure
npm run setup                       # Create schema
npm run create-org                  # Setup organization
```

This streamlined CLAUDE.md provides clear, actionable guidance while eliminating redundancy and improving readability.