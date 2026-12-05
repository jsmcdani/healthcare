#!/usr/bin/env node
/**
 * Error Handling Standardization Script
 * Analyzes and standardizes error handling patterns across all services
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class ErrorStandardizer {
  constructor() {
    this.servicesDir = path.join(__dirname, '..', 'src');
    this.violations = [];
    this.stats = {
      filesScanned: 0,
      consoleLogsFound: 0,
      improperErrorHandling: 0,
      missingLoggerImports: 0,
      fixesApplied: 0
    };

    this.errorPatterns = [
      {
        pattern: /console\.(log|error|warn|info|debug)/g,
        description: 'Console logging instead of structured logger',
        severity: 'warning'
      },
      {
        pattern: /catch\s*\([^)]*\)\s*\{[^}]*\}/g,
        description: 'Empty or minimal catch blocks',
        severity: 'error'
      },
      {
        pattern: /throw\s+new\s+Error\(/g,
        description: 'Generic Error instead of specific AppError types',
        severity: 'warning'
      },
      {
        pattern: /throw\s+[^;]+;?\s*$/gm,
        description: 'Throwing non-Error objects',
        severity: 'error'
      }
    ];
  }

  async standardize() {
    console.log('🔧 Standardizing error handling and logging...');

    try {
      await this.scanDirectory(this.servicesDir);
      await this.generateReport();
      await this.createEnhancedErrorTypes();
      await this.createLoggingStandards();

      this.reportResults();

    } catch (error) {
      console.error('💥 Error standardization failed:', error.message);
      throw error;
    }
  }

  async scanDirectory(dirPath) {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);

      if (entry.isDirectory() && !this.shouldIgnoreDirectory(entry.name)) {
        await this.scanDirectory(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.js')) {
        await this.analyzeFile(fullPath);
      }
    }
  }

  shouldIgnoreDirectory(dirName) {
    const ignored = ['node_modules', '.git', 'docs', 'logs', 'extracted-workflow-data'];
    return ignored.includes(dirName);
  }

  async analyzeFile(filePath) {
    this.stats.filesScanned++;

    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const relativePath = path.relative(process.cwd(), filePath);

      // Check for console logging
      const consoleMatches = content.match(/console\.(log|error|warn|info|debug)/g);
      if (consoleMatches) {
        this.stats.consoleLogsFound += consoleMatches.length;
        this.violations.push({
          file: relativePath,
          type: 'Console Logging',
          count: consoleMatches.length,
          severity: 'warning',
          suggestion: 'Replace with structured logger'
        });
      }

      // Check for logger import
      const hasLoggerImport = content.includes('import') &&
        (content.includes('Logger') || content.includes('logger'));

      if (!hasLoggerImport && consoleMatches) {
        this.stats.missingLoggerImports++;
        this.violations.push({
          file: relativePath,
          type: 'Missing Logger Import',
          severity: 'error',
          suggestion: 'Import and use structured logger'
        });
      }

      // Check error handling patterns
      this.errorPatterns.forEach(({ pattern, description, severity }) => {
        const matches = content.match(pattern);
        if (matches) {
          this.violations.push({
            file: relativePath,
            type: description,
            count: matches.length,
            severity,
            suggestion: this.getSuggestion(description)
          });
        }
      });

      // Check for proper AppError usage
      const hasAppErrorImport = content.includes('AppError');
      const hasThrowError = content.includes('throw new Error');

      if (hasThrowError && !hasAppErrorImport) {
        this.stats.improperErrorHandling++;
        this.violations.push({
          file: relativePath,
          type: 'Missing AppError Import',
          severity: 'warning',
          suggestion: 'Import and use specific AppError types'
        });
      }

    } catch (error) {
      console.warn(`⚠️ Could not analyze ${filePath}: ${error.message}`);
    }
  }

  getSuggestion(description) {
    const suggestions = {
      'Console logging instead of structured logger': 'Use this.logger.info/warn/error instead',
      'Empty or minimal catch blocks': 'Add proper error handling and logging',
      'Generic Error instead of specific AppError types': 'Use ValidationError, NotFoundError, etc.',
      'Throwing non-Error objects': 'Always throw Error instances'
    };

    return suggestions[description] || 'Review and improve error handling';
  }

  async createEnhancedErrorTypes() {
    console.log('   📝 Creating enhanced error types...');

    const enhancedErrors = `// src/utils/enhanced-errors.js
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
    super(\`\${database} connection failed\`, 503, 'DATABASE_CONNECTION_ERROR', context);
  }
}

// Performance and Resource Errors
export class TimeoutError extends AppError {
  constructor(operation, timeoutMs, context = {}) {
    super(\`\${operation} timed out after \${timeoutMs}ms\`, 408, 'TIMEOUT_ERROR',
          { operation, timeoutMs, ...context });
  }
}

export class ResourceExhaustedError extends AppError {
  constructor(resource, limit, current, context = {}) {
    super(\`\${resource} limit exceeded: \${current}/\${limit}\`, 429, 'RESOURCE_EXHAUSTED',
          { resource, limit, current, ...context });
  }
}

// Configuration Errors
export class ConfigurationError extends AppError {
  constructor(setting, expectedType = null, actualValue = null) {
    const context = { setting, expectedType, actualValue };
    super(\`Invalid configuration: \${setting}\`, 500, 'CONFIGURATION_ERROR', context);
  }
}

// Multi-org specific errors
export class OrgDataIntegrityError extends AppError {
  constructor(orgId, collection, description) {
    const context = { orgId, collection, description };
    super(\`Data integrity violation in \${collection}\`, 422, 'ORG_DATA_INTEGRITY_ERROR', context);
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
      this.logger.error(\`\${this.service}: \${error.message}\`, {
        ...errorContext,
        errorCode: error.code,
        statusCode: error.statusCode,
        details: error.details,
        stack: error.stack
      });
    } else {
      this.logger.error(\`\${this.service}: Unexpected error\`, {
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
`;

    const enhancedErrorsFile = path.join(__dirname, '..', 'src', 'utils', 'enhanced-errors.js');
    fs.writeFileSync(enhancedErrorsFile, enhancedErrors);
    console.log(`   ✅ Enhanced error types: ${enhancedErrorsFile}`);
  }

  async createLoggingStandards() {
    console.log('   📋 Creating logging standards and utilities...');

    const loggingStandards = `// src/utils/logging-standards.js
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

    this.logger.debug(\`Starting \${operation}\`, {
      operationId,
      operation,
      ...context
    });

    return operationId;
  }

  endOperation(operationId, success = true, additionalContext = {}) {
    const timer = this.timers.get(operationId);
    if (!timer) {
      this.logger.warn(\`No timer found for operation \${operationId}\`);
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
      this.logger.info(\`Completed \${timer.operation}\`, logData);
    } else {
      this.logger.warn(\`Failed \${timer.operation}\`, logData);
    }

    return duration;
  }

  failOperation(operationId, error, additionalContext = {}) {
    const timer = this.timers.get(operationId);
    if (timer) {
      const duration = Date.now() - timer.startTime;
      this.timers.delete(operationId);

      this.logger.error(\`Failed \${timer.operation}\`, {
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
    logger.info(\`API \${method} \${path}\`, {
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
    logger[logLevel](\`API \${method} \${path} - \${statusCode}\`, {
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
    logger.debug(\`Calling \${targetService}.\${operation}\`, {
      type: 'service_call',
      targetService,
      operation,
      requestId,
      ...context
    });
  },

  serviceResponse(logger, targetService, operation, success, duration, { requestId, context = {} }) {
    const logLevel = success ? 'debug' : 'warn';
    logger[logLevel](\`\${targetService}.\${operation} - \${success ? 'success' : 'failed'}\`, {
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
    logger.info(\`Business event: \${eventType}\`, {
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
    logger.warn(\`Security event: \${eventType}\`, {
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
    logger.info(\`Performance metric: \${metric} = \${value}\`, {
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
      const operationId = \`\${this.serviceName}_\${operation}_\${Date.now()}\`;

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
`;

    const loggingStandardsFile = path.join(__dirname, '..', 'src', 'utils', 'logging-standards.js');
    fs.writeFileSync(loggingStandardsFile, loggingStandards);
    console.log(`   ✅ Logging standards: ${loggingStandardsFile}`);
  }

  async generateReport() {
    console.log('   📊 Generating error handling report...');

    let report = `# Error Handling Standardization Report

Generated: ${new Date().toISOString()}

## Summary Statistics

- **Files Scanned:** ${this.stats.filesScanned}
- **Console Logs Found:** ${this.stats.consoleLogsFound}
- **Missing Logger Imports:** ${this.stats.missingLoggerImports}
- **Improper Error Handling:** ${this.stats.improperErrorHandling}
- **Total Violations:** ${this.violations.length}

## Violations by Severity

`;

    // Group violations by severity
    const violationsBySeverity = {};
    this.violations.forEach(violation => {
      if (!violationsBySeverity[violation.severity]) {
        violationsBySeverity[violation.severity] = [];
      }
      violationsBySeverity[violation.severity].push(violation);
    });

    Object.entries(violationsBySeverity).forEach(([severity, violations]) => {
      report += `### ${severity.toUpperCase()} (${violations.length} violations)\n\n`;

      violations.forEach(violation => {
        report += `- **${violation.file}**: ${violation.type}`;
        if (violation.count) {
          report += ` (${violation.count} occurrences)`;
        }
        report += `\n  - *Suggestion*: ${violation.suggestion}\n\n`;
      });
    });

    report += `## Recommended Actions

### Immediate (Critical)
1. Replace all \`console.*\` calls with structured logging
2. Import and use \`Logger\` class in all services
3. Fix empty catch blocks with proper error handling

### Short-term
1. Replace generic \`Error\` with specific \`AppError\` types
2. Add error context and structured details
3. Implement performance logging for key operations

### Long-term
1. Add comprehensive error monitoring and alerting
2. Implement error rate tracking and analysis
3. Create error handling documentation and training

## Migration Strategy

1. **Phase 1**: Fix console logging (use automated script)
2. **Phase 2**: Standardize error types across services
3. **Phase 3**: Add performance and business event logging
4. **Phase 4**: Implement monitoring and alerting

## Files Generated

1. **enhanced-errors.js** - Extended error types with context
2. **logging-standards.js** - Standardized logging patterns and utilities
3. **error-standardization-report.md** - This comprehensive report
`;

    const reportFile = path.join(__dirname, '..', 'docs', 'error-standardization-report.md');

    // Ensure docs directory exists
    const docsDir = path.dirname(reportFile);
    if (!fs.existsSync(docsDir)) {
      fs.mkdirSync(docsDir, { recursive: true });
    }

    fs.writeFileSync(reportFile, report);
    console.log(`   ✅ Report generated: ${reportFile}`);
  }

  reportResults() {
    console.log('');

    if (this.violations.length === 0) {
      console.log('✅ No error handling violations found!');
      return;
    }

    console.log(`📊 Error Handling Analysis Results:`);
    console.log(`   Files Scanned: ${this.stats.filesScanned}`);
    console.log(`   Console Logs: ${this.stats.consoleLogsFound}`);
    console.log(`   Missing Loggers: ${this.stats.missingLoggerImports}`);
    console.log(`   Total Violations: ${this.violations.length}`);
    console.log('');
    console.log('📁 Files Created:');
    console.log('   - src/utils/enhanced-errors.js');
    console.log('   - src/utils/logging-standards.js');
    console.log('   - docs/error-standardization-report.md');
    console.log('');
    console.log('🔧 Next Steps:');
    console.log('   1. Review the generated report');
    console.log('   2. Update services to use enhanced error types');
    console.log('   3. Replace console.* calls with structured logging');
    console.log('   4. Add performance monitoring to critical operations');
  }
}

// CLI interface
if (process.argv[1] === __filename) {
  const standardizer = new ErrorStandardizer();
  standardizer.standardize()
    .then(() => {
      console.log('🎉 Error handling standardization completed!');
    })
    .catch(error => {
      console.error('💥 Standardization failed:', error.message);
      process.exit(1);
    });
}

export default ErrorStandardizer;