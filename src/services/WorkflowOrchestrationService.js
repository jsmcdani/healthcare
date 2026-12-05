// src/services/WorkflowOrchestrationService.js - Interactive Conversational Workflows
import { Logger } from '../utils/logger.js';
import { AppError, ValidationError } from '../utils/errors.js';
import { EventEmitter } from 'events';
import path from 'path';

export class WorkflowOrchestrationService extends EventEmitter {
  constructor(orchestrator, config = {}) {
    super();
    this.logger = new Logger('WorkflowOrchestrationService');
    this.orchestrator = orchestrator;
    this.config = {
      defaultTimeout: config.timeout || 300000, // 5 minutes
      maxConcurrentWorkflows: config.maxConcurrentWorkflows || 50,
      enableAudit: config.enableAudit !== false,
      ...config
    };

    this.features = {
      reactDecisions: !!(config?.features && config.features.reactDecisions)
    };

    // Active workflow tracking
    this.activeWorkflows = new Map(); // workflowId -> workflow state
    this.workflowHistory = new Map(); // workflowId -> execution history
    this.userSessions = new Map(); // userId -> active workflow IDs

    // Service dependencies (injected by orchestrator)
    this.workflowStateManager = null;
    this.metaAgentRouter = null;
    this.promptService = null;
    this.validationService = null;
    this.llmService = null;
    this.cache = null;
    
    // LLM prompt tracing configuration
    this.enablePromptTracing = process.env.ENABLE_LLM_TRACING === 'true' || false;
    this.promptTraceBuffer = [];

    // Workflow templates and steps
    this.workflowTemplates = new Map();
    this.stepHandlers = new Map();

    this.initializeWorkflowTemplates();
    this.initializeStepHandlers();
    
    // Cache strategy mapping for different service types
    this.cacheStrategies = new Map();
  }

  // ReAct schema helper utilities (feature flag gated)
  isFeatureEnabled(name) {
    return !!(this.features && this.features[name]);
  }

  createDecisionSchema({
    stepId,
    action,
    service = 'WorkflowOrchestrationService',
    status = 'pending',
    state = {},
    options = [],
    telemetry = {}
  }) {
    return {
      stepId,
      kind: 'decision',
      service,
      action,
      status,
      state,
      options,
      telemetry
    };
  }

  createDecisionResponse(workflowState, {
    stepNumber,
    schema,
    messageType = 'decision',
    content = '',
    nextStepIndex = stepNumber,
    isComplete = false,
    allowFollowUp = true,
    agentOptions,
    timeline = {}
  }) {
    if (!schema) {
      throw new Error('Decision schema required when using schema helpers');
    }

    const options = agentOptions || schema.options?.map(option => ({
      id: option.id,
      title: option.label || option.id,
      disabled: option.disabled || false
    })) || [];

    return {
      workflowId: workflowState.workflowId,
      nextStepIndex,
      isComplete,
      currentResponse: {
        requestId: `REQ_${schema.action?.toUpperCase() || 'DECISION'}_${Date.now()}`,
        stepNumber,
        responseType: 'decision_node',
        timestamp: new Date().toISOString(),
        decisionSchema: schema,
        agentDisplay: {
          messageType,
          content,
          allowFollowUp,
          options
        },
        timelineDisplay: {
          stepTitle: timeline.stepTitle || this.formatDecisionTitle(schema),
          description: timeline.description || content,
          status: timeline.status || schema.status || 'pending'
        }
      }
    };
  }

  createExecutionResult(action, status, outputs = {}, cache = null, telemetry = {}) {
    return {
      action,
      status,
      outputs,
      cache,
      telemetry,
      timestamp: new Date().toISOString()
    };
  }

  async persistServiceMetadata(orgId, serviceType, subKey, data, {
    ttl = 7200,
    metadata = {}
  } = {}) {
    if (!orgId || !this.orchestrator?.businessServiceRegistry || !data) {
      return false;
    }

    try {
      await this.orchestrator.businessServiceRegistry.cacheServiceMetadata(orgId, serviceType, data, {
        subKey,
        ttl,
        metadata
      });
      return true;
    } catch (error) {
      this.logger.warn('Failed to persist service metadata', {
        serviceType,
        subKey,
        error: error.message
      });
      return false;
    }
  }

  async readServiceMetadata(orgId, serviceType, subKey) {
    if (!orgId || !this.orchestrator?.businessServiceRegistry) {
      return null;
    }

    try {
      const entry = await this.orchestrator.businessServiceRegistry.getCachedServiceMetadata(
        orgId,
        serviceType,
        subKey
      );
      return entry?.data || null;
    } catch (error) {
      this.logger.warn('Failed to read service metadata', {
        serviceType,
        subKey,
        error: error.message
      });
      return null;
    }
  }

  formatDecisionTitle(schema) {
    const actionTitle = schema?.action
      ? schema.action.replace(/_/g, ' ')
      : 'Decision';
    return actionTitle.charAt(0).toUpperCase() + actionTitle.slice(1);
  }

  cacheReferenceKey(serviceType, subKey = '') {
    return subKey ? `${serviceType}:${subKey}` : serviceType;
  }

  async resolveCacheAvailability(orgId, references = [], overrides = {}) {
    if (!orgId || !Array.isArray(references)) {
      return { ...overrides };
    }

    const availability = { ...overrides };

    for (const ref of references) {
      if (!ref?.service) {
        continue;
      }

      const key = this.cacheReferenceKey(ref.service, ref.subKey);
      if (availability[key] !== undefined) {
        continue;
      }

      try {
        const cached = await this.readServiceMetadata(orgId, ref.service, ref.subKey);
        availability[key] = !!cached;
      } catch (error) {
        this.logger.warn('Cache availability lookup failed', {
          serviceType: ref.service,
          subKey: ref.subKey,
          error: error.message
        });
        availability[key] = false;
      }
    }

    return availability;
  }

  guardDecisionOptionsWithAvailability(options = [], availability = {}) {
    return options.map(option => {
      const requires = option.requires || [];
      const missing = requires.filter(ref => availability[ref] !== true);

      return {
        ...option,
        disabled: option.disabled || missing.length > 0,
        missingRequirements: missing
      };
    });
  }

  decorateCacheKeys(cacheKeys = [], availability = {}) {
    return cacheKeys.map(entry => ({
      ...entry,
      available: availability[this.cacheReferenceKey(entry.service, entry.subKey)] === true
    }));
  }

  async buildDecisionSchemaWithCache({
    orgId,
    stepId,
    action,
    status,
    baseState = {},
    options = [],
    telemetry = {},
    availabilityOverrides = {}
  }) {
    const cacheKeys = baseState.cacheKeys || [];
    const availability = await this.resolveCacheAvailability(orgId, cacheKeys, availabilityOverrides);

    return this.createDecisionSchema({
      stepId,
      action,
      status,
      state: {
        ...baseState,
        cacheKeys: this.decorateCacheKeys(cacheKeys, availability),
        cacheAvailability: availability
      },
      options: this.guardDecisionOptionsWithAvailability(options, availability),
      telemetry: {
        ...telemetry,
        cacheAvailability: availability
      }
    });
  }

  async initialize() {
    this.logger.info('Initializing WorkflowOrchestrationService');

    try {
      // Define cache strategies based on service metadata requirements
      this.defineCacheStrategies();
      
      // Service dependencies will be injected by orchestrator
      this.logger.info('WorkflowOrchestrationService initialized successfully', {
        promptTracing: this.enablePromptTracing
      });
    } catch (error) {
      this.logger.error('Failed to initialize WorkflowOrchestrationService:', error);
      throw error;
    }
  }

  /**
   * Execute workflow - Start interactive conversational workflow
   * Returns initial JSON matching mock design pattern
   */
  async executeWorkflow(orgId, userId, serviceType, userInput, options = {}) {
    const startTime = Date.now();
    const workflowId = this.generateWorkflowId(serviceType);
    const sessionId = this.generateSessionId();

    this.logger.info('Starting interactive workflow', { 
      workflowId, orgId, userId, serviceType 
    });

    try {
      // Create workflow state
      const workflowState = {
        workflowId,
        sessionId,
        orgId,
        userId,
        serviceType,
        userInput,
        workflowType: this.determineWorkflowType(serviceType),
        status: 'active',
        currentStep: 1,
        totalSteps: this.estimateTotalSteps(serviceType),
        startTime: new Date().toISOString(),
        lastUpdate: new Date().toISOString(),
        stepHistory: [],
        context: { ...options }
      };

      // Store workflow state
      this.activeWorkflows.set(workflowId, workflowState);
      
      // Track user session
      if (!this.userSessions.has(userId)) {
        this.userSessions.set(userId, new Set());
      }
      this.userSessions.get(userId).add(workflowId);

      // Generate initial response matching mock pattern
      const initialResponse = await this.generateInitialResponse(workflowState);

      // Update workflow state with first step
      workflowState.stepHistory.push({
        stepNumber: 1,
        responseType: 'workflow_start',
        timestamp: new Date().toISOString(),
        response: initialResponse.currentResponse
      });

      this.emit('workflowStarted', {
        workflowId,
        orgId,
        userId,
        serviceType,
        responseTime: Date.now() - startTime
      });

      this.logger.info('Interactive workflow started successfully', {
        workflowId,
        serviceType,
        responseTime: Date.now() - startTime
      });

      return {
        success: true,
        data: initialResponse
      };

    } catch (error) {
      this.logger.error('Failed to start workflow:', error);
      
      // Cleanup on failure
      this.activeWorkflows.delete(workflowId);
      if (this.userSessions.has(userId)) {
        this.userSessions.get(userId).delete(workflowId);
      }

      throw new AppError(`Failed to start workflow: ${error.message}`, 500, 'WORKFLOW_START_FAILED');
    }
  }

  /**
   * Continue workflow - Get next step in conversational flow
   * Returns JSON matching mock pattern with timeline updates
   */
  async continueWorkflow(orgId, userId, workflowId, stepIndex, userDecision = null) {
    const startTime = Date.now();

    this.logger.info('Continuing workflow', { 
      workflowId, orgId, userId, stepIndex 
    });

    try {
      const workflowState = this.activeWorkflows.get(workflowId);
      
      if (!workflowState) {
        throw new ValidationError(`Workflow ${workflowId} not found or expired`);
      }

      if (workflowState.userId !== userId || workflowState.orgId !== orgId) {
        throw new ValidationError('Unauthorized workflow access');
      }

      // Update workflow state
      workflowState.currentStep = stepIndex;
      workflowState.lastUpdate = new Date().toISOString();

      // Generate next response based on service type and step
      const nextResponse = await this.generateNextResponse(workflowState, stepIndex, userDecision);

      // Update step history
      workflowState.stepHistory.push({
        stepNumber: stepIndex,
        responseType: nextResponse.currentResponse.responseType,
        timestamp: new Date().toISOString(),
        response: nextResponse.currentResponse,
        userDecision
      });

      // Check if workflow is complete
      if (nextResponse.isComplete) {
        await this.completeWorkflow(workflowId);
      }

      this.emit('workflowContinued', {
        workflowId,
        orgId,
        userId,
        stepIndex,
        isComplete: nextResponse.isComplete,
        responseTime: Date.now() - startTime
      });

      this.logger.info('Workflow continued successfully', {
        workflowId,
        stepIndex,
        isComplete: nextResponse.isComplete,
        responseTime: Date.now() - startTime
      });

      return {
        success: true,
        data: nextResponse
      };

    } catch (error) {
      this.logger.error('Failed to continue workflow:', error);
      throw new AppError(`Failed to continue workflow: ${error.message}`, 500, 'WORKFLOW_CONTINUE_FAILED');
    }
  }

  /**
   * Process user decision - Handle user choices and custom input
   * Like conversational interaction with options or free-form input
   */
  async processUserDecision(orgId, userId, workflowId, choiceId, customInput = null) {
    const startTime = Date.now();

    this.logger.info('Processing user decision', { 
      workflowId, orgId, userId, choiceId, hasCustomInput: !!customInput 
    });

    try {
      // Validate input parameters using ValidationService
      if (this.validationService) {
        const validationResult = this.validationService.validateObjectStructure({
          orgId, userId, workflowId, choiceId, customInput
        }, {
          orgId: { type: 'string', required: true },
          userId: { type: 'string', required: true },
          workflowId: { type: 'string', required: true },
          choiceId: { type: 'string', required: true },
          customInput: { type: 'string', required: false }
        });
        
        if (validationResult.length > 0) {
          throw new ValidationError(`Invalid user decision input: ${validationResult.join(', ')}`);
        }
      }

      const workflowState = this.activeWorkflows.get(workflowId);
      
      if (!workflowState) {
        throw new ValidationError(`Workflow ${workflowId} not found`);
      }

      // Create userDecision object for workflow processing
      const userDecision = {
        choiceId: choiceId,
        customInput: customInput
      };

      // Process the decision through the workflow step system
      const stepResponse = await this.generateNextResponse(
        workflowState,
        workflowState.currentStep,
        userDecision
      );

      // Update workflow state with step response data
      if (stepResponse.nextStepIndex !== undefined) {
        workflowState.currentStep = stepResponse.nextStepIndex;
      }
      
      if (stepResponse.isComplete) {
        workflowState.status = 'completed';
      }

      // Update workflow state
      workflowState.lastUpdate = new Date().toISOString();
      workflowState.stepHistory.push({
        stepNumber: workflowState.currentStep + 0.5, // Decision sub-step
        responseType: 'decision_response',
        timestamp: new Date().toISOString(),
        response: stepResponse.currentResponse,
        userChoice: choiceId,
        customInput
      });

      this.emit('userDecisionProcessed', {
        workflowId,
        orgId,
        userId,
        choiceId,
        customInput,
        responseTime: Date.now() - startTime
      });

      return {
        success: true,
        data: stepResponse
      };

    } catch (error) {
      this.logger.error('Failed to process user decision:', error);
      throw new AppError(`Failed to process decision: ${error.message}`, 500, 'DECISION_PROCESSING_FAILED');
    }
  }

  /**
   * Get execution status - Check workflow progress
   */
  async getExecutionStatus(orgId, userId, workflowId) {
    try {
      const workflowState = this.activeWorkflows.get(workflowId);
      
      if (!workflowState) {
        // Check completed workflows
        const completedWorkflow = this.workflowHistory.get(workflowId);
        if (completedWorkflow) {
          return {
            success: true,
            data: {
              workflowId,
              status: 'completed',
              ...completedWorkflow.summary
            }
          };
        }
        
        throw new ValidationError(`Workflow ${workflowId} not found`);
      }

      return {
        success: true,
        data: {
          workflowId,
          status: workflowState.status,
          currentStep: workflowState.currentStep,
          totalSteps: workflowState.totalSteps,
          progress: Math.round((workflowState.currentStep / workflowState.totalSteps) * 100),
          startTime: workflowState.startTime,
          lastUpdate: workflowState.lastUpdate,
          serviceType: workflowState.serviceType,
          workflowType: workflowState.workflowType
        }
      };

    } catch (error) {
      this.logger.error('Failed to get execution status:', error);
      throw new AppError(`Failed to get status: ${error.message}`, 500, 'STATUS_CHECK_FAILED');
    }
  }

  /**
   * Cancel execution - Stop active workflow
   */
  async cancelExecution(orgId, userId, workflowId, reason = 'User cancelled') {
    try {
      const workflowState = this.activeWorkflows.get(workflowId);
      
      if (!workflowState) {
        throw new ValidationError(`Workflow ${workflowId} not found`);
      }

      if (workflowState.userId !== userId || workflowState.orgId !== orgId) {
        throw new ValidationError('Unauthorized workflow cancellation');
      }

      // Mark as cancelled
      workflowState.status = 'cancelled';
      workflowState.cancelReason = reason;
      workflowState.endTime = new Date().toISOString();

      // Move to history
      this.workflowHistory.set(workflowId, {
        ...workflowState,
        summary: {
          status: 'cancelled',
          reason,
          stepsCompleted: workflowState.currentStep,
          totalSteps: workflowState.totalSteps
        }
      });

      // Cleanup active state
      this.activeWorkflows.delete(workflowId);
      if (this.userSessions.has(userId)) {
        this.userSessions.get(userId).delete(workflowId);
      }

      this.emit('workflowCancelled', {
        workflowId,
        orgId,
        userId,
        reason
      });

      return {
        success: true,
        data: {
          workflowId,
          status: 'cancelled',
          reason
        }
      };

    } catch (error) {
      this.logger.error('Failed to cancel workflow:', error);
      throw new AppError(`Failed to cancel workflow: ${error.message}`, 500, 'WORKFLOW_CANCEL_FAILED');
    }
  }

  /**
   * Get workflow recommendations - Not implemented for interactive workflows
   * This is for the higher-level business service spanning workflows
   */
  async getRecommendations(orgId, userId, options = {}) {
    return {
      success: true,
      data: {
        message: 'Recommendations are handled by individual business services in interactive workflows',
        availableServices: [
          'WorkflowDiscoveryService',
          'LabelInspectorService', 
          'MetadataInspectionService'
        ]
      }
    };
  }

  // Helper Methods

  initializeWorkflowTemplates() {
    // Define workflow templates for different service types
    this.workflowTemplates.set('WorkflowDiscoveryService', {
      totalSteps: 7,
      workflowType: 'workflowDiscovery',
      steps: [
        { step: 1, type: 'initialization', title: 'Initializing Discovery' },
        { step: 2, type: 'discovery', title: 'Discovering Workflows' },
        { step: 3, type: 'analysis', title: 'Analyzing Workflows' },
        { step: 4, type: 'complexity_assessment', title: 'Assessing Complexity' },
        { step: 5, type: 'consolidation_analysis', title: 'Finding Consolidation Opportunities' },
        { step: 6, type: 'conversion_plan', title: 'Creating Conversion Plan' },
        { step: 7, type: 'decision', title: 'Awaiting Decision' }
      ]
    });

    this.workflowTemplates.set('LabelInspectorService', {
      totalSteps: 3,
      workflowType: 'labelAnalysis',
      steps: [
        { step: 1, type: 'initialization', title: 'Starting Label Analysis' },
        { step: 2, type: 'analysis', title: 'Analyzing Labels' },
        { step: 3, type: 'results', title: 'Analysis Results' }
      ]
    });

    this.workflowTemplates.set('WorkflowOrchestrationService', {
      totalSteps: 5,
      workflowType: 'workflowOrchestration',
      steps: [
        { step: 1, type: 'initialization', title: 'Initializing Analysis' },
        { step: 2, type: 'discovery', title: 'Discovering Workflows' },
        { step: 3, type: 'analysis', title: 'Analyzing Workflow Rules' },
        { step: 4, type: 'complexity_assessment', title: 'Assessing Transformation Complexity' },
        { step: 5, type: 'decision', title: 'Presenting Options & Awaiting Decision' }
      ]
    });
  }

  initializeStepHandlers() {
    // Register handlers for different step types
    this.stepHandlers.set('initialization', this.handleInitializationStep.bind(this));
    this.stepHandlers.set('discovery', this.handleDiscoveryStep.bind(this));
    this.stepHandlers.set('analysis', this.handleAnalysisStep.bind(this));
    this.stepHandlers.set('complexity_assessment', this.handleComplexityAssessmentStep.bind(this));
    this.stepHandlers.set('consolidation_analysis', this.handleConsolidationAnalysisStep.bind(this));
    this.stepHandlers.set('conversion_plan', this.handleConversionPlanStep.bind(this));
    this.stepHandlers.set('deployment', this.handleDeploymentStep.bind(this));
    this.stepHandlers.set('decision', this.handleDecisionStep.bind(this));
    this.stepHandlers.set('results', this.handleResultsStep.bind(this));

    // Register transform handlers
    this.stepHandlers.set('transform_by_object', this.handleTransformByObjectStep.bind(this));
    this.stepHandlers.set('accept_coalesce', this.handleAcceptCoalesceStep.bind(this));

    // Register deployment handlers
    this.stepHandlers.set('deploy_flows', this.handleDeployFlowsStep.bind(this));
    this.stepHandlers.set('deploy_coalesced_flows', this.handleDeployCoalescedFlowsStep.bind(this));
  }

  /**
   * Define cache strategies based on service patterns and JSON metadata
   * Auto-detects what caching capabilities are available
   */
  defineCacheStrategies() {
    this.logger.info('Auto-detecting cache strategies based on available infrastructure');
    
    // Check what cache infrastructure is actually available
    const cacheInfrastructure = this.detectAvailableCacheInfrastructure();
    
    this.logger.debug('Cache infrastructure detected:', cacheInfrastructure);
    
    // Initialize empty strategies map - will be populated on-demand
    this.logger.info('Cache strategies will be determined dynamically per service call');
  }

  /**
   * Detect what cache infrastructure is actually available
   */
  detectAvailableCacheInfrastructure() {
    const hasRedis = !!this.cache;
    const hasOrgScopedStore = this.orchestrator?.store?.supportsOrgScoping;
    const hasBusinessMetadataCache = this.checkForBusinessMetadataCache();
    
    return {
      redis: hasRedis,
      orgScoped: hasOrgScopedStore,
      businessMetadata: hasBusinessMetadataCache
    };
  }

