// src/utils/enhanced-errors.js
import { AppError } from './errors.js';

/**
 * Enhanced Error Types for Servient Platform
 * Provides context-aware error handling with structured logging
 */

// Business Logic Errors
export class BusinessLogicError extends AppError {
  constructor(message, context = {}) {
    super(message, 422, 'BUSINESS_LOGIC_ERROR', context);
  }
}

export class WorkflowValidationError extends AppError {
  constructor(message, workflowId = null, validationErrors = []) {
    const context = { workflowId, validationErrors };
    super(message, 400, 'WORKFLOW_VALIDATION_ERROR', context);
  }
}

export class FlowConversionError extends AppError {
  constructor(message, workflowData = null, conversionStep = null) {
    const context = { workflowData, conversionStep };
    super(message, 422, 'FLOW_CONVERSION_ERROR', context);
  }
}

// External Service Errors
export class SalesforceApiError extends AppError {
  constructor(message, apiResponse = null, endpoint = null) {
    const context = {
      endpoint,
      statusCode: apiResponse?.status,
      errorCode: apiResponse?.data?.errorCode,
      fields: apiResponse?.data?.fields
    };
    super(message, 502, 'SALESFORCE_API_ERROR', context);
  }
}

export class DatabaseConnectionError extends AppError {
  constructor(database, operation = null, originalError = null) {
    const context = { database, operation, originalError: originalError?.message };
    super(`${database} connection failed`, 503, 'DATABASE_CONNECTION_ERROR', context);
  }
}

// Performance and Resource Errors
export class TimeoutError extends AppError {
  constructor(operation, timeoutMs, context = {}) {
    super(`${operation} timed out after ${timeoutMs}ms`, 408, 'TIMEOUT_ERROR',
          { operation, timeoutMs, ...context });
  }
}

export class ResourceExhaustedError extends AppError {
  constructor(resource, limit, current, context = {}) {
    super(`${resource} limit exceeded: ${current}/${limit}`, 429, 'RESOURCE_EXHAUSTED',
          { resource, limit, current, ...context });
  }
}

// Configuration Errors
export class ConfigurationError extends AppError {
  constructor(setting, expectedType = null, actualValue = null) {
    const context = { setting, expectedType, actualValue };
    super(`Invalid configuration: ${setting}`, 500, 'CONFIGURATION_ERROR', context);
  }
}

// Multi-org specific errors
export class OrgDataIntegrityError extends AppError {
  constructor(orgId, collection, description) {
    const context = { orgId, collection, description };
    super(`Data integrity violation in ${collection}`, 422, 'ORG_DATA_INTEGRITY_ERROR', context);
  }
}

export class CrossOrgSecurityError extends AppError {
  constructor(requestedOrgId, userOrgId, resource = null) {
    const context = { requestedOrgId, userOrgId, resource };
    super('Cross-organization access denied', 403, 'CROSS_ORG_SECURITY_ERROR', context);
  }
}

// Error Context Builder
export class ErrorContext {
  constructor() {
    this.context = {};
  }

  setOrg(orgId) {
    this.context.orgId = orgId;
    return this;
  }

  setUser(userId) {
    this.context.userId = userId;
    return this;
  }

  setOperation(operation) {
    this.context.operation = operation;
    return this;
  }

  setResource(resourceType, resourceId) {
    this.context.resourceType = resourceType;
    this.context.resourceId = resourceId;
    return this;
  }

  setRequestId(requestId) {
    this.context.requestId = requestId;
    return this;
  }

  addMetadata(key, value) {
    this.context[key] = value;
    return this;
  }

  build() {
    return { ...this.context };
  }
}

// Error Handler with Logging
export class ErrorHandler {
  constructor(logger, service) {
    this.logger = logger;
    this.service = service;
  }

  handle(error, context = {}) {
    const errorContext = {
      service: this.service,
      timestamp: new Date().toISOString(),
      ...context
    };

    if (error instanceof AppError) {
      this.logger.error(`${this.service}: ${error.message}`, {
        ...errorContext,
        errorCode: error.code,
        statusCode: error.statusCode,
        details: error.details,
        stack: error.stack
      });
    } else {
      this.logger.error(`${this.service}: Unexpected error`, {
        ...errorContext,
        error: {
          message: error.message,
          stack: error.stack,
          type: error.constructor.name
        }
      });
    }

    return error;
  }

  wrap(fn, operation) {
    return async (...args) => {
      try {
        return await fn.apply(this, args);
      } catch (error) {
        throw this.handle(error, { operation });
      }
    };
  }
}
