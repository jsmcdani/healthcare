// src/server/server.js - COMPLETE with ServiceMeshGateway Integration
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import jsforce from 'jsforce';
import Redis from 'ioredis';
import { Database } from 'arangojs';
import crypto from 'crypto';

import appConfig from '../../config/index.js';
import { routes } from '../api/routes.js';
import { PooledMCPOrchestrator } from '../mcp/orchestrator-pooled.js';
import { ServiceMeshGateway } from '../mcp/ServiceMeshGateway.js';
import { BridgeAgent } from '../mcp/BridgeAgent.js';
import { Logger } from '../utils/logger.js';

// Load .env
dotenv.config();

// __dirname fix for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize logger
const logger = new Logger('Server');

// Express setup
const app = express();
const port = appConfig.port || process.env.PORT || 3001;

// Security headers
app.use(helmet({ contentSecurityPolicy: appConfig.isProduction }));

// CORS - Updated for identity propagation
app.use(cors({
  origin: appConfig.isProduction
    ? appConfig.allowedOrigins
    : '*',
  methods: ['GET','POST','PUT','DELETE','OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Instance-Url',
    'X-SF-Session-ID',
    'X-SF-Instance-URL',
    'X-Org-ID',           // Add org context
    'X-User-ID',          // Add user context
    'X-Context-Type',     // Add context type (user-context/integration-context)
    'X-Run-As-User'       // Add run-as-user flag
  ],
  credentials: true
}));

