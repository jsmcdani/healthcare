/**
 * Policy Evaluator for UniversalEntityRegistry
 *
 * Handles policy evaluation and inheritance:
 * - Global → Organization → Service → Instance
 * - Policy merging and override rules
 * - Policy evaluation in context
 */

export class PolicyEvaluator {
  constructor(registry) {
    this.registry = registry;

    // Policy type handlers
    this.policyHandlers = {
      caching: this._evaluateCachingPolicy.bind(this),
      security: this._evaluateSecurityPolicy.bind(this),
      feature: this._evaluateFeaturePolicy.bind(this),
      'rate-limit': this._evaluateRateLimitPolicy.bind(this),
      access: this._evaluateAccessPolicy.bind(this)
    };
  }

  /**
   * Get all policies for an entity (with inheritance)
   *
   * @param {string} entityType - Type of entity
   * @param {string} entityId - Entity ID
   * @returns {array} Policies (from most specific to most general)
   */
  async getPolicies(entityType, entityId) {
    const policies = [];

    try {
      // Get entity
      const entity = await this.registry.get(entityType, entityId);
      if (!entity) {
        return policies;
      }

      // Get entity-specific policies
      const entityPolicies = await this.registry.find('policy', {
        scope: entityType,
        targetId: entityId
      });
      policies.push(...entityPolicies);

      // Get parent policies based on entity type
      if (entityType === 'service' || entityType === 'agent') {
        // Services and agents can have org-level policies
        // For now, we'll look for a global org policy
        // In the future, we could store orgId on services/agents
        const orgPolicies = await this.registry.find('policy', {
          scope: 'organization'
        });
        policies.push(...orgPolicies);
      }

      // Get global policies
      const globalPolicies = await this.registry.find('policy', {
        scope: 'global'
      });
      policies.push(...globalPolicies);

      // Sort by priority (higher priority first)
      policies.sort((a, b) => (b.priority || 0) - (a.priority || 0));

      return policies;

    } catch (error) {
      console.error(`Failed to get policies for ${entityType} ${entityId}:`, error);
      return [];
    }
  }

  /**
   * Evaluate a policy in a context
   *
   * @param {string} policyType - Type of policy
   * @param {object} context - Evaluation context
   * @returns {object} Policy evaluation result
   */
  async evaluate(policyType, context) {
    const handler = this.policyHandlers[policyType];
    if (!handler) {
      throw new Error(`Unknown policy type: ${policyType}`);
    }

    try {
      // Get applicable policies
      const policies = await this._getApplicablePolicies(policyType, context);

      // Merge policies (most specific overrides more general)
      const mergedPolicy = this._mergePolicies(policies);

      // Evaluate merged policy
      const result = await handler(mergedPolicy, context);

      return {
        allowed: result.allowed !== false,
        policy: mergedPolicy,
        rules: result.rules || {},
        reason: result.reason,
        metadata: result.metadata || {}
      };

    } catch (error) {
      console.error(`Failed to evaluate ${policyType} policy:`, error);
      return {
        allowed: false,
        reason: `Policy evaluation error: ${error.message}`,
        metadata: { error: error.message }
      };
    }
  }

  /**
   * Check if an entity inherits from another entity
   *
   * @param {string} parentId - Parent entity ID
   * @param {string} childId - Child entity ID
   * @returns {boolean} True if child inherits from parent
   */
  async checkInheritance(parentId, childId) {
    try {
      // Query inheritance edges in ArangoDB
      const query = `
        FOR v, e, p IN 0..10 OUTBOUND @parentId registry_policy_inheritance
          FILTER v._id == @childId
          RETURN p
      `;

      const cursor = await this.registry.arangoStorage.db.query(query, {
        parentId,
        childId
      });

      const paths = await cursor.all();
      return paths.length > 0;

    } catch (error) {
      console.error('Failed to check inheritance:', error);
      return false;
    }
  }

  // Private helper methods

  async _getApplicablePolicies(policyType, context) {
    const policies = [];

    try {
      // Get all policies of this type
      const allPolicies = await this.registry.find('policy', { policyType });

      // Filter by scope and context
      for (const policy of allPolicies) {
        if (this._isPolicyApplicable(policy, context)) {
          policies.push(policy);
        }
      }

      // Sort by priority (higher first)
      policies.sort((a, b) => (b.priority || 0) - (a.priority || 0));

      return policies;

    } catch (error) {
      console.error('Failed to get applicable policies:', error);
      return [];
    }
  }

  _isPolicyApplicable(policy, context) {
    // Global policies always apply
    if (policy.scope === 'global') {
      return true;
    }

    // Organization policies
    if (policy.scope === 'organization' && context.orgId === policy.targetId) {
      return true;
    }

    // Service policies
    if (policy.scope === 'service' && context.serviceId === policy.targetId) {
      return true;
    }

    // Agent policies
    if (policy.scope === 'agent' && context.agentId === policy.targetId) {
      return true;
    }

    // User policies
    if (policy.scope === 'user' && context.userId === policy.targetId) {
      return true;
    }

    return false;
  }

