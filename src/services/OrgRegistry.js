// src/services/OrgRegistry.js
import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';

export class OrgRegistry extends EventEmitter {
  constructor(redisClient, config = {}) {
    super();
    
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
    this.logger.info('Initializing Organization Registry with Redis persistence...');
    
    try {
      if (!this.redisClient) {
        throw new Error('Redis client required for org registry');
      }
      
      // Test Redis connection
      await this.redisClient.ping();
      
      // Load existing registry data from Redis
      await this.loadFromRedis();
      
      this.initialized = true;
      this.logger.info('Organization Registry initialized with Redis persistence');
      
    } catch (error) {
      this.logger.error('Failed to initialize org registry:', error);
      throw error;
    }
  }
  
  /**
   * Load registry data from Redis
   */
  async loadFromRedis() {
    try {
      const stats = await this.getStats();
      this.logger.info(`Loaded org registry from Redis: ${stats.totalOrgs} orgs`);
    } catch (error) {
      this.logger.warn('No existing registry data in Redis, starting fresh');
    }
  }
  
  /**
   * Register an inbound org (server-connected via .env)
   * Preserves existing data (like customerName) if org already exists
   */
  async registerInboundOrg(orgId, connectionData = {}) {
    this.logger.info(`Registering inbound org: ${orgId}`);

    const orgKey = `${this.config.keyPrefix}:inbound:${orgId}`;

    // Check if org already exists and preserve existing data
    let existingData = {};
    try {
      const existing = await this.redisClient.get(orgKey);
      if (existing) {
        existingData = JSON.parse(existing);
        this.logger.info(`Preserving existing org data for ${orgId} (customerName: ${existingData.customerName})`);
      }
    } catch (e) {
      this.logger.warn(`Could not read existing org data for ${orgId}:`, e.message);
    }

    // Merge: existing data first, then new data (but preserve name and customerName if they exist)
    const orgInfo = {
      orgId,
      type: 'inbound',
      connectionType: 'server_managed',
      registeredAt: existingData.registeredAt || new Date().toISOString(),
      isActive: true,
      ...existingData,
      ...connectionData,
      // Always preserve name and customerName if they were set
      name: existingData.name || connectionData.name,
      customerName: existingData.customerName || connectionData.customerName
    };

    // Store in Redis
    await this.redisClient.set(orgKey, JSON.stringify(orgInfo)); // No expiry
    
    // Set default policy for inbound orgs
    await this.setOrgPolicy(orgId, {
      cacheStrategy: 'full',
      ingestionEnabled: true,
      businessServiceCache: true,
      contextCache: true
    });
    
    this.emit('org:registered', { orgId, type: 'inbound', orgInfo });
    return orgInfo;
  }
  
  /**
   * Register an outbound org (client-initiated connection)
   */
  async registerOutboundOrg(orgId, connectionData = {}) {
    this.logger.info(`Registering outbound org: ${orgId}`);
    
    const orgInfo = {
      orgId,
      type: 'outbound', 
      connectionType: 'client_initiated',
      registeredAt: new Date().toISOString(),
      isActive: true,
      ...connectionData
    };
    
    // Store in Redis
    const orgKey = `${this.config.keyPrefix}:outbound:${orgId}`;
    await this.redisClient.set(orgKey, JSON.stringify(orgInfo)); // No expiry
    
    // Set default policy for outbound orgs
    await this.setOrgPolicy(orgId, {
      cacheStrategy: 'minimal',
      ingestionEnabled: false,
      businessServiceCache: false,
      contextCache: true
    });
    
    this.emit('org:registered', { orgId, type: 'outbound', orgInfo });
    return orgInfo;
  }
  
