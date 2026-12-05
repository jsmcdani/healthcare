/**
 * EnhancedWorkflowTransformationService - 3-Stage Deterministic Workflow-to-Flow Pipeline
 *
 * Implements the complete deterministic transformation architecture:
 * Stage 1: IR Plan Generation using TypeScript mapping contract + structured outputs
 * Stage 2: Validation & Auto-correction
 * Stage 3: XML Generation from validated plan
 *
 * Storage: Saves both IR Plan JSON and XML to database for A/B testing
 */

import { Logger } from '../utils/logger.js';
import { EventEmitter } from 'events';
import { FlowPlanValidator } from './FlowPlanValidator.js';
import { FlowXMLGenerator } from './FlowXMLGenerator.js';
import { IRPlanStorageService } from './IRPlanStorageService.js';
import { AppError, ValidationError } from '../utils/errors.js';
import {
  MAPPING_CONTRACT,
  TRIGGER_TIMING_RULES,
  FIELD_UPDATE_CONSOLIDATED_RULES,
  FORMULA_RULES,
  ACTION_TYPE_MAPPINGS
} from '../../dist/types/WorkflowMappingContract.js';

export class EnhancedWorkflowTransformationService extends EventEmitter {
  constructor() {
    super();
    this.logger = new Logger('EnhancedWorkflowTransformationService');
    this.validator = new FlowPlanValidator();
    this.xmlGenerator = new FlowXMLGenerator();
    this.irPlanStorage = null;
  }

  async initialize(dependencies = {}) {
    // Store dependencies
    this.llmService = dependencies.llmService;
    this.promptService = dependencies.promptService;
    this.cache = dependencies.cache;
    this.arango = dependencies.arango;

    // Initialize IR Plan storage service
    if (this.arango) {
      this.irPlanStorage = new IRPlanStorageService(this.arango);
      this.logger.debug('IR Plan storage service initialized');
    } else {
      this.logger.warn('IR Plan storage disabled (no ArangoDB connection)');
    }

    this.logger.info('EnhancedWorkflowTransformationService initialized with TypeScript mapping contract');
  }

  /**
   * Main transformation method - implements 3-stage pipeline with IR Plan storage
   */
  async transformWorkflowToFlow(workflowJson, orgId, options = {}) {
    const startTime = Date.now();

    this.logger.info('Starting 3-stage workflow transformation with structured outputs', {
      workflowName: workflowJson.name,
      orgId,
      optimization: options.optimization,
      useStructuredOutputs: true
    });

    try {
      // Stage 1: Generate IR Plan using mapping contract
      const orgCaps = await this.getOrgCapabilities(orgId);
      const irPlan = await this.generateIRPlan(workflowJson, orgCaps, options);
      
      this.logger.info('Stage 1 completed: IR plan generated', {
        nodeCount: irPlan.plan?.nodes?.length,
        optimization: irPlan.plan?.optimization,
        hasScheduledPaths: irPlan.plan?.scheduledPaths?.length > 0
      });

      // Stage 2: Validate and auto-correct the plan  
      const validation = await this.validator.validatePlan(irPlan.plan, orgCaps);
      
      let validatedPlan = irPlan.plan;
      if (!validation.valid) {
        this.logger.warn('Plan validation failed, applying corrections', {
          violations: validation.violations.length,
          requiresLLMCorrection: validation.requiresLLMCorrection
        });

        // Apply auto-correction patches
        if (validation.patches.length > 0) {
          validatedPlan = this.validator.applyPatches(validatedPlan, validation.patches);
          this.logger.info('Auto-correction patches applied', {
            patchCount: validation.patches.length
          });
        }

        // If still requires LLM correction, invoke second pass
        if (validation.requiresLLMCorrection) {
          validatedPlan = await this.correctPlanWithLLM(validatedPlan, validation.violations, orgCaps);
          this.logger.info('LLM correction pass completed');
        }

        // Re-validate after corrections
        const finalValidation = await this.validator.validatePlan(validatedPlan, orgCaps);
        if (!finalValidation.valid) {
          throw new AppError('Unable to generate valid Flow plan after corrections', 400, 'VALIDATION_FAILED', {
            violations: finalValidation.violations.map(v => v.message)
          });
        }
      }

      this.logger.info('Stage 2 completed: Plan validated and corrected', {
        finalValid: true,
        checklistPassed: Object.values(validation.checklist).filter(Boolean).length
      });

      // Attach checklist to plan for XML generator
      validatedPlan.checklist = validation.checklist;

      // Stage 3: Generate XML from validated plan
      const flowXML = await this.xmlGenerator.generateFromPlan(validatedPlan);

      this.logger.info('Stage 3 completed: XML generated successfully', {
        xmlLength: flowXML.length
      });

      const responseTime = Date.now() - startTime;
      const flowApiName = validatedPlan.name || workflowJson.name?.replace(/[^a-zA-Z0-9]/g, '_');

      // Save IR Plan to database for analysis and comparison
      if (this.irPlanStorage) {
        try {
          await this.saveIRPlanToDatabase({
            orgId,
            workflowJson,
            irPlan,
            flowXML,
            flowApiName,
            validation,
            responseTime,
            options
          });
        } catch (storageError) {
          // Log but don't fail transformation on storage errors
          this.logger.error('Failed to save IR Plan to database', {
            error: storageError.message,
            workflowName: workflowJson.name
          });
        }
      }

      return {
        success: true,
        flowXml: flowXML,
        flowApiName,
        workflowRuleName: workflowJson.name,
        plan: validatedPlan,
        validation: validation,
        decisionLog: irPlan.decisionLog,
        optimizationUsed: '3-Stage Pipeline with Structured Outputs',
        transformationMethod: '3-stage-structured-outputs',
        responseTime
      };

    } catch (error) {
      this.logger.error('Workflow transformation failed:', error);
      
      // Enhanced error context
      const errorContext = {
        workflowName: workflowJson.name,
        stage: error.stage || 'unknown',
        orgId,
        options
      };

      throw new AppError(
        `Workflow transformation failed: ${error.message}`,
        error.statusCode || 500,
        'TRANSFORMATION_FAILED',
        errorContext
      );
    }
  }

