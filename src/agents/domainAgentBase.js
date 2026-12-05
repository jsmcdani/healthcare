// agents/apexAgent.js
import { DomainAgentBase } from './domainAgentBase.js';
import { ValidationError, AppError } from '../utils/errors.js';
import crypto from 'crypto';

export class ApexAgent extends DomainAgentBase {
  constructor(config = {}) {
    super('apex', config);
    this.sfConnector = null;
    this.cache = null;
    this.store = null;
    this.apexClassCache = new Map();
    this.apexTriggerCache = new Map();
  }
  
  async setupDependencies() {
    this.sfConnector = this.getDependency('salesforceConnector');
    this.cache = this.getDependency('cache');
    this.store = this.getDependency('store');
    
    if (!this.sfConnector) {
      throw new AppError('Salesforce connector dependency required', 500, 'MISSING_DEPENDENCY');
    }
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
    
    if (this.sfConnector) {
      await this.sfConnector.ensureAuthenticated();
    }
  }
  
  async executeRequest(request, context) {
    this.validateOrgContext(context);
    
    switch (request.type) {
      case 'analyze_apex':
        return await this.analyzeApex(request.data, context);
        
      case 'apex_code_review':
        return await this.apexCodeReview(request.data, context);
        
      case 'apex_test_analysis':
        return await this.apexTestAnalysis(request.data, context);
        
      case 'apex_performance_analysis':
        return await this.apexPerformanceAnalysis(request.data, context);
        
      case 'apex_security_scan':
        return await this.apexSecurityScan(request.data, context);
        
      case 'apex_dependency_analysis':
        return await this.apexDependencyAnalysis(request.data, context);
        
      case 'apex_code_coverage':
        return await this.apexCodeCoverage(request.data, context);
        
      case 'apex_best_practices':
        return await this.apexBestPractices(request.data, context);
        
      case 'apex_refactoring_suggestions':
        return await this.apexRefactoringSuggestions(request.data, context);
        
      default:
        throw new ValidationError(`Unknown request type: ${request.type}`);
    }
  }
  
