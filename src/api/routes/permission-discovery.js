/**
 * Permission Discovery API Routes
 * Endpoints for ingesting permission data from Salesforce
 */

import { Router } from 'express';
import PermissionDiscoveryService from '../../services/PermissionDiscoveryService.js';
import PermissionNormalizationService from '../../services/PermissionNormalizationService.js';

export default function permissionDiscoveryRoutes(orchestrator, eventSystem) {
    const router = Router();

    /**
     * POST /api/permission-discovery/discover
     * Discover all permissions for an org
     */
    router.post('/permission-discovery/discover', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'] || req.body.orgId;
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId' });
            }

            if (!orchestrator.permissionDiscoveryService) {
                return res.status(503).json({
                    success: false,
                    error: 'PermissionDiscoveryService is not available'
                });
            }

            const summary = await orchestrator.permissionDiscoveryService.discoverAllPermissions(
                orgId,
                { skipCache: req.body.skipCache || false }
            );

            res.json({ success: true, data: summary });

        } catch (error) {
            console.error('❌ Permission discovery error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * POST /api/permission-discovery/normalize
     * Normalize permissions into capabilities and create graph edges
     */
    router.post('/permission-discovery/normalize', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'] || req.body.orgId;
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId' });
            }

            // Create service with context (orgId-specific)
            const context = {
                db: orchestrator.arango.db,
                redis: orchestrator.redisClient,
                orgId: orgId
            };

            const service = new PermissionNormalizationService(context);
            const result = await service.normalizePermissions(orgId);

            res.json({ success: true, data: result });

        } catch (error) {
            console.error('❌ Permission normalization error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * GET /api/permission-discovery/summary
     * Get cached discovery summary
     */
    router.get('/permission-discovery/summary', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'];
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId header' });
            }

            if (!orchestrator.salesforceService || !orchestrator.salesforceService.multiOrgService) {
                return res.status(500).json({ success: false, error: 'Salesforce service not initialized' });
            }

            const conn = await orchestrator.salesforceService.multiOrgService.getConnection(orgId);

            const context = {
                conn: conn,
                db: orchestrator.arango.db,
                redis: orchestrator.redisClient,
                orgId: orgId
            };

            const service = new PermissionDiscoveryService(context);
            const summary = await service.getFromBusinessCache();

            if (!summary) {
                return res.status(404).json({ success: false, error: 'No cached discovery found. Run /discover first.' });
            }

            res.json({ success: true, data: summary });

        } catch (error) {
            console.error('❌ Get discovery summary error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    return router;
}