  /**
   * Get org type (inbound/outbound)
   */
  async getOrgType(orgId) {
    const inboundKey = `${this.config.keyPrefix}:inbound:${orgId}`;
    const outboundKey = `${this.config.keyPrefix}:outbound:${orgId}`;
    
    const [inboundExists, outboundExists] = await Promise.all([
      this.redisClient.exists(inboundKey),
      this.redisClient.exists(outboundKey)
    ]);
    
    if (inboundExists) return 'inbound';
    if (outboundExists) return 'outbound';
    return null;
  }
  
  /**
   * Get org info
   */
  async getOrgInfo(orgId) {
    const orgType = await this.getOrgType(orgId);
    if (!orgType) return null;
    
    const orgKey = `${this.config.keyPrefix}:${orgType}:${orgId}`;
    const orgData = await this.redisClient.get(orgKey);
    
    return orgData ? JSON.parse(orgData) : null;
  }
  
  /**
   * Check if org is registered
   */
  async isRegistered(orgId) {
    const orgType = await this.getOrgType(orgId);
    return orgType !== null;
  }
  
  /**
   * Resolve org ID from request context
   */
  resolveOrgId(request) {
    // For now, use the request org ID
    // Later can add more sophisticated logic
    return request.orgId;
  }
  
  /**
   * Set org-specific policy
   */
  async setOrgPolicy(orgId, policy) {
    const policyKey = `${this.config.keyPrefix}:policies:${orgId}`;
    
    // Get existing policy
    let existingPolicy = {};
    try {
      const existing = await this.redisClient.get(policyKey);
      existingPolicy = existing ? JSON.parse(existing) : {};
    } catch (error) {
      this.logger.warn(`Error reading existing policy for ${orgId}:`, error);
    }
    
    // Merge policies
    const newPolicy = { 
      ...existingPolicy, 
      ...policy,
      updatedAt: new Date().toISOString()
    };
    
    // Store in Redis
    await this.redisClient.set(policyKey, JSON.stringify(newPolicy)); // No expiry
    
    this.emit('policy:updated', { orgId, policy: newPolicy });
    return newPolicy;
  }
  
  /**
   * Get org policy
   */
  async getOrgPolicy(orgId) {
    const policyKey = `${this.config.keyPrefix}:policies:${orgId}`;
    
    try {
      const policyData = await this.redisClient.get(policyKey);
      if (policyData) {
        return JSON.parse(policyData);
      }
    } catch (error) {
      this.logger.warn(`Error reading policy for ${orgId}:`, error);
    }
    
    // Default policy
    return {
      cacheStrategy: this.config.defaultCacheStrategy,
      ingestionEnabled: false,
      businessServiceCache: false,
      contextCache: true
    };
  }
  
  /**
   * Get cache strategy for org
   */
  async getCacheStrategy(orgId) {
    const policy = await this.getOrgPolicy(orgId);
    return policy.cacheStrategy;
  }
  
  /**
   * Check if ingestion is enabled for org
   */
  async isIngestionEnabled(orgId) {
    const policy = await this.getOrgPolicy(orgId);
    return policy.ingestionEnabled === true;
  }
  
  /**
   * Check if business service cache is enabled
   */
  async isBusinessServiceCacheEnabled(orgId) {
    const policy = await this.getOrgPolicy(orgId);
    return policy.businessServiceCache === true;
  }
  
  /**
   * Check if context cache is enabled
   */
  async isContextCacheEnabled(orgId) {
    const policy = await this.getOrgPolicy(orgId);
    return policy.contextCache === true;
  }
  
  /**
   * Get all registered orgs
   */
  async getAllOrgs() {
    const inboundPattern = `${this.config.keyPrefix}:inbound:*`;
    const outboundPattern = `${this.config.keyPrefix}:outbound:*`;
    
    const [inboundKeys, outboundKeys] = await Promise.all([
      this.redisClient.keys(inboundPattern),
      this.redisClient.keys(outboundPattern)
    ]);
    
    // Get org data
    const inboundData = await Promise.all(
      inboundKeys.map(async key => {
        const data = await this.redisClient.get(key);
        return data ? JSON.parse(data) : null;
      })
    );
    
    const outboundData = await Promise.all(
      outboundKeys.map(async key => {
        const data = await this.redisClient.get(key);
        return data ? JSON.parse(data) : null;
      })
    );
    
    return {
      inbound: inboundData.filter(Boolean),
      outbound: outboundData.filter(Boolean)
    };
  }

