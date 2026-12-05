// src/mcp/connection-pool.js
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import crypto from 'crypto';
import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';

export class MCPConnectionPool extends EventEmitter {
  constructor(config = {}) {
    super();
    
    this.orchestrator = config.orchestrator;
    this.config = {
      minPoolSize: config.minPoolSize || 3,
      maxPoolSize: config.maxPoolSize || 10,
      maxOrgsPerConnection: config.maxOrgsPerConnection || 20,
      connectionTimeout: config.connectionTimeout || 30000,
      healthCheckInterval: config.healthCheckInterval || 60000,
      rebalanceInterval: config.rebalanceInterval || 300000,
      queueTimeout: config.queueTimeout || 120000,
      maxRetries: config.maxRetries || 3,
      retryDelay: config.retryDelay || 1000,
      ...config
    };
    
    this.logger = new Logger('MCPConnectionPool');
    this.connections = new Map();
    this.orgAssignments = new Map();
    this.connectionStats = new Map();
    this.requestQueues = new Map();
    this.processingFlags = new Map();
    
    this.healthCheckTimer = null;
    this.rebalanceTimer = null;
    this.initialized = false;
  }
  
  /**
   * Initialize the connection pool
   */
  async initialize() {
    this.logger.info('Initializing MCP Connection Pool...');
    
    try {
      // Create initial connections
      const promises = [];
      for (let i = 0; i < this.config.minPoolSize; i++) {
        promises.push(this.createConnection());
      }
      
      await Promise.all(promises);
      
      // Start health monitoring
      this.startHealthChecks();
      
      // Start rebalancing
      this.startRebalancing();
      
      this.initialized = true;
      this.logger.info(`Pool initialized with ${this.connections.size} connections`);
      
      this.emit('pool:initialized', {
        size: this.connections.size,
        config: this.config
      });
      
    } catch (error) {
      this.logger.error('Failed to initialize pool:', error);
      throw error;
    }
  }
  
  /**
   * Create a new MCP connection (mock implementation for now)
   */
  async createConnection() {
    const connectionId = this.generateConnectionId();
    this.logger.info(`Creating new connection: ${connectionId}`);
    
    try {
      // Create real MCP client that routes LLM requests to actual service
      const client = {
        id: connectionId,
        connected: true,
        request: async (params) => {
          // Handle LLM requests specially
          if (params.method === 'llm/invoke') {
            // Route to actual LLM service through orchestrator
            if (this.orchestrator?.llmService) {
              const { provider, model, systemPrompt, userPrompt, temperature, maxTokens, timeout } = params.params;
              
              // Call direct LLM API
              const result = await this.orchestrator.llmService.invokeLLMDirect(
                provider,
                systemPrompt || '',
                userPrompt,
                model,
                { temperature, maxTokens, timeout }
              );
              
              return { result };
            } else {
              throw new Error('LLM Service not available');
            }
          }
          
          // For other methods, return mock for now
          return {
            result: `Mock response for ${params.method}`,
            timestamp: new Date().toISOString()
          };
        },
        close: async () => {
          // Mock close
        }
      };
      
      // Create connection object
      const connection = {
        id: connectionId,
        client,
        status: 'ready',
        activeOrgs: new Set(),
        created: Date.now(),
        lastActivity: Date.now(),
        requestCount: 0,
        errorCount: 0,
        consecutiveErrors: 0
      };
      
      // Initialize tracking structures
      this.connections.set(connectionId, connection);
      this.connectionStats.set(connectionId, {
        totalRequests: 0,
        totalErrors: 0,
        avgResponseTime: 0,
        activeRequests: 0,
        requestTimes: [],
        errorRate: 0
      });
      this.requestQueues.set(connectionId, []);
      this.processingFlags.set(connectionId, false);
      
      this.logger.info(`Connection created successfully: ${connectionId}`);
      this.emit('connection:created', { connectionId, timestamp: Date.now() });
      
      return connection;
      
    } catch (error) {
      this.logger.error(`Failed to create connection ${connectionId}:`, error);
      this.emit('connection:error', { connectionId, error: error.message });
      throw error;
    }
  }
  
