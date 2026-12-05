// services/MultiOrgService.js
import { Logger } from '../utils/logger.js';
import { ValidationError, AppError } from '../utils/errors.js';

const logger = new Logger('MultiOrgService');

export class MultiOrgService {
  constructor(store, cache = null) {
    this.store = store;
    this.cache = cache;
  }

  /**
   * Create a new organization with descriptive subdomain
   */
  async createOrganization(data) {
    const {
      customer_name,
      department,
      org_name,
      salesforce_org_id,
      features = ['ai-analysis', 'workflows', 'salesforce-integration'],
      admin_contact
    } = data;

    // Validate required fields
    if (!customer_name || !department || !org_name) {
      throw new ValidationError('customer_name, department, and org_name are required');
    }

    // Generate unique subdomain
    const subdomain = `${customer_name}-${department}`.toLowerCase();

    // Validate subdomain format
    if (!/^[a-z0-9-]+$/.test(subdomain)) {
      throw new ValidationError('Subdomain must contain only lowercase letters, numbers, and hyphens');
    }

    // Check subdomain uniqueness
    const existing = await this.store.find('organizations', { subdomain });
    if (existing.length > 0) {
      throw new ValidationError(`Subdomain ${subdomain} already exists`);
    }

    // Generate unique org key
    const timestamp = Date.now();
    const orgKey = `org_${customer_name}_${department}_${timestamp}`;

    const organization = {
      _key: orgKey,
      customer_name,
      subdomain,
      org_name,
      org_description: data.org_description || `${org_name} - ${department} division`,
      department,
      salesforce_org_id: salesforce_org_id || null,
      parent_customer: customer_name,
      status: 'active',
      features,
      admin_contact: admin_contact || `admin@${customer_name}.com`,
      billing_account: customer_name,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      settings: {
        features,
        limits: this.getDefaultLimits(),
        multi_org: true,
        tenant_isolation: true
      },
      metadata: {
        creation_source: 'api',
        multi_org_enabled: true,
        subdomain_routing: true
      }
    };

    // Save to database
    await this.store.save('organizations', organization);

    logger.info('Organization created successfully', {
      orgKey,
      subdomain,
      customer_name,
      department
    });

    // Clear relevant caches
    if (this.cache) {
      await this.cache.del(`customer:${customer_name}:orgs`);
      await this.cache.del(`subdomain:${subdomain}:org`);
    }

    return organization;
  }

  /**
   * Get organization by subdomain
   */
  async getOrganizationBySubdomain(subdomain) {
    if (!subdomain) {
      throw new ValidationError('Subdomain is required');
    }

    // Check cache first
    if (this.cache) {
      const cached = await this.cache.getJSON(`subdomain:${subdomain}:org`);
      if (cached) {
        return cached;
      }
    }

    // Query database
    const orgs = await this.store.find('organizations', { subdomain });
    if (orgs.length === 0) {
      return null;
    }

    const org = orgs[0];

    // Cache for 5 minutes
    if (this.cache) {
      await this.cache.setJSON(`subdomain:${subdomain}:org`, org, 300);
    }

    return org;
  }

  /**
   * Get all organizations for a customer
   */
  async getOrganizationsByCustomer(customer_name) {
    if (!customer_name) {
      throw new ValidationError('Customer name is required');
    }

    // Check cache first
    if (this.cache) {
      const cached = await this.cache.getJSON(`customer:${customer_name}:orgs`);
      if (cached) {
        return cached;
      }
    }

    // Query database
    const orgs = await this.store.find('organizations', { parent_customer: customer_name });

    // Sort by creation date
    orgs.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

    // Cache for 2 minutes
    if (this.cache) {
      await this.cache.setJSON(`customer:${customer_name}:orgs`, orgs, 120);
    }

    return orgs;
  }

  /**
   * Update organization
   */
  async updateOrganization(orgKey, updates) {
    const org = await this.store.get('organizations', orgKey);
    if (!org) {
      throw new ValidationError(`Organization ${orgKey} not found`);
    }

    // Prevent subdomain changes that would break routing
    if (updates.subdomain && updates.subdomain !== org.subdomain) {
      throw new ValidationError('Subdomain cannot be changed after creation');
    }

    const updatedOrg = {
      ...org,
      ...updates,
      updated_at: new Date().toISOString()
    };

    await this.store.update('organizations', orgKey, updatedOrg);

    // Clear caches
    if (this.cache) {
      await this.cache.del(`customer:${org.parent_customer}:orgs`);
      await this.cache.del(`subdomain:${org.subdomain}:org`);
      await this.cache.del(`org:${orgKey}:context`);
    }

    logger.info('Organization updated', { orgKey, updates: Object.keys(updates) });

    return updatedOrg;
  }

