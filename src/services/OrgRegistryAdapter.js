/**
 * OrgRegistry → UniversalEntityRegistry Adapter
 *
 * Backward-compatible wrapper that uses UER under the hood
 * Keeps existing API identical - zero breaking changes
 */

import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';

export class OrgRegistryAdapter extends EventEmitter {
  constructor(entityRegistry, redisClient, config = {}) {
    super();

    this.entityRegistry = entityRegistry;
    this.redisClient = redisClient;
    this.config = {
      defaultCacheStrategy: 'minimal',
      keyPrefix: 'org_registry',
      ...config
    };

    this.logger = new Logger('OrgRegistry');
    this.initialized = false;
  }

  async initialize() {
    this.logger.info('Initializing Organization Registry (UER-backed)...');

    try {
      if (!this.entityRegistry) {
        throw new Error('UniversalEntityRegistry required');
      }

      // Ensure UER is initialized
      if (!this.entityRegistry.initialized) {
        await this.entityRegistry.initialize();
      }

      this.initialized = true;
      this.logger.info('✅ Organization Registry initialized (using UniversalEntityRegistry)');

    } catch (error) {
      this.logger.error('Failed to initialize org registry:', error);
      throw error;
    }
  }

  /**
   * Register inbound org (server-managed)
   */
  async registerInboundOrg(orgId, connectionData = {}) {
    this.logger.info(`Registering inbound org: ${orgId}`);

    try {
      // Check if org already exists
      let org = await this.entityRegistry.get('organization', `org:${orgId}`);

      if (org) {
        // Org exists - update it
        this.logger.info(`Organization ${orgId} already exists, updating...`);
        org = await this.entityRegistry.update('organization', `org:${orgId}`, {
          name: connectionData.name || org.name,
          status: 'active',
          tier: connectionData.tier || org.tier,
          metadata: {
            ...org.metadata,
            type: 'inbound',
            connectionType: 'server_managed',
            updatedAt: new Date().toISOString(),
            ...connectionData
          }
        });
      } else {
        // Org doesn't exist - create it
        org = await this.entityRegistry.create('organization', {
          id: `org:${orgId}`,
          name: connectionData.name || orgId,
          status: 'active',
          tier: connectionData.tier || 'enterprise',
          metadata: {
            type: 'inbound',
            connectionType: 'server_managed',
            registeredAt: new Date().toISOString(),
            ...connectionData
          }
        });
      }

      // Check if default policy exists
      let policy;
      try {
        policy = await this.entityRegistry.get('policy', `policy:org:${orgId}:default`);
      } catch (error) {
        // Policy doesn't exist
        policy = null;
      }

      if (!policy) {
        // Create default policy
        await this.entityRegistry.create('policy', {
          id: `policy:org:${orgId}:default`,
          policyType: 'caching',
          scope: 'organization',
          targetId: `org:${orgId}`,
          rules: {
            cacheStrategy: 'full',
            ingestionEnabled: true,
            businessServiceCache: true,
            contextCache: true
          },
          priority: 100
        });
      }

      const orgInfo = {
        orgId,
        type: 'inbound',
        connectionType: 'server_managed',
        registeredAt: org.createdAt || org.metadata?.registeredAt,
        isActive: true,
        ...connectionData
      };

      this.emit('org:registered', { orgId, type: 'inbound', orgInfo });
      return orgInfo;

    } catch (error) {
      this.logger.error(`Failed to register inbound org ${orgId}:`, error);
      throw error;
    }
  }

