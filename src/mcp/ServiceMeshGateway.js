// src/mcp/ServiceMeshGateway.js - COMPLETE with Bridge Coordination
import { Logger } from '../utils/logger.js';
import { AppError, ValidationError } from '../utils/errors.js';
import crypto from 'crypto';

export class ServiceMeshGateway {
  constructor(config = {}) {
    this.logger = new Logger('ServiceMeshGateway');
    this.config = {
      timeout: config.timeout || 30000,
      retries: config.retries || 3,
      circuitBreakerThreshold: config.circuitBreakerThreshold || 5,
      circuitBreakerTimeout: config.circuitBreakerTimeout || 60000,
      healthCheckInterval: config.healthCheckInterval || 30000,
      loadBalancingStrategy: config.loadBalancingStrategy || 'round_robin',
      domainName: config.domainName || 'servient-domain',
      ...config
    };
    
    this.serviceRegistry = null;
    this.cache = null;
    this.batchAnalytics = null;
    this.routes = new Map();
    this.circuitBreakers = new Map();
    this.loadBalancers = new Map();
    this.requestTracking = new Map();
    this.healthCheckTimer = null;
    
    // Bridge coordination
    this.bridgeableServices = new Set();
    this.bridgeRequestHandlers = new Map();
  }
  
  async initialize(dependencies) {
    this.serviceRegistry = dependencies.serviceRegistry;
    this.cache = dependencies.cache;
    this.batchAnalytics = dependencies.batchAnalytics;
    
    if (!this.serviceRegistry) {
      throw new AppError('ServiceRegistry dependency required', 500, 'MISSING_DEPENDENCY');
    }
    
    await this.setupRoutes();
    this.setupBridgeCoordination();
    this.startHealthChecking();
    
    this.logger.info('ServiceMeshGateway initialized', {
      timeout: this.config.timeout,
      loadBalancingStrategy: this.config.loadBalancingStrategy,
      domainName: this.config.domainName,
      bridgeableServices: this.bridgeableServices.size
    });
  }
  
  async setupRoutes() {
    // Internal service routes
    const serviceRoutes = [
      {
        path: '/api/logs/*',
        service: 'debugLogAgent',
        timeout: 45000,
        retries: 2,
        bridgeable: false // Internal only
      },
      {
        path: '/api/deployment/*',
        service: 'deploymentAgent',
        timeout: 120000,
        retries: 1,
        bridgeable: false // Internal only
      },
      {
        path: '/api/flows/*',
        service: 'flowAgent',
        timeout: 60000,
        retries: 2,
        bridgeable: true // Can be accessed externally
      },
      {
        path: '/api/apex/*',
        service: 'apexAgent',
        timeout: 90000,
        retries: 2,
        bridgeable: true // Can be accessed externally
      },
      {
        path: '/api/analytics/*',
        service: 'analyticsService',
        timeout: 30000,
        retries: 3,
        bridgeable: true // Can be accessed externally
      },
      {
        path: '/api/meta/*',
        service: 'metaAgentRouter',
        timeout: 180000,
        retries: 1,
        bridgeable: true // Can be accessed externally
      }
    ];

    // Bridge coordination routes
    const bridgeRoutes = [
      {
        path: '/internal/bridge/services',
        service: 'serviceMeshGateway',
        timeout: 5000,
        retries: 1,
        handler: 'getBridgeableServices'
      },
      {
        path: '/internal/bridge/health',
        service: 'serviceMeshGateway',
        timeout: 5000,
        retries: 1,
        handler: 'getBridgeHealth'
      },
      {
        path: '/internal/bridge/stats',
        service: 'serviceMeshGateway',
        timeout: 5000,
        retries: 1,
        handler: 'getBridgeStats'
      },
      {
        path: '/internal/bridge/route/*',
        service: 'serviceMeshGateway',
        timeout: 30000,
        retries: 2,
        handler: 'routeForBridge'
      },
      {
        path: '/internal/bridge/capabilities',
        service: 'serviceMeshGateway',
        timeout: 5000,
        retries: 1,
        handler: 'getDomainCapabilities'
      }
    ];

    // Register all routes
    for (const route of serviceRoutes) {
      this.registerRoute(route);
      if (route.bridgeable) {
        this.bridgeableServices.add(route.service);
      }
    }

    for (const route of bridgeRoutes) {
      this.registerRoute(route);
      if (route.handler) {
        this.bridgeRequestHandlers.set(route.path, route.handler);
      }
    }
    
    this.logger.info(`Registered ${serviceRoutes.length} service routes, ${bridgeRoutes.length} bridge routes, ${this.bridgeableServices.size} bridgeable services`);
  }

  setupBridgeCoordination() {
    // Define service capabilities for external domains
    this.serviceCapabilities = {
      'analyticsService': {
        capabilities: [
          'data_analysis',
          'trend_identification', 
          'metric_calculation',
          'business_intelligence'
        ],
        description: 'Advanced analytics and business intelligence',
        version: '1.0.0',
        protocols: ['mcp-1.0', 'rest']
      },
      'metaAgentRouter': {
        capabilities: [
          'intelligent_routing',
          'context_aware_processing',
          'multi_service_coordination',
          'adaptive_responses'
        ],
        description: 'Meta-cognitive routing and coordination',
        version: '1.0.0',
        protocols: ['mcp-1.0']
      },
      'apexAgent': {
        capabilities: [
          'apex_code_generation',
          'salesforce_integration',
          'trigger_creation',
          'custom_objects'
        ],
        description: 'Salesforce Apex code generation and management',
        version: '1.0.0',
        protocols: ['mcp-1.0', 'rest']
      },
      'flowAgent': {
        capabilities: [
          'flow_creation',
          'process_automation',
          'salesforce_workflows',
          'visual_workflows'
        ],
        description: 'Salesforce Flow and process automation',
        version: '1.0.0',
        protocols: ['mcp-1.0', 'rest']
      }
    };
  }
  
  registerRoute(routeConfig) {
    const { path, service, timeout, retries, handler } = routeConfig;
    
    this.routes.set(path, {
      service,
      timeout: timeout || this.config.timeout,
      retries: retries || this.config.retries,
      pattern: this.createPathPattern(path),
      handler: handler || null,
      bridgeable: routeConfig.bridgeable || false,
      createdAt: new Date().toISOString()
    });
    
    // Initialize circuit breaker for this service
    if (!this.circuitBreakers.has(service)) {
      this.circuitBreakers.set(service, {
        state: 'closed',
        failures: 0,
        lastFailureTime: null,
        successCount: 0,
        timeout: this.config.circuitBreakerTimeout
      });
    }
    
    // Initialize load balancer for this service
    if (!this.loadBalancers.has(service)) {
      this.loadBalancers.set(service, {
        strategy: this.config.loadBalancingStrategy,
        currentIndex: 0,
        instances: [],
        lastUpdated: Date.now()
      });
    }
    
    this.logger.debug(`Registered route: ${path} -> ${service}`, {
      bridgeable: routeConfig.bridgeable || false,
      handler: handler || 'default'
    });
  }
  
  createPathPattern(path) {
    // Convert path with wildcards to regex pattern
    const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = escaped.replace(/\\\*/g, '.*');
    return new RegExp(`^${pattern}$`);
  }
  
  async routeRequest(request, context = {}) {
    const requestId = context.requestId || crypto.randomUUID();
    const startTime = Date.now();
    
    try {
      // Find matching route
      const route = this.findMatchingRoute(request.path);
      if (!route) {
        throw new AppError(`No route found for path: ${request.path}`, 404, 'ROUTE_NOT_FOUND');
      }
      
      // Handle bridge coordination requests directly
      if (route.handler && this.bridgeRequestHandlers.has(route.path)) {
        const handlerMethod = this.bridgeRequestHandlers.get(route.path);
        return await this[handlerMethod](request, context);
      }
      
      // Check circuit breaker
      const circuitBreaker = this.circuitBreakers.get(route.service);
      this.checkCircuitBreaker(circuitBreaker, route.service);
      
      // Get available service instances
      const instance = await this.selectServiceInstance(route.service);
      if (!instance) {
        throw new AppError(`No healthy instances available for service: ${route.service}`, 503, 'SERVICE_UNAVAILABLE');
      }
      
      // Track request
      this.trackRequest(requestId, route.service, request.path, startTime);
      
      // Route request with retries
      const response = await this.executeRequest(
        instance,
        request,
        context,
        route,
        requestId
      );
      
      // Record success
      this.recordSuccess(circuitBreaker, route.service, requestId, startTime);
      
      return response;
      
    } catch (error) {
      this.recordFailure(route?.service, requestId, startTime, error);
      throw error;
    } finally {
      this.untrackRequest(requestId);
    }
  }
  
