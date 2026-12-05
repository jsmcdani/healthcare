// api/middleware/subdomain-validator.js
import { Logger } from '../../utils/logger.js';

const logger = new Logger('SubdomainValidator');

/**
 * Validates that the subdomain exists and loads org context
 * This MUST run before any other middleware
 */
export const subdomainValidator = (options = {}) => {
  const {
    allowRoot = true,  // Allow requests to root domain
    loginPath = '/login',
    errorPath = '/error/invalid-org'
  } = options;

  return async (req, res, next) => {
    try {
      // Extract subdomain from host or X-Org-Subdomain header
      const host = req.headers.host || '';
      const subdomain = req.headers['x-org-subdomain'] || extractSubdomain(host);

      // Root domain access (no subdomain)
      if (!subdomain) {
        if (allowRoot) {
          req.orgContext = null;
          return next();
        } else {
          return res.status(404).json({
            error: 'Organization not found',
            message: 'Please access this application through your organization subdomain'
          });
        }
      }

      // Validate subdomain exists in database
      const store = req.app.locals.store;
      if (!store) {
        logger.error('Store not available for subdomain validation');
        return res.status(500).json({ error: 'Service temporarily unavailable' });
      }

      // Look up organization by subdomain
      const orgs = await store.find('organizations', { subdomain: subdomain });

      if (orgs.length === 0) {
        logger.warn('Invalid subdomain attempted', { subdomain, host });

        // For API requests, return JSON error
        if (req.originalUrl.startsWith('/api/')) {
          return res.status(404).json({
            error: 'Organization not found',
            message: `The organization '${subdomain}' does not exist`,
            subdomain: subdomain
          });
        }

        // For web requests, show error page
        return res.status(404).send(`
          <!DOCTYPE html>
          <html>
          <head>
            <title>Organization Not Found</title>
            <style>
              body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                display: flex;
                justify-content: center;
                align-items: center;
                height: 100vh;
                margin: 0;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
              }
              .error-box {
                background: white;
                padding: 2rem 3rem;
                border-radius: 10px;
                box-shadow: 0 20px 40px rgba(0,0,0,0.1);
                text-align: center;
                max-width: 400px;
              }
              h1 { color: #333; margin-bottom: 0.5rem; }
              p { color: #666; margin: 1rem 0; }
              .subdomain {
                font-family: monospace;
                background: #f5f5f5;
                padding: 0.5rem 1rem;
                border-radius: 5px;
                color: #e74c3c;
                margin: 1rem 0;
              }
              a {
                color: #667eea;
                text-decoration: none;
                font-weight: 600;
              }
            </style>
          </head>
          <body>
            <div class="error-box">
              <h1>Organization Not Found</h1>
              <p>The organization you're trying to access doesn't exist:</p>
              <div class="subdomain">${subdomain}.agentservient.com</div>
              <p>Please check your URL or contact your administrator.</p>
              <p><a href="https://agentservient.com">Go to main site →</a></p>
            </div>
          </body>
          </html>
        `);
      }

      const organization = orgs[0];

      // Check if organization is active
      if (organization.status !== 'active') {
        logger.warn('Inactive organization accessed', { subdomain, status: organization.status });

        if (req.originalUrl.startsWith('/api/')) {
          return res.status(403).json({
            error: 'Organization suspended',
            message: 'This organization is currently inactive. Please contact support.',
            status: organization.status
          });
        }

        return res.status(403).send(`
          <!DOCTYPE html>
          <html>
          <head>
            <title>Organization Suspended</title>
            <style>
              body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                display: flex;
                justify-content: center;
                align-items: center;
                height: 100vh;
                margin: 0;
                background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%);
              }
              .error-box {
                background: white;
                padding: 2rem 3rem;
                border-radius: 10px;
                box-shadow: 0 20px 40px rgba(0,0,0,0.1);
                text-align: center;
                max-width: 400px;
              }
              h1 { color: #333; margin-bottom: 0.5rem; }
              p { color: #666; margin: 1rem 0; }
            </style>
          </head>
          <body>
            <div class="error-box">
              <h1>Organization Suspended</h1>
              <p>This organization is currently inactive.</p>
              <p>Please contact your administrator or support for assistance.</p>
            </div>
          </body>
          </html>
        `);
      }

      // Attach organization context to request
      req.orgContext = {
        orgId: organization._key,
        subdomain: organization.subdomain,
        name: organization.org_name || organization.name,
        customer: organization.customer_name,
        department: organization.department,
        features: organization.features || [],
        settings: organization.settings || {},
        branding: organization.branding || {}
      };

      // Add to response locals for template rendering
      res.locals.organization = req.orgContext;

      logger.debug('Organization validated', {
        subdomain,
        orgId: organization._key,
        customer: organization.customer_name
      });

      next();

    } catch (error) {
      logger.error('Subdomain validation error', error);

      if (req.originalUrl.startsWith('/api/')) {
        return res.status(500).json({
          error: 'Service error',
          message: 'Unable to validate organization'
        });
      }

      return res.status(500).send(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Service Error</title>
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
            .error-box {
              background: white;
              padding: 2rem 3rem;
              border-radius: 10px;
              box-shadow: 0 10px 30px rgba(0,0,0,0.1);
              text-align: center;
            }
          </style>
        </head>
        <body>
          <div class="error-box">
            <h1>Service Temporarily Unavailable</h1>
            <p>Please try again in a few moments.</p>
          </div>
        </body>
        </html>
      `);
    }
  };
};

function extractSubdomain(host) {
  // Remove port if present
  const hostname = host.split(':')[0];

  // Check if it's an IP address or localhost
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname === 'localhost') {
    return null;
  }

  // Check if hostname ends with .localhost (local development subdomain)
  // e.g., cscsw-full.localhost:3001 should be treated as localhost (no subdomain validation)
  if (hostname.endsWith('.localhost')) {
    return null;
  }

  // Extract subdomain (everything before the last two parts)
  const parts = hostname.split('.');
  if (parts.length > 2) {
    // Return everything except the last two parts (domain.com)
    return parts.slice(0, -2).join('.');
  }

  return null;
}

export default subdomainValidator;