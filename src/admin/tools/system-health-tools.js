/**
 * System Health & Monitoring Tools for Claude Admin Agent
 *
 * Monitor system health, services status, errors, and performance
 */

export const systemHealthTools = [
  {
    name: 'get_system_health',
    description: 'Get comprehensive system health status including all services, database, cache, and LLM connectivity.',
    input_schema: {
      type: 'object',
      properties: {
        includeDetails: {
          type: 'boolean',
          description: 'Include detailed status for each component',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const health = {
          status: 'healthy',
          timestamp: new Date().toISOString(),
          components: {},
          issues: []
        };

        // Check ArangoDB
        try {
          if (orchestrator.arango?.db) {
            const start = Date.now();
            await orchestrator.arango.db.query('RETURN 1');
            const latency = Date.now() - start;

            health.components.database = {
              status: 'healthy',
              type: 'ArangoDB',
              latency: `${latency}ms`,
              connected: true
            };

            if (input.includeDetails) {
              const collections = await orchestrator.arango.db.listCollections();
              health.components.database.collections = collections.length;
            }
          } else {
            health.components.database = { status: 'unavailable', connected: false };
            health.issues.push('Database not connected');
          }
        } catch (error) {
          health.components.database = { status: 'error', error: error.message };
          health.issues.push(`Database error: ${error.message}`);
        }

        // Check Redis
        try {
          if (orchestrator.redisClient || orchestrator.cache) {
            const redis = orchestrator.redisClient || orchestrator.cache?.redis;
            if (redis) {
              const start = Date.now();
              await redis.ping();
              const latency = Date.now() - start;

              health.components.cache = {
                status: 'healthy',
                type: 'Redis',
                latency: `${latency}ms`,
                connected: true
              };

              if (input.includeDetails) {
                try {
                  const info = await redis.info('keyspace');
                  health.components.cache.info = info;
                } catch (e) {
                  // Info might not be available
                }
              }
            } else {
              health.components.cache = { status: 'unavailable', connected: false };
            }
          } else {
            health.components.cache = { status: 'unavailable', connected: false };
            health.issues.push('Cache not connected');
          }
        } catch (error) {
          health.components.cache = { status: 'error', error: error.message };
          health.issues.push(`Cache error: ${error.message}`);
        }

        // Check LLM Service
        try {
          if (orchestrator.llmService) {
            // Get actual config from LLM service
            const llmProviders = orchestrator.llmService.providers || {};
            const anthropicConfig = llmProviders.ANTHROPIC || {};
            health.components.llm = {
              status: 'available',
              provider: 'anthropic',
              model: anthropicConfig.defaultModel || process.env.DEFAULT_MODEL_CLAUDE || 'claude-sonnet-4-5-20250929'
            };
          } else {
            health.components.llm = { status: 'unavailable' };
            health.issues.push('LLM service not initialized');
          }
        } catch (error) {
          health.components.llm = { status: 'error', error: error.message };
        }

        // Check registered services
        const registeredServices = [];
        if (orchestrator.services) {
          for (const [name, service] of orchestrator.services) {
            registeredServices.push({
              name: name,
              initialized: !!service
            });
          }
        }
        health.components.services = {
          status: registeredServices.length > 0 ? 'healthy' : 'degraded',
          count: registeredServices.length,
          list: input.includeDetails ? registeredServices : undefined
        };

        // Check Admin Agent
        if (orchestrator.adminAgent) {
          health.components.adminAgent = {
            status: 'healthy',
            toolCount: orchestrator.adminAgent.tools?.length || 0
          };
        } else {
          health.components.adminAgent = { status: 'unavailable' };
        }

        // Overall status determination
        const componentStatuses = Object.values(health.components).map(c => c.status);
        if (componentStatuses.includes('error')) {
          health.status = 'unhealthy';
        } else if (componentStatuses.includes('unavailable') || componentStatuses.includes('degraded')) {
          health.status = 'degraded';
        }

        return {
          success: true,
          health: health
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
    name: 'get_service_health',
    description: 'Get detailed health status for a specific service.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Name of the service to check (e.g., "salesforce", "llmService", "recipeExecutor")'
        }
      },
      required: ['serviceName']
    },
    handler: async (orchestrator, input) => {
      try {
        const serviceName = input.serviceName.toLowerCase();
        let service = null;
        let serviceInfo = {
          name: input.serviceName,
          status: 'unknown',
          details: {}
        };

        // Check various service locations
        if (orchestrator.services?.has(serviceName)) {
          service = orchestrator.services.get(serviceName);
        } else if (orchestrator[serviceName]) {
          service = orchestrator[serviceName];
        } else if (orchestrator[`${serviceName}Service`]) {
          service = orchestrator[`${serviceName}Service`];
        }

        if (!service) {
          return {
            success: true,
            service: {
              name: input.serviceName,
              status: 'not_found',
              message: `Service "${input.serviceName}" not found in orchestrator`
            }
          };
        }

        serviceInfo.status = 'available';
        serviceInfo.type = service.constructor?.name || 'Unknown';

        // Check for health method
        if (typeof service.health === 'function') {
          try {
            const health = await service.health();
            serviceInfo.health = health;
          } catch (e) {
            serviceInfo.healthError = e.message;
          }
        }

        // Check for isHealthy method
        if (typeof service.isHealthy === 'function') {
          try {
            serviceInfo.isHealthy = await service.isHealthy();
          } catch (e) {
            serviceInfo.isHealthy = false;
          }
        }

        // Check for getStats method
        if (typeof service.getStats === 'function') {
          try {
            serviceInfo.stats = await service.getStats();
          } catch (e) {
            // Stats not available
          }
        }

        return {
          success: true,
          service: serviceInfo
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
    name: 'get_error_summary',
    description: 'Get summary of recent errors from audit logs and system logs.',
    input_schema: {
      type: 'object',
      properties: {
        hours: {
          type: 'number',
          description: 'Look back period in hours',
          default: 24
        },
        limit: {
          type: 'number',
          description: 'Maximum number of errors to return',
          default: 50
        },
        groupBy: {
          type: 'string',
          enum: ['action', 'resource', 'actor', 'none'],
          description: 'Group errors by field',
          default: 'action'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const hours = input.hours || 24;
        const limit = input.limit || 50;
        const cutoffTime = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

        // Check if audit log exists
        const auditCollection = db.collection('admin_audit_log');
        const exists = await auditCollection.exists();

        if (!exists) {
          return {
            success: true,
            message: 'No error logs available (audit log collection does not exist)',
            errors: [],
            summary: { total: 0 }
          };
        }

        // Query for errors
        const query = `
          FOR a IN admin_audit_log
            FILTER a.status == 'error'
            FILTER a.timestamp >= @cutoff
            SORT a.timestamp DESC
            LIMIT @limit
            RETURN {
              timestamp: a.timestamp,
              action: a.action,
              resource: a.resource,
              resourceType: a.resourceType,
              actor: a.actor,
              error: a.metadata.error
            }
        `;

        const cursor = await db.query(query, { cutoff: cutoffTime, limit: limit });
        const errors = await cursor.all();

        // Group if requested
        let grouped = null;
        if (input.groupBy && input.groupBy !== 'none') {
          grouped = {};
          for (const error of errors) {
            const key = error[input.groupBy] || 'unknown';
            if (!grouped[key]) grouped[key] = [];
            grouped[key].push(error);
          }
        }

        return {
          success: true,
          summary: {
            total: errors.length,
            period: `Last ${hours} hours`,
            groupedBy: input.groupBy !== 'none' ? input.groupBy : null
          },
          errors: input.groupBy === 'none' ? errors : undefined,
          grouped: grouped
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
    name: 'get_performance_stats',
    description: 'Get performance statistics including response times, throughput, and resource usage.',
    input_schema: {
      type: 'object',
      properties: {
        component: {
          type: 'string',
          enum: ['all', 'database', 'cache', 'llm', 'api'],
          description: 'Component to get stats for',
          default: 'all'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const stats = {
          timestamp: new Date().toISOString(),
          uptime: process.uptime(),
          memory: process.memoryUsage(),
          components: {}
        };

        // Format memory
        stats.memory = {
          heapUsed: `${Math.round(stats.memory.heapUsed / 1024 / 1024)}MB`,
          heapTotal: `${Math.round(stats.memory.heapTotal / 1024 / 1024)}MB`,
          rss: `${Math.round(stats.memory.rss / 1024 / 1024)}MB`,
          external: `${Math.round(stats.memory.external / 1024 / 1024)}MB`
        };

        // Format uptime
        const uptimeHours = Math.floor(stats.uptime / 3600);
        const uptimeMinutes = Math.floor((stats.uptime % 3600) / 60);
        stats.uptimeFormatted = `${uptimeHours}h ${uptimeMinutes}m`;

        // Database stats
        if (input.component === 'all' || input.component === 'database') {
          try {
            if (orchestrator.arango?.db) {
              const collections = await orchestrator.arango.db.listCollections();
              let totalDocs = 0;

              // Get document counts for key collections
              const keyCols = ['organizations', 'users', 'sessions'];
              const colStats = {};

              for (const colName of keyCols) {
                try {
                  const col = orchestrator.arango.db.collection(colName);
                  const count = await col.count();
                  colStats[colName] = count.count || 0;
                  totalDocs += count.count || 0;
                } catch (e) {
                  // Collection might not exist
                }
              }

              stats.components.database = {
                collections: collections.length,
                keyCollections: colStats,
                status: 'connected'
              };
            }
          } catch (error) {
            stats.components.database = { status: 'error', error: error.message };
          }
        }

        // Cache stats
        if (input.component === 'all' || input.component === 'cache') {
          try {
            if (orchestrator.cache) {
              const cacheStats = await orchestrator.cache.getStats?.();
              stats.components.cache = cacheStats || { status: 'connected' };
            }
          } catch (error) {
            stats.components.cache = { status: 'error', error: error.message };
          }
        }

        // LLM stats
        if (input.component === 'all' || input.component === 'llm') {
          try {
            if (orchestrator.llmService?.getServiceStatistics) {
              stats.components.llm = orchestrator.llmService.getServiceStatistics();
            } else if (orchestrator.llmService) {
              const llmProviders = orchestrator.llmService.providers || {};
              const anthropicConfig = llmProviders.ANTHROPIC || {};
              stats.components.llm = {
                provider: 'anthropic',
                model: anthropicConfig.defaultModel || process.env.DEFAULT_MODEL_CLAUDE || 'claude-sonnet-4-5-20250929',
                status: 'available'
              };
            } else {
              stats.components.llm = { status: 'unavailable' };
            }
          } catch (error) {
            stats.components.llm = { status: 'error', error: error.message };
          }
        }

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
    name: 'list_registered_services',
    description: 'List all services registered with the orchestrator and their initialization status.',
    input_schema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['all', 'core', 'salesforce', 'analytics', 'admin'],
          description: 'Filter by service category',
          default: 'all'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const services = [];

        // Services map
        if (orchestrator.services) {
          for (const [name, service] of orchestrator.services) {
            services.push({
              name: name,
              type: service?.constructor?.name || 'Unknown',
              initialized: !!service,
              source: 'services-map'
            });
          }
        }

        // Direct orchestrator properties that are services
        const knownServices = [
          'llmService', 'salesforceService', 'adminAgent', 'cache', 'arango',
          'workflowService', 'recipeExecutor', 'metadataService', 'orgRegistry'
        ];

        for (const svcName of knownServices) {
          if (orchestrator[svcName] && !services.find(s => s.name === svcName)) {
            services.push({
              name: svcName,
              type: orchestrator[svcName]?.constructor?.name || 'Unknown',
              initialized: true,
              source: 'orchestrator-property'
            });
          }
        }

        // Categorize
        const categories = {
          core: ['arango', 'cache', 'llmService', 'orgRegistry'],
          salesforce: ['salesforceService', 'multiOrgSalesforceService', 'workflowService'],
          analytics: ['recipeExecutor', 'metadataService', 'technicalDebtService'],
          admin: ['adminAgent', 'auditLogger', 'featureFlagStorage']
        };

        // Filter if requested
        let filtered = services;
        if (input.category && input.category !== 'all') {
          const categoryServices = categories[input.category] || [];
          filtered = services.filter(s =>
            categoryServices.some(cs => s.name.toLowerCase().includes(cs.toLowerCase()))
          );
        }

        return {
          success: true,
          count: filtered.length,
          totalRegistered: services.length,
          services: filtered.sort((a, b) => a.name.localeCompare(b.name))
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
    name: 'get_environment_info',
    description: 'Get environment configuration and runtime information.',
    input_schema: {
      type: 'object',
      properties: {
        includeSensitive: {
          type: 'boolean',
          description: 'Include sensitive configuration (masked)',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const env = {
          nodeVersion: process.version,
          platform: process.platform,
          arch: process.arch,
          pid: process.pid,
          cwd: process.cwd(),
          environment: process.env.NODE_ENV || 'development',
          configuration: {
            port: process.env.PORT || 3001,
            arangoUrl: process.env.ARANGODB_URL || 'http://localhost:8529',
            redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
            llmProvider: 'anthropic',
            llmModel: process.env.DEFAULT_MODEL_CLAUDE || 'claude-sonnet-4-5-20250929'
          }
        };

        if (input.includeSensitive) {
          env.configuration.secrets = {
            openaiKey: process.env.OPENAI_API_KEY ? '***configured***' : 'not set',
            anthropicKey: process.env.ANTHROPIC_API_KEY ? '***configured***' : 'not set',
            salesforceClientId: process.env.SALESFORCE_CLIENT_ID ? '***configured***' : 'not set',
            jwtSecret: process.env.JWT_SECRET ? '***configured***' : 'not set'
          };
        }

        return {
          success: true,
          environment: env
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

export default systemHealthTools;
