// src/api/routes/metadata.js - Salesforce Metadata Operations Routes
import { Router } from 'express';
import { Logger } from '../../utils/logger.js';
import { ValidationError, AppError } from '../../utils/errors.js';
import { createEndpointRateLimit, orgPermissions, asyncHandler } from '../middleware/index.js';

export default function metadataRoutes(orchestrator, eventSystem) {
  const router = Router();
  const logger = new Logger('MetadataRoutes');

  // =============================================================================
  // LABEL MISMATCH ANALYSIS ROUTES
  // =============================================================================
  
  /**
   * Find mismatched custom labels vs API names
   * GET /api/metadata/label-mismatches
   */
  router.get('/metadata/label-mismatches',
    createEndpointRateLimit('label_mismatches', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectApiName } = req.query;
      
      if (!objectApiName) {
        throw new ValidationError('objectApiName parameter is required');
      }
      
      const result = await orchestrator.findLabelApiMismatchesService.getMismatchedCustomLabels(
        objectApiName,
        req.orgId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Analyze impact of label mismatches
   * POST /api/metadata/label-mismatches/analyze-impact
   */
  router.post('/metadata/label-mismatches/analyze-impact',
    createEndpointRateLimit('label_mismatch_impact', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectApiName } = req.body;
      
      if (!objectApiName) {
        throw new ValidationError('objectApiName is required');
      }
      
      const result = await orchestrator.findLabelApiMismatchesService.analyzeImpact(
        objectApiName,
        req.orgId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Classify severity of label mismatches
   * POST /api/metadata/label-mismatches/classify
   */
  router.post('/metadata/label-mismatches/classify',
    createEndpointRateLimit('label_mismatch_classify', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { mismatches } = req.body;

      if (!Array.isArray(mismatches)) {
        throw new ValidationError('mismatches array is required');
      }

      const result = await orchestrator.findLabelApiMismatchesService.classifySeverity(
        mismatches,
        req.orgId
      );

      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Analyze ALL fields for label mismatches using 3-tier classification (BREAK/DRIFT/COSMETIC)
   * POST /api/metadata/label-mismatches/analyze-org
   *
   * This endpoint queries org-specific fields collection and applies deterministic
   * 3-tier semantic classification:
   * - BREAK: High risk - API and label semantics conflict (Jaccard < 0.25)
   * - DRIFT: Medium risk - Meaning has shifted (0.25 <= Jaccard < 0.60)
   * - COSMETIC: Low risk - Different words, same meaning (Jaccard >= 0.60 or overlap >= 0.70)
   */
  router.post('/metadata/label-mismatches/analyze-org',
    createEndpointRateLimit('label_mismatch_analyze_org', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const orgId = req.body.orgId || req.orgId || req.headers['x-org-id'];

      if (!orgId) {
        throw new ValidationError('orgId is required (in body, header, or context)');
      }

      logger.info(`Analyzing org-wide field mismatches for orgId: ${orgId}`);

      const result = await orchestrator.findLabelApiMismatchesService.analyzeOrgFieldMismatches(orgId);

      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Correlate label mismatch usage in dependent metadata
   * POST /api/metadata/label-mismatches/correlate
   */
  router.post('/metadata/label-mismatches/correlate',
    createEndpointRateLimit('label_mismatch_correlate', { max: 15, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectApiName } = req.body;
      
      if (!objectApiName) {
        throw new ValidationError('objectApiName is required');
      }
      
      const result = await orchestrator.findLabelApiMismatchesService.correlateUsage(
        objectApiName,
        req.orgId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get recommendations for label standardization
   * POST /api/metadata/label-mismatches/recommend
   */
  router.post('/metadata/label-mismatches/recommend',
    createEndpointRateLimit('label_mismatch_recommend', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { mismatches } = req.body;
      
      if (!Array.isArray(mismatches)) {
        throw new ValidationError('mismatches array is required');
      }
      
      const result = await orchestrator.findLabelApiMismatchesService.getRecommendations(
        mismatches,
        req.orgId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Comprehensive label mismatch analysis across all or specified objects
   * POST /api/label-mismatches/analyze
   */
  router.post('/label-mismatches/analyze',
    createEndpointRateLimit('label_analyze_all', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const orgContext = req.orgContext;
      const { includeAllObjects, objectNames } = req.body;
      
      if (!orchestrator.findLabelApiMismatchesService) {
        throw new AppError('Label mismatch service not available', 503);
      }

      // Get list of objects to analyze - simplified to standard objects
      let objects = [];
      if (objectNames && Array.isArray(objectNames)) {
        objects = objectNames;
      } else {
        // Default to common standard objects with custom fields
        objects = ['Account', 'Contact', 'Lead', 'Opportunity', 'Case'];
      }

      // Analyze each object
      const allMismatches = [];
      const summary = {
        totalObjectsAnalyzed: 0,
        totalCustomFields: 0,
        totalMismatches: 0,
        objectBreakdown: {}
      };

      for (const objectName of objects) {
        try {
          const result = await orchestrator.findLabelApiMismatchesService.getMismatchedCustomLabels(objectName, orgContext.orgId);
          if (result.mismatches && result.mismatches.length > 0) {
            result.mismatches.forEach(mismatch => {
              allMismatches.push({
                objectName,
                fieldName: mismatch.apiName,
                actualLabel: mismatch.label,
                actualApiName: mismatch.apiName,
                expectedApiName: mismatch.label.replace(/[\s_]/g, '_') + '__c',
                severity: 'medium'
              });
            });
            summary.objectBreakdown[objectName] = {
              totalFields: result.totalFields,
              mismatches: result.mismatches.length
            };
          }
          summary.totalObjectsAnalyzed++;
          summary.totalCustomFields += result.totalFields || 0;
          summary.totalMismatches += result.mismatches?.length || 0;
        } catch (error) {
          logger.warn(`Failed to analyze ${objectName}:`, error);
        }
      }

      res.json({
        success: true,
        data: {
          mismatches: allMismatches,
          summary,
          analyzedObjects: objects
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // METADATA INSPECTION ROUTES
  // =============================================================================
  
  /**
   * Describe Salesforce object metadata
   * GET /api/metadata/describe
   */
  router.get('/metadata/describe',
    createEndpointRateLimit('metadata_describe', { max: 60, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectName, includeFields = true, includeRelationships = true, includePermissions = false } = req.query;
      
      if (!objectName) {
        throw new ValidationError('objectName parameter is required');
      }
      
      const result = await orchestrator.metadataInspectionService.describeObject(
        req.orgId,
        req.user?.userId,
        objectName,
        {
          includeFields: includeFields === 'true',
          includeRelationships: includeRelationships === 'true',
          includePermissions: includePermissions === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Get all Salesforce objects
   * GET /api/metadata/objects
   */
  router.get('/metadata/objects',
    createEndpointRateLimit('metadata_objects', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const {
        includeCustom = true,
        includeStandard = true,
        includeManaged = false,
        objectType = 'all',
        namePattern = null,
        includeCounts = false
      } = req.query;
      
      const result = await orchestrator.metadataInspectionService.getAllObjects(
        req.orgId,
        req.user?.userId,
        {
          includeCustom: includeCustom === 'true',
          includeStandard: includeStandard === 'true',
          includeManaged: includeManaged === 'true',
          objectType,
          namePattern,
          includeCounts: includeCounts === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Analyze field dependencies
   * POST /api/metadata/dependencies
   */
  router.post('/metadata/dependencies',
    createEndpointRateLimit('metadata_dependencies', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectName, fieldName, options = {} } = req.body;
      
      if (!objectName || !fieldName) {
        throw new ValidationError('objectName and fieldName are required');
      }
      
      const result = await orchestrator.metadataInspectionService.analyzeFieldDependencies(
        req.orgId,
        req.user?.userId,
        objectName,
        fieldName,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Compare metadata between objects
   * POST /api/metadata/compare
   */
  router.post('/metadata/compare',
    createEndpointRateLimit('metadata_compare', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { sourceObject, targetObject, options = {} } = req.body;
      
      if (!sourceObject || !targetObject) {
        throw new ValidationError('sourceObject and targetObject are required');
      }
      
      const result = await orchestrator.metadataInspectionService.compareObjects(
        req.orgId,
        req.user?.userId,
        sourceObject,
        targetObject,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Get metadata inspection analytics
   * GET /api/metadata/analytics
   */
  router.get('/metadata/analytics',
    asyncHandler(async (req, res) => {
      const { timeRange = '30d' } = req.query;
      
      const result = await orchestrator.metadataInspectionService.getInspectionAnalytics(
        req.orgId,
        timeRange
      );
      
      res.json({
        success: true,
        analytics: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // MISSING METADATA OPERATIONS
  // =============================================================================

  /**
   * Load all metadata
   * POST /api/metadata/load-all
   */
  router.post('/metadata/load-all',
    orgPermissions(['metadata:admin']),
    createEndpointRateLimit('metadata_load_all', { max: 5, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { metadataTypes = ['all'], refreshCache = false } = req.body;
      
      const result = await orchestrator.metadataService.loadAllMetadata(
        req.orgId,
        metadataTypes,
        refreshCache
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get metadata permissions
   * GET /api/metadata/permissions
   */
  router.get('/metadata/permissions',
    createEndpointRateLimit('metadata_permissions', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.metadataService.getMetadataPermissions(req.orgId);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get Flow metadata
   * GET /api/metadata/flows
   */
  router.get('/metadata/flows',
    createEndpointRateLimit('metadata_flows', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { includeInactive = false } = req.query;
      
      const result = await orchestrator.metadataService.getFlowMetadata(req.orgId, includeInactive);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get Apex metadata
   * GET /api/metadata/apex
   */
  router.get('/metadata/apex',
    createEndpointRateLimit('metadata_apex', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { classType, includeTests = false } = req.query;
      
      const result = await orchestrator.metadataService.getApexMetadata(req.orgId, { classType, includeTests });
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Metadata summary
   * GET /api/metadata/summary
   */
  router.get('/metadata/summary',
    createEndpointRateLimit('metadata_summary', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.metadataService.getMetadataSummary(req.orgId);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Metadata health check
   * GET /api/metadata/health
   */
  router.get('/metadata/health',
    createEndpointRateLimit('metadata_health', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.metadataService.getMetadataHealth(req.orgId);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // METADATA INGESTION ENDPOINTS
  // =============================================================================

  /**
   * Get metadata ingestion status
   * GET /api/metadata-ingestion/status
   */
  router.get('/metadata-ingestion/status',
    createEndpointRateLimit('metadata_ingestion_status', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.metadataIngestionService.getIngestionStatus(req.orgId);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get ingested customers
   * GET /api/metadata-ingestion/customers
   */
  router.get('/metadata-ingestion/customers',
    orgPermissions(['metadata:read']),
    createEndpointRateLimit('metadata_ingestion_customers', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.metadataIngestionService.getIngestedCustomers(req.orgId);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  return router;
}