  findMatchingRoute(path) {
    for (const [routePath, routeConfig] of this.routes) {
      if (routeConfig.pattern.test(path)) {
        return { ...routeConfig, path: routePath };
      }
    }
    return null;
  }

  // Bridge Coordination Methods

  async getBridgeableServices(request, context) {
    const bridgeableServices = [];
    
    for (const [path, route] of this.routes) {
      if (this.bridgeableServices.has(route.service)) {
        const serviceHealth = await this.getServiceHealth();
        
        bridgeableServices.push({
          service: route.service,
          path: path,
          timeout: route.timeout,
          retries: route.retries,
          capabilities: this.serviceCapabilities[route.service]?.capabilities || [],
          description: this.serviceCapabilities[route.service]?.description || '',
          version: this.serviceCapabilities[route.service]?.version || '1.0.0',
          protocols: this.serviceCapabilities[route.service]?.protocols || ['mcp-1.0'],
          health: serviceHealth[route.service] || { isHealthy: false },
          externallyAccessible: true,
          lastHealthCheck: new Date().toISOString()
        });
      }
    }
    
    return {
      success: true,
      domain: this.config.domainName,
      services: bridgeableServices,
      totalServices: bridgeableServices.length,
      timestamp: new Date().toISOString()
    };
  }

  async getBridgeHealth(request, context) {
    const allHealth = await this.getServiceHealth();
    const bridgeHealth = {};
    
    // Only include bridgeable services
    for (const [serviceName, health] of Object.entries(allHealth)) {
      if (this.bridgeableServices.has(serviceName)) {
        bridgeHealth[serviceName] = {
          ...health,
          bridgeable: true,
          capabilities: this.serviceCapabilities[serviceName]?.capabilities || []
        };
      }
    }
    
    return {
      success: true,
      domain: this.config.domainName,
      services: bridgeHealth,
      gatewayHealth: {
        status: 'healthy',
        activeRequests: this.requestTracking.size,
        totalRoutes: this.routes.size,
        bridgeableServices: this.bridgeableServices.size,
        circuitBreakers: Object.fromEntries(
          Array.from(this.circuitBreakers.entries())
            .filter(([service]) => this.bridgeableServices.has(service))
        )
      },
      timestamp: new Date().toISOString()
    };
  }

  async getBridgeStats(request, context) {
    const gatewayStats = await this.getGatewayStats();
    
    // Filter to only bridgeable services
    const bridgeStats = {
      domain: this.config.domainName,
      routes: 0,
      activeRequests: gatewayStats.activeRequests,
      services: {},
      requestStats: gatewayStats.requestStats,
      performance: {
        averageResponseTime: gatewayStats.requestStats?.averageResponseTime || 0,
        successRate: this.calculateSuccessRate(),
        throughput: this.calculateThroughput()
      },
      timestamp: new Date().toISOString()
    };
    
    // Only include bridgeable services in stats
    for (const [service, stats] of Object.entries(gatewayStats.circuitBreakers || {})) {
      if (this.bridgeableServices.has(service)) {
        bridgeStats.services[service] = {
          circuitBreaker: stats,
          loadBalancer: gatewayStats.loadBalancers[service],
          capabilities: this.serviceCapabilities[service]?.capabilities || [],
          health: stats.state !== 'open'
        };
        bridgeStats.routes++;
      }
    }
    
    return {
      success: true,
      stats: bridgeStats
    };
  }

  async getDomainCapabilities(request, context) {
    const capabilities = {
      domain: this.config.domainName,
      version: '1.0.0',
      protocols: ['mcp-1.0', 'rest', 'bridge-protocol'],
      features: [
        'service_mesh_routing',
        'circuit_breakers',
        'load_balancing',
        'health_monitoring',
        'cross_domain_bridging'
      ],
      services: {},
      security: {
        authentication: ['api_key', 'jwt'],
        authorization: ['rbac'],
        encryption: ['tls_1_2', 'tls_1_3']
      },
      limits: {
        maxRequestSize: '10MB',
        maxConcurrentRequests: 1000,
        rateLimit: '1000/minute'
      }
    };

    // Add service-specific capabilities
    for (const serviceName of this.bridgeableServices) {
      if (this.serviceCapabilities[serviceName]) {
        capabilities.services[serviceName] = this.serviceCapabilities[serviceName];
      }
    }

    return {
      success: true,
      capabilities,
      timestamp: new Date().toISOString()
    };
  }

  async routeForBridge(request, context) {
    // Extract the actual path from bridge route
    const actualPath = request.path.replace('/internal/bridge/route', '');
    
    // Validate that the target service is bridgeable
    const route = this.findMatchingRoute(actualPath);
    if (!route || !this.bridgeableServices.has(route.service)) {
      throw new AppError(`Service not accessible from external domain: ${route?.service || 'unknown'}`, 403, 'SERVICE_NOT_BRIDGEABLE');
    }

    // Add bridge context
    const bridgeContext = {
      ...context,
      isBridgeRequest: true,
      externalDomain: request.headers?.['x-source-domain'],
      bridgeAgent: request.headers?.['x-bridge-agent'],
      bridgeTimestamp: new Date().toISOString()
    };

    // Create modified request with actual path
    const modifiedRequest = {
      ...request,
      path: actualPath,
      bridge: {
        source: 'external',
        domain: request.headers?.['x-source-domain'],
        agent: request.headers?.['x-bridge-agent']
      }
    };

    this.logger.info('Routing bridge request', {
      originalPath: request.path,
      actualPath: actualPath,
      service: route.service,
      externalDomain: bridgeContext.externalDomain
    });

    // Route through normal service mesh with bridge context
    return await this.routeRequest(modifiedRequest, bridgeContext);
  }

  // Performance calculation methods
  calculateSuccessRate() {
    let totalRequests = 0;
    let failures = 0;

    for (const [service, breaker] of this.circuitBreakers) {
      if (this.bridgeableServices.has(service)) {
        totalRequests += breaker.successCount + breaker.failures;
        failures += breaker.failures;
      }
    }

    if (totalRequests === 0) return 100;
    return ((totalRequests - failures) / totalRequests) * 100;
  }

  calculateThroughput() {
    // Simple throughput calculation based on active requests
    const activeRequests = this.requestTracking.size;
    const timeWindow = 60; // 1 minute window
    return Math.round((activeRequests / timeWindow) * 60); // Requests per minute
  }
  
  // Keep all existing methods (circuit breaker, load balancing, health checks, etc.)
  // ... [All your existing methods remain exactly the same] ...
  
  checkCircuitBreaker(circuitBreaker, serviceName) {
    if (!circuitBreaker) return;
    
    const now = Date.now();
    
    switch (circuitBreaker.state) {
      case 'open':
        if (now - circuitBreaker.lastFailureTime > circuitBreaker.timeout) {
          circuitBreaker.state = 'half-open';
          circuitBreaker.successCount = 0;
          this.logger.info(`Circuit breaker half-opened for service: ${serviceName}`);
        } else {
          throw new AppError(`Circuit breaker open for service: ${serviceName}`, 503, 'CIRCUIT_BREAKER_OPEN');
        }
        break;
        
      case 'half-open':
        break;
        
      case 'closed':
      default:
        break;
    }
  }
  
