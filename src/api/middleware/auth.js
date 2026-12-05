// api/middleware/auth.js
import jwt from 'jsonwebtoken';
import { Logger } from '../../utils/logger.js';
import { AuthenticationError, AuthorizationError } from '../../utils/errors.js';
import config from '../../../config/index.js';

const logger = new Logger('AuthMiddleware');

export const auth = (options = {}) => {
  const {
    required = true,
    permissions = [],
    roles = [],
    skipPaths = []
  } = options;

  return async (req, res, next) => {
    try {
      const path = req.path;
      
      // Skip auth for certain paths
      if (skipPaths.some(skipPath => path.startsWith(skipPath))) {
        return next();
      }
      
      // Extract token from Authorization header or query parameter
      const token = extractToken(req);
      
      if (!token) {
        if (!required) {
          return next();
        }
        throw new AuthenticationError('Authentication token required');
      }
      
      // Verify JWT token
      const decoded = await verifyToken(token);
      
      // Validate session if sessionManager is available
      if (req.app.locals.sessionManager) {
        const session = await req.app.locals.sessionManager.validateSession(decoded.sessionId);
        
        // Update session activity
        await req.app.locals.sessionManager.updateSessionActivity(decoded.sessionId, {
          path: req.path,
          method: req.method,
          action: `${req.method} ${req.path}`
        });
        
        // Attach session to request
        req.session = session;
      }
      
      // Attach user info to request
      req.user = {
        userId: decoded.userId || decoded.user_id,
        username: decoded.username,
        orgId: decoded.orgId || decoded.org_id,  // Support both camelCase and snake_case
        permissions: decoded.permissions || [],
        sessionId: decoded.sessionId
      };
      
      // Check permissions if specified
      if (permissions.length > 0) {
        checkPermissions(req.user, permissions);
      }
      
      // Check roles if specified
      if (roles.length > 0) {
        checkRoles(req.user, roles);
      }
      
      logger.debug('User authenticated', {
        userId: req.user.userId,
        orgId: req.user.orgId,
        path: req.path
      });
      
      next();
      
    } catch (error) {
      logger.warn('Authentication failed', {
        path: req.path,
        error: error.message,
        hasToken: !!extractToken(req)
      });
      
      // Return appropriate error response
      if (error instanceof AuthenticationError) {
        return res.status(401).json({
          error: 'Authentication failed',
          message: error.message,
          code: 'AUTHENTICATION_ERROR'
        });
      }
      
      if (error instanceof AuthorizationError) {
        return res.status(403).json({
          error: 'Access denied',
          message: error.message,
          code: 'AUTHORIZATION_ERROR'
        });
      }
      
      // Generic error
      return res.status(401).json({
        error: 'Authentication failed',
        message: 'Invalid or expired token',
        code: 'AUTHENTICATION_ERROR'
      });
    }
  };
};

function extractToken(req) {
  // Check Authorization header (Bearer token)
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }
  
  // Check query parameter
  if (req.query.token) {
    return req.query.token;
  }
  
  // Check custom header
  if (req.headers['x-auth-token']) {
    return req.headers['x-auth-token'];
  }
  
  return null;
}

async function verifyToken(token) {
  try {
    const decoded = jwt.verify(token, config.jwt.secret, {
      algorithms: [config.jwt.algorithm]
    });
    
    return decoded;
    
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new AuthenticationError('Token has expired');
    } else if (error.name === 'JsonWebTokenError') {
      throw new AuthenticationError('Invalid token format');
    } else if (error.name === 'NotBeforeError') {
      throw new AuthenticationError('Token not yet active');
    }
    
    throw new AuthenticationError('Token verification failed');
  }
}

function checkPermissions(user, requiredPermissions) {
  const userPermissions = user.permissions || [];
  
  for (const permission of requiredPermissions) {
    if (!userPermissions.includes(permission)) {
      throw new AuthorizationError(
        `Missing required permission: ${permission}`,
        requiredPermissions
      );
    }
  }
}

function checkRoles(user, requiredRoles) {
  const userRoles = user.roles || [];
  
  const hasRequiredRole = requiredRoles.some(role => userRoles.includes(role));
  
  if (!hasRequiredRole) {
    throw new AuthorizationError(
      `Missing required role. Required: ${requiredRoles.join(', ')}`,
      requiredRoles
    );
  }
}

// Optional authentication - doesn't fail if no token provided
export const optionalAuth = auth({ required: false });

// Admin-only authentication
export const adminAuth = auth({ 
  permissions: ['admin'],
  required: true 
});

// Read-only authentication
export const readAuth = auth({ 
  permissions: ['read'],
  required: true 
});

// Write authentication
export const writeAuth = auth({ 
  permissions: ['write'],
  required: true 
});