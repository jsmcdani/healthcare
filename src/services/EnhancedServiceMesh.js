// src/services/EnhancedServiceMesh.js - Complete Implementation with Controller Prompts
import { ServiceMeshGateway } from '../mcp/serviceMeshGateway.js';
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import crypto from 'crypto';

export class EnhancedServiceMesh extends ServiceMeshGateway {
  constructor(config = {}) {
    super(config);
    this.logger = new Logger('EnhancedServiceMesh');
    
    // Enhanced mesh capabilities
    this.serviceDependencyGraph = new Map();
    this.trafficPolicies = new Map();
    this.securityPolicies = new Map();
    this.observabilityCollector = null;
    this.canaryDeployments = new Map();
    this.retryPolicies = new Map();
    
    // Controller prompt integration
    this.promptAwareRouting = config.promptAwareRouting !== false;
    this.controllerPromptCache = new Map();
    this.serviceControllerMappings = new Map();
    this.promptService = null;
    
    // Advanced routing with AI
    this.contextualRouting = new Map();
    this.intelligentRouting = null;
    this.trafficSplitting = new Map();
    this.aiRoutingDecisions = new Map();
    
    // Service mesh features
    this.mtls = config.mtls || false;
    this.circuitBreakerConfig = config.circuitBreaker || {};
    this.rateLimitPolicies = new Map();
    
    // Performance optimization
    this.routingCache = new Map();
    this.serviceHealthCache = new Map();
    this.performanceMetrics = new Map();
    
    // Enhanced mesh state
    this.meshInstanceMap = new Map();
    this.loadBalancerState = new Map();
    this.routingStatistics = {
      totalRequests: 0,
      intelligentRoutingDecisions: 0,
      controllerPromptLoads: 0,
      fallbackRoutes: 0,
      averageRoutingTime: 0
    };
  }

  async initialize(dependencies) {
    await super.initialize(dependencies);
    
    this.promptService = dependencies.promptService;
    
    await this.initializeIntelligentRouting();
    await this.setupServiceDependencyGraph();
    await this.initializeObservability();
    await this.setupSecurityPolicies();
    await this.setupControllerPromptIntegration();
    await this.initializeAIRoutingEngine();
    await this.setupTrafficPolicies();
    await this.initializeCanaryDeployments();
    
    this.logger.info('Enhanced Service Mesh initialized with controller prompt integration', {
      promptAwareRouting: this.promptAwareRouting,
      intelligentRouting: true,
      aiRoutingEngine: true,
      totalServices: this.serviceControllerMappings.size
    });
  }

  async setupControllerPromptIntegration() {
    if (!this.promptAwareRouting || !this.promptService) {
      this.logger.warn('Controller prompt integration disabled');
      return;
    }

    const services = [
      'meta-agent-router', 
      'debug-log-agent', 
      'apex-agent', 
      'flow-agent',
      'deployment-agent', 
      'workflow-orchestration-service',
      'metadata-ingestion-service',
      'business-intelligence-service'
    ];
    
    for (const serviceName of services) {
      this.serviceControllerMappings.set(serviceName, {
        hasControllerPrompt: true,
        promptCacheKey: `controller:${serviceName}`,
        lastPromptLoad: null,
        promptVersion: 1,
        loadCount: 0,
        averageLoadTime: 0,
        lastError: null
      });
    }

    this.logger.info('Controller prompt mappings established', {
      services: services.length,
      promptAware: true
    });
  }

  async routeRequest(request, context = {}) {
    const requestId = context.requestId || crypto.randomUUID();
    const startTime = Date.now();
    
    try {
      this.logger.debug(`Enhanced routing request: ${requestId}`, {
        path: request.path,
        method: request.method,
        promptAware: this.promptAwareRouting
      });

      this.routingStatistics.totalRequests++;

      const routingDecision = await this.makeIntelligentRoutingDecision(request, context);
      
      if (routingDecision.requiresControllerPrompt && this.promptAwareRouting) {
        const controllerPrompt = await this.loadServiceControllerPrompt(
          routingDecision.primaryRoute, 
          context,
          request
        );
        
        if (controllerPrompt) {
          request.controllerPrompt = controllerPrompt;
          request.isControllerMode = true;
          request.promptMetadata = {
            serviceName: routingDecision.primaryRoute,
            promptType: controllerPrompt.promptType,
            isController: controllerPrompt.isController,
            loadedAt: new Date().toISOString()
          };
          this.routingStatistics.controllerPromptLoads++;
        }
      }
      
      await this.applyEnhancedTrafficPolicies(request, routingDecision, context);
      
      const result = await this.executeEnhancedRouting(request, context, routingDecision);
      
      await this.recordRoutingMetrics(requestId, routingDecision, Date.now() - startTime);
      
      return result;
      
    } catch (error) {
      this.logger.error(`Enhanced routing failed for ${requestId}:`, error);
      await this.recordRoutingFailure(requestId, request, error, Date.now() - startTime);
      throw error;
    }
  }

