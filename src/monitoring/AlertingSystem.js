// src/monitoring/AlertingSystem.js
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
    const alertId = `${data.type}_${severity}_${Date.now()}`;

    const alert = {
      id: alertId,
      timestamp: Date.now(),
      severity,
      type: data.type,
      metric: 'response_time',
      value: data.duration,
      threshold: data.threshold,
      message: `${data.type} operation exceeded ${severity} threshold: ${data.duration}ms > ${data.threshold}ms`,
      context: data.data?.context || {},
      resolved: false
    };

    this.addAlert(alert);
    this.logger.warn(`Performance alert: ${alert.message}`, alert);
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
      this.logger.info(`Alert resolved: ${alert.id} (${reason})`);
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
    const alertKey = `${type}_${metric}_${severity}`;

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
      id: `${alertKey}_${Date.now()}`,
      timestamp: Date.now(),
      severity,
      type,
      metric,
      value,
      threshold,
      message: `${type} ${metric.replace('_', ' ')} is ${severity}: ${value.toFixed(2)} >= ${threshold}`,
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
      this.logger.info(`Webhook alert sent: ${alert.id}`, payload);
    } catch (error) {
      this.logger.error('Failed to send webhook alert', error);
    }
  }
}

export default AlertingSystem;