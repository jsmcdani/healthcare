# 🚀 STAGING/PROD Deployment Checklist

## ⚠️ CRITICAL: PROD Architecture with Nginx Reverse Proxy

### PROD Request Flow
```
Internet → Nginx (Port 80/443) → Node.js App (Port 3001)
         ↓
  Adds headers:
  - X-Forwarded-Host: subdomain.agentservient.com
  - X-Real-IP: client IP
  - X-Forwarded-For: client IP chain
```

**Nginx Configuration** (on GCP VM at `/opt/mcp/nginx/nginx.conf`):
```nginx
server {
    listen 80;
    listen 443 ssl;
    server_name *.agentservient.com agentservient.com;

    # SSL configuration (HTTPS)
    ssl_certificate /etc/nginx/ssl/cert.pem;
    ssl_certificate_key /etc/nginx/ssl/key.pem;

    # Forward all requests to Node.js app
    location / {
        proxy_pass http://servient-app:3001;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # NOTE: Cookie attributes (SameSite, Secure) are set by Node.js app
        # No cookie modification needed in nginx
    }

    # Health check
    location /health {
        proxy_pass http://servient-app:3001/health;
    }
}
```

**How Environment Detection Works in PROD**:
1. User visits `https://cscsw.agentservient.com`
2. Nginx receives request, adds `X-Forwarded-Host: cscsw.agentservient.com` header
3. Node.js app reads header in `config/environments.js`:
   ```javascript
   getHost: (req) => req.get('X-Forwarded-Host') || req.get('Host')
   ```
4. Detects PROD environment: `hostPattern: /agentservient\.com$/`
5. Extracts subdomain: `'cscsw'` from `cscsw.agentservient.com`
6. Loads org from database where `subdomain = 'cscsw'`
7. Applies PROD security: `requireAuth: true`, `sameSite: 'none'`, `secure: true`

**Why This Matters for Your Fix**:
- ✅ Nginx is **already configured** on PROD VM
- ✅ Headers are **already being forwarded**
- ✅ Your environment detection code **already handles this**
- ✅ **NO nginx changes needed** for this deployment

---

## Pre-Deployment Testing (LOCAL)

### 1. Test DEV Environment (localhost)
```bash
# Start infrastructure
docker-compose up -d

# Start app locally
npm run dev

# ✅ Verify these work WITHOUT login:
curl http://localhost:3001/health
# Open browser to http://localhost:3001
# Click "Workflow Rules" - should load content (not login page)
# Navigate to all tabs - no login required
```

### 2. Test All HTML Pages (localhost)
```bash
# ✅ All these should work without authentication:
http://localhost:3001/index.html
http://localhost:3001/change-impact.html
http://localhost:3001/technical-debt-dashboard.html
http://localhost:3001/ir-plan-viewer.html
http://localhost:3001/workflow-dashboard.html
http://localhost:3001/permission-analysis-ui.html
```

### 3. Test Container Locally (optional)
```bash
# Build container
docker build -t jsmcdani/servient-platform:test .

# Run with docker-compose (container environment)
docker-compose -f docker-compose.prod.yml up -d

# Test with auth required (container uses requireAuth: true)
curl -I http://localhost:3001/api/workflows/discover
# Should return 401 or redirect to /login

# Cleanup
docker-compose -f docker-compose.prod.yml down
```

---

## Deployment to STAGING

### 4. Commit Changes
```bash
# Review what changed
git status
git diff

# Commit with descriptive message
git add .
git commit -m "FIX: Environment-based authentication for DEV/PROD

- DEV (localhost): Skip authentication (requireAuth: false)
- PROD (agentservient.com): Full auth with iframe-compatible cookies
- Fixed cookie sameSite setting: 'none' for PROD, 'lax' for DEV
- Fixed ir-plan-viewer.js to skip auth in DEV environment

Fixes:
- Login loops in production
- iframes loading index.html inside tabs
- ir-plan-viewer showing authentication errors

🤖 Generated with [Claude Code](https://claude.ai/code)
Co-Authored-By: Claude <noreply@anthropic.com>"
```

### 5. Build Production Container
```bash
# Build with version tag
docker build -t jsmcdani/servient-platform:v2.4.0 .
docker tag jsmcdani/servient-platform:v2.4.0 jsmcdani/servient-platform:latest

# Test the built container locally first
docker run -d -p 3002:3001 \
  -e NODE_ENV=production \
  --name test-prod \
  jsmcdani/servient-platform:v2.4.0

# Verify it starts
sleep 5
docker logs test-prod | grep "Server running"

# Cleanup
docker stop test-prod
docker rm test-prod
```

### 6. Push to Docker Hub
```bash
# Login if needed
docker login

# Push both tags
docker push jsmcdani/servient-platform:v2.4.0
docker push jsmcdani/servient-platform:latest
```

