// src/mcp/orchestrator-pooled.js (Enhanced)
import { CachedMCPOrchestrator } from './orchestrator-cached.js';
import { MCPConnectionPool } from './connection-pool.js';
import { SalesforceTools } from './tools/salesforce-tools.js';
import { Logger } from '../utils/logger.js';
import { OrgContextError, SalesforceError } from '../utils/errors.js';

export class PooledMCPOrchestrator extends CachedMCPOrchestrator {
  constructor(config = {}) {
    super(config);
    this.logger = new Logger('PooledMCPOrchestrator');
    this.connectionPool = null;
    this.sfConnectors = new Map();
    this.apiLimitManager = null;
    this.salesforceTools = null;
    this.wsServer = null;
  }
  
  async initialize() {
    this.logger.info('Initializing Pooled MCP Orchestrator...');
    
    try {
      // Initialize cached orchestrator (which initializes base)
      await super.initialize();
      
      // Initialize API limit manager
      this.apiLimitManager = new SalesforceConnector(this.cache);
      this.apiLimitManager.onLimitAlert = (orgId, level, data) => {
        this.handleAPILimitAlert(orgId, level, data);
      };
      this.apiLimitManager.startMonitoring();
      
      // Register Salesforce tools with MCP server
      this.salesforceTools = new SalesforceTools(this.mcpServer);
      
      // Initialize connection pool
      this.connectionPool = new MCPConnectionPool({
        ...this.config.config?.mcp,
        anthropicApiKey: this.config.config?.mcp?.anthropicApiKey
      });
      
      await this.connectionPool.initialize();
      
      // Set up event listeners
      this.setupPoolEventListeners();
      
      this.logger.info('Pooled MCP Orchestrator initialized');
      
    } catch (error) {
      this.logger.error('Failed to initialize pooled orchestrator:', error);
      throw error;
    }
  }
  
  setupPoolEventListeners() {
    // Listen for connection pool events
    this.connectionPool.on('connection:created', ({ connectionId }) => {
      this.logger.info(`New MCP connection created: ${connectionId}`);
      this.broadcastPoolEvent('connection:created', { connectionId });
    });
    
    this.connectionPool.on('connection:removed', ({ connectionId }) => {
      this.logger.info(`MCP connection removed: ${connectionId}`);
      this.broadcastPoolEvent('connection:removed', { connectionId });
    });
    
    this.connectionPool.on('org:assigned', ({ orgId, connectionId }) => {
      this.logger.info(`Org ${orgId} assigned to connection ${connectionId}`);
      this.emitOrgEvent(orgId, {
        type: 'connection:assigned',
        connectionId
      });
    });
    
    this.connectionPool.on('org:rebalanced', ({ orgId, fromConnectionId, toConnectionId }) => {
      this.logger.info(`Org ${orgId} rebalanced from ${fromConnectionId} to ${toConnectionId}`);
      this.emitOrgEvent(orgId, {
        type: 'connection:rebalanced',
        from: fromConnectionId,
        to: toConnectionId
      });
    });
  }
  
  async processRequest(expressReq) {
    const startTime = Date.now();
    const requestId = this.generateRequestId();
    
    // Extract org ID
    const orgId = this.extractOrgId(expressReq);
    if (!orgId) {
      throw new OrgContextError('Organization ID is required');
    }
    
    // Enhance request with org context
    expressReq.orgId = orgId;
    expressReq.requestId = requestId;
    
    this.logger.info(`Processing pooled request ${requestId}`, {
      method: expressReq.method,
      path: expressReq.path,
      orgId,
      userId: expressReq.user?.id
    });
    
    try {
      // Check API limits before processing
      if (this.requiresSalesforce(expressReq.path)) {
        const canProceed = this.apiLimitManager.canMakeAPICall(orgId);
        if (!canProceed) {
          throw new SalesforceError('Salesforce API limit exceeded for this organization');
        }
      }
      
      // Create request context
      const context = this.createRequestContext(expressReq, requestId);
      
      // Check cache first (inherited from CachedMCPOrchestrator)
      const cached = await this.checkCache(expressReq, context);
      if (cached) {
        this.logger.info(`Cache hit for pooled request ${requestId}`);
        return cached;
      }
      
      // Ensure Salesforce connection if needed
      if (this.requiresSalesforce(expressReq.path)) {
        await this.ensureSalesforceConnection(orgId, expressReq);
      }
      
      // Translate HTTP request to MCP request
      const mcpRequest = await this.translateToMCP(expressReq, context);
      
      // Process through connection pool instead of direct MCP
      const mcpResponse = await this.connectionPool.processRequest(
        orgId,
        mcpRequest,
        context
      );
      
      // Process any tool calls
      const processedResponse = await this.processToolCalls(mcpResponse, context);
      
      // Translate back to HTTP
      const httpResponse = await this.translateToHTTP(processedResponse, context);
      
      // Cache response (inherited from CachedMCPOrchestrator)
      await this.cacheResponse(expressReq, context, httpResponse);
      
      // Track API usage if Salesforce was involved
      if (this.requiresSalesforce(expressReq.path)) {
        const sfConnector = this.sfConnectors.get(orgId);
        if (sfConnector) {
          await this.apiLimitManager.trackAPICall(orgId, sfConnector);
        }
      }
      
      // Log success
      const duration = Date.now() - startTime;
      this.logger.info(`Pooled request ${requestId} completed`, { duration, orgId });
      
      return httpResponse;
      
    } catch (error) {
      const duration = Date.now() - startTime;
      this.logger.error(`Pooled request ${requestId} failed:`, error, { duration, orgId });
      throw error;
    }
  }
  
