// src/api/event-system.js
import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';

export class ServientEventSystem extends EventEmitter {
  constructor(config = {}) {
    super();
    this.config = config;
    this.logger = new Logger('EventSystem');
    this.wsServer = null;
    this.eventHistory = new Map();
    this.eventFilters = new Map();
    this.eventProcessors = new Map();
    this.maxHistorySize = config.maxHistorySize || 1000;
    
    this.setupEventProcessors();
  }
  
  async initialize() {
    this.logger.info('Initializing ServientEventSystem');
    
    // Setup event processors (already done in constructor)
    this.setupEventProcessors();
    
    // Start cleanup interval for old events (every hour)
    this.cleanupInterval = setInterval(() => {
      this.cleanupHistory('24h');
    }, 60 * 60 * 1000);
    
    this.logger.info('ServientEventSystem initialized successfully');
    return this;
  }

  setWebSocketServer(wsServer) {
    this.wsServer = wsServer;
    this.logger.info('WebSocket server connected to event system');
  }

  // Alias for EventEmitter's 'on' method to match expected interface
  subscribe(eventType, handler) {
    this.on(eventType, handler);
    this.logger.debug(`Subscribed to event: ${eventType}`);
  }

  // Alias for EventEmitter's 'off' method
  unsubscribe(eventType, handler) {
    this.off(eventType, handler);
    this.logger.debug(`Unsubscribed from event: ${eventType}`);
  }

  // Get subscription count
  getSubscriptionCount() {
    return this.listenerCount();
  }
  
  setupEventProcessors() {
    // Request lifecycle events
    this.registerEventProcessor('request:started', (event) => {
      this.broadcastToOrg(event.orgId, {
        type: 'request:started',
        requestId: event.requestId,
        endpoint: event.endpoint,
        userId: event.userId,
        timestamp: event.timestamp
      });
    });
    
    this.registerEventProcessor('request:completed', (event) => {
      this.broadcastToOrg(event.orgId, {
        type: 'request:completed',
        requestId: event.requestId,
        duration: event.duration,
        statusCode: event.statusCode,
        timestamp: event.timestamp
      });
    });
    
    this.registerEventProcessor('request:failed', (event) => {
      this.broadcastToOrg(event.orgId, {
        type: 'request:failed',
        requestId: event.requestId,
        error: event.error,
        timestamp: event.timestamp
      });
    });
    
    // Salesforce events
    this.registerEventProcessor('salesforce:query', (event) => {
      this.broadcastToChannel('salesforce:activity', {
        type: 'salesforce:query',
        orgId: event.orgId,
        queryType: event.queryType,
        recordCount: event.recordCount,
        cached: event.cached,
        timestamp: event.timestamp
      }, { orgId: event.orgId });
    });
    
    this.registerEventProcessor('salesforce:api_limit_alert', (event) => {
      this.broadcastToOrg(event.orgId, {
        type: 'alert',
        severity: event.level,
        title: 'Salesforce API Limit Alert',
        message: `${event.data.remaining} API calls remaining (${event.data.percentage}%)`,
        data: event.data,
        timestamp: event.timestamp
      });
    });
    
    // System health events
    this.registerEventProcessor('health:degraded', (event) => {
      this.broadcastToChannel('system:alerts', {
        type: 'health:alert',
        severity: 'warning',
        service: event.service,
        status: event.status,
        details: event.details,
        timestamp: event.timestamp
      });
    });
    
    this.registerEventProcessor('health:unhealthy', (event) => {
      this.broadcastToChannel('system:alerts', {
        type: 'health:alert',
        severity: 'critical',
        service: event.service,
        status: event.status,
        details: event.details,
        timestamp: event.timestamp
      });
    });
    
    // Cache events
    this.registerEventProcessor('cache:miss', (event) => {
      if (event.pattern === 'frequent_miss') {
        this.broadcastToChannel('performance:alerts', {
          type: 'cache:performance_alert',
          severity: 'info',
          message: `Frequent cache misses detected for ${event.key}`,
          data: event.data,
          timestamp: event.timestamp
        });
      }
    });
    
    // Connection pool events
    this.registerEventProcessor('pool:connection_created', (event) => {
      this.broadcastToChannel('system:info', {
        type: 'pool:update',
        action: 'connection_created',
        connectionId: event.connectionId,
        totalConnections: event.totalConnections,
        timestamp: event.timestamp
      });
    });
    
    this.registerEventProcessor('pool:org_rebalanced', (event) => {
      this.broadcastToOrg(event.orgId, {
        type: 'pool:rebalanced',
        orgId: event.orgId,
        fromConnection: event.fromConnectionId,
        toConnection: event.toConnectionId,
        reason: event.reason,
        timestamp: event.timestamp
      });
    });
  }
  
