// src/api/SalesforceApiOrchestrator.js - Intelligent Multi-Org API Coordination
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import jsforce from 'jsforce';

export class SalesforceApiOrchestrator {
  constructor(config = {}) {
    this.logger = new Logger('SalesforceApiOrchestrator');
    this.config = config;
    
    // Connection management
    this.orgConnections = new Map(); // orgId -> jsforce connection
    this.connectionPool = new Map();  // Pool of reusable connections
    this.connectionHealth = new Map(); // Track connection health
    
    // API rate limiting and coordination
    this.apiLimitTrackers = new Map(); // orgId -> limit tracker
    this.globalThrottleState = {
      enabled: false,
      level: 'normal', // 'normal', 'cautious', 'aggressive'
      reason: null
    };
    
    // Request queuing and coordination
    this.requestQueues = new Map(); // orgId -> queue
    this.activeRequests = new Map(); // Track in-flight requests
    this.requestHistory = new Map(); // For analytics and optimization
    
    // Batch coordination
    this.batchCoordinator = new BatchCoordinator(this);
    this.circuitBreakers = new Map(); // orgId -> circuit breaker
    
    // Performance optimization
    this.queryCache = new Map();
    this.compositeRequestBuilder = new CompositeRequestBuilder();
    
    // Settings
    this.maxConcurrentRequests = config.maxConcurrentRequests || 10;
    this.defaultTimeout = config.timeout || 30000;
    this.retryAttempts = config.retryAttempts || 3;
    this.circuitBreakerThreshold = config.circuitBreakerThreshold || 5;
  }

  /**
   * Initialize API orchestrator
   */
  async initialize() {
    try {
      this.logger.info('Initializing Salesforce API Orchestrator');

      // Initialize batch coordinator
      await this.batchCoordinator.initialize();

      // Setup monitoring intervals
      this.setupMonitoring();

      // Initialize circuit breakers
      this.initializeCircuitBreakers();

      this.logger.info('Salesforce API Orchestrator initialized successfully');

      return {
        success: true,
        maxConcurrentRequests: this.maxConcurrentRequests,
        supportedOperations: this.getSupportedOperations()
      };

    } catch (error) {
      this.logger.error('Failed to initialize API orchestrator:', error);
      throw new AppError(
        `Failed to initialize API orchestrator: ${error.message}`,
        500,
        'API_ORCHESTRATOR_INIT_FAILED'
      );
    }
  }

  /**
   * Establish connection to Salesforce org
   */
  async connectToOrg(orgConfig) {
    try {
      this.logger.info('Connecting to Salesforce org', { orgId: orgConfig.orgId });

      // Check if connection already exists and is healthy
      const existingConnection = this.orgConnections.get(orgConfig.orgId);
      if (existingConnection && await this.isConnectionHealthy(existingConnection)) {
        this.logger.debug('Using existing healthy connection', { orgId: orgConfig.orgId });
        return existingConnection;
      }

      // Create new jsforce connection
      const connection = new jsforce.Connection({
        loginUrl: orgConfig.loginUrl || 'https://login.salesforce.com',
        version: orgConfig.apiVersion || '60.0',
        maxRequest: orgConfig.maxRequest || 200,
        timeout: this.defaultTimeout
      });

      // Authenticate
      await this.authenticateConnection(connection, orgConfig);

      // Initialize API limit tracking for this org
      await this.initializeOrgApiTracking(orgConfig.orgId, connection);

      // Store connection
      this.orgConnections.set(orgConfig.orgId, connection);
      this.connectionHealth.set(orgConfig.orgId, {
        isHealthy: true,
        lastCheck: new Date().toISOString(),
        consecutiveFailures: 0
      });

      // Initialize request queue for this org
      this.requestQueues.set(orgConfig.orgId, []);

      this.logger.info('Successfully connected to Salesforce org', { 
        orgId: orgConfig.orgId,
        instanceUrl: connection.instanceUrl 
      });

      return connection;

    } catch (error) {
      this.logger.error(`Failed to connect to org ${orgConfig.orgId}:`, error);
      throw new AppError(
        `Failed to connect to Salesforce org: ${error.message}`,
        500,
        'SALESFORCE_CONNECTION_FAILED'
      );
    }
  }

