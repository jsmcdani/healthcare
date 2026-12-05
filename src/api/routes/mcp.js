// src/api/routes/mcp.js - Model Context Protocol Routes
import { Router } from 'express';
import { Logger } from '../../utils/logger.js';
import { createEndpointRateLimit, orgLimits, asyncHandler } from '../middleware/index.js';

export default function mcpRoutes(orchestrator, eventSystem) {
  const router = Router();
  const logger = new Logger('MCPRoutes');

  // =============================================================================
  // MCP REQUEST PROCESSING
  // =============================================================================
  
  /**
   * Generic MCP request processor
   * POST /api/mcp/request
   */
  router.post('/mcp/request',
    createEndpointRateLimit('mcp_request', { max: 50, windowMs: 60000 }),
    orgLimits('maxApiCallsPerHour'),
    asyncHandler(async (req, res) => {
      const startTime = Date.now();
      
      logger.info('Processing MCP request', {
        orgId: req.orgId,
        userId: req.user?.userId,
        requestId: req.requestId,
        path: req.path
      });
      
      eventSystem.emitRequestStarted(
        req.requestId,
        req.orgId,
        req.user?.userId,
        req.path
      );
      
      const result = await orchestrator.processRequest(req);
      const duration = Date.now() - startTime;
      
      eventSystem.emitRequestCompleted(
        req.requestId,
        req.orgId,
        duration,
        200
      );
      
      res.json({
        success: true,
        data: result,
        requestId: req.requestId,
        duration,
        cached: result.fromCache || false,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Test MCP server pooling connections
   * GET /api/mcp/test-connections
   */
  router.get('/mcp/test-connections',
    createEndpointRateLimit('mcp_test', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.mcpConnectionPool) {
        return res.status(503).json({
          success: false,
          error: 'MCP Connection Pool not available',
          timestamp: new Date().toISOString()
        });
      }

      try {
        // Get pool statistics
        const poolStats = orchestrator.mcpConnectionPool.getPoolStats();
        
        // Test session stickiness - get connection for current org
        let testResult = null;
        try {
          const connection = await orchestrator.mcpConnectionPool.getConnectionForOrg(req.orgId);
          testResult = {
            orgId: req.orgId,
            assignedConnectionId: connection.id,
            sessionSticky: true,
            tested: true
          };
        } catch (testError) {
          testResult = { 
            error: testError.message,
            tested: false
          };
        }

        res.json({
          success: true,
          data: {
            poolStatus: 'available',
            poolStats,
            testResult,
            timestamp: new Date().toISOString()
          }
        });

      } catch (error) {
        res.status(500).json({
          success: false,
          error: error.message,
          timestamp: new Date().toISOString()
        });
      }
    })
  );

  return router;
}