  /**
   * Get all orgs as flat array with isPrimary flag set
   * Primary org is stored in Redis, defaults to first org if not set
   */
  async getAllOrgsWithPrimary() {
    const { inbound, outbound } = await this.getAllOrgs();

    // Combine all orgs, inbound first
    const allOrgs = [...inbound, ...outbound];

    // Get the stored primary org ID
    const primaryOrgId = await this.getPrimaryOrgId();

    // Mark the primary org (or first if no primary set)
    return allOrgs.map((org, index) => ({
      ...org,
      isPrimary: primaryOrgId ? org.orgId === primaryOrgId : index === 0
    }));
  }

  /**
   * Get the primary org ID from Redis
   */
  async getPrimaryOrgId() {
    try {
      const key = `${this.config.keyPrefix}:primary`;
      return await this.redisClient.get(key);
    } catch (e) {
      this.logger.warn('Failed to get primary org ID:', e.message);
      return null;
    }
  }

  /**
   * Set an org as the primary org
   */
  async setAsPrimary(orgId) {
    // Verify org exists
    const orgInfo = await this.getOrgInfo(orgId);
    if (!orgInfo) {
      throw new Error(`Org not found: ${orgId}`);
    }

    // Store primary org ID in Redis
    const key = `${this.config.keyPrefix}:primary`;
    await this.redisClient.set(key, orgId);

    this.logger.info(`Set org ${orgId} as primary`);
    this.emit('org:primary:changed', { orgId, orgInfo });

    return { ...orgInfo, isPrimary: true };
  }

  /**
   * Get registry statistics
   */
  async getStats() {
    const inboundPattern = `${this.config.keyPrefix}:inbound:*`;
    const outboundPattern = `${this.config.keyPrefix}:outbound:*`;
    const policyPattern = `${this.config.keyPrefix}:policies:*`;
    
    const [inboundKeys, outboundKeys, policyKeys] = await Promise.all([
      this.redisClient.keys(inboundPattern),
      this.redisClient.keys(outboundPattern), 
      this.redisClient.keys(policyPattern)
    ]);
    
    return {
      totalOrgs: inboundKeys.length + outboundKeys.length,
      inboundOrgs: inboundKeys.length,
      outboundOrgs: outboundKeys.length,
      activePolicies: policyKeys.length
    };
  }
  
  /**
   * Remove org from registry
   */
  async unregisterOrg(orgId) {
    const orgType = await this.getOrgType(orgId);
    if (!orgType) return false;
    
    this.logger.info(`Unregistering ${orgType} org: ${orgId}`);
    
    const orgKey = `${this.config.keyPrefix}:${orgType}:${orgId}`;
    const policyKey = `${this.config.keyPrefix}:policies:${orgId}`;
    
    await Promise.all([
      this.redisClient.del(orgKey),
      this.redisClient.del(policyKey)
    ]);
    
    this.emit('org:unregistered', { orgId, type: orgType });
    return true;
  }
  
  /**
   * Auto-register org if not exists (for outbound scenarios)
   */
  async autoRegisterOrg(orgId, connectionData = {}) {
    if (await this.isRegistered(orgId)) {
      return await this.getOrgInfo(orgId);
    }

    // Auto-register as outbound org
    this.logger.info(`Auto-registering outbound org: ${orgId}`);
    return await this.registerOutboundOrg(orgId, {
      ...connectionData,
      autoRegistered: true
    });
  }

  // ===========================================
  // LICENSING & TIER MANAGEMENT
  // ===========================================