  /**
   * Orchestrated metadata retrieval across multiple orgs
   */
  async retrieveMetadataAcrossOrgs(retrievalConfig) {
    try {
      this.logger.info('Orchestrating metadata retrieval across orgs', {
        orgCount: retrievalConfig.orgIds?.length,
        metadataTypes: retrievalConfig.metadataTypes?.length
      });

      // Validate and prepare the retrieval plan
      const retrievalPlan = await this.createRetrievalPlan(retrievalConfig);

      // Execute coordinated retrieval
      const results = await this.executeCoordinatedRetrieval(retrievalPlan);

      // Process and consolidate results
      const consolidatedResults = await this.consolidateRetrievalResults(results);

      this.logger.info('Metadata retrieval completed', {
        orgsProcessed: results.length,
        totalComponents: consolidatedResults.totalComponents,
        apiCallsUsed: consolidatedResults.apiCallsUsed
      });

      return {
        success: true,
        results: consolidatedResults,
        performance: {
          totalDuration: consolidatedResults.totalDuration,
          apiEfficiency: consolidatedResults.apiEfficiency,
          orgResults: results
        }
      };

    } catch (error) {
      this.logger.error('Failed to retrieve metadata across orgs:', error);
      throw new AppError(
        `Failed to retrieve metadata: ${error.message}`,
        500,
        'COORDINATED_RETRIEVAL_FAILED'
      );
    }
  }

  /**
   * Create intelligent retrieval plan
   */
  async createRetrievalPlan(config) {
    const plan = {
      id: this.generatePlanId(),
      orgPlans: [],
      coordination: {
        maxConcurrentOrgs: this.calculateOptimalConcurrency(config.orgIds.length),
        batchingStrategy: this.determineBatchingStrategy(config),
        priorityOrder: []
      },
      apiAllocation: new Map(),
      estimatedDuration: 0
    };

    // Create plan for each org
    for (const orgId of config.orgIds) {
      const orgPlan = await this.createOrgRetrievalPlan(orgId, config);
      plan.orgPlans.push(orgPlan);
      plan.estimatedDuration += orgPlan.estimatedDuration;
    }

    // Optimize execution order
    plan.coordination.priorityOrder = this.optimizeExecutionOrder(plan.orgPlans);

    // Allocate API budget across orgs
    plan.apiAllocation = this.allocateApiBudget(plan.orgPlans);

    return plan;
  }

  /**
   * Create retrieval plan for individual org
   */
  async createOrgRetrievalPlan(orgId, config) {
    const apiTracker = this.apiLimitTrackers.get(orgId);
    const orgConnection = this.orgConnections.get(orgId);
    
    if (!apiTracker || !orgConnection) {
      throw new Error(`Org ${orgId} not properly initialized`);
    }

    const plan = {
      orgId,
      metadataTypes: config.metadataTypes || ['CustomObject', 'CustomField'],
      operations: [],
      estimatedApiCalls: 0,
      estimatedDuration: 0,
      priority: this.calculateOrgPriority(orgId),
      constraints: {
        maxApiCalls: apiTracker.remainingCalls,
        timeWindow: config.timeWindow || 3600000, // 1 hour
        batchSize: this.calculateOptimalBatchSize(orgId)
      }
    };

    // Plan operations for each metadata type
    for (const metadataType of plan.metadataTypes) {
      const operation = await this.planMetadataTypeRetrieval(orgId, metadataType, config);
      plan.operations.push(operation);
      plan.estimatedApiCalls += operation.estimatedApiCalls;
      plan.estimatedDuration += operation.estimatedDuration;
    }

    // Check if plan is feasible
    if (plan.estimatedApiCalls > plan.constraints.maxApiCalls) {
      plan = await this.optimizePlanForApiConstraints(plan);
    }

    return plan;
  }

