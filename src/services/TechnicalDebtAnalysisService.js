// src/services/TechnicalDebtAnalysisService.js - Haven Layer-powered technical debt analysis
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * TechnicalDebtAnalysisService
 *
 * Uses Haven Layer (pre-computed graph analytics) to identify technical debt:
 * - Circular dependencies (formula cycles, workflow loops)
 * - High coupling (fields/workflows with too many dependencies)
 * - Consolidation opportunities (duplicate or overlapping workflows)
 * - Unused components (low impact, rarely referenced)
 * - Complex formula chains (deep dependency graphs)
 *
 * Pattern: Cache + Haven Enrichment (complementary 5th layer)
 */
export class TechnicalDebtAnalysisService {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('TechnicalDebtAnalysisService');
    this.orchestrator = null; // Will be injected by orchestrator
    this.initialized = false;
    this.codeQualityAnalyzer = null; // Will be initialized
    this.prompts = {}; // LLM prompt templates (loaded during initialize)

    // Thresholds for technical debt detection
    this.thresholds = {
      highCoupling: 50,           // Component referenced by 50+ other components
      excessiveComplexity: 5,     // Dependency depth > 5 levels
      circularDependency: 1,      // Any circular dependency is technical debt
      unusedComponent: 5,         // Component referenced by < 5 components
      formulaChainDepth: 4,       // Formula dependency chain > 4 levels
      brittleComplexity: 5,       // Brittle: high coupling (50+) AND complex (depth > 5)
      fieldSprawl: 100,           // Object with 100+ custom fields
      orphanedField: 0            // Field with ZERO total references
    };
  }

  async initialize() {
    this.logger.info('Initializing TechnicalDebtAnalysisService');

    if (!this.orchestrator) {
      throw new Error('Orchestrator not injected - cannot initialize TechnicalDebtAnalysisService');
    }

    // Initialize CodeQualityTechnicalDebtAnalyzer
    const { CodeQualityTechnicalDebtAnalyzer } = await import('./CodeQualityTechnicalDebtAnalyzer.js');
    this.codeQualityAnalyzer = new CodeQualityTechnicalDebtAnalyzer();
    this.logger.info('CodeQualityTechnicalDebtAnalyzer initialized');

    // Load LLM prompt templates (optional - graceful degradation if fails)
    await this.loadPromptTemplates();

    this.initialized = true;
    return true;
  }

  /**
   * Load LLM prompt templates for AI-enhanced analysis (optional)
   */
  async loadPromptTemplates() {
    try {
      // Use promptService which handles caching - templates renamed to task_*.md pattern
      if (!this.orchestrator.promptService) {
        this.logger.warn('PromptService not available - AI enhancement will use inline defaults');
        this.prompts = {};
        return;
      }

      // PromptService will cache task_*.md templates from service directory
      this.prompts = {}; // Tasks loaded via promptService when needed

      this.logger.info('LLM prompt templates ready (using PromptService caching)');
    } catch (error) {
      this.logger.warn('Failed to load LLM prompt templates - AI enhancement will be skipped:', error.message);
      this.prompts = {};
    }
  }

  /**
   * Analyze technical debt across an entire organization
   * @param {string} orgId - Organization ID
   * @param {object} options - Analysis options
   * @returns {object} Comprehensive technical debt report
   */
  async analyzeOrganizationDebt(orgId, options = {}) {
    this.logger.info(`Starting organization-wide technical debt analysis for org: ${orgId}`);

    if (!this.orchestrator?.metadataGraph) {
      throw new AppError('MetadataGraphService not available - Haven Layer required for technical debt analysis', 503);
    }

    const debtReport = {
      orgId,
      analyzedAt: new Date().toISOString(),
      overallScore: 0,        // 0-100 scale (0 = no debt, 100 = critical debt)
      debtCategories: {
        circularDependencies: { score: 0, issues: [] },
        highCoupling: { score: 0, issues: [] },
        consolidationOpportunities: { score: 0, issues: [] },
        unusedComponents: { score: 0, issues: [] },
        complexFormulas: { score: 0, issues: [] },
        brittleComponents: { score: 0, issues: [] },      // NEW: High coupling + complexity
        orphanedFields: { score: 0, issues: [] },         // NEW: Zero references
        fieldSprawl: { score: 0, issues: [] },            // NEW: Object field count

        // Code Quality Debt (NEW)
        apexCodeQuality: { score: 0, issues: [] },        // Phase 9: Apex complexity, SOQL-in-loops
        flowQuality: { score: 0, issues: [] },            // Phase 10: Flow complexity
        validationRuleQuality: { score: 0, issues: [] },  // Phase 11: Validation rule complexity

        // User-Related Debt (NEW)
        inactiveUsers: { score: 0, issues: [] }          // Phase 12: Inactive users in automations
      },
      summary: {
        totalIssues: 0,
        criticalIssues: 0,
        highPriorityIssues: 0,
        mediumPriorityIssues: 0,
        lowPriorityIssues: 0
      },
      recommendations: []
    };

    try {
      // Analysis Phase 1: Circular Dependencies (highest priority)
      await this.analyzeCircularDependencies(orgId, debtReport, options);

      // Analysis Phase 2: High Coupling (complexity risk)
      await this.analyzeHighCoupling(orgId, debtReport, options);

      // Analysis Phase 3: Consolidation Opportunities (workflow overlap)
      await this.analyzeConsolidationOpportunities(orgId, debtReport, options);

      // Analysis Phase 4: Unused Components (maintenance burden)
      await this.analyzeUnusedComponents(orgId, debtReport, options);

      // Analysis Phase 5: Complex Formula Chains (maintainability risk)
      await this.analyzeComplexFormulas(orgId, debtReport, options);

      // Analysis Phase 6: Brittle Components (high risk - coupling + complexity)
      await this.analyzeBrittleComponents(orgId, debtReport, options);

      // Analysis Phase 7: Orphaned Fields (dead code)
      await this.analyzeOrphanedFields(orgId, debtReport, options);

      // Analysis Phase 8: Field Sprawl (architectural issues)
      await this.analyzeFieldSprawl(orgId, debtReport, options);

      // Analysis Phase 9: Apex Code Quality Debt (NEW - code complexity)
      await this.analyzeApexCodeQuality(orgId, debtReport, options);

      // Analysis Phase 10: Flow Quality Debt (NEW - flow complexity)
      await this.analyzeFlowQuality(orgId, debtReport, options);

      // Analysis Phase 11: Validation Rule Quality Debt (NEW - validation complexity)
      await this.analyzeValidationRuleQuality(orgId, debtReport, options);

      // Analysis Phase 12: Inactive Users in Automations (NEW - user management)
      await this.analyzeInactiveUsers(orgId, debtReport, options);

      // Calculate overall debt score (weighted average)
      debtReport.overallScore = this.calculateOverallDebtScore(debtReport.debtCategories);

      // Generate prioritized recommendations
      debtReport.recommendations = this.generateRecommendations(debtReport);

      // Summarize issue counts by priority
      this.summarizeIssuePriorities(debtReport);

      this.logger.info(`Technical debt analysis completed for org: ${orgId}`, {
        overallScore: debtReport.overallScore,
        totalIssues: debtReport.summary.totalIssues,
        criticalIssues: debtReport.summary.criticalIssues
      });

      return debtReport;

    } catch (error) {
      this.logger.error('Technical debt analysis failed:', {
        error: error.message,
        stack: error.stack
      });
      throw new AppError(`Technical debt analysis failed: ${error.message}`, 500, { orgId });
    }
  }

  /**
   * Analyze circular dependencies using Haven Layer
   */
  async analyzeCircularDependencies(orgId, debtReport, options) {
    this.logger.info('Analyzing circular dependencies via Haven Layer');

    try {
      const metadataGraph = this.orchestrator.metadataGraph;

      // Use Haven Layer to detect all circular dependencies in the org
      // We'll check formula fields since they're most prone to circular references
      const circularDependenciesResult = await this.detectAllCircularDependencies(orgId);

      debtReport.debtCategories.circularDependencies.issues = circularDependenciesResult.issues;
      debtReport.debtCategories.circularDependencies.score = this.calculateCircularDependencyScore(
        circularDependenciesResult.totalCycles
      );

      this.logger.info(`Found ${circularDependenciesResult.totalCycles} circular dependency cycles`);

    } catch (error) {
      this.logger.warn('Circular dependency analysis failed:', { error: error.message });
      debtReport.debtCategories.circularDependencies.issues.push({
        severity: 'error',
        message: `Failed to analyze circular dependencies: ${error.message}`
      });
    }
  }

  /**
   * Detect all circular dependencies in the organization
   */
  async detectAllCircularDependencies(orgId) {
    const metadataGraph = this.orchestrator.metadataGraph;
    const issues = [];
    let totalCycles = 0;

    try {
      const db = metadataGraph.db;

      // Query for circular dependencies in formula fields using graph traversal
      // Start from each formula field and traverse OUTBOUND through field_references
      // If we end up back at the starting vertex, we have a cycle
      const circularQuery = `
        FOR startVertex IN metadata_fields
          FILTER startVertex.orgId == @orgId
          FILTER startVertex.calculated == true

          FOR v, e, p IN 1..10 OUTBOUND startVertex field_references
            FILTER v._key == startVertex._key
            FILTER p.edges[0].dependencyKind == 'formula-ref'

            COLLECT startKey = startVertex._key, cycleLength = LENGTH(p.edges)
            INTO cycles = { path: p }

            RETURN {
              field: startVertex.qualifiedApiName,
              fieldKey: startKey,
              cycleLength: cycleLength,
              cyclePath: cycles[0].path.vertices
            }
      `;

      const cursor = await db.query(circularQuery, { orgId });
      const circularDeps = await cursor.all();

      this.logger.info(`Found ${circularDeps.length} circular dependency patterns in formula fields`);

      for (const dep of circularDeps) {
        totalCycles++;

        const cyclePath = dep.cyclePath || [];
        const pathDescription = cyclePath.map(v => v.qualifiedApiName || v._key).join(' → ');

        issues.push({
          severity: 'critical',
          priority: 'high',
          category: 'circular-dependency',
          component: dep.field,
          componentType: 'field',
          description: `Formula field has circular dependency chain of ${dep.cycleLength} fields`,
          metrics: {
            cycleLength: dep.cycleLength,
            cyclePath: pathDescription
          },
          impact: 'Circular dependencies can cause infinite loops, calculation errors, and system instability',
          recommendation: 'Break circular reference by removing formula dependency or using workflow/process builder instead'
        });
      }

    } catch (queryError) {
      this.logger.error('Failed to query formula fields for circular dependency analysis:', {
        error: queryError.message,
        stack: queryError.stack
      });
    }

    return { totalCycles, issues };
  }

  /**
   * Analyze high coupling (components with too many dependencies)
   */
  async analyzeHighCoupling(orgId, debtReport, options) {
    this.logger.info('Analyzing high coupling via Haven Layer');

    try {
      const metadataGraph = this.orchestrator.metadataGraph;
      const edgeCollection = `org_${orgId}_edges`;

      // Efficient: Group edges first, then join with fields (avoids O(n*m))
      const query = `
        FOR target IN (
          FOR e IN ${edgeCollection}
            COLLECT fieldId = e._to WITH COUNT INTO cnt
            FILTER cnt >= @threshold
            RETURN { fieldId, cnt }
        )
          FOR v IN metadata_fields
            FILTER v._id == target.fieldId
            FILTER v.orgId == @orgId
            SORT target.cnt DESC
            LIMIT 50
            RETURN {
              component: v.qualifiedApiName,
              componentType: v.vertexKind,
              inboundCount: target.cnt
            }
      `;

      const db = metadataGraph.db;
      const cursor = await db.query(query, {
        orgId,
        threshold: this.thresholds.highCoupling
      });

      const highCouplingComponents = await cursor.all();

      for (const component of highCouplingComponents) {
        debtReport.debtCategories.highCoupling.issues.push({
          severity: component.inboundCount > 100 ? 'critical' : 'high',
          priority: component.inboundCount > 100 ? 'high' : 'medium',
          category: 'high-coupling',
          component: component.component,
          componentType: component.componentType,
          description: `Component is referenced by ${component.inboundCount} other components`,
          metrics: {
            inboundDependencies: component.inboundCount,
            threshold: this.thresholds.highCoupling
          },
          impact: 'Changes to this component have wide-reaching effects, making it risky to modify',
          recommendation: 'Consider refactoring to reduce coupling, or ensure comprehensive testing before changes'
        });
      }

      debtReport.debtCategories.highCoupling.score = this.calculateHighCouplingScore(
        highCouplingComponents.length
      );

      this.logger.info(`Found ${highCouplingComponents.length} high-coupling components`);

    } catch (error) {
      this.logger.warn('High coupling analysis failed:', { error: error.message });
    }
  }

  /**
   * Analyze consolidation opportunities (overlapping workflows)
   */
  async analyzeConsolidationOpportunities(orgId, debtReport, options) {
    this.logger.info('Analyzing consolidation opportunities');

    try {
      // Get workflows from WorkflowDiscoveryService via orchestrator
      if (!this.orchestrator.workflowDiscoveryService) {
        this.logger.warn('WorkflowDiscoveryService not available - skipping consolidation analysis');
        return;
      }

      // Use cached workflow discovery data
      const cacheKey = `workflows:${orgId}`;
      const cachedWorkflows = await this.orchestrator.redisClient?.get(cacheKey);

      if (!cachedWorkflows) {
        this.logger.info('No cached workflows found - run workflow discovery first');
        return;
      }

      const workflows = JSON.parse(cachedWorkflows);

      // Group workflows by object
      const workflowsByObject = {};
      for (const workflow of workflows) {
        const objectName = workflow.object || workflow.objectApiName || 'Unknown';
        if (!workflowsByObject[objectName]) {
          workflowsByObject[objectName] = [];
        }
        workflowsByObject[objectName].push(workflow);
      }

      // Find objects with multiple workflows (consolidation candidates)
      for (const [objectName, objectWorkflows] of Object.entries(workflowsByObject)) {
        if (objectWorkflows.length >= 3) {
          // Check if workflows have overlapping criteria or actions
          const consolidationScore = this.calculateConsolidationScore(objectWorkflows);

          if (consolidationScore > 0.5) {
            debtReport.debtCategories.consolidationOpportunities.issues.push({
              severity: objectWorkflows.length > 10 ? 'high' : 'medium',
              priority: objectWorkflows.length > 10 ? 'high' : 'medium',
              category: 'consolidation-opportunity',
              component: objectName,
              componentType: 'object',
              description: `Object has ${objectWorkflows.length} workflow rules that may overlap`,
              metrics: {
                workflowCount: objectWorkflows.length,
                consolidationScore: consolidationScore
              },
              impact: 'Multiple workflows increase maintenance burden and can cause conflicts',
              recommendation: `Consider consolidating ${objectWorkflows.length} workflows into fewer, more comprehensive flows`
            });
          }
        }
      }

      debtReport.debtCategories.consolidationOpportunities.score = this.calculateConsolidationOpportunitiesScore(
        debtReport.debtCategories.consolidationOpportunities.issues.length
      );

      this.logger.info(`Found ${debtReport.debtCategories.consolidationOpportunities.issues.length} consolidation opportunities`);

    } catch (error) {
      this.logger.warn('Consolidation opportunity analysis failed:', { error: error.message });
    }
  }

  /**
   * Analyze unused or rarely-used components
   */
  async analyzeUnusedComponents(orgId, debtReport, options) {
    this.logger.info('Analyzing unused components via Haven Layer');

    try {
      const metadataGraph = this.orchestrator.metadataGraph;
      const db = metadataGraph.db;
      const edgeCollection = `org_${orgId}_edges`;

      // Debug: Check data availability
      const debugQuery = `RETURN {
        fields: LENGTH(FOR v IN metadata_fields FILTER v.orgId == @orgId RETURN 1),
        refs: LENGTH(FOR e IN ${edgeCollection} RETURN 1)
      }`;
      const debugResult = await db.query(debugQuery, { orgId });
      const debugCounts = (await debugResult.all())[0];
      this.logger.info(`DEBUG unusedComponents - orgId: ${orgId}, fields: ${debugCounts.fields}, refs: ${debugCounts.refs}`);

      // Efficient: Group edges first, filter low counts, then join
      const query = `
        FOR target IN (
          FOR e IN ${edgeCollection}
            COLLECT fieldId = e._to WITH COUNT INTO cnt
            FILTER cnt > 0 AND cnt < @threshold
            RETURN { fieldId, cnt }
        )
          FOR v IN metadata_fields
            FILTER v._id == target.fieldId
            FILTER v.orgId == @orgId
            SORT target.cnt ASC
            LIMIT 100
            RETURN {
              component: v.qualifiedApiName,
              componentType: v.vertexKind,
              inboundCount: target.cnt
            }
      `;

      const cursor = await db.query(query, {
        orgId,
        threshold: this.thresholds.unusedComponent
      });

      const unusedComponents = await cursor.all();
      this.logger.info(`DEBUG unusedComponents query returned ${unusedComponents.length} results`);

      for (const component of unusedComponents) {
        // Only flag fields and workflows as unused (not objects)
        if (component.componentType === 'field' || component.componentType === 'workflow') {
          debtReport.debtCategories.unusedComponents.issues.push({
            severity: 'low',
            priority: 'low',
            category: 'unused-component',
            component: component.component,
            componentType: component.componentType,
            description: `Component is only referenced by ${component.inboundCount} other components`,
            metrics: {
              inboundDependencies: component.inboundCount,
              threshold: this.thresholds.unusedComponent
            },
            impact: 'Unused components increase maintenance burden and clutter the org',
            recommendation: 'Consider archiving or removing if truly unused after validation'
          });
        }
      }

      debtReport.debtCategories.unusedComponents.score = this.calculateUnusedComponentsScore(
        debtReport.debtCategories.unusedComponents.issues.length
      );

      this.logger.info(`Found ${debtReport.debtCategories.unusedComponents.issues.length} potentially unused components`);

    } catch (error) {
      this.logger.warn('Unused component analysis failed:', { error: error.message });
    }
  }

  /**
   * Analyze complex formula chains
   */
  async analyzeComplexFormulas(orgId, debtReport, options) {
    this.logger.info('Analyzing complex formula chains via Haven Layer');

    try {
      const metadataGraph = this.orchestrator.metadataGraph;

      // Query all formula fields
      const query = `
        FOR v IN metadata_fields
          FILTER v.orgId == @orgId
          FILTER v.vertexKind == 'field'
          FILTER v.calculated == true
          RETURN v
      `;

      const db = metadataGraph.db;
      const cursor = await db.query(query, { orgId });
      const formulaFields = await cursor.all();

      // Check dependency depth for each formula
      for (const field of formulaFields) {
        const fieldKey = field._key;

        try {
          // Get impact analysis with max depth to measure complexity
          const impactResult = await metadataGraph.getImpactAnalysis(orgId, fieldKey, 10);

          if (impactResult.maxDepth > this.thresholds.formulaChainDepth) {
            debtReport.debtCategories.complexFormulas.issues.push({
              severity: impactResult.maxDepth > 7 ? 'high' : 'medium',
              priority: impactResult.maxDepth > 7 ? 'high' : 'medium',
              category: 'complex-formula',
              component: field.qualifiedApiName,
              componentType: 'field',
              description: `Formula has dependency chain depth of ${impactResult.maxDepth} levels`,
              metrics: {
                dependencyDepth: impactResult.maxDepth,
                threshold: this.thresholds.formulaChainDepth,
                totalDependencies: impactResult.totalImpacts
              },
              impact: 'Deep formula chains are hard to debug, slow to calculate, and prone to errors',
              recommendation: 'Consider breaking formula into multiple fields or using workflow/process builder'
            });
          }
        } catch (impactError) {
          this.logger.debug(`Failed to analyze formula complexity for ${field.qualifiedApiName}:`, {
            error: impactError.message
          });
        }
      }

      debtReport.debtCategories.complexFormulas.score = this.calculateComplexFormulaScore(
        debtReport.debtCategories.complexFormulas.issues.length
      );

      this.logger.info(`Found ${debtReport.debtCategories.complexFormulas.issues.length} complex formula chains`);

    } catch (error) {
      this.logger.warn('Complex formula analysis failed:', { error: error.message });
    }
  }

  /**
   * Analyze brittle components (high coupling + complexity)
   * Most dangerous pattern - changes break many things AND hard to test
   */
  async analyzeBrittleComponents(orgId, debtReport, options) {
    this.logger.info('Analyzing brittle components (high coupling + complexity) via Haven Layer');

    try {
      const metadataGraph = this.orchestrator.metadataGraph;
      const db = metadataGraph.db;
      const edgeCollection = `org_${orgId}_edges`;

      // Efficient: Group edges first, then join with calculated fields
      const query = `
        FOR target IN (
          FOR e IN ${edgeCollection}
            COLLECT fieldId = e._to WITH COUNT INTO cnt
            FILTER cnt >= @couplingThreshold
            RETURN { fieldId, cnt }
        )
          FOR v IN metadata_fields
            FILTER v._id == target.fieldId
            FILTER v.orgId == @orgId
            FILTER v.calculated == true
            SORT target.cnt DESC
            LIMIT 100
            RETURN {
              fieldKey: v._key,
              component: v.qualifiedApiName,
              inboundCount: target.cnt
            }
      `;

      const cursor = await db.query(query, {
        orgId,
        couplingThreshold: this.thresholds.highCoupling
      });

      const highCouplingFields = await cursor.all();

      // Now check dependency depth for each highly coupled field
      for (const field of highCouplingFields) {
        try {
          const impactResult = await metadataGraph.getImpactAnalysis(orgId, field.fieldKey, 10);

          // BRITTLE = High coupling (50+) AND deep complexity (5+ levels)
          if (impactResult.maxDepth >= this.thresholds.brittleComplexity) {
            debtReport.debtCategories.brittleComponents.issues.push({
              severity: 'critical',
              priority: 'critical',
              category: 'brittle-component',
              component: field.component,
              componentType: 'field',
              description: `BRITTLE: ${field.inboundCount} inbound refs AND ${impactResult.maxDepth} dependency levels`,
              metrics: {
                inboundDependencies: field.inboundCount,
                dependencyDepth: impactResult.maxDepth,
                totalDependencies: impactResult.totalImpacts,
                brittleScore: (field.inboundCount / 10) + impactResult.maxDepth
              },
              impact: 'CRITICAL: Changes break many components AND testing is extremely complex. Highest risk pattern.',
              recommendation: 'Immediate action: Freeze changes, add comprehensive test coverage, plan refactoring to reduce coupling and complexity'
            });
          }
        } catch (impactError) {
          this.logger.debug(`Failed to analyze brittle component ${field.component}:`, {
            error: impactError.message
          });
        }
      }

      debtReport.debtCategories.brittleComponents.score = this.calculateBrittleComponentsScore(
        debtReport.debtCategories.brittleComponents.issues.length
      );

      this.logger.info(`Found ${debtReport.debtCategories.brittleComponents.issues.length} brittle components`);

    } catch (error) {
      this.logger.warn('Brittle component analysis failed:', { error: error.message });
    }
  }

  /**
   * Analyze orphaned fields (zero references - true dead code)
   */
  async analyzeOrphanedFields(orgId, debtReport, options) {
    this.logger.info('Analyzing orphaned fields (dead code) via Haven Layer');

    try {
      const metadataGraph = this.orchestrator.metadataGraph;
      const db = metadataGraph.db;
      const edgeCollection = `org_${orgId}_edges`;

      // Two-phase batch approach: get objects first, then query per object
      // This bounds memory usage by processing one object at a time

      // Step 1: Get list of objects (excluding system objects)
      const objectsQuery = `
        FOR obj IN metadata_objects
          FILTER obj.orgId == @orgId
          FILTER obj.qualifiedApiName NOT LIKE '%ChangeEvent'
          FILTER obj.qualifiedApiName NOT LIKE '%History'
          FILTER obj.qualifiedApiName NOT LIKE '%Share'
          FILTER obj.qualifiedApiName NOT LIKE '%Feed'
          RETURN obj.qualifiedApiName
      `;
      const objectsCursor = await db.query(objectsQuery, { orgId });
      const objectNames = await objectsCursor.all();

      // Step 2: Query orphaned fields per object (bounded)
      const orphanedFields = [];
      const maxPerObject = 20;
      const maxTotal = 200;

      for (const objectName of objectNames) {
        if (orphanedFields.length >= maxTotal) break;

        const fieldQuery = `
          FOR f IN metadata_fields
            FILTER f.orgId == @orgId
            FILTER f.parentObject == @objectName
            LET inboundCount = LENGTH(
              FOR e IN ${edgeCollection}
                FILTER e._to == f._id
                LIMIT 1
                RETURN 1
            )
            FILTER inboundCount == 0
            LIMIT @limit
            RETURN {
              component: f.qualifiedApiName,
              parentObject: f.parentObject
            }
        `;

        const fieldCursor = await db.query(fieldQuery, {
          orgId,
          objectName,
          limit: Math.min(maxPerObject, maxTotal - orphanedFields.length)
        });
        const fields = await fieldCursor.all();
        orphanedFields.push(...fields);
      }

      for (const field of orphanedFields) {
        debtReport.debtCategories.orphanedFields.issues.push({
          severity: 'low',
          priority: 'low',
          category: 'orphaned-field',
          component: field.component,
          componentType: 'field',
          description: `Field has ZERO automation references (no formulas, workflows use it)`,
          metrics: {
            inboundRefs: 0,
            outboundRefs: 0,
            parentObject: field.parentObject
          },
          impact: 'May be dead code, but could be used in page layouts, reports, Apex, or integrations',
          recommendation: '⚠️ Manual review required: Check page layouts, reports, dashboards, list views, Apex code, and integrations before removing'
        });
      }

      debtReport.debtCategories.orphanedFields.score = this.calculateOrphanedFieldsScore(
        debtReport.debtCategories.orphanedFields.issues.length
      );

      this.logger.info(`Found ${debtReport.debtCategories.orphanedFields.issues.length} orphaned fields`);

    } catch (error) {
      this.logger.warn('Orphaned fields analysis failed:', { error: error.message });
    }
  }

  /**
   * Analyze object field sprawl (objects with too many custom fields)
   */
  async analyzeFieldSprawl(orgId, debtReport, options) {
    this.logger.info('Analyzing object field sprawl via Haven Layer');

    try {
      const metadataGraph = this.orchestrator.metadataGraph;
      const db = metadataGraph.db;

      // Query for objects with excessive custom field counts
      // Exclude system/CDC objects: ChangeEvent, __History, __Share, __Feed, __e (platform events)
      const query = `
        FOR obj IN metadata_objects
          FILTER obj.orgId == @orgId
          FILTER obj.qualifiedApiName NOT LIKE '%ChangeEvent'
          FILTER obj.qualifiedApiName NOT LIKE '%History'
          FILTER obj.qualifiedApiName NOT LIKE '%Share'
          FILTER obj.qualifiedApiName NOT LIKE '%Feed'

          LET customFields = (
            FOR f IN metadata_fields
              FILTER f.orgId == @orgId
              FILTER f.parentObject == obj.qualifiedApiName
              FILTER f.custom == true
              RETURN f
          )

          LET customFieldCount = LENGTH(customFields)
          FILTER customFieldCount >= @threshold

          LET formulaCount = LENGTH(customFields[* FILTER CURRENT.calculated == true])

          SORT customFieldCount DESC
          RETURN {
            object: obj.qualifiedApiName,
            customFieldCount: customFieldCount,
            formulaFieldCount: formulaCount,
            regularFieldCount: customFieldCount - formulaCount
          }
      `;

      const cursor = await db.query(query, {
        orgId,
        threshold: this.thresholds.fieldSprawl
      });

      const sprawlObjects = await cursor.all();

      for (const obj of sprawlObjects) {
        const severity = obj.customFieldCount >= 200 ? 'critical' : obj.customFieldCount >= 150 ? 'high' : 'medium';
        const priority = obj.customFieldCount >= 200 ? 'high' : 'medium';

        debtReport.debtCategories.fieldSprawl.issues.push({
          severity,
          priority,
          category: 'field-sprawl',
          component: obj.object,
          componentType: 'object',
          description: `Object has ${obj.customFieldCount} custom fields (${obj.formulaFieldCount} formulas, ${obj.regularFieldCount} regular)`,
          metrics: {
            customFieldCount: obj.customFieldCount,
            formulaFieldCount: obj.formulaFieldCount,
            regularFieldCount: obj.regularFieldCount,
            threshold: this.thresholds.fieldSprawl
          },
          impact: 'Causes: Slow page loads, SOQL governor limits, user confusion, maintenance complexity, API performance issues',
          recommendation: obj.customFieldCount >= 200
            ? 'URGENT: Split into related objects or use record types to segment fields. Review data architecture.'
            : 'Consider refactoring: Move domain-specific fields to related custom objects'
        });
      }

      debtReport.debtCategories.fieldSprawl.score = this.calculateFieldSprawlScore(
        debtReport.debtCategories.fieldSprawl.issues.length
      );

      this.logger.info(`Found ${debtReport.debtCategories.fieldSprawl.issues.length} objects with field sprawl`);

    } catch (error) {
      this.logger.warn('Field sprawl analysis failed:', { error: error.message });
    }
  }

  /**
   * Calculate overall technical debt score (0-100 scale)
   */
  calculateOverallDebtScore(debtCategories) {
    // Weighted average of category scores
    const weights = {
      circularDependencies: 0.25,           // Critical - system instability
      brittleComponents: 0.20,              // Critical - highest risk changes
      highCoupling: 0.15,                   // High risk - broad impact
      complexFormulas: 0.15,                // Maintainability risk
      fieldSprawl: 0.10,                    // Architectural issues
      consolidationOpportunities: 0.08,     // Maintenance burden
      orphanedFields: 0.05,                 // Low priority - needs validation
      unusedComponents: 0.02                // Lowest weight - least critical
    };

    let weightedScore = 0;
    for (const [category, data] of Object.entries(debtCategories)) {
      const weight = weights[category] || 0;
      weightedScore += (data.score || 0) * weight;
    }

    return Math.round(weightedScore);
  }

  /**
   * Calculate circular dependency score (0-100 scale)
   */
  calculateCircularDependencyScore(totalCycles) {
    // Any circular dependency is critical
    if (totalCycles === 0) return 0;
    if (totalCycles >= 10) return 100;
    return totalCycles * 10;
  }

  /**
   * Calculate high coupling score (0-100 scale)
   */
  calculateHighCouplingScore(componentCount) {
    if (componentCount === 0) return 0;
    if (componentCount >= 20) return 100;
    return (componentCount / 20) * 100;
  }

  /**
   * Calculate consolidation opportunities score (0-100 scale)
   */
  calculateConsolidationOpportunitiesScore(opportunityCount) {
    if (opportunityCount === 0) return 0;
    if (opportunityCount >= 15) return 100;
    return (opportunityCount / 15) * 100;
  }

  /**
   * Calculate unused components score (0-100 scale)
   */
  calculateUnusedComponentsScore(componentCount) {
    // Unused components are lower priority
    if (componentCount === 0) return 0;
    if (componentCount >= 50) return 100;
    return (componentCount / 50) * 100;
  }

  /**
   * Calculate complex formula score (0-100 scale)
   */
  calculateComplexFormulaScore(formulaCount) {
    if (formulaCount === 0) return 0;
    if (formulaCount >= 10) return 100;
    return (formulaCount / 10) * 100;
  }

  /**
   * Calculate brittle components score (0-100 scale)
   * Highest priority - any brittle component is critical
   */
  calculateBrittleComponentsScore(componentCount) {
    if (componentCount === 0) return 0;
    if (componentCount >= 5) return 100;  // Even 5 brittle components is critical
    return (componentCount / 5) * 100;
  }

  /**
   * Calculate orphaned fields score (0-100 scale)
   * Lower priority - needs manual validation
   */
  calculateOrphanedFieldsScore(fieldCount) {
    if (fieldCount === 0) return 0;
    if (fieldCount >= 100) return 100;
    return (fieldCount / 100) * 100;
  }

  /**
   * Calculate field sprawl score (0-100 scale)
   */
  calculateFieldSprawlScore(objectCount) {
    if (objectCount === 0) return 0;
    if (objectCount >= 10) return 100;
    return (objectCount / 10) * 100;
  }

  /**
   * Calculate consolidation score for a set of workflows
   */
  calculateConsolidationScore(workflows) {
    // Simple heuristic: more workflows on same object = higher consolidation score
    // In production, would analyze criteria overlap, action similarity, etc.
    const workflowCount = workflows.length;

    if (workflowCount < 3) return 0;
    if (workflowCount >= 10) return 1.0;

    return (workflowCount - 2) / 8; // 0.0 to 1.0 scale
  }

  /**
   * Generate prioritized recommendations
   */
  generateRecommendations(debtReport) {
    const recommendations = [];

    // Recommendation 1: Fix critical circular dependencies first
    const criticalCircular = debtReport.debtCategories.circularDependencies.issues.filter(
      issue => issue.severity === 'critical'
    );
    if (criticalCircular.length > 0) {
      recommendations.push({
        priority: 'critical',
        title: 'Fix Circular Dependencies Immediately',
        description: `Found ${criticalCircular.length} circular dependencies that can cause system instability`,
        action: 'Review and break circular formula references',
        estimatedEffort: 'High',
        impactReduction: debtReport.debtCategories.circularDependencies.score
      });
    }

    // Recommendation 2: Address high coupling
    const highCouplingIssues = debtReport.debtCategories.highCoupling.issues.filter(
      issue => issue.severity === 'critical' || issue.severity === 'high'
    );
    if (highCouplingIssues.length > 0) {
      recommendations.push({
        priority: 'high',
        title: 'Reduce High Coupling Components',
        description: `${highCouplingIssues.length} components have excessive dependencies`,
        action: 'Refactor or add comprehensive testing for highly coupled components',
        estimatedEffort: 'Medium',
        impactReduction: debtReport.debtCategories.highCoupling.score * 0.5
      });
    }

    // Recommendation 3: Consolidate workflows
    const consolidationOpportunities = debtReport.debtCategories.consolidationOpportunities.issues;
    if (consolidationOpportunities.length > 0) {
      recommendations.push({
        priority: 'medium',
        title: 'Consolidate Overlapping Workflows',
        description: `${consolidationOpportunities.length} objects have multiple workflows that could be consolidated`,
        action: 'Use Haven Layer coalescing to combine workflows into flows',
        estimatedEffort: 'Medium',
        impactReduction: debtReport.debtCategories.consolidationOpportunities.score * 0.7
      });
    }

    // Recommendation 4: Simplify complex formulas
    const complexFormulas = debtReport.debtCategories.complexFormulas.issues.filter(
      issue => issue.severity === 'high'
    );
    if (complexFormulas.length > 0) {
      recommendations.push({
        priority: 'medium',
        title: 'Simplify Complex Formula Chains',
        description: `${complexFormulas.length} formulas have excessive dependency depth`,
        action: 'Break complex formulas into multiple fields or use flows',
        estimatedEffort: 'Medium',
        impactReduction: debtReport.debtCategories.complexFormulas.score * 0.6
      });
    }

    // Recommendation 5: Fix brittle components (NEW - CRITICAL)
    const brittleComponents = debtReport.debtCategories.brittleComponents?.issues || [];
    if (brittleComponents.length > 0) {
      recommendations.push({
        priority: 'critical',
        title: 'URGENT: Freeze and Test Brittle Components',
        description: `${brittleComponents.length} components have BOTH high coupling AND complexity - highest risk pattern`,
        action: 'Immediate freeze on changes. Add comprehensive test coverage before any modifications. Plan architecture refactoring.',
        estimatedEffort: 'Very High',
        impactReduction: debtReport.debtCategories.brittleComponents.score
      });
    }

    // Recommendation 6: Fix field sprawl (NEW - ARCHITECTURAL)
    const fieldSprawl = debtReport.debtCategories.fieldSprawl?.issues.filter(
      issue => issue.severity === 'critical' || issue.severity === 'high'
    ) || [];
    if (fieldSprawl.length > 0) {
      recommendations.push({
        priority: 'high',
        title: 'Refactor Objects with Field Sprawl',
        description: `${fieldSprawl.length} objects have 100+ custom fields causing performance and governance issues`,
        action: 'Split objects into related entities or use record types to segment fields. Review data architecture.',
        estimatedEffort: 'High',
        impactReduction: debtReport.debtCategories.fieldSprawl.score * 0.8
      });
    }

    // Recommendation 7: Review orphaned fields (NEW - LOW PRIORITY)
    const orphanedFields = debtReport.debtCategories.orphanedFields?.issues || [];
    if (orphanedFields.length > 50) {  // Only recommend if many orphans
      recommendations.push({
        priority: 'low',
        title: 'Review Orphaned Fields for Cleanup',
        description: `${orphanedFields.length} fields have zero automation references`,
        action: 'Manual review: Check page layouts, reports, Apex code, and integrations before removing',
        estimatedEffort: 'Medium',
        impactReduction: debtReport.debtCategories.orphanedFields.score * 0.3
      });
    }

    return recommendations;
  }

  /**
   * Summarize issue priorities
   */
  summarizeIssuePriorities(debtReport) {
    let totalIssues = 0;
    let criticalIssues = 0;
    let highPriorityIssues = 0;
    let mediumPriorityIssues = 0;
    let lowPriorityIssues = 0;

    for (const category of Object.values(debtReport.debtCategories)) {
      for (const issue of category.issues) {
        totalIssues++;
        switch (issue.priority) {
          case 'critical':
            criticalIssues++;
            break;
          case 'high':
            highPriorityIssues++;
            break;
          case 'medium':
            mediumPriorityIssues++;
            break;
          case 'low':
            lowPriorityIssues++;
            break;
        }
      }
    }

    debtReport.summary.totalIssues = totalIssues;
    debtReport.summary.criticalIssues = criticalIssues;
    debtReport.summary.highPriorityIssues = highPriorityIssues;
    debtReport.summary.mediumPriorityIssues = mediumPriorityIssues;
    debtReport.summary.lowPriorityIssues = lowPriorityIssues;
  }

  /**
   * Analyze technical debt for a specific component
   */
  async analyzeComponentDebt(orgId, componentKey, options = {}) {
    this.logger.info(`Analyzing technical debt for component: ${componentKey}`);

    if (!this.orchestrator?.metadataGraph) {
      throw new AppError('MetadataGraphService not available', 503);
    }

    const metadataGraph = this.orchestrator.metadataGraph;

    const componentDebt = {
      component: componentKey,
      orgId,
      analyzedAt: new Date().toISOString(),
      debtScore: 0,
      issues: [],
      recommendations: []
    };

    try {
      // Check for circular dependencies
      const circularCheck = await metadataGraph.detectCircularDependencies(orgId, componentKey);
      if (circularCheck.totalCycles > 0) {
        componentDebt.issues.push({
          type: 'circular-dependency',
          severity: 'critical',
          description: `Component has ${circularCheck.totalCycles} circular dependencies`,
          cycles: circularCheck.cycles
        });
        componentDebt.debtScore += 30;
      }

      // Check coupling (impact analysis)
      const impactResult = await metadataGraph.getImpactAnalysis(orgId, componentKey, 5);
      if (impactResult.totalImpacts > this.thresholds.highCoupling) {
        componentDebt.issues.push({
          type: 'high-coupling',
          severity: 'high',
          description: `Component is referenced by ${impactResult.totalImpacts} other components`,
          impactCount: impactResult.totalImpacts
        });
        componentDebt.debtScore += 20;
      }

      // Check complexity (dependency depth)
      if (impactResult.maxDepth > this.thresholds.excessiveComplexity) {
        componentDebt.issues.push({
          type: 'excessive-complexity',
          severity: 'medium',
          description: `Component has dependency depth of ${impactResult.maxDepth} levels`,
          depth: impactResult.maxDepth
        });
        componentDebt.debtScore += 15;
      }

      return componentDebt;

    } catch (error) {
      this.logger.error('Component debt analysis failed:', {
        error: error.message,
        componentKey
      });
      throw new AppError(`Component debt analysis failed: ${error.message}`, 500);
    }
  }

  /**
   * Find components with high coupling (public wrapper)
   */
  async findHighCouplingComponents(orgId, options = {}) {
    const { threshold = this.thresholds.highCoupling, maxResults = 50 } = options;
    const metadataGraph = this.orchestrator.metadataGraph;
    const edgeCollection = `org_${orgId}_edges`;

    const query = `
      FOR target IN (
        FOR e IN ${edgeCollection}
          COLLECT fieldId = e._to WITH COUNT INTO cnt
          FILTER cnt >= @threshold
          RETURN { fieldId, cnt }
      )
        FOR v IN metadata_fields
          FILTER v._id == target.fieldId
          FILTER v.orgId == @orgId
          SORT target.cnt DESC
          LIMIT @maxResults
          RETURN {
            component: v.qualifiedApiName,
            componentType: v.kind,
            inboundCount: target.cnt,
            riskScore: target.cnt > 100 ? 10 : (target.cnt / 10)
          }
    `;

    const db = metadataGraph.db;
    const cursor = await db.query(query, { orgId, threshold, maxResults });
    return await cursor.all();
  }

  /**
   * Find consolidation opportunities (public wrapper)
   */
  async findConsolidationOpportunities(orgId, options = {}) {
    const { type = 'all', minSimilarity = 0.8 } = options;

    // Use cached workflow discovery data
    const cacheKey = `workflows:${orgId}`;
    const cachedWorkflows = await this.orchestrator.redisClient?.get(cacheKey);

    if (!cachedWorkflows) {
      return [];
    }

    const workflows = JSON.parse(cachedWorkflows);
    const opportunities = [];

    // Group workflows by object
    const workflowsByObject = {};
    for (const workflow of workflows) {
      const objectName = workflow.object || workflow.objectApiName || 'Unknown';
      if (!workflowsByObject[objectName]) {
        workflowsByObject[objectName] = [];
      }
      workflowsByObject[objectName].push(workflow);
    }

    // Find objects with multiple workflows
    for (const [objectName, objectWorkflows] of Object.entries(workflowsByObject)) {
      if (objectWorkflows.length >= 3) {
        const consolidationScore = this.calculateConsolidationScore(objectWorkflows);

        if (consolidationScore >= minSimilarity) {
          opportunities.push({
            object: objectName,
            workflowCount: objectWorkflows.length,
            consolidationScore,
            riskScore: objectWorkflows.length > 10 ? 8 : objectWorkflows.length / 2
          });
        }
      }
    }

    return opportunities;
  }

  /**
   * Find unused components (public wrapper)
   */
  async findUnusedComponents(orgId, options = {}) {
    const { componentType = 'all', excludeStandard = true } = options;
    const metadataGraph = this.orchestrator.metadataGraph;
    const edgeCollection = `org_${orgId}_edges`;

    const query = `
      FOR target IN (
        FOR e IN ${edgeCollection}
          COLLECT fieldId = e._to WITH COUNT INTO cnt
          FILTER cnt > 0 AND cnt < @threshold
          RETURN { fieldId, cnt }
      )
        FOR v IN metadata_fields
          FILTER v._id == target.fieldId
          FILTER v.orgId == @orgId
          ${componentType !== 'all' ? 'FILTER v.vertexKind == @componentType' : ''}
          SORT target.cnt ASC
          LIMIT 100
          RETURN {
            component: v.qualifiedApiName,
            componentType: v.kind,
            inboundCount: target.cnt,
            riskScore: 2
          }
    `;

    const db = metadataGraph.db;
    const params = {
      orgId,
      threshold: this.thresholds.unusedComponent
    };
    if (componentType !== 'all') {
      params.componentType = componentType;
    }

    const cursor = await db.query(query, params);
    return await cursor.all();
  }

  /**
   * Find complex formula fields (public wrapper)
   */
  async findComplexFormulas(orgId, options = {}) {
    const { minComplexity = 5, maxResults = 100 } = options;
    const db = this.orchestrator.arango?.db || this.orchestrator.metadataGraph?.db;
    const fieldCollection = `org_${orgId}_fields`;

    // isFormula and formulaExpression are the correct property names (from ObjectGraphIngestionService)
    const query = `
      FOR v IN ${fieldCollection}
        FILTER v.isFormula == true
        RETURN v
    `;

    const cursor = await db.query(query);
    const formulaFields = await cursor.all();

    const complexFormulas = [];

    for (const field of formulaFields) {
      try {
        const impactResult = await metadataGraph.getImpactAnalysis(orgId, field._key, 10);

        if (impactResult.maxDepth >= minComplexity) {
          complexFormulas.push({
            component: field.qualifiedApiName,
            componentType: 'field',
            dependencyDepth: impactResult.maxDepth,
            totalDependencies: impactResult.totalImpacts,
            riskScore: impactResult.maxDepth > 7 ? 9 : impactResult.maxDepth
          });
        }

        if (complexFormulas.length >= maxResults) {
          break;
        }
      } catch (error) {
        this.logger.debug(`Failed to analyze formula complexity for ${field.qualifiedApiName}`);
      }
    }

    return complexFormulas.sort((a, b) => b.dependencyDepth - a.dependencyDepth);
  }

  /**
   * Analyze formula field complexity (public method)
   */
  async analyzeFormulaComplexity(orgId, fieldKey) {
    const metadataGraph = this.orchestrator.metadataGraph;

    try {
      const impactResult = await metadataGraph.getImpactAnalysis(orgId, fieldKey, 10);

      return {
        fieldKey,
        dependencyDepth: impactResult.maxDepth,
        totalDependencies: impactResult.totalImpacts,
        complexity: impactResult.maxDepth > 7 ? 'high' : impactResult.maxDepth > 4 ? 'medium' : 'low',
        riskScore: impactResult.maxDepth > 7 ? 9 : impactResult.maxDepth
      };
    } catch (error) {
      throw new AppError(`Failed to analyze formula complexity: ${error.message}`, 500);
    }
  }

  /**
   * Calculate risk score for a component (public method)
   */
  async calculateComponentRiskScore(orgId, componentKey) {
    const componentDebt = await this.analyzeComponentDebt(orgId, componentKey);

    return {
      component: componentKey,
      riskScore: Math.min(10, Math.round(componentDebt.debtScore / 10)),
      debtScore: componentDebt.debtScore,
      issueCount: componentDebt.issues.length,
      issues: componentDebt.issues
    };
  }

  /**
   * Get prioritized debt items (public method)
   */
  async getPrioritizedDebt(orgId, options = {}) {
    const { limit = 50, category = 'all' } = options;

    const fullAnalysis = await this.analyzeOrganizationDebt(orgId, options);

    let allIssues = [];

    if (category === 'all') {
      for (const cat of Object.values(fullAnalysis.debtCategories)) {
        allIssues = allIssues.concat(cat.issues);
      }
    } else {
      allIssues = fullAnalysis.debtCategories[category]?.issues || [];
    }

    // Sort by priority/severity
    const priorityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
    allIssues.sort((a, b) => {
      const aPriority = priorityOrder[a.priority] || 99;
      const bPriority = priorityOrder[b.priority] || 99;
      return aPriority - bPriority;
    });

    return allIssues.slice(0, limit);
  }

  /**
   * Find brittle components (public wrapper)
   */
  async findBrittleComponents(orgId, options = {}) {
    const { maxResults = 50 } = options;
    const metadataGraph = this.orchestrator.metadataGraph;
    const db = metadataGraph.db;
    const edgeCollection = `org_${orgId}_edges`;

    // Efficient: Group edges first, then join with calculated fields
    const query = `
      FOR target IN (
        FOR e IN ${edgeCollection}
          COLLECT fieldId = e._to WITH COUNT INTO cnt
          FILTER cnt >= @threshold
          RETURN { fieldId, cnt }
      )
        FOR v IN metadata_fields
          FILTER v._id == target.fieldId
          FILTER v.orgId == @orgId
          FILTER v.calculated == true
          SORT target.cnt DESC
          LIMIT @maxResults
          RETURN {
            fieldKey: v._key,
            component: v.qualifiedApiName,
            inboundCount: target.cnt
          }
    `;

    const cursor = await db.query(query, {
      orgId,
      threshold: this.thresholds.highCoupling,
      maxResults
    });

    const highCouplingFields = await cursor.all();
    const brittleComponents = [];

    // Check complexity for each highly coupled field
    for (const field of highCouplingFields) {
      try {
        const impactResult = await metadataGraph.getImpactAnalysis(orgId, field.fieldKey, 10);

        if (impactResult.maxDepth >= this.thresholds.brittleComplexity) {
          brittleComponents.push({
            component: field.component,
            componentType: 'field',
            inboundCount: field.inboundCount,
            dependencyDepth: impactResult.maxDepth,
            totalDependencies: impactResult.totalImpacts,
            riskScore: 10  // Maximum risk
          });
        }
      } catch (error) {
        this.logger.debug(`Failed to analyze brittle component ${field.component}`);
      }
    }

    return brittleComponents;
  }

  /**
   * Find orphaned fields (public wrapper)
   */
  async findOrphanedFields(orgId, options = {}) {
    const { maxResults = 200 } = options;
    const metadataGraph = this.orchestrator.metadataGraph;
    const db = metadataGraph.db;
    const edgeCollection = `org_${orgId}_edges`;

    // Two-phase batch: get objects first, then query per object
    const objectsQuery = `
      FOR obj IN metadata_objects
        FILTER obj.orgId == @orgId
        FILTER obj.qualifiedApiName NOT LIKE '%ChangeEvent'
        FILTER obj.qualifiedApiName NOT LIKE '%History'
        FILTER obj.qualifiedApiName NOT LIKE '%Share'
        FILTER obj.qualifiedApiName NOT LIKE '%Feed'
        RETURN obj.qualifiedApiName
    `;
    const objectsCursor = await db.query(objectsQuery, { orgId });
    const objectNames = await objectsCursor.all();

    const orphanedFields = [];
    const maxPerObject = 20;

    for (const objectName of objectNames) {
      if (orphanedFields.length >= maxResults) break;

      const fieldQuery = `
        FOR f IN metadata_fields
          FILTER f.orgId == @orgId
          FILTER f.parentObject == @objectName
          LET inboundCount = LENGTH(
            FOR e IN ${edgeCollection}
              FILTER e._to == f._id
              LIMIT 1
              RETURN 1
          )
          FILTER inboundCount == 0
          LIMIT @limit
          RETURN {
            component: f.qualifiedApiName,
            parentObject: f.parentObject,
            riskScore: 2
          }
      `;

      const fieldCursor = await db.query(fieldQuery, {
        orgId,
        objectName,
        limit: Math.min(maxPerObject, maxResults - orphanedFields.length)
      });
      const fields = await fieldCursor.all();
      orphanedFields.push(...fields);
    }

    return orphanedFields;
  }

  /**
   * Find objects with field sprawl (public wrapper)
   */
  async findFieldSprawl(orgId, options = {}) {
    const { threshold = this.thresholds.fieldSprawl } = options;
    const metadataGraph = this.orchestrator.metadataGraph;
    const db = metadataGraph.db;

    const query = `
      FOR obj IN metadata_objects
        FILTER obj.orgId == @orgId
        FILTER obj.qualifiedApiName NOT LIKE '%ChangeEvent'
        FILTER obj.qualifiedApiName NOT LIKE '%History'
        FILTER obj.qualifiedApiName NOT LIKE '%Share'
        FILTER obj.qualifiedApiName NOT LIKE '%Feed'

        LET customFields = (
          FOR f IN metadata_fields
            FILTER f.orgId == @orgId
            FILTER f.parentObject == obj.qualifiedApiName
            FILTER f.custom == true
            RETURN f
        )

        LET customFieldCount = LENGTH(customFields)
        FILTER customFieldCount >= @threshold

        LET formulaCount = LENGTH(customFields[* FILTER CURRENT.calculated == true])

        SORT customFieldCount DESC
        RETURN {
          object: obj.qualifiedApiName,
          customFieldCount: customFieldCount,
          formulaFieldCount: formulaCount,
          regularFieldCount: customFieldCount - formulaCount,
          riskScore: customFieldCount >= 200 ? 10 : customFieldCount / 20
        }
    `;

    const cursor = await db.query(query, { orgId, threshold });
    return await cursor.all();
  }

  /**
   * Analysis Phase 9: Apex Code Quality Debt
   * Uses CodeQualityTechnicalDebtAnalyzer for industry-standard metrics
   */
  async analyzeApexCodeQuality(orgId, debtReport, options) {
    this.logger.info('Analyzing Apex code quality debt');

    try {
      // Get ApexCodeService from orchestrator
      const apexCodeService = this.orchestrator.apexCodeService;

      if (!apexCodeService) {
        this.logger.warn('ApexCodeService not available, skipping Apex code quality analysis');
        return;
      }

      // Fetch all Apex classes with code bodies
      const apexClasses = await apexCodeService.discoverAllApexClasses(orgId);

      if (!apexClasses || apexClasses.length === 0) {
        this.logger.info('No Apex classes found for analysis');
        return;
      }

      this.logger.info(`Analyzing ${apexClasses.length} Apex classes for technical debt`);

      // Analyze each Apex class using CodeQualityTechnicalDebtAnalyzer
      const issues = [];
      for (const apexClass of apexClasses) {
        const classIssues = this.codeQualityAnalyzer.analyzeApexClass(apexClass);
        issues.push(...classIssues);
      }

      // Enhance with LLM recommendations if available
      if (options.includeCodeQuality && issues.length > 0) {
        const enhancedIssues = await this.enhanceIssuesWithLLM(issues, 'apexCodeQuality');
        debtReport.debtCategories.apexCodeQuality.issues.push(...enhancedIssues);
      } else {
        debtReport.debtCategories.apexCodeQuality.issues.push(...issues);
      }

      // Calculate score for Apex code quality
      debtReport.debtCategories.apexCodeQuality.score = this.codeQualityAnalyzer.calculateDebtScore(
        debtReport.debtCategories.apexCodeQuality.issues
      );

      this.logger.info(`Found ${debtReport.debtCategories.apexCodeQuality.issues.length} Apex code quality issues`, {
        score: debtReport.debtCategories.apexCodeQuality.score
      });

    } catch (error) {
      this.logger.error('Apex code quality analysis failed:', { error: error.message });
      debtReport.debtCategories.apexCodeQuality.issues.push({
        severity: 'error',
        message: `Failed to analyze Apex code quality: ${error.message}`
      });
    }
  }

  /**
   * Analysis Phase 10: Flow Quality Debt
   * Analyzes Flow complexity and performance risks
   */
  async analyzeFlowQuality(orgId, debtReport, options) {
    this.logger.info('Analyzing Flow quality debt');

    try {
      // Get FlowDefinitionService from orchestrator
      const flowDefinitionService = this.orchestrator.flowDefinitionService;

      if (!flowDefinitionService) {
        this.logger.warn('FlowDefinitionService not available, skipping Flow quality analysis');
        return;
      }

      // Fetch all Flows with XML
      const flows = await flowDefinitionService.discoverAllFlows(orgId);

      if (!flows || flows.length === 0) {
        this.logger.info('No Flows found for analysis');
        return;
      }

      this.logger.info(`Analyzing ${flows.length} Flows for technical debt`);

      // Analyze each Flow using CodeQualityTechnicalDebtAnalyzer
      const issues = [];
      for (const flow of flows) {
        const flowIssues = this.codeQualityAnalyzer.analyzeFlow(flow);
        issues.push(...flowIssues);
      }

      // Enhance with LLM recommendations if available
      if (options.includeCodeQuality && issues.length > 0) {
        const enhancedIssues = await this.enhanceIssuesWithLLM(issues, 'flowQuality');
        debtReport.debtCategories.flowQuality.issues.push(...enhancedIssues);
      } else {
        debtReport.debtCategories.flowQuality.issues.push(...issues);
      }

      // Calculate score for Flow quality
      debtReport.debtCategories.flowQuality.score = this.codeQualityAnalyzer.calculateDebtScore(
        debtReport.debtCategories.flowQuality.issues
      );

      this.logger.info(`Found ${debtReport.debtCategories.flowQuality.issues.length} Flow quality issues`, {
        score: debtReport.debtCategories.flowQuality.score
      });

    } catch (error) {
      this.logger.error('Flow quality analysis failed:', { error: error.message });
      debtReport.debtCategories.flowQuality.issues.push({
        severity: 'error',
        message: `Failed to analyze Flow quality: ${error.message}`
      });
    }
  }

  /**
   * Analysis Phase 11: Validation Rule Quality Debt
   * Analyzes validation rule complexity and maintainability
   */
  async analyzeValidationRuleQuality(orgId, debtReport, options) {
    this.logger.info('Analyzing Validation Rule quality debt');

    try {
      // Get ValidationRuleService from orchestrator
      const validationRuleService = this.orchestrator.validationRuleService;

      if (!validationRuleService) {
        this.logger.warn('ValidationRuleService not available, skipping Validation Rule quality analysis');
        return;
      }

      // Fetch all Validation Rules with formulas
      const validationRules = await validationRuleService.discoverAllValidationRules(orgId);

      if (!validationRules || validationRules.length === 0) {
        this.logger.info('No Validation Rules found for analysis');
        return;
      }

      this.logger.info(`Analyzing ${validationRules.length} Validation Rules for technical debt`);

      // Analyze each Validation Rule using CodeQualityTechnicalDebtAnalyzer
      const issues = [];
      for (const rule of validationRules) {
        const ruleIssues = this.codeQualityAnalyzer.analyzeValidationRule(rule);
        issues.push(...ruleIssues);
      }

      // Enhance with LLM recommendations if available
      if (options.includeCodeQuality && issues.length > 0) {
        const enhancedIssues = await this.enhanceIssuesWithLLM(issues, 'validationRuleQuality');
        debtReport.debtCategories.validationRuleQuality.issues.push(...enhancedIssues);
      } else {
        debtReport.debtCategories.validationRuleQuality.issues.push(...issues);
      }

      // Calculate score for Validation Rule quality
      debtReport.debtCategories.validationRuleQuality.score = this.codeQualityAnalyzer.calculateDebtScore(
        debtReport.debtCategories.validationRuleQuality.issues
      );

      this.logger.info(`Found ${debtReport.debtCategories.validationRuleQuality.issues.length} Validation Rule quality issues`, {
        score: debtReport.debtCategories.validationRuleQuality.score
      });

    } catch (error) {
      this.logger.error('Validation Rule quality analysis failed:', { error: error.message });
      debtReport.debtCategories.validationRuleQuality.issues.push({
        severity: 'error',
        message: `Failed to analyze Validation Rule quality: ${error.message}`
      });
    }
  }

  /**
   * Analysis Phase 12: Inactive Users in Automations
   * Detects workflow tasks, email alerts, and approvals assigned to inactive users
   */
  async analyzeInactiveUsers(orgId, debtReport, options) {
    this.logger.info('Analyzing inactive users in automations');

    try {
      // Get InactiveUserDetectionService from orchestrator
      const inactiveUserService = this.orchestrator.inactiveUserDetectionService;

      if (!inactiveUserService) {
        this.logger.warn('InactiveUserDetectionService not available, skipping inactive user analysis');
        return;
      }

      // Scan workflows for inactive user references
      const scanResult = await inactiveUserService.scanWorkflowsForInactiveUsers(orgId);

      if (!scanResult || scanResult.inactiveUsers.length === 0) {
        this.logger.info('No inactive users found in workflows');
        return;
      }

      this.logger.info(`Found ${scanResult.inactiveUsers.length} inactive users in ${scanResult.workflowsWithUsers} workflows`);

      // Add issues to debt report
      debtReport.debtCategories.inactiveUsers.issues.push(...scanResult.issues);

      // Calculate score based on number of inactive user references
      const issueCount = scanResult.issues.length;
      if (issueCount === 0) {
        debtReport.debtCategories.inactiveUsers.score = 0;
      } else if (issueCount <= 2) {
        debtReport.debtCategories.inactiveUsers.score = 20;
      } else if (issueCount <= 5) {
        debtReport.debtCategories.inactiveUsers.score = 40;
      } else if (issueCount <= 10) {
        debtReport.debtCategories.inactiveUsers.score = 60;
      } else {
        debtReport.debtCategories.inactiveUsers.score = 80;
      }

      this.logger.info(`Found ${issueCount} inactive user issues`, {
        score: debtReport.debtCategories.inactiveUsers.score,
        inactiveUserCount: scanResult.inactiveUsers.length
      });

    } catch (error) {
      this.logger.error('Inactive user analysis failed:', { error: error.message });
      debtReport.debtCategories.inactiveUsers.issues.push({
        severity: 'error',
        message: `Failed to analyze inactive users: ${error.message}`
      });
    }
  }

  /**
   * Enhance code quality issues with LLM analysis (AI-powered recommendations)
   * @param {Array} issues - Array of technical debt issues
   * @param {string} issueType - Type of issue (apexCodeQuality, flowQuality, validationRuleQuality)
   * @returns {Array} Enhanced issues with AI recommendations
   */
  async enhanceIssuesWithLLM(issues, issueType) {
    // Graceful degradation if LLM service not available or prompts not loaded
    if (!this.orchestrator?.llmService || !this.prompts[issueType]) {
      this.logger.debug(`LLM enhancement skipped for ${issueType} (service or prompt not available)`);
      return issues;
    }

    const enhancedIssues = [];

    for (const issue of issues) {
      try {
        // Prepare context for LLM
        const context = {
          component: issue.component,
          componentType: issue.componentType,
          debtType: issue.debtType,
          description: issue.description,
          metrics: issue.metrics,
          severity: issue.severity,
          impact: issue.impact,
          recommendation: issue.recommendation
        };

        // Get AI-enhanced recommendation
        const llmResponse = await this.orchestrator.llmService.invoke({
          systemPrompt: this.prompts[issueType],
          userPrompt: `Analyze this technical debt issue and provide detailed recommendations:\n\n${JSON.stringify(context, null, 2)}`,
          temperature: 0.2, // Low temperature for consistent analysis
          maxTokens: 2000
        });

        // Parse LLM response (should be JSON per contract)
        let aiRecommendation;
        try {
          aiRecommendation = JSON.parse(llmResponse.text);
        } catch (parseError) {
          this.logger.warn(`Failed to parse LLM response for ${issue.component}:`, parseError.message);
          aiRecommendation = { error: 'Failed to parse AI recommendation' };
        }

        // Enhance issue with AI recommendation
        enhancedIssues.push({
          ...issue,
          aiEnhanced: true,
          aiRecommendation: aiRecommendation
        });

      } catch (error) {
        this.logger.error(`LLM enhancement failed for ${issue.component}:`, error.message);
        // Keep original issue if LLM fails (graceful degradation)
        enhancedIssues.push(issue);
      }
    }

    return enhancedIssues;
  }

  // =============================================================================
  // PRECOMPUTED REFERENCE COUNTS (Nightly Batch Job)
  // =============================================================================

  /**
   * Precompute inbound reference counts for all fields in an org
   * Run this nightly or on-demand to enable fast dashboard queries
   *
   * @param {string} orgId - Organization ID
   * @param {object} options - { batchSize: 500 }
   * @returns {object} { fieldsProcessed, updatedAt }
   */
  async precomputeInboundRefCounts(orgId, options = {}) {
    const { batchSize = 500 } = options;
    // Use arango.db directly (same as graph-query routes) to ensure correct database
    const db = this.orchestrator.arango?.db || this.orchestrator.metadataGraph?.db;
    if (!db) {
      throw new Error('Database connection not available');
    }

    this.logger.info(`Starting precompute of inbound ref counts for org: ${orgId}`);
    const startTime = Date.now();
    const batchTimestamp = new Date().toISOString();

    // Single batch update query - uses timestamp to track what's been processed
    // Fields that already have this timestamp are skipped
    // Query org-specific collections (org_{orgId}_edges and org_{orgId}_fields)
    const edgeCollection = `org_${orgId}_edges`;
    const fieldCollection = `org_${orgId}_fields`;
    const query = `
      FOR f IN ${fieldCollection}
        FILTER f.inboundRefUpdatedAt != @batchTimestamp
        LIMIT @batchSize
        LET inboundCount = LENGTH(
          FOR e IN ${edgeCollection}
            FILTER e._to == f._id
            RETURN 1
        )
        UPDATE f WITH {
          inboundRefCount: inboundCount,
          inboundRefUpdatedAt: @batchTimestamp
        } IN ${fieldCollection}
        RETURN 1
    `;

    let totalProcessed = 0;
    let hasMore = true;

    // Process in batches to avoid memory issues
    while (hasMore) {
      const cursor = await db.query(query, { batchSize, batchTimestamp });
      const results = await cursor.all();

      if (results.length === 0) {
        hasMore = false;
      } else {
        totalProcessed += results.length;
        this.logger.debug(`Precomputed ${totalProcessed} fields so far...`);
      }

      // Safety limit - don't process more than 100k fields in one run
      if (totalProcessed >= 100000) {
        this.logger.warn(`Hit safety limit of 100k fields for org ${orgId}`);
        break;
      }
    }

    const elapsed = Date.now() - startTime;
    this.logger.info(`Precompute complete: ${totalProcessed} fields in ${elapsed}ms for org ${orgId}`);

    return {
      fieldsProcessed: totalProcessed,
      updatedAt: batchTimestamp,
      elapsedMs: elapsed
    };
  }

  /**
   * Find orphaned fields using precomputed counts (FAST)
   * Falls back to live query if precomputed data not available
   */
  async findOrphanedFieldsFast(orgId, options = {}) {
    const { maxResults = 200 } = options;
    const db = this.orchestrator.arango?.db || this.orchestrator.metadataGraph?.db;
    const fieldCollection = `org_${orgId}_fields`;

    // Check if precomputed data exists
    const checkQuery = `
      FOR f IN ${fieldCollection}
        FILTER f.inboundRefCount != null
        LIMIT 1
        RETURN 1
    `;
    const checkCursor = await db.query(checkQuery);
    const hasPrecomputed = (await checkCursor.all()).length > 0;

    if (!hasPrecomputed) {
      this.logger.info('No precomputed ref counts found, using live query');
      return this.findOrphanedFields(orgId, options);
    }

    // Fast query using precomputed counts
    const query = `
      FOR f IN ${fieldCollection}
        FILTER f.inboundRefCount == 0
        FILTER f.objectName NOT LIKE '%ChangeEvent'
        FILTER f.objectName NOT LIKE '%History'
        FILTER f.objectName NOT LIKE '%Share'
        FILTER f.objectName NOT LIKE '%Feed'
        LIMIT @maxResults
        RETURN {
          component: CONCAT(f.objectName, '.', f.name),
          parentObject: f.objectName,
          riskScore: 2,
          precomputed: true,
          lastUpdated: f.inboundRefUpdatedAt
        }
    `;

    const cursor = await db.query(query, { maxResults });
    return await cursor.all();
  }

  /**
   * Find unused components using precomputed counts (FAST)
   * Unused = low inbound ref count (threshold configurable)
   */
  async findUnusedComponentsFast(orgId, options = {}) {
    const { maxResults = 100, threshold = 2 } = options;
    const db = this.orchestrator.arango?.db || this.orchestrator.metadataGraph?.db;
    const fieldCollection = `org_${orgId}_fields`;

    // Check if precomputed data exists
    const checkQuery = `
      FOR f IN ${fieldCollection}
        FILTER f.inboundRefCount != null
        LIMIT 1
        RETURN 1
    `;
    const checkCursor = await db.query(checkQuery);
    const hasPrecomputed = (await checkCursor.all()).length > 0;

    if (!hasPrecomputed) {
      this.logger.info('No precomputed ref counts found, using live query');
      return this.findUnusedComponents(orgId, options);
    }

    // Fast query using precomputed counts
    const query = `
      FOR f IN ${fieldCollection}
        FILTER f.inboundRefCount != null
        FILTER f.inboundRefCount <= @threshold
        SORT f.inboundRefCount ASC
        LIMIT @maxResults
        RETURN {
          component: CONCAT(f.objectName, '.', f.name),
          componentType: f.type,
          inboundCount: f.inboundRefCount,
          precomputed: true,
          lastUpdated: f.inboundRefUpdatedAt
        }
    `;

    const cursor = await db.query(query, { maxResults, threshold });
    return await cursor.all();
  }

  /**
   * Find high coupling components using precomputed counts (FAST)
   */
  async findHighCouplingComponentsFast(orgId, options = {}) {
    const { threshold = this.thresholds.highCoupling, maxResults = 50 } = options;
    const db = this.orchestrator.arango?.db || this.orchestrator.metadataGraph?.db;
    const fieldCollection = `org_${orgId}_fields`;

    // Check if precomputed data exists
    const checkQuery = `
      FOR f IN ${fieldCollection}
        FILTER f.inboundRefCount != null
        LIMIT 1
        RETURN 1
    `;
    const checkCursor = await db.query(checkQuery);
    const hasPrecomputed = (await checkCursor.all()).length > 0;

    if (!hasPrecomputed) {
      this.logger.info('No precomputed ref counts found, using live query');
      return this.findHighCouplingComponents(orgId, options);
    }

    // Fast query using precomputed counts
    const query = `
      FOR f IN ${fieldCollection}
        FILTER f.inboundRefCount != null
        FILTER f.inboundRefCount >= @threshold
        SORT f.inboundRefCount DESC
        LIMIT @maxResults
        RETURN {
          component: CONCAT(f.objectName, '.', f.name),
          componentType: f.type,
          inboundCount: f.inboundRefCount,
          riskScore: f.inboundRefCount > 100 ? 10 : (f.inboundRefCount / 10),
          precomputed: true,
          lastUpdated: f.inboundRefUpdatedAt
        }
    `;

    const cursor = await db.query(query, { threshold, maxResults });
    return await cursor.all();
  }

  /**
   * Find brittle components using precomputed counts (FAST)
   * Brittle = high coupling (precomputed) + calculated field
   */
  async findBrittleComponentsFast(orgId, options = {}) {
    const { maxResults = 50 } = options;
    const db = this.orchestrator.arango?.db || this.orchestrator.metadataGraph?.db;
    const fieldCollection = `org_${orgId}_fields`;

    // Check if precomputed data exists
    const checkQuery = `
      FOR f IN ${fieldCollection}
        FILTER f.inboundRefCount != null
        LIMIT 1
        RETURN 1
    `;
    const checkCursor = await db.query(checkQuery);
    const hasPrecomputed = (await checkCursor.all()).length > 0;

    if (!hasPrecomputed) {
      this.logger.info('No precomputed ref counts found, using live query');
      return this.findBrittleComponents(orgId, options);
    }

    // Fast query: high coupling formula fields using precomputed counts
    // Fields have 'isFormula' boolean property (from ObjectGraphIngestionService)
    const query = `
      FOR f IN ${fieldCollection}
        FILTER f.isFormula == true
        FILTER f.inboundRefCount != null
        FILTER f.inboundRefCount >= @threshold
        SORT f.inboundRefCount DESC
        LIMIT @maxResults
        RETURN {
          component: CONCAT(f.objectName, '.', f.name),
          componentType: 'formula-field',
          inboundCount: f.inboundRefCount,
          riskScore: f.inboundRefCount > 100 ? 10 : 8,
          precomputed: true,
          lastUpdated: f.inboundRefUpdatedAt,
          reason: 'High coupling formula field - changes cascade through dependencies'
        }
    `;

    const cursor = await db.query(query, {
      threshold: this.thresholds.highCoupling,
      maxResults
    });
    return await cursor.all();
  }

  getStats() {
    return {
      serviceName: 'TechnicalDebtAnalysisService',
      initialized: this.initialized,
      thresholds: this.thresholds
    };
  }
}

export default TechnicalDebtAnalysisService;
