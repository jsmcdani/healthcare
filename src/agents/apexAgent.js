// agents/apexAgent.js - UPDATED with Identity Propagation
import { DomainAgentBase } from './domainAgentBase.js';
import { ValidationError, AppError } from '../utils/errors.js';
import crypto from 'crypto';
// NEW: Import the centralized SalesforceService
import * as SalesforceService from '../services/SalesforceService.js';

export class ApexAgent extends DomainAgentBase {
  constructor(config = {}) {
    super('apex', config);
    // REMOVED: this.sfConnector = null; - Using SalesforceService instead
    this.cache = null;
    this.store = null;
    this.apexClassCache = new Map();
    this.apexTriggerCache = new Map();
  }
  
  async setupDependencies() {
    // REMOVED: Salesforce connector dependency - using SalesforceService directly
    this.cache = this.getDependency('cache');
    this.store = this.getDependency('store');
    
    // No longer require sfConnector dependency
  }
  
  async registerCapabilities() {
    this.addCapability('analyze_apex');
    this.addCapability('apex_code_review');
    this.addCapability('apex_test_analysis');
    this.addCapability('apex_performance_analysis');
    this.addCapability('apex_security_scan');
    this.addCapability('apex_dependency_analysis');
    this.addCapability('apex_code_coverage');
    this.addCapability('apex_best_practices');
    this.addCapability('apex_refactoring_suggestions');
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
    
    this.logger.info('ApexAgent processing request', {
      requestType: request.type,
      orgId: context.orgId,
      runAsUser: salesforceContext.runAsUser,
      hasUserToken: Boolean(salesforceContext.salesforceToken)
    });
    
    switch (request.type) {
      case 'analyze_apex':
        return await this.analyzeApex(request.data, context, salesforceContext);
        
      case 'apex_code_review':
        return await this.apexCodeReview(request.data, context, salesforceContext);
        
      case 'apex_test_analysis':
        return await this.apexTestAnalysis(request.data, context, salesforceContext);
        
      case 'apex_performance_analysis':
        return await this.apexPerformanceAnalysis(request.data, context, salesforceContext);
        
      case 'apex_security_scan':
        return await this.apexSecurityScan(request.data, context, salesforceContext);
        
      case 'apex_dependency_analysis':
        return await this.apexDependencyAnalysis(request.data, context, salesforceContext);
        
      case 'apex_code_coverage':
        return await this.apexCodeCoverage(request.data, context, salesforceContext);
        
      case 'apex_best_practices':
        return await this.apexBestPractices(request.data, context, salesforceContext);
        
      case 'apex_refactoring_suggestions':
        return await this.apexRefactoringSuggestions(request.data, context, salesforceContext);
        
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
  
  async analyzeApex(data, context, salesforceContext) {
    const { classNames, includeTests, analysisType, includeInactive } = data;
    const { orgId } = context;
    
    await this.logActivity('apex_analysis_started', {
      orgId,
      classCount: classNames ? classNames.length : 'all',
      analysisType,
      includeTests,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    });
    
    try {
      // NEW: Use SalesforceService with identity context
      let classQuery = `
        SELECT Id, Name, Body, LengthWithoutComments, ApiVersion, Status,
               CreatedDate, CreatedBy.Name, LastModifiedDate, LastModifiedBy.Name
        FROM ApexClass
      `;
      
      const queryConditions = [];
      
      if (classNames && classNames.length > 0) {
        const nameFilter = classNames.map(name => `'${name}'`).join(',');
        queryConditions.push(`Name IN (${nameFilter})`);
      }
      
      if (!includeInactive) {
        queryConditions.push(`Status = 'Active'`);
      }
      
      if (!includeTests) {
        queryConditions.push(`Name NOT LIKE '%Test%'`);
      }
      
      if (queryConditions.length > 0) {
        classQuery += ` WHERE ${queryConditions.join(' AND ')}`;
      }
      
      classQuery += ' ORDER BY Name ASC';
      
      // NEW: Query using SalesforceService with identity context
      const classResult = await this.executeSOQLQuery(classQuery, salesforceContext);
      const apexClasses = classResult.records;
      
      if (apexClasses.length === 0) {
        return {
          classes: [],
          analysis: {
            totalClasses: 0,
            summary: 'No Apex classes found matching criteria'
          }
        };
      }
      
      const analysisResults = [];
      
      for (const apexClass of apexClasses) {
        try {
          const classAnalysis = await this.analyzeIndividualClass(apexClass, analysisType);
          analysisResults.push(classAnalysis);
        } catch (error) {
          this.logger.error(`Failed to analyze class ${apexClass.Name}:`, error);
          analysisResults.push({
            classId: apexClass.Id,
            className: apexClass.Name,
            error: error.message,
            status: 'analysis_failed'
          });
        }
      }
      
      // Also analyze triggers if requested
      let triggerResults = [];
      if (analysisType === 'comprehensive') {
        triggerResults = await this.analyzeTriggers(orgId, analysisType, salesforceContext);
      }
      
      const summary = this.generateApexAnalysisSummary(analysisResults, triggerResults);
      
      const analysisRecord = {
        analysisId: `apex_analysis_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        orgId,
        timestamp: new Date().toISOString(),
        analysisType,
        totalClasses: apexClasses.length,
        totalTriggers: triggerResults.length,
        results: analysisResults,
        triggerResults,
        summary,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user', // NEW
        userId: salesforceContext.userId // NEW
      };
      
      if (this.store) {
        await this.store.saveOrgDocument(orgId, 'apex_analyses', analysisRecord);
      }
      
      await this.logActivity('apex_analysis_completed', {
        orgId,
        analysisId: analysisRecord.analysisId,
        totalClasses: apexClasses.length,
        totalTriggers: triggerResults.length,
        successfulAnalyses: analysisResults.filter(r => !r.error).length,
        connectionType: analysisRecord.connectionType
      });
      
      return {
        analysisId: analysisRecord.analysisId,
        classes: analysisResults,
        triggers: triggerResults,
        summary,
        metadata: {
          totalClasses: apexClasses.length,
          totalTriggers: triggerResults.length,
          analysisType,
          timestamp: analysisRecord.timestamp,
          connectionType: analysisRecord.connectionType, // NEW
          runAsUser: salesforceContext.runAsUser // NEW
        }
      };
      
    } catch (error) {
      await this.logActivity('apex_analysis_failed', {
        orgId,
        error: error.message,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
      });
      throw error;
    }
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
      }
    };
  }
  
  async validateUser(userId, salesforceContext) {
    try {
      // NEW: Use SalesforceService with identity context
      if (SalesforceService.getRecord) {
        const user = await SalesforceService.getRecord('User', userId, ['Id', 'Name'], salesforceContext);
        return !!user;
      }
      
      // Fallback to query
      const query = `SELECT Id, Name FROM User WHERE Id = '${userId}' LIMIT 1`;
      const result = await this.executeSOQLQuery(query, salesforceContext);
      return result.records && result.records.length > 0;
      
    } catch (error) {
      if (error.errorCode === 'NOT_FOUND') {
        return false;
      }
      throw error;
    }
  }
  
  async apexTestAnalysis(data, context, salesforceContext) {
    const { testClasses, includeCoverage } = data;
    const { orgId } = context;
    
    await this.logActivity('apex_test_analysis_started', { 
      orgId,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    });
    
    try {
      let testQuery = `
        SELECT Id, Name, Body, LengthWithoutComments
        FROM ApexClass
        WHERE Name LIKE '%Test%' OR Name LIKE '%_Test'
      `;
      
      if (testClasses && testClasses.length > 0) {
        const nameFilter = testClasses.map(name => `'${name}'`).join(',');
        testQuery += ` AND Name IN (${nameFilter})`;
      }
      
      // NEW: Use SalesforceService with identity context
      const testResult = await this.executeSOQLQuery(testQuery, salesforceContext);
      const testClassRecords = testResult.records;
      
      const testAnalysis = [];
      
      for (const testClass of testClassRecords) {
        const analysis = {
          classId: testClass.Id,
          className: testClass.Name,
          testMethods: this.extractTestMethods(testClass.Body),
          assertions: this.countAssertions(testClass.Body),
          mockingUsage: this.analyzeModApproaches(testClass.Body),
          testDataCreation: this.analyzeTestDataCreation(testClass.Body),
          coverage: includeCoverage ? await this.getTestClassCoverage(testClass.Id, salesforceContext) : null
        };
        
        testAnalysis.push(analysis);
      }
      
      return {
        testClasses: testAnalysis,
        summary: this.generateTestAnalysisSummary(testAnalysis),
        timestamp: new Date().toISOString(),
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
      };
      
    } catch (error) {
      await this.logActivity('apex_test_analysis_failed', {
        orgId,
        error: error.message,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
      });
      throw error;
    }
  }
  
  async getTestClassCoverage(testClassId, salesforceContext) {
    try {
      const coverageQuery = `
        SELECT ApexClassOrTrigger.Name, NumLinesCovered, NumLinesUncovered,
               Coverage, ApexTestClass.Name as TestClassName
        FROM ApexCodeCoverage
        WHERE ApexTestClassId = '${testClassId}'
      `;
      
      // NEW: Use identity context for coverage query
      const result = await this.executeSOQLQuery(coverageQuery, salesforceContext);
      return result.records;
      
    } catch (error) {
      this.logger.warn('Failed to get test coverage:', error);
      return null;
    }
  }
  
  async analyzeTriggers(orgId, analysisType, salesforceContext) {
    try {
      const triggerQuery = `
        SELECT Id, Name, Body, TableEnumOrId, Status, ApiVersion,
               LastModifiedDate, LastModifiedBy.Name
        FROM ApexTrigger
        WHERE Status = 'Active'
        ORDER BY Name ASC
      `;
      
      // NEW: Use SalesforceService with identity context
      const triggerResult = await this.executeSOQLQuery(triggerQuery, salesforceContext);
      const triggers = triggerResult.records;
      
      const triggerAnalyses = [];
      
      for (const trigger of triggers) {
        try {
          const analysis = await this.analyzeIndividualTrigger(trigger, analysisType);
          triggerAnalyses.push(analysis);
        } catch (error) {
          this.logger.error(`Failed to analyze trigger ${trigger.Name}:`, error);
          triggerAnalyses.push({
            triggerId: trigger.Id,
            triggerName: trigger.Name,
            error: error.message,
            status: 'analysis_failed'
          });
        }
      }
      
      return triggerAnalyses;
      
    } catch (error) {
      this.logger.error('Failed to analyze triggers:', error);
      return [];
    }
  }
  
  async analyzeIndividualTrigger(trigger, analysisType) {
    const baseAnalysis = {
      triggerId: trigger.Id,
      triggerName: trigger.Name,
      objectName: trigger.TableEnumOrId,
      status: trigger.Status,
      apiVersion: trigger.ApiVersion,
      lastModified: trigger.LastModifiedDate,
      lastModifiedBy: trigger.LastModifiedBy?.Name
    };
    
    if (!trigger.Body) {
      return {
        ...baseAnalysis,
        warning: 'Trigger body not available'
      };
    }
    
    let detailedAnalysis = {};
    
    switch (analysisType) {
      case 'comprehensive':
        detailedAnalysis = await this.comprehensiveTriggerAnalysis(trigger);
        break;
      case 'performance':
        detailedAnalysis = await this.performanceTriggerAnalysis(trigger);
        break;
      case 'security':
        detailedAnalysis = await this.securityTriggerAnalysis(trigger);
        break;
      case 'basic':
      default:
        detailedAnalysis = await this.basicTriggerAnalysis(trigger);
        break;
    }
    
    return {
      ...baseAnalysis,
      analysis: detailedAnalysis
    };
  }
  
  async basicTriggerAnalysis(trigger) {
    const body = trigger.Body;
    
    return {
      linesOfCode: this.countLines(body),
      triggerEvents: this.extractTriggerEvents(body),
      hasSOQL: this.hasSOQLQueries(body),
      hasDML: this.hasDMLOperations(body),
      hasCallouts: this.hasHTTPCallouts(body),
      hasLoops: this.hasLoops(body),
      complexityScore: this.calculateBasicComplexity(body),
      bulkSafe: this.isBulkSafe(body)
    };
  }
  
  async comprehensiveTriggerAnalysis(trigger) {
    const body = trigger.Body;
    
    return {
      ...await this.basicTriggerAnalysis(trigger),
      triggerEvents: this.extractTriggerEvents(body),
      bulkProcessing: this.analyzeBulkProcessing(body),
      governorLimits: this.analyzeGovernorLimitUsage(body),
      bestPractices: this.analyzeTriggerBestPractices(body),
      recursionPrevention: this.analyzeRecursionPrevention(body),
      errorHandling: this.analyzeErrorHandling(body)
    };
  }
  
  extractTriggerEvents(body) {
    const events = [];
    const eventPatterns = {
      'before insert': /trigger\.isInsert\s*&&\s*trigger\.isBefore|trigger\.isBefore\s*&&\s*trigger\.isInsert/i,
      'after insert': /trigger\.isInsert\s*&&\s*trigger\.isAfter|trigger\.isAfter\s*&&\s*trigger\.isInsert/i,
      'before update': /trigger\.isUpdate\s*&&\s*trigger\.isBefore|trigger\.isBefore\s*&&\s*trigger\.isUpdate/i,
      'after update': /trigger\.isUpdate\s*&&\s*trigger\.isAfter|trigger\.isAfter\s*&&\s*trigger\.isUpdate/i,
      'before delete': /trigger\.isDelete\s*&&\s*trigger\.isBefore|trigger\.isBefore\s*&&\s*trigger\.isDelete/i,
      'after delete': /trigger\.isDelete\s*&&\s*trigger\.isAfter|trigger\.isAfter\s*&&\s*trigger\.isDelete/i,
      'after undelete': /trigger\.isUndelete\s*&&\s*trigger\.isAfter|trigger\.isAfter\s*&&\s*trigger\.isUndelete/i
    };
    
    for (const [event, pattern] of Object.entries(eventPatterns)) {
      if (pattern.test(body)) {
        events.push(event);
      }
    }
    
    return events;
  }
  
  isBulkSafe(body) {
    // Check for bulk processing patterns
    const bulkPatterns = [
      /for\s*\(\s*[^)]*\s*:\s*trigger\.(new|old)/i, // for each loop over trigger context
      /list<[^>]+>\s+\w+\s*=\s*new\s+list<[^>]+>\s*\(\s*\)/i, // list initialization
      /map<[^>]+>\s+\w+\s*=\s*new\s+map<[^>]+>\s*\(\s*\)/i // map initialization
    ];
    
    // Check for non-bulk patterns (red flags)
    const nonBulkPatterns = [
      /for\s*\(\s*[^)]*\s*:\s*trigger\.(new|old)\s*\)\s*\{[^}]*insert\s/i, // DML in loop
      /for\s*\(\s*[^)]*\s*:\s*trigger\.(new|old)\s*\)\s*\{[^}]*update\s/i, // DML in loop
      /for\s*\(\s*[^)]*\s*:\s*trigger\.(new|old)\s*\)\s*\{[^}]*\[SELECT/i // SOQL in loop
    ];
    
    const hasBulkPatterns = bulkPatterns.some(pattern => pattern.test(body));
    const hasNonBulkPatterns = nonBulkPatterns.some(pattern => pattern.test(body));
    
    return hasBulkPatterns && !hasNonBulkPatterns;
  }
  
  analyzeBulkProcessing(body) {
    return {
      isBulkSafe: this.isBulkSafe(body),
      usesCollections: /list<|map<|set</i.test(body),
      bulkDMLOperations: this.countBulkDMLOperations(body),
      soqlInLoops: this.findQueriesInLoops(body),
      dmlInLoops: this.findDMLInLoops(body)
    };
  }
  
  countBulkDMLOperations(body) {
    let count = 0;
    const bulkDMLPatterns = [
      /insert\s+\w+List/i,
      /update\s+\w+List/i,
      /delete\s+\w+List/i,
      /upsert\s+\w+List/i
    ];
    
    for (const pattern of bulkDMLPatterns) {
      const matches = body.match(new RegExp(pattern.source, 'gi'));
      if (matches) {
        count += matches.length;
      }
    }
    
    return count;
  }
  
  analyzeGovernorLimitUsage(body) {
    return {
      soqlQueries: this.countSOQLQueries(body),
      dmlStatements: this.countDMLStatements(body),
      cpuTime: this.estimateCPUUsage(body),
      heapSize: this.estimateHeapUsage(body),
      callouts: this.countCallouts(body)
    };
  }
  
  countSOQLQueries(body) {
    const soqlPattern = /\[SELECT\s+/gi;
    const matches = body.match(soqlPattern);
    return matches ? matches.length : 0;
  }
  
  countDMLStatements(body) {
    const dmlPattern = /\b(insert|update|delete|upsert)\s+/gi;
    const matches = body.match(dmlPattern);
    return matches ? matches.length : 0;
  }
  
  countCallouts(body) {
    const calloutPattern = /Http(Request|Response)|Callout/gi;
    const matches = body.match(calloutPattern);
    return matches ? matches.length : 0;
  }
  
  estimateCPUUsage(body) {
    // Simplified CPU usage estimation based on code patterns
    let cpuScore = 0;
    
    cpuScore += this.countLines(body) * 0.1; // Base CPU per line
    cpuScore += this.countSOQLQueries(body) * 10; // SOQL queries
    cpuScore += this.countDMLStatements(body) * 5; // DML operations
    cpuScore += (body.match(/for\s*\(/gi) || []).length * 20; // Loops
    
    return Math.round(cpuScore);
  }
  
  estimateHeapUsage(body) {
    // Simplified heap usage estimation
    let heapScore = 0;
    
    heapScore += (body.match(/list<|map<|set</gi) || []).length * 100; // Collections
    heapScore += (body.match(/string\s+\w+\s*=/gi) || []).length * 10; // String variables
    heapScore += this.countSOQLQueries(body) * 50; // Query results
    
    return Math.round(heapScore);
  }
  
  // Keep all existing utility methods unchanged...
  // (countLines, countMethods, isTestClass, etc.)
  
  // All existing methods remain the same, just pass salesforceContext where needed
  
  // Keep all existing utility methods (they don't need changes)
  countLines(code) {
    return code ? code.split('\n').length : 0;
  }
  
  countCodeLines(code) {
    if (!code) return 0;
    return code.split('\n').filter(line => {
      const trimmed = line.trim();
      return trimmed.length > 0 && !trimmed.startsWith('//') && !trimmed.startsWith('/*');
    }).length;
  }
  
  countCommentLines(code) {
    if (!code) return 0;
    return code.split('\n').filter(line => {
      const trimmed = line.trim();
      return trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.includes('*/');
    }).length;
  }
  
  countBlankLines(code) {
    if (!code) return 0;
    return code.split('\n').filter(line => line.trim().length === 0).length;
  }
  
  countMethods(code) {
    if (!code) return 0;
    const methodPattern = /\b(public|private|protected|global)\s+(static\s+)?(override\s+)?[a-zA-Z_][a-zA-Z0-9_<>,\s]*\s+[a-zA-Z_][a-zA-Z0-9_]*\s*\([^)]*\)\s*\{/g;
    const matches = code.match(methodPattern);
    return matches ? matches.length : 0;
  }
  
  countProperties(code) {
    if (!code) return 0;
    const propertyPattern = /\b(public|private|protected|global)\s+(static\s+)?[a-zA-Z_][a-zA-Z0-9_<>,\s]*\s+[a-zA-Z_][a-zA-Z0-9_]*\s*\{\s*(get|set)/g;
    const matches = code.match(propertyPattern);
    return matches ? matches.length : 0;
  }
  
  isTestClass(code) {
    return code ? /@isTest/i.test(code) || /testMethod/i.test(code) : false;
  }
  
  hasSOQLQueries(code) {
    return code ? /\[SELECT\s+/i.test(code) : false;
  }
  
  hasDMLOperations(code) {
    return code ? /\b(insert|update|delete|upsert)\s+/i.test(code) : false;
  }
  
  hasHTTPCallouts(code) {
    return code ? /Http(Request|Response)|Callout/i.test(code) : false;
  }
  
  hasLoops(code) {
    return code ? /\b(for|while)\s*\(/i.test(code) : false;
  }
  
  calculateBasicComplexity(code) {
    if (!code) return 0;
    
    let complexity = 1; // Base complexity
    
    // Add complexity for control structures
    const controlStructures = [
      /\bif\s*\(/g,
      /\belse\s+if\s*\(/g,
      /\bwhile\s*\(/g,
      /\bfor\s*\(/g,
      /\bcatch\s*\(/g,
      /\bcase\s+/g
    ];
    
    for (const pattern of controlStructures) {
      const matches = code.match(pattern);
      if (matches) {
        complexity += matches.length;
      }
    }
    
    return complexity;
  }
  
  // Keep all other existing methods unchanged...
  // (extractMethods, generateApexAnalysisSummary, etc.)
  
  extractMethods(code) {
    const methods = [];
    const methodPattern = /\b(public|private|protected|global)\s+(static\s+)?(override\s+)?([a-zA-Z_][a-zA-Z0-9_<>,\s]*)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\([^)]*\)\s*\{/g;
    
    let match;
    while ((match = methodPattern.exec(code)) !== null) {
      methods.push({
        visibility: match[1],
        isStatic: !!match[2],
        returnType: match[4].trim(),
        name: match[5],
        startIndex: match.index,
        lineCount: this.estimateMethodLength(code, match.index),
        complexity: this.calculateMethodComplexity(code, match.index),
        isTest: /@isTest|testMethod/i.test(match[0])
      });
    }
    
    return methods;
  }
  
  estimateMethodLength(code, startIndex) {
    const methodStart = code.indexOf('{', startIndex);
    let braceCount = 1;
    let currentIndex = methodStart + 1;
    let lineCount = 1;
    
    while (currentIndex < code.length && braceCount > 0) {
      const char = code[currentIndex];
      if (char === '{') braceCount++;
      if (char === '}') braceCount--;
      if (char === '\n') lineCount++;
      currentIndex++;
    }
    
    return lineCount;
  }
  
  calculateMethodComplexity(code, methodStartIndex) {
    const methodStart = code.indexOf('{', methodStartIndex);
    let braceCount = 1;
    let currentIndex = methodStart + 1;
    let methodBody = '';
    
    while (currentIndex < code.length && braceCount > 0) {
      const char = code[currentIndex];
      if (char === '{') braceCount++;
      if (char === '}') braceCount--;
      if (braceCount > 0) methodBody += char;
      currentIndex++;
    }
    
    return this.calculateBasicComplexity(methodBody);
  }
  
  generateApexAnalysisSummary(classResults, triggerResults) {
    const successful = classResults.filter(r => !r.error);
    const totalClasses = classResults.length;
    const totalTriggers = triggerResults.length;
    
    const complexityLevels = {
      low: successful.filter(r => (r.analysis?.complexityScore || 0) < 10).length,
      medium: successful.filter(r => {
        const score = r.analysis?.complexityScore || 0;
        return score >= 10 && score < 20;
      }).length,
      high: successful.filter(r => (r.analysis?.complexityScore || 0) >= 20).length
    };
    
    const testClasses = successful.filter(r => r.analysis?.isTestClass).length;
    const classesWithSOQL = successful.filter(r => r.analysis?.hasSOQL).length;
    const classesWithDML = successful.filter(r => r.analysis?.hasDML).length;
    
    return {
      totalClasses,
      totalTriggers,
      testClasses,
      businessLogicClasses: totalClasses - testClasses,
      complexityDistribution: complexityLevels,
      classesWithSOQL,
      classesWithDML,
      averageComplexity: successful.length > 0 ?
        successful.reduce((sum, r) => sum + (r.analysis?.complexityScore || 0), 0) / successful.length : 0,
      totalLinesOfCode: successful.reduce((sum, r) => sum + (r.linesOfCode || 0), 0)
    };
  }
  
  generateTestAnalysisSummary(testAnalysis) {
    return {
      totalTestClasses: testAnalysis.length,
      totalTestMethods: testAnalysis.reduce((sum, t) => sum + (t.testMethods?.length || 0), 0),
      totalAssertions: testAnalysis.reduce((sum, t) => sum + (t.assertions || 0), 0),
      averageAssertionsPerTest: testAnalysis.length > 0 ?
        testAnalysis.reduce((sum, t) => sum + (t.assertions || 0), 0) / testAnalysis.length : 0,
      classesWithMocking: testAnalysis.filter(t => t.mockingUsage?.usesMocking).length
    };
  }
  
  // Add stubs for missing methods referenced in the code
  extractTestMethods(code) {
    if (!code) return [];
    const testMethodPattern = /@isTest|testMethod/gi;
    const matches = code.match(testMethodPattern);
    return matches || [];
  }
  
  countAssertions(code) {
    if (!code) return 0;
    const assertPattern = /System\.assert|Assert\./gi;
    const matches = code.match(assertPattern);
    return matches ? matches.length : 0;
  }
  
  analyzeModApproaches(code) {
    return {
      usesMocking: /Test\.createStub|Test\.setMock/i.test(code || ''),
      mockTypes: []
    };
  }
  
  analyzeTestDataCreation(code) {
    return {
      usesTestDataFactory: /@TestSetup|TestDataFactory/i.test(code || ''),
      createsDataInline: /new\s+\w+\(/i.test(code || '')
    };
  }
  
  // Add placeholder implementations for other missing methods
  async apexCodeReview(data, context, salesforceContext) {
    // Placeholder implementation
    return { message: 'Code review functionality not yet implemented' };
  }
  
  async apexPerformanceAnalysis(data, context, salesforceContext) {
    // Placeholder implementation
    return { message: 'Performance analysis functionality not yet implemented' };
  }
  
  async apexSecurityScan(data, context, salesforceContext) {
    // Placeholder implementation
    return { message: 'Security scan functionality not yet implemented' };
  }
  
  async apexDependencyAnalysis(data, context, salesforceContext) {
    // Placeholder implementation
    return { message: 'Dependency analysis functionality not yet implemented' };
  }
  
  async apexCodeCoverage(data, context, salesforceContext) {
    // Placeholder implementation
    return { message: 'Code coverage functionality not yet implemented' };
  }
  
  async apexBestPractices(data, context, salesforceContext) {
    // Placeholder implementation
    return { message: 'Best practices analysis functionality not yet implemented' };
  }
  
  async apexRefactoringSuggestions(data, context, salesforceContext) {
    // Placeholder implementation
    return { message: 'Refactoring suggestions functionality not yet implemented' };
  }
}