  extractOrgId(req) {
    return req.orgId || 
           req.get('X-Org-ID') || 
           req.user?.orgId || 
           req.query.orgId || 
           req.body?.orgId;
  }
  
  requiresSalesforce(path) {
    return path.includes('/salesforce') || 
           path.includes('/generate') || 
           path.includes('/analyze');
  }
  
  async ensureSalesforceConnection(orgId, req) {
    if (this.sfConnectors.has(orgId)) {
      const connector = this.sfConnectors.get(orgId);
      // Check if connection is still valid
      if (connector.isAuthenticated) {
        return connector;
      }
    }
    
    // Get credentials from request or config
    const credentials = await this.getSalesforceCredentials(orgId, req);
    
    // Create new connector
    const sfConnector = new SalesforceConnector(orgId, {
      ...this.config.config?.salesforce,
      ...credentials,
      cache: this.cache,
      store: this.store
    });
    
    // Authenticate
    await sfConnector.authenticate();
    
    // Cache connector
    this.sfConnectors.set(orgId, sfConnector);
    
    // Set on request for middleware/tools to use
    req.sfConnector = sfConnector;
    
    this.logger.info(`Salesforce connection established for org ${orgId}`);
    
    return sfConnector;
  }
  
  async getSalesforceCredentials(orgId, req) {
    // Option 1: From request headers (for session-based auth)
    if (req.get('X-SF-Session-ID') && req.get('X-SF-Instance-URL')) {
      return {
        accessToken: req.get('X-SF-Session-ID'),
        instanceUrl: req.get('X-SF-Instance-URL')
      };
    }
    
    // Option 2: From stored org configuration
    if (this.userCache?.getOrgConfig) {
      const orgConfig = await this.userCache.getOrgConfig(orgId);
      if (orgConfig?.salesforce) {
        return orgConfig.salesforce;
      }
    }
    
    // Option 3: Default credentials from config
    return {
      username: this.config.config?.salesforce?.username,
      password: this.config.config?.salesforce?.password,
      loginUrl: this.config.config?.salesforce?.loginUrl
    };
  }
  
  // Override processToolCalls to use org-specific tools
  async processToolCalls(response, context) {
    if (!response.tool_calls || response.tool_calls.length === 0) {
      return response;
    }
    
    const toolResults = [];
    
    for (const toolCall of response.tool_calls) {
      try {
        // Add org context and Salesforce connector to tool execution
        const enhancedContext = {
          ...context,
          sfConnector: this.sfConnectors.get(context.orgId),
          apiLimitManager: this.apiLimitManager,
          userCache: this.userCache,
          orgCache: this.orgCache
        };
        
        const result = await this.executeTool(toolCall, enhancedContext);
        
        toolResults.push({
          tool_call_id: toolCall.id,
          result
        });
      } catch (error) {
        this.logger.error(`Tool execution failed for ${toolCall.function.name}:`, error);
        toolResults.push({
          tool_call_id: toolCall.id,
          error: error.message
        });
      }
    }
    
    return {
      ...response,
      tool_results: toolResults
    };
  }
  
