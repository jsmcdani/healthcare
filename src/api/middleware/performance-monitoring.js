// src/api/middleware/performance-monitoring.js
import { Logger } from '../../utils/logger.js';
import performanceTracker from '../../monitoring/PerformanceTracker.js';

/**
 * Performance Monitoring Middleware
 * Tracks API request/response performance
 */

const logger = new Logger('PerformanceMiddleware');

export function performanceMonitoring() {
  return (req, res, next) => {
    const operationId = `api_${req.method}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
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
        res.write(`data: ${JSON.stringify(summary)}\n\n`);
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
};