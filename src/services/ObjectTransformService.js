/**
 * Object Transform Service
 * Transforms all active workflow rules for specific objects into individual Flows
 * Handles object-level batch transformations (e.g., all Lead WRs, all Account WRs)
 */

import { AppError, ValidationError } from '../utils/errors.js';
import { cachedLLMCall } from '../utils/cachedLLM.js';

export class ObjectTransformService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;

    // Create a safe logger wrapper that works with both Logger and console
    this.logger = orchestrator?.logger || {
      info: (msg, ...args) => console.log(`🔧 INFO: ${msg}`, ...args),
      error: (msg, ...args) => console.error(`🔧 ERROR: ${msg}`, ...args),
      warn: (msg, ...args) => console.warn(`🔧 WARN: ${msg}`, ...args),
      debug: (msg, ...args) => console.log(`🔧 DEBUG: ${msg}`, ...args)
    };

    this.promptService = orchestrator?.promptService;
    this.llmService = orchestrator?.llmService;
    this.cache = orchestrator?.cache;

    console.log('🔧 ObjectTransformService initialized with:', {
      hasOrchestrator: !!orchestrator,
      hasPromptService: !!this.promptService,
      hasLLMService: !!this.llmService,
      hasCache: !!this.cache
    });
  }

  /**
   * Transform all active workflow rules for specified objects
   * @param {Array} objectNames - Object API names to transform (e.g., ['Lead', 'Account'])
   * @param {Object} workflowData - All workflow data
   * @param {Object} options - Transform options
   * @returns {Object} Transform results with individual Flows for each workflow
   */
  async transformByObjects(objectNames, workflowData, options = {}) {
    console.log('🔧 ENTERING transformByObjects method');
    console.log('🔧 transformByObjects called with:', {
      objectNames,
      workflowDataType: typeof workflowData,
      workflowDataKeys: Object.keys(workflowData || {}),
      options
    });

    this.logger.info('Starting object-level workflow transformation', {
      objects: objectNames,
      includeInactive: options.includeInactive || false
    });

    try {
      // Validate inputs
      if (!Array.isArray(objectNames)) {
        throw new Error(`objectNames must be an array, got: ${typeof objectNames}`);
      }

      if (!workflowData || typeof workflowData !== 'object') {
        throw new Error(`workflowData must be an object, got: ${typeof workflowData}`);
      }

      const results = {
        success: true,
        transformedFlows: [],
        objectResults: {},
        totalWorkflows: 0,
        metadata: {
          transformationType: 'object-level',
          timestamp: new Date().toISOString(),
          objectsProcessed: objectNames,
          options
        }
      };

      // Transform workflows for each object
      for (const objectName of objectNames) {
        const objectResult = await this.transformObjectWorkflows(objectName, workflowData, options);
        results.objectResults[objectName] = objectResult;
        results.transformedFlows.push(...objectResult.flows);
        results.totalWorkflows += objectResult.workflowCount;
      }

      // Cache results for deployment
      await this.cacheTransformResults(results);

      return results;

    } catch (error) {
      console.error('🔧 DEBUG - Object-level transformation error:', error);
      this.logger.error('Object-level transformation failed:', error);
      throw new AppError(`Object transformation failed: ${error.message}`, 500, 'OBJECT_TRANSFORM_FAILED');
    }
  }

  /**
   * Transform all workflows for a single object
   * @param {string} objectName - Object API name (e.g., 'Lead')
   * @param {Object} workflowData - All workflow data
   * @param {Object} options - Transform options
   * @returns {Object} Transformation results for this object
   */
  async transformObjectWorkflows(objectName, workflowData, options = {}) {
    this.logger.info(`Transforming workflows for object: ${objectName}`);

    try {
      // Filter workflows for this object
      const objectWorkflows = this.filterWorkflowsByObject(objectName, workflowData, options);

      if (objectWorkflows.length === 0) {
        this.logger.warn(`No workflows found for object: ${objectName}`);
        return {
          objectName,
          workflowCount: 0,
          flows: [],
          skipped: 0,
          errors: []
        };
      }

      const objectResult = {
        objectName,
        workflowCount: objectWorkflows.length,
        flows: [],
        skipped: 0,
        errors: []
      };

      // Transform each workflow individually
      for (const workflow of objectWorkflows) {
        try {
          const flowResult = await this.transformSingleWorkflow(workflow, objectName, options);
          objectResult.flows.push(flowResult);
        } catch (error) {
          this.logger.error(`Failed to transform workflow ${workflow.id}:`, error);
          objectResult.errors.push({
            workflowId: workflow.id,
            workflowName: workflow.name,
            error: error.message
          });
          objectResult.skipped++;
        }
      }

      this.logger.info(`Object ${objectName} transformation complete`, {
        successful: objectResult.flows.length,
        skipped: objectResult.skipped,
        errors: objectResult.errors.length
      });

      return objectResult;

    } catch (error) {
      this.logger.error(`Object ${objectName} transformation failed:`, error);
      throw new AppError(`Object ${objectName} transformation failed: ${error.message}`, 500, 'OBJECT_TRANSFORM_FAILED');
    }
  }

  /**
   * Transform a single workflow rule into a Flow
   * @param {Object} workflow - Workflow rule to transform
   * @param {string} objectName - Object API name
   * @param {Object} options - Transform options
   * @returns {Object} Single Flow transformation result
   */
  async transformSingleWorkflow(workflow, objectName, options = {}) {
    console.log('🔧 DEBUG transformSingleWorkflow called with:', {
      hasPromptService: !!this.promptService,
      hasOrchestrator: !!this.orchestrator,
      workflowId: workflow?.id,
      objectName
    });
    this.logger.debug(`Transforming workflow: ${workflow.name} (${workflow.id})`);

    try {
      // Check if promptService is available
      if (!this.promptService) {
        throw new Error('Prompt service is not available - service not properly initialized');
      }

      // Get transformation prompt for this workflow
      const promptResult = await this.promptService.getPromptForService(
        'ObjectTransformService',
        'transform-workflow',
        'tasks',
        {
          workflow: JSON.stringify(workflow, null, 2),
          objectName,
          transformationType: 'object-level',
          options: JSON.stringify(options)
        }
      );

      // Extract the actual prompt strings from the prompt result
      const systemPrompt = promptResult.systemPrompt?.prompt || promptResult.systemPrompt || 'Transform the workflow rule into a Salesforce Flow';
      const userPrompt = promptResult.userPrompt || promptResult.prompt || `Transform this workflow into a Flow:\n${JSON.stringify(workflow, null, 2)}`;

      // Use cachedLLMCall with recipe-scoped caching for workflow transformation
      const flowGeneration = await cachedLLMCall(
        this.orchestrator,
        this.cache,
        this.orchestrator.orgId,
        systemPrompt,
        userPrompt,
        {
          temperature: 0.1,
          maxTokens: 4000,
          cachePrefix: 'object-transform:workflow',  // Recipe-scoped cache
          cacheTTL: 3600  // 1 hour cache for workflow transforms
        }
      );

      // Parse and validate the generated Flow XML
      const flowXml = this.extractFlowXml(flowGeneration);
      const flowApiName = this.generateFlowApiName(workflow, objectName);

      return {
        workflowId: workflow.id,
        workflowName: workflow.name,
        objectName,
        flowApiName,
        flowXml,
        active: workflow.active,
        complexity: this.assessWorkflowComplexity(workflow),
        actions: workflow.metadata?.actions || [],
        metadata: {
          generatedAt: new Date().toISOString(),
          transformationType: 'individual',
          originalTriggerType: workflow.metadata?.triggerType
        }
      };

    } catch (error) {
      this.logger.error(`Single workflow transformation failed: ${workflow.name}`, error);
      throw new AppError(`Workflow transformation failed: ${error.message}`, 500, 'WORKFLOW_TRANSFORM_FAILED');
    }
  }

  /**
   * Filter workflows by object name and options
   * @param {string} objectName - Object API name
   * @param {Object} workflowData - All workflow data
   * @param {Object} options - Filter options
   * @returns {Array} Filtered workflows for the object
   */
  filterWorkflowsByObject(objectName, workflowData, options = {}) {
    let workflows = workflowData.rules || workflowData || [];

    // Filter by object name
    workflows = workflows.filter(wf => wf.objectApiName === objectName);

    // Filter by active status unless including inactive
    if (!options.includeInactive) {
      workflows = workflows.filter(wf => wf.active === true);
    }

    // Filter by complexity if specified
    if (options.maxComplexity) {
      workflows = workflows.filter(wf => {
        const complexity = this.assessWorkflowComplexity(wf);
        return this.getComplexityLevel(complexity) <= options.maxComplexity;
      });
    }

    // Filter by action types if specified
    if (options.actionTypes && options.actionTypes.length > 0) {
      workflows = workflows.filter(wf => {
        const actions = wf.metadata?.actions || [];
        return actions.some(action => options.actionTypes.includes(action.type));
      });
    }

    return workflows;
  }

  /**
   * Extract Flow XML from LLM response
   * @param {Object} llmResponse - LLM generation response
   * @returns {string} Clean Flow XML
   */
  extractFlowXml(llmResponse) {
    const response = llmResponse.response || llmResponse.data || llmResponse;

    // Extract XML from response (handle various formats)
    const xmlMatch = response.match(/<\?xml[\s\S]*?<\/Flow>/);
    if (xmlMatch) {
      return xmlMatch[0];
    }

    // Try to find Flow tags without XML declaration
    const flowMatch = response.match(/<Flow[\s\S]*?<\/Flow>/);
    if (flowMatch) {
      return `<?xml version="1.0" encoding="UTF-8"?>\n${flowMatch[0]}`;
    }

    throw new Error('No valid Flow XML found in LLM response');
  }

  /**
   * Generate Flow API name for workflow
   * @param {Object} workflow - Workflow rule
   * @param {string} objectName - Object API name
   * @returns {string} Flow API name
   */
  generateFlowApiName(workflow, objectName) {
    // Create API-safe name from workflow name
    let baseName = workflow.name
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .replace(/__+/g, '_')
      .replace(/^_|_$/g, '');

    // Limit length and ensure it's unique
    baseName = baseName.substring(0, 50);
    const timestamp = Date.now().toString().slice(-6);

    return `${objectName}_${baseName}_${timestamp}`;
  }

  /**
   * Assess workflow complexity based on metadata
   * @param {Object} workflow - Workflow rule
   * @returns {number} Complexity score
   */
  assessWorkflowComplexity(workflow) {
    const metadata = workflow.metadata || {};
    let complexity = 1; // Base complexity

    // Add complexity for actions
    const actions = metadata.actions || [];
    complexity += actions.length * 2;

    // Add complexity for criteria
    const criteriaItems = metadata.criteriaItems || [];
    complexity += criteriaItems.length;

    // Add complexity for time-dependent actions
    const timeTriggers = metadata.workflowTimeTriggers || [];
    complexity += timeTriggers.length * 3;

    // Add complexity for boolean filters
    if (metadata.booleanFilter) {
      complexity += 2;
    }

    // Add complexity for formulas
    if (metadata.formula) {
      complexity += 3;
    }

    return complexity;
  }

  /**
   * Convert complexity score to level
   * @param {number} score - Complexity score
   * @returns {string} Complexity level
   */
  getComplexityLevel(score) {
    if (score >= 15) return 'High';
    if (score >= 8) return 'Medium';
    return 'Low';
  }

  /**
   * Cache transformation results for deployment
   * @param {Object} results - Transform results
   */
  async cacheTransformResults(results) {
    if (this.cache) {
      try {
        const cacheKey = `object_transform_${Date.now()}`;
        // Ensure we're only caching serializable data
        const serializableResults = JSON.parse(JSON.stringify(results));
        await this.cache.set(cacheKey, serializableResults, 3600); // Cache for 1 hour
        results.cacheKey = cacheKey;
      } catch (cacheError) {
        console.warn('🔧 Warning: Could not cache transform results:', cacheError.message);
        // Continue without caching - this is not a critical error
      }
    }
  }

  /**
   * Get available objects with workflow rules
   * @param {Object} workflowData - All workflow data
   * @param {boolean} includeInactive - Include inactive workflows
   * @returns {Array} Objects with workflow counts
   */
  getAvailableObjects(workflowData, includeInactive = false) {
    const workflows = workflowData.rules || workflowData || [];
    const objectCounts = {};

    for (const workflow of workflows) {
      if (!includeInactive && !workflow.active) continue;

      const obj = workflow.objectApiName;
      if (!objectCounts[obj]) {
        objectCounts[obj] = { name: obj, activeCount: 0, inactiveCount: 0, totalCount: 0 };
      }

      if (workflow.active) {
        objectCounts[obj].activeCount++;
      } else {
        objectCounts[obj].inactiveCount++;
      }
      objectCounts[obj].totalCount++;
    }

    return Object.values(objectCounts).sort((a, b) => b.totalCount - a.totalCount);
  }

  /**
   * Validate transformation request
   * @param {Array} objectNames - Objects to transform
   * @param {Object} workflowData - Workflow data
   * @throws {ValidationError} If validation fails
   */
  validateTransformRequest(objectNames, workflowData) {
    if (!Array.isArray(objectNames) || objectNames.length === 0) {
      throw new ValidationError('Object names must be a non-empty array');
    }

    if (!workflowData || (!workflowData.rules && !Array.isArray(workflowData))) {
      throw new ValidationError('Valid workflow data is required');
    }

    for (const objectName of objectNames) {
      if (typeof objectName !== 'string' || objectName.length === 0) {
        throw new ValidationError('All object names must be non-empty strings');
      }
    }
  }
}