  async selectServiceInstance(serviceName) {
    try {
      const instances = await this.serviceRegistry.getHealthyInstances(serviceName);
      
      if (instances.length === 0) {
        return null;
      }
      
      const loadBalancer = this.loadBalancers.get(serviceName);
      if (loadBalancer) {
        loadBalancer.instances = instances;
        loadBalancer.lastUpdated = Date.now();
      }
      
      return this.applyLoadBalancing(serviceName, instances);
      
    } catch (error) {
      this.logger.error(`Failed to select service instance for ${serviceName}:`, error);
      return null;
    }
  }
  
  applyLoadBalancing(serviceName, instances) {
    const loadBalancer = this.loadBalancers.get(serviceName);
    
    switch (loadBalancer.strategy) {
      case 'round_robin':
        return this.roundRobinSelection(loadBalancer, instances);
      case 'random':
        return this.randomSelection(instances);
      case 'least_connections':
        return this.leastConnectionsSelection(instances);
      case 'weighted':
        return this.weightedSelection(instances);
      default:
        return this.roundRobinSelection(loadBalancer, instances);
    }
  }
  
  roundRobinSelection(loadBalancer, instances) {
    const index = loadBalancer.currentIndex % instances.length;
    loadBalancer.currentIndex = (loadBalancer.currentIndex + 1) % instances.length;
    return instances[index];
  }
  
  randomSelection(instances) {
    const index = Math.floor(Math.random() * instances.length);
    return instances[index];
  }
  
  leastConnectionsSelection(instances) {
    let leastConnections = Infinity;
    let selectedInstance = instances[0];
    
    for (const instance of instances) {
      const connections = this.getActiveConnections(instance.id);
      if (connections < leastConnections) {
        leastConnections = connections;
        selectedInstance = instance;
      }
    }
    
    return selectedInstance;
  }
  
  weightedSelection(instances) {
    const totalWeight = instances.reduce((sum, instance) => sum + (instance.weight || 1), 0);
    let random = Math.random() * totalWeight;
    
    for (const instance of instances) {
      random -= (instance.weight || 1);
      if (random <= 0) {
        return instance;
      }
    }
    
    return instances[0];
  }
  
  getActiveConnections(instanceId) {
    let connections = 0;
    
    for (const [requestId, tracking] of this.requestTracking) {
      if (tracking.instanceId === instanceId) {
        connections++;
      }
    }
    
    return connections;
  }
  
  async executeRequest(instance, request, context, route, requestId) {
    const maxRetries = route.retries;
    let lastError;
    
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        if (attempt > 0) {
          this.logger.info(`Retrying request ${requestId}, attempt ${attempt + 1}/${maxRetries + 1}`);
          
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 10000);
          await this.sleep(delay);
        }
        
        const response = await this.sendRequest(instance, request, context, route, requestId);
        
        if (attempt > 0) {
          this.logger.info(`Request ${requestId} succeeded on retry attempt ${attempt + 1}`);
        }
        
