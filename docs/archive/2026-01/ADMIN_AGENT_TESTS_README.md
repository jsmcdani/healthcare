# Admin Agent Test Suite

This directory contains comprehensive tests to verify the Claude Admin Agent is working correctly.

## 🎯 What Gets Tested

The admin agent provides **27 tools across 7 categories**:

### 1. Organization Management (5 tools)
- `list_organizations` - List all organizations
- `get_organization` - Get organization details
- `create_organization` - Create new organization
- `update_organization` - Update organization settings
- `delete_organization` - Delete organization

### 2. Salesforce Integration (4 tools)
- `add_salesforce_connection` - Add Salesforce credentials
- `test_salesforce_connection` - Validate connection
- `discover_salesforce_metadata` - Trigger metadata discovery
- `remove_salesforce_connection` - Remove connection

### 3. Service Configuration (3 tools)
- `configure_org_services` - Auto-configure services
- `get_service_status` - Check service health
- `complete_org_setup` - End-to-end setup

### 4. Feature Flags (5 tools)
- `list_feature_flags` - View all feature flags
- `enable_feature` - Enable feature globally or per-org
- `disable_feature` - Disable feature
- `rollout_feature` - Configure gradual rollout
- `check_feature_status` - Check if enabled for org

### 5. Prompt Management (4 tools)
- `list_prompts` - List all prompt templates
- `get_prompt` - Get specific prompt with history
- `update_prompt` - Create new prompt version
- `activate_prompt` - Activate draft prompt

### 6. LLM Configuration (3 tools)
- `get_llm_config` - Get current LLM settings
- `update_llm_config` - Update provider/model/parameters
- `test_llm_connection` - Test LLM connectivity

### 7. Cache Management (3 tools)
- `get_cache_policies` - Get cache TTLs and stats
- `update_cache_policy` - Update cache TTL or eviction
- `clear_cache` - Clear cache entries

## 📋 Test Scripts

### 1. Quick Health Check (Run This First!)

```bash
node test-admin-health.js
```

**What it checks:**
- ✓ Server is running
- ✓ Admin agent endpoints exist
- ✓ Admin agent is initialized
- ✓ Storage layers are working
- ✓ Natural language interface works
- ✓ API key is configured

**Expected Output:**
```
✅ ALL SYSTEMS OPERATIONAL

You can now:
  • Open http://localhost:3001/index.html
  • Click the "Administration" tab
  • Start chatting with the admin agent
```

### 2. Comprehensive Natural Language Test

```bash
node test-admin-agent-complete.js
```

**What it tests:**
- Sends natural language commands to admin agent
- Tests all 27 tools via conversational interface
- Verifies tool execution and responses
- Tests multi-turn conversations

**Example commands tested:**
- "List all organizations"
- "Get LLM configuration"
- "Test Salesforce connection"
- "Show me cache statistics"
- "What can you help me with?"

**Expected Output:**
```
Total Tests: 25+
Passed: 20+
Failed: 0
Pass Rate: 80%+
```

### 3. Direct API Test

```bash
node test-admin-tools-direct.js
```

**What it tests:**
- Direct HTTP API calls to admin endpoints
- Feature flags storage
- Audit log storage
- Conversation management
- Tool execution
- Safety features (confirmation requirements)

**Expected Output:**
```
Total Tests: 15+
Passed: 15
Failed: 0
Pass Rate: 100%
```

## 🚀 Quick Start

### Prerequisites

1. **Start the server:**
   ```bash
   npm run dev
   ```

2. **Verify environment variables:**
   ```bash
   # Required in .env
   ANTHROPIC_API_KEY=sk-ant-...
   ARANGODB_URL=http://localhost:8529
   REDIS_URL=redis://localhost:6379
   ```

3. **Database running:**
   ```bash
   docker-compose up -d
   ```

### Run All Tests

```bash
# 1. Health check (fast)
node test-admin-health.js

# 2. If health check passes, run comprehensive tests
node test-admin-agent-complete.js
node test-admin-tools-direct.js
```