  /**
   * Get or assign a connection for an organization
   */
  async getConnectionForOrg(orgId) {
    // Check existing assignment
    if (this.orgAssignments.has(orgId)) {
      const connectionId = this.orgAssignments.get(orgId);
      const connection = this.connections.get(connectionId);
      
      if (connection && connection.status === 'ready') {
        connection.lastActivity = Date.now();
        return connection;
      }
      
      // Connection is not ready, remove assignment
      this.logger.warn(`Connection ${connectionId} not ready for org ${orgId}, reassigning...`);
      this.orgAssignments.delete(orgId);
      if (connection) {
        connection.activeOrgs.delete(orgId);
      }
    }
    
    // Find best available connection
    let connection = await this.findBestConnection();
    
    if (!connection) {
      // Create new connection if under max
      if (this.connections.size < this.config.maxPoolSize) {
        this.logger.info(`Creating new connection for org ${orgId}`);
        connection = await this.createConnection();
      } else {
        // Wait for available connection
        this.logger.warn(`Pool at maximum size, waiting for available connection...`);
        connection = await this.waitForAvailableConnection();
      }
    }
    
    if (!connection) {
      throw new Error('No available connections and unable to create new one');
    }
    
    // Assign org to connection
    return this.assignOrgToConnection(orgId, connection);
  }
  
  /**
   * Find the best available connection based on load
   */
  async findBestConnection() {
    let bestConnection = null;
    let lowestScore = Infinity;
    
    for (const [connId, connection] of this.connections) {
      // Skip unhealthy connections
      if (connection.status !== 'ready') continue;
      
      // Skip full connections
      if (connection.activeOrgs.size >= this.config.maxOrgsPerConnection) continue;
      
      // Calculate load score
      const stats = this.connectionStats.get(connId);
      const loadScore = this.calculateLoadScore(connection, stats);
      
      if (loadScore < lowestScore) {
        lowestScore = loadScore;
        bestConnection = connection;
      }
    }
    
    return bestConnection;
  }
  
  /**
   * Calculate load score for a connection
   */
  calculateLoadScore(connection, stats) {
    // Weighted scoring: lower is better
    const orgCount = connection.activeOrgs.size;
    const activeRequests = stats.activeRequests;
    const errorRate = stats.errorRate || 0;
    const avgResponseTime = stats.avgResponseTime || 0;
    
    return (
      orgCount * 100 +                    // Each org adds 100 to score
      activeRequests * 50 +               // Each active request adds 50
      errorRate * 500 +                   // Error rate heavily penalized
      avgResponseTime / 100               // Response time in 100ms units
    );
  }
  
