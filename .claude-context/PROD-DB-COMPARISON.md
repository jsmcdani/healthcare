# PROD Database Structure Comparison

## What DEV's Database Looks Like (CORRECT)

### Organization Structure in DEV
```json
{
  "_key": "cscsw-full",
  "orgId": "cscsw-full",           // ✅ THIS FIELD IS CRITICAL
  "subdomain": "cscsw-full",
  "name": "CSCSW Development",
  "salesforce": {
    "active": true,
    "authType": "username_password",
    "instanceUrl": "https://test.salesforce.com",
    "addedAt": "2025-09-29T13:07:41.174Z",
    "credentials": {
      "username": {
        "encrypted": "...",
        "iv": "...",
        "authTag": "..."
      },
      "password": {
        "encrypted": "...",
        "iv": "...",
        "authTag": "..."
      }
    }
  }
}
```

**Key fields the code expects:**
- `orgId` - Used by login code and all API endpoints
- `subdomain` - Used by subdomain validator
- `_key` - ArangoDB document key

---

## What PROD's Database Might Look Like (MISSING FIELDS)

### Old Structure (BEFORE Migration)
```json
{
  "_key": "cscsw-full",
  "subdomain": "cscsw-full",
  "name": "CSCSW Development",
  "org_name": "CSCSW Development",
  // ❌ MISSING: orgId field
  // ❌ MISSING: salesforce field
  "features": ["basic"],
  "branding": {
    "primaryColor": "#667eea",
    "logo": null
  }
}
```

**This causes the error:**
```javascript
// In login code (line 363):
orgId: org.orgId  // ❌ org.orgId is undefined!

// Results in:
// Cannot read properties of undefined (reading 'orgId')
```

---

## How PROD Can Check Their Database

### Method 1: Use the check script
```bash
docker exec servient-app node check-org-registry.js
```

**Expected output (if correct):**
```
✅ Found exactly 1 cscsw-full organization
- _key: cscsw-full
- orgId: cscsw-full          ← Should exist
- subdomain: cscsw-full
- Salesforce Configuration:
  - active: true
```

**Problem output (if missing orgId):**
```
✅ Found exactly 1 cscsw-full organization
- _key: cscsw-full
- orgId: undefined           ← PROBLEM!
- subdomain: cscsw-full
```

### Method 2: Direct database query
```bash
docker exec -it arangodb arangosh --server.password servient123
```

Then in arangosh:
```js
db._useDatabase('servient');
db.organizations.document('cscsw-full');
```

### Method 3: Check via API
```bash
curl http://localhost:3001/api/admin/orgs/cscsw-full
```

---

## The Root Cause

The login code does this:
```javascript
// src/api/routes/dynamic-login.js:363
let users = await store.find('users', {
  username: loginField,
  orgId: org.orgId,    // ← If org.orgId is undefined...
  status: 'active'
});
```

If `org.orgId` is undefined, the ArangoDB query becomes:
```javascript
{
  username: "admin@servient.local",
  orgId: undefined,    // ← ArangoDB rejects this
  status: "active"
}
```

ArangoDB error:
```
"no value specified for declared bind parameter 'orgId'"
```

---

## How to Fix PROD's Database

### Option 1: Run the Migration Script
```bash
docker exec servient-app node scripts/migrate-org-credentials.js
```

This will add the `orgId` field to all organizations.

### Option 2: Manually Update the Organization
```bash
docker exec -it arangodb arangosh --server.password servient123
```

```js
db._useDatabase('servient');

// Update cscsw-full to add orgId field
db.organizations.update('cscsw-full', {
  orgId: 'cscsw-full'
});

// Verify it worked
db.organizations.document('cscsw-full');
```

### Option 3: Use the API (if working)
```bash
curl -X PATCH http://localhost:3001/api/admin/orgs/cscsw-full \
  -H "Content-Type: application/json" \
  -d '{"orgId": "cscsw-full"}'
```

---

## What PROD Should See After Fix

Run this to verify:
```bash
docker exec servient-app node check-org-registry.js
```

Should show:
```
7. OrgId: cscsw-full            ← Should not be undefined
   Subdomain: cscsw-full
   Name: CSCSW Development
   Salesforce:
     - Active: true or false (doesn't matter for login)
```

---

## Testing After Fix

### Test 1: Check org structure
```bash
docker exec servient-app node -e "
const store = require('./src/storage/arango.js');
// Check org has orgId field
"
```

### Test 2: Test login
```bash
curl -X POST http://cscsw-full.agentservient.com/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username": "admin@servient.local", "password": "admin123"}'
```

Should return:
```json
{
  "success": true,
  "token": "...",
  "user": { ... }
}
```

### Test 3: Test workflow API
```bash
curl http://cscsw-full.agentservient.com/api/workflows/fast?includeInactive=false
```

Should NOT return 500 error.

---

## Summary for PROD

**The problem:** Your organizations collection is missing the `orgId` field that the login code expects.

**Quick check:**
```bash
docker exec servient-app node check-org-registry.js | grep "OrgId: cscsw-full"
```

**If it shows `OrgId: undefined` or blank**, run:
```bash
docker exec servient-app node scripts/migrate-org-credentials.js
```

**Then restart:**
```bash
docker-compose restart servient-app
```

**Then test login again** at https://cscsw-full.agentservient.com/login