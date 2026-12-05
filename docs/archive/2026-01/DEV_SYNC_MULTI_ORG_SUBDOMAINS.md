# DEV SYNC: Multi-Org Subdomain Implementation

## 🎯 CHANGE REQUIRED: Multi-Organization Subdomain Support

**Date**: September 27, 2025
**Priority**: HIGH
**Impact**: Database schema + Application routing logic

## 📋 Business Requirement

Customers need support for multiple organizations with descriptive subdomains:

```
acme-sales.yourdomain.com     → ACME Corp (Sales Division)
acme-marketing.yourdomain.com → ACME Corp (Marketing Division)
acme-hr.yourdomain.com        → ACME Corp (HR Division)
globex-finance.yourdomain.com → Globex Corp (Finance Team)
globex-ops.yourdomain.com     → Globex Corp (Operations Team)
```

## 🔧 DATABASE SCHEMA CHANGES

### 1. Organizations Collection Update

**BEFORE:**
```javascript
{
  _key: "org_acme",
  name: "ACME Corp",
  salesforce_org_id: "00DU7000006cZZBMA2",
  status: "active",
  features: ["ai-analysis", "workflows"],
  created_at: "2025-09-27T10:00:00Z"
}
```

**AFTER:**
```javascript
{
  _key: "org_acme_sales_12345",           // Unique org ID
  customer_name: "acme",                   // Customer identifier
  subdomain: "acme-sales",                 // Unique subdomain for routing
  org_name: "ACME Corp - Sales Division",  // Display name
  org_description: "Sales team workflows", // Optional description
  salesforce_org_id: "00DU7000006cZZBMA2", // Salesforce connection
  parent_customer: "acme",                 // Groups orgs by customer
  department: "sales",                     // Department/division
  status: "active",
  features: ["ai-analysis", "workflows", "salesforce-integration"],
  created_at: "2025-09-27T10:00:00Z",
  billing_account: "acme",                 // Shared billing
  admin_contact: "sales-admin@acme.com"
}
```

### 2. New Index Requirements

```javascript
// Required indexes for efficient routing
db.organizations.ensureIndex({ type: "hash", fields: ["subdomain"] });
db.organizations.ensureIndex({ type: "hash", fields: ["customer_name"] });
db.organizations.ensureIndex({ type: "hash", fields: ["parent_customer"] });
```

## 🔄 APPLICATION CODE CHANGES

### 1. Routing Middleware Update

**File**: `src/api/middleware/org-context.js`

```javascript
// BEFORE
function extractOrgId(req) {
    let orgId = null;

    if (req.user && req.user.org_id) {
        orgId = req.user.org_id;
    }

    if (!orgId && req.headers["x-org-subdomain"]) {
        orgId = req.headers["x-org-subdomain"];
    }

    return orgId;
}

// AFTER
async function extractOrgId(req) {
    let orgId = null;

    // Check JWT token first
    if (req.user && req.user.org_id) {
        orgId = req.user.org_id;
    }

    // Check subdomain from nginx proxy header
    if (!orgId && req.headers["x-org-subdomain"]) {
        const subdomain = req.headers["x-org-subdomain"];

        // Look up organization by subdomain
        const org = await req.db.collection('organizations')
            .firstExample({ subdomain: subdomain });

        if (org) {
            orgId = org._key;
            // Cache org info in request for efficiency
            req.org = org;
        }
    }

    return orgId;
}
```

### 2. Organization Service Updates

**File**: `src/services/OrganizationService.js`

```javascript
class OrganizationService {

    // NEW: Create organization with subdomain
    async createOrganization(data) {
        const { customer_name, department, org_name, salesforce_org_id } = data;

        // Generate unique subdomain
        const subdomain = `${customer_name}-${department}`.toLowerCase();

        // Validate subdomain uniqueness
        const existing = await this.db.collection('organizations')
            .firstExample({ subdomain });
        if (existing) {
            throw new Error(`Subdomain ${subdomain} already exists`);
        }

        // Generate unique org key
        const orgKey = `org_${customer_name}_${department}_${Date.now()}`;

        const organization = {
            _key: orgKey,
            customer_name,
            subdomain,
            org_name,
            department,
            salesforce_org_id,
            parent_customer: customer_name,
            status: 'active',
            features: ['ai-analysis', 'workflows', 'salesforce-integration'],
            created_at: new Date().toISOString()
        };

        await this.db.collection('organizations').save(organization);
        return organization;
    }

    // NEW: Get organizations by customer
    async getOrganizationsByCustomer(customer_name) {
        return await this.db.collection('organizations')
            .byExample({ parent_customer: customer_name })
            .toArray();
    }

    // UPDATED: Get organization by subdomain
    async getOrganizationBySubdomain(subdomain) {
        return await this.db.collection('organizations')
            .firstExample({ subdomain });
    }
}
```

### 3. Admin API Updates

**File**: `src/api/routes/admin.js`

