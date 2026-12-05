/**
 * App Builder Platform API Routes
 *
 * Endpoints for the app creation guide and management.
 * Now powered by Claude Agent SDK for AI-assisted code generation.
 *
 * Note: WebSocket endpoint is mounted separately in the main routes
 * file to work with the Express-WS middleware.
 */

import express from 'express';

const router = express.Router();

// Track WebSocket connections for cleanup
const wsConnections = new Map(); // sessionId -> Set<ws>

// ============================================================================
// Guide Session Endpoints
// ============================================================================

/**
 * POST /api/isv/guide/start
 *
 * Start a new ISV guide session
 *
 * Request body:
 * {
 *   "namespace": "optional-namespace"
 * }
 *
 * Response:
 * {
 *   "success": true,
 *   "sessionId": "isv_guide_xxx",
 *   "currentStep": { ... },
 *   "totalSteps": 5
 * }
 */
router.post('/guide/start', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const userId = req.headers['x-user-id'] || req.body.userId || 'anonymous';
    const organizationId = req.headers['x-org-id'] || req.body.organizationId;

    const result = await orchestrator.isvServices.guideService.startSession(
      userId,
      organizationId,
      { namespace: req.body.namespace }
    );

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Error starting ISV guide session:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/isv/guide/start-extend/:appId
 *
 * Start a guide session to extend an existing app
 * Pre-populates session with existing app artifacts
 *
 * Request body:
 * {
 *   "startStep": 3  // Optional, defaults to step 3 (Questions)
 * }
 *
 * Response:
 * {
 *   "success": true,
 *   "sessionId": "isv_guide_xxx",
 *   "currentStep": { ... },
 *   "extendingFrom": { appId, version, name },
 *   "existingArtifacts": { intentsCount, recipesCount }
 * }
 */
router.post('/guide/start-extend/:appId', async (req, res) => {
  try {
    const { appId } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const userId = req.headers['x-user-id'] || req.body.userId || 'anonymous';
    const organizationId = req.headers['x-org-id'] || req.body.organizationId;
    const startStep = req.body.startStep || 3; // Default to Questions step

    const result = await orchestrator.isvServices.guideService.startExtendSession(
      userId,
      organizationId,
      appId,
      { startStep }
    );

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Error starting extend session:', error);
    const status = error.message.includes('not found') ? 404 :
                   error.message.includes('only extend your own') ? 403 : 500;
    return res.status(status).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/isv/guide/:sessionId/state
 *
 * Get current guide session state
 */
router.get('/guide/:sessionId/state', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const session = await orchestrator.isvServices.guideService.getSession(sessionId);
    const steps = orchestrator.isvServices.guideService.getStepDefinitions();

    return res.json({
      success: true,
      session: {
        id: session.id,
        currentStep: session.currentStep,
        status: session.status,
        inputs: session.inputs,
        artifacts: session.artifacts,
        suggestions: session.suggestions,
        app: session.app,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt
      },
      currentStepDefinition: steps[session.currentStep - 1],
      steps
    });

  } catch (error) {
    console.error('Error getting guide session:', error);
    return res.status(error.message.includes('not found') ? 404 : 500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/isv/guide/:sessionId/step
 *
 * Submit NLS input for current step
 *
 * Request body:
 * {
 *   "input": "Natural language description for this step"
 * }
 */
router.post('/guide/:sessionId/step', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { input } = req.body;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    if (!input) {
      return res.status(400).json({
        success: false,
        error: 'input is required'
      });
    }

    const result = await orchestrator.isvServices.guideService.processStep(sessionId, input);

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Error processing guide step:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/isv/guide/:sessionId/next
 *
 * Advance to next step
 */
router.post('/guide/:sessionId/next', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const result = await orchestrator.isvServices.guideService.nextStep(sessionId);

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Error advancing guide step:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/isv/guide/:sessionId/previous
 *
 * Go back to previous step
 */
router.post('/guide/:sessionId/previous', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const result = await orchestrator.isvServices.guideService.previousStep(sessionId);

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Error going to previous step:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/isv/guide/:sessionId/validate
 *
 * Validate generated artifacts
 */
router.post('/guide/:sessionId/validate', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const validation = await orchestrator.isvServices.guideService.validate(sessionId);

    return res.json({
      success: true,
      validation
    });

  } catch (error) {
    console.error('Error validating guide artifacts:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/isv/guide/:sessionId/test
 *
 * Test a query in sandbox mode
 *
 * Request body:
 * {
 *   "query": "Show me compliance gaps"
 * }
 */
router.post('/guide/:sessionId/test', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { query } = req.body;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    if (!query) {
      return res.status(400).json({
        success: false,
        error: 'query is required'
      });
    }

    const result = await orchestrator.isvServices.guideService.testInSandbox(sessionId, query);

    return res.json({
      success: true,
      result
    });

  } catch (error) {
    console.error('Error testing in sandbox:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/isv/guide/:sessionId/deploy
 *
 * Deploy the ISV app
 */
router.post('/guide/:sessionId/deploy', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const deployment = await orchestrator.isvServices.guideService.deploy(sessionId);

    return res.json({
      success: true,
      deployment
    });

  } catch (error) {
    console.error('Error deploying ISV app:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/isv/guide/sessions
 *
 * List guide sessions for current user
 */
router.get('/guide/sessions', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const userId = req.headers['x-user-id'] || req.query.userId;

    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'userId is required (header x-user-id or query param)'
      });
    }

    const sessions = await orchestrator.isvServices.guideService.listSessions(userId);

    return res.json({
      success: true,
      sessions
    });

  } catch (error) {
    console.error('Error listing guide sessions:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * DELETE /api/isv/guide/:sessionId
 *
 * Delete a guide session
 */
router.delete('/guide/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const userId = req.headers['x-user-id'] || req.body.userId;

    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'userId is required'
      });
    }

    const result = await orchestrator.isvServices.guideService.deleteSession(sessionId, userId);

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Error deleting guide session:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ============================================================================
// App Management Endpoints
// ============================================================================

/**
 * GET /api/isv/apps
 *
 * List ISV apps AND system apps from config
 * Query params:
 *   - includeSystem=true (default) - include system apps from config/apps
 *   - userId - filter by user ID
 */
router.get('/apps', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;
    const includeSystem = req.query.includeSystem !== 'false';
    const allApps = [];

    // 1. Get ISV-created apps from registry (if available)
    if (orchestrator?.isvServices?.registry) {
      const userId = req.headers['x-user-id'] || req.query.userId;
      const namespace = req.query.namespace;
      const status = req.query.status;

      const isvApps = await orchestrator.isvServices.registry.listApps({
        userId,
        namespace,
        status,
        limit: parseInt(req.query.limit) || 50,
        offset: parseInt(req.query.offset) || 0
      });

      allApps.push(...isvApps.map(app => ({
        appId: app.appId,
        name: app.name,
        namespace: app.namespace,
        version: app.version,
        status: app.status,
        description: app.motif?.description,
        capabilities: app.motif?.capabilities,
        intents: app.intents,
        recipes: app.recipes,
        createdAt: app.createdAt,
        updatedAt: app.updatedAt,
        stats: app.stats,
        isSystem: false
      })));
    }

    // 2. Get system apps from config/apps directory
    if (includeSystem) {
      const fs = await import('fs/promises');
      const path = await import('path');
      const configPath = path.join(process.cwd(), 'src/services/metadata-analytics/config/apps');

      try {
        const appDirs = await fs.readdir(configPath, { withFileTypes: true });

        for (const dir of appDirs) {
          if (!dir.isDirectory()) continue;

          const motifPath = path.join(configPath, dir.name, 'motif.json');
          const intentsPath = path.join(configPath, dir.name, 'intents.json');
          const recipesPath = path.join(configPath, dir.name, 'recipes');

          try {
            const motifData = await fs.readFile(motifPath, 'utf-8');
            const motif = JSON.parse(motifData);

            // Load intents if exists
            let intents = null;
            try {
              const intentsData = await fs.readFile(intentsPath, 'utf-8');
              intents = JSON.parse(intentsData);
            } catch (e) { /* no intents file */ }

            // Count recipes if exists
            let recipeCount = 0;
            try {
              const recipeFiles = await fs.readdir(recipesPath);
              recipeCount = recipeFiles.filter(f => f.endsWith('.json')).length;
            } catch (e) { /* no recipes dir */ }

            allApps.push({
              appId: motif.appId || dir.name,
              name: motif.name || dir.name,
              namespace: 'system',
              version: motif.version || '1.0.0',
              status: 'published',
              description: motif.description,
              capabilities: motif.capabilities,
              intents: intents,
              recipes: { length: recipeCount },
              isSystem: true,
              configPath: dir.name
            });
          } catch (e) {
            // Skip apps without valid motif.json
          }
        }
      } catch (e) {
        console.warn('Could not read system apps:', e.message);
      }
    }

    return res.json({
      success: true,
      apps: allApps
    });

  } catch (error) {
    console.error('Error listing apps:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/isv/apps/:appId
 *
 * Get app details
 */
router.get('/apps/:appId', async (req, res) => {
  try {
    const { appId } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.registry) {
      return res.status(503).json({
        success: false,
        error: 'ISV Registry not initialized'
      });
    }

    const app = await orchestrator.isvServices.registry.getApp(appId);

    if (!app) {
      return res.status(404).json({
        success: false,
        error: 'App not found'
      });
    }

    return res.json({
      success: true,
      app
    });

  } catch (error) {
    console.error('Error getting ISV app:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * DELETE /api/isv/apps/:appId
 *
 * Delete an app
 */
router.delete('/apps/:appId', async (req, res) => {
  try {
    const { appId } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.registry) {
      return res.status(503).json({
        success: false,
        error: 'ISV Registry not initialized'
      });
    }

    const userId = req.headers['x-user-id'] || req.body.userId;

    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'userId is required'
      });
    }

    const result = await orchestrator.isvServices.registry.deleteApp(appId, userId);

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Error deleting ISV app:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * PUT /api/isv/apps/:appId/status
 *
 * Update app status
 *
 * Request body:
 * {
 *   "status": "published" | "draft" | "deprecated" | "archived"
 * }
 */
router.put('/apps/:appId/status', async (req, res) => {
  try {
    const { appId } = req.params;
    const { status } = req.body;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.registry) {
      return res.status(503).json({
        success: false,
        error: 'ISV Registry not initialized'
      });
    }

    const userId = req.headers['x-user-id'] || req.body.userId;

    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'userId is required'
      });
    }

    if (!status) {
      return res.status(400).json({
        success: false,
        error: 'status is required'
      });
    }

    const result = await orchestrator.isvServices.registry.updateStatus(appId, status, userId);

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Error updating ISV app status:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/isv/apps/:appId/versions
 *
 * Get app version history
 */
router.get('/apps/:appId/versions', async (req, res) => {
  try {
    const { appId } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.registry) {
      return res.status(503).json({
        success: false,
        error: 'ISV Registry not initialized'
      });
    }

    const versions = await orchestrator.isvServices.registry.getVersionHistory(
      appId,
      parseInt(req.query.limit) || 10
    );

    return res.json({
      success: true,
      versions
    });

  } catch (error) {
    console.error('Error getting ISV app versions:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/isv/apps/:appId/restore/:version
 *
 * Restore a previous version
 */
router.post('/apps/:appId/restore/:version', async (req, res) => {
  try {
    const { appId, version } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.registry) {
      return res.status(503).json({
        success: false,
        error: 'ISV Registry not initialized'
      });
    }

    const userId = req.headers['x-user-id'] || req.body.userId;

    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'userId is required'
      });
    }

    const result = await orchestrator.isvServices.registry.restoreVersion(appId, version, userId);

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Error restoring ISV app version:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ============================================================================
// Sandbox Testing Endpoints
// ============================================================================

/**
 * POST /api/isv/sandbox/test
 *
 * Test artifacts in sandbox without deploying
 *
 * Request body:
 * {
 *   "query": "Show me compliance gaps",
 *   "appContext": {
 *     "motif": {...},
 *     "intents": {...},
 *     "recipes": [...],
 *     "dataMapping": {...}
 *   }
 * }
 */
router.post('/sandbox/test', async (req, res) => {
  try {
    const { query, appContext } = req.body;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.sandbox) {
      return res.status(503).json({
        success: false,
        error: 'ISV Sandbox not initialized'
      });
    }

    if (!query || !appContext) {
      return res.status(400).json({
        success: false,
        error: 'query and appContext are required'
      });
    }

    const result = await orchestrator.isvServices.sandbox.executeQuery(query, appContext, {
      userId: req.headers['x-user-id'],
      useMockData: req.body.useMockData !== false
    });

    return res.json({
      success: true,
      result
    });

  } catch (error) {
    console.error('Error testing in sandbox:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/isv/sandbox/validate
 *
 * Validate app artifacts
 *
 * Request body:
 * {
 *   "appContext": {
 *     "motif": {...},
 *     "intents": {...},
 *     "recipes": [...],
 *     "dataMapping": {...}
 *   }
 * }
 */
router.post('/sandbox/validate', async (req, res) => {
  try {
    const { appContext } = req.body;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.sandbox) {
      return res.status(503).json({
        success: false,
        error: 'ISV Sandbox not initialized'
      });
    }

    if (!appContext) {
      return res.status(400).json({
        success: false,
        error: 'appContext is required'
      });
    }

    const validation = await orchestrator.isvServices.sandbox.validateApp(appContext);

    return res.json({
      success: true,
      validation
    });

  } catch (error) {
    console.error('Error validating in sandbox:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/isv/sandbox/test-suite
 *
 * Run test suite against app
 *
 * Request body:
 * {
 *   "appContext": {...},
 *   "testQueries": ["query1", "query2"] // optional
 * }
 */
router.post('/sandbox/test-suite', async (req, res) => {
  try {
    const { appContext, testQueries } = req.body;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.sandbox) {
      return res.status(503).json({
        success: false,
        error: 'ISV Sandbox not initialized'
      });
    }

    if (!appContext) {
      return res.status(400).json({
        success: false,
        error: 'appContext is required'
      });
    }

    const results = await orchestrator.isvServices.sandbox.runTestSuite(appContext, testQueries || []);

    return res.json({
      success: true,
      ...results
    });

  } catch (error) {
    console.error('Error running test suite:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ============================================================================
// Step Definitions Endpoint
// ============================================================================

/**
 * GET /api/isv/guide/steps
 *
 * Get all step definitions for the guide
 */
router.get('/guide/steps', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const steps = orchestrator.isvServices.guideService.getStepDefinitions();

    return res.json({
      success: true,
      steps
    });

  } catch (error) {
    console.error('Error getting step definitions:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ============================================================================
// Intent Mode Management Endpoints
// ============================================================================

/**
 * GET /api/isv/intent-modes
 *
 * Get available intent modes with descriptions
 */
router.get('/intent-modes', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const modes = orchestrator.isvServices.guideService.getAvailableIntentModes();

    return res.json({
      success: true,
      ...modes
    });

  } catch (error) {
    console.error('Error getting intent modes:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/isv/guide/:sessionId/intent-mode
 *
 * Get current intent mode configuration for a session
 */
router.get('/guide/:sessionId/intent-mode', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    const config = await orchestrator.isvServices.guideService.getIntentModeConfig(sessionId);

    return res.json({
      success: true,
      intentModeConfig: config
    });

  } catch (error) {
    console.error('Error getting intent mode config:', error);
    return res.status(error.message.includes('not found') ? 404 : 500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * PUT /api/isv/guide/:sessionId/intent-mode
 *
 * Set target intent modes for the app being built
 *
 * Request body:
 * {
 *   "modes": ["default", "acquisition", "homogeneous"]
 * }
 */
router.put('/guide/:sessionId/intent-mode', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { modes } = req.body;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    if (!modes || !Array.isArray(modes)) {
      return res.status(400).json({
        success: false,
        error: 'modes array is required'
      });
    }

    const result = await orchestrator.isvServices.guideService.setTargetIntentModes(sessionId, modes);

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Error setting intent modes:', error);
    return res.status(error.message.includes('not found') ? 404 : 500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/isv/guide/:sessionId/mode-recipe
 *
 * Add a mode-specific recipe for an intent
 *
 * Request body:
 * {
 *   "intentId": "myapp:summary",
 *   "mode": "acquisition",
 *   "recipeSpec": {
 *     "description": "Acquisition-aware summary with legacy field handling",
 *     "steps": [...] // Optional: override steps
 *   }
 * }
 */
router.post('/guide/:sessionId/mode-recipe', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { intentId, mode, recipeSpec } = req.body;
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator?.isvServices?.guideService) {
      return res.status(503).json({
        success: false,
        error: 'ISV Guide Service not initialized'
      });
    }

    if (!intentId || !mode) {
      return res.status(400).json({
        success: false,
        error: 'intentId and mode are required'
      });
    }

    const result = await orchestrator.isvServices.guideService.addModeSpecificRecipe(
      sessionId,
      intentId,
      mode,
      recipeSpec || {}
    );

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Error adding mode-specific recipe:', error);
    return res.status(error.message.includes('not found') ? 404 : 500).json({
      success: false,
      error: error.message
    });
  }
});

// ============================================================================
// WebSocket Configuration Helper
// ============================================================================

/**
 * Configure WebSocket route for real-time activity streaming
 *
 * This should be called after express-ws is initialized:
 *   const expressWs = require('express-ws')(app);
 *   configureWebSocket(app, orchestrator);
 *
 * @param {object} app - Express app with express-ws
 * @param {object} orchestrator - ServientOrchestrator instance
 */
export function configureWebSocket(app, orchestrator) {
  if (!app.ws) {
    console.warn('express-ws not configured, WebSocket endpoint will not be available');
    return;
  }

  app.ws('/api/isv/guide/:sessionId/activity', (ws, req) => {
    const { sessionId } = req.params;

    console.log(`WebSocket connected for session: ${sessionId}`);

    // Track connection
    if (!wsConnections.has(sessionId)) {
      wsConnections.set(sessionId, new Set());
    }
    wsConnections.get(sessionId).add(ws);

    // Register with guide service for activity broadcasts
    if (orchestrator?.isvServices?.guideService) {
      orchestrator.isvServices.guideService.registerWebSocket(sessionId, ws);
    }

    // Send welcome message
    ws.send(JSON.stringify({
      type: 'connected',
      sessionId,
      timestamp: new Date().toISOString(),
      message: 'Real-time activity stream connected'
    }));

    // Handle incoming messages (client can send pings)
    ws.on('message', (msg) => {
      try {
        const data = JSON.parse(msg);
        if (data.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
        }
      } catch (e) {
        // Ignore invalid messages
      }
    });

    // Handle close
    ws.on('close', () => {
      console.log(`WebSocket disconnected for session: ${sessionId}`);

      // Remove from tracking
      const connections = wsConnections.get(sessionId);
      if (connections) {
        connections.delete(ws);
        if (connections.size === 0) {
          wsConnections.delete(sessionId);
        }
      }

      // Unregister from guide service
      if (orchestrator?.isvServices?.guideService) {
        orchestrator.isvServices.guideService.unregisterWebSocket(sessionId, ws);
      }
    });

    // Handle errors
    ws.on('error', (error) => {
      console.error(`WebSocket error for session ${sessionId}:`, error.message);
    });
  });

  console.log('WebSocket endpoint configured: /api/isv/guide/:sessionId/activity');
}

/**
 * Broadcast activity to all connections for a session
 */
export function broadcastToSession(sessionId, data) {
  const connections = wsConnections.get(sessionId);
  if (connections) {
    const message = JSON.stringify(data);
    for (const ws of connections) {
      try {
        if (ws.readyState === 1) { // WebSocket.OPEN
          ws.send(message);
        }
      } catch (error) {
        console.warn(`Failed to broadcast to session ${sessionId}:`, error.message);
      }
    }
  }
}

export default router;
