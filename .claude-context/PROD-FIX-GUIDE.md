# PROD Environment Fix Guide

## Date: 2025-09-29

## Problems in PROD

1. **NODE_ENV is wrong**: Set to `staging` instead of `production`
2. **Container may be outdated**: Not running latest code with multi-org fixes
3. **Login failing**: May be running old code with bind parameter bug

## CRITICAL FIXES REQUIRED

### 1. Fix NODE_ENV in PROD .env

**Current (WRONG)**:
```bash
NODE_ENV=staging
```

**Should be**:
```bash
NODE_ENV=production
```

**Why**: While `staging` shouldn't break login, it's not a standard Node.js environment. Use `production` for containers.

---

### 2. Verify REDIS_URL is Correct for Container

**For PROD (inside Docker container)**:
```bash
REDIS_URL=redis://redis:6379
REDIS_PASSWORD=servient123
```

**NOT** (this is for DEV host machine):
```bash
REDIS_URL=redis://127.0.0.1:6379  # ❌ WRONG IN CONTAINER
```

**Why**: Inside Docker Compose network, services connect by service name (`redis`), not IP addresses.

---

### 3. Verify ArangoDB URL is Correct for Container

**For PROD (inside Docker container)**:
```bash
ARANGO_URL=http://arangodb:8529
ARANGO_USERNAME=root
ARANGO_PASSWORD=servient123
ARANGO_DATABASE=servient
```

**NOT** (this is for DEV host machine):
```bash
ARANGO_URL=http://localhost:8529  # ❌ WRONG IN CONTAINER
```

---

### 4. Pull Latest Container Image

PROD needs to pull the latest container with all fixes:

```bash
# Stop current container
docker-compose down

# Pull latest image (includes multi-org fixes and login fixes)
docker pull jsmcdani/servient-platform:latest

# Or use specific version with all fixes
docker pull jsmcdani/servient-platform:v2025.09.29-172159

# Start with latest image
docker-compose up -d

# Watch logs to confirm startup
docker-compose logs -f servient-app
```

---

### 5. Verify Container Starts Successfully

**Expected logs**:
```
ArangoDB initialized successfully
Redis connected successfully
MultiOrgSalesforceService initialized with X active connections
All 21 services initialized
Server started on port 3001
```

**If it hangs at "ArangoDB initialized"**:
- Redis URL is wrong (using localhost instead of redis)
- Check with: `docker-compose logs redis`

---

### 6. Test Login from PROD

**After container starts**, test login:

```bash
# From inside container
docker exec servient-app node check-user.js

# Should show: ✅ User found: admin@servient.local

# Test password
docker exec servient-app node test-password.js

# Should show: ✅ Password matches!
```

**Then test web login**:
```
URL: http://YOUR_IP:3001/login
Username: admin@servient.local
Password: admin123
```

---

## COMPLETE PROD .env REFERENCE

Here's what PROD's `.env` file should look like (container environment):

