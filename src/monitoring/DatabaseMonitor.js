// src/monitoring/DatabaseMonitor.js
import { Logger } from '../utils/logger.js';
import performanceTracker from './PerformanceTracker.js';

/**
 * Database Monitor
 * Monitors database query performance and connection health
 */
export class DatabaseMonitor {
  constructor() {
    this.logger = new Logger('DatabaseMonitor');
    this.queryStats = new Map();
    this.connectionPools = new Map();
    this.slowQueryThreshold = 1000; // 1 second
  }

  // Wrap ArangoDB operations
  wrapArangoOperation(arangoClient) {
    const originalQuery = arangoClient.query.bind(arangoClient);
    const originalTransaction = arangoClient.transaction.bind(arangoClient);

    arangoClient.query = async (aql, ...args) => {
      const operationId = `arango_query_${Date.now()}`;
      const queryText = typeof aql === 'string' ? aql : aql.query;

      performanceTracker.startOperation(operationId, 'database', {
        operation: 'query',
        database: 'arangodb',
        query: this.sanitizeQuery(queryText)
      });

      try {
        const result = await originalQuery(aql, ...args);
        performanceTracker.endOperation(operationId, true, {
          recordCount: result?._result?.length || 0
        });

        return result;
      } catch (error) {
        performanceTracker.endOperation(operationId, false, error);
        throw error;
      }
    };

    arangoClient.transaction = async (collections, action, options = {}) => {
      const operationId = `arango_transaction_${Date.now()}`;

      performanceTracker.startOperation(operationId, 'database', {
        operation: 'transaction',
        database: 'arangodb',
        collections: Array.isArray(collections) ? collections : [collections]
      });

      try {
        const result = await originalTransaction(collections, action, options);
        performanceTracker.endOperation(operationId, true, result);
        return result;
      } catch (error) {
        performanceTracker.endOperation(operationId, false, error);
        throw error;
      }
    };

    return arangoClient;
  }

  // Wrap Redis operations
  wrapRedisOperation(redisClient) {
    const commands = ['get', 'set', 'del', 'exists', 'expire', 'ttl', 'keys', 'zadd', 'zrange', 'hget', 'hset'];

    commands.forEach(command => {
      if (typeof redisClient[command] === 'function') {
        const originalCommand = redisClient[command].bind(redisClient);

        redisClient[command] = async (...args) => {
          const operationId = `redis_${command}_${Date.now()}`;

          performanceTracker.startOperation(operationId, 'cache', {
            operation: command,
            database: 'redis',
            key: args[0]
          });

          try {
            const result = await originalCommand(...args);
            performanceTracker.endOperation(operationId, true, result);
            return result;
          } catch (error) {
            performanceTracker.endOperation(operationId, false, error);
            throw error;
          }
        };
      }
    });

    return redisClient;
  }

  sanitizeQuery(query) {
    // Remove sensitive data from queries for logging
    return query
      .replace(/password\s*=\s*['"][^'"]*['"]/gi, "password='***'")
      .replace(/token\s*=\s*['"][^'"]*['"]/gi, "token='***'")
      .substring(0, 500); // Limit query length in logs
  }

  async getConnectionHealth(arangoClient, redisClient) {
    const health = {
      timestamp: Date.now(),
      arangodb: { status: 'unknown', latency: null, error: null },
      redis: { status: 'unknown', latency: null, error: null }
    };

    // Test ArangoDB connection
    try {
      const start = Date.now();
      await arangoClient.version();
      health.arangodb = {
        status: 'healthy',
        latency: Date.now() - start,
        error: null
      };
    } catch (error) {
      health.arangodb = {
        status: 'unhealthy',
        latency: null,
        error: error.message
      };
    }

    // Test Redis connection
    try {
      const start = Date.now();
      await redisClient.ping();
      health.redis = {
        status: 'healthy',
        latency: Date.now() - start,
        error: null
      };
    } catch (error) {
      health.redis = {
        status: 'unhealthy',
        latency: null,
        error: error.message
      };
    }

    return health;
  }

  getSlowQueries(limit = 10) {
    const metrics = performanceTracker.getMetrics('database');
    if (!metrics) return [];

    return Object.entries(metrics)
      .filter(([, metric]) => metric.avgDuration > this.slowQueryThreshold)
      .map(([operation, metric]) => ({
        operation,
        avgDuration: metric.avgDuration,
        maxDuration: metric.maxDuration,
        count: metric.count,
        lastSeen: metric.lastUpdate
      }))
      .sort((a, b) => b.avgDuration - a.avgDuration)
      .slice(0, limit);
  }

  async generateDatabaseReport() {
    const dbMetrics = performanceTracker.getMetrics('database');
    const cacheMetrics = performanceTracker.getMetrics('cache');

    const report = {
      timestamp: Date.now(),
      database: {
        totalQueries: 0,
        avgQueryTime: 0,
        slowQueries: 0,
        failureRate: 0
      },
      cache: {
        totalOperations: 0,
        avgResponseTime: 0,
        hitRate: 0, // Would need cache hit/miss tracking
        failureRate: 0
      }
    };

    if (dbMetrics) {
      let totalQueries = 0;
      let totalDuration = 0;
      let slowQueries = 0;
      let totalFailures = 0;

      Object.values(dbMetrics).forEach(metric => {
        totalQueries += metric.count;
        totalDuration += metric.totalDuration;
        totalFailures += metric.errorCount;

        if (metric.avgDuration > this.slowQueryThreshold) {
          slowQueries++;
        }
      });

      report.database = {
        totalQueries,
        avgQueryTime: totalQueries > 0 ? totalDuration / totalQueries : 0,
        slowQueries,
        failureRate: totalQueries > 0 ? (totalFailures / totalQueries) * 100 : 0
      };
    }

    if (cacheMetrics) {
      let totalOps = 0;
      let totalDuration = 0;
      let totalFailures = 0;

      Object.values(cacheMetrics).forEach(metric => {
        totalOps += metric.count;
        totalDuration += metric.totalDuration;
        totalFailures += metric.errorCount;
      });

      report.cache = {
        totalOperations: totalOps,
        avgResponseTime: totalOps > 0 ? totalDuration / totalOps : 0,
        hitRate: 0, // Placeholder - would need specific hit/miss tracking
        failureRate: totalOps > 0 ? (totalFailures / totalOps) * 100 : 0
      };
    }

    return report;
  }
}

export default DatabaseMonitor;