/**
 * Permission Ingestion API Routes
 * Triggers scheduled ingestion of permission data into HAVEN Layer
 */

import { Router } from 'express';

export default function permissionIngestionRoutes(orchestrator, eventSystem) {
  const router = Router();

  /**
   * POST /api/permission-ingestion/ingest
   * Ingest all permission data into HAVEN Layer graph
   */
  router.post('/permission-ingestion/ingest', async (req, res) => {
    try {
      const orgId = req.headers['x-org-id'] || req.body.orgId;
      if (!orgId) {
        return res.status(400).json({ success: false, error: 'Missing orgId' });
      }

      if (!orchestrator.permissionIngestionService) {
        return res.status(503).json({
          success: false,
          error: 'PermissionIngestionService is not available'
        });
      }

      // Run permission ingestion
      const stats = await orchestrator.permissionIngestionService.ingestPermissions(
        orgId,
        { skipCache: req.body.skipCache || false }
      );

      res.json({
        success: true,
        data: stats,
        message: `Permission ingestion completed in ${stats.durationMs}ms`,
        timestamp: new Date().toISOString()
      });

    } catch (error) {
      console.error('❌ Permission ingestion error:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * GET /api/permission-ingestion/status
   * Get last ingestion status
   */
  router.get('/permission-ingestion/status', async (req, res) => {
    try {
      const orgId = req.headers['x-org-id'];
      if (!orgId) {
        return res.status(400).json({ success: false, error: 'Missing orgId header' });
      }

      // Get cached summary from Redis
      const cacheKey = `permission:ingestion:summary:${orgId}`;
      const cached = await orchestrator.redisClient.get(cacheKey);

      if (!cached) {
        return res.status(404).json({
          success: false,
          error: 'No ingestion data found. Run /ingest first.'
        });
      }

      const stats = JSON.parse(cached);

      res.json({
        success: true,
        data: stats,
        timestamp: new Date().toISOString()
      });

    } catch (error) {
      console.error('❌ Get ingestion status error:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  return router;
}
