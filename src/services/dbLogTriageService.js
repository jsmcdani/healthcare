// src/services/DbLogTriageService.js - Complete service using new prompt system
import { Logger } from '../utils/logger.js';
import { AppError, ValidationError } from '../utils/errors.js';
import { EventEmitter } from 'events';

export class DbLogTriageService extends EventEmitter {
  constructor(orchestrator, config = {}) {
    super();
    this.logger = new Logger('DbLogTriageService');
    this.orchestrator = orchestrator;
    this.config = {
      maxTokens: config.maxTokens || 1000,
      triageTimeout: config.triageTimeout || 30000,
      enableAudit: config.enableAudit !== false,
      enableMetrics: config.enableMetrics !== false,
      cacheTTL: config.cacheTTL || 3600,
      enableCache: config.enableCache !== false,
      ...config
    };

    // Service dependencies
    this.llmService = null;
    this.metadataService = null;
    this.auditService = null;
    this.logIngestionService = null;
    this.promptService = null;

    // Internal state
    this.triageHistory = new Map();
    this.metrics = {
      triagesPerformed: 0,
      triagesSuccessful: 0,
      triagesFailed: 0,
      averageResponseTime: 0,
      cacheHits: 0,
      cacheMisses: 0
    };
  }

  async initialize() {
    this.logger.info('Initializing DbLogTriageService');

    try {
      // Wire service dependencies
      this.llmService = this.orchestrator.llmService;
      this.metadataService = this.orchestrator.metadataService;
      this.auditService = this.orchestrator.auditService;
      this.logIngestionService = this.orchestrator.logIngestionService;
      this.promptService = this.orchestrator.promptService;

      if (!this.llmService) {
        throw new AppError('LLMService dependency required', 500, 'DEPENDENCY_ERROR');
      }

      if (!this.promptService) {
        throw new AppError('PromptService dependency required', 500, 'DEPENDENCY_ERROR');
      }

      this.logger.info('DbLogTriageService initialized successfully');

    } catch (error) {
      this.logger.error('Failed to initialize DbLogTriageService:', error);
      throw error;
    }
  }

  async triageIncident(context) {
    const { orgId, logId, flowName, triggerName, timestamp, userId, options = {} } = context;
    const startTime = Date.now();

    if (!orgId || !logId) {
      throw new ValidationError('orgId and logId are required');
    }

    try {
      this.logger.info('Starting triage', { orgId, logId, flowName, triggerName });

      // Check cache first if enabled
      const cacheKey = this.generateCacheKey(context);
      if (this.config.enableCache) {
        const cached = await this.getCachedTriage(cacheKey);
        if (cached) {
          this.metrics.cacheHits++;
          this.logger.debug('Returning cached triage result', { orgId, logId });
          return cached;
        }
        this.metrics.cacheMisses++;
      }

      // Gather context data
      const logContext = await this.gatherLogContext(orgId, logId, timestamp, options);
      const metadataContext = await this.gatherMetadataContext(orgId, options);

      // Build prompt using prompt service with new directory structure
      const promptType = options.promptType || 'standard';
      const promptResult = await this.promptService.buildPrompt('dbLogTriage', promptType, {
        logSlice: logContext.logSlice,
        flowName,
        triggerName,
        executionChain: logContext.executionChain?.join(' → ') || 'Unknown',
        recentChanges: this.formatRecentChanges(metadataContext.recentChanges),
        contextLogs: this.formatContextLogs(logContext.contextLogs),
        timestamp: new Date().toISOString(),
        orgId,
        userId,
        ...options.promptVariables
      });

      // Perform LLM analysis
      const aiResponse = await this.performLLMAnalysis(promptResult.prompt, options);

      // Parse and structure the response
      const triageResult = this.parseTriageResponse(aiResponse, context);

      // Audit if enabled
      if (this.config.enableAudit && this.auditService) {
        await this.auditTriageEvent(context, promptResult.prompt, aiResponse, triageResult);
      }

      // Cache result if enabled
      if (this.config.enableCache) {
        await this.cacheTriageResult(cacheKey, triageResult);
      }

      // Update metrics and history
      this.updateMetrics(startTime, true);
      this.triageHistory.set(logId, {
        ...triageResult,
        timestamp: new Date().toISOString(),
        responseTime: Date.now() - startTime
      });

      this.emit('triageCompleted', {
        orgId,
        logId,
        result: triageResult,
        responseTime: Date.now() - startTime
      });

      this.logger.info('Triage completed successfully', {
        orgId,
        logId,
        severity: triageResult.severity,
        confidence: triageResult.confidence,
        responseTime: Date.now() - startTime
      });

      return triageResult;

    } catch (error) {
      this.updateMetrics(startTime, false);
      this.logger.error('Triage failed', { orgId, logId, error: error.message });

      this.emit('triageFailed', {
        orgId,
        logId,
        error: error.message,
        responseTime: Date.now() - startTime
      });

      throw new AppError('Log triage failed', 500, 'DBLOG_TRIAGE_ERROR', error);
    }
  }

