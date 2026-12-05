// src/services/ValidationService.js - COMPLETE with MCP Integration
import { Logger } from '../utils/logger.js';
import { ValidationError, AppError } from '../utils/errors.js';

export class ValidationService {
  constructor(orchestrator, eventSystem) {
    this.orchestrator = orchestrator;
    this.eventSystem = eventSystem;
    this.logger = new Logger('ValidationService');
    
    // Validation rules cache
    this.validationRules = new Map();
    this.validationHistory = new Map();

    // Cache requirements metadata for the orchestrator
    this.cacheMetadata = {
      strategy: 'redis-only', // Basic validation doesn't need org-specific business metadata
      needsBusinessMetadata: false,
      cacheLevel: 'global',
      ttl: 300, // 5 minutes - validation rules change infrequently but should be fresh
      description: 'Validation rules are generic and can be cached globally across orgs'
    };
    
    // Register MCP handlers immediately
    this.registerMCPHandlers();
  }

  /**
   * Register all MCP request handlers
   */
  registerMCPHandlers() {
    this.logger.info('Registering ValidationService MCP handlers');
    
    // Check if orchestrator has MCP handler registration capability
    if (this.orchestrator && typeof this.orchestrator.registerMCPHandler === 'function') {
      this.orchestrator.registerMCPHandler('validation/mcp-request', this.handleMCPValidateRequest.bind(this));
      this.orchestrator.registerMCPHandler('validation/workflow', this.handleMCPValidateWorkflow.bind(this));
      this.orchestrator.registerMCPHandler('validation/prompt', this.handleMCPValidatePrompt.bind(this));
      this.orchestrator.registerMCPHandler('validation/deployment', this.handleMCPValidateDeployment.bind(this));
      this.orchestrator.registerMCPHandler('validation/api-response', this.handleMCPValidateAPIResponse.bind(this));
      this.orchestrator.registerMCPHandler('validation/permissions', this.handleMCPValidatePermissions.bind(this));
      this.orchestrator.registerMCPHandler('validation/data-integrity', this.handleMCPValidateDataIntegrity.bind(this));
      this.orchestrator.registerMCPHandler('validation/streaming-data', this.handleMCPValidateStreamingData.bind(this));
      this.logger.info('ValidationService MCP handlers registered successfully');
    } else {
      this.logger.warn('Orchestrator does not support MCP handler registration - skipping MCP setup');
    }
  }

  async initialize() {
    this.logger.info('ValidationService initialized');
    return this;
  }

