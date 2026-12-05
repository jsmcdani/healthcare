// src/api/routes/metadata-analytics.js
/**
 * Metadata Analytics API Routes
 *
 * Provides endpoints for:
 * - Natural language query processing
 * - Direct recipe execution
 * - Intent and recipe discovery
 * - Health checks
 */

import { Router } from 'express';
import { getMetadataAnalytics } from '../../services/metadata-analytics/index.js';
import { asyncHandler } from '../middleware/error-handler.js';
import { Logger } from '../../utils/logger.js';

const logger = new Logger('MetadataAnalyticsRoutes');

export default function metadataAnalyticsRoutes(orchestrator, eventSystem) {
  const router = Router();
  const metadataAnalytics = getMetadataAnalytics();

  // Initialize the facade when routes are set up
  let initialized = false;

  async function ensureInitialized() {
    if (initialized) return;

    try {
      await metadataAnalytics.initialize({
        orchestrator,
        cache: orchestrator?.cache,  // Use CacheManager directly (has get/set/getJSON/setJSON)
        llmService: orchestrator?.llmService || orchestrator?.services?.llmService
      });
      initialized = true;
      logger.info('Metadata Analytics initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize Metadata Analytics:', error);
      throw error;
    }
  }

  /**
   * POST /api/analytics/query
   * Process a natural language query
   *
   * Body:
   * {
   *   query: string,      // Natural language query or slash command
   *   orgId: string,      // Salesforce org ID
   *   userId?: string,    // Optional user ID
   *   context?: object    // Additional context
   * }
   */
  router.post('/query', asyncHandler(async (req, res) => {
    await ensureInitialized();

    const { query, orgId, userId, context } = req.body;

    if (!query) {
      return res.status(400).json({
        success: false,
        error: 'Query is required'
      });
    }

    if (!orgId) {
      return res.status(400).json({
        success: false,
        error: 'orgId is required'
      });
    }

    const response = await metadataAnalytics.processQuery({
      query,
      orgId,
      userId,
      context
    });

    res.json(response);
  }));

  /**
   * POST /api/analytics/recipe/:recipeId
   * Execute a recipe directly
   *
   * Body:
   * {
   *   orgId: string,
   *   ...inputs
   * }
   */
  router.post('/recipe/:recipeId', asyncHandler(async (req, res) => {
    await ensureInitialized();

    const { recipeId } = req.params;
    const { orgId, userId, ...inputs } = req.body;

    if (!orgId) {
      return res.status(400).json({
        success: false,
        error: 'orgId is required'
      });
    }

    try {
      const result = await metadataAnalytics.executeRecipe(
        recipeId,
        inputs,
        orgId,
        userId
      );

      res.json({
        success: true,
        result
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        error: error.message
      });
    }
  }));

  /**
   * GET /api/analytics/intents
   * Get available intents for documentation/autocomplete
   */
  router.get('/intents', asyncHandler(async (req, res) => {
    await ensureInitialized();

    const intents = metadataAnalytics.getAvailableIntents();

    res.json({
      success: true,
      intents
    });
  }));

  /**
   * GET /api/analytics/recipes
   * Get available recipes
   */
  router.get('/recipes', asyncHandler(async (req, res) => {
    await ensureInitialized();

    const recipes = metadataAnalytics.getAvailableRecipes();

    res.json({
      success: true,
      recipes
    });
  }));

  /**
   * GET /api/analytics/health
   * Health check for metadata analytics subsystem
   */
  router.get('/health', asyncHandler(async (req, res) => {
    try {
      await ensureInitialized();
    } catch (error) {
      // Continue to return health status even if initialization failed
    }

    const health = await metadataAnalytics.healthCheck();

    res.json({
      success: true,
      health
    });
  }));

  /**
   * POST /api/analytics/classify
   * Debug endpoint - test semantic intent classification directly
   */
  router.post('/classify', asyncHandler(async (req, res) => {
    await ensureInitialized();

    const { query, orgId, debug } = req.body;

    if (!query || !orgId) {
      return res.status(400).json({
        success: false,
        error: 'query and orgId are required'
      });
    }

    // If debug mode, test MCP directly
    if (debug) {
      const { IntentClassificationSchema } = await import('../../schemas/IntentClassificationSchema.js');
      const { getConfigLoader } = await import('../../services/metadata-analytics/runtime/ConfigLoader.js');

      const configLoader = getConfigLoader();
      const intents = configLoader.getIntents();

      const intentCatalog = intents
        .filter(i => i.tier !== '4')
        .slice(0, 10)  // Limit for debugging
        .map(i => ({ id: i.id, description: i.description }));

      try {
        const mcpResult = await orchestrator.processRequest({
          action: 'llm/invoke',
          orgId,
          userId: 'debug',
          body: {
            systemPrompt: `Classify this query into an intent. Available: ${JSON.stringify(intentCatalog)}`,
            userPrompt: query,
            temperature: 0.1,
            maxTokens: 500,
            outputSchema: IntentClassificationSchema
          }
        });

        return res.json({
          success: true,
          debug: true,
          mcpResultKeys: Object.keys(mcpResult || {}),
          mcpResult: mcpResult,
          intentCount: intents.length
        });
      } catch (err) {
        return res.json({
          success: false,
          error: err.message,
          stack: err.stack
        });
      }
    }

    // Normal mode - use classifier
    const { getSemanticIntentClassifier } = await import('../../services/metadata-analytics/runtime/SemanticIntentClassifier.js');
    const classifier = getSemanticIntentClassifier();

    const context = {
      orgId,
      orchestrator,
      llmService: orchestrator?.llmService
    };

    const result = await classifier.classify(query, context);

    res.json({
      success: true,
      query,
      classification: result
    });
  }));

  /**
   * POST /api/analytics/ask
   * Direct AI reasoning - bypasses intent detection, always uses ReAct
   *
   * Body:
   * {
   *   question: string,    // Open-ended question
   *   orgId: string,       // Salesforce org ID
   *   context?: object     // Additional context
   * }
   */
  router.post('/ask', asyncHandler(async (req, res) => {
    await ensureInitialized();

    const { question, orgId, context } = req.body;

    if (!question) {
      return res.status(400).json({
        success: false,
        error: 'Question is required'
      });
    }

    if (!orgId) {
      return res.status(400).json({
        success: false,
        error: 'orgId is required'
      });
    }

    // Force ReAct execution
    const response = await metadataAnalytics.processQuery({
      query: question,
      orgId,
      context,
      forceReAct: true
    });

    res.json(response);
  }));

  /**
   * POST /api/analytics/chat
   * Conversational interface with context memory
   *
   * Body:
   * {
   *   message: string,       // User message
   *   orgId: string,         // Salesforce org ID
   *   sessionId?: string,    // Session ID for conversation continuity
   *   history?: array        // Previous messages [{role, content}]
   * }
   */
  router.post('/chat', asyncHandler(async (req, res) => {
    await ensureInitialized();

    const { message, orgId, sessionId, history } = req.body;

    if (!message) {
      return res.status(400).json({
        success: false,
        error: 'Message is required'
      });
    }

    if (!orgId) {
      return res.status(400).json({
        success: false,
        error: 'orgId is required'
      });
    }

    const response = await metadataAnalytics.chat({
      message,
      orgId,
      sessionId,
      history
    });

    res.json(response);
  }));

  /**
   * GET /api/analytics/tools
   * List available tools for AI reasoning
   */
  router.get('/tools', asyncHandler(async (req, res) => {
    await ensureInitialized();

    const tools = metadataAnalytics.getAvailableTools();

    res.json({
      success: true,
      tools
    });
  }));

  /**
   * GET /api/analytics/capabilities
   * Full capabilities overview - intents, recipes, tools
   */
  router.get('/capabilities', asyncHandler(async (req, res) => {
    await ensureInitialized();

    const capabilities = {
      intents: metadataAnalytics.getAvailableIntents(),
      recipes: metadataAnalytics.getAvailableRecipes(),
      tools: metadataAnalytics.getAvailableTools(),
      modes: {
        static: 'Fast execution using predefined DAG recipes',
        react: 'AI-controlled dynamic reasoning using ReAct pattern'
      },
      endpoints: {
        query: 'POST /api/analytics/query - Smart routing (static or AI)',
        ask: 'POST /api/analytics/ask - Always uses AI reasoning',
        chat: 'POST /api/analytics/chat - Conversational with memory',
        recipe: 'POST /api/analytics/recipe/:id - Direct recipe execution'
      }
    };

    res.json({
      success: true,
      capabilities
    });
  }));

  /**
   * POST /api/analytics/pulse
   * Get org pulse metrics - INTELLIGENT metrics for personas
   */
  router.post('/pulse', asyncHandler(async (req, res) => {
    const { orgId } = req.body;

    if (!orgId) {
      return res.status(400).json({ success: false, error: 'orgId is required' });
    }

    const startTime = Date.now();
    const arango = orchestrator?.arango;

    if (!arango) {
      return res.json({
        success: true,
        orgId,
        metrics: {},
        duration: Date.now() - startTime,
        error: 'Database not available'
      });
    }

    const db = arango.db;
    const metrics = {};

    // Helper to safely count collection
    const countCollection = async (name) => {
      try {
        const exists = await db.collection(name).exists();
        if (exists) {
          const result = await db.collection(name).count();
          return result.count;
        }
      } catch (e) { }
      return 0;
    };

    // Helper to run AQL safely
    const runAQL = async (query, bindVars = {}) => {
      try {
        const cursor = await db.query(query, bindVars);
        return await cursor.all();
      } catch (e) {
        return [];
      }
    };

    // === BASIC COUNTS (fast) ===
    const [workflowCount, flowCount, apexCount, triggerCount, profileCount, permsetCount, validationCount] = await Promise.all([
      countCollection(`org_${orgId}_workflow_rules`),
      countCollection(`org_${orgId}_flows`),
      countCollection(`org_${orgId}_apex_classes`),
      countCollection(`org_${orgId}_apex_triggers`),
      countCollection(`org_${orgId}_profiles`),
      countCollection(`org_${orgId}_permission_sets`),
      countCollection(`org_${orgId}_validation_rules`)
    ]);

    metrics.workflowCount = workflowCount;
    metrics.flowCount = flowCount;
    metrics.apexCount = apexCount;
    metrics.triggerCount = triggerCount;
    metrics.profileCount = profileCount;
    metrics.permsetCount = permsetCount;
    metrics.validationCount = validationCount;
    metrics.automationCount = workflowCount + flowCount;

    // === INTELLIGENT METRICS (computed) ===

    // 1. Hotspot Objects - objects with 10+ automations
    try {
      const hotspots = await runAQL(`
        FOR w IN org_${orgId}_workflow_rules
        COLLECT obj = w.TableEnumOrId WITH COUNT INTO cnt
        FILTER cnt >= 10
        RETURN { obj, cnt }
      `);
      metrics.hotspotCount = hotspots.length;
    } catch (e) {
      metrics.hotspotCount = 0;
    }

    // 2. Inactive User References (workflows using inactive users)
    try {
      const inactiveRefs = await runAQL(`
        FOR w IN org_${orgId}_workflow_rules
        FILTER w.metadata.actions != null
        FOR action IN w.metadata.actions
        FILTER action.assignedTo != null AND action.assignedTo LIKE '%inactive%'
        COLLECT WITH COUNT INTO cnt
        RETURN cnt
      `);
      metrics.inactiveUserRefs = inactiveRefs[0] || 0;
    } catch (e) {
      metrics.inactiveUserRefs = 0;
    }

    // 3. Workflows to Migrate (active workflows that should become flows)
    // Simple heuristic: workflows with field updates or tasks are migration candidates
    metrics.workflowsToMigrate = Math.floor(workflowCount * 0.3); // Estimate 30% are candidates

    // 4. High Coupling Count (objects with dependencies to 5+ other objects)
    try {
      const edgeCollection = `org_${orgId}_edges`;
      const edgeExists = await db.collection(edgeCollection).exists().catch(() => false);
      if (edgeExists) {
        const coupling = await runAQL(`
          FOR e IN ${edgeCollection}
          COLLECT fromObj = SPLIT(e._from, '/')[0] WITH COUNT INTO cnt
          FILTER cnt >= 5
          RETURN { fromObj, cnt }
        `);
        metrics.highCouplingCount = coupling.length;
      } else {
        metrics.highCouplingCount = 0;
      }
    } catch (e) {
      metrics.highCouplingCount = 0;
    }

    // 5. Technical Debt Score (computed from multiple factors)
    // Score 0-100: higher = more debt
    let debtScore = 0;
    debtScore += Math.min(30, workflowCount / 100); // Workflows contribute up to 30
    debtScore += Math.min(20, metrics.hotspotCount * 5); // Hotspots contribute up to 20
    debtScore += Math.min(20, metrics.highCouplingCount * 4); // Coupling contributes up to 20
    debtScore += Math.min(15, metrics.inactiveUserRefs * 3); // Inactive refs contribute up to 15
    debtScore += flowCount === 0 && workflowCount > 50 ? 15 : 0; // No flows but many workflows = debt
    metrics.debtScore = Math.round(debtScore);

    // 6. Apex Issues (placeholder - would need code analysis)
    metrics.apexIssues = 0; // TODO: compute from code quality analysis

    res.json({
      success: true,
      orgId,
      metrics,
      duration: Date.now() - startTime,
      timestamp: new Date().toISOString()
    });
  }));

  /**
   * POST /api/analytics/reload
   * Reload configurations (development only)
   */
  router.post('/reload', asyncHandler(async (req, res) => {
    if (process.env.NODE_ENV === 'production') {
      return res.status(403).json({
        success: false,
        error: 'Configuration reload is disabled in production'
      });
    }

    await ensureInitialized();
    await metadataAnalytics.reload();

    res.json({
      success: true,
      message: 'Configurations reloaded'
    });
  }));

  return router;
}
