# PROD Deployment Instructions - v2.4.0

## 🎯 What This Deployment Does

**Version**: v2.4.0
**Purpose**: Fix environment-based authentication for DEV/PROD
**Critical Change**: Enables zero-trust security in PROD while allowing fast development in DEV

---

## 🚀 Changes in v2.4.0

### 1. Environment-Based Authentication
**File**: `config/environments.js`

**What Changed**:
- **DEV Environment** (localhost): `requireAuth: false` - No login needed for development
- **PROD Environment** (agentservient.com): `requireAuth: true` - Full authentication required
- **Cookie Settings**: `sameSite: 'none'` in PROD to fix iframe cookie issues

**Why This Matters**:
- Fixes login loops in production
- Fixes iframes loading index.html inside tabs (critical bug from last deployment)
- Same codebase auto-detects environment via nginx `X-Forwarded-Host` header

### 2. Node.js Upgrade
**File**: `Dockerfile`

**What Changed**:
- Upgraded from Node 18 to Node 20 (required by newer dependencies)
- Fixed Docker entrypoint to use bash instead of sh
- Fixed line endings in entrypoint.sh (Windows CRLF → Unix LF)

### 3. Case-Sensitivity Fix
**File**: `src/index.js`

**What Changed**:
- Fixed import path for LLMService to match actual filename
- Changed from `'./services/llmService.js'` (lowercase) to `'./services/LLMService.js'` (uppercase)

**Why This Matters**:
- Windows filesystem is case-insensitive (works either way)
- Linux containers are case-sensitive (must match exactly)
- Fixes `ERR_MODULE_NOT_FOUND` error on container startup

---

## 📋 Pre-Deployment Checklist

### ✅ What DEV Already Tested
- [x] Docker image builds successfully
- [x] Node 20 compatibility verified
- [x] Package dependencies resolved (package-lock.json regenerated)

### ⚠️ What PROD Must Verify
- [ ] Nginx reverse proxy configuration (should be unchanged)
- [ ] SSL certificates are valid
- [ ] Organization records in ArangoDB match expected structure
- [ ] Default admin user exists in database
- [ ] Environment variables are set correctly

---

## 🔧 Nginx Configuration (VERIFY - NO CHANGES EXPECTED)

**Location**: `/opt/mcp/nginx/nginx.conf` on GCP VM

**Expected Configuration**:
```nginx
server {
    listen 80;
    listen 443 ssl;
    server_name *.agentservient.com agentservient.com;

    # SSL certificates
    ssl_certificate /etc/nginx/ssl/cert.pem;
    ssl_certificate_key /etc/nginx/ssl/key.pem;

    # Forward requests to Node.js app
    location / {
        proxy_pass http://servient-app:3001;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;  # ← CRITICAL for environment detection
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Health check
    location /health {
        proxy_pass http://servient-app:3001/health;
    }
}
```

**Verification Command**:
```bash
# On GCP VM
cat /opt/mcp/nginx/nginx.conf | grep -A 10 "proxy_set_header"

# Should show X-Forwarded-Host header being set
```

---

## 🗄️ Database Verification

### Organization Structure
**CRITICAL**: Verify organization records have correct structure.

**Expected Organization Schema**:
```javascript
{
  _key: "cscsw-full",              // ArangoDB key (used for user.orgId lookups)
  subdomain: "cscsw-full",          // Subdomain for routing
  org_name: "CSCSW Full",           // Display name
  orgId: "00Dcf000002TDjzEAG",     // Salesforce org ID (if connected)
  status: "active",
  features: ["ai-analysis", "workflows"],
  branding: {
    logo: "https://...",
    primaryColor: "#667eea"
  }
}
```

**Verification Query**:
```bash
# SSH to GCP VM
gcloud compute ssh ubuntu@mcp-servops-vm1 --zone us-central1-a

# Connect to ArangoDB
docker exec -it arangodb arangosh --server.password servient123

# Run query
db.organizations.toArray()
```

**Expected Output**:
- At least one organization with `subdomain: 'cscsw-full'` or similar
- Organization has `status: 'active'`
- Has `_key` field (used for user lookups)