        return response;
        
      } catch (error) {
        lastError = error;
        
        if (this.isNonRetryableError(error)) {
          throw error;
        }
        
        if (attempt === maxRetries) {
          this.logger.error(`Request ${requestId} failed after ${maxRetries + 1} attempts:`, error);
        }
      }
    }
    
    throw lastError;
  }
  
  async sendRequest(instance, request, context, route, requestId) {
    const timeout = route.timeout;
    const startTime = Date.now();
    
    try {
      const payload = {
        ...request,
        requestId,
        routedAt: new Date().toISOString(),
        gateway: {
          instanceId: instance.id,
          service: route.service,
          timeout
        },
        context
      };
      
      const response = await this.callServiceInstance(instance, payload, timeout);
      
      const duration = Date.now() - startTime;
      
      if (this.batchAnalytics) {
        this.batchAnalytics.recordMetric(
          context.orgId || 'system',
          'gateway.request.duration',
          duration,
          {
            service: route.service,
            path: request.path,
            instanceId: instance.id,
            isBridge: context.isBridgeRequest || false
          }
        );
      }
      
      this.logger.debug(`Request ${requestId} completed`, {
        service: route.service,
        duration,
        instanceId: instance.id
      });
      
      return response;
      
    } catch (error) {
      const duration = Date.now() - startTime;
      
      if (this.batchAnalytics) {
        this.batchAnalytics.recordMetric(
          context.orgId || 'system',
          'gateway.request.errors',
          1,
          {
            service: route.service,
            path: request.path,
            errorType: error.constructor.name,
            instanceId: instance.id
          }
        );
      }
      
      throw error;
    }
  }
  
  async callServiceInstance(instance, payload, timeout) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new AppError('Request timeout', 408, 'REQUEST_TIMEOUT'));
      }, timeout);
      
      try {
        const response = this.simulateServiceCall(instance, payload);
        
        clearTimeout(timer);
        resolve(response);
        
      } catch (error) {
        clearTimeout(timer);
        reject(error);
      }
    });
  }
  
  simulateServiceCall(instance, payload) {
    if (instance.type === 'agent') {
      return instance.agent.processRequest(payload, payload.context);
    }
    
    if (instance.type === 'http') {
      throw new AppError('HTTP service calls not implemented in simulation', 501, 'NOT_IMPLEMENTED');
    }
    
    throw new AppError(`Unknown instance type: ${instance.type}`, 500, 'UNKNOWN_INSTANCE_TYPE');
  }
  
  isNonRetryableError(error) {
    const nonRetryableCodes = [
      'VALIDATION_ERROR',
      'AUTHENTICATION_ERROR',
      'AUTHORIZATION_ERROR',
      'NOT_FOUND',
      'ROUTE_NOT_FOUND',
      'SERVICE_NOT_BRIDGEABLE'
    ];
    
    return nonRetryableCodes.includes(error.code) || 
           (error.statusCode >= 400 && error.statusCode < 500);
  }
  
  recordSuccess(circuitBreaker, serviceName, requestId, startTime) {
    if (!circuitBreaker) return;
    
    const duration = Date.now() - startTime;
    
    switch (circuitBreaker.state) {
      case 'half-open':
        circuitBreaker.successCount++;
        if (circuitBreaker.successCount >= 3) {
          circuitBreaker.state = 'closed';
          circuitBreaker.failures = 0;
          this.logger.info(`Circuit breaker closed for service: ${serviceName}`);
        }
        break;
        
      case 'closed':
        circuitBreaker.failures = Math.max(0, circuitBreaker.failures - 1);
        break;
    }
    
    if (this.batchAnalytics) {
      this.batchAnalytics.recordMetric(
        'system',
        'gateway.circuit_breaker.success',
        1,
        { service: serviceName }
      );
    }
  }
  
  recordFailure(serviceName, requestId, startTime, error) {
    if (!serviceName) return;
    
    const circuitBreaker = this.circuitBreakers.get(serviceName);
    if (!circuitBreaker) return;
    
    const duration = Date.now() - startTime;
    
    if (this.isCircuitBreakerError(error)) {
      circuitBreaker.failures++;
      circuitBreaker.lastFailureTime = Date.now();
      
      if (circuitBreaker.failures >= this.config.circuitBreakerThreshold && 
          circuitBreaker.state === 'closed') {
        circuitBreaker.state = 'open';
        this.logger.warn(`Circuit breaker opened for service: ${serviceName}`, {
          failures: circuitBreaker.failures,
          threshold: this.config.circuitBreakerThreshold
        });
      }
    }
    
    if (this.batchAnalytics) {
      this.batchAnalytics.recordMetric(
        'system',
        'gateway.circuit_breaker.failure',
        1,
        { 
          service: serviceName,
          errorCode: error.code || 'UNKNOWN'
        }
      );
    }
  }
  
  isCircuitBreakerError(error) {
    return error.statusCode >= 500 || 
           error.code === 'REQUEST_TIMEOUT' ||
           error.code === 'SERVICE_UNAVAILABLE' ||
           error.code === 'CONNECTION_ERROR';
  }
  
  trackRequest(requestId, serviceName, path, startTime) {
    this.requestTracking.set(requestId, {
      serviceName,
      path,
      startTime,
      instanceId: null
    });
  }
  
  untrackRequest(requestId) {
    this.requestTracking.delete(requestId);
  }
  
  startHealthChecking() {
    this.healthCheckTimer = setInterval(() => {
      this.performHealthChecks();
    }, this.config.healthCheckInterval);
    
    this.logger.info('Health checking started', {
      interval: this.config.healthCheckInterval
    });
  }
  
  async performHealthChecks() {
    try {
      const services = Array.from(this.circuitBreakers.keys());
      
      for (const serviceName of services) {
        await this.checkServiceHealth(serviceName);
      }
      
    } catch (error) {
      this.logger.error('Health check failed:', error);
    }
  }
  
  async checkServiceHealth(serviceName) {
    try {
      const instances = await this.serviceRegistry.getInstances(serviceName);
      
      for (const instance of instances) {
        const isHealthy = await this.checkInstanceHealth(instance);
        
        if (isHealthy !== instance.healthy) {
          await this.serviceRegistry.updateInstanceHealth(instance.id, isHealthy);
          
          this.logger.info(`Instance health changed: ${instance.id}`, {
            service: serviceName,
            healthy: isHealthy
          });
        }
      }
      
    } catch (error) {
      this.logger.warn(`Health check failed for service ${serviceName}:`, error);
    }
  }
  
  async checkInstanceHealth(instance) {
    try {
      if (instance.type === 'agent' && instance.agent) {
        const health = await instance.agent.healthCheck();
        return health.healthy;
      }
      
      if (instance.type === 'http' && instance.healthCheckUrl) {
        return true; // Simulated
      }
      
      return true;
      
    } catch (error) {
      this.logger.debug(`Health check failed for instance ${instance.id}:`, error);
      return false;
    }
  }
  
  // API Methods
  
  async getGatewayStats() {
    const stats = {
      routes: this.routes.size,
      activeRequests: this.requestTracking.size,
      bridgeableServices: this.bridgeableServices.size,
      circuitBreakers: {},
      loadBalancers: {},
      requestStats: await this.getRequestStats()
    };
    
    for (const [service, breaker] of this.circuitBreakers) {
      stats.circuitBreakers[service] = {
        state: breaker.state,
        failures: breaker.failures,
        successCount: breaker.successCount
      };
    }
    
    for (const [service, balancer] of this.loadBalancers) {
      stats.loadBalancers[service] = {
        strategy: balancer.strategy,
        instances: balancer.instances.length,
        lastUpdated: balancer.lastUpdated
      };
    }
    
    return stats;
  }
  
  async getRequestStats() {
    if (!this.batchAnalytics) {
      return { total: 0, recent: 0 };
    }
    
    const endTime = new Date().toISOString();
    const startTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    
    try {
      const metrics = await this.batchAnalytics.getMetrics(
        'system',
        'gateway.request.',
        startTime,
        endTime
      );
      
      const totalRequests = metrics.filter(m => m.metricName === 'gateway.request.duration').length;
      const recentRequests = metrics.filter(m => {
        const metricTime = new Date(m.timestamp);
        return metricTime > new Date(Date.now() - 5 * 60 * 1000);
      }).length;
      
      return {
        total: totalRequests,
        recent: recentRequests,
        averageResponseTime: this.calculateAverageResponseTime(metrics)
      };
      
    } catch (error) {
      this.logger.error('Failed to get request stats:', error);
      return { total: 0, recent: 0 };
    }
  }
  
  calculateAverageResponseTime(metrics) {
    const durations = metrics
      .filter(m => m.metricName === 'gateway.request.duration')
      .map(m => m.value);
    
    if (durations.length === 0) return 0;
    
    return durations.reduce((sum, duration) => sum + duration, 0) / durations.length;
  }
  
  async getServiceHealth() {
    const health = {};
    
    for (const [service, breaker] of this.circuitBreakers) {
      try {
        const instances = await this.serviceRegistry.getInstances(service);
        const healthyInstances = instances.filter(i => i.healthy);
        
        health[service] = {
          state: breaker.state,
          totalInstances: instances.length,
          healthyInstances: healthyInstances.length,
          failures: breaker.failures,
          isHealthy: breaker.state !== 'open' && healthyInstances.length > 0
        };
        
      } catch (error) {
        health[service] = {
          state: 'unknown',
          error: error.message,
          isHealthy: false
        };
      }
    }
    
    return health;
  }
  
  async resetCircuitBreaker(serviceName) {
    const circuitBreaker = this.circuitBreakers.get(serviceName);
    
    if (!circuitBreaker) {
      throw new ValidationError(`Circuit breaker not found for service: ${serviceName}`);
    }
    
    circuitBreaker.state = 'closed';
    circuitBreaker.failures = 0;
    circuitBreaker.successCount = 0;
    circuitBreaker.lastFailureTime = null;
    
    this.logger.info(`Circuit breaker reset for service: ${serviceName}`);
    
    return {
      service: serviceName,
      state: circuitBreaker.state,
      resetAt: new Date().toISOString()
    };
  }
  
  async updateLoadBalancingStrategy(serviceName, strategy) {
    const validStrategies = ['round_robin', 'random', 'least_connections', 'weighted'];
    
    if (!validStrategies.includes(strategy)) {
      throw new ValidationError(`Invalid load balancing strategy: ${strategy}`);
    }
    
    const loadBalancer = this.loadBalancers.get(serviceName);
    
    if (!loadBalancer) {
      throw new ValidationError(`Load balancer not found for service: ${serviceName}`);
    }
    
    loadBalancer.strategy = strategy;
    loadBalancer.currentIndex = 0;
    
    this.logger.info(`Load balancing strategy updated for service: ${serviceName}`, {
      strategy
    });
    
    return {
      service: serviceName,
      strategy,
      updatedAt: new Date().toISOString()
    };
  }
  
  // Utility methods
  
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  
  async shutdown() {
    this.logger.info('Shutting down ServiceMeshGateway');
    
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
    }
    
    for (const [requestId, tracking] of this.requestTracking) {
      this.logger.warn(`Cancelling pending request: ${requestId}`);
    }
    
    this.requestTracking.clear();
    this.routes.clear();
    this.circuitBreakers.clear();
    this.loadBalancers.clear();
    this.bridgeableServices.clear();
    this.bridgeRequestHandlers.clear();
    
    this.logger.info('ServiceMeshGateway shutdown complete');
  }
}
import { AppError, ValidationError } from '../utils/errors.js';
import crypto from 'crypto';

export class ServiceMeshGateway {
  constructor(config = {}) {
    this.logger = new Logger('ServiceMeshGateway');
    this.config = {
      timeout: config.timeout || 30000,
      retries: config.retries || 3,
      circuitBreakerThreshold: config.circuitBreakerThreshold || 5,
      circuitBreakerTimeout: config.circuitBreakerTimeout || 60000,
      healthCheckInterval: config.healthCheckInterval || 30000,
      loadBalancingStrategy: config.loadBalancingStrategy || 'round_robin',
      domainName: config.domainName || 'servient-domain',
      ...config
    };
    
    this.serviceRegistry = null;
    this.cache = null;
    this.batchAnalytics = null;
    this.routes = new Map();
    this.circuitBreakers = new Map();
    this.loadBalancers = new Map();
    this.requestTracking = new Map();
    this.healthCheckTimer = null;
    
    // Bridge coordination
    this.bridgeableServices = new Set();
    this.bridgeRequestHandlers = new Map();
  }
  
  async initialize(dependencies) {
    this.serviceRegistry = dependencies.serviceRegistry;
    this.cache = dependencies.cache;
    this.batchAnalytics = dependencies.batchAnalytics;
    
    if (!this.serviceRegistry) {
      throw new AppError('ServiceRegistry dependency required', 500, 'MISSING_DEPENDENCY');
    }
    
    await this.setupRoutes();
    this.setupBridgeCoordination();
    this.startHealthChecking();
    
    this.logger.info('ServiceMeshGateway initialized', {
      timeout: this.config.timeout,
      loadBalancingStrategy: this.config.loadBalancingStrategy,
      domainName: this.config.domainName,
      bridgeableServices: this.bridgeableServices.size
    });
  }
  
