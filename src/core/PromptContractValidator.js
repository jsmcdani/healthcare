// src/core/PromptContractValidator.js
// Type-safe validation for your existing sophisticated prompt templates
// Adds DSPy-style contracts without changing your superior template system

import { Logger } from '../utils/logger.js';
import { ValidationError } from '../utils/errors.js';

export class PromptContractValidator {
  constructor() {
    this.logger = new Logger('PromptContractValidator');
    this.contracts = new Map();
    this.validationHistory = new Map();
    this.setupBuiltinContracts();
  }

  /**
   * Setup contracts for your existing prompt templates
   * These match your sophisticated template system in src/prompts/
   */
  setupBuiltinContracts() {
    // Your main workflow transformation template
    this.registerContract('task_generate-flow-xml', {
      description: 'Transform Salesforce Workflow Rule to Flow XML with comprehensive validation',
      inputs: {
        workflowData: {
          type: 'object',
          required: true,
          description: 'Complete workflow rule metadata with triggers, criteria, and actions',
          validation: this.validateWorkflowData.bind(this)
        },
        orgCapabilities: {
          type: 'object',
          required: true,
          description: 'Salesforce org capabilities and limitations',
          validation: this.validateOrgCapabilities.bind(this)
        },
        transformationOptions: {
          type: 'object',
          required: false,
          description: 'Optimization preferences and requirements',
          validation: this.validateTransformationOptions.bind(this)
        }
      },
      outputs: {
        flowXML: {
          type: 'string',
          required: true,
          description: 'Complete Flow XML with all elements properly structured',
          validation: this.validateFlowXML.bind(this)
        },
        optimizationReport: {
          type: 'object',
          required: true,
          description: 'Transformation decisions and recommendations',
          validation: this.validateOptimizationReport.bind(this)
        },
        validationChecklist: {
          type: 'object',
          required: true,
          description: 'Validation status for all Flow elements',
          validation: this.validateValidationChecklist.bind(this)
        }
      },
      businessLogic: [
        'Must handle time-dependent actions with architectural guidance',
        'Must provide cross-object field mapping for filters vs record updates',
        'Must include proper trigger type mapping and operator validation',
        'Must generate valid Flow XML that passes Salesforce validation'
      ]
    });

    // IR Plan generation contract
    this.registerContract('generate_ir_plan', {
      description: 'Generate intermediate representation plan for workflow transformation',
      inputs: {
        workflowMetadata: {
          type: 'object',
          required: true,
          description: 'Workflow rule metadata',
          validation: this.validateWorkflowData.bind(this)
        },
        orgCapabilities: {
          type: 'object',
          required: true,
          description: 'Organization capabilities',
          validation: this.validateOrgCapabilities.bind(this)
        }
      },
      outputs: {
        irPlan: {
          type: 'object',
          required: true,
          description: 'Intermediate representation plan',
          validation: this.validateIRPlan.bind(this)
        },
        confidence: {
          type: 'number',
          required: true,
          description: 'Confidence score for the plan',
          validation: this.validateConfidence.bind(this)
        }
      }
    });

    // Plan validation contract
    this.registerContract('validate_ir_plan', {
      description: 'Validate and correct IR plan using reasoning and action cycles',
      inputs: {
        irPlan: {
          type: 'object',
          required: true,
          description: 'IR plan to validate',
          validation: this.validateIRPlan.bind(this)
        },
        validationRules: {
          type: 'array',
          required: true,
          description: 'Validation rules to apply',
          validation: this.validateValidationRules.bind(this)
        }
      },
      outputs: {
        validatedPlan: {
          type: 'object',
          required: true,
          description: 'Validated and corrected IR plan',
          validation: this.validateIRPlan.bind(this)
        },
        corrections: {
          type: 'array',
          required: true,
          description: 'List of corrections applied',
          validation: this.validateCorrections.bind(this)
        }
      }
    });

    // Context analysis contract
    this.registerContract('ai/analyze_context_relevance', {
      description: 'Analyze which business context is relevant for AI operations',
      inputs: {
        request: {
          type: 'object',
          required: true,
          description: 'The request being analyzed',
          validation: this.validateRequest.bind(this)
        },
        availableContext: {
          type: 'object',
          required: true,
          description: 'All available business context',
          validation: this.validateAvailableContext.bind(this)
        },
        historicalPatterns: {
          type: 'object',
          required: false,
          description: 'Historical context patterns',
          validation: this.validateHistoricalPatterns.bind(this)
        }
      },
      outputs: {
        relevant_contexts: {
          type: 'array',
          required: true,
          description: 'List of relevant context types',
          validation: this.validateContextList.bind(this)
        },
        irrelevant_contexts: {
          type: 'array',
          required: true,
          description: 'List of irrelevant context types',
          validation: this.validateContextList.bind(this)
        },
        confidence: {
          type: 'number',
          required: true,
          description: 'Confidence in the analysis',
          validation: this.validateConfidence.bind(this)
        }
      }
    });

    // Cache prediction contract
    this.registerContract('ai/predict_cache_value', {
      description: 'Predict cache value and optimal TTL for org-specific data',
      inputs: {
        orgId: {
          type: 'string',
          required: true,
          description: 'Organization identifier',
          validation: this.validateOrgId.bind(this)
        },
        key: {
          type: 'string',
          required: true,
          description: 'Cache key',
          validation: this.validateCacheKey.bind(this)
        },
        context: {
          type: 'object',
          required: true,
          description: 'Request context',
          validation: this.validateContext.bind(this)
        }
      },
      outputs: {
        should_cache: {
          type: 'boolean',
          required: true,
          description: 'Whether to cache this data',
          validation: this.validateBoolean.bind(this)
        },
        confidence: {
          type: 'number',
          required: true,
          description: 'Prediction confidence',
          validation: this.validateConfidence.bind(this)
        },
        reasoning: {
          type: 'string',
          required: true,
          description: 'Reasoning for the decision',
          validation: this.validateReasoning.bind(this)
        }
      }
    });
  }