### User Structure
**Expected User Schema**:
```javascript
{
  _key: "user123",
  username: "admin@servient.com",
  email: "admin@servient.com",
  passwordHash: "$2b$10$...",      // bcrypt hash
  orgId: "cscsw-full",              // Must match organization._key
  role: "admin",
  status: "active"
}
```

**Verification Query**:
```bash
# In arangosh
db.users.toArray()
```

**Expected Output**:
- At least one user with `username: 'admin@servient.com'`
- User's `orgId` matches an organization's `_key`
- User has `status: 'active'`

---

## 🚢 Deployment Steps

### Step 1: Backup Current State
```bash
# SSH to GCP VM
gcloud compute ssh ubuntu@mcp-servops-vm1 --zone us-central1-a

# Create backup directory
cd /opt/mcp
mkdir -p backups/v2.3.1-$(date +%Y%m%d)

# Backup docker-compose config
cp docker-compose.yml backups/v2.3.1-$(date +%Y%m%d)/

# Export current environment
docker exec servient-app env > backups/v2.3.1-$(date +%Y%m%d)/env.txt

# Note current container ID
docker ps | grep servient-app | tee backups/v2.3.1-$(date +%Y%m%d)/containers.txt
```

### Step 2: Pull New Image
```bash
# Pull the new container from Docker Hub
docker pull jsmcdani/servient-platform:v2.4.0

# Verify the image
docker images | grep servient-platform

# Expected output:
# jsmcdani/servient-platform   v2.4.0   [image-id]   [timestamp]   717MB
```

### Step 3: Update docker-compose.yml
```bash
# Edit docker-compose file
cd /opt/mcp
nano docker-compose.yml

# Change the image version:
# FROM: image: jsmcdani/servient-platform:v2.3.1
# TO:   image: jsmcdani/servient-platform:v2.4.0

# Save and exit (Ctrl+X, Y, Enter)

# Verify the change
grep "image:" docker-compose.yml
```

### Step 4: Stop Current Container (Graceful Shutdown)
```bash
# Graceful shutdown (waits for connections to close)
docker-compose down

# Verify containers stopped
docker ps -a | grep servient

# Check logs for clean shutdown
docker logs servient-app | tail -20
```

### Step 5: Start New Container
```bash
# Start new version
docker-compose up -d

# Wait for startup
sleep 15

# Check container status
docker-compose ps

# Expected output:
# servient-app    healthy
# arangodb        healthy
# redis           healthy
# nginx           healthy
```

### Step 6: Monitor Startup Logs
```bash
# Watch logs in real-time
docker logs -f servient-app

# Look for:
# ✅ "Server running on port 3001"
# ✅ "ArangoDB connected"
# ✅ "Redis connected"
# ❌ Any ERROR or WARN messages
```

---

## 🧪 Post-Deployment Verification

### Test 1: Health Check
```bash
# From GCP VM
curl -I http://localhost:3001/health

# Expected: HTTP/1.1 200 OK
```

### Test 2: Environment Detection
```bash
# From GCP VM - Should require auth (PROD environment)
curl -I http://localhost:3001/api/workflows/discover

# Expected: HTTP/1.1 302 Found (redirect to login)
# OR: HTTP/1.1 401 Unauthorized
```

### Test 3: Login Page
```bash
# From external machine
curl -I https://cscsw-full.agentservient.com/login

# Expected: HTTP/1.1 200 OK
# Should return login page HTML
```

### Test 4: Iframe Test (CRITICAL - This is what broke last time)
**Manual Test** - Open browser:
1. Navigate to `https://cscsw-full.agentservient.com`
2. Should redirect to `/login`
3. Login with valid credentials
4. Navigate to different tabs in left nav
5. **Click "Workflow Rules" under CONVERTERS**
6. **✅ SUCCESS**: Workflow content loads in the panel
7. **❌ FAILURE**: Entire index.html loads inside the tab (iframe cookie broken)

If Step 7 happens (failure), check:
- Nginx is forwarding `X-Forwarded-Host` header
- Node.js app is receiving the header
- Cookies have `SameSite=None; Secure` attributes in PROD

### Test 5: API Endpoint Test
```bash
# From browser console (after login)
fetch('/api/workflows/discover', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ orgId: '00Dcf000002TDjzEAG' })
}).then(r => r.json()).then(console.log);

# Expected: Returns workflow data (not 401 error)
```

