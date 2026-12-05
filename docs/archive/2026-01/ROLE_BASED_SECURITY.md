# Role-Based Security Implementation

## User Roles and Access Levels

### 1. Platform Admin (You)
- **Access**: Everything including monitoring tools
- **Subdomain**: `cscsw-full.agentservient.com`
- **Can Access**:
  - Grafana dashboards
  - Prometheus metrics
  - Alertmanager
  - All user apps (Discover, AI Assistant, etc.)
  - Admin APIs
  - Organization management

### 2. Organization Admin
- **Access**: Manage their organization
- **Subdomain**: `cscsw.agentservient.com`
- **Can Access**:
  - User dashboard
  - Organization settings
  - User management
  - All org apps
  - **Cannot Access**: Monitoring tools

### 3. Regular User
- **Access**: Apps only
- **Subdomain**: `cscsw.agentservient.com`
- **Can Access**:
  - Discover app
  - AI Assistant
  - **Cannot Access**: Admin features, monitoring tools

## Middleware Integration

Add to your `app.js` in this order:

```javascript
import dynamicSubdomainValidator from './src/api/middleware/dynamic-subdomain-validator.js';
import authRequired from './src/api/middleware/auth-required.js';
import { requireRole, monitoringAccess, filterApps } from './src/api/middleware/role-based-access.js';
import loginRoutes from './src/api/routes/dynamic-login.js';

// 1. Subdomain validation first
app.use(dynamicSubdomainValidator());

// 2. Public routes (login, health)
app.use(loginRoutes);

// 3. Authentication enforcement
app.use(authRequired({
  publicPaths: ['/login', '/api/auth/login', '/health', '/api/health', '/favicon.ico']
}));

// 4. Add role information to requests
app.use(filterApps());

// 5. Protect monitoring routes (Grafana, Prometheus, etc.)
app.use(['/grafana', '/prometheus', '/alertmanager', '/loki'], monitoringAccess());

// 6. Admin-only routes
app.use('/admin', requireRole(['platform_admin', 'admin']));
app.use('/api/admin', requireRole('platform_admin'));

// 7. Your app routes
app.use('/api', yourApiRoutes);
app.use('/dashboard', yourDashboardRoutes);
```

## Protecting Monitoring Tools

### Grafana Access
```javascript
// Only platform admins can access Grafana
app.get('/grafana/*', monitoringAccess(), (req, res) => {
  // Proxy to Grafana or serve Grafana
  if (req.user.role === 'platform_admin') {
    // Allow access
    proxy.web(req, res, { target: 'http://localhost:3000' });
  }
});
```

### Prometheus Access
```javascript
// Protect Prometheus metrics
app.get('/prometheus/*', monitoringAccess(), (req, res) => {
  // Only platform admins see metrics
  proxy.web(req, res, { target: 'http://localhost:9090' });
});
```

## Dashboard Routing by Role

```javascript
app.get('/dashboard', (req, res) => {
  const userRole = req.user.role;

  switch (userRole) {
    case 'platform_admin':
      // Show admin dashboard with monitoring
      res.render('admin-dashboard', {
        showMonitoring: true,
        availableApps: ['*'],
        user: req.user,
        org: req.orgContext
      });
      break;

    case 'admin':
      // Show org admin dashboard
      res.render('admin-dashboard', {
        showMonitoring: false,
        availableApps: ['discover', 'ai-assistant', 'workflow-builder', 'settings'],
        user: req.user,
        org: req.orgContext
      });
      break;

    case 'user':
    default:
      // Show user dashboard with limited apps
      res.render('user-dashboard', {
        availableApps: ['discover', 'ai-assistant'],
        user: req.user,
        org: req.orgContext
      });
      break;
  }
});
```

## App Access Control

### Discover App
```javascript
app.get('/apps/discover', requireRole(['user', 'admin', 'platform_admin']), (req, res) => {
  // All users can access Discover
  res.render('discover-app');
});
```

### AI Assistant
```javascript
app.get('/apps/ai-assistant', requireRole(['user', 'admin', 'platform_admin']), (req, res) => {
  // All users can access AI Assistant
  res.render('ai-assistant');
});
```

### Admin Tools
```javascript
app.get('/apps/admin-tools', requireRole(['admin', 'platform_admin']), (req, res) => {
  // Only admins can access admin tools
  res.render('admin-tools');
});
```

## Setting Up Your Admin Account

Run the setup script:

```bash
./setup-existing-admin.sh
```

This will:
1. Create CSCSW organizations
2. Set up your admin account with `platform_admin` role
3. Create a demo user for testing
4. Configure CSCSW branding

## Login Experience

### Platform Admin Login
1. Go to `https://cscsw-full.agentservient.com/login`
2. See CSCSW-branded login page
3. After login → Admin dashboard with monitoring access

### Regular User Login
1. Go to `https://cscsw.agentservient.com/login`
2. See CSCSW-branded login page
3. After login → User dashboard with limited apps

## Testing Access Control

### Test Admin Access
```bash
# Should work (admin user)
curl -H "Authorization: Bearer $ADMIN_JWT" https://cscsw-full.agentservient.com/grafana

# Should work (admin user)
curl -H "Authorization: Bearer $ADMIN_JWT" https://cscsw-full.agentservient.com/prometheus
```

### Test User Access
```bash
# Should fail (regular user)
curl -H "Authorization: Bearer $USER_JWT" https://cscsw.agentservient.com/grafana

# Should work (regular user)
curl -H "Authorization: Bearer $USER_JWT" https://cscsw.agentservient.com/apps/discover
```

## User Creation API

### Create Admin User
```bash
curl -X POST /api/admin/users \
  -H "Authorization: Bearer $PLATFORM_ADMIN_JWT" \
  -d '{
    "email": "newadmin@cscsw.com",
    "password": "secure123",
    "role": "admin",
    "org_id": "org_cscsw_main"
  }'
```

### Create Regular User
```bash
curl -X POST /api/admin/users \
  -H "Authorization: Bearer $ADMIN_JWT" \
  -d '{
    "email": "user@cscsw.com",
    "password": "user123",
    "role": "user",
    "org_id": "org_cscsw_main"
  }'
```

## Security Features

✅ **Role-Based Access Control**
- Platform admin: Full access including monitoring
- Org admin: Organization management, no monitoring
- User: Apps only, no admin features

✅ **Monitoring Protection**
- Grafana, Prometheus, Alertmanager protected
- Only platform_admin role can access
- Automatic denial with proper error pages

✅ **App Filtering**
- Users only see apps they have access to
- Admin users see additional management tools
- Platform admin sees everything

✅ **JWT Token Validation**
- Tokens tied to specific organization
- Role information embedded in token
- Automatic token validation on each request

This gives you the exact access control you need:
- **You**: Full admin access to everything
- **Regular users**: Just the dashboard apps they need