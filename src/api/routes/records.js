// src/api/routes/records.js - Salesforce Record Operations Routes
import { Router } from 'express';
import { Logger } from '../../utils/logger.js';
import { ValidationError } from '../../utils/errors.js';
import { createEndpointRateLimit, orgLimits, asyncHandler } from '../middleware/index.js';

export default function recordRoutes(orchestrator, eventSystem) {
  const router = Router();
  const logger = new Logger('RecordRoutes');

  // =============================================================================
  // RECORD OPERATIONS ROUTES
  // =============================================================================
  
  /**
   * Query records with flexible SOQL building
   * GET /api/records/query
   */
  router.get('/records/query',
    createEndpointRateLimit('records_query', { max: 100, windowMs: 60000 }),
    orgLimits('maxApiCallsPerHour'),
    asyncHandler(async (req, res) => {
      const {
        objectType,
        fields = 'Id,Name',
        where = null,
        orderBy = null,
        limit = 20,
        offset = 0,
        includeDeleted = false,
        explainPlan = false
      } = req.query;
      
      if (!objectType) {
        throw new ValidationError('objectType parameter is required');
      }
      
      const result = await orchestrator.recordOperationsService.queryRecords(
        req.orgId,
        req.user?.userId,
        {
          objectType,
          fields,
          where,
          orderBy,
          limit: parseInt(limit),
          offset: parseInt(offset),
          includeDeleted: includeDeleted === 'true',
          explainPlan: explainPlan === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Create a new record
   * POST /api/records
   */
  router.post('/records',
    createEndpointRateLimit('records_create', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectType, fieldValues, options = {} } = req.body;
      
      if (!objectType || !fieldValues) {
        throw new ValidationError('objectType and fieldValues are required');
      }
      
      const result = await orchestrator.recordOperationsService.createRecord(
        req.orgId,
        req.user?.userId,
        objectType,
        fieldValues,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Update an existing record
   * PATCH /api/records/:objectType/:recordId
   */
  router.patch('/records/:objectType/:recordId',
    createEndpointRateLimit('records_update', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectType, recordId } = req.params;
      const { fieldValues, options = {} } = req.body;
      
      if (!fieldValues) {
        throw new ValidationError('fieldValues are required');
      }
      
      const result = await orchestrator.recordOperationsService.updateRecord(
        req.orgId,
        req.user?.userId,
        objectType,
        recordId,
        fieldValues,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Delete a record
   * DELETE /api/records/:objectType/:recordId
   */
  router.delete('/records/:objectType/:recordId',
    createEndpointRateLimit('records_delete', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectType, recordId } = req.params;
      const { hardDelete = false, checkDependencies = true } = req.query;
      
      const result = await orchestrator.recordOperationsService.deleteRecord(
        req.orgId,
        req.user?.userId,
        objectType,
        recordId,
        {
          hardDelete: hardDelete === 'true',
          checkDependencies: checkDependencies === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Bulk operations for multiple records
   * POST /api/records/bulk
   */
  router.post('/records/bulk',
    createEndpointRateLimit('records_bulk', { max: 10, windowMs: 60000 }),
    orgLimits('complexOperations'),
    asyncHandler(async (req, res) => {
      const { operation, objectType, records, options = {} } = req.body;
      
      if (!operation || !objectType || !Array.isArray(records)) {
        throw new ValidationError('operation, objectType, and records array are required');
      }
      
      const result = await orchestrator.recordOperationsService.bulkOperation(
        req.orgId,
        req.user?.userId,
        operation,
        objectType,
        records,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Get record operation analytics
   * GET /api/records/analytics
   */
  router.get('/records/analytics',
    asyncHandler(async (req, res) => {
      const { timeRange = '30d' } = req.query;
      
      const result = await orchestrator.recordOperationsService.getOperationAnalytics(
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

  return router;
}