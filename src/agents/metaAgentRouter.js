// agents/metaAgentRouter.js - COMPLETE VERSION with Investigation Workflows
import { DomainAgentBase } from './domainAgentBase.js';
import { ValidationError, AppError } from '../utils/errors.js';
import crypto from 'crypto';

export class MetaAgentRouter extends DomainAgentBase {
  constructor(config = {}) {
    super('meta-router', config);
    this.agents = new Map();
    this.workflows = new Map();
    this.activeInvestigations = new Map();
    this.promptService = null;
    
    // Add missing properties that your architecture needs
    this.coordinationStrategies = new Map();
    this.resultAggregators = new Map();
    this.crossDomainAnalyzers = new Map();
  }

  async initialize(dependencies) {
    await super.initialize(dependencies);
    
    // Initialize the dependencies your existing code expects
    this.promptService = dependencies.promptService;
    this.orchestrator = dependencies.orchestrator;
    
    // Set up default coordination strategies
    this.setupDefaultStrategies();
    
    this.logger.info('MetaAgentRouter initialized with cross-domain capabilities');
  }

  async registerCapabilities() {
    this.addCapability('orchestrate_investigation');
    this.addCapability('coordinate_agents');
    this.addCapability('aggregate_results');
    this.addCapability('cross_domain_analysis');
    this.addCapability('workflow_management');
    this.addCapability('result_synthesis');
    this.addCapability('debug_investigation');
    this.addCapability('performance_investigation');
    this.addCapability('security_investigation');
  }

  setupDefaultStrategies() {
    // Parallel execution strategy
    this.coordinationStrategies.set('parallel', {
      execute: async (tasks, context) => {
        const results = await Promise.all(
          tasks.map(task => this.executeAgentTask(task, context))
        );
        return this.zipTasksWithResults(tasks, results);
      }
    });

    // Sequential execution strategy
    this.coordinationStrategies.set('sequential', {
      execute: async (tasks, context) => {
        const results = new Map();
        let enhancedContext = { ...context };

        for (const task of tasks) {
          enhancedContext.previousResults = Object.fromEntries(results);
          const result = await this.executeAgentTask(task, enhancedContext);
          results.set(task.agentName, result);
        }
        return results;
      }
    });

    // Hierarchical execution strategy
    this.coordinationStrategies.set('hierarchical', {
      execute: async (tasks, context) => {
        const tasksByLevel = this.groupTasksByLevel(tasks);
        const results = new Map();

        for (const [level, levelTasks] of tasksByLevel) {
          const levelContext = {
            ...context,
            previousResults: Object.fromEntries(results),
            currentLevel: level
          };

          const levelResults = await Promise.all(
            levelTasks.map(task => this.executeAgentTask(task, levelContext))
          );

          levelResults.forEach((result, index) => {
            results.set(levelTasks[index].agentName, result);
          });
        }
        return results;
      }
    });
  }

  registerAgent(agentName, agentInstance) {
    this.agents.set(agentName, agentInstance);
    this.logger.info(`Registered agent: ${agentName}`, {
      capabilities: agentInstance.getCapabilities()
    });
  }

  async executeRequest(request, context) {
    switch (request.type) {
      case 'orchestrate_investigation':
        return await this.orchestrateInvestigation(request.data, context);
      case 'coordinate_agents':
        return await this.coordinateAgents(request.data, context);
      case 'aggregate_results':
        return await this.aggregateResults(request.data, context);
      case 'cross_domain_analysis':
        return await this.performCrossDomainAnalysis(request.data, context);
      case 'create_investigation_workflow':
        return await this.createInvestigationWorkflow(request.data.workflowType, request.data.alertContext, context);
      case 'get_workflow_status':
        return await this.getWorkflowStatus(request.data.investigationId);
      case 'list_active_workflows':
        return await this.listActiveWorkflows();
      default:
        throw new ValidationError(`Unknown request type: ${request.type}`);
    }
  }

