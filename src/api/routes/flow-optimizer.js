/**
 * Flow Optimizer API Routes
 *
 * Provides REST endpoints for Record-Triggered Flow optimization:
 * - GET /api/flow-optimizer/summary - Flow summary by object
 * - GET /api/flow-optimizer/by-object - Flows grouped by object
 * - GET /api/flow-optimizer/coalesce-opportunities - Find coalescing opportunities
 * - POST /api/flow-optimizer/analyze - Analyze a specific flow
 * - POST /api/flow-optimizer/describe - Generate documentation for a flow
 * - POST /api/flow-optimizer/coalesce-analyze - Analyze coalescing for an object
 * - POST /api/flow-optimizer/plan - Create conversion/optimization plan
 * - GET /api/flow-optimizer/undocumented - Find flows needing documentation
 */

import express from "express";

export default function flowOptimizerRoutes(orchestrator) {
  const router = express.Router();

  /**
   * GET /api/flow-optimizer/summary
   * Get flow summary statistics for an org
   */
  router.get("/summary", async (req, res) => {
    try {
      const { orgId } = req.query;

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: "orgId is required",
        });
      }

      // Lazy-load the service if not already initialized
      if (!orchestrator?.flowOptimizerService) {
        await orchestrator.initializeService("flowOptimizerService");
      }
      const service = orchestrator?.flowOptimizerService;

      if (!service) {
        return res.status(503).json({
          success: false,
          error: "FlowOptimizerService not available",
        });
      }

      const result = await service.getFlowSummary(orgId);
      res.json(result);
    } catch (error) {
      console.error("Flow summary error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * GET /api/flow-optimizer/by-object
   * Get flows grouped by trigger object
   */
  router.get("/by-object", async (req, res) => {
    try {
      const { orgId } = req.query;

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: "orgId is required",
        });
      }

      // Lazy-load the service if not already initialized
      if (!orchestrator?.flowOptimizerService) {
        await orchestrator.initializeService("flowOptimizerService");
      }
      const service = orchestrator?.flowOptimizerService;

      if (!service) {
        return res.status(503).json({
          success: false,
          error: "FlowOptimizerService not available",
        });
      }

      const result = await service.getFlowsByObject(orgId);
      res.json(result);
    } catch (error) {
      console.error("Flows by object error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * GET /api/flow-optimizer/coalesce-opportunities
   * Find all coalescing opportunities across the org
   */
  router.get("/coalesce-opportunities", async (req, res) => {
    try {
      const { orgId } = req.query;

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: "orgId is required",
        });
      }

      // Lazy-load the service if not already initialized
      if (!orchestrator?.flowOptimizerService) {
        await orchestrator.initializeService("flowOptimizerService");
      }
      const service = orchestrator?.flowOptimizerService;

      if (!service) {
        return res.status(503).json({
          success: false,
          error: "FlowOptimizerService not available",
        });
      }

      const result = await service.findAllCoalesceOpportunities(orgId);
      res.json(result);
    } catch (error) {
      console.error("Coalesce opportunities error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * GET /api/flow-optimizer/undocumented
   * Find flows that need documentation
   */
  router.get("/undocumented", async (req, res) => {
    try {
      const { orgId } = req.query;

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: "orgId is required",
        });
      }

      // Lazy-load the service if not already initialized
      if (!orchestrator?.flowOptimizerService) {
        await orchestrator.initializeService("flowOptimizerService");
      }
      const service = orchestrator?.flowOptimizerService;

      if (!service) {
        return res.status(503).json({
          success: false,
          error: "FlowOptimizerService not available",
        });
      }

      const result = await service.findUndocumentedFlows(orgId);
      res.json(result);
    } catch (error) {
      console.error("Undocumented flows error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * POST /api/flow-optimizer/analyze
   * Analyze a specific flow for complexity and technical debt
   */
  router.post("/analyze", async (req, res) => {
    try {
      const { orgId, flowApiName } = req.body;

      if (!orgId || !flowApiName) {
        return res.status(400).json({
          success: false,
          error: "orgId and flowApiName are required",
        });
      }

      // Lazy-load the service if not already initialized
      if (!orchestrator?.flowOptimizerService) {
        await orchestrator.initializeService("flowOptimizerService");
      }
      const service = orchestrator?.flowOptimizerService;

      if (!service) {
        return res.status(503).json({
          success: false,
          error: "FlowOptimizerService not available",
        });
      }

      const result = await service.analyzeFlow(orgId, flowApiName);
      res.json(result);
    } catch (error) {
      console.error("Flow analysis error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * POST /api/flow-optimizer/describe
   * Generate documentation for a flow
   */
  router.post("/describe", async (req, res) => {
    try {
      const { orgId, flowApiName } = req.body;

      if (!orgId || !flowApiName) {
        return res.status(400).json({
          success: false,
          error: "orgId and flowApiName are required",
        });
      }

      // Lazy-load the service if not already initialized
      if (!orchestrator?.flowOptimizerService) {
        await orchestrator.initializeService("flowOptimizerService");
      }
      const service = orchestrator?.flowOptimizerService;

      if (!service) {
        return res.status(503).json({
          success: false,
          error: "FlowOptimizerService not available",
        });
      }

      const result = await service.describeFlow(orgId, flowApiName);
      res.json(result);
    } catch (error) {
      console.error("Flow describe error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * POST /api/flow-optimizer/coalesce-analyze
   * Analyze coalescing opportunities for flows on an object
   */
  router.post("/coalesce-analyze", async (req, res) => {
    try {
      const { orgId, triggerObject, triggerType } = req.body;

      if (!orgId || !triggerObject || !triggerType) {
        return res.status(400).json({
          success: false,
          error: "orgId, triggerObject, and triggerType are required",
        });
      }

      // Lazy-load the service if not already initialized
      if (!orchestrator?.flowOptimizerService) {
        await orchestrator.initializeService("flowOptimizerService");
      }
      const service = orchestrator?.flowOptimizerService;

      if (!service) {
        return res.status(503).json({
          success: false,
          error: "FlowOptimizerService not available",
        });
      }

      const result = await service.analyzeCoalesceOpportunities(
        orgId,
        triggerObject,
        triggerType,
      );
      res.json(result);
    } catch (error) {
      console.error("Coalesce analyze error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * POST /api/flow-optimizer/plan
   * Create a conversion/optimization plan for a flow
   */
  router.post("/plan", async (req, res) => {
    try {
      const { orgId, flowApiName, planType, goals } = req.body;

      if (!orgId || !flowApiName || !planType) {
        return res.status(400).json({
          success: false,
          error: "orgId, flowApiName, and planType are required",
        });
      }

      // Lazy-load the service if not already initialized
      if (!orchestrator?.flowOptimizerService) {
        await orchestrator.initializeService("flowOptimizerService");
      }
      const service = orchestrator?.flowOptimizerService;

      if (!service) {
        return res.status(503).json({
          success: false,
          error: "FlowOptimizerService not available",
        });
      }

      const result = await service.createConversionPlan(
        orgId,
        flowApiName,
        planType,
        goals || [],
      );
      res.json(result);
    } catch (error) {
      console.error("Flow plan error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  // ============================================================================
  // RecordTypeId Optimization Endpoints
  // ============================================================================

  /**
   * POST /api/flow-optimizer/recordtype/analyze
   * Analyze a flow for hardcoded RecordTypeIds
   */
  router.post("/recordtype/analyze", async (req, res) => {
    try {
      const { orgId, flowXml, flowApiName } = req.body;

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: "orgId is required",
        });
      }

      if (!flowXml && !flowApiName) {
        return res.status(400).json({
          success: false,
          error: "Either flowXml or flowApiName is required",
        });
      }

      // Lazy-load the service if not already initialized
      if (!orchestrator?.recordTypeIdOptimizer) {
        await orchestrator.initializeService("recordTypeIdOptimizer");
      }

      const optimizer = orchestrator.recordTypeIdOptimizer;

      if (!optimizer) {
        return res.status(503).json({
          success: false,
          error: "RecordTypeIdOptimizer not available",
        });
      }

      let xml = flowXml;

      // If flowApiName provided, fetch the XML from database
      if (!xml && flowApiName) {
        const collectionName = `org_${orgId}_flows`;
        const query = `
        FOR f IN @@collection
        FILTER f.apiName == @apiName
        RETURN f.xml
      `;
        const results = await orchestrator.arango.query(query, {
          "@collection": collectionName,
          apiName: flowApiName,
        });
        xml = results[0];

        if (!xml) {
          return res.status(404).json({
            success: false,
            error: `Flow ${flowApiName} not found or has no XML`,
          });
        }
      }

      const result = await optimizer.analyzeFlow(orgId, xml);
      res.json({
        success: true,
        flowApiName: flowApiName || "provided_xml",
        ...result,
      });
    } catch (error) {
      console.error("RecordType analyze error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * POST /api/flow-optimizer/recordtype/optimize
   * Transform flow XML to replace hardcoded RecordTypeIds with portable references
   */
  router.post("/recordtype/optimize", async (req, res) => {
    try {
      const { orgId, flowXml, flowApiName, dryRun = true } = req.body;

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: "orgId is required",
        });
      }

      if (!flowXml && !flowApiName) {
        return res.status(400).json({
          success: false,
          error: "Either flowXml or flowApiName is required",
        });
      }

      // Lazy-load the service if not already initialized
      if (!orchestrator?.recordTypeIdOptimizer) {
        await orchestrator.initializeService("recordTypeIdOptimizer");
      }

      const optimizer = orchestrator.recordTypeIdOptimizer;

      if (!optimizer) {
        return res.status(503).json({
          success: false,
          error: "RecordTypeIdOptimizer not available",
        });
      }

      let xml = flowXml;

      // If flowApiName provided, fetch the XML from database
      if (!xml && flowApiName) {
        const collectionName = `org_${orgId}_flows`;
        const query = `
        FOR f IN @@collection
        FILTER f.apiName == @apiName
        RETURN f.xml
      `;
        const results = await orchestrator.arango.query(query, {
          "@collection": collectionName,
          apiName: flowApiName,
        });
        xml = results[0];

        if (!xml) {
          return res.status(404).json({
            success: false,
            error: `Flow ${flowApiName} not found or has no XML`,
          });
        }
      }

      const result = await optimizer.optimizeFlow(orgId, xml, { dryRun });
      res.json({
        success: true,
        flowApiName: flowApiName || "provided_xml",
        ...result,
      });
    } catch (error) {
      console.error("RecordType optimize error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * GET /api/flow-optimizer/recordtype/scan
   * Scan all flows in an org for hardcoded RecordTypeIds
   */
  router.get("/recordtype/scan", async (req, res) => {
    try {
      const { orgId } = req.query;

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: "orgId is required",
        });
      }

      // Lazy-load the service if not already initialized
      if (!orchestrator?.recordTypeIdOptimizer) {
        await orchestrator.initializeService("recordTypeIdOptimizer");
      }

      const optimizer = orchestrator.recordTypeIdOptimizer;

      if (!optimizer) {
        return res.status(503).json({
          success: false,
          error: "RecordTypeIdOptimizer not available",
        });
      }

      const result = await optimizer.analyzeAllFlows(orgId);
      res.json({
        success: true,
        ...result,
      });
    } catch (error) {
      console.error("RecordType scan error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  return router;
}
