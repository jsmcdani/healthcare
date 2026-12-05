/**
 * Workflow Conversion Analytics Service
 * Provides deep analysis, pattern recognition, and coalescing capabilities for workflow optimization
 */

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import { cachedLLMCall } from '../utils/cachedLLM.js';

export class WorkflowConversionAnalytics {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('WorkflowConversionAnalytics');
    this.promptService = orchestrator?.promptService;
    this.llmService = orchestrator?.llmService;
    this.db = orchestrator?.arango?.db;
    this.cache = orchestrator?.cache;

    // Analysis thresholds
    this.thresholds = {
      similarityScore: 0.7,      // 70% similarity for coalescing
      redundancyScore: 0.8,      // 80% match for redundancy
      complexityHigh: 10,        // High complexity threshold
      consolidationMinimum: 3    // Minimum workflows to consider consolidation
    };
  }

  async initialize() {
    this.logger.info('Initializing WorkflowConversionAnalytics service');

    // Refresh database reference in case it wasn't available during construction
    if (!this.db && this.orchestrator?.arango?.db) {
      this.db = this.orchestrator.arango.db;
    }

    // Ensure database collections exist
    if (this.db) {
      try {
        // Create workflow_analysis_results collection if it doesn't exist
        try {
          await this.db.collection('workflow_analysis_results').create();
          this.logger.info('Created workflow_analysis_results collection');
        } catch (error) {
          if (error.code === 409) {
            this.logger.debug('workflow_analysis_results collection already exists');
          } else {
            throw error;
          }
        }

        // Create workflow_coalescing_results collection if it doesn't exist
        try {
          await this.db.collection('workflow_coalescing_results').create();
          this.logger.info('Created workflow_coalescing_results collection');
        } catch (error) {
          if (error.code === 409) {
            this.logger.debug('workflow_coalescing_results collection already exists');
          } else {
            throw error;
          }
        }
      } catch (error) {
        this.logger.error('Failed to initialize database collections:', error);
      }
    } else {
      this.logger.warn('Database not available - analytics will not be persisted');
    }
  }

  /**
   * Perform cross-object analysis on all workflows
   */
  async analyzeCrossObjectPatterns(workflowData) {
    this.logger.info('Starting cross-object workflow analysis', {
      totalWorkflows: workflowData?.length || 0
    });

    try {
      // Prepare workflow data for analysis
      const analysisData = this.prepareAnalysisData(workflowData);

      // Get the analysis prompt using the same pattern as EnhancedWorkflowTransformationService
      console.log('🔍 LOADING PROMPT...');
      const promptResult = await this.promptService.getPromptForService(
        'WorkflowOrchestrationService',
        'cross-object-analysis',
        'auto',
        { workflowData: JSON.stringify(analysisData, null, 2) }
      );

      console.log('🔍 PROMPT LOADED:', !!promptResult, typeof promptResult);

      const systemPrompt = promptResult.systemPrompt;
      const userPrompt = promptResult.userPrompt || promptResult.prompt;

      console.log('🔍 SYSTEM PROMPT:', typeof systemPrompt, systemPrompt?.substring?.(0, 100));
      console.log('🔍 USER PROMPT:', typeof userPrompt, userPrompt?.substring?.(0, 100));

      // Use cachedLLMCall with recipe-scoped caching for workflow analysis
      console.log('🔍 CALLING LLM VIA CACHED PATTERN...');
      const orgId = this.orchestrator.orgId || 'system';
      const analysisResult = await cachedLLMCall(
        this.orchestrator,
        this.cache,
        orgId,
        systemPrompt,
        userPrompt,
        {
          temperature: 0.3,
          maxTokens: 4000,
          cachePrefix: 'workflow-conversion:cross-object-analysis',  // Recipe-scoped cache
          cacheTTL: 3600  // 1 hour cache for workflow analysis
        }
      );
      console.log('🔍 LLM CALL COMPLETED:', !!analysisResult);

      // Extract analysis response - cachedLLMCall returns parsed result directly
      const analysisResponse = typeof analysisResult === 'string' ? analysisResult :
                               analysisResult?.response || analysisResult?.data || analysisResult;

      console.log('🔍 ANALYSIS RESPONSE TYPE:', typeof analysisResponse);
      console.log('🔍 ANALYSIS RESPONSE CONTENT:', analysisResponse?.substring?.(0, 200));

      if (!analysisResponse) {
        console.log('🔍 FULL LLM RESULT FOR DEBUG:', JSON.stringify(analysisResult, null, 2));
        throw new AppError('Cross-object analysis returned empty response', 500, 'ANALYSIS_FAILED');
      }

      // Debug: Log the actual response to understand what we got
      console.log('🔍 LLM RESPONSE TYPE:', typeof analysisResponse);
      console.log('🔍 LLM RESPONSE LENGTH:', analysisResponse?.length || 'N/A');
      console.log('🔍 LLM RESPONSE PREVIEW:', analysisResponse?.substring?.(0, 500) || analysisResponse);

      // Return the actual LLM analysis results - this is what the user expects
      let llmAnalysis;
      try {
        llmAnalysis = this.parseAnalysisResult(analysisResponse);
      } catch (parseError) {
        // If parsing fails, return raw response so we can see what the LLM actually returned
        llmAnalysis = {
          rawLLMResponse: analysisResponse,
          parseError: parseError.message,
          note: "LLM responded but parsing failed - showing raw response"
        };
      }

      const normalizedAnalysis = this.normalizeAnalysisStructure(llmAnalysis, workflowData);

      return {
        success: true,
        analysis: normalizedAnalysis,
        metadata: {
          totalWorkflows: workflowData.length,
          objectsAnalyzed: [...new Set(workflowData.map(wf => wf.objectApiName))],
          timestamp: new Date().toISOString(),
          source: "AI_POWERED_ANALYSIS"
        }
      };

    } catch (error) {
      this.logger.error('Cross-object analysis failed', error);
      throw error;
    }
  }

  /**
   * Coalesce similar workflows into consolidated Flows
   */
  async coalesceWorkflows(workflowGroup, options = {}) {
    this.logger.info('Coalescing similar workflows', {
      workflowCount: workflowGroup?.length || 0,
      strategy: options.strategy || 'auto'
    });

    try {
      // Validate coalescing feasibility
      const feasibility = this.assessCoalescingFeasibility(workflowGroup);

      if (feasibility.score < 0.5) {
        return {
          success: false,
          reason: 'Workflows too dissimilar for coalescing',
          feasibility
        };
      }

      // Get coalescing prompt using the same pattern
      const promptResult = await this.promptService.getPromptForService(
        'WorkflowOrchestrationService',
        'coalesce-workflows',
        'auto',
        { workflowRules: JSON.stringify(workflowGroup, null, 2) }
      );

      const systemPrompt = promptResult.systemPrompt;
      const userPrompt = promptResult.userPrompt || promptResult.prompt;

      // Use cachedLLMCall with recipe-scoped caching for workflow coalescing
      const orgId = this.orchestrator.orgId || 'system';
      const coalescingResult = await cachedLLMCall(
        this.orchestrator,
        this.cache,
        orgId,
        systemPrompt,
        userPrompt,
        {
          temperature: 0.2,
          maxTokens: 4000,
          cachePrefix: 'workflow-conversion:coalesce',  // Recipe-scoped cache
          cacheTTL: 1800  // 30 min cache for coalescing
        }
      );

      // Extract coalescing response - cachedLLMCall returns parsed result directly
      const coalescingResponse = typeof coalescingResult === 'string' ? coalescingResult :
                                 coalescingResult?.response || coalescingResult?.data || coalescingResult;

      if (!coalescingResponse) {
        throw new AppError('Workflow coalescing returned empty response', 500, 'COALESCING_FAILED');
      }

      const coalescedFlow = this.parseCoalescingResult(coalescingResponse);

      // Generate Flow XML if requested
      if (options.generateXml) {
        coalescedFlow.flowXml = await this.generateConsolidatedFlowXml(coalescedFlow);
      }

      // Store coalescing results
      await this.storeCoalescingResults(coalescedFlow);

      return {
        success: true,
        coalescedFlow,
        feasibility,
        benefits: coalescedFlow.benefits,
        implementation: coalescedFlow.implementation
      };

    } catch (error) {
      this.logger.error('Workflow coalescing failed', error);
      throw error;
    }
  }

  /**
   * Generate optimization recommendations based on analysis
   */
  async generateOptimizationRecommendations(analysisResults) {
    this.logger.info('Generating optimization recommendations');

    const recommendations = [];

    // Quick wins - simple consolidations
    if (analysisResults.redundancies?.length > 0) {
      recommendations.push({
        priority: 'HIGH',
        category: 'Quick Win',
        title: 'Eliminate Redundant Workflows',
        description: `Remove ${analysisResults.redundancies.length} duplicate workflows`,
        effort: 'LOW',
        impact: 'HIGH',
        steps: analysisResults.redundancies.map(r => ({
          action: 'Deactivate',
          target: r.workflows.slice(1), // Keep first, deactivate rest
          reason: r.type
        }))
      });
    }

    // Object-level consolidations
    if (analysisResults.objectAnalysis) {
      Object.entries(analysisResults.objectAnalysis).forEach(([object, analysis]) => {
        if (analysis.consolidationOpportunities > this.thresholds.consolidationMinimum) {
          recommendations.push({
            priority: 'MEDIUM',
            category: 'Object Consolidation',
            title: `Consolidate ${object} workflows`,
            description: `Reduce ${analysis.workflowCount} workflows to ${analysis.recommendedFlows} Flows`,
            effort: 'MODERATE',
            impact: 'HIGH',
            expectedReduction: `${Math.round((1 - analysis.recommendedFlows / analysis.workflowCount) * 100)}%`
          });
        }
      });
    }

    // Cross-object orchestrations
    if (analysisResults.crossObjectPatterns?.length > 0) {
      analysisResults.crossObjectPatterns.forEach(pattern => {
        recommendations.push({
          priority: 'LOW',
          category: 'Advanced Optimization',
          title: pattern.pattern,
          description: pattern.description,
          effort: 'HIGH',
          impact: 'MODERATE',
          objects: pattern.objects,
          recommendation: pattern.recommendation
        });
      });
    }

    return recommendations;
  }

  /**
   * Batch analyze multiple workflows
   */
  async batchAnalyzeWorkflows(workflows, options = {}) {
    this.logger.info('Starting batch workflow analysis', {
      workflowCount: workflows.length,
      batchSize: options.batchSize || 10
    });

    const batchSize = options.batchSize || 10;
    const results = [];

    try {
      // Process in batches to avoid overwhelming the system
      for (let i = 0; i < workflows.length; i += batchSize) {
        const batch = workflows.slice(i, i + batchSize);

        const batchResults = await Promise.all(
          batch.map(workflow => this.analyzeWorkflowComplexity(workflow))
        );

        results.push(...batchResults);

        // Update progress if callback provided
        if (options.onProgress) {
          options.onProgress({
            processed: Math.min(i + batchSize, workflows.length),
            total: workflows.length,
            percentage: Math.round(((i + batchSize) / workflows.length) * 100)
          });
        }
      }

      // Aggregate results
      const aggregated = this.aggregateBatchResults(results);

      return {
        success: true,
        individualResults: results,
        aggregate: aggregated,
        recommendations: await this.generateOptimizationRecommendations(aggregated)
      };

    } catch (error) {
      this.logger.error('Batch analysis failed', error);
      throw error;
    }
  }

  // Helper Methods

  groupWorkflowsByObject(workflowData) {
    const grouped = {};
    workflowData.forEach(wf => {
      if (!grouped[wf.objectApiName]) {
        grouped[wf.objectApiName] = [];
      }
      grouped[wf.objectApiName].push({
        name: wf.name,
        active: wf.active,
        triggerType: wf.metadata?.triggerType || 'unknown'
      });
    });
    return grouped;
  }

  prepareAnalysisData(workflowData) {
    // Structure workflow data for analysis
    return workflowData.map(wf => ({
      id: wf.workflowId || wf._key,
      name: wf.name,
      object: wf.objectApiName,
      active: wf.active,
      triggerType: wf.metadata?.triggerType,
      criteria: {
        formula: wf.metadata?.metadata?.formula,
        criteriaItems: wf.metadata?.metadata?.criteriaItems,
        booleanFilter: wf.metadata?.metadata?.booleanFilter
      },
      actions: {
        fieldUpdates: wf.metadata?.actions?.filter(a => a.type === 'FieldUpdate'),
        emailAlerts: wf.metadata?.actions?.filter(a => a.type === 'EmailAlert'),
        tasks: wf.metadata?.actions?.filter(a => a.type === 'Task'),
        outboundMessages: wf.metadata?.actions?.filter(a => a.type === 'OutboundMessage')
      },
      timeTriggers: wf.metadata?.metadata?.workflowTimeTriggers
    }));
  }

  parseAnalysisResult(llmResponse) {
    try {
      // Handle both string and object responses
      const result = typeof llmResponse === 'string' ?
        JSON.parse(llmResponse) : llmResponse;

      // Extract from various response formats
      return result.response || result.data || result;
    } catch (error) {
      this.logger.warn('Failed to parse analysis result, using raw response', error);
      return llmResponse;
    }
  }

  parseCoalescingResult(llmResponse) {
    try {
      const result = typeof llmResponse === 'string' ?
        JSON.parse(llmResponse) : llmResponse;

      return result.response || result.data || result;
    } catch (error) {
      this.logger.warn('Failed to parse coalescing result, using raw response', error);
      return llmResponse;
    }
  }

  assessCoalescingFeasibility(workflowGroup) {
    if (!workflowGroup || workflowGroup.length < 2) {
      return { score: 0, reason: 'Insufficient workflows for coalescing' };
    }

    let score = 1.0;
    const issues = [];

    // Check object compatibility
    const objects = [...new Set(workflowGroup.map(wf => wf.objectApiName))];
    if (objects.length > 1) {
      score -= 0.3;
      issues.push('Multiple objects involved');
    }

    // Check trigger compatibility
    const triggers = [...new Set(workflowGroup.map(wf => wf.metadata?.triggerType))];
    if (triggers.includes('onCreateOnly') && triggers.includes('onAllChanges')) {
      score -= 0.4;
      issues.push('Incompatible trigger types');
    }

    // Check for conflicting actions
    const fieldUpdateTargets = new Set();
    let hasConflicts = false;

    workflowGroup.forEach(wf => {
      wf.metadata?.actions?.forEach(action => {
        if (action.type === 'FieldUpdate') {
          if (fieldUpdateTargets.has(action.field)) {
            hasConflicts = true;
          }
          fieldUpdateTargets.add(action.field);
        }
      });
    });

    if (hasConflicts) {
      score -= 0.2;
      issues.push('Potential field update conflicts');
    }

    return {
      score: Math.max(0, score),
      feasible: score >= 0.5,
      issues
    };
  }

  normalizeAnalysisStructure(analysis, workflowData = []) {
    let normalized = analysis;

    if (!normalized || typeof normalized !== 'object' || Array.isArray(normalized)) {
      normalized = {
        rawNarrative: normalized
      };
    } else {
      normalized = { ...normalized };
    }

    const { summary, details } = this.buildActionTypeAnalysis(workflowData);

    if (!normalized.patternAnalysis) {
      normalized.patternAnalysis = {};
    }

    if (!normalized.patternAnalysis.actionTypeAnalysis) {
      normalized.patternAnalysis.actionTypeAnalysis = summary;
    }

    if (this.isRecommendationsEmpty(normalized.consolidationRecommendations)) {
      normalized.consolidationRecommendations = this.buildConsolidationRecommendations(details);
    }

    if (!Array.isArray(normalized.redundancies)) {
      normalized.redundancies = [];
    }

    return normalized;
  }

  isRecommendationsEmpty(recommendations) {
    if (!recommendations) return true;
    const {
      highPriorityGroups = [],
      mediumPriorityGroups = [],
      lowPriorityGroups = []
    } = recommendations;

    return highPriorityGroups.length === 0 &&
           mediumPriorityGroups.length === 0 &&
           lowPriorityGroups.length === 0;
  }

  buildActionTypeAnalysis(workflowData = []) {
    const summary = {
      fieldUpdateWorkflows: { count: 0, objects: [], commonPatterns: [] },
      emailAlertWorkflows: { count: 0, objects: [], commonPatterns: [] },
      taskCreationWorkflows: { count: 0, objects: [], commonPatterns: [] },
      outboundMessageWorkflows: { count: 0, objects: [], commonPatterns: [] },
      mixedActionWorkflows: { count: 0, objects: [], separationRecommendations: [] },
      noActionWorkflows: { count: 0, objects: [], notes: [] }
    };

    const detailTemplate = () => ({ workflows: [], objects: new Set(), actionTypes: new Set() });

    const details = {
      FieldUpdate: detailTemplate(),
      EmailAlert: detailTemplate(),
      Task: detailTemplate(),
      OutboundMessage: detailTemplate(),
      Mixed: detailTemplate(),
      None: detailTemplate()
    };

    const summaryKeyMap = {
      FieldUpdate: 'fieldUpdateWorkflows',
      EmailAlert: 'emailAlertWorkflows',
      Task: 'taskCreationWorkflows',
      OutboundMessage: 'outboundMessageWorkflows',
      Mixed: 'mixedActionWorkflows',
      None: 'noActionWorkflows'
    };

    workflowData.forEach(workflow => {
      const { primaryType, actionTypes } = this.getWorkflowActionInfo(workflow);
      const detailKey = details[primaryType] ? primaryType : 'Mixed';
      const detail = details[detailKey];
      detail.workflows.push(workflow);
      const objectName = workflow.objectApiName || workflow.object || 'Unknown';
      detail.objects.add(objectName);
      actionTypes.forEach(type => detail.actionTypes.add(type));

      const summaryKey = summaryKeyMap[primaryType] || 'mixedActionWorkflows';
      const summaryEntry = summary[summaryKey];
      summaryEntry.count += 1;
      if (!summaryEntry.objects.includes(objectName)) {
        summaryEntry.objects.push(objectName);
      }
    });

    if (summary.mixedActionWorkflows.count > 0) {
      summary.mixedActionWorkflows.separationRecommendations = [
        'Review mixed-action workflows and split into distinct Flows when possible'
      ];
    }

    if (summary.noActionWorkflows.count > 0) {
      summary.noActionWorkflows.notes = [
        'No workflow actions detected; verify rule purpose before conversion'
      ];
    }

    Object.values(details).forEach(detail => {
      detail.objects = Array.from(detail.objects);
      detail.actionTypes = Array.from(detail.actionTypes);
    });

    return { summary, details };
  }

  getWorkflowActionInfo(workflow) {
    const actions = Array.isArray(workflow?.metadata?.actions)
      ? workflow.metadata.actions
      : Array.isArray(workflow?.actions) ? workflow.actions : [];

    const actionTypes = [...new Set(actions
      .map(action => (action.type || action.actionType || '').toString().trim())
      .filter(Boolean)
    )];

    if (actionTypes.length === 0) {
      return { primaryType: 'None', actionTypes: [] };
    }

    const normalizeType = (type) => {
      const lower = type.toLowerCase();
      if (lower.includes('fieldupdate')) return 'FieldUpdate';
      if (lower.includes('alert') || lower.includes('email')) return 'EmailAlert';
      if (lower.includes('task')) return 'Task';
      if (lower.includes('outbound')) return 'OutboundMessage';
      return type;
    };

    const normalizedTypes = actionTypes.map(normalizeType);
    const uniqueNormalized = [...new Set(normalizedTypes)];

    if (uniqueNormalized.length === 1) {
      return { primaryType: uniqueNormalized[0], actionTypes: uniqueNormalized };
    }

    return { primaryType: 'Mixed', actionTypes: uniqueNormalized };
  }

  getWorkflowIdentifier(workflow) {
    return workflow.workflowId || workflow.id || workflow.Id || workflow._key || workflow.metadata?.id || workflow.fullMetadata?.id || null;
  }

  getWorkflowName(workflow) {
    return workflow.name || workflow.Name || workflow.metadata?.name || workflow.fullMetadata?.name || this.getWorkflowIdentifier(workflow) || 'Unnamed Workflow';
  }

  buildConsolidationRecommendations(detailsMap) {
    const recommendations = {
      highPriorityGroups: [],
      mediumPriorityGroups: [],
      lowPriorityGroups: []
    };

    const priorityForType = (type) => {
      switch (type) {
        case 'FieldUpdate':
        case 'EmailAlert':
        case 'Task':
        case 'OutboundMessage':
          return 'highPriorityGroups';
        case 'Mixed':
          return 'mediumPriorityGroups';
        default:
          return 'lowPriorityGroups';
      }
    };

    Object.entries(detailsMap).forEach(([type, detail]) => {
      if (!detail.workflows || detail.workflows.length < 2) {
        return;
      }

      const workflowSummaries = detail.workflows.map(workflow => ({
        workflowId: this.getWorkflowIdentifier(workflow),
        name: this.getWorkflowName(workflow),
        reasoning: `Grouped by ${type} action type`
      })).filter(item => item.workflowId);

      if (workflowSummaries.length === 0) {
        return;
      }

      const priorityKey = priorityForType(type);
      const group = {
        groupId: `${type.toLowerCase()}-consolidation`,
        groupName: `${type} Workflow Consolidation`,
        currentWorkflows: workflowSummaries.length,
        recommendedFlows: 1,
        objects: detail.objects || [],
        actionTypes: detail.actionTypes && detail.actionTypes.length ? detail.actionTypes : [type],
        estimatedEffort: type === 'Mixed' ? 'High' : 'Medium',
        businessImpact: type === 'FieldUpdate' ? 'High' : 'Medium',
        technicalRisk: type === 'Mixed' ? 'Medium' : 'Low',
        consolidationStrategy: type === 'Mixed'
          ? 'Review mixed-action workflows and split by concern'
          : `Merge ${type} workflows into a single decision-based Flow`,
        performanceBenefit: type === 'FieldUpdate'
          ? 'Optimized DML usage and easier maintenance'
          : 'Simplified management',
        workflowsToCoalesce: workflowSummaries
      };

      recommendations[priorityKey].push(group);
    });

    return recommendations;
  }

  async storeAnalysisResults(analysisData) {
    if (!this.orchestrator.store) {
      this.logger.warn('Store service not available - cannot store analysis results');
      return false;
    }

    try {
      const orgId = analysisData.orgId || 'system';
      const document = {
        timestamp: analysisData.timestamp || new Date().toISOString(),
        sessionId: analysisData.sessionId,
        type: analysisData.type || 'analysis',
        objectType: analysisData.objectType,
        inputWorkflowCount: analysisData.inputWorkflowCount,
        outputGroupCount: analysisData.outputGroupCount,
        coalescingPlansGenerated: analysisData.coalescingPlansGenerated,
        recommendationsCount: analysisData.recommendationsCount,
        analysisData: analysisData.analysisData,
        orgId: orgId
      };

      const result = await this.orchestrator.store.saveOrgDocument(orgId, 'workflow_analysis_results', document);
      this.logger.info('🎯 PROOF: Successfully stored analysis results to database', {
        documentKey: result._key,
        type: document.type,
        objectType: document.objectType,
        inputWorkflowCount: document.inputWorkflowCount,
        outputGroupCount: document.outputGroupCount,
        coalescingPlansGenerated: document.coalescingPlansGenerated,
        timestamp: document.timestamp,
        orgId: document.orgId
      });
      console.log('🎯 DATABASE PROOF: Saved workflow analysis to collection workflow_analysis_results with key:', result._key);
      return true;
    } catch (error) {
      this.logger.error('Failed to store analysis results:', error);
      return false;
    }
  }

  async storeCoalescingResults(coalescedFlow) {
    if (!this.db) return;

    try {
      const collection = this.db.collection('workflow_coalescing_results');
      await collection.save({
        timestamp: new Date().toISOString(),
        type: 'workflow_coalescing',
        coalescedFlow,
        orgId: this.orchestrator.orgId || 'system'
      });
    } catch (error) {
      this.logger.warn('Failed to store coalescing results', error);
    }
  }

  generateInsights(analysis) {
    const insights = [];

    // Redundancy insights
    if (analysis.redundancies?.length > 5) {
      insights.push({
        type: 'redundancy',
        severity: 'HIGH',
        message: `High redundancy detected: ${analysis.redundancies.length} duplicate patterns found`,
        action: 'Immediate consolidation recommended'
      });
    }

    // Complexity insights
    if (analysis.summary?.redundancyScore > 0.6) {
      insights.push({
        type: 'complexity',
        severity: 'MEDIUM',
        message: `System complexity score: ${(analysis.summary.redundancyScore * 100).toFixed(0)}%`,
        action: 'Consider phased consolidation approach'
      });
    }

    // Cross-object insights
    if (analysis.crossObjectPatterns?.length > 10) {
      insights.push({
        type: 'architecture',
        severity: 'MEDIUM',
        message: `${analysis.crossObjectPatterns.length} cross-object patterns detected`,
        action: 'Consider implementing orchestrator Flows'
      });
    }

    return insights;
  }

  countConsolidationOpportunities(analysis) {
    let count = 0;

    if (analysis.objectAnalysis) {
      Object.values(analysis.objectAnalysis).forEach(obj => {
        count += obj.consolidationOpportunities || 0;
      });
    }

    if (analysis.consolidationPlan) {
      ['phase1', 'phase2', 'phase3'].forEach(phase => {
        if (analysis.consolidationPlan[phase]) {
          count += analysis.consolidationPlan[phase].resultingFlows || 0;
        }
      });
    }

    return count;
  }

  aggregateBatchResults(results) {
    const aggregate = {
      totalWorkflows: results.length,
      complexityDistribution: {
        simple: 0,
        moderate: 0,
        complex: 0
      },
      commonPatterns: [],
      aggregateMetrics: {
        avgComplexity: 0,
        totalActions: 0,
        totalCriteria: 0
      }
    };

    results.forEach(result => {
      // Count complexity distribution
      const complexity = result.complexity || 'simple';
      aggregate.complexityDistribution[complexity.toLowerCase()]++;

      // Aggregate metrics
      aggregate.aggregateMetrics.totalActions += result.actionCount || 0;
      aggregate.aggregateMetrics.totalCriteria += result.criteriaCount || 0;
    });

    aggregate.aggregateMetrics.avgComplexity =
      aggregate.aggregateMetrics.totalActions / results.length;

    return aggregate;
  }

  async generateConsolidatedFlowXml(coalescedFlow) {
    // This would integrate with existing Flow XML generation
    // For now, return a placeholder
    return `<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>58.0</apiVersion>
    <label>${coalescedFlow.coalescedFlow?.name || 'Consolidated Flow'}</label>
    <status>Draft</status>
    <!-- Generated consolidated Flow structure would go here -->
</Flow>`;
  }

  async analyzeWorkflowComplexity(workflow) {
    // Analyze individual workflow complexity
    const complexity = {
      workflowId: workflow.workflowId || workflow._key,
      name: workflow.name,
      actionCount: workflow.metadata?.actions?.length || 0,
      criteriaCount: workflow.metadata?.metadata?.criteriaItems?.length || 0,
      hasFormula: !!workflow.metadata?.metadata?.formula,
      hasTimeTriggers: (workflow.metadata?.metadata?.workflowTimeTriggers?.length || 0) > 0,
      complexity: 'simple'
    };

    // Calculate complexity score
    const score = complexity.actionCount +
                 (complexity.criteriaCount * 2) +
                 (complexity.hasFormula ? 3 : 0) +
                 (complexity.hasTimeTriggers ? 5 : 0);

    if (score >= this.thresholds.complexityHigh) {
      complexity.complexity = 'complex';
    } else if (score >= 5) {
      complexity.complexity = 'moderate';
    }

    return complexity;
  }
}

export default WorkflowConversionAnalytics;