  async gatherLogContext(orgId, logId, timestamp, options) {
    try {
      const db = this.orchestrator.arango.db;
      
      // Get the specific log entry
      const logQuery = `
        FOR log IN logs
        FILTER log.Id == @logId AND log.orgId == @orgId
        RETURN log
      `;
      
      const logCursor = await db.query(logQuery, { logId, orgId });
      const logs = await logCursor.all();
      
      if (logs.length === 0) {
        throw new ValidationError(`Log ${logId} not found for org ${orgId}`);
      }

      const mainLog = logs[0];
      
      // Get related logs in time window
      const windowStart = new Date(timestamp.getTime() - 5 * 60 * 1000); // 5 minutes before
      const windowEnd = new Date(timestamp.getTime() + 5 * 60 * 1000);   // 5 minutes after

      const contextQuery = `
        FOR log IN logs
        FILTER log.orgId == @orgId
        AND log.StartTime >= @windowStart
        AND log.StartTime <= @windowEnd
        AND log.Id != @logId
        SORT log.StartTime ASC
        LIMIT 20
        RETURN {
          Id: log.Id,
          StartTime: log.StartTime,
          Operation: log.Operation,
          Status: log.Status,
          DurationMilliseconds: log.DurationMilliseconds,
          LogUserId: log.LogUserId
        }
      `;

      const contextCursor = await db.query(contextQuery, {
        orgId,
        logId,
        windowStart: windowStart.toISOString(),
        windowEnd: windowEnd.toISOString()
      });
      
      const contextLogs = await contextCursor.all();

      // Get execution chain if available
      const executionChain = await this.buildExecutionChain(orgId, logId, mainLog);

      return {
        mainLog,
        contextLogs,
        executionChain,
        logSlice: this.extractLogSlice(mainLog.Body, timestamp)
      };

    } catch (error) {
      this.logger.error('Failed to gather log context:', error);
      throw error;
    }
  }

  async gatherMetadataContext(orgId, options) {
    try {
      const context = { recentChanges: [], relatedObjects: [] };

      if (this.metadataService) {
        // Get recent metadata changes (last 24 hours)
        context.recentChanges = await this.metadataService.getRecentChanges(orgId, {
          sinceHours: options.metadataWindowHours || 24,
          limit: 20
        });

        // Get related metadata objects if flow/trigger specified
        if (options.flowName) {
          context.relatedObjects = await this.metadataService.getRelatedObjects(orgId, {
            objectName: options.flowName,
            objectType: 'Flow'
          });
        }
      }

      return context;

    } catch (error) {
      this.logger.warn('Failed to gather metadata context:', error);
      return { recentChanges: [], relatedObjects: [] };
    }
  }

  extractLogSlice(logBody, centerTimestamp) {
    if (!logBody) return 'Log body not available';

    const lines = logBody.split('\n');
    const errorLines = [];
    let foundError = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      
      // Look for error patterns
      if (line.includes('FATAL_ERROR') || line.includes('EXCEPTION') || 
          line.includes('ERROR') || line.includes('LIMIT_EXCEEDED')) {
        foundError = true;
        
        // Include 10 lines before and after the error
        const start = Math.max(0, i - 10);
        const end = Math.min(lines.length, i + 10);
        
        for (let j = start; j < end; j++) {
          if (!errorLines.includes(lines[j])) {
            errorLines.push(lines[j]);
          }
        }
      }
    }

    // If no specific error found, return last 50 lines
    if (!foundError) {
      return lines.slice(-50).join('\n');
    }