  _mergePolicies(policies) {
    if (policies.length === 0) {
      return { rules: {} };
    }

    // Start with lowest priority (last in sorted array)
    const merged = { rules: {} };

    // Apply policies from lowest to highest priority
    for (let i = policies.length - 1; i >= 0; i--) {
      const policy = policies[i];

      // Merge rules (higher priority overrides)
      merged.rules = {
        ...merged.rules,
        ...policy.rules
      };

      // Keep highest priority metadata
      if (!merged.priority || policy.priority > merged.priority) {
        merged.id = policy.id;
        merged.policyType = policy.policyType;
        merged.scope = policy.scope;
        merged.targetId = policy.targetId;
        merged.priority = policy.priority || 0;
      }
    }

    return merged;
  }

  // Policy type evaluators

  _evaluateCachingPolicy(policy, context) {
    const rules = policy.rules || {};

    // Default: caching enabled
    const enabled = rules.enabled !== false;
    const strategy = rules.strategy || 'default';
    const ttl = rules.ttl || 3600;

    // Check if specific service is disabled
    if (context.serviceId && rules.disabledServices?.includes(context.serviceId)) {
      return {
        allowed: false,
        reason: 'Caching disabled for this service',
        rules: { enabled: false }
      };
    }

    // Check for overrides
    let finalTTL = ttl;
    if (context.serviceId && rules.overrides?.[context.serviceId]) {
      finalTTL = rules.overrides[context.serviceId].ttl || ttl;
    }

    return {
      allowed: enabled,
      rules: {
        enabled,
        strategy,
        ttl: finalTTL
      },
      reason: enabled ? 'Caching allowed' : 'Caching disabled'
    };
  }

  _evaluateSecurityPolicy(policy, context) {
    const rules = policy.rules || {};

    // Check authentication requirements
    if (rules.requireAuth && !context.userId) {
      return {
        allowed: false,
        reason: 'Authentication required',
        rules: { requireAuth: true }
      };
    }

    // Check authorization (roles/permissions)
    if (rules.requiredRoles && context.userRoles) {
      const hasRole = rules.requiredRoles.some(role => context.userRoles.includes(role));
      if (!hasRole) {
        return {
          allowed: false,
          reason: `Required role not found: ${rules.requiredRoles.join(', ')}`,
          rules: { requiredRoles: rules.requiredRoles }
        };
      }
    }

    // Check IP whitelist
    if (rules.ipWhitelist && context.ipAddress) {
      if (!rules.ipWhitelist.includes(context.ipAddress)) {
        return {
          allowed: false,
          reason: 'IP address not whitelisted',
          rules: { ipWhitelist: rules.ipWhitelist }
        };
      }
    }

    return {
      allowed: true,
      reason: 'Security checks passed',
      rules
    };
  }

  _evaluateFeaturePolicy(policy, context) {
    const rules = policy.rules || {};

    // Check if feature is enabled
    const featureName = context.feature;
    if (!featureName) {
      return {
        allowed: false,
        reason: 'No feature specified',
        rules
      };
    }

    const enabled = rules[featureName] !== false;

    return {
      allowed: enabled,
      reason: enabled ? `Feature ${featureName} enabled` : `Feature ${featureName} disabled`,
      rules: {
        [featureName]: enabled
      }
    };
  }

  _evaluateRateLimitPolicy(policy, context) {
    const rules = policy.rules || {};

    // Default rate limits
    const limits = {
      requestsPerMinute: rules.requestsPerMinute || 60,
      requestsPerHour: rules.requestsPerHour || 1000,
      requestsPerDay: rules.requestsPerDay || 10000
    };

    // Check for specific entity limits
    if (context.entityId && rules.entityLimits?.[context.entityId]) {
      Object.assign(limits, rules.entityLimits[context.entityId]);
    }

    return {
      allowed: true,
      reason: 'Rate limit policy evaluated',
      rules: limits,
      metadata: {
        checkRateLimit: true,
        limits
      }
    };
  }

  _evaluateAccessPolicy(policy, context) {
    const rules = policy.rules || {};

    // Check if access is allowed
    const entityId = context.entityId;
    if (!entityId) {
      return {
        allowed: false,
        reason: 'No entity specified',
        rules
      };
    }

    // Check whitelist
    if (rules.whitelist && !rules.whitelist.includes(entityId)) {
      return {
        allowed: false,
        reason: 'Entity not in whitelist',
        rules: { whitelist: rules.whitelist }
      };
    }

    // Check blacklist
    if (rules.blacklist && rules.blacklist.includes(entityId)) {
      return {
        allowed: false,
        reason: 'Entity in blacklist',
        rules: { blacklist: rules.blacklist }
      };
    }

    return {
      allowed: true,
      reason: 'Access allowed',
      rules
    };
  }
}
