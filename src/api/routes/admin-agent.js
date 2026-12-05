/**
 * Admin Agent API Routes
 *
 * HTTP endpoints for Claude Admin Agent
 * Handles commands from Web UI, CLI, or direct API calls
 *
 * RBAC Enforcement:
 * - All routes require authenticated user (JWT)
 * - User role determines available tools and data visibility
 * - Org scoping enforced for non-platform_admin users
 */

import express from 'express';
import jwt from 'jsonwebtoken';

const router = express.Router();

/**
 * RBAC Middleware - Requires authenticated user with admin-level role
 * Extracts user info from JWT and validates role
 */
const requireAdminRole = (allowedRoles = ['platform_admin', 'org_admin', 'admin']) => {
  return (req, res, next) => {
    try {
      // Get token from various sources
      let token = null;

      // 1. Authorization header (Bearer token)
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7);
      }

      // 2. Cookie
      if (!token && req.cookies?.auth_token) {
        token = req.cookies.auth_token;
      }

      if (!token) {
        return res.status(401).json({
          success: false,
          error: 'Authentication required for Admin Agent access'
        });
      }

      // Verify JWT
      const jwtSecret = process.env.JWT_SECRET || 'servient_jwt_secret_dev_12345_change_in_production';
      const decoded = jwt.verify(token, jwtSecret);

      // Check role
      const userRole = decoded.role || 'user';
      if (!allowedRoles.includes(userRole)) {
        return res.status(403).json({
          success: false,
          error: `Access denied: Role '${userRole}' is not authorized for Admin Agent`,
          requiredRoles: allowedRoles
        });
      }

      // Attach verified user info to request
      req.verifiedUser = {
        userId: decoded.userId || decoded.sub,
        username: decoded.username || decoded.email,
        email: decoded.email,
        role: userRole,
        orgId: decoded.orgId,
        permissions: decoded.permissions || []
      };

      next();
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        return res.status(401).json({
          success: false,
          error: 'Token expired - please login again'
        });
      }
      return res.status(401).json({
        success: false,
        error: 'Invalid authentication token'
      });
    }
  };
};

// Apply RBAC middleware to all admin agent routes (bypass in development)
const isDev = process.env.NODE_ENV !== 'production';
if (!isDev) {
  router.use(requireAdminRole(['platform_admin', 'org_admin', 'admin']));
} else {
  // In development, attach mock admin user
  router.use((req, res, next) => {
    req.verifiedUser = {
      userId: 'dev-admin',
      username: 'admin@servient.com',
      email: 'admin@servient.com',
      role: 'platform_admin',
      orgId: req.headers['x-org-id'] || null,
      permissions: ['*']
    };
    next();
  });
}

/**
 * POST /api/admin/agent/command
 *
 * Send command to admin agent
 *
 * Request body:
 * {
 *   "message": "List all feature flags",
 *   "conversationId": "optional-conv-id",
 *   "userId": "user-id"
 * }
 *
 * Response:
 * {
 *   "success": true,
 *   "response": "Here are all feature flags: ...",
 *   "toolsUsed": [{ "name": "list_feature_flags", "input": {...} }],
 *   "conversationId": "admin_conv_..."
 * }
 */