  // Register custom event processor
  registerEventProcessor(eventType, processor) {
    this.eventProcessors.set(eventType, processor);
    this.logger.debug(`Registered event processor for: ${eventType}`);
  }
  
  // Emit an event through the system
  emitEvent(eventType, eventData) {
    const event = {
      type: eventType,
      ...eventData,
      timestamp: eventData.timestamp || new Date().toISOString(),
      eventId: this.generateEventId()
    };
    
    // Store in history
    this.storeEventInHistory(event);
    
    // Process through registered processor
    const processor = this.eventProcessors.get(eventType);
    if (processor) {
      try {
        processor(event);
      } catch (error) {
        this.logger.error(`Event processor failed for ${eventType}:`, error);
      }
    }
    
    // Emit through EventEmitter for internal listeners
    this.emit(eventType, event);
    
    this.logger.debug(`Event emitted: ${eventType}`, { eventId: event.eventId });
  }
  
  // Convenience methods for common events
  emitRequestStarted(requestId, orgId, userId, endpoint) {
    this.emitEvent('request:started', {
      requestId,
      orgId,
      userId,
      endpoint
    });
  }
  
  emitRequestCompleted(requestId, orgId, duration, statusCode) {
    this.emitEvent('request:completed', {
      requestId,
      orgId,
      duration,
      statusCode
    });
  }
  
  emitRequestFailed(requestId, orgId, error) {
    this.emitEvent('request:failed', {
      requestId,
      orgId,
      error: error.message || error
    });
  }
  
  emitSalesforceQuery(orgId, queryType, recordCount, cached = false) {
    this.emitEvent('salesforce:query', {
      orgId,
      queryType,
      recordCount,
      cached
    });
  }
  
  emitHealthAlert(service, status, details = {}) {
    const eventType = status === 'unhealthy' ? 'health:unhealthy' : 'health:degraded';
    this.emitEvent(eventType, {
      service,
      status,
      details
    });
  }
  
  emitCacheEvent(eventType, key, data = {}) {
    this.emitEvent(`cache:${eventType}`, {
      key,
      data
    });
  }
  
  emitPoolEvent(eventType, data = {}) {
    this.emitEvent(`pool:${eventType}`, data);
  }
  
  // WebSocket broadcasting methods
  broadcastToOrg(orgId, message) {
    if (this.wsServer) {
      this.wsServer.broadcastToOrg(orgId, message);
    }
  }
  
  broadcastToUser(userId, message) {
    if (this.wsServer) {
      this.wsServer.broadcastToUser(userId, message);
    }
  }
  
  broadcastToChannel(channel, message, filters = {}) {
    if (this.wsServer) {
      this.wsServer.broadcastToChannel(channel, message, filters);
    }
  }
  
  // Event history management
  storeEventInHistory(event) {
    // Store by event type
    if (!this.eventHistory.has(event.type)) {
      this.eventHistory.set(event.type, []);
    }
    
    const history = this.eventHistory.get(event.type);
    history.push(event);
    
    // Trim history if too large
    if (history.length > this.maxHistorySize) {
      history.splice(0, history.length - this.maxHistorySize);
    }
  }
  
  getEventHistory(eventType, limit = 100) {
    const history = this.eventHistory.get(eventType) || [];
    return history.slice(-limit);
  }
  
  getAllEventHistory(limit = 100) {
    const allEvents = [];
    
    for (const [eventType, events] of this.eventHistory) {
      allEvents.push(...events);
    }
    
    // Sort by timestamp (most recent first)
    allEvents.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    
    return allEvents.slice(0, limit);
  }
  