### 7. Deploy to GCP STAGING
```bash
# SSH to GCP VM
gcloud config set project servops
gcloud compute ssh ubuntu@mcp-servops-vm1 --zone us-central1-a

# On GCP VM:
cd /opt/mcp

# Pull new container
sudo docker pull jsmcdani/servient-platform:latest

# Stop current container (graceful shutdown)
sudo docker-compose down

# Start new container
sudo docker-compose up -d

# Wait for startup
sleep 10

# Verify health
curl -I http://localhost:3001/health
sudo docker logs mcp-app-1 | tail -20
```

### 8. Post-Deployment Verification (STAGING)

**Test Authentication (should be REQUIRED on agentservient.com):**
```bash
# From local machine, test STAGING
# Should redirect to /login or return 401
curl -I https://staging.agentservient.com/api/workflows/discover

# Test login page loads
curl -I https://staging.agentservient.com/login
# Should return 200 OK
```

**Test Login Flow:**
```bash
# Open browser to https://staging.agentservient.com
# Should redirect to /login
# Login with test credentials
# Should redirect to /index.html
# Cookie should be set (check DevTools → Application → Cookies)
```

**Test Iframes (CRITICAL - this is what broke before):**
```bash
# 1. Login to https://staging.agentservient.com
# 2. Navigate to each tab in left nav:
#    - Dashboard
#    - Business Services
#    - Metadata Analytics
#    - Administration
#    - Development
#
# 3. Click "Workflow Rules" under CONVERTERS
#    ✅ Should load workflow content (NOT index.html)
#    ❌ If index.html loads inside tab → iframe cookies broken
#
# 4. Verify other iframe pages:
#    - Permission Sets (permission-analysis-ui.html)
#    - Technical Debt (technical-debt-dashboard.html)
#    - IR Plan Viewer (ir-plan-viewer.html)
```

**Test API Endpoints:**
```bash
# Login and get cookie, then test:
# (Browser DevTools → Console)

fetch('/api/workflows/discover', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ orgId: '00Dcf000002TDjzEAG' })
}).then(r => r.json()).then(console.log);

# Should return workflow data (not 401)
```

---

## Rollback Plan (if deployment breaks)

### 9. Emergency Rollback
```bash
# On GCP VM:
cd /opt/mcp

# Stop broken container
sudo docker-compose down

# Pull previous known-good version
sudo docker pull jsmcdani/servient-platform:v2.3.0

# Update docker-compose.yml to use v2.3.0
sudo nano docker-compose.yml
# Change image: jsmcdani/servient-platform:latest
# To:     image: jsmcdani/servient-platform:v2.3.0

# Start old version
sudo docker-compose up -d

# Notify customers
echo "Rolled back to v2.3.0 due to issues with v2.4.0"
```

---

## Post-Deployment

### 10. Update Documentation
```bash
# Update CLAUDE.md with new version
# Update deployment status in session context

git add CLAUDE.md
git commit -m "UPDATE: Deployment status - v2.4.0 to STAGING"
```

### 11. Monitor for Issues
```bash
# On GCP VM, monitor logs for 30 minutes
sudo docker logs -f mcp-app-1

# Watch for:
# ❌ Authentication errors
# ❌ Cookie errors
# ❌ Iframe loading issues
# ❌ 500 errors
# ✅ Successful /api/* requests
# ✅ Successful iframe loads
```

---

## 🚨 LESSONS LEARNED

### NEVER AGAIN:
1. ❌ Push to remote without local testing
2. ❌ Deploy to STAGING without testing container build
3. ❌ Make changes to index.html without testing all tabs
4. ❌ Delete login.html or any auth files
5. ❌ Change environment configs without understanding impact

### ALWAYS:
1. ✅ Test locally first (npm run dev)
2. ✅ Test container build locally (docker run)
3. ✅ Test all HTML pages before deployment
4. ✅ Have rollback plan ready
5. ✅ Monitor logs after deployment
6. ✅ Test iframes explicitly (they break easily)

---

## Environment Detection Reference

**How it works:**
- Same codebase
- Auto-detection based on hostname in HTTP request
- No manual configuration needed

**Environments:**
```javascript
// DEV: localhost|127.0.0.1|0.0.0.0
{
  requireAuth: false,           // ← No login required
  secure: false,                // ← HTTP works
  sameSite: 'lax',             // ← Standard cookies
  cookieDomain: null           // ← localhost cookies
}

// PROD: agentservient.com
{
  requireAuth: true,            // ← Login required
  secure: true,                 // ← HTTPS required
  sameSite: 'none',            // ← Iframe-compatible cookies
  cookieDomain: '.agentservient.com'  // ← Shared across subdomains
}

// CONTAINER: 172.|192.168.|docker.internal
{
  requireAuth: true,            // ← Auth for testing
  secure: false,                // ← HTTP in container network
  sameSite: 'lax',             // ← Standard cookies
  allowDirectIP: true          // ← Testing only
}
```

---

*Created: 2025-11-23*
*Last Updated: 2025-11-23*
*Version: 1.0*