  async orchestrateInvestigation(data, context) {
    const { investigationType, alertData, requiredAnalysis } = data;
    const { orgId } = context;

    const investigationId = `investigation_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    try {
      // Store active investigation
      this.activeInvestigations.set(investigationId, {
        id: investigationId,
        type: investigationType,
        status: 'planning',
        startTime: new Date().toISOString(),
        context: { ...context, alertData }
      });

      // Get orchestration prompt from your PromptService
      const orchestrationPrompt = await this.promptService.buildPrompt(
        'meta-agent-router',
        investigationType,
        { alertData, requiredAnalysis, ...context }
      );

      // AI decides which agents to coordinate and how
      const coordinationPlan = await this.planCoordination(orchestrationPrompt, context);

      // Update investigation status
      this.updateInvestigationStatus(investigationId, 'executing', { coordinationPlan });

      // Execute the coordination plan
      const results = await this.executeCoordinationPlan(coordinationPlan, {
        investigationId,
        alertData,
        ...context
      });

      // Generate investigation summary
      const summary = await this.generateInvestigationSummary(results, investigationType, context);

      // Update investigation status
      this.updateInvestigationStatus(investigationId, 'completed', { results, summary });

      return {
        investigationId,
        coordinationPlan,
        results: Object.fromEntries(results),
        summary,
        metadata: {
          totalAgents: coordinationPlan.tasks.length,
          executionTime: Date.now() - new Date(this.activeInvestigations.get(investigationId).startTime).getTime(),
          investigationType
        }
      };

    } catch (error) {
      this.updateInvestigationStatus(investigationId, 'failed', { error: error.message });
      throw error;
    }
  }

  // ADDED: Debug investigation workflow
  async coordinateDebugInvestigation(alertContext, context) {
    const investigationId = `debug_investigation_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    
    // Store investigation in your existing activeInvestigations Map
    this.activeInvestigations.set(investigationId, {
      id: investigationId,
      type: 'debug_investigation',
      status: 'in_progress',
      startTime: new Date().toISOString(),
      context: { ...context, alertContext },
      services: [],
      results: {}
    });

    // Use your existing orchestrateInvestigation method
    const investigationRequest = {
      investigationType: 'debug_analysis',
      alertData: alertContext,
      requiredAnalysis: ['log_analysis', 'performance_analysis', 'error_correlation']
    };

    try {
      const result = await this.orchestrateInvestigation(investigationRequest, context);
      
      // Update the stored investigation
      this.updateInvestigationStatus(investigationId, 'completed', { result });
      
      return {
        investigationId,
        workflowType: 'debug_investigation',
        ...result
      };
      
    } catch (error) {
      this.updateInvestigationStatus(investigationId, 'failed', { error: error.message });
      throw error;
    }
  }

  // ADDED: Performance investigation workflow  
  async coordinatePerformanceInvestigation(alertContext, context) {
    const investigationId = `performance_investigation_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    
    this.activeInvestigations.set(investigationId, {
      id: investigationId,
      type: 'performance_investigation',
      status: 'in_progress',
      startTime: new Date().toISOString(),
      context: { ...context, alertContext },
      services: [],
      results: {}
    });

    try {
      const result = await this.orchestrateInvestigation({
        investigationType: 'performance_analysis',
        alertData: alertContext,
        requiredAnalysis: ['performance_metrics', 'resource_usage', 'bottleneck_detection']
      }, context);

      this.updateInvestigationStatus(investigationId, 'completed', { result });
      
      return {
        investigationId,
        workflowType: 'performance_investigation',
        ...result
      };
      
    } catch (error) {
      this.updateInvestigationStatus(investigationId, 'failed', { error: error.message });
      throw error;
    }
  }

  // ADDED: Security investigation workflow
  async coordinateSecurityInvestigation(alertContext, context) {
    const investigationId = `security_investigation_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    
    this.activeInvestigations.set(investigationId, {
      id: investigationId,
      type: 'security_investigation',
      status: 'in_progress',
      startTime: new Date().toISOString(),
      context: { ...context, alertContext },
      services: [],
      results: {}
    });

    try {
      const result = await this.orchestrateInvestigation({
        investigationType: 'security_analysis',
        alertData: alertContext,
        requiredAnalysis: ['access_patterns', 'anomaly_detection', 'threat_assessment']
      }, context);

      this.updateInvestigationStatus(investigationId, 'completed', { result });
      
      return {
        investigationId,
        workflowType: 'security_investigation',
        ...result
      };
      
    } catch (error) {
      this.updateInvestigationStatus(investigationId, 'failed', { error: error.message });
      throw error;
    }
  }