  /**
   * Register outbound org (client-initiated)
   */
  async registerOutboundOrg(orgId, connectionData = {}) {
    this.logger.info(`Registering outbound org: ${orgId}`);

    try {
      // Check if org already exists
      let org = await this.entityRegistry.get('organization', `org:${orgId}`);

      if (org) {
        // Org exists - update it
        this.logger.info(`Organization ${orgId} already exists, updating...`);
        org = await this.entityRegistry.update('organization', `org:${orgId}`, {
          name: connectionData.name || org.name,
          status: 'active',
          tier: connectionData.tier || org.tier,
          metadata: {
            ...org.metadata,
            type: 'outbound',
            connectionType: 'client_initiated',
            updatedAt: new Date().toISOString(),
            ...connectionData
          }
        });
      } else {
        // Org doesn't exist - create it
        org = await this.entityRegistry.create('organization', {
          id: `org:${orgId}`,
          name: connectionData.name || orgId,
          status: 'active',
          tier: connectionData.tier || 'starter',
          metadata: {
            type: 'outbound',
            connectionType: 'client_initiated',
            registeredAt: new Date().toISOString(),
            ...connectionData
          }
        });
      }

      // Check if default policy exists
      let policy;
      try {
        policy = await this.entityRegistry.get('policy', `policy:org:${orgId}:default`);
      } catch (error) {
        // Policy doesn't exist
        policy = null;
      }

      if (!policy) {
        // Create minimal policy for outbound
        await this.entityRegistry.create('policy', {
          id: `policy:org:${orgId}:default`,
          policyType: 'caching',
          scope: 'organization',
          targetId: `org:${orgId}`,
          rules: {
            cacheStrategy: 'minimal',
            ingestionEnabled: false,
            businessServiceCache: false,
            contextCache: true
          },
          priority: 100
        });
      }

      const orgInfo = {
        orgId,
        type: 'outbound',
        connectionType: 'client_initiated',
        registeredAt: org.createdAt || org.metadata?.registeredAt,
        isActive: true,
        ...connectionData
      };

      this.emit('org:registered', { orgId, type: 'outbound', orgInfo });
      return orgInfo;

    } catch (error) {
      this.logger.error(`Failed to register outbound org ${orgId}:`, error);
      throw error;
    }
  }

  /**
   * Get org type (inbound/outbound)
   */
  async getOrgType(orgId) {
    const org = await this.entityRegistry.get('organization', `org:${orgId}`);
    return org?.metadata?.type || null;
  }

  /**
   * Get org info
   */
  async getOrgInfo(orgId) {
    const org = await this.entityRegistry.get('organization', `org:${orgId}`);
    if (!org) return null;

    return {
      orgId,
      type: org.metadata?.type || 'unknown',
      connectionType: org.metadata?.connectionType || 'unknown',
      registeredAt: org.createdAt,
      isActive: org.status === 'active',
      name: org.name,
      tier: org.tier,
      ...org.metadata
    };
  }

  /**
   * Check if org is registered
   */
  async isRegistered(orgId) {
    const org = await this.entityRegistry.get('organization', `org:${orgId}`);
    return org !== null;
  }

  /**
   * Set org policy
   */
  async setOrgPolicy(orgId, policy) {
    const policyId = `policy:org:${orgId}:default`;

    try {
      // Try to update existing policy
      const existing = await this.entityRegistry.get('policy', policyId);
      if (existing) {
        await this.entityRegistry.update('policy', policyId, {
          rules: {
            ...existing.rules,
            ...policy
          }
        });
      } else {
        // Create new policy
        await this.entityRegistry.create('policy', {
          id: policyId,
          policyType: 'caching',
          scope: 'organization',
          targetId: `org:${orgId}`,
          rules: policy,
          priority: 100
        });
      }
    } catch (error) {
      this.logger.error(`Failed to set policy for org ${orgId}:`, error);
      throw error;
    }
  }

  /**
   * Get org policy
   */
  async getOrgPolicy(orgId) {
    const policies = await this.entityRegistry.getPolicies('organization', `org:${orgId}`);

    // Find the default caching policy
    const cachingPolicy = policies.find(p => p.policyType === 'caching');

    if (cachingPolicy) {
      return cachingPolicy.rules;
    }

    // Return defaults
    return {
      cacheStrategy: 'minimal',
      ingestionEnabled: false,
      businessServiceCache: false,
      contextCache: true
    };
  }

