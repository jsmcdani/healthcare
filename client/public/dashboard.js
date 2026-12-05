// client/public/dashboard.js
class ServientDashboard {
  constructor() {
    this.ws = null;
    this.isConnected = false;
    this.isPaused = false;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectDelay = 1000;
    this.charts = new DashboardCharts();
    this.activityBuffer = [];
    this.maxActivityItems = 100;
    
    this.init();
  }
  
  init() {
    this.setupEventListeners();
    this.showLoading(true);
    this.connectWebSocket();
    this.startPeriodicUpdates();
  }
  
  setupEventListeners() {
    // Connection controls
    document.getElementById('refresh-btn').addEventListener('click', () => {
      this.refreshDashboard();
    });
    
    // Time range selector
    document.getElementById('time-range').addEventListener('change', (e) => {
      this.updateTimeRange(e.target.value);
    });
    
    // Organization selector
    document.getElementById('org-select').addEventListener('change', (e) => {
      this.updateOrgFilter(e.target.value);
    });
    
    // Activity controls
    document.getElementById('pause-activity').addEventListener('click', () => {
      this.toggleActivityPause();
    });
    
    document.getElementById('clear-activity').addEventListener('click', () => {
      this.clearActivity();
    });
    
    // Chart controls
    document.querySelectorAll('.chart-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.switchChart(e.target.dataset.chart);
      });
    });
    
    // Alert banner close
    document.querySelector('.alert-close').addEventListener('click', () => {
      this.hideAlert();
    });
    
    // Window events
    window.addEventListener('beforeunload', () => {
      if (this.ws) {
        this.ws.close();
      }
    });
    
    window.addEventListener('focus', () => {
      if (!this.isConnected) {
        this.connectWebSocket();
      }
    });
  }
  
  connectWebSocket() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    
    try {
      this.ws = new WebSocket(wsUrl);
      
      this.ws.onopen = () => {
        this.onWebSocketOpen();
      };
      
      this.ws.onmessage = (event) => {
        this.onWebSocketMessage(event);
      };
      
      this.ws.onclose = () => {
        this.onWebSocketClose();
      };
      
      this.ws.onerror = (error) => {
        this.onWebSocketError(error);
      };
      
    } catch (error) {
      console.error('Failed to create WebSocket connection:', error);
      this.updateConnectionStatus('error', 'Connection failed');
    }
  }
  
  onWebSocketOpen() {
    console.log('WebSocket connected');
    this.isConnected = true;
    this.reconnectAttempts = 0;
    this.updateConnectionStatus('connected', 'Connected');
    this.showLoading(false);
    
    // Authenticate if token is available
    const token = localStorage.getItem('servient_token');
    if (token) {
      this.authenticate(token);
    } else {
      this.showAlert('warning', 'Authentication required for full functionality');
    }
    
    // Subscribe to dashboard updates
    this.subscribeToUpdates();
  }
  
  onWebSocketMessage(event) {
    try {
      const message = JSON.parse(event.data);
      this.handleWebSocketMessage(message);
    } catch (error) {
      console.error('Failed to parse WebSocket message:', error);
    }
  }
  
  onWebSocketClose() {
    console.log('WebSocket disconnected');
    this.isConnected = false;
    this.updateConnectionStatus('disconnected', 'Disconnected');
    
    // Attempt reconnection
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      this.updateConnectionStatus('reconnecting', `Reconnecting... (${this.reconnectAttempts}/${this.maxReconnectAttempts})`);
      
      setTimeout(() => {
        this.connectWebSocket();
      }, this.reconnectDelay * this.reconnectAttempts);
    } else {
      this.updateConnectionStatus('error', 'Connection lost');
      this.showAlert('error', 'WebSocket connection lost. Please refresh the page.');
    }
  }
  
  onWebSocketError(error) {
    console.error('WebSocket error:', error);
    this.updateConnectionStatus('error', 'Connection error');
  }
  
  handleWebSocketMessage(message) {
    console.log('Received message:', message.type);
    
    switch (message.type) {
      case 'connection:established':
        this.handleConnectionEstablished(message);
        break;
        
      case 'auth:success':
        this.handleAuthSuccess(message);
        break;
        
      case 'auth:failed':
        this.handleAuthFailed(message);
        break;
        
      case 'analytics:update':
        this.handleAnalyticsUpdate(message);
        break;
        
      case 'request:started':
        this.handleRequestEvent(message, 'started');
        break;
        
      case 'request:completed':
        this.handleRequestEvent(message, 'completed');
        break;
        
      case 'request:failed':
        this.handleRequestEvent(message, 'failed');
        break;
        
      case 'alert':
        this.handleAlert(message);
        break;
        
      case 'health:alert':
        this.handleHealthAlert(message);
        break;
        
      case 'pool:update':
        this.handlePoolUpdate(message);
        break;
        
      case 'salesforce:query':
        this.handleSalesforceActivity(message);
        break;
        
      case 'error':
        this.handleError(message);
        break;
        
      default:
        console.log('Unknown message type:', message.type);
    }
  }
  
  authenticate(token) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        type: 'auth',
        token: token
      }));
    }
  }
  
  subscribeToUpdates() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      // Subscribe to analytics updates
      this.ws.send(JSON.stringify({
        type: 'analytics:subscribe',
        metricsType: 'dashboard',
        interval: 5000
      }));
      
      // Subscribe to system alerts
      this.ws.send(JSON.stringify({
        type: 'subscribe',
        channel: 'system:alerts'
      }));
      
      // Subscribe to performance alerts
      this.ws.send(JSON.stringify({
        type: 'subscribe',
        channel: 'performance:alerts'
      }));
    }
  }
  
  handleConnectionEstablished(message) {
    console.log('Connection established:', message.connectionId);
  }
  
  handleAuthSuccess(message) {
    console.log('Authentication successful');
    this.showAlert('success', 'Authentication successful');
    
    // Update org selector if available
    if (message.orgId) {
      this.updateOrgSelector(message.orgId);
    }
  }
  
  handleAuthFailed(message) {
    console.error('Authentication failed');
    this.showAlert('error', 'Authentication failed. Some features may be limited.');
  }
  
  handleAnalyticsUpdate(message) {
    if (message.metricsType === 'dashboard') {
      this.updateDashboardMetrics(message.data);
    }
  }
  
  handleRequestEvent(message, eventType) {
    if (!this.isPaused) {
      this.addActivityItem({
        type: 'request',
        subtype: eventType,
        message: message,
        timestamp: message.timestamp
      });
    }
    
    // Update real-time metrics
    this.updateRequestMetrics(message, eventType);
  }
  
  handleAlert(message) {
    this.showAlert(message.severity || 'info', message.message || message.title);
    
    if (!this.isPaused) {
      this.addActivityItem({
        type: 'alert',
        severity: message.severity,
        message: message,
        timestamp: message.timestamp
      });
    }
  }
  
  handleHealthAlert(message) {
    this.updateServiceHealth(message.service, message.status, message.details);
    
    if (message.severity === 'critical') {
      this.showAlert('error', `Service ${message.service} is unhealthy`);
    }
  }
  
  handlePoolUpdate(message) {
    this.updateConnectionStats(message);
  }
  
  handleSalesforceActivity(message) {
    if (!this.isPaused) {
      this.addActivityItem({
        type: 'salesforce',
        subtype: 'query',
        message: message,
        timestamp: message.timestamp
      });
    }
  }
  
  handleError(message) {
    console.error('WebSocket error:', message.error);
    this.showAlert('error', message.error);
  }
  
  updateConnectionStatus(status, text) {
    const indicator = document.getElementById('connection-indicator');
    const textElement = document.getElementById('connection-text');
    
    indicator.className = `status-indicator ${status}`;
    textElement.textContent = text;
  }
  
  updateDashboardMetrics(data) {
    // System metrics
    if (data.system) {
      document.getElementById('system-uptime').textContent = this.formatUptime(data.system.uptime);
      document.getElementById('memory-usage').textContent = `${data.system.memoryUsageMB}MB`;
      document.getElementById('active-connections').textContent = data.system.activeConnections || 0;
    }
    
    // Request metrics
    if (data.requests) {
      document.getElementById('total-requests').textContent = data.requests.total || 0;
      document.getElementById('success-rate').textContent = `${(data.requests.successRate || 0).toFixed(1)}%`;
      document.getElementById('avg-response-time').textContent = `${(data.requests.avgResponseTime || 0).toFixed(0)}ms`;
    }
    
    // Salesforce metrics
    if (data.salesforce) {
      document.getElementById('sf-api-calls').textContent = data.salesforce.apiCallsUsed || 0;
      document.getElementById('sf-cache-rate').textContent = `${(data.salesforce.cacheHitRate * 100 || 0).toFixed(1)}%`;
      document.getElementById('sf-active-orgs').textContent = data.salesforce.activeOrgs || 0;
    }
    
    // Cache metrics
    if (data.cache) {
      document.getElementById('cache-hit-rate').textContent = `${(data.cache.hitRate * 100 || 0).toFixed(1)}%`;
      document.getElementById('cache-operations').textContent = data.cache.operations || 0;
      document.getElementById('cache-memory').textContent = data.cache.memoryUsed || '--';
    }
    
    // Update charts
    this.charts.updateCharts(data);
  }
  
  addActivityItem(item) {
    this.activityBuffer.push(item);
    
    // Limit buffer size
    if (this.activityBuffer.length > this.maxActivityItems) {
      this.activityBuffer.shift();
    }
    
    this.renderActivityFeed();
  }
  
  renderActivityFeed() {
    const feed = document.getElementById('activity-feed');
    feed.innerHTML = '';
    
    this.activityBuffer.slice(-20).reverse().forEach(item => {
      const element = this.createActivityElement(item);
      feed.appendChild(element);
    });
  }
  
  createActivityElement(item) {
    const div = document.createElement('div');
    div.className = `activity-item ${item.type} ${item.subtype || ''}`;
    
    const icon = this.getActivityIcon(item);
    const time = new Date(item.timestamp).toLocaleTimeString();
    const message = this.getActivityMessage(item);
    
    div.innerHTML = `
      <div class="activity-icon">${icon}</div>
      <div class="activity-content">
        <div class="activity-message">${message}</div>
        <div class="activity-time">${time}</div>
      </div>
    `;
    
    return div;
  }
  
  getActivityIcon(item) {
    const icons = {
      request: {
        started: '<i class="fas fa-play text-blue"></i>',
        completed: '<i class="fas fa-check text-green"></i>',
        failed: '<i class="fas fa-exclamation-triangle text-red"></i>'
      },
      salesforce: {
        query: '<i class="fas fa-cloud text-blue"></i>'
      },
      alert: {
        info: '<i class="fas fa-info-circle text-blue"></i>',
        warning: '<i class="fas fa-exclamation-triangle text-yellow"></i>',
        error: '<i class="fas fa-exclamation-circle text-red"></i>',
        critical: '<i class="fas fa-times-circle text-red"></i>'
      }
    };
    
    return icons[item.type]?.[item.subtype || item.severity] || '<i class="fas fa-circle"></i>';
  }
  
  getActivityMessage(item) {
    switch (item.type) {
      case 'request':
        return `Request ${item.subtype}: ${item.message.endpoint || item.message.requestId}`;
      case 'salesforce':
        return `Salesforce query: ${item.message.recordCount} records`;
      case 'alert':
        return item.message.message || item.message.title;
      default:
        return JSON.stringify(item.message);
    }
  }
  
  showAlert(type, message) {
    const banner = document.getElementById('alert-banner');
    const icon = document.querySelector('.alert-icon');
    const messageEl = document.querySelector('.alert-message');
    
    banner.className = `alert-banner ${type}`;
    messageEl.textContent = message;
    
    const icons = {
      success: 'fas fa-check-circle',
      warning: 'fas fa-exclamation-triangle',
      error: 'fas fa-exclamation-circle',
      info: 'fas fa-info-circle'
    };
    
    icon.className = `alert-icon ${icons[type]}`;
    banner.classList.remove('hidden');
    
    // Auto-hide after 5 seconds for non-error alerts
    if (type !== 'error') {
      setTimeout(() => {
        this.hideAlert();
      }, 5000);
    }
  }
  
  hideAlert() {
    document.getElementById('alert-banner').classList.add('hidden');
  }
  
  showLoading(show) {
    const overlay = document.getElementById('loading-overlay');
    overlay.style.display = show ? 'flex' : 'none';
  }
  
  toggleActivityPause() {
    this.isPaused = !this.isPaused;
    const btn = document.getElementById('pause-activity');
    const icon = btn.querySelector('i');
    
    if (this.isPaused) {
      icon.className = 'fas fa-play';
      btn.innerHTML = '<i class="fas fa-play"></i> Resume';
    } else {
      icon.className = 'fas fa-pause';
      btn.innerHTML = '<i class="fas fa-pause"></i> Pause';
    }
  }
  
  clearActivity() {
    this.activityBuffer = [];
    this.renderActivityFeed();
  }
  
  refreshDashboard() {
    window.location.reload();
  }
  
  formatUptime(seconds) {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    
    if (days > 0) {
      return `${days}d ${hours}h ${minutes}m`;
    } else if (hours > 0) {
      return `${hours}h ${minutes}m`;
    } else {
      return `${minutes}m`;
    }
  }
  
  startPeriodicUpdates() {
    // Request health updates every 30 seconds
    setInterval(() => {
      if (this.isConnected) {
        this.requestHealthUpdate();
      }
    }, 30000);
  }
  
  requestHealthUpdate() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        type: 'request:health_update'
      }));
    }
  }
}

// Initialize dashboard when page loads
document.addEventListener('DOMContentLoaded', () => {
  window.servientDashboard = new ServientDashboard();
});