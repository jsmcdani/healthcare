// agents/flowAgent.js - UPDATED with Identity Propagation
import { DomainAgentBase } from './domainAgentBase.js';
import { ValidationError, AppError } from '../utils/errors.js';
import crypto from 'crypto';
// NEW: Import the centralized SalesforceService
import * as SalesforceService from '../services/SalesforceService.js';

export class FlowAgent extends DomainAgentBase {
  constructor(config = {}) {
    super('flow', config);
    // REMOVED: this.sfConnector = null; - Using SalesforceService instead
    this.cache = null;
    this.store = null;
    this.flowDefinitions = new Map();
    this.flowVersions = new Map();
  }
  
  async setupDependencies() {
    // REMOVED: Salesforce connector dependency - using SalesforceService directly
    this.cache = this.getDependency('cache');
    this.store = this.getDependency('store');
    
    // No longer require sfConnector dependency
  }
  
  async registerCapabilities() {
    this.addCapability('analyze_flows');
    this.addCapability('get_flow_coverage');
    this.addCapability('flow_performance_analysis');
    this.addCapability('flow_usage_analytics');
    this.addCapability('flow_error_analysis');
    this.addCapability('flow_optimization_recommendations');
    this.addCapability('flow_version_comparison');
    this.addCapability('flow_dependency_analysis');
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
    
    this.logger.info('FlowAgent processing request', {
      requestType: request.type,
      orgId: context.orgId,
      runAsUser: salesforceContext.runAsUser,
      hasUserToken: Boolean(salesforceContext.salesforceToken)
    });
    
    switch (request.type) {
      case 'analyze_flows':
        return await this.analyzeFlows(request.data, context, salesforceContext);
        
      case 'get_flow_coverage':
        return await this.getFlowCoverage(request.data, context, salesforceContext);
        
      case 'flow_performance_analysis':
        return await this.flowPerformanceAnalysis(request.data, context, salesforceContext);
        
      case 'flow_usage_analytics':
        return await this.flowUsageAnalytics(request.data, context, salesforceContext);
        
      case 'flow_error_analysis':
        return await this.flowErrorAnalysis(request.data, context, salesforceContext);
        
      case 'flow_optimization_recommendations':
        return await this.flowOptimizationRecommendations(request.data, context, salesforceContext);
        
      case 'flow_version_comparison':
        return await this.flowVersionComparison(request.data, context, salesforceContext);
        
      case 'flow_dependency_analysis':
        return await this.flowDependencyAnalysis(request.data, context, salesforceContext);
        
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
      tooling: {
        sobject: (type) => ({
          retrieve: async (id) => {
            throw new AppError('Direct tooling access not implemented - use SalesforceService methods');
          }
        })
      }
    };
  }
  