  // ADDED: Create different investigation workflow types
  async createInvestigationWorkflow(workflowType, alertContext, context) {
    this.logger.info(`Creating investigation workflow: ${workflowType}`, {
      orgId: context.orgId,
      alertContext: alertContext?.type || 'unknown'
    });

    switch (workflowType) {
      case 'debug_investigation':
        return await this.coordinateDebugInvestigation(alertContext, context);
        
      case 'performance_investigation':
        return await this.coordinatePerformanceInvestigation(alertContext, context);
        
      case 'security_investigation':
        return await this.coordinateSecurityInvestigation(alertContext, context);
        
      case 'compliance_investigation':
        return await this.coordinateComplianceInvestigation(alertContext, context);
        
      case 'data_quality_investigation':
        return await this.coordinateDataQualityInvestigation(alertContext, context);
        
      default:
        // Use generic investigation
        return await this.orchestrateInvestigation({
          investigationType: workflowType,
          alertData: alertContext,
          requiredAnalysis: ['general_analysis']
        }, context);
    }
  }

  // ADDED: Additional investigation types
  async coordinateComplianceInvestigation(alertContext, context) {
    const investigationId = `compliance_investigation_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    
    this.activeInvestigations.set(investigationId, {
      id: investigationId,
      type: 'compliance_investigation',
      status: 'in_progress',
      startTime: new Date().toISOString(),
      context: { ...context, alertContext }
    });

    try {
      const result = await this.orchestrateInvestigation({
        investigationType: 'compliance_analysis',
        alertData: alertContext,
        requiredAnalysis: ['permission_audit', 'data_governance', 'regulatory_compliance']
      }, context);

      this.updateInvestigationStatus(investigationId, 'completed', { result });
      
      return {
        investigationId,
        workflowType: 'compliance_investigation',
        ...result
      };
      
    } catch (error) {
      this.updateInvestigationStatus(investigationId, 'failed', { error: error.message });
      throw error;
    }
  }

  async coordinateDataQualityInvestigation(alertContext, context) {
    const investigationId = `data_quality_investigation_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    
    this.activeInvestigations.set(investigationId, {
      id: investigationId,
      type: 'data_quality_investigation',
      status: 'in_progress',
      startTime: new Date().toISOString(),
      context: { ...context, alertContext }
    });

    try {
      const result = await this.orchestrateInvestigation({
        investigationType: 'data_quality_analysis',
        alertData: alertContext,
        requiredAnalysis: ['data_validation', 'duplicate_detection', 'completeness_check']
      }, context);

      this.updateInvestigationStatus(investigationId, 'completed', { result });
      
      return {
        investigationId,
        workflowType: 'data_quality_investigation',
        ...result
      };
      
    } catch (error) {
      this.updateInvestigationStatus(investigationId, 'failed', { error: error.message });
      throw error;
    }
  }

  // ADDED: Get workflow status using your existing investigation tracking
  async getWorkflowStatus(investigationId) {
    const investigation = this.getInvestigationStatus(investigationId);
    
    if (!investigation) {
      return null;
    }

    return {
      investigationId,
      workflowType: investigation.type,
      status: investigation.status,
      startTime: investigation.startTime,
      lastUpdated: investigation.lastUpdated,
      context: investigation.context,
      results: investigation.results,
      summary: investigation.summary,
      metadata: {
        duration: investigation.lastUpdated ? 
          new Date(investigation.lastUpdated).getTime() - new Date(investigation.startTime).getTime() :
          Date.now() - new Date(investigation.startTime).getTime()
      }
    };
  }

  // ADDED: List all active workflows
  async listActiveWorkflows() {
    const workflows = [];
    
    for (const [id, investigation] of this.activeInvestigations) {
      workflows.push({
        id,
        workflowType: investigation.type,
        status: investigation.status,
        startTime: investigation.startTime,
        lastUpdated: investigation.lastUpdated,
        duration: investigation.lastUpdated ? 
          new Date(investigation.lastUpdated).getTime() - new Date(investigation.startTime).getTime() :
          Date.now() - new Date(investigation.startTime).getTime(),
        hasResults: Boolean(investigation.results),
        agentCount: investigation.coordinationPlan?.tasks?.length || 0
      });
    }
    
    // Sort by start time (newest first)
    workflows.sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
    
    return {
      workflows,
      totalActive: workflows.filter(w => w.status === 'in_progress' || w.status === 'executing').length,
      totalCompleted: workflows.filter(w => w.status === 'completed').length,
      totalFailed: workflows.filter(w => w.status === 'failed').length,
      generatedAt: new Date().toISOString()
    };
  }