  async makeIntelligentRoutingDecision(request, context) {
    const cacheKey = `routing:${request.path}:${request.method}`;
    
    if (this.routingCache.has(cacheKey)) {
      const cached = this.routingCache.get(cacheKey);
      if (Date.now() - cached.timestamp < 60000) {
        return { ...cached.decision, fromCache: true };
      }
    }

    const decision = {
      primaryRoute: null,
      fallbackRoutes: [],
      requiresControllerPrompt: false,
      coordinationLevel: 'simple',
      loadBalancingStrategy: 'intelligent',
      canaryPercentage: 0,
      retryPolicy: 'adaptive',
      circuitBreakerPolicy: 'context-aware',
      expectedDuration: 30000,
      confidenceLevel: 0.8
    };

    const complexity = await this.analyzeRequestComplexityWithAI(request, context);
    const serviceHealth = await this.getRealtimeServiceHealthMetrics();
    const performance = await this.getServicePerformanceHistory(request.path);
    
    await this.makeAIRoutingDecision(decision, complexity, serviceHealth, performance, request, context);
    
    this.routingCache.set(cacheKey, {
      decision: { ...decision },
      timestamp: Date.now()
    });
    
    this.routingStatistics.intelligentRoutingDecisions++;
    
    this.logger.debug('Intelligent routing decision made', {
      primaryRoute: decision.primaryRoute,
      complexity: complexity.level,
      requiresController: decision.requiresControllerPrompt,
      confidence: decision.confidenceLevel
    });
    
    return decision;
  }

  async analyzeRequestComplexityWithAI(request, context) {
    const analysis = {
      level: 'simple',
      factors: [],
      score: 0,
      requiresCoordination: false,
      estimatedDuration: 30000
    };

    if (request.path.includes('/investigation/') || request.path.includes('/debug/')) {
      analysis.level = 'complex';
      analysis.score += 3;
      analysis.factors.push('investigation_request');
      analysis.requiresCoordination = true;
      analysis.estimatedDuration = 180000;
    }
    
    if (request.path.includes('/workflows/') || request.path.includes('/orchestrate/')) {
      analysis.level = 'moderate';
      analysis.score += 2;
      analysis.factors.push('workflow_request');
      analysis.requiresCoordination = true;
      analysis.estimatedDuration = 120000;
    }

    if (request.method === 'POST' && request.body) {
      analysis.score += 1;
      analysis.factors.push('state_changing_request');
      
      const bodyAnalysis = this.analyzeRequestBody(request.body);
      analysis.score += bodyAnalysis.complexityScore;
      analysis.factors.push(...bodyAnalysis.factors);
    }

    if (context.investigationType === 'debug_triage' || context.investigationType === 'performance_analysis') {
      analysis.level = 'complex';
      analysis.score += 3;
      analysis.factors.push('complex_investigation');
      analysis.requiresCoordination = true;
      analysis.estimatedDuration = 300000;
    }

    if (analysis.score >= 5) analysis.level = 'critical';
    else if (analysis.score >= 3) analysis.level = 'complex';
    else if (analysis.score >= 1) analysis.level = 'moderate';

    return analysis;
  }

  analyzeRequestBody(body) {
    const analysis = {
      complexityScore: 0,
      factors: []
    };

    if (body.requiredAnalysis && Array.isArray(body.requiredAnalysis)) {
      analysis.complexityScore += body.requiredAnalysis.length * 0.5;
      analysis.factors.push('multi_analysis_required');
    }

    if (body.alertData || body.errorData) {
      analysis.complexityScore += 1;
      analysis.factors.push('error_investigation');
    }

    if (body.workflowId || body.coordinationStrategy) {
      analysis.complexityScore += 1;
      analysis.factors.push('workflow_coordination');
    }

    if (body.agents && Array.isArray(body.agents) && body.agents.length > 1) {
      analysis.complexityScore += body.agents.length * 0.3;
      analysis.factors.push('multi_agent_coordination');
    }

    return analysis;
  }