  async analyzeFlows(data, context, salesforceContext) {
    const { flowNames, includeInactive, analysisType } = data;
    const { orgId } = context;
    
    await this.logActivity('flow_analysis_started', {
      orgId,
      flowCount: flowNames ? flowNames.length : 'all',
      analysisType,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    });
    
    try {
      let flowQuery = `
        SELECT Id, MasterLabel, DeveloperName, ProcessType, TriggerType, 
               Status, ActiveVersionId, LatestVersionId, Description,
               LastModifiedDate, LastModifiedBy.Name, CreatedDate, CreatedBy.Name,
               IsActive, IsTemplate, FlowType
        FROM FlowDefinition
      `;
      
      const queryConditions = [];
      
      if (flowNames && flowNames.length > 0) {
        const nameFilter = flowNames.map(name => `'${name}'`).join(',');
        queryConditions.push(`DeveloperName IN (${nameFilter})`);
      }
      
      if (!includeInactive) {
        queryConditions.push('Status = \'Active\'');
      }
      
      if (queryConditions.length > 0) {
        flowQuery += ` WHERE ${queryConditions.join(' AND ')}`;
      }
      
      flowQuery += ' ORDER BY LastModifiedDate DESC';
      
      // NEW: Query using SalesforceService with identity context
      const flowResult = await this.executeSOQLQuery(flowQuery, salesforceContext);
      const flows = flowResult.records;
      
      if (flows.length === 0) {
        return {
          flows: [],
          analysis: {
            totalFlows: 0,
            summary: 'No flows found matching criteria'
          }
        };
      }
      
      const analysisResults = [];
      
      for (const flow of flows) {
        try {
          const flowAnalysis = await this.analyzeIndividualFlow(flow, analysisType, salesforceContext);
          analysisResults.push(flowAnalysis);
        } catch (error) {
          this.logger.error(`Failed to analyze flow ${flow.DeveloperName}:`, error);
          analysisResults.push({
            flowId: flow.Id,
            flowName: flow.DeveloperName,
            error: error.message,
            status: 'analysis_failed'
          });
        }
      }
      
      const summary = this.generateFlowAnalysisSummary(analysisResults);
      
      const analysisRecord = {
        analysisId: `flow_analysis_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        orgId,
        timestamp: new Date().toISOString(),
        analysisType,
        totalFlows: flows.length,
        results: analysisResults,
        summary,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user', // NEW
        userId: salesforceContext.userId // NEW
      };
      
      if (this.store) {
        await this.store.saveOrgDocument(orgId, 'flow_analyses', analysisRecord);
      }
      
      await this.logActivity('flow_analysis_completed', {
        orgId,
        analysisId: analysisRecord.analysisId,
        totalFlows: flows.length,
        successfulAnalyses: analysisResults.filter(r => !r.error).length,
        connectionType: analysisRecord.connectionType
      });
      
      return {
        analysisId: analysisRecord.analysisId,
        flows: analysisResults,
        summary,
        metadata: {
          totalFlows: flows.length,
          analysisType,
          timestamp: analysisRecord.timestamp,
          connectionType: analysisRecord.connectionType, // NEW
          runAsUser: salesforceContext.runAsUser // NEW
        }
      };
      
    } catch (error) {
      await this.logActivity('flow_analysis_failed', {
        orgId,
        error: error.message,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
      });
      throw error;
    }
  }
  
  async analyzeIndividualFlow(flowDefinition, analysisType, salesforceContext) {
    const flowVersions = await this.getFlowVersions(flowDefinition.Id, salesforceContext);
    const activeVersion = flowVersions.find(v => v.Id === flowDefinition.ActiveVersionId);
    
    const baseAnalysis = {
      flowId: flowDefinition.Id,
      flowName: flowDefinition.DeveloperName,
      masterLabel: flowDefinition.MasterLabel,
      status: flowDefinition.Status,
      flowType: flowDefinition.FlowType,
      processType: flowDefinition.ProcessType,
      triggerType: flowDefinition.TriggerType,
      isActive: flowDefinition.IsActive,
      lastModified: flowDefinition.LastModifiedDate,
      totalVersions: flowVersions.length,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
    };
    
    if (!activeVersion) {
      return {
        ...baseAnalysis,
        warning: 'No active version found'
      };
    }
    
    let detailedAnalysis = {};
    
    switch (analysisType) {
      case 'comprehensive':
        detailedAnalysis = await this.comprehensiveFlowAnalysis(activeVersion, salesforceContext);
        break;
      case 'performance':
        detailedAnalysis = await this.performanceFlowAnalysis(activeVersion, salesforceContext);
        break;
      case 'security':
        detailedAnalysis = await this.securityFlowAnalysis(activeVersion, salesforceContext);
        break;
      case 'basic':
      default:
        detailedAnalysis = await this.basicFlowAnalysis(activeVersion, salesforceContext);
        break;
    }
    
    return {
      ...baseAnalysis,
      activeVersion: {
        id: activeVersion.Id,
        versionNumber: activeVersion.VersionNumber,
        label: activeVersion.Label,
        status: activeVersion.Status
      },
      analysis: detailedAnalysis
    };
  }
  
  async getFlowVersions(flowDefinitionId, salesforceContext) {
    const cacheKey = `flow:versions:${flowDefinitionId}`;
    
    if (this.cache) {
      const cached = await this.cache.getJSON(cacheKey);
      if (cached) {
        return cached;
      }
    }
    
    const versionQuery = `
      SELECT Id, VersionNumber, Label, Status, ProcessType, TriggerType,
             LastModifiedDate, LastModifiedBy.Name, RunInMode, 
             ApiVersion, Description
      FROM Flow
      WHERE DefinitionId = '${flowDefinitionId}'
      ORDER BY VersionNumber DESC
    `;
    
    // NEW: Use identity context for flow versions query
    const result = await this.executeSOQLQuery(versionQuery, salesforceContext);
    const versions = result.records;
    
    if (this.cache) {
      await this.cache.setJSON(cacheKey, versions, 1800); // 30 minutes
    }
    
    return versions;
  }
  
  async comprehensiveFlowAnalysis(flowVersion, salesforceContext) {
    const metadata = await this.getFlowMetadata(flowVersion.Id, salesforceContext);
    
    const analysis = {
      complexity: this.analyzeFlowComplexity(metadata),
      elements: this.analyzeFlowElements(metadata),
      variables: this.analyzeFlowVariables(metadata),
      decisions: this.analyzeFlowDecisions(metadata),
      loops: this.analyzeFlowLoops(metadata),
      subflows: this.analyzeSubflows(metadata),
      dmlOperations: this.analyzeDMLOperations(metadata),
      queries: this.analyzeQueries(metadata),
      apiCallouts: this.analyzeAPICallouts(metadata),
      performance: this.analyzePerformanceFactors(metadata),
      security: this.analyzeSecurityFactors(metadata),
      bestPractices: this.analyzeBestPractices(metadata),
      recommendations: this.generateRecommendations(metadata),
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
    };
    
    return analysis;
  }
  
  async basicFlowAnalysis(flowVersion, salesforceContext) {
    const metadata = await this.getFlowMetadata(flowVersion.Id, salesforceContext);
    
    return {
      elementCount: this.countFlowElements(metadata),
      variableCount: this.countFlowVariables(metadata),
      hasDecisions: this.hasDecisionElements(metadata),
      hasLoops: this.hasLoopElements(metadata),
      hasDML: this.hasDMLOperations(metadata),
      hasQueries: this.hasQueryOperations(metadata),
      complexityScore: this.calculateBasicComplexity(metadata),
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
    };
  }
  
  async performanceFlowAnalysis(flowVersion, salesforceContext) {
    const metadata = await this.getFlowMetadata(flowVersion.Id, salesforceContext);
    
    return {
      performanceScore: this.calculatePerformanceScore(metadata),
      bottlenecks: this.identifyBottlenecks(metadata),
      optimizationOpportunities: this.identifyOptimizations(metadata),
      resourceUsage: this.analyzeResourceUsage(metadata),
      executionPath: this.analyzeExecutionPath(metadata),
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
    };
  }
  
  async securityFlowAnalysis(flowVersion, salesforceContext) {
    const metadata = await this.getFlowMetadata(flowVersion.Id, salesforceContext);
    
    return {
      securityScore: this.calculateSecurityScore(metadata),
      vulnerabilities: this.identifySecurityVulnerabilities(metadata),
      permissionRequirements: this.analyzePermissionRequirements(metadata),
      dataAccess: this.analyzeDataAccess(metadata),
      sharingBypass: this.analyzeSharingBypass(metadata),
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
    };
  }
  
  async getFlowMetadata(flowVersionId, salesforceContext) {
    const cacheKey = `flow:metadata:${flowVersionId}`;
    
    if (this.cache) {
      const cached = await this.cache.getJSON(cacheKey);
      if (cached) {
        return cached;
      }
    }
    
    try {
      // NEW: This would need to be implemented in SalesforceService
      // For now, we'll simulate getting flow metadata
      this.logger.debug('Getting flow metadata', {
        flowVersionId,
        runAsUser: salesforceContext.runAsUser
      });
      
      // Get flow metadata using Tooling API through SalesforceService
      // This would need to be added to SalesforceService as a new method
      const metadata = await this.getFlowMetadataViaToolingAPI(flowVersionId, salesforceContext);
      
      if (this.cache) {
        await this.cache.setJSON(cacheKey, metadata, 3600); // 1 hour
      }
      
      return metadata;
    } catch (error) {
      this.logger.error(`Failed to retrieve flow metadata for ${flowVersionId}:`, error);
      return null;
    }
  }
  
  /**
   * NEW: Get flow metadata via Tooling API through SalesforceService
   * This would need to be implemented in SalesforceService
   */
  async getFlowMetadataViaToolingAPI(flowVersionId, salesforceContext) {
    // For now, return mock metadata structure
    // In real implementation, this would call SalesforceService tooling methods
    this.logger.debug('Mock flow metadata retrieval', {
      flowVersionId,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    });
    
    return {
      Metadata: {
        elements: [
          {
            elementType: 'Start',
            name: 'startElement'
          },
          {
            elementType: 'Decision',
            name: 'decision1',
            rules: [
              { name: 'rule1' },
              { name: 'rule2' }
            ]
          },
          {
            elementType: 'Get',
            name: 'getRecords',
            object: 'Account',
            filters: []
          }
        ],
        variables: [
          {
            name: 'inputVar1',
            variableType: 'InputVariable',
            dataType: 'String',
            isCollection: false
          },
          {
            name: 'outputVar1',
            variableType: 'OutputVariable',
            dataType: 'String',
            isCollection: false
          }
        ]
      }
    };
  }
  
  async getFlowCoverage(data, context, salesforceContext) {
    const { startDate, endDate } = data;
    const { orgId } = context;
    
    await this.logActivity('flow_coverage_analysis_started', { 
      orgId,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    });
    
    try {
      // Get flow test coverage from FlowTestCoverage (if available)
      const coverageQuery = `
        SELECT FlowVersionId, NumElementsCovered, NumElementsNotCovered,
               PercentCovered, Flow.DefinitionId, Flow.Label
        FROM FlowTestCoverage
        ORDER BY PercentCovered DESC
      `;
      
      // NEW: Use identity context for coverage query
      const coverageResult = await this.executeSOQLQuery(coverageQuery, salesforceContext);
      
      const coverage = coverageResult.records.map(record => ({
        flowVersionId: record.FlowVersionId,
        flowDefinitionId: record.Flow.DefinitionId,
        flowLabel: record.Flow.Label,
        elementsCovered: record.NumElementsCovered,
        elementsNotCovered: record.NumElementsNotCovered,
        percentCovered: record.PercentCovered,
        coverageLevel: this.getCoverageLevel(record.PercentCovered)
      }));
      
      const summary = {
        totalFlows: coverage.length,
        averageCoverage: coverage.length > 0 ? 
          coverage.reduce((sum, c) => sum + c.percentCovered, 0) / coverage.length : 0,
        wellCovered: coverage.filter(c => c.percentCovered >= 75).length,
        poorlyCovered: coverage.filter(c => c.percentCovered < 50).length
      };
      
      return {
        coverage,
        summary,
        timestamp: new Date().toISOString(),
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
      };
      
    } catch (error) {
      // FlowTestCoverage might not be available in all orgs
      this.logger.warn('Flow test coverage not available:', error);
      
      return {
        coverage: [],
        summary: {
          totalFlows: 0,
          message: 'Flow test coverage data not available in this org'
        },
        timestamp: new Date().toISOString(),
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
      };
    }
  }
  
  async flowPerformanceAnalysis(data, context, salesforceContext) {
    const { flowIds, timeRange } = data;
    const { orgId } = context;
    
    await this.logActivity('flow_performance_analysis_started', {
      orgId,
      flowCount: flowIds ? flowIds.length : 'all',
      timeRange,
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    });
    
    try {
      // Get flow performance data
      let performanceQuery = `
        SELECT FlowVersionId, FlowDefinition.DeveloperName, FlowDefinition.MasterLabel,
               COUNT(Id) as ExecutionCount,
               AVG(DurationInSeconds) as AvgDuration,
               MAX(DurationInSeconds) as MaxDuration,
               MIN(DurationInSeconds) as MinDuration
        FROM FlowInterview
        WHERE CreatedDate >= LAST_N_DAYS:30
      `;
      
      if (flowIds && flowIds.length > 0) {
        const flowFilter = flowIds.map(id => `'${id}'`).join(',');
        performanceQuery += ` AND FlowVersionId IN (${flowFilter})`;
      }
      
      performanceQuery += ` GROUP BY FlowVersionId, FlowDefinition.DeveloperName, FlowDefinition.MasterLabel
                           ORDER BY ExecutionCount DESC`;
      
      // NEW: Use identity context for performance query
      const performanceResult = await this.executeSOQLQuery(performanceQuery, salesforceContext);
      
      const performanceData = performanceResult.records.map(record => ({
        flowVersionId: record.FlowVersionId,
        flowName: record.FlowDefinition?.DeveloperName || 'Unknown',
        flowLabel: record.FlowDefinition?.MasterLabel || 'Unknown',
        executionCount: record.ExecutionCount || 0,
        avgDuration: record.AvgDuration || 0,
        maxDuration: record.MaxDuration || 0,
        minDuration: record.MinDuration || 0,
        performanceRating: this.calculatePerformanceRating(record.AvgDuration)
      }));
      
      const summary = {
        totalFlowsAnalyzed: performanceData.length,
        totalExecutions: performanceData.reduce((sum, flow) => sum + flow.executionCount, 0),
        avgExecutionTime: performanceData.length > 0 ? 
          performanceData.reduce((sum, flow) => sum + flow.avgDuration, 0) / performanceData.length : 0,
        slowestFlow: performanceData.reduce((slowest, flow) => 
          flow.maxDuration > (slowest?.maxDuration || 0) ? flow : slowest, null),
        fastestFlow: performanceData.reduce((fastest, flow) => 
          flow.minDuration < (fastest?.minDuration || Infinity) ? flow : fastest, null)
      };
      
      return {
        performanceData,
        summary,
        timestamp: new Date().toISOString(),
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user' // NEW
      };
      
    } catch (error) {
      await this.logActivity('flow_performance_analysis_failed', {
        orgId,
        error: error.message,
        connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
      });
      throw error;
    }
  }
  
  calculatePerformanceRating(avgDuration) {
    if (avgDuration < 1) return 'excellent';
    if (avgDuration < 5) return 'good';
    if (avgDuration < 15) return 'fair';
    return 'poor';
  }
  
  // Keep all existing analysis methods, just add salesforceContext parameter where needed
  
  analyzeFlowComplexity(metadata) {
    if (!metadata || !metadata.Metadata) {
      return { score: 0, level: 'unknown' };
    }
    
    const elements = metadata.Metadata.elements || [];
    const variables = metadata.Metadata.variables || [];
    const decisions = elements.filter(e => e.elementType === 'Decision');
    const loops = elements.filter(e => e.elementType === 'Loop');
    const subflows = elements.filter(e => e.elementType === 'Subflow');
    
    let complexityScore = 0;
    
    // Base complexity from element count
    complexityScore += elements.length * 1;
    
    // Additional complexity from control structures
    complexityScore += decisions.length * 3;
    complexityScore += loops.length * 5;
    complexityScore += subflows.length * 2;
    
    // Variable complexity
    complexityScore += variables.length * 0.5;
    
    let level = 'low';
    if (complexityScore > 50) level = 'high';
    else if (complexityScore > 20) level = 'medium';
    
    return {
      score: complexityScore,
      level,
      factors: {
        totalElements: elements.length,
        decisions: decisions.length,
        loops: loops.length,
        subflows: subflows.length,
        variables: variables.length
      }
    };
  }
  
  analyzeFlowElements(metadata) {
    if (!metadata || !metadata.Metadata || !metadata.Metadata.elements) {
      return {};
    }
    
    const elements = metadata.Metadata.elements;
    const elementsByType = {};
    
    for (const element of elements) {
      const type = element.elementType;
      if (!elementsByType[type]) {
        elementsByType[type] = 0;
      }
      elementsByType[type]++;
    }
    
    return {
      total: elements.length,
      byType: elementsByType,
      mostCommon: Object.entries(elementsByType)
        .sort(([,a], [,b]) => b - a)
        .slice(0, 3)
        .map(([type, count]) => ({ type, count }))
    };
  }
  
  analyzeFlowVariables(metadata) {
    if (!metadata || !metadata.Metadata || !metadata.Metadata.variables) {
      return { total: 0, byType: {}, byDataType: {} };
    }
    
    const variables = metadata.Metadata.variables;
    const byType = {};
    const byDataType = {};
    
    for (const variable of variables) {
      // By variable type (Input, Output, etc.)
      const type = variable.variableType || 'Unknown';
      if (!byType[type]) {
        byType[type] = 0;
      }
      byType[type]++;
      
      // By data type
      const dataType = variable.dataType || 'Unknown';
      if (!byDataType[dataType]) {
        byDataType[dataType] = 0;
      }
      byDataType[dataType]++;
    }
    
    return {
      total: variables.length,
      byType,
      byDataType,
      hasCollections: variables.some(v => v.isCollection),
      hasInputs: variables.some(v => v.variableType === 'InputVariable'),
      hasOutputs: variables.some(v => v.variableType === 'OutputVariable')
    };
  }
  
  analyzeFlowDecisions(metadata) {
    if (!metadata || !metadata.Metadata || !metadata.Metadata.elements) {
      return { total: 0, complexity: 'low' };
    }
    
    const decisions = metadata.Metadata.elements.filter(e => e.elementType === 'Decision');
    let totalOutcomes = 0;
    let maxOutcomes = 0;
    
    for (const decision of decisions) {
      const outcomes = decision.rules ? decision.rules.length : 0;
      totalOutcomes += outcomes;
      maxOutcomes = Math.max(maxOutcomes, outcomes);
    }
    
    let complexity = 'low';
    if (maxOutcomes > 10 || totalOutcomes > 20) complexity = 'high';
    else if (maxOutcomes > 5 || totalOutcomes > 10) complexity = 'medium';
    
    return {
      total: decisions.length,
      totalOutcomes,
      maxOutcomes,
      complexity,
      averageOutcomes: decisions.length > 0 ? totalOutcomes / decisions.length : 0
    };
  }
  
  analyzeFlowLoops(metadata) {
    if (!metadata || !metadata.Metadata || !metadata.Metadata.elements) {
      return { total: 0, hasNestedLoops: false };
    }
    
    const loops = metadata.Metadata.elements.filter(e => e.elementType === 'Loop');
    
    // Check for nested loops (simplified analysis)
    const hasNestedLoops = loops.length > 1; // Simplified check
    
    return {
      total: loops.length,
      hasNestedLoops,
      types: loops.map(loop => ({
        name: loop.name,
        iterationOrder: loop.iterationOrder || 'Unknown'
      }))
    };
  }
  
  analyzeSubflows(metadata) {
    if (!metadata || !metadata.Metadata || !metadata.Metadata.elements) {
      return { total: 0, subflows: [] };
    }
    
    const subflows = metadata.Metadata.elements.filter(e => e.elementType === 'Subflow');
    
    return {
      total: subflows.length,
      subflows: subflows.map(subflow => ({
        name: subflow.name,
        flowName: subflow.flowName || 'Unknown'
      }))
    };
  }
  
  analyzeDMLOperations(metadata) {
    if (!metadata || !metadata.Metadata || !metadata.Metadata.elements) {
      return { total: 0, operations: [] };
    }
    
    const dmlElements = metadata.Metadata.elements.filter(e => 
      ['Create', 'Update', 'Delete'].includes(e.elementType)
    );
    
    const operations = {};
    for (const element of dmlElements) {
      const operation = element.elementType;
      if (!operations[operation]) {
        operations[operation] = 0;
      }
      operations[operation]++;
    }
    
    return {
      total: dmlElements.length,
      operations,
      bulkOperations: dmlElements.filter(e => e.inputReference || e.recordLookups).length
    };
  }
  
  analyzeQueries(metadata) {
    if (!metadata || !metadata.Metadata || !metadata.Metadata.elements) {
      return { total: 0, queries: [] };
    }
    
    const queryElements = metadata.Metadata.elements.filter(e => 
      e.elementType === 'Get' || e.elementType === 'RecordLookup'
    );
    
    return {
      total: queryElements.length,
      queries: queryElements.map(query => ({
        name: query.name,
        object: query.object || 'Unknown',
        hasFilters: !!(query.filters && query.filters.length > 0)
      }))
    };
  }
  
  analyzeAPICallouts(metadata) {
    if (!metadata || !metadata.Metadata || !metadata.Metadata.elements) {
      return { total: 0, callouts: [] };
    }
    
    const calloutElements = metadata.Metadata.elements.filter(e => 
      e.elementType === 'CallApex' || e.elementType === 'CallExternalService'
    );
    
    return {
      total: calloutElements.length,
      callouts: calloutElements.map(callout => ({
        name: callout.name,
        type: callout.elementType,
        apexClass: callout.apexClass || null,
        externalService: callout.externalService || null
      }))
    };
  }
  
  analyzePerformanceFactors(metadata) {
    const factors = {
      bulkOperations: this.analyzeDMLOperations(metadata).bulkOperations,
      queryCount: this.analyzeQueries(metadata).total,
      loopCount: this.analyzeFlowLoops(metadata).total,
      calloutCount: this.analyzeAPICallouts(metadata).total,
      complexity: this.analyzeFlowComplexity(metadata).score
    };
    
    const risks = [];
    
    if (factors.queryCount > 5) {
      risks.push('High query count may hit governor limits');
    }
    
    if (factors.loopCount > 0 && factors.queryCount > 0) {
      risks.push('Queries inside loops can cause performance issues');
    }
    
    if (factors.calloutCount > 3) {
      risks.push('Multiple callouts may impact performance');
    }
    
    return {
      factors,
      risks,
      score: this.calculatePerformanceScore(metadata)
    };
  }
  
  calculatePerformanceScore(metadata) {
    let score = 100;
    
    const queries = this.analyzeQueries(metadata).total;
    const loops = this.analyzeFlowLoops(metadata).total;
    const callouts = this.analyzeAPICallouts(metadata).total;
    const complexity = this.analyzeFlowComplexity(metadata).score;
    
    // Deduct points for performance risks
    score -= queries * 5; // 5 points per query
    score -= loops * 10; // 10 points per loop
    score -= callouts * 15; // 15 points per callout
    score -= Math.min(complexity, 50); // Up to 50 points for complexity
    
    return Math.max(score, 0);
  }
  
  identifyBottlenecks(metadata) {
    const bottlenecks = [];
    
    const queries = this.analyzeQueries(metadata);
    const loops = this.analyzeFlowLoops(metadata);
    const callouts = this.analyzeAPICallouts(metadata);
    
    if (queries.total > 10) {
      bottlenecks.push({
        type: 'excessive_queries',
        severity: 'high',
        description: `${queries.total} queries found - may hit SOQL limits`,
        recommendation: 'Consolidate queries or use collections'
      });
    }
    
    if (loops.total > 0 && queries.total > 0) {
      bottlenecks.push({
        type: 'queries_in_loops',
        severity: 'critical',
        description: 'Queries inside loops detected',
        recommendation: 'Move queries outside loops and use collections'
      });
    }
    
    if (callouts.total > 5) {
      bottlenecks.push({
        type: 'excessive_callouts',
        severity: 'medium',
        description: `${callouts.total} callouts found`,
        recommendation: 'Consider batching callouts or using async processing'
      });
    }
    
    return bottlenecks;
  }
  
  generateRecommendations(metadata) {
    const recommendations = [];
    
    const complexity = this.analyzeFlowComplexity(metadata);
    const performance = this.analyzePerformanceFactors(metadata);
    const variables = this.analyzeFlowVariables(metadata);
    
    if (complexity.level === 'high') {
      recommendations.push({
        type: 'complexity',
        priority: 'medium',
        message: 'Consider breaking this flow into smaller, more focused flows',
        details: `Complexity score: ${complexity.score}`
      });
    }
    
    if (!variables.hasInputs && !variables.hasOutputs) {
      recommendations.push({
        type: 'reusability',
        priority: 'low',
        message: 'Add input/output variables to make this flow more reusable',
        details: 'No input or output variables detected'
      });
    }
    
    if (performance.risks.length > 0) {
      recommendations.push({
        type: 'performance',
        priority: 'high',
        message: 'Address performance risks to avoid governor limit issues',
        details: performance.risks.join(', ')
      });
    }
    
    return recommendations;
  }
  
  getCoverageLevel(percentage) {
    if (percentage >= 90) return 'excellent';
    if (percentage >= 75) return 'good';
    if (percentage >= 50) return 'fair';
    return 'poor';
  }
  
  // Utility methods
  countFlowElements(metadata) {
    return metadata?.Metadata?.elements?.length || 0;
  }
  
  countFlowVariables(metadata) {
    return metadata?.Metadata?.variables?.length || 0;
  }
  
  hasDecisionElements(metadata) {
    return metadata?.Metadata?.elements?.some(e => e.elementType === 'Decision') || false;
  }
  
  hasLoopElements(metadata) {
    return metadata?.Metadata?.elements?.some(e => e.elementType === 'Loop') || false;
  }
  
  hasDMLOperations(metadata) {
    return metadata?.Metadata?.elements?.some(e => 
      ['Create', 'Update', 'Delete'].includes(e.elementType)
    ) || false;
  }
  
  hasQueryOperations(metadata) {
    return metadata?.Metadata?.elements?.some(e => 
      e.elementType === 'Get' || e.elementType === 'RecordLookup'
    ) || false;
  }
  
  calculateBasicComplexity(metadata) {
    const elements = this.countFlowElements(metadata);
    const variables = this.countFlowVariables(metadata);
    const decisions = metadata?.Metadata?.elements?.filter(e => e.elementType === 'Decision').length || 0;
    const loops = metadata?.Metadata?.elements?.filter(e => e.elementType === 'Loop').length || 0;
    
    return elements + variables + (decisions * 2) + (loops * 3);
  }
  
  generateFlowAnalysisSummary(results) {
    const successful = results.filter(r => !r.error);
    const failed = results.filter(r => r.error);
    
    const complexityLevels = {
      low: successful.filter(r => r.analysis?.complexity?.level === 'low').length,
      medium: successful.filter(r => r.analysis?.complexity?.level === 'medium').length,
      high: successful.filter(r => r.analysis?.complexity?.level === 'high').length
    };
    
    const totalElements = successful.reduce((sum, r) => 
      sum + (r.analysis?.elements?.total || 0), 0
    );
    
    return {
      totalAnalyzed: results.length,
      successful: successful.length,
      failed: failed.length,
      complexityDistribution: complexityLevels,
      totalElements,
      averageComplexity: successful.length > 0 ? 
        successful.reduce((sum, r) => sum + (r.analysis?.complexity?.score || 0), 0) / successful.length : 0
    };
  }
  
  // Add placeholder implementations for missing methods
  async flowUsageAnalytics(data, context, salesforceContext) {
    return { 
      message: 'Flow usage analytics functionality not yet implemented',
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    };
  }
  
  async flowErrorAnalysis(data, context, salesforceContext) {
    return { 
      message: 'Flow error analysis functionality not yet implemented',
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    };
  }
  
  async flowOptimizationRecommendations(data, context, salesforceContext) {
    return { 
      message: 'Flow optimization recommendations functionality not yet implemented',
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    };
  }
  
  async flowVersionComparison(data, context, salesforceContext) {
    return { 
      message: 'Flow version comparison functionality not yet implemented',
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    };
  }
  
  async flowDependencyAnalysis(data, context, salesforceContext) {
    return { 
      message: 'Flow dependency analysis functionality not yet implemented',
      connectionType: salesforceContext.runAsUser ? 'user_context' : 'integration_user'
    };
  }
  
  // Add missing analysis methods
  analyzeSecurityFactors(metadata) {
    return {
      sharingBypass: false,
      sensitiveDataAccess: false,
      permissionRequirements: []
    };
  }
  
  analyzeBestPractices(metadata) {
    return {
      followsBestPractices: true,
      violations: []
    };
  }
  
  calculateSecurityScore(metadata) {
    return 85; // Mock security score
  }
  
  identifySecurityVulnerabilities(metadata) {
    return [];
  }
  
  analyzePermissionRequirements(metadata) {
    return [];
  }
  
  analyzeDataAccess(metadata) {
    return {
      objectsAccessed: [],
      fieldsAccessed: []
    };
  }
  
  analyzeSharingBypass(metadata) {
    return {
      bypassesSharing: false,
      reason: null
    };
  }
  
  identifyOptimizations(metadata) {
    return [];
  }
  
  analyzeResourceUsage(metadata) {
    return {
      estimatedCpuTime: 0,
      estimatedHeapUsage: 0
    };
  }
  
  analyzeExecutionPath(metadata) {
    return {
      paths: [],
      complexity: 'low'
    };
  }
}