  async analyzeApex(data, context) {
    const { classNames, includeTests, analysisType, includeInactive } = data;
    const { orgId } = context;
    
    await this.logActivity('apex_analysis_started', {
      orgId,
      classCount: classNames ? classNames.length : 'all',
      analysisType,
      includeTests
    });
    
    try {
      await this.sfConnector.ensureAuthenticated();
      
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
      
      const classResult = await this.sfConnector.query(classQuery);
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
        triggerResults = await this.analyzeTriggers(orgId, analysisType);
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
        summary
      };
      
      if (this.store) {
        await this.store.saveOrgDocument(orgId, 'apex_analyses', analysisRecord);
      }
      
      await this.logActivity('apex_analysis_completed', {
        orgId,
        analysisId: analysisRecord.analysisId,
        totalClasses: apexClasses.length,
        totalTriggers: triggerResults.length,
        successfulAnalyses: analysisResults.filter(r => !r.error).length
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
          timestamp: analysisRecord.timestamp
        }
      };
      
    } catch (error) {
      await this.logActivity('apex_analysis_failed', {
        orgId,
        error: error.message
      });
      throw error;
    }
  }
  
  async analyzeIndividualClass(apexClass, analysisType) {
    const baseAnalysis = {
      classId: apexClass.Id,
      className: apexClass.Name,
      status: apexClass.Status,
      apiVersion: apexClass.ApiVersion,
      linesOfCode: apexClass.LengthWithoutComments,
      lastModified: apexClass.LastModifiedDate,
      lastModifiedBy: apexClass.LastModifiedBy?.Name
    };
    
    if (!apexClass.Body) {
      return {
        ...baseAnalysis,
        warning: 'Class body not available'
      };
    }
    
    let detailedAnalysis = {};
    
    switch (analysisType) {
      case 'comprehensive':
        detailedAnalysis = await this.comprehensiveClassAnalysis(apexClass);
        break;
      case 'performance':
        detailedAnalysis = await this.performanceClassAnalysis(apexClass);
        break;
      case 'security':
        detailedAnalysis = await this.securityClassAnalysis(apexClass);
        break;
      case 'basic':
      default:
        detailedAnalysis = await this.basicClassAnalysis(apexClass);
        break;
    }
    
    return {
      ...baseAnalysis,
      analysis: detailedAnalysis
    };
  }
  
  async basicClassAnalysis(apexClass) {
    const body = apexClass.Body;
    
    return {
      linesOfCode: this.countLines(body),
      methodCount: this.countMethods(body),
      propertyCount: this.countProperties(body),
      isTestClass: this.isTestClass(body),
      hasSOQL: this.hasSOQLQueries(body),
      hasDML: this.hasDMLOperations(body),
      hasCallouts: this.hasHTTPCallouts(body),
      hasLoops: this.hasLoops(body),
      complexityScore: this.calculateBasicComplexity(body)
    };
  }
  
  async comprehensiveClassAnalysis(apexClass) {
    const body = apexClass.Body;
    
    const analysis = {
      codeMetrics: this.analyzeCodeMetrics(body),
      methods: this.analyzeMethods(body),
      properties: this.analyzeProperties(body),
      soqlAnalysis: this.analyzeSOQLQueries(body),
      dmlAnalysis: this.analyzeDMLOperations(body),
      calloutAnalysis: this.analyzeCallouts(body),
      exceptionHandling: this.analyzeExceptionHandling(body),
      designPatterns: this.identifyDesignPatterns(body),
      codeSmells: this.identifyCodeSmells(body),
      securityIssues: this.identifySecurityIssues(body),
      performanceIssues: this.identifyPerformanceIssues(body),
      bestPracticeViolations: this.identifyBestPracticeViolations(body),
      dependencies: this.analyzeDependencies(body),
      testability: this.analyzeTestability(body),
      maintainability: this.analyzeMaintainability(body)
    };
    
    return analysis;
  }
  
  analyzeCodeMetrics(body) {
    return {
      totalLines: this.countLines(body),
      codeLines: this.countCodeLines(body),
      commentLines: this.countCommentLines(body),
      blankLines: this.countBlankLines(body),
      cyclomaticComplexity: this.calculateCyclomaticComplexity(body),
      cognitiveComplexity: this.calculateCognitiveComplexity(body),
      maintainabilityIndex: this.calculateMaintainabilityIndex(body)
    };
  }
  
  analyzeMethods(body) {
    const methods = this.extractMethods(body);
    
    return {
      total: methods.length,
      publicMethods: methods.filter(m => m.visibility === 'public').length,
      privateMethods: methods.filter(m => m.visibility === 'private').length,
      staticMethods: methods.filter(m => m.isStatic).length,
      testMethods: methods.filter(m => m.isTest).length,
      averageLength: methods.length > 0 ? 
        methods.reduce((sum, m) => sum + m.lineCount, 0) / methods.length : 0,
      longestMethod: methods.reduce((longest, m) => 
        m.lineCount > (longest?.lineCount || 0) ? m : longest, null),
      complexMethods: methods.filter(m => m.complexity > 10)
    };
  }
  
  analyzeSOQLQueries(body) {
    const soqlQueries = this.extractSOQLQueries(body);
    
    return {
      total: soqlQueries.length,
      inLoops: this.findQueriesInLoops(body, soqlQueries),
      dynamicQueries: soqlQueries.filter(q => q.isDynamic),
      withoutLimits: soqlQueries.filter(q => !q.hasLimit),
      selectStar: soqlQueries.filter(q => q.hasSelectStar),
      governorLimitRisk: this.assessGovernorLimitRisk(soqlQueries)
    };
  }
  
  analyzeDMLOperations(body) {
    const dmlOperations = this.extractDMLOperations(body);
    
    return {
      total: dmlOperations.length,
      inLoops: this.findDMLInLoops(body, dmlOperations),
      bulkOperations: dmlOperations.filter(op => op.isBulk),
      withoutTryCatch: dmlOperations.filter(op => !op.hasErrorHandling),
      types: {
        insert: dmlOperations.filter(op => op.type === 'insert').length,
        update: dmlOperations.filter(op => op.type === 'update').length,
        delete: dmlOperations.filter(op => op.type === 'delete').length,
        upsert: dmlOperations.filter(op => op.type === 'upsert').length
      }
    };
  }
  
  identifyCodeSmells(body) {
    const codeSmells = [];
    
    // Long method smell
    const methods = this.extractMethods(body);
    const longMethods = methods.filter(m => m.lineCount > 50);
    if (longMethods.length > 0) {
      codeSmells.push({
        type: 'long_method',
        severity: 'medium',
        count: longMethods.length,
        description: 'Methods with more than 50 lines should be refactored',
        methods: longMethods.map(m => m.name)
      });
    }
    
    // Duplicate code smell
    const duplicateBlocks = this.findDuplicateCode(body);
    if (duplicateBlocks.length > 0) {
      codeSmells.push({
        type: 'duplicate_code',
        severity: 'medium',
        count: duplicateBlocks.length,
        description: 'Duplicate code blocks detected',
        blocks: duplicateBlocks
      });
    }
    
    // Magic numbers
    const magicNumbers = this.findMagicNumbers(body);
    if (magicNumbers.length > 0) {
      codeSmells.push({
        type: 'magic_numbers',
        severity: 'low',
        count: magicNumbers.length,
        description: 'Magic numbers should be replaced with named constants',
        numbers: magicNumbers
      });
    }
    
    // Large class smell
    const lineCount = this.countLines(body);
    if (lineCount > 500) {
      codeSmells.push({
        type: 'large_class',
        severity: 'high',
        description: `Class has ${lineCount} lines - consider splitting into smaller classes`,
        lineCount
      });
    }
    
    return codeSmells;
  }
  
  identifySecurityIssues(body) {
    const securityIssues = [];
    
    // SOQL injection vulnerability
    if (this.hasDynamicSOQL(body)) {
      securityIssues.push({
        type: 'soql_injection',
        severity: 'high',
        description: 'Dynamic SOQL queries may be vulnerable to injection attacks',
        recommendation: 'Use String.escapeSingleQuotes() or prepared statements'
      });
    }
    
    // Missing sharing enforcement
    if (!this.hasWithSharing(body) && !this.isTestClass(body)) {
      securityIssues.push({
        type: 'missing_sharing',
        severity: 'medium',
        description: 'Class does not specify sharing rules',
        recommendation: 'Add "with sharing" or "without sharing" declaration'
      });
    }
    
    // Hardcoded credentials
    const credentials = this.findHardcodedCredentials(body);
    if (credentials.length > 0) {
      securityIssues.push({
        type: 'hardcoded_credentials',
        severity: 'critical',
        description: 'Hardcoded credentials or sensitive data found',
        locations: credentials
      });
    }
    
    return securityIssues;
  }
  
  identifyPerformanceIssues(body) {
    const performanceIssues = [];
    
    // Queries in loops
    const queriesInLoops = this.findQueriesInLoops(body);
    if (queriesInLoops.length > 0) {
      performanceIssues.push({
        type: 'queries_in_loops',
        severity: 'critical',
        description: 'SOQL queries inside loops will hit governor limits',
        count: queriesInLoops.length,
        recommendation: 'Move queries outside loops and use collections'
      });
    }
    
    // DML in loops
    const dmlInLoops = this.findDMLInLoops(body);
    if (dmlInLoops.length > 0) {
      performanceIssues.push({
        type: 'dml_in_loops',
        severity: 'critical',
        description: 'DML operations inside loops will hit governor limits',
        count: dmlInLoops.length,
        recommendation: 'Collect records and perform bulk DML outside loops'
      });
    }
    
    // Excessive SOQL queries
    const soqlCount = this.countSOQLQueries(body);
    if (soqlCount > 20) {
      performanceIssues.push({
        type: 'excessive_queries',
        severity: 'high',
        description: `${soqlCount} SOQL queries may hit the 100 query limit`,
        recommendation: 'Consolidate queries or use relationship queries'
      });
    }
    
    return performanceIssues;
  }
  
  async apexTestAnalysis(data, context) {
    const { testClasses, includeCoverage } = data;
    const { orgId } = context;
    
    await this.logActivity('apex_test_analysis_started', { orgId });
    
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
      
      const testResult = await this.sfConnector.query(testQuery);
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
          coverage: includeCoverage ? await this.getTestClassCoverage(testClass.Id) : null
        };
        
        testAnalysis.push(analysis);
      }
      
      return {
        testClasses: testAnalysis,
        summary: this.generateTestAnalysisSummary(testAnalysis),
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      await this.logActivity('apex_test_analysis_failed', {
        orgId,
        error: error.message
      });
      throw error;
    }
  }
  
  async getTestClassCoverage(testClassId) {
    try {
      const coverageQuery = `
        SELECT ApexClassOrTrigger.Name, NumLinesCovered, NumLinesUncovered,
               Coverage, ApexTestClass.Name as TestClassName
        FROM ApexCodeCoverage
        WHERE ApexTestClassId = '${testClassId}'
      `;
      
      const result = await this.sfConnector.query(coverageQuery);
      return result.records;
      
    } catch (error) {
      this.logger.warn('Failed to get test coverage:', error);
      return null;
    }
  }
  
  // Utility methods for code analysis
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
  
  extractMethods(code) {
    // Simplified method extraction - real implementation would use proper parsing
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
    // Simplified method length calculation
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
    // Extract method body and calculate complexity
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
}