// src/mcp/orchestrator.js
import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';
import { MCPError } from '../utils/errors.js';
import { v4 as uuidv4 } from 'uuid';

export class MCPOrchestrator extends EventEmitter {
  constructor(config = {}) {
    super();
    this.config = config;
    this.logger = new Logger('MCPOrchestrator');
    this.mcpServer = null;
    this.cache = config.cache;
    this.store = config.store;
    this.initialized = false;
  }
  
  async initialize() {
    this.logger.info('Initializing MCP Orchestrator...');
    
    try {
      // Initialize MCP server (tools)
      await this.initializeMCPServer();
      
      this.initialized = true;
      this.logger.info('MCP Orchestrator initialized');
      
    } catch (error) {
      this.logger.error('Failed to initialize orchestrator:', error);
      throw error;
    }
  }
  
  async initializeMCPServer() {
    const { ServientMCPServer } = await import('./server.js');
    this.mcpServer = new ServientMCPServer({
      cache: this.cache,
      store: this.store,
      orchestrator: this
    });
    await this.mcpServer.start();
  }
  
  // Process HTTP request and convert to MCP format
  async processRequest(expressReq) {
    const startTime = Date.now();
    const requestId = this.generateRequestId();
    
    this.logger.info(`Processing request ${requestId}`, {
      method: expressReq.method,
      path: expressReq.path,
      orgId: expressReq.orgId
    });
    
    try {
      // Create request context
      const context = this.createRequestContext(expressReq, requestId);
      
      // Translate HTTP request to MCP request
      const mcpRequest = await this.translateToMCP(expressReq, context);
      
      // Process through MCP
      const mcpResponse = await this.processMCPRequest(mcpRequest, context);
      
      // Translate MCP response back to HTTP
      const httpResponse = await this.translateToHTTP(mcpResponse, context);
      
      // Log success
      const duration = Date.now() - startTime;
      this.logger.info(`Request ${requestId} completed`, { duration });
      
      return httpResponse;
      
    } catch (error) {
      this.logger.error(`Request ${requestId} failed:`, error);
      throw error;
    }
  }
  
  createRequestContext(expressReq, requestId) {
    return {
      requestId,
      userId: expressReq.user?.id || 'anonymous',
      orgId: expressReq.orgId,
      sessionId: expressReq.session?.id,
      timestamp: new Date().toISOString(),
      metadata: {
        userAgent: expressReq.get('user-agent'),
        ip: expressReq.ip,
        ...expressReq.metadata
      }
    };
  }
  
  async translateToMCP(expressReq, context) {
    const { method, path, body, query } = expressReq;
    
    // Map HTTP routes to MCP methods
    const routeMapping = {
      'POST /chat': 'chat/sendMessage',
      'POST /analyze': 'salesforce/analyze',
      'POST /generate/apex': 'code/generateApex',
      'POST /generate/flow': 'code/generateFlow',
      'POST /generate/trigger': 'code/generateTrigger',
      'GET /salesforce/objects': 'salesforce/listObjects',
      'GET /salesforce/object/:name': 'salesforce/describeObject',
      'POST /salesforce/query': 'salesforce/query'
    };
    
    // Find matching route
    const routeKey = `${method} ${path.replace(/\/[^\/]+$/, '/:name')}`;
    const mcpMethod = routeMapping[routeKey] || routeMapping[`${method} ${path}`];
    
    if (!mcpMethod) {
      throw new MCPError(`No MCP method mapping for ${method} ${path}`);
    }
    
    return {
      jsonrpc: '2.0',
      id: context.requestId,
      method: mcpMethod,
      params: {
        ...body,
        ...query,
        context
      }
    };
  }
  
  async processMCPRequest(mcpRequest, context) {
    // This is the base implementation - will be overridden in subclasses
    throw new Error('processMCPRequest must be implemented by subclass');
  }
  
  async translateToHTTP(mcpResponse, context) {
    if (mcpResponse.error) {
      const error = mcpResponse.error;
      return {
        success: false,
        error: {
          code: error.code,
          message: error.message,
          details: error.data
        },
        requestId: context.requestId
      };
    }
    
    return {
      success: true,
      data: mcpResponse.result,
      requestId: context.requestId,
      timestamp: new Date().toISOString()
    };
  }
  
  // Tool execution support
  async processToolCalls(response, context) {
    if (!response.tool_calls || response.tool_calls.length === 0) {
      return response;
    }
    
    const toolResults = [];
    
    for (const toolCall of response.tool_calls) {
      try {
        const result = await this.executeTool(toolCall, context);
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
    
    // Send tool results back if needed
    if (toolResults.length > 0) {
      return {
        ...response,
        tool_results: toolResults
      };
    }
    
    return response;
  }
  
  async executeTool(toolCall, context) {
    const { name, arguments: args } = toolCall.function;
    
    this.logger.info(`Executing tool: ${name}`, { args });
    
    // Use MCP server to execute tools
    const result = await this.mcpServer.executeTool(name, args, context);
    
    return result;
  }
  
  // Event subscription for real-time updates
  subscribeToOrgEvents(orgId, callback) {
    const channel = `org:${orgId}:events`;
    this.on(channel, callback);
    
    // Return unsubscribe function
    return () => {
      this.removeListener(channel, callback);
    };
  }
  
  emitOrgEvent(orgId, event) {
    const channel = `org:${orgId}:events`;
    this.emit(channel, event);
  }
  
  // Utility methods
  generateRequestId() {
    return uuidv4();
  }
  
  async shutdown() {
    this.logger.info('Shutting down orchestrator...');
    
    if (this.mcpServer) {
      await this.mcpServer.stop();
    }
    
    this.removeAllListeners();
    this.initialized = false;
  }
}