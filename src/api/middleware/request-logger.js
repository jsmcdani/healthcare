// api/middleware/request-logger.js
import { Logger } from '../../utils/logger.js';
import crypto from 'crypto';
import onFinished from 'on-finished';

const logger = new Logger('RequestLogger');

export const requestLogger = (options = {}) => {
  const {
    includeBody = false,
    includeHeaders = false,
    excludePaths = ['/health', '/ping'],
    excludeHeaders = ['authorization', 'cookie', 'x-auth-token'],
    maxBodySize = 1024, // 1KB
    logLevel = 'info',
    sensitiveFields = ['password', 'token', 'secret', 'key']
  } = options;

  return (req, res, next) => {
    // Generate request ID if not present
    if (!req.requestId) {
      req.requestId = generateRequestId();
    }

    // Skip logging for excluded paths
    if (excludePaths.some(path => req.path.startsWith(path))) {
      return next();
    }

    const startTime = Date.now();
    const startHrTime = process.hrtime();

    // Capture request details
    const requestDetails = {
      requestId: req.requestId,
      method: req.method,
      url: req.url,
      path: req.path,
      query: req.query,
      ip: getClientIP(req),
      userAgent: req.get('User-Agent'),
      orgId: req.orgId,
      userId: req.user?.userId,
      sessionId: req.user?.sessionId,
      timestamp: new Date().toISOString()
    };

    // Include headers if requested
    if (includeHeaders) {
      requestDetails.headers = sanitizeHeaders(req.headers, excludeHeaders);
    }

    // Include body if requested and present
    if (includeBody && req.body) {
      requestDetails.body = sanitizeBody(req.body, sensitiveFields, maxBodySize);
    }

    // Log incoming request
    logger[logLevel]('Incoming request', requestDetails);

    // Record request start event
    recordRequestEvent(req, 'request_started', {
      method: req.method,
      path: req.path,
      ip: requestDetails.ip,
      userAgent: requestDetails.userAgent
    });

    // Capture response details when request finishes
    onFinished(res, (err, res) => {
      const endTime = Date.now();
      const duration = endTime - startTime;
      const hrDuration = process.hrtime(startHrTime);
      const durationMs = hrDuration[0] * 1000 + hrDuration[1] / 1000000;

      const responseDetails = {
        requestId: req.requestId,
        method: req.method,
        url: req.url,
        path: req.path,
        statusCode: res.statusCode,
        duration: Math.round(durationMs),
        contentLength: res.get('Content-Length'),
        orgId: req.orgId,
        userId: req.user?.userId,
        sessionId: req.user?.sessionId,
        ip: requestDetails.ip,
        userAgent: requestDetails.userAgent,
        timestamp: new Date().toISOString()
      };

      // Determine log level based on status code
      const responseLogLevel = getResponseLogLevel(res.statusCode);

      // Add error info if request failed
      if (err) {
        responseDetails.error = {
          message: err.message,
          code: err.code
        };
      }

      // Log response
      logger[responseLogLevel]('Request completed', responseDetails);

      // Record metrics
      recordRequestMetrics(req, res, duration);

      // Record request completed event
      recordRequestEvent(req, 'request_completed', {
        statusCode: res.statusCode,
        duration: Math.round(durationMs),
        success: res.statusCode < 400
      });
    });

    next();
  };
};

