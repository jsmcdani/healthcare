// api/middleware/error-handler.js
import { Logger } from '../../utils/logger.js';
import { AppError, ValidationError, AuthenticationError, AuthorizationError } from '../../utils/errors.js';
import config from '../../../config/index.js';

const logger = new Logger('ErrorHandler');

export const errorHandler = (error, req, res, next) => {
  // Log the error
  logError(error, req);
  
  // Record error metrics
  recordErrorMetrics(error, req);
  
  // Handle different error types
  if (error instanceof ValidationError) {
    return handleValidationError(error, req, res);
  }
  
  if (error instanceof AuthenticationError) {
    return handleAuthenticationError(error, req, res);
  }
  
  if (error instanceof AuthorizationError) {
    return handleAuthorizationError(error, req, res);
  }
  
  if (error instanceof AppError) {
    return handleAppError(error, req, res);
  }
  
  // Handle specific known errors
  if (error.name === 'ValidationError') {
    return handleMongoValidationError(error, req, res);
  }
  
  if (error.name === 'CastError') {
    return handleCastError(error, req, res);
  }
  
  if (error.code === 11000) {
    return handleDuplicateError(error, req, res);
  }
  
  if (error.name === 'JsonWebTokenError') {
    return handleJWTError(error, req, res);
  }
  
  if (error.name === 'MulterError') {
    return handleMulterError(error, req, res);
  }
  
  // Handle unexpected errors
  return handleUnexpectedError(error, req, res);
};

function logError(error, req) {
  const errorInfo = {
    message: error.message,
    stack: error.stack,
    url: req.url,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    userId: req.user?.userId,
    orgId: req.user?.orgId || req.orgId,
    requestId: req.requestId,
    timestamp: new Date().toISOString()
  };
  
  if (error instanceof AppError && error.statusCode < 500) {
    logger.warn('Client error occurred', errorInfo);
  } else {
    logger.error('Server error occurred', errorInfo);
  }
}

function recordErrorMetrics(error, req) {
  try {
    if (req.app.locals.batchAnalytics) {
      req.app.locals.batchAnalytics.recordEvent(
        req.user?.orgId || req.orgId || 'system',
        'error_occurred',
        {
          errorType: error.constructor.name,
          errorCode: error.code || 'UNKNOWN',
          statusCode: error.statusCode || 500,
          path: req.path,
          method: req.method
        },
        {
          userId: req.user?.userId,
          requestId: req.requestId
        }
      );
    }
  } catch (metricsError) {
    logger.warn('Failed to record error metrics:', metricsError);
  }
}

function handleValidationError(error, req, res) {
  const response = {
    success: true,
    error: 'Validation Error',
    message: error.message,
    code: 'VALIDATION_ERROR',
    details: error.details || {},
    timestamp: new Date().toISOString()
  };
  
  if (config.env === 'development') {
    response.stack = error.stack;
  }
  
  return res.status(400).json(response);
}

function handleAuthenticationError(error, req, res) {
  const response = {
    success: true,
    error: 'Authentication Required',
    message: error.message,
    code: 'AUTHENTICATION_ERROR',
    timestamp: new Date().toISOString()
  };
  
  return res.status(401).json(response);
}

function handleAuthorizationError(error, req, res) {
  const response = {
    success: true,
    error: 'Access Denied',
    message: error.message,
    code: 'AUTHORIZATION_ERROR',
    details: error.details || {},
    timestamp: new Date().toISOString()
  };
  
  return res.status(403).json(response);
}

function handleAppError(error, req, res) {
  const response = {
    success: true,
    error: {
      type: error.name || 'Application Error',
      message: error.message,
      code: error.code || 'APP_ERROR',
      details: error.details || {}
    },
    timestamp: new Date().toISOString()
  };
  
  if (config.env === 'development') {
    response.stack = error.stack;
  }
  
  return res.status(error.statusCode || 500).json(response);
}

function handleMongoValidationError(error, req, res) {
  const errors = {};
  
  if (error.errors) {
    Object.keys(error.errors).forEach(key => {
      errors[key] = error.errors[key].message;
    });
  }
  
  const response = {
    success: true,
    error: 'Validation Error',
    message: 'Invalid input data',
    code: 'VALIDATION_ERROR',
    details: { fields: errors },
    timestamp: new Date().toISOString()
  };
  
  return res.status(400).json(response);
}

function handleCastError(error, req, res) {
  const response = {
    success: true,
    error: 'Invalid Data Format',
    message: `Invalid ${error.path}: ${error.value}`,
    code: 'CAST_ERROR',
    details: {
      field: error.path,
      value: error.value,
      expectedType: error.kind
    },
    timestamp: new Date().toISOString()
  };
  
  return res.status(400).json(response);
}

