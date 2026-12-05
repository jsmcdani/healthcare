/**
 * Intent IR API Routes
 *
 * NEW additive layer for metadata analysis using Intent IR contracts.
 * Does NOT affect existing API routes.
 *
 * Pattern: Same as existing route files (workflows.js, technical-debt.js, etc.)
 */

import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../../utils/errors.js';
import { listViews } from '../../views/MetadataViews.js';

export const intentRoutes = express.Router();

/**
 * POST /api/intent
 *
 * Process a structured Intent IR contract
 *
 * Body: Intent IR JSON (validated against IntentIRSchema by Claude API if using LLM)
 * Response: Intent IR result with structured metadata
 */
intentRoutes.post('/', async (req, res, next) => {
  try {
    const intentIR = req.body;
    const orchestrator = req.app.locals.orchestrator;

    // Validate required fields
    if (!intentIR.intent_type) {
      return res.status(400).json({
        success: false,
        error: 'Missing required field: intent_type'
      });
    }

    if (!intentIR.focus_entities || !Array.isArray(intentIR.focus_entities)) {
      return res.status(400).json({
        success: false,
        error: 'Missing or invalid field: focus_entities (must be array)'
      });
    }

    if (!intentIR.scope) {
      return res.status(400).json({
        success: false,
        error: 'Missing required field: scope'
      });
    }

    // Ensure intent_id exists
    if (!intentIR.intent_id) {
      intentIR.intent_id = uuidv4();
    }

    // Process Intent IR via orchestrator
    // Use orgId from request body if not set in req.orgId (DEV mode)
    const result = await orchestrator.processIntent(intentIR, {
      orgId: intentIR.orgId || req.orgId,
      userId: req.user?.id,
      sessionId: req.sessionID
    });

    res.json({
      success: true,
      data: result
    });

  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/intent/natural-language
 *
 * Convert natural language query to Intent IR, then execute
 *
 * Body: { query: "What automations reference Account.Name?" }
 * Response: Intent IR result with structured metadata
 */
intentRoutes.post('/natural-language', async (req, res, next) => {
  try {
    const { query } = req.body;
    const orchestrator = req.app.locals.orchestrator;

    if (!query || typeof query !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Missing or invalid field: query (must be string)'
      });
    }

    // Convert natural language to Intent IR using Claude Structured Outputs
    const intentIR = await orchestrator.intentProcessor.parseNaturalLanguageToIntent(
      query,
      {
        orgId: req.orgId,
        userId: req.user?.id,
        sessionId: req.sessionID
      }
    );

    // Process the generated Intent IR
    const result = await orchestrator.processIntent(intentIR, {
      orgId: req.orgId,
      userId: req.user?.id,
      sessionId: req.sessionID
    });

    res.json({
      success: true,
      data: {
        intent_ir: intentIR,
        result
      }
    });

  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/intent/views
 *
 * List available Intent IR views
 * IMPORTANT: Static routes must come BEFORE dynamic /:intent_id route
 *
 * Response: { views: ['field_impact_view', 'permissions_view', ...] }
 */
intentRoutes.get('/views', async (req, res, next) => {
  try {
    const views = listViews();

    res.json({
      success: true,
      data: {
        views,
        count: views.length
      }
    });

  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/intent/types
 *
 * List available Intent IR types
 * IMPORTANT: Static routes must come BEFORE dynamic /:intent_id route
 *
 * Response: { types: ['impact_analysis', 'permissions_exposure', ...] }
 */
intentRoutes.get('/types', async (req, res, next) => {
  try {
    const types = [
      {
        type: 'impact_analysis',
        description: 'Analyze what metadata references the focus entities',
        domains: ['metadata'],
        recommended_views: ['field_impact_view']
      },
      {
        type: 'origin_analysis',
        description: 'Trace back where an automation or notification originated',
        domains: ['automation'],
        recommended_views: ['automation_view']
      },
      {
        type: 'permissions_exposure',
        description: 'Identify who can access the focus entities',
        domains: ['metadata'],
        recommended_views: ['permissions_view']
      },
      {
        type: 'compliance_risk',
        description: 'Analyze PII and sensitive data exposure',
        domains: ['metadata'],
        recommended_views: ['compliance_view']
      },
      {
        type: 'automation_overview',
        description: 'Show all automation for an object',
        domains: ['automation'],
        recommended_views: ['automation_view']
      },
      {
        type: 'manual_conversion_guide',
        description: 'Generate human-readable step-by-step conversion instructions',
        domains: ['automation'],
        recommended_views: ['automation_view']
      },
      {
        type: 'flow_conversion',
        description: 'Convert Workflow Rules to Flows (delegates to existing service)',
        domains: ['automation'],
        recommended_views: ['automation_view']
      }
    ];

    res.json({
      success: true,
      data: {
        types,
        count: types.length
      }
    });

  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/intent/:intent_id
 *
 * Retrieve a previously executed Intent IR result (from cache or log)
 * IMPORTANT: Dynamic routes must come AFTER static routes
 *
 * Response: Cached Intent IR result
 */
intentRoutes.get('/:intent_id', async (req, res, next) => {
  try {
    const { intent_id } = req.params;
    const orchestrator = req.app.locals.orchestrator;

    // TODO: Implement intent event log retrieval from ArangoDB
    // For now, return not implemented
    res.status(501).json({
      success: false,
      error: 'Intent event log retrieval not yet implemented',
      intent_id
    });

  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/intent/validate
 *
 * Validate an Intent IR contract without executing it
 *
 * Body: Intent IR JSON
 * Response: { valid: true/false, errors: [...] }
 */
intentRoutes.post('/validate', async (req, res, next) => {
  try {
    const intentIR = req.body;

    // Basic validation (same as POST /api/intent)
    const errors = [];

    if (!intentIR.intent_type) {
      errors.push('Missing required field: intent_type');
    }

    if (!intentIR.focus_entities || !Array.isArray(intentIR.focus_entities)) {
      errors.push('Missing or invalid field: focus_entities (must be array)');
    }

    if (!intentIR.scope) {
      errors.push('Missing required field: scope');
    }

    if (intentIR.scope && typeof intentIR.scope.depth !== 'number') {
      errors.push('Invalid scope.depth (must be number)');
    }

    if (intentIR.scope && !['inbound', 'outbound', 'bidirectional'].includes(intentIR.scope.direction)) {
      errors.push('Invalid scope.direction (must be inbound, outbound, or bidirectional)');
    }

    // TODO: Add JSON Schema validation using IntentIRSchema

    res.json({
      success: true,
      data: {
        valid: errors.length === 0,
        errors,
        intentIR
      }
    });

  } catch (error) {
    next(error);
  }
});
