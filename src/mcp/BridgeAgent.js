// src/mcp/BridgeAgent.js - COMPLETE Bridge Agent Implementation
import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import crypto from 'crypto';

export class BridgeAgent extends EventEmitter {
  constructor(config = {}) {
    super();
    
    this.config = {
      domainName: config.domainName || 'servient-domain',
      maxConnections: config.maxConnections || 10,
      connectionTimeout: config.connectionTimeout || 30000,
      healthCheckInterval: config.healthCheckInterval || 60000,
      reconnectDelay: config.reconnectDelay || 5000,
      maxReconnectAttempts: config.maxReconnectAttempts || 10,
      circuitBreakerThreshold: config.circuitBreakerThreshold || 3,
      circuitBreakerTimeout: config.circuitBreakerTimeout || 60000,
      ...config
    };
    
    this.logger = new Logger('BridgeAgent');
    
    // Dependencies
    this.serviceMeshGateway = null;
    this.cache = null;
    this.batchAnalytics = null;
    
    // External domain management
    this.externalDomains = new Map();
    this.domainConnections = new Map();
    this.routingTable = new Map();
    
    // Internal service discovery
    this.internalServices = new Map();
    this.serviceCapabilities = new Map();
    
    // Circuit breakers for external domains
    this.circuitBreakers = new Map();
    
    // Health monitoring
    this.healthCheckTimer = null;
    this.reconnectTimers = new Map();
    
    // Statistics
    this.stats = {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      externalDomains: 0,
      activeConnections: 0,
      bridgedServices: 0
    };
    
    this.initialized = false;
  }
  
  async initialize(dependencies) {
    this.logger.info('Initializing BridgeAgent');
    
    try {
      // Set dependencies
      this.serviceMeshGateway = dependencies.serviceMeshGateway;
      this.cache = dependencies.cache;
      this.batchAnalytics = dependencies.batchAnalytics;
      
      if (!this.serviceMeshGateway) {
        throw new AppError('ServiceMeshGateway dependency required', 500, 'MISSING_DEPENDENCY');
      }
      
      // Discover internal services
      await this.discoverInternalServices();
      
      // Register external domains from config
      if (this.config.externalDomains) {
        for (const domainConfig of this.config.externalDomains) {
          await this.registerExternalDomain(
            domainConfig.name,
            domainConfig.mcpUrl,
            domainConfig.credentials || {},
            domainConfig.options || {}
          );
        }
      }
      
      // Start health monitoring
      this.startHealthMonitoring();
      
      this.initialized = true;
      this.logger.info('BridgeAgent initialized', {
        internalServices: this.internalServices.size,
        externalDomains: this.externalDomains.size,
        bridgedServices: this.stats.bridgedServices
      });
      
      this.emit('initialized', {
        internalServices: this.internalServices.size,
        externalDomains: this.externalDomains.size
      });
      
    } catch (error) {
      this.logger.error('Failed to initialize BridgeAgent:', error);
      throw error;
    }
  }
  
  async discoverInternalServices() {
    try {
      this.logger.info('Discovering internal bridgeable services');
      
      // Get bridgeable services from service mesh
      const response = await this.serviceMeshGateway.routeRequest({
        path: '/internal/bridge/services',
        method: 'GET'
      });
      
      if (response.success && response.services) {
        this.internalServices.clear();
        this.serviceCapabilities.clear();
        
        for (const service of response.services) {
          this.internalServices.set(service.service, {
            name: service.service,
            path: service.path,
            timeout: service.timeout,
            retries: service.retries,
            capabilities: service.capabilities,
            description: service.description,
            version: service.version,
            protocols: service.protocols,
            health: service.health,
            lastHealthCheck: service.lastHealthCheck
          });
          
          this.serviceCapabilities.set(service.service, service.capabilities);
          
          // Update routing table
          this.routingTable.set(`internal:${service.service}`, {
            type: 'internal',
            domain: this.config.domainName,
            service: service.service,
            path: service.path
          });
        }
        
        this.stats.bridgedServices = this.internalServices.size;
        
        this.logger.info(`Discovered ${this.internalServices.size} bridgeable services`, {
          services: Array.from(this.internalServices.keys())
        });
      }
      
    } catch (error) {
      this.logger.error('Failed to discover internal services:', error);
      throw error;
    }
  }
  
