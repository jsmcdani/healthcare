// api/middleware/role-based-access.js
// Role-based access control for different user types

import { Logger } from '../../utils/logger.js';

const logger = new Logger('RoleBasedAccess');

/**
 * Role definitions and their allowed paths
 */
const ROLE_PERMISSIONS = {
  // Platform admin (you) - access everything
  'platform_admin': {
    allowed: ['*'],  // Access everything
    dashboards: ['admin', 'monitoring', 'user'],
    apps: ['*'],
    monitoring: {
      grafana: true,
      prometheus: true,
      alertmanager: true,
      loki: true
    }
  },

  // Organization admin - manage their org
  'admin': {
    allowed: [
      '/workflow-dashboard.html',
      '/api/organizations/:orgId',
      '/api/users',
      '/api/workflows',
      '/api/metadata',
      '/api/settings',
      '/apps/*'
    ],
    dashboards: ['user'],
    apps: ['discover', 'ai-assistant', 'workflow-builder', 'settings'],
    monitoring: {
      grafana: false,
      prometheus: false,
      alertmanager: false,
      loki: false
    }
  },

  // Regular user - only access apps
  'user': {
    allowed: [
      '/workflow-dashboard.html',
      '/api/workflows',
      '/api/metadata',
      '/api/ai/*',
      '/apps/*'
    ],
    dashboards: ['user'],
    apps: ['discover', 'ai-assistant'],
    monitoring: {
      grafana: false,
      prometheus: false,
      alertmanager: false,
      loki: false
    }
  },

  // Read-only user
  'viewer': {
    allowed: [
      '/workflow-dashboard.html',
      '/api/workflows:read',
      '/api/metadata:read'
    ],
    dashboards: ['user'],
    apps: ['discover'],
    monitoring: {
      grafana: false,
      prometheus: false,
      alertmanager: false,
      loki: false
    }
  }
};

/**
 * Check if user has access to a specific path
 */
export const checkAccess = (role, path, method = 'GET') => {
  const permissions = ROLE_PERMISSIONS[role];
  if (!permissions) return false;

  // Platform admin can access everything
  if (permissions.allowed.includes('*')) return true;

  // Check specific path permissions
  for (const pattern of permissions.allowed) {
    if (matchPath(path, pattern, method)) {
      return true;
    }
  }

  return false;
};

/**
 * Middleware to enforce role-based access
 */
export const requireRole = (allowedRoles) => {
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];

  return (req, res, next) => {
    if (!req.user) {
      logger.warn('No user context for role check', { path: req.path });
      return res.status(401).json({
        error: 'Authentication required',
        message: 'You must be logged in to access this resource'
      });
    }

    const userRole = req.user.role || 'user';

    if (!roles.includes(userRole) && userRole !== 'platform_admin') {
      logger.warn('Insufficient role', {
        user: req.user.email,
        userRole,
        requiredRoles: roles,
        path: req.path
      });

      return res.status(403).json({
        error: 'Insufficient permissions',
        message: `This action requires one of the following roles: ${roles.join(', ')}`
      });
    }

    // Add role permissions to request
    req.permissions = ROLE_PERMISSIONS[userRole];

    next();
  };
};

/**
 * Middleware to protect monitoring tools
 */
export const monitoringAccess = () => {
  return (req, res, next) => {
    const userRole = req.user?.role || 'user';
    const permissions = ROLE_PERMISSIONS[userRole];

    // Extract which monitoring tool is being accessed
    const path = req.path.toLowerCase();
    let tool = null;

    if (path.includes('grafana')) tool = 'grafana';
    else if (path.includes('prometheus')) tool = 'prometheus';
    else if (path.includes('alertmanager')) tool = 'alertmanager';
    else if (path.includes('loki')) tool = 'loki';

    if (tool && !permissions?.monitoring?.[tool]) {
      logger.warn('Monitoring access denied', {
        user: req.user?.email,
        role: userRole,
        tool,
        path: req.path
      });

      // API routes ALWAYS get JSON - never return HTML for API endpoints
      if (req.originalUrl.startsWith('/api/')) {
        return res.status(403).json({
          success: false,
          error: 'Access denied',
          message: 'You do not have access to monitoring tools'
        });
      }

      // Return HTML error for web/browser requests only
      return res.status(403).send(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Access Denied</title>
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              display: flex;
              justify-content: center;
              align-items: center;
              height: 100vh;
              margin: 0;
              background: linear-gradient(135deg, #e74c3c 0%, #c0392b 100%);
            }
            .error-box {
              background: white;
              padding: 2rem 3rem;
              border-radius: 10px;
              box-shadow: 0 20px 40px rgba(0,0,0,0.1);
              text-align: center;
              max-width: 400px;
            }
            h1 { color: #333; }
            p { color: #666; margin: 1rem 0; }
            a {
              display: inline-block;
              margin-top: 1rem;
              padding: 0.75rem 2rem;
              background: #667eea;
              color: white;
              text-decoration: none;
              border-radius: 8px;
            }
          </style>
        </head>
        <body>
          <div class="error-box">
            <h1>Access Denied</h1>
            <p>Monitoring tools are restricted to platform administrators.</p>
            <a href="/dashboard">Return to Dashboard</a>
          </div>
        </body>
        </html>
      `);
    }

    next();
  };
};

/**
 * Route handler to redirect based on role
 */
export const roleBasedRedirect = () => {
  return (req, res) => {
    const userRole = req.user?.role || 'user';

    switch (userRole) {
      case 'platform_admin':
        // Platform admin goes to admin dashboard
        res.redirect('/admin/dashboard');
        break;

      case 'admin':
        // Org admin goes to org management
        res.redirect('/dashboard/admin');
        break;

      case 'user':
      case 'viewer':
      default:
        // Regular users go to app dashboard
        res.redirect('/index.html');
        break;
    }
  };
};

/**
 * Middleware to filter apps based on role
 */
export const filterApps = () => {
  return (req, res, next) => {
    const userRole = req.user?.role || 'user';
    const permissions = ROLE_PERMISSIONS[userRole];

    // Add available apps to request
    req.availableApps = permissions?.apps || [];

    // Add to response locals for templates
    res.locals.availableApps = req.availableApps;
    res.locals.canAccessMonitoring = permissions?.monitoring || {};

    next();
  };
};

// Helper function to match paths with patterns
function matchPath(path, pattern, method) {
  // Handle method-specific patterns (e.g., "/api/workflows:read")
  if (pattern.includes(':')) {
    const [pathPattern, allowedMethod] = pattern.split(':');
    if (method === 'GET' && allowedMethod === 'read') {
      pattern = pathPattern;
    } else {
      return false;
    }
  }

  // Convert pattern to regex
  const regexPattern = pattern
    .replace(/:[^/]+/g, '[^/]+')  // Replace :param with regex
    .replace(/\*/g, '.*');         // Replace * with regex

  const regex = new RegExp(`^${regexPattern}$`);
  return regex.test(path);
}

export default {
  checkAccess,
  requireRole,
  monitoringAccess,
  roleBasedRedirect,
  filterApps
};