  /**
   * Get cache strategy
   */
  async getCacheStrategy(orgId) {
    const policy = await this.getOrgPolicy(orgId);
    return policy.cacheStrategy || 'minimal';
  }

  /**
   * Check if ingestion enabled
   */
  async isIngestionEnabled(orgId) {
    const policy = await this.getOrgPolicy(orgId);
    return policy.ingestionEnabled === true;
  }

  /**
   * Check if business service cache enabled
   */
  async isBusinessServiceCacheEnabled(orgId) {
    const policy = await this.getOrgPolicy(orgId);
    return policy.businessServiceCache === true;
  }

  /**
   * Check if context cache enabled
   */
  async isContextCacheEnabled(orgId) {
    const policy = await this.getOrgPolicy(orgId);
    return policy.contextCache !== false; // Default true
  }

  /**
   * Get all orgs
   * Returns orgs in backward-compatible format with inbound/outbound separation
   */
  async getAllOrgs() {
    const orgs = await this.entityRegistry.find('organization', {});

    const mappedOrgs = orgs.map(org => ({
      orgId: org.id.replace('org:', ''),
      type: org.metadata?.type || 'unknown',
      connectionType: org.metadata?.connectionType || 'unknown',
      registeredAt: org.createdAt,
      isActive: org.status === 'active',
      name: org.name,
      customerName: org.metadata?.customerName || org.metadata?.name || org.name,
      instanceUrl: org.metadata?.instanceUrl,
      orgName: org.name,
      tier: org.tier
    }));

    // Maintain backward compatibility: return object with inbound/outbound arrays
    return {
      inbound: mappedOrgs.filter(o => o.type === 'inbound'),
      outbound: mappedOrgs.filter(o => o.type === 'outbound')
    };
  }

  /**
   * Get all orgs as flat array with isPrimary flag set
   * Primary org is the first inbound org, or first outbound if no inbound
   */
  async getAllOrgsWithPrimary() {
    const { inbound, outbound } = await this.getAllOrgs();

    // Combine all orgs, inbound first
    const allOrgs = [...inbound, ...outbound];

    // Mark the first org as primary (prefer inbound)
    return allOrgs.map((org, index) => ({
      ...org,
      isPrimary: index === 0
    }));
  }

  /**
   * Get registry stats
   */
  async getStats() {
    const allOrgs = await this.getAllOrgs();

    // getAllOrgs now returns {inbound, outbound}, so flatten it
    const allOrgsArray = [...allOrgs.inbound, ...allOrgs.outbound];
    const active = allOrgsArray.filter(o => o.isActive);

    return {
      totalOrgs: allOrgsArray.length,
      inboundOrgs: allOrgs.inbound.length,
      outboundOrgs: allOrgs.outbound.length,
      activeOrgs: active.length,
      registryType: 'universal_entity_registry'
    };
  }

  /**
   * Unregister org
   */
  async unregisterOrg(orgId) {
    this.logger.info(`Unregistering org: ${orgId}`);

    try {
      // Delete org entity (will check dependencies)
      await this.entityRegistry.delete('organization', `org:${orgId}`);

      // Delete associated policies
      try {
        await this.entityRegistry.delete('policy', `policy:org:${orgId}:default`);
      } catch (error) {
        // Policy might not exist, that's ok
      }

      this.emit('org:unregistered', { orgId });
      return true;

    } catch (error) {
      this.logger.error(`Failed to unregister org ${orgId}:`, error);
      throw error;
    }
  }

  /**
   * Auto-register org (detects type)
   */
  async autoRegisterOrg(orgId, connectionData = {}) {
    // Default to inbound for server-managed orgs
    const isServerManaged = connectionData.serverManaged !== false;

    if (isServerManaged) {
      return this.registerInboundOrg(orgId, connectionData);
    } else {
      return this.registerOutboundOrg(orgId, connectionData);
    }
  }
}