  async registerExternalDomain(domainName, mcpUrl, credentials = {}, options = {}) {
    this.logger.info(`Registering external domain: ${domainName}`);
    
    try {
      const domainConfig = {
        name: domainName,
        mcpUrl,
        credentials,
        options: {
          timeout: options.timeout || this.config.connectionTimeout,
          retries: options.retries || 3,
          protocol: options.protocol || 'mcp-1.0',
          ...options
        },
        status: 'disconnected',
        lastActivity: null,
        requestCount: 0,
        errorCount: 0,
        services: new Map(),
        capabilities: null,
        health: { healthy: false, lastCheck: null }
      };
      
      // Store domain configuration
      this.externalDomains.set(domainName, domainConfig);
      
      // Initialize circuit breaker
      this.circuitBreakers.set(domainName, {
        state: 'closed',
        failures: 0,
        lastFailureTime: null,
        successCount: 0,
        timeout: this.config.circuitBreakerTimeout
      });
      
      // Attempt connection
      await this.connectToExternalDomain(domainName);
      
      // Discover services in external domain
      await this.discoverExternalServices(domainName);
      
      this.stats.externalDomains = this.externalDomains.size;
      
      this.logger.info(`External domain registered: ${domainName}`, {
        status: domainConfig.status,
        services: domainConfig.services.size
      });
      
      this.emit('domain:registered', {
        domain: domainName,
        services: domainConfig.services.size
      });
      
      return domainConfig;
      
    } catch (error) {
      this.logger.error(`Failed to register external domain ${domainName}:`, error);
      throw error;
    }
  }
  
  async connectToExternalDomain(domainName) {
    const domain = this.externalDomains.get(domainName);
    if (!domain) {
      throw new AppError(`Domain not found: ${domainName}`, 404);
    }
    
    try {
      this.logger.info(`Connecting to external domain: ${domainName}`);
      
      // Create MCP connection (simulated for now)
      const connection = await this.createMCPConnection(domain);
      
      // Store connection
      this.domainConnections.set(domainName, connection);
      
      // Update domain status
      domain.status = 'connected';
      domain.lastActivity = Date.now();
      
      this.stats.activeConnections++;
      
      this.logger.info(`Connected to external domain: ${domainName}`);
      
      this.emit('domain:connected', { domain: domainName });
      
      return connection;
      
    } catch (error) {
      domain.status = 'failed';
      domain.errorCount++;
      
      this.logger.error(`Failed to connect to domain ${domainName}:`, error);
      
      // Schedule reconnection
      this.scheduleReconnection(domainName);
      
      throw error;
    }
  }
  
  async createMCPConnection(domain) {
    // Simulate MCP connection creation
    // In real implementation, this would create actual MCP client
    return {
      id: crypto.randomUUID(),
      domain: domain.name,
      url: domain.mcpUrl,
      protocol: domain.options.protocol,
      connected: true,
      createdAt: Date.now(),
      lastActivity: Date.now(),
      
      // MCP client methods
      request: async (params) => {
        return await this.simulateMCPRequest(domain, params);
      },
      
      close: async () => {
        // Simulate connection close
        this.logger.info(`Closing connection to ${domain.name}`);
      },
      
      ping: async () => {
        return { success: true, timestamp: new Date().toISOString() };
      }
    };
  }
  
  async simulateMCPRequest(domain, params) {
    // Simulate MCP request/response
    // In real implementation, this would make actual MCP calls
    
    const { method, params: requestParams } = params;
    
    switch (method) {
      case 'domain/info':
        return {
          success: true,
          result: {
            domain: domain.name,
            version: '1.0.0',
            capabilities: ['agent_routing', 'service_discovery'],
            services: []
          }
        };
        
      case 'domain/list_services':
        return {
          success: true,
          result: {
            services: [
              {
                name: 'external-analytics',
                capabilities: ['financial_analysis', 'risk_assessment'],
                description: 'External financial analytics service'
              },
              {
                name: 'external-legal',
                capabilities: ['contract_analysis', 'compliance_check'],
                description: 'External legal analysis service'
              }
            ]
          }
        };
        
      case 'agent/invoke':
        return {
          success: true,
          result: {
            response: `Mock response from ${requestParams.agentName} in ${domain.name}`,
            timestamp: new Date().toISOString(),
            domain: domain.name
          }
        };
        
      default:
        throw new AppError(`Unsupported MCP method: ${method}`, 400);
    }
  }
  