  /**
   * Check if business metadata cache is available through any service
   */
  checkForBusinessMetadataCache() {
    const metadataService = this.orchestrator?.metadataIngestionService;
    return !!(metadataService && metadataService.cache && metadataService.cache.orgScoped);
  }

  /**
   * Determine if service needs business metadata based on name patterns
   */
  isBusinessMetadataService(serviceName) {
    const businessPatterns = [
      /workflow/i,     // WorkflowDiscoveryService
      /metadata/i,     // MetadataIngestionService, MetadataInspectionService  
      /salesforce/i,   // SalesforceService
      /record/i,       // RecordOperationsService
      /label/i,        // LabelMismatchService
      /business/i      // BusinessIntelligenceService
    ];
    
    return businessPatterns.some(pattern => pattern.test(serviceName));
  }

  /**
   * Check if service has JSON metadata specifying cache requirements
   */
  getServiceCacheMetadata(serviceName) {
    const service = this.getService(serviceName);
    
    // Check if service has cache metadata in its configuration
    if (service && service.cacheMetadata) {
      return service.cacheMetadata;
    }
    
    // Check if service has getCacheRequirements method
    if (service && typeof service.getCacheRequirements === 'function') {
      try {
        return service.getCacheRequirements();
      } catch (error) {
        this.logger.warn(`Failed to get cache requirements from ${serviceName}:`, error);
      }
    }
    
    return null;
  }

  /**
   * Get appropriate cache strategy for a service
   * Uses JSON metadata first, then pattern detection, then infrastructure detection
   */
  getCacheStrategy(serviceType) {
    // Check if we already have a cached strategy
    if (this.cacheStrategies.has(serviceType)) {
      return this.cacheStrategies.get(serviceType);
    }

    // Step 1: Check if service has JSON metadata specifying cache requirements
    const serviceMetadata = this.getServiceCacheMetadata(serviceType);
    if (serviceMetadata) {
      const strategy = this.buildStrategyFromMetadata(serviceMetadata);
      this.cacheStrategies.set(serviceType, strategy);
      this.logger.debug(`Cache strategy from JSON metadata for ${serviceType}:`, strategy);
      return strategy;
    }

    // Step 2: Use pattern detection + infrastructure detection
    const infrastructure = this.detectAvailableCacheInfrastructure();
    const needsBusinessMetadata = this.isBusinessMetadataService(serviceType);
    
    const strategy = this.buildStrategyFromPattern(serviceType, needsBusinessMetadata, infrastructure);
    this.cacheStrategies.set(serviceType, strategy);
    
    this.logger.debug(`Cache strategy from pattern detection for ${serviceType}:`, strategy);
    return strategy;
  }

  /**
   * Build cache strategy from service JSON metadata
   */
  buildStrategyFromMetadata(metadata) {
    return {
      strategy: metadata.strategy || 'direct',
      needsBusinessMetadata: metadata.needsBusinessMetadata || false,
      cacheLevel: metadata.cacheLevel || 'global',
      ttl: metadata.ttl || 300
    };
  }

  /**
   * Build cache strategy from pattern detection and infrastructure
   */
  buildStrategyFromPattern(serviceType, needsBusinessMetadata, infrastructure) {
    // Determine best strategy based on needs and available infrastructure
    if (needsBusinessMetadata && infrastructure.businessMetadata) {
      return {
        strategy: 'local-first',
        needsBusinessMetadata: true,
        cacheLevel: 'org-scoped',
        ttl: 3600 // 1 hour for metadata
      };
    } else if (infrastructure.redis) {
      return {
        strategy: 'redis-only',
        needsBusinessMetadata: false,
        cacheLevel: 'global',
        ttl: 300 // 5 minutes for basic cache
      };
    } else {
      return {
        strategy: 'direct',
        needsBusinessMetadata: false,
        cacheLevel: 'none',
        ttl: 0 // No caching
      };
    }
  }

  /**
   * Call a service with appropriate cache strategy
   */
  async callServiceWithCache(serviceType, methodName, args, context = {}) {
    const cacheStrategy = this.getCacheStrategy(serviceType);
    const service = this.getService(serviceType);
    
    if (!service) {
      throw new AppError(`Service ${serviceType} not available`);
    }

    // Generate cache key based on service type, method, and args
    const cacheKey = this.generateCacheKey(serviceType, methodName, args, context);
    
    this.logger.debug(`Calling ${serviceType}.${methodName} with cache strategy: ${cacheStrategy.strategy}`);

    const startTime = Date.now();
    let result;
    let cacheHit = false;

    // Handle different cache strategies
    switch (cacheStrategy.strategy) {
      case 'local-first':
        result = await this.callWithLocalFirstCache(service, methodName, args, cacheKey, cacheStrategy, context);
        cacheHit = await this.wasCacheHit(cacheKey);
        break;
        
      case 'redis-only':
        result = await this.callWithRedisOnlyCache(service, methodName, args, cacheKey, cacheStrategy);
        cacheHit = await this.wasCacheHit(cacheKey);
        break;
        
      case 'redis-first':
        result = await this.callWithRedisFirstCache(service, methodName, args, cacheKey, cacheStrategy, context);
        cacheHit = await this.wasCacheHit(cacheKey);
        break;
        
      case 'direct':
        this.logger.debug(`Direct call (no cache) to ${serviceType}.${methodName}`);
        result = await service[methodName](...args);
        break;
        
      default:
        this.logger.warn(`Unknown cache strategy '${cacheStrategy.strategy}' for ${serviceType}, using direct call`);
        result = await service[methodName](...args);
        break;
    }

    const executionTime = Date.now() - startTime;

    // Store cache strategy info for timeline display
    this.recordServiceCall(serviceType, methodName, cacheStrategy, cacheHit, executionTime, context);

    return result;
  }

  /**
   * Record service call details for timeline display
   */
  recordServiceCall(serviceType, methodName, cacheStrategy, cacheHit, executionTime, context) {
    if (!context.workflowId) return;

    const callRecord = {
      timestamp: new Date().toISOString(),
      serviceType,
      methodName,
      cacheStrategy: {
        strategy: cacheStrategy.strategy,
        needsBusinessMetadata: cacheStrategy.needsBusinessMetadata,
        cacheLevel: cacheStrategy.cacheLevel,
        ttl: cacheStrategy.ttl
      },
      cacheHit,
      executionTime
    };

    // Store in workflow context for timeline display
    const workflowState = this.activeWorkflows.get(context.workflowId);
    if (workflowState) {
      if (!workflowState.serviceCalls) {
        workflowState.serviceCalls = [];
      }
      workflowState.serviceCalls.push(callRecord);
    }
  }

  /**
   * Check if last call was a cache hit (simplified implementation)
   */
  async wasCacheHit(cacheKey) {
    // This is a simplified implementation - in real scenario you'd track this during cache operations
    return false;
  }

  /**
   * Get service calls for current workflow step (for timeline display)
   */
  getServiceCallsForStep(workflowState) {
    if (!workflowState.serviceCalls) {
      return [];
    }
    
    // Return recent service calls with cache strategy information
    return workflowState.serviceCalls.map(call => ({
      service: call.serviceType,
      method: call.methodName,
      cacheStrategy: call.cacheStrategy.strategy,
      cacheLevel: call.cacheStrategy.cacheLevel,
      businessMetadata: call.cacheStrategy.needsBusinessMetadata,
      ttl: call.cacheStrategy.ttl,
      cacheHit: call.cacheHit,
      executionTime: call.executionTime,
      timestamp: call.timestamp
    }));
  }

  /**
   * Get service instance from orchestrator
   */
  getService(serviceType) {
    // Map service types to orchestrator properties
    const serviceMap = {
      'WorkflowDiscoveryService': 'workflowDiscoveryService',
      'MetadataIngestionService': 'metadataIngestionService',
      'MetadataInspectionService': 'metadataInspectionService',
      'BusinessIntelligenceService': 'businessIntelligenceService',
      'LabelMismatchService': 'findLabelApiMismatchesService',
      'ValidationService': 'validationService',
      'PromptService': 'promptService',
      'LLMService': 'llmService',
      'ConfigurationService': 'configurationService',
      // Permission analysis services
      'PermissionSecurityAuditService': 'permissionSecurityAuditService',
      'PermissionAnalysisService': 'permissionSecurityAuditService', // Uses same service for Phase 2 data
      'AIRemediationService': 'permissionSecurityAuditService', // Uses same service for AI remediation
      'ComprehensiveAnalysisService': 'permissionSecurityAuditService' // Uses same service for comprehensive analysis
    };

    const serviceProp = serviceMap[serviceType];
    return serviceProp ? this.orchestrator[serviceProp] : null;
  }

  /**
   * Generate cache key for service call
   */
  generateCacheKey(serviceType, methodName, args, context = {}) {
    const baseKey = `${serviceType}:${methodName}`;
    const argsHash = this.hashArgs(args);
    const orgId = context.organizationId || 'global';
    const sessionId = context.sessionId || '';
    
    return `${baseKey}:${orgId}:${sessionId}:${argsHash}`;
  }

  /**
   * Hash arguments for cache key
   */
  hashArgs(args) {
    try {
      const argsString = JSON.stringify(args);
      // Simple hash for now - could use crypto in production
      let hash = 0;
      for (let i = 0; i < argsString.length; i++) {
        const char = argsString.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash; // Convert to 32-bit integer
      }
      return Math.abs(hash).toString(36);
    } catch (error) {
      return 'default';
    }
  }

  /**
   * Call service with local-first cache (for business metadata services)
   */
  async callWithLocalFirstCache(service, methodName, args, cacheKey, cacheStrategy, context) {
    // Business metadata services need organization context
    if (!this.cache) {
      return await service[methodName](...args);
    }

    try {
      // Try local cache first
      const cached = await this.cache.get(cacheKey);
      if (cached) {
        this.logger.debug(`Cache hit (local-first): ${cacheKey}`);
        return cached;
      }

      // Cache miss - call service
      const result = await service[methodName](...args);
      
      // Store with org-scoped TTL
      await this.cache.set(cacheKey, result, cacheStrategy.ttl);
      
      return result;
    } catch (error) {
      this.logger.warn(`Cache error for ${cacheKey}, falling back to direct call:`, error);
      return await service[methodName](...args);
    }
  }

  /**
   * Call service with Redis-only cache (for basic services)
   */
  async callWithRedisOnlyCache(service, methodName, args, cacheKey, cacheStrategy) {
    // Basic services don't need business metadata context
    if (!this.cache) {
      return await service[methodName](...args);
    }

    try {
      // Try Redis cache only
      const cached = await this.cache.get(cacheKey);
      if (cached) {
        this.logger.debug(`Cache hit (redis-only): ${cacheKey}`);
        return cached;
      }

      // Cache miss - call service
      const result = await service[methodName](...args);
      
      // Store in Redis with short TTL
      await this.cache.set(cacheKey, result, cacheStrategy.ttl);
      
      return result;
    } catch (error) {
      this.logger.warn(`Cache error for ${cacheKey}, falling back to direct call:`, error);
      return await service[methodName](...args);
    }
  }

  /**
   * Call service with Redis-first cache (for session-based services)
   */
  async callWithRedisFirstCache(service, methodName, args, cacheKey, cacheStrategy, context) {
    // Session-based services use Redis first
    if (!this.cache) {
      return await service[methodName](...args);
    }

    try {
      // Try Redis cache first
      const cached = await this.cache.get(cacheKey);
      if (cached) {
        this.logger.debug(`Cache hit (redis-first): ${cacheKey}`);
        return cached;
      }

      // Cache miss - call service
      const result = await service[methodName](...args);
      
      // Store with session-scoped TTL
      await this.cache.set(cacheKey, result, cacheStrategy.ttl);
      
      return result;
    } catch (error) {
      this.logger.warn(`Cache error for ${cacheKey}, falling back to direct call:`, error);
      return await service[methodName](...args);
    }
  }