  async setupRoutes() {
    // Internal service routes - UPDATED with identity context support
    const serviceRoutes = [
      {
        path: '/api/logs/*',
        service: 'debugLogAgent',
        timeout: 45000,
        retries: 2,
        bridgeable: false, // Internal only
        requiresIdentity: true // NEW: Supports identity propagation
      },
      {
        path: '/api/deployment/*',
        service: 'deploymentAgent',
        timeout: 120000,
        retries: 1,
        bridgeable: false, // Internal only
        requiresIdentity: true // NEW: Supports identity propagation
      },
      {
        path: '/api/flows/*',
        service: 'flowAgent',
        timeout: 60000,
        retries: 2,
        bridgeable: true, // Can be accessed externally
        requiresIdentity: true // NEW: Supports identity propagation
      },
      {
        path: '/api/apex/*',
        service: 'apexAgent',
        timeout: 90000,
        retries: 2,
        bridgeable: true, // Can be accessed externally
        requiresIdentity: true // NEW: Supports identity propagation
      },
      {
        path: '/api/analytics/*',
        service: 'analyticsService',
        timeout: 30000,
        retries: 3,
        bridgeable: true, // Can be accessed externally
        requiresIdentity: false // Business service - different pattern
      },
      {
        path: '/api/meta/*',
        service: 'metaAgentRouter',
        timeout: 180000,
        retries: 1,
        bridgeable: true, // Can be accessed externally
        requiresIdentity: false // Meta routing - different pattern
      }
    ];

    // Bridge coordination routes (unchanged)
    const bridgeRoutes = [
      {
        path: '/internal/bridge/services',
        service: 'serviceMeshGateway',
        timeout: 5000,
        retries: 1,
        handler: 'getBridgeableServices'
      },
      {
        path: '/internal/bridge/health',
        service: 'serviceMeshGateway',
        timeout: 5000,
        retries: 1,
        handler: 'getBridgeHealth'
      },
      {
        path: '/internal/bridge/stats',
        service: 'serviceMeshGateway',
        timeout: 5000,
        retries: 1,
        handler: 'getBridgeStats'
      },
      {
        path: '/internal/bridge/route/*',
        service: 'serviceMeshGateway',
        timeout: 30000,
        retries: 2,
        handler: 'routeForBridge'
      },
      {
        path: '/internal/bridge/capabilities',
        service: 'serviceMeshGateway',
        timeout: 5000,
        retries: 1,
        handler: 'getDomainCapabilities'
      }
    ];

    // Register all routes
    for (const route of serviceRoutes) {
      this.registerRoute(route);
      if (route.bridgeable) {
        this.bridgeableServices.add(route.service);
      }
    }

    for (const route of bridgeRoutes) {
      this.registerRoute(route);
      if (route.handler) {
        this.bridgeRequestHandlers.set(route.path, route.handler);
      }
    }
    
    this.logger.info(`Registered ${serviceRoutes.length} service routes, ${bridgeRoutes.length} bridge routes, ${this.bridgeableServices.size} bridgeable services`);
  }

  setupBridgeCoordination() {
    // Service capabilities for external domains
    this.serviceCapabilities = {
      'analyticsService': {
        capabilities: [
          'data_analysis',
          'trend_identification', 
          'metric_calculation',
          'business_intelligence'
        ],
        description: 'Advanced analytics and business intelligence',
        version: '1.0.0',
        protocols: ['mcp-1.0', 'rest'],
        requiresIdentity: false
      },
      'metaAgentRouter': {
        capabilities: [
          'intelligent_routing',
          'context_aware_processing',
          'multi_service_coordination',
          'adaptive_responses'
        ],
        description: 'Meta-cognitive routing and coordination',
        version: '1.0.0',
        protocols: ['mcp-1.0'],
        requiresIdentity: false
      },
      'apexAgent': {
        capabilities: [
          'apex_code_generation',
          'salesforce_integration',
          'trigger_creation',
          'custom_objects'
        ],
        description: 'Salesforce Apex code generation and management',
        version: '1.0.0',
        protocols: ['mcp-1.0', 'rest'],
        requiresIdentity: true // NEW: Requires Salesforce identity
      },
      'flowAgent': {
        capabilities: [
          'flow_creation',
          'process_automation',
          'salesforce_workflows',
          'visual_workflows'
        ],
        description: 'Salesforce Flow and process automation',
        version: '1.0.0',
        protocols: ['mcp-1.0', 'rest'],
        requiresIdentity: true // NEW: Requires Salesforce identity
      }
    };
  }
  
  registerRoute(routeConfig) {
    const { path, service, timeout, retries, handler, requiresIdentity } = routeConfig;
    
    this.routes.set(path, {
      service,
      timeout: timeout || this.config.timeout,
      retries: retries || this.config.retries,
      pattern: this.createPathPattern(path),
      handler: handler || null,
      bridgeable: routeConfig.bridgeable || false,
      requiresIdentity: requiresIdentity || false, // NEW: Identity requirement flag
      createdAt: new Date().toISOString()
    });
    
    // Initialize circuit breaker for this service
    if (!this.circuitBreakers.has(service)) {
      this.circuitBreakers.set(service, {
        state: 'closed',
        failures: 0,
        lastFailureTime: null,
        successCount: 0,
        timeout: this.config.circuitBreakerTimeout
      });
    }
    
    // Initialize load balancer for this service
    if (!this.loadBalancers.has(service)) {
      this.loadBalancers.set(service, {
        strategy: this.config.loadBalancingStrategy,
        currentIndex: 0,
        instances: [],
        lastUpdated: Date.now()
      });
    }
    
    this.logger.debug(`Registered route: ${path} -> ${service}`, {
      bridgeable: routeConfig.bridgeable || false,
      handler: handler || 'default',
      requiresIdentity: requiresIdentity || false
    });
  }
  
  createPathPattern(path) {
    const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = escaped.replace(/\\\*/g, '.*');
    return new RegExp(`^${pattern}$`);
  }
  
  async routeRequest(request, context = {}) {
    const requestId = context.requestId || crypto.randomUUID();
    const startTime = Date.now();
    
    try {
      // Find matching route
      const route = this.findMatchingRoute(request.path);
      if (!route) {
        throw new AppError(`No route found for path: ${request.path}`, 404, 'ROUTE_NOT_FOUND');
      }
      
      // Handle bridge coordination requests directly
      if (route.handler && this.bridgeRequestHandlers.has(route.path)) {
        const handlerMethod = this.bridgeRequestHandlers.get(route.path);
        return await this[handlerMethod](request, context);
      }
      
      // Check circuit breaker
      const circuitBreaker = this.circuitBreakers.get(route.service);
      this.checkCircuitBreaker(circuitBreaker, route.service);
      
      // Get available service instances
      const instance = await this.selectServiceInstance(route.service);
      if (!instance) {
        throw new AppError(`No healthy instances available for service: ${route.service}`, 503, 'SERVICE_UNAVAILABLE');
      }
      
      // Track request
      this.trackRequest(requestId, route.service, request.path, startTime);
      
      // NEW: Create enhanced context for services that require identity
      const enhancedContext = this.createEnhancedContext(context, route, request);
      
      // Route request with retries
      const response = await this.executeRequest(
        instance,
        request,
        enhancedContext, // Pass enhanced context
        route,
        requestId
      );
      
      // Record success
      this.recordSuccess(circuitBreaker, route.service, requestId, startTime);
      
      return response;
      
    } catch (error) {
      this.recordFailure(route?.service, requestId, startTime, error);
      throw error;
    } finally {
      this.untrackRequest(requestId);
    }
  }

