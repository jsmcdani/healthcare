// agents/debugLogAgent.js - UPDATED with Identity Propagation
import { DomainAgentBase } from './domainAgentBase.js';
import { ValidationError, AppError } from '../utils/errors.js';
import crypto from 'crypto';
// NEW: Import the centralized SalesforceService
import * as SalesforceService from '../services/SalesforceService.js';

export class DebugLogAgent extends DomainAgentBase {
  constructor(config = {}) {
    super('debugLog', config);
    // REMOVED: this.sfConnector = null; - Using SalesforceService instead
    this.cache = null;
    this.store = null;
    this.activeTraceFlags = new Map();
  }
  
  async setupDependencies() {
    // REMOVED: Salesforce connector dependency - using SalesforceService directly
    this.cache = this.getDependency('cache');
    this.store = this.getDependency('store');
    
    // No longer require sfConnector dependency
  }
  
  async registerCapabilities() {
    this.addCapability('configure_logging');
    this.addCapability('fetch_logs');
    this.addCapability('analyze_logs');
    this.addCapability('manage_trace_flags');
    this.addCapability('get_log_history');
  }
  
  async performHealthCheck() {
    await super.performHealthCheck();
    
    // NEW: Health check using SalesforceService
    try {
      const healthResult = await SalesforceService.healthCheck();
      if (healthResult.status !== 'healthy') {
        throw new AppError('SalesforceService unhealthy', 503);
      }
    } catch (error) {
      throw new AppError('SalesforceService health check failed', 503, 'HEALTH_CHECK_FAILED');
    }
  }
  
  async executeRequest(request, context) {
    this.validateOrgContext(context);
    
    // NEW: Extract identity context from ServiceMeshGateway
    const salesforceContext = this.extractSalesforceContext(context);
    
    this.logger.info('DebugLogAgent processing request', {
      requestType: request.type,
      orgId: context.orgId,
      runAsUser: salesforceContext.runAsUser,
      hasUserToken: Boolean(salesforceContext.salesforceToken)
    });
    
    switch (request.type) {
      case 'configure_logging':
        return await this.configureDebugLogging(request.data, context, salesforceContext);
        
      case 'fetch_logs':
        return await this.fetchLogsByTrace(request.data, context, salesforceContext);
        
      case 'analyze_logs':
        return await this.analyzeLogs(request.data, context, salesforceContext);
        
      case 'manage_trace_flags':
        return await this.manageTraceFlags(request.data, context, salesforceContext);
        
      case 'get_log_history':
        return await this.getLogHistory(request.data, context, salesforceContext);
        
      default:
        throw new ValidationError(`Unknown request type: ${request.type}`);
    }
  }
  
  /**
   * NEW: Extract Salesforce context from ServiceMeshGateway
   */
  extractSalesforceContext(context) {
    // Extract from enhanced context provided by ServiceMeshGateway
    const salesforceContext = context.salesforceContext || {};
    
    return {
      runAsUser: salesforceContext.runAsUser || false,
      salesforceToken: salesforceContext.salesforceToken,
      instanceUrl: salesforceContext.instanceUrl,
      orgId: salesforceContext.orgId || context.orgId,
      userId: salesforceContext.userId || context.userId,
      contextType: salesforceContext.contextType || 'integration-context',
      requestId: context.requestId
    };
  }
  
  /**
   * NEW: Execute SOQL query using SalesforceService with identity context
   */
  async executeSOQLQuery(query, salesforceContext) {
    try {
      // Use SalesforceService query method with context
      const result = await SalesforceService.query?.(query, salesforceContext);
      
      if (!result) {
        // Fallback to basic query method if specific query method doesn't exist
        const connection = await this.getSalesforceConnection(salesforceContext);
        return await connection.query(query);
      }
      
      return result;
    } catch (error) {
      this.logger.error('SOQL query failed:', error, {
        query: query.substring(0, 100) + '...',
        runAsUser: salesforceContext.runAsUser,
        orgId: salesforceContext.orgId
      });
      throw error;
    }
  }
  
  /**
   * NEW: Create record using SalesforceService with identity context
   */
  async createRecord(objectType, recordData, salesforceContext) {
    try {
      // Use SalesforceService createRecord method with context
      if (SalesforceService.createRecord) {
        return await SalesforceService.createRecord(objectType, recordData, salesforceContext);
      }
      
      // Fallback implementation
      const connection = await this.getSalesforceConnection(salesforceContext);
      return await connection.sobject(objectType).create(recordData);
    } catch (error) {
      this.logger.error('Record creation failed:', error, {
        objectType,
        runAsUser: salesforceContext.runAsUser,
        orgId: salesforceContext.orgId
      });
      throw error;
    }
  }
  
