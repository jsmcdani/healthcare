/**
 * Package Discovery API Routes
 *
 * Endpoints for discovering and managing installed packages
 */

import express from 'express';
import { Logger } from '../../utils/logger.js';
import { asyncHandler } from '../middleware/error-handler.js';

const logger = new Logger('PackageDiscoveryAPI');
const router = express.Router();

/**
 * POST /api/packages/discover/:orgId
 *
 * Discover all installed packages for an org
 */
router.post('/discover/:orgId', asyncHandler(async (req, res) => {
  const { orgId } = req.params;

  const packageService = req.app.locals.orchestrator.packageDiscoveryService;

  if (!packageService) {
    return res.status(503).json({
      success: false,
      error: 'Package Discovery service not initialized'
    });
  }

  const result = await packageService.discoverInstalledPackages(orgId);

  res.json(result);
}));

/**
 * GET /api/packages/:orgId
 *
 * Get all installed packages for an org
 */
router.get('/:orgId', asyncHandler(async (req, res) => {
  const { orgId } = req.params;

  const packageService = req.app.locals.orchestrator.packageDiscoveryService;

  if (!packageService) {
    return res.status(503).json({
      success: false,
      error: 'Package Discovery service not initialized'
    });
  }

  const result = await packageService.getInstalledPackages(orgId);

  res.json(result);
}));

/**
 * GET /api/packages/:orgId/:namespace/fields
 *
 * Get all fields for a specific package
 */
router.get('/:orgId/:namespace/fields', asyncHandler(async (req, res) => {
  const { orgId, namespace } = req.params;

  const packageService = req.app.locals.orchestrator.packageDiscoveryService;

  if (!packageService) {
    return res.status(503).json({
      success: false,
      error: 'Package Discovery service not initialized'
    });
  }

  const result = await packageService.getPackageFields(orgId, namespace);

  res.json(result);
}));

/**
 * GET /api/packages/:orgId/:namespace/objects
 *
 * Get all objects for a specific package
 */
router.get('/:orgId/:namespace/objects', asyncHandler(async (req, res) => {
  const { orgId, namespace } = req.params;

  const packageService = req.app.locals.orchestrator.packageDiscoveryService;

  if (!packageService) {
    return res.status(503).json({
      success: false,
      error: 'Package Discovery service not initialized'
    });
  }

  const result = await packageService.getPackageObjects(orgId, namespace);

  res.json(result);
}));

/**
 * GET /api/packages/:orgId/summary
 *
 * Get package summary statistics
 */
router.get('/:orgId/summary', asyncHandler(async (req, res) => {
  const { orgId } = req.params;

  const packageService = req.app.locals.orchestrator.packageDiscoveryService;

  if (!packageService) {
    return res.status(503).json({
      success: false,
      error: 'Package Discovery service not initialized'
    });
  }

  const result = await packageService.getPackageSummary(orgId);

  res.json(result);
}));

/**
 * POST /api/packages/:orgId/check-field
 *
 * Check if a field is from a managed package
 * Request body: { fieldName: "Account.ALN__Field__c" }
 */
router.post('/:orgId/check-field', asyncHandler(async (req, res) => {
  const { orgId } = req.params;
  const { fieldName } = req.body;

  if (!fieldName) {
    return res.status(400).json({
      success: false,
      error: 'fieldName is required'
    });
  }

  const packageService = req.app.locals.orchestrator.packageDiscoveryService;

  if (!packageService) {
    return res.status(503).json({
      success: false,
      error: 'Package Discovery service not initialized'
    });
  }

  const result = await packageService.isPackageField(orgId, fieldName);

  res.json({
    success: true,
    fieldName,
    ...result
  });
}));

/**
 * DELETE /api/packages/:orgId
 *
 * Clear all package data for an org (useful for refresh)
 */
router.delete('/:orgId', asyncHandler(async (req, res) => {
  const { orgId } = req.params;

  const packageService = req.app.locals.orchestrator.packageDiscoveryService;

  if (!packageService) {
    return res.status(503).json({
      success: false,
      error: 'Package Discovery service not initialized'
    });
  }

  const result = await packageService.clearPackageData(orgId);

  res.json(result);
}));

export default router;
