// src/monitoring/MetricsCollector.js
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

      this.logger.debug(`Flushed ${metrics.length} metrics`);

    } catch (error) {
      this.logger.error('Failed to flush metrics', error);

      // Re-add metrics to buffer for retry
      this.metricsBuffer.unshift(...metrics);
    }
  }

  async storeInRedis(metrics) {
    const pipeline = this.redis.pipeline();

    metrics.forEach(metric => {
      const key = `metrics:${metric.type}:${Date.now()}`;
      pipeline.setEx(key, 3600, JSON.stringify(metric)); // 1 hour TTL

      // Also store in time series for dashboards
      const timeSeriesKey = `timeseries:${metric.type}`;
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
      const key = `timeseries:${metricType}`;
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
          message: `${type} operations are averaging ${metrics.avgDuration.toFixed(0)}ms, consider optimization`,
          suggestion: 'Review slow operations and implement caching or query optimization'
        });
      }

      if (metrics.successRate < 95) {
        recommendations.push({
          type: 'reliability',
          category: type,
          severity: 'critical',
          message: `${type} has a ${metrics.successRate.toFixed(1)}% success rate`,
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

export default MetricsCollector;