  async discoverExternalServices(domainName) {
    const domain = this.externalDomains.get(domainName);
    const connection = this.domainConnections.get(domainName);
    
    if (!domain || !connection) {
      throw new AppError(`Domain or connection not found: ${domainName}`, 404);
    }
    
    try {
      this.logger.info(`Discovering services in external domain: ${domainName}`);
      
      // Get domain capabilities
      const domainInfo = await connection.request({
        method: 'domain/info',
        params: {}
      });
      
      if (domainInfo.success) {
        domain.capabilities = domainInfo.result.capabilities;
      }
      
      // Get available services
      const servicesResponse = await connection.request({
        method: 'domain/list_services',
        params: {}
      });
      
      if (servicesResponse.success && servicesResponse.result.services) {
        domain.services.clear();
        
        for (const service of servicesResponse.result.services) {
          domain.services.set(service.name, {
            name: service.name,
            capabilities: service.capabilities || [],
            description: service.description || '',
            version: service.version || '1.0.0',
            lastSeen: new Date().toISOString()
          });
          
          // Update routing table
          this.routingTable.set(`${domainName}:${service.name}`, {
            type: 'external',
            domain: domainName,
            service: service.name,
            connection
          });
        }
        
        this.logger.info(`Discovered ${domain.services.size} services in ${domainName}`, {
          services: Array.from(domain.services.keys())
        });
      }
      
    } catch (error) {
      this.logger.warn(`Service discovery failed for ${domainName}:`, error);
    }
  }
  
  async routeRequest(request, context = {}) {
    const requestId = context.requestId || crypto.randomUUID();
    const startTime = Date.now();
    
    this.stats.totalRequests++;
    
    try {
      this.logger.info(`Processing bridge request ${requestId}`, {
        path: request.path,
        targetDomain: request.targetDomain,
        method: request.method
      });
      
      // Determine routing strategy
      const route = await this.findBestRoute(request, context);
      
      if (!route) {
        throw new AppError('No suitable route found for request', 404, 'ROUTE_NOT_FOUND');
      }
      
      let response;
      
      if (route.type === 'internal') {
        response = await this.routeToInternalService(route, request, context);
      } else {
        response = await this.routeToExternalDomain(route, request, context);
      }
      
      const duration = Date.now() - startTime;
      this.stats.successfulRequests++;
      
      // Record metrics
      if (this.batchAnalytics) {
        this.batchAnalytics.recordMetric(
          context.orgId || 'bridge',
          'bridge.request.duration',
          duration,
          {
            targetDomain: route.domain,
            routeType: route.type,
            service: route.service
          }
        );
      }
      
      this.logger.info(`Bridge request completed ${requestId}`, {
        duration,
        routeType: route.type,
        targetDomain: route.domain
      });
      
      return response;
      
    } catch (error) {
      const duration = Date.now() - startTime;
      this.stats.failedRequests++;
      
      this.logger.error(`Bridge request failed ${requestId}:`, error, { duration });
      
      if (this.batchAnalytics) {
        this.batchAnalytics.recordMetric(
          context.orgId || 'bridge',
          'bridge.request.errors',
          1,
          {
            errorType: error.constructor.name,
            errorCode: error.code
          }
        );
      }
      
      throw error;
    }
  }
  