  /**
   * Stage 1: Generate IR Plan using mapping contract and LLM with Structured Outputs
   */
  async generateIRPlan(workflowJson, orgCaps, options) {
    this.logger.debug('Stage 1: Generating IR plan with mapping contract and structured outputs');

    if (!this.llmService) {
      throw new AppError('LLM Service not available', 503, 'MISSING_LLM_SERVICE');
    }

    // Build the deterministic prompt from mapping contract
    const systemPrompt = this.buildSystemPrompt();
    const userPrompt = this.buildUserPrompt(workflowJson, orgCaps);

    // Import IR Plan schema for structured outputs
    const { IRPlanSchema } = await import('../schemas/IRPlanSchema.js');

    try {
      const llmResult = await this.llmService.invokeLLM(
        orgCaps.orgId,
        null, // No user ID for system transformations
        {
          systemPrompt,
          userPrompt,
          temperature: 0.0, // Deterministic output
          maxTokens: 8192,
          timeout: 180000, // 3 minutes for complex transformations
          useOptimization: false,
          outputSchema: IRPlanSchema, // ✨ Structured outputs - guaranteed valid IR plan
          model: 'claude-sonnet-4-5-20250929' // Sonnet 4.5 with structured outputs support
        }
      );

      let planResult = llmResult.response || llmResult.data || llmResult;

      // Parse JSON response (guaranteed valid with structured outputs)
      if (typeof planResult === 'string') {
        // Strip markdown wrapper if present
        planResult = planResult.trim();
        if (planResult.startsWith('```json')) {
          planResult = planResult.replace(/^```json\s*\n/, '').replace(/\n```\s*$/, '');
        } else if (planResult.startsWith('```')) {
          planResult = planResult.replace(/^```\s*\n/, '').replace(/\n```\s*$/, '');
        }

        try {
          planResult = JSON.parse(planResult);
        } catch (parseError) {
          // This should NEVER happen with structured outputs
          this.logger.error('UNEXPECTED: Structured output failed to parse as JSON', {
            error: parseError.message,
            response: planResult.substring(0, 500)
          });
          throw new AppError('LLM returned invalid JSON (structured outputs failure)', 400, 'INVALID_LLM_RESPONSE', {
            response: planResult.substring(0, 500)
          });
        }
      }

      // ✨ With structured outputs, these fields are GUARANTEED to exist
      // Keeping basic validation for safety, but should never fail
      if (!planResult.plan || !planResult.checklist) {
        this.logger.error('UNEXPECTED: Structured output missing required fields', {
          hasplan: !!planResult.plan,
          hasChecklist: !!planResult.checklist,
          hasDecisionLog: !!planResult.decisionLog
        });
        throw new AppError('LLM response missing required fields', 400, 'INCOMPLETE_LLM_RESPONSE', {
          hasplan: !!planResult.plan,
          hasChecklist: !!planResult.checklist,
          hasDecisionLog: !!planResult.decisionLog
        });
      }

      // Normalize names (schema pattern guarantees valid format)
      planResult.plan.name = workflowJson.name?.replace(/[^a-zA-Z0-9_]/g, '_') || 'Generated_Flow';
      planResult.plan.label = workflowJson.name || 'Generated Flow';

      this.logger.info('IR plan generated successfully with structured outputs', {
        flowName: planResult.plan.name,
        nodeCount: planResult.plan.nodes?.length || 0,
        optimization: planResult.plan.optimization,
        allChecksPassed: Object.values(planResult.checklist).every(v => v === true)
      });

      return planResult;

    } catch (error) {
      error.stage = 'IR_PLAN_GENERATION';
      throw error;
    }
  }