  async generateInitialResponse(workflowState) {
    const template = this.workflowTemplates.get(workflowState.serviceType);
    const requestId = `REQ_${Date.now()}`;

    return {
      workflowId: workflowState.workflowId,
      sessionId: workflowState.sessionId,
      workflowType: workflowState.workflowType,
      totalSteps: workflowState.totalSteps,
      currentResponse: {
        requestId,
        stepNumber: 1,
        responseType: "workflow_start",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "progress",
          content: `Starting ${workflowState.serviceType.replace('Service', '')} analysis...`,
          showProgress: true
        },
        timelineDisplay: {
          stepTitle: "Initializing Analysis",
          description: "Setting up analysis environment and connecting to Salesforce",
          businessContext: `Preparing ${workflowState.serviceType} for your Salesforce org`,
          status: "in_progress",
          progress: 15,
          estimatedDuration: "30 seconds"
        }
      },
      nextStepIndex: 1
    };
  }

  async generateNextResponse(workflowState, stepIndex, userDecision) {
    try {
      // Log step context evolution for debugging function chaining
      this.logStepContextEvolution(workflowState, stepIndex, 'ENTER');
      
      // Fully conversational workflow - every step can have extended interactions
      
      // Check if this is a follow-up question within the current step
      if (userDecision?.conversational && userDecision?.followUpQuestion) {
        return await this.handleFollowUpQuestion(workflowState, stepIndex, userDecision);
      }
      
      let response;
      
      // Main step processing
      switch (stepIndex) {
        case 1:
          response = await this.handleConversationalDataStep(workflowState, userDecision);
          break;
        
        case 2:
          response = await this.handleConversationalProcessingStep(workflowState, userDecision);
          break;
        
        case 3:
          response = await this.handleConversationalAnalysisStep(workflowState, userDecision);
          break;
        
        case 4:
          response = await this.handleConversationalDecisionStep(workflowState, userDecision);
          break;
        
        case 5:
          response = await this.handleConversationalXMLGenerationStep(workflowState, userDecision);
          break;
          
        case 6:
          response = await this.handleConversationalDeploymentStep(workflowState, userDecision);
          break;
        
        default:
          response = this.generateCompletionResponse(workflowState, stepIndex);
      }
      
      // Log step context evolution after processing
      this.logStepContextEvolution(workflowState, stepIndex, 'EXIT');
      
      return response;
    } catch (error) {
      this.logger.error('Error in conversational workflow:', error);
      throw error;
    }
  }

  // Handle follow-up questions within any step
  async handleFollowUpQuestion(workflowState, stepIndex, userDecision) {
    const question = userDecision.followUpQuestion;
    const context = workflowState.stepContext || {};
    
    const systemPrompt = `You are helping with step ${stepIndex} of workflow analysis. Answer the user's follow-up question based on the context.`;
    const userPrompt = `Step ${stepIndex} context: ${JSON.stringify(context, null, 2)}
        
        User's follow-up question: "${question}"
        
        Provide a helpful answer and ask if they want to continue this step or need more details.`;
    
    // Log LLM interaction if tracing enabled
    this.logLLMInteraction('followup', stepIndex, systemPrompt, userPrompt, workflowState.workflowId);
    
    // Use MCP system to invoke LLM for follow-up questions
    const llmResponse = await this.orchestrator.processRequest({
      action: 'llm/invoke',
      orgId: workflowState.orgId,
      userId: workflowState.userId,
      requestId: `followup_${Date.now()}`,
      body: {
        systemPrompt,
        userPrompt
      }
    });
    
    // Log LLM response if tracing enabled
    this.logLLMResponse('followup', stepIndex, llmResponse, workflowState.workflowId);

    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: stepIndex, // Stay in same step
      isComplete: false,
      currentResponse: {
        requestId: `REQ_FOLLOWUP_${Date.now()}`,
        stepNumber: stepIndex,
        responseType: "conversational_response",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "conversation",
          content: llmResponse.success ? (llmResponse.result?.response || llmResponse.data?.content || llmResponse.data) : llmResponse.content || llmResponse,
          allowFollowUp: true,
          continueStepOption: true
        },
        timelineDisplay: {
          stepTitle: `Step ${stepIndex} - Follow-up Discussion`,
          description: "Providing additional details based on user questions",
          status: "in_progress"
        }
      }
    };
  }

  // Conversational Data Step - can extend with user questions
  async handleConversationalDataStep(workflowState, userDecision) {
    // Always check Redis cache for complete workflow data - never use incomplete UI cache
    let workflowData;
      
      // Server-side always uses Redis cache - never UI cache
      if (this.orchestrator.businessServiceRegistry) {
        try {
          this.logger.info('Attempting to load workflow data from Redis cache', {
            orgId: workflowState.orgId,
            serviceType: 'WorkflowDiscoveryService',
            subKey: 'complete-workflow-data'
          });
          
          const cachedData = await this.orchestrator.businessServiceRegistry.getCachedServiceMetadata(
            workflowState.orgId,
            'WorkflowDiscoveryService',
            'complete-workflow-data'
          );
          
          this.logger.info('Redis cache lookup result', {
            hasCachedData: !!cachedData,
            hasData: !!cachedData?.data,
            hasRules: !!cachedData?.data?.rules,
            rulesCount: cachedData?.data?.rules?.length || 0
          });
          
          if (cachedData?.data?.rules) {
            this.logger.info('âœ… Using complete workflow data from Redis cache', {
              rulesCount: cachedData.data.rules.length,
              hasActionDetails: cachedData.data.rules.some(r => r.details),
              cacheAge: cachedData.cachedAt
            });
            workflowData = cachedData.data;
          } else {
            this.logger.warn('âŒ No workflow data found in Redis cache - needs refresh');
          }
        } catch (error) {
          this.logger.error('Failed to load workflow data from Redis cache', { error: error.message });
        }
      }
      
      if (!workflowData) {
        // No cached data - user should load workflow data in UI first
        this.logger.warn('No cached workflow data available - fetching fresh data');
        
        console.log('ðŸ”§ DEBUG: workflowDiscoveryService available:', !!this.orchestrator.workflowDiscoveryService);
        console.log('ðŸ”§ DEBUG: orgId:', workflowState.orgId);
        
        if (!this.orchestrator.workflowDiscoveryService) {
          throw new AppError('WorkflowDiscoveryService not available for data fetching');
        }
        
        workflowData = await this.orchestrator.workflowDiscoveryService.discoverAndExport(
          workflowState.orgId,
          { includeInactive: false }
        );
        
        console.log('ðŸ”§ DEBUG: workflowData fetched:', !!workflowData, workflowData?.success, workflowData?.rules?.length);
      }

      // Validate workflow data structure before processing
      if (this.validationService && workflowData) {
        const dataValidation = this.validationService.validateDataIntegrity(workflowData, {
          requiredFields: ['rules', 'success'],
          expectedTypes: {
            rules: 'array',
            success: 'boolean'
          }
        });
        
        if (!dataValidation.isValid) {
          this.logger.warn('Workflow data validation warnings:', dataValidation.warnings);
          // Continue but log warnings - data might be partially valid
        }
      }

      // Process the data to get detailed action counts
      if (!workflowData) {
        throw new AppError('No workflow data available for processing - please load workflow data first');
      }
      
      let processingResults;
      try {
        console.log('ðŸ”§ DEBUG: About to call processWorkflowData with:', workflowData?.success, workflowData?.rules?.length);
        processingResults = await this.processWorkflowData(workflowData);
        console.log('ðŸ”§ DEBUG: processWorkflowData returned:', !!processingResults, processingResults?.totalActions);
      } catch (error) {
        console.log('ðŸ”§ DEBUG: processWorkflowData failed:', error.message);
        throw error;
      }
      
      // Initialize stepContext if it doesn't exist
      if (!workflowState.stepContext) {
        workflowState.stepContext = {};
      }
      
      // Always update with fresh Redis data (don't preserve old incomplete data)
      workflowState.stepContext.workflowData = workflowData;
      workflowState.stepContext.processingResults = processingResults;
      
      // Also store as rawData for step 3 analysis access
      workflowState.rawData = workflowData;

      // Build detailed summary with action breakdown
      const actionSummary = (processingResults && processingResults.totalActions > 0) ? 
        `\n\nWorkflow Actions Found:
        - Field Updates: ${processingResults.fieldUpdates || 0}
        - Email Alerts: ${processingResults.emailAlerts || 0}  
        - Tasks: ${processingResults.tasks || 0}
        - Outbound Messages: ${processingResults.outboundMessages || 0}
        ${(processingResults.otherActions || 0) > 0 ? `- Other Actions: ${processingResults.otherActions}` : ''}
        - Total Actions: ${processingResults.totalActions || 0}` : 
        `\n\nNo workflow actions found in the retrieved rules.`;

    // If user made a decision, handle it
    if (userDecision && userDecision.choiceId) {
      return await this.handleDataStepInteraction(workflowState, userDecision);
    }

    // Otherwise return the main response with options
    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: 1, // Stay in step 1 for potential follow-ups
      isComplete: false,
      currentResponse: {
        requestId: `REQ_DATA_${Date.now()}`,
        stepNumber: 1,
        responseType: "conversational_data",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "data_presentation",
          content: `I found ${workflowData.rules?.length || 0} workflow rules in your Salesforce org.
          
          Summary:
          - Total active rules: ${workflowData.rules?.length || 0}
          - Objects covered: ${processingResults.objectsCount || 0}${actionSummary}
          
          Would you like to see more details about specific objects, drill down into action details, or continue to processing?`,
          allowFollowUp: true,
          options: [
            { id: 'show_objects', title: 'Show breakdown by object' },
            { id: 'show_actions', title: 'Show detailed action breakdown' },
            { id: 'continue_step', title: 'Continue to next step' }
          ]
        },
        timelineDisplay: {
          stepTitle: "Data Retrieved",
          description: `Discovered ${workflowData.rules?.length || 0} workflow rules with ${processingResults?.totalActions || 0} actions`,
          status: "interactive"
        }
      }
    };
  }

  async handleDataStepInteraction(workflowState, userDecision) {
    const choice = userDecision?.choiceId;
    const data = workflowState.stepContext.workflowData;
    const processingResults = workflowState.stepContext.processingResults;
    
    switch (choice) {
      case 'show_objects':
        const objectBreakdown = {};
        data.rules?.forEach(rule => {
          const obj = rule.objectApiName || 'Unknown';
          objectBreakdown[obj] = (objectBreakdown[obj] || 0) + 1;
        });
        
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 1, // Stay in step 1
          isComplete: false,
          currentResponse: {
            requestId: `REQ_OBJECTS_${Date.now()}`,
            stepNumber: 1,
            responseType: "conversational_data",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "data_detail",
              content: `Here's the breakdown by object:
              
              ${Object.entries(objectBreakdown)
                .sort(([,a], [,b]) => b - a)
                .map(([obj, count]) => `â€¢ ${obj}: ${count} rules`)
                .join('\n')}
              
              Want to see action details or continue?`,
              allowFollowUp: true,
              options: [
                { id: 'show_actions', title: 'Show detailed action breakdown' },
                { id: 'continue_step', title: 'Continue to next step' }
              ]
            }
          }
        };
        
      case 'show_actions':
        const actionDetails = [];
        
        // Detailed breakdown of actions per object
        const objectActionBreakdown = {};
        data.rules?.forEach(rule => {
          const obj = rule.objectApiName || 'Unknown';
          if (!objectActionBreakdown[obj]) {
            objectActionBreakdown[obj] = {
              fieldUpdates: 0,
              emailAlerts: 0,
              tasks: 0,
              outboundMessages: 0,
              total: 0
            };
          }
          
          if (rule.details) {
            objectActionBreakdown[obj].fieldUpdates += rule.details.fieldUpdates || 0;
            objectActionBreakdown[obj].emailAlerts += rule.details.emailAlerts || 0;
            objectActionBreakdown[obj].tasks += rule.details.tasks || 0;
            objectActionBreakdown[obj].outboundMessages += rule.details.outboundMessages || 0;
            objectActionBreakdown[obj].total += (rule.details.fieldUpdates || 0) + 
                                                  (rule.details.emailAlerts || 0) + 
                                                  (rule.details.tasks || 0) + 
                                                  (rule.details.outboundMessages || 0);
          }
        });
        
        const objectActionSummary = Object.entries(objectActionBreakdown)
          .filter(([,actions]) => actions.total > 0)
          .sort(([,a], [,b]) => b.total - a.total)
          .map(([obj, actions]) => 
            `â€¢ ${obj}: ${actions.total} actions (${actions.fieldUpdates} field updates, ${actions.emailAlerts} email alerts, ${actions.tasks} tasks, ${actions.outboundMessages} outbound messages)`
          ).join('\n');
        
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 1, // Stay in step 1
          isComplete: false,
          currentResponse: {
            requestId: `REQ_ACTIONS_${Date.now()}`,
            stepNumber: 1,
            responseType: "conversational_data",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "data_detail",
              content: `Here's the detailed action breakdown:

**Overall Action Summary:**
- Field Updates: ${processingResults?.fieldUpdates || 0}
- Email Alerts: ${processingResults?.emailAlerts || 0}
- Tasks: ${processingResults?.tasks || 0}
- Outbound Messages: ${processingResults?.outboundMessages || 0}
- Total Actions: ${processingResults?.totalActions || 0}

**Actions by Object:**
${objectActionSummary || 'No actions found in any objects.'}

Ready to continue to processing?`,
              allowFollowUp: true,
              options: [
                { id: 'show_objects', title: 'Show object breakdown' },
                { id: 'continue_step', title: 'Continue to next step' }
              ]
            }
          }
        };
        
      case 'continue_step':
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 2, // Move to next step
          isComplete: false,
          currentResponse: {
            requestId: `REQ_CONTINUE_${Date.now()}`,
            stepNumber: 1,
            responseType: "step_transition",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "transition",
              content: "Moving to data processing step...",
              showProgress: true
            }
          }
        };
        
      default:
        // Present options instead of auto-advancing
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 1, // Stay in step 1
          isComplete: false,
          currentResponse: {
            requestId: `REQ_DATA_OPTIONS_${Date.now()}`,
            stepNumber: 1,
            responseType: "conversational_data",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "options_request",
              content: "What would you like to do with the workflow data?",
              allowFollowUp: true,
              options: [
                { id: 'show_objects', title: 'Show breakdown by object' },
                { id: 'drill_down', title: 'Drill down into specific data' },
                { id: 'continue_step', title: 'Continue to processing step' }
              ]
            }
          }
        };
    }
  }

  // Conversational Processing Step - can extend with user questions
  async handleConversationalProcessingStep(workflowState, userDecision) {
    // Always ensure we have stepContext initialized
    if (!workflowState.stepContext) {
      workflowState.stepContext = {};
    }
    
    if (!workflowState.stepContext?.processingData) {
      // First time in this step - process the raw data
      const rawData = workflowState.rawData || workflowState.stepContext?.workflowData;
      
      if (!rawData) {
        throw new AppError('No workflow data available for processing');
      }

      // Process the data (this is regular function, not LLM)
      const processingResults = await this.processWorkflowData(rawData);
      workflowState.stepContext.processingData = processingResults;

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 2, // Stay in step 2 for potential follow-ups
        isComplete: false,
        currentResponse: {
          requestId: `REQ_PROCESSING_${Date.now()}`,
          stepNumber: 2,
          responseType: "conversational_processing",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "processing_complete",
            content: `Processing complete! I've organized ${processingResults?.totalRules || 0} workflow rules.
            
            Results:
            - Objects analyzed: ${processingResults?.objectsCount || 0}
            - Field updates: ${processingResults?.fieldUpdates || 0}
            - Email alerts: ${processingResults?.emailAlerts || 0}
            - Tasks: ${processingResults?.tasks || 0}
            - Outbound messages: ${processingResults?.outboundMessages || 0}
            - Other actions: ${processingResults?.otherActions || 0}
            - Total actions: ${processingResults?.totalActions || 0}
            
            Would you like to see detailed breakdowns, filter results, or continue to analysis?`,
            allowFollowUp: true,
            options: [
              { id: 'detailed_breakdown', title: 'Show detailed breakdown' },
              { id: 'filter_results', title: 'Filter by complexity or object' },
              { id: 'continue_analysis', title: 'Continue to analysis step' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Data Processing Complete",
            description: `Processed ${processingResults.totalRules} workflow rules`,
            status: "interactive"
          }
        }
      };
    } else {
      // Handle user's choice within processing step
      // If no user decision, return the same presentation with options (prevent infinite loop)
      if (!userDecision || !userDecision.choiceId) {
        const processingData = workflowState.stepContext.processingData;
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 2, // Stay in step 2
          isComplete: false,
          currentResponse: {
            requestId: `REQ_PROCESSING_WAITING_${Date.now()}`,
            stepNumber: 2,
            responseType: "conversational_processing", 
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "options_request",
              content: `Processing complete! I've organized ${processingData.totalRules} workflow rules.

Results:
- Objects analyzed: ${processingData?.objectsCount || 0}
- Field updates: ${processingData?.fieldUpdates || 0}
- Email alerts: ${processingData?.emailAlerts || 0}
- Tasks: ${processingData?.tasks || 0}
- Outbound messages: ${processingData?.outboundMessages || 0}
- Other actions: ${processingData?.otherActions || 0}
- Total actions: ${processingData?.totalActions || 0}

What would you like to do next with the processing results?`,
              allowFollowUp: true,
              options: [
                { id: 'detailed_breakdown', title: 'Show detailed breakdown' },
                { id: 'filter_results', title: 'Filter by complexity or object' },
                { id: 'continue_analysis', title: 'Continue to analysis step' }
              ]
            },
            timelineDisplay: {
              stepTitle: "Waiting for user choice",
              description: "Please select an option to continue",
              status: "waiting_for_input"
            }
          }
        };
      }
      
      return await this.handleProcessingStepInteraction(workflowState, userDecision);
    }
  }

  async handleProcessingStepInteraction(workflowState, userDecision) {
    const choice = userDecision?.choiceId;
    const processingData = workflowState.stepContext.processingData;
    
    switch (choice) {
      case 'detailed_breakdown':
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 2, // Stay in step 2
          isComplete: false,
          currentResponse: {
            requestId: `REQ_BREAKDOWN_${Date.now()}`,
            stepNumber: 2,
            responseType: "conversational_processing",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "data_detail",
              content: `Detailed processing breakdown:
              
              ${this.formatProcessingBreakdown(processingData)}
              
              Any specific area you'd like to explore further?`,
              allowFollowUp: true,
              options: [
                { id: 'explore_objects', title: 'Explore specific objects' },
                { id: 'continue_analysis', title: 'Continue to analysis' }
              ]
            }
          }
        };
        
      case 'continue_analysis':
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 3, // Move to analysis step
          isComplete: false,
          currentResponse: {
            requestId: `REQ_TO_ANALYSIS_${Date.now()}`,
            stepNumber: 2,
            responseType: "step_transition",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "transition",
              content: "Moving to intelligent analysis step...",
              showProgress: true
            }
          }
        };
        
      default:
        // Present options instead of auto-advancing
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 2, // Stay in step 2
          isComplete: false,
          currentResponse: {
            requestId: `REQ_PROCESSING_OPTIONS_${Date.now()}`,
            stepNumber: 2,
            responseType: "conversational_processing",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "options_request",
              content: "What would you like to do next with the processing results?",
              allowFollowUp: true,
              options: [
                { id: 'detailed_breakdown', title: 'Show detailed breakdown' },
                { id: 'filter_results', title: 'Filter by complexity or object' },
                { id: 'continue_analysis', title: 'Continue to analysis step' }
              ]
            }
          }
        };
    }
  }

  // Conversational Analysis Step - uses LLM with follow-up conversations
  async handleConversationalAnalysisStep(workflowState, userDecision) {
    console.log('ðŸ”§ ULTIMATE DEBUG: === ENTERING handleConversationalAnalysisStep ===');
    
    try {
      console.log('ðŸ”§ ULTIMATE DEBUG: Entered handleConversationalAnalysisStep');
      console.log('ðŸ”§ ULTIMATE DEBUG: workflowState keys:', Object.keys(workflowState || {}));
      console.log('ðŸ”§ ULTIMATE DEBUG: stepContext:', !!workflowState?.stepContext);
    } catch (entryError) {
      console.log('ðŸ”§ ULTIMATE DEBUG: Error in entry logging:', entryError.message);
      throw new Error(`Failed in entry logging: ${entryError.message}`);
    }
    
    // Ensure stepContext exists
    if (!workflowState.stepContext) {
      workflowState.stepContext = {};
    }
    
    try {
      console.log('ðŸ”§ ULTIMATE DEBUG: Checking analysisData...');
      
      if (!workflowState.stepContext?.analysisData) {
        console.log('ðŸ”§ ULTIMATE DEBUG: No analysisData - proceeding with LLM analysis');
        
        // First time in analysis step - use LLM to analyze the processed data
        const processingData = workflowState.stepContext?.processingData || {};
        const rawData = workflowState.rawData || {};
        
        console.log('ðŸ”§ ULTIMATE DEBUG: About to debug processingData...');
        
        // Debug processingData structure
        try {
          console.log('ðŸ”§ DEBUG: processingData:', JSON.stringify(processingData, null, 2));
          console.log('ðŸ”§ DEBUG: processingData type:', typeof processingData);
          console.log('ðŸ”§ DEBUG: processingData properties:', Object.keys(processingData || {}));
        } catch (debugError) {
          console.log('ðŸ”§ ULTIMATE DEBUG: Error in processingData debug:', debugError.message);
          throw new Error(`Failed in processingData debug: ${debugError.message}`);
        }
      
      // Simple debug logging instead of file writing
      console.log('ðŸ”§ DEBUG: processingData keys and values:');
      if (processingData && typeof processingData === 'object') {
        for (const [key, value] of Object.entries(processingData)) {
          console.log(`ðŸ”§ DEBUG:   ${key}:`, typeof value, value);
        }
      }
      
      // Load the prompt template using PromptService
      let systemPrompt, userPrompt;
      
      if (this.promptService) {
        try {
          // Load the analyze-workflow-complexity prompt
          const promptPath = path.join(
            this.promptService.promptsDir,
            'workflow-conversion',
            'analyze-workflow-complexity.md'
          );
          
          const promptTemplate = await this.promptService.loadPromptFile(promptPath);
          
          // Build the prompt with context injection
          userPrompt = await this.promptService.buildPromptWithMacros(promptTemplate, {
            object: processingData.objectBreakdown?.join(', ') || 'Multiple',
            workflowName: 'Batch Analysis',
            active: processingData.totalRules,
            evaluationCriteria: 'Various',
            ruleCriteria: 'Multiple rule types',
            actions: `${processingData?.totalActions || 0} total actions`,
            timeBasedActions: processingData.timeBasedActions || 'Unknown',
            reEvaluate: 'Various',
            // Additional context for the template
            totalRules: processingData.totalRules,
            objectsCount: processingData.objectsCount,
            fieldUpdates: processingData.fieldUpdates,
            emailAlerts: processingData.emailAlerts,
            tasks: processingData.tasks,
            outboundMessages: processingData.outboundMessages,
            otherActions: processingData.otherActions
          });
          
          systemPrompt = `You are an expert Salesforce analyst specializing in workflow to Flow conversions. 
          Use the structured analysis format to evaluate workflow complexity and provide conversion recommendations.`;
          
        } catch (error) {
          this.logger.warn('Failed to load prompt template, using fallback', error);
          // Fallback to inline prompts if PromptService fails
          systemPrompt = `You are an expert Salesforce analyst specializing in workflow to Flow conversions. 
          Analyze the workflow data and provide insights about complexity, consolidation opportunities, and conversion strategy.`;
          
          console.log('ðŸ”§ DEBUG: Building userPrompt (fallback) with values:', {
            totalRules: processingData?.totalRules || 0,
            objectsCount: processingData?.objectsCount || 0,
            totalActions: processingData?.totalActions || 0,
            fieldUpdates: processingData?.fieldUpdates || 0,
            emailAlerts: processingData?.emailAlerts || 0,
            tasks: processingData?.tasks || 0,
            outboundMessages: processingData?.outboundMessages || 0,
            otherActions: processingData?.otherActions || 0,
            objectBreakdown: processingData?.objectBreakdown || []
          });
          
          userPrompt = `Analyze these workflow rules:
          
          Processing Summary:
          - Total Rules: ${processingData?.totalRules || 0}
          - Objects: ${processingData?.objectsCount || 0}
          - Total Actions: ${processingData?.totalActions || 0}
          
          Action Breakdown:
          - Field Updates: ${processingData?.fieldUpdates || 0}
          - Email Alerts: ${processingData?.emailAlerts || 0}
          - Tasks: ${processingData?.tasks || 0}
          - Outbound Messages: ${processingData?.outboundMessages || 0}
          - Other Actions: ${processingData?.otherActions || 0}
          
          Objects with workflows: ${(processingData?.objectBreakdown || []).join(', ')}
          
          Provide:
          1. Complexity assessment (simple, moderate, complex) based on action types and counts
          2. Consolidation opportunities by object (especially for objects with multiple rules)
          3. Recommended conversion strategy for different action types
          4. Key risks and considerations (especially for outbound messages and complex field updates)
          5. Priority order for migration based on complexity and business impact
          
          Be conversational and allow for follow-up questions.`;
        }
      } else {
        // PromptService not available, use inline prompts
        systemPrompt = `You are an expert Salesforce analyst specializing in workflow to Flow conversions. 
        Analyze the workflow data and provide insights about complexity, consolidation opportunities, and conversion strategy.`;
        
        console.log('ðŸ”§ DEBUG: Building userPrompt with values:', {
          totalRules: processingData?.totalRules || 0,
          objectsCount: processingData?.objectsCount || 0,
          totalActions: processingData?.totalActions || 0,
          fieldUpdates: processingData?.fieldUpdates || 0,
          emailAlerts: processingData?.emailAlerts || 0,
          tasks: processingData?.tasks || 0,
          outboundMessages: processingData?.outboundMessages || 0,
          otherActions: processingData?.otherActions || 0,
          objectBreakdown: processingData?.objectBreakdown || []
        });
        
        userPrompt = `Analyze these workflow rules:
        
        Processing Summary:
        - Total Rules: ${processingData?.totalRules || 0}
        - Objects: ${processingData?.objectsCount || 0}
        - Total Actions: ${processingData?.totalActions || 0}
        
        Action Breakdown:
        - Field Updates: ${processingData?.fieldUpdates || 0}
        - Email Alerts: ${processingData?.emailAlerts || 0}
        - Tasks: ${processingData?.tasks || 0}
        - Outbound Messages: ${processingData?.outboundMessages || 0}
        - Other Actions: ${processingData?.otherActions || 0}
        
        Objects with workflows: ${(processingData?.objectBreakdown || []).join(', ')}
        
        Provide:
        1. Complexity assessment (simple, moderate, complex) based on action types and counts
        2. Consolidation opportunities by object (especially for objects with multiple rules)
        3. Recommended conversion strategy for different action types
        4. Key risks and considerations (especially for outbound messages and complex field updates)
        5. Priority order for migration based on complexity and business impact
        
        Be conversational and allow for follow-up questions.`;
      }
      
      // Log LLM interaction if tracing enabled
      this.logLLMInteraction('analysis', 3, systemPrompt, userPrompt, workflowState.workflowId);
      
      console.log('ðŸ”§ DEBUG: About to call LLM for analysis...');
      console.log('ðŸ”§ DEBUG: systemPrompt type:', typeof systemPrompt, 'length:', systemPrompt?.length);
      console.log('ðŸ”§ DEBUG: userPrompt type:', typeof userPrompt, 'length:', userPrompt?.length);
      console.log('ðŸ”§ DEBUG: userPrompt sample:', userPrompt?.substring(0, 100) + '...');
      
      let llmAnalysis;
      try {
        console.log('ðŸ”§ DEBUG: Calling WorkflowConversionAnalytics.batchAnalyzeWorkflows...');
        if (!this.orchestrator.workflowConversionAnalytics) {
          await this.orchestrator.initializeService('workflowConversionAnalytics');
        }

        const workflows = workflowState.context?.discoveredWorkflows || [];
        llmAnalysis = await this.orchestrator.workflowConversionAnalytics.batchAnalyzeWorkflows(
          workflows,
          {
            orgId: workflowState.orgId,
            userId: workflowState.userId
          }
        );
        console.log('ðŸ”§ DEBUG: WorkflowConversionAnalytics.batchAnalyzeWorkflows completed successfully');
      } catch (llmError) {
        console.log('ðŸ”§ DEBUG: orchestrator.processRequest failed:', llmError.message);
        console.log('ðŸ”§ DEBUG: Full error stack:', llmError.stack);
        throw llmError; // Re-throw to maintain error flow
      }
      
      // Log LLM response if tracing enabled
      this.logLLMResponse('analysis', 3, llmAnalysis, workflowState.workflowId);

      // Log the actual LLM response for debugging
      this.logger.info('LLM Analysis Response received:', {
        hasResponse: !!llmAnalysis,
        responseType: typeof llmAnalysis,
        hasSuccess: llmAnalysis?.success,
        hasResult: !!llmAnalysis?.result,
        hasData: !!llmAnalysis?.data,
        resultKeys: llmAnalysis?.result ? Object.keys(llmAnalysis.result) : [],
        dataKeys: llmAnalysis?.data ? Object.keys(llmAnalysis.data) : []
      });

      // Validate LLM response structure
      if (!llmAnalysis) {
        throw new Error('LLM analysis returned undefined response');
      }

      if (this.validationService) {
        const llmValidation = this.validationService.validateAPIResponse(llmAnalysis, {
          success: { type: 'boolean', required: true },
          result: { type: 'object', required: false },
          data: { type: 'object', required: false }
        });
        
        if (!llmValidation.isValid) {
          this.logger.warn('LLM response validation issues:', llmValidation.errors);
        }
      }

      // Store LLM analysis results - safely extract the content
      let analysisContent = 'Analysis unavailable';
      if (llmAnalysis?.success) {
        if (llmAnalysis.result?.response) {
          analysisContent = llmAnalysis.result.response;
        } else if (llmAnalysis.data?.content) {
          analysisContent = llmAnalysis.data.content;
        } else if (llmAnalysis.data) {
          analysisContent = llmAnalysis.data;
        }
      } else if (llmAnalysis?.content) {
        analysisContent = llmAnalysis.content;
      } else if (llmAnalysis) {
        analysisContent = llmAnalysis;
      }

      workflowState.stepContext.analysisData = {
        llmAnalysis: analysisContent,
        timestamp: new Date().toISOString(),
        canFollowUp: true
      };

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 3, // Stay in step 3 for potential follow-ups
        isComplete: false,
        currentResponse: {
          requestId: `REQ_ANALYSIS_${Date.now()}`,
          stepNumber: 3,
          responseType: "conversational_analysis",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "analysis_complete",
            content: analysisContent,
            allowFollowUp: true,
            options: [
              { id: 'complexity_analysis', title: 'Run Complexity Analysis & Get Recommendations' },
              { id: 'coalesce_workflows', title: 'Coalesce Similar Workflows' },
              { id: 'explore_consolidation', title: 'Explore consolidation opportunities' },
              { id: 'review_analysis', title: 'Review Analysis Details' }
            ]
          },
          timelineDisplay: {
            stepTitle: "LLM Analysis Complete",
            description: "AI-powered analysis of workflow complexity and conversion strategy",
            status: "interactive"
          }
        }
      };
    } else {
      // Handle user's choice within analysis step
      return await this.handleAnalysisStepInteraction(workflowState, userDecision);
    }
    } catch (analysisError) {
      console.log('ðŸ”§ ULTIMATE DEBUG: Error in analysis step:', analysisError.message);
      throw new Error(`Failed in analysis step: ${analysisError.message}`);
    }
  }

  async handleAnalysisStepInteraction(workflowState, userDecision) {
    const choice = userDecision?.choiceId;
    const analysisData = workflowState.stepContext.analysisData;
    
    switch (choice) {
      case 'deep_dive_complexity':
        // Call WorkflowConversionAnalytics for complexity analysis
        if (!this.orchestrator.workflowConversionAnalytics) {
          await this.orchestrator.initializeService('workflowConversionAnalytics');
        }

        const workflows = workflowState.context?.discoveredWorkflows || [];
        const complexityResults = [];
        for (const workflow of workflows) {
          const complexity = await this.orchestrator.workflowConversionAnalytics.analyzeWorkflowComplexity(workflow);
          complexityResults.push(complexity);
        }

        const complexityAnalysis = {
          success: true,
          data: {
            complexityBreakdown: complexityResults,
            summary: `Analyzed ${complexityResults.length} workflows`,
            originalAnalysis: analysisData.llmAnalysis
          }
        };

        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 3, // Stay in step 3
          isComplete: false,
          currentResponse: {
            requestId: `REQ_COMPLEXITY_${Date.now()}`,
            stepNumber: 3,
            responseType: "conversational_analysis",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "deep_analysis",
              content: complexityAnalysis.success ? (complexityAnalysis.result?.response || complexityAnalysis.data?.content || complexityAnalysis.data) : complexityAnalysis.content || complexityAnalysis,
              allowFollowUp: true,
              options: [
                { id: 'specific_workflow', title: 'Analyze specific workflow' },
                { id: 'continue_decisions', title: 'Continue to decisions' }
              ]
            }
          }
        };
        
      case 'continue_decisions':
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 4, // Move to decisions
          isComplete: false,
          currentResponse: {
            requestId: `REQ_TO_DECISIONS_${Date.now()}`,
            stepNumber: 3,
            responseType: "step_transition",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "transition",
              content: "Moving to decision step...",
              showProgress: true
            }
          }
        };
        
      case 'complexity_analysis':
        return await this.handleComplexityAnalysisStep(workflowState, userDecision);

      case 'coalesce_workflows':
        return await this.handleCoalesceWorkflowsStep(workflowState, userDecision);

      // Transform choice handlers
      case 'transform_by_object':
        return await this.handleTransformByObjectStep(workflowState, userDecision);

      case 'accept_coalesce':
        return await this.handleAcceptCoalesceStep(workflowState, userDecision);

      // Deployment choice handlers
      case 'deploy_flows':
        return await this.handleDeployFlowsStep(workflowState, userDecision);

      case 'deploy_coalesced_flows':
        return await this.handleDeployCoalescedFlowsStep(workflowState, userDecision);

      case 'generate_xml':
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 5, // Move directly to XML generation
          isComplete: false,
          currentResponse: {
            requestId: `REQ_TO_XML_${Date.now()}`,
            stepNumber: 3,
            responseType: "step_transition",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "transition",
              content: "Moving to Flow XML generation...",
              showProgress: true
            }
          }
        };

      default:
        // Present options instead of auto-advancing
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 3, // Stay in step 3
          isComplete: false,
          currentResponse: {
            requestId: `REQ_ANALYSIS_OPTIONS_${Date.now()}`,
            stepNumber: 3,
            responseType: "conversational_analysis",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "options_request",
              content: "What would you like to explore next about the analysis?",
              allowFollowUp: true,
              options: [
                { id: 'complexity_analysis', title: 'Run Complexity Analysis & Get Recommendations' },
                { id: 'coalesce_workflows', title: 'Coalesce Similar Workflows' },
                { id: 'explore_consolidation', title: 'Explore consolidation opportunities' },
                { id: 'review_analysis', title: 'Review Analysis Details' }
              ]
            }
          }
        };
    }
  }

  // Conversational Decision Step - interactive decision making
  async handleConversationalDecisionStep(workflowState, userDecision) {
    // Ensure stepContext exists
    if (!workflowState.stepContext) {
      workflowState.stepContext = {};
    }
    
    if (!workflowState.stepContext?.decisionContext) {
      // First time in decision step - present options based on analysis
      const analysisData = workflowState.stepContext?.analysisData || {};
      
      workflowState.stepContext.decisionContext = {
        optionsPresented: true,
        awaitingDecision: true
      };

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 4, // Stay in step 4 for potential follow-ups
        isComplete: false,
        currentResponse: {
          requestId: `REQ_DECISIONS_${Date.now()}`,
          stepNumber: 4,
          responseType: "conversational_decision",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "decision_required",
            content: `Based on the analysis, here are your options:

            **Next Steps Available:**
            1. **Generate Flow XML** - Create actual Flow files for deployment
            2. **Create Migration Plan** - Detailed step-by-step conversion plan
            3. **Export Analysis** - Download complete analysis report
            4. **Continue Exploring** - Ask more questions about the analysis

            What would you like to do next?`,
            allowFollowUp: true,
            options: [
              { id: 'generate_xml', title: 'Generate Flow XML Files' },
              { id: 'migration_plan', title: 'Create Migration Plan' },
              { id: 'export_analysis', title: 'Export Analysis Report' },
              { id: 'keep_exploring', title: 'Continue Exploring Analysis' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Decision Point",
            description: "Choose next action based on analysis results",
            status: "interactive"
          }
        }
      };
    } else {
      // Handle user's decision choice
      return await this.handleDecisionStepInteraction(workflowState, userDecision);
    }
  }

  async handleDecisionStepInteraction(workflowState, userDecision) {
    const choice = userDecision?.choiceId;
    
    switch (choice) {
      case 'generate_xml':
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 5, // Move to XML generation
          isComplete: false,
          currentResponse: {
            requestId: `REQ_TO_XML_${Date.now()}`,
            stepNumber: 4,
            responseType: "step_transition",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "transition",
              content: "Moving to Flow XML generation step...",
              showProgress: true
            }
          }
        };
        
      case 'migration_plan':
        return await this.generateMigrationPlan(workflowState);
        
      case 'export_analysis':
        return await this.exportAnalysisReport(workflowState);
        
      case 'keep_exploring':
        return await this.handleConversationalAnalysisStep(workflowState, { choiceId: 'continue_exploring' });
        
      default:
        // Present options instead of auto-advancing
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 3, // Stay in step 3
          isComplete: false,
          currentResponse: {
            requestId: `REQ_ANALYSIS_OPTIONS_${Date.now()}`,
            stepNumber: 3,
            responseType: "conversational_analysis",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "options_request",
              content: "Based on the analysis, what would you like to do next?",
              allowFollowUp: true,
              options: [
                { id: 'complexity_questions', title: 'Ask about complexity assessment' },
                { id: 'consolidation_review', title: 'Review consolidation opportunities' },
                { id: 'continue_decisions', title: 'Continue to decision step' },
                { id: 'migration_plan', title: 'Generate migration plan' },
                { id: 'export_analysis', title: 'Export analysis report' }
              ]
            }
          }
        };
    }
  }

  // Conversational XML Generation Step - LLM generates Flow XML with back-and-forth
  async handleConversationalXMLGenerationStep(workflowState, userDecision) {
    // Ensure stepContext exists
    if (!workflowState.stepContext) {
      workflowState.stepContext = {};
    }
    
    if (!workflowState.stepContext?.xmlGenerationContext) {
      // First time in XML generation - get LLM to start generating XML
      const analysisData = workflowState.stepContext?.analysisData || {};
      const processingData = workflowState.stepContext?.processingData || {};
      
      // GET THE ACTUAL WORKFLOW DATA - This is what was missing!
      const discoveredWorkflows = workflowState.context?.discoveredWorkflows || [];
      
      // Filter for active workflows with actions
      const activeWorkflows = discoveredWorkflows.filter(workflow => 
        workflow.active && 
        workflow.actions && 
        (workflow.actions.immediate?.length > 0 || workflow.actions.timeBased?.length > 0)
      );
      
      // Call ObjectTransformService for batch XML generation
      if (!this.orchestrator.objectTransformService) {
        const { ObjectTransformService } = await import('./ObjectTransformService.js');
        this.orchestrator.objectTransformService = new ObjectTransformService(this.orchestrator);
      }

      const objectNames = [...new Set(activeWorkflows.map(w => w.object))];
      const xmlGeneration = await this.orchestrator.objectTransformService.transformByObjects(
        objectNames,
        activeWorkflows,
        {
          orgId: workflowState.orgId,
          userId: workflowState.userId
        }
      );

      workflowState.stepContext.xmlGenerationContext = {
        initialResponse: xmlGeneration.success ? (xmlGeneration.result?.response || xmlGeneration.data?.content || xmlGeneration.data) : xmlGeneration.content || xmlGeneration,
        awaitingClarification: true
      };

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 5, // Stay in step 5 for back-and-forth
        isComplete: false,
        currentResponse: {
          requestId: `REQ_XML_GEN_${Date.now()}`,
          stepNumber: 5,
          responseType: "conversational_xml_generation",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "xml_generation",
            content: xmlGeneration.success ? (xmlGeneration.result?.response || xmlGeneration.data?.content || xmlGeneration.data) : xmlGeneration.content || xmlGeneration,
            allowFollowUp: true,
            options: [
              { id: 'clarify_workflows', title: 'Specify workflows to convert' },
              { id: 'set_preferences', title: 'Set Flow structure preferences' },
              { id: 'generate_all', title: 'Generate XML for all workflows' }
            ]
          },
          timelineDisplay: {
            stepTitle: "LLM Flow XML Generation",
            description: "AI generating Flow metadata files with interactive clarifications",
            status: "interactive"
          }
        }
      };
    } else {
      // Handle user's clarifications for XML generation
      return await this.handleXMLGenerationInteraction(workflowState, userDecision);
    }
  }

  async handleXMLGenerationInteraction(workflowState, userDecision) {
    const choice = userDecision?.choiceId;
    const customInput = userDecision?.customInput;
    const xmlContext = workflowState.stepContext.xmlGenerationContext;
    const processingResults = workflowState.stepContext.processingResults || {};
    const workflowData = workflowState.stepContext.workflowData || {};
    
    // Handle specific choices
    switch (choice) {
      case 'clarify_workflows':
        // Provide object-by-object options for focused Flow conversion
        const objectBreakdown = processingResults.objectBreakdown || [];
        const topObjects = objectBreakdown.slice(0, 10); // Show top 10 objects
        
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 5, // Stay in step 5
          isComplete: false,
          currentResponse: {
            requestId: `REQ_XML_CLARIFY_${Date.now()}`,
            stepNumber: 5,
            responseType: "conversational_xml_generation",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "clarification_needed",
              content: `I found workflows across ${objectBreakdown.length} different objects. For better Flow generation, let's focus on specific objects:

**Objects with Workflows:**
${topObjects.map(obj => `â€¢ ${obj}`).join('\n')}
${objectBreakdown.length > 10 ? `\n...and ${objectBreakdown.length - 10} more objects` : ''}

Choose how you'd like to proceed:`,
              allowFollowUp: true,
              options: [
                { id: 'select_object', title: 'Convert workflows for a specific object' },
                { id: 'generate_by_priority', title: 'Generate by priority (Account, Contact, Opportunity first)' },
                { id: 'generate_batch_5', title: 'Generate first 5 objects as a batch' },
                { id: 'back_to_options', title: 'Back to main options' }
              ]
            }
          }
        };
        
      case 'generate_by_priority':
        // Focus on core Salesforce objects first
        const priorityObjects = ['Account', 'Contact', 'Lead', 'Opportunity', 'Case'];
        const availablePriorityObjects = priorityObjects.filter(obj => 
          (processingResults.objectBreakdown || []).includes(obj)
        );
        
        if (availablePriorityObjects.length === 0) {
          return this.generateFallbackXMLOptions(workflowState);
        }
        
        return this.generateXMLForObjects(workflowState, availablePriorityObjects, 'priority');
        
      case 'generate_batch_5':
        const firstBatch = (processingResults.objectBreakdown || []).slice(0, 5);
        if (firstBatch.length === 0) {
          return this.generateFallbackXMLOptions(workflowState);
        }
        return this.generateXMLForObjects(workflowState, firstBatch, 'batch');
        
      case 'select_object':
        // Let user specify which object
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 5,
          isComplete: false,
          currentResponse: {
            requestId: `REQ_XML_SELECT_${Date.now()}`,
            stepNumber: 5,
            responseType: "conversational_xml_generation",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "input_needed",
              content: "Please specify which object you'd like to generate Flow XML for:",
              allowFollowUp: true,
              options: [
                { id: 'Account', title: 'Account workflows' },
                { id: 'Contact', title: 'Contact workflows' },
                { id: 'Opportunity', title: 'Opportunity workflows' },
                { id: 'custom_object_input', title: 'Specify custom object' }
              ]
            }
          }
        };
        
      case 'generate_more_objects':
        // Allow user to convert additional objects after initial XML generation
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 5,
          isComplete: false,
          currentResponse: {
            requestId: `REQ_XML_MORE_${Date.now()}`,
            stepNumber: 5,
            responseType: "conversational_xml_generation",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "clarification_needed",
              content: `Select additional objects to convert to Flows:

**Available Objects:**
${(processingResults.objectBreakdown || []).map(obj => `â€¢ ${obj}`).join('\n')}

Choose how to proceed:`,
              allowFollowUp: true,
              options: [
                { id: 'select_object', title: 'Convert workflows for a specific object' },
                { id: 'generate_by_priority', title: 'Generate by priority (Account, Contact, Opportunity first)' },
                { id: 'generate_batch_5', title: 'Generate next 5 objects as a batch' },
                { id: 'back_to_options', title: 'Back to main options' }
              ]
            }
          }
        };
        
      case 'deploy_to_org':
        // Store the generated XML in context for deployment step
        if (workflowState.stepContext?.lastGeneratedXML) {
          workflowState.stepContext.generatedFlowXML = workflowState.stepContext.lastGeneratedXML;
          workflowState.stepContext.flowName = workflowState.stepContext.lastFlowName || 'ConvertedFlow';
          workflowState.stepContext.targetObject = workflowState.stepContext.lastTargetObject || 'Unknown';
        }
        
        // Move to deployment step - this should advance the workflow
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 6, // Move to step 6 (deployment/next phase)
          isComplete: false,
          currentResponse: {
            requestId: `REQ_DEPLOY_${Date.now()}`,
            stepNumber: 6,
            responseType: "step_transition",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "transition",
              content: "Moving to deployment phase...",
              showProgress: true
            },
            timelineDisplay: {
              stepTitle: "Deployment Phase",
              description: "Preparing Flow deployment to Salesforce org",
              status: "in_progress"
            }
          }
        };
        
      case 'continue_workflow':
        // Move to next step in the workflow
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 6, // Move to next step
          isComplete: false,
          currentResponse: {
            requestId: `REQ_CONTINUE_${Date.now()}`,
            stepNumber: 6,
            responseType: "step_transition", 
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "transition",
              content: "Continuing to next phase of workflow conversion...",
              showProgress: true
            },
            timelineDisplay: {
              stepTitle: "Next Phase",
              description: "Moving to workflow finalization and validation",
              status: "in_progress"
            }
          }
        };

      case 'back_to_options':
      case 'generate_all':
      default:
        // Fallback to original options
        return this.generateFallbackXMLOptions(workflowState);
    }
  }
  
  async generateFallbackXMLOptions(workflowState) {
    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: 5, // Stay in step 5
      isComplete: false,
      currentResponse: {
        requestId: `REQ_XML_OPTIONS_${Date.now()}`,
        stepNumber: 5,
        responseType: "conversational_xml_generation",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "options_request",
          content: "What would you like to do with the Flow XML generation?",
          allowFollowUp: true,
          options: [
            { id: 'clarify_workflows', title: 'Specify workflows to convert' },
            { id: 'set_preferences', title: 'Set Flow structure preferences' },
            { id: 'generate_all', title: 'Generate XML for all workflows' }
          ]
        }
      }
    };
  }

  async generateXMLForObjects(workflowState, objects, type = 'batch') {
    // Call ObjectTransformService for object-specific XML generation
    if (!this.orchestrator.objectTransformService) {
      const { ObjectTransformService } = await import('./ObjectTransformService.js');
      this.orchestrator.objectTransformService = new ObjectTransformService(this.orchestrator);
    }

    const objectWorkflows = workflowState.context?.discoveredWorkflows?.filter(w => objects.includes(w.object)) || [];

    const results = [];
    for (const objectName of objects) {
      const objectResult = await this.orchestrator.objectTransformService.transformObjectWorkflows(
        objectName,
        objectWorkflows,
        {
          orgId: workflowState.orgId,
          userId: workflowState.userId,
          type: type
        }
      );
      results.push(objectResult);
    }

    const xmlResponse = {
      success: true,
      data: {
        transformResults: results,
        objectCount: objects.length,
        objectList: objects.join(', ')
      }
    };
    // Handle the service response and format for client
    const responseContent = xmlResponse.success ?
      `Generated ${results.length} flow transformations for objects: ${objects.join(', ')}` :
      'Flow transformation failed';

    // Store generated XML in context for deployment
    workflowState.stepContext.lastGeneratedXML = responseContent;
    workflowState.stepContext.lastFlowName = `${objects[0]}_Workflow_${Date.now()}_Flow`;
    workflowState.stepContext.lastTargetObject = objects.join(', ');

    
    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: 5, // Stay in step 5 but indicate progress
      isComplete: false,
      currentResponse: {
        requestId: `REQ_XML_${type.toUpperCase()}_${Date.now()}`,
        stepNumber: 5,
        responseType: "conversational_xml_generation",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "xml_generated",
          content: `Generated Flow XML for ${type} conversion (${objectList}):

${responseContent}

What would you like to do next?`,
          allowFollowUp: true,
          options: [
            { id: 'generate_more_objects', title: 'Convert more objects' },
            { id: 'deploy_to_org', title: 'Deploy these Flows to Salesforce' },
            { id: 'continue_workflow', title: 'Continue to next step' }
          ]
        },
        timelineDisplay: {
          stepTitle: `Flow XML Generated - ${type} (${objects.length} objects)`,
          description: `Generated Flow metadata for: ${objectList}`,
          status: "interactive"
        }
      }
    };
  }

  // Conversational Deployment Step - interactive deployment process
  async handleConversationalDeploymentStep(workflowState, userDecision) {
    // Ensure stepContext exists
    if (!workflowState.stepContext) {
      workflowState.stepContext = {};
    }
    
    if (!workflowState.stepContext?.deploymentContext) {
      // First time in deployment step
      const xmlContext = workflowState.stepContext?.xmlGenerationContext;
      
      if (!xmlContext?.generatedXML) {
        throw new AppError('No generated XML available for deployment');
      }

      workflowState.stepContext.deploymentContext = {
        xmlReady: true,
        awaitingDeployment: true
      };

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 6, // Stay in step 6 for deployment interactions
        isComplete: false,
        currentResponse: {
          requestId: `REQ_DEPLOYMENT_${Date.now()}`,
          stepNumber: 6,
          responseType: "conversational_deployment",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "deployment_ready",
            content: `Ready to deploy Flow XML to your Salesforce org!
            
            **Deployment Options:**
            - **Direct Deploy**: Deploy immediately to your org
            - **Sandbox First**: Deploy to sandbox for testing
            - **Download Package**: Create deployment package for manual deployment
            
            **Safety Note**: I recommend testing in sandbox first before production deployment.
            
            How would you like to proceed?`,
            allowFollowUp: true,
            options: [
              { id: 'deploy_sandbox', title: 'Deploy to Sandbox First' },
              { id: 'deploy_production', title: 'Deploy Directly to Production' },
              { id: 'download_package', title: 'Download Deployment Package' },
              { id: 'test_first', title: 'Let me test this first' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Ready for Deployment",
            description: "Flow XML ready for deployment to Salesforce",
            status: "interactive"
          }
        }
      };
    } else {
      // Handle user's deployment choice
      return await this.handleDeploymentInteraction(workflowState, userDecision);
    }
  }

  async handleDeploymentInteraction(workflowState, userDecision) {
    const choice = userDecision?.choiceId;
    const deploymentContext = workflowState.stepContext.deploymentContext;
    const xmlContext = workflowState.stepContext.xmlGenerationContext;
    
    switch (choice) {
      case 'deploy_sandbox':
        return await this.executeDeployment(workflowState, 'sandbox');
        
      case 'deploy_production':
        return await this.executeDeployment(workflowState, 'production');
        
      case 'download_package':
        return await this.createDeploymentPackage(workflowState);
        
      case 'test_first':
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 6, // Stay in step 6
          isComplete: false,
          currentResponse: {
            requestId: `REQ_TEST_INFO_${Date.now()}`,
            stepNumber: 6,
            responseType: "conversational_deployment",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "testing_guidance",
              content: `Great choice! Here's how to test the generated Flows:
              
              1. **Deploy to Sandbox** first
              2. **Create test records** that trigger the Flow conditions
              3. **Verify Flow execution** in Setup > Flows > Flow History
              4. **Compare results** with original workflow behavior
              5. **Run existing tests** to ensure no regressions
              
              Would you like me to deploy to sandbox now or provide more testing guidance?`,
              allowFollowUp: true,
              options: [
                { id: 'deploy_sandbox', title: 'Deploy to Sandbox Now' },
                { id: 'testing_checklist', title: 'Get Testing Checklist' },
                { id: 'rollback_plan', title: 'Discuss Rollback Strategy' }
              ]
            }
          }
        };
        
      default:
        // Present options instead of auto-advancing
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: 6, // Stay in step 6
          isComplete: false,
          currentResponse: {
            requestId: `REQ_DEPLOYMENT_OPTIONS_${Date.now()}`,
            stepNumber: 6,
            responseType: "conversational_deployment",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "options_request",
              content: "How would you like to deploy your Flow XML?",
              allowFollowUp: true,
              options: [
                { id: 'deploy_sandbox', title: 'Deploy to Sandbox First' },
                { id: 'deploy_production', title: 'Deploy Directly to Production' },
                { id: 'download_package', title: 'Download Deployment Package' },
                { id: 'test_first', title: 'Let me test this first' }
              ]
            }
          }
        };
    }
  }

  async handleInitializationStep(workflowState, stepIndex, stepInfo, userDecision) {
    // Simulate initialization delay
    await this.delay(1000);

    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: stepIndex + 1,
      isComplete: false,
      currentResponse: {
        requestId: `REQ_INIT_${Date.now()}`,
        stepNumber: stepIndex,
        responseType: "analysis_progress",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "progress",
          content: `${stepInfo.title} completed. Connecting to Salesforce...`,
          showProgress: true
        },
        timelineDisplay: {
          stepTitle: stepInfo.title,
          description: "Environment setup complete, ready for analysis",
          businessContext: `${workflowState.serviceType} initialized successfully`,
          status: "complete",
          progress: 100,
          estimatedDuration: null
        }
      }
    };
  }

  async handleDiscoveryStep(workflowState, stepIndex, stepInfo, userDecision) {
    // Call actual discovery service if it's WorkflowDiscoveryService
    if (workflowState.serviceType === 'WorkflowDiscoveryService') {
      return await this.handleWorkflowDiscoveryStep(workflowState, stepIndex);
    }

    // Generic discovery step
    return this.generateGenericStepResponse(workflowState, stepIndex, stepInfo);
  }

  async handleWorkflowDiscoveryStep(workflowState, stepIndex) {
    try {
      // Use cache-aware service call for workflow discovery
      const summary = await this.callServiceWithCache(
        'WorkflowDiscoveryService',
        'getSummary',
        [workflowState.orgId],
        {
          organizationId: workflowState.organizationId,
          sessionId: workflowState.sessionId
        }
      );

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: stepIndex + 1,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_DISCOVERY_${Date.now()}`,
          stepNumber: stepIndex,
          responseType: "analysis_progress",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "progress",
            content: `Discovered ${summary.totalActiveWorkflows} workflow rules across ${summary.affectedObjects.length} objects. Analyzing complexity...`,
            showProgress: true
          },
          timelineDisplay: {
            stepTitle: "Workflow Rules Discovered",
            description: `Found ${summary.totalActiveWorkflows} active workflow rules`,
            businessContext: "These workflow rules are candidates for modern Flow conversion",
            status: "complete",
            progress: 100,
            metrics: [
              { key: "workflows", label: "Workflow Rules", value: summary.totalActiveWorkflows.toString() },
              { key: "objects", label: "Objects Affected", value: summary.affectedObjects.length.toString() }
            ],
            serviceCalls: this.getServiceCallsForStep(workflowState)
          },
          discoveryData: summary
        }
      };

    } catch (error) {
      return this.generateErrorResponse(workflowState, stepIndex, error);
    }
  }

  async handleAnalysisStep(workflowState, stepIndex, stepInfo, userDecision) {
    // Call detailed analysis for WorkflowDiscoveryService
    if (workflowState.serviceType === 'WorkflowDiscoveryService') {
      return await this.handleWorkflowAnalysisStep(workflowState, stepIndex);
    }

    return this.generateGenericStepResponse(workflowState, stepIndex, stepInfo);
  }

  async handleWorkflowAnalysisStep(workflowState, stepIndex) {
    try {
      const workflowService = this.orchestrator.workflowDiscoveryService;
      const detailedData = await workflowService.discoverAllWorkflowRules(workflowState.orgId);

      // Store workflows in context for subsequent steps
      workflowState.context.discoveredWorkflows = detailedData.workflows;

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: stepIndex + 1,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_ANALYSIS_${Date.now()}`,
          stepNumber: stepIndex,
          responseType: "analysis_complete",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "analysis_complete",
            content: `Analysis complete! Found ${detailedData.workflows.length} workflow rules with ${detailedData.workflows.reduce((sum, w) => sum + w.actions.length, 0)} total actions.`,
            hasResults: true,
            resultsSummary: `${detailedData.workflows.length} workflows analyzed`,
            results: {
              totalWorkflows: detailedData.workflows.length,
              totalActions: detailedData.workflows.reduce((sum, w) => sum + w.actions.length, 0),
              conversionCandidates: detailedData.workflows.length
            }
          },
          timelineDisplay: {
            stepTitle: "Workflow Analysis Complete",
            description: `Analyzed ${detailedData.workflows.length} workflow rules in detail`,
            businessContext: "Ready for Flow conversion recommendations",
            status: "complete",
            progress: 100,
            metrics: [
              { key: "analyzed", label: "Workflows Analyzed", value: detailedData.workflows.length.toString() },
              { key: "actions", label: "Total Actions", value: detailedData.workflows.reduce((sum, w) => sum + w.actions.length, 0).toString() }
            ]
          },
          workflowData: detailedData
        }
      };

    } catch (error) {
      return this.generateErrorResponse(workflowState, stepIndex, error);
    }
  }

  async handleComplexityAssessmentStep(workflowState, stepIndex, stepInfo, userDecision) {
    try {
      // Get workflows from previous step or discover them with cache
      let workflows = workflowState.context.discoveredWorkflows;
      
      if (!workflows) {
        workflows = await this.callServiceWithCache(
          'WorkflowDiscoveryService',
          'discoverWorkflowRules',
          [],
          {
            organizationId: workflowState.organizationId,
            sessionId: workflowState.sessionId
          }
        );
        workflowState.context.discoveredWorkflows = workflows;
      }
      
      // Calculate complexity scores based on the design document rules
      const complexityAnalysis = this.assessWorkflowComplexity(workflows);
      
      // Store in context for later steps
      workflowState.context.complexityData = complexityAnalysis;
      
      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: stepIndex + 1,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_COMPLEXITY_${Date.now()}`,
          stepNumber: stepIndex,
          responseType: "complexity_complete",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "analysis_progress",
            content: `Complexity assessment complete! ${complexityAnalysis.simple} simple, ${complexityAnalysis.moderate} moderate, ${complexityAnalysis.complex} complex workflows identified.`,
            showProgress: true
          },
          timelineDisplay: {
            stepTitle: "Complexity Assessed",
            description: `Analyzed complexity of ${workflows.length} workflow rules`,
            businessContext: "Categorized workflows by migration effort required",
            status: "complete",
            progress: 100,
            metrics: [
              { key: "simple", label: "Simple (Before-save)", value: complexityAnalysis.simple.toString() },
              { key: "moderate", label: "Moderate (After-save)", value: complexityAnalysis.moderate.toString() },
              { key: "complex", label: "Complex (Multi-flow)", value: complexityAnalysis.complex.toString() }
            ]
          },
          complexityData: complexityAnalysis
        }
      };
    } catch (error) {
      return this.generateErrorResponse(workflowState, stepIndex, error);
    }
  }

  async handleConsolidationAnalysisStep(workflowState, stepIndex, stepInfo, userDecision) {
    try {
      const workflows = workflowState.context.discoveredWorkflows || [];
      
      // Group workflows by object and analyze consolidation opportunities
      const consolidationAnalysis = this.analyzeConsolidationOpportunities(workflows);
      
      // Store in context for later steps
      workflowState.context.consolidationData = consolidationAnalysis;
      
      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: stepIndex + 1,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_CONSOLIDATION_${Date.now()}`,
          stepNumber: stepIndex,
          responseType: "consolidation_complete",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "analysis_progress",
            content: `Found ${consolidationAnalysis.opportunities} consolidation opportunities. Can reduce ${consolidationAnalysis.totalWorkflows} workflows to ${consolidationAnalysis.recommendedFlows} flows.`,
            showProgress: true
          },
          timelineDisplay: {
            stepTitle: "Consolidation Analysis Complete",
            description: `Identified opportunities to consolidate workflows by object`,
            businessContext: "Optimizing workflow to flow migration strategy",
            status: "complete",
            progress: 100,
            metrics: [
              { key: "current", label: "Current Workflows", value: consolidationAnalysis.totalWorkflows.toString() },
              { key: "recommended", label: "Recommended Flows", value: consolidationAnalysis.recommendedFlows.toString() },
              { key: "reduction", label: "Reduction %", value: consolidationAnalysis.reductionPercent + "%" }
            ]
          },
          consolidationData: consolidationAnalysis
        }
      };
    } catch (error) {
      return this.generateErrorResponse(workflowState, stepIndex, error);
    }
  }

  async handleConversionPlanStep(workflowState, stepIndex, stepInfo, userDecision) {
    try {
      const complexityData = workflowState.context.complexityData || {};
      const consolidationData = workflowState.context.consolidationData || {};
      
      // Generate conversion plan based on analysis
      const conversionPlan = await this.generateConversionPlan(workflowState);
      
      // Store in context for decision step
      workflowState.context.conversionPlan = conversionPlan;
      
      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: stepIndex + 1,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_PLAN_${Date.now()}`,
          stepNumber: stepIndex,
          responseType: "plan_generated",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "plan_complete",
            content: `Conversion plan created! ${conversionPlan.batches.length} migration batches over ${conversionPlan.estimatedWeeks} weeks.`,
            hasPlan: true,
            planSummary: {
              totalWorkflows: conversionPlan.totalWorkflows,
              migrationBatches: conversionPlan.batches.length,
              estimatedEffort: `${conversionPlan.estimatedWeeks} weeks`,
              riskLevel: conversionPlan.overallRisk
            }
          },
          timelineDisplay: {
            stepTitle: "Conversion Plan Ready",
            description: "Migration strategy and timeline prepared",
            businessContext: "Ready for review and approval",
            status: "complete",
            progress: 100,
            metrics: [
              { key: "batches", label: "Migration Batches", value: conversionPlan.batches.length.toString() },
              { key: "duration", label: "Total Duration", value: `${conversionPlan.estimatedWeeks} weeks` }
            ]
          },
          conversionPlan: conversionPlan
        }
      };
    } catch (error) {
      return this.generateErrorResponse(workflowState, stepIndex, error);
    }
  }

  async handleDeploymentStep(workflowState, stepIndex, stepInfo, userDecision) {
    try {
      const { choiceId, customInput } = userDecision || {};
      
      // Get Flow XML from context (generated in step 5)
      const flowXML = workflowState.stepContext?.generatedFlowXML;
      const flowName = workflowState.stepContext?.flowName;
      const objectName = workflowState.stepContext?.targetObject;
      
      if (!flowXML) {
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: stepIndex,
          isComplete: false,
          currentResponse: {
            requestId: `REQ_DEPLOY_NO_XML_${Date.now()}`,
            stepNumber: stepIndex,
            responseType: "deployment_error",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "error",
              content: "No Flow XML found to deploy. Please generate Flow XML first.",
              options: [
                { id: 'back_to_generation', title: 'Back to XML Generation' },
                { id: 'restart', title: 'Restart Workflow' }
              ]
            }
          }
        };
      }
      
      // Handle deployment choices
      if (!choiceId || choiceId === 'start_deployment') {
        // Show deployment options
        const orgList = await this.getDeploymentTargets(workflowState.orgId);
        
        return {
          workflowId: workflowState.workflowId,
          nextStepIndex: stepIndex,
          isComplete: false,
          currentResponse: {
            requestId: `REQ_DEPLOY_OPTIONS_${Date.now()}`,
            stepNumber: stepIndex,
            responseType: "deployment_options",
            timestamp: new Date().toISOString(),
            agentDisplay: {
              messageType: "deployment_setup",
              content: `Ready to deploy Flow: ${flowName}
              
Target Object: ${objectName}
Flow Type: Record-Triggered Flow
Status: Will be deployed as Active

Select deployment target:`,
              options: orgList.map(org => ({
                id: `deploy_to_${org.orgId}`,
                title: org.isDefault ? `Deploy to Same Org (${org.orgName})` : `Deploy to ${org.orgName}`,
                metadata: { targetOrgId: org.orgId, orgType: org.orgType }
              })).concat([
                { id: 'deploy_as_draft', title: 'Deploy as Draft (Inactive)' },
                { id: 'cancel_deployment', title: 'Cancel Deployment' }
              ])
            },
            timelineDisplay: {
              stepTitle: "Deployment Configuration",
              description: "Configuring Flow deployment settings",
              status: "interactive"
            }
          }
        };
      }
      
      // Handle actual deployment
      if (choiceId?.startsWith('deploy_to_')) {
        const targetOrgId = choiceId.replace('deploy_to_', '');
        
        // Get deployment service
        const deploymentService = await this.orchestrator.getService('FlowDeploymentService');
        if (!deploymentService) {
          throw new AppError('Deployment service not available', 503);
        }
        
        // Start deployment
        const deployResult = await deploymentService.deployFlowXML({
          sourceOrgId: workflowState.orgId,
          targetOrgId,
          userId: workflowState.userId,
          flowXML,
          flowName,
          objectName,
          workflowRuleIds: workflowState.stepContext?.workflowRuleIds || []
        });
        
        if (deployResult.success) {
          return {
            workflowId: workflowState.workflowId,
            nextStepIndex: stepIndex + 1, // Move to results/completion
            isComplete: false,
            currentResponse: {
              requestId: `REQ_DEPLOY_SUCCESS_${Date.now()}`,
              stepNumber: stepIndex,
              responseType: "deployment_success",
              timestamp: new Date().toISOString(),
              agentDisplay: {
                messageType: "success",
                content: `Flow deployed successfully!

Flow Name: ${flowName}
Flow ID: ${deployResult.flowId}
Target Org: ${targetOrgId === workflowState.orgId ? 'Same Org' : targetOrgId}
Status: Active

The Flow is now live and will handle all workflow rule functionality.`,
                options: [
                  { id: 'deploy_more', title: 'Deploy More Flows' },
                  { id: 'view_results', title: 'View Deployment Results' },
                  { id: 'complete', title: 'Complete Workflow' }
                ]
              },
              timelineDisplay: {
                stepTitle: "Deployment Complete",
                description: `Successfully deployed ${flowName}`,
                status: "complete",
                progress: 100
              }
            }
          };
        } else {
          // Deployment failed
          return {
            workflowId: workflowState.workflowId,
            nextStepIndex: stepIndex,
            isComplete: false,
            currentResponse: {
              requestId: `REQ_DEPLOY_FAILED_${Date.now()}`,
              stepNumber: stepIndex,
              responseType: "deployment_failed",
              timestamp: new Date().toISOString(),
              agentDisplay: {
                messageType: "error",
                content: `Deployment failed:

${deployResult.errors?.join('\n') || 'Unknown error'}

Would you like to:`,
                options: [
                  { id: 'retry_deployment', title: 'Retry Deployment' },
                  { id: 'deploy_as_draft', title: 'Deploy as Draft Instead' },
                  { id: 'back_to_generation', title: 'Back to XML Generation' }
                ]
              }
            }
          };
        }
      }
      
      // Handle other deployment choices
      switch (choiceId) {
        case 'cancel_deployment':
        case 'back_to_generation':
          return {
            workflowId: workflowState.workflowId,
            nextStepIndex: 5, // Back to XML generation
            isComplete: false,
            currentResponse: {
              requestId: `REQ_BACK_TO_GEN_${Date.now()}`,
              stepNumber: 5,
              responseType: "step_transition",
              timestamp: new Date().toISOString(),
              agentDisplay: {
                messageType: "transition",
                content: "Returning to Flow XML generation...",
                showProgress: true
              }
            }
          };
          
        case 'deploy_more':
          // Allow deploying additional flows
          return {
            workflowId: workflowState.workflowId,
            nextStepIndex: 5, // Back to XML generation for more flows
            isComplete: false,
            currentResponse: {
              requestId: `REQ_MORE_FLOWS_${Date.now()}`,
              stepNumber: 5,
              responseType: "step_transition",
              timestamp: new Date().toISOString(),
              agentDisplay: {
                messageType: "transition",
                content: "Returning to generate more Flows...",
                showProgress: true
              }
            }
          };
          
        case 'complete':
        case 'view_results':
          return {
            workflowId: workflowState.workflowId,
            nextStepIndex: stepIndex + 1, // Move to results
            isComplete: true,
            currentResponse: {
              requestId: `REQ_COMPLETE_${Date.now()}`,
              stepNumber: stepIndex + 1,
              responseType: "workflow_complete",
              timestamp: new Date().toISOString(),
              agentDisplay: {
                messageType: "complete",
                content: "Workflow to Flow conversion completed successfully!",
                showSummary: true
              }
            }
          };
          
        default:
          return this.generateFallbackXMLOptions(workflowState);
      }
      
    } catch (error) {
      return this.generateErrorResponse(workflowState, stepIndex, error);
    }
  }

  async getDeploymentTargets(sourceOrgId) {
    try {
      const deploymentService = await this.orchestrator.getService('FlowDeploymentService');
      if (deploymentService?.listDeploymentTargets) {
        return await deploymentService.listDeploymentTargets(sourceOrgId);
      }
    } catch (error) {
      this.logger.error('Failed to get deployment targets:', error);
    }
    
    // Fallback to same org only
    return [{
      orgId: sourceOrgId,
      orgName: 'Current Org',
      orgType: 'source',
      isDefault: true,
      isConnected: true
    }];
  }

  async handleDecisionStep(workflowState, stepIndex, stepInfo, userDecision) {
    // Enhanced decision step with workflow conversion options
    const hasConversionPlan = workflowState.context.conversionPlan !== undefined;
    
    const options = hasConversionPlan ? [
      {
        id: "approve_plan",
        label: "1. Approve Conversion Plan",
        description: "Proceed with the recommended migration strategy"
      },
      {
        id: "generate_flow_xml",
        label: "2. Generate Flow XML",
        description: "Create Flow metadata files for selected workflows"
      },
      {
        id: "modify_plan",
        label: "3. Modify Plan",
        description: "Adjust consolidation strategy or priorities"
      },
      {
        id: "export_analysis",
        label: "4. Export Analysis",
        description: "Download complete analysis and conversion plan"
      }
    ] : [
      {
        id: "create_conversion_plan",
        label: "1. Create Conversion Plan",
        description: "Analyze which workflows can be consolidated into Flows"
      },
      {
        id: "review_details",
        label: "2. Review Details",
        description: "Review individual workflow rules in detail"
      },
      {
        id: "export_results",
        label: "3. Export Results",
        description: "Generate detailed report for download"
      }
    ];
    
    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: stepIndex + 1,
      isComplete: false,
      currentResponse: {
        requestId: `REQ_DECISION_${Date.now()}`,
        stepNumber: stepIndex,
        responseType: "decision_required",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "decision_required",
          content: hasConversionPlan ? 
            "Conversion plan ready! Choose how you'd like to proceed:" :
            "Analysis complete! Choose how you'd like to proceed:",
          decisionPrompt: "What would you like to do next?",
          options: options,
          allowCustomInput: true
        },
        timelineDisplay: {
          stepTitle: "Awaiting Decision",
          description: "User input required to proceed",
          businessContext: hasConversionPlan ? 
            "Conversion plan ready for approval" :
            "Ready to proceed based on your preferences",
          status: "waiting_input",
          progress: 100
        }
      }
    };
  }

  async handleResultsStep(workflowState, stepIndex, stepInfo, userDecision) {
    return this.generateCompletionResponse(workflowState, stepIndex);
  }

  generateGenericStepResponse(workflowState, stepIndex, stepInfo) {
    const isComplete = stepIndex >= workflowState.totalSteps;

    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: stepIndex + 1,
      isComplete,
      currentResponse: {
        requestId: `REQ_GENERIC_${Date.now()}`,
        stepNumber: stepIndex,
        responseType: isComplete ? "workflow_complete" : "analysis_progress",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: isComplete ? "workflow_complete" : "progress",
          content: isComplete ? "Analysis completed successfully!" : `Processing ${stepInfo.title}...`,
          showProgress: !isComplete
        },
        timelineDisplay: {
          stepTitle: stepInfo.title,
          description: isComplete ? "All tasks completed" : "Processing step",
          businessContext: "Analysis in progress",
          status: isComplete ? "complete" : "in_progress",
          progress: Math.round((stepIndex / workflowState.totalSteps) * 100),
          estimatedDuration: isComplete ? null : "30 seconds"
        }
      }
    };
  }

  generateCompletionResponse(workflowState, stepIndex) {
    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: stepIndex + 1,
      isComplete: true,
      currentResponse: {
        requestId: `REQ_COMPLETE_${Date.now()}`,
        stepNumber: stepIndex,
        responseType: "workflow_complete",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "workflow_complete",
          content: "Workflow completed successfully!",
          isComplete: true,
          workflowSummary: {
            totalSteps: workflowState.totalSteps,
            completedSteps: stepIndex,
            duration: this.calculateDuration(workflowState.startTime),
            success: "Complete"
          }
        },
        timelineDisplay: {
          stepTitle: "Workflow Complete",
          description: "All analysis steps completed successfully",
          businessContext: "Analysis finished - ready for next steps",
          status: "complete",
          progress: 100
        }
      }
    };
  }

  generateErrorResponse(workflowState, stepIndex, error) {
    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: stepIndex + 1,
      isComplete: true,
      currentResponse: {
        requestId: `REQ_ERROR_${Date.now()}`,
        stepNumber: stepIndex,
        responseType: "workflow_error",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "error",
          content: `Error during analysis: ${error.message}`,
          hasError: true,
          errorDetails: error.message
        },
        timelineDisplay: {
          stepTitle: "Analysis Error",
          description: "Error occurred during processing",
          businessContext: "Please check configuration and retry",
          status: "failed",
          progress: 0
        },
        error: error.message
      }
    };
  }

  async generateDecisionResponse(workflowState, choiceId, customInput) {
    const content = customInput ? 
      `Processing your custom request: "${customInput}"` :
      `Executing choice: ${choiceId}`;

    return {
      workflowId: workflowState.workflowId,
      currentResponse: {
        requestId: `REQ_DECISION_${Date.now()}`,
        stepNumber: workflowState.currentStep + 0.5,
        responseType: customInput ? "custom_execution" : "choice_execution",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "processing",
          content,
          showProgress: true
        },
        timelineDisplay: {
          stepTitle: customInput ? "Custom Processing" : "Executing Choice",
          description: "Processing your selection",
          businessContext: customInput || `User selected: ${choiceId}`,
          status: "in_progress",
          progress: 75,
          estimatedDuration: "30 seconds"
        }
      },
      isComplete: false
    };
  }

  async completeWorkflow(workflowId) {
    const workflowState = this.activeWorkflows.get(workflowId);
    
    if (workflowState) {
      workflowState.status = 'completed';
      workflowState.endTime = new Date().toISOString();

      // Move to history
      this.workflowHistory.set(workflowId, {
        ...workflowState,
        summary: {
          status: 'completed',
          stepsCompleted: workflowState.currentStep,
          totalSteps: workflowState.totalSteps,
          duration: this.calculateDuration(workflowState.startTime)
        }
      });

      // Cleanup active state
      this.activeWorkflows.delete(workflowId);
      if (this.userSessions.has(workflowState.userId)) {
        this.userSessions.get(workflowState.userId).delete(workflowId);
      }

      this.emit('workflowCompleted', {
        workflowId,
        orgId: workflowState.orgId,
        userId: workflowState.userId,
        duration: this.calculateDuration(workflowState.startTime)
      });
    }
  }

  // Workflow Analysis Methods (Based on Design Document)

  assessWorkflowComplexity(workflows) {
    const complexity = {
      simple: 0,
      moderate: 0,
      complex: 0,
      details: []
    };

    workflows.forEach(workflow => {
      let score = 0;
      const factors = [];

      // Complexity scoring based on design document
      if (workflow.formula && workflow.formula.includes('.')) {
        score += 2;
        factors.push('cross-object formula');
      }
      if (workflow.timeTriggers && workflow.timeTriggers.length > 0) {
        score += 2;
        factors.push('time-based actions');
      }
      if (workflow.outboundMessages && workflow.outboundMessages.length > 0) {
        score += 2;
        factors.push('outbound messages');
      }
      if (workflow.reEvaluate === 'true') {
        score += 2;
        factors.push('re-evaluation enabled');
      }
      if (workflow.actions && workflow.actions.length > 3) {
        score += 1;
        factors.push('>3 actions');
      }
      if (workflow.actions && this.hasMultipleConcerns(workflow.actions)) {
        score += 1;
        factors.push('multiple action types');
      }

      // Categorize based on score
      let category;
      if (score <= 2) {
        complexity.simple++;
        category = 'simple';
      } else if (score <= 5) {
        complexity.moderate++;
        category = 'moderate';
      } else {
        complexity.complex++;
        category = 'complex';
      }

      complexity.details.push({
        name: workflow.fullName,
        object: workflow.object,
        score,
        category,
        factors,
        recommendedFlow: score <= 2 ? 'Before-save' : 'After-save'
      });
    });

    return complexity;
  }

  analyzeConsolidationOpportunities(workflows) {
    // Group workflows by object
    const byObject = {};
    workflows.forEach(wf => {
      const obj = wf.object || 'Unknown';
      if (!byObject[obj]) {
        byObject[obj] = [];
      }
      byObject[obj].push(wf);
    });

    let totalOpportunities = 0;
    let recommendedFlows = 0;
    const consolidationDetails = [];

    Object.entries(byObject).forEach(([object, wfs]) => {
      const beforeSaveCandidates = wfs.filter(w => this.isBeforeSaveCandidate(w));
      const afterSaveCandidates = wfs.filter(w => !this.isBeforeSaveCandidate(w));
      
      // Calculate recommended flows for this object
      const neededFlows = (beforeSaveCandidates.length > 0 ? 1 : 0) + 
                         (afterSaveCandidates.length > 0 ? 1 : 0);
      
      if (wfs.length > neededFlows) {
        totalOpportunities++;
      }
      
      recommendedFlows += neededFlows;
      
      consolidationDetails.push({
        object,
        currentWorkflows: wfs.length,
        recommendedFlows: neededFlows,
        beforeSaveCandidates: beforeSaveCandidates.length,
        afterSaveCandidates: afterSaveCandidates.length,
        consolidationRatio: `${wfs.length}:${neededFlows}`
      });
    });

    const totalWorkflows = workflows.length;
    const reductionPercent = Math.round((1 - recommendedFlows / totalWorkflows) * 100);

    return {
      opportunities: totalOpportunities,
      totalWorkflows,
      recommendedFlows,
      reductionPercent,
      byObject: consolidationDetails
    };
  }

  async generateConversionPlan(workflowState) {
    const workflows = workflowState.context.discoveredWorkflows || [];
    const complexityData = workflowState.context.complexityData || {};
    const consolidationData = workflowState.context.consolidationData || {};

    // Create migration batches based on complexity and risk
    const batches = [
      {
        batchNumber: 1,
        name: "Simple Field Updates",
        workflows: complexityData.details?.filter(w => w.category === 'simple') || [],
        estimatedWeeks: 2,
        riskLevel: "LOW",
        description: "Before-save flows with simple field updates only"
      },
      {
        batchNumber: 2,
        name: "Moderate Complexity",
        workflows: complexityData.details?.filter(w => w.category === 'moderate') || [],
        estimatedWeeks: 3,
        riskLevel: "MEDIUM",
        description: "After-save flows with emails, tasks, and related updates"
      },
      {
        batchNumber: 3,
        name: "Complex Workflows",
        workflows: complexityData.details?.filter(w => w.category === 'complex') || [],
        estimatedWeeks: 4,
        riskLevel: "HIGH",
        description: "Multi-flow implementations with time-based actions and callouts"
      }
    ].filter(batch => batch.workflows.length > 0);

    const totalWeeks = batches.reduce((sum, b) => sum + b.estimatedWeeks, 0) + 2; // +2 for planning/testing
    const overallRisk = complexityData.complex > 0 ? "HIGH" : 
                       complexityData.moderate > 0 ? "MEDIUM" : "LOW";

    return {
      totalWorkflows: workflows.length,
      batches,
      estimatedWeeks: totalWeeks,
      overallRisk,
      consolidationStrategy: consolidationData,
      timeline: {
        planning: "2 weeks",
        implementation: `${totalWeeks - 2} weeks`,
        testing: "Included in implementation",
        rollout: "Phased by batch"
      },
      recommendations: [
        "Start with simple workflows to build confidence",
        "Test thoroughly in sandbox before production",
        "Maintain parallel execution initially for validation",
        "Document all conversion decisions for audit trail"
      ]
    };
  }

  isBeforeSaveCandidate(workflow) {
    // Check if workflow only has same-record field updates
    if (!workflow.actions) return false;
    
    return workflow.actions.every(action => 
      action.type === 'FieldUpdate' && 
      !action.crossObject &&
      !action.formula?.includes('.')
    );
  }

  hasMultipleConcerns(actions) {
    if (!actions) return false;
    const types = new Set(actions.map(a => a.type));
    return types.size > 1;
  }

  // Utility methods

  determineWorkflowType(serviceType) {
    const typeMap = {
      'WorkflowDiscoveryService': 'workflowDiscovery',
      'LabelInspectorService': 'labelAnalysis',
      'MetadataInspectionService': 'metadataInspection',
      'PermissionSecurityAuditService': 'permissionSecurityAudit',
      'PermissionAnalysisService': 'permissionAnalysis',
      'AIRemediationService': 'aiRemediation',
      'ComprehensiveAnalysisService': 'comprehensivePermissionAnalysis'
    };
    return typeMap[serviceType] || 'analysis';
  }

  estimateTotalSteps(serviceType) {
    const template = this.workflowTemplates.get(serviceType);
    return template ? template.totalSteps : 3;
  }

  generateWorkflowId(serviceType) {
    return `WF_${serviceType}_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
  }

  generateSessionId() {
    return `SESSION_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  calculateDuration(startTime) {
    const start = new Date(startTime);
    const now = new Date();
    const diffMs = now - start;
    const minutes = Math.floor(diffMs / 60000);
    const seconds = Math.floor((diffMs % 60000) / 1000);
    return `${minutes}m ${seconds}s`;
  }

  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Service status and cleanup methods

  getActiveWorkflows() {
    return Array.from(this.activeWorkflows.values());
  }

  getWorkflowHistory(limit = 50) {
    return Array.from(this.workflowHistory.values()).slice(-limit);
  }

  getUserActiveWorkflows(userId) {
    const userWorkflows = this.userSessions.get(userId);
    if (!userWorkflows) return [];
    
    return Array.from(userWorkflows).map(workflowId => 
      this.activeWorkflows.get(workflowId)
    ).filter(Boolean);
  }

  async cleanup() {
    // Cleanup expired workflows (older than 1 hour)
    const oneHourAgo = new Date(Date.now() - 3600000);
    
    for (const [workflowId, workflow] of this.activeWorkflows) {
      if (new Date(workflow.lastUpdate) < oneHourAgo) {
        await this.cancelExecution(workflow.orgId, workflow.userId, workflowId, 'Expired');
      }
    }
  }

  // Helper methods for the conversational workflow system

  /**
   * Process workflow data (regular function, not LLM)
   */
  async processWorkflowData(rawData) {
    const rules = rawData.rules || [];
    
    this.logger.info('ðŸ” DEBUG: processWorkflowData - Starting', {
      totalRules: rules.length,
      hasRules: !!rules && rules.length > 0,
      sampleRule: rules[0] ? {
        id: rules[0].id,
        name: rules[0].name,
        hasDetails: !!rules[0].details,
        details: rules[0].details,
        hasActions: !!rules[0].actions,
        actionsType: typeof rules[0].actions,
        hasWorkflowActionReferences: !!rules[0].workflowActionReferences,
        workflowActionReferencesLength: rules[0].workflowActionReferences?.length || 0,
        hasMetadata: !!rules[0].metadata,
        metadataKeys: rules[0].metadata ? Object.keys(rules[0].metadata) : [],
        availableRuleKeys: Object.keys(rules[0])
      } : null
    });

    // Quick scan to see how many rules have action data
    let rulesWithDetails = 0;
    let rulesWithActions = 0;
    let rulesWithMetadataActions = 0;
    let rulesWithActionReferences = 0;
    
    rules.forEach(rule => {
      if (rule.details) rulesWithDetails++;
      if (rule.actions) rulesWithActions++;
      if (rule.metadata?.actions) rulesWithMetadataActions++;
      if (rule.workflowActionReferences?.length > 0) rulesWithActionReferences++;
    });
    
    this.logger.info('ðŸ” DEBUG: Action data availability scan', {
      totalRules: rules.length,
      rulesWithDetails,
      rulesWithActions,
      rulesWithMetadataActions,
      rulesWithActionReferences
    });
    
    let fieldUpdates = 0;
    let emailAlerts = 0;
    let tasks = 0;
    let outboundMessages = 0;
    let otherActions = 0;
    const objectsSet = new Set();
    
    rules.forEach((rule, index) => {
      if (rule.objectApiName) {
        objectsSet.add(rule.objectApiName);
      }
      
      let ruleFieldUpdates = 0;
      let ruleEmailAlerts = 0;
      let ruleTasks = 0;
      let ruleOutbound = 0;
      let ruleOther = 0;
      let actionSource = 'none';
      
      // Priority 1: Check rule.actions (direct counts from WorkflowDiscoveryService)
      if (rule.actions && typeof rule.actions === 'object' && !Array.isArray(rule.actions)) {
        ruleFieldUpdates = rule.actions.fieldUpdates || 0;
        ruleEmailAlerts = rule.actions.emailAlerts || 0;
        ruleTasks = rule.actions.tasks || 0;
        ruleOutbound = rule.actions.outboundMessages || 0;
        ruleOther = rule.actions.otherActions || rule.actions.other || 0;
        actionSource = 'actions-object';
      }
      // Priority 2: Check rule.details (legacy structure) - but only if it has non-zero actions
      if (ruleFieldUpdates + ruleEmailAlerts + ruleTasks + ruleOutbound + ruleOther === 0 && rule.details) {
        const detailsTotal = (rule.details.fieldUpdates || 0) + (rule.details.emailAlerts || 0) + 
                            (rule.details.tasks || 0) + (rule.details.outboundMessages || 0) + (rule.details.otherActions || 0);
        
        if (detailsTotal > 0) {
          ruleFieldUpdates = rule.details.fieldUpdates || 0;
          ruleEmailAlerts = rule.details.emailAlerts || 0;
          ruleTasks = rule.details.tasks || 0;
          ruleOutbound = rule.details.outboundMessages || 0;
          ruleOther = rule.details.otherActions || 0;
          actionSource = 'details';
        }
      }
      // Priority 3: Check rule.metadata.actions array and count by type
      if (ruleFieldUpdates + ruleEmailAlerts + ruleTasks + ruleOutbound + ruleOther === 0 && rule.metadata?.actions && Array.isArray(rule.metadata.actions)) {
        const actions = rule.metadata.actions;
        ruleFieldUpdates = actions.filter(a => a.type === 'FieldUpdate' || a.type === 'WorkflowFieldUpdate').length;
        ruleEmailAlerts = actions.filter(a => a.type === 'Alert' || a.type === 'WorkflowAlert').length;
        ruleTasks = actions.filter(a => a.type === 'Task' || a.type === 'WorkflowTask').length;
        ruleOutbound = actions.filter(a => a.type === 'OutboundMessage' || a.type === 'WorkflowOutboundMessage').length;
        ruleOther = actions.filter(a => !['FieldUpdate', 'Alert', 'Task', 'OutboundMessage', 'WorkflowFieldUpdate', 'WorkflowAlert', 'WorkflowTask', 'WorkflowOutboundMessage'].includes(a.type)).length;
        actionSource = 'metadata-actions';
      }
      // Priority 4: Check rule.actions as array (legacy format)
      if (ruleFieldUpdates + ruleEmailAlerts + ruleTasks + ruleOutbound + ruleOther === 0 && rule.actions && Array.isArray(rule.actions)) {
        rule.actions.forEach(action => {
          switch (action.type) {
            case 'FieldUpdate':
            case 'WorkflowFieldUpdate':
              ruleFieldUpdates++;
              break;
            case 'Alert':
            case 'WorkflowAlert':
              ruleEmailAlerts++;
              break;
            case 'Task':
            case 'WorkflowTask':
              ruleTasks++;
              break;
            case 'OutboundMessage':
            case 'WorkflowOutboundMessage':
              ruleOutbound++;
              break;
            default:
              ruleOther++;
          }
        });
        actionSource = 'actions-array';
      }
      // Priority 5: Check rule.workflowActionReferences array (Salesforce metadata format)
      if (ruleFieldUpdates + ruleEmailAlerts + ruleTasks + ruleOutbound + ruleOther === 0 && rule.workflowActionReferences && Array.isArray(rule.workflowActionReferences)) {
        rule.workflowActionReferences.forEach(actionRef => {
          // ActionReferences have 'type' and 'name' but need to classify by type
          const actionType = actionRef.type || actionRef.actionType;
          switch (actionType) {
            case 'FieldUpdate':
            case 'WorkflowFieldUpdate':
              ruleFieldUpdates++;
              break;
            case 'Alert':
            case 'WorkflowAlert':
            case 'EmailAlert':
              ruleEmailAlerts++;
              break;
            case 'Task':
            case 'WorkflowTask':
              ruleTasks++;
              break;
            case 'OutboundMessage':
            case 'WorkflowOutboundMessage':
              ruleOutbound++;
              break;
            default:
              ruleOther++;
          }
        });
        actionSource = 'workflowActionReferences';
      }
      
      const ruleTotal = ruleFieldUpdates + ruleEmailAlerts + ruleTasks + ruleOutbound + ruleOther;
      
      if (ruleTotal > 0 || index < 3) {
        this.logger.info(`ðŸ“Š Rule ${index + 1} (${rule.id}):`, {
          ruleName: rule.name,
          fieldUpdates: ruleFieldUpdates,
          emailAlerts: ruleEmailAlerts,
          tasks: ruleTasks,
          outboundMessages: ruleOutbound,
          other: ruleOther,
          total: ruleTotal,
          source: actionSource,
          hasActions: !!rule.actions,
          actionsType: rule.actions ? (Array.isArray(rule.actions) ? 'array' : typeof rule.actions) : 'none',
          hasDetails: !!rule.details,
          hasMetadataActions: !!(rule.metadata?.actions),
          metadataActionsCount: rule.metadata?.actions?.length || 0
        });
      }
      
      fieldUpdates += ruleFieldUpdates;
      emailAlerts += ruleEmailAlerts;
      tasks += ruleTasks;
      outboundMessages += ruleOutbound;
      otherActions += ruleOther;
    });

    // Calculate total actions for easier reporting
    const totalActions = fieldUpdates + emailAlerts + tasks + outboundMessages + otherActions;
    
    this.logger.info('ðŸ“ˆ DEBUG: processWorkflowData - Final Summary', {
      totalRules: rules.length,
      objectsCount: objectsSet.size,
      fieldUpdates,
      emailAlerts,
      tasks,
      outboundMessages,
      otherActions,
      totalActions,
      objects: Array.from(objectsSet)
    });
    
    return {
      totalRules: rules.length,
      objectsCount: objectsSet.size,
      fieldUpdates,
      emailAlerts,
      tasks,
      outboundMessages,
      otherActions,
      totalActions,
      objectBreakdown: Array.from(objectsSet),
      actionBreakdown: {
        fieldUpdates,
        emailAlerts,
        tasks,
        outboundMessages,
        other: otherActions
      }
    };
  }

  /**
   * Format processing breakdown for display
   */
  formatProcessingBreakdown(processingData) {
    return `
**Objects Analyzed (${processingData.objectsCount}):**
${processingData.objectBreakdown.map(obj => `â€¢ ${obj}`).join('\n')}

**Action Types:**
â€¢ Field Updates: ${processingData.fieldUpdates}
â€¢ Email Alerts: ${processingData.emailAlerts}
â€¢ Other Actions: ${processingData.otherActions}

**Total Rules:** ${processingData.totalRules}
`;
  }

  /**
   * Generate migration plan (uses our prompting system, not direct LLM)
   */
  async generateMigrationPlan(workflowState) {
    const analysisData = workflowState.stepContext?.analysisData || {};
    const processingData = workflowState.stepContext?.processingData || {};
    
    // Call WorkflowConversionAnalytics for migration plan generation
    if (!this.orchestrator.workflowConversionAnalytics) {
      await this.orchestrator.initializeService('workflowConversionAnalytics');
    }

    const migrationPlanResponse = await this.orchestrator.workflowConversionAnalytics.generateOptimizationRecommendations({
      analysisData: analysisData,
      processingData: processingData,
      orgId: workflowState.orgId,
      userId: workflowState.userId,
      planType: 'migration'
    });

    const migrationPlan = migrationPlanResponse.success ?
      migrationPlanResponse.recommendations || migrationPlanResponse.data :
      'Migration plan generation failed';

    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: 4, // Stay in decision step
      isComplete: false,
      currentResponse: {
        requestId: `REQ_MIGRATION_PLAN_${Date.now()}`,
        stepNumber: 4,
        responseType: "migration_plan",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "plan_generated",
          content: `Migration Plan Generated:

${migrationPlan}

Would you like to proceed with this plan or make modifications?`,
          allowFollowUp: true,
          options: [
            { id: 'approve_plan', title: 'Approve and Continue' },
            { id: 'modify_plan', title: 'Request Modifications' },
            { id: 'generate_xml', title: 'Skip to XML Generation' }
          ]
        },
        timelineDisplay: {
          stepTitle: "Migration Plan Ready",
          description: "Detailed migration strategy created",
          status: "interactive"
        }
      }
    };
  }

  /**
   * Export analysis report (uses our prompting system)
   */
  async exportAnalysisReport(workflowState) {
    const analysisData = workflowState.stepContext?.analysisData || {};
    const processingData = workflowState.stepContext?.processingData || {};
    
    // Call WorkflowConversionAnalytics for report generation
    if (!this.orchestrator.workflowConversionAnalytics) {
      await this.orchestrator.initializeService('workflowConversionAnalytics');
    }

    const analysisReportResponse = await this.orchestrator.workflowConversionAnalytics.generateOptimizationRecommendations({
      analysisData: analysisData,
      processingData: processingData,
      workflowId: workflowState.workflowId,
      orgId: workflowState.orgId,
      userId: workflowState.userId,
      reportType: 'comprehensive'
    });

    const analysisReport = analysisReportResponse.success ?
      analysisReportResponse.report || analysisReportResponse.data :
      'Analysis report generation failed';

    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: 4, // Stay in decision step
      isComplete: false,
      currentResponse: {
        requestId: `REQ_EXPORT_REPORT_${Date.now()}`,
        stepNumber: 4,
        responseType: "analysis_export",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "report_ready",
          content: `Analysis Report Generated:

${analysisReport}

The complete analysis has been prepared. What would you like to do next?`,
          allowFollowUp: true,
          options: [
            { id: 'download_report', title: 'Download Report' },
            { id: 'generate_xml', title: 'Continue to XML Generation' },
            { id: 'new_analysis', title: 'Start New Analysis' }
          ]
        },
        timelineDisplay: {
          stepTitle: "Analysis Report Ready",
          description: "Complete analysis report generated for download",
          status: "interactive"
        }
      }
    };
  }

  /**
   * Execute deployment (uses SalesforceService through our system)
   */
  async executeDeployment(workflowState, deploymentTarget) {
    const xmlContext = workflowState.stepContext?.xmlGenerationContext;
    
    if (!xmlContext?.generatedXML) {
      throw new AppError('No XML available for deployment');
    }

    try {
      // Use our SalesforceService for deployment (not direct API calls)
      const salesforceService = this.getService('SalesforceService');
      const deployResult = await salesforceService.deployMetadata(
        workflowState.orgId,
        xmlContext.generatedXML,
        { target: deploymentTarget }
      );

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 6,
        isComplete: deployResult.success,
        currentResponse: {
          requestId: `REQ_DEPLOY_${Date.now()}`,
          stepNumber: 6,
          responseType: "deployment_result",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: deployResult.success ? "deployment_success" : "deployment_error",
            content: deployResult.success ? 
              `âœ… Deployment to ${deploymentTarget} completed successfully!
              
              **Results:**
              - Flows deployed: ${deployResult.flowsDeployed || 1}
              - Deployment ID: ${deployResult.deploymentId}
              
              Your workflow rules have been converted to Flows and are now active.` :
              `âŒ Deployment failed: ${deployResult.error}
              
              Please review the deployment package and try again.`,
            isComplete: deployResult.success,
            deploymentResults: deployResult
          },
          timelineDisplay: {
            stepTitle: deployResult.success ? "Deployment Complete" : "Deployment Failed",
            description: deployResult.success ? 
              `Successfully deployed Flows to ${deploymentTarget}` : 
              "Deployment encountered errors",
            status: deployResult.success ? "complete" : "failed"
          }
        }
      };
    } catch (error) {
      this.logger.error('Deployment failed:', error);
      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 6,
        isComplete: true,
        currentResponse: {
          requestId: `REQ_DEPLOY_ERROR_${Date.now()}`,
          stepNumber: 6,
          responseType: "deployment_error",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "error",
            content: `Deployment failed: ${error.message}`,
            hasError: true,
            errorDetails: error.message
          },
          timelineDisplay: {
            stepTitle: "Deployment Error",
            description: "Error during deployment process",
            status: "failed"
          }
        }
      };
    }
  }

  /**
   * Create deployment package for manual deployment
   */
  async createDeploymentPackage(workflowState) {
    const xmlContext = workflowState.stepContext?.xmlGenerationContext;
    
    if (!xmlContext?.generatedXML) {
      throw new AppError('No XML available for package creation');
    }

    // Create deployment package structure
    const packageData = {
      flows: xmlContext.generatedXML,
      packageXml: this.generatePackageXml(),
      readme: this.generateDeploymentReadme(workflowState)
    };

    return {
      workflowId: workflowState.workflowId,
      nextStepIndex: 6,
      isComplete: false,
      currentResponse: {
        requestId: `REQ_PACKAGE_${Date.now()}`,
        stepNumber: 6,
        responseType: "deployment_package",
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: "package_ready",
          content: `ðŸ“¦ Deployment Package Created

**Package Contents:**
- Flow metadata XML files
- package.xml for deployment
- README with deployment instructions
- Testing checklist

The package is ready for download and manual deployment using Salesforce CLI or Workbench.`,
          allowFollowUp: true,
          options: [
            { id: 'download_package', title: 'Download Package' },
            { id: 'deployment_instructions', title: 'Get Deployment Instructions' },
            { id: 'deploy_directly', title: 'Deploy Directly Instead' }
          ],
          packageData
        },
        timelineDisplay: {
          stepTitle: "Deployment Package Ready",
          description: "Manual deployment package created",
          status: "interactive"
        }
      }
    };
  }

  /**
   * Generate package.xml for Salesforce deployment
   */
  generatePackageXml() {
    return `<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
    <types>
        <members>*</members>
        <name>Flow</name>
    </types>
    <version>60.0</version>
</Package>`;
  }

  /**
   * Generate deployment README
   */
  generateDeploymentReadme(workflowState) {
    return `# Flow Deployment Package

## Overview
This package contains Flow metadata generated from your Salesforce workflow rules.

## Deployment Instructions

### Using Salesforce CLI
1. Extract package contents
2. Run: sfdx force:source:deploy -p flows/
3. Verify deployment in Setup > Flows

### Using Workbench
1. Go to workbench.developerforce.com
2. Login to your org
3. Go to Deploy > Deploy
4. Upload the package zip file

## Testing Checklist
- [ ] Deploy to sandbox first
- [ ] Test Flow execution with sample data
- [ ] Verify Flow History logs
- [ ] Compare results with original workflow behavior
- [ ] Run existing unit tests

## Generated: ${new Date().toISOString()}
## Workflow ID: ${workflowState.workflowId}
`;
  }

  /**
   * Log step context evolution for debugging function chaining
   */
  logStepContextEvolution(workflowState, stepIndex, phase) {
    if (!this.enablePromptTracing) return;
    
    const contextSummary = {
      workflowId: workflowState.workflowId,
      stepIndex,
      phase,
      timestamp: new Date().toISOString(),
      stepContext: {
        hasWorkflowData: !!workflowState.stepContext?.workflowData,
        hasProcessingResults: !!workflowState.stepContext?.processingResults,
        hasProcessingData: !!workflowState.stepContext?.processingData,
        hasAnalysisData: !!workflowState.stepContext?.analysisData,
        hasDecisionContext: !!workflowState.stepContext?.decisionContext,
        hasXmlGenerationContext: !!workflowState.stepContext?.xmlGenerationContext,
        hasDeploymentContext: !!workflowState.stepContext?.deploymentContext
      },
      contextKeys: workflowState.stepContext ? Object.keys(workflowState.stepContext) : []
    };
    
    this.logger.info(`ðŸ”„ Step Context Evolution [${phase}]`, contextSummary);
    
    // Store in trace buffer for export
    this.promptTraceBuffer.push({
      type: 'STEP_CONTEXT',
      ...contextSummary
    });
  }

  /**
   * Log LLM interaction for debugging
   */
  logLLMInteraction(interactionType, stepIndex, systemPrompt, userPrompt, workflowId) {
    if (!this.enablePromptTracing) return;
    
    const logData = {
      workflowId,
      interactionType,
      stepIndex,
      timestamp: new Date().toISOString(),
      systemPrompt: systemPrompt.substring(0, 200) + (systemPrompt.length > 200 ? '...' : ''),
      userPrompt: userPrompt.substring(0, 500) + (userPrompt.length > 500 ? '...' : ''),
      systemPromptLength: systemPrompt.length,
      userPromptLength: userPrompt.length
    };
    
    this.logger.info('ðŸ¤– LLM Interaction [REQUEST]', logData);
    
    // Store full prompts in trace buffer for export
    this.promptTraceBuffer.push({
      type: 'LLM_REQUEST',
      workflowId,
      interactionType,
      stepIndex,
      timestamp: new Date().toISOString(),
      systemPrompt,
      userPrompt
    });
  }

  /**
   * Log LLM response for debugging
   */
  logLLMResponse(interactionType, stepIndex, response, workflowId) {
    if (!this.enablePromptTracing) return;
    
    let responseContent = 'No response';
    if (response?.success && response.result?.response) {
      responseContent = response.result.response;
    } else if (response?.data?.content) {
      responseContent = response.data.content;
    } else if (typeof response === 'string') {
      responseContent = response;
    }
    
    const logData = {
      workflowId,
      interactionType,
      stepIndex,
      timestamp: new Date().toISOString(),
      success: response?.success || false,
      responsePreview: responseContent.substring(0, 300) + (responseContent.length > 300 ? '...' : ''),
      responseLength: responseContent.length
    };
    
    this.logger.info('ðŸ¤– LLM Interaction [RESPONSE]', logData);
    
    // Store full response in trace buffer for export
    this.promptTraceBuffer.push({
      type: 'LLM_RESPONSE',
      workflowId,
      interactionType,
      stepIndex,
      timestamp: new Date().toISOString(),
      response: response,
      responseContent
    });
  }

  /**
   * Export prompt trace buffer for debugging
   */
  exportPromptTrace(workflowId = null) {
    if (!this.enablePromptTracing) {
      return { error: 'Prompt tracing is not enabled' };
    }
    
    let traces = this.promptTraceBuffer;
    if (workflowId) {
      traces = traces.filter(trace => trace.workflowId === workflowId);
    }
    
    return {
      enabled: this.enablePromptTracing,
      totalTraces: traces.length,
      traces: traces.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp))
    };
  }

  /**
   * Clear prompt trace buffer
   */
  clearPromptTrace() {
    this.promptTraceBuffer = [];
    this.logger.info('Prompt trace buffer cleared');
  }

  async shutdown() {
    this.logger.info('Shutting down WorkflowOrchestrationService');
    
    // Cancel all active workflows
    for (const [workflowId, workflow] of this.activeWorkflows) {
      await this.cancelExecution(workflow.orgId, workflow.userId, workflowId, 'System shutdown');
    }

    this.activeWorkflows.clear();
    this.workflowHistory.clear();
    this.userSessions.clear();
    
    this.logger.info('WorkflowOrchestrationService shutdown complete');
  }

  // New method: Handle complexity analysis with WR selection options
  async handleComplexityAnalysisStep(workflowState, userDecision) {
    try {
      const analysisData = workflowState.stepContext.analysisData;
      const workflowData = workflowState.stepContext.workflowData;

      // Call WorkflowConversionAnalytics service for complexity analysis
      const complexityResult = await this.orchestrator.workflowConversionAnalytics.analyzeCrossObjectPatterns(workflowData.rules);

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 3,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_COMPLEXITY_${Date.now()}`,
          stepNumber: 3,
          responseType: "conversational_analysis",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "complexity_complete",
            content: `Complexity analysis complete! Here are the transformation recommendations:

${complexityResult.analysis || 'Analysis completed successfully.'}

**Next Steps:**
Choose how you'd like to transform your workflow rules based on the analysis.`,
            allowFollowUp: true,
            options: [
              { id: 'transform_by_recommendation', title: 'Transform by AI Recommendations' },
              { id: 'transform_by_object', title: 'Transform All Active WRs by Object' },
              { id: 'transform_individual', title: 'Select Individual WRs to Transform' },
              { id: 'review_complexity', title: 'Review Complexity Analysis Details' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Complexity Analysis Complete",
            description: "AI-powered complexity assessment and transformation recommendations",
            status: "interactive"
          }
        }
      };

    } catch (error) {
      this.logger.error('Complexity analysis failed:', error);
      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 3,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_COMPLEXITY_ERROR_${Date.now()}`,
          stepNumber: 3,
          responseType: "conversational_analysis",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "error",
            content: `Complexity analysis failed: ${error.message}. Please try again or choose a different option.`,
            options: [
              { id: 'retry_complexity', title: 'Retry Complexity Analysis' },
              { id: 'review_analysis', title: 'Review Basic Analysis' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Complexity Analysis Failed",
            description: "Error during complexity assessment",
            status: "failed"
          }
        }
      };
    }
  }

  // New method: Handle workflow coalescing
  async handleCoalesceWorkflowsStep(workflowState, userDecision) {
    if (!this.isFeatureEnabled('reactDecisions')) {
      return await this.handleCoalesceWorkflowsStepLegacy(workflowState, userDecision);
    }
    return await this.handleCoalesceWorkflowsDecisionNode(workflowState, userDecision);
  }

  async handleCoalesceWorkflowsDecisionNode(workflowState, userDecision) {
    workflowState.stepContext = workflowState.stepContext || {};
    workflowState.stepContext.coalesce = workflowState.stepContext.coalesce || {};
    const coalesceContext = workflowState.stepContext.coalesce;
    const orgId = workflowState.orgId;
    const choiceId = userDecision?.choiceId;

    const baseState = {
      orgId,
      cacheKeys: [
        { service: 'WorkflowDiscoveryService', subKey: 'complete-workflow-data', required: true },
        { service: 'WorkflowConversionAnalytics', subKey: 'coalesce-plan', required: false }
      ]
    };

    const initialOptions = [
      {
        id: 'run_coalesce',
        label: 'Run Coalescing Analysis',
        nextAction: 'coalesce_execute',
        requires: ['WorkflowDiscoveryService:complete-workflow-data']
      },
      {
        id: 'review_coalesce',
        label: 'Review Existing Coalesce Plan',
        nextAction: 'review',
        requires: ['WorkflowConversionAnalytics:coalesce-plan'],
        disabled: !coalesceContext.plan
      },
      {
        id: 'skip_coalesce',
        label: 'Skip Coalescing',
        nextAction: 'complete'
      }
    ];

    const completedOptions = [
      {
        id: 'accept_coalesce',
        label: 'Accept Coalescing Recommendations',
        nextAction: 'transform',
        requires: ['WorkflowConversionAnalytics:coalesce-plan']
      },
      {
        id: 'review_coalesce',
        label: 'Review Coalescing Details',
        nextAction: 'review',
        requires: ['WorkflowConversionAnalytics:coalesce-plan']
      },
      {
        id: 'reject_coalesce',
        label: 'Reject Coalescing (Use Individual Transform)',
        nextAction: 'complete'
      }
    ];

    const localAvailability = {};
    if (workflowState?.stepContext?.workflowData?.rules?.length) {
      localAvailability[this.cacheReferenceKey('WorkflowDiscoveryService', 'complete-workflow-data')] = true;
    }
    if (coalesceContext.plan) {
      localAvailability[this.cacheReferenceKey('WorkflowConversionAnalytics', 'coalesce-plan')] = true;
    }

    const buildResponse = async ({
      options,
      status = 'pending',
      messageType = 'decision',
      content,
      nextStepIndex = 3,
      allowFollowUp = true,
      telemetry = {},
      baseStateOverrides = {},
      availabilityOverrides = {}
    }) => {
      const mergedState = {
        ...baseState,
        ...baseStateOverrides
      };
      const sourceKeys = baseStateOverrides.cacheKeys || baseState.cacheKeys || [];
      mergedState.cacheKeys = sourceKeys.map(entry => ({ ...entry }));

      const schema = await this.buildDecisionSchemaWithCache({
        orgId,
        stepId: `coalesce-plan-${workflowState.workflowId}`,
        action: 'coalesce',
        status,
        baseState: mergedState,
        options,
        telemetry: {
          cacheStrategy: 'redis-first',
          ...telemetry
        },
        availabilityOverrides: {
          ...localAvailability,
          ...availabilityOverrides
        }
      });

      return this.createDecisionResponse(workflowState, {
        stepNumber: 3,
        schema,
        messageType,
        content,
        nextStepIndex,
        allowFollowUp
      });
    };

    if (!choiceId || choiceId === 'coalesce_workflows') {
      return await buildResponse({
        options: initialOptions,
        status: coalesceContext.plan ? 'completed' : 'pending',
        messageType: coalesceContext.plan ? 'coalesce_complete' : 'decision',
        content: coalesceContext.plan
          ? 'A coalescing plan is available. Choose how to proceed.'
          : 'Ready to analyze workflows for coalescing opportunities.'
      });
    }

    if (choiceId === 'skip_coalesce') {
      return await buildResponse({
        options: completedOptions,
        status: 'skipped',
        messageType: 'info',
        content: 'Skipping coalescing. You can revisit this step later if needed.',
        nextStepIndex: 4
      });
    }

    if (choiceId === 'review_coalesce') {
      if (!coalesceContext.plan) {
        const cachedPlan = await this.readServiceMetadata(orgId, 'WorkflowConversionAnalytics', 'coalesce-plan');
        if (cachedPlan) {
          coalesceContext.plan = cachedPlan;
          workflowState.stepContext.coalesceData = cachedPlan;
          localAvailability[this.cacheReferenceKey('WorkflowConversionAnalytics', 'coalesce-plan')] = true;
        }
      }

      if (!coalesceContext.plan) {
        throw new Error('No coalescing recommendations are available yet. Run the analysis first.');
      }

      const planSummary = coalesceContext.plan?.summary || {};
      const groups = planSummary.totalGroups ?? coalesceContext.plan?.consolidationRecommendations?.highPriorityGroups?.length ?? 0;

      return await buildResponse({
        options: completedOptions,
        status: 'completed',
        messageType: 'coalesce_complete',
        content: `Workflow coalescing analysis is ready.\n\n**Highlights:**\n- Recommended Groups: ${groups}\n- Total Workflows Considered: ${coalesceContext.plan?.rules?.length || 0}\n- Strategy: ${planSummary.strategy || 'Combined triggers and action types'}\n\nChoose the next step to continue.`
      });
    }

    if (choiceId === 'run_coalesce') {
      const workflowData = workflowState.stepContext.workflowData;
      if (!workflowData?.rules || workflowData.rules.length === 0) {
        throw new Error('Workflow rules are not available. Run discovery before coalescing.');
      }

      const startedAt = Date.now();
      const coalesceResult = await this.orchestrator.workflowConversionAnalytics.coalesceWorkflows(workflowData.rules);
      const elapsedMs = Date.now() - startedAt;

      coalesceContext.plan = coalesceResult;
      workflowState.stepContext.coalesceData = coalesceResult;
      localAvailability[this.cacheReferenceKey('WorkflowConversionAnalytics', 'coalesce-plan')] = true;

      await this.persistServiceMetadata(orgId, 'WorkflowConversionAnalytics', 'coalesce-plan', coalesceResult, {
        ttl: 7200,
        metadata: {
          groups: coalesceResult?.consolidationRecommendations?.totalGroups || 0,
          rules: workflowData.rules.length
        }
      });

      coalesceContext.execution = this.createExecutionResult('coalesce', 'completed', {
        coalescePlan: coalesceResult
      }, {
        service: 'WorkflowConversionAnalytics',
        subKey: 'coalesce-plan',
        ttl: 7200
      }, {
        cacheStrategy: 'redis-first',
        elapsedMs,
        serviceCalls: [
          {
            service: 'WorkflowConversionAnalytics',
            method: 'coalesceWorkflows',
            cacheLevel: 'org'
          }
        ]
      });

      const summary = coalesceResult?.summary || {};
      return await buildResponse({
        options: completedOptions,
        status: 'completed',
        messageType: 'coalesce_complete',
        content: `Workflow coalescing analysis complete!\n\n**Highlights:**\n- Recommended Groups: ${summary.totalGroups || 0}\n- Workflows Consolidated: ${summary.totalWorkflowsConsolidated || coalesceResult?.rules?.length || 0}\n- Estimated Savings: ${summary.estimatedSavings || 'N/A'}\n\nReview the recommendations and choose how to proceed.`,
        telemetry: coalesceContext.execution?.telemetry || { elapsedMs },
        baseStateOverrides: {
          cacheKeys: baseState.cacheKeys.map(entry => {
            if (entry.service === 'WorkflowConversionAnalytics' && entry.subKey === 'coalesce-plan') {
              return { ...entry, required: true };
            }
            return entry;
          })
        }
      });
    }

    if (choiceId === 'accept_coalesce') {
      return await this.handleAcceptCoalesceStep(workflowState, userDecision);
    }

    if (choiceId === 'reject_coalesce') {
      return await buildResponse({
        options: completedOptions,
        status: 'completed',
        messageType: 'info',
        content: 'Coalescing recommendations dismissed. You can proceed with individual transformations.',
        nextStepIndex: 4
      });
    }

    return await buildResponse({
      options: initialOptions,
      status: coalesceContext.plan ? 'completed' : 'pending',
      messageType: 'decision',
      content: 'Select a coalescing option to continue.'
    });
  }

  async handleCoalesceWorkflowsStepLegacy(workflowState, userDecision) {
    try {
      const workflowData = workflowState.stepContext.workflowData;

      // Call WorkflowConversionAnalytics service for coalescing analysis
      const coalesceResult = await this.orchestrator.workflowConversionAnalytics.coalesceWorkflows(workflowData.rules);

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 3,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_COALESCE_${Date.now()}`,
          stepNumber: 3,
          responseType: "conversational_analysis",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "coalesce_complete",
            content: `Workflow coalescing analysis complete!

${coalesceResult.coalescedFlow || 'Coalescing recommendations ready.'}

**Next Steps:**
Review the coalescing recommendations and choose how to proceed.`,
            allowFollowUp: true,
            options: [
              { id: 'accept_coalesce', title: 'Accept Coalescing Recommendations' },
              { id: 'modify_groups', title: 'Modify Coalescing Groups' },
              { id: 'reject_coalesce', title: 'Reject - Use Individual Transform' },
              { id: 'review_coalesce', title: 'Review Coalescing Details' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Coalescing Analysis Complete",
            description: "AI-powered workflow consolidation recommendations",
            status: "interactive"
          }
        }
      };

    } catch (error) {
      this.logger.error('Coalescing analysis failed:', error);
      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 3,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_COALESCE_ERROR_${Date.now()}`,
          stepNumber: 3,
          responseType: "conversational_analysis",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "error",
            content: `Coalescing analysis failed: ${error.message}. Please try again or choose a different option.`,
            options: [
              { id: 'retry_coalesce', title: 'Retry Coalescing Analysis' },
              { id: 'transform_individual', title: 'Use Individual Transform Instead' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Coalescing Analysis Failed",
            description: "Error during coalescing assessment",
            status: "failed"
          }
        }
      };
    }
  }

  // New method: Handle transform by object
  async handleTransformByObjectStep(workflowState, userDecision) {
    try {
      const workflowData = workflowState.stepContext.workflowData;

      // Determine which objects have workflows
      const objectsWithWorkflows = this.getObjectsWithWorkflows(workflowData.rules);

      if (objectsWithWorkflows.length === 0) {
        throw new Error('No objects with active workflows found');
      }

      // Initialize ObjectTransformService if not available
      if (!this.orchestrator.objectTransformService) {
        const { ObjectTransformService } = await import('./ObjectTransformService.js');
        this.orchestrator.objectTransformService = new ObjectTransformService(this.orchestrator);
      }

      // Transform workflows by object
      const transformResult = await this.orchestrator.objectTransformService.transformByObjects(
        objectsWithWorkflows,
        workflowData,
        { includeInactive: false }
      );

      // Store results in workflow context for next steps
      workflowState.stepContext.transformResults = transformResult;

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 4,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_TRANSFORM_OBJ_${Date.now()}`,
          stepNumber: 4,
          responseType: "transform_complete",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "transform_complete",
            content: `Object-level transformation complete!

**Results:**
- Total Objects: ${objectsWithWorkflows.length}
- Total Workflows Transformed: ${transformResult.totalWorkflows}
- Success Rate: ${Math.round((transformResult.totalWorkflows / workflowData.rules.length) * 100)}%

**Next Steps:**
Choose how to proceed with the generated Flows.`,
            allowFollowUp: true,
            options: [
              { id: 'review_flows', title: 'Review Generated Flows' },
              { id: 'deploy_flows', title: 'Deploy Flows to Salesforce' },
              { id: 'download_flows', title: 'Download Flow XML Files' },
              { id: 'restart_analysis', title: 'Start Over with Different Options' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Object-Level Transformation Complete",
            description: `Transformed ${transformResult.totalWorkflows} workflows into individual Flows`,
            status: "completed"
          }
        }
      };

    } catch (error) {
      this.logger.error('Transform by object failed:', error);
      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 3,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_TRANSFORM_OBJ_ERROR_${Date.now()}`,
          stepNumber: 3,
          responseType: "transform_error",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "error",
            content: `Object-level transformation failed: ${error.message}. Please try a different approach.`,
            options: [
              { id: 'retry_transform_object', title: 'Retry Object Transform' },
              { id: 'transform_individual', title: 'Try Individual Transform' },
              { id: 'review_analysis', title: 'Review Analysis Results' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Object Transform Failed",
            description: "Error during object-level transformation",
            status: "failed"
          }
        }
      };
    }
  }

  // New method: Handle accept coalesce
  async handleAcceptCoalesceStep(workflowState, userDecision) {
    try {
      const coalesceData = workflowState.stepContext.coalesceData ||
                           workflowState.stepContext.analysisData;

      if (!coalesceData) {
        throw new Error('No coalescing data available');
      }

      // Initialize CoalesceTransformService if not available
      if (!this.orchestrator.coalesceTransformService) {
        const { CoalesceTransformService } = await import('./CoalesceTransformService.js');
        this.orchestrator.coalesceTransformService = new CoalesceTransformService(this.orchestrator);
      }

      // Convert analysis result to coalesced groups format
      const coalescedGroups = this.convertToCoalescedGroups(coalesceData);

      // Transform coalesced workflows
      const transformResult = await this.orchestrator.coalesceTransformService.transformCoalescedGroups(
        coalescedGroups,
        { generateDocumentation: true, optimizeForPerformance: true }
      );

      // Store results in workflow context
      workflowState.stepContext.transformResults = transformResult;

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 4,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_COALESCE_TRANSFORM_${Date.now()}`,
          stepNumber: 4,
          responseType: "coalesce_transform_complete",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "coalesce_transform_complete",
            content: `Coalescing transformation complete!

**Results:**
- Groups Consolidated: ${transformResult.totalGroups}
- Workflows Combined: ${transformResult.totalWorkflowsConsolidated}
- Consolidated Flows Generated: ${transformResult.transformedFlows.length}

The coalesced workflows have been successfully merged into optimized Flows.

**Next Steps:**
Choose how to proceed with the consolidated Flows.`,
            allowFollowUp: true,
            options: [
              { id: 'review_coalesced_flows', title: 'Review Coalesced Flows' },
              { id: 'deploy_coalesced_flows', title: 'Deploy Coalesced Flows' },
              { id: 'download_coalesced_flows', title: 'Download Flow XML Files' },
              { id: 'modify_coalescing', title: 'Modify Coalescing Strategy' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Coalescing Transformation Complete",
            description: `Consolidated ${transformResult.totalWorkflowsConsolidated} workflows into ${transformResult.transformedFlows.length} optimized Flows`,
            status: "completed"
          }
        }
      };

    } catch (error) {
      this.logger.error('Coalesce transformation failed:', error);
      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 3,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_COALESCE_TRANSFORM_ERROR_${Date.now()}`,
          stepNumber: 3,
          responseType: "coalesce_transform_error",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "error",
            content: `Coalescing transformation failed: ${error.message}. Please try a different approach.`,
            options: [
              { id: 'retry_coalesce_transform', title: 'Retry Coalescing Transform' },
              { id: 'transform_individual', title: 'Use Individual Transform' },
              { id: 'review_coalesce', title: 'Review Coalescing Analysis' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Coalescing Transform Failed",
            description: "Error during coalescing transformation",
            status: "failed"
          }
        }
      };
    }
  }

  // Helper method: Get objects that have workflows
  getObjectsWithWorkflows(workflowRules) {
    const objectSet = new Set();
    workflowRules.forEach(rule => {
      if (rule.active && rule.objectApiName) {
        objectSet.add(rule.objectApiName);
      }
    });
    return Array.from(objectSet);
  }

  // Helper method: Convert analysis data to coalesced groups format
  convertToCoalescedGroups(coalesceData) {
    // This would convert the coalescing analysis result into the format expected by CoalesceTransformService
    // For now, create a simple grouping by object
    const groups = [];
    const workflowsByObject = {};

    if (coalesceData.rules) {
      coalesceData.rules.forEach(rule => {
        if (!workflowsByObject[rule.objectApiName]) {
          workflowsByObject[rule.objectApiName] = [];
        }
        workflowsByObject[rule.objectApiName].push(rule);
      });

      Object.keys(workflowsByObject).forEach((objectName, index) => {
        groups.push({
          groupId: `${objectName.toLowerCase()}-group-${index}`,
          groupName: `${objectName} Workflow Group`,
          objectName: objectName,
          workflows: workflowsByObject[objectName],
          consolidationStrategy: "merge-triggers",
          commonElements: [`${objectName} object`, "Field updates"],
          recommendations: ["Combine into single Flow with decision elements"]
        });
      });
    }

    return groups;
  }

  // New method: Handle deploy flows (for multiple flows from object transform)
  async handleDeployFlowsStep(workflowState, userDecision) {
    try {
      const transformResults = workflowState.stepContext.transformResults;

      if (!transformResults) {
        throw new Error('No transform results available for deployment');
      }

      // Initialize FlowDeploymentService if not available
      if (!this.orchestrator.flowDeploymentService) {
        throw new Error('FlowDeploymentService not available');
      }

      // Deploy multiple flows
      const deploymentResult = await this.orchestrator.flowDeploymentService.deployMultipleFlows({
        transformResults,
        sourceOrgId: workflowState.orgId,
        targetOrgId: workflowState.orgId, // Same org deployment
        userId: workflowState.userId,
        options: { activate: true }
      });

      // Store deployment results in workflow context
      workflowState.stepContext.deploymentResults = deploymentResult;

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 5,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_DEPLOY_FLOWS_${Date.now()}`,
          stepNumber: 5,
          responseType: "deployment_complete",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "deployment_complete",
            content: `Flow deployment complete!

**Deployment Results:**
- Total Flows: ${deploymentResult.summary.totalFlows}
- Successfully Deployed: ${deploymentResult.summary.successful}
- Failed: ${deploymentResult.summary.failed}
- Success Rate: ${deploymentResult.summary.successRate}%

${deploymentResult.success ?
  'âœ… All Flows deployed successfully!' :
  `âš ï¸ ${deploymentResult.summary.failed} deployment(s) failed. Check deployment details.`}

**Next Steps:**
Choose what to do next.`,
            allowFollowUp: true,
            options: [
              { id: 'view_deployment_details', title: 'View Deployment Details' },
              { id: 'activate_flows', title: 'Activate Deployed Flows' },
              { id: 'deploy_to_another_org', title: 'Deploy to Another Org' },
              { id: 'workflow_complete', title: 'Complete Workflow' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Flow Deployment Complete",
            description: `Deployed ${deploymentResult.summary.successful}/${deploymentResult.summary.totalFlows} Flows successfully`,
            status: deploymentResult.success ? "completed" : "warning"
          }
        }
      };

    } catch (error) {
      this.logger.error('Deploy flows failed:', error);
      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 4,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_DEPLOY_FLOWS_ERROR_${Date.now()}`,
          stepNumber: 4,
          responseType: "deployment_error",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "error",
            content: `Flow deployment failed: ${error.message}. Please check your Salesforce connection and try again.`,
            options: [
              { id: 'retry_deployment', title: 'Retry Deployment' },
              { id: 'check_connection', title: 'Check Salesforce Connection' },
              { id: 'review_transforms', title: 'Review Transform Results' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Flow Deployment Failed",
            description: "Error during Flow deployment to Salesforce",
            status: "failed"
          }
        }
      };
    }
  }

  // New method: Handle deploy coalesced flows
  async handleDeployCoalescedFlowsStep(workflowState, userDecision) {
    try {
      const transformResults = workflowState.stepContext.transformResults;

      if (!transformResults) {
        throw new Error('No coalesced transform results available for deployment');
      }

      // Initialize FlowDeploymentService if not available
      if (!this.orchestrator.flowDeploymentService) {
        throw new Error('FlowDeploymentService not available');
      }

      // Deploy coalesced flows
      const deploymentResult = await this.orchestrator.flowDeploymentService.deployCoalescedGroups({
        coalescedResults: transformResults,
        sourceOrgId: workflowState.orgId,
        targetOrgId: workflowState.orgId, // Same org deployment
        userId: workflowState.userId,
        options: { activate: true }
      });

      // Store deployment results in workflow context
      workflowState.stepContext.deploymentResults = deploymentResult;

      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 5,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_DEPLOY_COALESCED_${Date.now()}`,
          stepNumber: 5,
          responseType: "coalesced_deployment_complete",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "coalesced_deployment_complete",
            content: `Coalesced Flow deployment complete!

**Deployment Results:**
- Total Groups: ${deploymentResult.summary.totalGroups}
- Total Workflows Consolidated: ${deploymentResult.summary.totalWorkflowsConsolidated}
- Successfully Deployed: ${deploymentResult.summary.successful}
- Failed: ${deploymentResult.summary.failed}
- Success Rate: ${deploymentResult.summary.successRate}%
- Consolidation Efficiency: ${deploymentResult.summary.consolidationEfficiency}%

${deploymentResult.success ?
  'âœ… All coalesced Flows deployed successfully!' :
  `âš ï¸ ${deploymentResult.summary.failed} deployment(s) failed. Check deployment details.`}

**Next Steps:**
Choose what to do next.`,
            allowFollowUp: true,
            options: [
              { id: 'view_coalesced_details', title: 'View Deployment Details' },
              { id: 'activate_coalesced_flows', title: 'Activate Deployed Flows' },
              { id: 'deploy_to_another_org', title: 'Deploy to Another Org' },
              { id: 'workflow_complete', title: 'Complete Workflow' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Coalesced Flow Deployment Complete",
            description: `Deployed ${deploymentResult.summary.successful} consolidated Flows (${deploymentResult.summary.totalWorkflowsConsolidated} workflows consolidated)`,
            status: deploymentResult.success ? "completed" : "warning"
          }
        }
      };

    } catch (error) {
      this.logger.error('Deploy coalesced flows failed:', error);
      return {
        workflowId: workflowState.workflowId,
        nextStepIndex: 4,
        isComplete: false,
        currentResponse: {
          requestId: `REQ_DEPLOY_COALESCED_ERROR_${Date.now()}`,
          stepNumber: 4,
          responseType: "coalesced_deployment_error",
          timestamp: new Date().toISOString(),
          agentDisplay: {
            messageType: "error",
            content: `Coalesced Flow deployment failed: ${error.message}. Please check your Salesforce connection and try again.`,
            options: [
              { id: 'retry_coalesced_deployment', title: 'Retry Deployment' },
              { id: 'check_connection', title: 'Check Salesforce Connection' },
              { id: 'review_coalesced_transforms', title: 'Review Transform Results' }
            ]
          },
          timelineDisplay: {
            stepTitle: "Coalesced Flow Deployment Failed",
            description: "Error during coalesced Flow deployment to Salesforce",
            status: "failed"
          }
        }
      };
    }
  }

  /**
   * Analyze workflows grouped by action type
   * Uses specialized prompts for each action type group
   */
  async analyzeActionTypeGroup(groupPlan, options = {}) {
    try {
      const { groupType, groupLabel, workflows, strategy, estimatedComplexity } = groupPlan;

      // Load the action type analysis prompt
      const promptResult = await this.promptService.getPromptForService(
        'WorkflowOrchestrationService',
        'analyze-action-type-groups',
        'auto',
        {
          workflowCount: workflows.length,
          actionType: groupType,
          groupLabel: groupLabel,
          recommendedStrategy: strategy,
          estimatedComplexity: estimatedComplexity,
          workflows: JSON.stringify(workflows, null, 2)
        }
      );

      const systemPrompt = promptResult.systemPrompt;

      // Call WorkflowConversionAnalytics for coalescing analysis
      if (!this.orchestrator.workflowConversionAnalytics) {
        await this.orchestrator.initializeService('workflowConversionAnalytics');
      }

      const analysisResult = await this.orchestrator.workflowConversionAnalytics.coalesceWorkflows(
        workflows,
        {
          orgId: options.orgId,
          userId: options.userId,
          strategy: strategy,
          groupType: groupType,
          groupLabel: groupLabel
        }
      );

      if (analysisResult.success) {
        // Parse the response
        let parsedAnalysis;
        const responseText = analysisResult.result?.response || analysisResult.data?.content || '';

        try {
          // Handle markdown-wrapped JSON
          const jsonMatch = responseText.match(/```json\n([\s\S]*?)\n```/);
          if (jsonMatch) {
            parsedAnalysis = JSON.parse(jsonMatch[1]);
          } else {
            parsedAnalysis = JSON.parse(responseText);
          }
        } catch (parseError) {
          this.logger.warn('Failed to parse action type analysis as JSON, returning raw', parseError);
          parsedAnalysis = { rawAnalysis: responseText };
        }

        return {
          success: true,
          groupType: groupType,
          groupLabel: groupLabel,
          analysis: parsedAnalysis,
          workflowCount: workflows.length
        };
      }

      throw new Error('LLM analysis failed');

    } catch (error) {
      this.logger.error('Action type group analysis failed:', error);
      throw error;
    }
  }

  /**
   * Perform intelligent workflow coalescing using action type grouping
   */
  async performIntelligentCoalescing(workflows, options = {}) {
    try {
      // Initialize WorkflowPrefilterService if needed
      if (!this.orchestrator.workflowPrefilterService) {
        const { default: WorkflowPrefilterService } = await import('./WorkflowPrefilterService.js');
        this.orchestrator.workflowPrefilterService = new WorkflowPrefilterService(this.orchestrator);
      }

      // Prepare workflows for coalescing
      const coalescingPrep = await this.orchestrator.workflowPrefilterService.prepareForCoalescing(
        workflows,
        {
          objectType: options.objectType || 'Object',
          ...options
        }
      );

      // Analyze each group
      const groupAnalyses = [];
      for (const plan of coalescingPrep.coalescingPlans) {
        const analysis = await this.analyzeActionTypeGroup(plan, options);
        groupAnalyses.push(analysis);
      }

      // Save analysis results to database using WorkflowConversionAnalytics
      try {
        if (!this.orchestrator.workflowConversionAnalytics) {
          await this.orchestrator.initializeService('workflowConversionAnalytics');
        }

        const analysisData = {
          timestamp: new Date().toISOString(),
          sessionId: options.sessionId || `wf_session_${new Date().toISOString().replace(/[:.]/g, '-')}`,
          type: 'intelligent_workflow_grouping',
          objectType: options.objectType || 'Object',
          inputWorkflowCount: workflows.length,
          outputGroupCount: Object.keys(coalescingPrep.groups || {}).length,
          coalescingPlansGenerated: coalescingPrep.coalescingPlans.length,
          recommendationsCount: groupAnalyses.length,
          analysisData: {
            summary: coalescingPrep.summary,
            groupAnalyses,
            recommendations: coalescingPrep.coalescingPlans,
            groups: coalescingPrep.groups
          },
          orgId: options.orgId || this.orchestrator.orgId || 'system'
        };

        const saveResult = await this.orchestrator.workflowConversionAnalytics.storeAnalysisResults(analysisData);
        this.logger.info('ðŸŽ¯ PROOF: Called database save for intelligent workflow grouping', {
          saveResult,
          analysisType: analysisData.type,
          inputWorkflows: analysisData.inputWorkflowCount,
          outputGroups: analysisData.outputGroupCount,
          orgId: analysisData.orgId
        });
        console.log('ðŸŽ¯ ORCHESTRATOR PROOF: Initiated database save for workflow analysis with result:', saveResult);
      } catch (storageError) {
        this.logger.warn('Failed to save analysis results to database:', storageError);
        // Don't fail the whole operation if storage fails
      }

      return {
        success: true,
        summary: coalescingPrep.summary,
        groupAnalyses,
        recommendations: coalescingPrep.coalescingPlans
      };

    } catch (error) {
      this.logger.error('Intelligent coalescing failed:', error);
      throw error;
    }
  }
}
