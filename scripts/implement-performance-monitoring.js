#!/usr/bin/env node
/**
 * Performance Monitoring Implementation
 * Creates comprehensive performance monitoring for APIs and database queries
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class PerformanceMonitoringImplementer {
  constructor() {
    this.srcDir = path.join(__dirname, '..', 'src');
    this.monitoringDir = path.join(this.srcDir, 'monitoring');
    this.middlewareDir = path.join(this.srcDir, 'api', 'middleware');
  }

  async implement() {
    console.log('📊 Implementing performance monitoring system...');

    try {
      // Create monitoring directory
      if (!fs.existsSync(this.monitoringDir)) {
        fs.mkdirSync(this.monitoringDir, { recursive: true });
      }

      // Create core monitoring components
      await this.createPerformanceTracker();
      await this.createMetricsCollector();
      await this.createDatabaseMonitor();
      await this.createApiMonitoringMiddleware();
      await this.createPerformanceDashboard();
      await this.createAlertingSystem();
      await this.createPerformanceService();
      await this.updatePackageJson();

      console.log(`✅ Performance monitoring implemented in ${this.monitoringDir}`);
      console.log('📈 System now includes:');
      console.log('   - Real-time API performance tracking');
      console.log('   - Database query monitoring');
      console.log('   - Memory and CPU usage tracking');
      console.log('   - Performance alerting system');
      console.log('   - Performance dashboard and reporting');

    } catch (error) {
      console.error('💥 Performance monitoring implementation failed:', error.message);
      throw error;
    }
  }

  async createPerformanceTracker() {
    console.log('   🎯 Creating performance tracker...');

    const performanceTrackerContent = `// src/monitoring/PerformanceTracker.js
import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';

/**
 * Performance Tracker
 * Core performance tracking and metrics collection
 */
export class PerformanceTracker extends EventEmitter {
  constructor() {
    super();
    this.logger = new Logger('PerformanceTracker');
    this.activeOperations = new Map();
    this.metrics = {
      api: new Map(),
      database: new Map(),
      cache: new Map(),
      llm: new Map(),
      system: new Map()
    };
    this.thresholds = {
      api: {
        warning: 1000,  // 1 second
        critical: 5000  // 5 seconds
      },
      database: {
        warning: 500,   // 500ms
        critical: 2000  // 2 seconds
      },
      cache: {
        warning: 100,   // 100ms
        critical: 500   // 500ms
      },
      llm: {
        warning: 10000, // 10 seconds
        critical: 30000 // 30 seconds
      }
    };

    this.startSystemMonitoring();
  }

