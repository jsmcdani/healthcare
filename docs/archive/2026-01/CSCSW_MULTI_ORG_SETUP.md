# CSCSW Multi-Org Landing Page - Complete Setup

**Date**: October 27, 2025
**Status**: ✅ Production Ready

## Overview

The Servient platform now includes a comprehensive multi-organization landing page with user-level access control. This allows CSCSW (and other customers) to have users with access to specific organizations based on their role and permissions.

## Architecture

### Multi-Org Access Control
- **User Schema Extension**: Users now have `accessible_orgs` array and `org_permissions` object
- **Redis Caching**: User permissions cached for 5 minutes, org health cached for 1 minute
- **Wildcard Support**: Admin users with `*` in accessible_orgs get access to all organizations
- **Security**: Server-side filtering ensures users only see orgs they have permission to access

### Health Status System
- **Green**: Last sync < 15 minutes (Healthy)
- **Yellow**: Last sync 15-60 minutes (Delayed)
- **Red**: Last sync > 60 minutes or error (Unhealthy)
- **Gray**: Organization inactive

### Dynamic UI Layout
- **Card Layout**: 2-5 orgs (detailed view with sync time)
- **Grid Layout**: 6+ orgs (compact view)
- **Responsive**: Adapts to mobile, tablet, desktop

## Test Users for CSCSW

### 1. Admin User (Full Access)
```
Username: admin@cscsw.com
Password: CSCSW_Admin2025!
Role: admin
Access: All organizations (wildcard *)
Permissions: admin, read, write, analyze, report, manage-users

Expected Behavior:
- Sees all 4 organizations
- Can access any org regardless of health status
- [ADMIN] badge shown in audit reports
```

### 2. Full Analyst (All Orgs)
```
Username: analyst@cscsw.com
Password: CSCSW_Analyst2025!
Role: analyst
Access: All 4 organizations (explicit list)
Permissions: read, analyze, report

Expected Behavior:
- Sees all 4 organizations
- Can analyze and report but cannot manage users
- No admin badge
```

### 3. Restricted User (Single Org)
```
Username: restricted@cscsw.com
Password: CSCSW_User2025!
Role: user
Access: CSCSW FULL only (00Dcf000002TDjzEAG)
Permissions: read

Expected Behavior:
- Sees only 1 organization (CSCSW FULL)
- Read-only access
- Perfect for external contractors or limited-scope users
```

### 4. Multi-Org User (Partial Access)
```
Username: multiorg@cscsw.com
Password: CSCSW_Multi2025!
Role: analyst
Access: 2 organizations (CSCSW FULL + 00DU7000006cZZBMA2)
Permissions: read, analyze

Expected Behavior:
- Sees 2 organizations
- Can analyze but cannot report
- Use case: Department-specific analyst
```

## Available Organizations

1. **CSCSW FULL** (00Dcf000002TDjzEAG) - Development
2. **Auto-registered Organization** (00DU7000006cZZBMA2) - Customer
3. **Platform System** (system-platform) - System
4. **Auto-registered Organization** (undefined) - Customer

## Testing Instructions

### 1. Start Development Server
```bash
npm run dev
```

### 2. Test Login Flow
1. Navigate to: http://localhost:3001/login.html
2. Login with any test user above
3. Should redirect to: http://localhost:3001/org-landing.html
4. Verify correct number of orgs displayed

### 3. Test Org Selection
1. Click "Enter Org →" button
2. Should redirect to: http://localhost:3001/workflow-dashboard.html?orgId=<orgId>
3. Verify org context is maintained

### 4. Test Different User Scenarios

**Admin Test**:
```bash
# Login as admin@cscsw.com
# Expected: See all 4 orgs with full access
```

**Restricted Test**:
```bash
# Login as restricted@cscsw.com
# Expected: See only 1 org (CSCSW FULL)
```

**Multi-Org Test**:
```bash
# Login as multiorg@cscsw.com
# Expected: See exactly 2 orgs
```

## Admin Scripts

