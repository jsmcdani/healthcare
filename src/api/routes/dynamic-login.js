// api/routes/dynamic-login.js
// Dynamic login that works for any organization in the database

import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import { Logger } from '../../utils/logger.js';
import { getCookieOptions } from '../../../config/environments.js';
import { initAuditService, createSession, logLoginAttempt, endSession } from '../../services/AuditService.js';

const logger = new Logger('DynamicLogin');
const router = express.Router();

/**
 * GET /login - Show dynamic login page based on org context
 */
router.get('/login', async (req, res) => {
  const org = req.orgContext;

  if (!org) {
    // This shouldn't happen if subdomain validator is working
    return res.status(400).send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Organization Required</title>
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            display: flex;
            justify-content: center;
            align-items: center;
            height: 100vh;
            margin: 0;
            background: #f5f5f5;
          }
          .error { background: white; padding: 2rem; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
        </style>
      </head>
      <body>
        <div class="error">
          <h1>Organization Required</h1>
          <p>Please access through your organization subdomain.</p>
        </div>
      </body>
      </html>
    `);
  }

  // Pull branding from org context (loaded from database)
  const companyName = org.org_name || org.name || 'Login';
  const logoUrl = org.branding?.logo || generatePlaceholderLogo(companyName);
  const primaryColor = org.branding?.primaryColor || '#667eea';
  const companyWebsite = org.branding?.companyWebsite || '#';

  // Check for error messages
  const errorMessage = req.query.error ? getErrorMessage(req.query.error) : '';
  const returnUrl = req.query.return || '/index.html';

  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Login - ${companyName}</title>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }

        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          display: flex;
          justify-content: center;
          align-items: center;
          min-height: 100vh;
          background: linear-gradient(135deg, ${primaryColor} 0%, ${adjustColor(primaryColor, -20)} 100%);
        }

        .login-container {
          background: white;
          border-radius: 12px;
          box-shadow: 0 20px 60px rgba(0,0,0,0.15);
          width: 100%;
          max-width: 420px;
          margin: 1rem;
        }

        .login-header {
          padding: 2.5rem 2rem;
          text-align: center;
          border-bottom: 1px solid #f0f0f0;
        }

        .company-logo {
          max-width: 200px;
          max-height: 80px;
          margin-bottom: 1.5rem;
        }

        .company-name {
          font-size: 1.5rem;
          color: #333;
          margin-bottom: 0.5rem;
          font-weight: 600;
        }

        .org-info {
          color: #666;
          font-size: 0.9rem;
        }

        .login-form {
          padding: 2rem;
        }

        .form-group {
          margin-bottom: 1.5rem;
        }

        label {
          display: block;
          margin-bottom: 0.5rem;
          color: #333;
          font-weight: 500;
          font-size: 0.9rem;
        }

        input {
          width: 100%;
          padding: 0.75rem 1rem;
          border: 2px solid #e0e0e0;
          border-radius: 8px;
          font-size: 1rem;
          transition: all 0.3s;
        }

        input:focus {
          outline: none;
          border-color: ${primaryColor};
          box-shadow: 0 0 0 3px ${primaryColor}20;
        }

        .btn-login {
          width: 100%;
          padding: 0.875rem;
          background: ${primaryColor};
          color: white;
          border: none;
          border-radius: 8px;
          font-size: 1rem;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.3s;
        }

        .btn-login:hover {
          background: ${adjustColor(primaryColor, -10)};
          transform: translateY(-1px);
          box-shadow: 0 4px 12px ${primaryColor}40;
        }

        .btn-login:active {
          transform: translateY(0);
        }

        .error-message {
          background: #fff5f5;
          color: #e74c3c;
          padding: 0.75rem;
          border-radius: 6px;
          margin-bottom: 1rem;
          font-size: 0.9rem;
          border: 1px solid #ffdddd;
        }

        .login-footer {
          padding: 0 2rem 2rem;
          text-align: center;
        }

        .forgot-password {
          color: ${primaryColor};
          text-decoration: none;
          font-size: 0.9rem;
          transition: opacity 0.3s;
        }

        .forgot-password:hover {
          opacity: 0.7;
        }

        .subdomain-info {
          margin-top: 1rem;
          padding-top: 1rem;
          border-top: 1px solid #f0f0f0;
          color: #999;
          font-size: 0.75rem;
        }

        @media (max-width: 480px) {
          .login-container { margin: 0.5rem; }
          .login-header { padding: 2rem 1.5rem; }
          .login-form { padding: 1.5rem; }
        }
      </style>
    </head>
    <body>
      <div class="login-container">
        <div class="login-header">
          <img src="${logoUrl}" alt="${companyName}" class="company-logo">
          <h1 class="company-name">${companyName}</h1>
          <div class="org-info">
            ${org.department && org.department !== 'main' ? `${formatDepartment(org.department)} Division` : ''}
          </div>
        </div>

        <form class="login-form" id="loginForm">
          ${errorMessage ? `<div class="error-message">${errorMessage}</div>` : ''}

          <input type="hidden" name="return" value="${returnUrl}">

          <div class="form-group">
            <label for="username">Username</label>
            <input
              type="text"
              id="username"
              name="username"
              required
              autofocus
              placeholder="Enter your username"
              autocomplete="username"
            >
          </div>

          <div class="form-group">
            <label for="password">Password</label>
            <input
              type="password"
              id="password"
              name="password"
              required
              placeholder="Enter your password"
              autocomplete="current-password"
            >
          </div>

          <button type="submit" class="btn-login">
            Sign In
          </button>
        </form>

        <div class="login-footer">
          <a href="/forgot-password" class="forgot-password">Forgot your password?</a>
          <div class="subdomain-info">
            ${org.subdomain}.agentservient.com
          </div>
        </div>
      </div>

      <script>
        // Wait for DOM to be ready
        document.addEventListener('DOMContentLoaded', function() {
          const form = document.getElementById('loginForm');

          if (form) {
            form.addEventListener('submit', function(e) {
              e.preventDefault();
              e.stopPropagation();

              // Get form values
              const usernameInput = document.getElementById('username');
              const passwordInput = document.getElementById('password');

              if (!usernameInput || !passwordInput) {
                console.error('Form inputs not found');
                return false;
              }

              const username = usernameInput.value;
              const password = passwordInput.value;

              // Make AJAX request
              fetch('/api/auth/login', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  username: username,
                  password: password
                })
              })
              .then(response => response.json())
              .then(data => {
                if (data.success) {
                  // Cookie is set by server with httpOnly flag (secure)
                  // No need to store anything in localStorage
                  window.location.href = '/index.html';
                } else {
                  // Show error message
                  let errorDiv = document.querySelector('.error-message');
                  if (!errorDiv) {
                    errorDiv = document.createElement('div');
                    errorDiv.className = 'error-message';
                    form.insertBefore(errorDiv, form.firstChild);
                  }
                  errorDiv.textContent = data.message || 'Invalid credentials';
                  errorDiv.style.display = 'block';
                }
              })
              .catch(error => {
                console.error('Login error:', error);
                alert('Login failed. Please try again.');
              });

              return false;
            });
          }
        });
      </script>
    </body>
    </html>
  `);
});

