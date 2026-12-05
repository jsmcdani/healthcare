// src/api/routes/workflows.js - Workflow & Flow Management Routes
import { Router } from 'express';
import { Logger } from '../../utils/logger.js';
import { ValidationError } from '../../utils/errors.js';
import { createEndpointRateLimit, orgPermissions, orgLimits, asyncHandler } from '../middleware/index.js';

export default function workflowRoutes(orchestrator, eventSystem) {
  const router = Router();
  const logger = new Logger('WorkflowRoutes');

  // Note: This is a consolidated module for all workflow-related functionality:
  // - Workflow Orchestration (15+ endpoints)
  // - Interactive Workflows (8+ endpoints) 
  // - Workflow Tracing (6+ endpoints)
  // - Workflow Discovery (18+ endpoints)
  // Total: ~47 endpoints combined from original routes.js lines 2033-3112

  // =============================================================================
  // WORKFLOW ORCHESTRATION ROUTES
  // =============================================================================
  
  /**
   * Get workflow status
   * GET /api/workflows/status
   */
  router.get('/workflows/status',
    createEndpointRateLimit('workflow_status', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { workflowId } = req.query;
      
      const result = await orchestrator.workflowOrchestrationService.getWorkflowStatus(
        req.orgId,
        req.user?.userId,
        workflowId
      );
      
      res.json(result);
    })
  );

  /**
   * Execute workflow
   * POST /api/workflows/execute
   */
  router.post('/workflows/execute',
    createEndpointRateLimit('workflow_execute', { max: 50, windowMs: 60000 }),
    orgLimits('complexOperations'),
    asyncHandler(async (req, res) => {
      const { workflowId, inputData, options = {} } = req.body;
      
      if (!workflowId) {
        throw new ValidationError('workflowId is required');
      }
      
      const result = await orchestrator.workflowOrchestrationService.executeWorkflow(
        req.orgId,
        req.user?.userId,
        workflowId,
        inputData,
        options
      );
      
      res.json(result);
    })
  );

  // =============================================================================
  // INTERACTIVE WORKFLOW ROUTES - Conversational AI Workflows
  // =============================================================================
  
  /**
   * Start conversational workflow
   * POST /api/workflows/interactive/start
   */
  router.post('/workflows/interactive/start',
    createEndpointRateLimit('interactive_workflow_start', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { prompt, workflowType, context = {} } = req.body;
      
      if (!prompt) {
        throw new ValidationError('prompt is required');
      }
      
      const result = await orchestrator.interactiveWorkflowService.startConversationalWorkflow(
        req.orgId,
        req.user?.userId,
        prompt,
        workflowType,
        context
      );
      
      res.json(result);
    })
  );

  /**
   * Continue conversational workflow
   * POST /api/workflows/interactive/continue
   */
  router.post('/workflows/interactive/continue',
    createEndpointRateLimit('interactive_workflow_continue', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { conversationId, userResponse, context = {} } = req.body;
      
      if (!conversationId || !userResponse) {
        throw new ValidationError('conversationId and userResponse are required');
      }
      
      const result = await orchestrator.interactiveWorkflowService.continueConversation(
        req.orgId,
        req.user?.userId,
        conversationId,
        userResponse,
        context
      );
      
      res.json(result);
    })
  );

  // =============================================================================
  // WORKFLOW TRACING ROUTES - LLM Prompt Tracing and Debug
  // =============================================================================
  
  /**
   * Start workflow trace
   * POST /api/workflows/trace/start
   */
  router.post('/workflows/trace/start',
    createEndpointRateLimit('workflow_trace_start', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { workflowId, traceLevel = 'info' } = req.body;
      
      if (!workflowId) {
        throw new ValidationError('workflowId is required');
      }
      
      const result = await orchestrator.workflowTracingService.startTrace(
        req.orgId,
        req.user?.userId,
        workflowId,
        traceLevel
      );
      
      res.json(result);
    })
  );

  /**
   * Get trace results
   * GET /api/workflows/trace/:traceId
   */
  router.get('/workflows/trace/:traceId',
    createEndpointRateLimit('workflow_trace_get', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { traceId } = req.params;
      const { includePrompts = true, includeTimings = true } = req.query;
      
      const result = await orchestrator.workflowTracingService.getTraceResults(
        req.orgId,
        req.user?.userId,
        traceId,
        {
          includePrompts: includePrompts === 'true',
          includeTimings: includeTimings === 'true'
        }
      );
      
      res.json(result);
    })
  );

  // =============================================================================
  // WORKFLOW DISCOVERY ROUTES - Salesforce Workflow Rules to Flow Conversion
  // =============================================================================
  
  /**
   * Discover workflow rules
   * GET /api/workflows/discover/rules
   */
  router.get('/workflows/discover/rules',
    createEndpointRateLimit('workflow_discover_rules', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectName, includeInactive = false } = req.query;
      
      const result = await orchestrator.workflowDiscoveryService.discoverAllWorkflowRules(
        req.orgId,
        {
          objectName,
          includeInactive: includeInactive === 'true',
          userId: req.user?.userId
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Convert workflow rule to flow
   * POST /api/workflows/discover/convert
   */
  router.post('/workflows/discover/convert',
    createEndpointRateLimit('workflow_convert_flow', { max: 10, windowMs: 60000 }),
    orgLimits('complexOperations'),
    asyncHandler(async (req, res) => {
      const { workflowRuleId, conversionOptions = {} } = req.body;
      
      if (!workflowRuleId) {
        throw new ValidationError('workflowRuleId is required');
      }
      
      const result = await orchestrator.workflowDiscoveryService.convertWorkflowToFlow(
        req.orgId,
        req.user?.userId,
        workflowRuleId,
        conversionOptions
      );
      
      res.json(result);
    })
  );

  /**
   * Analyze workflow migration impact
   * POST /api/workflows/discover/analyze-impact
   */
  router.post('/workflows/discover/analyze-impact',
    createEndpointRateLimit('workflow_analyze_impact', { max: 15, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { workflowRuleIds } = req.body;
      
      if (!Array.isArray(workflowRuleIds) || workflowRuleIds.length === 0) {
        throw new ValidationError('workflowRuleIds array is required and cannot be empty');
      }
      
      const result = await orchestrator.workflowDiscoveryService.analyzeConversionImpact(
        req.orgId,
        req.user?.userId,
        workflowRuleIds
      );
      
      res.json(result);
    })
  );

  // =============================================================================
  // MISSING FLOW MANAGEMENT ENDPOINTS
  // =============================================================================

  /**
   * List saved Flows
   * GET /api/flows
   */
  router.get('/flows',
    createEndpointRateLimit('flows_list', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { status, category, deploymentStatus } = req.query;
      
      const result = await orchestrator.workflowOrchestrationService.listFlows(
        req.orgId,
        { status, category, deploymentStatus }
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get specific Flow (current version)
   * GET /api/flows/:flowApiName
   */
  router.get('/flows/:flowApiName',
    createEndpointRateLimit('flow_get', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { flowApiName } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.getFlow(
        req.orgId,
        flowApiName
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get all versions of a Flow
   * GET /api/flows/:flowApiName/versions
   */
  router.get('/flows/:flowApiName/versions',
    createEndpointRateLimit('flow_versions', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { flowApiName } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.getFlowVersions(
        req.orgId,
        flowApiName
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get specific version of a Flow
   * GET /api/flows/:flowApiName/versions/:version
   */
  router.get('/flows/:flowApiName/versions/:version',
    createEndpointRateLimit('flow_version_get', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { flowApiName, version } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.getFlowVersion(
        req.orgId,
        flowApiName,
        parseInt(version)
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Update Flow status
   * PATCH /api/flows/:flowId/status
   */
  router.patch('/flows/:flowId/status',
    orgPermissions(['workflows:write']),
    createEndpointRateLimit('flow_status_update', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { flowId } = req.params;
      const { status } = req.body;
      
      if (!['active', 'inactive', 'draft'].includes(status)) {
        throw new ValidationError('Invalid status. Must be active, inactive, or draft');
      }
      
      const result = await orchestrator.workflowOrchestrationService.updateFlowStatus(
        req.orgId,
        flowId,
        status
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Rollback to previous Flow version
   * POST /api/flows/:flowApiName/rollback/:version
   */
  router.post('/flows/:flowApiName/rollback/:version',
    orgPermissions(['workflows:write', 'deployment:write']),
    createEndpointRateLimit('flow_rollback', { max: 10, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { flowApiName, version } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.rollbackFlow(
        req.orgId,
        flowApiName,
        parseInt(version)
      );
      
      res.json({
        success: true,
        data: result,
        message: `Flow ${flowApiName} rolled back to version ${version}`,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Soft delete a Flow
   * DELETE /api/flows/:flowId
   */
  router.delete('/flows/:flowId',
    orgPermissions(['workflows:delete']),
    createEndpointRateLimit('flow_delete', { max: 10, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { flowId } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.deleteFlow(
        req.orgId,
        flowId
      );
      
      res.json({
        success: true,
        data: result,
        message: 'Flow deleted successfully',
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get Flow statistics summary
   * GET /api/flows/stats/summary
   */
  router.get('/flows/stats/summary',
    createEndpointRateLimit('flow_stats', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.workflowOrchestrationService.getFlowStatsSummary(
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
   * Get Flows ready for deployment
   * GET /api/flows/deployment-ready
   */
  router.get('/flows/deployment-ready',
    orgPermissions(['deployment:read']),
    createEndpointRateLimit('flow_deployment_ready', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.workflowOrchestrationService.getDeploymentReadyFlows(
        req.orgId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // MISSING WORKFLOW UTILITY ENDPOINTS
  // =============================================================================

  /**
   * Get cached workflow data
   * GET /api/workflows/cached-data
   */
  router.get('/workflows/cached-data',
    createEndpointRateLimit('workflow_cache', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.workflowOrchestrationService.getCachedWorkflowData(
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
   * Debug metadata endpoint
   * GET /api/workflows/debug-metadata
   */
  router.get('/workflows/debug-metadata',
    orgPermissions(['workflows:debug']),
    createEndpointRateLimit('workflow_debug', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.workflowOrchestrationService.getDebugMetadata(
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
   * Fast workflow operations
   * GET /api/workflows/fast
   */
  router.get('/workflows/fast',
    createEndpointRateLimit('workflow_fast', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.workflowDiscoveryService.getWorkflowRulesFast(req.orgId);

      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Test workflow functionality
   * GET /api/workflows/test
   */
  router.get('/workflows/test',
    orgPermissions(['workflows:test']),
    createEndpointRateLimit('workflow_test', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.workflowOrchestrationService.testWorkflowFunctionality(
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
   * Get rule metadata
   * GET /api/workflows/rule/:ruleId/metadata
   */
  router.get('/workflows/rule/:ruleId/metadata',
    createEndpointRateLimit('rule_metadata', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { ruleId } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.getRuleMetadata(
        req.orgId,
        ruleId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Workflow summary
   * GET /api/workflows/summary
   */
  router.get('/workflows/summary',
    createEndpointRateLimit('workflow_summary', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.workflowOrchestrationService.getWorkflowSummary(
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
   * Discover workflows
   * POST /api/workflows/discover
   */
  router.post('/workflows/discover',
    orgPermissions(['workflows:read']),
    createEndpointRateLimit('workflow_discover', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { filters = {} } = req.body;
      
      const result = await orchestrator.workflowDiscoveryService.discoverAndExport(
        req.orgId,
        filters
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get workflows by object
   * GET /api/workflows/object/:objectApiName
   */
  router.get('/workflows/object/:objectApiName',
    createEndpointRateLimit('workflow_by_object', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectApiName } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.getWorkflowsByObject(
        req.orgId,
        objectApiName
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Convert workflow to Flow
   * POST /api/workflows/convert-to-flow
   */
  router.post('/workflows/convert-to-flow',
    orgPermissions(['workflows:write']),
    createEndpointRateLimit('workflow_convert', { max: 10, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { workflowRuleIds, conversionOptions = {} } = req.body;
      
      if (!Array.isArray(workflowRuleIds) || workflowRuleIds.length === 0) {
        throw new ValidationError('workflowRuleIds array is required');
      }
      
      const result = await orchestrator.workflowOrchestrationService.convertWorkflowToFlow(
        req.orgId,
        workflowRuleIds,
        conversionOptions
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Convert single workflow
   * POST /api/workflows/convert-single
   */
  router.post('/workflows/convert-single',
    orgPermissions(['workflows:write']),
    createEndpointRateLimit('workflow_convert_single', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { workflowRuleId, conversionOptions = {} } = req.body;

      if (!workflowRuleId) {
        throw new ValidationError('workflowRuleId is required');
      }

      // Step 1: Get workflow metadata from cache or Salesforce
      const workflowJson = await orchestrator.workflowDiscoveryService.getWorkflowRuleMetadata(
        req.orgId,
        workflowRuleId
      );

      if (!workflowJson) {
        throw new ValidationError(`Workflow rule ${workflowRuleId} not found`);
      }

      // Step 2: Transform using EnhancedWorkflowTransformationService
      // This service saves all 3 stages to database: workflow JSON, IR Plan, Flow XML
      const result = await orchestrator.enhancedWorkflowTransformationService.transformWorkflowToFlow(
        workflowJson,
        req.orgId,
        {
          ...conversionOptions,
          useEnhanced: true,
          userId: req.user?.userId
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
   * Deploy Flow to org
   * POST /api/workflows/deploy-flow
   */
  router.post('/workflows/deploy-flow',
    orgPermissions(['workflows:write', 'deployment:write']),
    createEndpointRateLimit('workflow_deploy', { max: 5, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { flowXml, flowApiName, objectName } = req.body;

      if (!flowXml && !flowApiName) {
        throw new ValidationError('Either flowXml or flowApiName is required');
      }

      // Direct deployment with provided XML
      if (flowXml) {
        const result = await orchestrator.flowDeploymentService.deployFlowXML({
          sourceOrgId: req.orgId,
          targetOrgId: req.orgId,
          userId: req.user?.userId,
          flowXML: flowXml,
          flowApiName: flowApiName || 'Generated_Flow',
          flowLabel: flowApiName,
          objectName: objectName || 'Unknown'
        });

        return res.json({
          success: true,
          data: result,
          timestamp: new Date().toISOString()
        });
      }

      // Lookup and deploy by flowApiName
      const result = await orchestrator.workflowOrchestrationService.deployFlow(
        req.orgId,
        flowApiName,
        {}
      );

      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // MISSING WORKFLOW APP MANAGEMENT ENDPOINTS
  // =============================================================================

  /**
   * Start workflow application
   * POST /api/workflows/app/start
   */
  router.post('/workflows/app/start',
    orgPermissions(['workflows:write']),
    createEndpointRateLimit('workflow_app_start', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { workflowDefinition, inputData = {} } = req.body;
      
      if (!workflowDefinition) {
        throw new ValidationError('workflowDefinition is required');
      }
      
      const result = await orchestrator.workflowOrchestrationService.startWorkflowApp(
        req.orgId,
        workflowDefinition,
        inputData
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Continue workflow application
   * POST /api/workflows/app/continue
   */
  router.post('/workflows/app/continue',
    orgPermissions(['workflows:write']),
    createEndpointRateLimit('workflow_app_continue', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { workflowId, stepData = {} } = req.body;
      
      if (!workflowId) {
        throw new ValidationError('workflowId is required');
      }
      
      const result = await orchestrator.workflowOrchestrationService.continueWorkflowApp(
        req.orgId,
        workflowId,
        stepData
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Make workflow decision
   * POST /api/workflows/app/decision
   */
  router.post('/workflows/app/decision',
    orgPermissions(['workflows:write']),
    createEndpointRateLimit('workflow_app_decision', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { workflowId, decision, decisionData = {} } = req.body;
      
      if (!workflowId || !decision) {
        throw new ValidationError('workflowId and decision are required');
      }
      
      const result = await orchestrator.workflowOrchestrationService.makeWorkflowDecision(
        req.orgId,
        workflowId,
        decision,
        decisionData
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get workflow app status
   * GET /api/workflows/app/status/:workflowId
   */
  router.get('/workflows/app/status/:workflowId',
    createEndpointRateLimit('workflow_app_status', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { workflowId } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.getWorkflowAppStatus(
        req.orgId,
        workflowId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Delete workflow application
   * DELETE /api/workflows/app/:workflowId
   */
  router.delete('/workflows/app/:workflowId',
    orgPermissions(['workflows:delete']),
    createEndpointRateLimit('workflow_app_delete', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { workflowId } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.deleteWorkflowApp(
        req.orgId,
        workflowId
      );
      
      res.json({
        success: true,
        data: result,
        message: 'Workflow application deleted successfully',
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get active workflow applications
   * GET /api/workflows/app/active
   */
  router.get('/workflows/app/active',
    createEndpointRateLimit('workflow_app_active', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.workflowOrchestrationService.getActiveWorkflowApps(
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
   * Trace workflow execution (optional workflowId)
   * GET /api/workflows/app/trace/:workflowId?
   */
  router.get('/workflows/app/trace/:workflowId?',
    orgPermissions(['workflows:debug']),
    createEndpointRateLimit('workflow_app_trace', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { workflowId } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.getWorkflowTrace(
        req.orgId,
        workflowId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Clear workflow traces
   * DELETE /api/workflows/app/trace
   */
  router.delete('/workflows/app/trace',
    orgPermissions(['workflows:debug']),
    createEndpointRateLimit('workflow_app_trace_clear', { max: 10, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const result = await orchestrator.workflowOrchestrationService.clearWorkflowTraces(
        req.orgId
      );
      
      res.json({
        success: true,
        data: result,
        message: 'Workflow traces cleared successfully',
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Toggle workflow tracing
   * POST /api/workflows/app/trace/toggle
   */
  router.post('/workflows/app/trace/toggle',
    orgPermissions(['workflows:debug']),
    createEndpointRateLimit('workflow_app_trace_toggle', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { enabled = true } = req.body;
      
      const result = await orchestrator.workflowOrchestrationService.toggleWorkflowTracing(
        req.orgId,
        enabled
      );
      
      res.json({
        success: true,
        data: result,
        message: `Workflow tracing ${enabled ? 'enabled' : 'disabled'}`,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // MISSING WORKFLOW EXECUTION ENDPOINTS
  // =============================================================================

  /**
   * Get workflow recommendations
   * GET /api/workflows/recommendations
   */
  router.get('/workflows/recommendations',
    createEndpointRateLimit('workflow_recommendations', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { category, priority } = req.query;
      
      const result = await orchestrator.workflowOrchestrationService.getWorkflowRecommendations(
        req.orgId,
        { category, priority }
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get workflow execution details
   * GET /api/workflows/executions/:executionId
   */
  router.get('/workflows/executions/:executionId',
    createEndpointRateLimit('workflow_execution_get', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { executionId } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.getWorkflowExecution(
        req.orgId,
        executionId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Delete workflow execution
   * DELETE /api/workflows/executions/:executionId
   */
  router.delete('/workflows/executions/:executionId',
    orgPermissions(['workflows:delete']),
    createEndpointRateLimit('workflow_execution_delete', { max: 20, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { executionId } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.deleteWorkflowExecution(
        req.orgId,
        executionId
      );
      
      res.json({
        success: true,
        data: result,
        message: 'Workflow execution deleted successfully',
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get workflow analytics
   * GET /api/workflows/analytics
   */
  router.get('/workflows/analytics',
    createEndpointRateLimit('workflow_analytics', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { timeRange = '30d', metrics = 'all' } = req.query;
      
      const result = await orchestrator.workflowOrchestrationService.getWorkflowAnalytics(
        req.orgId,
        { timeRange, metrics }
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  return router;
}