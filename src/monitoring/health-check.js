// src/monitoring/health-check.js
import { Logger } from '../utils/logger.js';
import { ServiceUnavailableError } from '../utils/errors.js';

export class HealthCheck {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('HealthCheck');
    this.services = new Map();
    this.healthStatus = {
      status: 'unknown',
      timestamp: null,
      services: {},
      metrics: {},
      uptime: 0
    };
    this.startTime = Date.now();
    this.checkInterval = null;
  }
  
  // Register a service for health monitoring
  registerService(name, checkFunction, config = {}) {
    this.services.set(name, {
      name,
      checkFunction,
      config: {
        timeout: config.timeout || 5000,
        critical: config.critical !== false, // Default to critical
        ...config
      },
      lastCheck: null,
      status: 'unknown'
    });
    
    this.logger.info(`Registered health check for service: ${name}`);
  }
  
  // Start periodic health checks
  startMonitoring(intervalMs = 30000) {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
    }
    
    this.checkInterval = setInterval(() => {
      this.performHealthCheck().catch(error => {
        this.logger.error('Health check failed:', error);
      });
    }, intervalMs);
    
    // Perform initial check
    this.performHealthCheck();
    
    this.logger.info(`Health monitoring started (interval: ${intervalMs}ms)`);
  }
  
  // Stop health monitoring
  stopMonitoring() {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
      this.logger.info('Health monitoring stopped');
    }
  }
  
  // Perform health check on all services
  async performHealthCheck() {
    const timestamp = new Date().toISOString();
    const uptime = Date.now() - this.startTime;
    
    this.logger.debug('Performing health check...');
    
    const serviceResults = {};
    let overallStatus = 'healthy';
    
    // Check each registered service
    for (const [serviceName, serviceConfig] of this.services) {
      try {
        const result = await this.checkService(serviceName, serviceConfig);
        serviceResults[serviceName] = result;
        
        if (result.status === 'unhealthy' && serviceConfig.config.critical) {
          overallStatus = 'unhealthy';
        } else if (result.status === 'degraded' && overallStatus === 'healthy') {
          overallStatus = 'degraded';
        }
      } catch (error) {
        this.logger.error(`Health check failed for ${serviceName}:`, error);
        serviceResults[serviceName] = {
          status: 'unhealthy',
          error: error.message,
          timestamp
        };
        
        if (serviceConfig.config.critical) {
          overallStatus = 'unhealthy';
        }
      }
    }
    
    // Update health status
    this.healthStatus = {
      status: overallStatus,
      timestamp,
      services: serviceResults,
      metrics: await this.collectMetrics(),
      uptime
    };
    
    this.logger.info(`Health check completed: ${overallStatus}`, {
      services: Object.keys(serviceResults).length,
      uptime: Math.round(uptime / 1000)
    });
    
    return this.healthStatus;
  }
  
  // Check individual service
  async checkService(serviceName, serviceConfig) {
    const startTime = Date.now();
    
    try {
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
          reject(new Error(`Health check timeout for ${serviceName}`));
        }, serviceConfig.config.timeout);
      });
      
      const checkResult = await Promise.race([
        serviceConfig.checkFunction(),
        timeoutPromise
      ]);
      
      const duration = Date.now() - startTime;
      
      const result = {
        status: checkResult.status || 'healthy',
        duration,
        timestamp: new Date().toISOString(),
        details: checkResult.details || {}
      };
      
      if (checkResult.message) {
        result.message = checkResult.message;
      }
      
      serviceConfig.lastCheck = result;
      serviceConfig.status = result.status;
      
      return result;
      
    } catch (error) {
      const duration = Date.now() - startTime;
      
      const result = {
        status: 'unhealthy',
        duration,
        timestamp: new Date().toISOString(),
        error: error.message
      };
      
      serviceConfig.lastCheck = result;
      serviceConfig.status = result.status;
      
      return result;
    }
  }
  
  // Collect system metrics
  async collectMetrics() {
    const metrics = {
      memory: process.memoryUsage(),
      cpu: process.cpuUsage(),
      uptime: process.uptime(),
      nodeVersion: process.version,
      pid: process.pid
    };
    
    // Calculate memory usage percentages
    metrics.memory.usedMB = Math.round(metrics.memory.rss / 1024 / 1024);
    metrics.memory.heapUsedMB = Math.round(metrics.memory.heapUsed / 1024 / 1024);
    metrics.memory.heapTotalMB = Math.round(metrics.memory.heapTotal / 1024 / 1024);
    
    return metrics;
  }
  
  // Get current health status
  getHealthStatus() {
    return {
      ...this.healthStatus,
      uptime: Date.now() - this.startTime
    };
  }
  
  // Get status for specific service
  getServiceStatus(serviceName) {
    const service = this.services.get(serviceName);
    if (!service) {
      throw new Error(`Service ${serviceName} not registered`);
    }
    
    return {
      name: serviceName,
      status: service.status,
      lastCheck: service.lastCheck,
      config: service.config
    };
  }
  
  // Check if system is healthy
  isHealthy() {
    return this.healthStatus.status === 'healthy';
  }
  
  // Check if system is available (healthy or degraded)
  isAvailable() {
    return ['healthy', 'degraded'].includes(this.healthStatus.status);
  }
  
  // Get detailed health report
  getDetailedReport() {
    const report = {
      ...this.getHealthStatus(),
      services: {}
    };
    
    // Add detailed service information
    for (const [serviceName, serviceConfig] of this.services) {
      report.services[serviceName] = {
        status: serviceConfig.status,
        critical: serviceConfig.config.critical,
        lastCheck: serviceConfig.lastCheck,
        config: {
          timeout: serviceConfig.config.timeout
        }
      };
    }
    
    return report;
  }
}