```javascript
// NEW: Create multi-org for customer
router.post('/customers/:customer_name/organizations', async (req, res) => {
    try {
        const { customer_name } = req.params;
        const { department, org_name, salesforce_org_id } = req.body;

        const orgService = new OrganizationService(req.db);
        const organization = await orgService.createOrganization({
            customer_name,
            department,
            org_name,
            salesforce_org_id
        });

        res.json({
            success: true,
            organization,
            subdomain: organization.subdomain,
            url: `https://${organization.subdomain}.app.${process.env.DOMAIN_BASE}`
        });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

// NEW: List customer organizations
router.get('/customers/:customer_name/organizations', async (req, res) => {
    try {
        const { customer_name } = req.params;
        const orgService = new OrganizationService(req.db);
        const organizations = await orgService.getOrganizationsByCustomer(customer_name);

        res.json({
            customer_name,
            organizations: organizations.map(org => ({
                org_id: org._key,
                subdomain: org.subdomain,
                name: org.org_name,
                department: org.department,
                url: `https://${org.subdomain}.app.${process.env.DOMAIN_BASE}`,
                status: org.status
            }))
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});
```

## 🔧 CUSTOMER ONBOARDING SCRIPT UPDATE

**File**: `add-customer.sh`

```bash
# UPDATED: Support for multi-org creation
create_customer_organization() {
    local customer_name=$1
    local department=$2
    local org_name=$3
    local salesforce_org_id=${4:-""}

    local subdomain="${customer_name}-${department}"

    curl -X POST "http://localhost:3001/api/admin/customers/${customer_name}/organizations" \
      -H "Content-Type: application/json" \
      -d "{
        \"department\": \"${department}\",
        \"org_name\": \"${org_name}\",
        \"salesforce_org_id\": \"${salesforce_org_id}\"
      }"
}

# Usage examples:
# create_customer_organization "acme" "sales" "ACME Corp - Sales Division" "00DU7000006cZZBMA2"
# create_customer_organization "acme" "marketing" "ACME Corp - Marketing Division" "00DU7000006cZZBMA3"
```

## 🧪 TESTING SCENARIOS

### 1. Organization Creation
```bash
# Test multi-org creation
curl -X POST http://localhost:3001/api/admin/customers/acme/organizations \
  -H "Content-Type: application/json" \
  -d '{
    "department": "sales",
    "org_name": "ACME Corp - Sales Division",
    "salesforce_org_id": "00DU7000006cZZBMA2"
  }'

# Expected: Creates org with subdomain "acme-sales"
```

### 2. Subdomain Routing
```bash
# Test routing for different subdomains
curl -H "Host: acme-sales.yourdomain.com" http://localhost/health
curl -H "Host: acme-marketing.yourdomain.com" http://localhost/health
curl -H "Host: globex-finance.yourdomain.com" http://localhost/health
```

### 3. Data Isolation
```bash
# Verify data isolation between orgs
curl -H "X-Org-Subdomain: acme-sales" http://localhost:3001/api/workflows
curl -H "X-Org-Subdomain: acme-marketing" http://localhost:3001/api/workflows
# Should return different workflow sets
```

## 🚨 MIGRATION STRATEGY

### 1. Existing Data Migration
```javascript
// Migration script for existing single-org customers
async function migrateSingleOrgCustomers() {
    const organizations = await db.collection('organizations').all();

    for (let org of organizations) {
        if (!org.subdomain) {
            // Convert org_acme -> acme-main
            const customer_name = org._key.replace('org_', '');
            const subdomain = `${customer_name}-main`;

            await db.collection('organizations').update(org._key, {
                customer_name,
                subdomain,
                parent_customer: customer_name,
                department: 'main',
                org_name: org.name || `${customer_name.toUpperCase()} Corp`
            });
        }
    }
}
```

### 2. Deployment Steps
1. **Database Migration**: Run migration script for existing orgs
2. **Code Deployment**: Deploy new routing logic
3. **Nginx Update**: Restart nginx proxy (no config changes needed)
4. **Testing**: Verify existing customers still work
5. **New Org Creation**: Start creating multi-org customers

## 📝 EXAMPLES & USE CASES

### Customer: ACME Corp
```
acme-sales.yourdomain.com     → Sales team workflows
acme-marketing.yourdomain.com → Marketing campaigns
acme-hr.yourdomain.com        → HR processes
acme-finance.yourdomain.com   → Financial workflows
```

### Customer: Globex Corporation
```
globex-operations.yourdomain.com → Operations management
globex-logistics.yourdomain.com  → Supply chain workflows
globex-research.yourdomain.com   → R&D processes
```

## ✅ ACCEPTANCE CRITERIA

- [ ] Organization schema includes `subdomain` field
- [ ] Routing middleware resolves subdomain to org_id
- [ ] Admin API supports multi-org creation per customer
- [ ] Data isolation maintained between customer orgs
- [ ] Existing single-org customers continue working
- [ ] Customer onboarding script supports multi-org
- [ ] All database queries use org-scoped collections

## 🔄 NEXT STEPS

1. **DEV**: Implement database schema changes
2. **DEV**: Update routing middleware
3. **DEV**: Add multi-org admin APIs
4. **PROD**: Deploy migration script
5. **PROD**: Deploy application updates
6. **BOTH**: Test multi-org scenarios

---

**Status**: Ready for DEV implementation
**ETA**: 1-2 days for core functionality
**Contact**: PROD Claude Code for questions