  /**
   * Set tier/license for an org
   * @param {string} orgId - Organization ID
   * @param {string} tier - Tier: 'free', 'trial', 'professional', 'enterprise', 'unlimited'
   * @param {string} licenseType - Optional license type for more granular control
   */
  async setOrgTier(orgId, tier, licenseType = null) {
    const orgInfo = await this.getOrgInfo(orgId);
    if (!orgInfo) {
      this.logger.warn(`Cannot set tier - org not found: ${orgId}`);
      return null;
    }

    const orgType = await this.getOrgType(orgId);
    const orgKey = `${this.config.keyPrefix}:${orgType}:${orgId}`;

    const updatedInfo = {
      ...orgInfo,
      tier: tier,
      licenseType: licenseType || tier,
      tierUpdatedAt: new Date().toISOString()
    };

    await this.redisClient.set(orgKey, JSON.stringify(updatedInfo));
    this.logger.info(`Set tier for org ${orgId}: ${tier}`);
    this.emit('org:tier:updated', { orgId, tier, licenseType });

    return updatedInfo;
  }

  /**
   * Get tier for an org
   * Falls back to customer tier if org tier not set
   */
  async getOrgTier(orgId) {
    const orgInfo = await this.getOrgInfo(orgId);

    if (orgInfo?.tier) {
      return orgInfo.tier;
    }

    // Fallback to customer tier if org has customerName
    if (orgInfo?.customerName) {
      const customerTier = await this.getCustomerTier(orgInfo.customerName);
      if (customerTier) {
        return customerTier;
      }
    }

    // Default to 'free'
    return 'free';
  }

  /**
   * Register or update a customer with default tier
   * @param {string} customerName - Customer identifier
   * @param {object} data - Customer data including tier
   */
  async registerCustomer(customerName, data = {}) {
    const customerKey = `${this.config.keyPrefix}:customer:${customerName}`;

    let existingData = {};
    try {
      const existing = await this.redisClient.get(customerKey);
      if (existing) {
        existingData = JSON.parse(existing);
      }
    } catch (e) {
      // Ignore - new customer
    }

    const customerInfo = {
      customerName,
      registeredAt: existingData.registeredAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...existingData,
      ...data
    };

    await this.redisClient.set(customerKey, JSON.stringify(customerInfo));
    this.logger.info(`Registered customer: ${customerName} with tier: ${customerInfo.tier || 'free'}`);
    this.emit('customer:registered', { customerName, customerInfo });

    return customerInfo;
  }

  /**
   * Get customer info
   */
  async getCustomerInfo(customerName) {
    const customerKey = `${this.config.keyPrefix}:customer:${customerName}`;

    try {
      const data = await this.redisClient.get(customerKey);
      return data ? JSON.parse(data) : null;
    } catch (error) {
      this.logger.warn(`Error reading customer info for ${customerName}:`, error);
      return null;
    }
  }

  /**
   * Get customer default tier
   */
  async getCustomerTier(customerName) {
    const customerInfo = await this.getCustomerInfo(customerName);
    return customerInfo?.tier || null;
  }

  /**
   * Set customer default tier
   */
  async setCustomerTier(customerName, tier) {
    return this.registerCustomer(customerName, { tier });
  }

  /**
   * Get all customers
   */
  async getAllCustomers() {
    const pattern = `${this.config.keyPrefix}:customer:*`;
    const keys = await this.redisClient.keys(pattern);

    const customers = await Promise.all(
      keys.map(async key => {
        const data = await this.redisClient.get(key);
        return data ? JSON.parse(data) : null;
      })
    );

    return customers.filter(Boolean);
  }

  // ===========================================
  // GLOBAL PREMIUM GATING CONTROL
  // ===========================================