  /**
   * Register a contract for a prompt template
   */
  registerContract(templateName, contract) {
    this.contracts.set(templateName, {
      ...contract,
      registeredAt: new Date().toISOString(),
      validationCount: 0,
      successCount: 0
    });
  }

  /**
   * Validate prompt template inputs before execution
   * This ensures your sophisticated templates get valid data
   */
  validateInputs(templateName, inputs) {
    const contract = this.contracts.get(templateName);
    if (!contract) {
      this.logger.warn(`No contract found for template: ${templateName}`);
      return { valid: true, warnings: [`No contract defined for ${templateName}`] };
    }

    const errors = [];
    const warnings = [];
    
    // Validate required inputs
    for (const [inputName, inputSpec] of Object.entries(contract.inputs)) {
      if (inputSpec.required && !(inputName in inputs)) {
        errors.push(`Missing required input: ${inputName}`);
        continue;
      }

      if (inputName in inputs) {
        const inputValue = inputs[inputName];
        
        // Type validation
        if (!this.validateType(inputValue, inputSpec.type)) {
          errors.push(`Input ${inputName} must be of type ${inputSpec.type}, got ${typeof inputValue}`);
          continue;
        }

        // Custom validation if provided
        if (inputSpec.validation) {
          try {
            const customResult = inputSpec.validation(inputValue);
            if (!customResult.valid) {
              errors.push(...customResult.errors);
              warnings.push(...(customResult.warnings || []));
            }
          } catch (error) {
            warnings.push(`Custom validation failed for ${inputName}: ${error.message}`);
          }
        }
      }
    }

    // Check for unexpected inputs
    for (const inputName of Object.keys(inputs)) {
      if (!(inputName in contract.inputs)) {
        warnings.push(`Unexpected input: ${inputName}`);
      }
    }

    const result = {
      valid: errors.length === 0,
      errors,
      warnings,
      templateName,
      timestamp: new Date().toISOString()
    };

    this.recordValidation(templateName, 'input', result);
    return result;
  }

  /**
   * Validate prompt template outputs after execution
   * This ensures your templates produce the expected results
   */
  validateOutputs(templateName, outputs) {
    const contract = this.contracts.get(templateName);
    if (!contract) {
      return { valid: true, warnings: [`No contract defined for ${templateName}`] };
    }

    const errors = [];
    const warnings = [];
    
    // Validate required outputs
    for (const [outputName, outputSpec] of Object.entries(contract.outputs)) {
      if (outputSpec.required && !(outputName in outputs)) {
        errors.push(`Missing required output: ${outputName}`);
        continue;
      }

      if (outputName in outputs) {
        const outputValue = outputs[outputName];
        
        // Type validation
        if (!this.validateType(outputValue, outputSpec.type)) {
          errors.push(`Output ${outputName} must be of type ${outputSpec.type}, got ${typeof outputValue}`);
          continue;
        }

        // Custom validation if provided
        if (outputSpec.validation) {
          try {
            const customResult = outputSpec.validation(outputValue);
            if (!customResult.valid) {
              errors.push(...customResult.errors);
              warnings.push(...(customResult.warnings || []));
            }
          } catch (error) {
            warnings.push(`Custom validation failed for ${outputName}: ${error.message}`);
          }
        }
      }
    }

    const result = {
      valid: errors.length === 0,
      errors,
      warnings,
      templateName,
      timestamp: new Date().toISOString()
    };

    this.recordValidation(templateName, 'output', result);
    return result;
  }