  /**
   * NEW: Create enhanced context with identity propagation
   */
  createEnhancedContext(originalContext, route, request) {
    const enhancedContext = { ...originalContext };
    
    // Add identity context if the service requires it
    if (route.requiresIdentity) {
      // Extract identity information from request
      const identityContext = request.identityContext || {};
      
      enhancedContext.salesforceContext = {
        runAsUser: identityContext.runAsUser || false,
        salesforceToken: identityContext.salesforceToken,
        instanceUrl: identityContext.instanceUrl,
        orgId: identityContext.orgId,
        userId: identityContext.userId,
        contextType: identityContext.contextType || 'integration-context'
      };
      
      this.logger.debug('Enhanced context created for identity-aware service', {
        service: route.service,
        runAsUser: enhancedContext.salesforceContext.runAsUser,
        orgId: enhancedContext.salesforceContext.orgId,
        hasToken: Boolean(enhancedContext.salesforceContext.salesforceToken)
      });
    }
    
    // Add service mesh metadata
    enhancedContext.serviceMesh = {
      routedThrough: 'ServiceMeshGateway',
      routePath: route.path,
      requiresIdentity: route.requiresIdentity,
      timestamp: new Date().toISOString()
    };
    
    return enhancedContext;
  }
  
  findMatchingRoute(path) {
    for (const [routePath, routeConfig] of this.routes) {
      if (routeConfig.pattern.test(path)) {
        return { ...routeConfig, path: routePath };
      }
    }
    return null;
  }

  // Bridge Coordination Methods (unchanged from previous)
  async getBridgeableServices(request, context) {
    const bridgeableServices = [];
    
    for (const [path, route] of this.routes) {
      if (this.bridgeableServices.has(route.service)) {
        const serviceHealth = await this.getServiceHealth();
        
        bridgeableServices.push({
          service: route.service,
          path: path,
          timeout: route.timeout,
          retries: route.retries,
          capabilities: this.serviceCapabilities[route.service]?.capabilities || [],
          description: this.serviceCapabilities[route.service]?.description || '',
          version: this.serviceCapabilities[route.service]?.version || '1.0.0',
          protocols: this.serviceCapabilities[route.service]?.protocols || ['mcp-1.0'],
          requiresIdentity: route.requiresIdentity || false, // NEW: Include identity requirement
          health: serviceHealth[route.service] || { isHealthy: false },
          externallyAccessible: true,
          lastHealthCheck: new Date().toISOString()
        });
      }
    }
    
    return {
      success: true,
      domain: this.config.domainName,
      services: bridgeableServices,
      totalServices: bridgeableServices.length,
      identityAwareServices: bridgeableServices.filter(s => s.requiresIdentity).length, // NEW
      timestamp: new Date().toISOString()
    };
  }

  async getBridgeHealth(request, context) {
    const allHealth = await this.getServiceHealth();
    const bridgeHealth = {};
    
    for (const [serviceName, health] of Object.entries(allHealth)) {
      if (this.bridgeableServices.has(serviceName)) {
        bridgeHealth[serviceName] = {
          ...health,
          bridgeable: true,
          capabilities: this.serviceCapabilities[serviceName]?.capabilities || [],
          requiresIdentity: this.serviceCapabilities[serviceName]?.requiresIdentity || false // NEW
        };
      }
    }
    
    return {
      success: true,
      domain: this.config.domainName,
      services: bridgeHealth,
      gatewayHealth: {
        status: 'healthy',
        activeRequests: this.requestTracking.size,
        totalRoutes: this.routes.size,
        bridgeableServices: this.bridgeableServices.size,
        identityAwareServices: Array.from(this.routes.values()).filter(r => r.requiresIdentity).length, // NEW
        circuitBreakers: Object.fromEntries(
          Array.from(this.circuitBreakers.entries())
            .filter(([service]) => this.bridgeableServices.has(service))
        )
      },
      timestamp: new Date().toISOString()
    };
  }

  async getBridgeStats(request, context) {
    const gatewayStats = await this.getGatewayStats();
    
    const bridgeStats = {
      domain: this.config.domainName,
      routes: 0,
      activeRequests: gatewayStats.activeRequests,
      services: {},
      requestStats: gatewayStats.requestStats,
      identitySupport: { // NEW: Identity propagation stats
        identityAwareServices: 0,
        identityRequests: 0,
        integrationRequests: 0
      },
      performance: {
        averageResponseTime: gatewayStats.requestStats?.averageResponseTime || 0,
        successRate: this.calculateSuccessRate(),
        throughput: this.calculateThroughput()
      },
      timestamp: new Date().toISOString()
    };
    
    // Only include bridgeable services in stats
    for (const [service, stats] of Object.entries(gatewayStats.circuitBreakers || {})) {
      if (this.bridgeableServices.has(service)) {
        const serviceCapabilities = this.serviceCapabilities[service] || {};
        
        bridgeStats.services[service] = {
          circuitBreaker: stats,
          loadBalancer: gatewayStats.loadBalancers[service],
          capabilities: serviceCapabilities.capabilities || [],
          health: stats.state !== 'open',
          requiresIdentity: serviceCapabilities.requiresIdentity || false // NEW
        };
        
        bridgeStats.routes++;
        
        if (serviceCapabilities.requiresIdentity) {
          bridgeStats.identitySupport.identityAwareServices++;
        }
      }
    }
    
    return {
      success: true,
      stats: bridgeStats
    };
  }

  async getDomainCapabilities(request, context) {
    const capabilities = {
      domain: this.config.domainName,
      version: '1.0.0',
      protocols: ['mcp-1.0', 'rest', 'bridge-protocol'],
      features: [
        'service_mesh_routing',
        'circuit_breakers',
        'load_balancing',
        'health_monitoring',
        'cross_domain_bridging',
        'identity_propagation' // NEW: Identity propagation feature
      ],
      services: {},
      security: {
        authentication: ['api_key', 'jwt', 'salesforce_oauth'], // NEW: Salesforce auth
        authorization: ['rbac'],
        encryption: ['tls_1_2', 'tls_1_3'],
        identityPropagation: true // NEW: Identity propagation support
      },
      limits: {
        maxRequestSize: '10MB',
        maxConcurrentRequests: 1000,
        rateLimit: '1000/minute'
      }
    };

    // Add service-specific capabilities
    for (const serviceName of this.bridgeableServices) {
      if (this.serviceCapabilities[serviceName]) {
        capabilities.services[serviceName] = this.serviceCapabilities[serviceName];
      }
    }

    return {
      success: true,
      capabilities,
      timestamp: new Date().toISOString()
    };
  }

  async routeForBridge(request, context) {
    // Extract the actual path from bridge route
    const actualPath = request.path.replace('/internal/bridge/route', '');
    
    // Validate that the target service is bridgeable
    const route = this.findMatchingRoute(actualPath);
    if (!route || !this.bridgeableServices.has(route.service)) {
      throw new AppError(`Service not accessible from external domain: ${route?.service || 'unknown'}`, 403, 'SERVICE_NOT_BRIDGEABLE');
    }

    // Add bridge context
    const bridgeContext = {
      ...context,
      isBridgeRequest: true,
      externalDomain: request.headers?.['x-source-domain'],
      bridgeAgent: request.headers?.['x-bridge-agent'],
      bridgeTimestamp: new Date().toISOString()
    };

    // Create modified request with actual path
    const modifiedRequest = {
      ...request,
      path: actualPath,
      bridge: {
        source: 'external',
        domain: request.headers?.['x-source-domain'],
        agent: request.headers?.['x-bridge-agent']
      }
    };

    this.logger.info('Routing bridge request', {
      originalPath: request.path,
      actualPath: actualPath,
      service: route.service,
      externalDomain: bridgeContext.externalDomain,
      requiresIdentity: route.requiresIdentity
    });

    // Route through normal service mesh with bridge context
    return await this.routeRequest(modifiedRequest, bridgeContext);
  }

  // Keep all existing methods (circuit breaker, load balancing, health checks, etc.)
  // Just the core routing logic and context creation is updated
  