  /**
   * Build system prompt from TypeScript mapping contract
   */
  buildSystemPrompt() {
    return `You are a Salesforce Workflow-to-Flow transformation expert using a deterministic mapping contract.

TRANSFORMATION APPROACH:
1. Analyze the Workflow Rule structure (trigger type, evaluation criteria, actions)
2. Apply the mapping contract rules to determine Flow optimization strategy
3. Generate an IR (Intermediate Representation) Plan with complete decision logging
4. Validate all mapping decisions against the checklist

CRITICAL RULES FROM MAPPING CONTRACT:

## Trigger Timing Selection
${JSON.stringify(TRIGGER_TIMING_RULES, null, 2)}

## FieldUpdate_Consolidated Handling (CRITICAL)
${JSON.stringify(FIELD_UPDATE_CONSOLIDATED_RULES, null, 2)}

## Formula Processing
${JSON.stringify(FORMULA_RULES, null, 2)}

## Action Type Mappings
${JSON.stringify(ACTION_TYPE_MAPPINGS, null, 2)}

DECISION LOG REQUIREMENTS:
- Log every mapping decision with rationale
- Reference specific rules from mapping contract
- Explain why specific optimization was chosen
- Document any special cases or edge cases handled

VALIDATION CHECKLIST:
All checklist items must be true. Document in decisionLog why each check passes or fails.

The JSON schema will enforce the output structure - focus on correct mapping logic.`;
  }

  /**
   * Build user prompt with workflow data and org capabilities
   */
  buildUserPrompt(workflowJson, orgCaps) {
    return `Transform this Workflow Rule to a Flow IR plan:

WFR_JSON:
${JSON.stringify(workflowJson, null, 2)}

ORG_CAPS:
${JSON.stringify(orgCaps, null, 2)}

Return the complete JSON structure with plan, decisionLog, and checklist.`;
  }

  /**
   * Stage 2B: Correct plan using LLM for complex issues
   */
  async correctPlanWithLLM(plan, violations, orgCaps) {
    this.logger.debug('Applying LLM correction for complex violations');

    const correctionPrompt = `Fix these validation violations in the Flow IR plan:

CURRENT PLAN:
${JSON.stringify(plan, null, 2)}

VIOLATIONS TO FIX:
${violations.filter(v => v.requiresLLMCorrection).map(v => 
  `- ${v.type}: ${v.message} (Node: ${v.node})`
).join('\n')}

ORG_CAPABILITIES:
${JSON.stringify(orgCaps, null, 2)}

Return the corrected plan JSON that passes all validation checks.`;

    const correctionResult = await this.llmService.invokeLLM(
      orgCaps.orgId,
      null,
      {
        systemPrompt: 'You are a Flow IR plan corrector. Fix validation issues and return valid JSON.',
        userPrompt: correctionPrompt,
        temperature: 0.0,
        maxTokens: 8192
      }
    );

    let correctedPlan = correctionResult.response || correctionResult.data || correctionResult;
    if (typeof correctedPlan === 'string') {
      correctedPlan = JSON.parse(correctedPlan);
    }

    return correctedPlan;
  }

  /**
   * Save IR Plan to database for analysis and A/B testing
   */
  async saveIRPlanToDatabase(data) {
    const {
      orgId,
      workflowJson,
      irPlan,
      flowXML,
      flowApiName,
      validation,
      responseTime,
      options
    } = data;

    // Determine action types and workflow metadata
    const actionTypes = (workflowJson.actions || []).map(a => a.type);
    const hasConsolidatedUpdates = actionTypes.includes('FieldUpdate_Consolidated');
    const hasTimeTriggers = (workflowJson.workflowTimeTriggers || []).length > 0;

    // Build storage document
    const storageData = {
      orgId,
      workflowRuleId: workflowJson.id || workflowJson.workflowId,
      workflowRuleName: workflowJson.name,

      // Core transformation data - ALL THREE STAGES
      workflowJson,  // Stage 0: Original workflow input
      irPlan,        // Stage 1: IR Plan JSON from LLM
      flowXml: flowXML,  // Stage 3: Final Flow XML output
      flowApiName,

      // Transformation metadata
      transformationMethod: '3-stage-structured-outputs',
      validationResult: {
        valid: validation.valid,
        violations: validation.violations || [],
        patches: validation.patches || [],
        requiresLLMCorrection: validation.requiresLLMCorrection || false
      },
      llmMetadata: {
        model: options.model || 'claude-sonnet-4-5-20250929',
        temperature: 0.0,
        maxTokens: 8192,
        tokensUsed: 0, // TODO: Get from LLM response
        responseTime,
        cacheHit: false // TODO: Track grammar compilation cache
      },

      // Workflow metadata (for queries)
      objectApiName: workflowJson.objectApiName || workflowJson.object,
      triggerType: workflowJson.triggerType,
      actionTypes,
      actionCount: actionTypes.length,
      hasTimeTriggers,
      hasConsolidatedUpdates,

      // Deployment/testing status (will be updated later)
      deploymentStatus: {
        attempted: false,
        successful: false,
        errorMessage: null,
        deploymentId: null,
        deployedAt: null
      },
      testingStatus: {
        tested: false,
        testsPassed: false,
        testResults: null
      }
    };

    // Save to database
    const result = await this.irPlanStorage.saveIRPlan(storageData);

    this.logger.info('IR Plan saved to database', {
      key: result._key,
      workflowName: workflowJson.name,
      transformationMethod: '3-stage-structured-outputs'
    });

    return result;
  }

