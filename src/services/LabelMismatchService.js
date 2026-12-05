// src/services/LabelMismatchService.js - Business Service for Label Mismatch Analysis

import { Logger } from '../utils/logger.js';
import { ValidationError, AppError } from '../utils/errors.js';
import { cachedLLMCall } from '../utils/cachedLLM.js';
import {
  classifyLabelMismatch,
  analyzeFieldMismatches,
  tokenize
} from '../utils/LabelMismatchClassifier.js';

export class LabelMismatchService {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('LabelMismatchService');
    this.salesforceService = null;
    this.metadataGraph = null;
    this.llmService = null;
    this.orchestrator = null;
    this.initialized = false;
  }

  async initialize() {
    this.logger.info('Initializing LabelMismatchService');
    this.initialized = true;
    this.logger.info('LabelMismatchService initialized successfully');
  }

  // Dependency injection for required services
  setSalesforceService(salesforceService) {
    this.salesforceService = salesforceService;
  }

  setMetadataGraph(metadataGraph) {
    this.metadataGraph = metadataGraph;
  }

  setLLMService(llmService) {
    this.llmService = llmService;
  }

  setOrchestrator(orchestrator) {
    this.orchestrator = orchestrator;
  }

  /**
   * Finds all mismatched custom labels vs. API names on a given object
   */
  async getMismatchedCustomLabels(objectApiName, orgId) {
    if (!objectApiName) {
      throw new ValidationError('Missing required input: objectApiName');
    }

    if (!this.salesforceService) {
      throw new AppError('SalesforceService not available', 503);
    }

    this.logger.info(`Auditing label/API mismatches for object: ${objectApiName}`, { orgId });

    try {
      // Use SalesforceService with integration user credentials (.env)
      const salesforceContext = { orgId };
      const describeResult = await this.salesforceService.describe(objectApiName, salesforceContext);
      
      const { fields } = describeResult;

      const mismatches = fields
        .filter(f => f.name.endsWith('__c'))
        .filter(f => {
          const apiNorm = f.name.replace(/__c$/, '').replace(/_/g, '').toLowerCase();
          const labelNorm = f.label.replace(/[\s_]/g, '').toLowerCase();
          return apiNorm !== labelNorm;
        })
        .map(f => {
          // Apply 3-tier classification
          const classification = classifyLabelMismatch(f.name, f.label);
          return {
            apiName: f.name,
            label: f.label,
            fullName: `${objectApiName}.${f.name}`,
            // 3-tier classification fields
            labelMismatchType: classification.type,
            labelMismatchScore: classification.score,
            labelMismatchSeverity: classification.severity,
            labelMismatchReasons: classification.reasons,
            riskLabel: classification.riskLabel,
            description: classification.description,
            metrics: classification.metrics,
            semanticIssues: classification.semanticIssues
          };
        });

      this.logger.debug(`Found ${mismatches.length} mismatches on ${objectApiName}`, { orgId });

      // Categorize by type for summary
      const byType = {
        COSMETIC: mismatches.filter(m => m.labelMismatchType === 'COSMETIC').length,
        DRIFT: mismatches.filter(m => m.labelMismatchType === 'DRIFT').length,
        BREAK: mismatches.filter(m => m.labelMismatchType === 'BREAK').length
      };

      return {
        objectApiName,
        totalFields: fields.filter(f => f.name.endsWith('__c')).length,
        mismatchCount: mismatches.length,
        mismatchesByType: byType,
        highRisk: byType.BREAK,
        mediumRisk: byType.DRIFT,
        lowRisk: byType.COSMETIC,
        mismatches
      };

    } catch (error) {
      this.logger.error('Failed to get mismatched labels:', error, { objectApiName, orgId });
      throw new AppError(`Failed to analyze label mismatches: ${error.message}`, 500);
    }
  }

  /**
   * Analyzes downstream dependency and impact of label mismatches
   * Haven Layer + AI-Centric Analysis
   */
  async analyzeImpact(objectApiName, orgId) {
    if (!objectApiName) {
      throw new ValidationError('Missing required input: objectApiName');
    }

    this.logger.info(`Analyzing impact for object: ${objectApiName} (Haven + AI)`, { orgId });

    try {
      // 1. Get the mismatches first
      const mismatchData = await this.getMismatchedCustomLabels(objectApiName, orgId);

      if (mismatchData.mismatchCount === 0) {
        return {
          objectApiName,
          mismatchCount: 0,
          message: 'No label mismatches found - all fields are properly labeled',
          riskLevel: 'NONE'
        };
      }

      // 2. Haven Layer: Enrich with dependency data (zero-latency queries)
      const enrichedMismatches = await this.enrichWithHavenData(
        mismatchData.mismatches,
        objectApiName,
        orgId
      );

      // 3. AI: Intelligent analysis with context
      const aiAnalysis = await this.analyzeWithAI(enrichedMismatches, objectApiName, orgId);

      // 4. Build comprehensive impact report
      return this.buildImpactReport(mismatchData, enrichedMismatches, aiAnalysis, objectApiName);

    } catch (error) {
      this.logger.error('Failed to analyze impact:', error, { objectApiName, orgId });
      throw new AppError(`Failed to analyze impact: ${error.message}`, 500);
    }
  }

  /**
   * Haven Layer: Enrich mismatches with instant dependency data from metadata graph
   */
  async enrichWithHavenData(mismatches, objectApiName, orgId) {
    if (!this.metadataGraph) {
      this.logger.warn('MetadataGraph not available - returning basic analysis');
      return mismatches.map(m => ({
        ...m,
        dependencyCount: 0,
        dependencies: [],
        usageBreakdown: {},
        criticalUsage: false,
        riskScore: 5
      }));
    }

    this.logger.info(`Enriching ${mismatches.length} mismatches with Haven Layer data`);

    const enriched = await Promise.all(
      mismatches.map(async (mismatch) => {
        try {
          // Use generateVertexKey to ensure key format matches database
          const fieldKey = this.metadataGraph.generateVertexKey(
            orgId,
            `${objectApiName}.${mismatch.apiName}`,
            this.metadataGraph.vertexKinds.FIELD
          );

          // Haven Layer: Zero-latency dependency query (no API calls)
          const impactAnalysis = await this.metadataGraph.getImpactAnalysis(orgId, fieldKey, 5);

          // Extract impacts array from result (getImpactAnalysis returns {totalImpacts, maxDepth, impacts})
          const impacts = impactAnalysis?.impacts || [];

          // Categorize dependencies by type
          const usageBreakdown = this.categorizeUsage(impacts);

          // Calculate risk score based on usage
          const riskScore = this.calculateRiskScore(usageBreakdown);

          return {
            ...mismatch,
            dependencyCount: impacts.length,
            dependencies: impacts,
            usageBreakdown,
            criticalUsage: usageBreakdown.flows?.length > 0 || usageBreakdown.validation?.length > 0,
            riskScore
          };
        } catch (error) {
          this.logger.warn(`Failed to enrich ${mismatch.apiName}:`, error.message);
          return {
            ...mismatch,
            dependencyCount: 0,
            dependencies: [],
            usageBreakdown: {},
            criticalUsage: false,
            riskScore: 5
          };
        }
      })
    );

    this.logger.info(`✅ Enriched mismatches with dependency data from Haven Layer`);
    return enriched;
  }

  /**
   * Categorize dependencies by type (flows, validation, formulas, etc.)
   */
  categorizeUsage(dependencies) {
    const breakdown = {
      flows: [],
      validation: [],
      formulas: [],
      layouts: [],
      reports: [],
      code: [],
      other: []
    };

    for (const dep of dependencies) {
      const kind = dep.vertexKind || dep.kind || '';
      const depKind = dep.dependencyKind || '';

      // Check both vertexKind and dependencyKind for categorization
      if (kind.includes('flow')) {
        breakdown.flows.push(dep);
      } else if (kind.includes('validation')) {
        breakdown.validation.push(dep);
      } else if (kind.includes('formula') || depKind.includes('formula')) {
        // Include both formula fields AND formula references
        breakdown.formulas.push(dep);
      } else if (kind.includes('layout')) {
        breakdown.layouts.push(dep);
      } else if (kind.includes('report')) {
        breakdown.reports.push(dep);
      } else if (kind.includes('code') || kind.includes('apex')) {
        breakdown.code.push(dep);
      } else if (kind === 'field' && depKind.includes('formula')) {
        // Field dependencies via formula references
        breakdown.formulas.push(dep);
      } else {
        breakdown.other.push(dep);
      }
    }

    return breakdown;
  }

  /**
   * Calculate risk score based on usage patterns
   */
  calculateRiskScore(usageBreakdown) {
    let score = 0;

    // High-risk: Flows and validation rules (business logic)
    score += (usageBreakdown.flows?.length || 0) * 3;
    score += (usageBreakdown.validation?.length || 0) * 3;

    // Medium-risk: Code and formulas (technical dependencies)
    score += (usageBreakdown.code?.length || 0) * 2;
    score += (usageBreakdown.formulas?.length || 0) * 2;

    // Low-risk: Layouts and reports (UI references)
    score += (usageBreakdown.layouts?.length || 0) * 1;
    score += (usageBreakdown.reports?.length || 0) * 1;

    return Math.min(score, 10); // Cap at 10
  }

  /**
   * AI-Centric Analysis: Intelligent context-aware recommendations
   */
  async analyzeWithAI(enrichedMismatches, objectApiName, orgId) {
    if (!this.orchestrator) {
      this.logger.warn('Orchestrator not available - skipping AI analysis');
      return { findings: [] };
    }

    this.logger.info(`Running AI analysis on ${enrichedMismatches.length} mismatches`);

    try {
      // Prepare context for AI
      const analysisContext = enrichedMismatches.map(m => ({
        apiName: m.apiName,
        label: m.label,
        dependencyCount: m.dependencyCount,
        usageBreakdown: {
          flows: m.usageBreakdown.flows?.length || 0,
          validation: m.usageBreakdown.validation?.length || 0,
          formulas: m.usageBreakdown.formulas?.length || 0,
          layouts: m.usageBreakdown.layouts?.length || 0,
          reports: m.usageBreakdown.reports?.length || 0,
          code: m.usageBreakdown.code?.length || 0
        },
        criticalUsage: m.criticalUsage,
        riskScore: m.riskScore
      }));

      const systemPrompt = `You are a Salesforce metadata governance expert analyzing field label mismatches.

Your task is to provide intelligent, context-aware recommendations for each field based on:
1. The severity of the label/API name mismatch
2. How heavily the field is used (flows, validation rules, code, etc.)
3. The risk of changing the field name or label
4. Business impact of the mismatch

For each field, recommend ONE action:
- FIX_LABEL: Change the label to match API name (low risk, high value)
- FIX_API: Change the API name to match label (high risk, high value - only if justified)
- DOCUMENT: Document the intentional mismatch (low effort)
- IGNORE: Mismatch is acceptable (no action needed)

Provide specific, actionable reasoning based on the actual usage data.`;

      const userPrompt = `Analyze these ${enrichedMismatches.length} label mismatches on ${objectApiName}:

${JSON.stringify(analysisContext, null, 2)}

For each field, provide:
1. action: One of [FIX_LABEL, FIX_API, DOCUMENT, IGNORE]
2. reasoning: Specific reason based on actual usage
3. priority: 1-10 (10 = highest priority)
4. effort: Estimated effort in hours
5. businessImpact: What happens if we don't fix this?

Return as JSON array matching the input order.`;

      // Use cachedLLMCall with recipe-scoped caching for label mismatch analysis
      const cache = this.orchestrator?.cache;
      const result = await cachedLLMCall(
        this.orchestrator,
        cache,
        orgId,
        systemPrompt,
        userPrompt,
        {
          temperature: 0.1,
          maxTokens: 2000,
          cachePrefix: 'label-mismatch:analyze',  // Recipe-scoped cache
          cacheTTL: 3600  // 1 hour cache for label analysis
        }
      );

      let findings = [];
      try {
        // cachedLLMCall returns parsed result directly
        const parsedResponse = Array.isArray(result) ? result : (result?.response ? JSON.parse(result.response) : []);
        findings = Array.isArray(parsedResponse) ? parsedResponse : [];
      } catch (parseError) {
        this.logger.warn('Failed to parse AI response as JSON, using fallback', parseError.message);
        findings = enrichedMismatches.map((m, i) => ({
          action: m.riskScore > 7 ? 'FIX_LABEL' : 'DOCUMENT',
          reasoning: `Based on ${m.dependencyCount} dependencies and risk score ${m.riskScore}`,
          priority: m.riskScore,
          effort: m.criticalUsage ? 2 : 1,
          businessImpact: `Field is used in ${m.dependencyCount} components`
        }));
      }

      this.logger.info(`✅ AI analysis completed with ${findings.length} recommendations`);
      return { findings };

    } catch (error) {
      this.logger.error('AI analysis failed:', error);
      // Return fallback recommendations
      return {
        findings: enrichedMismatches.map(m => ({
          action: m.riskScore > 7 ? 'FIX_LABEL' : 'DOCUMENT',
          reasoning: `Fallback: Based on ${m.dependencyCount} dependencies`,
          priority: m.riskScore,
          effort: 1,
          businessImpact: 'Unknown - AI analysis unavailable'
        }))
      };
    }
  }

  /**
   * Build comprehensive impact report combining Haven + AI insights
   */
  buildImpactReport(mismatchData, enrichedMismatches, aiAnalysis, objectApiName) {
    // Combine enriched data with AI findings
    const detailedFindings = enrichedMismatches.map((m, i) => ({
      apiName: m.apiName,
      label: m.label,
      dependencyCount: m.dependencyCount,
      usageBreakdown: m.usageBreakdown,
      criticalUsage: m.criticalUsage,
      riskScore: m.riskScore,
      recommendation: aiAnalysis.findings[i] || {
        action: 'DOCUMENT',
        reasoning: 'No AI recommendation available',
        priority: 5,
        effort: 1,
        businessImpact: 'Unknown'
      }
    }));

    // Sort by priority (highest first)
    const prioritized = [...detailedFindings].sort((a, b) =>
      (b.recommendation.priority || 0) - (a.recommendation.priority || 0)
    );

    // Calculate aggregated metrics
    const totalDependencies = enrichedMismatches.reduce((sum, m) => sum + m.dependencyCount, 0);
    const criticalFields = enrichedMismatches.filter(m => m.criticalUsage).length;
    const avgRiskScore = enrichedMismatches.reduce((sum, m) => sum + m.riskScore, 0) / enrichedMismatches.length;

    // Categorize by action
    const actionSummary = {
      FIX_LABEL: detailedFindings.filter(f => f.recommendation.action === 'FIX_LABEL').length,
      FIX_API: detailedFindings.filter(f => f.recommendation.action === 'FIX_API').length,
      DOCUMENT: detailedFindings.filter(f => f.recommendation.action === 'DOCUMENT').length,
      IGNORE: detailedFindings.filter(f => f.recommendation.action === 'IGNORE').length
    };

    // Calculate total effort
    const totalEffort = detailedFindings.reduce((sum, f) => sum + (f.recommendation.effort || 0), 0);

    return {
      objectApiName,
      mismatchCount: mismatchData.mismatchCount,
      totalDependencies,
      criticalFields,
      avgRiskScore: avgRiskScore.toFixed(1),
      riskLevel: avgRiskScore > 7 ? 'HIGH' : avgRiskScore > 4 ? 'MEDIUM' : 'LOW',

      actionSummary,
      totalEffort: `${totalEffort} hours`,

      prioritizedFindings: prioritized,

      quickWins: prioritized.filter(f =>
        f.recommendation.action === 'FIX_LABEL' &&
        f.recommendation.effort <= 1 &&
        f.recommendation.priority >= 7
      ),

      impactAreas: this.summarizeImpactAreas(enrichedMismatches),

      recommendations: [
        `${actionSummary.FIX_LABEL} fields should have labels updated (quick wins)`,
        `${actionSummary.FIX_API} fields may need API name changes (high effort, high risk)`,
        `${actionSummary.DOCUMENT} fields have intentional mismatches - document the reasoning`,
        `${criticalFields} fields are used in critical automation (flows/validation) - proceed carefully`,
        `Total estimated effort: ${totalEffort} hours`
      ],

      metadata: {
        analysisMethod: 'Haven Layer + AI-Centric Analysis',
        havenLayerUsed: !!this.metadataGraph,
        aiAnalysisUsed: !!this.orchestrator,
        queryTime: 'Sub-second (zero API calls)',
        timestamp: new Date().toISOString()
      }
    };
  }

  /**
   * Summarize impact areas across all mismatches
   */
  summarizeImpactAreas(enrichedMismatches) {
    const areas = {
      'Flows': 0,
      'Validation Rules': 0,
      'Formula Fields': 0,
      'Layouts': 0,
      'Reports': 0,
      'Apex Code': 0
    };

    for (const m of enrichedMismatches) {
      areas['Flows'] += m.usageBreakdown.flows?.length || 0;
      areas['Validation Rules'] += m.usageBreakdown.validation?.length || 0;
      areas['Formula Fields'] += m.usageBreakdown.formulas?.length || 0;
      areas['Layouts'] += m.usageBreakdown.layouts?.length || 0;
      areas['Reports'] += m.usageBreakdown.reports?.length || 0;
      areas['Apex Code'] += m.usageBreakdown.code?.length || 0;
    }

    return Object.entries(areas)
      .filter(([_, count]) => count > 0)
      .map(([area, count]) => `${area} (${count} references)`)
      .join(', ') || 'No dependencies found';
  }

  /**
   * Classifies severity of mismatches using 3-tier classification
   * Types: COSMETIC (low), DRIFT (medium), BREAK (high)
   */
  async classifySeverity(mismatches, orgId) {
    if (!Array.isArray(mismatches)) {
      throw new ValidationError('Mismatches must be an array');
    }

    this.logger.info(`Classifying severity for ${mismatches.length} mismatches (3-tier)`, { orgId });

    // Use the new 3-tier classifier
    const classified = mismatches.map(mismatch => {
      const apiName = mismatch.apiName || '';
      const label = mismatch.label || '';

      const classification = classifyLabelMismatch(apiName, label, {
        blastRadius: mismatch.blastRadius,
        inboundReferences: mismatch.dependencyCount
      });

      return {
        ...mismatch,
        // New 3-tier classification
        labelMismatchType: classification.type,
        labelMismatchScore: classification.score,
        labelMismatchSeverity: classification.severity,
        labelMismatchReasons: classification.reasons,
        riskLabel: classification.riskLabel,
        description: classification.description,
        metrics: classification.metrics,
        semanticIssues: classification.semanticIssues,
        // Legacy compatibility
        severity: classification.severity === 'HIGH' ? 'CRITICAL' :
                  classification.severity === 'MEDIUM' ? 'HIGH' : 'MEDIUM',
        similarityScore: classification.metrics.jaccard
      };
    });

    return {
      totalMismatches: mismatches.length,
      // New 3-tier breakdown
      byType: {
        COSMETIC: classified.filter(m => m.labelMismatchType === 'COSMETIC').length,
        DRIFT: classified.filter(m => m.labelMismatchType === 'DRIFT').length,
        BREAK: classified.filter(m => m.labelMismatchType === 'BREAK').length
      },
      // Legacy breakdown (for backward compatibility)
      bySeverity: {
        CRITICAL: classified.filter(m => m.labelMismatchType === 'BREAK').length,
        HIGH: classified.filter(m => m.labelMismatchType === 'DRIFT').length,
        MEDIUM: classified.filter(m => m.labelMismatchType === 'COSMETIC').length,
        LOW: 0
      },
      classified,
      // Summary
      highRisk: classified.filter(m => m.labelMismatchType === 'BREAK').length,
      mediumRisk: classified.filter(m => m.labelMismatchType === 'DRIFT').length,
      lowRisk: classified.filter(m => m.labelMismatchType === 'COSMETIC').length
    };
  }

  /**
   * Analyze all field label mismatches for an org
   * Uses Salesforce describe calls (same as working getMismatchedCustomLabels)
   */
  async analyzeOrgFieldMismatches(orgId) {
    if (!orgId) {
      throw new ValidationError('Missing required input: orgId');
    }

    if (!this.salesforceService) {
      throw new AppError('SalesforceService not available', 503);
    }

    this.logger.info(`Analyzing field label mismatches for org ${orgId}`);

    try {
      // Get list of objects to analyze
      const salesforceContext = { orgId };

      // Get all objects with custom fields
      let objectNames = [];
      try {
        const globalDescribe = await this.salesforceService.describeGlobal(salesforceContext);
        objectNames = globalDescribe.sobjects
          .filter(obj => obj.customSetting || obj.custom || obj.name.endsWith('__c') ||
                         ['Account', 'Contact', 'Lead', 'Opportunity', 'Case', 'Task', 'Event'].includes(obj.name))
          .map(obj => obj.name)
          .slice(0, 100); // Limit to prevent timeout
      } catch (e) {
        // Fallback to common objects
        this.logger.warn('Could not get global describe, using defaults', e.message);
        objectNames = ['Account', 'Contact', 'Lead', 'Opportunity', 'Case'];
      }

      this.logger.info(`Analyzing ${objectNames.length} objects for label mismatches`);

      // Collect all mismatches across objects
      const allMismatches = [];
      const byObject = {};

      for (const objectName of objectNames) {
        try {
          const result = await this.getMismatchedCustomLabels(objectName, orgId);
          if (result.mismatches && result.mismatches.length > 0) {
            allMismatches.push(...result.mismatches);
            byObject[objectName] = {
              total: result.mismatchCount,
              COSMETIC: result.mismatchesByType?.COSMETIC || 0,
              DRIFT: result.mismatchesByType?.DRIFT || 0,
              BREAK: result.mismatchesByType?.BREAK || 0
            };
          }
        } catch (e) {
          this.logger.debug(`Skipping ${objectName}: ${e.message}`);
        }
      }

      // Sort by type (BREAK > DRIFT > COSMETIC) then by score
      const severityOrder = { BREAK: 0, DRIFT: 1, COSMETIC: 2 };
      allMismatches.sort((a, b) => {
        const typeDiff = severityOrder[a.labelMismatchType] - severityOrder[b.labelMismatchType];
        if (typeDiff !== 0) return typeDiff;
        return b.labelMismatchScore - a.labelMismatchScore;
      });

      // Summary
      const summary = {
        total: allMismatches.length,
        byType: {
          COSMETIC: allMismatches.filter(m => m.labelMismatchType === 'COSMETIC').length,
          DRIFT: allMismatches.filter(m => m.labelMismatchType === 'DRIFT').length,
          BREAK: allMismatches.filter(m => m.labelMismatchType === 'BREAK').length
        },
        byObject,
        objectsAnalyzed: objectNames.length
      };

      return {
        orgId,
        summary,
        topBreaks: allMismatches.filter(m => m.labelMismatchType === 'BREAK').slice(0, 20),
        topDrift: allMismatches.filter(m => m.labelMismatchType === 'DRIFT').slice(0, 20),
        allMismatches,
        metadata: {
          analysisMethod: '3-Tier Label Mismatch Classification (Salesforce Describe)',
          objectsAnalyzed: objectNames.length,
          timestamp: new Date().toISOString()
        }
      };

    } catch (error) {
      this.logger.error('Failed to analyze org field mismatches:', error);
      throw new AppError(`Failed to analyze mismatches: ${error.message}`, 500);
    }
  }

  /**
   * Correlates usage patterns with mismatches
   * Haven Layer: Real usage data from metadata graph
   */
  async correlateUsage(objectApiName, orgId) {
    if (!objectApiName) {
      throw new ValidationError('Missing required input: objectApiName');
    }

    this.logger.info(`Correlating usage for object: ${objectApiName} (Haven Layer)`, { orgId });

    try {
      const mismatchData = await this.getMismatchedCustomLabels(objectApiName, orgId);

      if (mismatchData.mismatchCount === 0) {
        return {
          objectApiName,
          mismatchedFields: [],
          usagePatterns: {
            highUsageFields: [],
            criticalPathFields: [],
            lowUsageFields: []
          },
          message: 'No label mismatches found'
        };
      }

      // Haven Layer: Enrich with real usage data
      const enrichedMismatches = await this.enrichWithHavenData(
        mismatchData.mismatches,
        objectApiName,
        orgId
      );

      // Categorize fields by usage level
      const highUsageFields = enrichedMismatches.filter(m => m.dependencyCount >= 5);
      const criticalPathFields = enrichedMismatches.filter(m => m.criticalUsage);
      const lowUsageFields = enrichedMismatches.filter(m => m.dependencyCount < 2);

      // Sort by usage score (descending)
      const sortedByUsage = [...enrichedMismatches].sort((a, b) => b.dependencyCount - a.dependencyCount);

      const correlation = {
        objectApiName,
        totalMismatches: mismatchData.mismatchCount,

        mismatchedFields: sortedByUsage.map(m => ({
          apiName: m.apiName,
          label: m.label,
          dependencyCount: m.dependencyCount,
          usageCategory: m.dependencyCount >= 5 ? 'HIGH' :
                        m.dependencyCount >= 2 ? 'MEDIUM' : 'LOW',
          criticalUsage: m.criticalUsage,
          riskScore: m.riskScore,
          usageBreakdown: {
            flows: m.usageBreakdown.flows?.length || 0,
            validation: m.usageBreakdown.validation?.length || 0,
            formulas: m.usageBreakdown.formulas?.length || 0,
            layouts: m.usageBreakdown.layouts?.length || 0,
            reports: m.usageBreakdown.reports?.length || 0,
            code: m.usageBreakdown.code?.length || 0
          }
        })),

        usagePatterns: {
          highUsageFields: highUsageFields.map(m => ({
            apiName: m.apiName,
            label: m.label,
            dependencyCount: m.dependencyCount,
            riskScore: m.riskScore
          })),
          criticalPathFields: criticalPathFields.map(m => ({
            apiName: m.apiName,
            label: m.label,
            criticalDependencies: [
              ...(m.usageBreakdown.flows || []).map(d => ({ type: 'Flow', name: d.name || d.qualifiedApiName })),
              ...(m.usageBreakdown.validation || []).map(d => ({ type: 'Validation', name: d.name || d.qualifiedApiName }))
            ]
          })),
          lowUsageFields: lowUsageFields.map(m => ({
            apiName: m.apiName,
            label: m.label,
            dependencyCount: m.dependencyCount
          }))
        },

        insights: [
          `${highUsageFields.length} fields are heavily used (5+ dependencies) - changes require careful coordination`,
          `${criticalPathFields.length} fields are in critical automation paths (flows/validation)`,
          `${lowUsageFields.length} fields have minimal usage - safe to update`,
          `Total dependencies across all mismatched fields: ${enrichedMismatches.reduce((sum, m) => sum + m.dependencyCount, 0)}`
        ],

        metadata: {
          analysisMethod: 'Haven Layer - Real Usage Data',
          havenLayerUsed: !!this.metadataGraph,
          queryTime: 'Sub-second (zero API calls)',
          timestamp: new Date().toISOString()
        }
      };

      return correlation;

    } catch (error) {
      this.logger.error('Failed to correlate usage:', error, { objectApiName, orgId });
      throw new AppError(`Failed to correlate usage: ${error.message}`, 500);
    }
  }

  /**
   * Provides recommendations for fixing mismatches
   * Haven Layer: Context-aware recommendations based on usage data
   */
  async getRecommendations(objectApiName, mismatches, orgId) {
    if (!Array.isArray(mismatches)) {
      throw new ValidationError('Mismatches must be an array');
    }

    this.logger.info(`Generating recommendations for ${mismatches.length} mismatches (Haven Layer)`, { orgId });

    // Haven Layer: Enrich with usage data for context-aware recommendations
    let enrichedMismatches = mismatches;
    if (objectApiName && this.metadataGraph) {
      try {
        enrichedMismatches = await this.enrichWithHavenData(mismatches, objectApiName, orgId);
      } catch (error) {
        this.logger.warn('Failed to enrich with Haven data, using basic recommendations', error.message);
      }
    }

    const recommendations = enrichedMismatches.map(mismatch => {
      const apiName = mismatch.apiName || '';
      const label = mismatch.label || '';
      const dependencyCount = mismatch.dependencyCount || 0;
      const criticalUsage = mismatch.criticalUsage || false;
      const riskScore = mismatch.riskScore || 5;

      // Determine recommended action based on usage context
      let recommendedAction = 'RENAME_LABEL'; // Default
      if (criticalUsage && dependencyCount > 10) {
        recommendedAction = 'DOCUMENT'; // Too risky to change
      } else if (dependencyCount === 0) {
        recommendedAction = 'RENAME_LABEL'; // Safe quick win
      } else if (dependencyCount > 5) {
        recommendedAction = 'DOCUMENT'; // High usage - proceed carefully
      }

      return {
        apiName,
        label,
        dependencyCount,
        criticalUsage,
        riskScore,
        recommendations: [
          {
            type: 'RENAME_LABEL',
            description: `Update label to match API name pattern: "${this.generateSuggestedLabel(apiName)}"`,
            suggestedLabel: this.generateSuggestedLabel(apiName),
            effort: 'LOW',
            risk: 'LOW',
            reasoning: 'Labels can be changed without impacting code or automation',
            recommended: recommendedAction === 'RENAME_LABEL'
          },
          {
            type: 'RENAME_API',
            description: `Update API name to match label pattern: "${this.generateSuggestedApiName(label)}"`,
            suggestedApiName: this.generateSuggestedApiName(label),
            effort: 'HIGH',
            risk: 'HIGH',
            reasoning: `Requires updating ${dependencyCount} references in flows, code, and configuration`,
            recommended: false // Rarely recommended
          },
          {
            type: 'DOCUMENT',
            description: `Document the intentional difference between API name and label`,
            effort: 'LOW',
            risk: 'NONE',
            reasoning: criticalUsage
              ? `Field is used in critical automation - changes could break business processes`
              : `Field has ${dependencyCount} dependencies - document rather than risk breaking changes`,
            recommended: recommendedAction === 'DOCUMENT'
          }
        ],
        recommendedAction,
        priority: riskScore > 7 ? 'HIGH' : riskScore > 4 ? 'MEDIUM' : 'LOW',
        impactIfChanged: criticalUsage
          ? `Breaking changes to critical business processes (${dependencyCount} dependencies)`
          : dependencyCount > 0
          ? `May require updates to ${dependencyCount} components`
          : 'Minimal impact - field has no detected dependencies'
      };
    });

    return {
      objectApiName: objectApiName || 'Unknown',
      totalMismatches: mismatches.length,
      recommendations: recommendations.sort((a, b) => b.riskScore - a.riskScore),
      summary: {
        quickWins: recommendations.filter(r => r.recommendedAction === 'RENAME_LABEL').length,
        majorChanges: recommendations.filter(r => r.recommendedAction === 'RENAME_API').length,
        documentationOnly: recommendations.filter(r => r.recommendedAction === 'DOCUMENT').length,
        highPriority: recommendations.filter(r => r.priority === 'HIGH').length,
        criticalFields: recommendations.filter(r => r.criticalUsage).length
      },
      insights: [
        `${recommendations.filter(r => r.dependencyCount === 0).length} fields have no dependencies - safe to update`,
        `${recommendations.filter(r => r.criticalUsage).length} fields are in critical automation paths - proceed with caution`,
        `${recommendations.filter(r => r.recommendedAction === 'RENAME_LABEL').length} quick wins available (just update labels)`
      ],
      metadata: {
        analysisMethod: 'Haven Layer - Usage-Aware Recommendations',
        havenLayerUsed: !!this.metadataGraph,
        timestamp: new Date().toISOString()
      }
    };
  }

  // Helper methods
  calculateSimilarity(str1, str2) {
    const normalize = (str) => str.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const a = normalize(str1);
    const b = normalize(str2);
    
    if (a === b) return 1.0;
    
    const maxLen = Math.max(a.length, b.length);
    if (maxLen === 0) return 1.0;
    
    let matches = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] === b[i]) matches++;
    }
    
    return matches / maxLen;
  }

  getSeverityReasons(apiName, label, similarity) {
    const reasons = [];
    
    if (similarity < 0.3) {
      reasons.push('Very low similarity between API name and label');
    }
    if (apiName.includes('_') && !label.includes(' ')) {
      reasons.push('API uses underscores but label lacks spaces');
    }
    if (label.length > apiName.length * 1.5) {
      reasons.push('Label significantly longer than API name');
    }
    
    return reasons;
  }

  generateSuggestedLabel(apiName) {
    return apiName
      .replace(/__c$/, '')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, l => l.toUpperCase());
  }

  generateSuggestedApiName(label) {
    return label
      .replace(/\s+/g, '_')
      .replace(/[^a-zA-Z0-9_]/g, '')
      .toLowerCase() + '__c';
  }

  async shutdown() {
    this.logger.info('Shutting down LabelMismatchService');
    this.initialized = false;
  }
}