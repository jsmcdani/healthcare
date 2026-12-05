/**
 * Admin API Routes for Platform Provisioning
 * These endpoints are used by Claude Code to orchestrate automated provisioning
 */

import express from 'express';
import PlatformProvisioner from '../../../scripts/provision-platform.js';
import MultiOrgService from '../../services/MultiOrgService.js';
import jwt from 'jsonwebtoken';
import { Logger } from '../../utils/logger.js';

const logger = new Logger('AdminAPI');

const router = express.Router();

// Admin authentication middleware
const requireAdminAuth = (req, res, next) => {
  const adminToken = req.headers['x-admin-token'];
  const jwtToken = req.headers.authorization?.replace('Bearer ', '');

  // Check for admin token (for Claude Code)
  if (adminToken === process.env.ADMIN_API_TOKEN) {
    req.isAdmin = true;
    return next();
  }

  // Check JWT for admin role
  if (jwtToken) {
    try {
      const decoded = jwt.verify(jwtToken, process.env.JWT_SECRET || 'servient_jwt_secret_dev_12345_change_in_production');
      if (decoded.role === 'admin' || decoded.role === 'platform_admin') {
        req.isAdmin = true;
        req.adminUser = decoded;
        return next();
      }
    } catch (error) {
      // Invalid JWT
    }
  }

  return res.status(401).json({
    success: false,
    error: 'Admin authentication required'
  });
};

// Apply admin auth to all routes
router.use(requireAdminAuth);

/**
 * POST /api/admin/provision/org
 * Provision a new organization
 */
