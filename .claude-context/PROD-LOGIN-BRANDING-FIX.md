# PROD: Fix Login Page Branding

## Issue
Login page shows generic branding instead of CSCSW FULL logo and name.

## Solution

Update the organization record in ArangoDB to add proper branding.

### Step 1: Connect to ArangoDB

```bash
# SSH to PROD server, then:
docker exec -it arangodb arangosh --server.password servient123
```

### Step 2: Update Organization Branding

In arangosh:

```javascript
db._useDatabase('servient');

db.organizations.update('cscsw-full', {
  name: 'CSCSW FULL',
  org_name: 'CSCSW FULL',
  branding: {
    logo: 'https://www.cscsw.com/wp-content/uploads/2019/10/CSC-new-logo.png',
    primaryColor: '#667eea',
    companyWebsite: 'https://www.cscsw.com'
  }
});
```

### Step 3: Verify Update

```javascript
db.organizations.document('cscsw-full');
```

Should show:
```javascript
{
  "_key": "cscsw-full",
  "orgId": "cscsw-full",
  "subdomain": "cscsw-full",
  "name": "CSCSW FULL",
  "org_name": "CSCSW FULL",
  "branding": {
    "logo": "https://www.cscsw.com/wp-content/uploads/2019/10/CSC-new-logo.png",
    "primaryColor": "#667eea",
    "companyWebsite": "https://www.cscsw.com"
  }
}
```

### Step 4: Clear Cache (if needed)

The dynamic login page reads from the database on each request, but if you have Redis caching org context:

```bash
docker exec -it redis redis-cli -a servient123
KEYS org:cscsw-full:*
DEL org:cscsw-full:context
```

### Step 5: Test

Visit: `https://cscsw-full.agentservient.com/login`

Should now show:
- ✅ CSCSW logo from cscsw.com
- ✅ "CSCSW FULL" as company name
- ✅ Branded color scheme (#667eea)

---

## Alternative: Update via Node Script

If you prefer a script instead of arangosh:

```bash
docker exec -it mcp-app-1 node -e "
const { Database } = require('arangojs');
const db = new Database({
  url: process.env.ARANGO_URL,
  databaseName: process.env.ARANGO_DATABASE,
  auth: {
    username: process.env.ARANGO_USERNAME,
    password: process.env.ARANGO_PASSWORD
  }
});

db.collection('organizations').update('cscsw-full', {
  name: 'CSCSW FULL',
  org_name: 'CSCSW FULL',
  branding: {
    logo: 'https://www.cscsw.com/wp-content/uploads/2019/10/CSC-new-logo.png',
    primaryColor: '#667eea',
    companyWebsite: 'https://www.cscsw.com'
  }
}).then(() => {
  console.log('✅ Updated CSCSW FULL branding');
});
"
```

---

## What This Changes

The login page at `src/api/routes/dynamic-login.js` reads org branding from the database:

```javascript
const companyName = org.org_name || org.name || 'Login';
const logoUrl = org.branding?.logo || generatePlaceholderLogo(companyName);
const primaryColor = org.branding?.primaryColor || '#667eea';
```

After the update:
- `companyName` = "CSCSW FULL"
- `logoUrl` = "https://www.cscsw.com/wp-content/uploads/2019/10/CSC-new-logo.png"
- `primaryColor` = "#667eea"

---

*Date: 2025-09-30*
*Issue: Login page branding not showing CSCSW FULL logo*
*Fix: Update organization record in ArangoDB*