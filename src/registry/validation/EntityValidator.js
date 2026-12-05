/**
 * Entity Validator for UniversalEntityRegistry
 *
 * Validates entity data against schemas for each entity type
 */

export class EntityValidator {
  constructor() {
    this.schemas = {
      organization: {
        required: ['id', 'name', 'status'],
        optional: ['tier', 'connections', 'policies', 'metadata', 'createdAt', 'updatedAt'],
        validate: this._validateOrganization.bind(this)
      },
      service: {
        required: ['id', 'name', 'category'],
        optional: ['capabilities', 'dependencies', 'instances', 'config', 'policies', 'metadata', 'registeredBy', 'createdAt', 'updatedAt', 'status', 'health'],
        validate: this._validateService.bind(this)
      },
      agent: {
        required: ['id', 'name', 'agentType'],
        optional: ['model', 'capabilities', 'tools', 'dependencies', 'systemPrompt', 'status', 'conversationCount', 'lastActive', 'createdBy', 'registeredAt', 'metadata'],
        validate: this._validateAgent.bind(this)
      },
      capability: {
        required: ['id', 'name', 'category'],
        optional: ['providers', 'requires', 'schema', 'metadata', 'createdAt', 'updatedAt'],
        validate: this._validateCapability.bind(this)
      },
      policy: {
        required: ['id', 'policyType', 'scope', 'targetId', 'rules'],
        optional: ['priority', 'inheritsFrom', 'createdBy', 'createdAt', 'updatedAt', 'metadata'],
        validate: this._validatePolicy.bind(this)
      },
      connection: {
        required: ['id', 'connectionType', 'orgId', 'config'],
        optional: ['credentials', 'status', 'lastTested', 'lastSuccess', 'health', 'metadata', 'createdAt', 'updatedAt'],
        validate: this._validateConnection.bind(this)
      }
    };
  }

