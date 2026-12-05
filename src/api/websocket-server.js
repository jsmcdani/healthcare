// src/api/websocket-server.js
import { WebSocketServer } from 'ws';
import { Logger } from '../utils/logger.js';
import { AuthenticationError, ValidationError } from '../utils/errors.js';
import jwt from 'jsonwebtoken';

export class ServientWebSocketServer {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('WebSocketServer');
    this.wss = null;
    this.clients = new Map();
    this.subscriptions = new Map();
    this.orgChannels = new Map();
    this.userChannels = new Map();
    this.activeConnections = 0;
    this.messageHandlers = new Map();
    this.heartbeatInterval = null;
    
    this.setupMessageHandlers();
  }
  
  initialize(server) {
    this.wss = new WebSocketServer({ 
      server,
      path: '/ws',
      ...this.config.websocket 
    });
    
    this.wss.on('connection', (ws, request) => {
      this.handleConnection(ws, request);
    });
    
    // Start heartbeat monitoring
    this.startHeartbeat();
    
    this.logger.info('WebSocket server initialized');
  }
  
  async handleConnection(ws, request) {
    const connectionId = this.generateConnectionId();
    const clientInfo = {
      id: connectionId,
      ws,
      authenticated: false,
      orgId: null,
      userId: null,
      subscriptions: new Set(),
      lastPing: Date.now(),
      connectedAt: new Date().toISOString(),
      userAgent: request.headers['user-agent']
    };
    
    this.clients.set(connectionId, clientInfo);
    this.activeConnections++;
    
    this.logger.info(`WebSocket connection established: ${connectionId}`, {
      totalConnections: this.activeConnections,
      userAgent: clientInfo.userAgent
    });
    
    // Set up connection handlers
    ws.on('message', (message) => {
      this.handleMessage(connectionId, message);
    });
    
    ws.on('close', (code, reason) => {
      this.handleDisconnection(connectionId, code, reason);
    });
    
    ws.on('error', (error) => {
      this.logger.error(`WebSocket error for connection ${connectionId}:`, error);
    });
    
    ws.on('pong', () => {
      const client = this.clients.get(connectionId);
      if (client) {
        client.lastPing = Date.now();
      }
    });
    
    // Send welcome message
    this.sendToClient(connectionId, {
      type: 'connection:established',
      connectionId,
      timestamp: new Date().toISOString()
    });
  }
  
  handleDisconnection(connectionId, code, reason) {
    const client = this.clients.get(connectionId);
    if (!client) return;
    
    // Clean up subscriptions
    for (const subscription of client.subscriptions) {
      this.unsubscribe(connectionId, subscription);
    }
    
    // Remove from org/user channels
    if (client.orgId) {
      this.removeFromOrgChannel(client.orgId, connectionId);
    }
    if (client.userId) {
      this.removeFromUserChannel(client.userId, connectionId);
    }
    
    this.clients.delete(connectionId);
    this.activeConnections--;
    
    this.logger.info(`WebSocket connection closed: ${connectionId}`, {
      code,
      reason: reason?.toString(),
      totalConnections: this.activeConnections,
      duration: Date.now() - new Date(client.connectedAt).getTime()
    });
  }
  
  async handleMessage(connectionId, message) {
    const client = this.clients.get(connectionId);
    if (!client) return;
    
    try {
      const data = JSON.parse(message.toString());
      
      // Validate message structure
      if (!data.type) {
        throw new ValidationError('Message type is required');
      }
      
      this.logger.debug(`Received message from ${connectionId}:`, { type: data.type });
      
      // Handle authentication first
      if (data.type === 'auth' && !client.authenticated) {
        await this.handleAuthentication(connectionId, data);
        return;
      }
      
      // Require authentication for other messages
      if (!client.authenticated && data.type !== 'ping') {
        throw new AuthenticationError('Authentication required');
      }
      
      // Handle message based on type
      const handler = this.messageHandlers.get(data.type);
      if (handler) {
        await handler(connectionId, data);
      } else {
        this.logger.warn(`Unknown message type: ${data.type}`);
        this.sendError(connectionId, 'Unknown message type', data.type);
      }
      
    } catch (error) {
      this.logger.error(`Error handling message from ${connectionId}:`, error);
      this.sendError(connectionId, error.message, 'message_error');
    }
  }
  
  setupMessageHandlers() {
    // Authentication handler
    this.messageHandlers.set('auth', async (connectionId, data) => {
      await this.handleAuthentication(connectionId, data);
    });
    
    // Subscription handlers
    this.messageHandlers.set('subscribe', async (connectionId, data) => {
      await this.handleSubscription(connectionId, data);
    });
    
    this.messageHandlers.set('unsubscribe', async (connectionId, data) => {
      await this.handleUnsubscription(connectionId, data);
    });
    
    // Ping/pong for keepalive
    this.messageHandlers.set('ping', async (connectionId, data) => {
      this.sendToClient(connectionId, { type: 'pong', timestamp: new Date().toISOString() });
    });
    
    // Request status updates
    this.messageHandlers.set('request:status', async (connectionId, data) => {
      await this.handleStatusRequest(connectionId, data);
    });
    
    // Analytics subscription
    this.messageHandlers.set('analytics:subscribe', async (connectionId, data) => {
      await this.handleAnalyticsSubscription(connectionId, data);
    });
  }
  
  async handleAuthentication(connectionId, data) {
    const client = this.clients.get(connectionId);
    if (!client) return;
    
    try {
      if (!data.token) {
        throw new AuthenticationError('Authentication token required');
      }
      
      // Verify JWT token
      const decoded = jwt.verify(data.token, this.config.jwtSecret);
      
      // Update client info
      client.authenticated = true;
      client.userId = decoded.userId;
      client.orgId = decoded.orgId;
      client.permissions = decoded.permissions || [];
      
      // Add to org and user channels
      this.addToOrgChannel(client.orgId, connectionId);
      this.addToUserChannel(client.userId, connectionId);
      
      this.sendToClient(connectionId, {
        type: 'auth:success',
        userId: client.userId,
        orgId: client.orgId,
        timestamp: new Date().toISOString()
      });
      
      this.logger.info(`WebSocket authentication successful: ${connectionId}`, {
        userId: client.userId,
        orgId: client.orgId
      });
      
    } catch (error) {
      // Handle different types of JWT errors
      if (error.name === 'TokenExpiredError') {
        this.sendToClient(connectionId, {
          type: 'auth:token_expired',
          message: 'Authentication token has expired. Please refresh your token.',
          expiredAt: error.expiredAt,
          timestamp: new Date().toISOString()
        });
        this.logger.warn(`WebSocket token expired for ${connectionId}:`, { 
          expiredAt: error.expiredAt,
          currentTime: new Date().toISOString()
        });
      } else if (error.name === 'JsonWebTokenError') {
        this.sendToClient(connectionId, {
          type: 'auth:invalid_token',
          message: 'Invalid authentication token. Please login again.',
          timestamp: new Date().toISOString()
        });
        this.logger.warn(`WebSocket invalid token for ${connectionId}:`, error.message);
      } else {
        this.sendError(connectionId, 'Authentication failed', 'auth:failed');
        this.logger.warn(`WebSocket authentication failed for ${connectionId}:`, error);
      }
    }
  }
  
  async handleSubscription(connectionId, data) {
    const client = this.clients.get(connectionId);
    if (!client) return;
    
    const { channel, filters = {} } = data;
    
    if (!channel) {
      throw new ValidationError('Subscription channel is required');
    }
    
    // Validate subscription permissions
    if (!this.canSubscribeToChannel(client, channel)) {
      throw new AuthenticationError(`No permission to subscribe to channel: ${channel}`);
    }
    
    const subscriptionKey = `${channel}:${JSON.stringify(filters)}`;
    
    // Add subscription
    if (!this.subscriptions.has(subscriptionKey)) {
      this.subscriptions.set(subscriptionKey, new Set());
    }
    
    this.subscriptions.get(subscriptionKey).add(connectionId);
    client.subscriptions.add(subscriptionKey);
    
    this.sendToClient(connectionId, {
      type: 'subscription:confirmed',
      channel,
      filters,
      timestamp: new Date().toISOString()
    });
    
    this.logger.info(`Client ${connectionId} subscribed to ${channel}`, { filters });
  }
  
  async handleUnsubscription(connectionId, data) {
    const { channel, filters = {} } = data;
    const subscriptionKey = `${channel}:${JSON.stringify(filters)}`;
    
    this.unsubscribe(connectionId, subscriptionKey);
    
    this.sendToClient(connectionId, {
      type: 'subscription:removed',
      channel,
      filters,
      timestamp: new Date().toISOString()
    });
  }
  
  async handleStatusRequest(connectionId, data) {
    const client = this.clients.get(connectionId);
    if (!client) return;
    
    const { requestId } = data;
    
    // Get status from orchestrator or request tracking system
    // This would integrate with your request tracking
    const status = await this.getRequestStatus(requestId, client.orgId);
    
    this.sendToClient(connectionId, {
      type: 'request:status:response',
      requestId,
      status,
      timestamp: new Date().toISOString()
    });
  }
  
  async handleAnalyticsSubscription(connectionId, data) {
    const client = this.clients.get(connectionId);
    if (!client) return;
    
    const { metricsType, interval = 5000 } = data;
    
    // Validate analytics permissions
    if (!client.permissions.includes('analytics:read')) {
      throw new AuthenticationError('No permission for analytics');
    }
    
    // Subscribe to analytics updates
    const subscriptionKey = `analytics:${metricsType}:${client.orgId}`;
    this.subscribe(connectionId, subscriptionKey);
    
    // Start sending periodic updates
    this.startAnalyticsUpdates(connectionId, metricsType, interval);
  }
  
  // Broadcasting methods
  broadcastToOrg(orgId, message) {
    const connections = this.orgChannels.get(orgId);
    if (!connections) return;
    
    for (const connectionId of connections) {
      this.sendToClient(connectionId, message);
    }
    
    this.logger.debug(`Broadcast to org ${orgId}:`, { 
      type: message.type, 
      connections: connections.size 
    });
  }
  
  broadcastToUser(userId, message) {
    const connections = this.userChannels.get(userId);
    if (!connections) return;
    
    for (const connectionId of connections) {
      this.sendToClient(connectionId, message);
    }
  }
  
  broadcastToChannel(channel, message, filters = {}) {
    const subscriptionKey = `${channel}:${JSON.stringify(filters)}`;
    const connections = this.subscriptions.get(subscriptionKey);
    
    if (!connections) return;
    
    for (const connectionId of connections) {
      this.sendToClient(connectionId, message);
    }
    
    this.logger.debug(`Broadcast to channel ${channel}:`, { 
      type: message.type, 
      connections: connections.size 
    });
  }
  
  // Send message to specific client
  sendToClient(connectionId, message) {
    const client = this.clients.get(connectionId);
    if (!client || client.ws.readyState !== client.ws.OPEN) {
      return;
    }
    
    try {
      const messageWithTimestamp = {
        ...message,
        timestamp: message.timestamp || new Date().toISOString()
      };
      
      client.ws.send(JSON.stringify(messageWithTimestamp));
    } catch (error) {
      this.logger.error(`Failed to send message to client ${connectionId}:`, error);
    }
  }
  
  sendError(connectionId, message, type = 'error') {
    this.sendToClient(connectionId, {
      type: 'error',
      error: message,
      errorType: type,
      timestamp: new Date().toISOString()
    });
  }
  
  // Channel management
  addToOrgChannel(orgId, connectionId) {
    if (!this.orgChannels.has(orgId)) {
      this.orgChannels.set(orgId, new Set());
    }
    this.orgChannels.get(orgId).add(connectionId);
  }
  
  removeFromOrgChannel(orgId, connectionId) {
    const connections = this.orgChannels.get(orgId);
    if (connections) {
      connections.delete(connectionId);
      if (connections.size === 0) {
        this.orgChannels.delete(orgId);
      }
    }
  }
  
  addToUserChannel(userId, connectionId) {
    if (!this.userChannels.has(userId)) {
      this.userChannels.set(userId, new Set());
    }
    this.userChannels.get(userId).add(connectionId);
  }
  
  removeFromUserChannel(userId, connectionId) {
    const connections = this.userChannels.get(userId);
    if (connections) {
      connections.delete(connectionId);
      if (connections.size === 0) {
        this.userChannels.delete(userId);
      }
    }
  }
  
  // Subscription management
  subscribe(connectionId, subscriptionKey) {
    if (!this.subscriptions.has(subscriptionKey)) {
      this.subscriptions.set(subscriptionKey, new Set());
    }
    
    this.subscriptions.get(subscriptionKey).add(connectionId);
    
    const client = this.clients.get(connectionId);
    if (client) {
      client.subscriptions.add(subscriptionKey);
    }
  }
  
  unsubscribe(connectionId, subscriptionKey) {
    const connections = this.subscriptions.get(subscriptionKey);
    if (connections) {
      connections.delete(connectionId);
      if (connections.size === 0) {
        this.subscriptions.delete(subscriptionKey);
      }
    }
    
    const client = this.clients.get(connectionId);
    if (client) {
      client.subscriptions.delete(subscriptionKey);
    }
  }
  
  // Permission checking
  canSubscribeToChannel(client, channel) {
    // Define channel permissions
    const channelPermissions = {
      'org:events': ['org:read'],
      'user:notifications': ['user:read'],
      'analytics:metrics': ['analytics:read'],
      'request:updates': ['request:read'],
      'system:alerts': ['admin']
    };
    
    const requiredPermissions = channelPermissions[channel] || [];
    
    // Check if user has required permissions
    return requiredPermissions.every(permission => 
      client.permissions.includes(permission) || client.permissions.includes('admin')
    );
  }
  
  // Heartbeat monitoring
  startHeartbeat() {
    this.heartbeatInterval = setInterval(() => {
      const now = Date.now();
      const timeout = 30000; // 30 seconds
      
      for (const [connectionId, client] of this.clients) {
        if (now - client.lastPing > timeout) {
          this.logger.warn(`Connection ${connectionId} timed out, terminating`);
          client.ws.terminate();
          this.handleDisconnection(connectionId, 1001, 'Heartbeat timeout');
        } else {
          // Send ping
          if (client.ws.readyState === client.ws.OPEN) {
            client.ws.ping();
          }
        }
      }
    }, 15000); // Check every 15 seconds
  }
  
  stopHeartbeat() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }
  
  // Analytics updates
  startAnalyticsUpdates(connectionId, metricsType, interval) {
    const updateInterval = setInterval(async () => {
      const client = this.clients.get(connectionId);
      if (!client || client.ws.readyState !== client.ws.OPEN) {
        clearInterval(updateInterval);
        return;
      }
      
      try {
        const metrics = await this.getAnalyticsMetrics(metricsType, client.orgId);
        this.sendToClient(connectionId, {
          type: 'analytics:update',
          metricsType,
          data: metrics,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        this.logger.error(`Failed to send analytics update to ${connectionId}:`, error);
      }
    }, interval);
    
    // Store interval reference for cleanup
    const client = this.clients.get(connectionId);
    if (client) {
      if (!client.intervals) client.intervals = [];
      client.intervals.push(updateInterval);
    }
  }
  
  // Utility methods
  generateConnectionId() {
    return `ws_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
  
  async getRequestStatus(requestId, orgId) {
    // This would integrate with your request tracking system
    // For now, return a mock status
    return {
      requestId,
      status: 'processing',
      progress: 75,
      estimated_completion: new Date(Date.now() + 30000).toISOString()
    };
  }
  
  async getAnalyticsMetrics(metricsType, orgId) {
    // This would integrate with your analytics system
    // For now, return mock metrics
    return {
      type: metricsType,
      orgId,
      value: Math.random() * 100,
      timestamp: new Date().toISOString()
    };
  }
  
  // Get connection statistics
  getConnectionStats() {
    const stats = {
      totalConnections: this.activeConnections,
      authenticatedConnections: 0,
      orgChannels: this.orgChannels.size,
      userChannels: this.userChannels.size,
      activeSubscriptions: this.subscriptions.size,
      connectionsByOrg: {},
      connectionsByUser: {}
    };
    
    // Count authenticated connections
    for (const client of this.clients.values()) {
      if (client.authenticated) {
        stats.authenticatedConnections++;
      }
    }
    
    // Count connections by org
    for (const [orgId, connections] of this.orgChannels) {
      stats.connectionsByOrg[orgId] = connections.size;
    }
    
    // Count connections by user
    for (const [userId, connections] of this.userChannels) {
      stats.connectionsByUser[userId] = connections.size;
    }
    
    return stats;
  }
  
  shutdown() {
    this.logger.info('Shutting down WebSocket server...');
    
    this.stopHeartbeat();
    
    // Close all connections
    for (const [connectionId, client] of this.clients) {
      client.ws.close(1001, 'Server shutdown');
    }
    
    if (this.wss) {
      this.wss.close();
    }
    
    this.clients.clear();
    this.subscriptions.clear();
    this.orgChannels.clear();
    this.userChannels.clear();
    
    this.logger.info('WebSocket server shutdown complete');
  }
}