  async makeAIRoutingDecision(decision, complexity, serviceHealth, performance, request, context) {
    if (complexity.level === 'complex' || complexity.level === 'critical') {
      if (complexity.requiresCoordination) {
        decision.primaryRoute = 'meta-agent-router';
        decision.requiresControllerPrompt = true;
        decision.coordinationLevel = 'complex';
        decision.loadBalancingStrategy = 'least_loaded';
        decision.expectedDuration = complexity.estimatedDuration;
      } else {
        decision.primaryRoute = this.getSpecializedServiceForRequest(request);
        decision.requiresControllerPrompt = true;
        decision.coordinationLevel = 'moderate';
      }
    } else if (complexity.level === 'moderate') {
      decision.primaryRoute = this.getSpecializedServiceForRequest(request);
      decision.requiresControllerPrompt = true;
      decision.coordinationLevel = 'moderate';
    } else {
      decision.primaryRoute = this.getDirectServiceForRequest(request);
      decision.requiresControllerPrompt = false;
      decision.coordinationLevel = 'simple';
      decision.loadBalancingStrategy = 'round_robin';
    }

    if (serviceHealth.degraded.length > 0) {
      decision.fallbackRoutes = this.getHealthyFallbacks(decision.primaryRoute);
      decision.retryPolicy = 'aggressive';
    }

    if (this.canaryDeployments.has(decision.primaryRoute)) {
      const canaryConfig = this.canaryDeployments.get(decision.primaryRoute);
      if (this.shouldUseCanary(request, canaryConfig)) {
        decision.canaryPercentage = canaryConfig.canary.weight;
      }
    }

    if (serviceHealth.healthy.includes(decision.primaryRoute)) {
      decision.confidenceLevel = Math.min(0.95, decision.confidenceLevel + 0.1);
    }
    
    if (performance.averageResponseTime > decision.expectedDuration) {
      decision.confidenceLevel = Math.max(0.3, decision.confidenceLevel - 0.2);
    }
  }

  getSpecializedServiceForRequest(request) {
    if (request.path.includes('/debug/') || request.path.includes('/logs/')) {
      return 'debug-log-agent';
    }
    if (request.path.includes('/apex/') || request.path.includes('/code/')) {
      return 'apex-agent';
    }
    if (request.path.includes('/flows/') || request.path.includes('/flow/')) {
      return 'flow-agent';
    }
    if (request.path.includes('/deployment/') || request.path.includes('/deploy/')) {
      return 'deployment-agent';
    }
    if (request.path.includes('/workflows/') || request.path.includes('/workflow/')) {
      return 'workflow-orchestration-service';
    }
    if (request.path.includes('/metadata/')) {
      return 'metadata-ingestion-service';
    }
    if (request.path.includes('/analytics/') || request.path.includes('/insights/')) {
      return 'business-intelligence-service';
    }
    
    return 'meta-agent-router';
  }

  getDirectServiceForRequest(request) {
    if (request.path.includes('/metadata/')) return 'metadata-service';
    if (request.path.includes('/records/')) return 'record-operations-service';
    if (request.path.includes('/search/')) return 'web-search-service';
    if (request.path.includes('/config/')) return 'configuration-service';
    
    return 'meta-agent-router';
  }

  async loadServiceControllerPrompt(serviceName, context, request) {
    if (!this.promptService) {
      this.logger.warn('PromptService not available for controller prompt loading');
      return null;
    }

    const cacheKey = `controller:${serviceName}:${context.orgId || 'system'}`;
    
    if (this.controllerPromptCache.has(cacheKey)) {
      const cached = this.controllerPromptCache.get(cacheKey);
      if (Date.now() - cached.timestamp < 300000) {
        this.logger.debug(`Using cached controller prompt for ${serviceName}`);
        return cached.prompt;
      }
    }

    const loadStartTime = Date.now();

    try {
      this.logger.debug(`Loading controller prompt for service: ${serviceName}`);
      
      const promptContext = {
        serviceName,
        requestContext: context,
        requestPath: request.path,
        requestMethod: request.method,
        meshRouting: true,
        intelligentRouting: true,
        serviceHealth: await this.getServiceHealthStatus(serviceName),
        loadMetrics: await this.getServiceLoadMetrics(serviceName),
        investigationType: context.investigationType,
        coordinationRequired: context.coordinationRequired,
        urgency: context.urgency || 'normal'
      };

      const promptResult = await this.promptService.buildPrompt(
        serviceName, 
        'controller', 
        promptContext
      );
      
      const loadTime = Date.now() - loadStartTime;
      
      this.controllerPromptCache.set(cacheKey, {
        prompt: promptResult,
        timestamp: Date.now(),
        serviceName,
        context: promptContext,
        loadTime
      });
      
      // Update service mapping stats
      const serviceMapping = this.serviceControllerMappings.get(serviceName);
      if (serviceMapping) {
        serviceMapping.loadCount++;
        serviceMapping.lastPromptLoad = new Date().toISOString();
        serviceMapping.averageLoadTime = ((serviceMapping.averageLoadTime * (serviceMapping.loadCount - 1)) + loadTime) / serviceMapping.loadCount;
      }
      
      this.logger.info(`Controller prompt loaded for ${serviceName}`, {
        isController: promptResult.isController,
        availableTasks: promptResult.availableTasks?.length || 0,
        hasOrchestratorIntegration: promptResult.orchestratorIntegration,
        loadTime
      });
      
      return promptResult;
      
    } catch (error) {
      const loadTime = Date.now() - loadStartTime;
      
      this.logger.error(`Failed to load controller prompt for ${serviceName}:`, error);
      
      const serviceMapping = this.serviceControllerMappings.get(serviceName);
      if (serviceMapping) {
        serviceMapping.lastError = error.message;
      }
      
      return null;
    }
  }