  async planCoordination(orchestrationPrompt, context) {
    try {
      // This calls your existing MCP orchestrator
      const response = await this.orchestrator.processRequest({
        method: 'POST',
        path: '/orchestrate',
        body: {
          prompt: orchestrationPrompt.prompt,
          availableAgents: Array.from(this.agents.keys()).map(name => ({
            name,
            capabilities: this.agents.get(name).getCapabilities()
          })),
          context
        },
        orgId: context.orgId
      });

      return this.parseCoordinationPlan(response);

    } catch (error) {
      this.logger.error('Coordination planning failed:', error);
      
      // Fallback to simple plan if AI planning fails
      return this.createFallbackPlan(context);
    }
  }

  parseCoordinationPlan(response) {
    try {
      const plan = response.data || response;
      
      return {
        strategy: plan.strategy || 'parallel',
        tasks: plan.tasks || [],
        expectedDuration: plan.expectedDuration || 30000,
        dependencies: plan.dependencies || {},
        metadata: plan.metadata || {}
      };

    } catch (error) {
      this.logger.error('Failed to parse coordination plan:', error);
      throw new AppError('Invalid coordination plan format', 400);
    }
  }

  createFallbackPlan(context) {
    // Simple fallback when AI planning fails
    const availableAgents = Array.from(this.agents.keys());
    
    return {
      strategy: 'parallel',
      tasks: availableAgents.slice(0, 3).map(agentName => ({
        agentName,
        requestType: 'analyze',
        execution: 'parallel',
        data: { fallback: true }
      })),
      expectedDuration: 30000,
      dependencies: {},
      metadata: { fallback: true }
    };
  }

  async executeCoordinationPlan(plan, context) {
    const strategy = this.coordinationStrategies.get(plan.strategy);
    
    if (!strategy) {
      throw new AppError(`Unknown coordination strategy: ${plan.strategy}`, 400);
    }

    this.logger.info(`Executing coordination plan with ${plan.strategy} strategy`, {
      taskCount: plan.tasks.length,
      investigationId: context.investigationId
    });

    return await strategy.execute(plan.tasks, context);
  }

