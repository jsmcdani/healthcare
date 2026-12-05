# PROD TO DEV HANDOFF - CSCSW Security Implementation

## 📋 **WHAT PROD COMPLETED**

### ✅ **Security Middleware Created**
- `src/api/middleware/role-based-access.js` - Role-based permissions system
- `ROLE_BASED_SECURITY.md` - Complete documentation
- `MIDDLEWARE_INTEGRATION.md` - Integration guide

### ✅ **App Integration Started**
- Modified `src/index.js` to import security middleware
- Added security middleware imports (lines 32-36)
- **BUT**: Missing the actual middleware implementations

### ✅ **Organizations Created via Scripts**
- `setup-existing-admin.sh` - Creates CSCSW orgs and admin user
- `add-cscsw-org.sh` - Adds CSCSW organizations
- **Result**: Database has CSCSW orgs with proper features

## ❌ **WHAT'S MISSING (DEV TO CREATE)**

### **1. Missing Middleware Files**
```javascript
// NEED TO CREATE:
src/api/middleware/dynamic-subdomain-validator.js
src/api/middleware/auth-required.js
src/api/routes/dynamic-login.js
```

### **2. Database Integration**
- **Organizations collection** needs to be accessible by middleware
- **Users collection** with role-based permissions
- **JWT authentication** system setup

### **3. Frontend Integration**
Need to add middleware calls to `src/index.js` setupMiddleware():
```javascript
// Around line 110, after express.static('public'):
this.app.use(dynamicSubdomainValidator({
  allowDirectIP: true,
  cacheTimeout: 300000
}));

this.app.use(loginRoutes);

this.app.use(authRequired({
  publicPaths: ['/login', '/api/auth/login', '/health', ...],
  loginRedirect: '/login'
}));

this.app.use(filterApps());
```

### **4. Route Protection**
Need to add to setupRoutes() method (around line 166):
```javascript
// Protect monitoring routes
this.app.use(['/grafana', '/prometheus', '/alertmanager', '/loki'], monitoringAccess());

// Admin-only routes
this.app.use('/admin', requireRole(['platform_admin', 'admin']));
this.app.use('/api/admin', requireRole('platform_admin'));
```

## 🗄️ **DATABASE CHANGES NEEDED**

### **Organizations Collection**
```javascript
// Structure already exists from scripts:
{
  _key: "cscsw-full",
  subdomain: "cscsw-full",
  org_name: "CSC ServiceWorks - Staging",
  features: ["ai-analysis", "workflows", "iot-services", ...]
}
```

### **Users Collection**
```javascript
// NEED TO CREATE:
{
  _key: "admin_user_id",
  email: "admin@example.com",
  password_hash: "bcrypt_hash",
  role: "platform_admin",
  org_id: "cscsw-full",
  created_at: "2025-09-28T15:00:00Z"
}
```

## 🐳 **CONTAINER REBUILD NEEDED?**

### **App Container**: ✅ **YES - REBUILD REQUIRED**
- New middleware files need to be included
- `src/index.js` has new imports that need the files
- Current container will crash on missing imports

### **Database Container**: ❓ **MAYBE**
- Organizations already created via API calls
- Users collection may need schema updates
- **Check**: Do we need to rebuild `jsmcdani/mcp-data:latest`?

## 🧪 **TESTING PLAN**

### **1. Basic Security Test**
```bash
# Should show branded login page
curl https://cscsw-full.agentservient.com/login

# Should be blocked
curl https://invalid-company.agentservient.com/login
```

### **2. Authentication Test**
```bash
# Should require authentication
curl https://cscsw.agentservient.com/api/workflows

# Should redirect to login
curl -i https://cscsw.agentservient.com/admin
```

### **3. Role-Based Test**
```bash
# Admin only (should work for platform_admin)
curl https://cscsw-full.agentservient.com/grafana

# Regular user (should be blocked from monitoring)
curl https://cscsw.agentservient.com/grafana
```

## 🚨 **CURRENT PROD STATUS**

- **Container**: Running but 502 errors due to missing middleware files
- **Database**: Has CSCSW organizations configured
- **Nginx**: Working, routing to app on port 3001
- **Issue**: Security middleware imports exist but files don't

## 🎯 **DEV NEXT STEPS**

1. **Create the 3 missing middleware files**
2. **Add JWT authentication system**
3. **Complete the src/index.js integration**
4. **Build new app container version**
5. **Test locally before pushing to PROD**
6. **Check if database container needs updates**

---

*Handoff from PROD Claude to DEV - 2025-09-28*