  // Event filtering and querying
  queryEvents(filters = {}) {
    const {
      eventType,
      orgId,
      userId,
      timeFrom,
      timeTo,
      limit = 100
    } = filters;
    
    let events = [];
    
    if (eventType) {
      events = this.getEventHistory(eventType, limit * 2);
    } else {
      events = this.getAllEventHistory(limit * 2);
    }
    
    // Apply filters
    const filtered = events.filter(event => {
      if (orgId && event.orgId !== orgId) return false;
      if (userId && event.userId !== userId) return false;
      
      if (timeFrom && new Date(event.timestamp) < new Date(timeFrom)) return false;
      if (timeTo && new Date(event.timestamp) > new Date(timeTo)) return false;
      
      return true;
    });
    
    return filtered.slice(0, limit);
  }
  
  // Event aggregation
  aggregateEvents(eventType, timeWindow = '1h', groupBy = 'timestamp') {
    const events = this.getEventHistory(eventType, 1000);
    const windowMs = this.parseTimeWindow(timeWindow);
    const now = Date.now();
    const cutoff = now - windowMs;
    
    const recentEvents = events.filter(event => 
      new Date(event.timestamp).getTime() > cutoff
    );
    
    // Group events
    const grouped = {};
    
    recentEvents.forEach(event => {
      let key;
      
      switch (groupBy) {
        case 'timestamp':
          // Group by hour
          key = new Date(event.timestamp).toISOString().substring(0, 13) + ':00:00.000Z';
          break;
        case 'orgId':
          key = event.orgId || 'unknown';
          break;
        case 'userId':
          key = event.userId || 'unknown';
          break;
        default:
          key = 'all';
      }
      
      if (!grouped[key]) {
        grouped[key] = [];
      }
      grouped[key].push(event);
    });
    
    return grouped;
  }
  
  // Event analytics
  getEventStats(timeWindow = '1h') {
    const windowMs = this.parseTimeWindow(timeWindow);
    const now = Date.now();
    const cutoff = now - windowMs;
    
    const stats = {
      totalEvents: 0,
      eventsByType: {},
      eventsByOrg: {},
      eventsOverTime: {},
      recentEvents: []
    };
    
    for (const [eventType, events] of this.eventHistory) {
      const recentEvents = events.filter(event => 
        new Date(event.timestamp).getTime() > cutoff
      );
      
      stats.totalEvents += recentEvents.length;
      stats.eventsByType[eventType] = recentEvents.length;
      stats.recentEvents.push(...recentEvents);
      
      // Group by org
      recentEvents.forEach(event => {
        const orgId = event.orgId || 'unknown';
        if (!stats.eventsByOrg[orgId]) {
          stats.eventsByOrg[orgId] = 0;
        }
        stats.eventsByOrg[orgId]++;
      });
    }
    
    // Sort recent events by timestamp
    stats.recentEvents.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    stats.recentEvents = stats.recentEvents.slice(0, 50);
    
    return stats;
  }
  
  // Utility methods
  generateEventId() {
    return `evt_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
  
  parseTimeWindow(timeWindow) {
    const timeMap = {
      '1m': 1 * 60 * 1000,
      '5m': 5 * 60 * 1000,
      '15m': 15 * 60 * 1000,
      '1h': 1 * 60 * 60 * 1000,
      '4h': 4 * 60 * 60 * 1000,
      '24h': 24 * 60 * 60 * 1000,
      '7d': 7 * 24 * 60 * 60 * 1000
    };
    
    return timeMap[timeWindow] || timeMap['1h'];
  }
  
  // Cleanup old events
  cleanupHistory(olderThan = '7d') {
    const cutoffMs = Date.now() - this.parseTimeWindow(olderThan);
    let totalCleaned = 0;
    
    for (const [eventType, events] of this.eventHistory) {
      const originalLength = events.length;
      
      // Filter out old events
      const filtered = events.filter(event => 
        new Date(event.timestamp).getTime() > cutoffMs
      );
      
      this.eventHistory.set(eventType, filtered);
      totalCleaned += originalLength - filtered.length;
    }
    
    this.logger.info(`Cleaned up ${totalCleaned} old events`);
    return totalCleaned;
  }
  
  shutdown() {
    // Clear cleanup interval
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    
    this.removeAllListeners();
    this.eventHistory.clear();
    this.eventFilters.clear();
    this.eventProcessors.clear();
    this.logger.info('Event system shutdown complete');
  }
}