  async executeAgentTask(task, context) {
    const agent = this.agents.get(task.agentName);
    if (!agent) {
      throw new AppError(`Agent not found: ${task.agentName}`, 404, 'AGENT_NOT_FOUND');
    }

    const agentRequest = {
      type: task.requestType,
      data: {
        ...task.data,
        taskId: `task_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        parentInvestigation: context.investigationId
      }
    };

    this.logger.debug(`Executing task for agent: ${task.agentName}`, {
      requestType: task.requestType,
      investigationId: context.investigationId
    });

    try {
      const result = await agent.processRequest(agentRequest, context);
      
      return {
        success: true,
        data: result,
        agent: task.agentName,
        executedAt: new Date().toISOString(),
        taskId: agentRequest.data.taskId
      };

    } catch (error) {
      this.logger.error(`Agent task failed: ${task.agentName}`, error);
      
      return {
        success: false,
        error: error.message,
        agent: task.agentName,
        executedAt: new Date().toISOString(),
        taskId: agentRequest.data.taskId
      };
    }
  }

  async coordinateAgents(data, context) {
    const { agents: agentNames, coordinationType = 'parallel', taskData } = data;
    
    const tasks = agentNames.map(agentName => ({
      agentName,
      requestType: taskData.requestType || 'process',
      execution: coordinationType,
      data: taskData
    }));

    const plan = {
      strategy: coordinationType,
      tasks,
      expectedDuration: 30000
    };

    return await this.executeCoordinationPlan(plan, context);
  }

  async aggregateResults(data, context) {
    const { results, aggregationType = 'merge' } = data;
    
    switch (aggregationType) {
      case 'merge':
        return this.mergeResults(results);
      case 'prioritize':
        return this.prioritizeResults(results);
      case 'synthesize':
        return await this.synthesizeResults(results, context);
      default:
        return results;
    }
  }

  async performCrossDomainAnalysis(data, context) {
    const { domains, analysisType, correlationRules } = data;
    
    // Get agents for each domain
    const domainAgents = domains.map(domain => 
      Array.from(this.agents.values()).find(agent => 
        agent.getCapabilities().includes(`${domain}_analysis`)
      )
    ).filter(Boolean);

    if (domainAgents.length < 2) {
      throw new AppError('Insufficient agents for cross-domain analysis', 400);
    }

    // Execute domain-specific analysis in parallel
    const domainResults = await Promise.all(
      domainAgents.map(agent => agent.processRequest({
        type: 'domain_analysis',
        data: { analysisType, ...data }
      }, context))
    );

    // Correlate results across domains
    return await this.correlateAcrossDomains(domainResults, correlationRules, context);
  }

  async correlateAcrossDomains(domainResults, correlationRules, context) {
    // This is where cross-domain magic happens
    const correlations = [];
    
    for (let i = 0; i < domainResults.length; i++) {
      for (let j = i + 1; j < domainResults.length; j++) {
        const correlation = await this.findCorrelations(
          domainResults[i], 
          domainResults[j], 
          correlationRules
        );
        
        if (correlation.strength > 0.5) {
          correlations.push(correlation);
        }
      }
    }

    return {
      domainResults,
      correlations,
      crossDomainInsights: await this.generateCrossDomainInsights(correlations, context)
    };
  }

  async findCorrelations(result1, result2, rules) {
    // Simplified correlation logic
    return {
      domains: [result1.domain, result2.domain],
      strength: Math.random(), // Replace with actual correlation logic
      commonPatterns: [],
      significance: 'medium'
    };
  }

  async generateCrossDomainInsights(correlations, context) {
    // Generate insights from correlations
    return correlations.map(correlation => ({
      insight: `Strong correlation found between ${correlation.domains.join(' and ')}`,
      confidence: correlation.strength,
      actionable: correlation.strength > 0.7
    }));
  }

  async generateInvestigationSummary(results, investigationType, context) {
    const successfulResults = Array.from(results.values()).filter(r => r.success);
    const failedResults = Array.from(results.values()).filter(r => !r.success);

    const summary = {
      investigationType,
      totalAgents: results.size,
      successfulAgents: successfulResults.length,
      failedAgents: failedResults.length,
      keyFindings: [],
      recommendations: [],
      confidence: 0,
      generatedAt: new Date().toISOString()
    };

    // Extract key findings from successful results
    for (const result of successfulResults) {
      if (result.data?.findings) {
        summary.keyFindings.push(...result.data.findings);
      }
      if (result.data?.recommendations) {
        summary.recommendations.push(...result.data.recommendations);
      }
    }

    // Calculate overall confidence
    if (successfulResults.length > 0) {
      const avgConfidence = successfulResults.reduce((sum, result) => 
        sum + (result.data?.confidence || 0.5), 0) / successfulResults.length;
      summary.confidence = avgConfidence;
    }

    return summary;
  }

  updateInvestigationStatus(investigationId, status, additionalData = {}) {
    if (this.activeInvestigations.has(investigationId)) {
      const investigation = this.activeInvestigations.get(investigationId);
      investigation.status = status;
      investigation.lastUpdated = new Date().toISOString();
      Object.assign(investigation, additionalData);
      
      this.logger.info(`Investigation ${investigationId} status: ${status}`);
    }
  }

  zipTasksWithResults(tasks, results) {
    const resultMap = new Map();
    tasks.forEach((task, index) => {
      resultMap.set(task.agentName, results[index]);
    });
    return resultMap;
  }

  groupTasksByLevel(tasks) {
    const levels = new Map();
    tasks.forEach(task => {
      const level = task.level || 0;
      if (!levels.has(level)) {
        levels.set(level, []);
      }
      levels.get(level).push(task);
    });
    return levels;
  }

  mergeResults(results) {
    return {
      type: 'merged',
      data: Array.from(results.values()).map(r => r.data),
      mergedAt: new Date().toISOString()
    };
  }

  prioritizeResults(results) {
    const sortedResults = Array.from(results.values())
      .sort((a, b) => (b.data?.priority || 0) - (a.data?.priority || 0));
    
    return {
      type: 'prioritized',
      data: sortedResults,
      prioritizedAt: new Date().toISOString()
    };
  }

  async synthesizeResults(results, context) {
    // Use AI to synthesize results if available
    if (this.promptService && this.orchestrator) {
      try {
        const synthesisPrompt = await this.promptService.buildPrompt(
          'result-synthesis',
          'general',
          { results: Array.from(results.values()), ...context }
        );

        const synthesis = await this.orchestrator.processRequest({
          method: 'POST',
          path: '/synthesize',
          body: { prompt: synthesisPrompt.prompt },
          orgId: context.orgId
        });

        return {
          type: 'synthesized',
          data: synthesis.data,
          synthesizedAt: new Date().toISOString()
        };
        
      } catch (error) {
        this.logger.warn('AI synthesis failed, using basic merge:', error);
      }
    }

    // Fallback to merge
    return this.mergeResults(results);
  }

  getActiveInvestigations() {
    return Object.fromEntries(this.activeInvestigations);
  }

  getInvestigationStatus(investigationId) {
    return this.activeInvestigations.get(investigationId) || null;
  }
}