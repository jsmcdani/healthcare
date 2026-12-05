// src/utils/logging-standards.js
import { Logger } from './logger.js';

/**
 * Standardized Logging Utilities for Servient Platform
 * Provides consistent logging patterns across all services
 */

// Service Logger Factory
export function createServiceLogger(serviceName) {
  return new Logger(serviceName);
}

// Performance Monitoring Mixin
export class PerformanceLogger {
  constructor(logger) {
    this.logger = logger;
    this.timers = new Map();
  }

  startOperation(operationId, operation, context = {}) {
    const startTime = Date.now();
    this.timers.set(operationId, { startTime, operation, context });

    this.logger.debug(`Starting ${operation}`, {
      operationId,
      operation,
      ...context
    });

    return operationId;
  }

  endOperation(operationId, success = true, additionalContext = {}) {
    const timer = this.timers.get(operationId);
    if (!timer) {
      this.logger.warn(`No timer found for operation ${operationId}`);
      return;
    }

    const duration = Date.now() - timer.startTime;
    this.timers.delete(operationId);

    const logData = {
      operationId,
      operation: timer.operation,
      duration,
      success,
      ...timer.context,
      ...additionalContext
    };

    if (success) {
      this.logger.info(`Completed ${timer.operation}`, logData);
    } else {
      this.logger.warn(`Failed ${timer.operation}`, logData);
    }

    return duration;
  }

  failOperation(operationId, error, additionalContext = {}) {
    const timer = this.timers.get(operationId);
    if (timer) {
      const duration = Date.now() - timer.startTime;
      this.timers.delete(operationId);

      this.logger.error(`Failed ${timer.operation}`, {
        operationId,
        operation: timer.operation,
        duration,
        error: error.message,
        errorType: error.constructor.name,
        ...timer.context,
        ...additionalContext
      });
    }
  }
}

// Structured Logging Patterns
export const LogPatterns = {
  // API Request Logging
  apiRequest(logger, method, path, { userId, orgId, requestId, ip }) {
    logger.info(`API ${method} ${path}`, {
      type: 'api_request',
      method,
      path,
      userId,
      orgId,
      requestId,
      ip,
      timestamp: new Date().toISOString()
    });
  },

  apiResponse(logger, method, path, statusCode, duration, { userId, orgId, requestId }) {
    const logLevel = statusCode >= 400 ? 'warn' : 'info';
    logger[logLevel](`API ${method} ${path} - ${statusCode}`, {
      type: 'api_response',
      method,
      path,
      statusCode,
      duration,
      userId,
      orgId,
      requestId,
      timestamp: new Date().toISOString()
    });
  },

  // Service Communication
  serviceCall(logger, targetService, operation, { requestId, context = {} }) {
    logger.debug(`Calling ${targetService}.${operation}`, {
      type: 'service_call',
      targetService,
      operation,
      requestId,
      ...context
    });
  },

  serviceResponse(logger, targetService, operation, success, duration, { requestId, context = {} }) {
    const logLevel = success ? 'debug' : 'warn';
    logger[logLevel](`${targetService}.${operation} - ${success ? 'success' : 'failed'}`, {
      type: 'service_response',
      targetService,
      operation,
      success,
      duration,
      requestId,
      ...context
    });
  },

  // Business Events
  businessEvent(logger, eventType, { orgId, userId, resourceId, details = {} }) {
    logger.info(`Business event: ${eventType}`, {
      type: 'business_event',
      eventType,
      orgId,
      userId,
      resourceId,
      ...details,
      timestamp: new Date().toISOString()
    });
  },

  // Security Events
  securityEvent(logger, eventType, severity, { userId, orgId, ip, details = {} }) {
    logger.warn(`Security event: ${eventType}`, {
      type: 'security_event',
      eventType,
      severity,
      userId,
      orgId,
      ip,
      ...details,
      timestamp: new Date().toISOString()
    });
  },

  // Performance Metrics
  performanceMetric(logger, metric, value, { orgId, operation, context = {} }) {
    logger.info(`Performance metric: ${metric} = ${value}`, {
      type: 'performance_metric',
      metric,
      value,
      orgId,
      operation,
      ...context,
      timestamp: new Date().toISOString()
    });
  }
};

// Console Replacement (for gradual migration)
export class ConsoleReplacement {
  constructor(logger) {
    this.logger = logger;
  }

  log(...args) {
    this.logger.info(args.join(' '));
  }

  error(...args) {
    this.logger.error(args.join(' '));
  }

  warn(...args) {
    this.logger.warn(args.join(' '));
  }

  info(...args) {
    this.logger.info(args.join(' '));
  }

  debug(...args) {
    this.logger.debug(args.join(' '));
  }
}

// Service Base Class with Standardized Logging
export class LoggedService {
  constructor(serviceName) {
    this.serviceName = serviceName;
    this.logger = createServiceLogger(serviceName);
    this.performance = new PerformanceLogger(this.logger);

    // Replace console for this service
    this.console = new ConsoleReplacement(this.logger);
  }

  logOperation(operation, fn) {
    return async (...args) => {
      const operationId = `${this.serviceName}_${operation}_${Date.now()}`;

      try {
        this.performance.startOperation(operationId, operation);
        const result = await fn.apply(this, args);
        this.performance.endOperation(operationId, true);
        return result;
      } catch (error) {
        this.performance.failOperation(operationId, error);
        throw error;
      }
    };
  }
}
