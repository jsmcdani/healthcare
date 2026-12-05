/**
 * Impact Analysis API Routes
 *
 * Provides field impact analysis endpoints
 * Zero database pollution - all data computed from existing collections
 */

import express from 'express';
import { Logger } from '../../utils/logger.js';
import { asyncHandler } from '../middleware/error-handler.js';

const logger = new Logger('ImpactAnalysisAPI');
const router = express.Router();

/**
 * GET /api/impact/field/:fullName
 *
 * Get impact analysis for a specific field
 * Query params:
 *   - orgId: Organization ID (required)
 *   - forceRefresh: Skip cache and recompute (optional)
 */
router.get('/field/:fullName', asyncHandler(async (req, res) => {
  const { fullName } = req.params;
  const orgId = req.query.orgId || req.headers['x-org-id'];
  const forceRefresh = req.query.forceRefresh === 'true';

  if (!orgId) {
    return res.status(400).json({
      success: false,
      error: 'orgId is required (query param or x-org-id header)'
    });
  }

  if (!fullName) {
    return res.status(400).json({
      success: false,
      error: 'fullName is required (format: Object.Field)'
    });
  }

  const impactService = req.app.locals.orchestrator.fieldImpactAnalysisService;

  if (!impactService) {
    return res.status(503).json({
      success: false,
      error: 'Field Impact Analysis service not initialized'
    });
  }

  const report = await impactService.analyzeFieldImpact(orgId, fullName, { forceRefresh });

  res.json(report);
}));

/**
 * POST /api/impact/fields/bulk
 *
 * Analyze multiple fields in bulk
 * Request body:
 * {
 *   "orgId": "<your-org-id>",
 *   "fields": ["Account.Field1__c", "Contact.Field2__c"],
 *   "forceRefresh": false
 * }
 */
router.post('/fields/bulk', asyncHandler(async (req, res) => {
  const { orgId, fields, forceRefresh = false } = req.body;

  if (!orgId) {
    return res.status(400).json({
      success: false,
      error: 'orgId is required'
    });
  }

  if (!fields || !Array.isArray(fields) || fields.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'fields array is required and must not be empty'
    });
  }

  if (fields.length > 50) {
    return res.status(400).json({
      success: false,
      error: 'Maximum 50 fields per bulk request'
    });
  }

  const impactService = req.app.locals.orchestrator.fieldImpactAnalysisService;

  if (!impactService) {
    return res.status(503).json({
      success: false,
      error: 'Field Impact Analysis service not initialized'
    });
  }

  const reports = await impactService.analyzeMultipleFields(orgId, fields, { forceRefresh });

  res.json({
    success: true,
    count: reports.length,
    reports: reports
  });
}));

/**
 * GET /api/impact/summary
 *
 * Get summary statistics for org
 * Query params:
 *   - orgId: Organization ID (required)
 */
router.get('/summary', asyncHandler(async (req, res) => {
  const orgId = req.query.orgId || req.headers['x-org-id'];

  if (!orgId) {
    return res.status(400).json({
      success: false,
      error: 'orgId is required'
    });
  }

  const impactService = req.app.locals.orchestrator.fieldImpactAnalysisService;

  if (!impactService) {
    return res.status(503).json({
      success: false,
      error: 'Field Impact Analysis service not initialized'
    });
  }

  const stats = await impactService.getSummaryStats(orgId);

  res.json({
    success: true,
    orgId: orgId,
    statistics: stats
  });
}));

/**
 * GET /api/impact/health
 *
 * Health check for impact analysis service
 */
router.get('/health', asyncHandler(async (req, res) => {
  const impactService = req.app.locals.orchestrator.fieldImpactAnalysisService;

  if (!impactService) {
    return res.status(503).json({
      status: 'unavailable',
      error: 'Service not initialized'
    });
  }

  res.json({
    status: 'healthy',
    service: 'FieldImpactAnalysisService',
    version: '1.0.0',
    capabilities: [
      'field-impact-analysis',
      'package-context-detection',
      'change-history-tracking',
      'bulk-analysis'
    ]
  });
}));

export default router;