  /**
   * Enable or disable premium gating globally
   * When disabled, all premium features are accessible to everyone
   * @param {boolean} enabled - true to enforce premium checks, false to disable
   */
  async setPremiumGatingEnabled(enabled) {
    const settingKey = `${this.config.keyPrefix}:settings:premiumGating`;
    const setting = {
      enabled: enabled,
      updatedAt: new Date().toISOString()
    };

    await this.redisClient.set(settingKey, JSON.stringify(setting));
    this.logger.info(`Premium gating ${enabled ? 'ENABLED' : 'DISABLED'} globally`);
    this.emit('settings:premiumGating:updated', { enabled });

    return setting;
  }

  /**
   * Check if premium gating is enabled globally
   * Defaults to true (premium checks enforced) if not set
   */
  async isPremiumGatingEnabled() {
    const settingKey = `${this.config.keyPrefix}:settings:premiumGating`;

    try {
      const data = await this.redisClient.get(settingKey);
      if (data) {
        const setting = JSON.parse(data);
        return setting.enabled !== false; // Default to true if not explicitly false
      }
    } catch (error) {
      this.logger.warn('Error reading premium gating setting:', error);
    }

    // Default to enabled (enforce premium checks)
    return true;
  }

  /**
   * Get all global settings
   */
  async getGlobalSettings() {
    const premiumEnabled = await this.isPremiumGatingEnabled();

    return {
      premiumGatingEnabled: premiumEnabled
    };
  }

  // ===========================================
  // UNLOCK MODE (DEMO/TRIAL BYPASS)
  // ===========================================

  /**
   * Set unlock mode for an org
   * @param {string} orgId - Organization ID
   * @param {string} mode - 'production' | 'demo' | 'trial'
   */
  async setOrgUnlockMode(orgId, mode) {
    const validModes = ['production', 'demo', 'trial'];
    if (!validModes.includes(mode)) {
      this.logger.warn(`Invalid unlock mode: ${mode}. Must be one of: ${validModes.join(', ')}`);
      return null;
    }

    const orgInfo = await this.getOrgInfo(orgId);
    if (!orgInfo) {
      this.logger.warn(`Cannot set unlock mode - org not found: ${orgId}`);
      return null;
    }

    const orgType = await this.getOrgType(orgId);
    const orgKey = `${this.config.keyPrefix}:${orgType}:${orgId}`;

    const updatedInfo = {
      ...orgInfo,
      unlockMode: mode,
      unlockModeUpdatedAt: new Date().toISOString()
    };

    await this.redisClient.set(orgKey, JSON.stringify(updatedInfo));
    this.logger.info(`Set unlock mode for org ${orgId}: ${mode}`);
    this.emit('org:unlockMode:updated', { orgId, mode });

    return updatedInfo;
  }

  /**
   * Get unlock mode for an org (org-specific only, no fallback)
   */
  async getOrgUnlockMode(orgId) {
    const orgInfo = await this.getOrgInfo(orgId);
    return orgInfo?.unlockMode || null;
  }

  /**
   * Set unlock mode for a customer (applies to all their orgs unless overridden)
   * @param {string} customerName - Customer identifier
   * @param {string} mode - 'production' | 'demo' | 'trial'
   */
  async setCustomerUnlockMode(customerName, mode) {
    const validModes = ['production', 'demo', 'trial'];
    if (!validModes.includes(mode)) {
      this.logger.warn(`Invalid unlock mode: ${mode}. Must be one of: ${validModes.join(', ')}`);
      return null;
    }

    return this.registerCustomer(customerName, { unlockMode: mode });
  }

  /**
   * Get unlock mode for a customer
   */
  async getCustomerUnlockMode(customerName) {
    const customerInfo = await this.getCustomerInfo(customerName);
    return customerInfo?.unlockMode || null;
  }

  /**
   * Get effective unlock mode for an org
   * Checks: org unlockMode → customer unlockMode → 'production' (default)
   */
  async getEffectiveUnlockMode(orgId) {
    // Check org-specific unlock mode first
    const orgUnlockMode = await this.getOrgUnlockMode(orgId);
    if (orgUnlockMode) {
      return orgUnlockMode;
    }

    // Fallback to customer unlock mode
    const orgInfo = await this.getOrgInfo(orgId);
    if (orgInfo?.customerName) {
      const customerUnlockMode = await this.getCustomerUnlockMode(orgInfo.customerName);
      if (customerUnlockMode) {
        return customerUnlockMode;
      }
    }

    // Default to production (enforce tier checks)
    return 'production';
  }

