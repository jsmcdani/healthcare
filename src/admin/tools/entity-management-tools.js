/**
 * Entity Management Tools for Claude Admin Agent
 *
 * Universal entity registry tools - create services, agents, capabilities dynamically
 */

export const entityManagementTools = [
  {
    name: 'create_entity',
    description: 'Create any entity in the universal registry (service, agent, capability, policy, connection). This is the primary tool for dynamic platform extension.',
    input_schema: {
      type: 'object',
      properties: {
        entityType: {
          type: 'string',
          enum: ['organization', 'service', 'agent', 'capability', 'policy', 'connection'],
          description: 'Type of entity to create'
        },
        entityData: {
          type: 'object',
          description: 'Entity-specific data. Structure varies by entityType. See documentation for schemas.',
          properties: {
            // Common fields
            id: { type: 'string', description: 'Optional entity ID. Will be auto-generated if not provided.' },
            name: { type: 'string', description: 'Entity name (required for most types)' },
            description: { type: 'string', description: 'Entity description' },
            metadata: { type: 'object', description: 'Additional metadata' },
            tags: { type: 'array', items: { type: 'string' }, description: 'Tags for discovery' },

            // Service-specific
            category: { type: 'string', enum: ['business', 'technical', 'integration'], description: 'Service category' },
            capabilities: { type: 'array', items: { type: 'string' }, description: 'Capabilities this service provides' },
            dependencies: { type: 'object', description: 'Service dependencies' },
            config: { type: 'object', description: 'Service configuration' },

            // Agent-specific
            agentType: { type: 'string', enum: ['claude', 'custom', 'llm'], description: 'Agent type' },
            model: { type: 'object', description: 'LLM model configuration' },
            systemPrompt: { type: 'string', description: 'System prompt or path to prompt file' },
            tools: { type: 'array', description: 'Tools available to agent' },

            // Policy-specific
            policyType: { type: 'string', description: 'Policy type (caching, security, feature, rate-limit)' },
            scope: { type: 'string', enum: ['organization', 'service', 'agent', 'global'], description: 'Policy scope' },
            targetId: { type: 'string', description: 'Target entity ID' },
            rules: { type: 'object', description: 'Policy rules' },
            priority: { type: 'number', description: 'Policy priority (higher = more important)' },

            // Capability-specific
            providers: { type: 'array', description: 'Entities that provide this capability' },
            requires: { type: 'array', items: { type: 'string' }, description: 'Required capabilities' },
            schema: { type: 'object', description: 'Input/output schema' },

            // Connection-specific
            connectionType: { type: 'string', description: 'Connection type (salesforce, database, api)' },
            orgId: { type: 'string', description: 'Organization ID for this connection' },
            credentials: { type: 'object', description: 'Connection credentials (will be encrypted)' }
          }
        }
      },
      required: ['entityType', 'entityData']
    },
    handler: async (orchestrator, input) => {
      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        // Validate entity data
        const validation = validateEntityData(input.entityType, input.entityData);
        if (!validation.valid) {
          return {
            success: false,
            error: `Invalid entity data: ${validation.errors.join(', ')}`
          };
        }

        // Create entity
        const entity = await registry.create(input.entityType, {
          ...input.entityData,
          createdBy: input._actor || 'claude-admin-agent',
          createdAt: new Date().toISOString()
        });

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'create_entity',
          actor: input._actor || 'claude-admin-agent',
          resource: entity.id,
          resourceType: input.entityType,
          operation: 'create',
          changes: input.entityData,
          status: 'success',
          metadata: {
            entityType: input.entityType,
            name: entity.name
          }
        });

        return {
          success: true,
          entity: entity,
          message: `${input.entityType} "${entity.name || entity.id}" created successfully`,
          nextSteps: getNextSteps(input.entityType, entity)
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'create_entity',
          actor: input._actor || 'claude-admin-agent',
          resourceType: input.entityType,
          operation: 'create',
          status: 'error',
          metadata: { error: error.message }
        });

        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'list_entities',
    description: 'List entities from the registry with filtering by type, tags, capabilities, or status.',
    input_schema: {
      type: 'object',
      properties: {
        entityType: {
          type: 'string',
          enum: ['organization', 'service', 'agent', 'capability', 'policy', 'connection', 'all'],
          description: 'Type of entities to list',
          default: 'all'
        },
        filters: {
          type: 'object',
          description: 'Additional filters',
          properties: {
            status: { type: 'string', description: 'Filter by status' },
            tags: { type: 'array', items: { type: 'string' }, description: 'Filter by tags' },
            capability: { type: 'string', description: 'Filter by capability' },
            createdBy: { type: 'string', description: 'Filter by creator' },
            limit: { type: 'number', description: 'Maximum number of results', default: 50 }
          }
        },
        includeStats: {
          type: 'boolean',
          description: 'Include statistics (dependency count, health status, etc.)',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        const entityType = input.entityType === 'all' ? null : input.entityType;
        const entities = await registry.find(entityType, input.filters || {});

        // Add stats if requested
        if (input.includeStats) {
          for (const entity of entities) {
            if (entity.type === 'service' || entity.type === 'agent') {
              const deps = await registry.getDependencies(entity.type, entity.id);
              entity.dependencyCount = deps.length;

              const health = await registry.getHealth(entity.type, entity.id);
              entity.health = health;
            }
          }
        }

        // Group by type
        const byType = entities.reduce((acc, entity) => {
          if (!acc[entity.type]) acc[entity.type] = [];
          acc[entity.type].push(entity);
          return acc;
        }, {});

        return {
          success: true,
          entities: entities,
          count: entities.length,
          byType: byType,
          summary: {
            total: entities.length,
            organizations: byType.organization?.length || 0,
            services: byType.service?.length || 0,
            agents: byType.agent?.length || 0,
            capabilities: byType.capability?.length || 0,
            policies: byType.policy?.length || 0,
            connections: byType.connection?.length || 0
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'get_entity',
    description: 'Get detailed information about a specific entity including dependencies, health, and relationships.',
    input_schema: {
      type: 'object',
      properties: {
        entityType: {
          type: 'string',
          enum: ['organization', 'service', 'agent', 'capability', 'policy', 'connection'],
          description: 'Type of entity'
        },
        entityId: {
          type: 'string',
          description: 'Entity ID'
        },
        includeDependencies: {
          type: 'boolean',
          description: 'Include dependency graph',
          default: true
        },
        includePolicies: {
          type: 'boolean',
          description: 'Include applicable policies',
          default: true
        }
      },
      required: ['entityType', 'entityId']
    },
    handler: async (orchestrator, input) => {
      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        const entity = await registry.get(input.entityType, input.entityId);

        if (!entity) {
          return {
            success: false,
            error: `${input.entityType} ${input.entityId} not found`
          };
        }

        // Get dependencies
        let dependencies = null;
        let dependents = null;
        if (input.includeDependencies) {
          dependencies = await registry.getDependencies(input.entityType, input.entityId);
          dependents = await registry.getDependents(input.entityType, input.entityId);
        }

        // Get policies
        let policies = null;
        if (input.includePolicies) {
          policies = await registry.getPolicies(input.entityType, input.entityId);
        }

        // Get health
        let health = null;
        if (input.entityType === 'service' || input.entityType === 'agent') {
          health = await registry.getHealth(input.entityType, input.entityId);
        }

        return {
          success: true,
          entity: entity,
          dependencies: dependencies,
          dependents: dependents,
          policies: policies,
          health: health,
          summary: {
            type: entity.type,
            id: entity.id,
            name: entity.name,
            status: entity.status,
            dependencyCount: dependencies?.length || 0,
            dependentCount: dependents?.length || 0,
            policyCount: policies?.length || 0
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'update_entity',
    description: 'Update an entity\'s configuration, status, or metadata.',
    input_schema: {
      type: 'object',
      properties: {
        entityType: {
          type: 'string',
          enum: ['organization', 'service', 'agent', 'capability', 'policy', 'connection'],
          description: 'Type of entity to update'
        },
        entityId: {
          type: 'string',
          description: 'Entity ID to update'
        },
        updates: {
          type: 'object',
          description: 'Fields to update (varies by entity type)',
          properties: {
            name: { type: 'string' },
            description: { type: 'string' },
            status: { type: 'string' },
            config: { type: 'object' },
            metadata: { type: 'object' },
            tags: { type: 'array', items: { type: 'string' } },
            capabilities: { type: 'array', items: { type: 'string' } },
            dependencies: { type: 'object' }
          }
        }
      },
      required: ['entityType', 'entityId', 'updates']
    },
    handler: async (orchestrator, input) => {
      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        // Get current entity
        const current = await registry.get(input.entityType, input.entityId);
        if (!current) {
          return {
            success: false,
            error: `${input.entityType} ${input.entityId} not found`
          };
        }

        // Update entity
        const updated = await registry.update(input.entityType, input.entityId, {
          ...input.updates,
          updatedAt: new Date().toISOString()
        });

        // Track changes
        const changes = {};
        for (const key of Object.keys(input.updates)) {
          if (JSON.stringify(current[key]) !== JSON.stringify(updated[key])) {
            changes[key] = { from: current[key], to: updated[key] };
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'update_entity',
          actor: input._actor || 'claude-admin-agent',
          resource: input.entityId,
          resourceType: input.entityType,
          operation: 'update',
          changes: changes,
          status: 'success'
        });

        return {
          success: true,
          entity: updated,
          changes: changes,
          message: `${input.entityType} "${updated.name || updated.id}" updated successfully`
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'update_entity',
          actor: input._actor || 'claude-admin-agent',
          resource: input.entityId,
          resourceType: input.entityType,
          operation: 'update',
          status: 'error',
          metadata: { error: error.message }
        });

        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'delete_entity',
    description: 'Delete an entity from the registry. This is a DESTRUCTIVE operation that requires confirmation. Dependencies will be checked before deletion.',
    input_schema: {
      type: 'object',
      properties: {
        entityType: {
          type: 'string',
          enum: ['organization', 'service', 'agent', 'capability', 'policy', 'connection'],
          description: 'Type of entity to delete'
        },
        entityId: {
          type: 'string',
          description: 'Entity ID to delete'
        },
        confirm: {
          type: 'boolean',
          description: 'Required confirmation for destructive operation. Must be true.',
          default: false
        },
        force: {
          type: 'boolean',
          description: 'Force deletion even if there are dependents (USE WITH CAUTION)',
          default: false
        }
      },
      required: ['entityType', 'entityId', 'confirm']
    },
    handler: async (orchestrator, input) => {
      // Safety check
      if (!input.confirm) {
        return {
          success: false,
          error: 'Entity deletion requires explicit confirmation. Set confirm: true to proceed.',
          warning: 'This is a destructive operation that will remove the entity.',
          action_required: 'Add confirm: true to delete the entity'
        };
      }

      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        // Get entity
        const entity = await registry.get(input.entityType, input.entityId);
        if (!entity) {
          return {
            success: false,
            error: `${input.entityType} ${input.entityId} not found`
          };
        }

        // Check for dependents
        const dependents = await registry.getDependents(input.entityType, input.entityId);
        if (dependents.length > 0 && !input.force) {
          return {
            success: false,
            error: `Cannot delete ${input.entityType} - ${dependents.length} entities depend on it`,
            dependents: dependents.map(d => ({ type: d.type, id: d.id, name: d.name })),
            suggestion: 'Remove dependencies first or use force: true to delete anyway'
          };
        }

        // Delete entity
        await registry.delete(input.entityType, input.entityId);

        // Log to audit (critical operation)
        await orchestrator.adminAgent.auditLogger.log({
          action: 'delete_entity',
          actor: input._actor || 'claude-admin-agent',
          resource: input.entityId,
          resourceType: input.entityType,
          operation: 'delete',
          changes: {
            deleted: true,
            hadDependents: dependents.length,
            forced: input.force
          },
          status: 'success',
          metadata: {
            entityName: entity.name,
            dependentsDeleted: input.force ? dependents.length : 0
          }
        });

        return {
          success: true,
          message: `${input.entityType} "${entity.name || entity.id}" deleted successfully`,
          entity: {
            type: input.entityType,
            id: input.entityId,
            name: entity.name,
            deletedAt: new Date().toISOString()
          },
          dependentsDeleted: input.force ? dependents.length : 0
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'delete_entity',
          actor: input._actor || 'claude-admin-agent',
          resource: input.entityId,
          resourceType: input.entityType,
          operation: 'delete',
          status: 'error',
          metadata: { error: error.message }
        });

        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'discover_capabilities',
    description: 'Discover available capabilities in the platform. Filter by category, tags, or search for specific functionality.',
    input_schema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description: 'Filter by capability category (e.g., "workflow", "permission", "salesforce")'
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Filter by tags'
        },
        search: {
          type: 'string',
          description: 'Search capability names and descriptions'
        },
        includeProviders: {
          type: 'boolean',
          description: 'Include information about what services/agents provide each capability',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        // Find capabilities
        const capabilities = await registry.find('capability', {
          category: input.category,
          tags: input.tags,
          search: input.search
        });

        // Add provider information
        if (input.includeProviders) {
          for (const capability of capabilities) {
            const providers = await registry.getProviders(capability.id);
            capability.providers = providers;
            capability.providerCount = providers.length;
          }
        }

        // Group by category
        const byCategory = capabilities.reduce((acc, cap) => {
          const cat = cap.category || 'uncategorized';
          if (!acc[cat]) acc[cat] = [];
          acc[cat].push(cap);
          return acc;
        }, {});

        return {
          success: true,
          capabilities: capabilities,
          count: capabilities.length,
          byCategory: byCategory,
          categories: Object.keys(byCategory),
          summary: {
            total: capabilities.length,
            withProviders: capabilities.filter(c => c.providerCount > 0).length,
            withoutProviders: capabilities.filter(c => c.providerCount === 0).length
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'register_service',
    description: 'Register a new service in the platform. This creates a service entity with capabilities, dependencies, and configuration.',
    input_schema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Service name (e.g., "CustomReportingService")'
        },
        category: {
          type: 'string',
          enum: ['business', 'technical', 'integration'],
          description: 'Service category',
          default: 'business'
        },
        capabilities: {
          type: 'array',
          items: { type: 'string' },
          description: 'Capabilities this service provides (e.g., ["report:generate", "report:schedule"])'
        },
        dependencies: {
          type: 'object',
          description: 'Service dependencies',
          properties: {
            services: { type: 'array', items: { type: 'string' }, description: 'Required services' },
            capabilities: { type: 'array', items: { type: 'string' }, description: 'Required capabilities' }
          }
        },
        config: {
          type: 'object',
          description: 'Service configuration'
        },
        description: {
          type: 'string',
          description: 'Service description'
        },
        metadata: {
          type: 'object',
          description: 'Additional metadata (version, author, tags, etc.)'
        }
      },
      required: ['name', 'capabilities']
    },
    handler: async (orchestrator, input) => {
      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        // Create service entity
        const service = await registry.create('service', {
          id: `service:${input.name.toLowerCase().replace(/\s+/g, '-')}`,
          name: input.name,
          category: input.category || 'business',
          capabilities: input.capabilities || [],
          dependencies: input.dependencies || { services: [], capabilities: [] },
          config: input.config || {},
          description: input.description,
          metadata: {
            ...input.metadata,
            version: input.metadata?.version || '1.0.0'
          },
          status: 'active',
          instances: [],
          createdBy: input._actor || 'claude-admin-agent',
          createdAt: new Date().toISOString()
        });

        // Register capabilities
        for (const capability of input.capabilities) {
          try {
            await registry.registerCapability(capability, {
              entityType: 'service',
              entityId: service.id,
              method: capability.split(':')[1] // Extract method from "category:method"
            });
          } catch (error) {
            // Capability may already exist, just add provider
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'register_service',
          actor: input._actor || 'claude-admin-agent',
          resource: service.id,
          resourceType: 'service',
          operation: 'create',
          changes: {
            name: input.name,
            capabilities: input.capabilities,
            category: input.category
          },
          status: 'success'
        });

        return {
          success: true,
          service: service,
          message: `Service "${input.name}" registered successfully`,
          nextSteps: [
            'Implement service handler',
            'Test service endpoints',
            'Configure service instances if needed',
            'Update documentation'
          ]
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'register_service',
          actor: input._actor || 'claude-admin-agent',
          resourceType: 'service',
          operation: 'create',
          status: 'error',
          metadata: { error: error.message }
        });

        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'register_agent',
    description: 'Register a new Claude agent with capabilities and tools. This creates an agent entity that can be invoked for specialized tasks.',
    input_schema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Agent name (e.g., "Security Audit Agent")'
        },
        agentType: {
          type: 'string',
          enum: ['claude', 'custom', 'llm'],
          description: 'Type of agent',
          default: 'claude'
        },
        model: {
          type: 'object',
          description: 'LLM model configuration',
          properties: {
            provider: { type: 'string', default: 'anthropic' },
            model: { type: 'string', default: 'claude-3-5-sonnet-20241022' },
            temperature: { type: 'number', default: 0.3 },
            maxTokens: { type: 'number', default: 4096 }
          }
        },
        capabilities: {
          type: 'array',
          items: { type: 'string' },
          description: 'Capabilities this agent provides'
        },
        tools: {
          type: 'array',
          description: 'Tools available to the agent',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              description: { type: 'string' },
              handler: { type: 'string', description: 'Service or function to handle this tool' },
              schema: { type: 'object' }
            }
          }
        },
        systemPrompt: {
          type: 'string',
          description: 'System prompt or path to prompt file'
        },
        description: {
          type: 'string',
          description: 'Agent description'
        },
        metadata: {
          type: 'object',
          description: 'Additional metadata (purpose, tags, etc.)'
        }
      },
      required: ['name', 'capabilities', 'systemPrompt']
    },
    handler: async (orchestrator, input) => {
      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        // Create agent entity
        const agent = await registry.create('agent', {
          id: `agent:${input.name.toLowerCase().replace(/\s+/g, '-')}`,
          name: input.name,
          agentType: input.agentType || 'claude',
          model: input.model || {
            provider: 'anthropic',
            model: 'claude-3-5-sonnet-20241022',
            temperature: 0.3,
            maxTokens: 4096
          },
          capabilities: input.capabilities,
          tools: input.tools || [],
          systemPrompt: input.systemPrompt,
          description: input.description,
          metadata: input.metadata || {},
          status: 'active',
          conversationCount: 0,
          createdBy: input._actor || 'claude-admin-agent',
          registeredAt: new Date().toISOString()
        });

        // Register capabilities
        for (const capability of input.capabilities) {
          try {
            await registry.registerCapability(capability, {
              entityType: 'agent',
              entityId: agent.id,
              method: capability.split(':')[1]
            });
          } catch (error) {
            // Capability may already exist
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'register_agent',
          actor: input._actor || 'claude-admin-agent',
          resource: agent.id,
          resourceType: 'agent',
          operation: 'create',
          changes: {
            name: input.name,
            capabilities: input.capabilities,
            agentType: input.agentType
          },
          status: 'success'
        });

        return {
          success: true,
          agent: agent,
          message: `Agent "${input.name}" registered successfully`,
          nextSteps: [
            'Test agent with sample prompts',
            'Configure agent tools if needed',
            'Set up agent invocation endpoints',
            'Update documentation'
          ]
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'register_agent',
          actor: input._actor || 'claude-admin-agent',
          resourceType: 'agent',
          operation: 'create',
          status: 'error',
          metadata: { error: error.message }
        });

        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'get_entity_relationships',
    description: 'Get the complete relationship graph for an entity including dependencies, dependents, and related policies. Useful for impact analysis.',
    input_schema: {
      type: 'object',
      properties: {
        entityType: {
          type: 'string',
          enum: ['organization', 'service', 'agent', 'capability', 'policy', 'connection'],
          description: 'Type of entity'
        },
        entityId: {
          type: 'string',
          description: 'Entity ID'
        },
        depth: {
          type: 'number',
          description: 'How many levels deep to traverse relationships',
          default: 2
        },
        includeInactive: {
          type: 'boolean',
          description: 'Include inactive/disabled entities in the graph',
          default: false
        }
      },
      required: ['entityType', 'entityId']
    },
    handler: async (orchestrator, input) => {
      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        const entity = await registry.get(input.entityType, input.entityId);

        if (!entity) {
          return {
            success: false,
            error: `${input.entityType} ${input.entityId} not found`
          };
        }

        // Build relationship graph
        const graph = {
          root: entity,
          dependencies: [],
          dependents: [],
          policies: [],
          related: []
        };

        // Get direct dependencies
        const deps = await registry.getDependencies(input.entityType, input.entityId);
        graph.dependencies = deps.filter(d => input.includeInactive || d.status === 'active');

        // Get direct dependents
        const dependents = await registry.getDependents(input.entityType, input.entityId);
        graph.dependents = dependents.filter(d => input.includeInactive || d.status === 'active');

        // Get policies
        const policies = await registry.getPolicies(input.entityType, input.entityId);
        graph.policies = policies;

        // Get related entities (traverse graph if depth > 1)
        if (input.depth > 1) {
          const visited = new Set([input.entityId]);
          const toVisit = [...deps, ...dependents];

          for (let i = 1; i < input.depth && toVisit.length > 0; i++) {
            const current = toVisit.shift();
            if (!current || visited.has(current.id)) continue;

            visited.add(current.id);

            const relatedDeps = await registry.getDependencies(current.type, current.id);
            const relatedDependents = await registry.getDependents(current.type, current.id);

            graph.related.push({
              entity: current,
              dependencies: relatedDeps.filter(d => !visited.has(d.id)),
              dependents: relatedDependents.filter(d => !visited.has(d.id))
            });

            toVisit.push(...relatedDeps.filter(d => !visited.has(d.id)));
            toVisit.push(...relatedDependents.filter(d => !visited.has(d.id)));
          }
        }

        return {
          success: true,
          graph: graph,
          summary: {
            entity: entity.name || entity.id,
            directDependencies: graph.dependencies.length,
            directDependents: graph.dependents.length,
            policies: graph.policies.length,
            relatedEntities: graph.related.length,
            graphDepth: input.depth
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'query_entities_by_org',
    description: 'Query all entities associated with a specific organization. Useful for org-level audits and management.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID (Salesforce 18-char format)'
        },
        entityTypes: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['service', 'agent', 'capability', 'policy', 'connection']
          },
          description: 'Filter by specific entity types (default: all)',
          default: ['service', 'agent', 'capability', 'policy', 'connection']
        },
        includeStats: {
          type: 'boolean',
          description: 'Include statistics for each entity type',
          default: true
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        // Get organization entity first
        const org = await registry.get('organization', input.orgId);

        if (!org) {
          return {
            success: false,
            error: `Organization ${input.orgId} not found`
          };
        }

        const entityTypes = input.entityTypes || ['service', 'agent', 'capability', 'policy', 'connection'];
        const results = {
          organization: org,
          entities: {},
          summary: {
            orgId: input.orgId,
            orgName: org.name,
            totalEntities: 0
          }
        };

        // Query each entity type
        for (const entityType of entityTypes) {
          const entities = await registry.find(entityType, {
            orgId: input.orgId
          });

          results.entities[entityType] = entities;
          results.summary[`${entityType}Count`] = entities.length;
          results.summary.totalEntities += entities.length;

          // Add stats if requested
          if (input.includeStats) {
            const activeCount = entities.filter(e => e.status === 'active').length;
            const inactiveCount = entities.length - activeCount;

            results.summary[`${entityType}Stats`] = {
              total: entities.length,
              active: activeCount,
              inactive: inactiveCount
            };
          }
        }

        return {
          success: true,
          ...results
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'get_registry_stats',
    description: 'Get comprehensive statistics about the Universal Entity Registry including counts, health, and storage metrics.',
    input_schema: {
      type: 'object',
      properties: {
        includeBreakdown: {
          type: 'boolean',
          description: 'Include detailed breakdown by category and status',
          default: true
        },
        includeHealth: {
          type: 'boolean',
          description: 'Include health status for services and agents',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        const stats = {
          timestamp: new Date().toISOString(),
          counts: {},
          breakdown: {},
          health: {},
          storage: {}
        };

        // Get counts for each entity type
        const entityTypes = ['organization', 'service', 'agent', 'capability', 'policy', 'connection'];

        for (const entityType of entityTypes) {
          const entities = await registry.find(entityType, {});
          stats.counts[entityType] = entities.length;

          // Breakdown by status
          if (input.includeBreakdown) {
            const byStatus = entities.reduce((acc, e) => {
              acc[e.status || 'unknown'] = (acc[e.status || 'unknown'] || 0) + 1;
              return acc;
            }, {});

            stats.breakdown[entityType] = byStatus;
          }

          // Health for services and agents
          if (input.includeHealth && (entityType === 'service' || entityType === 'agent')) {
            const healthResults = await Promise.all(
              entities.map(async e => {
                try {
                  const health = await registry.getHealth(entityType, e.id);
                  return { id: e.id, name: e.name, health };
                } catch (error) {
                  return { id: e.id, name: e.name, health: 'unknown', error: error.message };
                }
              })
            );

            const healthSummary = healthResults.reduce((acc, r) => {
              const status = r.health?.status || r.health || 'unknown';
              acc[status] = (acc[status] || 0) + 1;
              return acc;
            }, {});

            stats.health[entityType] = {
              summary: healthSummary,
              entities: healthResults
            };
          }
        }

        // Storage metrics
        try {
          if (registry.arango) {
            const collections = await registry.arango.db.listCollections();
            const entityCollections = collections.filter(c => c.name.startsWith('entities_') || c.name === 'entities');

            stats.storage.arangodb = {
              collections: entityCollections.length,
              collectionNames: entityCollections.map(c => c.name)
            };
          }

          if (registry.cache) {
            // Try to get cache stats
            const cacheKeys = await registry.cache.keys('entity:*');
            stats.storage.redis = {
              cachedEntities: cacheKeys.length
            };
          }
        } catch (error) {
          stats.storage.error = error.message;
        }

        // Calculate totals
        stats.summary = {
          totalEntities: Object.values(stats.counts).reduce((sum, count) => sum + count, 0),
          entityTypes: entityTypes.length,
          timestamp: stats.timestamp
        };

        return {
          success: true,
          stats: stats
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'bulk_update_entities',
    description: 'Update multiple entities at once based on filters. Useful for bulk status changes, tag additions, or metadata updates.',
    input_schema: {
      type: 'object',
      properties: {
        entityType: {
          type: 'string',
          enum: ['organization', 'service', 'agent', 'capability', 'policy', 'connection'],
          description: 'Type of entities to update'
        },
        filters: {
          type: 'object',
          description: 'Filters to select entities (e.g., {status: "inactive"})',
          properties: {
            status: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
            category: { type: 'string' },
            orgId: { type: 'string' }
          }
        },
        updates: {
          type: 'object',
          description: 'Fields to update on matching entities'
        },
        dryRun: {
          type: 'boolean',
          description: 'Preview changes without applying them',
          default: true
        },
        confirm: {
          type: 'boolean',
          description: 'Required confirmation for bulk updates',
          default: false
        }
      },
      required: ['entityType', 'filters', 'updates']
    },
    handler: async (orchestrator, input) => {
      // Safety check
      if (!input.confirm && !input.dryRun) {
        return {
          success: false,
          error: 'Bulk updates require explicit confirmation. Set confirm: true or dryRun: true to preview.',
          warning: 'This will update multiple entities',
          action_required: 'Add confirm: true to proceed with updates'
        };
      }

      try {
        const registry = orchestrator.entityRegistry;

        if (!registry) {
          return {
            success: false,
            error: 'UniversalEntityRegistry not initialized'
          };
        }

        // Find matching entities
        const entities = await registry.find(input.entityType, input.filters);

        if (entities.length === 0) {
          return {
            success: true,
            message: 'No entities matched the filters',
            matched: 0
          };
        }

        // Preview mode
        if (input.dryRun) {
          return {
            success: true,
            dryRun: true,
            message: `Would update ${entities.length} ${input.entityType}(s)`,
            matched: entities.length,
            entities: entities.map(e => ({
              id: e.id,
              name: e.name,
              currentStatus: e.status,
              proposedChanges: input.updates
            })),
            nextStep: 'Set dryRun: false and confirm: true to apply updates'
          };
        }

        // Apply updates
        const results = [];
        for (const entity of entities) {
          try {
            const updated = await registry.update(input.entityType, entity.id, {
              ...input.updates,
              updatedAt: new Date().toISOString(),
              updatedBy: input._actor || 'claude-admin-agent'
            });

            results.push({
              id: entity.id,
              name: entity.name,
              status: 'updated',
              changes: input.updates
            });

          } catch (error) {
            results.push({
              id: entity.id,
              name: entity.name,
              status: 'failed',
              error: error.message
            });
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'bulk_update_entities',
          actor: input._actor || 'claude-admin-agent',
          resourceType: input.entityType,
          operation: 'bulk_update',
          changes: {
            filters: input.filters,
            updates: input.updates,
            affected: results.length
          },
          status: 'success',
          metadata: {
            succeeded: results.filter(r => r.status === 'updated').length,
            failed: results.filter(r => r.status === 'failed').length
          }
        });

        return {
          success: true,
          message: `Updated ${results.filter(r => r.status === 'updated').length} of ${entities.length} ${input.entityType}(s)`,
          results: results,
          summary: {
            total: entities.length,
            succeeded: results.filter(r => r.status === 'updated').length,
            failed: results.filter(r => r.status === 'failed').length
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  }
];

// Helper: Validate entity data based on type
function validateEntityData(entityType, data) {
  const errors = [];

  // Common validations
  if (!data.name && entityType !== 'policy') {
    errors.push('name is required');
  }

  // Type-specific validations
  switch (entityType) {
    case 'service':
      if (!data.capabilities || data.capabilities.length === 0) {
        errors.push('services must have at least one capability');
      }
      break;

    case 'agent':
      if (!data.capabilities || data.capabilities.length === 0) {
        errors.push('agents must have at least one capability');
      }
      if (!data.systemPrompt) {
        errors.push('agents must have a system prompt');
      }
      break;

    case 'policy':
      if (!data.policyType) {
        errors.push('policies must have a policyType');
      }
      if (!data.scope) {
        errors.push('policies must have a scope');
      }
      if (!data.rules) {
        errors.push('policies must have rules');
      }
      break;

    case 'capability':
      if (!data.category) {
        errors.push('capabilities must have a category');
      }
      break;

    case 'connection':
      if (!data.connectionType) {
        errors.push('connections must have a connectionType');
      }
      if (!data.orgId) {
        errors.push('connections must be associated with an organization');
      }
      break;
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

// Helper: Get next steps based on entity type
function getNextSteps(entityType, entity) {
  const steps = {
    service: [
      'Implement service handler methods',
      'Test service functionality',
      'Configure service instances if distributed',
      'Update API documentation'
    ],
    agent: [
      'Test agent with sample conversations',
      'Refine system prompt if needed',
      'Add additional tools if required',
      'Set up agent monitoring'
    ],
    capability: [
      'Ensure at least one provider is registered',
      'Test capability discovery',
      'Document capability usage'
    ],
    policy: [
      'Verify policy is applied correctly',
      'Test policy inheritance if applicable',
      'Monitor policy impact'
    ],
    connection: [
      'Test connection health',
      'Verify credentials are encrypted',
      'Configure connection polling if needed'
    ]
  };

  return steps[entityType] || ['Entity created successfully'];
}

export default entityManagementTools;