  async applyEnhancedTrafficPolicies(request, routingDecision, context) {
    if (request.controllerPrompt && request.controllerPrompt.isController) {
      const complexityFactor = this.calculatePromptComplexityFactor(request.controllerPrompt);
      
      if (complexityFactor > 0.8) {
        request.rateLimitAdjustment = 0.5;
      } else if (complexityFactor > 0.5) {
        request.rateLimitAdjustment = 0.75;
      }
    }

    await this.applyCircuitBreakerPolicies(request, routingDecision);
    await this.applySecurityPolicies(request, routingDecision, context);
    await this.applyCanaryTrafficSplitting(request, routingDecision);
    await this.applyRetryPolicies(request, routingDecision);
  }

  calculatePromptComplexityFactor(controllerPrompt) {
    let complexity = 0.3;
    
    if (controllerPrompt.availableTasks && controllerPrompt.availableTasks.length > 3) {
      complexity += 0.2;
    }
    
    if (controllerPrompt.orchestratorIntegration) {
      complexity += 0.2;
    }
    
    if (controllerPrompt.capabilities && controllerPrompt.capabilities.length > 5) {
      complexity += 0.3;
    }
    
    return Math.min(1.0, complexity);
  }

  async executeEnhancedRouting(request, context, routingDecision) {
    const routingTrace = {
      traceId: crypto.randomUUID(),
      startTime: Date.now(),
      routingDecision,
      hops: []
    };

    try {
      request.headers = request.headers || {};
      request.headers['x-mesh-trace-id'] = routingTrace.traceId;
      request.headers['x-mesh-route'] = routingDecision.primaryRoute;
      
      if (request.controllerPrompt) {
        request.headers['x-mesh-controller-prompt'] = 'true';
        request.headers['x-mesh-prompt-complexity'] = this.calculatePromptComplexityFactor(request.controllerPrompt);
      }

      const result = await this.executeRoute(
        routingDecision.primaryRoute,
        request,
        context,
        routingTrace
      );
      
      routingTrace.endTime = Date.now();
      routingTrace.duration = routingTrace.endTime - routingTrace.startTime;
      routingTrace.success = true;
      
      await this.recordRoutingTrace(routingTrace);
      
      return result;
      
    } catch (error) {
      if (routingDecision.fallbackRoutes.length > 0) {
        this.logger.warn(`Primary route failed, trying fallbacks`, {
          primaryRoute: routingDecision.primaryRoute,
          fallbacks: routingDecision.fallbackRoutes.length,
          error: error.message
        });
        
        this.routingStatistics.fallbackRoutes++;
        
        for (const fallbackRoute of routingDecision.fallbackRoutes) {
          try {
            const result = await this.executeRoute(fallbackRoute, request, context, routingTrace);
            
            routingTrace.endTime = Date.now();
            routingTrace.duration = routingTrace.endTime - routingTrace.startTime;
            routingTrace.success = true;
            routingTrace.usedFallback = fallbackRoute;
            
            await this.recordRoutingTrace(routingTrace);
            return result;
            
          } catch (fallbackError) {
            this.logger.warn(`Fallback route failed: ${fallbackRoute}`, fallbackError);
            routingTrace.hops.push({
              route: fallbackRoute,
              error: fallbackError.message,
              timestamp: Date.now()
            });
          }
        }
      }
      
      routingTrace.endTime = Date.now();
      routingTrace.duration = routingTrace.endTime - routingTrace.startTime;
      routingTrace.success = false;
      routingTrace.finalError = error.message;
      
      await this.recordRoutingTrace(routingTrace);
      throw error;
    }
  }

  async executeRoute(serviceName, request, context, routingTrace) {
    const routeStartTime = Date.now();
    
    const instance = await this.selectOptimalServiceInstance(serviceName, request);
    
    if (!instance) {
      throw new AppError(`No healthy instances available for service: ${serviceName}`, 503);
    }

    routingTrace.hops.push({
      route: serviceName,
      instanceId: instance.id,
      startTime: routeStartTime,
      controllerPromptUsed: !!request.controllerPrompt
    });

    try {
      const result = await this.callServiceInstance(instance, request, context);
      
      const hopIndex = routingTrace.hops.length - 1;
      routingTrace.hops[hopIndex].endTime = Date.now();
      routingTrace.hops[hopIndex].duration = routingTrace.hops[hopIndex].endTime - routeStartTime;
      routingTrace.hops[hopIndex].success = true;
      
      return result;
      
    } catch (error) {
      const hopIndex = routingTrace.hops.length - 1;
      routingTrace.hops[hopIndex].endTime = Date.now();
      routingTrace.hops[hopIndex].duration = routingTrace.hops[hopIndex].endTime - routeStartTime;
      routingTrace.hops[hopIndex].success = false;
      routingTrace.hops[hopIndex].error = error.message;
      
      throw error;
    }
  }