  /**
   * Execute coordinated retrieval across orgs
   */
  async executeCoordinatedRetrieval(retrievalPlan) {
    const results = [];
    const semaphore = new Semaphore(retrievalPlan.coordination.maxConcurrentOrgs);

    // Execute org retrievals with coordination
    const orgPromises = retrievalPlan.coordination.priorityOrder.map(async (orgPlan) => {
      await semaphore.acquire();
      
      try {
        const orgResult = await this.executeOrgRetrieval(orgPlan, retrievalPlan);
        results.push(orgResult);
        return orgResult;
      } finally {
        semaphore.release();
      }
    });

    await Promise.allSettled(orgPromises);
    return results;
  }

  /**
   * Execute retrieval for single org
   */
  async executeOrgRetrieval(orgPlan, globalPlan) {
    const startTime = Date.now();
    const orgResult = {
      orgId: orgPlan.orgId,
      success: false,
      operations: [],
      metadata: new Map(),
      apiCallsUsed: 0,
      duration: 0,
      errors: []
    };

    try {
      this.logger.debug(`Starting retrieval for org: ${orgPlan.orgId}`);

      // Check circuit breaker
      if (this.isCircuitBreakerOpen(orgPlan.orgId)) {
        throw new Error(`Circuit breaker open for org ${orgPlan.orgId}`);
      }

      // Execute each operation
      for (const operation of orgPlan.operations) {
        try {
          const operationResult = await this.executeRetrievalOperation(orgPlan.orgId, operation);
          
          orgResult.operations.push(operationResult);
          orgResult.apiCallsUsed += operationResult.apiCallsUsed;
          
          // Store metadata
          if (operationResult.metadata) {
            orgResult.metadata.set(operation.metadataType, operationResult.metadata);
          }

          // Update API tracking
          await this.updateApiUsage(orgPlan.orgId, operationResult.apiCallsUsed);

        } catch (error) {
          this.logger.error(`Operation failed for ${orgPlan.orgId}:`, error);
          orgResult.errors.push({
            operation: operation.type,
            metadataType: operation.metadataType,
            error: error.message
          });

          // Update circuit breaker
          this.recordOperationFailure(orgPlan.orgId);
        }
      }

      orgResult.success = orgResult.errors.length === 0;
      orgResult.duration = Date.now() - startTime;

      this.logger.debug(`Completed retrieval for org ${orgPlan.orgId}`, {
        success: orgResult.success,
        apiCallsUsed: orgResult.apiCallsUsed,
        duration: orgResult.duration
      });

    } catch (error) {
      this.logger.error(`Failed retrieval for org ${orgPlan.orgId}:`, error);
      orgResult.errors.push({ error: error.message });
      orgResult.duration = Date.now() - startTime;
    }

    return orgResult;
  }

  /**
   * Execute individual retrieval operation
   */
  async executeRetrievalOperation(orgId, operation) {
    const connection = this.orgConnections.get(orgId);
    const startTime = Date.now();

    switch (operation.type) {
      case 'describe':
        return await this.executeDescribeOperation(connection, operation);
      
      case 'listMetadata':
        return await this.executeListMetadataOperation(connection, operation);
      
      case 'readMetadata':
        return await this.executeReadMetadataOperation(connection, operation);
      
      case 'query':
        return await this.executeQueryOperation(connection, operation);
      
      case 'composite':
        return await this.executeCompositeOperation(connection, operation);
      
      default:
        throw new Error(`Unknown operation type: ${operation.type}`);
    }
  }