router.post('/command', async (req, res) => {
  try {
    const { message, conversationId } = req.body;
    const verifiedUser = req.verifiedUser; // From RBAC middleware

    if (!message) {
      return res.status(400).json({
        success: false,
        error: 'message is required'
      });
    }

    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator || !orchestrator.adminAgent) {
      return res.status(503).json({
        success: false,
        error: 'Admin Agent not initialized'
      });
    }

    // Process command with verified user context (NOT client-provided)
    const result = await orchestrator.adminAgent.processCommand(message, {
      conversationId: conversationId,
      userId: verifiedUser.userId,        // From JWT - verified
      username: verifiedUser.username,    // From JWT - verified
      role: verifiedUser.role,            // From JWT - verified (CRITICAL for RBAC)
      orgId: verifiedUser.orgId,          // From JWT - verified (CRITICAL for org scoping)
      permissions: verifiedUser.permissions,
      sessionId: req.headers['x-session-id'],
      interface: 'http-api'
    });

    return res.json({
      ...result,
      _rbac: {
        userRole: verifiedUser.role,
        orgScoped: verifiedUser.role !== 'platform_admin'
      }
    });

  } catch (error) {
    console.error('Admin agent command failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/agent/continue
 *
 * Continue existing conversation
 *
 * Request body:
 * {
 *   "conversationId": "admin_conv_...",
 *   "message": "Now enable it for org ABC123"
 * }
 */
router.post('/continue', async (req, res) => {
  try {
    const { conversationId, message } = req.body;
    const verifiedUser = req.verifiedUser; // From RBAC middleware

    if (!conversationId || !message) {
      return res.status(400).json({
        success: false,
        error: 'conversationId and message are required'
      });
    }

    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator.adminAgent) {
      return res.status(503).json({
        success: false,
        error: 'Admin Agent not initialized'
      });
    }

    const result = await orchestrator.adminAgent.continueConversation(
      conversationId,
      message,
      {
        userId: verifiedUser.userId,      // From JWT - verified
        username: verifiedUser.username,
        role: verifiedUser.role,          // CRITICAL for RBAC
        orgId: verifiedUser.orgId,        // CRITICAL for org scoping
        permissions: verifiedUser.permissions,
        interface: 'http-api'
      }
    );

    return res.json({
      ...result,
      _rbac: {
        userRole: verifiedUser.role,
        orgScoped: verifiedUser.role !== 'platform_admin'
      }
    });

  } catch (error) {
    console.error('Admin agent continue failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/admin/agent/conversation/:conversationId
 *
 * Get conversation history
 */
router.get('/conversation/:conversationId', async (req, res) => {
  try {
    const { conversationId } = req.params;

    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator.adminAgent) {
      return res.status(503).json({
        success: false,
        error: 'Admin Agent not initialized'
      });
    }

    const conversation = orchestrator.adminAgent.getConversation(conversationId);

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

/**
 * GET /api/admin/agent/status
 *
 * Get admin agent status
 */
router.get('/status', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator.adminAgent) {
      return res.json({
        success: true,
        initialized: false,
        status: 'not-initialized'
      });
    }

    const activeConversations = orchestrator.adminAgent.activeConversations.size;

    return res.json({
      success: true,
      initialized: true,
      status: 'ready',
      activeConversations: activeConversations,
      storage: {
        featureFlags: orchestrator.adminAgent.featureFlagStorage ? 'initialized' : 'not-initialized',
        auditLog: orchestrator.adminAgent.auditLogger ? 'initialized' : 'not-initialized'
      }
    });

  } catch (error) {
    console.error('Get admin agent status failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/admin/agent/tools
 *
 * Get available admin agent tools for the authenticated user's role
 */
router.get('/tools', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;
    const verifiedUser = req.verifiedUser;

    if (!orchestrator.adminAgent) {
      return res.status(503).json({
        success: false,
        error: 'Admin Agent not initialized'
      });
    }

    // Load tools filtered by user role (RBAC enforced)
    const roleFilteredTools = await orchestrator.adminAgent.loadToolsForRole(verifiedUser.role);
    const allTools = await orchestrator.adminAgent.loadTools();

    return res.json({
      success: true,
      userRole: verifiedUser.role,
      totalToolsAvailable: roleFilteredTools.length,
      totalToolsInSystem: allTools.length,
      tools: roleFilteredTools.map(t => ({
        name: t.name,
        description: t.description
      })),
      _rbac: {
        role: verifiedUser.role,
        toolsHidden: allTools.length - roleFilteredTools.length,
        orgScoped: verifiedUser.role !== 'platform_admin'
      }
    });

  } catch (error) {
    console.error('Get admin agent tools failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/admin/agent/prompts
 *
 * Get all prompt templates from file system
 */
router.get('/prompts', async (req, res) => {
  try {
    const fs = await import('fs/promises');
    const path = await import('path');
    const promptsDir = './src/prompts';
    const prompts = [];
    const byService = {};

    // Scan root prompts directory for system prompts
    try {
      const rootFiles = await fs.readdir(promptsDir, { withFileTypes: true });
      for (const file of rootFiles) {
        if (file.isFile() && (file.name.endsWith('.md') || file.name.endsWith('.json'))) {
          const promptName = file.name.replace(/\.(md|json)$/, '');
          prompts.push({
            name: promptName,
            type: 'system',
            path: path.join(promptsDir, file.name),
            active: true
          });
        }
      }
    } catch (error) {
      // Root directory may not exist
    }

    // Scan service prompts directory
    const serviceDir = path.join(promptsDir, 'service');
    try {
      const serviceDirs = await fs.readdir(serviceDir, { withFileTypes: true });
      for (const dir of serviceDirs) {
        if (dir.isDirectory()) {
          const serviceName = dir.name;
          if (!byService[serviceName]) {
            byService[serviceName] = [];
          }

          const servicePath = path.join(serviceDir, serviceName);
          const serviceFiles = await fs.readdir(servicePath, { withFileTypes: true });

          for (const file of serviceFiles) {
            if (file.isFile() && (file.name.endsWith('.md') || file.name.endsWith('.json'))) {
              const promptName = file.name.replace(/\.(md|json)$/, '');
              const promptInfo = {
                name: promptName,
                service: serviceName,
                type: 'service',
                path: path.join(servicePath, file.name),
                active: true
              };
              prompts.push(promptInfo);
              byService[serviceName].push(promptInfo);
            }
          }
        }
      }
    } catch (error) {
      // Service directory may not exist
    }

    // Scan templates directory
    const templatesDir = path.join(promptsDir, 'templates');
    try {
      const templateFiles = await fs.readdir(templatesDir, { withFileTypes: true });
      for (const file of templateFiles) {
        if (file.isFile() && (file.name.endsWith('.md') || file.name.endsWith('.json'))) {
          const promptName = file.name.replace(/\.(md|json)$/, '');
          prompts.push({
            name: promptName,
            type: 'template',
            path: path.join(templatesDir, file.name),
            active: true
          });
        }
      }
    } catch (error) {
      // Templates directory may not exist
    }

    return res.json({
      success: true,
      totalPrompts: prompts.length,
      services: Object.keys(byService).length,
      prompts: prompts,
      byService: byService
    });

  } catch (error) {
    console.error('Get prompts failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * Feature Flag Management Routes
 */

/**
 * GET /api/admin/feature-flags
 *
 * List all feature flags
 */
router.get('/feature-flags', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;
    const orgId = req.query.orgId || req.headers['x-org-id'];

    if (!orchestrator.adminAgent?.featureFlagStorage) {
      return res.status(503).json({
        success: false,
        error: 'Feature flag storage not initialized'
      });
    }

    const flags = await orchestrator.adminAgent.featureFlagStorage.listFlags(orgId);

    return res.json({
      success: true,
      flags: flags,
      count: flags.length,
      orgId: orgId || null
    });

  } catch (error) {
    console.error('List feature flags failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/admin/feature-flags/:featureName
 *
 * Get specific feature flag
 */
router.get('/feature-flags/:featureName', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;
    const { featureName } = req.params;
    const orgId = req.query.orgId || req.headers['x-org-id'];

    if (!orchestrator.adminAgent?.featureFlagStorage) {
      return res.status(503).json({
        success: false,
        error: 'Feature flag storage not initialized'
      });
    }

    const flag = await orchestrator.adminAgent.featureFlagStorage.getFlag(featureName);

    if (!flag) {
      return res.status(404).json({
        success: false,
        error: `Feature flag '${featureName}' not found`
      });
    }

    // If orgId provided, include org-specific status
    let orgStatus = null;
    if (orgId) {
      const enabled = await orchestrator.adminAgent.featureFlagStorage.isEnabled(featureName, orgId);
      const source = await orchestrator.adminAgent.featureFlagStorage.getEnabledSource(featureName, orgId);
      orgStatus = { enabled, source };
    }

    return res.json({
      success: true,
      flag: flag,
      orgStatus: orgStatus
    });

  } catch (error) {
    console.error('Get feature flag failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/feature-flags/:featureName/enable
 *
 * Enable feature flag
 */
router.post('/feature-flags/:featureName/enable', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;
    const { featureName } = req.params;
    const { global, orgId, confirm } = req.body;

    if (!orchestrator.adminAgent?.featureFlagStorage) {
      return res.status(503).json({
        success: false,
        error: 'Feature flag storage not initialized'
      });
    }

    // Safety check
    if (global && !confirm) {
      return res.status(400).json({
        success: false,
        error: 'Global feature enablement requires explicit confirmation',
        action_required: 'Set confirm: true to proceed'
      });
    }

    const result = await orchestrator.adminAgent.featureFlagStorage.enableFeature({
      featureName,
      global: global || false,
      orgId: orgId || null
    });

    // Log to audit
    await orchestrator.adminAgent.auditLogger.log({
      action: global ? 'enable_feature_global' : 'enable_feature_org',
      actor: req.headers['x-user-id'] || 'anonymous',
      resource: featureName,
      resourceType: 'feature-flag',
      operation: 'update',
      changes: { global, orgId },
      status: 'success'
    });

    return res.json({
      success: true,
      featureName,
      flag: result
    });

  } catch (error) {
    console.error('Enable feature flag failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/admin/feature-flags/:featureName/disable
 *
 * Disable feature flag
 */
router.post('/feature-flags/:featureName/disable', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;
    const { featureName } = req.params;
    const { global, orgId, confirm } = req.body;

    if (!orchestrator.adminAgent?.featureFlagStorage) {
      return res.status(503).json({
        success: false,
        error: 'Feature flag storage not initialized'
      });
    }

    // Safety check
    if (global && !confirm) {
      return res.status(400).json({
        success: false,
        error: 'Global feature disablement requires explicit confirmation',
        action_required: 'Set confirm: true to proceed'
      });
    }

    const result = await orchestrator.adminAgent.featureFlagStorage.disableFeature({
      featureName,
      global: global || false,
      orgId: orgId || null
    });

    // Log to audit
    await orchestrator.adminAgent.auditLogger.log({
      action: global ? 'disable_feature_global' : 'disable_feature_org',
      actor: req.headers['x-user-id'] || 'anonymous',
      resource: featureName,
      resourceType: 'feature-flag',
      operation: 'update',
      changes: { global, orgId },
      status: 'success'
    });

    return res.json({
      success: true,
      featureName,
      flag: result
    });

  } catch (error) {
    console.error('Disable feature flag failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * Audit Log Routes
 */

/**
 * GET /api/admin/audit
 *
 * Query audit log
 */
router.get('/audit', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator.adminAgent?.auditLogger) {
      return res.status(503).json({
        success: false,
        error: 'Audit logger not initialized'
      });
    }

    const {
      actor,
      action,
      resourceType,
      status,
      startDate,
      endDate,
      limit = 100,
      offset = 0
    } = req.query;

    const result = await orchestrator.adminAgent.auditLogger.query({
      actor,
      action,
      resourceType,
      status,
      startDate,
      endDate,
      limit: parseInt(limit),
      offset: parseInt(offset)
    });

    return res.json({
      success: true,
      ...result
    });

  } catch (error) {
    console.error('Query audit log failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/admin/audit/recent
 *
 * Get recent audit activity
 */
router.get('/audit/recent', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator.adminAgent?.auditLogger) {
      return res.status(503).json({
        success: false,
        error: 'Audit logger not initialized'
      });
    }

    const limit = parseInt(req.query.limit) || 50;

    const entries = await orchestrator.adminAgent.auditLogger.getRecentActivity(limit);

    return res.json({
      success: true,
      entries: entries,
      count: entries.length
    });

  } catch (error) {
    console.error('Get recent audit activity failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/admin/audit/summary/:actor
 *
 * Get audit summary for actor
 */
router.get('/audit/summary/:actor', async (req, res) => {
  try {
    const orchestrator = req.app.locals.orchestrator;

    if (!orchestrator.adminAgent?.auditLogger) {
      return res.status(503).json({
        success: false,
        error: 'Audit logger not initialized'
      });
    }

    const { actor } = req.params;
    const days = parseInt(req.query.days) || 7;

    const summary = await orchestrator.adminAgent.auditLogger.getSummary(actor, days);

    return res.json({
      success: true,
      ...summary
    });

  } catch (error) {
    console.error('Get audit summary failed:', error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

export default router;