  /**
   * Get organization capabilities for mapping decisions
   */
  async getOrgCapabilities(orgId) {
    // This would typically query the org registry and metadata
    // For now, return default capabilities
    return {
      orgId,
      supportsEmailAlertAction: true,
      hasOutboundMessageInvocable: false,
      emailAlerts: [
        'CRC_Admin_Alert',
        'Manager_Notification',
        'Notify_Sales_Rep_of_Product_Activation',
        'CRC_Admin_Email_Alert'
      ],
      picklists: {
        'Case.Status': ['New', 'In Progress', 'Closed', 'Reopened'],
        'Lead.Status': ['Open', 'Qualified', 'Converted'],
        'Opportunity.StageName': ['Prospecting', 'Qualification', 'Proposal/Price Quote', 'Closed Won', 'Closed Lost'],
        'Account.Type': ['Customer - Direct', 'Customer - Channel', 'Partner', 'Prospect']
      },
      queues: {
        'Support Queue': '00G123456789ABC',
        'Sales Queue': '00G123456789DEF'
      },
      customFields: {
        'Case.ReOpen_Counter__c': { type: 'Number', precision: 18, scale: 0 },
        'Product2.Cleanup_Date__c': { type: 'Date' },
        'Product2.Cleanup_Required__c': { type: 'Boolean' },
        'Lead.Interest__c': { type: 'Text', length: 255 },
        'Account.Priority__c': { type: 'Picklist', values: ['High', 'Medium', 'Low'] }
      },
      allowedSubflows: [],
      maxScheduledPaths: 10
    };
  }

  /**
   * Fallback to legacy transformation (PROVEN WORKING - DO NOT MODIFY)
   * This uses the comprehensive working prompt that returns raw XML
   *
   * NOTE: Structured outputs cannot be used here because the prompt instructs
   * the LLM to "return ONLY XML" which conflicts with structured JSON format.
   * See STRUCTURED_OUTPUTS_LIMITATION_ANALYSIS.md for details.
   */
  async fallbackToLegacyTransformation(workflowJson, orgId, options) {
    this.logger.info('Using proven working transformation (fallback)', {
      workflowName: workflowJson.name,
      actionCount: workflowJson.actions?.length || 0
    });

    if (!this.promptService) {
      throw new AppError('PromptService not available for fallback', 503);
    }

    const contextData = {
      workflowData: workflowJson,
      flowName: workflowJson.name?.replace(/[^a-zA-Z0-9]/g, '_') || 'Generated_Flow',
      flowDescription: `Converted from Workflow Rule: ${workflowJson.name || 'Unknown'}`,
      apiVersion: '59.0',
      orgId
    };

    const promptResult = await this.promptService.getPromptForService(
      'WorkflowOrchestrationService',
      'generate-flow-xml',
      'auto',
      contextData
    );

    let userPrompt = promptResult.userPrompt || promptResult.prompt;
    if (userPrompt && userPrompt.includes('{{workflowData}}')) {
      userPrompt = userPrompt.replace(/\{\{workflowData\}\}/g, JSON.stringify(workflowJson, null, 2));
    }

    const llmResult = await this.llmService.invokeLLM(
      orgId,
      null,
      {
        systemPrompt: promptResult.systemPrompt?.prompt || 'You are a Salesforce Flow XML expert.',
        userPrompt,
        temperature: 0.1,
        maxTokens: 4096
      }
    );

    return {
      success: true,
      flowXml: llmResult.response || llmResult.data || llmResult,
      workflowRuleName: workflowJson.name,
      optimizationUsed: 'Legacy transformation (fallback)'
    };
  }
}