// api/routes/github-impact.js
// GitHub Impact Agent API Routes

import express from 'express';
import { Logger } from '../../utils/logger.js';

const logger = new Logger('GitHubImpactAPI');
const router = express.Router();

/**
 * GET /api/github-impact/health
 * Health check for GitHub Impact Agent
 */
router.get('/health', async (req, res) => {
  try {
    const githubImpactService = req.app.locals.orchestrator.githubImpactAgentService;

    if (!githubImpactService) {
      return res.status(503).json({
        status: 'unavailable',
        error: 'GitHub Impact Agent service not initialized'
      });
    }

    const health = githubImpactService.getHealth();
    res.json(health);

  } catch (error) {
    logger.error('Health check failed:', error);
    res.status(500).json({
      status: 'error',
      error: error.message
    });
  }
});

/**
 * POST /api/github-impact/query
 * Query the metadata agent with natural language
 */
router.post('/query', async (req, res) => {
  try {
    const { query, context } = req.body;

    if (!query) {
      return res.status(400).json({
        success: false,
        error: 'Query is required'
      });
    }

    const githubImpactService = req.app.locals.orchestrator.githubImpactAgentService;

    if (!githubImpactService) {
      return res.status(503).json({
        success: false,
        error: 'GitHub Impact Agent service not available'
      });
    }

    // Add user context from JWT if available
    const sessionContext = {
      ...context,
      userId: req.user?.user_id,
      orgId: req.orgContext?.orgId || context?.org
    };

    const result = await githubImpactService.handleQuery(query, sessionContext);
    res.json(result);

  } catch (error) {
    logger.error('Query failed:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/github-impact/changes/:org
 * Get recent changes for an organization
 */
router.get('/changes/:org', async (req, res) => {
  try {
    const { org } = req.params;
    const hoursAgo = parseInt(req.query.hoursAgo) || 24;

    const githubImpactService = req.app.locals.orchestrator.githubImpactAgentService;

    if (!githubImpactService) {
      return res.status(503).json({
        success: false,
        error: 'GitHub Impact Agent service not available'
      });
    }

    const result = await githubImpactService.toolGetRecentChanges({
      org,
      hoursAgo
    });

    res.json(result);

  } catch (error) {
    logger.error('Get changes failed:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/github-impact/blast-radius
 * Compute blast radius for a metadata component
 */
router.post('/blast-radius', async (req, res) => {
  try {
    const { metadataId, org, maxDepth } = req.body;

    if (!metadataId || !org) {
      return res.status(400).json({
        success: false,
        error: 'metadataId and org are required'
      });
    }

    const githubImpactService = req.app.locals.orchestrator.githubImpactAgentService;

    if (!githubImpactService) {
      return res.status(503).json({
        success: false,
        error: 'GitHub Impact Agent service not available'
      });
    }

    const result = await githubImpactService.toolComputeBlastRadius({
      metadataId,
      org,
      maxDepth: maxDepth || 2
    });

    res.json(result);

  } catch (error) {
    logger.error('Blast radius computation failed:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/github-impact/compare-snapshots
 * Compare two GitHub snapshots
 */
router.post('/compare-snapshots', async (req, res) => {
  try {
    const { customer, org, fromDate, toDate } = req.body;

    if (!customer || !org || !fromDate || !toDate) {
      return res.status(400).json({
        success: false,
        error: 'customer, org, fromDate, and toDate are required'
      });
    }

    const githubImpactService = req.app.locals.orchestrator.githubImpactAgentService;

    if (!githubImpactService) {
      return res.status(503).json({
        success: false,
        error: 'GitHub Impact Agent service not available'
      });
    }

    const result = await githubImpactService.toolCompareSnapshots({
      customer,
      org,
      fromDate,
      toDate
    });

    res.json(result);

  } catch (error) {
    logger.error('Snapshot comparison failed:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/github-impact/score-risk
 * Score risk for a metadata change
 */
router.post('/score-risk', async (req, res) => {
  try {
    const { changeId, blastRadius } = req.body;

    if (!changeId) {
      return res.status(400).json({
        success: false,
        error: 'changeId is required'
      });
    }

    const githubImpactService = req.app.locals.orchestrator.githubImpactAgentService;

    if (!githubImpactService) {
      return res.status(503).json({
        success: false,
        error: 'GitHub Impact Agent service not available'
      });
    }

    const result = await githubImpactService.toolScoreRisk({
      changeId,
      blastRadius
    });

    res.json(result);

  } catch (error) {
    logger.error('Risk scoring failed:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/github-impact/generate-remediation
 * Generate remediation recommendations
 */
router.post('/generate-remediation', async (req, res) => {
  try {
    const { changeId, impactAnalysisId } = req.body;

    if (!changeId) {
      return res.status(400).json({
        success: false,
        error: 'changeId is required'
      });
    }

    const githubImpactService = req.app.locals.orchestrator.githubImpactAgentService;

    if (!githubImpactService) {
      return res.status(503).json({
        success: false,
        error: 'GitHub Impact Agent service not available'
      });
    }

    const result = await githubImpactService.toolGenerateRemediation({
      changeId,
      impactAnalysisId
    });

    res.json(result);

  } catch (error) {
    logger.error('Remediation generation failed:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/github-impact/execute-aql
 * Execute custom AQL query (admin only)
 */
router.post('/execute-aql', async (req, res) => {
  try {
    // Check if user has admin permissions
    if (req.user?.role !== 'admin' && req.user?.role !== 'platform_admin') {
      return res.status(403).json({
        success: false,
        error: 'Admin access required'
      });
    }

    const { query, bindVars } = req.body;

    if (!query) {
      return res.status(400).json({
        success: false,
        error: 'query is required'
      });
    }

    const githubImpactService = req.app.locals.orchestrator.githubImpactAgentService;

    if (!githubImpactService) {
      return res.status(503).json({
        success: false,
        error: 'GitHub Impact Agent service not available'
      });
    }

    const result = await githubImpactService.toolExecuteAQL({
      query,
      bindVars: bindVars || {}
    });

    res.json(result);

  } catch (error) {
    logger.error('AQL execution failed:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

export default router;