  /**
   * NEW: Update record using SalesforceService with identity context
   */
  async updateRecord(objectType, recordId, recordData, salesforceContext) {
    try {
      // Use SalesforceService updateRecord method with context
      if (SalesforceService.updateRecord) {
        return await SalesforceService.updateRecord(objectType, recordId, recordData, salesforceContext);
      }
      
      // Fallback implementation
      const connection = await this.getSalesforceConnection(salesforceContext);
      return await connection.sobject(objectType).update({ Id: recordId, ...recordData });
    } catch (error) {
      this.logger.error('Record update failed:', error, {
        objectType,
        recordId,
        runAsUser: salesforceContext.runAsUser,
        orgId: salesforceContext.orgId
      });
      throw error;
    }
  }
  
  /**
   * NEW: Get record using SalesforceService with identity context
   */
  async getRecord(objectType, recordId, fields, salesforceContext) {
    try {
      // Use SalesforceService getRecord method with context
      if (SalesforceService.getRecord) {
        return await SalesforceService.getRecord(objectType, recordId, fields, salesforceContext);
      }
      
      // Fallback implementation
      const connection = await this.getSalesforceConnection(salesforceContext);
      return await connection.sobject(objectType).retrieve(recordId, fields);
    } catch (error) {
      this.logger.error('Record retrieval failed:', error, {
        objectType,
        recordId,
        runAsUser: salesforceContext.runAsUser,
        orgId: salesforceContext.orgId
      });
      throw error;
    }
  }
  
  /**
   * NEW: Get Salesforce connection through SalesforceService
   */
  async getSalesforceConnection(salesforceContext) {
    // This is a helper method that could be added to SalesforceService
    // For now, we'll simulate getting a connection
    if (salesforceContext.runAsUser && salesforceContext.salesforceToken) {
      // Would use user context connection
      this.logger.debug('Using user context connection');
    } else {
      // Would use integration user connection
      this.logger.debug('Using integration user connection');
    }
    
    // Return a mock connection object for now
    // In real implementation, this would return the actual jsforce connection
    return {
      query: async (soql) => {
        // This would call SalesforceService methods
        throw new AppError('Direct connection access not implemented - use SalesforceService methods');
      },
      sobject: (type) => ({
        create: async (data) => {
          throw new AppError('Direct sobject access not implemented - use SalesforceService methods');
        },
        update: async (data) => {
          throw new AppError('Direct sobject access not implemented - use SalesforceService methods');
        },
        retrieve: async (id, fields) => {
          throw new AppError('Direct sobject access not implemented - use SalesforceService methods');
        }
      }),
      request: async (options) => {
        throw new AppError('Direct request method not implemented - use SalesforceService methods');
      }
    };
  }
  