// Pre-configured health checks for common services
export class CommonHealthChecks {
  static redis(redisClient) {
    return async () => {
      try {
        const start = Date.now();
        await redisClient.ping();
        const duration = Date.now() - start;
        
        const info = await redisClient.info('server');
        const memory = await redisClient.info('memory');
        
        return {
          status: 'healthy',
          details: {
            responseTime: duration,
            connected: redisClient.status === 'ready',
            serverInfo: info,
            memoryInfo: memory
          }
        };
      } catch (error) {
        return {
          status: 'unhealthy',
          details: { error: error.message }
        };
      }
    };
  }
  
  static database(dbClient) {
    return async () => {
      try {
        const start = Date.now();
        // Assuming ArangoDB client
        const result = await dbClient.version();
        const duration = Date.now() - start;
        
        return {
          status: 'healthy',
          details: {
            responseTime: duration,
            version: result.version,
            server: result.server
          }
        };
      } catch (error) {
        return {
          status: 'unhealthy',
          details: { error: error.message }
        };
      }
    };
  }
  
  static salesforce(sfConnector) {
    return async () => {
      try {
        if (!sfConnector.isAuthenticated) {
          return {
            status: 'degraded',
            message: 'Not authenticated',
            details: { authenticated: false }
          };
        }
        
        const start = Date.now();
        await sfConnector.conn.identity();
        const duration = Date.now() - start;
        
        // Get API limits
        const limits = await sfConnector.conn.limits();
        const apiRemaining = limits.DailyApiRequests?.remaining || 0;
        
        let status = 'healthy';
        if (apiRemaining < 100) {
          status = 'degraded';
        }
        
        return {
          status,
          details: {
            responseTime: duration,
            authenticated: true,
            apiCallsRemaining: apiRemaining,
            orgId: sfConnector.sessionInfo?.orgId
          }
        };
      } catch (error) {
        return {
          status: 'unhealthy',
          details: { error: error.message }
        };
      }
    };
  }
  
  static mcpConnection(mcpClient) {
    return async () => {
      try {
        const start = Date.now();
        // Check if MCP connection is responsive
        const result = await mcpClient.listTools();
        const duration = Date.now() - start;
        
        return {
          status: 'healthy',
          details: {
            responseTime: duration,
            connected: true,
            toolCount: result.tools.length
          }
        };
      } catch (error) {
        return {
          status: 'unhealthy',
          details: { error: error.message }
        };
      }
    };
  }
  
  static diskSpace() {
    return async () => {
      try {
        const fs = await import('fs/promises');
        const path = await import('path');
        
        const stats = await fs.statSync(process.cwd());
        // This is a simplified check - in production you'd use a proper disk space library
        
        return {
          status: 'healthy',
          details: {
            path: process.cwd(),
            // Add actual disk space checking logic here
          }
        };
      } catch (error) {
        return {
          status: 'unhealthy',
          details: { error: error.message }
        };
      }
    };
  }
}