```bash
# ===========================================
# APPLICATION SETTINGS
# ===========================================
NODE_ENV=production                    # ✅ FIXED - was "staging"
PORT=3001
LOG_LEVEL=info                         # Use "info" in prod, not "debug"

# ===========================================
# DATABASE & CACHE (CONTAINER NETWORK)
# ===========================================
ARANGO_URL=http://arangodb:8529       # ✅ Service name, not localhost
ARANGO_USERNAME=root
ARANGO_PASSWORD=servient123
ARANGO_DATABASE=servient

REDIS_URL=redis://redis:6379          # ✅ Service name, not 127.0.0.1
REDIS_PASSWORD=servient123
REDIS_DB=0

# ===========================================
# SECURITY & AUTHENTICATION
# ===========================================
JWT_SECRET=your_production_jwt_secret_here_change_this
API_SECRET=your_production_api_secret_here_change_this
SESSION_SECRET=your_production_session_secret_here_change_this

# Multi-Org Credential Encryption
CREDENTIAL_ENCRYPTION_KEY=your_32_char_encryption_key_change_this

# ===========================================
# SALESFORCE CONFIGURATION
# ===========================================
SALESFORCE_LOGIN_URL=https://test.salesforce.com

# Fallback credentials (for backward compatibility)
SALESFORCE_SERVER_USERNAME=jeffm@cscsw.com.full
SALESFORCE_SERVER_PASSWORD=your_password_with_token_here

# Connected App
SALESFORCE_CLIENT_ID=your_client_id_here
SALESFORCE_CLIENT_SECRET=your_client_secret_here

REQUIRE_SALESFORCE_AUTH=false

# ===========================================
# AI/LLM PROVIDERS
# ===========================================
ANTHROPIC_API_KEY=your_anthropic_key_here
OPENAI_API_KEY=your_openai_key_here
DEFAULT_LLM_PROVIDER=CLAUDE
DEFAULT_MODEL_CLAUDE=claude-sonnet-4-20250514

# ===========================================
# MULESOFT ANYPOINT PLATFORM
# ===========================================
MULESOFT_USERNAME=your_username
MULESOFT_PASSWORD=your_password
MULESOFT_CLIENT_ID=your_client_id
MULESOFT_CLIENT_SECRET=your_client_secret
MULESOFT_PLATFORM_URL=https://anypoint.mulesoft.com
```

---

## DEV vs PROD Environment Differences

| Setting | DEV (Host Machine) | PROD (Container) |
|---------|-------------------|------------------|
| NODE_ENV | `development` | `production` |
| REDIS_URL | `redis://127.0.0.1:6379` | `redis://redis:6379` |
| ARANGO_URL | `http://localhost:8529` | `http://arangodb:8529` |
| LOG_LEVEL | `debug` | `info` or `warn` |

---

## Troubleshooting

### Issue: Container hangs at startup

**Check Redis connection**:
```bash
docker exec servient-app node test-redis-connection.js
```

**Check ArangoDB connection**:
```bash
docker exec -it arangodb arangosh --server.password servient123
```

### Issue: Login returns "Invalid credentials"

**Verify user exists**:
```bash
docker exec servient-app node check-user.js
```

**Check container is running latest code**:
```bash
docker exec servient-app cat package.json | grep version
docker inspect servient-app | grep Image
```

### Issue: Multi-org Salesforce not working

**Test multi-org service**:
```bash
docker exec servient-app node test-multi-org-salesforce.js
```

**Check encrypted credentials in database**:
```bash
docker exec servient-app node check-org-registry.js
```

---

## After Fixes Are Applied

1. ✅ Container starts without hanging
2. ✅ All 21 services initialize
3. ✅ Multi-org Salesforce connects successfully
4. ✅ Web login works at `/login`
5. ✅ Users can access workflow dashboard

---

## Container Version Reference

**Latest working version**: `jsmcdani/servient-platform:v2025.09.29-172159`

**Includes**:
- Multi-org Salesforce credential system
- Login timeout protection (30 seconds)
- Redis localhost fix documentation
- All 21 services operational

**Container tag to use**:
```yaml
# docker-compose.yml
services:
  servient-app:
    image: jsmcdani/servient-platform:latest  # Always pulls latest
    # OR
    image: jsmcdani/servient-platform:v2025.09.29-172159  # Specific version
```

---

## Summary for PROD

**Quick fix checklist**:
1. ✅ Change `NODE_ENV=staging` → `NODE_ENV=production` in `.env`
2. ✅ Verify `REDIS_URL=redis://redis:6379` (not 127.0.0.1)
3. ✅ Verify `ARANGO_URL=http://arangodb:8529` (not localhost)
4. ✅ Pull latest container: `docker pull jsmcdani/servient-platform:latest`
5. ✅ Restart: `docker-compose down && docker-compose up -d`
6. ✅ Test login works

**After these fixes**, PROD should be fully operational with:
- ✅ Multi-org Salesforce system working
- ✅ Web login functional
- ✅ All services healthy
- ✅ Container running latest code