// Body parsing
app.use(express.json({ limit: appConfig.bodyLimit || '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Session (for OAuth)
app.use(session({
  secret: process.env.SESSION_SECRET || appConfig.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: { secure: appConfig.isProduction }
}));

// Salesforce OAuth2 configuration
const oauth2 = new jsforce.OAuth2({
  loginUrl: process.env.SALESFORCE_LOGIN_URL || appConfig.salesforce.loginUrl,
  clientId: process.env.SALESFORCE_CLIENT_ID || appConfig.salesforce.clientId,
  clientSecret: process.env.SALESFORCE_CLIENT_SECRET || appConfig.salesforce.clientSecret,
  redirectUri: `${process.env.PUBLIC_URL || appConfig.publicUrl}/oauth/callback`
});

// --- Identity Propagation Middleware ---
app.use('/api', (req, res, next) => {
  // Extract identity context from headers and body
  const orgId = req.get('X-Org-ID') || req.body?.orgId;
  const userId = req.get('X-User-ID') || req.body?.userId;
  const contextType = req.get('X-Context-Type') || req.body?.contextType || 'integration-context';
  const runAsUser = req.get('X-Run-As-User') === 'true' || req.body?.runAsUser === true || contextType === 'user-context';
  
  // Salesforce session info
  const salesforceToken = req.get('Authorization')?.replace('Bearer ', '') || 
                         req.get('X-SF-Session-ID') || 
                         req.session?.sfAccessToken;
  const instanceUrl = req.get('X-SF-Instance-URL') || 
                     req.session?.sfInstanceUrl;
  
  // Set context on request for ServiceMeshGateway
  req.identityContext = {
    orgId,
    userId,
    contextType,
    runAsUser,
    salesforceToken,
    instanceUrl,
    requestId: crypto.randomUUID(),
    timestamp: new Date().toISOString()
  };
  
  // Set individual properties for backward compatibility
  req.orgId = orgId;
  req.userId = userId;
  req.contextType = contextType;
  req.runAsUser = runAsUser;
  req.salesforceToken = salesforceToken;
  req.instanceUrl = instanceUrl;
  
  logger.debug('Identity context extracted', {
    orgId,
    userId,
    contextType,
    runAsUser,
    hasToken: Boolean(salesforceToken),
    path: req.path
  });
  
  next();
});

// --- OAuth Routes ---

// 1) Redirect user to Salesforce login
app.get('/auth/login', (req, res) => {
  const authUrl = oauth2.getAuthorizationUrl({
    scope: 'api refresh_token openid web'
  });
  res.redirect(authUrl);
});

// 2) OAuth callback
app.get('/oauth/callback', async (req, res, next) => {
  const conn = new jsforce.Connection({ oauth2 });
  try {
    // Exchange code for access token
    await conn.authorize(req.query.code);
    
    // Get user info
    const userInfo = await conn.identity();
    
    // Store in session with full context
    req.session.sfAccessToken = conn.accessToken;
    req.session.sfInstanceUrl = conn.instanceUrl;
    req.session.sfUserId = userInfo.user_id;
    req.session.sfOrgId = userInfo.organization_id;
    req.session.sfUserName = userInfo.username;
    
    logger.info('OAuth callback successful', {
      userId: userInfo.user_id,
      orgId: userInfo.organization_id,
      username: userInfo.username
    });
    
    // Redirect home or to your test LWC page
    res.redirect('/');
  } catch (err) {
    logger.error('OAuth callback failed:', err);
    next(err);
  }
});

// --- Initialize Cache (Redis) and Store (ArangoDB) ---

const redis = new Redis({
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: parseInt(process.env.REDIS_PORT || '6379'),
  password: process.env.REDIS_PASSWORD || undefined,
  db: parseInt(process.env.REDIS_DB || '0')
});
const arango = new Database({
  url: process.env.ARANGO_URL || appConfig.arango.url,
  databaseName: process.env.ARANGO_DATABASE || appConfig.arango.database,
  auth: {
    username: process.env.ARANGO_USERNAME || appConfig.arango.username,
    password: process.env.ARANGO_PASSWORD || appConfig.arango.password
  }
});

// --- Service Mesh Gateway Request Handler ---
async function handleServiceMeshRequest(req, res, next) {
  try {
    const startTime = Date.now();
    
    // Create service mesh request
    const meshRequest = {
      path: req.path,
      method: req.method,
      body: req.body,
      query: req.query,
      headers: req.headers,
      identityContext: req.identityContext
    };
    
    // Route through service mesh gateway
    const response = await serviceMeshGateway.routeRequest(meshRequest, req.identityContext);
    
    const duration = Date.now() - startTime;
    
    // Add performance headers
    res.set({
      'X-Response-Time': `${duration}ms`,
      'X-Request-ID': req.identityContext.requestId,
      'X-Service-Mesh': 'true'
    });
    
    logger.info('Service mesh request completed', {
      path: req.path,
      method: req.method,
      orgId: req.identityContext.orgId,
      duration,
      success: true
    });
    
    res.json(response);
    
  } catch (error) {
    const duration = Date.now() - startTime;
    
    logger.error('Service mesh request failed', {
      path: req.path,
      method: req.method,
      orgId: req.identityContext?.orgId,
      duration,
      error: error.message
    });
    
    // Handle service mesh errors
    const statusCode = error.statusCode || 500;
    res.status(statusCode).json({
      success: false,
      error: {
        message: error.message,
        code: error.code,
        requestId: req.identityContext?.requestId
      }
    });
  }
}

// --- Bootstrap Services and Mount Routes ---

let serviceMeshGateway;
let bridgeAgent;

(async () => {
  try {
    logger.info('Starting Servient API Server initialization');
    
    // Initialize MCP Orchestrator
    const orchestrator = new PooledMCPOrchestrator({
      cache: redis,
      store: arango,
      config: appConfig
    });
    await orchestrator.initialize();
    logger.info('MCP Orchestrator initialized');
    
    // Initialize Service Mesh Gateway
    serviceMeshGateway = new ServiceMeshGateway({
      ...appConfig.serviceMesh,
      domainName: appConfig.domainName || 'servient-domain'
    });
    
    await serviceMeshGateway.initialize({
      serviceRegistry: orchestrator.serviceRegistry,
      cache: redis,
      batchAnalytics: orchestrator.batchAnalytics
    });
    logger.info('Service Mesh Gateway initialized');
    
    // Initialize Bridge Agent
    bridgeAgent = new BridgeAgent({
      ...appConfig.bridge,
      domainName: appConfig.domainName || 'servient-domain'
    });
    
    await bridgeAgent.initialize({
      serviceMeshGateway: serviceMeshGateway,
      cache: redis,
      batchAnalytics: orchestrator.batchAnalytics
    });
    logger.info('Bridge Agent initialized');
    
    // Set bridge agent on service mesh gateway
    serviceMeshGateway.bridgeAgent = bridgeAgent;
    
    // --- API Routes with Service Mesh Integration ---
    
    // Bridge endpoints (external domain communication)
    app.use('/api/bridge', async (req, res, next) => {
      try {
        const response = await bridgeAgent.routeRequest(req.body, req.identityContext);
        res.json(response);
      } catch (error) {
        next(error);
      }
    });
    
    // Service mesh routes - these go through the gateway
    const serviceMeshRoutes = [
      '/api/logs/*',
      '/api/deployment/*', 
      '/api/flows/*',
      '/api/apex/*',
      '/api/analytics/*',
      '/api/meta/*'
    ];
    
    for (const routePattern of serviceMeshRoutes) {
      const expressPattern = routePattern.replace('*', '*');
      app.use(expressPattern, handleServiceMeshRequest);
    }
    
    // Direct routes (bypass service mesh) - for services that don't need mesh
    app.use('/api/direct', routes(orchestrator, orchestrator));
    
    // Service mesh management endpoints
    app.get('/api/mesh/stats', async (req, res) => {
      try {
        const stats = await serviceMeshGateway.getGatewayStats();
        res.json({
          success: true,
          stats,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        res.status(500).json({ success: false, error: error.message });
      }
    });
    
    app.get('/api/mesh/health', async (req, res) => {
      try {
        const health = await serviceMeshGateway.getServiceHealth();
        res.json({
          success: true,
          health,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        res.status(500).json({ success: false, error: error.message });
      }
    });
    
    app.get('/api/bridge/stats', async (req, res) => {
      try {
        const stats = await bridgeAgent.getBridgeStats();
        res.json({
          success: true,
          stats,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        res.status(500).json({ success: false, error: error.message });
      }
    });
    
    // Bridge domain management
    app.post('/api/bridge/domains', async (req, res) => {
      try {
        const { domainName, mcpUrl, credentials, options } = req.body;
        const result = await bridgeAgent.registerExternalDomain(domainName, mcpUrl, credentials, options);
        res.json({
          success: true,
          result,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        res.status(500).json({ success: false, error: error.message });
      }
    });
    
    app.delete('/api/bridge/domains/:domainName', async (req, res) => {
      try {
        const { domainName } = req.params;
        const result = await bridgeAgent.disconnectDomain(domainName);
        res.json({
          success: true,
          result,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        res.status(500).json({ success: false, error: error.message });
      }
    });
    
    // Circuit breaker management
    app.post('/api/mesh/circuit-breaker/:serviceName/reset', async (req, res) => {
      try {
        const { serviceName } = req.params;
        const result = await serviceMeshGateway.resetCircuitBreaker(serviceName);
        res.json({
          success: true,
          result,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        res.status(500).json({ success: false, error: error.message });
      }
    });
    
    // Health check - Enhanced with service mesh info
    app.get('/health', async (req, res) => {
      try {
        const health = {
          status: 'OK',
          uptime: `${process.uptime().toFixed(0)}s`,
          timestamp: new Date().toISOString(),
          services: {
            orchestrator: 'healthy',
            serviceMesh: serviceMeshGateway ? 'healthy' : 'not_initialized',
            bridgeAgent: bridgeAgent ? 'healthy' : 'not_initialized'
          }
        };
        
        if (serviceMeshGateway) {
          const meshHealth = await serviceMeshGateway.getServiceHealth();
          health.serviceMesh = {
            status: 'healthy',
            services: Object.keys(meshHealth).length,
            healthyServices: Object.values(meshHealth).filter(s => s.isHealthy).length
          };
        }
        
        if (bridgeAgent) {
          const bridgeStats = await bridgeAgent.getBridgeStats();
          health.bridgeAgent = {
            status: 'healthy',
            externalDomains: bridgeStats.statistics.externalDomains,
            activeConnections: bridgeStats.statistics.activeConnections
          };
        }
        
        res.status(200).json(health);
      } catch (error) {
        res.status(500).json({
          status: 'ERROR',
          error: error.message,
          timestamp: new Date().toISOString()
        });
      }
    });

    // 404 fallback
    app.use((req, res) => {
      res.status(404).json({
        error: `Endpoint not found: ${req.method} ${req.originalUrl}`,
        availableRoutes: [
          'GET /health',
          'GET /api/mesh/stats',
          'GET /api/mesh/health', 
          'GET /api/bridge/stats',
          'POST /api/bridge/domains',
          'POST /api/logs/*',
          'POST /api/apex/*',
          'POST /api/flows/*',
          'POST /api/analytics/*'
        ]
      });
    });

    // Global error handler - Enhanced with service mesh context
    app.use((err, req, res, next) => {
      const errorContext = {
        timestamp: new Date().toISOString(),
        method: req.method,
        path: req.path,
        orgId: req.identityContext?.orgId,
        userId: req.identityContext?.userId,
        requestId: req.identityContext?.requestId
      };
      
      logger.error('Request error', { ...errorContext, error: err.message, stack: err.stack });
      
      res.status(err.status || 500).json({
        success: false,
        error: {
          message: err.message || 'Internal Server Error',
          requestId: req.identityContext?.requestId,
          ...(appConfig.isProduction ? {} : { stack: err.stack })
        }
      });
    });

    // Start server
    app.listen(port, '0.0.0.0', () => {
      console.log(`
=========================================
🚀 Servient API Server with Service Mesh
📡 Listening on port ${port}
🌐 Public URL: ${process.env.PUBLIC_URL || appConfig.publicUrl}
🕸️  Service Mesh: ${serviceMeshGateway ? 'Active' : 'Inactive'}
🌉 Bridge Agent: ${bridgeAgent ? 'Active' : 'Inactive'}  
=========================================
      `);
    });

  } catch (initErr) {
    logger.error('Failed to start server:', initErr);
    process.exit(1);
  }
})();

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully');
  
  if (bridgeAgent) {
    await bridgeAgent.shutdown();
  }
  
  if (serviceMeshGateway) {
    await serviceMeshGateway.shutdown();
  }
  
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down gracefully');
  
  if (bridgeAgent) {
    await bridgeAgent.shutdown();
  }
  
  if (serviceMeshGateway) {
    await serviceMeshGateway.shutdown();
  }
  
  process.exit(0);
});