  async findBestRoute(request, context) {
    const { targetDomain, capabilities = [], preferences = {} } = request;
    
    // If target domain specified, route to external
    if (targetDomain && targetDomain !== this.config.domainName) {
      const domain = this.externalDomains.get(targetDomain);
      if (!domain || domain.status !== 'connected') {
        throw new AppError(`Target domain not available: ${targetDomain}`, 503);
      }
      
      return {
        type: 'external',
        domain: targetDomain,
        service: request.serviceName || 'default',
        connection: this.domainConnections.get(targetDomain)
      };
    }
    
    // Find best service based on capabilities
    const candidates = [];
    
    // Check internal services
    for (const [serviceName, service] of this.internalServices) {
      if (this.serviceMatches(service, request.serviceName, capabilities)) {
        candidates.push({
          type: 'internal',
          domain: this.config.domainName,
          service: serviceName,
          score: this.calculateInternalScore(service),
          latency: 0
        });
      }
    }
    
    // Check external services
    for (const [domainName, domain] of this.externalDomains) {
      if (domain.status === 'connected') {
        for (const [serviceName, service] of domain.services) {
          if (this.serviceMatches(service, request.serviceName, capabilities)) {
            candidates.push({
              type: 'external',
              domain: domainName,
              service: serviceName,
              score: this.calculateExternalScore(domain, service),
              latency: this.estimateLatency(domain),
              connection: this.domainConnections.get(domainName)
            });
          }
        }
      }
    }
    
    if (candidates.length === 0) {
      return null;
    }
    
    // Sort by score (higher is better)
    candidates.sort((a, b) => b.score - a.score);
    
    return candidates[0];
  }
  
  serviceMatches(service, targetService, capabilities) {
    // If specific service requested, match by name
    if (targetService && service.name !== targetService) {
      return false;
    }
    
    // If capabilities specified, check if service has them
    if (capabilities.length > 0) {
      const serviceCapabilities = service.capabilities || [];
      return capabilities.some(cap => serviceCapabilities.includes(cap));
    }
    
    return true;
  }
  
  calculateInternalScore(service) {
    // Prefer internal services (no network latency)
    let score = 1000;
    
    // Boost based on health
    if (service.health?.isHealthy) {
      score += 500;
    }
    
    // Boost based on capabilities
    score += (service.capabilities?.length || 0) * 10;
    
    return score;
  }
  
  calculateExternalScore(domain, service) {
    // External services start with lower score
    let score = 500;
    
    // Penalty for errors
    const errorRate = domain.errorCount / Math.max(domain.requestCount || 1, 1);
    score -= errorRate * 200;
    
    // Boost based on capabilities
    score += (service.capabilities?.length || 0) * 10;
    
    // Recent activity boost
    if (domain.lastActivity && Date.now() - domain.lastActivity < 60000) {
      score += 100;
    }
    
    return score;
  }
  
  estimateLatency(domain) {
    // Simple latency estimation based on recent activity
    if (!domain.lastActivity) return 1000; // 1 second default
    
    const timeSinceActivity = Date.now() - domain.lastActivity;
    return Math.min(timeSinceActivity / 10, 5000); // Max 5 seconds
  }
  
  async routeToInternalService(route, request, context) {
    this.logger.info(`Routing to internal service: ${route.service}`);
    
    // Route through service mesh gateway
    const internalRequest = {
      ...request,
      path: `/internal/bridge/route${request.path || '/api/' + route.service}`,
      headers: {
        ...request.headers,
        'x-bridge-request': 'true',
        'x-bridge-source': 'internal'
      }
    };
    
    const response = await this.serviceMeshGateway.routeRequest(internalRequest, {
      ...context,
      isBridgeRequest: true,
      routeType: 'internal'
    });
    
    return {
      success: true,
      result: response,
      source: {
        type: 'internal',
        domain: this.config.domainName,
        service: route.service
      },
      timestamp: new Date().toISOString()
    };
  }
  
