/**
 * Coalesce Transform Service
 * Transforms coalesced workflow groups into consolidated Flows
 * Handles N workflows → 1 Flow conversions based on AI coalescing recommendations
 */

import { AppError, ValidationError } from '../utils/errors.js';

export class CoalesceTransformService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;

    // Create a safe logger wrapper that works with both Logger and console
    this.logger = orchestrator?.logger || {
      info: (msg, ...args) => console.log(`🔀 INFO: ${msg}`, ...args),
      error: (msg, ...args) => console.error(`🔀 ERROR: ${msg}`, ...args),
      warn: (msg, ...args) => console.warn(`🔀 WARN: ${msg}`, ...args),
      debug: (msg, ...args) => console.log(`🔀 DEBUG: ${msg}`, ...args)
    };

    this.promptService = orchestrator?.promptService;
    this.llmService = orchestrator?.llmService;
    this.cache = orchestrator?.cache;
  }

  /**
   * Transform coalesced workflow groups into consolidated Flows
   * @param {Array} coalescedGroups - Groups of workflows to be consolidated
   * @param {Object} options - Transform options
   * @returns {Object} Transform results with Flow XML for each group
   */
  async transformCoalescedGroups(coalescedGroups, options = {}) {
    this.logger.info('Starting coalesced workflow transformation', {
      groupCount: coalescedGroups?.length || 0,
      options
    });

    try {
      const results = {
        success: true,
        transformedFlows: [],
        totalGroups: coalescedGroups.length,
        totalWorkflowsConsolidated: 0,
        metadata: {
          transformationType: 'coalesce',
          timestamp: new Date().toISOString(),
          options
        }
      };

      // Transform each coalesced group IN PARALLEL for better performance
      console.log(`🔀 Processing ${coalescedGroups.length} coalesced groups in PARALLEL`);

      const transformPromises = coalescedGroups.map(async (group, index) => {
        const groupResult = await this.transformSingleGroup(group, {
          ...options,
          groupIndex: index,
          totalGroups: coalescedGroups.length
        });
        return {
          ...groupResult,
          workflowCount: group.workflows?.length || group.workflowCount || 0
        };
      });

      const transformedResults = await Promise.all(transformPromises);

      // Aggregate results
      results.transformedFlows = transformedResults;
      results.totalWorkflowsConsolidated = transformedResults.reduce(
        (sum, result) => sum + (result.workflowCount || 0), 0
      );

      // Cache results for deployment
      await this.cacheTransformResults(results);

      return results;

    } catch (error) {
      this.logger.error('Coalesced transformation failed:', error);
      throw new AppError(`Coalesced transformation failed: ${error.message}`, 500, 'COALESCE_TRANSFORM_FAILED');
    }
  }

  /**
   * Transform a single coalesced group into one consolidated Flow
   * @param {Object} group - Coalesced workflow group
   * @param {Object} options - Transform options
   * @returns {Object} Single consolidated Flow XML and metadata
   */
  async transformSingleGroup(group, options = {}) {
    this.logger.info('Transforming coalesced group', {
      groupName: group.groupName,
      workflowCount: group.workflows.length
    });

    try {
      // Get consolidation prompt for this group
      console.log('📝 COALESCE PROMPT: Getting prompt for group:', {
        groupName: group.groupName,
        workflowCount: group.workflows?.length || 0,
        hasCoalescedFlow: !!group.coalescedFlow,
        strategy: group.consolidationStrategy
      });

      const promptResult = await this.promptService.getPromptForService(
        'CoalesceTransformService',
        'consolidate-group',
        'tasks',
        {
          groupName: group.groupName,
          workflows: JSON.stringify(group.workflows, null, 2),
          consolidationStrategy: group.consolidationStrategy,
          businessLogic: group.businessLogic,
          coalescedFlow: group.coalescedFlow, // Pass coalescing recommendations
          objectType: group.objectType,
          // Routing evaluation from prefilter
          routing: group.routing || 'Refactor',
          coalescibilityScore: group.coalescibilityScore || 0,
          recommendation: group.recommendation || '',
          estimatedDMLCount: group.estimatedDMLCount || 1,
          flags: JSON.stringify(group.flags || {})
        }
      );

      // Extract the actual prompt strings from the prompt result
      const systemPrompt = promptResult.systemPrompt?.prompt || promptResult.systemPrompt || 'Consolidate multiple workflow rules into a single Flow';
      const userPrompt = promptResult.userPrompt || promptResult.prompt || `Consolidate these workflows:\n${JSON.stringify(group, null, 2)}`;

      console.log('📝 COALESCE PROMPT OUTPUT:', {
        systemPromptLength: systemPrompt.length,
        userPromptLength: userPrompt.length,
        includesCoalescedFlow: userPrompt.includes('coalescedFlow'),
        includesWorkflows: userPrompt.includes('workflows')
      });

      // Generate consolidated Flow XML using LLM
      const flowGeneration = await this.orchestrator.processRequest({
        action: 'llm/invoke',
        orgId: this.orchestrator.orgId,
        userId: null,
        body: {
          systemPrompt: systemPrompt,
          userPrompt: userPrompt,
          temperature: 0.2,
          maxTokens: 6000
        }
      });

      // Parse and validate the generated Flow XML
      const flowXml = this.extractFlowXml(flowGeneration);
      const flowApiName = this.generateFlowApiName(group);

      return {
        groupName: group.groupName,
        flowApiName,
        flowXml,
        sourceWorkflows: group.workflows.map(wf => ({
          id: wf.id,
          name: wf.name,
          objectApiName: wf.objectApiName
        })),
        consolidationStrategy: group.consolidationStrategy,
        estimatedComplexity: this.assessFlowComplexity(flowXml),
        metadata: {
          generatedAt: new Date().toISOString(),
          workflowCount: group.workflows.length,
          transformationType: 'consolidation'
        }
      };

    } catch (error) {
      this.logger.error(`Group transformation failed: ${group.groupName}`, error);
      throw new AppError(`Group transformation failed: ${error.message}`, 500, 'GROUP_TRANSFORM_FAILED');
    }
  }

  /**
   * Extract Flow XML from LLM response
   * @param {Object} llmResponse - LLM generation response
   * @returns {string} Clean Flow XML
   */
  extractFlowXml(llmResponse) {
    // Handle various response formats from LLM
    let response = llmResponse.content || llmResponse.response || llmResponse.data || llmResponse;

    // If still an object, try to stringify it
    if (typeof response === 'object') {
      console.warn('⚠️ LLM response is still an object, attempting to extract content:', Object.keys(response));
      response = response.text || response.message || JSON.stringify(response);
    }

    // Ensure response is a string
    if (typeof response !== 'string') {
      throw new Error(`Invalid LLM response type: ${typeof response}. Expected string containing Flow XML.`);
    }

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
   * Generate Flow API name for consolidated group
   * @param {Object} group - Coalesced workflow group
   * @returns {string} Flow API name
   */
  generateFlowApiName(group) {
    // Create API-safe name from group
    const baseName = group.groupName
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .replace(/__+/g, '_')
      .replace(/^_|_$/g, '');

    return `Consolidated_${baseName}_Flow`;
  }

  /**
   * Assess the complexity of generated Flow XML
   * @param {string} flowXml - Flow XML content
   * @returns {string} Complexity level (Low/Medium/High)
   */
  assessFlowComplexity(flowXml) {
    const elementCount = (flowXml.match(/<[^\/][^>]*>/g) || []).length;
    const decisionCount = (flowXml.match(/<decisions>/g) || []).length;
    const assignmentCount = (flowXml.match(/<assignments>/g) || []).length;

    if (elementCount > 50 || decisionCount > 5) return 'High';
    if (elementCount > 20 || decisionCount > 2) return 'Medium';
    return 'Low';
  }

  /**
   * Cache transformation results for deployment
   * @param {Object} results - Transform results
   */
  async cacheTransformResults(results) {
    if (this.cache) {
      try {
        const cacheKey = `coalesce_transform_${Date.now()}`;
        // Ensure we're only caching serializable data
        const serializableResults = JSON.parse(JSON.stringify(results));
        await this.cache.set(cacheKey, serializableResults, 3600); // Cache for 1 hour
        results.cacheKey = cacheKey;
      } catch (cacheError) {
        console.warn('🔀 Warning: Could not cache transform results:', cacheError.message);
        // Continue without caching - this is not a critical error
      }
    }
  }

  /**
   * Validate coalesced groups before transformation
   * @param {Array} coalescedGroups - Groups to validate
   * @throws {ValidationError} If validation fails
   */
  validateCoalescedGroups(coalescedGroups) {
    if (!Array.isArray(coalescedGroups)) {
      throw new ValidationError('Coalesced groups must be an array');
    }

    for (const group of coalescedGroups) {
      if (!group.groupName) {
        throw new ValidationError('Each group must have a groupName');
      }
      if (!Array.isArray(group.workflows) || group.workflows.length === 0) {
        throw new ValidationError('Each group must have at least one workflow');
      }
      if (!group.consolidationStrategy) {
        throw new ValidationError('Each group must have a consolidationStrategy');
      }
    }
  }

  /**
   * Get transformation statistics
   * @param {Array} coalescedGroups - Groups being transformed
   * @returns {Object} Statistics about the transformation
   */
  getTransformationStats(coalescedGroups) {
    const stats = {
      totalGroups: coalescedGroups.length,
      totalWorkflows: 0,
      objectBreakdown: {},
      complexityDistribution: { low: 0, medium: 0, high: 0 }
    };

    for (const group of coalescedGroups) {
      stats.totalWorkflows += group.workflows.length;

      for (const workflow of group.workflows) {
        const obj = workflow.objectApiName;
        stats.objectBreakdown[obj] = (stats.objectBreakdown[obj] || 0) + 1;
      }
    }

    return stats;
  }
}