/**
 * LLM Configuration Tools for Claude Admin Agent
 *
 * Manage LLM provider settings, model selection, and execution parameters
 */

export const llmConfigurationTools = [
  {
    name: 'get_llm_config',
    description: 'Get current LLM configuration including provider, model, default parameters, and usage stats.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID (optional - defaults to global config)'
        },
        includeStats: {
          type: 'boolean',
          description: 'Include usage statistics',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const config = {
          global: {
            provider: process.env.LLM_PROVIDER || 'openai',
            model: process.env.LLM_MODEL || 'gpt-4-turbo-preview',
            defaultTemperature: parseFloat(process.env.LLM_TEMPERATURE || '0.7'),
            defaultMaxTokens: parseInt(process.env.LLM_MAX_TOKENS || '2000'),
            timeout: parseInt(process.env.LLM_TIMEOUT || '60000'),
            retryAttempts: parseInt(process.env.LLM_RETRY_ATTEMPTS || '3')
          },
          orgSpecific: null,
          stats: null
        };

        // Get org-specific config if orgId provided
        if (input.orgId && orchestrator.arango) {
          const query = `
            FOR config IN admin_service_configs
              FILTER config.serviceName == "LLMService"
              FILTER config.orgId == @orgId OR config.orgId == null
              SORT config.orgId DESC
              LIMIT 1
              RETURN config
          `;

          const cursor = await orchestrator.arango.db.query(query, { orgId: input.orgId });
          const configs = await cursor.all();

          if (configs.length > 0) {
            config.orgSpecific = configs[0].configuration;
          }
        }

        // Get usage stats if requested
        if (input.includeStats && orchestrator.cache) {
          try {
            const statsKey = input.orgId
              ? `llm:stats:${input.orgId}`
              : 'llm:stats:global';

            const stats = await orchestrator.cache.get(statsKey);
            config.stats = stats || {
              totalRequests: 0,
              totalTokens: 0,
              averageLatency: 0,
              errorRate: 0
            };
          } catch (error) {
            // Stats not available
            config.stats = null;
          }
        }

        return {
          success: true,
          config: config,
          effective: config.orgSpecific || config.global,
          source: config.orgSpecific ? 'org-specific' : 'global'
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
    name: 'update_llm_config',
    description: 'Update LLM configuration globally or for a specific organization. Can change provider, model, or execution parameters.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID (omit for global config)'
        },
        provider: {
          type: 'string',
          enum: ['openai', 'anthropic', 'azure'],
          description: 'LLM provider'
        },
        model: {
          type: 'string',
          description: 'Model name (e.g., "gpt-4-turbo-preview", "claude-3-sonnet-20240229")'
        },
        defaultTemperature: {
          type: 'number',
          description: 'Default temperature for LLM calls',
          minimum: 0,
          maximum: 1
        },
        defaultMaxTokens: {
          type: 'number',
          description: 'Default max tokens for LLM responses',
          minimum: 1,
          maximum: 32000
        },
        timeout: {
          type: 'number',
          description: 'Request timeout in milliseconds',
          minimum: 1000,
          maximum: 300000
        },
        retryAttempts: {
          type: 'number',
          description: 'Number of retry attempts for failed requests',
          minimum: 0,
          maximum: 5
        },
        confirm: {
          type: 'boolean',
          description: 'Required confirmation for global config changes',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      // Safety check for global changes
      if (!input.orgId && !input.confirm) {
        return {
          success: false,
          error: 'Global LLM configuration changes require explicit confirmation. Set confirm: true to proceed.',
          warning: 'This will affect all organizations using global LLM config.',
          action_required: 'Add confirm: true to update global LLM configuration'
        };
      }

      try {
        const store = orchestrator.arango;
        const collection = store.db.collection('admin_service_configs');

        // Build configuration updates
        const updates = {};
        if (input.provider) updates.provider = input.provider;
        if (input.model) updates.model = input.model;
        if (input.defaultTemperature !== undefined) updates.defaultTemperature = input.defaultTemperature;
        if (input.defaultMaxTokens) updates.defaultMaxTokens = input.defaultMaxTokens;
        if (input.timeout) updates.timeout = input.timeout;
        if (input.retryAttempts !== undefined) updates.retryAttempts = input.retryAttempts;

        if (Object.keys(updates).length === 0) {
          return {
            success: false,
            error: 'No configuration updates provided'
          };
        }

        // Get latest version
        const versionQuery = `
          FOR config IN admin_service_configs
            FILTER config.serviceName == "LLMService"
            FILTER config.orgId == @orgId
            SORT config.version DESC
            LIMIT 1
            RETURN config.version
        `;

        const versionCursor = await store.db.query(versionQuery, {
          orgId: input.orgId || null
        });
        const versions = await versionCursor.all();
        const newVersion = versions.length > 0 ? versions[0] + 1 : 1;

        // Create new config version
        const configDoc = {
          serviceName: 'LLMService',
          orgId: input.orgId || null,
          version: newVersion,
          configuration: updates,
          appliedAt: new Date().toISOString(),
          appliedBy: input._actor || 'claude-admin-agent',
          previousVersion: versions.length > 0 ? versions[0] : null
        };

        const result = await collection.save(configDoc);

        // Clear cache
        if (orchestrator.cache) {
          const cacheKey = input.orgId
            ? `llm:config:${input.orgId}`
            : 'llm:config:global';

          try {
            await orchestrator.cache.delete(cacheKey);
          } catch (error) {
            // Cache miss is fine
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'update_llm_config',
          actor: input._actor || 'claude-admin-agent',
          resource: input.orgId || 'global',
          resourceType: 'llm-config',
          operation: 'update',
          changes: updates,
          status: 'success',
          metadata: {
            version: newVersion,
            scope: input.orgId ? 'org-specific' : 'global'
          }
        });

        return {
          success: true,
          message: input.orgId
            ? `Updated LLM config for org ${input.orgId}`
            : 'Updated global LLM configuration',
          config: {
            version: newVersion,
            updates: updates,
            scope: input.orgId ? 'org-specific' : 'global'
          },
          impact: input.orgId
            ? `Organization ${input.orgId} will use new LLM settings immediately`
            : 'All organizations using global config will use new settings immediately',
          monitoring: 'Monitor LLM request success rates and latencies'
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'update_llm_config',
          actor: input._actor || 'claude-admin-agent',
          resource: input.orgId || 'global',
          resourceType: 'llm-config',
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
    name: 'test_llm_connection',
    description: 'Test LLM connectivity and configuration by making a simple test request. Validates API keys and model availability.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to test (uses global config if omitted)'
        },
        provider: {
          type: 'string',
          enum: ['openai', 'anthropic', 'azure'],
          description: 'Override provider for test (optional)'
        },
        model: {
          type: 'string',
          description: 'Override model for test (optional)'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const startTime = Date.now();

        // Get effective config
        const configTool = llmConfigurationTools.find(t => t.name === 'get_llm_config');
        const configResult = await configTool.handler(orchestrator, {
          orgId: input.orgId,
          includeStats: false
        });

        if (!configResult.success) {
          return {
            success: false,
            error: 'Failed to get LLM configuration'
          };
        }

        const config = configResult.effective;
        const provider = input.provider || config.provider;
        const model = input.model || config.model;

        // Make test request through orchestrator LLM service
        let testResult;

        if (orchestrator.llmService) {
          testResult = await orchestrator.llmService.chat({
            systemPrompt: 'You are a helpful assistant. Respond with exactly: "Connection test successful"',
            userPrompt: 'Test',
            temperature: 0,
            maxTokens: 20,
            model: model
          });
        } else {
          return {
            success: false,
            error: 'LLM service not initialized in orchestrator'
          };
        }

        const latency = Date.now() - startTime;

        return {
          success: true,
          message: 'LLM connection test successful',
          test: {
            provider: provider,
            model: model,
            latency: latency,
            response: testResult.content || testResult,
            timestamp: new Date().toISOString()
          },
          config: {
            provider: config.provider,
            model: config.model,
            source: configResult.source
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message,
          message: 'LLM connection test failed',
          suggestion: 'Check API keys, model availability, and network connectivity'
        };
      }
    }
  }
];

export default llmConfigurationTools;