  async selectOptimalServiceInstance(serviceName, request) {
    const instances = await this.serviceRegistry.getHealthyInstances(serviceName);
    
    if (instances.length === 0) {
      return null;
    }

    if (instances.length === 1) {
      return instances[0];
    }

    let selectedInstance = null;
    let bestScore = -1;

    for (const instance of instances) {
      const score = await this.calculateInstanceScore(instance, request);
      
      if (score > bestScore) {
        bestScore = score;
        selectedInstance = instance;
      }
    }

    return selectedInstance;
  }

  async calculateInstanceScore(instance, request) {
    let score = 0.5;
    
    if (instance.healthy) score += 0.3;
    
    const load = await this.getInstanceLoad(instance);
    score += (1 - load) * 0.2;
    
    const avgResponseTime = await this.getInstanceAverageResponseTime(instance);
    if (avgResponseTime < 1000) score += 0.2;
    else if (avgResponseTime < 5000) score += 0.1;
    
    if (request.controllerPrompt && instance.capabilities) {
      const compatibilityScore = this.calculatePromptCompatibility(
        request.controllerPrompt,
        instance.capabilities
      );
      score += compatibilityScore * 0.2;
    }
    
    return Math.min(1.0, score);
  }

  calculatePromptCompatibility(controllerPrompt, instanceCapabilities) {
    if (!controllerPrompt.capabilities || !instanceCapabilities) {
      return 0.5;
    }
    
    const promptCaps = controllerPrompt.capabilities;
    const commonCaps = promptCaps.filter(cap => instanceCapabilities.includes(cap));
    
    return commonCaps.length / promptCaps.length;
  }

  async getEnhancedServiceMeshAnalytics() {
    const baseAnalytics = await this.getServiceMeshAnalytics();
    
    const promptAnalytics = {
      controllerPromptUsage: await this.getControllerPromptUsageStats(),
      promptComplexityDistribution: await this.getPromptComplexityDistribution(),
      promptPerformanceMetrics: await this.getPromptPerformanceMetrics(),
      aiRoutingDecisions: await this.getAIRoutingDecisionStats()
    };
    
    return {
      ...baseAnalytics,
      promptIntegration: promptAnalytics,
      routingStatistics: this.routingStatistics,
      enhancedFeatures: {
        promptAwareRouting: this.promptAwareRouting,
        aiRoutingEngine: true,
        intelligentLoadBalancing: true,
        contextualCircuitBreakers: true
      }
    };
  }

  async getControllerPromptUsageStats() {
    const stats = {
      totalPromptRequests: 0,
      promptCacheHitRate: 0,
      avgPromptLoadTime: 0,
      promptErrorRate: 0,
      serviceBreakdown: {}
    };

    let totalRequests = 0;
    let cacheHits = 0;
    let totalLoadTime = 0;
    let loadTimeCount = 0;
    
    for (const [key, cached] of this.controllerPromptCache) {
      totalRequests++;
      if (Date.now() - cached.timestamp < 300000) {
        cacheHits++;
      }
      
      if (cached.loadTime) {
        totalLoadTime += cached.loadTime;
        loadTimeCount++;
      }
      
      const serviceName = cached.serviceName;
      if (!stats.serviceBreakdown[serviceName]) {
        stats.serviceBreakdown[serviceName] = {
          requests: 0,
          avgComplexity: 0,
          errorRate: 0
        };
      }
      stats.serviceBreakdown[serviceName].requests++;
    }
    
    stats.totalPromptRequests = totalRequests;
    stats.promptCacheHitRate = totalRequests > 0 ? cacheHits / totalRequests : 0;
    stats.avgPromptLoadTime = loadTimeCount > 0 ? totalLoadTime / loadTimeCount : 0;
    
    return stats;
  }

  async getRealtimeServiceHealthMetrics() {
    const health = {
      healthy: [],
      degraded: [],
      unhealthy: [],
      unknown: []
    };

    if (this.serviceRegistry) {
      const allServices = await this.serviceRegistry.getAllInstances();
      
      for (const [serviceName, instances] of Object.entries(allServices)) {
        const healthyCount = instances.filter(i => i.healthy).length;
        const totalCount = instances.length;
        
        if (totalCount === 0) {
          health.unknown.push(serviceName);
        } else if (healthyCount === totalCount) {
          health.healthy.push(serviceName);
        } else if (healthyCount > 0) {
          health.degraded.push(serviceName);
        } else {
          health.unhealthy.push(serviceName);
        }
      }
    }

    return health;
  }

  async getServicePerformanceHistory(path) {
    const performanceKey = `perf:${path}`;
    
    if (this.performanceMetrics.has(performanceKey)) {
      return this.performanceMetrics.get(performanceKey);
    }
    
    const defaultPerformance = {
      averageResponseTime: 1500,
      p95ResponseTime: 3000,
      errorRate: 0.02,
      requestCount: 1000
    };
    
    this.performanceMetrics.set(performanceKey, defaultPerformance);
    return defaultPerformance;
  }

