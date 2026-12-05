/**
 * Service Builder Agent API Routes
 *
 * HTTP endpoints for Claude Service Builder Agent
 * Handles commands from Web UI, CLI, or direct API calls
 */

import express from 'express';

const router = express.Router();

/**
 * POST /api/dev/agent/command
 *
 * Send command to service builder agent
 *
 * Request body:
 * {
 *   "message": "Generate a new service called DataQualityAnalysis",
 *   "conversationId": "optional-conv-id",
 *   "userId": "user-id"
 * }
 *
 * Response:
 * {
 *   "success": true,
 *   "response": "Service generated successfully...",
 *   "toolsUsed": [{ "name": "generate_service", "input": {...} }],
 *   "conversationId": "dev_conv_..."
 * }
 */
router.post('/command', async (req, res) => {
  try {
    const { message, conversationId, userId } = req.body;

    if (!message) {
      return res.status(400).json({
        success: false,
        error: 'message is required'
      });
    }

    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator || !orchestrator.serviceBuilderAgent) {
      return res.status(503).json({
        success: false,
        error: 'Service Builder Agent not initialized'
      });
    }

    // Process command
    const result = await orchestrator.serviceBuilderAgent.processCommand(message, {
      conversationId: conversationId,
      userId: userId || req.headers['x-user-id'] || 'developer',
      orgId: req.headers['x-org-id'],
      sessionId: req.headers['x-session-id'],
      interface: 'http-api'
    });

    return res.json(result);

  } catch (error) {
    console.error('Service builder command failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/dev/agent/continue
 *
 * Continue existing conversation
 *
 * Request body:
 * {
 *   "conversationId": "dev_conv_...",
 *   "message": "Now implement the business logic"
 * }
 */
router.post('/continue', async (req, res) => {
  try {
    const { conversationId, message } = req.body;

    if (!conversationId || !message) {
      return res.status(400).json({
        success: false,
        error: 'conversationId and message are required'
      });
    }

    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator || !orchestrator.serviceBuilderAgent) {
      return res.status(503).json({
        success: false,
        error: 'Service Builder Agent not initialized'
      });
    }

    const result = await orchestrator.serviceBuilderAgent.continueConversation(
      conversationId,
      message,
      {
        userId: req.body.userId || req.headers['x-user-id'] || 'developer',
        orgId: req.headers['x-org-id'],
        sessionId: req.headers['x-session-id']
      }
    );

    return res.json(result);

  } catch (error) {
    console.error('Continue conversation failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/dev/agent/status
 *
 * Get service builder agent status
 */
router.get('/status', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator || !orchestrator.serviceBuilderAgent) {
      return res.status(503).json({
        success: false,
        error: 'Service Builder Agent not initialized',
        status: 'not_initialized'
      });
    }

    const agent = orchestrator.serviceBuilderAgent;

    return res.json({
      success: true,
      status: 'ready',
      activeConversations: agent.activeConversations.size,
      systemPrompt: agent.systemPrompt ? 'loaded' : 'not_loaded',
      poolStatus: {
        maxRequestsPerMinute: agent.pool.config.maxRequestsPerMinute,
        maxConcurrent: agent.pool.config.maxConcurrent
      }
    });

  } catch (error) {
    console.error('Status check failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/dev/agent/conversation/:conversationId
 *
 * Get conversation history
 */
router.get('/conversation/:conversationId', async (req, res) => {
  try {
    const { conversationId } = req.params;

    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator || !orchestrator.serviceBuilderAgent) {
      return res.status(503).json({
        success: false,
        error: 'Service Builder Agent not initialized'
      });
    }

    const conversation = orchestrator.serviceBuilderAgent.getConversation(conversationId);

    if (!conversation) {
      return res.status(404).json({
        success: false,
        error: 'Conversation not found'
      });
    }

    return res.json({
      success: true,
      conversation: {
        id: conversation.id,
        createdAt: conversation.createdAt,
        userId: conversation.userId,
        messageCount: conversation.messages.length,
        messages: conversation.messages
      }
    });

  } catch (error) {
    console.error('Get conversation failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

export default router;