  // ===========================================
  // INTENT MODE MANAGEMENT
  // ===========================================

  /**
   * Set intent mode for an org
   * Intent modes define how an org is partitioned within a customer:
   * - 'default': Standard single-org or homogeneous customer
   * - 'homogeneous': Split by region (same domain, cross-org patterns)
   * - 'heterogeneous': Split by business domain (different KPIs)
   * - 'acquisition': Acquired company (legacy handling)
   *
   * @param {string} orgId - Organization ID
   * @param {string} intentMode - Intent mode
   * @param {object} config - Optional mode configuration
   */
  async setOrgIntentMode(orgId, intentMode, config = {}) {
    const validModes = ['default', 'homogeneous', 'heterogeneous', 'acquisition'];
    if (!validModes.includes(intentMode)) {
      this.logger.warn(`Invalid intent mode: ${intentMode}. Must be one of: ${validModes.join(', ')}`);
      return null;
    }

    const orgInfo = await this.getOrgInfo(orgId);
    if (!orgInfo) {
      this.logger.warn(`Cannot set intent mode - org not found: ${orgId}`);
      return null;
    }

    const orgType = await this.getOrgType(orgId);
    const orgKey = `${this.config.keyPrefix}:${orgType}:${orgId}`;

    const updatedInfo = {
      ...orgInfo,
      intentMode,
      intentModeConfig: config,
      intentModeUpdatedAt: new Date().toISOString()
    };

    await this.redisClient.set(orgKey, JSON.stringify(updatedInfo));
    this.logger.info(`Set intent mode for org ${orgId}: ${intentMode}`);
    this.emit('org:intentMode:updated', { orgId, intentMode, config });

    return updatedInfo;
  }

  /**
   * Get intent mode for an org
   * @param {string} orgId - Organization ID
   * @returns {string} Intent mode ('default' if not set)
   */
  async getOrgIntentMode(orgId) {
    const orgInfo = await this.getOrgInfo(orgId);
    return orgInfo?.intentMode || 'default';
  }

  /**
   * Get intent mode config for an org
   * @param {string} orgId - Organization ID
   * @returns {object|null} Intent mode configuration
   */
  async getOrgIntentModeConfig(orgId) {
    const orgInfo = await this.getOrgInfo(orgId);
    return orgInfo?.intentModeConfig || null;
  }

  /**
   * Get all orgs with a specific intent mode
   * Useful for cross-org operations (e.g., aggregate insights for homogeneous orgs)
   *
   * @param {string} intentMode - Intent mode to filter by
   * @returns {Array} List of orgs with the specified intent mode
   */
  async getOrgsWithIntentMode(intentMode) {
    const { inbound, outbound } = await this.getAllOrgs();
    const allOrgs = [...inbound, ...outbound];

    return allOrgs.filter(org => {
      const orgMode = org.intentMode || 'default';
      return orgMode === intentMode;
    });
  }

  /**
   * Get all orgs for a customer with a specific intent mode
   *
   * @param {string} customerName - Customer name
   * @param {string} intentMode - Intent mode to filter by
   * @returns {Array} List of customer's orgs with the specified intent mode
   */
  async getCustomerOrgsWithIntentMode(customerName, intentMode) {
    const { inbound, outbound } = await this.getAllOrgs();
    const allOrgs = [...inbound, ...outbound];

    return allOrgs.filter(org => {
      const isCustomerOrg = org.customerName === customerName;
      const orgMode = org.intentMode || 'default';
      return isCustomerOrg && orgMode === intentMode;
    });
  }
}