  handleAPILimitAlert(orgId, level, data) {
    this.logger.warn(`API Limit Alert for org ${orgId}:`, { level, data });
    
    // Emit event for real-time dashboard updates
    this.emitOrgEvent(orgId, {
      type: 'api_limit_alert',
      level,
      data,
      timestamp: new Date().toISOString()
    });
    
    // If critical, consider throttling requests
    if (level === 'critical') {
      this.logger.error(`CRITICAL API limits for org ${orgId} - considering request throttling`);
      // Could implement throttling logic here
    }
  }
  
  // Get comprehensive org statistics
  async getOrgStats(orgId) {
    const stats = {
      orgId,
      connections: [],
      salesforce: null,
      cache: null,
      apiLimits: null
    };
    
    // Get connection pool stats for this org
    const poolStats = this.getPoolStats();
    if (poolStats && poolStats.connections) {
      stats.connections = poolStats.connections.filter(conn => 
        conn.orgs && conn.orgs.includes(orgId)
      );
    }
    
    // Get Salesforce connector stats
    if (this.sfConnectors.has(orgId)) {
      const connector = this.sfConnectors.get(orgId);
      stats.salesforce = {
        authenticated: connector.isAuthenticated,
        lastActivity: connector.lastAuthTime,
        sessionInfo: connector.sessionInfo ? {
          orgId: connector.sessionInfo.orgId,
          userId: connector.sessionInfo.userId,
          instanceUrl: connector.sessionInfo.instanceUrl
        } : null
      };
    }
    
    // Get API limits
    stats.apiLimits = await this.apiLimitManager.getLimits(orgId);
    
    // Get cache stats
    if (this.userCache) {
      stats.cache = await this.userCache.getCacheStats(orgId);
    }
    
    return stats;
  }
  
  // Get pool statistics
  getPoolStats() {
    if (!this.connectionPool) {
      return { error: 'Connection pool not initialized' };
    }
    
    return this.connectionPool.getPoolStats();
  }
  
  // Get Salesforce connector statistics
  getSalesforceStats() {
    const stats = {
      totalConnectors: this.sfConnectors.size,
      connectors: []
    };
    
    for (const [orgId, connector] of this.sfConnectors) {
      stats.connectors.push({
        orgId,
        authenticated: connector.isAuthenticated,
        lastActivity: connector.lastAuthTime,
        sessionValid: connector.sessionInfo !== null
      });
    }
    
    return stats;
  }
  
  // Set WebSocket server for broadcasts
  setWebSocketServer(wsServer) {
    this.wsServer = wsServer;
  }
  
  // Broadcast pool events to WebSocket clients
  broadcastPoolEvent(eventType, data) {
    if (this.wsServer) {
      // Broadcast pool events to all connected clients
      this.emit('pool:event', {
        type: eventType,
        data,
        timestamp: new Date().toISOString()
      });
    }
  }
  
  // Clean up resources for an org
  async cleanupOrg(orgId) {
    this.logger.info(`Cleaning up resources for org ${orgId}`);
    
    // Disconnect Salesforce connector
    if (this.sfConnectors.has(orgId)) {
      const connector = this.sfConnectors.get(orgId);
      try {
        await connector.disconnect();
      } catch (error) {
        this.logger.error(`Error disconnecting SF for org ${orgId}:`, error);
      }
      this.sfConnectors.delete(orgId);
    }
    
    // Remove org from connection pool assignments
    if (this.connectionPool) {
      // The connection pool will handle org cleanup automatically
      if (this.connectionPool.orgAssignments) {
        this.connectionPool.orgAssignments.delete(orgId);
      }
    }
    
    // Clear org cache
    await this.invalidateOrgCache(orgId);
  }
  
  async shutdown() {
    this.logger.info('Shutting down pooled orchestrator...');
    
    // Stop API limit monitoring
    if (this.apiLimitManager) {
      this.apiLimitManager.stopMonitoring();
    }
    
    // Shutdown connection pool
    if (this.connectionPool) {
      await this.connectionPool.shutdown();
    }
    
    // Disconnect all Salesforce connections
    for (const [orgId, connector] of this.sfConnectors) {
      try {
        await connector.disconnect();
      } catch (error) {
        this.logger.error(`Error disconnecting SF for org ${orgId}:`, error);
      }
    }
    
    this.sfConnectors.clear();
    
    // Call parent shutdown (CachedMCPOrchestrator -> MCPOrchestrator)
    await super.shutdown();
  }
}