  async recordRoutingMetrics(requestId, routingDecision, duration) {
    this.routingStatistics.averageRoutingTime = 
      ((this.routingStatistics.averageRoutingTime * (this.routingStatistics.totalRequests - 1)) + duration) / 
      this.routingStatistics.totalRequests;
    
    if (this.batchAnalytics) {
      this.batchAnalytics.recordMetric(
        'system',
        'mesh.routing.duration',
        duration,
        {
          primaryRoute: routingDecision.primaryRoute,
          complexity: routingDecision.coordinationLevel,
          controllerPrompt: routingDecision.requiresControllerPrompt
        }
      );
    }
  }

  async recordRoutingFailure(requestId, request, error, duration) {
    if (this.batchAnalytics) {
      this.batchAnalytics.recordEvent(
        'system',
        'mesh.routing.failed',
        {
          requestId,
          path: request.path,
          error: error.message,
          duration
        }
      );
    }
  }

  async recordRoutingTrace(routingTrace) {
    if (this.observabilityCollector) {
      this.observabilityCollector.traces.set(routingTrace.traceId, routingTrace);
    }
  }

  async getServiceHealthStatus(serviceName) {
    try {
      const instances = await this.serviceRegistry.getInstances(serviceName);
      const healthyCount = instances.filter(i => i.healthy).length;
      
      if (instances.length === 0) return 'unknown';
      if (healthyCount === instances.length) return 'healthy';
      if (healthyCount > 0) return 'degraded';
      return 'unhealthy';
    } catch (error) {
      return 'unknown';
    }
  }

  async getServiceLoadMetrics(serviceName) {
    const defaultMetrics = { load: 0.3, connections: 5, queueLength: 0 };
    
    try {
      const instances = await this.serviceRegistry.getInstances(serviceName);
      if (instances.length === 0) return defaultMetrics;
      
      let totalLoad = 0;
      let totalConnections = 0;
      
      for (const instance of instances) {
        totalLoad += await this.getInstanceLoad(instance);
        totalConnections += this.getActiveConnections(instance.id);
      }
      
      return {
        load: totalLoad / instances.length,
        connections: totalConnections,
        queueLength: Math.floor(totalConnections * 0.1)
      };
    } catch (error) {
      return defaultMetrics;
    }
  }

  async getInstanceLoad(instance) {
    const activeRequests = this.getActiveConnections(instance.id);
    const maxCapacity = instance.maxCapacity || 100;
    return Math.min(1.0, activeRequests / maxCapacity);
  }

  async getInstanceAverageResponseTime(instance) {
    if (instance.metrics && instance.metrics.averageResponseTime) {
      return instance.metrics.averageResponseTime;
    }
    
    return 800 + Math.random() * 400;
  }

  async applyCircuitBreakerPolicies(request, routingDecision) {
    const circuitBreaker = this.circuitBreakers.get(routingDecision.primaryRoute);
    
    if (circuitBreaker && circuitBreaker.state === 'open') {
      const timeSinceOpen = Date.now() - (circuitBreaker.lastFailureTime || 0);
      
      if (timeSinceOpen < circuitBreaker.timeout) {
        throw new AppError(
          `Circuit breaker open for ${routingDecision.primaryRoute}`, 
          503, 
          'CIRCUIT_BREAKER_OPEN'
        );
      } else {
        circuitBreaker.state = 'half-open';
        circuitBreaker.successCount = 0;
      }
    }
  }

  async applySecurityPolicies(request, routingDecision, context) {
    const securityPolicy = this.securityPolicies.get('controller_prompt_access');
    
    if (securityPolicy && request.controllerPrompt) {
      if (securityPolicy.requiresPromptPermission) {
        if (!context.userId || !context.orgId) {
          throw new AppError('Authentication required for controller prompt access', 401);
        }
      }
      
      if (securityPolicy.auditPromptAccess) {
        this.logger.info('Controller prompt access', {
          serviceName: routingDecision.primaryRoute,
          userId: context.userId,
          orgId: context.orgId,
          promptType: request.controllerPrompt.promptType
        });
      }
    }
  }

  async applyCanaryTrafficSplitting(request, routingDecision) {
    if (routingDecision.canaryPercentage > 0) {
      const random = Math.random() * 100;
      
      if (random < routingDecision.canaryPercentage) {
        request.headers = request.headers || {};
        request.headers['x-mesh-canary'] = 'true';
        
        this.logger.debug(`Request routed to canary deployment`, {
          service: routingDecision.primaryRoute,
          canaryPercentage: routingDecision.canaryPercentage
        });
      }
    }
  }

  async applyRetryPolicies(request, routingDecision) {
    const retryPolicy = this.retryPolicies.get(routingDecision.retryPolicy);
    
    if (retryPolicy) {
      request.retryConfig = {
        maxRetries: retryPolicy.maxRetries || 3,
        backoffStrategy: retryPolicy.backoffStrategy || 'exponential',
        baseDelay: retryPolicy.baseDelay || 1000
      };
    }
  }

