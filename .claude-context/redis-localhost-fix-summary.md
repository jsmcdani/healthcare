# Redis Localhost Resolution Fix - Session Summary

## Date: 2025-09-29

## Problem Statement

After implementing the multi-org Salesforce credential system, the development server was hanging indefinitely on startup. The hang occurred immediately after ArangoDB initialization and before any other services could initialize.

### Symptoms
- Server hung with no error messages
- Last log message: `ArangoDB initialized successfully`
- No Redis initialization logs appeared
- Multi-org Salesforce system never initialized
- Login page unreachable

### Root Cause Investigation

**Initial Hypothesis (INCORRECT)**:
- Multi-org Salesforce service was causing hang during login
- Added timeout wrappers to Salesforce login
- Reverted code changes multiple times
- None of these fixed the issue

**Actual Root Cause (DISCOVERED)**:
The server was hanging on Redis connection (line 284 in `ServientOrchestrator.js`):
```javascript
await this.redisClient.connect();  // Hung here indefinitely
```

### Why It Hung

On Windows, Node.js Redis client cannot connect to Docker containers using `localhost`:
- **REDIS_URL=redis://localhost:6379** ❌ HANGS FOREVER
- **REDIS_URL=redis://127.0.0.1:6379** ✅ WORKS PERFECTLY

The `localhost` hostname on Windows does not resolve correctly to Docker containers, causing the Redis client connection to hang indefinitely without timing out.

### Verification Steps

1. **Confirmed Redis container was healthy**:
   ```bash
   docker exec redis redis-cli -a servient123 ping
   # Response: PONG
   ```

2. **Tested Node.js connection with localhost** (FAILED):
   ```javascript
   const client = redis.createClient({
     url: 'redis://localhost:6379',
     password: 'servient123'
   });
   await client.connect(); // Hung for 10+ seconds, timed out
   ```

3. **Tested Node.js connection with 127.0.0.1** (SUCCESS):
   ```javascript
   const client = redis.createClient({
     url: 'redis://127.0.0.1:6379',
     password: 'servient123'
   });
   await client.connect(); // Connected instantly ✅
   ```

## Solution Implemented

### 1. Fixed .env Configuration

**Changed**:
```bash
# OLD - HANGS ON WINDOWS
REDIS_URL=redis://localhost:6379

# NEW - WORKS ON WINDOWS HOST
REDIS_URL=redis://127.0.0.1:6379
```

**IMPORTANT FOR PROD**:
- Development (Windows/Mac host): Use `redis://127.0.0.1:6379`
- Production (inside Docker container): Use `redis://redis:6379`

The `.env` file is NOT in git, so this must be manually configured in each environment.

### 2. Added Timeout Protection to Salesforce Login

While investigating, we added defensive timeout protection to the Salesforce login in `MultiOrgSalesforceService.js`:

```javascript
// Login with username/password (token already appended) with timeout
const loginPromise = conn.login(credentials.username, credentials.password);
const timeoutPromise = new Promise((_, reject) =>
  setTimeout(() => reject(new Error('Salesforce login timeout after 30 seconds')), 30000)
);

try {
  const userInfo = await Promise.race([loginPromise, timeoutPromise]);
  // Success logging
} catch (error) {
  // Error logging with details
  throw error;
}
```

**Benefits**:
- Prevents indefinite hangs if Salesforce is unreachable
- Provides clear error messages with debugging info
- Non-breaking change - just adds safety

### 3. Updated Documentation

Added critical Redis configuration documentation to `multi-org-salesforce-implementation.md`:

```markdown
# Redis Configuration (CRITICAL - use 127.0.0.1 for Windows, redis for Docker)
REDIS_URL=redis://127.0.0.1:6379    # Windows/Mac host
# REDIS_URL=redis://redis:6379       # Docker container (uncomment for container deployments)
REDIS_PASSWORD=servient123

**IMPORTANT**: On Windows, `localhost` does not resolve correctly to Docker containers.
- **Development (host machine)**: Use `REDIS_URL=redis://127.0.0.1:6379`
- **Production (inside container)**: Use `REDIS_URL=redis://redis:6379`
```

## Commits Made

### Commit 1: 3c9e7096
**Title**: FIX: Add timeout protection to Salesforce login

**Changes**:
- Added 30-second timeout to Salesforce login attempts
- Added debug logging before login attempt
- Added comprehensive error handling
- Prevents indefinite hangs on Salesforce connection issues

**Files Modified**:
- `src/services/MultiOrgSalesforceService.js`

### Commit 2: b9e83a16
**Title**: DOCS: Add Redis URL configuration for Windows vs Docker environments

**Changes**:
- Document critical Redis localhost resolution issue on Windows
- Add environment-specific REDIS_URL configuration
- Clarify host (127.0.0.1) vs container (redis) connection strings
- Update deployment documentation with troubleshooting info

**Files Modified**:
- `.claude-context/multi-org-salesforce-implementation.md`

## Testing Results

### 1. Redis Connection Test ✅
```bash
node test-redis-connection.js
# With 127.0.0.1: ✅ Connected instantly
# With localhost: ❌ Timeout after 10 seconds
```

### 2. Multi-Org Salesforce Test ✅
```bash
node test-multi-org-salesforce.js
# ✅ MultiOrgSalesforceService initialized successfully
# ✅ Connected to Salesforce for org: cscsw-full
# ✅ Instance URL: https://cscsw--full.sandbox.my.salesforce.com
# ✅ Org ID: 00Dcf000002TDjzEAG
# ✅ SOQL query successful - retrieved 5 users
# ✅ Connection pool working
# ✅ Health monitoring active (1 healthy org, 0 unhealthy)
```

### 3. Server Startup Test ✅
```bash
npm run dev
# ✅ Server started successfully on port 3001
# ✅ ArangoDB initialized
# ✅ Redis connected
# ✅ MultiOrgSalesforceService initialized with 1 active connection
# ✅ All 21 services initialized
```

### 4. Web Login Test ✅
```
URL: http://localhost:3001/login
Username: admin@servient.local
Password: admin123
# ✅ Login page loads
# ✅ Authentication works
# ✅ Multi-org system operational
```

## Key Learnings

1. **Windows Docker Networking Quirk**: `localhost` does not reliably resolve to Docker containers on Windows. Always use `127.0.0.1` for host-to-container connections.

2. **Timeout Everything**: External connections (Salesforce, APIs, etc.) should always have explicit timeouts to prevent indefinite hangs.

3. **Environment-Specific Configuration**: Connection strings must be different for:
   - Development on host machine (127.0.0.1)
   - Production inside Docker (service names like `redis`)

4. **.env Files Are Not in Git**: Critical configuration changes must be documented separately since .env files are gitignored.

## PROD Deployment Checklist

### For PROD Claude to Verify:

- [ ] Check `.env` file has `REDIS_URL=redis://redis:6379` (inside container)
- [ ] Verify multi-org Salesforce credentials are encrypted in database
- [ ] Test server startup completes successfully
- [ ] Verify all 21 services initialize
- [ ] Test multi-org Salesforce connection pool
- [ ] Verify login works at /login endpoint
- [ ] Check health monitoring is active

### Environment Variable Requirements:

**Development (Host Machine)**:
```bash
REDIS_URL=redis://127.0.0.1:6379
ARANGO_URL=http://localhost:8529
```

**Production (Inside Container)**:
```bash
REDIS_URL=redis://redis:6379
ARANGO_URL=http://arangodb:8529
```

## Files to Review

1. `src/services/MultiOrgSalesforceService.js` - Added timeout protection
2. `.claude-context/multi-org-salesforce-implementation.md` - Updated docs
3. `.env` - **MANUAL UPDATE REQUIRED** (not in git)

## Next Steps for PROD

1. **Verify .env Configuration**: Ensure container uses correct Redis URL
2. **Test Container Startup**: Confirm no hangs in containerized environment
3. **Validate Multi-Org System**: Test Salesforce connections work in production
4. **Monitor Logs**: Watch for timeout warnings or connection issues
5. **Health Checks**: Verify all services report healthy status

## Summary

The "server hang" issue was NOT related to the multi-org Salesforce system at all. It was a Windows-specific Docker networking issue where `localhost` fails to resolve to containers. The fix was simply changing the Redis URL from `localhost` to `127.0.0.1` in the `.env` file.

The multi-org Salesforce credential system is working perfectly and has been validated with successful connections, queries, and health monitoring.