---

## 🔙 Rollback Plan

If deployment fails:

### Emergency Rollback
```bash
# Stop broken container
docker-compose down

# Edit docker-compose.yml to use previous version
nano docker-compose.yml
# Change: image: jsmcdani/servient-platform:v2.4.0
# To:     image: jsmcdani/servient-platform:v2.3.1

# Start previous version
docker-compose up -d

# Verify rollback successful
docker ps | grep servient-app
curl http://localhost:3001/health

# Notify customers
echo "Rolled back to v2.3.1 due to deployment issues"
```

---

## 📊 Monitoring After Deployment

### Watch for These Issues:

**1. Authentication Loops**
```bash
# Monitor logs for repeated login attempts
docker logs -f servient-app | grep "login"

# If seeing many rapid login attempts → auth broken
```

**2. Iframe Issues**
```bash
# Monitor logs for cookie errors
docker logs -f servient-app | grep -i "cookie"

# If seeing "Cookie blocked" or "SameSite" errors → iframe broken
```

**3. Database Connection**
```bash
# Monitor ArangoDB connections
docker logs -f servient-app | grep -i "arango"

# If seeing connection errors → check database health
```

**4. Redis Connection**
```bash
# Monitor Redis connections
docker logs -f servient-app | grep -i "redis"

# If seeing connection errors → check Redis health
```

---

## ✅ Success Criteria

Deployment is successful when:

- [ ] Health check returns 200 OK
- [ ] Login page loads at `https://cscsw-full.agentservient.com/login`
- [ ] Users can login successfully
- [ ] Iframes load content correctly (NOT index.html inside tabs)
- [ ] API endpoints return data (not 401 errors)
- [ ] No ERROR messages in logs
- [ ] All 4 containers healthy (nginx, servient-app, arangodb, redis)

---

## 🆘 Troubleshooting

### Issue: "Organization Not Found"
**Symptoms**: Login page shows "Organization Not Found" error

**Fix**:
```bash
# Check organization exists in database
docker exec -it arangodb arangosh --server.password servient123
db.organizations.firstExample({ subdomain: 'cscsw-full' })

# If null → organization missing, needs to be created
# If exists → check subdomain matches URL
```

### Issue: "Invalid credentials"
**Symptoms**: Login fails with correct password

**Fix**:
```bash
# Check user exists and orgId matches
docker exec -it arangodb arangosh --server.password servient123
db.users.firstExample({ username: 'admin@servient.com' })

# Verify user.orgId matches organization._key
```

### Issue: Iframes show index.html
**Symptoms**: Clicking tabs shows entire index.html inside panel

**Fix**:
```bash
# Verify nginx headers
docker logs nginx | grep "X-Forwarded-Host"

# Verify Node.js receives headers
docker logs servient-app | grep "environment detected"

# Should show: "PROD environment detected from agentservient.com"
```

### Issue: Container won't start
**Symptoms**: Container exits immediately

**Fix**:
```bash
# Check logs for startup error
docker logs servient-app

# Common issues:
# - Database not ready → wait 30s and retry
# - Missing environment variables → check .env file
# - Permission errors → check file ownership
```

---

## 📞 Communication

### After Successful Deployment
Post in team channel:
```
✅ v2.4.0 deployed to PROD successfully
- Environment-based auth working
- Iframes loading correctly
- All health checks passing
- Monitoring for 30 minutes
```

### If Rollback Needed
Post immediately:
```
⚠️ v2.4.0 deployment rolled back
- Issue: [describe the problem]
- Rolled back to v2.3.1
- All systems operational on previous version
- Investigating root cause
```

---

## 📚 Reference

**Docker Hub**: `jsmcdani/servient-platform:v2.4.0`
**Build Time**: [timestamp from docker images]
**Size**: ~717MB
**Node Version**: 20-alpine
**Base Image**: node:20-alpine

**Critical Files Changed**:
- `config/environments.js` - Environment detection and auth settings
- `Dockerfile` - Node 20 upgrade and entrypoint fixes
- `package-lock.json` - Dependency updates for Node 20

**NO nginx Changes Required** - Existing nginx configuration is correct.

---

*Created by DEV Claude Code - 2025-11-23*
*For PROD Claude Code deployment execution*