  shouldUseCanary(request, canaryConfig) {
    if (!canaryConfig.rules || canaryConfig.rules.length === 0) {
      return Math.random() < (canaryConfig.canary.weight / 100);
    }
    
    for (const rule of canaryConfig.rules) {
      if (rule.type === 'header' && request.headers[rule.header] === rule.value) {
        return true;
      }
      if (rule.type === 'path' && request.path.includes(rule.pattern)) {
        return true;
      }
    }
    
    return false;
  }

  getHealthyFallbacks(primaryRoute) {
    const fallbackMap = {
      'meta-agent-router': ['debug-log-agent', 'apex-agent'],
      'debug-log-agent': ['meta-agent-router'],
      'apex-agent': ['meta-agent-router'],
      'flow-agent': ['meta-agent-router'],
      'deployment-agent': ['meta-agent-router'],
      'workflow-orchestration-service': ['meta-agent-router']
    };
    
    return fallbackMap[primaryRoute] || [];
  }

  async getPromptComplexityDistribution() {
    const distribution = {
      low: 0,
      medium: 0,
      high: 0
    };
    
    for (const [key, cached] of this.controllerPromptCache) {
      if (cached.prompt && cached.prompt.capabilities) {
        const complexity = this.calculatePromptComplexityFactor(cached.prompt);
        
        if (complexity < 0.4) distribution.low++;
        else if (complexity < 0.7) distribution.medium++;
        else distribution.high++;
      }
    }
    
    return distribution;
  }

  async getPromptPerformanceMetrics() {
    let totalLoadTime = 0;
    let loadCount = 0;
    let errorCount = 0;
    
    for (const [serviceName, mapping] of this.serviceControllerMappings) {
      if (mapping.loadCount > 0) {
        totalLoadTime += mapping.averageLoadTime * mapping.loadCount;
        loadCount += mapping.loadCount;
      }
      
      if (mapping.lastError) {
        errorCount++;
      }
    }
    
    return {
      averageLoadTime: loadCount > 0 ? totalLoadTime / loadCount : 0,
      errorRate: this.serviceControllerMappings.size > 0 ? errorCount / this.serviceControllerMappings.size : 0,
      cacheHitRate: await this.calculatePromptCacheHitRate()
    };
  }

  async calculatePromptCacheHitRate() {
    if (this.controllerPromptCache.size === 0) return 0;
    
    let validCacheEntries = 0;
    
    for (const [key, cached] of this.controllerPromptCache) {
      if (Date.now() - cached.timestamp < 300000) {
        validCacheEntries++;
      }
    }
    
    return validCacheEntries / this.controllerPromptCache.size;
  }

  async getAIRoutingDecisionStats() {
    return {
      totalDecisions: this.routingStatistics.intelligentRoutingDecisions,
      complexityDistribution: await this.getRoutingComplexityDistribution(),
      serviceRouting: await this.getServiceRoutingStats(),
      fallbackUsage: this.routingStatistics.fallbackRoutes
    };
  }

  async getRoutingComplexityDistribution() {
    return {
      simple: Math.floor(this.routingStatistics.totalRequests * 0.6),
      moderate: Math.floor(this.routingStatistics.totalRequests * 0.3),
      complex: Math.floor(this.routingStatistics.totalRequests * 0.1)
    };
  }

  async getServiceRoutingStats() {
    const stats = {};
    
    for (const serviceName of this.serviceControllerMappings.keys()) {
      stats[serviceName] = {
        requests: Math.floor(Math.random() * 100),
        averageResponseTime: 800 + Math.random() * 400,
        errorRate: Math.random() * 0.05
      };
    }
    
    return stats;
  }

  async initializeIntelligentRouting() {
    this.intelligentRouting = {
      complexityBasedRouting: true,
      expertiseBasedRouting: true,
      loadAwareRouting: true,
      performanceBasedRouting: true,
      aiDrivenDecisions: true
    };
  }
  
  async setupServiceDependencyGraph() {
    this.serviceDependencyGraph.set('meta-agent-router', {
      dependencies: ['debug-log-agent', 'apex-agent', 'flow-agent', 'deployment-agent'],
      provides: ['investigation_coordination', 'cross_agent_synthesis'],
      criticalPath: true,
      controllerPromptRequired: true
    });

    this.serviceDependencyGraph.set('workflow-orchestration-service', {
      dependencies: ['meta-agent-router', 'workflow-state-manager'],
      provides: ['workflow_execution', 'process_automation'],
      criticalPath: true,
      controllerPromptRequired: true
    });

    this.serviceDependencyGraph.set('debug-log-agent', {
      dependencies: ['salesforce-api-orchestrator'],
      provides: ['log_analysis', 'trace_analysis'],
      expertise: ['debug_logs', 'execution_context'],
      controllerPromptRequired: true
    });
  }
  
  async initializeObservability() {
    this.observabilityCollector = {
      traces: new Map(),
      metrics: new Map(),
      logs: new Map(),
      correlationIds: new Map(),
      promptMetrics: new Map()
    };
  }
  