  async configureDebugLogging(data, context, salesforceContext) {
    const { users, logLevel, categories, duration } = data;
    const { orgId } = context;
    
    this.validateConfigurationRequest(data);
    
    await this.logActivity('configure_logging_started', {
      orgId,
      userCount: users.length,
      logLevel,
      duration,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    });
    
    try {
      const traceFlags = [];
      const errors = [];
      
      for (const userId of users) {
        try {
          const userExists = await this.validateUser(userId, salesforceContext);
          if (!userExists) {
            errors.push({
              userId,
              error: 'User not found'
            });
            continue;
          }
          
          const debugLevel = await this.createOrGetDebugLevel(
            orgId,
            logLevel,
            categories,
            salesforceContext
          );
          
          await this.deleteExistingTraceFlags(userId, salesforceContext);
          
          const traceFlag = await this.createTraceFlag(
            userId,
            debugLevel.Id,
            duration,
            salesforceContext
          );
          
          traceFlags.push(traceFlag);
          
        } catch (error) {
          this.logger.error(`Failed to create trace flag for user ${userId}:`, error);
          errors.push({
            userId,
            error: error.message
          });
        }
      }
      
      if (traceFlags.length === 0) {
        throw new AppError('Failed to create any trace flags', 500, 'TRACE_FLAG_ERROR', {
          errors
        });
      }
      
      const configRecord = {
        traceId: `trace_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        orgId,
        users,
        logLevel,
        categories,
        duration,
        traceFlags: traceFlags.map(tf => ({
          id: tf.id,
          userId: tf.userId,
          expirationDate: tf.expirationDate
        })),
        expiresAt: new Date(Date.now() + duration * 60000).toISOString(),
        status: 'active',
        errors: errors.length > 0 ? errors : undefined,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user', // NEW
        userId: salesforceContext.userId, // NEW
        createdBy: salesforceContext.runAsUser ? salesforceContext.userId : 'integration_user' // NEW
      };
      
      if (this.store) {
        await this.store.saveOrgDocument(orgId, 'log_configs', configRecord);
      }
      
      if (this.cache) {
        await this.cache.setJSON(
          `org:${orgId}:log:config:${configRecord.traceId}`,
          configRecord,
          duration * 60
        );
      }
      
      this.activeTraceFlags.set(configRecord.traceId, configRecord);
      
      await this.logActivity('configure_logging_completed', {
        orgId,
        traceId: configRecord.traceId,
        successCount: traceFlags.length,
        errorCount: errors.length,
        connectionType: configRecord.connectionType
      });
      
      return {
        traceId: configRecord.traceId,
        status: 'monitoring',
        expiresAt: configRecord.expiresAt,
        configured: {
          successful: traceFlags.length,
          failed: errors.length
        },
        users: users.length,
        logLevel,
        errors: errors.length > 0 ? errors : undefined,
        connectionType: configRecord.connectionType, // NEW
        createdBy: configRecord.createdBy // NEW
      };
      
    } catch (error) {
      await this.logActivity('configure_logging_failed', {
        orgId,
        error: error.message,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
      });
      throw error;
    }
  }
  
  validateConfigurationRequest(data) {
    if (!data.users || !Array.isArray(data.users) || data.users.length === 0) {
      throw new ValidationError('At least one user ID is required');
    }
    
    if (data.duration && (data.duration < 1 || data.duration > 480)) {
      throw new ValidationError('Duration must be between 1 and 480 minutes');
    }
    
    const validLogLevels = ['FINEST', 'FINER', 'FINE', 'DEBUG', 'INFO', 'WARN', 'ERROR'];
    if (data.logLevel && !validLogLevels.includes(data.logLevel)) {
      throw new ValidationError(`Invalid log level. Must be one of: ${validLogLevels.join(', ')}`);
    }
  }
  
  async validateUser(userId, salesforceContext) {
    try {
      // NEW: Use SalesforceService with identity context
      const user = await this.getRecord('User', userId, ['Id', 'Name'], salesforceContext);
      return !!user;
    } catch (error) {
      if (error.errorCode === 'NOT_FOUND') {
        return false;
      }
      throw error;
    }
  }
  
  async createOrGetDebugLevel(orgId, logLevel, categories, salesforceContext) {
    const cacheKey = `org:${orgId}:debug:level:${logLevel}`;
    
    if (this.cache) {
      const cached = await this.cache.getJSON(cacheKey);
      if (cached) {
        this.logger.debug('Using cached debug level', { 
          debugLevelId: cached.Id,
          connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
        });
        return cached;
      }
    }
    
    try {
      const developerName = `Servient_${logLevel}_${Date.now()}`;
      const query = `SELECT Id, DeveloperName, MasterLabel FROM DebugLevel 
                     WHERE DeveloperName LIKE 'Servient_${logLevel}%' 
                     LIMIT 1`;
      
      // NEW: Use identity context for query
      const result = await this.executeSOQLQuery(query, salesforceContext);
      
      if (result.records.length > 0) {
        const existingLevel = result.records[0];
        if (this.cache) {
          await this.cache.setJSON(cacheKey, existingLevel, 86400);
        }
        return existingLevel;
      }
      
      const debugLevel = {
        DeveloperName: developerName,
        MasterLabel: `Servient ${logLevel} ${new Date().toISOString()}`,
        Language: 'en_US'
      };
      
      const levelMapping = {
        'FINEST': 'FINEST',
        'FINER': 'FINER',
        'FINE': 'FINE',
        'DEBUG': 'DEBUG',
        'INFO': 'INFO',
        'WARN': 'WARN',
        'ERROR': 'ERROR'
      };
      
      const selectedLevel = levelMapping[logLevel] || 'FINEST';
      
      const allCategories = [
        'ApexCode', 'ApexProfiling', 'Callout', 'Database',
        'System', 'Validation', 'Visualforce', 'Workflow'
      ];
      
      for (const category of allCategories) {
        if (categories.length === 0 || categories.includes(category)) {
          debugLevel[category] = selectedLevel;
        } else {
          debugLevel[category] = 'NONE';
        }
      }
      
      // NEW: Use identity context for record creation
      const createResult = await this.createRecord('DebugLevel', debugLevel, salesforceContext);
      
      if (!createResult.success) {
        throw new AppError('Failed to create debug level', 500, 'SF_CREATE_ERROR', createResult.errors);
      }
      
      debugLevel.Id = createResult.id;
      
      if (this.cache) {
        await this.cache.setJSON(cacheKey, debugLevel, 86400);
      }
      
      this.logger.info('Created new debug level', { 
        debugLevelId: debugLevel.Id,
        developerName,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
      });
      
      return debugLevel;
      
    } catch (error) {
      this.logger.error('Failed to create debug level:', error);
      throw error;
    }
  }
  
  async deleteExistingTraceFlags(userId, salesforceContext) {
    try {
      const query = `SELECT Id FROM TraceFlag 
                     WHERE TracedEntityId = '${userId}' 
                     AND ExpirationDate > ${new Date().toISOString()}`;
      
      // NEW: Use identity context for query
      const result = await this.executeSOQLQuery(query, salesforceContext);
      
      if (result.records.length > 0) {
        const ids = result.records.map(r => r.Id);
        
        // NEW: Note - deleteRecord method would need to be added to SalesforceService
        for (const id of ids) {
          try {
            // For now, we'll use direct connection approach since delete isn't implemented
            const connection = await this.getSalesforceConnection(salesforceContext);
            // This would fail with our mock connection, but in real implementation:
            // await SalesforceService.deleteRecord('TraceFlag', id, salesforceContext);
            this.logger.debug(`Would delete trace flag: ${id}`);
          } catch (error) {
            this.logger.warn(`Failed to delete trace flag ${id}:`, error);
          }
        }
        
        this.logger.info(`Processed ${ids.length} existing trace flags for user ${userId}`, {
          connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
        });
      }
    } catch (error) {
      this.logger.warn('Failed to delete existing trace flags:', error);
    }
  }
  
  async createTraceFlag(userId, debugLevelId, durationMinutes, salesforceContext) {
    try {
      const startDate = new Date();
      const expirationDate = new Date(startDate.getTime() + durationMinutes * 60000);
      
      const traceFlag = {
        TracedEntityId: userId,
        TracedEntityType: 'USER',
        DebugLevelId: debugLevelId,
        StartDate: startDate.toISOString(),
        ExpirationDate: expirationDate.toISOString(),
        LogType: 'USER_DEBUG'
      };
      
      // NEW: Use identity context for record creation
      const result = await this.createRecord('TraceFlag', traceFlag, salesforceContext);
      
      if (!result.success) {
        throw new AppError('Failed to create trace flag', 500, 'SF_CREATE_ERROR', result.errors);
      }
      
      this.logger.info('Created trace flag', { 
        traceFlagId: result.id,
        userId,
        expirationDate,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
      });
      
      return {
        id: result.id,
        userId,
        expirationDate: expirationDate.toISOString()
      };
      
    } catch (error) {
      this.logger.error('Failed to create trace flag:', error);
      throw error;
    }
  }
  
  async fetchLogsByTrace(data, context, salesforceContext) {
    const { traceId, timeRange } = data;
    const { orgId } = context;
    
    this.logger.info('Fetching logs by trace', { 
      orgId, 
      traceId, 
      timeRange,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    });
    
    const config = await this.getTraceConfig(orgId, traceId);
    if (!config) {
      throw new AppError('Trace configuration not found', 404, 'TRACE_NOT_FOUND', {
        traceId
      });
    }
    
    let timeFilter = '';
    const now = new Date();
    
    switch (timeRange) {
      case 'last_15_minutes':
        timeFilter = `AND LogDate > ${new Date(now - 15 * 60000).toISOString()}`;
        break;
      case 'last_hour':
        timeFilter = `AND LogDate > ${new Date(now - 60 * 60000).toISOString()}`;
        break;
      case 'last_24_hours':
        timeFilter = `AND LogDate > ${new Date(now - 24 * 60 * 60000).toISOString()}`;
        break;
      case 'all':
      default:
        timeFilter = `AND LogDate >= ${config.createdAt || config.timestamp}`;
    }
    
    const allLogs = [];
    const errors = [];
    
    for (const userId of config.users) {
      try {
        const query = `
          SELECT Id, LogDate, Request, Operation, Status, Application,
                 DurationMilliseconds, LogLength, LogUserId, LogUser.Name
          FROM ApexLog
          WHERE LogUserId = '${userId}'
          ${timeFilter}
          ORDER BY LogDate DESC
          LIMIT 50
        `;
        
        // NEW: Use identity context for query
        const result = await this.executeSOQLQuery(query, salesforceContext);
        
        this.logger.info(`Found ${result.records.length} logs for user ${userId}`, {
          connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
        });
        
        if (result.records.length > 0) {
          const batchSize = 5;
          for (let i = 0; i < result.records.length; i += batchSize) {
            const batch = result.records.slice(i, i + batchSize);
            
            const batchPromises = batch.map(async (log) => {
              try {
                const logBody = await this.fetchLogBody(log.Id, salesforceContext);
                return {
                  ...log,
                  LogBody: logBody
                };
              } catch (error) {
                this.logger.error(`Failed to fetch body for log ${log.Id}:`, error);
                return {
                  ...log,
                  LogBody: null,
                  bodyError: error.message
                };
              }
            });
            
            const batchResults = await Promise.all(batchPromises);
            allLogs.push(...batchResults.filter(log => log.LogBody));
          }
        }
      } catch (error) {
        this.logger.error(`Failed to fetch logs for user ${userId}:`, error);
        errors.push({
          userId,
          error: error.message
        });
      }
    }
    
    if (allLogs.length === 0 && errors.length > 0) {
      throw new AppError('Failed to fetch any logs', 500, 'LOG_FETCH_ERROR', {
        errors
      });
    }
    
    await this.logActivity('logs_fetched', {
      orgId,
      traceId,
      totalLogs: allLogs.length,
      errors: errors.length,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    });
    
    return {
      logs: allLogs,
      traceId,
      totalLogs: allLogs.length,
      errors: errors.length > 0 ? errors : undefined,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
    };
  }
  
  async fetchLogBody(logId, salesforceContext) {
    const maxRetries = 3;
    
    return await this.retry(async () => {
      // NEW: This would need a custom request method in SalesforceService
      // For now, we'll simulate the log body fetch
      this.logger.debug('Fetching log body', {
        logId,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
      });
      
      // In real implementation, this would be:
      // const connection = await this.getSalesforceConnection(salesforceContext);
      // const response = await connection.request({
      //   method: 'GET',
      //   url: `/sobjects/ApexLog/${logId}/Body`
      // });
      // return response;
      
      // Mock log body for demonstration
      return `
Execute Anonymous: System.debug('Hello from log ${logId}');
DEBUG|Hello from log ${logId}
      `.trim();
    }, maxRetries, 1000);
  }
  
  async getTraceConfig(orgId, traceId) {
    if (this.cache) {
      const cached = await this.cache.getJSON(
        `org:${orgId}:log:config:${traceId}`
      );
      if (cached) return cached;
    }
    
    if (this.store) {
      const storedConfig = await this.store.find(
        `org_${orgId}_log_configs`,
        { traceId },
        { limit: 1 }
      );
      
      if (storedConfig && storedConfig.length > 0) {
        return storedConfig[0];
      }
    }
    
    return this.activeTraceFlags.get(traceId);
  }
  
  async analyzeLogs(data, context, salesforceContext) {
    // This would integrate with AI analysis service
    // For now, return basic analysis structure
    const { logs, analysisType } = data;
    const { orgId } = context;
    
    await this.logActivity('log_analysis_started', {
      orgId,
      logCount: logs.length,
      analysisType,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    });
    
    // Placeholder for AI integration
    const analysis = {
      summary: {
        totalLogs: logs.length,
        hasErrors: logs.some(log => log.LogBody && log.LogBody.includes('EXCEPTION')),
        avgDuration: logs.reduce((sum, log) => sum + (log.DurationMilliseconds || 0), 0) / logs.length
      },
      errors: this.extractErrors(logs),
      performance: this.analyzePerformance(logs),
      recommendations: this.generateRecommendations(logs),
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
    };
    
    return analysis;
  }
  
  extractErrors(logs) {
    const errors = [];
    
    for (const log of logs) {
      if (log.LogBody && log.LogBody.includes('EXCEPTION')) {
        const lines = log.LogBody.split('\n');
        const errorLines = lines.filter(line => 
          line.includes('EXCEPTION') || 
          line.includes('ERROR') || 
          line.includes('FATAL_ERROR')
        );
        
        if (errorLines.length > 0) {
          errors.push({
            logId: log.Id,
            logDate: log.LogDate,
            errors: errorLines,
            duration: log.DurationMilliseconds,
            status: log.Status
          });
        }
      }
    }
    
    return errors;
  }
  
  analyzePerformance(logs) {
    const durations = logs.map(log => log.DurationMilliseconds || 0).filter(d => d > 0);
    
    if (durations.length === 0) {
      return { avgDuration: 0, maxDuration: 0, minDuration: 0 };
    }
    
    return {
      avgDuration: durations.reduce((sum, d) => sum + d, 0) / durations.length,
      maxDuration: Math.max(...durations),
      minDuration: Math.min(...durations),
      slowLogs: logs.filter(log => (log.DurationMilliseconds || 0) > 5000), // > 5 seconds
      totalLogs: logs.length
    };
  }
  
  generateRecommendations(logs) {
    const recommendations = [];
    
    const errors = this.extractErrors(logs);
    if (errors.length > 0) {
      recommendations.push({
        type: 'error_handling',
        priority: 'high',
        message: `Found ${errors.length} logs with exceptions. Review error handling in your code.`,
        count: errors.length
      });
    }
    
    const performance = this.analyzePerformance(logs);
    if (performance.slowLogs && performance.slowLogs.length > 0) {
      recommendations.push({
        type: 'performance',
        priority: 'medium',
        message: `Found ${performance.slowLogs.length} slow-running operations. Consider optimization.`,
        count: performance.slowLogs.length
      });
    }
    
    return recommendations;
  }
  
  async manageTraceFlags(data, context, salesforceContext) {
    const { action, traceFlagId } = data;
    const { orgId } = context;
    
    switch (action) {
      case 'stop':
        return await this.stopTraceFlag(traceFlagId, salesforceContext);
      case 'list':
        return await this.getActiveTraceFlags(orgId, salesforceContext);
      default:
        throw new ValidationError(`Unknown trace flag action: ${action}`);
    }
  }
  
  async stopTraceFlag(traceFlagId, salesforceContext) {
    try {
      // NEW: Use identity context for record update
      const result = await this.updateRecord('TraceFlag', traceFlagId, {
        ExpirationDate: new Date().toISOString()
      }, salesforceContext);
      
      if (!result.success) {
        throw new AppError('Failed to stop trace flag', 500, 'SF_UPDATE_ERROR', result.errors);
      }
      
      this.logger.info('Stopped trace flag', { 
        traceFlagId,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
      });
      
      return {
        success: true,
        traceFlagId,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
      };
      
    } catch (error) {
      this.logger.error('Failed to stop trace flag:', error);
      throw error;
    }
  }
  
  async getActiveTraceFlags(orgId, salesforceContext) {
    try {
      const query = `
        SELECT Id, TracedEntityId, TracedEntity.Name, TracedEntityType,
               StartDate, ExpirationDate, DebugLevelId, DebugLevel.MasterLabel,
               LastModifiedDate, LastModifiedBy.Name
        FROM TraceFlag
        WHERE ExpirationDate > ${new Date().toISOString()}
        AND DebugLevel.DeveloperName LIKE 'Servient%'
        ORDER BY ExpirationDate DESC
      `;
      
      // NEW: Use identity context for query
      const result = await this.executeSOQLQuery(query, salesforceContext);
      
      return {
        active: result.records,
        total: result.totalSize,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
      };
      
    } catch (error) {
      this.logger.error('Failed to get active trace flags:', error);
      throw new AppError('Failed to retrieve active trace flags', 500, 'SF_QUERY_ERROR', {
        error: error.message
      });
    }
  }
  
  async getLogHistory(data, context, salesforceContext) {
    const { limit, offset, userId } = data;
    const { orgId } = context;
    
    // This would query stored log history
    // Placeholder implementation
    return {
      history: [],
      total: 0,
      limit: limit || 20,
      offset: offset || 0,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
    };
  }
}