  /**
   * Handle MCP request to validate MCP request structure
   */
  async handleMCPValidateRequest(mcpRequest) {
    try {
      const { body, requestId } = mcpRequest;
      
      if (!body) {
        throw new AppError('Request body is required', 400, 'MISSING_BODY');
      }

      const { requestToValidate } = body;

      if (!requestToValidate) {
        throw new AppError('requestToValidate is required', 400, 'MISSING_REQUEST_TO_VALIDATE');
      }

      this.logger.debug('Validating MCP request structure');

      const validation = this.validateMCPRequest(requestToValidate);

      // Store validation result
      this.storeValidationResult('mcp-request', validation, requestId);

      this.eventSystem.emitEvent('validation:mcp_request_validated', {
        requestId,
        isValid: validation.isValid,
        errorCount: validation.errors.length,
        warningCount: validation.warnings.length
      });

      return {
        success: true,
        validation,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('MCP request validation failed:', error);
      throw error;
    }
  }

  /**
   * Handle MCP request to validate workflow definition
   */
  async handleMCPValidateWorkflow(mcpRequest) {
    try {
      const { orgId, userId, body, requestId } = mcpRequest;
      
      if (!body) {
        throw new AppError('Request body is required', 400, 'MISSING_BODY');
      }

      const { workflowDefinition } = body;

      if (!workflowDefinition) {
        throw new AppError('workflowDefinition is required', 400, 'MISSING_WORKFLOW_DEFINITION');
      }

      this.logger.info('Validating workflow definition', {
        orgId,
        userId,
        requestId,
        workflowId: workflowDefinition.id
      });

      const validation = this.validateWorkflowDefinition(workflowDefinition);

      this.storeValidationResult('workflow', validation, requestId, {
        orgId,
        userId,
        workflowId: workflowDefinition.id
      });

      this.eventSystem.emitEvent('validation:workflow_validated', {
        orgId,
        userId,
        requestId,
        workflowId: workflowDefinition.id,
        isValid: validation.isValid,
        errorCount: validation.errors.length
      });

      return {
        success: true,
        validation,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Workflow validation failed:', error);
      throw error;
    }
  }

  /**
   * Handle MCP request to validate prompt structure
   */
  async handleMCPValidatePrompt(mcpRequest) {
    try {
      const { body, requestId } = mcpRequest;
      
      if (!body) {
        throw new AppError('Request body is required', 400, 'MISSING_BODY');
      }

      const { prompt } = body;

      if (!prompt) {
        throw new AppError('prompt is required', 400, 'MISSING_PROMPT');
      }

      this.logger.debug('Validating prompt structure');

      const validation = this.validatePromptStructure(prompt);

      this.storeValidationResult('prompt', validation, requestId);

      return {
        success: true,
        validation,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Prompt validation failed:', error);
      throw error;
    }
  }

  /**
   * Handle MCP request to validate deployment package
   */
  async handleMCPValidateDeployment(mcpRequest) {
    try {
      const { orgId, userId, body, requestId } = mcpRequest;
      
      if (!body) {
        throw new AppError('Request body is required', 400, 'MISSING_BODY');
      }

      const { deploymentPackage } = body;

      if (!deploymentPackage) {
        throw new AppError('deploymentPackage is required', 400, 'MISSING_DEPLOYMENT_PACKAGE');
      }

      this.logger.info('Validating deployment package', {
        orgId,
        userId,
        requestId
      });

      const validation = await this.validateForDeployment(orgId, userId, deploymentPackage);

      this.storeValidationResult('deployment', validation, requestId, {
        orgId,
        userId
      });

      this.eventSystem.emitEvent('validation:deployment_validated', {
        orgId,
        userId,
        requestId,
        deployReady: validation.deployReady,
        validationsPassed: validation.validationsPassed,
        validationsFailed: validation.validationsFailed
      });

      return {
        success: true,
        validation,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Deployment validation failed:', error);
      throw error;
    }
  }

  /**
   * Handle MCP request to validate API response
   */
  async handleMCPValidateAPIResponse(mcpRequest) {
    try {
      const { body, requestId } = mcpRequest;
      
      if (!body) {
        throw new AppError('Request body is required', 400, 'MISSING_BODY');
      }

      const { response, expectedStructure } = body;

      if (!response) {
        throw new AppError('response is required', 400, 'MISSING_RESPONSE');
      }

      this.logger.debug('Validating API response structure');

      const validation = this.validateAPIResponse(response, expectedStructure);

      this.storeValidationResult('api-response', validation, requestId);

      return {
        success: true,
        validation,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('API response validation failed:', error);
      throw error;
    }
  }

  /**
   * Handle MCP request to validate permissions
   */
  async handleMCPValidatePermissions(mcpRequest) {
    try {
      const { orgId, userId, body, requestId } = mcpRequest;
      
      if (!body) {
        throw new AppError('Request body is required', 400, 'MISSING_BODY');
      }

      const { operation, user } = body;

      if (!operation) {
        throw new AppError('operation is required', 400, 'MISSING_OPERATION');
      }

      this.logger.debug('Validating permissions', {
        orgId,
        userId,
        operation
      });

      const validation = this.validateOrgPermissions(orgId, operation, user || { userId });

      this.storeValidationResult('permissions', validation, requestId, {
        orgId,
        userId,
        operation
      });

      return {
        success: true,
        validation,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Permissions validation failed:', error);
      throw error;
    }
  }

  /**
   * Handle MCP request to validate data integrity
   */
  async handleMCPValidateDataIntegrity(mcpRequest) {
    try {
      const { body, requestId } = mcpRequest;
      
      if (!body) {
        throw new AppError('Request body is required', 400, 'MISSING_BODY');
      }

      const { data, relationships } = body;

      if (!data) {
        throw new AppError('data is required', 400, 'MISSING_DATA');
      }

      this.logger.debug('Validating data integrity');

      const validation = this.validateDataIntegrity(data, relationships);

      this.storeValidationResult('data-integrity', validation, requestId);

      return {
        success: true,
        validation,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Data integrity validation failed:', error);
      throw error;
    }
  }

  /**
   * Handle MCP request to validate streaming data
   */
  async handleMCPValidateStreamingData(mcpRequest) {
    try {
      const { body, requestId } = mcpRequest;
      
      if (!body) {
        throw new AppError('Request body is required', 400, 'MISSING_BODY');
      }

      const { data, schema } = body;

      if (!data) {
        throw new AppError('data is required', 400, 'MISSING_DATA');
      }

      this.logger.debug('Validating streaming data');

      const validation = this.validateStreamingData(data, schema);

      this.storeValidationResult('streaming-data', validation, requestId);

      return {
        success: true,
        validation,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Streaming data validation failed:', error);
      throw error;
    }
  }

  /**
   * Validates MCP request structure and parameters
   */
  validateMCPRequest(request) {
    const errors = [];
    const warnings = [];

    if (!request || typeof request !== 'object') {
      errors.push('Request must be a valid object');
      return { isValid: false, errors, warnings };
    }

    // Check required MCP fields
    if (!request.method) {
      errors.push('Request method is required');
    } else if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
      errors.push(`Invalid request method: ${request.method}`);
    }

    if (!request.path) {
      errors.push('Request path is required');
    } else if (!request.path.startsWith('/')) {
      warnings.push('Request path should start with "/"');
    }

    if (!request.orgId) {
      errors.push('Organization ID is required');
    }

    // Validate query parameters
    if (request.query && typeof request.query !== 'object') {
      errors.push('Query parameters must be an object');
    }

    // Validate request body for POST/PUT/PATCH
    if (['POST', 'PUT', 'PATCH'].includes(request.method)) {
      if (!request.body) {
        warnings.push(`${request.method} request without body`);
      }
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Validates workflow definition structure
   */
  validateWorkflowDefinition(workflowDef) {
    const errors = [];
    const warnings = [];

    if (!workflowDef || typeof workflowDef !== 'object') {
      errors.push('Workflow definition must be a valid object');
      return { isValid: false, errors, warnings };
    }

    // Required fields
    if (!workflowDef.id) {
      errors.push('Workflow ID is required');
    }

    if (!workflowDef.name) {
      errors.push('Workflow name is required');
    }

    if (!workflowDef.steps || !Array.isArray(workflowDef.steps)) {
      errors.push('Workflow steps must be an array');
    } else if (workflowDef.steps.length === 0) {
      warnings.push('Workflow has no steps defined');
    } else {
      // Validate each step
      workflowDef.steps.forEach((step, index) => {
        const stepErrors = this.validateWorkflowStep(step, index);
        errors.push(...stepErrors.errors);
        warnings.push(...stepErrors.warnings);
      });
    }

    // Validate triggers
    if (workflowDef.triggers && !Array.isArray(workflowDef.triggers)) {
      errors.push('Workflow triggers must be an array');
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Validates individual workflow step
   */
  validateWorkflowStep(step, stepIndex) {
    const errors = [];
    const warnings = [];

    if (!step || typeof step !== 'object') {
      errors.push(`Step ${stepIndex}: Must be a valid object`);
      return { errors, warnings };
    }

    if (!step.id) {
      errors.push(`Step ${stepIndex}: ID is required`);
    }

    if (!step.type) {
      errors.push(`Step ${stepIndex}: Type is required`);
    } else {
      const validTypes = [
        'salesforce_query', 'salesforce_create', 'salesforce_update',
        'ai_analysis', 'web_search', 'http_request', 'transformation',
        'conditional', 'loop', 'parallel', 'script'
      ];
      
      if (!validTypes.includes(step.type)) {
        errors.push(`Step ${stepIndex}: Invalid type "${step.type}"`);
      }
    }

    if (!step.config || typeof step.config !== 'object') {
      errors.push(`Step ${stepIndex}: Config is required and must be an object`);
    } else {
      // Type-specific validation
      const configErrors = this.validateStepConfig(step.type, step.config, stepIndex);
      errors.push(...configErrors.errors);
      warnings.push(...configErrors.warnings);
    }

    return { errors, warnings };
  }

  /**
   * Validates step configuration based on step type
   */
  validateStepConfig(stepType, config, stepIndex) {
    const errors = [];
    const warnings = [];

    switch (stepType) {
      case 'salesforce_query':
        if (!config.soql) {
          errors.push(`Step ${stepIndex}: SOQL query is required`);
        }
        break;

      case 'salesforce_create':
        if (!config.objectType) {
          errors.push(`Step ${stepIndex}: Object type is required`);
        }
        if (!config.fieldMappings || typeof config.fieldMappings !== 'object') {
          errors.push(`Step ${stepIndex}: Field mappings are required`);
        }
        break;

      case 'ai_analysis':
        if (!config.analysisType) {
          errors.push(`Step ${stepIndex}: Analysis type is required`);
        }
        if (!config.content) {
          errors.push(`Step ${stepIndex}: Content to analyze is required`);
        }
        break;

      case 'web_search':
        if (!config.query) {
          errors.push(`Step ${stepIndex}: Search query is required`);
        }
        break;

      case 'http_request':
        if (!config.url) {
          errors.push(`Step ${stepIndex}: URL is required`);
        }
        if (!config.method) {
          errors.push(`Step ${stepIndex}: HTTP method is required`);
        }
        break;

      case 'conditional':
        if (!config.condition) {
          errors.push(`Step ${stepIndex}: Condition is required`);
        }
        break;

      case 'loop':
        if (!config.loopType) {
          errors.push(`Step ${stepIndex}: Loop type is required`);
        }
        if (config.loopType === 'for' && !config.items) {
          errors.push(`Step ${stepIndex}: Items array is required for 'for' loop`);
        }
        if (config.loopType === 'while' && !config.condition) {
          errors.push(`Step ${stepIndex}: Condition is required for 'while' loop`);
        }
        break;
    }

    return { errors, warnings };
  }

  /**
   * Validates AI prompt structure and completeness
   */
  validatePromptStructure(prompt) {
    const errors = [];
    const warnings = [];

    if (!prompt || typeof prompt !== 'string') {
      errors.push('Prompt must be a non-empty string');
      return { isValid: false, errors, warnings };
    }

    // Check for placeholder patterns
    const placeholderMatches = prompt.match(/\{\{([^}]+)\}\}/g);
    if (placeholderMatches) {
      const placeholders = placeholderMatches.map(match => match.replace(/[{}]/g, ''));
      
      // Check for common required placeholders
      const requiredPlaceholders = ['orgId', 'userId'];
      const missingRequired = requiredPlaceholders.filter(req => 
        !placeholders.some(p => p.includes(req))
      );
      
      if (missingRequired.length > 0) {
        warnings.push(`Missing recommended placeholders: ${missingRequired.join(', ')}`);
      }
    }

    // Check prompt length
    if (prompt.length < 50) {
      warnings.push('Prompt seems quite short, consider adding more context');
    } else if (prompt.length > 15000) {
      warnings.push('Prompt is very long, consider breaking into smaller parts');
    }

    // Check for task clarity
    const taskIndicators = ['TASK:', 'INSTRUCTIONS:', 'GENERATE:', 'CREATE:', 'ANALYZE:'];
    const hasTaskIndicator = taskIndicators.some(indicator => 
      prompt.toUpperCase().includes(indicator)
    );
    
    if (!hasTaskIndicator) {
      warnings.push('Consider adding clear task indicators (TASK:, INSTRUCTIONS:, etc.)');
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
      placeholders: placeholderMatches || [],
      length: prompt.length
    };
  }

  /**
   * Validates API response structure
   */
  validateAPIResponse(response, expectedStructure = null) {
    const errors = [];
    const warnings = [];

    if (!response) {
      errors.push('Response is null or undefined');
      return { isValid: false, errors, warnings };
    }

    // Check basic response structure
    if (typeof response !== 'object') {
      errors.push('Response must be an object');
      return { isValid: false, errors, warnings };
    }

    // Check for success indicator
    if (response.success === undefined) {
      warnings.push('Response missing success indicator');
    }

    // Check for timestamp
    if (!response.timestamp) {
      warnings.push('Response missing timestamp');
    }

    // Validate against expected structure if provided
    if (expectedStructure) {
      const structureErrors = this.validateObjectStructure(response, expectedStructure);
      errors.push(...structureErrors.errors);
      warnings.push(...structureErrors.warnings);
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Validates object against expected structure
   */
  validateObjectStructure(obj, expectedStructure) {
    const errors = [];
    const warnings = [];

    for (const [key, expectedType] of Object.entries(expectedStructure)) {
      if (!(key in obj)) {
        if (expectedType.required !== false) {
          errors.push(`Missing required field: ${key}`);
        }
        continue;
      }

      const value = obj[key];
      const type = expectedType.type || expectedType;

      if (type === 'string' && typeof value !== 'string') {
        errors.push(`Field ${key} must be a string`);
      } else if (type === 'number' && typeof value !== 'number') {
        errors.push(`Field ${key} must be a number`);
      } else if (type === 'boolean' && typeof value !== 'boolean') {
        errors.push(`Field ${key} must be a boolean`);
      } else if (type === 'array' && !Array.isArray(value)) {
        errors.push(`Field ${key} must be an array`);
      } else if (type === 'object' && (typeof value !== 'object' || value === null)) {
        errors.push(`Field ${key} must be an object`);
      }
    }

    return { errors, warnings };
  }

  /**
   * Validates organization permissions and limits
   */
  validateOrgPermissions(orgId, operation, user) {
    const errors = [];
    const warnings = [];

    if (!orgId) {
      errors.push('Organization ID is required');
      return { isValid: false, errors, warnings };
    }

    if (!operation) {
      errors.push('Operation type is required');
      return { isValid: false, errors, warnings };
    }

    if (!user || !user.userId) {
      errors.push('Valid user context is required');
      return { isValid: false, errors, warnings };
    }

    // Check operation-specific permissions
    const restrictedOperations = [
      'metadata:write',
      'org:admin',
      'user:admin',
      'workflow:admin'
    ];

    if (restrictedOperations.includes(operation)) {
      warnings.push(`Operation ${operation} requires elevated permissions`);
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Validates data integrity and relationships
   */
  validateDataIntegrity(data, relationships = {}) {
    const errors = [];
    const warnings = [];

    if (!data || typeof data !== 'object') {
      errors.push('Data must be a valid object');
      return { isValid: false, errors, warnings };
    }

    // Check for required relationships
    for (const [field, relationshipInfo] of Object.entries(relationships)) {
      if (field in data) {
        const value = data[field];
        
        if (relationshipInfo.required && !value) {
          errors.push(`Required relationship field ${field} is missing`);
        }
        
        if (relationshipInfo.type === 'reference' && value) {
          if (typeof value !== 'string' || !value.match(/^[a-zA-Z0-9]{15,18}$/)) {
            errors.push(`Field ${field} must be a valid Salesforce ID`);
          }
        }
        
        if (relationshipInfo.type === 'lookup' && Array.isArray(value)) {
          value.forEach((item, index) => {
            if (typeof item !== 'string' || !item.match(/^[a-zA-Z0-9]{15,18}$/)) {
              errors.push(`Lookup array ${field}[${index}] must be a valid Salesforce ID`);
            }
          });
        }
      }
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Comprehensive validation for deployment readiness
   */
  async validateForDeployment(orgId, userId, deploymentPackage) {
    const result = {
      deployReady: false,
      validationsPassed: 0,
      validationsFailed: 0,
      errors: [],
      warnings: [],
      details: {}
    };

    try {
      // Validate package structure
      const structureValidation = this.validateObjectStructure(deploymentPackage, {
        workflows: { type: 'array', required: false },
        configurations: { type: 'object', required: false },
        metadata: { type: 'object', required: false }
      });

      result.details.structure = structureValidation;
      if (structureValidation.errors.length > 0) {
        result.validationsFailed++;
        result.errors.push(...structureValidation.errors);
      } else {
        result.validationsPassed++;
      }

      // Validate permissions
      const permissionValidation = this.validateOrgPermissions(orgId, 'deployment', { userId });
      result.details.permissions = permissionValidation;
      if (permissionValidation.errors.length > 0) {
        result.validationsFailed++;
        result.errors.push(...permissionValidation.errors);
      } else {
        result.validationsPassed++;
      }

      // Validate workflows if present
      if (deploymentPackage.workflows) {
        for (const workflow of deploymentPackage.workflows) {
          const workflowValidation = this.validateWorkflowDefinition(workflow);
          if (workflowValidation.errors.length > 0) {
            result.validationsFailed++;
            result.errors.push(`Workflow ${workflow.id}: ${workflowValidation.errors.join(', ')}`);
          } else {
            result.validationsPassed++;
          }
        }
      }

      result.deployReady = result.validationsFailed === 0;

    } catch (error) {
      result.errors.push(`Validation failed: ${error.message}`);
      result.validationsFailed++;
    }

    return result;
  }

  /**
   * Real-time validation for streaming operations
   */
  validateStreamingData(data, schema) {
    const errors = [];
    const warnings = [];

    if (!data) {
      return { isValid: false, errors: ['No data provided'], warnings };
    }

    // Validate against schema if provided
    if (schema) {
      const schemaValidation = this.validateObjectStructure(data, schema);
      errors.push(...schemaValidation.errors);
      warnings.push(...schemaValidation.warnings);
    }

    // Check for data freshness
    if (data.timestamp) {
      const age = Date.now() - new Date(data.timestamp).getTime();
      if (age > 60000) { // 1 minute
        warnings.push('Data is more than 1 minute old');
      }
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Store validation result for analysis
   */
  storeValidationResult(validationType, validation, requestId, metadata = {}) {
    const result = {
      validationType,
      validation,
      requestId,
      metadata,
      timestamp: new Date().toISOString()
    };
    
    this.validationHistory.set(requestId, result);
    
    // Emit validation event
    this.eventSystem.emitEvent('validation:result_stored', {
      validationType,
      requestId,
      isValid: validation.isValid,
      ...metadata
    });
  }

  /**
   * Get validation statistics
   */
  getValidationStatistics() {
    const results = Array.from(this.validationHistory.values());
    
    const stats = {
      totalValidations: results.length,
      validationsByType: {},
      successRate: 0,
      recentValidations: results.slice(-10)
    };
    
    results.forEach(result => {
      const type = result.validationType;
      if (!stats.validationsByType[type]) {
        stats.validationsByType[type] = { total: 0, passed: 0, failed: 0 };
      }
      
      stats.validationsByType[type].total++;
      if (result.validation.isValid) {
        stats.validationsByType[type].passed++;
      } else {
        stats.validationsByType[type].failed++;
      }
    });
    
    const totalPassed = Object.values(stats.validationsByType)
      .reduce((sum, type) => sum + type.passed, 0);
    
    stats.successRate = results.length > 0 ? (totalPassed / results.length) * 100 : 0;
    
    return stats;
  }
}