  calculateSuccessRate() {
    let totalRequests = 0;
    let failures = 0;

    for (const [service, breaker] of this.circuitBreakers) {
      if (this.bridgeableServices.has(service)) {
        totalRequests += breaker.successCount + breaker.failures;
        failures += breaker.failures;
      }
    }

    if (totalRequests === 0) return 100;
    return ((totalRequests - failures) / totalRequests) * 100;
  }

  calculateThroughput() {
    const activeRequests = this.requestTracking.size;
    const timeWindow = 60; // 1 minute window
    return Math.round((activeRequests / timeWindow) * 60); // Requests per minute
  }
  
  // All other existing methods remain the same...
  // (checkCircuitBreaker, selectServiceInstance, executeRequest, etc.)
  
  checkCircuitBreaker(circuitBreaker, serviceName) {
    if (!circuitBreaker) return;
    
    const now = Date.now();
    
    switch (circuitBreaker.state) {
      case 'open':
        if (now - circuitBreaker.lastFailureTime > circuitBreaker.timeout) {
          circuitBreaker.state = 'half-open';
          circuitBreaker.successCount = 0;
          this.logger.info(`Circuit breaker half-opened for service: ${serviceName}`);
        } else {
          throw new AppError(`Circuit breaker open for service: ${serviceName}`, 503, 'CIRCUIT_BREAKER_OPEN');
        }
        break;
        
      case 'half-open':
        break;
        
      case 'closed':
      default:
        break;
    }
  }
  
  async selectServiceInstance(serviceName) {
    try {
      const instances = await this.serviceRegistry.getHealthyInstances(serviceName);
      
      if (instances.length === 0) {
        return null;
      }
      
      const loadBalancer = this.loadBalancers.get(serviceName);
      if (loadBalancer) {
        loadBalancer.instances = instances;
        loadBalancer.lastUpdated = Date.now();
      }
      
      return this.applyLoadBalancing(serviceName, instances);
      
    } catch (error) {
      this.logger.error(`Failed to select service instance for ${serviceName}:`, error);
      return null;
    }
  }
  
  applyLoadBalancing(serviceName, instances) {
    const loadBalancer = this.loadBalancers.get(serviceName);
    
    switch (loadBalancer.strategy) {
      case 'round_robin':
        return this.roundRobinSelection(loadBalancer, instances);
      case 'random':
        return this.randomSelection(instances);
      case 'least_connections':
        return this.leastConnectionsSelection(instances);
      case 'weighted':
        return this.weightedSelection(instances);
      default:
        return this.roundRobinSelection(loadBalancer, instances);
    }
  }
  
  roundRobinSelection(loadBalancer, instances) {
    const index = loadBalancer.currentIndex % instances.length;
    loadBalancer.currentIndex = (loadBalancer.currentIndex + 1) % instances.length;
    return instances[index];
  }
  
  randomSelection(instances) {
    const index = Math.floor(Math.random() * instances.length);
    return instances[index];
  }
  
  leastConnectionsSelection(instances) {
    let leastConnections = Infinity;
    let selectedInstance = instances[0];
    
    for (const instance of instances) {
      const connections = this.getActiveConnections(instance.id);
      if (connections < leastConnections) {
        leastConnections = connections;
        selectedInstance = instance;
      }
    }
    
    return selectedInstance;
  }
  
  weightedSelection(instances) {
    const totalWeight = instances.reduce((sum, instance) => sum + (instance.weight || 1), 0);
    let random = Math.random() * totalWeight;
    
    for (const instance of instances) {
      random -= (instance.weight || 1);
      if (random <= 0) {
        return instance;
      }
    }
    
    return instances[0];
  }
  
  getActiveConnections(instanceId) {
    let connections = 0;
    
    for (const [requestId, tracking] of this.requestTracking) {
      if (tracking.instanceId === instanceId) {
        connections++;
      }
    }
    
    return connections;
  }
  
  async executeRequest(instance, request, context, route, requestId) {
    const maxRetries = route.retries;
    let lastError;
    
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        if (attempt > 0) {
          this.logger.info(`Retrying request ${requestId}, attempt ${attempt + 1}/${maxRetries + 1}`);
          
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 10000);
          await this.sleep(delay);
        }
        
        const response = await this.sendRequest(instance, request, context, route, requestId);
        
        if (attempt > 0) {
          this.logger.info(`Request ${requestId} succeeded on retry attempt ${attempt + 1}`);
        }
        