  /**
   * Validate entity data
   *
   * @param {string} entityType - Type of entity
   * @param {object} entityData - Entity data to validate
   * @returns {object} Validation result {valid: boolean, errors: array}
   */
  validate(entityType, entityData) {
    const schema = this.schemas[entityType];
    if (!schema) {
      return {
        valid: false,
        errors: [`Unknown entity type: ${entityType}`]
      };
    }

    const errors = [];

    // Check required fields
    for (const field of schema.required) {
      if (!(field in entityData) || entityData[field] === undefined || entityData[field] === null) {
        errors.push(`Missing required field: ${field}`);
      }
    }

    // Check for unknown fields
    const allAllowedFields = [...schema.required, ...schema.optional, 'type', '_key', '_id', '_rev'];
    for (const field of Object.keys(entityData)) {
      if (!allAllowedFields.includes(field)) {
        errors.push(`Unknown field: ${field}`);
      }
    }

    // Run entity-specific validation
    if (schema.validate) {
      const customErrors = schema.validate(entityData);
      errors.push(...customErrors);
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  // Entity-specific validators

  _validateOrganization(data) {
    const errors = [];

    // Validate status
    const validStatuses = ['active', 'inactive', 'suspended', 'trial'];
    if (data.status && !validStatuses.includes(data.status)) {
      errors.push(`Invalid status: ${data.status}. Must be one of: ${validStatuses.join(', ')}`);
    }

    // Validate tier
    const validTiers = ['free', 'starter', 'professional', 'enterprise'];
    if (data.tier && !validTiers.includes(data.tier)) {
      errors.push(`Invalid tier: ${data.tier}. Must be one of: ${validTiers.join(', ')}`);
    }

    // Validate connections
    if (data.connections && !Array.isArray(data.connections)) {
      errors.push('connections must be an array');
    }

    return errors;
  }

  _validateService(data) {
    const errors = [];

    // Validate category
    const validCategories = ['business', 'technical', 'integration', 'infrastructure'];
    if (data.category && !validCategories.includes(data.category)) {
      errors.push(`Invalid category: ${data.category}. Must be one of: ${validCategories.join(', ')}`);
    }

    // Validate capabilities
    if (data.capabilities) {
      if (!Array.isArray(data.capabilities)) {
        errors.push('capabilities must be an array');
      } else {
        for (const cap of data.capabilities) {
          if (typeof cap !== 'string') {
            errors.push('Each capability must be a string');
            break;
          }
        }
      }
    }

    // Validate dependencies
    if (data.dependencies) {
      if (typeof data.dependencies !== 'object') {
        errors.push('dependencies must be an object');
      } else {
        if (data.dependencies.services && !Array.isArray(data.dependencies.services)) {
          errors.push('dependencies.services must be an array');
        }
        if (data.dependencies.agents && !Array.isArray(data.dependencies.agents)) {
          errors.push('dependencies.agents must be an array');
        }
        if (data.dependencies.capabilities && !Array.isArray(data.dependencies.capabilities)) {
          errors.push('dependencies.capabilities must be an array');
        }
      }
    }

    // Validate instances
    if (data.instances) {
      if (!Array.isArray(data.instances)) {
        errors.push('instances must be an array');
      } else {
        for (const instance of data.instances) {
          if (!instance.instanceId) {
            errors.push('Each instance must have an instanceId');
          }
          if (instance.healthy !== undefined && typeof instance.healthy !== 'boolean') {
            errors.push('instance.healthy must be a boolean');
          }
        }
      }
    }

    return errors;
  }

  _validateAgent(data) {
    const errors = [];

    // Validate agentType
    const validTypes = ['claude', 'custom', 'llm', 'tool'];
    if (data.agentType && !validTypes.includes(data.agentType)) {
      errors.push(`Invalid agentType: ${data.agentType}. Must be one of: ${validTypes.join(', ')}`);
    }

    // Validate model
    if (data.model) {
      if (typeof data.model !== 'object') {
        errors.push('model must be an object');
      } else {
        if (!data.model.provider) {
          errors.push('model.provider is required');
        }
        if (!data.model.model) {
          errors.push('model.model is required');
        }
      }
    }

    // Validate capabilities
    if (data.capabilities) {
      if (!Array.isArray(data.capabilities)) {
        errors.push('capabilities must be an array');
      }
    }

    // Validate tools
    if (data.tools) {
      if (!Array.isArray(data.tools)) {
        errors.push('tools must be an array');
      } else {
        for (const tool of data.tools) {
          if (!tool.name) {
            errors.push('Each tool must have a name');
          }
          if (!tool.handler) {
            errors.push('Each tool must have a handler');
          }
        }
      }
    }

    // Validate status
    const validStatuses = ['active', 'paused', 'disabled', 'error'];
    if (data.status && !validStatuses.includes(data.status)) {
      errors.push(`Invalid status: ${data.status}. Must be one of: ${validStatuses.join(', ')}`);
    }

    return errors;
  }

  _validateCapability(data) {
    const errors = [];

    // Validate category
    if (data.category && typeof data.category !== 'string') {
      errors.push('category must be a string');
    }

    // Validate providers
    if (data.providers) {
      if (!Array.isArray(data.providers)) {
        errors.push('providers must be an array');
      } else {
        for (const provider of data.providers) {
          if (!provider.entityType || !provider.entityId) {
            errors.push('Each provider must have entityType and entityId');
            break;
          }
        }
      }
    }

    // Validate requires
    if (data.requires && !Array.isArray(data.requires)) {
      errors.push('requires must be an array');
    }

    // Validate schema
    if (data.schema) {
      if (typeof data.schema !== 'object') {
        errors.push('schema must be an object');
      } else {
        if (data.schema.input && typeof data.schema.input !== 'object') {
          errors.push('schema.input must be an object');
        }
        if (data.schema.output && typeof data.schema.output !== 'object') {
          errors.push('schema.output must be an object');
        }
      }
    }

    return errors;
  }

  _validatePolicy(data) {
    const errors = [];

    // Validate policyType
    const validTypes = ['caching', 'security', 'feature', 'rate-limit', 'access'];
    if (data.policyType && !validTypes.includes(data.policyType)) {
      errors.push(`Invalid policyType: ${data.policyType}. Must be one of: ${validTypes.join(', ')}`);
    }

    // Validate scope
    const validScopes = ['global', 'organization', 'service', 'agent', 'user'];
    if (data.scope && !validScopes.includes(data.scope)) {
      errors.push(`Invalid scope: ${data.scope}. Must be one of: ${validScopes.join(', ')}`);
    }

    // Validate targetId
    if (!data.targetId || typeof data.targetId !== 'string') {
      errors.push('targetId must be a non-empty string');
    }

    // Validate rules
    if (!data.rules || typeof data.rules !== 'object') {
      errors.push('rules must be an object');
    }

    // Validate priority
    if (data.priority !== undefined && typeof data.priority !== 'number') {
      errors.push('priority must be a number');
    }

    return errors;
  }

  _validateConnection(data) {
    const errors = [];

    // Validate connectionType
    const validTypes = ['salesforce', 'database', 'api', 'file', 'webhook'];
    if (data.connectionType && !validTypes.includes(data.connectionType)) {
      errors.push(`Invalid connectionType: ${data.connectionType}. Must be one of: ${validTypes.join(', ')}`);
    }

    // Validate orgId
    if (!data.orgId || typeof data.orgId !== 'string') {
      errors.push('orgId must be a non-empty string');
    }

    // Validate config
    if (!data.config || typeof data.config !== 'object') {
      errors.push('config must be an object');
    }

    // Validate status
    const validStatuses = ['active', 'testing', 'disabled', 'error'];
    if (data.status && !validStatuses.includes(data.status)) {
      errors.push(`Invalid status: ${data.status}. Must be one of: ${validStatuses.join(', ')}`);
    }

    // Validate credentials if present
    if (data.credentials) {
      if (typeof data.credentials !== 'object') {
        errors.push('credentials must be an object');
      } else if (!data.credentials.encrypted) {
        errors.push('credentials must be encrypted (encrypted: true)');
      }
    }

    return errors;
  }
}