  /**
   * Complete validation of a prompt template call (inputs + outputs)
   */
  validatePromptCall(templateName, inputs, outputs = null) {
    const inputValidation = this.validateInputs(templateName, inputs);
    
    if (!outputs) {
      return inputValidation;
    }

    const outputValidation = this.validateOutputs(templateName, outputs);
    
    return {
      valid: inputValidation.valid && outputValidation.valid,
      errors: [...inputValidation.errors, ...outputValidation.errors],
      warnings: [...inputValidation.warnings, ...outputValidation.warnings],
      inputValidation,
      outputValidation,
      templateName,
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Type validation helper
   */
  validateType(value, expectedType) {
    switch (expectedType) {
      case 'string':
        return typeof value === 'string';
      case 'number':
        return typeof value === 'number' && !isNaN(value);
      case 'boolean':
        return typeof value === 'boolean';
      case 'object':
        return value !== null && typeof value === 'object' && !Array.isArray(value);
      case 'array':
        return Array.isArray(value);
      case 'any':
        return true;
      default:
        return false;
    }
  }

  /**
   * Business logic validation methods for your specific domain
   */
  validateWorkflowData(workflowData) {
    const errors = [];
    const warnings = [];

    if (!workflowData.Metadata) {
      errors.push('Workflow data must contain Metadata object');
    }

    if (!workflowData.Name) {
      errors.push('Workflow data must contain Name');
    }

    if (!workflowData.TableEnumOrId) {
      warnings.push('Missing TableEnumOrId - may affect object mapping');
    }

    // Validate workflow triggers
    if (workflowData.Metadata?.workflowTimeTriggers) {
      if (!Array.isArray(workflowData.Metadata.workflowTimeTriggers)) {
        errors.push('workflowTimeTriggers must be an array');
      }
    }

    // Validate workflow actions
    if (workflowData.Metadata?.workflowActionReferences) {
      if (!Array.isArray(workflowData.Metadata.workflowActionReferences)) {
        errors.push('workflowActionReferences must be an array');
      }
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  validateOrgCapabilities(orgCapabilities) {
    const errors = [];
    const warnings = [];

    if (!orgCapabilities.apiVersion) {
      warnings.push('Missing API version in org capabilities');
    }

    if (!orgCapabilities.features) {
      warnings.push('Missing features list in org capabilities');
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  validateTransformationOptions(options) {
    const errors = [];
    const warnings = [];

    if (options.objectName && typeof options.objectName !== 'string') {
      errors.push('objectName must be a string');
    }

    if (options.model && typeof options.model !== 'string') {
      errors.push('model must be a string');
    }

    if (options.useEnhanced && typeof options.useEnhanced !== 'boolean') {
      warnings.push('useEnhanced should be a boolean');
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  validateFlowXML(flowXML) {
    const errors = [];
    const warnings = [];

    if (typeof flowXML !== 'string') {
      errors.push('Flow XML must be a string');
      return { valid: false, errors, warnings };
    }

    // Basic XML structure validation
    if (!flowXML.includes('<Flow xmlns="http://soap.sforce.com/2006/04/metadata">')) {
      errors.push('Flow XML must contain proper Flow namespace declaration');
    }

    if (!flowXML.includes('</Flow>')) {
      errors.push('Flow XML must have closing Flow tag');
    }

    // Check for required Flow elements
    if (!flowXML.includes('<start>')) {
      warnings.push('Flow XML should contain a start element');
    }

    if (!flowXML.includes('<processType>')) {
      warnings.push('Flow XML should specify processType');
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  validateOptimizationReport(report) {
    const errors = [];
    const warnings = [];

    if (typeof report !== 'object' || report === null) {
      errors.push('Optimization report must be an object');
      return { valid: false, errors, warnings };
    }

    if (!report.decisions) {
      warnings.push('Optimization report should include decisions made');
    }

    if (!report.recommendations) {
      warnings.push('Optimization report should include recommendations');
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  validateValidationChecklist(checklist) {
    const errors = [];
    const warnings = [];

    if (typeof checklist !== 'object' || checklist === null) {
      errors.push('Validation checklist must be an object');
      return { valid: false, errors, warnings };
    }

    const requiredChecks = ['trigger_validation', 'criteria_validation', 'actions_validation'];
    for (const check of requiredChecks) {
      if (!(check in checklist)) {
        warnings.push(`Missing validation check: ${check}`);
      }
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  // Additional validation methods for other contracts
  validateIRPlan(plan) {
    const errors = [];
    const warnings = [];

    if (!plan || typeof plan !== 'object') {
      errors.push('IR Plan must be an object');
      return { valid: false, errors, warnings };
    }

    if (!plan.trigger) {
      errors.push('IR Plan must contain trigger definition');
    }

    if (!plan.elements || !Array.isArray(plan.elements)) {
      errors.push('IR Plan must contain elements array');
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  validateConfidence(confidence) {
    const errors = [];
    
    if (typeof confidence !== 'number') {
      errors.push('Confidence must be a number');
    } else if (confidence < 0 || confidence > 1) {
      errors.push('Confidence must be between 0 and 1');
    }

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  validateValidationRules(rules) {
    const errors = [];
    
    if (!Array.isArray(rules)) {
      errors.push('Validation rules must be an array');
      return { valid: false, errors, warnings: [] };
    }

    return { valid: true, errors: [], warnings: [] };
  }

  validateCorrections(corrections) {
    const errors = [];
    
    if (!Array.isArray(corrections)) {
      errors.push('Corrections must be an array');
    }

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  validateRequest(request) {
    const errors = [];
    
    if (!request || typeof request !== 'object') {
      errors.push('Request must be an object');
    }

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  validateAvailableContext(context) {
    const errors = [];
    
    if (!context || typeof context !== 'object') {
      errors.push('Available context must be an object');
    }

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  validateHistoricalPatterns(patterns) {
    return { valid: true, errors: [], warnings: [] }; // Optional field
  }

  validateContextList(contextList) {
    const errors = [];
    
    if (!Array.isArray(contextList)) {
      errors.push('Context list must be an array');
    }

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  validateOrgId(orgId) {
    const errors = [];
    
    if (typeof orgId !== 'string' || orgId.length === 0) {
      errors.push('Organization ID must be a non-empty string');
    }

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  validateCacheKey(key) {
    const errors = [];
    
    if (typeof key !== 'string' || key.length === 0) {
      errors.push('Cache key must be a non-empty string');
    }

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  validateContext(context) {
    const errors = [];
    
    if (!context || typeof context !== 'object') {
      errors.push('Context must be an object');
    }

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  validateBoolean(value) {
    const errors = [];
    
    if (typeof value !== 'boolean') {
      errors.push('Value must be a boolean');
    }

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  validateReasoning(reasoning) {
    const errors = [];
    
    if (typeof reasoning !== 'string' || reasoning.length === 0) {
      errors.push('Reasoning must be a non-empty string');
    }

    return { valid: errors.length === 0, errors, warnings: [] };
  }

  /**
   * Record validation results for analytics
   */
  recordValidation(templateName, validationType, result) {
    const contract = this.contracts.get(templateName);
    if (contract) {
      contract.validationCount++;
      if (result.valid) {
        contract.successCount++;
      }
    }

    // Store in validation history
    const historyKey = `${templateName}:${validationType}`;
    const history = this.validationHistory.get(historyKey) || [];
    history.push({
      ...result,
      validationType,
      timestamp: Date.now()
    });

    // Keep rolling window
    if (history.length > 100) {
      this.validationHistory.set(historyKey, history.slice(-100));
    } else {
      this.validationHistory.set(historyKey, history);
    }
  }

  /**
   * Get validation statistics for monitoring
   */
  getValidationStatistics() {
    const stats = {
      totalContracts: this.contracts.size,
      totalValidations: 0,
      successfulValidations: 0,
      contractStats: {},
      recentFailures: []
    };

    for (const [templateName, contract] of this.contracts) {
      stats.totalValidations += contract.validationCount;
      stats.successfulValidations += contract.successCount;
      
      stats.contractStats[templateName] = {
        validations: contract.validationCount,
        successes: contract.successCount,
        successRate: contract.validationCount > 0 ? 
          Math.round((contract.successCount / contract.validationCount) * 100) : 0
      };
    }

    // Get recent failures
    for (const [key, history] of this.validationHistory) {
      const recentFailures = history
        .filter(h => !h.valid && Date.now() - h.timestamp < 3600000) // Last hour
        .slice(-5); // Last 5 failures
      
      if (recentFailures.length > 0) {
        stats.recentFailures.push({ template: key, failures: recentFailures });
      }
    }

    return stats;
  }

  /**
   * Get specific contract information
   */
  getContract(templateName) {
    return this.contracts.get(templateName);
  }

  /**
   * List all registered contracts
   */
  listContracts() {
    return Array.from(this.contracts.keys());
  }
}