        return response;
        
      } catch (error) {
        lastError = error;
        
        if (this.isNonRetryableError(error)) {
          throw error;
        }
        
        if (attempt === maxRetries) {
          this.logger.error(`Request ${requestId} failed after ${maxRetries + 1} attempts:`, error);
        }
      }
    }
    
    throw lastError;
  }
  
  async sendRequest(instance, request, context, route, requestId) {
    const timeout = route.timeout;
    const startTime = Date.now();
    
    try {
      const payload = {
        ...request,
        requestId,
        routedAt: new Date().toISOString(),
        gateway: {
          instanceId: instance.id,
          service: route.service,
          timeout
        },
        context // This now includes the enhanced context with identity info
      };
      
      const response = await this.callServiceInstance(instance, payload, timeout);
      
      const duration = Date.now() - startTime;
      
      if (this.batchAnalytics) {
        this.batchAnalytics.recordMetric(
          context.orgId || 'system',
          'gateway.request.duration',
          duration,
          {
            service: route.service,
            path: request.path,
            instanceId: instance.id,
            isBridge: context.isBridgeRequest || false,
            requiresIdentity: route.requiresIdentity || false,
            runAsUser: context.salesforceContext?.runAsUser || false
          }
        );
      }
      
      this.logger.debug(`Request ${requestId} completed`, {
        service: route.service,
        duration,
        instanceId: instance.id,
        requiresIdentity: route.requiresIdentity
      });
      
      return response;
      
    } catch (error) {
      const duration = Date.now() - startTime;
      
      if (this.batchAnalytics) {
        this.batchAnalytics.recordMetric(
          context.orgId || 'system',
          'gateway.request.errors',
          1,
          {
            service: route.service,
            path: request.path,
            errorType: error.constructor.name,
            instanceId: instance.id
          }
        );
      }
      
      throw error;
    }
  }
  
  async callServiceInstance(instance, payload, timeout) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new AppError('Request timeout', 408, 'REQUEST_TIMEOUT'));
      }, timeout);
      
      try {
        const response = this.simulateServiceCall(instance, payload);
        
        clearTimeout(timer);
        resolve(response);
        
      } catch (error) {
        clearTimeout(timer);
        reject(error);
      }
    });
  }
  
  simulateServiceCall(instance, payload) {
    if (instance.type === 'agent') {
      // Pass the enhanced context (including salesforceContext) to the agent
      return instance.agent.processRequest(payload, payload.context);
    }
    
    if (instance.type === 'http') {
      throw new AppError('HTTP service calls not implemented in simulation', 501, 'NOT_IMPLEMENTED');
    }
    
    throw new AppError(`Unknown instance type: ${instance.type}`, 500, 'UNKNOWN_INSTANCE_TYPE');
  }
  
  isNonRetryableError(error) {
    const nonRetryableCodes = [
      'VALIDATION_ERROR',
      'AUTHENTICATION_ERROR',
      'AUTHORIZATION_ERROR',
      'NOT_FOUND',
      'ROUTE_NOT_FOUND',
      'SERVICE_NOT_BRIDGEABLE'
    ];
    
    return nonRetryableCodes.includes(error.code) || 
           (error.statusCode >= 400 && error.statusCode < 500);
  }
  
  recordSuccess(circuitBreaker, serviceName, requestId, startTime) {
    if (!circuitBreaker) return;
    
    const duration = Date.now() - startTime;
    
    switch (circuitBreaker.state) {
      case 'half-open':
        circuitBreaker.successCount++;
        if (circuitBreaker.successCount >= 3) {
          circuitBreaker.state = 'closed';
          circuitBreaker.failures = 0;
          this.logger.info(`Circuit breaker closed for service: ${serviceName}`);
        }
        break;
        
      case 'closed':
        circuitBreaker.failures = Math.max(0, circuitBreaker.failures - 1);
        break;
    }
    
    if (this.batchAnalytics) {
      this.batchAnalytics.recordMetric(
        'system',
        'gateway.circuit_breaker.success',
        1,
        { service: serviceName }
      );
    }
  }
  
  recordFailure(serviceName, requestId, startTime, error) {
    if (!serviceName) return;
    
    const circuitBreaker = this.circuitBreakers.get(serviceName);
    if (!circuitBreaker) return;
    
    const duration = Date.now() - startTime;
    
    if (this.isCircuitBreakerError(error)) {
      circuitBreaker.failures++;
      circuitBreaker.lastFailureTime = Date.now();
      
      if (circuitBreaker.failures >= this.config.circuitBreakerThreshold && 
          circuitBreaker.state === 'closed') {
        circuitBreaker.state = 'open';
        this.logger.warn(`Circuit breaker opened for service: ${serviceName}`, {
          failures: circuitBreaker.failures,
          threshold: this.config.circuitBreakerThreshold
        });
      }
    }
    
    if (this.batchAnalytics) {
      this.batchAnalytics.recordMetric(
        'system',
        'gateway.circuit_breaker.failure',
        1,
        { 
          service: serviceName,
          errorCode: error.code || 'UNKNOWN'
        }
      );
    }
  }
  
  isCircuitBreakerError(error) {
    return error.statusCode >= 500 || 
           error.code === 'REQUEST_TIMEOUT' ||
           error.code === 'SERVICE_UNAVAILABLE' ||
           error.code === 'CONNECTION_ERROR';
  }
  
  trackRequest(requestId, serviceName, path, startTime) {
    this.requestTracking.set(requestId, {
      serviceName,
      path,
      startTime,
      instanceId: null
    });
  }
  
  untrackRequest(requestId) {
    this.requestTracking.delete(requestId);
  }
  
  startHealthChecking() {
    this.healthCheckTimer = setInterval(() => {
      this.performHealthChecks();
    }, this.config.healthCheckInterval);
    
    this.logger.info('Health checking started', {
      interval: this.config.healthCheckInterval
    });
  }
  
  async performHealthChecks() {
    try {
      const services = Array.from(this.circuitBreakers.keys());
      
      for (const serviceName of services) {
        await this.checkServiceHealth(serviceName);
      }
      
    } catch (error) {
      this.logger.error('Health check failed:', error);
    }
  }
  
  async checkServiceHealth(serviceName) {
    try {
      const instances = await this.serviceRegistry.getInstances(serviceName);
      
      for (const instance of instances) {
        const isHealthy = await this.checkInstanceHealth(instance);
        
        if (isHealthy !== instance.healthy) {
          await this.serviceRegistry.updateInstanceHealth(instance.id, isHealthy);
          
          this.logger.info(`Instance health changed: ${instance.id}`, {
            service: serviceName,
            healthy: isHealthy
          });
        }
      }
      
    } catch (error) {
      this.logger.warn(`Health check failed for service ${serviceName}:`, error);
    }
  }
  
  async checkInstanceHealth(instance) {
    try {
      if (instance.type === 'agent' && instance.agent) {
        const health = await instance.agent.healthCheck();
        return health.healthy;
      }
      
      if (instance.type === 'http' && instance.healthCheckUrl) {
        return true; // Simulated
      }
      
      return true;
      
    } catch (error) {
      this.logger.debug(`Health check failed for instance ${instance.id}:`, error);
      return false;
    }
  }
  
  // Keep all other existing methods unchanged...
  
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  
  async getGatewayStats() {
    const stats = {
      routes: this.routes.size,
      activeRequests: this.requestTracking.size,
      bridgeableServices: this.bridgeableServices.size,
      circuitBreakers: {},
      loadBalancers: {},
      requestStats: await this.getRequestStats()
    };
    
    for (const [service, breaker] of this.circuitBreakers) {
      stats.circuitBreakers[service] = {
        state: breaker.state,
        failures: breaker.failures,
        successCount: breaker.successCount
      };
    }
    
    for (const [service, balancer] of this.loadBalancers) {
      stats.loadBalancers[service] = {
        strategy: balancer.strategy,
        instances: balancer.instances.length,
        lastUpdated: balancer.lastUpdated
      };
    }
    
    return stats;
  }
  
  async getRequestStats() {
    if (!this.batchAnalytics) {
      return { total: 0, recent: 0 };
    }
    
    const endTime = new Date().toISOString();
    const startTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    
    try {
      const metrics = await this.batchAnalytics.getMetrics(
        'system',
        'gateway.request.',
        startTime,
        endTime
      );
      
      const totalRequests = metrics.filter(m => m.metricName === 'gateway.request.duration').length;
      const recentRequests = metrics.filter(m => {
        const metricTime = new Date(m.timestamp);
        return metricTime > new Date(Date.now() - 5 * 60 * 1000);
      }).length;
      
      return {
        total: totalRequests,
        recent: recentRequests,
        averageResponseTime: this.calculateAverageResponseTime(metrics)
      };
      
    } catch (error) {
      this.logger.error('Failed to get request stats:', error);
      return { total: 0, recent: 0 };
    }
  }
  
  calculateAverageResponseTime(metrics) {
    const durations = metrics
      .filter(m => m.metricName === 'gateway.request.duration')
      .map(m => m.value);
    
    if (durations.length === 0) return 0;
    
    return durations.reduce((sum, duration) => sum + duration, 0) / durations.length;
  }
  
  async getServiceHealth() {
    const health = {};
    
    for (const [service, breaker] of this.circuitBreakers) {
      try {
        const instances = await this.serviceRegistry.getInstances(service);
        const healthyInstances = instances.filter(i => i.healthy);
        
        health[service] = {
          state: breaker.state,
          totalInstances: instances.length,
          healthyInstances: healthyInstances.length,
          failures: breaker.failures,
          isHealthy: breaker.state !== 'open' && healthyInstances.length > 0
        };
        
      } catch (error) {
        health[service] = {
          state: 'unknown',
          error: error.message,
          isHealthy: false
        };
      }
    }
    
    return health;
  }
  
  async resetCircuitBreaker(serviceName) {
    const circuitBreaker = this.circuitBreakers.get(serviceName);
    
    if (!circuitBreaker) {
      throw new ValidationError(`Circuit breaker not found for service: ${serviceName}`);
    }
    
    circuitBreaker.state = 'closed';
    circuitBreaker.failures = 0;
    circuitBreaker.successCount = 0;
    circuitBreaker.lastFailureTime = null;
    
    this.logger.info(`Circuit breaker reset for service: ${serviceName}`);
    
    return {
      service: serviceName,
      state: circuitBreaker.state,
      resetAt: new Date().toISOString()
    };
  }
  
  async updateLoadBalancingStrategy(serviceName, strategy) {
    const validStrategies = ['round_robin', 'random', 'least_connections', 'weighted'];
    
    if (!validStrategies.includes(strategy)) {
      throw new ValidationError(`Invalid load balancing strategy: ${strategy}`);
    }
    
    const loadBalancer = this.loadBalancers.get(serviceName);
    
    if (!loadBalancer) {
      throw new ValidationError(`Load balancer not found for service: ${serviceName}`);
    }
    
    loadBalancer.strategy = strategy;
    loadBalancer.currentIndex = 0;
    
    this.logger.info(`Load balancing strategy updated for service: ${serviceName}`, {
      strategy
    });
    
    return {
      service: serviceName,
      strategy,
      updatedAt: new Date().toISOString()
    };
  }
  
  async shutdown() {
    this.logger.info('Shutting down ServiceMeshGateway');
    
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
    }
    
    for (const [requestId, tracking] of this.requestTracking) {
      this.logger.warn(`Cancelling pending request: ${requestId}`);
    }
    
    this.requestTracking.clear();
    this.routes.clear();
    this.circuitBreakers.clear();
    this.loadBalancers.clear();
    this.bridgeableServices.clear();
    this.bridgeRequestHandlers.clear();
    
    this.logger.info('ServiceMeshGateway shutdown complete');
  }
}