  /**
   * Execute describe operation (get object metadata)
   */
  async executeDescribeOperation(connection, operation) {
    try {
      this.logger.debug(`Executing describe operation for: ${operation.metadataType}`);

      let metadata;
      let apiCallsUsed = 1;

      if (operation.metadataType === 'CustomObject') {
        // Use describe() for object metadata
        const describeResult = await connection.describe(operation.objectName);
        metadata = [describeResult];
      } else {
        // Use describeGlobal() for other types
        const globalDescribe = await connection.describeGlobal();
        metadata = globalDescribe.sobjects.filter(obj => 
          operation.filter ? operation.filter(obj) : true
        );
      }

      return {
        type: 'describe',
        metadataType: operation.metadataType,
        success: true,
        metadata,
        apiCallsUsed,
        duration: Date.now() - operation.startTime
      };

    } catch (error) {
      throw new AppError(`Describe operation failed: ${error.message}`, 500);
    }
  }

  /**
   * Execute listMetadata operation
   */
  async executeListMetadataOperation(connection, operation) {
    try {
      this.logger.debug(`Executing listMetadata for: ${operation.metadataType}`);

      const listRequest = {
        type: operation.metadataType,
        folder: operation.folder
      };

      const metadata = await connection.metadata.list(listRequest, operation.apiVersion || '60.0');
      
      return {
        type: 'listMetadata',
        metadataType: operation.metadataType,
        success: true,
        metadata: Array.isArray(metadata) ? metadata : [metadata],
        apiCallsUsed: 1,
        duration: Date.now() - operation.startTime
      };

    } catch (error) {
      throw new AppError(`ListMetadata operation failed: ${error.message}`, 500);
    }
  }

  /**
   * Execute readMetadata operation
   */
  async executeReadMetadataOperation(connection, operation) {
    try {
      this.logger.debug(`Executing readMetadata for: ${operation.componentNames?.length} components`);

      const readRequest = {
        type: operation.metadataType,
        fullNames: operation.componentNames
      };

      const metadata = await connection.metadata.read(readRequest.type, readRequest.fullNames);
      
      // Calculate API calls used (usually 1 per component or batch)
      const apiCallsUsed = Math.ceil(operation.componentNames.length / 10); // Batched reads

      return {
        type: 'readMetadata',
        metadataType: operation.metadataType,
        success: true,
        metadata: Array.isArray(metadata) ? metadata : [metadata],
        apiCallsUsed,
        duration: Date.now() - operation.startTime
      };

    } catch (error) {
      throw new AppError(`ReadMetadata operation failed: ${error.message}`, 500);
    }
  }

  /**
   * Execute SOQL query operation
   */
  async executeQueryOperation(connection, operation) {
    try {
      this.logger.debug(`Executing query: ${operation.query}`);

      // Check query cache first
      const cacheKey = this.generateQueryCacheKey(connection.instanceUrl, operation.query);
      const cachedResult = this.queryCache.get(cacheKey);
      
      if (cachedResult && !this.isCacheExpired(cachedResult)) {
        this.logger.debug('Using cached query result');
        return {
          ...cachedResult.result,
          fromCache: true
        };
      }

      // Execute query
      const queryResult = await connection.query(operation.query);
      
      const result = {
        type: 'query',
        query: operation.query,
        success: true,
        metadata: queryResult.records,
        totalSize: queryResult.totalSize,
        done: queryResult.done,
        apiCallsUsed: 1,
        duration: Date.now() - operation.startTime
      };

      // Cache result if cacheable
      if (operation.cacheable !== false) {
        this.queryCache.set(cacheKey, {
          result,
          timestamp: Date.now(),
          ttl: operation.cacheTtl || 300000 // 5 minutes default
        });
      }

      return result;

    } catch (error) {
      throw new AppError(`Query operation failed: ${error.message}`, 500);
    }
  }

