// src/api/routes/flow-documentation.js - Flow Documentation API Routes
import { Router } from 'express';
import { Logger } from '../../utils/logger.js';
import { asyncHandler } from '../middleware/error-handler.js';
import { AppError } from '../../utils/errors.js';

const logger = new Logger('FlowDocumentationRoutes');

export default function flowDocumentationRoutes(orchestrator, eventSystem) {
  const router = Router();

  /**
   * POST /api/flows/document
   * Generate documentation for a Flow from XML
   *
   * Body:
   * {
   *   "flowXML": "<Flow>...</Flow>",
   *   "flowName": "Lead_Status_Update",
   *   "objectName": "Lead",
   *   "orgId": "<your-org-id>"
   * }
   */
  router.post('/document', asyncHandler(async (req, res) => {
    const { flowXML, flowName, objectName, orgId } = req.body;

    if (!flowXML) {
      throw new AppError('flowXML is required', 400);
    }

    if (!flowName) {
      throw new AppError('flowName is required', 400);
    }

    logger.info(`Generating documentation for Flow: ${flowName}`);

    const flowDocService = await orchestrator.getService('FlowDocumentationService');

    logger.debug('FlowDocumentationService retrieved', {
      hasService: !!flowDocService,
      serviceType: typeof flowDocService,
      methods: flowDocService ? Object.getOwnPropertyNames(Object.getPrototypeOf(flowDocService)) : []
    });

    if (!flowDocService) {
      throw new AppError('FlowDocumentationService not available', 503);
    }

    const result = await flowDocService.generateFlowDocumentation({
      flowXML,
      flowName,
      objectName: objectName || 'Unknown',
      orgId: orgId || req.orgId
    });

    res.json({
      success: true,
      data: result
    });
  }));

  /**
   * POST /api/flows/analyze-technical-debt
   * Analyze multiple Flows for technical debt
   *
   * Body:
   * {
   *   "flows": [
   *     {"name": "Flow1", "xml": "<Flow>...</Flow>", "object": "Lead"},
   *     {"name": "Flow2", "xml": "<Flow>...</Flow>", "object": "Opportunity"}
   *   ],
   *   "orgId": "<your-org-id>"
   * }
   */
  router.post('/analyze-technical-debt', asyncHandler(async (req, res) => {
    const { flows, orgId } = req.body;

    if (!flows || !Array.isArray(flows) || flows.length === 0) {
      throw new AppError('flows array is required', 400);
    }

    logger.info(`Analyzing ${flows.length} Flows for technical debt`);

    const flowDocService = orchestrator.getService('FlowDocumentationService');

    if (!flowDocService) {
      throw new AppError('FlowDocumentationService not available', 503);
    }

    const result = await flowDocService.analyzeFlowsForTechnicalDebt(
      flows,
      orgId || req.orgId
    );

    res.json({
      success: true,
      data: result
    });
  }));

  /**
   * GET /api/flows/:flowName/documentation
   * Retrieve existing documentation for a Flow (if cached)
   *
   * URL Params:
   * - flowName: API name of the Flow
   *
   * Query Params:
   * - orgId: Organization ID
   */
  router.get('/:flowName/documentation', asyncHandler(async (req, res) => {
    const { flowName } = req.params;
    const { orgId } = req.query;

    logger.info(`Retrieving documentation for Flow: ${flowName}`);

    // Try to get from cache first
    const cacheKey = `flow:documentation:${orgId}:${flowName}`;
    const cached = await orchestrator.cache?.get(cacheKey);

    if (cached) {
      return res.json({
        success: true,
        data: JSON.parse(cached),
        source: 'cache'
      });
    }

    // If not cached, need to generate (requires XML)
    res.status(404).json({
      success: false,
      error: 'Documentation not found in cache. Use POST /api/flows/document to generate.'
    });
  }));

  // ============================================
  // RecordTypeId Optimization Routes
  // ============================================

  /**
   * POST /api/flows/analyze-recordtype
   * Analyze a specific flow for hardcoded RecordTypeIds
   */
  router.post('/analyze-recordtype', asyncHandler(async (req, res) => {
    const { orgId, flowApiName } = req.body;

    if (!flowApiName) {
      throw new AppError('flowApiName is required', 400);
    }

    logger.info(`Analyzing RecordTypeIds in flow: ${flowApiName}`);

    const recordTypeOptimizer = await orchestrator.getService('RecordTypeIdOptimizer');
    if (!recordTypeOptimizer) {
      throw new AppError('RecordTypeIdOptimizer not available', 503);
    }

    // Get flow from database
    const effectiveOrgId = orgId || req.orgId;
    const collectionName = `org_${effectiveOrgId}_flows`;

    const query = `
      FOR f IN @@collection
      FILTER f.fullName == @apiName OR f.apiName == @apiName
      RETURN f
    `;

    const cursor = await orchestrator.arango.db.query(query, {
      '@collection': collectionName,
      apiName: flowApiName
    });
    const flows = await cursor.all();

    if (!flows.length) {
      throw new AppError(`Flow not found: ${flowApiName}`, 404);
    }

    const flow = flows[0];
    const analysis = recordTypeOptimizer.analyzeFlowJson(effectiveOrgId, flow);

    res.json({
      success: true,
      flowApiName,
      ...analysis
    });
  }));

  /**
   * POST /api/flows/analyze-all-recordtypes
   * Analyze all flows in an org for hardcoded RecordTypeIds
   */
  router.post('/analyze-all-recordtypes', asyncHandler(async (req, res) => {
    const { orgId } = req.body;

    logger.info('Analyzing all flows for RecordTypeIds');

    const recordTypeOptimizer = await orchestrator.getService('RecordTypeIdOptimizer');
    if (!recordTypeOptimizer) {
      throw new AppError('RecordTypeIdOptimizer not available', 503);
    }

    const effectiveOrgId = orgId || req.orgId;
    const results = await recordTypeOptimizer.analyzeAllFlows(effectiveOrgId);

    res.json({
      success: true,
      ...results
    });
  }));

  /**
   * POST /api/flows/optimize-recordtype
   * Optimize a specific flow by replacing hardcoded RecordTypeIds
   */
  router.post('/optimize-recordtype', asyncHandler(async (req, res) => {
    const { orgId, flowApiName, dryRun = true } = req.body;

    if (!flowApiName) {
      throw new AppError('flowApiName is required', 400);
    }

    logger.info(`Optimizing RecordTypeIds in flow: ${flowApiName} (dryRun: ${dryRun})`);

    const recordTypeOptimizer = await orchestrator.getService('RecordTypeIdOptimizer');
    if (!recordTypeOptimizer) {
      throw new AppError('RecordTypeIdOptimizer not available', 503);
    }

    const effectiveOrgId = orgId || req.orgId;

    // For JSON-stored flows, we just mark which IDs need replacement
    // The actual XML transformation happens at deployment time
    const collectionName = `org_${effectiveOrgId}_flows`;

    const query = `
      FOR f IN @@collection
      FILTER f.fullName == @apiName OR f.apiName == @apiName
      RETURN f
    `;

    const cursor = await orchestrator.arango.db.query(query, {
      '@collection': collectionName,
      apiName: flowApiName
    });
    const flows = await cursor.all();

    if (!flows.length) {
      throw new AppError(`Flow not found: ${flowApiName}`, 404);
    }

    const flow = flows[0];
    const analysis = recordTypeOptimizer.analyzeFlowJson(effectiveOrgId, flow);

    if (analysis.count === 0) {
      return res.json({
        success: true,
        changed: false,
        message: 'No hardcoded RecordTypeIds found'
      });
    }

    // For now, return what would be changed
    // Actual deployment-time transformation uses RecordTypeIdOptimizer.optimizeFlow() on XML
    const changes = analysis.findings.map(f => ({
      location: f.location,
      hardcodedId: f.hardcodedId,
      fix: f.fix
    }));

    if (!dryRun) {
      // Store optimization metadata for deployment-time transformation
      const optimizationMeta = {
        flowApiName,
        orgId: effectiveOrgId,
        changes,
        analyzedAt: new Date().toISOString(),
        status: 'pending_deployment'
      };

      await orchestrator.arango.saveOrgDocument(effectiveOrgId, 'flow_optimizations', {
        _key: `rt_opt_${flowApiName}_${Date.now()}`,
        ...optimizationMeta
      });

      logger.info(`Stored optimization metadata for ${flowApiName}`);
    }

    res.json({
      success: true,
      changed: true,
      dryRun,
      changes,
      message: dryRun
        ? `${changes.length} RecordTypeIds would be optimized at deployment`
        : `${changes.length} RecordTypeIds queued for optimization at deployment`
    });
  }));

  /**
   * POST /api/flows/optimize-all-recordtypes
   * Batch optimize all flows with RecordTypeId issues
   */
  router.post('/optimize-all-recordtypes', asyncHandler(async (req, res) => {
    const { orgId } = req.body;

    logger.info('Batch optimizing all flows with RecordTypeId issues');

    const recordTypeOptimizer = await orchestrator.getService('RecordTypeIdOptimizer');
    if (!recordTypeOptimizer) {
      throw new AppError('RecordTypeIdOptimizer not available', 503);
    }

    const effectiveOrgId = orgId || req.orgId;
    const analysis = await recordTypeOptimizer.analyzeAllFlows(effectiveOrgId);

    let flowsFixed = 0;
    let totalChanges = 0;

    for (const flowInfo of analysis.byFlow) {
      // Store optimization metadata for each flow
      await orchestrator.arango.saveOrgDocument(effectiveOrgId, 'flow_optimizations', {
        _key: `rt_opt_${flowInfo.apiName}_${Date.now()}`,
        flowApiName: flowInfo.apiName,
        orgId: effectiveOrgId,
        changes: flowInfo.findings,
        analyzedAt: new Date().toISOString(),
        status: 'pending_deployment'
      });

      flowsFixed++;
      totalChanges += flowInfo.issueCount;
    }

    res.json({
      success: true,
      flowsFixed,
      totalChanges,
      message: `${flowsFixed} flows queued for RecordTypeId optimization at deployment`
    });
  }));

  // ============================================
  // Flow Coalesce Routes
  // ============================================

  /**
   * POST /api/flows/coalesce
   * Coalesce multiple flows into a single consolidated flow
   */
  router.post('/coalesce', asyncHandler(async (req, res) => {
    const { orgId, objectName, triggerType } = req.body;

    if (!objectName) {
      throw new AppError('objectName is required', 400);
    }
    if (!triggerType) {
      throw new AppError('triggerType is required', 400);
    }

    logger.info(`Coalescing ${triggerType} flows for object: ${objectName}`);

    const effectiveOrgId = orgId || req.orgId;

    // Get all flows for this object/trigger type
    const collectionName = `org_${effectiveOrgId}_flows`;
    const query = `
      FOR f IN @@collection
      FILTER f.triggerObject == @objectName
      FILTER f.processType == 'AutoLaunchedFlow'
      FILTER (f.triggerType == @triggerType OR
              (@triggerType == 'RecordBeforeSave' AND f.triggerType IN ['RecordBeforeSave', 'before-save']) OR
              (@triggerType == 'RecordAfterSave' AND f.triggerType IN ['RecordAfterSave', 'after-save']))
      RETURN f
    `;

    const cursor = await orchestrator.arango.db.query(query, {
      '@collection': collectionName,
      objectName,
      triggerType
    });
    const flows = await cursor.all();

    if (flows.length < 2) {
      return res.json({
        success: false,
        error: `Need at least 2 flows to coalesce. Found ${flows.length}.`
      });
    }

    // Generate consolidated flow name
    const triggerSuffix = triggerType === 'RecordBeforeSave' ? 'BeforeSave' : 'AfterSave';
    const consolidatedName = `Consolidated_${objectName}_${triggerSuffix}_Flow`;

    // Create coalesce job record
    const coalesceJob = {
      _key: `coalesce_${objectName}_${triggerType}_${Date.now()}`,
      objectName,
      triggerType,
      sourceFlows: flows.map(f => ({
        apiName: f.fullName || f.apiName,
        label: f.label,
        _key: f._key
      })),
      outputFlowName: consolidatedName,
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    await orchestrator.arango.saveOrgDocument(effectiveOrgId, 'coalesce_jobs', coalesceJob);

    // Attempt to get the CoalesceTransformService if available
    const coalesceService = await orchestrator.getService('CoalesceTransformService');

    if (coalesceService) {
      try {
        // Execute the coalesce operation
        const result = await coalesceService.coalesceFlows({
          orgId: effectiveOrgId,
          objectName,
          triggerType,
          flows,
          outputName: consolidatedName
        });

        // Update job status
        coalesceJob.status = 'completed';
        coalesceJob.completedAt = new Date().toISOString();
        coalesceJob.result = result;
        await orchestrator.arango.saveOrgDocument(effectiveOrgId, 'coalesce_jobs', coalesceJob);

        return res.json({
          success: true,
          flowName: consolidatedName,
          deactivated: flows.length,
          message: `Successfully coalesced ${flows.length} flows into ${consolidatedName}`
        });
      } catch (coalesceError) {
        logger.error('Coalesce execution failed:', coalesceError);
        coalesceJob.status = 'failed';
        coalesceJob.error = coalesceError.message;
        await orchestrator.arango.saveOrgDocument(effectiveOrgId, 'coalesce_jobs', coalesceJob);

        throw new AppError(`Coalesce failed: ${coalesceError.message}`, 500);
      }
    }

    // If no CoalesceTransformService, return job created status
    res.json({
      success: true,
      jobId: coalesceJob._key,
      flowName: consolidatedName,
      sourceFlowCount: flows.length,
      status: 'pending',
      message: `Coalesce job created for ${flows.length} flows. Execute manually or wait for scheduled processing.`
    });
  }));

  return router;
}