## 🔍 Troubleshooting

### "Admin Agent not initialized"

**Possible causes:**
- ArangoDB not running
- Redis not running
- Missing ANTHROPIC_API_KEY

**Fix:**
```bash
# Check containers
docker-compose ps

# Restart containers
docker-compose restart

# Check .env file
cat .env | grep ANTHROPIC_API_KEY
```

### "Connection error" or "ECONNREFUSED"

**Fix:**
```bash
# Make sure server is running
npm run dev

# Check port 3001 is available
netstat -an | findstr 3001
```

### "Feature flag storage not initialized"

**Fix:**
```bash
# Check ArangoDB is accessible
curl http://localhost:8529/_api/version

# Check database exists
# Open http://localhost:8529 and log in
```

## 🎨 UI Testing

After tests pass, you can test the UI:

1. **Open:** http://localhost:3001/index.html
2. **Click:** "Administration" tab (4th tab)
3. **Try commands:**
   - "List all organizations"
   - "Show me cache statistics"
   - "Get LLM configuration"
   - "What can you help me with?"

## 📊 Expected Results

### All Tests Should Show:

✅ **Admin Agent Status**
- Initialized: true
- Status: ready
- Active Conversations: 0+
- Feature Flags: initialized
- Audit Log: initialized

✅ **API Endpoints**
- `/api/admin/agent/status` → 200 OK
- `/api/admin/agent/command` → 200 OK
- `/api/admin/feature-flags` → 200 OK
- `/api/admin/audit/recent` → 200 OK

✅ **Natural Language Processing**
- Understands commands
- Executes appropriate tools
- Returns formatted responses
- Maintains conversation context

## 🐛 Known Issues

1. **Tool detection in responses:**
   - Admin agent may use cached knowledge instead of calling tools
   - This is expected behavior for efficiency
   - Tools are called when necessary

2. **First test may be slower:**
   - Cold start for Anthropic API
   - Subsequent tests are faster

3. **Safety confirmations:**
   - Destructive operations require `confirm: true`
   - This is intentional and a feature, not a bug

## 📝 Test Output Examples

### Successful Test:
```
✓ PASS: List all organizations
  Response: I found 3 organizations in the system. Here are the details:...
  Tools: list_organizations
```

### Failed Test:
```
✗ FAIL: Delete organization
  Error: Confirmation required for destructive operations
```

## 🔧 Backend Verification

The tests verify these components exist and work:

1. **AdminAgent Class** (`src/admin/AdminAgent.js`)
   - ✓ Initialized in orchestrator
   - ✓ Loads 27 tools
   - ✓ Processes natural language commands
   - ✓ Manages conversations

2. **API Routes** (`src/api/routes/admin-agent.js`)
   - ✓ POST `/api/admin/agent/command`
   - ✓ POST `/api/admin/agent/continue`
   - ✓ GET `/api/admin/agent/status`
   - ✓ GET `/api/admin/agent/conversation/:id`

3. **Storage Layers**
   - ✓ FeatureFlagStorage (ArangoDB + Redis)
   - ✓ AuditLogger (ArangoDB + Files)

4. **Tool Modules**
   - ✓ `src/admin/tools/feature-flag-tools.js`
   - ✓ `src/admin/tools/org-management-tools.js`
   - ✓ `src/admin/tools/salesforce-connection-tools.js`
   - ✓ `src/admin/tools/service-configuration-tools.js`
   - ✓ `src/admin/tools/prompt-management-tools.js`
   - ✓ `src/admin/tools/llm-configuration-tools.js`
   - ✓ `src/admin/tools/cache-policy-tools.js`

## 🎯 Success Criteria

Tests are considered successful if:

- ✅ Health check shows "ALL SYSTEMS OPERATIONAL"
- ✅ Pass rate >= 80% on comprehensive tests
- ✅ No fatal errors or connection issues
- ✅ Admin agent can process basic commands
- ✅ Tools are executed when appropriate

---

**Ready to prove it works?** Run:
```bash
node test-admin-health.js
```