  /**
   * Execute composite operation (batch multiple requests)
   */
  async executeCompositeOperation(connection, operation) {
    try {
      this.logger.debug(`Executing composite operation with ${operation.subRequests?.length} sub-requests`);

      // Build composite request
      const compositeRequest = {
        allOrNone: operation.allOrNone || false,
        compositeRequest: operation.subRequests.map((subReq, index) => ({
          method: subReq.method || 'GET',
          url: subReq.url,
          referenceId: subReq.referenceId || `req${index}`,
          body: subReq.body
        }))
      };

      // Execute composite request
      const response = await connection.requestPost('/services/data/v60.0/composite', compositeRequest);
      
      return {
        type: 'composite',
        success: true,
        metadata: response.compositeResponse,
        apiCallsUsed: 1, // Composite counts as 1 API call regardless of sub-requests
        subRequestCount: operation.subRequests.length,
        duration: Date.now() - operation.startTime
      };

    } catch (error) {
      throw new AppError(`Composite operation failed: ${error.message}`, 500);
    }
  }

  /**
   * Initialize API limit tracking for org
   */
  async initializeOrgApiTracking(orgId, connection) {
    try {
      // Get current API limits from Salesforce
      const limitsResponse = await connection.request('/services/data/v60.0/limits');
      
      const tracker = {
        orgId,
        dailyApiRequests: {
          max: limitsResponse.DailyApiRequests?.Max || 15000,
          used: limitsResponse.DailyApiRequests?.Remaining || 0,
          remaining: limitsResponse.DailyApiRequests?.Remaining || 15000
        },
        hourlyApiRequests: {
          max: Math.floor((limitsResponse.DailyApiRequests?.Max || 15000) / 24),
          used: 0,
          remaining: Math.floor((limitsResponse.DailyApiRequests?.Max || 15000) / 24)
        },
        lastUpdated: new Date().toISOString(),
        usageHistory: [],
        efficiency: {
          score: 1.0,
          trend: 'stable'
        }
      };

      this.apiLimitTrackers.set(orgId, tracker);
      
      this.logger.debug(`API tracking initialized for org ${orgId}`, {
        dailyLimit: tracker.dailyApiRequests.max,
        remaining: tracker.dailyApiRequests.remaining
      });

    } catch (error) {
      this.logger.error(`Failed to initialize API tracking for org ${orgId}:`, error);
      
      // Fallback to default limits
      this.apiLimitTrackers.set(orgId, {
        orgId,
        dailyApiRequests: { max: 15000, used: 0, remaining: 15000 },
        hourlyApiRequests: { max: 625, used: 0, remaining: 625 },
        lastUpdated: new Date().toISOString(),
        usageHistory: [],
        efficiency: { score: 1.0, trend: 'stable' }
      });
    }
  }

  /**
   * Update API usage tracking
   */
  async updateApiUsage(orgId, callsUsed) {
    const tracker = this.apiLimitTrackers.get(orgId);
    if (!tracker) return;

    // Update counters
    tracker.dailyApiRequests.used += callsUsed;
    tracker.dailyApiRequests.remaining -= callsUsed;
    tracker.hourlyApiRequests.used += callsUsed;
    tracker.hourlyApiRequests.remaining -= callsUsed;
    tracker.lastUpdated = new Date().toISOString();

    // Add to usage history
    tracker.usageHistory.push({
      timestamp: new Date().toISOString(),
      callsUsed,
      operation: 'metadata_retrieval'
    });

    // Keep only last 100 entries
    if (tracker.usageHistory.length > 100) {
      tracker.usageHistory = tracker.usageHistory.slice(-100);
    }

    // Check if approaching limits
    const dailyUsagePercent = tracker.dailyApiRequests.used / tracker.dailyApiRequests.max;
    const hourlyUsagePercent = tracker.hourlyApiRequests.used / tracker.hourlyApiRequests.max;

    if (dailyUsagePercent > 0.8 || hourlyUsagePercent > 0.9) {
      this.logger.warn(`API usage approaching limits for org ${orgId}`, {
        dailyUsagePercent: Math.round(dailyUsagePercent * 100),
        hourlyUsagePercent: Math.round(hourlyUsagePercent * 100)
      });

      // Trigger throttling if necessary
      await this.adjustThrottlingForOrg(orgId, {
        dailyUsagePercent,
        hourlyUsagePercent
      });
    }
  }