router.post('/provision/org', async (req, res) => {
  try {
    const {
      orgId,
      name,
      type = 'business',
      features = ['workflows'],
      adminEmail,
      adminPassword
    } = req.body;

    // Validation
    if (!orgId || !name || !adminEmail || !adminPassword) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: orgId, name, adminEmail, adminPassword'
      });
    }

    logger.info(`Admin API: Provisioning organization ${orgId}`, {
      requestedBy: req.adminUser?.userId || 'claude-code'
    });

    const provisioner = new PlatformProvisioner();
    await provisioner.connect();

    const result = await provisioner.provisionOrganization({
      orgId,
      name,
      type,
      features,
      adminEmail,
      adminPassword
    });

    await provisioner.disconnect();

    logger.info(`Admin API: Organization ${orgId} provisioned successfully`);

    res.json({
      success: true,
      data: result
    });

  } catch (error) {
    logger.error('Admin API: Provisioning failed', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/provision/users
 * Provision multiple users for an organization
 */
router.post('/provision/users', async (req, res) => {
  try {
    const { orgId, users } = req.body;

    if (!orgId || !users || !Array.isArray(users)) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: orgId, users[]'
      });
    }

    logger.info(`Admin API: Provisioning ${users.length} users for org ${orgId}`);

    const provisioner = new PlatformProvisioner();
    await provisioner.connect();

    const results = [];
    for (const user of users) {
      try {
        const token = await provisioner.createAdminUser(
          orgId,
          user.email,
          user.password || 'TempPass123!'
        );
        results.push({
          success: true,
          email: user.email,
          token
        });
      } catch (error) {
        results.push({
          success: false,
          email: user.email,
          error: error.message
        });
      }
    }

    await provisioner.disconnect();

    res.json({
      success: true,
      data: {
        total: users.length,
        successful: results.filter(r => r.success).length,
        failed: results.filter(r => !r.success).length,
        results
      }
    });

  } catch (error) {
    logger.error('Admin API: User provisioning failed', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/provision/features
 * Enable/disable features for an organization
 */
router.post('/provision/features', async (req, res) => {
  try {
    const { orgId, features, action = 'add' } = req.body;

    if (!orgId || !features) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: orgId, features'
      });
    }

    const orchestrator = req.app.locals.orchestrator;
    const store = orchestrator.services.get('store');

    // Get current org
    const org = await store.getDocument('organizations', orgId);
    if (!org) {
      return res.status(404).json({
        success: false,
        error: 'Organization not found'
      });
    }

    // Update features
    if (action === 'add') {
      org.settings.features = [...new Set([...org.settings.features, ...features])];
    } else if (action === 'remove') {
      org.settings.features = org.settings.features.filter(f => !features.includes(f));
    } else if (action === 'set') {
      org.settings.features = features;
    }

    // Save updated org
    await store.updateDocument('organizations', orgId, org);

    logger.info(`Admin API: Updated features for org ${orgId}`, {
      action,
      features
    });

    res.json({
      success: true,
      data: {
        orgId,
        features: org.settings.features
      }
    });

  } catch (error) {
    logger.error('Admin API: Feature update failed', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/provision/data
 * Import data for an organization (workflows, settings, etc.)
 */
router.post('/provision/data', async (req, res) => {
  try {
    const { orgId, dataType, data } = req.body;

    if (!orgId || !dataType || !data) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: orgId, dataType, data'
      });
    }

    const orchestrator = req.app.locals.orchestrator;
    const store = orchestrator.services.get('store');

    let collection;
    switch (dataType) {
      case 'workflows':
        collection = `org_${orgId}_workflows`;
        break;
      case 'flows':
        collection = `org_${orgId}_flows`;
        break;
      case 'settings':
        collection = 'settings';
        break;
      default:
        return res.status(400).json({
          success: false,
          error: `Invalid dataType: ${dataType}`
        });
    }

    // Import data
    const results = [];
    for (const item of data) {
      try {
        await store.createDocument(collection, {
          ...item,
          orgId,
          importedAt: new Date().toISOString()
        });
        results.push({ success: true, id: item._key || item.id });
      } catch (error) {
        results.push({
          success: false,
          id: item._key || item.id,
          error: error.message
        });
      }
    }

    logger.info(`Admin API: Imported ${dataType} for org ${orgId}`, {
      total: data.length,
      successful: results.filter(r => r.success).length
    });

    res.json({
      success: true,
      data: {
        dataType,
        total: data.length,
        successful: results.filter(r => r.success).length,
        failed: results.filter(r => !r.success).length,
        results
      }
    });

  } catch (error) {
    logger.error('Admin API: Data import failed', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/admin/provision/status
 * Get current provisioning status
 */
router.get('/provision/status', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;
    const store = orchestrator.services.get('store');

    // Get system stats
    const orgs = await store.query(`
      FOR org IN organizations
      RETURN {
        orgId: org.orgId,
        name: org.name,
        status: org.status,
        provisioned: org.metadata.provisioned
      }
    `);

    const users = await store.query(`
      FOR user IN users
      COLLECT orgId = user.orgId WITH COUNT INTO count
      RETURN { orgId, userCount: count }
    `);

    const userMap = Object.fromEntries(users.map(u => [u.orgId, u.userCount]));

    res.json({
      success: true,
      data: {
        organizations: {
          total: orgs.length,
          provisioned: orgs.filter(o => o.provisioned).length,
          active: orgs.filter(o => o.status === 'active').length
        },
        details: orgs.map(org => ({
          ...org,
          userCount: userMap[org.orgId] || 0
        }))
      }
    });

  } catch (error) {
    logger.error('Admin API: Status check failed', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/provision/validate
 * Validate that provisioning was successful
 */
router.post('/provision/validate', async (req, res) => {
  try {
    const { orgId } = req.body;

    if (!orgId) {
      return res.status(400).json({
        success: false,
        error: 'Missing required field: orgId'
      });
    }

    const orchestrator = req.app.locals.orchestrator;
    const store = orchestrator.services.get('store');
    const cache = orchestrator.services.get('cache');

    const checks = {
      organization: false,
      users: false,
      collections: false,
      cache: false,
      settings: false
    };

    // Check organization exists
    const org = await store.getDocument('organizations', orgId);
    checks.organization = !!org;

    // Check users exist
    const users = await store.query(`
      FOR user IN users
      FILTER user.orgId == @orgId
      RETURN user
    `, { orgId });
    checks.users = users.length > 0;

    // Check org collections exist
    try {
      const collections = await store.db.listCollections();
      const orgCollections = collections.filter(c =>
        c.name.startsWith(`org_${orgId}_`)
      );
      checks.collections = orgCollections.length >= 4;
    } catch (error) {
      checks.collections = false;
    }

    // Check cache
    try {
      const cacheKey = `org:${orgId}:metadata`;
      const cacheData = await cache.get(cacheKey);
      checks.cache = !!cacheData;
    } catch (error) {
      checks.cache = false;
    }

    // Check settings
    const settings = await store.query(`
      FOR s IN settings
      FILTER s.orgId == @orgId
      RETURN s
    `, { orgId });
    checks.settings = settings.length > 0;

    const allValid = Object.values(checks).every(v => v === true);

    logger.info(`Admin API: Validation for org ${orgId}`, {
      valid: allValid,
      checks
    });

    res.json({
      success: true,
      data: {
        valid: allValid,
        checks,
        message: allValid ?
          'Organization fully provisioned and ready' :
          'Organization provisioning incomplete'
      }
    });

  } catch (error) {
    logger.error('Admin API: Validation failed', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/provision/bulk
 * Provision multiple organizations from config
 */
router.post('/provision/bulk', async (req, res) => {
  try {
    const { organizations } = req.body;

    if (!organizations || !Array.isArray(organizations)) {
      return res.status(400).json({
        success: false,
        error: 'Missing required field: organizations[]'
      });
    }

    logger.info(`Admin API: Bulk provisioning ${organizations.length} organizations`);

    const provisioner = new PlatformProvisioner();
    await provisioner.connect();

    const results = await provisioner.provisionMultiple(organizations);

    await provisioner.disconnect();

    logger.info('Admin API: Bulk provisioning complete', results);

    res.json({
      success: true,
      data: results
    });

  } catch (error) {
    logger.error('Admin API: Bulk provisioning failed', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ===== MULTI-ORG MANAGEMENT ROUTES =====

/**
 * POST /api/admin/customers/:customer_name/organizations
 * Create a new organization for a customer
 */
router.post('/customers/:customer_name/organizations', async (req, res) => {
  try {
    const { customer_name } = req.params;
    const { department, org_name, salesforce_org_id, features, admin_contact } = req.body;

    if (!department || !org_name) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: department, org_name'
      });
    }

    const orchestrator = req.app.locals.orchestrator;
    const store = orchestrator.services.get('store');
    const cache = orchestrator.services.get('cache');

    const multiOrgService = new MultiOrgService(store, cache);

    const organization = await multiOrgService.createOrganization({
      customer_name,
      department,
      org_name,
      salesforce_org_id,
      features,
      admin_contact
    });

    logger.info(`Admin API: Created organization for customer ${customer_name}`, {
      orgKey: organization._key,
      subdomain: organization.subdomain,
      department
    });

    res.json({
      success: true,
      organization: {
        org_id: organization._key,
        customer_name: organization.customer_name,
        subdomain: organization.subdomain,
        name: organization.org_name,
        department: organization.department,
        url: `https://${organization.subdomain}.${process.env.DOMAIN_BASE || 'yourdomain.com'}`,
        status: organization.status,
        features: organization.features,
        created_at: organization.created_at
      }
    });

  } catch (error) {
    logger.error('Admin API: Organization creation failed', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/admin/customers/:customer_name/organizations
 * List all organizations for a customer
 */
router.get('/customers/:customer_name/organizations', async (req, res) => {
  try {
    const { customer_name } = req.params;

    const orchestrator = req.app.locals.orchestrator;
    const store = orchestrator.services.get('store');
    const cache = orchestrator.services.get('cache');

    const multiOrgService = new MultiOrgService(store, cache);
    const summary = await multiOrgService.getCustomerSummary(customer_name);

    logger.info(`Admin API: Retrieved organizations for customer ${customer_name}`, {
      total: summary.total_organizations,
      active: summary.active_organizations
    });

    res.json({
      success: true,
      data: summary
    });

  } catch (error) {
    logger.error('Admin API: Failed to retrieve customer organizations', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/subdomains/validate
 * Validate subdomain availability
 */
router.post('/subdomains/validate', async (req, res) => {
  try {
    const { customer_name, department } = req.body;

    if (!customer_name || !department) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: customer_name, department'
      });
    }

    const orchestrator = req.app.locals.orchestrator;
    const store = orchestrator.services.get('store');
    const cache = orchestrator.services.get('cache');

    const multiOrgService = new MultiOrgService(store, cache);
    const validation = await multiOrgService.validateSubdomain(customer_name, department);

    res.json({
      success: true,
      data: validation
    });

  } catch (error) {
    logger.error('Admin API: Subdomain validation failed', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * PUT /api/admin/organizations/:org_key
 * Update an organization
 */
router.put('/organizations/:org_key', async (req, res) => {
  try {
    const { org_key } = req.params;
    const updates = req.body;

    // Remove immutable fields
    delete updates._key;
    delete updates.subdomain;
    delete updates.customer_name;
    delete updates.created_at;

    const orchestrator = req.app.locals.orchestrator;
    const store = orchestrator.services.get('store');
    const cache = orchestrator.services.get('cache');

    const multiOrgService = new MultiOrgService(store, cache);
    const updatedOrg = await multiOrgService.updateOrganization(org_key, updates);

    logger.info(`Admin API: Updated organization ${org_key}`, {
      updates: Object.keys(updates)
    });

    res.json({
      success: true,
      organization: {
        org_id: updatedOrg._key,
        customer_name: updatedOrg.customer_name,
        subdomain: updatedOrg.subdomain,
        name: updatedOrg.org_name,
        department: updatedOrg.department,
        status: updatedOrg.status,
        updated_at: updatedOrg.updated_at
      }
    });

  } catch (error) {
    logger.error('Admin API: Organization update failed', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * DELETE /api/admin/organizations/:org_key
 * Delete (deactivate) an organization
 */
router.delete('/organizations/:org_key', async (req, res) => {
  try {
    const { org_key } = req.params;

    const orchestrator = req.app.locals.orchestrator;
    const store = orchestrator.services.get('store');
    const cache = orchestrator.services.get('cache');

    const multiOrgService = new MultiOrgService(store, cache);
    const deletedOrg = await multiOrgService.deleteOrganization(org_key);

    logger.info(`Admin API: Deleted organization ${org_key}`, {
      subdomain: deletedOrg.subdomain
    });

    res.json({
      success: true,
      message: 'Organization deleted successfully',
      organization: {
        org_id: deletedOrg._key,
        subdomain: deletedOrg.subdomain,
        status: deletedOrg.status,
        deleted_at: deletedOrg.deleted_at
      }
    });

  } catch (error) {
    logger.error('Admin API: Organization deletion failed', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/organizations/:org_key/migrate
 * Migrate existing single-org to multi-org format
 */
router.post('/organizations/:org_key/migrate', async (req, res) => {
  try {
    const { org_key } = req.params;
    const { customer_name } = req.body;

    if (!customer_name) {
      return res.status(400).json({
        success: false,
        error: 'Missing required field: customer_name'
      });
    }

    const orchestrator = req.app.locals.orchestrator;
    const store = orchestrator.services.get('store');
    const cache = orchestrator.services.get('cache');

    const multiOrgService = new MultiOrgService(store, cache);
    const migratedOrg = await multiOrgService.migrateToMultiOrg(org_key, customer_name);

    logger.info(`Admin API: Migrated organization ${org_key} to multi-org`, {
      customer_name,
      subdomain: migratedOrg.subdomain
    });

    res.json({
      success: true,
      message: 'Organization migrated to multi-org successfully',
      organization: {
        org_id: migratedOrg._key,
        customer_name: migratedOrg.customer_name,
        subdomain: migratedOrg.subdomain,
        name: migratedOrg.org_name,
        department: migratedOrg.department,
        migrated: true,
        url: `https://${migratedOrg.subdomain}.${process.env.DOMAIN_BASE || 'yourdomain.com'}`
      }
    });

  } catch (error) {
    logger.error('Admin API: Organization migration failed', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/admin/subdomains/:subdomain/organization
 * Get organization by subdomain (for routing verification)
 */
router.get('/subdomains/:subdomain/organization', async (req, res) => {
  try {
    const { subdomain } = req.params;

    const orchestrator = req.app.locals.orchestrator;
    const store = orchestrator.services.get('store');
    const cache = orchestrator.services.get('cache');

    const multiOrgService = new MultiOrgService(store, cache);
    const organization = await multiOrgService.getOrganizationBySubdomain(subdomain);

    if (!organization) {
      return res.status(404).json({
        success: false,
        error: 'Organization not found for subdomain'
      });
    }

    res.json({
      success: true,
      organization: {
        org_id: organization._key,
        customer_name: organization.customer_name,
        subdomain: organization.subdomain,
        name: organization.org_name,
        department: organization.department,
        status: organization.status,
        url: `https://${organization.subdomain}.${process.env.DOMAIN_BASE || 'yourdomain.com'}`
      }
    });

  } catch (error) {
    logger.error('Admin API: Subdomain lookup failed', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/registry/cleanup
 * Remove fake/test org IDs from OrgRegistry
 */
router.post('/registry/cleanup', async (req, res) => {
  try {
    const { orgsToRemove } = req.body;
    const orchestrator = router.orchestrator;

    if (!orchestrator?.orgRegistry) {
      return res.status(503).json({
        success: false,
        error: 'OrgRegistry not available'
      });
    }

    if (!Array.isArray(orgsToRemove) || orgsToRemove.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'orgsToRemove array is required'
      });
    }

    const results = [];
    for (const orgId of orgsToRemove) {
      try {
        const removed = await orchestrator.orgRegistry.unregisterOrg(orgId);
        results.push({ orgId, removed, error: null });
        logger.info(`Cleaned up org: ${orgId}`, { removed });
      } catch (err) {
        results.push({ orgId, removed: false, error: err.message });
        logger.warn(`Failed to clean up org: ${orgId}`, { error: err.message });
      }
    }

    res.json({
      success: true,
      cleaned: results.filter(r => r.removed).length,
      results
    });

  } catch (error) {
    logger.error('Registry cleanup failed', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/recipes/reload
 * Reload all recipes from disk (for development)
 */
router.post('/recipes/reload', async (req, res) => {
  try {
    const { getConfigLoader } = await import('../../services/metadata-analytics/runtime/ConfigLoader.js');
    const configLoader = getConfigLoader();
    await configLoader.reload();

    res.json({
      success: true,
      message: 'Recipes reloaded',
      recipeCount: configLoader.getAllRecipes().length
    });

  } catch (error) {
    logger.error('Recipe reload failed', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

export default (orchestrator) => {
  // Store orchestrator reference if needed
  router.orchestrator = orchestrator;
  return router;
};