    return errorLines.join('\n');
  }

  async buildExecutionChain(orgId, logId, mainLog) {
    try {
      const chain = [mainLog.Operation || 'Unknown Operation'];

      // Try to find related operations based on user and time
      if (mainLog.LogUserId && mainLog.StartTime) {
        const db = this.orchestrator.arango.db;
        
        const chainQuery = `
          FOR log IN logs
          FILTER log.orgId == @orgId
          AND log.LogUserId == @userId
          AND log.StartTime >= @startTime
          AND log.StartTime <= @endTime
          AND log.Id != @logId
          SORT log.StartTime ASC
          RETURN log.Operation
        `;

        const startTime = new Date(new Date(mainLog.StartTime).getTime() - 60000); // 1 minute before
        const endTime = new Date(new Date(mainLog.StartTime).getTime() + 60000);   // 1 minute after

        const chainCursor = await db.query(chainQuery, {
          orgId,
          userId: mainLog.LogUserId,
          startTime: startTime.toISOString(),
          endTime: endTime.toISOString(),
          logId
        });

        const operations = await chainCursor.all();
        chain.push(...operations.filter(op => op && !chain.includes(op)));
      }

      return chain;

    } catch (error) {
      this.logger.warn('Failed to build execution chain:', error);
      return ['Unknown Operation'];
    }
  }

  formatRecentChanges(changes) {
    if (!changes || changes.length === 0) {
      return 'No recent metadata changes detected';
    }

    return changes
      .slice(0, 10) // Limit to 10 most recent
      .map(change => `* ${change.type} "${change.name}" modified at ${change.timestamp}`)
      .join('\n');
  }

  formatContextLogs(logs) {
    if (!logs || logs.length === 0) {
      return 'No context logs available';
    }

    return logs
      .slice(0, 5) // Limit to 5 context logs
      .map(log => `${log.StartTime}: ${log.Operation} (${log.Status}) - ${log.DurationMilliseconds}ms`)
      .join('\n');
  }

  async performLLMAnalysis(prompt, options) {
    const analysisOptions = {
      model: options.model || this.llmService.defaultModel,
      prompt,
      maxTokens: options.maxTokens || this.config.maxTokens,
      temperature: options.temperature || 0.3,
      timeout: this.config.triageTimeout
    };

    return await this.llmService.complete(analysisOptions);
  }

  parseTriageResponse(aiResponse, context) {
    try {
      const response = aiResponse.trim();
      
      // Check for reproduction request
      if (response.includes('REQUEST_REPRODUCE')) {
        return {
          requestReproduce: true,
          message: response,
          severity: 'unknown',
          confidence: 0.5,
          rootCause: 'Insufficient information for diagnosis',
          recommendations: ['Reproduce the issue with more detailed logging'],
          timestamp: new Date().toISOString()
        };
      }

      // Extract severity level
      const severity = this.extractSeverity(response);
      const confidence = this.extractConfidence(response);

      // Parse sections
      const sections = this.parseSections(response);

      return {
        requestReproduce: false,
        severity,
        confidence,
        rootCause: sections.rootCause || 'Unable to determine root cause',
        recommendations: sections.recommendations || ['Review logs manually'],
        technicalDetails: sections.technicalDetails || {},
        nextSteps: sections.nextSteps || [],
        relatedIssues: sections.relatedIssues || [],
        timestamp: new Date().toISOString(),
        originalResponse: response
      };

    } catch (error) {
      this.logger.warn('Failed to parse AI response:', error);
      
      return {
        requestReproduce: false,
        severity: 'unknown',
        confidence: 0.3,
        rootCause: 'Failed to parse AI analysis',
        recommendations: ['Review logs manually', 'Contact support if issue persists'],
        timestamp: new Date().toISOString(),
        originalResponse: aiResponse,
        parseError: error.message
      };
    }
  }

  extractSeverity(response) {
    const severityMap = {
      'critical': ['critical', 'fatal', 'severe', 'blocking'],
      'high': ['high', 'major', 'important'],
      'medium': ['medium', 'moderate', 'warning'],
      'low': ['low', 'minor', 'info']
    };

    const lowerResponse = response.toLowerCase();
    
    for (const [level, keywords] of Object.entries(severityMap)) {
      if (keywords.some(keyword => lowerResponse.includes(keyword))) {
        return level;
      }
    }

    return 'medium'; // Default severity
  }

  extractConfidence(response) {
    const confidencePatterns = [
      /confidence[:\s]+(\d+)%/i,
      /certainty[:\s]+(\d+)%/i,
      /(\d+)%\s+confident/i
    ];

    for (const pattern of confidencePatterns) {
      const match = response.match(pattern);
      if (match) {
        return parseInt(match[1]) / 100;
      }
    }

    // Default confidence based on content quality
    if (response.length > 500 && response.includes('specific')) {
      return 0.8;
    } else if (response.length > 200) {
      return 0.6;
    }

    return 0.4;
  }

  parseSections(response) {
    const sections = {
      rootCause: '',
      recommendations: [],
      technicalDetails: {},
      nextSteps: [],
      relatedIssues: []
    };

    const lines = response.split('\n').map(line => line.trim()).filter(line => line);
    let currentSection = 'rootCause';

    for (const line of lines) {
      const lowerLine = line.toLowerCase();
      
      if (lowerLine.includes('root cause') || lowerLine.includes('summary')) {
        currentSection = 'rootCause';
        if (line.includes(':')) {
          sections.rootCause = line.split(':')[1].trim();
        }
      } else if (lowerLine.includes('recommendation') || lowerLine.includes('suggest')) {
        currentSection = 'recommendations';
      } else if (lowerLine.includes('next step') || lowerLine.includes('action')) {
        currentSection = 'nextSteps';
      } else if (lowerLine.includes('technical') || lowerLine.includes('detail')) {
        currentSection = 'technicalDetails';
      } else if (line.startsWith('- ') || line.match(/^\d+\./)) {
        // List item
        const item = line.replace(/^[-\d\.\s]+/, '').trim();
        if (currentSection === 'recommendations') {
          sections.recommendations.push(item);
        } else if (currentSection === 'nextSteps') {
          sections.nextSteps.push(item);
        }
      } else if (currentSection === 'rootCause' && !sections.rootCause) {
        sections.rootCause = line;
      }
    }

    return sections;
  }

  async auditTriageEvent(context, prompt, aiResponse, triageResult) {
    try {
      const auditRecord = {
        eventType: 'dbLogTriage',
        orgId: context.orgId,
        logId: context.logId,
        userId: context.userId,
        flowName: context.flowName,
        triggerName: context.triggerName,
        input: {
          prompt: prompt.substring(0, 1000), // Truncate for storage
          context: {
            timestamp: context.timestamp,
            options: context.options
          }
        },
        output: {
          aiResponse: aiResponse.substring(0, 2000), // Truncate for storage
          triageResult: {
            severity: triageResult.severity,
            confidence: triageResult.confidence,
            rootCause: triageResult.rootCause,
            recommendationCount: triageResult.recommendations?.length || 0
          }
        },
        timestamp: new Date().toISOString()
      };

      await this.auditService.record(auditRecord);

    } catch (error) {
      this.logger.warn('Failed to audit triage event:', error);
    }
  }

  generateCacheKey(context) {
    const keyParts = [
      context.orgId,
      context.logId,
      context.timestamp?.toISOString() || '',
      JSON.stringify(context.options || {})
    ];
    
    return `triage_${keyParts.join('_')}`;
  }

  async getCachedTriage(cacheKey) {
    try {
      const cache = this.orchestrator.cache;
      if (cache) {
        return await cache.getJSON(cacheKey);
      }
    } catch (error) {
      this.logger.debug('Cache retrieval failed:', error);
    }
    return null;
  }

  async cacheTriageResult(cacheKey, result) {
    try {
      const cache = this.orchestrator.cache;
      if (cache) {
        await cache.setJSON(cacheKey, result, this.config.cacheTTL);
      }
    } catch (error) {
      this.logger.debug('Cache storage failed:', error);
    }
  }

  updateMetrics(startTime, success) {
    this.metrics.triagesPerformed++;
    
    if (success) {
      this.metrics.triagesSuccessful++;
    } else {
      this.metrics.triagesFailed++;
    }

    const responseTime = Date.now() - startTime;
    this.metrics.averageResponseTime = 
      (this.metrics.averageResponseTime + responseTime) / 2;
  }

  getMetrics() {
    return {
      ...this.metrics,
      activeTriages: this.triageHistory.size,
      cacheHitRate: this.metrics.cacheHits / (this.metrics.cacheHits + this.metrics.cacheMisses) || 0,
      successRate: this.metrics.triagesSuccessful / this.metrics.triagesPerformed || 0
    };
  }

  getTriageHistory(filters = {}) {
    const history = Array.from(this.triageHistory.entries()).map(([logId, triage]) => ({
      logId,
      ...triage
    }));

    if (filters.orgId) {
      return history.filter(h => h.orgId === filters.orgId);
    }

    if (filters.severity) {
      return history.filter(h => h.severity === filters.severity);
    }

    return history;
  }

  async shutdown() {
    this.logger.info('Shutting down DbLogTriageService');
    this.triageHistory.clear();
    this.logger.info('DbLogTriageService shutdown complete');
  }
}