  startOperation(operationId, type, context = {}) {
    const startTime = Date.now();
    const operation = {
      id: operationId,
      type,
      startTime,
      context,
      memoryStart: process.memoryUsage()
    };

    this.activeOperations.set(operationId, operation);

    this.logger.debug(\`Started operation \${operationId}\`, {
      type,
      ...context
    });

    return operationId;
  }

  endOperation(operationId, success = true, result = null) {
    const operation = this.activeOperations.get(operationId);
    if (!operation) {
      this.logger.warn(\`Operation \${operationId} not found\`);
      return null;
    }

    const endTime = Date.now();
    const duration = endTime - operation.startTime;
    const memoryEnd = process.memoryUsage();
    const memoryDelta = {
      heapUsed: memoryEnd.heapUsed - operation.memoryStart.heapUsed,
      heapTotal: memoryEnd.heapTotal - operation.memoryStart.heapTotal,
      rss: memoryEnd.rss - operation.memoryStart.rss
    };

    const performanceData = {
      ...operation,
      endTime,
      duration,
      success,
      result: success ? result : null,
      error: success ? null : result,
      memoryDelta
    };

    // Store metrics
    this.storeMetric(operation.type, performanceData);

    // Check thresholds and emit alerts
    this.checkThresholds(operation.type, duration, performanceData);

    // Cleanup
    this.activeOperations.delete(operationId);

    this.logger.info(\`Completed operation \${operationId}\`, {
      type: operation.type,
      duration,
      success,
      memoryDelta
    });

    return performanceData;
  }

  storeMetric(type, data) {
    if (!this.metrics[type]) {
      this.metrics[type] = new Map();
    }

    const key = \`\${data.context.endpoint || data.context.operation || 'unknown'}\`;

    if (!this.metrics[type].has(key)) {
      this.metrics[type].set(key, {
        count: 0,
        totalDuration: 0,
        minDuration: Infinity,
        maxDuration: 0,
        avgDuration: 0,
        successCount: 0,
        errorCount: 0,
        lastUpdate: Date.now(),
        recentSamples: []
      });
    }

    const metric = this.metrics[type].get(key);
    metric.count++;
    metric.totalDuration += data.duration;
    metric.minDuration = Math.min(metric.minDuration, data.duration);
    metric.maxDuration = Math.max(metric.maxDuration, data.duration);
    metric.avgDuration = metric.totalDuration / metric.count;
    metric.lastUpdate = Date.now();

    if (data.success) {
      metric.successCount++;
    } else {
      metric.errorCount++;
    }

    // Keep last 100 samples for trend analysis
    metric.recentSamples.push({
      duration: data.duration,
      timestamp: data.endTime,
      success: data.success
    });

    if (metric.recentSamples.length > 100) {
      metric.recentSamples.shift();
    }
  }

  checkThresholds(type, duration, data) {
    const threshold = this.thresholds[type];
    if (!threshold) return;

    if (duration >= threshold.critical) {
      this.emit('performance:critical', {
        type,
        duration,
        threshold: threshold.critical,
        data
      });
    } else if (duration >= threshold.warning) {
      this.emit('performance:warning', {
        type,
        duration,
        threshold: threshold.warning,
        data
      });
    }
  }

  getMetrics(type = null, operation = null) {
    if (type && operation) {
      return this.metrics[type]?.get(operation) || null;
    }

    if (type) {
      const typeMetrics = this.metrics[type];
      if (!typeMetrics) return null;

      const result = {};
      for (const [key, value] of typeMetrics) {
        result[key] = value;
      }
      return result;
    }

    // Return all metrics
    const result = {};
    for (const [metricType, typeMap] of Object.entries(this.metrics)) {
      result[metricType] = {};
      for (const [key, value] of typeMap) {
        result[metricType][key] = value;
      }
    }
    return result;
  }

  getSummary() {
    const summary = {
      activeOperations: this.activeOperations.size,
      totalMetrics: 0,
      by_type: {}
    };

    for (const [type, typeMap] of Object.entries(this.metrics)) {
      const typeMetrics = {
        operations: typeMap.size,
        totalCalls: 0,
        avgDuration: 0,
        successRate: 0
      };

      let totalDuration = 0;
      let totalCalls = 0;
      let totalSuccess = 0;

      for (const [, metric] of typeMap) {
        totalCalls += metric.count;
        totalDuration += metric.totalDuration;
        totalSuccess += metric.successCount;
      }

      typeMetrics.totalCalls = totalCalls;
      typeMetrics.avgDuration = totalCalls > 0 ? totalDuration / totalCalls : 0;
      typeMetrics.successRate = totalCalls > 0 ? (totalSuccess / totalCalls) * 100 : 0;

      summary.by_type[type] = typeMetrics;
      summary.totalMetrics += typeMap.size;
    }

    return summary;
  }

  startSystemMonitoring() {
    setInterval(() => {
      const usage = process.memoryUsage();
      const cpuUsage = process.cpuUsage();

      this.storeMetric('system', {
        id: \`system_\${Date.now()}\`,
        type: 'system',
        startTime: Date.now(),
        endTime: Date.now(),
        duration: 0,
        success: true,
        context: { type: 'system_monitoring' },
        memoryDelta: usage,
        cpuUsage
      });
    }, 30000); // Every 30 seconds
  }

  // Helper methods for common patterns
  wrapAsync(fn, type, context = {}) {
    return async (...args) => {
      const operationId = \`\${type}_\${Date.now()}_\${Math.random().toString(36).substr(2, 9)}\`;

      this.startOperation(operationId, type, context);

      try {
        const result = await fn.apply(this, args);
        this.endOperation(operationId, true, result);
        return result;
      } catch (error) {
        this.endOperation(operationId, false, error);
        throw error;
      }
    };
  }

  trackSync(fn, type, context = {}) {
    const operationId = \`\${type}_\${Date.now()}_\${Math.random().toString(36).substr(2, 9)}\`;

    this.startOperation(operationId, type, context);

    try {
      const result = fn();
      this.endOperation(operationId, true, result);
      return result;
    } catch (error) {
      this.endOperation(operationId, false, error);
      throw error;
    }
  }
}

export default new PerformanceTracker();`;

    const trackerFile = path.join(this.monitoringDir, 'PerformanceTracker.js');
    fs.writeFileSync(trackerFile, performanceTrackerContent);
    console.log(`   ✅ Performance tracker: ${trackerFile}`);
  }

  async createMetricsCollector() {
    console.log('   📊 Creating metrics collector...');

    const metricsCollectorContent = `// src/monitoring/MetricsCollector.js
import { Logger } from '../utils/logger.js';
import performanceTracker from './PerformanceTracker.js';

/**
 * Metrics Collector
 * Aggregates and stores performance metrics for analysis
 */
export class MetricsCollector {
  constructor(redisClient = null, arangoDB = null) {
    this.logger = new Logger('MetricsCollector');
    this.redis = redisClient;
    this.db = arangoDB;
    this.metricsBuffer = [];
    this.bufferSize = 100;
    this.flushInterval = 60000; // 1 minute

    this.startPeriodicFlush();
    this.setupEventListeners();
  }

  setupEventListeners() {
    performanceTracker.on('performance:warning', (data) => {
      this.collectMetric('performance_warning', data);
    });

    performanceTracker.on('performance:critical', (data) => {
      this.collectMetric('performance_critical', data);
      this.logger.warn('Performance critical threshold exceeded', data);
    });
  }

  collectMetric(type, data) {
    const metric = {
      timestamp: Date.now(),
      type,
      data,
      environment: process.env.NODE_ENV || 'development',
      hostname: process.env.HOSTNAME || 'localhost',
      service: 'servient-platform'
    };

    this.metricsBuffer.push(metric);

    // Flush if buffer is full
    if (this.metricsBuffer.length >= this.bufferSize) {
      this.flush();
    }
  }

  async flush() {
    if (this.metricsBuffer.length === 0) return;

    const metrics = [...this.metricsBuffer];
    this.metricsBuffer = [];

    try {
      // Store in Redis for real-time access
      if (this.redis) {
        await this.storeInRedis(metrics);
      }

      // Store in ArangoDB for long-term analysis
      if (this.db) {
        await this.storeInArangoDB(metrics);
      }

      this.logger.debug(\`Flushed \${metrics.length} metrics\`);

    } catch (error) {
      this.logger.error('Failed to flush metrics', error);

      // Re-add metrics to buffer for retry
      this.metricsBuffer.unshift(...metrics);
    }
  }

  async storeInRedis(metrics) {
    const pipeline = this.redis.pipeline();

    metrics.forEach(metric => {
      const key = \`metrics:\${metric.type}:\${Date.now()}\`;
      pipeline.setex(key, 3600, JSON.stringify(metric)); // 1 hour TTL

      // Also store in time series for dashboards
      const timeSeriesKey = \`timeseries:\${metric.type}\`;
      pipeline.zadd(timeSeriesKey, metric.timestamp, JSON.stringify(metric));
      pipeline.expire(timeSeriesKey, 86400); // 24 hours
    });

    await pipeline.exec();
  }

  async storeInArangoDB(metrics) {
    try {
      const collection = this.db.collection('performance_metrics');
      await collection.saveAll(metrics);
    } catch (error) {
      this.logger.error('Failed to store metrics in ArangoDB', error);
    }
  }

  startPeriodicFlush() {
    setInterval(() => {
      this.flush();
    }, this.flushInterval);
  }

  async getMetricsSummary(timeRange = '1h') {
    const summary = performanceTracker.getSummary();

    // Add recent alerts from Redis if available
    if (this.redis) {
      try {
        const alertKeys = await this.redis.keys('metrics:performance_*');
        const alerts = await Promise.all(
          alertKeys.map(key => this.redis.get(key).then(JSON.parse))
        );

        summary.recentAlerts = alerts.length;
        summary.criticalAlerts = alerts.filter(a => a.type === 'performance_critical').length;
        summary.warningAlerts = alerts.filter(a => a.type === 'performance_warning').length;
      } catch (error) {
        this.logger.warn('Failed to get alerts from Redis', error);
      }
    }

    return summary;
  }

  async getTimeSeriesData(metricType, startTime, endTime) {
    if (!this.redis) return [];

    try {
      const key = \`timeseries:\${metricType}\`;
      const data = await this.redis.zrangebyscore(key, startTime, endTime);
      return data.map(JSON.parse);
    } catch (error) {
      this.logger.error('Failed to get time series data', error);
      return [];
    }
  }

  async getTopSlowQueries(limit = 10) {
    const dbMetrics = performanceTracker.getMetrics('database');
    if (!dbMetrics) return [];

    return Object.entries(dbMetrics)
      .map(([operation, metrics]) => ({
        operation,
        avgDuration: metrics.avgDuration,
        maxDuration: metrics.maxDuration,
        count: metrics.count,
        errorRate: (metrics.errorCount / metrics.count) * 100
      }))
      .sort((a, b) => b.avgDuration - a.avgDuration)
      .slice(0, limit);
  }

  async getTopSlowApis(limit = 10) {
    const apiMetrics = performanceTracker.getMetrics('api');
    if (!apiMetrics) return [];

    return Object.entries(apiMetrics)
      .map(([endpoint, metrics]) => ({
        endpoint,
        avgDuration: metrics.avgDuration,
        maxDuration: metrics.maxDuration,
        count: metrics.count,
        successRate: (metrics.successCount / metrics.count) * 100
      }))
      .sort((a, b) => b.avgDuration - a.avgDuration)
      .slice(0, limit);
  }

  generatePerformanceReport() {
    const summary = performanceTracker.getSummary();
    const report = {
      generatedAt: new Date().toISOString(),
      summary,
      recommendations: this.generateRecommendations(summary)
    };

    return report;
  }

  generateRecommendations(summary) {
    const recommendations = [];

    // Check API performance
    Object.entries(summary.by_type).forEach(([type, metrics]) => {
      if (metrics.avgDuration > 2000) {
        recommendations.push({
          type: 'performance',
          category: type,
          severity: 'high',
          message: \`\${type} operations are averaging \${metrics.avgDuration.toFixed(0)}ms, consider optimization\`,
          suggestion: 'Review slow operations and implement caching or query optimization'
        });
      }

      if (metrics.successRate < 95) {
        recommendations.push({
          type: 'reliability',
          category: type,
          severity: 'critical',
          message: \`\${type} has a \${metrics.successRate.toFixed(1)}% success rate\`,
          suggestion: 'Investigate error patterns and implement better error handling'
        });
      }
    });

    // Check system resources
    const systemMetrics = summary.by_type.system;
    if (systemMetrics && systemMetrics.totalCalls > 0) {
      recommendations.push({
        type: 'monitoring',
        category: 'system',
        severity: 'info',
        message: 'System monitoring is active',
        suggestion: 'Continue monitoring resource usage patterns'
      });
    }

    return recommendations;
  }
}

export default MetricsCollector;`;

    const collectorFile = path.join(this.monitoringDir, 'MetricsCollector.js');
    fs.writeFileSync(collectorFile, metricsCollectorContent);
    console.log(`   ✅ Metrics collector: ${collectorFile}`);
  }

  async createDatabaseMonitor() {
    console.log('   🗄️ Creating database monitor...');

    const dbMonitorContent = `// src/monitoring/DatabaseMonitor.js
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
      const operationId = \`arango_query_\${Date.now()}\`;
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
      const operationId = \`arango_transaction_\${Date.now()}\`;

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
          const operationId = \`redis_\${command}_\${Date.now()}\`;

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
      .replace(/password\\s*=\\s*['"][^'"]*['"]/gi, "password='***'")
      .replace(/token\\s*=\\s*['"][^'"]*['"]/gi, "token='***'")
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

export default DatabaseMonitor;`;

    const dbMonitorFile = path.join(this.monitoringDir, 'DatabaseMonitor.js');
    fs.writeFileSync(dbMonitorFile, dbMonitorContent);
    console.log(`   ✅ Database monitor: ${dbMonitorFile}`);
  }

  async createApiMonitoringMiddleware() {
    console.log('   🌐 Creating API monitoring middleware...');

    const apiMiddlewareContent = `// src/api/middleware/performance-monitoring.js
import { Logger } from '../../utils/logger.js';
import performanceTracker from '../../monitoring/PerformanceTracker.js';

/**
 * Performance Monitoring Middleware
 * Tracks API request/response performance
 */

const logger = new Logger('PerformanceMiddleware');

export function performanceMonitoring() {
  return (req, res, next) => {
    const operationId = \`api_\${req.method}_\${Date.now()}_\${Math.random().toString(36).substr(2, 9)}\`;
    const startTime = Date.now();

    // Track request start
    performanceTracker.startOperation(operationId, 'api', {
      method: req.method,
      endpoint: req.route?.path || req.path,
      url: req.url,
      userAgent: req.get('User-Agent'),
      contentLength: req.get('Content-Length'),
      orgId: req.orgId,
      userId: req.userId
    });

    // Store operation ID for response tracking
    req.performanceOperationId = operationId;

    // Override res.json to capture response data
    const originalJson = res.json.bind(res);
    res.json = function(data) {
      const responseSize = JSON.stringify(data).length;
      req.responseSize = responseSize;
      req.responseData = data;
      return originalJson(data);
    };

    // Override res.send to capture response data
    const originalSend = res.send.bind(res);
    res.send = function(data) {
      req.responseSize = typeof data === 'string' ? data.length : JSON.stringify(data).length;
      req.responseData = data;
      return originalSend(data);
    };

    // Track response completion
    const originalEnd = res.end.bind(res);
    res.end = function(...args) {
      const endTime = Date.now();
      const duration = endTime - startTime;
      const success = res.statusCode < 400;

      performanceTracker.endOperation(operationId, success, {
        statusCode: res.statusCode,
        responseSize: req.responseSize || 0,
        duration,
        endpoint: req.route?.path || req.path,
        method: req.method
      });

      // Log slow requests
      if (duration > 2000) {
        logger.warn('Slow API request detected', {
          method: req.method,
          endpoint: req.route?.path || req.path,
          duration,
          statusCode: res.statusCode,
          orgId: req.orgId,
          userId: req.userId
        });
      }

      // Log failed requests
      if (!success) {
        logger.warn('API request failed', {
          method: req.method,
          endpoint: req.route?.path || req.path,
          statusCode: res.statusCode,
          duration,
          orgId: req.orgId,
          userId: req.userId,
          error: req.responseData
        });
      }

      return originalEnd(...args);
    };

    next();
  };
}

export function metricsEndpoint() {
  return (req, res) => {
    try {
      const metrics = performanceTracker.getMetrics();
      const summary = performanceTracker.getSummary();

      res.json({
        timestamp: Date.now(),
        summary,
        metrics: {
          api: metrics.api || {},
          database: metrics.database || {},
          cache: metrics.cache || {},
          llm: metrics.llm || {},
          system: metrics.system || {}
        }
      });
    } catch (error) {
      logger.error('Failed to generate metrics response', error);
      res.status(500).json({
        error: 'Failed to retrieve metrics',
        timestamp: Date.now()
      });
    }
  };
}

export function healthEndpoint() {
  return async (req, res) => {
    try {
      const summary = performanceTracker.getSummary();
      const health = {
        timestamp: Date.now(),
        status: 'healthy',
        activeOperations: summary.activeOperations,
        services: {}
      };

      // Check if any service has high error rates
      Object.entries(summary.by_type).forEach(([type, metrics]) => {
        const errorRate = metrics.totalCalls > 0 ?
          ((metrics.totalCalls - (metrics.successRate / 100 * metrics.totalCalls)) / metrics.totalCalls) * 100 : 0;

        health.services[type] = {
          status: errorRate > 10 ? 'degraded' : 'healthy',
          errorRate: errorRate.toFixed(2),
          avgDuration: metrics.avgDuration.toFixed(2),
          totalCalls: metrics.totalCalls
        };

        if (errorRate > 20) {
          health.status = 'unhealthy';
        } else if (errorRate > 5) {
          health.status = 'degraded';
        }
      });

      const statusCode = health.status === 'healthy' ? 200 :
                        health.status === 'degraded' ? 200 : 503;

      res.status(statusCode).json(health);
    } catch (error) {
      logger.error('Failed to generate health response', error);
      res.status(503).json({
        timestamp: Date.now(),
        status: 'unhealthy',
        error: 'Health check failed'
      });
    }
  };
}

// Real-time metrics middleware
export function realTimeMetrics() {
  return (req, res, next) => {
    if (req.path === '/api/monitoring/realtime') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*'
      });

      const sendMetrics = () => {
        const summary = performanceTracker.getSummary();
        res.write(\`data: \${JSON.stringify(summary)}\\n\\n\`);
      };

      // Send initial metrics
      sendMetrics();

      // Send metrics every 5 seconds
      const interval = setInterval(sendMetrics, 5000);

      // Cleanup on client disconnect
      req.on('close', () => {
        clearInterval(interval);
      });

      return;
    }

    next();
  };
}

export default {
  performanceMonitoring,
  metricsEndpoint,
  healthEndpoint,
  realTimeMetrics
};`;

    const middlewareFile = path.join(this.middlewareDir, 'performance-monitoring.js');
    fs.writeFileSync(middlewareFile, apiMiddlewareContent);
    console.log(`   ✅ API monitoring middleware: ${middlewareFile}`);
  }

  async createPerformanceDashboard() {
    console.log('   📈 Creating performance dashboard...');

    const dashboardContent = `// src/monitoring/PerformanceDashboard.js
import fs from 'fs';
import path from 'path';
import { Logger } from '../utils/logger.js';
import performanceTracker from './PerformanceTracker.js';
import MetricsCollector from './MetricsCollector.js';

/**
 * Performance Dashboard
 * Generates HTML dashboard for performance monitoring
 */
export class PerformanceDashboard {
  constructor(metricsCollector) {
    this.logger = new Logger('PerformanceDashboard');
    this.metricsCollector = metricsCollector;
  }

  generateDashboardHTML() {
    const summary = performanceTracker.getSummary();

    return \`<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Servient Platform - Performance Dashboard</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            margin: 0;
            padding: 20px;
            background-color: #f5f5f5;
        }
        .container {
            max-width: 1200px;
            margin: 0 auto;
        }
        .header {
            background: white;
            padding: 20px;
            border-radius: 8px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
            margin-bottom: 20px;
        }
        .metrics-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
            gap: 20px;
            margin-bottom: 20px;
        }
        .metric-card {
            background: white;
            padding: 20px;
            border-radius: 8px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }
        .metric-title {
            font-size: 18px;
            font-weight: 600;
            margin-bottom: 10px;
            color: #333;
        }
        .metric-value {
            font-size: 24px;
            font-weight: 700;
            color: #2563eb;
        }
        .metric-subtitle {
            font-size: 14px;
            color: #666;
            margin-top: 5px;
        }
        .chart-container {
            background: white;
            padding: 20px;
            border-radius: 8px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
            margin-bottom: 20px;
        }
        .status-healthy { color: #059669; }
        .status-warning { color: #d97706; }
        .status-critical { color: #dc2626; }
        table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 10px;
        }
        th, td {
            padding: 8px 12px;
            text-align: left;
            border-bottom: 1px solid #e5e7eb;
        }
        th {
            background-color: #f9fafb;
            font-weight: 600;
        }
        .refresh-btn {
            background: #2563eb;
            color: white;
            border: none;
            padding: 10px 20px;
            border-radius: 6px;
            cursor: pointer;
            font-size: 14px;
        }
        .refresh-btn:hover {
            background: #1d4ed8;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>Performance Dashboard</h1>
            <p>Real-time performance monitoring for Servient Platform</p>
            <p>Last updated: <span id="lastUpdate">\${new Date().toLocaleString()}</span></p>
            <button class="refresh-btn" onclick="location.reload()">Refresh</button>
        </div>

        <div class="metrics-grid">
            <div class="metric-card">
                <div class="metric-title">Active Operations</div>
                <div class="metric-value">\${summary.activeOperations}</div>
                <div class="metric-subtitle">Currently running operations</div>
            </div>

            <div class="metric-card">
                <div class="metric-title">Total Metrics</div>
                <div class="metric-value">\${summary.totalMetrics}</div>
                <div class="metric-subtitle">Tracked operation types</div>
            </div>

            \${Object.entries(summary.by_type).map(([type, metrics]) => \`
                <div class="metric-card">
                    <div class="metric-title">\${type.toUpperCase()} Operations</div>
                    <div class="metric-value">\${metrics.totalCalls}</div>
                    <div class="metric-subtitle">
                        Avg: \${metrics.avgDuration.toFixed(0)}ms |
                        Success: \${metrics.successRate.toFixed(1)}%
                    </div>
                </div>
            \`).join('')}
        </div>

        \${this.generateServiceBreakdown(summary)}
        \${this.generateTopSlowOperations()}
    </div>

    <script>
        // Auto-refresh every 30 seconds
        setTimeout(() => location.reload(), 30000);

        // Real-time updates via Server-Sent Events
        const eventSource = new EventSource('/api/monitoring/realtime');
        eventSource.onmessage = function(event) {
            const data = JSON.parse(event.data);
            document.getElementById('lastUpdate').textContent = new Date().toLocaleString();
            // Update metrics could be implemented here
        };
    </script>
</body>
</html>\`;
  }

  generateServiceBreakdown(summary) {
    return \`
        <div class="chart-container">
            <div class="metric-title">Service Performance Breakdown</div>
            <table>
                <thead>
                    <tr>
                        <th>Service</th>
                        <th>Operations</th>
                        <th>Total Calls</th>
                        <th>Avg Duration</th>
                        <th>Success Rate</th>
                        <th>Status</th>
                    </tr>
                </thead>
                <tbody>
                    \${Object.entries(summary.by_type).map(([type, metrics]) => {
                        const status = metrics.successRate > 95 ? 'healthy' :
                                     metrics.successRate > 90 ? 'warning' : 'critical';
                        return \`
                            <tr>
                                <td>\${type}</td>
                                <td>\${metrics.operations}</td>
                                <td>\${metrics.totalCalls}</td>
                                <td>\${metrics.avgDuration.toFixed(0)}ms</td>
                                <td>\${metrics.successRate.toFixed(1)}%</td>
                                <td class="status-\${status}">\${status}</td>
                            </tr>
                        \`;
                    }).join('')}
                </tbody>
            </table>
        </div>
    \`;
  }

  generateTopSlowOperations() {
    const allMetrics = performanceTracker.getMetrics();
    const slowOps = [];

    Object.entries(allMetrics).forEach(([type, typeMetrics]) => {
      Object.entries(typeMetrics).forEach(([operation, metrics]) => {
        slowOps.push({
          type,
          operation,
          avgDuration: metrics.avgDuration,
          maxDuration: metrics.maxDuration,
          count: metrics.count
        });
      });
    });

    slowOps.sort((a, b) => b.avgDuration - a.avgDuration);

    return \`
        <div class="chart-container">
            <div class="metric-title">Top 10 Slowest Operations</div>
            <table>
                <thead>
                    <tr>
                        <th>Type</th>
                        <th>Operation</th>
                        <th>Avg Duration</th>
                        <th>Max Duration</th>
                        <th>Count</th>
                    </tr>
                </thead>
                <tbody>
                    \${slowOps.slice(0, 10).map(op => \`
                        <tr>
                            <td>\${op.type}</td>
                            <td>\${op.operation}</td>
                            <td>\${op.avgDuration.toFixed(0)}ms</td>
                            <td>\${op.maxDuration.toFixed(0)}ms</td>
                            <td>\${op.count}</td>
                        </tr>
                    \`).join('')}
                </tbody>
            </table>
        </div>
    \`;
  }

  async saveDashboard(outputPath) {
    const html = this.generateDashboardHTML();
    fs.writeFileSync(outputPath, html);
    this.logger.info(\`Performance dashboard saved to \${outputPath}\`);
  }
}

export default PerformanceDashboard;`;

    const dashboardFile = path.join(this.monitoringDir, 'PerformanceDashboard.js');
    fs.writeFileSync(dashboardFile, dashboardContent);
    console.log(`   ✅ Performance dashboard: ${dashboardFile}`);
  }

  async createAlertingSystem() {
    console.log('   🚨 Creating alerting system...');

    const alertingContent = `// src/monitoring/AlertingSystem.js
import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';
import performanceTracker from './PerformanceTracker.js';

/**
 * Alerting System
 * Monitors performance metrics and sends alerts when thresholds are exceeded
 */
export class AlertingSystem extends EventEmitter {
  constructor() {
    super();
    this.logger = new Logger('AlertingSystem');
    this.alerts = new Map();
    this.alertHistory = [];
    this.maxHistorySize = 1000;

    this.thresholds = {
      api: {
        responseTime: { warning: 2000, critical: 5000 },
        errorRate: { warning: 5, critical: 10 },
        requestVolume: { warning: 1000, critical: 5000 }
      },
      database: {
        queryTime: { warning: 1000, critical: 3000 },
        errorRate: { warning: 2, critical: 5 },
        connectionPool: { warning: 80, critical: 95 }
      },
      cache: {
        responseTime: { warning: 100, critical: 500 },
        errorRate: { warning: 1, critical: 3 },
        hitRate: { warning: 80, critical: 60 }
      },
      system: {
        memoryUsage: { warning: 80, critical: 95 },
        cpuUsage: { warning: 80, critical: 95 },
        diskUsage: { warning: 85, critical: 95 }
      }
    };

    this.setupEventListeners();
    this.startPeriodicChecks();
  }

  setupEventListeners() {
    performanceTracker.on('performance:warning', (data) => {
      this.handlePerformanceAlert('warning', data);
    });

    performanceTracker.on('performance:critical', (data) => {
      this.handlePerformanceAlert('critical', data);
    });
  }

  handlePerformanceAlert(severity, data) {
    const alertId = \`\${data.type}_\${severity}_\${Date.now()}\`;

    const alert = {
      id: alertId,
      timestamp: Date.now(),
      severity,
      type: data.type,
      metric: 'response_time',
      value: data.duration,
      threshold: data.threshold,
      message: \`\${data.type} operation exceeded \${severity} threshold: \${data.duration}ms > \${data.threshold}ms\`,
      context: data.data?.context || {},
      resolved: false
    };

    this.addAlert(alert);
    this.logger.warn(\`Performance alert: \${alert.message}\`, alert);
  }

  addAlert(alert) {
    this.alerts.set(alert.id, alert);
    this.alertHistory.push(alert);

    // Limit history size
    if (this.alertHistory.length > this.maxHistorySize) {
      this.alertHistory.shift();
    }

    // Emit alert event
    this.emit('alert', alert);

    // Auto-resolve alerts after 5 minutes
    setTimeout(() => {
      this.resolveAlert(alert.id, 'auto-resolved');
    }, 5 * 60 * 1000);
  }

  resolveAlert(alertId, reason = 'manual') {
    const alert = this.alerts.get(alertId);
    if (alert && !alert.resolved) {
      alert.resolved = true;
      alert.resolvedAt = Date.now();
      alert.resolvedBy = reason;

      this.emit('alert:resolved', alert);
      this.logger.info(\`Alert resolved: \${alert.id} (\${reason})\`);
    }
  }

  startPeriodicChecks() {
    // Check metrics every minute
    setInterval(() => {
      this.checkMetrics();
    }, 60000);

    // Check system resources every 30 seconds
    setInterval(() => {
      this.checkSystemResources();
    }, 30000);
  }

  checkMetrics() {
    const summary = performanceTracker.getSummary();

    Object.entries(summary.by_type).forEach(([type, metrics]) => {
      this.checkServiceMetrics(type, metrics);
    });
  }

  checkServiceMetrics(type, metrics) {
    const thresholds = this.thresholds[type];
    if (!thresholds) return;

    // Check average response time
    if (thresholds.responseTime && metrics.avgDuration > 0) {
      if (metrics.avgDuration >= thresholds.responseTime.critical) {
        this.createAlert('critical', type, 'response_time', metrics.avgDuration, thresholds.responseTime.critical);
      } else if (metrics.avgDuration >= thresholds.responseTime.warning) {
        this.createAlert('warning', type, 'response_time', metrics.avgDuration, thresholds.responseTime.warning);
      }
    }

    // Check error rate
    if (thresholds.errorRate && metrics.totalCalls > 0) {
      const errorRate = ((metrics.totalCalls - (metrics.successRate / 100 * metrics.totalCalls)) / metrics.totalCalls) * 100;

      if (errorRate >= thresholds.errorRate.critical) {
        this.createAlert('critical', type, 'error_rate', errorRate, thresholds.errorRate.critical);
      } else if (errorRate >= thresholds.errorRate.warning) {
        this.createAlert('warning', type, 'error_rate', errorRate, thresholds.errorRate.warning);
      }
    }
  }

  checkSystemResources() {
    const usage = process.memoryUsage();
    const totalMemory = usage.heapTotal + usage.external;
    const memoryUsage = (usage.heapUsed / totalMemory) * 100;

    // Check memory usage
    const memThresholds = this.thresholds.system.memoryUsage;
    if (memoryUsage >= memThresholds.critical) {
      this.createAlert('critical', 'system', 'memory_usage', memoryUsage, memThresholds.critical);
    } else if (memoryUsage >= memThresholds.warning) {
      this.createAlert('warning', 'system', 'memory_usage', memoryUsage, memThresholds.warning);
    }
  }

  createAlert(severity, type, metric, value, threshold) {
    const alertKey = \`\${type}_\${metric}_\${severity}\`;

    // Avoid duplicate alerts (same type+metric+severity within 5 minutes)
    const existingAlert = Array.from(this.alerts.values()).find(alert =>
      alert.type === type &&
      alert.metric === metric &&
      alert.severity === severity &&
      !alert.resolved &&
      (Date.now() - alert.timestamp) < 5 * 60 * 1000
    );

    if (existingAlert) return;

    const alert = {
      id: \`\${alertKey}_\${Date.now()}\`,
      timestamp: Date.now(),
      severity,
      type,
      metric,
      value,
      threshold,
      message: \`\${type} \${metric.replace('_', ' ')} is \${severity}: \${value.toFixed(2)} >= \${threshold}\`,
      resolved: false
    };

    this.addAlert(alert);
  }

  getActiveAlerts() {
    return Array.from(this.alerts.values()).filter(alert => !alert.resolved);
  }

  getAlertHistory(limit = 50) {
    return this.alertHistory
      .slice(-limit)
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  getAlertSummary() {
    const activeAlerts = this.getActiveAlerts();
    const recentHistory = this.getAlertHistory(100);

    return {
      active: {
        total: activeAlerts.length,
        critical: activeAlerts.filter(a => a.severity === 'critical').length,
        warning: activeAlerts.filter(a => a.severity === 'warning').length
      },
      recent: {
        total: recentHistory.length,
        lastHour: recentHistory.filter(a => Date.now() - a.timestamp < 60 * 60 * 1000).length,
        lastDay: recentHistory.filter(a => Date.now() - a.timestamp < 24 * 60 * 60 * 1000).length
      }
    };
  }

  // Webhook/notification methods (can be extended)
  async sendWebhookAlert(alert, webhookUrl) {
    try {
      const payload = {
        timestamp: new Date(alert.timestamp).toISOString(),
        severity: alert.severity,
        message: alert.message,
        type: alert.type,
        metric: alert.metric,
        value: alert.value,
        threshold: alert.threshold
      };

      // Implementation would depend on webhook service
      this.logger.info(\`Webhook alert sent: \${alert.id}\`, payload);
    } catch (error) {
      this.logger.error('Failed to send webhook alert', error);
    }
  }
}

export default AlertingSystem;`;

    const alertingFile = path.join(this.monitoringDir, 'AlertingSystem.js');
    fs.writeFileSync(alertingFile, alertingContent);
    console.log(`   ✅ Alerting system: ${alertingFile}`);
  }

  async createPerformanceService() {
    console.log('   🔧 Creating performance service integration...');

    const performanceServiceContent = `// src/services/PerformanceMonitoringService.js
import { Logger } from '../utils/logger.js';
import performanceTracker from '../monitoring/PerformanceTracker.js';
import MetricsCollector from '../monitoring/MetricsCollector.js';
import DatabaseMonitor from '../monitoring/DatabaseMonitor.js';
import AlertingSystem from '../monitoring/AlertingSystem.js';
import PerformanceDashboard from '../monitoring/PerformanceDashboard.js';

/**
 * Performance Monitoring Service
 * Central service for managing all performance monitoring components
 */
export class PerformanceMonitoringService {
  constructor(redisClient = null, arangoClient = null) {
    this.logger = new Logger('PerformanceMonitoringService');
    this.redisClient = redisClient;
    this.arangoClient = arangoClient;

    this.metricsCollector = new MetricsCollector(redisClient, arangoClient);
    this.databaseMonitor = new DatabaseMonitor();
    this.alertingSystem = new AlertingSystem();
    this.dashboard = new PerformanceDashboard(this.metricsCollector);

    this.setupEventHandlers();
  }

  async initialize() {
    this.logger.info('Initializing performance monitoring service...');

    try {
      // Wrap database clients for monitoring
      if (this.arangoClient) {
        this.arangoClient = this.databaseMonitor.wrapArangoOperation(this.arangoClient);
        this.logger.info('ArangoDB monitoring enabled');
      }

      if (this.redisClient) {
        this.redisClient = this.databaseMonitor.wrapRedisOperation(this.redisClient);
        this.logger.info('Redis monitoring enabled');
      }

      // Setup alert handlers
      this.alertingSystem.on('alert', (alert) => {
        this.handleAlert(alert);
      });

      this.logger.info('Performance monitoring service initialized successfully');

    } catch (error) {
      this.logger.error('Failed to initialize performance monitoring service', error);
      throw error;
    }
  }

  setupEventHandlers() {
    // Handle critical alerts
    this.alertingSystem.on('alert', (alert) => {
      if (alert.severity === 'critical') {
        this.logger.error(\`Critical performance alert: \${alert.message}\`, alert);
      }
    });

    // Handle alert resolution
    this.alertingSystem.on('alert:resolved', (alert) => {
      this.logger.info(\`Performance alert resolved: \${alert.message}\`);
    });
  }

  handleAlert(alert) {
    // Log the alert
    this.logger.warn(\`Performance alert: \${alert.message}\`, {
      alertId: alert.id,
      severity: alert.severity,
      type: alert.type,
      metric: alert.metric,
      value: alert.value,
      threshold: alert.threshold
    });

    // Could send notifications, trigger auto-scaling, etc.
    // For now, just ensure it's logged and tracked
  }

  // API Methods for integration with routes
  async getMetricsSummary() {
    try {
      const summary = performanceTracker.getSummary();
      const alertSummary = this.alertingSystem.getAlertSummary();

      return {
        timestamp: Date.now(),
        performance: summary,
        alerts: alertSummary,
        status: alertSummary.active.critical > 0 ? 'critical' :
                alertSummary.active.warning > 0 ? 'warning' : 'healthy'
      };
    } catch (error) {
      this.logger.error('Failed to get metrics summary', error);
      throw error;
    }
  }

  async getDetailedMetrics(type = null) {
    try {
      const metrics = performanceTracker.getMetrics(type);
      const dbReport = await this.databaseMonitor.generateDatabaseReport();

      return {
        timestamp: Date.now(),
        metrics,
        database: dbReport
      };
    } catch (error) {
      this.logger.error('Failed to get detailed metrics', error);
      throw error;
    }
  }

  async getActiveAlerts() {
    try {
      return this.alertingSystem.getActiveAlerts();
    } catch (error) {
      this.logger.error('Failed to get active alerts', error);
      throw error;
    }
  }

  async getAlertHistory(limit = 50) {
    try {
      return this.alertingSystem.getAlertHistory(limit);
    } catch (error) {
      this.logger.error('Failed to get alert history', error);
      throw error;
    }
  }

  async resolveAlert(alertId, userId = null) {
    try {
      this.alertingSystem.resolveAlert(alertId, \`manual-\${userId || 'unknown'}\`);
      this.logger.info(\`Alert \${alertId} resolved by \${userId || 'unknown'}\`);
      return { success: true };
    } catch (error) {
      this.logger.error(\`Failed to resolve alert \${alertId}\`, error);
      throw error;
    }
  }

  async generatePerformanceReport() {
    try {
      const summary = performanceTracker.getSummary();
      const topSlowApis = await this.metricsCollector.getTopSlowApis();
      const topSlowQueries = await this.metricsCollector.getTopSlowQueries();
      const alertHistory = this.alertingSystem.getAlertHistory(100);
      const dbReport = await this.databaseMonitor.generateDatabaseReport();

      return {
        generatedAt: new Date().toISOString(),
        summary,
        performance: {
          slowestApis: topSlowApis,
          slowestQueries: topSlowQueries,
          database: dbReport
        },
        alerts: {
          recent: alertHistory.slice(0, 20),
          summary: this.alertingSystem.getAlertSummary()
        },
        recommendations: this.generateRecommendations(summary, topSlowApis, topSlowQueries)
      };
    } catch (error) {
      this.logger.error('Failed to generate performance report', error);
      throw error;
    }
  }

  generateRecommendations(summary, slowApis, slowQueries) {
    const recommendations = [];

    // API performance recommendations
    slowApis.forEach(api => {
      if (api.avgDuration > 3000) {
        recommendations.push({
          type: 'api_optimization',
          priority: 'high',
          endpoint: api.endpoint,
          message: \`API endpoint \${api.endpoint} averages \${api.avgDuration.toFixed(0)}ms\`,
          suggestion: 'Consider implementing caching, optimizing queries, or adding pagination'
        });
      }
    });

    // Database performance recommendations
    slowQueries.forEach(query => {
      if (query.avgDuration > 2000) {
        recommendations.push({
          type: 'database_optimization',
          priority: 'high',
          operation: query.operation,
          message: \`Database operation \${query.operation} averages \${query.avgDuration.toFixed(0)}ms\`,
          suggestion: 'Review query indexes, consider query optimization or result caching'
        });
      }
    });

    // System recommendations
    if (summary.activeOperations > 100) {
      recommendations.push({
        type: 'system_load',
        priority: 'medium',
        message: \`High number of active operations: \${summary.activeOperations}\`,
        suggestion: 'Monitor system resources and consider scaling if sustained'
      });
    }

    return recommendations;
  }

  async generateDashboardHTML() {
    try {
      return this.dashboard.generateDashboardHTML();
    } catch (error) {
      this.logger.error('Failed to generate dashboard HTML', error);
      throw error;
    }
  }

  // Utility method to track custom operations
  trackOperation(operationType, operationFn, context = {}) {
    return performanceTracker.wrapAsync(operationFn, operationType, context);
  }

  // Health check for the monitoring service itself
  async healthCheck() {
    try {
      const summary = performanceTracker.getSummary();
      const activeAlerts = this.alertingSystem.getActiveAlerts();

      return {
        status: 'healthy',
        timestamp: Date.now(),
        components: {
          performanceTracker: 'healthy',
          metricsCollector: 'healthy',
          alertingSystem: 'healthy',
          databaseMonitor: 'healthy'
        },
        metrics: {
          trackedOperations: summary.totalMetrics,
          activeOperations: summary.activeOperations,
          activeAlerts: activeAlerts.length
        }
      };
    } catch (error) {
      this.logger.error('Performance monitoring health check failed', error);
      return {
        status: 'unhealthy',
        timestamp: Date.now(),
        error: error.message
      };
    }
  }
}

export default PerformanceMonitoringService;`;

    const serviceFile = path.join(this.srcDir, 'services', 'PerformanceMonitoringService.js');
    fs.writeFileSync(serviceFile, performanceServiceContent);
    console.log(`   ✅ Performance monitoring service: ${serviceFile}`);
  }

  async updatePackageJson() {
    console.log('   📦 Updating package.json with monitoring scripts...');

    const packageJsonPath = path.join(__dirname, '..', 'package.json');
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

    // Add monitoring scripts
    const monitoringScripts = {
      "monitor:start": "node src/monitoring/start-monitoring.js",
      "monitor:dashboard": "node -e \"const {PerformanceDashboard}=require('./src/monitoring/PerformanceDashboard.js'); new PerformanceDashboard().saveDashboard('./performance-dashboard.html'); console.log('Dashboard saved to performance-dashboard.html');\"",
      "monitor:report": "node -e \"const service=require('./src/services/PerformanceMonitoringService.js'); service.generatePerformanceReport().then(r=>console.log(JSON.stringify(r,null,2)));\"",
      "monitor:alerts": "node -e \"const service=require('./src/services/PerformanceMonitoringService.js'); service.getActiveAlerts().then(a=>console.log(JSON.stringify(a,null,2)));\""
    };

    packageJson.scripts = { ...packageJson.scripts, ...monitoringScripts };

    fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2));
    console.log(`   ✅ Added monitoring scripts to package.json`);
  }
}

// CLI interface
if (process.argv[1] === __filename) {
  const implementer = new PerformanceMonitoringImplementer();
  implementer.implement()
    .then(() => {
      console.log('🎉 Performance monitoring implementation completed!');
    })
    .catch(error => {
      console.error('💥 Implementation failed:', error.message);
      process.exit(1);
    });
}

export default PerformanceMonitoringImplementer;