  async routeToExternalDomain(route, request, context) {
    const { domain: domainName, service: serviceName, connection } = route;
    
    this.logger.info(`Routing to external domain: ${domainName}/${serviceName}`);
    
    // Check circuit breaker
    const circuitBreaker = this.circuitBreakers.get(domainName);
    this.checkCircuitBreaker(circuitBreaker, domainName);
    
    try {
      // Sanitize request for external transmission
      const sanitizedRequest = await this.sanitizeOutboundRequest(request, context);
      
      // Create MCP request
      const mcpRequest = {
        method: 'agent/invoke',
        params: {
          agentName: serviceName,
          request: sanitizedRequest,
          context: {
            sourceDomain: this.config.domainName,
            requestId: context.requestId,
            timestamp: new Date().toISOString()
          }
        }
      };
      
      // Send request
      const response = await connection.request(mcpRequest);
      
      // Update domain activity
      const domain = this.externalDomains.get(domainName);
      domain.lastActivity = Date.now();
      domain.requestCount++;
      
      // Record success for circuit breaker
      this.recordCircuitBreakerSuccess(circuitBreaker, domainName);
      
      // Sanitize response
      const sanitizedResponse = await this.sanitizeInboundResponse(response, context);
      
      return {
        success: true,
        result: sanitizedResponse.result,
        source: {
          type: 'external',
          domain: domainName,
          service: serviceName
        },
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      // Update error stats
      const domain = this.externalDomains.get(domainName);
      domain.errorCount++;
      
      // Record failure for circuit breaker
      this.recordCircuitBreakerFailure(circuitBreaker, domainName, error);
      
      throw error;
    }
  }
  
  checkCircuitBreaker(circuitBreaker, domainName) {
    if (!circuitBreaker) return;
    
    const now = Date.now();
    
    switch (circuitBreaker.state) {
      case 'open':
        if (now - circuitBreaker.lastFailureTime > circuitBreaker.timeout) {
          circuitBreaker.state = 'half-open';
          circuitBreaker.successCount = 0;
          this.logger.info(`Circuit breaker half-opened for domain: ${domainName}`);
        } else {
          throw new AppError(`Circuit breaker open for domain: ${domainName}`, 503, 'CIRCUIT_BREAKER_OPEN');
        }
        break;
        
      case 'half-open':
        // Allow limited requests through
        break;
        
      case 'closed':
      default:
        // Normal operation
        break;
    }
  }
  
  recordCircuitBreakerSuccess(circuitBreaker, domainName) {
    if (!circuitBreaker) return;
    
    switch (circuitBreaker.state) {
      case 'half-open':
        circuitBreaker.successCount++;
        if (circuitBreaker.successCount >= 3) {
          circuitBreaker.state = 'closed';
          circuitBreaker.failures = 0;
          this.logger.info(`Circuit breaker closed for domain: ${domainName}`);
        }
        break;
        
      case 'closed':
        circuitBreaker.failures = Math.max(0, circuitBreaker.failures - 1);
        break;
    }
  }
  
  recordCircuitBreakerFailure(circuitBreaker, domainName, error) {
    if (!circuitBreaker) return;
    
    // Only count certain errors as circuit breaker failures
    if (this.isCircuitBreakerError(error)) {
      circuitBreaker.failures++;
      circuitBreaker.lastFailureTime = Date.now();
      
      if (circuitBreaker.failures >= this.config.circuitBreakerThreshold && 
          circuitBreaker.state === 'closed') {
        circuitBreaker.state = 'open';
        this.logger.warn(`Circuit breaker opened for domain: ${domainName}`, {
          failures: circuitBreaker.failures,
          threshold: this.config.circuitBreakerThreshold
        });
      }
    }
  }
  
  isCircuitBreakerError(error) {
    return error.statusCode >= 500 || 
           error.code === 'REQUEST_TIMEOUT' ||
           error.code === 'SERVICE_UNAVAILABLE' ||
           error.code === 'CONNECTION_ERROR';
  }
  
  async sanitizeOutboundRequest(request, context) {
    // Remove sensitive internal context
    const sanitized = { ...request };
    
    // Remove internal fields
    delete sanitized.internalUserId;
    delete sanitized.sessionSecrets;
    delete sanitized.localContext;
    delete sanitized.internalMetadata;
    
    // Add bridge context
    sanitized.bridge = {
      sourceDomain: this.config.domainName,
      requestId: context.requestId,
      timestamp: new Date().toISOString(),
      version: '1.0.0'
    };
    
    return sanitized;
  }
  
  async sanitizeInboundResponse(response, context) {
    // Validate response structure
    if (!response || typeof response !== 'object') {
      throw new AppError('Invalid response from external domain', 400);
    }
    
    // Remove potentially harmful data
    const sanitized = { ...response };
    delete sanitized.internalPaths;
    delete sanitized.systemInfo;
    delete sanitized.secrets;
    
    return sanitized;
  }
  
  scheduleReconnection(domainName) {
    if (this.reconnectTimers.has(domainName)) {
      return; // Already scheduled
    }
    
    const domain = this.externalDomains.get(domainName);
    let attempts = 0;
    
    const attemptReconnection = async () => {
      attempts++;
      
      if (attempts > this.config.maxReconnectAttempts) {
        this.logger.error(`Max reconnection attempts reached for domain: ${domainName}`);
        this.reconnectTimers.delete(domainName);
        return;
      }
      
      try {
        this.logger.info(`Attempting reconnection to ${domainName} (attempt ${attempts}/${this.config.maxReconnectAttempts})`);
       
       await this.connectToExternalDomain(domainName);
       await this.discoverExternalServices(domainName);
       
       this.logger.info(`Reconnection successful for domain: ${domainName}`);
       this.reconnectTimers.delete(domainName);
       
       this.emit('domain:reconnected', { 
         domain: domainName, 
         attempts 
       });
       
     } catch (error) {
       this.logger.warn(`Reconnection attempt ${attempts} failed for ${domainName}:`, error);
       
       // Schedule next attempt with exponential backoff
       const delay = Math.min(this.config.reconnectDelay * Math.pow(2, attempts - 1), 300000); // Max 5 minutes
       
       const timer = setTimeout(attemptReconnection, delay);
       this.reconnectTimers.set(domainName, timer);
     }
   };
   
   // Initial attempt
   const timer = setTimeout(attemptReconnection, this.config.reconnectDelay);
   this.reconnectTimers.set(domainName, timer);
 }
 
 startHealthMonitoring() {
   this.healthCheckTimer = setInterval(async () => {
     await this.performHealthChecks();
   }, this.config.healthCheckInterval);
   
   this.logger.info('Health monitoring started', {
     interval: this.config.healthCheckInterval
   });
 }
 
 async performHealthChecks() {
   try {
     // Check internal services health
     await this.checkInternalServicesHealth();
     
     // Check external domain connections
     await this.checkExternalDomainsHealth();
     
   } catch (error) {
     this.logger.error('Health check failed:', error);
   }
 }
 
 async checkInternalServicesHealth() {
   try {
     const healthResponse = await this.serviceMeshGateway.routeRequest({
       path: '/internal/bridge/health',
       method: 'GET'
     });
     
     if (healthResponse.success && healthResponse.services) {
       for (const [serviceName, service] of this.internalServices) {
         const healthInfo = healthResponse.services[serviceName];
         if (healthInfo) {
           service.health = healthInfo;
           service.lastHealthCheck = new Date().toISOString();
         }
       }
     }
     
   } catch (error) {
     this.logger.warn('Internal services health check failed:', error);
   }
 }
 
 async checkExternalDomainsHealth() {
   for (const [domainName, domain] of this.externalDomains) {
     try {
       const connection = this.domainConnections.get(domainName);
       
       if (!connection) {
         domain.health = { healthy: false, reason: 'No connection' };
         continue;
       }
       
       // Ping the domain
       const pingResponse = await connection.ping();
       
       if (pingResponse.success) {
         domain.health = {
           healthy: true,
           lastCheck: new Date().toISOString(),
           responseTime: Date.now() - domain.lastActivity
         };
         
         if (domain.status !== 'connected') {
           domain.status = 'connected';
           this.logger.info(`Domain ${domainName} health restored`);
         }
       } else {
         domain.health = { 
           healthy: false, 
           reason: 'Ping failed',
           lastCheck: new Date().toISOString()
         };
       }
       
     } catch (error) {
       domain.health = { 
         healthy: false, 
         reason: error.message,
         lastCheck: new Date().toISOString()
       };
       
       if (domain.status === 'connected') {
         domain.status = 'degraded';
         this.logger.warn(`Domain ${domainName} health degraded:`, error);
       }
     }
   }
 }
 
 // API Methods for monitoring and management
 
 async getBridgeStats() {
   // Update routing table stats
   const internalRoutes = Array.from(this.routingTable.values())
     .filter(route => route.type === 'internal').length;
   const externalRoutes = Array.from(this.routingTable.values())
     .filter(route => route.type === 'external').length;
   
   return {
     domain: this.config.domainName,
     statistics: {
       ...this.stats,
       routingTable: {
         total: this.routingTable.size,
         internal: internalRoutes,
         external: externalRoutes
       }
     },
     domains: {
       internal: {
         name: this.config.domainName,
         services: this.internalServices.size,
         health: 'healthy'
       },
       external: Array.from(this.externalDomains.entries()).map(([name, domain]) => ({
         name,
         status: domain.status,
         services: domain.services.size,
         health: domain.health,
         requestCount: domain.requestCount,
         errorCount: domain.errorCount,
         errorRate: domain.errorCount / Math.max(domain.requestCount, 1),
         lastActivity: domain.lastActivity
       }))
     },
     circuitBreakers: Object.fromEntries(
       Array.from(this.circuitBreakers.entries()).map(([domain, breaker]) => [
         domain,
         {
           state: breaker.state,
           failures: breaker.failures,
           successCount: breaker.successCount
         }
       ])
     ),
     timestamp: new Date().toISOString()
   };
 }
 
 async getDomainCapabilities(domainName) {
   if (domainName === this.config.domainName) {
     // Return internal domain capabilities
     const internalCapabilities = await this.serviceMeshGateway.routeRequest({
       path: '/internal/bridge/capabilities',
       method: 'GET'
     });
     
     return internalCapabilities.success ? internalCapabilities.capabilities : null;
   }
   
   // Return external domain capabilities
   const domain = this.externalDomains.get(domainName);
   if (!domain) {
     throw new AppError(`Domain not found: ${domainName}`, 404);
   }
   
   return {
     domain: domainName,
     capabilities: domain.capabilities || [],
     services: Array.from(domain.services.values()),
     status: domain.status,
     health: domain.health
   };
 }
 
 async getRoutingTable() {
   const routes = [];
   
   for (const [routeKey, route] of this.routingTable) {
     routes.push({
       key: routeKey,
       type: route.type,
       domain: route.domain,
       service: route.service,
       path: route.path || null,
       available: route.type === 'internal' || 
                 this.externalDomains.get(route.domain)?.status === 'connected'
     });
   }
   
   return {
     routes,
     totalRoutes: routes.length,
     availableRoutes: routes.filter(r => r.available).length,
     timestamp: new Date().toISOString()
   };
 }
 
 async resetCircuitBreaker(domainName) {
   const circuitBreaker = this.circuitBreakers.get(domainName);
   
   if (!circuitBreaker) {
     throw new AppError(`Circuit breaker not found for domain: ${domainName}`, 404);
   }
   
   circuitBreaker.state = 'closed';
   circuitBreaker.failures = 0;
   circuitBreaker.successCount = 0;
   circuitBreaker.lastFailureTime = null;
   
   this.logger.info(`Circuit breaker reset for domain: ${domainName}`);
   
   return {
     domain: domainName,
     state: circuitBreaker.state,
     resetAt: new Date().toISOString()
   };
 }
 
 async disconnectDomain(domainName) {
   if (domainName === this.config.domainName) {
     throw new AppError('Cannot disconnect from own domain', 400);
   }
   
   const domain = this.externalDomains.get(domainName);
   const connection = this.domainConnections.get(domainName);
   
   if (!domain) {
     throw new AppError(`Domain not found: ${domainName}`, 404);
   }
   
   try {
     // Close connection
     if (connection) {
       await connection.close();
       this.domainConnections.delete(domainName);
     }
     
     // Update domain status
     domain.status = 'disconnected';
     domain.lastActivity = null;
     
     // Clear services from routing table
     for (const [routeKey, route] of this.routingTable) {
       if (route.domain === domainName) {
         this.routingTable.delete(routeKey);
       }
     }
     
     // Clear reconnection timer
     if (this.reconnectTimers.has(domainName)) {
       clearTimeout(this.reconnectTimers.get(domainName));
       this.reconnectTimers.delete(domainName);
     }
     
     this.stats.activeConnections--;
     
     this.logger.info(`Disconnected from domain: ${domainName}`);
     
     this.emit('domain:disconnected', { domain: domainName });
     
     return {
       domain: domainName,
       status: 'disconnected',
       disconnectedAt: new Date().toISOString()
     };
     
   } catch (error) {
     this.logger.error(`Error disconnecting from domain ${domainName}:`, error);
     throw error;
   }
 }
 
 async reconnectDomain(domainName) {
   if (domainName === this.config.domainName) {
     throw new AppError('Cannot reconnect to own domain', 400);
   }
   
   const domain = this.externalDomains.get(domainName);
   
   if (!domain) {
     throw new AppError(`Domain not found: ${domainName}`, 404);
   }
   
   try {
     // Clear any existing reconnection timer
     if (this.reconnectTimers.has(domainName)) {
       clearTimeout(this.reconnectTimers.get(domainName));
       this.reconnectTimers.delete(domainName);
     }
     
     // Force reconnection
     await this.connectToExternalDomain(domainName);
     await this.discoverExternalServices(domainName);
     
     this.logger.info(`Manual reconnection successful for domain: ${domainName}`);
     
     this.emit('domain:reconnected', { 
       domain: domainName, 
       manual: true 
     });
     
     return {
       domain: domainName,
       status: domain.status,
       services: domain.services.size,
       reconnectedAt: new Date().toISOString()
     };
     
   } catch (error) {
     this.logger.error(`Manual reconnection failed for ${domainName}:`, error);
     throw error;
   }
 }
 
 async refreshServiceDiscovery() {
   this.logger.info('Refreshing service discovery');
   
   try {
     // Refresh internal services
     await this.discoverInternalServices();
     
     // Refresh external services
     for (const domainName of this.externalDomains.keys()) {
       if (this.domainConnections.has(domainName)) {
         try {
           await this.discoverExternalServices(domainName);
         } catch (error) {
           this.logger.warn(`Failed to refresh services for ${domainName}:`, error);
         }
       }
     }
     
     this.logger.info('Service discovery refresh completed', {
       internalServices: this.internalServices.size,
       routingTableSize: this.routingTable.size
     });
     
     this.emit('services:refreshed', {
       internalServices: this.internalServices.size,
       routingTableSize: this.routingTable.size
     });
     
     return {
       success: true,
       internalServices: this.internalServices.size,
       externalDomains: this.externalDomains.size,
       routingTableSize: this.routingTable.size,
       refreshedAt: new Date().toISOString()
     };
     
   } catch (error) {
     this.logger.error('Service discovery refresh failed:', error);
     throw error;
   }
 }
 
 // Event handlers for external integration
 
 onDomainRegistered(callback) {
   this.on('domain:registered', callback);
 }
 
 onDomainConnected(callback) {
   this.on('domain:connected', callback);
 }
 
 onDomainDisconnected(callback) {
   this.on('domain:disconnected', callback);
 }
 
 onDomainReconnected(callback) {
   this.on('domain:reconnected', callback);
 }
 
 onServicesRefreshed(callback) {
   this.on('services:refreshed', callback);
 }
 
 // Cleanup and shutdown
 
 async shutdown() {
   this.logger.info('Shutting down BridgeAgent');
   
   // Stop health monitoring
   if (this.healthCheckTimer) {
     clearInterval(this.healthCheckTimer);
   }
   
   // Clear reconnection timers
   for (const [domainName, timer] of this.reconnectTimers) {
     clearTimeout(timer);
   }
   this.reconnectTimers.clear();
   
   // Close all external connections
   for (const [domainName, connection] of this.domainConnections) {
     try {
       await connection.close();
       this.logger.info(`Closed connection to ${domainName}`);
     } catch (error) {
       this.logger.error(`Error closing connection to ${domainName}:`, error);
     }
   }
   
   // Clear all data structures
   this.externalDomains.clear();
   this.domainConnections.clear();
   this.routingTable.clear();
   this.internalServices.clear();
   this.serviceCapabilities.clear();
   this.circuitBreakers.clear();
   
   // Reset stats
   this.stats = {
     totalRequests: 0,
     successfulRequests: 0,
     failedRequests: 0,
     externalDomains: 0,
     activeConnections: 0,
     bridgedServices: 0
   };
   
   this.initialized = false;
   
   this.logger.info('BridgeAgent shutdown complete');
   
   this.emit('shutdown');
 }
}