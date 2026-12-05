// api/middleware/auth-required.js
import jwt from 'jsonwebtoken';
import { Logger } from '../../utils/logger.js';
import { getRedirectUrl, getCookieOptions } from '../../../config/environments.js';

const logger = new Logger('AuthRequired');

/**
 * Enforces authentication for all routes except public ones
 */
export const authRequired = (options = {}) => {
  const {
    publicPaths = ['/login', '/api/auth/login', '/health'],
    loginRedirect = '/login',
    jwtSecret = process.env.JWT_SECRET || 'servient_jwt_secret_dev_12345_change_in_production'
  } = options;

  return async (req, res, next) => {
    try {
      // Check if path is public - use originalUrl but strip query string
      const urlPath = req.originalUrl.split('?')[0];
      const isPublic = publicPaths.some(path =>
        urlPath === path || urlPath.startsWith(path + '/')
      );

      if (isPublic) {
        return next();
      }

      // Check for JWT token in various locations
      let token = null;

      // 1. Authorization header (Bearer token)
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7);
      }

      // 2. Cookie (for web sessions)
      if (!token && req.cookies && req.cookies.auth_token) {
        token = req.cookies.auth_token;
      }

      // 3. Query parameter (for special cases like downloads)
      if (!token && req.query.token) {
        token = req.query.token;
      }

      // No token found
      if (!token) {
        logger.debug('No authentication token found', {
          path: req.path,
          subdomain: req.orgContext?.subdomain
        });

        // API routes ALWAYS get JSON - never redirect to HTML
        if (req.originalUrl.startsWith('/api/')) {
          return res.status(401).json({
            success: false,
            error: 'Authentication required',
            message: 'Please login to access this resource'
          });
        }

        // Redirect to login page with return URL (environment-aware)
        const envConfig = req.envConfig || { authRedirect: '/login' };
        const loginUrl = getRedirectUrl(req, envConfig);
        const returnUrl = encodeURIComponent(req.originalUrl);
        return res.redirect(`${loginUrl}?return=${returnUrl}`);
      }

      // Verify JWT token
      try {
        const decoded = jwt.verify(token, jwtSecret);

        // Check if token belongs to current organization
        // ALLOW system admins to access any org
        const isSystemAdmin = decoded.org_id === 'system' && decoded.role === 'platform_admin';

        if (req.orgContext && decoded.org_id !== req.orgContext._key && !isSystemAdmin) {
          logger.warn('Token organization mismatch', {
            tokenOrg: decoded.org_id,
            requestOrg: req.orgContext._key,
            subdomain: req.orgContext.subdomain
          });

          // Clear the invalid cookie to prevent redirect loop
          res.clearCookie('auth_token');

          if (req.originalUrl.startsWith('/api/')) {
            return res.status(403).json({
              error: 'Access denied',
              message: 'Token not valid for this organization'
            });
          }

          const loginUrl = getRedirectUrl(req, req.envConfig);
          return res.redirect(`${loginUrl}?error=wrong_org`);
        }

        // Check token expiration
        if (decoded.exp && decoded.exp * 1000 < Date.now()) {
          logger.debug('Token expired', {
            user: decoded.email,
            org: decoded.org_id
          });

          // Clear the expired cookie
          res.clearCookie('auth_token');

          if (req.originalUrl.startsWith('/api/')) {
            return res.status(401).json({
              error: 'Token expired',
              message: 'Please login again'
            });
          }

          const loginUrl = getRedirectUrl(req, req.envConfig);
          return res.redirect(`${loginUrl}?error=expired`);
        }

        // Attach user to request
        req.user = {
          id: decoded.user_id || decoded.sub,
          email: decoded.email,
          name: decoded.name,
          role: decoded.role,
          org_id: decoded.org_id,
          permissions: decoded.permissions || []
        };

        // Verify user still exists and is active
        if (req.app.locals.store) {
          const users = await req.app.locals.store.find('users', {
            email: decoded.email,
            status: 'active'
          });

          if (users.length === 0) {
            logger.warn('User no longer active', {
              email: decoded.email,
              org: decoded.org_id
            });

            // Clear the cookie for inactive user
            res.clearCookie('auth_token');

            if (req.originalUrl.startsWith('/api/')) {
              return res.status(401).json({
                error: 'Account inactive',
                message: 'Your account is no longer active'
              });
            }

            const loginUrl = getRedirectUrl(req, req.envConfig);
            return res.redirect(`${loginUrl}?error=inactive`);
          }
        }

        logger.debug('Authentication successful', {
          user: req.user.email,
          org: req.user.org_id,
          path: req.path
        });

        next();

      } catch (jwtError) {
        logger.error('JWT verification failed', jwtError);

        // Clear the invalid cookie
        res.clearCookie('auth_token');

        if (req.originalUrl.startsWith('/api/')) {
          return res.status(401).json({
            error: 'Invalid token',
            message: 'Authentication token is invalid'
          });
        }

        const loginUrl = getRedirectUrl(req, req.envConfig);
        return res.redirect(`${loginUrl}?error=invalid_token`);
      }

    } catch (error) {
      logger.error('Authentication middleware error', error);

      if (req.originalUrl.startsWith('/api/')) {
        return res.status(500).json({
          error: 'Authentication error',
          message: 'Unable to verify authentication'
        });
      }

      const loginUrl = getRedirectUrl(req, req.envConfig);
      return res.redirect(`${loginUrl}?error=system`);
    }
  };
};

/**
 * Enforces specific role requirements
 */
export const requireRole = (requiredRoles) => {
  const roles = Array.isArray(requiredRoles) ? requiredRoles : [requiredRoles];

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required',
        message: 'User not authenticated'
      });
    }

    if (!roles.includes(req.user.role)) {
      logger.warn('Insufficient role', {
        user: req.user.email,
        userRole: req.user.role,
        requiredRoles: roles,
        path: req.path
      });

      return res.status(403).json({
        error: 'Insufficient permissions',
        message: `This action requires one of the following roles: ${roles.join(', ')}`
      });
    }

    next();
  };
};

/**
 * Enforces specific permission requirements
 */
export const requirePermission = (requiredPermissions) => {
  const permissions = Array.isArray(requiredPermissions) ? requiredPermissions : [requiredPermissions];

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required',
        message: 'User not authenticated'
      });
    }

    const userPermissions = req.user.permissions || [];
    const hasPermission = permissions.some(perm => userPermissions.includes(perm));

    if (!hasPermission) {
      logger.warn('Insufficient permissions', {
        user: req.user.email,
        userPermissions,
        requiredPermissions: permissions,
        path: req.path
      });

      return res.status(403).json({
        error: 'Insufficient permissions',
        message: `This action requires one of the following permissions: ${permissions.join(', ')}`
      });
    }

    next();
  };
};

export default authRequired;