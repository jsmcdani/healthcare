// src/api/routes/technical-debt.js - Technical Debt Analysis Routes (Haven Layer)
import { Router } from 'express';
import { Logger } from '../../utils/logger.js';
import { ValidationError } from '../../utils/errors.js';
import { createEndpointRateLimit, orgPermissions, orgLimits, asyncHandler } from '../middleware/index.js';
import { getMetadataAnalytics } from '../../services/metadata-analytics/index.js';

export default function technicalDebtRoutes(orchestrator, eventSystem) {
  const router = Router();
  const logger = new Logger('TechnicalDebtRoutes');
  const metadataAnalytics = getMetadataAnalytics();

  // Initialize metadata analytics for recipe execution
  let analyticsInitialized = false;
  async function ensureAnalyticsInitialized() {
    if (analyticsInitialized) return;
    try {
      await metadataAnalytics.initialize({
        orchestrator,
        cache: orchestrator?.cache,
        llmService: orchestrator?.llmService || orchestrator?.services?.llmService
      });
      analyticsInitialized = true;
      logger.info('Metadata Analytics initialized for technical debt routes');
    } catch (error) {
      logger.warn('Failed to initialize Metadata Analytics:', error.message);
    }
  }

  // Note: All technical debt endpoints use Haven Layer for zero-latency analytics
  // Performance: 50-100ms (vs 5-10 seconds with Salesforce API calls)

  // =============================================================================
  // ORG-WIDE TECHNICAL DEBT ANALYSIS
  // =============================================================================

  /**
   * Analyze organization-wide technical debt
   * POST /api/technical-debt/analyze
   *
   * Body: {
   *   categories: ['circular', 'coupling', 'consolidation', 'unused', 'formulas'], // optional, all if omitted
   *   includeRecommendations: true,
   *   maxItems: 100
   * }
   */
  router.post('/technical-debt/analyze',
    createEndpointRateLimit('tech_debt_analyze', { max: 10, windowMs: 300000 }), // 10 per 5 min
    asyncHandler(async (req, res) => {
      const { categories, includeRecommendations = true, maxItems = 100 } = req.body;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available. Ensure Haven Layer is initialized.');
      }

      const result = await orchestrator.technicalDebtAnalysisService.analyzeOrganizationDebt(
        req.orgId,
        {
          categories,
          includeRecommendations,
          maxItems
        }
      );

      // Auto-ingest results if ingestion service is available
      if (orchestrator.technicalDebtIngestionService && includeRecommendations) {
        try {
          const ingestionResult = await orchestrator.technicalDebtIngestionService.ingestDebtItems(
            req.orgId,
            result
          );
          result.ingestion = ingestionResult;
        } catch (error) {
          logger.warn('Failed to auto-ingest debt items:', error);
        }
      }

      res.json({
        success: true,
        data: result,
        message: `Technical debt analysis completed. Overall score: ${result.overallScore}/10`,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // DEBT ITEM MANAGEMENT (CRUD)
  // =============================================================================

  /**
   * Get all debt items for organization
   * GET /api/technical-debt/items
   */
  router.get('/technical-debt/items',
    createEndpointRateLimit('tech_debt_items_list', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.technicalDebtIngestionService) {
        throw new ValidationError('TechnicalDebtIngestionService is not available');
      }

      const { category, severity, status, limit, offset } = req.query;

      const items = await orchestrator.technicalDebtIngestionService.getDebtItems(
        req.orgId,
        { category, severity, status, limit: parseInt(limit) || 100, offset: parseInt(offset) || 0 }
      );

      res.json({
        success: true,
        data: items,
        count: items.length,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get single debt item
   * GET /api/technical-debt/items/:itemId
   */
  router.get('/technical-debt/items/:itemId',
    createEndpointRateLimit('tech_debt_item_get', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.technicalDebtIngestionService) {
        throw new ValidationError('TechnicalDebtIngestionService is not available');
      }

      const item = await orchestrator.technicalDebtIngestionService.getDebtItem(req.params.itemId);

      if (!item) {
        return res.status(404).json({
          success: false,
          error: 'Debt item not found'
        });
      }

      res.json({
        success: true,
        data: item,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Update debt item status
   * PATCH /api/technical-debt/items/:itemId/status
   */
  router.patch('/technical-debt/items/:itemId/status',
    createEndpointRateLimit('tech_debt_item_update', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.technicalDebtIngestionService) {
        throw new ValidationError('TechnicalDebtIngestionService is not available');
      }

      const { status, notes, resolvedBy } = req.body;

      const updatedItem = await orchestrator.technicalDebtIngestionService.updateDebtItemStatus(
        req.params.itemId,
        status,
        { notes, resolvedBy, resolvedAt: status === 'resolved' ? new Date().toISOString() : undefined }
      );

      res.json({
        success: true,
        data: updatedItem,
        message: `Debt item status updated to ${status}`,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Create remediation plan
   * POST /api/technical-debt/items/:itemId/remediation
   */
  router.post('/technical-debt/items/:itemId/remediation',
    createEndpointRateLimit('tech_debt_remediation_create', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.technicalDebtIngestionService) {
        throw new ValidationError('TechnicalDebtIngestionService is not available');
      }

      const remediation = await orchestrator.technicalDebtIngestionService.createRemediationPlan(
        req.params.itemId,
        req.body
      );

      res.json({
        success: true,
        data: remediation,
        message: 'Remediation plan created successfully',
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get historical trends
   * GET /api/technical-debt/trends
   */
  router.get('/technical-debt/trends',
    createEndpointRateLimit('tech_debt_trends', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.technicalDebtIngestionService) {
        throw new ValidationError('TechnicalDebtIngestionService is not available');
      }

      const { days, category } = req.query;

      const trends = await orchestrator.technicalDebtIngestionService.getHistoricalTrends(
        req.orgId,
        { days: parseInt(days) || 30, category }
      );

      res.json({
        success: true,
        data: trends,
        count: trends.length,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get remediation summary
   * GET /api/technical-debt/remediation/summary
   */
  router.get('/technical-debt/remediation/summary',
    createEndpointRateLimit('tech_debt_remediation_summary', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.technicalDebtIngestionService) {
        throw new ValidationError('TechnicalDebtIngestionService is not available');
      }

      const summary = await orchestrator.technicalDebtIngestionService.getRemediationSummary(req.orgId);

      res.json({
        success: true,
        data: summary,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get technical debt summary
   * GET /api/technical-debt/summary
   *
   * Uses the debt-summary recipe for contract-based response
   */
  router.get('/technical-debt/summary',
    createEndpointRateLimit('tech_debt_summary', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const orgId = req.orgId || req.query.orgId || req.headers['x-org-id'];
      if (!orgId) {
        throw new ValidationError('orgId is required');
      }
      const userId = req.userId || 'system';

      // Initialize recipe layer
      await ensureAnalyticsInitialized();

      if (analyticsInitialized) {
        try {
          const result = await metadataAnalytics.executeRecipe(
            'debt-summary',
            { orgId, includeRecommendations: true },
            orgId,
            userId
          );

          // Recipe returns data with correct structure - use directly
          return res.json({
            success: true,
            data: result.data,
            uiConfig: result.uiConfig,
            suggestions: result.suggestions,
            meta: result.meta,
            timestamp: new Date().toISOString()
          });
        } catch (recipeError) {
          logger.error('Recipe execution failed:', recipeError);
          throw recipeError;
        }
      }

      // Fallback to legacy service if recipe layer not available
      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('Technical debt analysis not available');
      }

      const summary = await orchestrator.technicalDebtAnalysisService.analyzeOrganizationDebt(
        orgId,
        { maxItems: 100, includeRecommendations: true }
      );

      res.json({
        success: true,
        data: summary,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // COMPONENT-SPECIFIC DEBT ANALYSIS
  // =============================================================================

  /**
   * Analyze technical debt for a specific component
   * GET /api/technical-debt/component/:componentKey
   *
   * Example: /api/technical-debt/component/{orgId}:Lead.Status:field
   */
  router.get('/technical-debt/component/:componentKey',
    createEndpointRateLimit('tech_debt_component', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { componentKey } = req.params;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.analyzeComponentDebt(
        req.orgId,
        componentKey
      );

      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // CIRCULAR DEPENDENCY DETECTION
  // =============================================================================

  /**
   * Detect all circular dependencies in the org
   * GET /api/technical-debt/circular-dependencies
   */
  router.get('/technical-debt/circular-dependencies',
    createEndpointRateLimit('tech_debt_circular', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { maxDepth = 10 } = req.query;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.detectAllCircularDependencies(
        req.orgId,
        { maxDepth: parseInt(maxDepth) }
      );

      res.json({
        success: true,
        data: result,
        message: `Found ${result.length} circular dependencies`,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Check if a specific component has circular dependencies
   * GET /api/technical-debt/circular-dependencies/:componentKey
   */
  router.get('/technical-debt/circular-dependencies/:componentKey',
    createEndpointRateLimit('tech_debt_circular_check', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { componentKey } = req.params;

      if (!orchestrator.metadataGraph) {
        throw new ValidationError('MetadataGraphService is not available');
      }

      const result = await orchestrator.metadataGraph.detectCircularDependencies(
        req.orgId,
        componentKey
      );

      res.json({
        success: true,
        data: result,
        hasCircularDependency: result.isCircular,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // HIGH COUPLING ANALYSIS
  // =============================================================================

  /**
   * Find components with high coupling (many dependencies)
   * GET /api/technical-debt/high-coupling
   */
  router.get('/technical-debt/high-coupling',
    createEndpointRateLimit('tech_debt_coupling', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { threshold = 10, maxResults = 50 } = req.query;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.findHighCouplingComponents(
        req.orgId,
        {
          threshold: parseInt(threshold),
          maxResults: parseInt(maxResults)
        }
      );

      res.json({
        success: true,
        data: result,
        message: `Found ${result.length} components with coupling >= ${threshold}`,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // CONSOLIDATION OPPORTUNITIES
  // =============================================================================

  /**
   * Find consolidation opportunities (duplicate/similar logic)
   * GET /api/technical-debt/consolidation-opportunities
   */
  router.get('/technical-debt/consolidation-opportunities',
    createEndpointRateLimit('tech_debt_consolidation', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { type = 'all', minSimilarity = 0.8 } = req.query;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.findConsolidationOpportunities(
        req.orgId,
        {
          type,
          minSimilarity: parseFloat(minSimilarity)
        }
      );

      res.json({
        success: true,
        data: result,
        message: `Found ${result.length} consolidation opportunities`,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // UNUSED COMPONENTS DETECTION
  // =============================================================================

  /**
   * Find unused components (no incoming references)
   * GET /api/technical-debt/unused-components
   */
  router.get('/technical-debt/unused-components',
    createEndpointRateLimit('tech_debt_unused', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { componentType = 'all', excludeStandard = true } = req.query;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.findUnusedComponents(
        req.orgId,
        {
          componentType,
          excludeStandard: excludeStandard === 'true'
        }
      );

      res.json({
        success: true,
        data: result,
        message: `Found ${result.length} unused components`,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // COMPLEX FORMULA ANALYSIS
  // =============================================================================

  /**
   * Find complex formula fields
   * GET /api/technical-debt/complex-formulas
   */
  router.get('/technical-debt/complex-formulas',
    createEndpointRateLimit('tech_debt_formulas', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { minComplexity = 5, maxResults = 100 } = req.query;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.findComplexFormulas(
        req.orgId,
        {
          minComplexity: parseInt(minComplexity),
          maxResults: parseInt(maxResults)
        }
      );

      res.json({
        success: true,
        data: result,
        message: `Found ${result.length} complex formulas`,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Analyze formula field complexity
   * GET /api/technical-debt/formula/:fieldKey
   */
  router.get('/technical-debt/formula/:fieldKey',
    createEndpointRateLimit('tech_debt_formula_analyze', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { fieldKey } = req.params;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.analyzeFormulaComplexity(
        req.orgId,
        fieldKey
      );

      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // RISK SCORING & PRIORITIZATION
  // =============================================================================

  /**
   * Get prioritized debt items (sorted by risk score)
   * GET /api/technical-debt/prioritized
   */
  router.get('/technical-debt/prioritized',
    createEndpointRateLimit('tech_debt_prioritized', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { limit = 50, category = 'all' } = req.query;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.getPrioritizedDebt(
        req.orgId,
        {
          limit: parseInt(limit),
          category
        }
      );

      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Calculate risk score for component
   * GET /api/technical-debt/risk-score/:componentKey
   */
  router.get('/technical-debt/risk-score/:componentKey',
    createEndpointRateLimit('tech_debt_risk', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { componentKey } = req.params;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.calculateComponentRiskScore(
        req.orgId,
        componentKey
      );

      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // BRITTLE COMPONENTS ANALYSIS (NEW)
  // =============================================================================

  /**
   * Find brittle components (high coupling + complexity)
   * GET /api/technical-debt/brittle-components
   */
  router.get('/technical-debt/brittle-components',
    createEndpointRateLimit('tech_debt_brittle', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { maxResults = 50 } = req.query;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.findBrittleComponents(
        req.orgId,
        {
          maxResults: parseInt(maxResults)
        }
      );

      res.json({
        success: true,
        data: result,
        message: `Found ${result.length} brittle components (high coupling + complexity)`,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // ORPHANED FIELDS DETECTION (NEW)
  // =============================================================================

  /**
   * Find orphaned fields (zero automation references)
   * GET /api/technical-debt/orphaned-fields
   */
  router.get('/technical-debt/orphaned-fields',
    createEndpointRateLimit('tech_debt_orphaned', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { maxResults = 200 } = req.query;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.findOrphanedFields(
        req.orgId,
        {
          maxResults: parseInt(maxResults)
        }
      );

      res.json({
        success: true,
        data: result,
        message: `Found ${result.length} orphaned fields (⚠️ Manual validation required)`,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // FIELD SPRAWL ANALYSIS (NEW)
  // =============================================================================

  /**
   * Find objects with excessive custom fields
   * GET /api/technical-debt/field-sprawl
   */
  router.get('/technical-debt/field-sprawl',
    createEndpointRateLimit('tech_debt_sprawl', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { threshold = 100 } = req.query;

      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.findFieldSprawl(
        req.orgId,
        {
          threshold: parseInt(threshold)
        }
      );

      res.json({
        success: true,
        data: result,
        message: `Found ${result.length} objects with ${threshold}+ custom fields`,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // CODE QUALITY ANALYSIS (NEW - LLM-Enhanced)
  // =============================================================================

  /**
   * Analyze Apex code quality
   * GET /api/technical-debt/apex-code-quality
   */
  router.get('/technical-debt/apex-code-quality',
    createEndpointRateLimit('tech_debt_apex_quality', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.analyzeOrganizationDebt(
        req.orgId,
        {
          categories: ['apexCodeQuality'],
          includeCodeQuality: true
        }
      );

      res.json({
        success: true,
        data: result.debtCategories?.apexCodeQuality?.issues || [],
        message: `Found ${result.debtCategories?.apexCodeQuality?.issues?.length || 0} Apex code quality issues`,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Analyze Flow quality
   * GET /api/technical-debt/flow-quality
   */
  router.get('/technical-debt/flow-quality',
    createEndpointRateLimit('tech_debt_flow_quality', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.analyzeOrganizationDebt(
        req.orgId,
        {
          categories: ['flowQuality'],
          includeCodeQuality: true
        }
      );

      res.json({
        success: true,
        data: result.debtCategories?.flowQuality?.issues || [],
        message: `Found ${result.debtCategories?.flowQuality?.issues?.length || 0} Flow quality issues`,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Analyze Validation Rule quality
   * GET /api/technical-debt/validation-rule-quality
   */
  router.get('/technical-debt/validation-rule-quality',
    createEndpointRateLimit('tech_debt_validation_quality', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.technicalDebtAnalysisService) {
        throw new ValidationError('TechnicalDebtAnalysisService is not available');
      }

      const result = await orchestrator.technicalDebtAnalysisService.analyzeOrganizationDebt(
        req.orgId,
        {
          categories: ['validationRuleQuality'],
          includeCodeQuality: true
        }
      );

      res.json({
        success: true,
        data: result.debtCategories?.validationRuleQuality?.issues || [],
        message: `Found ${result.debtCategories?.validationRuleQuality?.issues?.length || 0} validation rule quality issues`,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // AI-POWERED RECOMMENDATIONS
  // =============================================================================

  /**
   * Get AI-powered recommendations for technical debt
   * GET /api/technical-debt/recommendations
   */
  router.get('/technical-debt/recommendations',
    createEndpointRateLimit('tech_debt_ai_recommendations', { max: 20, windowMs: 300000 }), // 20 per 5 min
    asyncHandler(async (req, res) => {
      const { limit = 5, category, component } = req.query;

      if (!orchestrator.technicalDebtRecommendationService) {
        throw new ValidationError('TechnicalDebtRecommendationService is not available');
      }

      // If specific component requested, analyze just that one
      if (component) {
        const debtItem = {
          component,
          category: category || 'complex-formula',
          componentType: 'field',
          severity: 'medium',
          priority: 'medium',
          metrics: {},
          description: '',
          impact: '',
          recommendation: ''
        };

        const result = await orchestrator.technicalDebtRecommendationService.analyzeDebtItem(
          debtItem,
          { orgId: req.orgId, userId: req.userId || 'system' }
        );

        res.json({
          success: true,
          data: [result],
          message: `AI recommendations generated for ${component}`,
          timestamp: new Date().toISOString()
        });
        return;
      }

      // Otherwise, get top priority debt items and generate recommendations
      const analysis = await orchestrator.technicalDebtAnalysisService.analyzeOrganizationDebt(
        req.orgId,
        { maxItems: parseInt(limit), includeRecommendations: false }
      );

      // Generate AI recommendations for top items
      const recommendations = [];
      const debtCats = analysis.debtCategories || {};
      const items = [
        ...(debtCats.brittleComponents?.issues || []).slice(0, 2),
        ...(debtCats.complexFormulas?.issues || []).slice(0, 2),
        ...(debtCats.highCoupling?.issues || []).slice(0, 1)
      ].slice(0, parseInt(limit));

      for (const item of items) {
        try {
          const debtItem = {
            component: item.component,
            category: item.category || 'complex-formula',
            componentType: item.componentType || 'field',
            severity: item.riskScore >= 8 ? 'critical' : item.riskScore >= 6 ? 'high' : 'medium',
            priority: item.riskScore >= 8 ? 'critical' : item.riskScore >= 6 ? 'high' : 'medium',
            metrics: {
              riskScore: item.riskScore,
              inboundCount: item.inboundCount,
              dependencyDepth: item.dependencyDepth,
              totalDependencies: item.totalDependencies
            },
            description: `Component: ${item.component}`,
            impact: item.impact || '',
            recommendation: item.recommendation || ''
          };

          const rec = await orchestrator.technicalDebtRecommendationService.analyzeDebtItem(
            debtItem,
            { orgId: req.orgId, userId: req.userId || 'system' }
          );

          recommendations.push(rec);
        } catch (error) {
          // Skip this item if analysis fails
          continue;
        }
      }

      res.json({
        success: true,
        data: recommendations,
        message: `Generated ${recommendations.length} AI-powered recommendations`,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get AI advice for a specific debt item
   * POST /api/technical-debt/ai-advice
   * Body: { component, category, details }
   *
   * Uses Claude's native structured output with JSON Schema contract.
   * Fetches FULL metadata from Haven and passes to LLM with schema enforcement.
   */
  router.post('/technical-debt/ai-advice',
    createEndpointRateLimit('tech_debt_ai_advice', { max: 30, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { component, category, details } = req.body;
      const orgId = req.orgId;

      if (!component) {
        throw new ValidationError('component is required');
      }

      if (!orchestrator.arango) {
        throw new ValidationError('Database not available');
      }

      const db = orchestrator.arango;

      // Import the schema for structured output
      const { ClaudeTechnicalDebtAdviceSchema } = await import('../../services/metadata-analytics/schemas/claude-outputs.schema.js');

      // Category-specific system prompts that understand the metadata structure
      const categoryPrompts = {
        'automationComplexity': `You are a Salesforce Flow optimization expert. Analyze this FLOW metadata.

IMPORTANT: This is a FLOW, not a formula. Analyze the actual flow structure:
- processType: The flow type (AutoLaunchedFlow, Flow, Workflow, etc.)
- decisions: Decision elements and branching logic
- recordLookups: SOQL queries (watch for queries in loops)
- recordUpdates/Creates/Deletes: DML operations (watch for DML in loops)
- loops: Loop elements that may contain DML/SOQL
- actionCalls: Invocable actions
- assignments: Variable assignments

Common anti-patterns: DML in Loop, SOQL in Loop, God Flow, Deep Decision Tree, Missing Fault Paths`,

        'schemaCoupling': `You are a Salesforce schema architect. Analyze this FIELD metadata with its dependencies.

The inboundDependencies array shows what references this field - formulas, workflows, validation rules, etc.
High coupling means changes to this field have high blast radius.

Common anti-patterns: Formula Cascade, Workflow Hub, Validation Anchor, Integration Touchpoint`,

        'declarativeComplexity': `You are a Salesforce formula optimization expert. Analyze this FORMULA FIELD.

Look at the formulaExpression to understand the actual logic.
Analyze for: nested IFs, CASE statements, cross-object references, character count.

Common anti-patterns: Deep IF Nesting, Character Limit Risk, Cross-Object Chaining, CASE Statement Sprawl`,

        'validationComplexity': `You are a Salesforce validation rule expert. Analyze this VALIDATION RULE.

Look at the errorConditionFormula to understand the actual logic.
Analyze for: AND/OR operators, nesting depth, field references.

Common anti-patterns: Approaching Character Limit, Complex Nested Logic, Excessive Operators, Deep Nesting`
      };

      const systemPrompt = categoryPrompts[category] || categoryPrompts['automationComplexity'];

      // Fetch FULL metadata from Haven based on category
      let metadata = null;

      try {
        if (category === 'automationComplexity') {
          const flowCollection = `org_${orgId}_flows`;
          const cursor = await db.query(`
            FOR f IN @@collection
              FILTER f.fullName == @component OR f.name == @component OR f.apiName == @component
              LIMIT 1
              RETURN f
          `, { '@collection': flowCollection, component });
          const results = await cursor.all();
          metadata = results[0];

        } else if (category === 'schemaCoupling') {
          const fieldCollection = `org_${orgId}_fields`;
          const edgeCollection = `org_${orgId}_edges`;
          const cursor = await db.query(`
            FOR f IN @@fields
              FILTER f.fullName == @component
              LET inbound = (
                FOR e IN @@edges
                  FILTER e._to == f._id
                  RETURN { from: e._from, type: e.referenceType }
              )
              RETURN MERGE(f, { inboundDependencies: inbound })
          `, { '@fields': fieldCollection, '@edges': edgeCollection, component });
          const results = await cursor.all();
          metadata = results[0];

        } else if (category === 'declarativeComplexity') {
          const fieldCollection = `org_${orgId}_fields`;
          const cursor = await db.query(`
            FOR f IN @@collection
              FILTER f.fullName == @component
              RETURN f
          `, { '@collection': fieldCollection, component });
          const results = await cursor.all();
          metadata = results[0];

        } else if (category === 'validationComplexity') {
          const vrCollection = `org_${orgId}_validationRules`;
          const cursor = await db.query(`
            FOR v IN @@collection
              FILTER v.fullName == @component OR v.name == @component
              LIMIT 1
              RETURN v
          `, { '@collection': vrCollection, component });
          const results = await cursor.all();
          metadata = results[0];
        }
      } catch (dbError) {
        logger.warn(`Failed to fetch metadata for ${component}:`, dbError.message);
      }

      // Build user prompt with full metadata
      const userPrompt = `Analyze this component and provide specific remediation advice.

Component: ${component}
Category: ${category}
Summary: ${JSON.stringify(details || {}, null, 2)}

FULL METADATA FROM DATABASE:
${JSON.stringify(metadata || { error: 'Not found' }, null, 2)}

Provide specific advice for THIS component based on the actual metadata above.`;

      try {
        // Use orchestrator.processRequest with outputSchema for Claude structured outputs
        const llmResult = await orchestrator.processRequest({
          action: 'llm/invoke',
          orgId,
          userId: req.userId || 'system',
          body: {
            systemPrompt,
            userPrompt,
            temperature: 0.2,
            maxTokens: 2000,
            outputSchema: ClaudeTechnicalDebtAdviceSchema,
            useOptimization: false
          }
        });

        // Extract result from response
        let result = llmResult?.result?.response || llmResult?.response || llmResult?.result || llmResult;

        // Parse if string
        if (typeof result === 'string') {
          try {
            if (result.includes('```json')) {
              result = result.replace(/```json\n?/g, '').replace(/```\n?/g, '');
            } else if (result.includes('```')) {
              result = result.replace(/```\n?/g, '');
            }
            result = JSON.parse(result.trim());
          } catch (parseError) {
            logger.warn('Failed to parse LLM response:', parseError.message);
            result = { rootCause: result, steps: [], risk: 'medium', effort: 'days', quickWin: 'Review component' };
          }
        }

        // Format the response for the UI
        let formattedAdvice = '';

        if (result.rootCause) {
          formattedAdvice += `**Root Cause:** ${result.rootCause}\n\n`;
        }

        if (result.antiPattern) {
          formattedAdvice += `**Anti-Pattern:** ${result.antiPattern}\n\n`;
        }

        if (result.risk || result.effort) {
          formattedAdvice += `**Risk:** ${result.risk || 'medium'} | **Effort:** ${result.effort || 'unknown'}\n\n`;
        }

        if (result.steps && result.steps.length > 0) {
          formattedAdvice += `**Steps:**\n`;
          for (const step of result.steps) {
            formattedAdvice += `${step.order}. **${step.title}**: ${step.action}\n`;
          }
          formattedAdvice += '\n';
        }

        if (result.codeExample) {
          formattedAdvice += `**Code Example:**\n\`\`\`\n${result.codeExample}\n\`\`\`\n\n`;
        }

        if (result.quickWin) {
          formattedAdvice += `**Quick Win:** ${result.quickWin}\n`;
        }

        res.json({
          success: true,
          advice: formattedAdvice || JSON.stringify(result, null, 2),
          structured: result,
          component,
          category,
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        logger.error('AI advice generation failed:', error);
        throw new ValidationError(`AI advice generation failed: ${error.message}`);
      }
    })
  );

  /**
   * Get AI-powered recommendations for a specific technical debt item (POST version)
   * POST /api/technical-debt/recommend
   * Body: debtItem object with { component, category, componentType, severity, priority, metrics, description, impact, recommendation }
   */
  router.post('/technical-debt/recommend',
    createEndpointRateLimit('tech_debt_ai_recommend_post', { max: 20, windowMs: 300000 }), // 20 per 5 min
    asyncHandler(async (req, res) => {
      const debtItem = req.body;

      if (!debtItem || !debtItem.component) {
        throw new ValidationError('Debt item with component is required');
      }

      if (!orchestrator.technicalDebtRecommendationService) {
        throw new ValidationError('TechnicalDebtRecommendationService is not available');
      }

      // Analyze the debt item
      const result = await orchestrator.technicalDebtRecommendationService.analyzeDebtItem(
        debtItem,
        { orgId: req.orgId, userId: req.userId || 'system' }
      );

      res.json({
        success: true,
        data: result,
        message: `AI recommendations generated for ${debtItem.component}`,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // HAVEN LAYER HEALTH CHECK
  // =============================================================================

  /**
   * Check Haven Layer availability and health
   * GET /api/technical-debt/haven-status
   */
  router.get('/technical-debt/haven-status',
    createEndpointRateLimit('haven_status', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const isAvailable = !!orchestrator.technicalDebtAnalysisService &&
                         !!orchestrator.metadataGraph;

      let graphStats = null;
      if (isAvailable && orchestrator.metadataGraph) {
        try {
          graphStats = await orchestrator.metadataGraph.getOrgMetadataSummary(req.orgId);
        } catch (error) {
          logger.warn('Failed to get graph stats:', { error: error.message });
        }
      }

      res.json({
        success: true,
        data: {
          havenLayerAvailable: isAvailable,
          technicalDebtServiceReady: !!orchestrator.technicalDebtAnalysisService,
          metadataGraphServiceReady: !!orchestrator.metadataGraph,
          graphStats: graphStats
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  return router;
}