  /**
   * Utility methods
   */
  generatePlanId() {
    return `PLAN-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
  }

  calculateOptimalConcurrency(orgCount) {
    // Base concurrency on org count and system capacity
    return Math.min(this.maxConcurrentRequests, Math.max(1, Math.floor(orgCount / 2)));
  }

  calculateOrgPriority(orgId) {
    // Priority based on org type, customer tier, etc.
    // Higher number = higher priority
    return 5; // Default priority
  }

  getSupportedOperations() {
    return [
      'describe', 'listMetadata', 'readMetadata', 
      'query', 'composite', 'bulk'
    ];
  }

  // Placeholder methods for complex operations
  async authenticateConnection(connection, orgConfig) {
    // Handle different auth types (OAuth, JWT, username/password)
    if (orgConfig.accessToken) {
      connection.accessToken = orgConfig.accessToken;
      connection.instanceUrl = orgConfig.instanceUrl;
    } else if (orgConfig.username && orgConfig.password) {
      await connection.login(orgConfig.username, orgConfig.password + (orgConfig.securityToken || ''));
    } else {
      throw new Error('No valid authentication method provided');
    }
  }

  async isConnectionHealthy(connection) {
    try {
      await connection.identity();
      return true;
    } catch (error) {
      return false;
    }
  }

  determineBatchingStrategy(config) { return 'adaptive'; }
  optimizeExecutionOrder(orgPlans) { return orgPlans; }
  allocateApiBudget(orgPlans) { return new Map(); }
  calculateOptimalBatchSize(orgId) { return 200; }
  async planMetadataTypeRetrieval(orgId, metadataType, config) { return { estimatedApiCalls: 1, estimatedDuration: 1000 }; }
  async optimizePlanForApiConstraints(plan) { return plan; }
  isCircuitBreakerOpen(orgId) { return false; }
  recordOperationFailure(orgId) { /* update circuit breaker */ }
  setupMonitoring() { /* setup monitoring intervals */ }
  initializeCircuitBreakers() { /* initialize circuit breakers */ }
  consolidateRetrievalResults(results) { return { totalComponents: 0, apiCallsUsed: 0 }; }
  generateQueryCacheKey(instanceUrl, query) { return `${instanceUrl}_${Buffer.from(query).toString('base64').slice(0, 32)}`; }
  isCacheExpired(cachedResult) { return Date.now() - cachedResult.timestamp > cachedResult.ttl; }
  async adjustThrottlingForOrg(orgId, usage) { /* adjust throttling */ }
}

/**
 * Semaphore for concurrency control
 */
class Semaphore {
  constructor(permits) {
    this.permits = permits;
    this.waitQueue = [];
  }

  async acquire() {
    if (this.permits > 0) {
      this.permits--;
      return;
    }

    return new Promise(resolve => {
      this.waitQueue.push(resolve);
    });
  }

  release() {
    this.permits++;
    if (this.waitQueue.length > 0) {
      const resolve = this.waitQueue.shift();
      this.permits--;
      resolve();
    }
  }
}

/**
 * Batch coordinator for optimizing API calls
 */
class BatchCoordinator {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('BatchCoordinator');
  }

  async initialize() {
    this.logger.debug('BatchCoordinator initialized');
  }
}

/**
 * Composite request builder
 */
class CompositeRequestBuilder {
  constructor() {
    this.requests = [];
  }

  addRequest(method, url, body, referenceId) {
    this.requests.push({ method, url, body, referenceId });
    return this;
  }

  build() {
    return {
      allOrNone: false,
      compositeRequest: this.requests
    };
  }

  clear() {
    this.requests = [];
    return this;
  }
}