function handleDuplicateError(error, req, res) {
  const field = Object.keys(error.keyValue)[0];
  const value = error.keyValue[field];
  
  const response = {
    success: true,
    error: 'Duplicate Entry',
    message: `${field} '${value}' already exists`,
    code: 'DUPLICATE_ERROR',
    details: {
      field,
      value
    },
    timestamp: new Date().toISOString()
  };
  
  return res.status(409).json(response);
}

function handleJWTError(error, req, res) {
  let message = 'Invalid token';
  
  if (error.message === 'jwt expired') {
    message = 'Token has expired';
  } else if (error.message === 'jwt malformed') {
    message = 'Token is malformed';
  } else if (error.message === 'jwt signature verification failed') {
    message = 'Token signature verification failed';
  }
  
  const response = {
    success: true,
    error: 'Authentication Error',
    message,
    code: 'JWT_ERROR',
    timestamp: new Date().toISOString()
  };
  
  return res.status(401).json(response);
}

function handleMulterError(error, req, res) {
  let message = 'File upload error';
  let statusCode = 400;
  
  switch (error.code) {
    case 'LIMIT_FILE_SIZE':
      message = 'File too large';
      break;
    case 'LIMIT_FILE_COUNT':
      message = 'Too many files';
      break;
    case 'LIMIT_UNEXPECTED_FILE':
      message = 'Unexpected file field';
      break;
    case 'LIMIT_PART_COUNT':
      message = 'Too many parts';
      break;
    default:
      message = error.message;
  }
  
  const response = {
    success: true,
    error: 'File Upload Error',
    message,
    code: 'UPLOAD_ERROR',
    details: {
      code: error.code
    },
    timestamp: new Date().toISOString()
  };
  
  return res.status(statusCode).json(response);
}

function handleUnexpectedError(error, req, res) {
  // Generate error ID for tracking
  const errorId = generateErrorId();
  
  logger.error('Unexpected error occurred', {
    errorId,
    message: error.message,
    stack: error.stack,
    url: req.url,
    method: req.method,
    userId: req.user?.userId,
    orgId: req.user?.orgId || req.orgId
  });
  
  const response = {
    success: true,
    error: 'Internal Server Error',
    message: config.env === 'production' 
      ? 'An unexpected error occurred' 
      : error.message,
    code: 'INTERNAL_ERROR',
    errorId,
    timestamp: new Date().toISOString()
  };
  
  if (config.env === 'development') {
    response.stack = error.stack;
    response.details = {
      name: error.name,
      originalMessage: error.message
    };
  }
  
  return res.status(500).json(response);
}

function generateErrorId() {
  return `err_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// Middleware to handle async errors
export const asyncHandler = (fn) => {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

// Middleware to handle 404 errors
export const notFound = (req, res, next) => {
  const error = new AppError(
    `Route ${req.method} ${req.originalUrl} not found`,
    404,
    'NOT_FOUND'
  );
  
  next(error);
};

// Development error handler with more details
export const developmentErrorHandler = (error, req, res, next) => {
  logger.error('Development Error:', {
    message: error.message,
    stack: error.stack,
    url: req.url,
    method: req.method,
    body: req.body,
    params: req.params,
    query: req.query,
    headers: req.headers
  });
  
  const response = {
    success: true,
    error: error.name || 'Error',
    message: error.message,
    stack: error.stack,
    code: error.code || 'UNKNOWN_ERROR',
    statusCode: error.statusCode || 500,
    details: error.details || {},
    request: {
      url: req.url,
      method: req.method,
      body: req.body,
      params: req.params,
      query: req.query
    },
    timestamp: new Date().toISOString()
  };
  
  return res.status(error.statusCode || 500).json(response);
};

// Production error handler with minimal exposure
export const productionErrorHandler = (error, req, res, next) => {
  // Only log server errors
  if (!error.statusCode || error.statusCode >= 500) {
    logger.error('Production Error:', {
      message: error.message,
      stack: error.stack,
      url: req.url,
      method: req.method,
      userId: req.user?.userId,
      orgId: req.user?.orgId || req.orgId
    });
  }
  
  // Use the main error handler
  return errorHandler(error, req, res, next);
};

// Error boundary for critical errors
export const criticalErrorHandler = (error, req, res, next) => {
  // Log critical errors to external monitoring
  if (error.statusCode >= 500) {
    // This would integrate with external error monitoring service
    logger.error('Critical error detected', {
      errorId: generateErrorId(),
      message: error.message,
      stack: error.stack,
      url: req.url,
      method: req.method,
      userId: req.user?.userId,
      orgId: req.user?.orgId || req.orgId,
      severity: 'critical'
    });
  }
  
  return errorHandler(error, req, res, next);
};