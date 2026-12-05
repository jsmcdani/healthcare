/**
 * Capability Graph API Routes
 * Endpoints for permission normalization and capability graph analysis
 */

import { Router } from 'express';
import CapabilityGraphService from '../../services/CapabilityGraphService.js';

export default function capabilityGraphRoutes(orchestrator, eventSystem) {
    const router = Router();

/**
 * POST /api/capability-graph/initialize
 * Initialize capability graph collections
 */
router.post('/initialize', async (req, res) => {
    try {
        const orgId = req.headers['x-org-id'] || req.body.orgId;
        if (!orgId) {
            return res.status(400).json({
                success: false,
                error: 'Missing orgId'
            });
        }

        const context = {
            db: req.app.locals.db,
            redis: req.app.locals.redis,
            orgId: orgId
        };

        const service = new CapabilityGraphService(context);
        await service.initialize();

        res.json({
            success: true,
            message: 'Capability graph collections initialized'
        });

    } catch (error) {
        console.error('❌ Initialize capability graph error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * POST /api/capability-graph/user/:userId/build
 * Build capability graph for a specific user
 */
router.post('/user/:userId/build', async (req, res) => {
    try {
        const { userId } = req.params;
        const { userData } = req.body;
        const orgId = req.headers['x-org-id'] || req.body.orgId;

        if (!orgId) {
            return res.status(400).json({
                success: false,
                error: 'Missing orgId'
            });
        }

        if (!userData) {
            return res.status(400).json({
                success: false,
                error: 'Missing userData (profile, permissionSets)'
            });
        }

        const context = {
            db: req.app.locals.db,
            redis: req.app.locals.redis,
            orgId: orgId
        };

        const service = new CapabilityGraphService(context);
        const result = await service.buildUserCapabilityGraph(userId, userData);

        res.json({
            success: true,
            data: result
        });

    } catch (error) {
        console.error('❌ Build user capability graph error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * GET /api/capability-graph/user/:userId
 * Get capability graph for a user
 */
router.get('/user/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const orgId = req.headers['x-org-id'];

        if (!orgId) {
            return res.status(400).json({
                success: false,
                error: 'Missing orgId header'
            });
        }

        const context = {
            db: req.app.locals.db,
            redis: req.app.locals.redis,
            orgId: orgId
        };

        const service = new CapabilityGraphService(context);
        const capabilities = await service.getUserCapabilities(userId);

        if (!capabilities) {
            return res.status(404).json({
                success: false,
                error: 'User capability graph not found'
            });
        }

        res.json({
            success: true,
            data: capabilities
        });

    } catch (error) {
        console.error('❌ Get user capabilities error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * POST /api/capability-graph/profile/:profileId/baseline
 * Build baseline for a profile
 */
router.post('/profile/:profileId/baseline', async (req, res) => {
    try {
        const { profileId } = req.params;
        const orgId = req.headers['x-org-id'] || req.body.orgId;

        if (!orgId) {
            return res.status(400).json({
                success: false,
                error: 'Missing orgId'
            });
        }

        const context = {
            db: req.app.locals.db,
            redis: req.app.locals.redis,
            orgId: orgId
        };

        const service = new CapabilityGraphService(context);
        const baseline = await service.buildProfileBaseline(profileId);

        res.json({
            success: true,
            data: baseline
        });

    } catch (error) {
        console.error('❌ Build profile baseline error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * GET /api/capability-graph/profile/:profileId/baseline
 * Get profile baseline
 */
router.get('/profile/:profileId/baseline', async (req, res) => {
    try {
        const { profileId } = req.params;
        const orgId = req.headers['x-org-id'];

        if (!orgId) {
            return res.status(400).json({
                success: false,
                error: 'Missing orgId header'
            });
        }

        const context = {
            db: req.app.locals.db,
            redis: req.app.locals.redis,
            orgId: orgId
        };

        const service = new CapabilityGraphService(context);
        const baseline = await service.getProfileBaseline(profileId);

        if (!baseline) {
            return res.status(404).json({
                success: false,
                error: 'Profile baseline not found'
            });
        }

        res.json({
            success: true,
            data: baseline
        });

    } catch (error) {
        console.error('❌ Get profile baseline error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * GET /api/capability-graph/profile/:profileId/drift
 * Find users with drift from profile baseline
 */
router.get('/profile/:profileId/drift', async (req, res) => {
    try {
        const { profileId } = req.params;
        const { minDriftRate = 0.1 } = req.query;
        const orgId = req.headers['x-org-id'];

        if (!orgId) {
            return res.status(400).json({
                success: false,
                error: 'Missing orgId header'
            });
        }

        const context = {
            db: req.app.locals.db,
            redis: req.app.locals.redis,
            orgId: orgId
        };

        const service = new CapabilityGraphService(context);
        const driftUsers = await service.findUsersWithDrift(profileId, parseFloat(minDriftRate));

        res.json({
            success: true,
            data: {
                profileId,
                driftUserCount: driftUsers.length,
                driftUsers
            }
        });

    } catch (error) {
        console.error('❌ Find drift users error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * POST /api/capability-graph/normalize
 * Normalize permissions to capability keys (utility endpoint)
 */
router.post('/normalize', async (req, res) => {
    try {
        const { type, data } = req.body;
        const orgId = req.headers['x-org-id'] || req.body.orgId;

        if (!orgId || !type || !data) {
            return res.status(400).json({
                success: false,
                error: 'Missing required fields: orgId, type, data'
            });
        }

        const context = {
            db: req.app.locals.db,
            redis: req.app.locals.redis,
            orgId: orgId
        };

        const service = new CapabilityGraphService(context);
        let capabilities = [];

        switch (type) {
            case 'objectPermissions':
                capabilities = service.normalizeObjectPermissions(data);
                break;
            case 'fieldPermissions':
                capabilities = service.normalizeFieldPermissions(data);
                break;
            case 'systemPermissions':
                capabilities = service.normalizeSystemPermissions(data);
                break;
            case 'apexClass':
                capabilities = [service.normalizeApexClassAccess(data)];
                break;
            case 'tab':
                capabilities = [service.normalizeTabVisibility(data)];
                break;
            case 'app':
                capabilities = [service.normalizeAppVisibility(data)];
                break;
            case 'recordType':
                capabilities = [service.normalizeRecordTypeAccess(data)];
                break;
            default:
                return res.status(400).json({
                    success: false,
                    error: `Unknown permission type: ${type}`
                });
        }

        res.json({
            success: true,
            data: {
                type,
                capabilities,
                capabilityCount: capabilities.length
            }
        });

    } catch (error) {
        console.error('❌ Normalize permissions error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

    return router;
}