function generateRequestId() {
  return `req_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function getClientIP(req) {
  return req.ip ||
    req.connection?.remoteAddress ||
    req.socket?.remoteAddress ||
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    req.headers['x-real-ip'] ||
    'unknown';
}

function sanitizeHeaders(headers, excludeHeaders) {
  const sanitized = {};
  
  for (const [key, value] of Object.entries(headers)) {
    if (!excludeHeaders.includes(key.toLowerCase())) {
      sanitized[key] = value;
    } else {
      sanitized[key] = '[REDACTED]';
    }
  }
  
  return sanitized;
}

function sanitizeBody(body, sensitiveFields, maxSize) {
  try {
    let sanitized = JSON.parse(JSON.stringify(body));
    
    // Remove sensitive fields
    sanitized = removeSensitiveFields(sanitized, sensitiveFields);
    
    // Truncate if too large
    const bodyString = JSON.stringify(sanitized);
    if (bodyString.length > maxSize) {
      return {
        truncated: true,
        size: bodyString.length,
        preview: bodyString.substring(0, maxSize) + '...'
      };
    }
    
    return sanitized;
    
  } catch (error) {
    return { error: 'Failed to sanitize body', type: typeof body };
  }
}

function removeSensitiveFields(obj, sensitiveFields) {
  if (typeof obj !== 'object' || obj === null) {
    return obj;
  }
  
  if (Array.isArray(obj)) {
    return obj.map(item => removeSensitiveFields(item, sensitiveFields));
  }
  
  const sanitized = {};
  
  for (const [key, value] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase();
    
    if (sensitiveFields.some(field => lowerKey.includes(field.toLowerCase()))) {
      sanitized[key] = '[REDACTED]';
    } else if (typeof value === 'object') {
      sanitized[key] = removeSensitiveFields(value, sensitiveFields);
    } else {
      sanitized[key] = value;
    }
  }
  
  return sanitized;
}

function getResponseLogLevel(statusCode) {
  if (statusCode >= 500) {
    return 'error';
  } else if (statusCode >= 400) {
    return 'warn';
  } else {
    return 'info';
  }
}

function recordRequestEvent(req, eventType, data = {}) {
  try {
    if (req.app.locals.batchAnalytics) {
      req.app.locals.batchAnalytics.recordEvent(
        req.orgId || 'system',
        `request.${eventType}`,
        {
          requestId: req.requestId,
          ...data
        },
        {
          userId: req.user?.userId,
          sessionId: req.user?.sessionId,
          ip: getClientIP(req)
        }
      );
    }
  } catch (error) {
    logger.warn('Failed to record request event:', error);
  }
}

function recordRequestMetrics(req, res, duration) {
  try {
    if (req.app.locals.batchAnalytics) {
      const orgId = req.orgId || 'system';
      
      // Record request count
      req.app.locals.batchAnalytics.recordMetric(
        orgId,
        'request.count',
        1,
        {
          method: req.method,
          path: req.path,
          statusCode: res.statusCode.toString(),
          endpoint: getEndpointPattern(req.path)
        }
      );
      
      // Record response time
      req.app.locals.batchAnalytics.recordMetric(
        orgId,
        'request.duration',
        duration,
        {
          method: req.method,
          path: req.path,
          endpoint: getEndpointPattern(req.path)
        }
      );
      
      // Record errors
      if (res.statusCode >= 400) {
        req.app.locals.batchAnalytics.recordMetric(
          orgId,
          'request.errors',
          1,
          {
            method: req.method,
            path: req.path,
            statusCode: res.statusCode.toString(),
            errorType: getErrorType(res.statusCode)
          }
        );
      }
    }
  } catch (error) {
    logger.warn('Failed to record request metrics:', error);
  }
}

function getEndpointPattern(path) {
  // Convert dynamic paths to patterns for better grouping
  return path
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')
    .replace(/\/\d+/g, '/:id')
    .replace(/\/[a-zA-Z0-9_-]{20,}/g, '/:token');
}

function getErrorType(statusCode) {
  if (statusCode >= 500) {
    return 'server_error';
  } else if (statusCode === 404) {
    return 'not_found';
  } else if (statusCode === 403) {
    return 'forbidden';
  } else if (statusCode === 401) {
    return 'unauthorized';
  } else if (statusCode === 400) {
    return 'bad_request';
  } else if (statusCode === 429) {
    return 'rate_limit';
  } else {
    return 'client_error';
  }
}

// Middleware for detailed logging (development)
export const detailedRequestLogger = requestLogger({
  includeBody: true,
  includeHeaders: true,
  maxBodySize: 2048,
  logLevel: 'debug'
});

// Middleware for minimal logging (production)
export const minimalRequestLogger = requestLogger({
  includeBody: false,
  includeHeaders: false,
  logLevel: 'info',
  excludePaths: ['/health', '/ping', '/metrics']
});

// Middleware for security-focused logging
export const securityRequestLogger = requestLogger({
  includeBody: false,
  includeHeaders: true,
  logLevel: 'info',
  excludeHeaders: ['authorization', 'cookie', 'x-auth-token', 'x-api-key'],
  sensitiveFields: [
    'password', 'token', 'secret', 'key', 'auth', 'credential',
    'ssn', 'social', 'credit', 'card', 'cvv', 'pin'
  ]
});

// Middleware for API analytics logging
export const analyticsRequestLogger = (req, res, next) => {
  const startTime = Date.now();
  
  // Enhanced analytics tracking
  onFinished(res, () => {
    const duration = Date.now() - startTime;
    
    try {
      if (req.app.locals.batchAnalytics) {
        // Record detailed API usage
        req.app.locals.batchAnalytics.recordEvent(
          req.orgId || 'system',
          'api.usage',
          {
            endpoint: req.path,
            method: req.method,
            statusCode: res.statusCode,
            duration,
            userAgent: req.get('User-Agent'),
            contentType: req.get('Content-Type'),
            accept: req.get('Accept'),
            apiVersion: req.get('API-Version') || 'v1'
          },
          {
            userId: req.user?.userId,
            orgId: req.orgId,
            sessionId: req.user?.sessionId,
            requestId: req.requestId
          }
        );
        
        // Track user activity patterns
        if (req.user?.userId) {
          req.app.locals.batchAnalytics.recordEvent(
            req.orgId || 'system',
            'user.activity',
            {
              action: `${req.method} ${getEndpointPattern(req.path)}`,
              success: res.statusCode < 400,
              duration
            },
            {
              userId: req.user.userId,
              sessionId: req.user.sessionId
            }
          );
        }
      }
    } catch (error) {
      logger.warn('Failed to record analytics:', error);
    }
  });
  
  next();
};

// Middleware for performance monitoring
export const performanceLogger = (req, res, next) => {
  const startMemory = process.memoryUsage();
  const startTime = process.hrtime.bigint();
  
  onFinished(res, () => {
    const endTime = process.hrtime.bigint();
    const endMemory = process.memoryUsage();
    
    const duration = Number(endTime - startTime) / 1000000; // Convert to milliseconds
    const memoryDelta = endMemory.heapUsed - startMemory.heapUsed;
    
    // Log performance metrics
    logger.debug('Request performance', {
      requestId: req.requestId,
      path: req.path,
      method: req.method,
      duration: Math.round(duration * 100) / 100,
      memoryDelta,
      statusCode: res.statusCode,
      heapUsed: endMemory.heapUsed,
      rss: endMemory.rss
    });
    
    // Record performance metrics
    if (req.app.locals.batchAnalytics) {
      req.app.locals.batchAnalytics.recordMetric(
        req.orgId || 'system',
        'performance.memory_delta',
        memoryDelta,
        {
          endpoint: getEndpointPattern(req.path),
          method: req.method
        }
      );
      
      req.app.locals.batchAnalytics.recordMetric(
        req.orgId || 'system',
        'performance.heap_used',
        endMemory.heapUsed,
        {
          endpoint: getEndpointPattern(req.path)
        }
      );
    }
  });
  
  next();
};

// Middleware for slow request detection
export const slowRequestLogger = (threshold = 5000) => {
  return (req, res, next) => {
    const startTime = Date.now();
    
    onFinished(res, () => {
      const duration = Date.now() - startTime;
      
      if (duration > threshold) {
        logger.warn('Slow request detected', {
          requestId: req.requestId,
          method: req.method,
          path: req.path,
          duration,
          threshold,
          statusCode: res.statusCode,
          orgId: req.orgId,
          userId: req.user?.userId
        });
        
        // Record slow request event
        if (req.app.locals.batchAnalytics) {
          req.app.locals.batchAnalytics.recordEvent(
            req.orgId || 'system',
            'request.slow',
            {
              endpoint: req.path,
              method: req.method,
              duration,
              threshold,
              statusCode: res.statusCode
            },
            {
              userId: req.user?.userId,
              requestId: req.requestId
            }
          );
        }
      }
    });
    
    next();
  };
};

// Middleware for request correlation
export const correlationLogger = (req, res, next) => {
  // Add correlation ID to logs
  const correlationId = req.headers['x-correlation-id'] || 
                       req.requestId || 
                       generateRequestId();
  
  req.correlationId = correlationId;
  res.set('X-Correlation-ID', correlationId);
  
  // Create child logger with correlation context
  req.logger = logger.child({ 
    correlationId,
    requestId: req.requestId,
    orgId: req.orgId,
    userId: req.user?.userId
  });
  
  next();
};

// Export configured middleware for different environments
export const productionLogger = [
  minimalRequestLogger,
  analyticsRequestLogger,
  slowRequestLogger(10000) // 10 second threshold
];

export const developmentLogger = [
  detailedRequestLogger,
  performanceLogger,
  correlationLogger,
  slowRequestLogger(2000) // 2 second threshold
];

export const securityLogger = [
  securityRequestLogger,
  correlationLogger
];