/**
 * POST /api/auth/login - Process login
 */
router.post('/api/auth/login', async (req, res) => {
  try {
    console.log('=== LOGIN ATTEMPT DEBUG ===');
    console.log('Request body:', req.body);
    console.log('Org context:', req.orgContext);
    console.log('===========================');

    const { username, email, password } = req.body;
    const returnUrl = req.body.return || '/index.html';
    const loginField = username || email;
    const org = req.orgContext;

    if (!org) {
      return res.status(400).json({
        error: 'Organization required',
        message: 'Access must be through organization subdomain',
        debug: 'No org context found'
      });
    }

    if (!loginField || !password) {
      if (isFormSubmission(req)) {
        return res.redirect('/login?error=missing_credentials');
      }
      return res.status(400).json({
        error: 'Missing credentials',
        message: 'Username and password are required'
      });
    }

    const store = req.app.locals.store;

    // Find user in the organization - try both username and email fields
    let users = await store.find('users', {
      username: loginField,
      orgId: org.orgId,
      status: 'active'
    });

    if (users.length === 0) {
      users = await store.find('users', {
        email: loginField,
        orgId: org.orgId,
        status: 'active'
      });
    }

    // System admin fallback - allow system admins to login to any org subdomain
    const envConfig = req.envConfig || { allowSystemAdminLogin: true, secure: false, cookieDomain: null };
    if (users.length === 0 && envConfig.allowSystemAdminLogin) {
      // Try to find system admin by username
      users = await store.find('users', {
        username: loginField,
        orgId: 'system',
        status: 'active'
      });

      // If still not found, try by email
      if (users.length === 0) {
        users = await store.find('users', {
          email: loginField,
          orgId: 'system',
          status: 'active'
        });
      }

      if (users.length > 0) {
        logger.info('System admin login to org subdomain', {
          loginField,
          targetOrg: org.subdomain,
          environment: envConfig.name
        });
      }
    }

    if (users.length === 0) {
      logger.warn('Failed login - user not found', {
        loginField,
        org: org.subdomain
      });

      // Log failed attempt
      await logLoginAttempt({
        username: loginField,
        success: false,
        ipAddress: req.ip || req.connection?.remoteAddress,
        userAgent: req.headers['user-agent'],
        orgId: org.orgId,
        failureReason: 'user_not_found'
      });

      if (isFormSubmission(req)) {
        return res.redirect('/login?error=invalid_credentials');
      }

      return res.status(401).json({
        error: 'Invalid credentials',
        message: 'Username or password is incorrect'
      });
    }

    const user = users[0];

    // DEBUG: Log user data
    console.log('=== USER DATA ===');
    console.log('user._key:', user._key);
    console.log('user.orgId:', user.orgId);
    console.log('user.role:', user.role);
    console.log('org._key:', org._key);
    console.log('org.orgId:', org.orgId);
    console.log('================');

    // Verify password
    const passwordValid = await bcrypt.compare(password, user.passwordHash || user.password_hash || user.password);

    if (!passwordValid) {
      logger.warn('Failed login - invalid password', {
        loginField,
        org: org.subdomain
      });

      // Log failed attempt
      await logLoginAttempt({
        userId: user._key,
        username: loginField,
        success: false,
        ipAddress: req.ip || req.connection?.remoteAddress,
        userAgent: req.headers['user-agent'],
        orgId: org.orgId,
        failureReason: 'invalid_password'
      });

      if (isFormSubmission(req)) {
        return res.redirect('/login?error=invalid_credentials');
      }

      return res.status(401).json({
        error: 'Invalid credentials',
        message: 'Username or password is incorrect'
      });
    }

    // Generate JWT
    // CRITICAL: Use org._key (ArangoDB key) NOT org.orgId (Salesforce org ID)
    // For system admins, use 'system' as org_id so they can access any org
    const jwtOrgId = user.orgId === 'system' ? 'system' : org._key;

    const token = jwt.sign(
      {
        user_id: user._key,
        email: user.email || user.username,
        name: user.name || (user.email || user.username)?.split('@')[0] || 'User',
        role: user.role || 'user',
        org_id: jwtOrgId,
        org_subdomain: org.subdomain,
        permissions: user.permissions || []
      },
      process.env.JWT_SECRET || 'servient_jwt_secret_dev_12345_change_in_production',
      {
        expiresIn: '24h',
        issuer: 'agentservient.com',
        audience: org.subdomain
      }
    );

    logger.info('Successful login', {
      user: loginField,
      org: org.subdomain
    });

    // Initialize audit service and log successful login
    if (store?.db) {
      await initAuditService(store.db);
    }

    // Create session and log successful login
    const sessionId = await createSession(user._key, {
      orgId: org.orgId,
      ipAddress: req.ip || req.connection?.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    await logLoginAttempt({
      userId: user._key,
      username: loginField,
      success: true,
      ipAddress: req.ip || req.connection?.remoteAddress,
      userAgent: req.headers['user-agent'],
      orgId: org.orgId,
      sessionId: sessionId
    });

    // Get company name from org context for response
    const companyName = org.org_name || org.name || 'Organization';

    // ALWAYS set httpOnly cookie (secure in production)
    const cookieOptions = getCookieOptions(envConfig);
    res.cookie('auth_token', token, cookieOptions);

    // Also set session ID cookie for session tracking
    if (sessionId) {
      res.cookie('session_id', sessionId, { ...cookieOptions, httpOnly: true });
    }

    // API request - return JSON (without token for security)
    if (req.headers['content-type']?.includes('application/json')) {
      return res.json({
        success: true,
        user: {
          id: user._key,
          email: user.email,
          name: user.name || user.email.split('@')[0],
          role: user.role || 'user',
          organization: companyName
        }
      });
    }

    // Form submission - redirect
    res.redirect('/index.html');

  } catch (error) {
    logger.error('Login error', error);

    if (isFormSubmission(req)) {
      return res.redirect('/login?error=system');
    }

    res.status(500).json({
      error: 'Login failed',
      message: 'An error occurred during login'
    });
  }
});

/**
 * GET /api/auth/logout - Logout
 */
router.get('/api/auth/logout', (req, res) => {
  res.clearCookie('auth_token');
  res.redirect('/login');
});

// Helper functions
function isFormSubmission(req) {
  return !req.headers['content-type']?.includes('application/json');
}

function getErrorMessage(errorCode) {
  const messages = {
    'expired': 'Your session has expired. Please login again.',
    'invalid_token': 'Invalid authentication. Please login again.',
    'wrong_org': 'Your account belongs to a different organization.',
    'inactive': 'Your account is no longer active.',
    'missing_credentials': 'Please enter both username and password.',
    'invalid_credentials': 'Username or password is incorrect.',
    'system': 'A system error occurred. Please try again.'
  };
  return messages[errorCode] || 'An error occurred. Please try again.';
}

function generatePlaceholderLogo(orgName) {
  const initials = orgName.split(' ')
    .map(word => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return `https://ui-avatars.com/api/?name=${encodeURIComponent(initials)}&background=667eea&color=fff&size=200&font-size=0.5`;
}

function formatDepartment(dept) {
  return dept.charAt(0).toUpperCase() + dept.slice(1).toLowerCase();
}

function adjustColor(color, percent) {
  const num = parseInt(color.replace('#', ''), 16);
  const amt = Math.round(2.55 * percent);
  const R = Math.min(255, Math.max(0, (num >> 16) + amt));
  const G = Math.min(255, Math.max(0, (num >> 8 & 0x00FF) + amt));
  const B = Math.min(255, Math.max(0, (num & 0x0000FF) + amt));

  return '#' + [R, G, B].map(x => {
    const hex = x.toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  }).join('');
}

export default router;