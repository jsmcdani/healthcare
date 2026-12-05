// src/monitoring/PerformanceTracker.js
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

    this.logger.debug(`Started operation ${operationId}`, {
      type,
      ...context
    });

    return operationId;
  }

  endOperation(operationId, success = true, result = null) {
    const operation = this.activeOperations.get(operationId);
    if (!operation) {
      this.logger.warn(`Operation ${operationId} not found`);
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

    this.logger.info(`Completed operation ${operationId}`, {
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

    const key = `${data.context.endpoint || data.context.operation || 'unknown'}`;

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
        id: `system_${Date.now()}`,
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
      const operationId = `${type}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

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
    const operationId = `${type}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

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

export default new PerformanceTracker();