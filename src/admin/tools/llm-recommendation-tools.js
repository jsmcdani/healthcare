/**
 * LLM Recommendation Tools for Claude Admin Agent
 *
 * AI-powered tools for analyzing LLM usage and recommending optimal configurations.
 * These tools enable Claude to act as an intelligent configuration advisor.
 */

import { LLM_PROFILES, ANTHROPIC_MODELS } from '../../services/LLMService.js';

export const llmRecommendationTools = [
  {
    name: 'analyze_llm_usage',
    description: 'Analyze LLM usage patterns including request volumes, latencies, token usage, and error rates. Use this to understand current workload before making recommendations.',
    input_schema: {
      type: 'object',
      properties: {
        timeRange: {
          type: 'string',
          enum: ['1h', '24h', '7d', '30d'],
          description: 'Time range for analysis',
          default: '24h'
        },
        includeTaskBreakdown: {
          type: 'boolean',
          description: 'Include breakdown by task type',
          default: true
        },
        includeModelComparison: {
          type: 'boolean',
          description: 'Include model performance comparison',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        // Calculate time range
        const now = new Date();
        let startDate;
        switch (input.timeRange) {
          case '1h':
            startDate = new Date(now.getTime() - 60 * 60 * 1000);
            break;
          case '7d':
            startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
            break;
          case '30d':
            startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
            break;
          case '24h':
          default:
            startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
            break;
        }

        // Check if collection exists
        const collections = await db.listCollections();
        const hasUsageData = collections.some(c => c.name === 'admin_llm_usage');

        if (!hasUsageData) {
          return {
            success: true,
            analysis: {
              timeRange: input.timeRange || '24h',
              summary: { totalRequests: 0, uniqueModels: 0, uniqueTaskTypes: 0 },
              note: 'No usage data collected yet. Usage tracking is now active.'
            }
          };
        }

        // Query usage data from database
        const summaryQuery = `
          FOR usage IN admin_llm_usage
            FILTER usage.timestamp >= @startDate
            COLLECT WITH COUNT INTO total
            RETURN { total }
        `;
        const summaryCursor = await db.query(summaryQuery, { startDate: startDate.toISOString() });
        const summaryResult = await summaryCursor.all();
        const totalRequests = summaryResult[0]?.total || 0;

        // Get breakdown by model
        const modelQuery = `
          FOR usage IN admin_llm_usage
            FILTER usage.timestamp >= @startDate
            COLLECT model = usage.model
            AGGREGATE
              requests = SUM(1),
              totalCost = SUM(usage.costUSD),
              inputTokens = SUM(usage.inputTokens),
              outputTokens = SUM(usage.outputTokens),
              avgLatency = AVG(usage.responseTimeMs),
              errors = SUM(usage.success == false ? 1 : 0)
            RETURN {
              model,
              requests,
              totalCost,
              inputTokens,
              outputTokens,
              avgLatency,
              errors,
              errorRate: requests > 0 ? (errors / requests * 100) : 0
            }
        `;
        const modelCursor = await db.query(modelQuery, { startDate: startDate.toISOString() });
        const modelData = await modelCursor.all();

        // Get breakdown by task type
        const taskQuery = `
          FOR usage IN admin_llm_usage
            FILTER usage.timestamp >= @startDate
            COLLECT taskType = usage.taskType || "general"
            AGGREGATE requests = SUM(1), totalCost = SUM(usage.costUSD)
            RETURN { taskType, requests, totalCost }
        `;
        const taskCursor = await db.query(taskQuery, { startDate: startDate.toISOString() });
        const taskData = await taskCursor.all();

        // Get breakdown by source
        const sourceQuery = `
          FOR usage IN admin_llm_usage
            FILTER usage.timestamp >= @startDate
            COLLECT source = usage.source
            AGGREGATE requests = SUM(1), totalCost = SUM(usage.costUSD)
            RETURN { source, requests, totalCost }
        `;
        const sourceCursor = await db.query(sourceQuery, { startDate: startDate.toISOString() });
        const sourceData = await sourceCursor.all();

        // Build analytics object
        const requestsByModel = {};
        const avgLatencyByModel = {};
        const errorRateByModel = {};
        const tokenUsageByModel = {};
        const costAnalysis = {};

        for (const m of modelData) {
          requestsByModel[m.model] = m.requests;
          avgLatencyByModel[m.model] = Math.round(m.avgLatency || 0);
          errorRateByModel[m.model] = `${(m.errorRate || 0).toFixed(1)}%`;
          tokenUsageByModel[m.model] = {
            prompt: m.inputTokens || 0,
            response: m.outputTokens || 0
          };
          const modelInfo = ANTHROPIC_MODELS[m.model];
          costAnalysis[m.model] = {
            requests: m.requests,
            cost: `$${(m.totalCost || 0).toFixed(6)}`,
            tokens: { prompt: m.inputTokens, response: m.outputTokens },
            costMultiplier: modelInfo?.costMultiplier || 1
          };
        }

        const requestsByTaskType = {};
        for (const t of taskData) {
          requestsByTaskType[t.taskType] = {
            requests: t.requests,
            cost: `$${(t.totalCost || 0).toFixed(6)}`
          };
        }

        const requestsBySource = {};
        for (const s of sourceData) {
          requestsBySource[s.source] = {
            requests: s.requests,
            cost: `$${(s.totalCost || 0).toFixed(6)}`
          };
        }

        // Get current configuration
        const llmService = orchestrator.llmService;
        const currentConfig = {
          provider: 'anthropic',
          model: llmService?.providers?.ANTHROPIC?.defaultModel || 'claude-sonnet-4-5-20250929',
          activeProfile: llmService?.savedConfig?.activeProfile || 'default',
          taskRouting: llmService?.savedConfig?.taskRouting || {}
        };

        // Identify optimization opportunities
        const opportunities = [];

        // Check for high-cost model overuse
        if (requestsByModel['claude-opus-4-1-20250805'] > 10) {
          opportunities.push({
            type: 'cost-optimization',
            severity: 'medium',
            message: 'Opus model used for many requests - consider routing simpler tasks to Sonnet',
            potentialSavings: '~90% cost reduction for routed tasks'
          });
        }

        // Check for high error rates
        for (const [model, rate] of Object.entries(errorRateByModel)) {
          const rateNum = parseFloat(rate);
          if (rateNum > 5) {
            opportunities.push({
              type: 'reliability',
              severity: 'high',
              message: `High error rate (${rate}) on ${model}`,
              recommendation: 'Consider increasing retry attempts or timeout'
            });
          }
        }

        // Check for high latencies
        for (const [model, latency] of Object.entries(avgLatencyByModel)) {
          if (latency > 30000) {
            opportunities.push({
              type: 'performance',
              severity: 'medium',
              message: `High average latency (${Math.round(latency / 1000)}s) on ${model}`,
              recommendation: 'Consider reducing maxTokens or using a faster model'
            });
          }
        }

        return {
          success: true,
          analysis: {
            timeRange: input.timeRange || '24h',
            startDate: startDate.toISOString(),
            endDate: now.toISOString(),
            summary: {
              totalRequests,
              uniqueModels: Object.keys(requestsByModel).length,
              uniqueTaskTypes: Object.keys(requestsByTaskType).length,
              totalCost: `$${modelData.reduce((sum, m) => sum + (m.totalCost || 0), 0).toFixed(6)}`
            },
            bySource: requestsBySource,
            currentConfig,
            taskBreakdown: input.includeTaskBreakdown ? requestsByTaskType : undefined,
            modelPerformance: input.includeModelComparison ? {
              requestsByModel,
              avgLatencyByModel,
              errorRateByModel,
              tokenUsageByModel
            } : undefined,
            costAnalysis,
            opportunities,
            analyzedAt: new Date().toISOString()
          }
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_available_profiles',
    description: 'Get all available LLM configuration profiles with their settings and recommended use cases. Use this to understand what profiles can be recommended.',
    input_schema: {
      type: 'object',
      properties: {
        includeModels: {
          type: 'boolean',
          description: 'Include detailed model information',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const profiles = Object.entries(LLM_PROFILES).map(([key, profile]) => ({
          id: key,
          ...profile,
          modelInfo: input.includeModels ? ANTHROPIC_MODELS[profile.model] : undefined
        }));

        const models = input.includeModels ? Object.entries(ANTHROPIC_MODELS).map(([id, model]) => ({
          id,
          ...model
        })) : undefined;

        return {
          success: true,
          profiles,
          models,
          currentActiveProfile: orchestrator.llmService?.savedConfig?.activeProfile || 'none',
          currentTaskRouting: orchestrator.llmService?.savedConfig?.taskRouting || {}
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'recommend_llm_settings',
    description: 'Generate AI-powered recommendations for LLM configuration based on usage patterns and workload analysis. Call analyze_llm_usage first to gather data.',
    input_schema: {
      type: 'object',
      properties: {
        optimizationGoal: {
          type: 'string',
          enum: ['cost', 'quality', 'speed', 'balanced'],
          description: 'Primary optimization goal',
          default: 'balanced'
        },
        usageAnalysis: {
          type: 'object',
          description: 'Usage analysis from analyze_llm_usage tool (optional - will fetch if not provided)'
        },
        constraints: {
          type: 'object',
          properties: {
            maxCostMultiplier: {
              type: 'number',
              description: 'Maximum acceptable cost multiplier relative to Sonnet'
            },
            maxLatencyMs: {
              type: 'number',
              description: 'Maximum acceptable average latency in milliseconds'
            },
            requiredFeatures: {
              type: 'array',
              items: { type: 'string' },
              description: 'Required model features (e.g., "structured-outputs", "vision")'
            }
          }
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;

        // Get usage data if not provided
        let usageData = input.usageAnalysis;
        if (!usageData && db) {
          // Query from database (last 24 hours)
          const startDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

          const collections = await db.listCollections();
          if (collections.some(c => c.name === 'admin_llm_usage')) {
            // Get by model
            const modelQuery = `
              FOR usage IN admin_llm_usage
                FILTER usage.timestamp >= @startDate
                COLLECT model = usage.model
                AGGREGATE
                  requests = SUM(1),
                  avgLatency = AVG(usage.responseTimeMs),
                  errors = SUM(usage.success == false ? 1 : 0)
                RETURN { model, requests, avgLatency, errorRate: requests > 0 ? (errors/requests*100) : 0 }
            `;
            const modelCursor = await db.query(modelQuery, { startDate });
            const modelData = await modelCursor.all();

            // Get by task type
            const taskQuery = `
              FOR usage IN admin_llm_usage
                FILTER usage.timestamp >= @startDate
                COLLECT taskType = usage.taskType || "general"
                AGGREGATE requests = SUM(1)
                RETURN { taskType, requests }
            `;
            const taskCursor = await db.query(taskQuery, { startDate });
            const taskData = await taskCursor.all();

            // Build usageData object
            const requestsByModel = {};
            const avgLatencyByModel = {};
            const errorRateByModel = {};
            let totalRequests = 0;

            for (const m of modelData) {
              requestsByModel[m.model] = m.requests;
              avgLatencyByModel[m.model] = Math.round(m.avgLatency || 0);
              errorRateByModel[m.model] = `${(m.errorRate || 0).toFixed(1)}%`;
              totalRequests += m.requests;
            }

            const requestsByTaskType = {};
            for (const t of taskData) {
              requestsByTaskType[t.taskType] = t.requests;
            }

            usageData = {
              requestsByTaskType,
              requestsByModel,
              avgLatencyByModel,
              errorRateByModel,
              totalRequests
            };
          } else {
            usageData = {
              requestsByTaskType: {},
              requestsByModel: {},
              avgLatencyByModel: {},
              errorRateByModel: {},
              totalRequests: 0
            };
          }
        } else if (!usageData) {
          usageData = {
            requestsByTaskType: {},
            requestsByModel: {},
            avgLatencyByModel: {},
            errorRateByModel: {},
            totalRequests: 0
          };
        }

        const recommendations = [];
        const goal = input.optimizationGoal || 'balanced';

        // Analyze task types and recommend profiles
        const taskTypeRecommendations = {};
        for (const taskType of Object.keys(usageData.requestsByTaskType || {})) {
          // Match task type to best profile
          let bestProfile = 'workflow-analysis'; // default

          if (taskType.includes('apex') || taskType.includes('code') || taskType.includes('trigger')) {
            bestProfile = 'code-generation';
          } else if (taskType.includes('security') || taskType.includes('audit') || taskType.includes('architecture')) {
            bestProfile = goal === 'cost' ? 'workflow-analysis' : 'complex-reasoning';
          } else if (taskType.includes('extract') || taskType.includes('json') || taskType.includes('schema')) {
            bestProfile = 'structured-extraction';
          } else if (taskType.includes('doc') || taskType.includes('explain')) {
            bestProfile = 'creative-content';
          } else if (taskType.includes('classify') || taskType.includes('simple') || taskType.includes('validate')) {
            bestProfile = 'quick-tasks';
          }

          taskTypeRecommendations[taskType] = bestProfile;
        }

        // Generate profile recommendation based on goal
        let recommendedDefaultProfile;
        let recommendedModel;

        switch (goal) {
          case 'cost':
            recommendedDefaultProfile = 'quick-tasks';
            recommendedModel = 'claude-sonnet-4-5-20250929';
            recommendations.push({
              type: 'profile',
              action: 'Use quick-tasks profile as default for cost optimization',
              impact: 'Reduces token usage and response times',
              tradeoff: 'May produce shorter, less detailed responses'
            });
            break;

          case 'quality':
            recommendedDefaultProfile = 'complex-reasoning';
            recommendedModel = 'claude-opus-4-1-20250805';
            recommendations.push({
              type: 'profile',
              action: 'Use complex-reasoning profile with Opus for highest quality',
              impact: 'Best reasoning and nuanced outputs',
              tradeoff: '10x cost increase compared to Sonnet'
            });
            break;

          case 'speed':
            recommendedDefaultProfile = 'quick-tasks';
            recommendedModel = 'claude-sonnet-4-5-20250929';
            recommendations.push({
              type: 'profile',
              action: 'Use quick-tasks profile with reduced maxTokens',
              impact: 'Fastest response times',
              tradeoff: 'May truncate complex responses'
            });
            break;

          case 'balanced':
          default:
            recommendedDefaultProfile = 'workflow-analysis';
            recommendedModel = 'claude-sonnet-4-5-20250929';
            recommendations.push({
              type: 'profile',
              action: 'Use workflow-analysis profile as balanced default',
              impact: 'Good balance of quality, speed, and cost',
              tradeoff: 'May not be optimal for extreme use cases'
            });
            break;
        }

        // Add task routing recommendation
        if (Object.keys(taskTypeRecommendations).length > 0) {
          recommendations.push({
            type: 'task-routing',
            action: 'Enable intelligent task routing',
            taskRouting: taskTypeRecommendations,
            impact: 'Routes each task type to optimal profile automatically',
            tradeoff: 'Slightly more complex configuration'
          });
        }

        // Check for error rate issues
        for (const [model, rate] of Object.entries(usageData.errorRateByModel || {})) {
          if (parseFloat(rate) > 3) {
            recommendations.push({
              type: 'reliability',
              action: `Increase retry attempts for ${model}`,
              currentValue: 3,
              recommendedValue: 5,
              impact: 'Reduces failed requests',
              tradeoff: 'May increase latency for failing requests'
            });
          }
        }

        // Check for latency issues
        for (const [model, latency] of Object.entries(usageData.avgLatencyByModel || {})) {
          if (latency > 60000) {
            recommendations.push({
              type: 'timeout',
              action: `Increase timeout for ${model}`,
              currentValue: '90s',
              recommendedValue: '180s',
              impact: 'Prevents timeouts on complex requests',
              tradeoff: 'Longer wait for truly stuck requests'
            });
          }
        }

        return {
          success: true,
          optimizationGoal: goal,
          recommendations,
          suggestedConfiguration: {
            defaultProfile: recommendedDefaultProfile,
            defaultModel: recommendedModel,
            taskRouting: taskTypeRecommendations,
            profileDetails: LLM_PROFILES[recommendedDefaultProfile]
          },
          estimatedImpact: {
            cost: goal === 'cost' ? '-30% to -50%' : goal === 'quality' ? '+500% to +900%' : 'neutral',
            quality: goal === 'quality' ? '+significant' : goal === 'cost' ? '-moderate' : 'maintained',
            speed: goal === 'speed' ? '+30% to +50%' : goal === 'quality' ? '-30% to -50%' : 'neutral'
          },
          generatedAt: new Date().toISOString()
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'apply_llm_profile',
    description: 'Apply an LLM configuration profile as the default. This updates the global configuration in the database.',
    input_schema: {
      type: 'object',
      properties: {
        profileName: {
          type: 'string',
          enum: ['code-generation', 'workflow-analysis', 'complex-reasoning', 'quick-tasks', 'creative-content', 'structured-extraction'],
          description: 'Name of the profile to apply'
        },
        scope: {
          type: 'string',
          enum: ['global', 'org'],
          description: 'Scope of the configuration change',
          default: 'global'
        },
        orgId: {
          type: 'string',
          description: 'Organization ID (required if scope is "org")'
        },
        confirm: {
          type: 'boolean',
          description: 'Confirmation required for global changes',
          default: false
        }
      },
      required: ['profileName']
    },
    handler: async (orchestrator, input) => {
      // Safety check for global changes
      if (input.scope !== 'org' && !input.confirm) {
        return {
          success: false,
          error: 'Global profile changes require confirmation. Set confirm: true to proceed.',
          warning: 'This will affect all organizations using global LLM config.',
          profileToApply: input.profileName,
          profileDetails: LLM_PROFILES[input.profileName]
        };
      }

      if (input.scope === 'org' && !input.orgId) {
        return {
          success: false,
          error: 'orgId is required when scope is "org"'
        };
      }

      try {
        const profile = LLM_PROFILES[input.profileName];
        if (!profile) {
          return { success: false, error: `Unknown profile: ${input.profileName}` };
        }

        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        // Ensure collection exists
        const collections = await db.listCollections();
        if (!collections.some(c => c.name === 'admin_service_configs')) {
          await db.createCollection('admin_service_configs');
        }

        const collection = db.collection('admin_service_configs');

        // Get latest version
        const versionQuery = `
          FOR config IN admin_service_configs
            FILTER config.serviceName == "LLMService"
            FILTER config.orgId == @orgId
            SORT config.version DESC
            LIMIT 1
            RETURN config.version
        `;

        const versionCursor = await db.query(versionQuery, {
          orgId: input.scope === 'org' ? input.orgId : null
        });
        const versions = await versionCursor.all();
        const newVersion = versions.length > 0 ? versions[0] + 1 : 1;

        // Create new config version
        const configDoc = {
          serviceName: 'LLMService',
          orgId: input.scope === 'org' ? input.orgId : null,
          version: newVersion,
          activeProfile: input.profileName,
          configuration: {
            model: profile.model,
            temperature: profile.temperature,
            maxTokens: profile.maxTokens,
            timeout: profile.timeout,
            retryAttempts: profile.retryAttempts
          },
          appliedAt: new Date().toISOString(),
          appliedBy: input._actor || 'claude-admin-agent'
        };

        await collection.save(configDoc);

        // Reload config in LLMService
        if (orchestrator.llmService?.loadSavedConfig) {
          await orchestrator.llmService.loadSavedConfig();
        }

        // Log to audit
        if (orchestrator.adminAgent?.auditLogger) {
          await orchestrator.adminAgent.auditLogger.log({
            action: 'apply_llm_profile',
            actor: input._actor || 'claude-admin-agent',
            resource: input.scope === 'org' ? input.orgId : 'global',
            resourceType: 'llm-config',
            operation: 'update',
            changes: { profileName: input.profileName, ...profile },
            status: 'success'
          });
        }

        return {
          success: true,
          message: `Applied "${input.profileName}" profile ${input.scope === 'org' ? `to org ${input.orgId}` : 'globally'}`,
          appliedProfile: {
            name: input.profileName,
            ...profile
          },
          version: newVersion,
          scope: input.scope,
          effectiveImmediately: true
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'configure_task_routing',
    description: 'Configure automatic task routing to use different LLM profiles for different task types. This enables intelligent profile selection based on workload.',
    input_schema: {
      type: 'object',
      properties: {
        taskRouting: {
          type: 'object',
          description: 'Mapping of task types to profile names (e.g., {"apex": "code-generation", "security-audit": "complex-reasoning"})'
        },
        scope: {
          type: 'string',
          enum: ['global', 'org'],
          default: 'global'
        },
        orgId: {
          type: 'string',
          description: 'Organization ID (required if scope is "org")'
        },
        confirm: {
          type: 'boolean',
          description: 'Confirmation required for global changes',
          default: false
        }
      },
      required: ['taskRouting']
    },
    handler: async (orchestrator, input) => {
      // Safety check
      if (input.scope !== 'org' && !input.confirm) {
        return {
          success: false,
          error: 'Global task routing changes require confirmation. Set confirm: true to proceed.',
          proposedRouting: input.taskRouting
        };
      }

      // Validate all profile names
      for (const [taskType, profileName] of Object.entries(input.taskRouting)) {
        if (!LLM_PROFILES[profileName]) {
          return {
            success: false,
            error: `Unknown profile "${profileName}" for task type "${taskType}"`,
            validProfiles: Object.keys(LLM_PROFILES)
          };
        }
      }

      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const collection = db.collection('admin_service_configs');

        // Get latest version
        const versionQuery = `
          FOR config IN admin_service_configs
            FILTER config.serviceName == "LLMService"
            FILTER config.orgId == @orgId
            SORT config.version DESC
            LIMIT 1
            RETURN config
        `;

        const cursor = await db.query(versionQuery, {
          orgId: input.scope === 'org' ? input.orgId : null
        });
        const configs = await cursor.all();
        const currentConfig = configs[0] || {};
        const newVersion = (currentConfig.version || 0) + 1;

        // Merge task routing with existing config
        const configDoc = {
          serviceName: 'LLMService',
          orgId: input.scope === 'org' ? input.orgId : null,
          version: newVersion,
          activeProfile: currentConfig.activeProfile || null,
          configuration: currentConfig.configuration || {},
          taskRouting: input.taskRouting,
          appliedAt: new Date().toISOString(),
          appliedBy: input._actor || 'claude-admin-agent'
        };

        await collection.save(configDoc);

        // Reload config
        if (orchestrator.llmService?.loadSavedConfig) {
          await orchestrator.llmService.loadSavedConfig();
        }

        return {
          success: true,
          message: `Configured task routing ${input.scope === 'org' ? `for org ${input.orgId}` : 'globally'}`,
          taskRouting: input.taskRouting,
          routingExplained: Object.entries(input.taskRouting).map(([task, profile]) => ({
            taskType: task,
            profile: profile,
            settings: LLM_PROFILES[profile]
          })),
          version: newVersion,
          effectiveImmediately: true
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_model_capabilities',
    description: 'Get detailed information about available Claude models including capabilities, pricing tiers, and recommended use cases.',
    input_schema: {
      type: 'object',
      properties: {
        modelId: {
          type: 'string',
          description: 'Specific model ID to get details for (optional - returns all if not specified)'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        if (input.modelId) {
          const model = ANTHROPIC_MODELS[input.modelId];
          if (!model) {
            return {
              success: false,
              error: `Unknown model: ${input.modelId}`,
              availableModels: Object.keys(ANTHROPIC_MODELS)
            };
          }
          return {
            success: true,
            model: { id: input.modelId, ...model }
          };
        }

        // Return all models with comparison
        const models = Object.entries(ANTHROPIC_MODELS).map(([id, model]) => ({
          id,
          ...model
        }));

        // Get current model in use
        const currentModel = orchestrator.llmService?.providers?.ANTHROPIC?.defaultModel;

        return {
          success: true,
          models,
          currentModel,
          comparison: {
            mostCostEffective: 'claude-sonnet-4-20250514',
            bestQuality: 'claude-opus-4-1-20250805',
            recommended: 'claude-sonnet-4-5-20250929',
            recommendation: 'Claude Sonnet 4.5 offers the best balance of capability, speed, and cost for most workloads'
          }
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'reset_llm_config',
    description: 'Reset LLM configuration to defaults. Removes custom profiles, task routing, and org-specific settings.',
    input_schema: {
      type: 'object',
      properties: {
        scope: {
          type: 'string',
          enum: ['global', 'org', 'all'],
          description: 'What to reset',
          default: 'global'
        },
        orgId: {
          type: 'string',
          description: 'Organization ID (required if scope is "org")'
        },
        confirm: {
          type: 'boolean',
          description: 'Confirmation required',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Reset requires confirmation. Set confirm: true to proceed.',
          warning: `This will reset ${input.scope} LLM configuration to defaults.`,
          affectedSettings: ['activeProfile', 'taskRouting', 'custom configuration']
        };
      }

      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        let deleteQuery;
        let bindVars = {};

        switch (input.scope) {
          case 'org':
            if (!input.orgId) {
              return { success: false, error: 'orgId required for org scope' };
            }
            deleteQuery = `
              FOR config IN admin_service_configs
                FILTER config.serviceName == "LLMService"
                FILTER config.orgId == @orgId
                REMOVE config IN admin_service_configs
            `;
            bindVars = { orgId: input.orgId };
            break;

          case 'all':
            deleteQuery = `
              FOR config IN admin_service_configs
                FILTER config.serviceName == "LLMService"
                REMOVE config IN admin_service_configs
            `;
            break;

          case 'global':
          default:
            deleteQuery = `
              FOR config IN admin_service_configs
                FILTER config.serviceName == "LLMService"
                FILTER config.orgId == null
                REMOVE config IN admin_service_configs
            `;
            break;
        }

        await db.query(deleteQuery, bindVars);

        // Reload config
        if (orchestrator.llmService?.loadSavedConfig) {
          await orchestrator.llmService.loadSavedConfig();
        }

        return {
          success: true,
          message: `Reset ${input.scope} LLM configuration to defaults`,
          newDefaults: {
            provider: 'anthropic',
            model: 'claude-sonnet-4-5-20250929',
            temperature: 0.7,
            maxTokens: 4000
          }
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  }
];

export default llmRecommendationTools;