### Grant Organization Access
```bash
# Grant single user access to an org
node scripts/grant-org-access.js single analyst@cscsw.com 00Dcf000002TDjzEAG read analyze report

# Grant multiple users access to an org
node scripts/grant-org-access.js bulk 00Dcf000002TDjzEAG user1@cscsw.com user2@cscsw.com --permissions read,analyze

# Grant admin access (all orgs)
node scripts/grant-org-access.js admin superadmin@cscsw.com
```

### Audit Organization Access
```bash
# Audit all users and orgs
node scripts/audit-org-access.js all

# Export audit report to JSON
node scripts/audit-org-access.js all --export audit-report.json

# Audit specific user
node scripts/audit-org-access.js user analyst@cscsw.com

# Audit specific org
node scripts/audit-org-access.js org 00Dcf000002TDjzEAG
```

### Migrate Existing Users
```bash
# Migrate users from single orgId to multi-org model
node scripts/migrate-users-multi-org.js
```

## API Endpoints

### User Organizations
```bash
GET /api/landing/user-orgs
Headers:
  Authorization: Bearer <JWT_TOKEN>

Response:
{
  "customer_id": "cscsw",
  "customer_name": "CSCSW",
  "user_id": "admin@cscsw.com",
  "user_role": "admin",
  "orgs": [
    {
      "org_id": "00Dcf000002TDjzEAG",
      "org_name": "CSCSW FULL",
      "org_type": "development",
      "health": {
        "status": "healthy",
        "indicator": "green",
        "message": "Connected & Synced",
        "formatted_time": "5m ago",
        "icon": "✓"
      }
    }
  ],
  "meta": {
    "total_orgs": 4,
    "accessible_orgs": 4,
    "timestamp": "2025-10-27T21:29:19.487Z"
  }
}
```

### Organization Health
```bash
GET /api/landing/org-health/:orgId
Headers:
  Authorization: Bearer <JWT_TOKEN>

Response:
{
  "org_id": "00Dcf000002TDjzEAG",
  "health": {
    "status": "healthy",
    "indicator": "green",
    "message": "Connected & Synced",
    "last_update": "2025-10-27T21:24:00.000Z"
  },
  "formatted_time": "5m ago"
}
```

### Health Statistics
```bash
GET /api/landing/health-stats

Response:
{
  "statistics": {
    "total_orgs": 4,
    "healthy": 3,
    "delayed": 0,
    "unhealthy": 1,
    "inactive": 0
  },
  "timestamp": "2025-10-27T21:29:19.487Z"
}
```

## Database Schema

### Users Collection
```javascript
{
  "_key": "123456",
  "username": "analyst@cscsw.com",
  "passwordHash": "$2b$10$...",
  "customerId": "cscsw",
  "role": "analyst",
  "displayName": "CSCSW Analyst",
  "email": "analyst@cscsw.com",

  // Multi-org fields
  "accessible_orgs": [
    "00Dcf000002TDjzEAG",
    "00DU7000006cZZBMA2"
  ],
  "org_permissions": {
    "00Dcf000002TDjzEAG": ["read", "analyze", "report"],
    "00DU7000006cZZBMA2": ["read", "analyze"]
  },

  // Legacy field (backward compatible)
  "orgId": "00Dcf000002TDjzEAG",

  "status": "active",
  "createdAt": "2025-10-27T21:27:07.032Z",
  "updatedAt": "2025-10-27T21:27:07.032Z"
}
```

### Organizations Collection
```javascript
{
  "_key": "123456",
  "orgId": "00Dcf000002TDjzEAG",
  "salesforceOrgId": "00Dcf000002TDjzEAG",
  "name": "CSCSW FULL",
  "organizationName": "CSCSW FULL",
  "type": "development",
  "status": "active",
  "salesforceInstance": "https://cscsw.my.salesforce.com",
  "instanceUrl": "https://cscsw.my.salesforce.com",
  "lastSyncTime": "2025-10-27T21:24:00.000Z",
  "features": ["workflows", "permissions", "analytics"],
  "createdAt": "2025-10-27T20:00:00.000Z",
  "updatedAt": "2025-10-27T21:24:00.000Z"
}
```