  /**
   * Wait for an available connection
   */
  async waitForAvailableConnection(timeout = 30000) {
    const startTime = Date.now();
    
    while (Date.now() - startTime < timeout) {
      const connection = await this.findBestConnection();
      if (connection) return connection;
      
      // Wait before checking again
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    
    return null;
  }
  
  /**
   * Assign an organization to a connection
   */
  assignOrgToConnection(orgId, connection) {
    connection.activeOrgs.add(orgId);
    this.orgAssignments.set(orgId, connection.id);
    
    this.logger.info(`Assigned org ${orgId} to connection ${connection.id} (${connection.activeOrgs.size} orgs)`);
    
    this.emit('org:assigned', {
      orgId,
      connectionId: connection.id,
      totalOrgs: connection.activeOrgs.size
    });
    
    return connection;
  }
  
  /**
   * Process a request for an organization
   */
  async processRequest(orgId, request, context = {}) {
    const startTime = Date.now();
    
    try {
      // Get connection for org
      const connection = await this.getConnectionForOrg(orgId);
      
      // Create queue item
      const queueItem = {
        id: crypto.randomUUID(),
        orgId,
        request,
        context,
        timestamp: startTime,
        connectionId: connection.id,
        retries: 0
      };
      
      // Return promise that resolves when request is processed
      return new Promise((resolve, reject) => {
        queueItem.resolve = resolve;
        queueItem.reject = reject;
        
        // Set timeout
        queueItem.timeoutId = setTimeout(() => {
          reject(new Error('Request timeout'));
          this.removeFromQueue(connection.id, queueItem.id);
        }, this.config.queueTimeout);
        
        // Add to queue
        const queue = this.requestQueues.get(connection.id);
        queue.push(queueItem);
        
        // Process queue
        this.processConnectionQueue(connection.id);
      });
      
    } catch (error) {
      this.logger.error(`Failed to process request for org ${orgId}:`, error);
      throw error;
    }
  }
  
  /**
   * Process the request queue for a connection
   */
  async processConnectionQueue(connectionId) {
    // Check if already processing
    if (this.processingFlags.get(connectionId)) {
      return;
    }
    
    const connection = this.connections.get(connectionId);
    const queue = this.requestQueues.get(connectionId);
    const stats = this.connectionStats.get(connectionId);
    
    // Check if queue is empty or connection not ready
    if (!queue || queue.length === 0 || !connection || connection.status !== 'ready') {
      return;
    }
    
    // Set processing flag
    this.processingFlags.set(connectionId, true);
    
    try {
      while (queue.length > 0) {
        const item = queue[0]; // Peek at first item
        
        try {
          // Update stats
          stats.activeRequests++;
          
          // Process the request
          const response = await this.sendRequest(connection, item);
          
          // Clear timeout
          if (item.timeoutId) {
            clearTimeout(item.timeoutId);
          }
          
          // Update stats
          const duration = Date.now() - item.timestamp;
          this.updateConnectionStats(connectionId, true, duration);
          
          // Resolve the promise
          item.resolve(response);
          
          // Remove from queue
          queue.shift();
          
          // Reset consecutive errors on success
          connection.consecutiveErrors = 0;
          
        } catch (error) {
          this.logger.error(`Error processing request:`, error);
          
          // Update error stats
          this.updateConnectionStats(connectionId, false);
          connection.consecutiveErrors++;
          
          // Check if we should retry
          if (item.retries < this.config.maxRetries) {
            item.retries++;
            this.logger.info(`Retrying request (attempt ${item.retries}/${this.config.maxRetries})`);
            
            // Move to end of queue for retry
            queue.shift();
            queue.push(item);
            
            // Wait before retry
            await this.delay(this.config.retryDelay * item.retries);
            
          } else {
            // Max retries reached
            this.logger.error(`Max retries reached for request ${item.id}`);
            
            // Clear timeout
            if (item.timeoutId) {
              clearTimeout(item.timeoutId);
            }
            
            // Reject the promise
            item.reject(error);
            
            // Remove from queue
            queue.shift();
          }
          
          // Check connection health
          if (connection.consecutiveErrors >= 3) {
            this.logger.error(`Connection ${connectionId} marked unhealthy after ${connection.consecutiveErrors} errors`);
            connection.status = 'unhealthy';
            break;
          }
          
        } finally {
          stats.activeRequests--;
        }
      }
      
    } finally {
      // Clear processing flag
      this.processingFlags.set(connectionId, false);
      
      // Process next items if any remain
      if (queue.length > 0) {
        setImmediate(() => this.processConnectionQueue(connectionId));
      }
    }
  }
  
  /**
   * Send a request through the MCP connection
   */
  async sendRequest(connection, item) {
    const { orgId, request, context } = item;
    
    try {
      // Add org context to the message
      const enhancedRequest = {
        method: request.method || 'chat/sendMessage',
        params: {
          messages: [{
            role: 'user',
            content: `[ORG_CONTEXT: ${orgId}]\n[SESSION: ${context.sessionId || 'none'}]\n\n${request.content || JSON.stringify(request)}`
          }],
          metadata: {
            orgId,
            sessionId: context.sessionId,
            userId: context.userId,
            requestId: item.id,
            ...request.metadata
          }
        }
      };
      
      // Send request
      const response = await connection.client.request(enhancedRequest);
      
      // Update connection activity
      connection.lastActivity = Date.now();
      connection.requestCount++;
      
      return response;
      
    } catch (error) {
      this.logger.error(`Request failed for org ${orgId}:`, error);
      throw error;
    }
  }
  
  /**
   * Update connection statistics
   */
  updateConnectionStats(connectionId, success, duration = 0) {
    const stats = this.connectionStats.get(connectionId);
    if (!stats) return;
    
    stats.totalRequests++;
    
    if (success) {
      // Update response time
      stats.requestTimes.push(duration);
      if (stats.requestTimes.length > 100) {
        stats.requestTimes.shift(); // Keep last 100
      }
      stats.avgResponseTime = stats.requestTimes.reduce((a, b) => a + b, 0) / stats.requestTimes.length;
    } else {
      stats.totalErrors++;
    }
    
    // Calculate error rate
    stats.errorRate = stats.totalErrors / stats.totalRequests;
  }
  
  /**
   * Start health check monitoring
   */
  startHealthChecks() {
    this.healthCheckTimer = setInterval(async () => {
      for (const [connId, connection] of this.connections) {
        try {
          const idleTime = Date.now() - connection.lastActivity;
          
          // Remove very idle connections (keep minimum)
          if (
            idleTime > 3600000 && // 1 hour
            connection.activeOrgs.size === 0 &&
            this.connections.size > this.config.minPoolSize
          ) {
            this.logger.info(`Removing idle connection: ${connId}`);
            await this.removeConnection(connId);
          }
          
        } catch (error) {
          this.logger.error(`Health check error for ${connId}:`, error);
        }
      }
    }, this.config.healthCheckInterval);
  }
  
  /**
   * Start automatic rebalancing
   */
  startRebalancing() {
    this.rebalanceTimer = setInterval(() => {
      this.rebalanceOrgs();
    }, this.config.rebalanceInterval);
  }
  
  /**
   * Rebalance organizations across connections
   */
  async rebalanceOrgs() {
    this.logger.info('Starting connection rebalancing...');
    
    // Get healthy connections
    const healthyConnections = Array.from(this.connections.values())
      .filter(conn => conn.status === 'ready');
    
    if (healthyConnections.length < 2) {
      this.logger.info('Not enough healthy connections for rebalancing');
      return;
    }
    
    // Calculate average load
    const totalOrgs = healthyConnections.reduce((sum, conn) => sum + conn.activeOrgs.size, 0);
    const avgOrgsPerConnection = Math.ceil(totalOrgs / healthyConnections.length);
    
    // Find overloaded connections
    const overloaded = healthyConnections.filter(conn => 
      conn.activeOrgs.size > avgOrgsPerConnection + 2
    );
    
    // Find underloaded connections
    const underloaded = healthyConnections.filter(conn => 
      conn.activeOrgs.size < avgOrgsPerConnection - 2 &&
      conn.activeOrgs.size < this.config.maxOrgsPerConnection
    );
    
    if (overloaded.length === 0 || underloaded.length === 0) {
      this.logger.info('No rebalancing needed');
      return;
    }
    
    // Rebalance
    let moved = 0;
    for (const overConn of overloaded) {
      const orgsToMove = overConn.activeOrgs.size - avgOrgsPerConnection;
      const orgs = Array.from(overConn.activeOrgs).slice(0, orgsToMove);
      
      for (const orgId of orgs) {
        // Find best underloaded connection
        const targetConn = underloaded
          .filter(conn => conn.activeOrgs.size < this.config.maxOrgsPerConnection)
          .sort((a, b) => a.activeOrgs.size - b.activeOrgs.size)[0];
        
        if (!targetConn) break;
        
        // Move org
        overConn.activeOrgs.delete(orgId);
        targetConn.activeOrgs.add(orgId);
        this.orgAssignments.set(orgId, targetConn.id);
        
        moved++;
        
        this.emit('org:rebalanced', {
          orgId,
          fromConnectionId: overConn.id,
          toConnectionId: targetConn.id
        });
      }
    }
    
    this.logger.info(`Rebalancing complete: moved ${moved} organizations`);
  }
  
  /**
   * Remove a connection from the pool
   */
  async removeConnection(connectionId) {
    this.logger.info(`Removing connection: ${connectionId}`);
    
    const connection = this.connections.get(connectionId);
    if (!connection) return;
    
    // Reassign any active orgs
    const affectedOrgs = Array.from(connection.activeOrgs);
    for (const orgId of affectedOrgs) {
      this.orgAssignments.delete(orgId);
      this.emit('org:unassigned', {
        orgId,
        connectionId,
        reason: 'connection_removed'
      });
    }
    
    // Process any remaining requests with errors
    const queue = this.requestQueues.get(connectionId);
    if (queue) {
      for (const item of queue) {
        if (item.timeoutId) clearTimeout(item.timeoutId);
        item.reject(new Error('Connection removed'));
      }
    }
    
    // Close the connection
    try {
      if (connection.client && connection.client.close) {
        await connection.client.close();
      }
    } catch (error) {
      this.logger.error(`Error closing connection:`, error);
    }
    
    // Clean up
    this.connections.delete(connectionId);
    this.connectionStats.delete(connectionId);
    this.requestQueues.delete(connectionId);
    this.processingFlags.delete(connectionId);
    
    this.emit('connection:removed', { connectionId });
  }
  
  /**
   * Get pool statistics
   */
  getPoolStats() {
    const stats = {
      poolSize: this.connections.size,
      healthyConnections: 0,
      unhealthyConnections: 0,
      totalOrgs: this.orgAssignments.size,
      totalRequests: 0,
      totalErrors: 0,
      connections: []
    };
    
    for (const [connId, connection] of this.connections) {
      const connStats = this.connectionStats.get(connId);
      const queueLength = this.requestQueues.get(connId)?.length || 0;
      
      if (connection.status === 'ready') {
        stats.healthyConnections++;
      } else {
        stats.unhealthyConnections++;
      }
      
      stats.totalRequests += connStats.totalRequests;
      stats.totalErrors += connStats.totalErrors;
      
      stats.connections.push({
        id: connId,
        status: connection.status,
        activeOrgs: connection.activeOrgs.size,
        orgs: Array.from(connection.activeOrgs),
        requestCount: connection.requestCount,
        errorCount: connection.errorCount,
        consecutiveErrors: connection.consecutiveErrors,
        queueLength,
        stats: {
          totalRequests: connStats.totalRequests,
          totalErrors: connStats.totalErrors,
          errorRate: connStats.errorRate,
          avgResponseTime: Math.round(connStats.avgResponseTime),
          activeRequests: connStats.activeRequests
        },
        uptime: Date.now() - connection.created,
        lastActivity: Date.now() - connection.lastActivity
      });
    }
    
    return stats;
  }
  
  /**
   * Shutdown the connection pool
   */
  async shutdown() {
    this.logger.info('Shutting down connection pool...');
    
    // Stop timers
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
    }
    if (this.rebalanceTimer) {
      clearInterval(this.rebalanceTimer);
    }
    
    // Process remaining requests with errors
    for (const [connId, queue] of this.requestQueues) {
      for (const item of queue) {
        if (item.timeoutId) clearTimeout(item.timeoutId);
        item.reject(new Error('Pool shutting down'));
      }
    }
    
    // Close all connections
    const promises = [];
    for (const connection of this.connections.values()) {
      if (connection.client && connection.client.close) {
        promises.push(connection.client.close().catch(err => 
          this.logger.error(`Error closing connection:`, err)
        ));
      }
    }
    
    await Promise.allSettled(promises);
    
    // Clear all data structures
    this.connections.clear();
    this.orgAssignments.clear();
    this.connectionStats.clear();
    this.requestQueues.clear();
    this.processingFlags.clear();
    
    this.logger.info('Connection pool shutdown complete');
    this.emit('pool:shutdown');
  }
  
  /**
   * Utility: Generate unique connection ID
   */
  generateConnectionId() {
    return crypto.randomBytes(8).toString('hex');
  }
  
  /**
   * Utility: Delay helper
   */
  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  
  /**
   * Remove item from queue by ID
   */
  removeFromQueue(connectionId, itemId) {
    const queue = this.requestQueues.get(connectionId);
    if (!queue) return;
    
    const index = queue.findIndex(item => item.id === itemId);
    if (index !== -1) {
      queue.splice(index, 1);
    }
  }
}