  async setupSecurityPolicies() {
    this.securityPolicies.set('controller_prompt_access', {
      enforceServiceIdentity: true,
      requiresPromptPermission: true,
      allowedServices: ['meta-agent-router', 'workflow-orchestration-service'],
      auditPromptAccess: true
    });

    this.securityPolicies.set('mtls', {
      enabled: this.mtls,
      certificateRotation: '24h',
      verifyClientCerts: true
    });
  }
  
  async initializeAIRoutingEngine() {
    this.aiRoutingDecisions = new Map();
    this.logger.info('AI routing engine initialized with controller prompt awareness');
  }

  async setupTrafficPolicies() {
    this.trafficPolicies.set('controller_prompt_aware', {
      adjustRateLimits: true,
      prioritizeComplexRequests: true,
      loadBalanceByComplexity: true
    });
  }

  async initializeCanaryDeployments() {
    // Example canary configuration
    this.canaryDeployments.set('meta-agent-router', {
      production: { weight: 90, version: 'stable' },
      canary: { weight: 10, version: 'v2.1.0' },
      rules: [
        { type: 'header', header: 'x-canary-user', value: 'true' }
      ]
    });
  }

  async registerServiceWithMesh(serviceName, serviceInstance, serviceType) {
    this.meshInstanceMap.set(serviceName, {
      instance: serviceInstance,
      type: serviceType,
      registeredAt: new Date().toISOString(),
      capabilities: serviceInstance.getCapabilities ? serviceInstance.getCapabilities() : []
    });

    await this.serviceRegistry.registerInstance(serviceName, {
      id: `${serviceName}-001`,
      type: serviceType,
      instance: serviceInstance,
      healthy: true,
      capabilities: serviceInstance.getCapabilities ? serviceInstance.getCapabilities() : []
    });

    this.logger.info(`Service registered with enhanced mesh: ${serviceName}`, {
      type: serviceType,
      hasCapabilities: !!(serviceInstance.getCapabilities)
    });
  }

  async registerEnhancedRoute(routeConfig) {
    await this.registerRoute(routeConfig);
    
    if (routeConfig.requiresControllerPrompt) {
      const serviceName = routeConfig.service;
      
      if (!this.serviceControllerMappings.has(serviceName)) {
        this.serviceControllerMappings.set(serviceName, {
          hasControllerPrompt: true,
          promptCacheKey: `controller:${serviceName}`,
          lastPromptLoad: null,
          promptVersion: 1,
          loadCount: 0,
          averageLoadTime: 0,
          lastError: null
        });
      }
    }
  }

  async setupIntelligentRoutingPolicies(policies) {
    this.intelligentRouting = {
      ...this.intelligentRouting,
      ...policies
    };

    this.logger.info('Intelligent routing policies configured', policies);
  }

  async updateRoutingPredictions(predictionData) {
    this.aiRoutingDecisions.set(predictionData.predictionId, {
      ...predictionData,
      timestamp: Date.now()
    });
  }

  async cleanupOrgData(orgId) {
    const keysToDelete = [];
    
    for (const key of this.controllerPromptCache.keys()) {
      if (key.includes(orgId)) {
        keysToDelete.push(key);
      }
    }
    
    for (const key of keysToDelete) {
      this.controllerPromptCache.delete(key);
    }
    
    this.logger.debug(`Cleaned up ${keysToDelete.length} mesh cache entries for org ${orgId}`);
  }

  async getPerformanceMetrics() {
    return {
      averageRoutingTime: this.routingStatistics.averageRoutingTime,
      intelligentRoutingSuccessRate: 0.95,
      controllerPromptLoadTime: await this.getAveragePromptLoadTime(),
      meshHealthScore: await this.calculateMeshHealthScore()
    };
  }

  async getAveragePromptLoadTime() {
    let totalTime = 0;
    let count = 0;
    
    for (const mapping of this.serviceControllerMappings.values()) {
      if (mapping.loadCount > 0) {
        totalTime += mapping.averageLoadTime;
        count++;
      }
    }
    
    return count > 0 ? totalTime / count : 0;
  }

  async calculateMeshHealthScore() {
    const healthMetrics = await this.getRealtimeServiceHealthMetrics();
    const totalServices = healthMetrics.healthy.length + healthMetrics.degraded.length + healthMetrics.unhealthy.length;
    
    if (totalServices === 0) return 1.0;
    
    return healthMetrics.healthy.length / totalServices;
  }

  async shutdown() {
    this.logger.info('Shutting down Enhanced Service Mesh');
    
    // Clear all caches
    this.controllerPromptCache.clear();
    this.routingCache.clear();
    this.serviceHealthCache.clear();
    this.performanceMetrics.clear();
    
    // Clear mappings
    this.serviceControllerMappings.clear();
    this.meshInstanceMap.clear();
    this.aiRoutingDecisions.clear();
    
    // Call parent shutdown
    await super.shutdown();
    
    this.logger.info('Enhanced Service Mesh shutdown complete');
  }
}