### Customers Collection
```javascript
{
  "_key": "11735381",
  "customerId": "cscsw",
  "name": "CSCSW",
  "companyName": "CSCSW Corporation",
  "type": "enterprise",
  "status": "active",
  "tier": "premium",
  "features": ["multi-org", "advanced-analytics", "workflow-automation"],
  "createdAt": "2025-10-27T21:27:06.900Z",
  "updatedAt": "2025-10-27T21:27:06.900Z"
}
```

## Services

### OrgAccessControlService
**Location**: `src/services/OrgAccessControlService.js`

**Key Methods**:
- `getUserOrgPermissions(userId)` - Get user's accessible orgs with Redis caching
- `hasOrgAccess(userId, orgId)` - Check if user has access to specific org
- `grantOrgAccess(userId, orgId, permissions)` - Grant org access to user
- `revokeOrgAccess(userId, orgId)` - Remove org access from user
- `bulkGrantOrgAccess(userIds, orgId, permissions)` - Grant access to multiple users

### OrgHealthService
**Location**: `src/services/OrgHealthService.js`

**Key Methods**:
- `getOrgHealth(orgId)` - Get health status with 1-min cache
- `getMultipleOrgHealth(orgIds)` - Batch health check
- `calculateHealthStatus(org)` - Determine green/yellow/red status
- `formatLastSync(lastSyncTime)` - Human-readable timestamp
- `updateOrgSyncTime(orgId)` - Update last sync timestamp
- `markOrgError(orgId, errorMessage)` - Mark org as unhealthy

## Files Created

### Backend
1. `src/services/OrgAccessControlService.js` - User-org access control
2. `src/services/OrgHealthService.js` - Organization health tracking
3. `src/api/routes/landing.js` - Landing page API routes

### Frontend
4. `public/org-landing.html` - Landing page interface
5. `public/css/org-landing.css` - Landing page styles

### Scripts
6. `scripts/migrate-users-multi-org.js` - Migration script
7. `scripts/grant-org-access.js` - CLI tool to grant access
8. `scripts/audit-org-access.js` - CLI tool to audit access
9. `scripts/setup-cscsw-customer.js` - CSCSW customer setup

### Routes Integration
10. `src/api/routes.js:7593` - Registered `/api/landing/*` routes

## Security Considerations

1. **Server-Side Filtering**: All org lists are filtered server-side based on user permissions
2. **JWT Authentication**: All endpoints require valid JWT token
3. **Redis Cache**: Permissions cached with TTL for performance
4. **XSS Protection**: HTML escaping in frontend
5. **Session Storage**: Org context stored in sessionStorage (not localStorage)

## Performance

### Caching Strategy
- User permissions: 5 minutes TTL
- Org health: 1 minute TTL
- Automatic cache invalidation on permission changes

### Expected Response Times
- `/api/landing/user-orgs` (cached): < 50ms
- `/api/landing/user-orgs` (uncached): < 200ms
- `/api/landing/org-health/:orgId`: < 30ms

## Troubleshooting

### User Can't See Expected Orgs
```bash
# Check user permissions
node scripts/audit-org-access.js user <username>

# Grant missing org access
node scripts/grant-org-access.js single <username> <orgId> read analyze
```

### Health Status Incorrect
```bash
# Check org last sync time in database
# Update manually if needed via OrgHealthService.updateOrgSyncTime()
```

### Login Redirects to Login Page
```bash
# Check JWT token validity
# Verify authentication middleware is working
# Check browser console for error messages
```

## Future Enhancements

1. **Bulk Operations UI**: Web interface for admin to manage user-org access
2. **Role Templates**: Predefined permission sets (e.g., "Analyst", "Manager")
3. **Time-Limited Access**: Temporary org access with expiration dates
4. **Org Groups**: Group orgs together (e.g., "Production", "Development")
5. **Audit Log**: Track all permission changes with timestamps

## Support

For issues or questions:
1. Check audit reports: `node scripts/audit-org-access.js all`
2. Verify user setup: `node scripts/audit-org-access.js user <username>`
3. Check org health: `node scripts/audit-org-access.js org <orgId>`

---

**Implementation Complete**: October 27, 2025
**Ready for Production**: ✅ Yes
