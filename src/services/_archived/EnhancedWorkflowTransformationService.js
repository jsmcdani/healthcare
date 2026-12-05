/**
 * EnhancedWorkflowTransformationService - 3-Stage Deterministic Workflow-to-Flow Pipeline
 * 
 * Implements the complete deterministic transformation architecture:
 * Stage 1: IR Plan Generation using mapping contract
 * Stage 2: Validation & Auto-correction 
 * Stage 3: XML Generation from validated plan
 */

import { Logger } from '../utils/logger.js';
import { EventEmitter } from 'events';
import { FlowPlanValidator } from './FlowPlanValidator.js';
import { FlowXMLGenerator } from './FlowXMLGenerator.js';
import { AppError, ValidationError } from '../utils/errors.js';
import fs from 'fs/promises';
import path from 'path';

export class EnhancedWorkflowTransformationService extends EventEmitter {
  constructor() {
    super();
    this.logger = new Logger('EnhancedWorkflowTransformationService');
    this.validator = new FlowPlanValidator();
    this.xmlGenerator = new FlowXMLGenerator();
    this.mappingContract = null;
  }

  async initialize(dependencies = {}) {
    // Store dependencies
    this.llmService = dependencies.llmService;
    this.promptService = dependencies.promptService;
    this.cache = dependencies.cache;
    
    // Load mapping contract
    await this.loadMappingContract();
    
    this.logger.info('EnhancedWorkflowTransformationService initialized successfully');
  }

  async loadMappingContract() {
    try {
      const contractPath = path.join(
        process.cwd(), 
        'src/prompts/service/WorkflowOrchestrationService/mapping-contract.json'
      );
      const contractText = await fs.readFile(contractPath, 'utf8');
      this.mappingContract = JSON.parse(contractText);
      this.logger.debug('Mapping contract loaded successfully');
    } catch (error) {
      this.logger.error('Failed to load mapping contract:', error);
      throw new AppError('Mapping contract not found', 500, 'MISSING_CONTRACT');
    }
  }

  /**
   * Main transformation method - implements 3-stage pipeline
   */
  async transformWorkflowToFlow(workflowJson, orgId, options = {}) {
    this.logger.info('Starting 3-stage workflow transformation', {
      workflowName: workflowJson.name,
      orgId,
      optimization: options.optimization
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

      // Stage 3: Generate XML from validated plan
      const flowXML = await this.xmlGenerator.generateFromPlan(validatedPlan);

      this.logger.info('Stage 3 completed: XML generated successfully', {
        xmlLength: flowXML.length
      });

      return {
        success: true,
        flowXml: flowXML,
        flowApiName: validatedPlan.name || workflowJson.name?.replace(/[^a-zA-Z0-9]/g, '_'),
        workflowRuleName: workflowJson.name,
        plan: validatedPlan,
        validation: validation,
        decisionLog: irPlan.decisionLog,
        optimizationUsed: '3-Stage Deterministic Pipeline with IR Validation'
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
   * Stage 1: Generate IR Plan using mapping contract and LLM
   */
  async generateIRPlan(workflowJson, orgCaps, options) {
    this.logger.debug('Stage 1: Generating IR plan with mapping contract');

    if (!this.llmService) {
      throw new AppError('LLM Service not available', 503, 'MISSING_LLM_SERVICE');
    }

    // Build the deterministic prompt from mapping contract
    const systemPrompt = this.buildSystemPrompt();
    const userPrompt = this.buildUserPrompt(workflowJson, orgCaps);

    try {
      const llmResult = await this.llmService.invokeLLM(
        orgCaps.orgId,
        null, // No user ID for system transformations
        {
          provider: options.provider || 'anthropic',
          model: options.model || 'claude-3-5-sonnet-20241022',
          systemPrompt,
          userPrompt,
          temperature: 0.0, // Deterministic output
          maxTokens: 8192,
          useOptimization: false
        }
      );

      let planResult = llmResult.response || llmResult.data || llmResult;
      
      // Parse JSON response
      if (typeof planResult === 'string') {
        try {
          planResult = JSON.parse(planResult);
        } catch (parseError) {
          throw new AppError('LLM returned invalid JSON', 400, 'INVALID_LLM_RESPONSE', {
            response: planResult.substring(0, 500)
          });
        }
      }

      // Validate response structure
      if (!planResult.plan || !planResult.checklist || !planResult.decisionLog) {
        throw new AppError('LLM response missing required fields', 400, 'INCOMPLETE_LLM_RESPONSE', {
          hasplan: !!planResult.plan,
          hasChecklist: !!planResult.checklist,
          hasDecisionLog: !!planResult.decisionLog
        });
      }

      planResult.plan.name = workflowJson.name?.replace(/[^a-zA-Z0-9]/g, '_') || 'Generated_Flow';
      planResult.plan.label = workflowJson.name || 'Generated Flow';

      return planResult;

    } catch (error) {
      error.stage = 'IR_PLAN_GENERATION';
      throw error;
    }
  }

  /**
   * Build system prompt from mapping contract
   */
  buildSystemPrompt() {
    const contract = this.mappingContract;
    
    return `${contract.system_role}

MAPPING CONTRACT:
You must follow these deterministic mapping rules exactly. No improvisation allowed.

INPUT STRUCTURE: 
${JSON.stringify(contract.input_structure, null, 2)}

REQUIRED OUTPUT STRUCTURE:
${JSON.stringify(contract.required_output, null, 2)}

MAPPING RULES:
${JSON.stringify(contract.mapping_rules, null, 2)}

VALIDATION CHECKLIST:
All checklist items must be true. If any item cannot be satisfied, set it to false and explain in decisionLog.

OUTPUT FORMAT: Return only valid JSON matching the required output structure.`;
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
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-20241022',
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
   * Fallback to legacy transformation if 3-stage pipeline fails
   */
  async fallbackToLegacyTransformation(workflowJson, orgId, options) {
    this.logger.warn('Using fallback legacy transformation method');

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
        provider: options.provider || 'anthropic',
        model: options.model || 'claude-3-5-sonnet-20241022',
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