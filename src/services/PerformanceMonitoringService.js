// src/services/PerformanceMonitoringService.js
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
        this.logger.error(`Critical performance alert: ${alert.message}`, alert);
      }
    });

    // Handle alert resolution
    this.alertingSystem.on('alert:resolved', (alert) => {
      this.logger.info(`Performance alert resolved: ${alert.message}`);
    });
  }

  handleAlert(alert) {
    // Log the alert
    this.logger.warn(`Performance alert: ${alert.message}`, {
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
      this.alertingSystem.resolveAlert(alertId, `manual-${userId || 'unknown'}`);
      this.logger.info(`Alert ${alertId} resolved by ${userId || 'unknown'}`);
      return { success: true };
    } catch (error) {
      this.logger.error(`Failed to resolve alert ${alertId}`, error);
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
          message: `API endpoint ${api.endpoint} averages ${api.avgDuration.toFixed(0)}ms`,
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
          message: `Database operation ${query.operation} averages ${query.avgDuration.toFixed(0)}ms`,
          suggestion: 'Review query indexes, consider query optimization or result caching'
        });
      }
    });

    // System recommendations
    if (summary.activeOperations > 100) {
      recommendations.push({
        type: 'system_load',
        priority: 'medium',
        message: `High number of active operations: ${summary.activeOperations}`,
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

export default PerformanceMonitoringService;