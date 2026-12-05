/**
 * Cost Management Tools for Claude Admin Agent
 *
 * Track LLM costs, set spending limits, forecast usage, and detect anomalies.
 * Uses LLMService analytics and stores limits in ArangoDB.
 */

// Cost rates per 1K tokens (approximate, update as needed)
const MODEL_COSTS = {
  // Anthropic Claude models
  'claude-opus-4-1-20250805': { input: 0.015, output: 0.075 },
  'claude-sonnet-4-5-20250929': { input: 0.003, output: 0.015 },
  'claude-sonnet-4-0-20250514': { input: 0.003, output: 0.015 },
  'claude-3-5-sonnet-20241022': { input: 0.003, output: 0.015 },
  'claude-3-5-haiku-20241022': { input: 0.0008, output: 0.004 },
  'claude-3-opus-20240229': { input: 0.015, output: 0.075 },
  'claude-3-sonnet-20240229': { input: 0.003, output: 0.015 },
  'claude-3-haiku-20240307': { input: 0.00025, output: 0.00125 },
  // Default fallback
  'default': { input: 0.003, output: 0.015 }
};

export const costManagementTools = [
  {
    name: 'get_llm_costs',
    description: 'Get detailed LLM cost breakdown by organization, task type, and model. Shows current period and historical data.',
    input_schema: {
      type: 'object',
      properties: {
        period: {
          type: 'string',
          enum: ['today', 'yesterday', 'week', 'month', 'all'],
          description: 'Time period for cost data',
          default: 'today'
        },
        orgId: {
          type: 'string',
          description: 'Filter by organization (optional)'
        },
        groupBy: {
          type: 'string',
          enum: ['model', 'taskType', 'org', 'hour', 'day'],
          description: 'How to group the cost breakdown',
          default: 'model'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        // Calculate date range
        const now = new Date();
        let startDate;
        switch (input.period) {
          case 'today':
            startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            break;
          case 'yesterday':
            startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
            break;
          case 'week':
            startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
            break;
          case 'month':
            startDate = new Date(now.getFullYear(), now.getMonth(), 1);
            break;
          default:
            startDate = null;
        }

        // Check for usage data collection
        const collections = await db.listCollections();
        const hasUsageData = collections.some(c => c.name === 'admin_llm_usage');

        // Initialize cost summary
        const costSummary = {
          period: input.period,
          startDate: startDate?.toISOString() || 'all time',
          endDate: now.toISOString(),
          totalCost: 0,
          totalTokens: { input: 0, output: 0 },
          totalRequests: 0,
          bySource: {
            admin_agent: { requests: 0, cost: 0, tokens: 0 },
            llm_service: { requests: 0, cost: 0, tokens: 0 }
          },
          breakdown: {}
        };

        // Query usage data from database
        if (hasUsageData) {
          // Get breakdown by source
          const sourceQuery = `
            FOR usage IN admin_llm_usage
              ${startDate ? 'FILTER usage.timestamp >= @startDate' : ''}
              COLLECT source = usage.source
              AGGREGATE
                requests = SUM(1),
                totalCost = SUM(usage.costUSD),
                inputTokens = SUM(usage.inputTokens),
                outputTokens = SUM(usage.outputTokens)
              RETURN {
                source,
                requests,
                totalCost,
                inputTokens,
                outputTokens
              }
          `;

          const bindVars = startDate ? { startDate: startDate.toISOString() } : {};
          const sourceCursor = await db.query(sourceQuery, bindVars);
          const sourceData = await sourceCursor.all();

          for (const data of sourceData) {
            const source = data.source || 'unknown';
            costSummary.bySource[source] = {
              requests: data.requests || 0,
              cost: data.totalCost || 0,
              tokens: (data.inputTokens || 0) + (data.outputTokens || 0)
            };
            costSummary.totalCost += data.totalCost || 0;
            costSummary.totalRequests += data.requests || 0;
            costSummary.totalTokens.input += data.inputTokens || 0;
            costSummary.totalTokens.output += data.outputTokens || 0;
          }

          // Get breakdown by model or taskType
          let groupQuery;
          if (input.groupBy === 'model') {
            groupQuery = `
              FOR usage IN admin_llm_usage
                ${startDate ? 'FILTER usage.timestamp >= @startDate' : ''}
                COLLECT model = usage.model
                AGGREGATE
                  requests = SUM(1),
                  totalCost = SUM(usage.costUSD),
                  inputTokens = SUM(usage.inputTokens),
                  outputTokens = SUM(usage.outputTokens),
                  avgLatency = AVG(usage.responseTimeMs),
                  adminAgentCount = SUM(usage.source == "admin_agent" ? 1 : 0),
                  llmServiceCount = SUM(usage.source == "llm_service" ? 1 : 0)
                RETURN {
                  key: model,
                  requests,
                  totalCost,
                  inputTokens,
                  outputTokens,
                  avgLatency,
                  adminAgentCount,
                  llmServiceCount
                }
            `;
          } else if (input.groupBy === 'taskType') {
            groupQuery = `
              FOR usage IN admin_llm_usage
                ${startDate ? 'FILTER usage.timestamp >= @startDate' : ''}
                COLLECT taskType = usage.taskType || "general"
                AGGREGATE
                  requests = SUM(1),
                  totalCost = SUM(usage.costUSD),
                  inputTokens = SUM(usage.inputTokens),
                  outputTokens = SUM(usage.outputTokens)
                RETURN {
                  key: taskType,
                  requests,
                  totalCost,
                  inputTokens,
                  outputTokens
                }
            `;
          } else {
            groupQuery = `
              FOR usage IN admin_llm_usage
                ${startDate ? 'FILTER usage.timestamp >= @startDate' : ''}
                COLLECT date = usage.date
                AGGREGATE
                  requests = SUM(1),
                  totalCost = SUM(usage.costUSD),
                  inputTokens = SUM(usage.inputTokens),
                  outputTokens = SUM(usage.outputTokens)
                SORT date DESC
                RETURN {
                  key: date,
                  requests,
                  totalCost,
                  inputTokens,
                  outputTokens
                }
            `;
          }

          const groupCursor = await db.query(groupQuery, bindVars);
          const groupData = await groupCursor.all();

          for (const data of groupData) {
            costSummary.breakdown[data.key] = {
              requests: data.requests,
              cost: `$${(data.totalCost || 0).toFixed(6)}`,
              inputTokens: data.inputTokens || 0,
              outputTokens: data.outputTokens || 0,
              avgLatency: data.avgLatency ? `${Math.round(data.avgLatency)}ms` : 'N/A',
              ...(data.adminAgentCount !== undefined && {
                sources: {
                  admin_agent: data.adminAgentCount,
                  llm_service: data.llmServiceCount
                }
              })
            };
          }
        }

        // Also get live in-memory analytics from LLMService
        let liveAnalytics = null;
        if (orchestrator.llmService?.getUsageAnalytics) {
          liveAnalytics = orchestrator.llmService.getUsageAnalytics();
        }

        return {
          success: true,
          summary: {
            totalCost: `$${costSummary.totalCost.toFixed(6)}`,
            totalRequests: costSummary.totalRequests,
            totalTokens: costSummary.totalTokens,
            avgCostPerRequest: costSummary.totalRequests > 0
              ? `$${(costSummary.totalCost / costSummary.totalRequests).toFixed(6)}`
              : 'N/A',
            period: input.period
          },
          bySource: {
            admin_agent: {
              requests: costSummary.bySource.admin_agent?.requests || 0,
              cost: `$${(costSummary.bySource.admin_agent?.cost || 0).toFixed(6)}`,
              tokens: costSummary.bySource.admin_agent?.tokens || 0,
              description: 'Claude Admin Agent (tool execution)'
            },
            llm_service: {
              requests: costSummary.bySource.llm_service?.requests || 0,
              cost: `$${(costSummary.bySource.llm_service?.cost || 0).toFixed(6)}`,
              tokens: costSummary.bySource.llm_service?.tokens || 0,
              description: 'LLM Service (workflow analysis, code generation)'
            }
          },
          breakdown: costSummary.breakdown,
          liveSessionAnalytics: liveAnalytics ? {
            requestsByModel: liveAnalytics.requestsByModel,
            requestsByTaskType: liveAnalytics.requestsByTaskType,
            note: 'In-memory analytics for current session only'
          } : null,
          modelRates: MODEL_COSTS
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
    name: 'get_cost_summary',
    description: 'Get a high-level cost summary with key metrics and alerts.',
    input_schema: {
      type: 'object',
      properties: {}
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;
        const collections = await db.listCollections();

        // Get spending limits
        let limits = {};
        if (collections.some(c => c.name === 'admin_spending_limits')) {
          const query = `
            FOR doc IN admin_spending_limits
              FILTER doc.enabled == true
              RETURN doc
          `;
          const cursor = await db.query(query);
          const limitDocs = await cursor.all();
          for (const l of limitDocs) {
            limits[l.orgId || 'global'] = l;
          }
        }

        // Get usage from database for today
        const today = new Date().toISOString().split('T')[0];
        let todayCost = 0;
        let todayRequests = 0;
        let bySource = { admin_agent: 0, llm_service: 0 };
        let topModels = [];

        if (collections.some(c => c.name === 'admin_llm_usage')) {
          // Today's costs by source
          const sourceQuery = `
            FOR usage IN admin_llm_usage
              FILTER usage.date == @today
              COLLECT source = usage.source
              AGGREGATE
                requests = SUM(1),
                cost = SUM(usage.costUSD)
              RETURN { source, requests, cost }
          `;
          const sourceCursor = await db.query(sourceQuery, { today });
          const sourceData = await sourceCursor.all();

          for (const s of sourceData) {
            todayCost += s.cost || 0;
            todayRequests += s.requests || 0;
            if (s.source) bySource[s.source] = s.cost || 0;
          }

          // Top models
          const modelQuery = `
            FOR usage IN admin_llm_usage
              FILTER usage.date == @today
              COLLECT model = usage.model
              AGGREGATE requests = SUM(1), cost = SUM(usage.costUSD)
              SORT requests DESC
              LIMIT 5
              RETURN { model, requests, cost }
          `;
          const modelCursor = await db.query(modelQuery, { today });
          topModels = await modelCursor.all();
        }

        // Check limits
        const alerts = [];
        const globalLimit = limits.global;
        if (globalLimit && globalLimit.dailyLimit) {
          const usagePercent = (todayCost / globalLimit.dailyLimit) * 100;
          if (usagePercent >= 100) {
            alerts.push({
              severity: 'critical',
              message: `Daily spending limit exceeded: $${todayCost.toFixed(4)} / $${globalLimit.dailyLimit}`
            });
          } else if (usagePercent >= 80) {
            alerts.push({
              severity: 'warning',
              message: `Approaching daily limit: ${usagePercent.toFixed(1)}% used`
            });
          }
        }

        return {
          success: true,
          today: {
            date: today,
            totalCost: `$${todayCost.toFixed(6)}`,
            totalRequests: todayRequests,
            bySource: {
              admin_agent: `$${(bySource.admin_agent || 0).toFixed(6)}`,
              llm_service: `$${(bySource.llm_service || 0).toFixed(6)}`
            }
          },
          limits: {
            global: globalLimit ? {
              dailyLimit: `$${globalLimit.dailyLimit}`,
              monthlyLimit: globalLimit.monthlyLimit ? `$${globalLimit.monthlyLimit}` : 'none',
              usagePercent: globalLimit.dailyLimit ? `${((todayCost / globalLimit.dailyLimit) * 100).toFixed(1)}%` : 'N/A'
            } : 'No global limit set',
            orgLimits: Object.keys(limits).filter(k => k !== 'global').length
          },
          alerts: alerts.length > 0 ? alerts : [{ severity: 'info', message: 'No cost alerts' }],
          topModels: topModels.map(m => ({
            model: m.model,
            requests: m.requests,
            cost: `$${(m.cost || 0).toFixed(6)}`
          })),
          recommendations: generateCostRecommendations(null, todayCost, limits)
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
    name: 'set_spending_limit',
    description: 'Set spending limits for LLM usage. Can be global or per-organization.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID (leave empty for global limit)'
        },
        dailyLimit: {
          type: 'number',
          description: 'Maximum daily spend in USD',
          minimum: 0.01
        },
        monthlyLimit: {
          type: 'number',
          description: 'Maximum monthly spend in USD',
          minimum: 0.01
        },
        action: {
          type: 'string',
          enum: ['warn', 'throttle', 'block'],
          description: 'Action when limit is reached',
          default: 'warn'
        },
        notifyChannels: {
          type: 'array',
          items: { type: 'string' },
          description: 'Notification channels when limit is approached/reached'
        },
        enabled: {
          type: 'boolean',
          description: 'Whether limit is active',
          default: true
        }
      },
      required: ['dailyLimit']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;
        const collection = db.collection('admin_spending_limits');

        // Ensure collection exists
        try {
          await collection.create();
        } catch (e) {
          if (e.code !== 409) throw e;
        }

        const scopeId = input.orgId || 'global';

        // Check for existing limit
        const existingQuery = `
          FOR doc IN admin_spending_limits
            FILTER doc.orgId == @scopeId OR (doc.orgId == null AND @scopeId == "global")
            RETURN doc
        `;
        const cursor = await db.query(existingQuery, { scopeId });
        const existing = await cursor.all();

        const limitDoc = {
          orgId: input.orgId || null,
          dailyLimit: input.dailyLimit,
          monthlyLimit: input.monthlyLimit || null,
          action: input.action || 'warn',
          notifyChannels: input.notifyChannels || [],
          enabled: input.enabled !== false,
          updatedAt: new Date().toISOString(),
          updatedBy: input._actor || 'claude-admin-agent'
        };

        if (existing.length > 0) {
          limitDoc._key = existing[0]._key;
          limitDoc.createdAt = existing[0].createdAt;
          await collection.replace(existing[0]._key, limitDoc);
        } else {
          limitDoc.createdAt = new Date().toISOString();
          limitDoc.currentDailyUsage = 0;
          limitDoc.currentMonthlyUsage = 0;
          await collection.save(limitDoc);
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'set_spending_limit',
          actor: input._actor || 'claude-admin-agent',
          resource: scopeId,
          resourceType: 'spending-limit',
          operation: existing.length > 0 ? 'update' : 'create',
          changes: limitDoc,
          status: 'success'
        });

        return {
          success: true,
          message: existing.length > 0
            ? `Updated spending limit for: ${scopeId}`
            : `Created spending limit for: ${scopeId}`,
          limit: {
            scope: scopeId,
            dailyLimit: `$${input.dailyLimit.toFixed(2)}`,
            monthlyLimit: input.monthlyLimit ? `$${input.monthlyLimit.toFixed(2)}` : 'none',
            action: limitDoc.action,
            enabled: limitDoc.enabled
          },
          actionExplanation: {
            warn: 'Send notifications when limit is approached/reached',
            throttle: 'Slow down requests when near limit',
            block: 'Block new LLM requests when limit is reached'
          }[limitDoc.action]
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
    name: 'get_spending_limits',
    description: 'View all configured spending limits and their current usage.',
    input_schema: {
      type: 'object',
      properties: {
        includeDisabled: {
          type: 'boolean',
          description: 'Include disabled limits',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        // Check if collection exists
        const collections = await db.listCollections();
        if (!collections.some(c => c.name === 'admin_spending_limits')) {
          return {
            success: true,
            limits: [],
            message: 'No spending limits configured. Use set_spending_limit to create one.',
            recommendation: 'Start with a global daily limit to prevent unexpected costs.'
          };
        }

        let query = 'FOR doc IN admin_spending_limits';
        if (!input.includeDisabled) {
          query += ' FILTER doc.enabled == true';
        }
        query += ' SORT doc.orgId RETURN doc';

        const cursor = await db.query(query);
        const limits = await cursor.all();

        return {
          success: true,
          summary: {
            total: limits.length,
            enabled: limits.filter(l => l.enabled).length,
            global: limits.some(l => !l.orgId) ? 'configured' : 'not set'
          },
          limits: limits.map(l => ({
            scope: l.orgId || 'global',
            dailyLimit: `$${l.dailyLimit.toFixed(2)}`,
            monthlyLimit: l.monthlyLimit ? `$${l.monthlyLimit.toFixed(2)}` : 'none',
            currentDailyUsage: l.currentDailyUsage ? `$${l.currentDailyUsage.toFixed(4)}` : '$0',
            currentMonthlyUsage: l.currentMonthlyUsage ? `$${l.currentMonthlyUsage.toFixed(4)}` : '$0',
            dailyUsagePercent: l.currentDailyUsage
              ? `${((l.currentDailyUsage / l.dailyLimit) * 100).toFixed(1)}%`
              : '0%',
            action: l.action,
            enabled: l.enabled,
            lastUpdated: l.updatedAt
          }))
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
    name: 'get_cost_forecast',
    description: 'Forecast future LLM costs based on current usage patterns.',
    input_schema: {
      type: 'object',
      properties: {
        forecastDays: {
          type: 'number',
          description: 'Number of days to forecast',
          default: 30,
          minimum: 1,
          maximum: 90
        },
        includeSeasonality: {
          type: 'boolean',
          description: 'Account for weekday/weekend patterns',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        // Get historical data
        const collections = await db.listCollections();
        let historicalDays = [];

        if (collections.some(c => c.name === 'admin_llm_costs')) {
          const query = `
            FOR cost IN admin_llm_costs
              FILTER cost.timestamp >= DATE_SUBTRACT(DATE_NOW(), 30, "day")
              COLLECT date = DATE_FORMAT(cost.timestamp, "%Y-%m-%d"),
                      dayOfWeek = DATE_DAYOFWEEK(cost.timestamp)
              AGGREGATE dailyCost = SUM(cost.cost)
              SORT date
              RETURN { date, dayOfWeek, dailyCost }
          `;

          try {
            const cursor = await db.query(query);
            historicalDays = await cursor.all();
          } catch (e) {
            // May be empty
          }
        }

        // Get current session data
        let currentDayCost = 0;
        if (orchestrator.llmService?.getUsageAnalytics) {
          const analytics = orchestrator.llmService.getUsageAnalytics();
          for (const [model, data] of Object.entries(analytics.requestsByModel || {})) {
            const rates = MODEL_COSTS[model] || MODEL_COSTS.default;
            currentDayCost += ((data.inputTokens || 0) / 1000 * rates.input);
            currentDayCost += ((data.outputTokens || 0) / 1000 * rates.output);
          }
        }

        // Calculate averages
        const avgDailyCost = historicalDays.length > 0
          ? historicalDays.reduce((sum, d) => sum + d.dailyCost, 0) / historicalDays.length
          : currentDayCost;

        // Weekday vs weekend patterns
        let weekdayAvg = avgDailyCost;
        let weekendAvg = avgDailyCost;

        if (input.includeSeasonality && historicalDays.length >= 7) {
          const weekdays = historicalDays.filter(d => d.dayOfWeek >= 1 && d.dayOfWeek <= 5);
          const weekends = historicalDays.filter(d => d.dayOfWeek === 0 || d.dayOfWeek === 6);

          if (weekdays.length > 0) {
            weekdayAvg = weekdays.reduce((sum, d) => sum + d.dailyCost, 0) / weekdays.length;
          }
          if (weekends.length > 0) {
            weekendAvg = weekends.reduce((sum, d) => sum + d.dailyCost, 0) / weekends.length;
          }
        }

        // Generate forecast
        const forecast = [];
        let runningTotal = 0;
        const startDate = new Date();

        for (let i = 1; i <= input.forecastDays; i++) {
          const date = new Date(startDate.getTime() + i * 24 * 60 * 60 * 1000);
          const dayOfWeek = date.getDay();
          const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
          const expectedCost = input.includeSeasonality
            ? (isWeekend ? weekendAvg : weekdayAvg)
            : avgDailyCost;

          runningTotal += expectedCost;

          if (i <= 7 || i === input.forecastDays || i % 7 === 0) {
            forecast.push({
              date: date.toISOString().split('T')[0],
              dayOfWeek: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dayOfWeek],
              expectedCost: `$${expectedCost.toFixed(4)}`,
              cumulativeCost: `$${runningTotal.toFixed(2)}`
            });
          }
        }

        // Calculate confidence
        const dataQuality = historicalDays.length >= 14 ? 'high' :
                           historicalDays.length >= 7 ? 'medium' : 'low';

        return {
          success: true,
          methodology: {
            basedOn: historicalDays.length > 0
              ? `${historicalDays.length} days of historical data`
              : 'current session data only',
            includesSeasonality: input.includeSeasonality,
            confidence: dataQuality
          },
          currentMetrics: {
            avgDailyCost: `$${avgDailyCost.toFixed(4)}`,
            weekdayAvg: `$${weekdayAvg.toFixed(4)}`,
            weekendAvg: `$${weekendAvg.toFixed(4)}`,
            todaySoFar: `$${currentDayCost.toFixed(4)}`
          },
          forecast: forecast,
          projectedTotals: {
            next7Days: `$${(runningTotal * 7 / input.forecastDays).toFixed(2)}`,
            next30Days: `$${(avgDailyCost * 30).toFixed(2)}`,
            forecastPeriod: `$${runningTotal.toFixed(2)} over ${input.forecastDays} days`
          },
          recommendations: [
            avgDailyCost > 10 ? 'Consider using Haiku for simple tasks to reduce costs' : null,
            weekendAvg < weekdayAvg * 0.5 ? 'Usage drops significantly on weekends' : null,
            dataQuality === 'low' ? 'Collect more data for accurate forecasts' : null
          ].filter(Boolean)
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
    name: 'get_cost_anomalies',
    description: 'Detect unusual spending patterns that may indicate issues or misuse.',
    input_schema: {
      type: 'object',
      properties: {
        sensitivityLevel: {
          type: 'string',
          enum: ['low', 'medium', 'high'],
          description: 'Anomaly detection sensitivity',
          default: 'medium'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        // Sensitivity thresholds (standard deviations from mean)
        const thresholds = {
          low: 3,
          medium: 2,
          high: 1.5
        };
        const threshold = thresholds[input.sensitivityLevel];

        // Get historical cost data
        const collections = await db.listCollections();
        let costData = [];

        if (collections.some(c => c.name === 'admin_llm_costs')) {
          const query = `
            FOR cost IN admin_llm_costs
              FILTER cost.timestamp >= DATE_SUBTRACT(DATE_NOW(), 14, "day")
              RETURN {
                timestamp: cost.timestamp,
                cost: cost.cost,
                model: cost.model,
                orgId: cost.orgId,
                taskType: cost.taskType,
                tokens: cost.inputTokens + cost.outputTokens
              }
          `;

          try {
            const cursor = await db.query(query);
            costData = await cursor.all();
          } catch (e) {
            // May be empty
          }
        }

        // Analyze current session
        const anomalies = [];
        let liveData = null;

        if (orchestrator.llmService?.getUsageAnalytics) {
          liveData = orchestrator.llmService.getUsageAnalytics();

          // Check for unusual patterns in current session
          const requestsByModel = liveData.requestsByModel || {};
          const requestsByTask = liveData.requestsByTaskType || {};

          // High cost per request
          for (const [model, data] of Object.entries(requestsByModel)) {
            if (data.count > 0) {
              const rates = MODEL_COSTS[model] || MODEL_COSTS.default;
              const avgCostPerRequest = (
                (data.inputTokens / data.count / 1000 * rates.input) +
                (data.outputTokens / data.count / 1000 * rates.output)
              );

              // Flag if using expensive model heavily
              if (model.includes('opus') && data.count > 10) {
                anomalies.push({
                  type: 'expensive_model_heavy_use',
                  severity: 'warning',
                  message: `Heavy use of Opus model: ${data.count} requests`,
                  cost: `~$${(avgCostPerRequest * data.count).toFixed(2)}`,
                  recommendation: 'Consider using Sonnet for simpler tasks'
                });
              }

              // Unusually high tokens per request
              const avgTokens = (data.inputTokens + data.outputTokens) / data.count;
              if (avgTokens > 10000) {
                anomalies.push({
                  type: 'high_token_usage',
                  severity: 'info',
                  message: `High average tokens per request for ${model}: ${avgTokens.toFixed(0)}`,
                  recommendation: 'Review prompts for unnecessary verbosity'
                });
              }
            }
          }

          // High error rates (wasted cost)
          for (const [taskType, data] of Object.entries(requestsByTask)) {
            if (data.count > 5) {
              const errorRate = (data.count - (data.successes || data.count)) / data.count;
              if (errorRate > 0.2) {
                anomalies.push({
                  type: 'high_error_rate',
                  severity: 'warning',
                  message: `High error rate for ${taskType}: ${(errorRate * 100).toFixed(1)}%`,
                  wastedRequests: Math.round(data.count * errorRate),
                  recommendation: 'Investigate failing requests to reduce wasted costs'
                });
              }
            }
          }
        }

        // Statistical analysis of historical data
        if (costData.length >= 7) {
          // Group by hour to find hourly patterns
          const hourlyTotals = {};
          for (const record of costData) {
            const hour = new Date(record.timestamp).getHours();
            hourlyTotals[hour] = (hourlyTotals[hour] || 0) + record.cost;
          }

          // Calculate mean and std dev
          const values = Object.values(hourlyTotals);
          const mean = values.reduce((a, b) => a + b, 0) / values.length;
          const stdDev = Math.sqrt(
            values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / values.length
          );

          // Find anomalous hours
          for (const [hour, total] of Object.entries(hourlyTotals)) {
            const zScore = (total - mean) / stdDev;
            if (Math.abs(zScore) > threshold) {
              anomalies.push({
                type: 'unusual_hourly_cost',
                severity: zScore > 0 ? 'warning' : 'info',
                message: `Unusual cost at hour ${hour}: ${zScore > 0 ? 'above' : 'below'} normal`,
                cost: `$${total.toFixed(4)}`,
                deviation: `${zScore.toFixed(1)} standard deviations`
              });
            }
          }
        }

        return {
          success: true,
          sensitivity: input.sensitivityLevel,
          analysisScope: {
            historicalRecords: costData.length,
            currentSession: liveData ? 'included' : 'not available'
          },
          anomalies: anomalies.length > 0 ? anomalies : [{
            type: 'none',
            severity: 'info',
            message: 'No anomalies detected in current data'
          }],
          summary: {
            totalAnomalies: anomalies.length,
            critical: anomalies.filter(a => a.severity === 'critical').length,
            warning: anomalies.filter(a => a.severity === 'warning').length,
            info: anomalies.filter(a => a.severity === 'info').length
          },
          tip: anomalies.length === 0 && costData.length < 7
            ? 'Collect more data for better anomaly detection'
            : null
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
    name: 'record_llm_cost',
    description: 'Record an LLM request cost for tracking. Usually called automatically by the system.',
    input_schema: {
      type: 'object',
      properties: {
        model: {
          type: 'string',
          description: 'Model used'
        },
        inputTokens: {
          type: 'number',
          description: 'Input tokens used'
        },
        outputTokens: {
          type: 'number',
          description: 'Output tokens used'
        },
        orgId: {
          type: 'string',
          description: 'Organization ID'
        },
        taskType: {
          type: 'string',
          description: 'Type of task'
        },
        latency: {
          type: 'number',
          description: 'Request latency in ms'
        }
      },
      required: ['model', 'inputTokens', 'outputTokens']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;
        const collection = db.collection('admin_llm_costs');

        // Ensure collection exists
        try {
          await collection.create();
        } catch (e) {
          if (e.code !== 409) throw e;
        }

        // Calculate cost
        const rates = MODEL_COSTS[input.model] || MODEL_COSTS.default;
        const cost = (input.inputTokens / 1000 * rates.input) +
                     (input.outputTokens / 1000 * rates.output);

        const costRecord = {
          timestamp: new Date().toISOString(),
          model: input.model,
          inputTokens: input.inputTokens,
          outputTokens: input.outputTokens,
          cost: cost,
          orgId: input.orgId || null,
          taskType: input.taskType || 'unknown',
          latency: input.latency || null
        };

        await collection.save(costRecord);

        // Update spending limit usage
        await updateSpendingLimitUsage(db, input.orgId, cost);

        return {
          success: true,
          recorded: {
            cost: `$${cost.toFixed(6)}`,
            model: input.model,
            tokens: input.inputTokens + input.outputTokens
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

// Helper functions

function calculateCostTrends(historicalData, liveAnalytics) {
  if (!historicalData || historicalData.length < 2) {
    return { trend: 'insufficient data', change: 'N/A' };
  }

  const recent = historicalData.slice(0, 3);
  const older = historicalData.slice(-3);

  const recentAvg = recent.reduce((sum, d) => sum + d.totalCost, 0) / recent.length;
  const olderAvg = older.reduce((sum, d) => sum + d.totalCost, 0) / older.length;

  const change = olderAvg > 0 ? ((recentAvg - olderAvg) / olderAvg) * 100 : 0;

  return {
    trend: change > 10 ? 'increasing' : change < -10 ? 'decreasing' : 'stable',
    change: `${change > 0 ? '+' : ''}${change.toFixed(1)}%`,
    recentAvgDaily: `$${recentAvg.toFixed(4)}`,
    olderAvgDaily: `$${olderAvg.toFixed(4)}`
  };
}

function generateCostRecommendations(analytics, currentCost, limits) {
  const recommendations = [];

  if (!analytics) {
    recommendations.push({
      priority: 'high',
      action: 'Enable LLM analytics for cost tracking',
      impact: 'Required for accurate cost management'
    });
    return recommendations;
  }

  // Check model usage
  const modelUsage = analytics.requestsByModel || {};
  const opusUsage = Object.entries(modelUsage)
    .filter(([m]) => m.includes('opus'))
    .reduce((sum, [, d]) => sum + (d.count || 0), 0);

  const totalRequests = Object.values(modelUsage)
    .reduce((sum, d) => sum + (d.count || 0), 0);

  if (opusUsage > totalRequests * 0.3) {
    recommendations.push({
      priority: 'medium',
      action: 'Reduce Opus usage for simple tasks',
      impact: `Opus is ${((opusUsage / totalRequests) * 100).toFixed(0)}% of requests - consider Sonnet for routine tasks`,
      potentialSavings: 'Up to 80% per request'
    });
  }

  // Check if limits are set
  if (!limits.global) {
    recommendations.push({
      priority: 'high',
      action: 'Set a global spending limit',
      impact: 'Prevents unexpected cost overruns'
    });
  }

  // Check error rates
  const errorRate = analytics.errors / (totalRequests || 1);
  if (errorRate > 0.05) {
    recommendations.push({
      priority: 'medium',
      action: 'Investigate high LLM error rate',
      impact: `${(errorRate * 100).toFixed(1)}% of requests failing - wasted costs`
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      priority: 'low',
      action: 'Continue monitoring',
      impact: 'Cost management looks healthy'
    });
  }

  return recommendations;
}

async function updateSpendingLimitUsage(db, orgId, cost) {
  try {
    // Update both org-specific and global limits
    const scopes = orgId ? [orgId, null] : [null];

    for (const scope of scopes) {
      const query = `
        FOR doc IN admin_spending_limits
          FILTER doc.orgId == @scope
          UPDATE doc WITH {
            currentDailyUsage: (doc.currentDailyUsage || 0) + @cost,
            currentMonthlyUsage: (doc.currentMonthlyUsage || 0) + @cost,
            lastUpdated: @now
          } IN admin_spending_limits
      `;

      await db.query(query, {
        scope: scope,
        cost: cost,
        now: new Date().toISOString()
      });
    }
  } catch (e) {
    // Limit tracking is non-critical
    console.warn('Failed to update spending limit usage:', e.message);
  }
}

export default costManagementTools;