  /**
   * Delete organization (soft delete)
   */
  async deleteOrganization(orgKey) {
    const org = await this.store.get('organizations', orgKey);
    if (!org) {
      throw new ValidationError(`Organization ${orgKey} not found`);
    }

    // Soft delete by setting status to inactive
    const updatedOrg = {
      ...org,
      status: 'inactive',
      deleted_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    await this.store.update('organizations', orgKey, updatedOrg);

    // Clear caches
    if (this.cache) {
      await this.cache.del(`customer:${org.parent_customer}:orgs`);
      await this.cache.del(`subdomain:${org.subdomain}:org`);
      await this.cache.del(`org:${orgKey}:context`);
    }

    logger.info('Organization deleted (soft)', { orgKey, subdomain: org.subdomain });

    return updatedOrg;
  }

  /**
   * Generate customer summary with all organizations
   */
  async getCustomerSummary(customer_name) {
    const organizations = await this.getOrganizationsByCustomer(customer_name);

    const summary = {
      customer_name,
      total_organizations: organizations.length,
      active_organizations: organizations.filter(org => org.status === 'active').length,
      organizations: organizations.map(org => ({
        org_id: org._key,
        subdomain: org.subdomain,
        name: org.org_name,
        department: org.department,
        status: org.status,
        url: `https://${org.subdomain}.${process.env.DOMAIN_BASE || 'yourdomain.com'}`,
        salesforce_connected: !!org.salesforce_org_id,
        created_at: org.created_at
      })),
      created_at: organizations.length > 0 ? organizations[0].created_at : null,
      last_updated: organizations.length > 0 ?
        Math.max(...organizations.map(org => new Date(org.updated_at).getTime())) : null
    };

    return summary;
  }

  /**
   * Validate subdomain availability
   */
  async validateSubdomain(customer_name, department) {
    const subdomain = `${customer_name}-${department}`.toLowerCase();

    // Check format
    if (!/^[a-z0-9-]+$/.test(subdomain)) {
      return {
        valid: false,
        subdomain,
        reason: 'Subdomain must contain only lowercase letters, numbers, and hyphens'
      };
    }

    // Check length
    if (subdomain.length < 3 || subdomain.length > 63) {
      return {
        valid: false,
        subdomain,
        reason: 'Subdomain must be between 3 and 63 characters'
      };
    }

    // Check uniqueness
    const existing = await this.getOrganizationBySubdomain(subdomain);
    if (existing) {
      return {
        valid: false,
        subdomain,
        reason: 'Subdomain already exists'
      };
    }

    return {
      valid: true,
      subdomain,
      url: `https://${subdomain}.${process.env.DOMAIN_BASE || 'yourdomain.com'}`
    };
  }

  /**
   * Get default limits for new organizations
   */
  getDefaultLimits() {
    return {
      maxApiCallsPerHour: 1000,
      maxUsersPerOrg: 100,
      maxStorageGB: 10,
      maxSessionsPerUser: 5,
      maxWorkflowsPerOrg: 500,
      maxSalesforceConnections: 1
    };
  }

  /**
   * Migrate existing single-org customer to multi-org
   */
  async migrateToMultiOrg(existingOrgKey, customer_name) {
    const existingOrg = await this.store.get('organizations', existingOrgKey);
    if (!existingOrg) {
      throw new ValidationError(`Organization ${existingOrgKey} not found`);
    }

    // Update existing org to multi-org format
    const updatedOrg = {
      ...existingOrg,
      customer_name,
      subdomain: `${customer_name}-main`,
      parent_customer: customer_name,
      department: 'main',
      updated_at: new Date().toISOString(),
      settings: {
        ...existingOrg.settings,
        multi_org: true,
        tenant_isolation: true
      },
      metadata: {
        ...existingOrg.metadata,
        migrated_to_multi_org: true,
        migration_date: new Date().toISOString()
      }
    };

    await this.store.update('organizations', existingOrgKey, updatedOrg);

    // Clear caches
    if (this.cache) {
      await this.cache.del(`customer:${customer_name}:orgs`);
      await this.cache.del(`subdomain:${customer_name}-main:org`);
      await this.cache.del(`org:${existingOrgKey}:context`);
    }

    logger.info('Organization migrated to multi-org', {
      orgKey: existingOrgKey,
      customer_name,
      subdomain: `${customer_name}-main`
    });

    return updatedOrg;
  }
}

export default MultiOrgService;