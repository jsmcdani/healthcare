// src/utils/errors.js

// Base error class
export class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    
    Error.captureStackTrace(this, this.constructor);
  }
}

// Authentication errors
export class AuthenticationError extends AppError {
  constructor(message = 'Authentication failed', details = null) {
    super(message, 401, 'AUTHENTICATION_ERROR', details);
  }
}

export class AuthorizationError extends AppError {
  constructor(message = 'Access denied', details = null) {
    super(message, 403, 'AUTHORIZATION_ERROR', details);
  }
}

// Validation errors
export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details = null) {
    super(message, 400, 'VALIDATION_ERROR', details);
  }
}

// Resource errors
export class NotFoundError extends AppError {
  constructor(resource = 'Resource', details = null) {
    super(`${resource} not found`, 404, 'NOT_FOUND', details);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict', details = null) {
    super(message, 409, 'CONFLICT', details);
  }
}

// Rate limiting
export class RateLimitError extends AppError {
  constructor(message = 'Too many requests', details = null) {
    super(message, 429, 'RATE_LIMIT_EXCEEDED', details);
  }
}

// Service errors
export class ServiceUnavailableError extends AppError {
  constructor(service = 'Service', details = null) {
    super(`${service} is currently unavailable`, 503, 'SERVICE_UNAVAILABLE', details);
  }
}

// Salesforce specific errors
export class SalesforceError extends AppError {
  constructor(message, sfError = null) {
    const details = sfError ? {
      errorCode: sfError.errorCode,
      fields: sfError.fields,
      message: sfError.message
    } : null;
    
    super(message, 400, 'SALESFORCE_ERROR', details);
  }
}

// MCP errors
export class MCPError extends AppError {
  constructor(message, details = null) {
    super(message, 500, 'MCP_ERROR', details);
  }
}

export class MCPConnectionError extends MCPError {
  constructor(message = 'MCP connection failed', details = null) {
    super(message, details);
    this.code = 'MCP_CONNECTION_ERROR';
  }
}

// Cache errors
export class CacheError extends AppError {
  constructor(message = 'Cache operation failed', details = null) {
    super(message, 500, 'CACHE_ERROR', details);
  }
}

// Multi-org errors
export class OrgContextError extends AppError {
  constructor(message = 'Organization context missing or invalid', details = null) {
    super(message, 400, 'ORG_CONTEXT_ERROR', details);
  }
}

export class OrgLimitError extends AppError {
  constructor(message = 'Organization limit exceeded', details = null) {
    super(message, 429, 'ORG_LIMIT_ERROR', details);
  }
}

// Helper to check if error is operational
export function isOperationalError(error) {
  return error instanceof AppError && error.isOperational;
}