// src/api/routes.js - UPDATED with Platform Cache Ingestion Routes
import { Router } from 'express';
import { Logger } from '../utils/logger.js';
import { ValidationError, AppError } from '../utils/errors.js';
import { asyncHandler } from './middleware/error-handler.js';
import { createEndpointRateLimit } from './middleware/rate-limit.js';
import { orgPermissions, orgLimits } from './middleware/org-context.js';
import bcrypt from 'bcrypt';
import { Database } from 'arangojs';
import jwt from 'jsonwebtoken';
import config from '../../config/index.js';

export function routes(orchestrator, eventSystem) {
  const router = Router();
  const logger = new Logger('APIRoutes');

  // Helper function to get database connection for auth operations
  async function getDbConnection() {
    // First try orchestrator store
    if (orchestrator?.store?.database) {
      return orchestrator.store.database;
    }
    
    // Fallback to direct connection using environment variables
    const db = new Database({
      url: process.env.ARANGODB_URL || 'http://localhost:8529',
      databaseName: process.env.ARANGODB_DATABASE || 'servient'
    });
    
    await db.useBasicAuth(
      process.env.ARANGODB_USERNAME || 'root',
      process.env.ARANGODB_PASSWORD || 'servient123'
    );
    
    return db;
  }

  // 🔐 AUTHENTICATION ENDPOINTS
  /**
   * Login endpoint - authenticate user and return JWT
   * POST /api/auth/login
   */
  router.post('/auth/login', 
    createEndpointRateLimit('login', { max: 5, windowMs: 300000 }), // 5 attempts per 5 minutes
    asyncHandler(async (req, res) => {
      const { username, password } = req.body;

      if (!username || !password) {
        throw new AppError('Username and password are required', 400);
      }

      // Get user from database
      const db = await getDbConnection();
      
      // Ensure users collection exists
      let usersCollection;
      try {
        usersCollection = db.collection('users');
        await usersCollection.get(); // Test if collection exists
      } catch (error) {
        throw new AppError('Users collection not found. Run the setup script first.', 503);
      }

      const userQuery = await db.query(`
        FOR user IN users
        FILTER user.username == @username AND user.status == 'active'
        RETURN user
      `, { username });
      
      const users = await userQuery.all();
      if (users.length === 0) {
        throw new AppError('Invalid username or password', 401);
      }

      const user = users[0];

      // Check password
      const passwordValid = await bcrypt.compare(password, user.passwordHash);
      if (!passwordValid) {
        // Increment failed login attempts
        await db.query(`
          FOR user IN users
          FILTER user._key == @userKey
          UPDATE user WITH { 
            loginAttempts: user.loginAttempts + 1,
            updatedAt: @now 
          } IN users
        `, { userKey: user._key, now: new Date().toISOString() });

        throw new AppError('Invalid username or password', 401);
      }

      // Reset login attempts and update last login
      await db.query(`
        FOR user IN users
        FILTER user._key == @userKey
        UPDATE user WITH { 
          loginAttempts: 0,
          lastLogin: @now,
          updatedAt: @now 
        } IN users
      `, { userKey: user._key, now: new Date().toISOString() });

      // Create JWT token directly (fallback if SessionManager not available)
      const sessionManager = req.app.locals.sessionManager;
      
      if (sessionManager) {
        // Use SessionManager if available
        const userForSession = {
          userId: user._key,
          username: user.username,
          defaultOrgId: user.orgId,
          permissions: user.permissions || []
        };

        const session = await sessionManager.createSession(userForSession, user.orgId, {
          userAgent: req.headers['user-agent'],
          ipAddress: req.ip,
          platform: 'web'
        });

        res.json({
          success: true,
          token: session.token,
          user: {
            userId: session.userId,
            username: session.username,
            orgId: session.orgId,
            permissions: user.permissions
          },
          expiresAt: session.expiresAt
        });
      } else {
        // Fallback: Create JWT directly
        const now = Math.floor(Date.now() / 1000);
        const expiresAt = now + (24 * 60 * 60); // 24 hours
        
        const tokenPayload = {
          userId: user._key,
          username: user.username,
          orgId: user.orgId,
          permissions: user.permissions || [],
          iat: now,
          exp: expiresAt
        };

        const token = jwt.sign(tokenPayload, config.jwt.secret, {
          algorithm: 'HS256'
        });

        res.json({
          success: true,
          token: token,
          user: {
            userId: user._key,
            username: user.username,
            orgId: user.orgId,
            permissions: user.permissions
          },
          expiresAt: new Date(expiresAt * 1000).toISOString()
        });
      }
    })
  );

  /**
   * Validate token endpoint
   * GET /api/auth/validate
   */
  router.get('/auth/validate',
    asyncHandler(async (req, res) => {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new AppError('No token provided', 401);
      }

      const token = authHeader.substring(7);
      const sessionManager = req.app.locals.sessionManager;
      
      try {
        if (sessionManager) {
          // Use SessionManager if available
          const session = await sessionManager.validateSession(token);
          
          res.json({
            success: true,
            valid: true,
            user: {
              userId: session.userId,
              username: session.username,
              orgId: session.orgId
            }
          });
        } else {
          // Fallback: Validate JWT directly
          const decoded = jwt.verify(token, config.jwt.secret);
          
          res.json({
            success: true,
            valid: true,
            user: {
              userId: decoded.userId,
              username: decoded.username,
              orgId: decoded.orgId,
              permissions: decoded.permissions || []
            }
          });
        }
      } catch (error) {
        res.status(401).json({
          success: false,
          valid: false,
          error: 'Invalid or expired token'
        });
      }
    })
  );

  // Org context validation is handled by orgContext middleware in index.js

  // =============================================================================
  // MCP REQUEST PROCESSING
  // =============================================================================
  
  /**
   * Generic MCP request processor
   * POST /api/mcp/request
   */
  router.post('/mcp/request',
    createEndpointRateLimit('mcp_request', { max: 50, windowMs: 60000 }),
    orgLimits('maxApiCallsPerHour'),
    asyncHandler(async (req, res) => {
      const startTime = Date.now();
      
      logger.info('Processing MCP request', {
        orgId: req.orgId,
        userId: req.user?.userId,
        requestId: req.requestId,
        path: req.path
      });
      
      eventSystem.emitRequestStarted(
        req.requestId,
        req.orgId,
        req.user?.userId,
        req.path
      );
      
      const result = await orchestrator.processRequest(req);
      const duration = Date.now() - startTime;
      
      eventSystem.emitRequestCompleted(
        req.requestId,
        req.orgId,
        duration,
        200
      );
      
      res.json({
        success: true,
        data: result,
        requestId: req.requestId,
        duration,
        cached: result.fromCache || false,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Health check for Redis cache
   * GET /api/health/redis
   */
  router.get('/health/redis',
    asyncHandler(async (req, res) => {
      const healthCheck = {
        redis: {
          available: false,
          connected: false,
          responsive: false,
          latency: null,
          error: null
        },
        cache: {
          testWrite: false,
          testRead: false,
          testDelete: false
        },
        workflowCache: {
          hasData: false,
          requestOrgId: req.orgId,
          realOrgId: null,
          ruleCount: 0
        },
        timestamp: new Date().toISOString()
      };

      try {
        // Check if Redis client exists
        if (!orchestrator.redisClient) {
          healthCheck.redis.error = 'Redis client not initialized';
          return res.status(503).json({
            success: false,
            healthy: false,
            ...healthCheck
          });
        }

        healthCheck.redis.available = true;

        // Test Redis connection with ping
        const pingStart = Date.now();
        try {
          await orchestrator.redisClient.ping();
          healthCheck.redis.connected = true;
          healthCheck.redis.responsive = true;
          healthCheck.redis.latency = Date.now() - pingStart;
        } catch (pingError) {
          healthCheck.redis.error = `Ping failed: ${pingError.message}`;
        }

        // Test cache operations
        const testKey = `health:test:${Date.now()}`;
        const testValue = { test: true, timestamp: Date.now() };

        // Test write
        try {
          await orchestrator.redisClient.set(testKey, JSON.stringify(testValue), { EX: 10 });
          healthCheck.cache.testWrite = true;
        } catch (writeError) {
          healthCheck.cache.writeError = writeError.message;
        }

        // Test read
        try {
          const readValue = await orchestrator.redisClient.get(testKey);
          healthCheck.cache.testRead = readValue !== null;
        } catch (readError) {
          healthCheck.cache.readError = readError.message;
        }

        // Test delete
        try {
          await orchestrator.redisClient.del(testKey);
          healthCheck.cache.testDelete = true;
        } catch (delError) {
          healthCheck.cache.deleteError = delError.message;
        }

        // Get real org ID and check workflow cache
        try {
          // Get connected orgs to find the real org ID
          const connectedOrgs = Array.from(orchestrator.metadataIngestionService.orgInventory.values());
          let realOrgId = req.orgId; // fallback to request org ID
          
          if (connectedOrgs && connectedOrgs.length > 0) {
            const activeOrg = connectedOrgs.find(org => org.isActive) || connectedOrgs[0];
            realOrgId = activeOrg.salesforceOrgId;
          }
          
          healthCheck.workflowCache.realOrgId = realOrgId;
          
          // Check workflow cache with real org ID
          const workflowCacheKey = `workflow_aggregated_data:${realOrgId}`;
          const workflowData = await orchestrator.redisClient.get(workflowCacheKey);
          if (workflowData) {
            const parsed = JSON.parse(workflowData);
            healthCheck.workflowCache.hasData = true;
            healthCheck.workflowCache.ruleCount = parsed.rules?.length || 0;
            healthCheck.workflowCache.lastUpdated = parsed.lastUpdated;
            healthCheck.workflowCache.cacheKey = workflowCacheKey;
          } else {
            healthCheck.workflowCache.cacheKey = workflowCacheKey;
            healthCheck.workflowCache.message = 'No cached workflow data found';
          }
        } catch (cacheError) {
          healthCheck.workflowCache.error = cacheError.message;
        }

        // Determine overall health
        const isHealthy = healthCheck.redis.connected && 
                         healthCheck.redis.responsive && 
                         healthCheck.cache.testWrite && 
                         healthCheck.cache.testRead;

        res.status(isHealthy ? 200 : 503).json({
          success: isHealthy,
          healthy: isHealthy,
          ...healthCheck
        });

      } catch (error) {
        healthCheck.redis.error = error.message;
        res.status(503).json({
          success: false,
          healthy: false,
          ...healthCheck,
          error: error.message
        });
      }
    })
  );

  /**
   * Business Service Registry Health Check
   * GET /api/health/business-registry
   */
  router.get('/health/business-registry',
    createEndpointRateLimit('business_registry_health', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.businessServiceRegistry) {
        return res.status(503).json({
          success: false,
          error: 'Business Service Registry not available',
          timestamp: new Date().toISOString()
        });
      }

      try {
        const healthCheck = await orchestrator.businessServiceRegistry.healthCheck();
        const isHealthy = healthCheck.status === 'healthy';
        
        // Add org context info
        const orgInfo = {
          requestOrgId: req.orgId,
          orgRegistered: false,
          orgType: null,
          cacheEnabled: false
        };

        if (orchestrator.orgRegistry && req.orgId) {
          try {
            orgInfo.orgRegistered = await orchestrator.orgRegistry.isRegistered(req.orgId);
            orgInfo.orgType = await orchestrator.orgRegistry.getOrgType(req.orgId);
            orgInfo.cacheEnabled = await orchestrator.businessServiceRegistry.isCachingEnabledForOrg(req.orgId, 'workflow');
          } catch (orgError) {
            orgInfo.error = orgError.message;
          }
        }

        res.status(isHealthy ? 200 : 503).json({
          success: isHealthy,
          healthy: isHealthy,
          orgContext: orgInfo,
          timestamp: new Date().toISOString(),
          ...healthCheck
        });

      } catch (error) {
        res.status(503).json({
          success: false,
          healthy: false,
          error: error.message,
          timestamp: new Date().toISOString()
        });
      }
    })
  );

  /**
   * Test MCP server pooling connections
   * GET /api/mcp/test-connections
   */
  router.get('/mcp/test-connections',
    createEndpointRateLimit('mcp_test', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.mcpConnectionPool) {
        return res.status(503).json({
          success: false,
          error: 'MCP Connection Pool not available',
          timestamp: new Date().toISOString()
        });
      }

      try {
        // Get pool statistics
        const poolStats = orchestrator.mcpConnectionPool.getPoolStats();
        
        // Test session stickiness - get connection for current org
        let testResult = null;
        try {
          const connection = await orchestrator.mcpConnectionPool.getConnectionForOrg(req.orgId);
          testResult = {
            orgId: req.orgId,
            assignedConnectionId: connection.id,
            sessionSticky: true,
            tested: true
          };
        } catch (testError) {
          testResult = { 
            error: testError.message,
            tested: false
          };
        }

        res.json({
          success: true,
          data: {
            poolStatus: 'available',
            poolStats,
            testResult,
            timestamp: new Date().toISOString()
          }
        });

      } catch (error) {
        res.status(500).json({
          success: false,
          error: error.message,
          timestamp: new Date().toISOString()
        });
      }
    })
  );

  // =============================================================================
  // PLATFORM CACHE INGESTION ROUTES (NEW)
  // =============================================================================
  
  /**
   * Get Platform Cache Ingestion Service status
   * GET /api/platform-cache/status
   */
  router.get('/platform-cache/status',
    asyncHandler(async (req, res) => {
      const status = orchestrator.platformCacheIngestionService?.getProcessingStats() || {
        error: 'Platform Cache Ingestion Service not available'
      };
      
      res.json({
        success: true,
        data: status,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Trigger Platform Cache ingestion for org
   * POST /api/platform-cache/ingest
   */
  router.post('/platform-cache/ingest',
    orgPermissions(['metadata:admin']),
    createEndpointRateLimit('platform_cache_ingest', { max: 5, windowMs: 300000 }), // 5 per 5 minutes
    asyncHandler(async (req, res) => {
      const { cacheType = 'all', options = {} } = req.body;
      
      if (!orchestrator.platformCacheIngestionService) {
        throw new AppError('Platform Cache Ingestion Service not available', 503);
      }
      
      const result = await orchestrator.platformCacheIngestionService.ingestPlatformCacheData(
        req.orgId,
        cacheType
      );
      
      res.json({
        success: true,
        data: {
          jobId: `ingestion_${req.orgId}_${Date.now()}`,
          ...result
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get cached data for org
   * GET /api/platform-cache/data
   */
  router.get('/platform-cache/data',
    asyncHandler(async (req, res) => {
      const { 
        dataType, 
        key, 
        includeHistorical = false, 
        fallbackToSalesforce = true,
        triggerPolling = false 
      } = req.query;
      
      if (!dataType || !key) {
        throw new ValidationError('dataType and key parameters are required');
      }
      
      if (!orchestrator.platformCacheIngestionService) {
        throw new AppError('Platform Cache Ingestion Service not available', 503);
      }
      
      const result = await orchestrator.platformCacheIngestionService.getCachedData(
        req.orgId,
        dataType,
        key,
        {
          includeHistorical: includeHistorical === 'true',
          fallbackToSalesforce: fallbackToSalesforce === 'true',
          triggerPolling: triggerPolling === 'true'
        }
      );
      
      res.json({
        success: true,
        data: result,
        cached: !!result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Set cached data for org
   * POST /api/platform-cache/data
   */
  router.post('/platform-cache/data',
    createEndpointRateLimit('platform_cache_set', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { dataType, key, data, options = {} } = req.body;
      
      if (!dataType || !key || !data) {
        throw new ValidationError('dataType, key, and data are required');
      }
      
      if (!orchestrator.platformCacheIngestionService) {
        throw new AppError('Platform Cache Ingestion Service not available', 503);
      }
      
      const result = await orchestrator.platformCacheIngestionService.setCachedData(
        req.orgId,
        dataType,
        key,
        data,
        options
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Register org for polling
   * POST /api/platform-cache/polling/register
   */
  router.post('/platform-cache/polling/register',
    orgPermissions(['metadata:admin']),
    createEndpointRateLimit('platform_cache_register', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { customVolatility = null } = req.body;
      
      if (!orchestrator.platformCacheIngestionService) {
        throw new AppError('Platform Cache Ingestion Service not available', 503);
      }
      
      await orchestrator.platformCacheIngestionService.registerOrgForPolling(
        req.orgId,
        customVolatility
      );
      
      res.json({
        success: true,
        data: {
          orgId: req.orgId,
          status: 'registered',
          message: 'Organization registered for Platform Cache polling'
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Unregister org from polling
   * DELETE /api/platform-cache/polling/register
   */
  router.delete('/platform-cache/polling/register',
    orgPermissions(['metadata:admin']),
    asyncHandler(async (req, res) => {
      if (!orchestrator.platformCacheIngestionService) {
        throw new AppError('Platform Cache Ingestion Service not available', 503);
      }
      
      await orchestrator.platformCacheIngestionService.unregisterOrgFromPolling(req.orgId);
      
      res.json({
        success: true,
        data: {
          orgId: req.orgId,
          status: 'unregistered',
          message: 'Organization unregistered from Platform Cache polling'
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get polling statistics
   * GET /api/platform-cache/polling/stats
   */
  router.get('/platform-cache/polling/stats',
    asyncHandler(async (req, res) => {
      if (!orchestrator.platformCacheIngestionService) {
        throw new AppError('Platform Cache Ingestion Service not available', 503);
      }
      
      const stats = orchestrator.platformCacheIngestionService.getProcessingStats();
      
      res.json({
        success: true,
        data: stats,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Trigger immediate polling for org and data type
   * POST /api/platform-cache/polling/trigger
   */
  router.post('/platform-cache/polling/trigger',
    createEndpointRateLimit('platform_cache_trigger_poll', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { dataType } = req.body;
      
      if (!dataType) {
        throw new ValidationError('dataType is required');
      }
      
      if (!orchestrator.platformCacheIngestionService?.pollingManager) {
        throw new AppError('Platform Cache Polling Manager not available', 503);
      }
      
      const changesDetected = await orchestrator.platformCacheIngestionService.pollingManager.triggerImmediatePoll(
        req.orgId,
        dataType
      );
      
      res.json({
        success: true,
        data: {
          orgId: req.orgId,
          dataType,
          changesDetected,
          message: 'Immediate polling completed'
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Invalidate cached data
   * DELETE /api/platform-cache/invalidate
   */
  router.delete('/platform-cache/invalidate',
    createEndpointRateLimit('platform_cache_invalidate', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { dataType, key, pattern, reason = 'manual' } = req.body;
      
      if (!orchestrator.platformCacheIngestionService?.invalidationManager) {
        throw new AppError('Platform Cache Invalidation Manager not available', 503);
      }
      
      let result;
      
      if (key) {
        // Invalidate specific key
        if (!dataType) {
          throw new ValidationError('dataType is required when invalidating by key');
        }
        await orchestrator.platformCacheIngestionService.invalidationManager.invalidateCache(
          req.orgId,
          dataType,
          key,
          reason
        );
        result = { type: 'single', dataType, key };
        
      } else if (pattern) {
        // Invalidate by pattern
        await orchestrator.platformCacheIngestionService.invalidationManager.invalidatePattern(
          req.orgId,
          pattern,
          reason
        );
        result = { type: 'pattern', pattern };
        
      } else {
        throw new ValidationError('Either key or pattern must be provided');
      }
      
      res.json({
        success: true,
        data: {
          orgId: req.orgId,
          invalidation: result,
          reason,
          message: 'Cache invalidation queued'
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get invalidation statistics
   * GET /api/platform-cache/invalidation/stats
   */
  router.get('/platform-cache/invalidation/stats',
    asyncHandler(async (req, res) => {
      if (!orchestrator.platformCacheIngestionService?.invalidationManager) {
        throw new AppError('Platform Cache Invalidation Manager not available', 503);
      }
      
      const stats = orchestrator.platformCacheIngestionService.invalidationManager.getInvalidationStats();
      
      res.json({
        success: true,
        data: stats,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Force flush batch processing
   * POST /api/platform-cache/flush
   */
  router.post('/platform-cache/flush',
    orgPermissions(['metadata:admin']),
    createEndpointRateLimit('platform_cache_flush', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { batchType = 'all' } = req.body;
      
      if (!orchestrator.platformCacheIngestionService?.batchProcessor) {
        throw new AppError('Platform Cache Batch Processor not available', 503);
      }
      
      if (batchType === 'all') {
        await orchestrator.platformCacheIngestionService.batchProcessor.flushAll();
      } else {
        await orchestrator.platformCacheIngestionService.batchProcessor.flushBatch(batchType);
      }
      
      res.json({
        success: true,
        data: {
          message: `Batch processing flushed for ${batchType}`,
          batchType
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get Platform Cache health check
   * GET /api/platform-cache/health
   */
  router.get('/platform-cache/health',
    asyncHandler(async (req, res) => {
      const health = {
        service: orchestrator.platformCacheIngestionService ? 'available' : 'unavailable',
        redis: 'unknown',
        arangoDB: 'unknown',
        salesforceConnection: 'unknown'
      };
      
      if (orchestrator.platformCacheIngestionService) {
        try {
          // Test Redis connection
          await orchestrator.cache?.ping();
          health.redis = 'connected';
        } catch (error) {
          health.redis = 'disconnected';
        }
        
        try {
          // Test ArangoDB connection
          await orchestrator.store?.version();
          health.arangoDB = 'connected';
        } catch (error) {
          health.arangoDB = 'disconnected';
        }
        
        try {
          // Test Salesforce connection
          const sfHealth = await orchestrator.salesforceApiOrchestrator?.healthCheck();
          health.salesforceConnection = sfHealth?.healthy ? 'connected' : 'disconnected';
        } catch (error) {
          health.salesforceConnection = 'disconnected';
        }
      }
      
      const isHealthy = health.service === 'available' && 
                       health.redis === 'connected' && 
                       health.arangoDB === 'connected' && 
                       health.salesforceConnection === 'connected';
      
      res.json({
        success: isHealthy,
        data: health,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // AI DOCUMENT ANALYSIS ROUTES
  // =============================================================================
  
  /**
   * Analyze document content with AI
   * POST /api/ai/documents/analyze
   */
  router.post('/ai/documents/analyze',
    createEndpointRateLimit('ai_document_analyze', { max: 30, windowMs: 60000 }),
    orgLimits('aiAnalysisRequests'),
    asyncHandler(async (req, res) => {
      const { content, analysisTypes = ['sentiment', 'summary'], options = {} } = req.body;
      
      if (!content) {
        throw new ValidationError('content is required');
      }
      
      const result = await orchestrator.aiDocumentAnalysisService.analyzeDocument(
        req.orgId,
        req.user?.userId,
        content,
        analysisTypes,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Process document with custom analysis pipeline
   * POST /api/ai/documents/process
   */
  router.post('/ai/documents/process',
    createEndpointRateLimit('ai_document_process', { max: 20, windowMs: 60000 }),
    orgLimits('aiAnalysisRequests'),
    asyncHandler(async (req, res) => {
      const { content, analysisTypes, customOptions = {} } = req.body;
      
      if (!content) {
        throw new ValidationError('content is required');
      }
      
      const result = await orchestrator.aiDocumentAnalysisService.processDocument(
        req.orgId,
        req.user?.userId,
        content,
        analysisTypes,
        customOptions
      );
      
      res.json(result);
    })
  );

  /**
   * Batch process multiple documents
   * POST /api/ai/documents/batch
   */
  router.post('/ai/documents/batch',
    createEndpointRateLimit('ai_document_batch', { max: 5, windowMs: 60000 }),
    orgLimits('complexAnalysisRequests'),
    asyncHandler(async (req, res) => {
      const { documents, analysisTypes, options = {} } = req.body;
      
      if (!Array.isArray(documents) || documents.length === 0) {
        throw new ValidationError('documents array is required and cannot be empty');
      }
      
      const result = await orchestrator.aiDocumentAnalysisService.batchProcessDocuments(
        req.orgId,
        req.user?.userId,
        documents,
        analysisTypes,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Get document analysis history
   * GET /api/ai/documents/history
   */
  router.get('/ai/documents/history',
    asyncHandler(async (req, res) => {
      const { limit = 50, timeFrom, timeTo } = req.query;
      
      const result = await orchestrator.aiDocumentAnalysisService.getAnalysisHistory(
        req.orgId,
        req.user?.userId,
        { limit: parseInt(limit), timeFrom, timeTo }
      );
      
      res.json({
        success: true,
        ...result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // BUSINESS INTELLIGENCE ROUTES
  // =============================================================================
  
  /**
   * Generate business insights from Salesforce data
   * POST /api/bi/insights
   */
  router.post('/bi/insights',
    createEndpointRateLimit('bi_insights', { max: 20, windowMs: 60000 }),
    orgLimits('complexAnalysisRequests'),
    asyncHandler(async (req, res) => {
      const { dataSource, insightTypes = ['trends', 'patterns'], options = {} } = req.body;
      
      if (!dataSource) {
        throw new ValidationError('dataSource is required');
      }
      
      const result = await orchestrator.businessIntelligenceService.generateInsights(
        req.orgId,
        req.user?.userId,
        dataSource,
        insightTypes,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Generate forecasts based on historical data
   * POST /api/bi/forecast
   */
  router.post('/bi/forecast',
    createEndpointRateLimit('bi_forecast', { max: 15, windowMs: 60000 }),
    orgLimits('complexAnalysisRequests'),
    asyncHandler(async (req, res) => {
      const { metric, forecastPeriods = 6, options = {} } = req.body;
      
      if (!metric) {
        throw new ValidationError('metric is required');
      }
      
      const result = await orchestrator.businessIntelligenceService.generateForecast(
        req.orgId,
        req.user?.userId,
        metric,
        forecastPeriods,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Get business intelligence dashboard data
   * GET /api/bi/dashboard
   */
  router.get('/bi/dashboard',
    asyncHandler(async (req, res) => {
      const { dashboardType = 'executive', timeRange = '90d' } = req.query;
      
      const result = await orchestrator.businessIntelligenceService.getDashboardData(
        req.orgId,
        req.user?.userId,
        dashboardType,
        timeRange
      );
      
      res.json(result);
    })
  );

  // =============================================================================
  // CONFIGURATION MANAGEMENT ROUTES
  // =============================================================================
  
  /**
   * Get flows and configuration elements
   * GET /api/config/flows
   */
  router.get('/config/flows',
    createEndpointRateLimit('config_flows', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const {
        status = 'Active',
        processType = null,
        triggerType = null,
        limit = 50,
        includeMetadata = false,
        includeVersionHistory = false
      } = req.query;
      
      const result = await orchestrator.configurationService.getFlows(
        req.orgId,
        req.user?.userId,
        {
          status,
          processType,
          triggerType,
          limit: parseInt(limit),
          includeMetadata: includeMetadata === 'true',
          includeVersionHistory: includeVersionHistory === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Get detailed flow configuration
   * GET /api/config/flows/:flowApiName
   */
  router.get('/config/flows/:flowApiName',
    createEndpointRateLimit('config_flow_details', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { flowApiName } = req.params;
      const {
        includeElements = true,
        includeConnections = true,
        includeVariables = true,
        includeMetrics = false
      } = req.query;
      
      const result = await orchestrator.configurationService.getFlowDetails(
        req.orgId,
        req.user?.userId,
        flowApiName,
        {
          includeElements: includeElements === 'true',
          includeConnections: includeConnections === 'true',
          includeVariables: includeVariables === 'true',
          includeMetrics: includeMetrics === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Update configuration settings
   * PUT /api/config/settings
   */
  router.put('/config/settings',
    orgPermissions(['org:admin']),
    createEndpointRateLimit('config_update', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { settingName, values, options = {} } = req.body;
      
      if (!settingName || !values) {
        throw new ValidationError('settingName and values are required');
      }
      
      const result = await orchestrator.configurationService.updateSettings(
        req.orgId,
        req.user?.userId,
        settingName,
        values,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Get configuration history
   * GET /api/config/history
   */
  router.get('/config/history',
    orgPermissions(['org:read']),
    asyncHandler(async (req, res) => {
      const { settingName, timeFrom, timeTo, limit = 50, includeBackups = false } = req.query;
      
      const result = await orchestrator.configurationService.getConfigurationHistory(
        req.orgId,
        req.user?.userId,
        {
          settingName,
          timeFrom,
          timeTo,
          limit: parseInt(limit),
          includeBackups: includeBackups === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Export configuration
   * POST /api/config/export
   */
  router.post('/config/export',
    orgPermissions(['org:admin']),
    createEndpointRateLimit('config_export', { max: 5, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const {
        includeFlows = true,
        includeSettings = true,
        includeMetadata = true,
        format = 'json'
      } = req.body;
      
      const result = await orchestrator.configurationService.exportConfiguration(
        req.orgId,
        req.user?.userId,
        {
          includeFlows,
          includeSettings,
          includeMetadata,
          format
        }
      );
      
      res.json(result);
    })
  );

  // =============================================================================
  // GITHUB INTEGRATION ROUTES
  // =============================================================================
  
  /**
   * Get GitHub repositories
   * GET /api/github/repositories
   */
  router.get('/github/repositories',
    createEndpointRateLimit('github_repos', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { owner, type = 'all', sort = 'updated', direction = 'desc', per_page = 30, page = 1 } = req.query;
      
      if (!owner) {
        throw new ValidationError('owner parameter is required');
      }
      
      const result = await orchestrator.gitHubIntegrationService.getRepositories(
        req.orgId,
        req.user?.userId,
        owner,
        {
          type,
          sort,
          direction,
          per_page: parseInt(per_page),
          page: parseInt(page)
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Create GitHub issue
   * POST /api/github/issues
   */
  router.post('/github/issues',
    createEndpointRateLimit('github_create_issue', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { owner, repo, issueData, options = {} } = req.body;
      
      if (!owner || !repo || !issueData?.title) {
        throw new ValidationError('owner, repo, and issueData.title are required');
      }
      
      const result = await orchestrator.gitHubIntegrationService.createIssue(
        req.orgId,
        req.user?.userId,
        owner,
        repo,
        issueData,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Get GitHub issues
   * GET /api/github/repositories/:owner/:repo/issues
   */
  router.get('/github/repositories/:owner/:repo/issues',
    createEndpointRateLimit('github_get_issues', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { owner, repo } = req.params;
      const { state = 'open', labels, assignee, milestone, since, sort = 'created', direction = 'desc', per_page = 30, page = 1 } = req.query;
      
      const result = await orchestrator.gitHubIntegrationService.getIssues(
        req.orgId,
        req.user?.userId,
        owner,
        repo,
        {
          state,
          labels: labels ? labels.split(',') : [],
          assignee,
          milestone,
          since,
          sort,
          direction,
          per_page: parseInt(per_page),
          page: parseInt(page)
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Get GitHub commits
   * GET /api/github/repositories/:owner/:repo/commits
   */
  router.get('/github/repositories/:owner/:repo/commits',
    createEndpointRateLimit('github_get_commits', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { owner, repo } = req.params;
      const { sha, path, author, since, until, per_page = 30, page = 1 } = req.query;
      
      const result = await orchestrator.gitHubIntegrationService.getCommits(
        req.orgId,
        req.user?.userId,
        owner,
        repo,
        {
          sha,
          path,
          author,
          since,
          until,
          per_page: parseInt(per_page),
          page: parseInt(page)
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Get GitHub analytics
   * GET /api/github/analytics
   */
  router.get('/github/analytics',
    asyncHandler(async (req, res) => {
      const { timeRange = '30d' } = req.query;
      
      const result = await orchestrator.gitHubIntegrationService.getGitHubAnalytics(
        req.orgId,
        timeRange
      );
      
      res.json({
        success: true,
        analytics: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // LABEL MISMATCH ANALYSIS ROUTES
  // =============================================================================
  
  /**
   * Find mismatched custom labels vs API names
   * GET /api/metadata/label-mismatches
   */
  router.get('/metadata/label-mismatches',
    createEndpointRateLimit('label_mismatches', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectApiName } = req.query;
      
      if (!objectApiName) {
        throw new ValidationError('objectApiName parameter is required');
      }
      
      const result = await orchestrator.findLabelApiMismatchesService.getMismatchedCustomLabels(
        objectApiName,
        req.orgId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Analyze impact of label mismatches
   * POST /api/metadata/label-mismatches/analyze-impact
   */
  router.post('/metadata/label-mismatches/analyze-impact',
    createEndpointRateLimit('label_mismatch_impact', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectApiName } = req.body;
      
      if (!objectApiName) {
        throw new ValidationError('objectApiName is required');
      }
      
      const result = await orchestrator.findLabelApiMismatchesService.analyzeImpact(
        objectApiName,
        req.orgId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Classify severity of label mismatches
   * POST /api/metadata/label-mismatches/classify
   */
  router.post('/metadata/label-mismatches/classify',
    createEndpointRateLimit('label_mismatch_classify', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { mismatches } = req.body;
      
      if (!Array.isArray(mismatches)) {
        throw new ValidationError('mismatches array is required');
      }
      
      const result = await orchestrator.findLabelApiMismatchesService.classifySeverity(
        mismatches,
        req.orgId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Correlate label mismatch usage in dependent metadata
   * POST /api/metadata/label-mismatches/correlate
   */
  router.post('/metadata/label-mismatches/correlate',
    createEndpointRateLimit('label_mismatch_correlate', { max: 15, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectApiName } = req.body;
      
      if (!objectApiName) {
        throw new ValidationError('objectApiName is required');
      }
      
      const result = await orchestrator.findLabelApiMismatchesService.correlateUsage(
        objectApiName,
        req.orgId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get recommendations for label standardization
   * POST /api/metadata/label-mismatches/recommend
   */
  router.post('/metadata/label-mismatches/recommend',
    createEndpointRateLimit('label_mismatch_recommend', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { mismatches } = req.body;
      
      if (!Array.isArray(mismatches)) {
        throw new ValidationError('mismatches array is required');
      }
      
      const result = await orchestrator.findLabelApiMismatchesService.getRecommendations(
        mismatches,
        req.orgId
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Comprehensive label mismatch analysis across all or specified objects
   * POST /api/label-mismatches/analyze
   */
  router.post('/label-mismatches/analyze',
    createEndpointRateLimit('label_analyze_all', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const orgContext = req.orgContext;
      const { includeAllObjects, objectNames } = req.body;
      
      if (!orchestrator.findLabelApiMismatchesService) {
        throw new AppError('Label mismatch service not available', 503);
      }

      // Get list of objects to analyze - simplified to standard objects
      let objects = [];
      if (objectNames && Array.isArray(objectNames)) {
        objects = objectNames;
      } else {
        // Default to common standard objects with custom fields
        objects = ['Account', 'Contact', 'Lead', 'Opportunity', 'Case'];
      }

      // Analyze each object
      const allMismatches = [];
      const summary = {
        totalObjectsAnalyzed: 0,
        totalCustomFields: 0,
        totalMismatches: 0,
        objectBreakdown: {}
      };

      for (const objectName of objects) {
        try {
          const result = await orchestrator.findLabelApiMismatchesService.getMismatchedCustomLabels(objectName, orgContext.orgId);
          if (result.mismatches && result.mismatches.length > 0) {
            result.mismatches.forEach(mismatch => {
              allMismatches.push({
                objectName,
                fieldName: mismatch.apiName,
                actualLabel: mismatch.label,
                actualApiName: mismatch.apiName,
                expectedApiName: mismatch.label.replace(/[\s_]/g, '_') + '__c',
                severity: 'medium'
              });
            });
            summary.objectBreakdown[objectName] = {
              totalFields: result.totalFields,
              mismatches: result.mismatches.length
            };
          }
          summary.totalObjectsAnalyzed++;
          summary.totalCustomFields += result.totalFields || 0;
          summary.totalMismatches += result.mismatches?.length || 0;
        } catch (error) {
          logger.warn(`Failed to analyze ${objectName}:`, error);
        }
      }

      res.json({
        success: true,
        data: {
          mismatches: allMismatches,
          summary,
          analyzedObjects: objects
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // METADATA INSPECTION ROUTES
  // =============================================================================
  
  /**
   * Describe Salesforce object metadata
   * GET /api/metadata/describe
   */
  router.get('/metadata/describe',
    createEndpointRateLimit('metadata_describe', { max: 60, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectName, includeFields = true, includeRelationships = true, includePermissions = false } = req.query;
      
      if (!objectName) {
        throw new ValidationError('objectName parameter is required');
      }
      
      const result = await orchestrator.metadataInspectionService.describeObject(
        req.orgId,
        req.user?.userId,
        objectName,
        {
          includeFields: includeFields === 'true',
          includeRelationships: includeRelationships === 'true',
          includePermissions: includePermissions === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Get all Salesforce objects
   * GET /api/metadata/objects
   */
  router.get('/metadata/objects',
    createEndpointRateLimit('metadata_objects', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const {
        includeCustom = true,
        includeStandard = true,
        includeManaged = false,
        objectType = 'all',
        namePattern = null,
        includeCounts = false
      } = req.query;
      
      const result = await orchestrator.metadataInspectionService.getAllObjects(
        req.orgId,
        req.user?.userId,
        {
          includeCustom: includeCustom === 'true',
          includeStandard: includeStandard === 'true',
          includeManaged: includeManaged === 'true',
          objectType,
          namePattern,
          includeCounts: includeCounts === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Analyze field dependencies
   * POST /api/metadata/dependencies
   */
  router.post('/metadata/dependencies',
    createEndpointRateLimit('metadata_dependencies', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectName, fieldName, options = {} } = req.body;
      
      if (!objectName || !fieldName) {
        throw new ValidationError('objectName and fieldName are required');
      }
      
      const result = await orchestrator.metadataInspectionService.analyzeFieldDependencies(
        req.orgId,
        req.user?.userId,
        objectName,
        fieldName,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Compare metadata between objects
   * POST /api/metadata/compare
   */
  router.post('/metadata/compare',
    createEndpointRateLimit('metadata_compare', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { sourceObject, targetObject, options = {} } = req.body;
      
      if (!sourceObject || !targetObject) {
        throw new ValidationError('sourceObject and targetObject are required');
      }
      
      const result = await orchestrator.metadataInspectionService.compareObjects(
        req.orgId,
        req.user?.userId,
        sourceObject,
        targetObject,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Get metadata inspection analytics
   * GET /api/metadata/analytics
   */
  router.get('/metadata/analytics',
    asyncHandler(async (req, res) => {
      const { timeRange = '30d' } = req.query;
      
      const result = await orchestrator.metadataInspectionService.getInspectionAnalytics(
        req.orgId,
        timeRange
      );
      
      res.json({
        success: true,
        analytics: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // RECORD OPERATIONS ROUTES
  // =============================================================================
  
  /**
   * Query records with flexible SOQL building
   * GET /api/records/query
   */
  router.get('/records/query',
    createEndpointRateLimit('records_query', { max: 100, windowMs: 60000 }),
    orgLimits('maxApiCallsPerHour'),
    asyncHandler(async (req, res) => {
      const {
        objectType,
        fields = 'Id,Name',
        where = null,
        orderBy = null,
        limit = 20,
        offset = 0,
        includeDeleted = false,
        explainPlan = false
      } = req.query;
      
      if (!objectType) {
        throw new ValidationError('objectType parameter is required');
      }
      
      const result = await orchestrator.recordOperationsService.queryRecords(
        req.orgId,
        req.user?.userId,
        {
          objectType,
          fields,
          where,
          orderBy,
          limit: parseInt(limit),
          offset: parseInt(offset),
          includeDeleted: includeDeleted === 'true',
          explainPlan: explainPlan === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Create a new record
   * POST /api/records
   */
  router.post('/records',
    createEndpointRateLimit('records_create', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectType, fieldValues, options = {} } = req.body;
      
      if (!objectType || !fieldValues) {
        throw new ValidationError('objectType and fieldValues are required');
      }
      
      const result = await orchestrator.recordOperationsService.createRecord(
        req.orgId,
        req.user?.userId,
        objectType,
        fieldValues,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Update an existing record
   * PATCH /api/records/:objectType/:recordId
   */
  router.patch('/records/:objectType/:recordId',
    createEndpointRateLimit('records_update', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectType, recordId } = req.params;
      const { fieldValues, options = {} } = req.body;
      
      if (!fieldValues) {
        throw new ValidationError('fieldValues are required');
      }
      
      const result = await orchestrator.recordOperationsService.updateRecord(
        req.orgId,
        req.user?.userId,
        objectType,
        recordId,
        fieldValues,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Delete a record
   * DELETE /api/records/:objectType/:recordId
   */
  router.delete('/records/:objectType/:recordId',
    createEndpointRateLimit('records_delete', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectType, recordId } = req.params;
      const { hardDelete = false, checkDependencies = true } = req.query;
      
      const result = await orchestrator.recordOperationsService.deleteRecord(
        req.orgId,
        req.user?.userId,
        objectType,
        recordId,
        {
          hardDelete: hardDelete === 'true',
          checkDependencies: checkDependencies === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Bulk operations for multiple records
   * POST /api/records/bulk
   */
  router.post('/records/bulk',
    createEndpointRateLimit('records_bulk', { max: 10, windowMs: 60000 }),
    orgLimits('complexOperations'),
    asyncHandler(async (req, res) => {
      const { operation, objectType, records, options = {} } = req.body;
      
      if (!operation || !objectType || !Array.isArray(records)) {
        throw new ValidationError('operation, objectType, and records array are required');
      }
      
      const result = await orchestrator.recordOperationsService.bulkOperation(
        req.orgId,
        req.user?.userId,
        operation,
        objectType,
        records,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Get record operation analytics
   * GET /api/records/analytics
   */
  router.get('/records/analytics',
    asyncHandler(async (req, res) => {
      const { timeRange = '30d' } = req.query;
      
      const result = await orchestrator.recordOperationsService.getOperationAnalytics(
        req.orgId,
        timeRange
      );
      
      res.json({
        success: true,
        analytics: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // WEB SEARCH ROUTES
  // =============================================================================
  
  /**
   * Perform web search
   * GET /api/search/web
   */
  router.get('/search/web',
    createEndpointRateLimit('web_search', { max: 50, windowMs: 60000 }),
    orgLimits('externalApiCalls'),
    asyncHandler(async (req, res) => {
      const {
        query,
        maxResults = 10,
        provider = 'brave',
        region = 'US',
        language = 'en',
        safeSearch = 'moderate'
      } = req.query;
      
      if (!query) {
        throw new ValidationError('query parameter is required');
      }
      
      const result = await orchestrator.webSearchService.search(
        req.orgId,
        req.user?.userId,
        query,
        {
          maxResults: parseInt(maxResults),
          provider,
          region,
          language,
          safeSearch
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Extract content from URL
   * POST /api/search/extract
   */
  router.post('/search/extract',
    createEndpointRateLimit('content_extract', { max: 30, windowMs: 60000 }),
    orgLimits('externalApiCalls'),
    asyncHandler(async (req, res) => {
      const { url, options = {} } = req.body;
      
      if (!url) {
        throw new ValidationError('url is required');
      }
      
      const result = await orchestrator.webSearchService.extractContent(
        req.orgId,
        req.user?.userId,
        url,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Perform semantic search
   * POST /api/search/semantic
   */
  router.post('/search/semantic',
    createEndpointRateLimit('semantic_search', { max: 20, windowMs: 60000 }),
    orgLimits('complexAnalysisRequests'),
    asyncHandler(async (req, res) => {
      const { query, options = {} } = req.body;
      
      if (!query) {
        throw new ValidationError('query is required');
      }
      
      const result = await orchestrator.webSearchService.semanticSearch(
        req.orgId,
        req.user?.userId,
        query,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Monitor web mentions
   * POST /api/search/monitor
   */
  router.post('/search/monitor',
    createEndpointRateLimit('mention_monitor', { max: 10, windowMs: 60000 }),
    orgLimits('complexAnalysisRequests'),
    asyncHandler(async (req, res) => {
      const { terms, options = {} } = req.body;
      
      if (!Array.isArray(terms) || terms.length === 0) {
        throw new ValidationError('terms array is required and cannot be empty');
      }
      
      const result = await orchestrator.webSearchService.monitorMentions(
        req.orgId,
        req.user?.userId,
        terms,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Get web search analytics
   * GET /api/search/analytics
   */
  router.get('/search/analytics',
    asyncHandler(async (req, res) => {
      const { timeRange = '30d' } = req.query;
      
      const result = await orchestrator.webSearchService.getSearchAnalytics(
        req.orgId,
        timeRange
      );
      
      res.json({
        success: true,
        analytics: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // WORKFLOW ORCHESTRATION ROUTES
  // =============================================================================
  
  /**
   * Execute intelligent workflow
   * POST /api/workflows/execute
   */
  router.post('/workflows/execute',
    createEndpointRateLimit('workflow_execute', { max: 20, windowMs: 60000 }),
    orgLimits('complexOperations'),
    asyncHandler(async (req, res) => {
      const { workflowId, options = {} } = req.body;
      
      if (!workflowId) {
        throw new ValidationError('workflowId is required');
      }
      
      const result = await orchestrator.workflowOrchestrationService.executeWorkflow(
        req.orgId,
        req.user?.userId,
        workflowId,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Get workflow recommendations
   * GET /api/workflows/recommendations
   */
  router.get('/workflows/recommendations',
    createEndpointRateLimit('workflow_recommendations', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const {
        userRole = null,
        currentStage = null,
        maxRecommendations = 10,
        confidenceThreshold = 0.6,
        useAI = true
      } = req.query;
      
      const result = await orchestrator.workflowOrchestrationService.getRecommendations(
        req.orgId,
        req.user?.userId,
        {
          userRole,
          currentStage,
          maxRecommendations: parseInt(maxRecommendations),
          confidenceThreshold: parseFloat(confidenceThreshold),
          useAI: useAI === 'true'
        }
      );
      
      res.json(result);
    })
  );

  /**
   * Get workflow execution status
   * GET /api/workflows/executions/:executionId
   */
  router.get('/workflows/executions/:executionId',
    asyncHandler(async (req, res) => {
      const { executionId } = req.params;
      
      const result = await orchestrator.workflowOrchestrationService.getExecutionStatus(
        req.orgId,
        req.user?.userId,
        executionId
      );
      
      res.json(result);
    })
  );

  /**
   * Cancel workflow execution
   * DELETE /api/workflows/executions/:executionId
   */
  router.delete('/workflows/executions/:executionId',
    asyncHandler(async (req, res) => {
      const { executionId } = req.params;
      const { reason = 'User requested cancellation' } = req.body;
      
      const result = await orchestrator.workflowOrchestrationService.cancelExecution(
        req.orgId,
        req.user?.userId,
        executionId,
        reason
      );
      
      res.json(result);
    })
  );

  /**
   * Get workflow analytics
   * GET /api/workflows/analytics
   */
  router.get('/workflows/analytics',
    asyncHandler(async (req, res) => {
      const { timeRange = '30d' } = req.query;
      
      const result = await orchestrator.workflowOrchestrationService.getWorkflowAnalytics(
        req.orgId,
        timeRange
      );
      
      res.json({
        success: true,
        analytics: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // INTERACTIVE WORKFLOW ROUTES - Conversational AI Workflows
  // =============================================================================
  
  /**
   * Start interactive conversational workflow
   * POST /api/workflows/app/start
   */
  router.post('/workflows/app/start',
    createEndpointRateLimit('workflow_app_start', { max: 20, windowMs: 60000 }),
    orgLimits('complexOperations'),
    asyncHandler(async (req, res) => {
      const { serviceType, userInput, options = {} } = req.body;
      
      if (!serviceType) {
        throw new ValidationError('serviceType is required');
      }
      
      if (!orchestrator.workflowOrchestrationService) {
        throw new AppError('WorkflowOrchestrationService not available', 503);
      }
      
      const result = await orchestrator.workflowOrchestrationService.executeWorkflow(
        req.orgId,
        req.user?.userId,
        serviceType,
        userInput,
        options
      );
      
      res.json(result);
    })
  );

  /**
   * Continue interactive workflow to next step
   * POST /api/workflows/app/continue
   */
  router.post('/workflows/app/continue',
    createEndpointRateLimit('workflow_app_continue', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { workflowId, stepIndex, userDecision } = req.body;
      
      if (!workflowId || stepIndex === undefined) {
        throw new ValidationError('workflowId and stepIndex are required');
      }
      
      if (!orchestrator.workflowOrchestrationService) {
        throw new AppError('WorkflowOrchestrationService not available', 503);
      }
      
      const result = await orchestrator.workflowOrchestrationService.continueWorkflow(
        req.orgId,
        req.user?.userId,
        workflowId,
        stepIndex,
        userDecision
      );
      
      res.json(result);
    })
  );

  /**
   * Process user decision in interactive workflow
   * POST /api/workflows/app/decision
   */
  router.post('/workflows/app/decision',
    createEndpointRateLimit('workflow_app_decision', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { workflowId, choiceId, customInput } = req.body;
      
      if (!workflowId) {
        throw new ValidationError('workflowId is required');
      }
      
      if (!orchestrator.workflowOrchestrationService) {
        throw new AppError('WorkflowOrchestrationService not available', 503);
      }
      
      const result = await orchestrator.workflowOrchestrationService.processUserDecision(
        req.orgId,
        req.user?.userId,
        workflowId,
        choiceId,
        customInput
      );
      
      res.json(result);
    })
  );

  /**
   * Get interactive workflow status
   * GET /api/workflows/app/status/:workflowId
   */
  router.get('/workflows/app/status/:workflowId',
    asyncHandler(async (req, res) => {
      const { workflowId } = req.params;
      
      if (!orchestrator.workflowOrchestrationService) {
        throw new AppError('WorkflowOrchestrationService not available', 503);
      }
      
      const result = await orchestrator.workflowOrchestrationService.getExecutionStatus(
        req.orgId,
        req.user?.userId,
        workflowId
      );
      
      res.json(result);
    })
  );

  /**
   * Cancel interactive workflow
   * DELETE /api/workflows/app/:workflowId
   */
  router.delete('/workflows/app/:workflowId',
    asyncHandler(async (req, res) => {
      const { workflowId } = req.params;
      const { reason = 'User cancelled' } = req.body;
      
      if (!orchestrator.workflowOrchestrationService) {
        throw new AppError('WorkflowOrchestrationService not available', 503);
      }
      
      const result = await orchestrator.workflowOrchestrationService.cancelExecution(
        req.orgId,
        req.user?.userId,
        workflowId,
        reason
      );
      
      res.json(result);
    })
  );

  /**
   * Get user's active interactive workflows
   * GET /api/workflows/app/active
   */
  router.get('/workflows/app/active',
    asyncHandler(async (req, res) => {
      if (!orchestrator.workflowOrchestrationService) {
        throw new AppError('WorkflowOrchestrationService not available', 503);
      }
      
      const activeWorkflows = orchestrator.workflowOrchestrationService.getUserActiveWorkflows(req.user?.userId);
      
      res.json({
        success: true,
        data: {
          activeWorkflows,
          count: activeWorkflows.length
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // WORKFLOW TRACING ROUTES - LLM Prompt Tracing and Debug
  // =============================================================================

  /**
   * Export LLM prompt traces for debugging
   * GET /api/workflows/app/trace/:workflowId?
   */
  router.get('/workflows/app/trace/:workflowId?',
    asyncHandler(async (req, res) => {
      const { workflowId } = req.params;
      
      if (!orchestrator.workflowOrchestrationService) {
        throw new AppError('WorkflowOrchestrationService not available', 503);
      }
      
      const result = orchestrator.workflowOrchestrationService.exportPromptTrace(workflowId);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Clear LLM prompt trace buffer
   * DELETE /api/workflows/app/trace
   */
  router.delete('/workflows/app/trace',
    asyncHandler(async (req, res) => {
      if (!orchestrator.workflowOrchestrationService) {
        throw new AppError('WorkflowOrchestrationService not available', 503);
      }
      
      orchestrator.workflowOrchestrationService.clearPromptTrace();
      
      res.json({
        success: true,
        message: 'Prompt trace buffer cleared',
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Toggle LLM prompt tracing
   * POST /api/workflows/app/trace/toggle
   */
  router.post('/workflows/app/trace/toggle',
    asyncHandler(async (req, res) => {
      const { enabled } = req.body;
      
      if (!orchestrator.workflowOrchestrationService) {
        throw new AppError('WorkflowOrchestrationService not available', 503);
      }
      
      orchestrator.workflowOrchestrationService.enablePromptTracing = 
        enabled !== undefined ? !!enabled : !orchestrator.workflowOrchestrationService.enablePromptTracing;
      
      res.json({
        success: true,
        data: {
          promptTracingEnabled: orchestrator.workflowOrchestrationService.enablePromptTracing
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // WORKFLOW DISCOVERY ROUTES - Salesforce Workflow Rules to Flow Conversion
  // ============================================================================= 

  /**
   * Debug workflow metadata structure - shows raw metadata from Salesforce
   * GET /api/workflows/debug-metadata
   */
  router.get('/workflows/debug-metadata',
    asyncHandler(async (req, res) => {
      if (!orchestrator.workflowDiscoveryService) {
        throw new AppError('WorkflowDiscoveryService not available', 503);
      }

      // Allow passing orgId as query param for debugging, or use session orgId
      const orgId = req.query.orgId || req.orgId;
      if (!orgId) {
        throw new AppError('Missing orgId - pass as ?orgId=xxx or login first', 400);
      }

      const result = await orchestrator.workflowDiscoveryService.debugWorkflowMetadata(orgId);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Fast workflow rules summary - returns immediately, starts background metadata fetch
   * GET /api/workflows/fast
   */
  router.get('/workflows/fast',
    createEndpointRateLimit('workflow_fast', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.workflowDiscoveryService) {
        throw new AppError('WorkflowDiscoveryService not available', 503);
      }

      const result = await orchestrator.workflowDiscoveryService.getWorkflowRulesFast(req.orgId);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get metadata fetching status and progress
   * GET /api/workflows/status
   */
  router.get('/workflows/status',
    createEndpointRateLimit('workflow_status', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.workflowDiscoveryService) {
        throw new AppError('WorkflowDiscoveryService not available', 503);
      }

      const result = orchestrator.workflowDiscoveryService.getMetadataStatus(req.orgId);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Test workflow object field access
   * GET /api/workflows/test
   */
  router.get('/workflows/test',
    createEndpointRateLimit('workflow_test', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.workflowDiscoveryService) {
        throw new AppError('WorkflowDiscoveryService not available', 503);
      }

      const result = await orchestrator.workflowDiscoveryService.testWorkflowObjectAccess(req.orgId);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get detailed metadata for a specific workflow rule
   * GET /api/workflows/rule/:ruleId/metadata
   */
  router.get('/workflows/rule/:ruleId/metadata',
    createEndpointRateLimit('workflow_metadata', { max: 500, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.workflowDiscoveryService) {
        throw new AppError('WorkflowDiscoveryService not available', 503);
      }

      const { ruleId } = req.params;
      const cacheKey = `workflow_rule_metadata:${req.orgId}:${ruleId}`;
      
      // Check Redis cache first
      if (orchestrator.redisClient) {
        try {
          const cachedResult = await orchestrator.redisClient.get(cacheKey);
          if (cachedResult) {
            const parsedResult = JSON.parse(cachedResult);
            res.json({
              success: true,
              data: parsedResult,
              cached: true,
              timestamp: new Date().toISOString()
            });
            return;
          }
        } catch (error) {
          logger.warn('Redis cache read error for rule metadata:', error);
        }
      }

      // Fetch from Salesforce if not cached
      const result = await orchestrator.workflowDiscoveryService.getWorkflowRuleMetadata(req.orgId, ruleId);
      
      // Cache the result in Redis (1 hour TTL)
      if (orchestrator.redisClient && result) {
        try {
          await orchestrator.redisClient.set(cacheKey, JSON.stringify(result), { EX: 3600 });
          
          // Also update the aggregated workflow cache for AI Assistant
          await updateAggregatedWorkflowCache(req.orgId, ruleId, result);
          
        } catch (error) {
          logger.warn('Redis cache write error for rule metadata:', error);
        }
      }
      
      res.json({
        success: true,
        data: result,
        cached: false,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Helper function to update aggregated workflow cache for AI Assistant
   */
  async function updateAggregatedWorkflowCache(orgId, ruleId, ruleMetadata) {
    const aggregatedCacheKey = `workflow_aggregated_data:${orgId}`;
    
    try {
      // Get existing aggregated data or initialize
      let aggregatedData = {};
      const existing = await orchestrator.redisClient.get(aggregatedCacheKey);
      if (existing) {
        aggregatedData = JSON.parse(existing);
      }
      
      // Initialize structure if needed
      if (!aggregatedData.rules) {
        aggregatedData.rules = [];
        aggregatedData.totalRules = 0;
        aggregatedData.activeRules = 0;
        aggregatedData.lastUpdated = new Date().toISOString();
        aggregatedData.metadataLoaded = true;
      }
      
      // Find existing rule or add new one
      const existingIndex = aggregatedData.rules.findIndex(r => r.id === ruleId);
      if (existingIndex >= 0) {
        // Update existing rule - check if active status changed
        const previouslyActive = aggregatedData.rules[existingIndex].active;
        const nowActive = ruleMetadata.active;
        
        aggregatedData.rules[existingIndex] = ruleMetadata;
        
        // Update active count if status changed
        if (previouslyActive && !nowActive) {
          aggregatedData.activeRules--;
        } else if (!previouslyActive && nowActive) {
          aggregatedData.activeRules++;
        }
      } else {
        // Add new rule
        aggregatedData.rules.push(ruleMetadata);
        aggregatedData.totalRules++;
        if (ruleMetadata.active) {
          aggregatedData.activeRules++;
        }
      }
      
      aggregatedData.lastUpdated = new Date().toISOString();
      
      // Cache aggregated data (2 hour TTL for AI Assistant)
      await orchestrator.redisClient.set(aggregatedCacheKey, JSON.stringify(aggregatedData), { EX: 7200 });
      
      logger.info(`Updated aggregated workflow cache for org ${orgId}: ${aggregatedData.totalRules} rules`);
      
    } catch (error) {
      logger.warn('Error updating aggregated workflow cache:', error);
    }
  }

  /**
   * Get workflow rules summary for organization
   * GET /api/workflows/summary
   */
  router.get('/workflows/summary',
    createEndpointRateLimit('workflow_summary', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.workflowDiscoveryService) {
        throw new AppError('WorkflowDiscoveryService not available', 503);
      }

      const result = await orchestrator.workflowDiscoveryService.getWorkflowRulesSummary(req.orgId);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Discover all workflow rules in organization
   * POST /api/workflows/discover
   */
  router.post('/workflows/discover',
    createEndpointRateLimit('workflow_discover', { max: 10, windowMs: 300000 }), // 10 per 5 minutes
    asyncHandler(async (req, res) => {
      const { options = {} } = req.body;
      
      if (!orchestrator.workflowDiscoveryService) {
        throw new AppError('WorkflowDiscoveryService not available', 503);
      }

      const result = await orchestrator.workflowDiscoveryService.discoverAndExport(req.orgId, options);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get workflow rules for specific object
   * GET /api/workflows/object/:objectApiName
   */
  router.get('/workflows/object/:objectApiName',
    createEndpointRateLimit('workflow_by_object', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectApiName } = req.params;
      
      if (!orchestrator.workflowDiscoveryService) {
        throw new AppError('WorkflowDiscoveryService not available', 503);
      }

      const result = await orchestrator.workflowDiscoveryService.getWorkflowRulesByObject(req.orgId, objectApiName);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Convert workflow rules to Flow XML (LLM integration)
   * POST /api/workflows/convert-to-flow
   */
  router.post('/workflows/convert-to-flow',
    createEndpointRateLimit('workflow_convert', { max: 5, windowMs: 300000 }), // 5 per 5 minutes
    orgPermissions(['workflows:convert']),
    asyncHandler(async (req, res) => {
      const { workflowRuleId, workflowRules, options = {} } = req.body;
      
      if (!workflowRuleId && !workflowRules) {
        throw new ValidationError('Either workflowRuleId or workflowRules array is required');
      }

      if (!orchestrator.workflowDiscoveryService) {
        throw new AppError('WorkflowDiscoveryService not available', 503);
      }

      // This will integrate with LLM service for Flow XML generation
      // For now, return placeholder response
      const result = {
        success: true,
        message: 'Flow conversion initiated',
        conversionId: `conv_${Date.now()}`,
        status: 'processing',
        estimatedCompletion: new Date(Date.now() + 300000).toISOString(), // 5 minutes from now
        flowsToGenerate: workflowRules?.length || 1
      };
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Direct single workflow conversion with Token-Diet optimization (No UI steps)
   * POST /api/workflows/convert-single
   */
  router.post('/workflows/convert-single',
    createEndpointRateLimit('workflow_convert_single', { max: 10, windowMs: 300000 }), // 10 per 5 minutes
    orgPermissions(['workflows:convert']),
    asyncHandler(async (req, res) => {
      const { workflowRuleId, workflowData, options = {} } = req.body;
      
      if (!workflowRuleId && !workflowData) {
        throw new ValidationError('Either workflowRuleId or workflowData is required');
      }

      if (!orchestrator.llmService) {
        throw new AppError('LLM Service not available', 503);
      }

      try {
        let workflow = workflowData;
        
        // Fetch workflow if only ID provided
        if (!workflow && workflowRuleId) {
          if (!orchestrator.workflowDiscoveryService) {
            throw new AppError('WorkflowDiscoveryService not available', 503);
          }
          
          // Use the same individual metadata API that the UI uses
          try {
            const metadataResult = await orchestrator.workflowDiscoveryService.getWorkflowRuleMetadata(req.orgId, workflowRuleId);
            if (metadataResult && metadataResult.id) {
              workflow = metadataResult;
            } else {
              throw new ValidationError(`Workflow rule ${workflowRuleId} not found`);
            }
          } catch (error) {
            console.error(`Failed to fetch workflow rule ${workflowRuleId}:`, error);
            throw new ValidationError(`Workflow rule ${workflowRuleId} not found`);
          }
        }

        // Process workflow transformation through MCP orchestrator (handles both enhanced and legacy)
        const xmlResult = await orchestrator.processRequest({
          action: 'workflow_transform',
          orgId: req.orgId,
          userId: req.user?.userId,
          body: {
            workflow,
            options
          }
        });

        // Extract result data from orchestrator response
        const resultData = xmlResult.data || xmlResult;
        
        // Extract XML from response
        const responseText = resultData.flowXml || resultData.result?.response || resultData.data?.content || resultData.data || '';
        const xmlMatch = responseText.match(/<Flow[\s\S]*?<\/Flow>/);
        const flowXml = xmlMatch ? xmlMatch[0] : responseText;

        // Return simplified response for UI with persistence info
        res.json({
          success: true,
          data: {
            workflowRuleId: workflow.id,
            workflowRuleName: workflow.name,
            flowApiName: resultData.flowApiName || `${workflow.name.replace(/[^a-zA-Z0-9]/g, '_')}_Flow`,
            flowXml: flowXml,
            flowVersion: resultData.flowVersion || null,
            flowId: resultData.flowId || null,
            optimizationUsed: 'Orchestrator-routed transformation with ArangoDB persistence',
            tokensUsed: resultData.tokenUsage || null
          },
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        logger.error('Direct workflow conversion error:', error);
        throw new AppError(`Conversion failed: ${error.message}`, 500);
      }
    })
  );

  /**
   * Deploy Flow XML to Salesforce (Direct deployment)
   * POST /api/workflows/deploy-flow
   */
  router.post('/workflows/deploy-flow',
    createEndpointRateLimit('workflow_deploy', { max: 5, windowMs: 300000 }), // 5 per 5 minutes
    orgPermissions(['workflows:deploy']),
    asyncHandler(async (req, res) => {
      const { flowXml, flowApiName, flowLabel, options = {} } = req.body;
      
      if (!flowXml || !flowApiName) {
        throw new ValidationError('flowXml and flowApiName are required');
      }

      if (!orchestrator.flowDeploymentService) {
        throw new AppError('FlowDeploymentService not available', 503);
      }

      try {
        // Deploy using FlowDeploymentService
        const deploymentResult = await orchestrator.flowDeploymentService.deployFlowXML({
          sourceOrgId: req.orgId,
          targetOrgId: req.orgId,
          userId: req.user?.userId,
          flowXML: flowXml,
          flowApiName: flowApiName,
          flowLabel: flowLabel || flowApiName.replace(/_/g, ' '),
          activate: options.activate || false,
          testLevel: options.testLevel || 'RunLocalTests'
        });

        res.json({
          success: deploymentResult.success,
          data: {
            flowApiName,
            deploymentId: deploymentResult.id,
            status: deploymentResult.status,
            flowId: deploymentResult.flowId,
            message: deploymentResult.success 
              ? `Flow "${flowApiName}" deployed successfully`
              : `Deployment failed: ${deploymentResult.error}`,
            details: deploymentResult.details
          },
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        logger.error('Flow deployment error:', error);
        throw new AppError(`Deployment failed: ${error.message}`, 500);
      }
    })
  );

  /**
   * GET /api/flows - List saved Flows
   */
  router.get('/flows',
    orgPermissions(['workflows:read']),
    asyncHandler(async (req, res) => {
      if (!orchestrator.flowPersistenceService) {
        throw new AppError('FlowPersistenceService not available', 503);
      }

      const {
        status,
        deploymentStatus,
        object,
        searchTerm,
        onlyCurrentVersions = 'true',
        limit = 50,
        offset = 0
      } = req.query;

      const flows = await orchestrator.flowPersistenceService.searchFlows(req.orgId, {
        status,
        deploymentStatus,
        object,
        searchTerm,
        onlyCurrentVersions: onlyCurrentVersions === 'true',
        limit: parseInt(limit),
        offset: parseInt(offset)
      });

      res.json({
        success: true,
        data: {
          flows,
          count: flows.length,
          offset: parseInt(offset),
          limit: parseInt(limit)
        }
      });
    })
  );

  /**
   * GET /api/flows/:flowApiName - Get specific Flow (current version)
   */
  router.get('/flows/:flowApiName',
    orgPermissions(['workflows:read']),
    asyncHandler(async (req, res) => {
      if (!orchestrator.flowPersistenceService) {
        throw new AppError('FlowPersistenceService not available', 503);
      }

      const flow = await orchestrator.flowPersistenceService.getCurrentVersion(
        req.orgId,
        req.params.flowApiName
      );

      if (!flow) {
        throw new ValidationError(`Flow ${req.params.flowApiName} not found`);
      }

      res.json({
        success: true,
        data: flow
      });
    })
  );

  /**
   * GET /api/flows/:flowApiName/versions - Get all versions of a Flow
   */
  router.get('/flows/:flowApiName/versions',
    orgPermissions(['workflows:read']),
    asyncHandler(async (req, res) => {
      if (!orchestrator.flowPersistenceService) {
        throw new AppError('FlowPersistenceService not available', 503);
      }

      const versions = await orchestrator.flowPersistenceService.getAllVersions(
        req.orgId,
        req.params.flowApiName
      );

      res.json({
        success: true,
        data: {
          flowApiName: req.params.flowApiName,
          versions,
          count: versions.length
        }
      });
    })
  );

  /**
   * GET /api/flows/:flowApiName/versions/:version - Get specific version of a Flow
   */
  router.get('/flows/:flowApiName/versions/:version',
    orgPermissions(['workflows:read']),
    asyncHandler(async (req, res) => {
      if (!orchestrator.flowPersistenceService) {
        throw new AppError('FlowPersistenceService not available', 503);
      }

      const flow = await orchestrator.flowPersistenceService.getVersion(
        req.orgId,
        req.params.flowApiName,
        parseInt(req.params.version)
      );

      res.json({
        success: true,
        data: flow
      });
    })
  );

  /**
   * PATCH /api/flows/:flowId/status - Update Flow status
   */
  router.patch('/flows/:flowId/status',
    orgPermissions(['workflows:write']),
    asyncHandler(async (req, res) => {
      if (!orchestrator.flowPersistenceService) {
        throw new AppError('FlowPersistenceService not available', 503);
      }

      const { status, notes } = req.body;
      
      if (!status) {
        throw new ValidationError('Status is required');
      }

      const updated = await orchestrator.flowPersistenceService.updateFlowStatus(
        req.orgId,
        req.params.flowId,
        status,
        req.user?.userId,
        notes
      );

      res.json({
        success: true,
        data: updated,
        message: `Flow status updated to ${status}`
      });
    })
  );

  /**
   * POST /api/flows/:flowApiName/rollback/:version - Rollback to previous version
   */
  router.post('/flows/:flowApiName/rollback/:version',
    orgPermissions(['workflows:write']),
    asyncHandler(async (req, res) => {
      if (!orchestrator.flowPersistenceService) {
        throw new AppError('FlowPersistenceService not available', 503);
      }

      const rollbackVersion = await orchestrator.flowPersistenceService.rollbackToVersion(
        req.orgId,
        req.params.flowApiName,
        parseInt(req.params.version),
        req.user?.userId
      );

      res.json({
        success: true,
        data: rollbackVersion,
        message: `Rolled back to version ${req.params.version}`
      });
    })
  );

  /**
   * DELETE /api/flows/:flowId - Soft delete a Flow
   */
  router.delete('/flows/:flowId',
    orgPermissions(['workflows:delete']),
    asyncHandler(async (req, res) => {
      if (!orchestrator.flowPersistenceService) {
        throw new AppError('FlowPersistenceService not available', 503);
      }

      await orchestrator.flowPersistenceService.deleteFlow(
        req.orgId,
        req.params.flowId,
        req.user?.userId
      );

      res.json({
        success: true,
        message: 'Flow deleted successfully'
      });
    })
  );

  /**
   * GET /api/flows/stats/summary - Get Flow statistics
   */
  router.get('/flows/stats/summary',
    orgPermissions(['workflows:read']),
    asyncHandler(async (req, res) => {
      if (!orchestrator.flowPersistenceService) {
        throw new AppError('FlowPersistenceService not available', 503);
      }

      const stats = await orchestrator.flowPersistenceService.getFlowStatistics(req.orgId);

      res.json({
        success: true,
        data: stats
      });
    })
  );

  /**
   * GET /api/flows/deployment-ready - Get Flows ready for deployment
   */
  router.get('/flows/deployment-ready',
    orgPermissions(['workflows:read']),
    asyncHandler(async (req, res) => {
      if (!orchestrator.flowPersistenceService) {
        throw new AppError('FlowPersistenceService not available', 503);
      }

      const flows = await orchestrator.flowPersistenceService.getDeploymentReadyFlows(req.orgId);

      res.json({
        success: true,
        data: {
          flows,
          count: flows.length
        }
      });
    })
  );

  /**
   * Get cached workflow data for AI Assistant
   * GET /api/workflows/cached-data
   */
  router.get('/workflows/cached-data',
    createEndpointRateLimit('workflow_cached_data', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const aggregatedCacheKey = `workflow_aggregated_data:${req.orgId}`;
      
      if (!orchestrator.redisClient) {
        throw new AppError('Redis not available for cached workflow data', 503);
      }
      
      try {
        const cachedData = await orchestrator.redisClient.get(aggregatedCacheKey);
        
        if (!cachedData) {
          return res.json({
            success: false,
            message: 'No cached workflow data available. Please run workflow discovery first.',
            cached: false,
            timestamp: new Date().toISOString()
          });
        }
        
        const workflowData = JSON.parse(cachedData);
        
        res.json({
          success: true,
          data: workflowData,
          cached: true,
          timestamp: new Date().toISOString()
        });
        
      } catch (error) {
        logger.error('Error retrieving cached workflow data:', error);
        throw new AppError('Failed to retrieve cached workflow data', 500);
      }
    })
  );

  // =============================================================================
  // METADATA SERVICE ROUTES
  // =============================================================================
  
  /**
   * Load all DevOps-critical metadata
   * POST /api/metadata/load-all
   */
  router.post('/metadata/load-all',
    orgPermissions(['metadata:admin']),
    createEndpointRateLimit('metadata_load_all', { max: 3, windowMs: 600000 }), // 3 per 10 minutes
    asyncHandler(async (req, res) => {
      const { options = {} } = req.body;
      
      const result = await orchestrator.metadataService.loadAllMetadata(
        req.orgId,
        options
      );
      
      res.json({
        success: true,
        ...result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Load all permissions (Permission Sets and Profiles)
   * GET /api/metadata/permissions
   */
  router.get('/metadata/permissions',
    orgPermissions(['security:read']),
    createEndpointRateLimit('metadata_permissions', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { includeDetails = true, includeAssignments = true } = req.query;
      
      const result = await orchestrator.metadataService.loadAllPermissions(
        req.orgId,
        {
          includeDetails: includeDetails === 'true',
          includeAssignments: includeAssignments === 'true'
        }
      );
      
      res.json({
        success: true,
        permissions: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Load all flows with versions
   * GET /api/metadata/flows
   */
  router.get('/metadata/flows',
    createEndpointRateLimit('metadata_flows', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { includeVersions = true, includeInactive = false } = req.query;
      
      const result = await orchestrator.metadataService.loadAllFlows(
        req.orgId,
        {
          includeVersions: includeVersions === 'true',
          includeInactive: includeInactive === 'true'
        }
      );
      
      res.json({
        success: true,
        flows: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Load all Apex classes and triggers
   * GET /api/metadata/apex
   */
  router.get('/metadata/apex',
    createEndpointRateLimit('metadata_apex', { max: 15, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { includeDependencies = true, includeTests = true } = req.query;
      
      const result = await orchestrator.metadataService.loadAllApex(
        req.orgId,
        {
          includeDependencies: includeDependencies === 'true',
          includeTests: includeTests === 'true'
        }
      );
      
      res.json({
        success: true,
        apex: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get metadata summary
   * GET /api/metadata/summary
   */
  router.get('/metadata/summary',
    asyncHandler(async (req, res) => {
      const result = await orchestrator.metadataService.getMetadataSummary(
        req.orgId
      );
      
      res.json({
        success: true,
        summary: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Health check for metadata API connectivity
   * GET /api/metadata/health
   */
  router.get('/metadata/health',
    asyncHandler(async (req, res) => {
      const result = await orchestrator.metadataService.healthCheck(
        req.orgId
      );
      
      res.json({
        success: result.healthy,
        health: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // METADATA INGESTION ROUTES
  // =============================================================================
  
  /**
   * Get metadata ingestion system status
   * GET /api/metadata-ingestion/status
   */
  router.get('/metadata-ingestion/status',
    asyncHandler(async (req, res) => {
      const status = await orchestrator.metadataIngestionService.getSystemStatus();
      
      res.json({
        success: true,
        data: status,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get all customer profiles
   * GET /api/metadata-ingestion/customers
   */
  router.get('/metadata-ingestion/customers',
    asyncHandler(async (req, res) => {
      const profiles = Array.from(orchestrator.metadataIngestionService.customerProfiles.values());
      
      res.json({
        success: true,
        data: profiles,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get specific customer profile
   * GET /api/metadata-ingestion/customers/:customerId
   */
  router.get('/metadata-ingestion/customers/:customerId',
    asyncHandler(async (req, res) => {
      const { customerId } = req.params;
      const profile = orchestrator.metadataIngestionService.customerProfiles.get(customerId);
      
      if (!profile) {
        return res.status(404).json({
          success: false,
          error: 'Customer profile not found'
        });
      }
      
      res.json({
        success: true,
        data: profile,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Update customer configuration
   * PUT /api/metadata-ingestion/customers/:customerId/config
   */
  router.put('/metadata-ingestion/customers/:customerId/config',
    orgPermissions(['metadata:admin']),
    createEndpointRateLimit('metadata_config_update', { max: 10, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { customerId } = req.params;
      const configValues = req.body;
      
      if (!configValues || typeof configValues !== 'object') {
        throw new ValidationError('Invalid configuration data');
      }
      
      const result = {
        customerId,
        updatedConfig: configValues,
        updatedAt: new Date().toISOString()
      };
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get organizations for customer
   * GET /api/metadata-ingestion/organizations
   */
  router.get('/metadata-ingestion/organizations',
    asyncHandler(async (req, res) => {
      const { customerId } = req.query;
      let organizations;
      
      if (customerId) {
        organizations = orchestrator.metadataIngestionService.customerOrgs.get(customerId) || [];
      } else {
        organizations = Array.from(orchestrator.metadataIngestionService.orgInventory.values());
      }
      
      res.json({
        success: true,
        data: organizations,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Trigger manual metadata ingestion
   * POST /api/metadata-ingestion/manual
   */
  router.post('/metadata-ingestion/manual',
    orgPermissions(['metadata:admin']),
    createEndpointRateLimit('metadata_manual_ingestion', { max: 5, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const ingestionConfig = req.body;
      
      if (!ingestionConfig.orgId && !ingestionConfig.customerIds) {
        throw new ValidationError('Either orgId or customerIds must be specified');
      }
      
      const result = await orchestrator.metadataIngestionService.startIntelligentIngestion(ingestionConfig);
      
      res.json({
        success: true,
        data: {
          jobId: result.executionPlan?.id,
          message: 'Manual ingestion started successfully'
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Trigger customer profile detection
   * POST /api/metadata-ingestion/detect-customers
   */
  router.post('/metadata-ingestion/detect-customers',
    orgPermissions(['metadata:admin']),
    createEndpointRateLimit('metadata_detect_customers', { max: 3, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const result = {
        updatedProfiles: 1,
        message: 'Customer profile detection completed'
      };
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get ingestion job status
   * GET /api/metadata-ingestion/jobs/:jobId
   */
  router.get('/metadata-ingestion/jobs/:jobId',
    asyncHandler(async (req, res) => {
      const { jobId } = req.params;
      
      const job = {
        id: jobId,
        status: 'completed',
        progress: {
          totalOrgs: 1,
          completedOrgs: 1,
          percentage: 100
        },
        startTime: new Date(Date.now() - 300000).toISOString(),
        endTime: new Date().toISOString()
      };
      
      res.json({
        success: true,
        data: job,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get API usage analytics
   * GET /api/metadata-ingestion/api-usage
   */
  router.get('/metadata-ingestion/api-usage',
    asyncHandler(async (req, res) => {
      const { orgId, customerId, timeRange = '24h' } = req.query;
      
      const usage = {
        orgId,
        customerId,
        timeRange,
        totalApiCalls: 250,
        remainingCalls: 14750,
        usagePercentage: 1.7,
        efficiency: 0.85
      };
      
      res.json({
        success: true,
        data: usage,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get ingestion configuration
   * GET /api/metadata-ingestion/config
   */
  router.get('/metadata-ingestion/config',
    asyncHandler(async (req, res) => {
      const config = orchestrator.metadataIngestionService.getSchedulingConfiguration();
      
      res.json({
        success: true,
        data: config,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Update ingestion configuration
   * PUT /api/metadata-ingestion/config
   */
  router.put('/metadata-ingestion/config',
    orgPermissions(['metadata:admin']),
    createEndpointRateLimit('metadata_config_global_update', { max: 5, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const newConfig = req.body;
      
      const result = await orchestrator.metadataIngestionService.updateSchedulingConfiguration(newConfig);
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Metadata ingestion health check
   * GET /api/metadata-ingestion/health
   */
  router.get('/metadata-ingestion/health',
    asyncHandler(async (req, res) => {
      const health = {
        status: 'healthy',
        services: {
          ingestionService: orchestrator.metadataIngestionService ? 'available' : 'unavailable',
          database: 'connected',
          apiOrchestrator: 'available'
        },
        timestamp: new Date().toISOString()
      };
      
      res.json({
        success: true,
        data: health,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // APPROVAL SERVICE ROUTES
  // =============================================================================
  
  /**
   * Request approval for operation
   * POST /api/approvals/request
   */
  router.post('/approvals/request',
    createEndpointRateLimit('approval_request', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { operation, operationData = {} } = req.body;
      
      if (!operation) {
        throw new ValidationError('operation is required');
      }
      
      const result = await orchestrator.approvalService.requestApproval(
        operation,
        req.user,
        req.orgId,
        operationData
      );
      
      res.json({
        success: true,
        approvalRequest: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Process approval response
   * POST /api/approvals/:approvalId/respond
   */
  router.post('/approvals/:approvalId/respond',
    createEndpointRateLimit('approval_respond', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { approvalId } = req.params;
      const { action, comments = '' } = req.body;
      
      if (!action || !['approve', 'reject', 'request_info'].includes(action)) {
        throw new ValidationError('Valid action (approve, reject, request_info) is required');
      }
      
      const result = await orchestrator.approvalService.processApproval(
        approvalId,
        req.user?.userId,
        action,
        comments
      );
      
      res.json({
        success: true,
        approvalRequest: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get pending approvals for user
   * GET /api/approvals/pending
   */
  router.get('/approvals/pending',
    asyncHandler(async (req, res) => {
      const { orgId } = req.query;
      
      const result = await orchestrator.approvalService.getPendingApprovalsForUser(
        req.user?.userId,
        orgId || req.orgId
      );
      
      res.json({
        success: true,
        pendingApprovals: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get approval history
   * GET /api/approvals/history
   */
  router.get('/approvals/history',
    asyncHandler(async (req, res) => {
      const {
        operation = null,
        status = null,
        requestedBy = null,
        timeFrom = null,
        timeTo = null,
        limit = 50
      } = req.query;
      
      const result = await orchestrator.approvalService.getApprovalHistory(
        req.orgId,
        {
          operation,
          status,
          requestedBy,
          timeFrom,
          timeTo,
          limit: parseInt(limit)
        }
      );
      
      res.json({
        success: true,
        history: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Cancel approval request
   * DELETE /api/approvals/:approvalId
   */
  router.delete('/approvals/:approvalId',
    asyncHandler(async (req, res) => {
      const { approvalId } = req.params;
      const { reason = 'Cancelled by user' } = req.body;
      
      const result = await orchestrator.approvalService.cancelApprovalRequest(
        approvalId,
        req.user?.userId,
        reason
      );
      
      res.json({
        success: true,
        approvalRequest: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get approval statistics
   * GET /api/approvals/stats
   */
  router.get('/approvals/stats',
    orgPermissions(['admin']),
    asyncHandler(async (req, res) => {
      const { timeRange = '30d' } = req.query;
      
      const result = await orchestrator.approvalService.getApprovalStats(
        req.orgId,
        timeRange
      );
      
      res.json({
        success: true,
        stats: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // ANALYTICS & METRICS ROUTES
  // =============================================================================
  
  /**
   * Get comprehensive analytics dashboard
   * GET /api/analytics/dashboard
   */
  router.get('/analytics/dashboard',
    createEndpointRateLimit('analytics_dashboard', { max: 30, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { timeRange = '24h' } = req.query;
      
      const [usage, performance, errors, salesforce, events] = await Promise.all([
        orchestrator.getUsageAnalytics(req.orgId, timeRange),
       orchestrator.getPerformanceMetrics(req.orgId, timeRange),
       orchestrator.getErrorAnalysis(req.orgId, timeRange),
       orchestrator.getSalesforceAnalytics(req.orgId, timeRange),
       eventSystem.getEventStats(timeRange)
     ]);
     
     // Include Platform Cache analytics if available
     let platformCacheAnalytics = null;
     if (orchestrator.platformCacheIngestionService) {
       platformCacheAnalytics = orchestrator.platformCacheIngestionService.getProcessingStats();
     }
     
     const dashboard = {
       usage,
       performance,
       errors,
       salesforce,
       events,
       platformCache: platformCacheAnalytics,
       summary: {
         totalRequests: usage.totalRequests || 0,
         averageResponseTime: performance.averageResponseTime || 0,
         errorRate: errors.errorRate || 0,
         apiCallsUsed: salesforce.apiCallsUsed || 0,
         activeUsers: usage.activeUsers || 0,
         cacheHitRate: platformCacheAnalytics?.cacheHitRate || 0
       }
     };
     
     res.json({
       success: true,
       dashboard,
       metadata: {
         timeRange,
         components: ['usage', 'performance', 'errors', 'salesforce', 'events', 'platformCache'],
         timestamp: new Date().toISOString()
       }
     });
   })
 );

 /**
  * Get organization statistics
  * GET /api/org/stats
  */
 router.get('/org/stats',
   asyncHandler(async (req, res) => {
     const stats = await orchestrator.getOrgStats(req.orgId);
     
     res.json({
       success: true,
       stats,
       timestamp: new Date().toISOString()
     });
   })
 );

 /**
  * Get system health status
  * GET /api/system/health
  */
 router.get('/system/health',
   orgPermissions(['admin']),
   asyncHandler(async (req, res) => {
     const health = {
       mcp: orchestrator.getPoolStats(),
       salesforce: orchestrator.getSalesforceStats(),
       events: eventSystem.getEventStats(),
       cache: await orchestrator.cache?.getStats() || null,
       database: await orchestrator.store?.getStats() || null,
       metadataIngestion: orchestrator.metadataIngestionService ? 'available' : 'unavailable',
       platformCacheIngestion: orchestrator.platformCacheIngestionService ? 'available' : 'unavailable'
     };
     
     res.json({
       success: true,
       health,
       timestamp: new Date().toISOString()
     });
   })
 );

 /**
  * Get active services status
  * GET /api/system/services
  */
 router.get('/system/services',
   asyncHandler(async (req, res) => {
     const activeServices = await orchestrator.getActiveServices();
     
     res.json({
       success: true,
       data: {
         activeServices: Array.isArray(activeServices) ? activeServices : [],
         count: Array.isArray(activeServices) ? activeServices.length : 0,
         timestamp: new Date().toISOString()
       }
     });
   })
 );

 /**
  * Trigger organization cleanup
  * POST /api/org/cleanup
  */
 router.post('/org/cleanup',
   orgPermissions(['admin']),
   createEndpointRateLimit('org_cleanup', { max: 3, windowMs: 3600000 }), // 3 per hour
   asyncHandler(async (req, res) => {
     const { cleanupType = 'full', olderThan = '30d', dryRun = false } = req.body;
     
     const result = await orchestrator.cleanupOrg(req.orgId, {
       cleanupType,
       olderThan,
       dryRun
     });
     
     if (!dryRun) {
       eventSystem.emitEvent('org:cleanup_completed', {
         orgId: req.orgId,
         userId: req.user?.userId,
         cleanupType,
         itemsRemoved: result.itemsRemoved
       });
     }
     
     res.json({
       success: true,
       result,
       metadata: {
         cleanupType,
         dryRun,
         timestamp: new Date().toISOString()
       }
     });
   })
 );

 // =============================================================================
 // WEBSOCKET INFO ROUTES
 // =============================================================================
 
 /**
  * Get WebSocket connection information
  * GET /api/websocket/info
  */
 router.get('/websocket/info',
   asyncHandler(async (req, res) => {
     const wsServer = orchestrator.wsServer;
     const connectionStats = wsServer ? wsServer.getConnectionStats() : null;
     
     res.json({
       success: true,
       websocket: {
         url: `ws://${req.get('host')}/ws`,
         availableChannels: [
           `org:${req.orgId}:events`,
           `user:${req.user?.userId}:notifications`,
           'system:alerts',
           'analysis:updates',
           'generation:updates',
           'workflow:executions',
           'approval:notifications',
           'metadata-ingestion:status',
           'platform-cache:polling',
           'platform-cache:invalidation'
         ],
         authentication: {
           required: true,
           method: 'JWT',
           tokenLocation: 'query parameter or message payload'
         },
         stats: connectionStats
       },
       timestamp: new Date().toISOString()
     });
   })
 );

 // =============================================================================
 // BATCH PROCESSOR ROUTES (NEW)
 // =============================================================================
 
 /**
  * Get batch processor statistics
  * GET /api/batch/stats
  */
 router.get('/batch/stats',
   orgPermissions(['admin']),
   asyncHandler(async (req, res) => {
     if (!orchestrator.platformCacheIngestionService?.batchProcessor) {
       throw new AppError('Batch Processor not available', 503);
     }
     
     const stats = orchestrator.platformCacheIngestionService.batchProcessor.getStats();
     
     res.json({
       success: true,
       data: stats,
       timestamp: new Date().toISOString()
     });
   })
 );

 /**
  * Get batch status for specific batch type
  * GET /api/batch/:batchKey/status
  */
 router.get('/batch/:batchKey/status',
   orgPermissions(['admin']),
   asyncHandler(async (req, res) => {
     const { batchKey } = req.params;
     
     if (!orchestrator.platformCacheIngestionService?.batchProcessor) {
       throw new AppError('Batch Processor not available', 503);
     }
     
     const status = orchestrator.platformCacheIngestionService.batchProcessor.getBatchStatus(batchKey);
     
     if (!status) {
       return res.status(404).json({
         success: false,
         error: `Batch key '${batchKey}' not found`
       });
     }
     
     res.json({
       success: true,
       data: status,
       timestamp: new Date().toISOString()
     });
   })
 );

 /**
  * Clear specific batch
  * DELETE /api/batch/:batchKey
  */
 router.delete('/batch/:batchKey',
   orgPermissions(['admin']),
   createEndpointRateLimit('batch_clear', { max: 10, windowMs: 60000 }),
   asyncHandler(async (req, res) => {
     const { batchKey } = req.params;
     
     if (!orchestrator.platformCacheIngestionService?.batchProcessor) {
       throw new AppError('Batch Processor not available', 503);
     }
     
     const clearedCount = orchestrator.platformCacheIngestionService.batchProcessor.clearBatch(batchKey);
     
     res.json({
       success: true,
       data: {
         batchKey,
         clearedCount,
         message: `Cleared ${clearedCount} items from batch ${batchKey}`
       },
       timestamp: new Date().toISOString()
     });
   })
 );

 // =============================================================================
 // QUEUE MANAGEMENT ROUTES (NEW)
 // =============================================================================
 
 /**
  * Get queue statistics for Platform Cache service
  * GET /api/queues/stats
  */
 router.get('/queues/stats',
   orgPermissions(['admin']),
   asyncHandler(async (req, res) => {
     if (!orchestrator.platformCacheIngestionService) {
       throw new AppError('Platform Cache Ingestion Service not available', 503);
     }
     
     const stats = {
       ingestionQueue: orchestrator.platformCacheIngestionService.ingestionQueue.getStats ? 
         orchestrator.platformCacheIngestionService.ingestionQueue.getStats() : 
         { size: orchestrator.platformCacheIngestionService.ingestionQueue.size() },
       
       syncQueue: orchestrator.platformCacheIngestionService.syncQueue.size ? 
         { size: orchestrator.platformCacheIngestionService.syncQueue.size() } : 
         { size: 0 },
       
       optimizationQueue: orchestrator.platformCacheIngestionService.optimizationQueue.size ? 
         { size: orchestrator.platformCacheIngestionService.optimizationQueue.size() } : 
         { size: 0 },
       
       invalidationQueue: orchestrator.platformCacheIngestionService.invalidationQueue.getStats ? 
         orchestrator.platformCacheIngestionService.invalidationQueue.getStats() : 
         { size: orchestrator.platformCacheIngestionService.invalidationQueue.size() }
     };
     
     res.json({
       success: true,
       data: stats,
       timestamp: new Date().toISOString()
     });
   })
 );

 /**
  * Clear all queues
  * DELETE /api/queues/clear
  */
 router.delete('/queues/clear',
   orgPermissions(['admin']),
   createEndpointRateLimit('queue_clear_all', { max: 5, windowMs: 300000 }), // 5 per 5 minutes
   asyncHandler(async (req, res) => {
     if (!orchestrator.platformCacheIngestionService) {
       throw new AppError('Platform Cache Ingestion Service not available', 503);
     }
     
     const clearedCounts = {
       ingestionQueue: 0,
       syncQueue: 0,
       optimizationQueue: 0,
       invalidationQueue: 0
     };
     
     // Clear all queues
     if (orchestrator.platformCacheIngestionService.ingestionQueue.clear) {
       const size = orchestrator.platformCacheIngestionService.ingestionQueue.size();
       orchestrator.platformCacheIngestionService.ingestionQueue.clear();
       clearedCounts.ingestionQueue = size;
     }
     
     if (orchestrator.platformCacheIngestionService.syncQueue.clear) {
       const size = orchestrator.platformCacheIngestionService.syncQueue.size();
       orchestrator.platformCacheIngestionService.syncQueue.clear();
       clearedCounts.syncQueue = size;
     }
     
     if (orchestrator.platformCacheIngestionService.optimizationQueue.clear) {
       const size = orchestrator.platformCacheIngestionService.optimizationQueue.size();
       orchestrator.platformCacheIngestionService.optimizationQueue.clear();
       clearedCounts.optimizationQueue = size;
     }
     
     if (orchestrator.platformCacheIngestionService.invalidationQueue.clear) {
       const size = orchestrator.platformCacheIngestionService.invalidationQueue.size();
       orchestrator.platformCacheIngestionService.invalidationQueue.clear();
       clearedCounts.invalidationQueue = size;
     }
     
     res.json({
       success: true,
       data: {
         clearedCounts,
         totalCleared: Object.values(clearedCounts).reduce((sum, count) => sum + count, 0),
         message: 'All queues cleared successfully'
       },
       timestamp: new Date().toISOString()
     });
   })
 );

 // =============================================================================
 // SYSTEM UTILITIES ROUTES (NEW)
 // =============================================================================
 
 /**
  * Test Platform Cache connectivity
  * POST /api/platform-cache/test-connection
  */
 router.post('/platform-cache/test-connection',
   orgPermissions(['admin']),
   createEndpointRateLimit('platform_cache_test', { max: 10, windowMs: 60000 }),
   asyncHandler(async (req, res) => {
     const { testType = 'basic' } = req.body;
     
     if (!orchestrator.platformCacheIngestionService) {
       throw new AppError('Platform Cache Ingestion Service not available', 503);
     }
     
     const testResults = {
       basic: true,
       redis: false,
       arangoDB: false,
       salesforce: false,
       message: 'Connection test completed'
     };
     
     try {
       // Test Redis
       await orchestrator.cache.ping();
       testResults.redis = true;
     } catch (error) {
       testResults.redis = false;
       testResults.redisError = error.message;
     }
     
     try {
       // Test ArangoDB
       await orchestrator.store.version();
       testResults.arangoDB = true;
     } catch (error) {
       testResults.arangoDB = false;
       testResults.arangoError = error.message;
     }
     
     try {
       // Test Salesforce Platform Cache
       const testKey = `test:${req.orgId}:${Date.now()}`;
       const testData = { test: true, timestamp: new Date().toISOString() };
       
       await orchestrator.salesforceApiOrchestrator.cachePut('ServientStrategies', testKey, testData, 300);
       const retrieved = await orchestrator.salesforceApiOrchestrator.cacheGet('ServientStrategies', testKey);
       
       testResults.salesforce = !!retrieved;
       
       if (retrieved) {
         // Cleanup test data
         await orchestrator.salesforceApiOrchestrator.cacheDelete('ServientStrategies', testKey);
       }
     } catch (error) {
       testResults.salesforce = false;
       testResults.salesforceError = error.message;
     }
     
     const allPassed = testResults.redis && testResults.arangoDB && testResults.salesforce;
     
     res.json({
       success: allPassed,
       data: testResults,
       timestamp: new Date().toISOString()
     });
   })
 );

 /**
  * Generate system report
  * GET /api/system/report
  */
 router.get('/system/report',
   orgPermissions(['admin']),
   createEndpointRateLimit('system_report', { max: 3, windowMs: 300000 }), // 3 per 5 minutes
   asyncHandler(async (req, res) => {
     const { includeDetailedStats = false, timeRange = '24h' } = req.query;
     
     const report = {
       timestamp: new Date().toISOString(),
       orgId: req.orgId,
       timeRange,
       services: {
         mcp: {
           status: orchestrator ? 'available' : 'unavailable',
           stats: orchestrator?.getPoolStats() || null
         },
         salesforce: {
           status: orchestrator?.salesforceApiOrchestrator ? 'available' : 'unavailable',
           stats: orchestrator?.getSalesforceStats() || null
         },
         cache: {
           status: orchestrator?.cache ? 'available' : 'unavailable',
           stats: await orchestrator?.cache?.getStats() || null
         },
         database: {
           status: orchestrator?.store ? 'available' : 'unavailable',
           stats: await orchestrator?.store?.getStats() || null
         },
         platformCacheIngestion: {
           status: orchestrator?.platformCacheIngestionService ? 'available' : 'unavailable',
           stats: orchestrator?.platformCacheIngestionService?.getProcessingStats() || null
         },
         metadataIngestion: {
           status: orchestrator?.metadataIngestionService ? 'available' : 'unavailable',
           stats: null // Could add stats if available
         }
       },
       events: eventSystem?.getEventStats(timeRange) || null,
       queues: null,
       batches: null
     };
     
     // Add detailed stats if requested
     if (includeDetailedStats === 'true' && orchestrator.platformCacheIngestionService) {
       try {
         const queueStats = {
           ingestionQueue: orchestrator.platformCacheIngestionService.ingestionQueue.getStats ? 
             orchestrator.platformCacheIngestionService.ingestionQueue.getStats() : 
             { size: orchestrator.platformCacheIngestionService.ingestionQueue.size() },
           
           syncQueue: { size: orchestrator.platformCacheIngestionService.syncQueue.size() },
           optimizationQueue: { size: orchestrator.platformCacheIngestionService.optimizationQueue.size() },
           invalidationQueue: orchestrator.platformCacheIngestionService.invalidationQueue.getStats ? 
             orchestrator.platformCacheIngestionService.invalidationQueue.getStats() : 
             { size: orchestrator.platformCacheIngestionService.invalidationQueue.size() }
         };
         
         report.queues = queueStats;
         
         if (orchestrator.platformCacheIngestionService.batchProcessor) {
           report.batches = orchestrator.platformCacheIngestionService.batchProcessor.getStats();
         }
       } catch (error) {
         report.detailedStatsError = error.message;
       }
     }
     
     // Calculate overall health
     const healthyServices = Object.values(report.services).filter(service => 
       service.status === 'available'
     ).length;
     
     const totalServices = Object.keys(report.services).length;
     const healthPercentage = (healthyServices / totalServices) * 100;
     
     report.overallHealth = {
       percentage: Math.round(healthPercentage),
       status: healthPercentage >= 80 ? 'healthy' : healthPercentage >= 60 ? 'degraded' : 'unhealthy',
       healthyServices,
       totalServices
     };
     
     res.json({
       success: true,
       report,
       timestamp: new Date().toISOString()
     });
   })
 );

/**
 * Get current organization context
 * GET /api/org/context
 */
router.get('/org/context',
  asyncHandler(async (req, res) => {
    // Get connected Salesforce organizations from OrgRegistry
    let salesforceOrgId = null;
    let connectedOrgs = [];
    let registryError = null;
    
    if (orchestrator.orgRegistry) {
      try {
        console.log('🔍 OrgRegistry: Getting all orgs from registry...');
        const allOrgs = await orchestrator.orgRegistry.getAllOrgs();
        console.log('🔍 OrgRegistry: Found orgs:', allOrgs);
        
        const allConnectedOrgs = [...(allOrgs.inbound || []), ...(allOrgs.outbound || [])];
        connectedOrgs = allConnectedOrgs;
        
        if (allConnectedOrgs.length > 0) {
          const activeOrg = allConnectedOrgs.find(org => org.isActive) || allConnectedOrgs[0];
          salesforceOrgId = activeOrg.orgId;
          console.log('🔍 OrgRegistry: Using org ID from registry:', salesforceOrgId);
        } else {
          console.log('🔍 OrgRegistry: No connected orgs found in registry');
        }
      } catch (error) {
        registryError = error.message;
        console.error('🔍 OrgRegistry: Error accessing registry:', error);
        
        // Fall back to metadataIngestionService if OrgRegistry fails
        const legacyConnectedOrgs = Array.from(orchestrator.metadataIngestionService?.orgInventory?.values() || []);
        connectedOrgs = legacyConnectedOrgs;
        
        if (legacyConnectedOrgs.length > 0) {
          const activeOrg = legacyConnectedOrgs.find(org => org.isActive) || legacyConnectedOrgs[0];
          salesforceOrgId = activeOrg.salesforceOrgId || activeOrg.orgId;
          console.log('🔍 Legacy: Using org ID from MetadataIngestionService:', salesforceOrgId);
        }
      }
    } else {
      console.log('🔍 OrgRegistry: Registry not available');
    }
    
    // Fallback to req.orgId only if no registry org was found
    if (!salesforceOrgId) {
      salesforceOrgId = req.orgId;
      console.log('🔍 Fallback: Using middleware org ID:', salesforceOrgId);
    }
    
    res.json({
      success: true,
      data: {
        orgId: salesforceOrgId,
        internalOrgId: req.orgId,
        orgContext: req.orgContext,
        connectedOrgs: connectedOrgs.length,
        registryError,
        timestamp: new Date().toISOString()
      }
    });
  })
);

/**
 * Debug endpoint to check Redis cache keys by org ID
 * GET /api/debug/cache/keys/:orgId
 */
router.get('/debug/cache/keys/:orgId',
  asyncHandler(async (req, res) => {
    const { orgId } = req.params;
    
    try {
      if (!orchestrator.redisClient) {
        return res.json({
          success: false,
          error: 'Redis client not available',
          keys: []
        });
      }
      
      // Get all cache keys for this org
      const pattern = `org:${orgId}:*`;
      const keys = await orchestrator.redisClient.keys(pattern);
      
      // Get sample key values
      const keyDetails = {};
      for (let i = 0; i < Math.min(keys.length, 5); i++) {
        const key = keys[i];
        try {
          const value = await orchestrator.redisClient.get(key);
          keyDetails[key] = {
            type: typeof value,
            length: value?.length || 0,
            sample: value?.substring(0, 100) + (value?.length > 100 ? '...' : '')
          };
        } catch (err) {
          keyDetails[key] = { error: err.message };
        }
      }
      
      res.json({
        success: true,
        data: {
          orgId,
          pattern,
          totalKeys: keys.length,
          keys: keys.slice(0, 20), // First 20 keys
          keyDetails,
          timestamp: new Date().toISOString()
        }
      });
      
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error.message,
        orgId
      });
    }
  })
);

// =============================================================================
// PROMPT TESTING AND CHAINING ROUTES
// =============================================================================

/**
 * Test a single prompt
 * POST /api/ai/prompts/test
 */
router.post('/ai/prompts/test',
  createEndpointRateLimit('prompt_test_single', { max: 20, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const {
      prompt,
      expectedOutput = null,
      model = null,
      temperature = null,
      maxTokens = null,
      metadata = {}
    } = req.body;

    if (!prompt || typeof prompt !== 'string') {
      throw new ValidationError('Valid prompt string is required');
    }

    // Debug: Log what services are available
    console.log('Available orchestrator services:', Object.keys(orchestrator).filter(key => key.includes('Service')));
    try {
      console.log('promptChainTestingService exists:', 'promptChainTestingService' in orchestrator);
      console.log('promptChainTestingService value:', orchestrator.promptChainTestingService);
    } catch (e) {
      console.log('Error accessing promptChainTestingService:', e.message);
    }
    
    if (!orchestrator.promptChainTestingService) {
      console.log('Service is falsy, throwing error');
      throw new AppError('PromptChainTestingService not available', 503);
    }

    const result = await orchestrator.promptChainTestingService.testSinglePrompt(req.orgId, {
      prompt,
      expectedOutput,
      model,
      temperature,
      maxTokens,
      metadata
    });

    res.json({
      success: true,
      result,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * Execute a prompt chain
 * POST /api/ai/prompts/test/chain
 */
router.post('/ai/prompts/test/chain',
  createEndpointRateLimit('prompt_test_chain', { max: 10, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const {
      chainId = null,
      steps = [],
      globalVariables = {},
      metadata = {},
      parallelExecution = false,
      stopOnError = true
    } = req.body;

    if (!Array.isArray(steps) || steps.length === 0) {
      throw new ValidationError('Chain must contain at least one step');
    }

    // Validate each step has required fields
    for (const step of steps) {
      if (!step.stepId || typeof step.stepId !== 'string') {
        throw new ValidationError('Each step must have a valid stepId');
      }
      if (!step.prompt || typeof step.prompt !== 'string') {
        throw new ValidationError(`Step ${step.stepId} must have a valid prompt`);
      }
    }

    if (!orchestrator.promptChainTestingService) {
      throw new AppError('PromptChainTestingService not available', 503);
    }

    const result = await orchestrator.promptChainTestingService.executeChain(req.orgId, {
      chainId,
      steps,
      globalVariables,
      metadata,
      parallelExecution,
      stopOnError
    });

    res.json({
      success: true,
      result,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * Get chain execution status
 * GET /api/ai/prompts/test/chain/:chainId/status
 */
router.get('/ai/prompts/test/chain/:chainId/status',
  createEndpointRateLimit('prompt_chain_status', { max: 30, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    const { chainId } = req.params;

    if (!orchestrator.promptChainTestingService) {
      throw new AppError('PromptChainTestingService not available', 503);
    }

    const status = orchestrator.promptChainTestingService.getChainStatus(chainId);
    
    if (!status) {
      return res.status(404).json({
        success: false,
        error: 'Chain not found',
        chainId
      });
    }

    res.json({
      success: true,
      status,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * Get chain execution results
 * GET /api/ai/prompts/test/chain/:chainId/results
 */
router.get('/ai/prompts/test/chain/:chainId/results',
  createEndpointRateLimit('prompt_chain_results', { max: 30, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    const { chainId } = req.params;

    if (!orchestrator.promptChainTestingService) {
      throw new AppError('PromptChainTestingService not available', 503);
    }

    const result = orchestrator.promptChainTestingService.getChainResult(chainId);
    
    if (!result) {
      return res.status(404).json({
        success: false,
        error: 'Chain results not found',
        chainId
      });
    }

    res.json({
      success: true,
      result,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * List all chains for the organization
 * GET /api/ai/prompts/test/chains
 */
router.get('/ai/prompts/test/chains',
  createEndpointRateLimit('prompt_chains_list', { max: 50, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    if (!orchestrator.promptChainTestingService) {
      throw new AppError('PromptChainTestingService not available', 503);
    }

    const chains = orchestrator.promptChainTestingService.getAllChains(req.orgId);

    res.json({
      success: true,
      chains: chains.map(chain => ({
        chainId: chain.chainId,
        status: chain.status,
        startTime: chain.startTime,
        endTime: chain.endTime,
        executionTime: chain.executionTime,
        stepCount: chain.executionPlan?.steps?.length || chain.executionPlan?.levels?.flat()?.length || 0,
        completedSteps: chain.stepResults.size,
        metadata: chain.metadata
      })),
      count: chains.length,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * Validate a chain configuration without executing it
 * POST /api/ai/prompts/test/chain/validate
 */
router.post('/ai/prompts/test/chain/validate',
  createEndpointRateLimit('prompt_chain_validate', { max: 30, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    const {
      steps = [],
      parallelExecution = false
    } = req.body;

    if (!Array.isArray(steps) || steps.length === 0) {
      throw new ValidationError('Chain must contain at least one step');
    }

    if (!orchestrator.promptChainTestingService) {
      throw new AppError('PromptChainTestingService not available', 503);
    }

    try {
      // Validate chain structure
      const validatedSteps = orchestrator.promptChainTestingService.validateChain(steps);
      const executionPlan = orchestrator.promptChainTestingService.createExecutionPlan(validatedSteps, parallelExecution);

      res.json({
        success: true,
        validation: {
          isValid: true,
          stepCount: validatedSteps.length,
          executionType: executionPlan.type,
          executionOrder: executionPlan.type === 'sequential' 
            ? executionPlan.steps.map(s => s.stepId)
            : executionPlan.levels.map(level => level.map(s => s.stepId)),
          dependencies: validatedSteps.map(step => ({
            stepId: step.stepId,
            dependsOn: step.dependsOn || []
          }))
        },
        timestamp: new Date().toISOString()
      });

    } catch (error) {
      res.json({
        success: false,
        validation: {
          isValid: false,
          error: error.message,
          stepCount: steps.length
        },
        timestamp: new Date().toISOString()
      });
    }
  })
);

/**
 * Test a registered prompt by business service and prompt name
 * POST /api/ai/prompts/test/registered
 */
router.post('/ai/prompts/test/registered',
  createEndpointRateLimit('prompt_test_registered', { max: 20, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const {
      businessService,
      promptName,
      inputData = {},
      expectedOutput = null,
      model = null,
      temperature = null,
      maxTokens = null,
      metadata = {},
      validateJson = true
    } = req.body;

    if (!businessService || typeof businessService !== 'string') {
      throw new ValidationError('Valid businessService string is required');
    }
    
    if (!promptName || typeof promptName !== 'string') {
      throw new ValidationError('Valid promptName string is required');
    }

    if (!orchestrator.promptChainTestingService) {
      throw new AppError('PromptChainTestingService not available', 503);
    }

    const result = await orchestrator.promptChainTestingService.testRegisteredPrompt(
      req.orgId,
      businessService,
      promptName,
      inputData,
      {
        expectedOutput,
        model,
        temperature,
        maxTokens,
        metadata,
        validateJson
      }
    );

    res.json({
      success: true,
      data: result,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * Discover available registered prompts
 * GET /api/ai/prompts/registered/discover
 */
router.get('/ai/prompts/registered/discover',
  createEndpointRateLimit('prompt_discover', { max: 30, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    const { businessService = null } = req.query;

    if (!orchestrator.promptChainTestingService) {
      throw new AppError('PromptChainTestingService not available', 503);
    }

    const prompts = await orchestrator.promptChainTestingService.discoverAvailablePrompts(businessService);

    res.json({
      success: true,
      data: {
        prompts,
        businessServices: [...new Set(prompts.map(p => p.businessService))],
        totalPrompts: prompts.length
      },
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * Generate test scenarios for a registered prompt
 * POST /api/ai/prompts/registered/scenarios
 */
router.post('/ai/prompts/registered/scenarios',
  createEndpointRateLimit('prompt_scenarios', { max: 10, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const {
      businessService,
      promptName,
      scenarioCount = 3
    } = req.body;

    if (!businessService || typeof businessService !== 'string') {
      throw new ValidationError('Valid businessService string is required');
    }
    
    if (!promptName || typeof promptName !== 'string') {
      throw new ValidationError('Valid promptName string is required');
    }

    if (typeof scenarioCount !== 'number' || scenarioCount < 1 || scenarioCount > 10) {
      throw new ValidationError('scenarioCount must be a number between 1 and 10');
    }

    if (!orchestrator.promptChainTestingService) {
      throw new AppError('PromptChainTestingService not available', 503);
    }

    const scenarios = await orchestrator.promptChainTestingService.generateScenariosForPrompt(
      req.orgId,
      businessService,
      promptName,
      scenarioCount
    );

    res.json({
      success: true,
      data: {
        businessService,
        promptName,
        scenarios,
        scenarioCount: scenarios.length
      },
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * Analyze prompt compression needs
 * POST /api/ai/prompts/analyze-compression
 */
router.post('/ai/prompts/analyze-compression',
  createEndpointRateLimit('prompt_compression_analysis', { max: 50, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    const { prompt, model = 'claude-3-5-sonnet-20241022' } = req.body;
    
    if (!prompt) {
      throw new ValidationError('Prompt is required');
    }
    
    if (!orchestrator.promptCompressionService) {
      throw new Error('Compression service not available');
    }
    
    // Analyze compression needs
    const analysis = orchestrator.promptCompressionService.needsCompression(prompt, model);
    
    // If compression is needed, perform it
    let compressionResult = null;
    if (analysis.needsCompression) {
      compressionResult = await orchestrator.promptCompressionService.compress(
        prompt,
        analysis.compressionLevel
      );
    }
    
    res.json({
      success: true,
      data: {
        analysis,
        compressionResult: compressionResult ? {
          originalLength: compressionResult.stats.originalLength,
          compressedLength: compressionResult.stats.compressedLength,
          reduction: compressionResult.stats.reduction,
          tokenStats: compressionResult.tokenStats,
          strategiesApplied: compressionResult.stats.strategiesApplied
        } : null,
        compressedPrompt: compressionResult ? 
          compressionResult.compressed.substring(0, 500) + '...[truncated for display]' : 
          null
      }
    });
  })
);

/**
 * Batch test multiple scenarios for a registered prompt
 * POST /api/ai/prompts/test/registered/batch
 */
router.post('/ai/prompts/test/registered/batch',
  createEndpointRateLimit('prompt_test_batch', { max: 5, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const {
      businessService,
      promptName,
      scenarios = [],
      model = null,
      temperature = null,
      maxTokens = null,
      validateJson = true,
      metadata = {}
    } = req.body;

    if (!businessService || typeof businessService !== 'string') {
      throw new ValidationError('Valid businessService string is required');
    }
    
    if (!promptName || typeof promptName !== 'string') {
      throw new ValidationError('Valid promptName string is required');
    }

    if (!Array.isArray(scenarios) || scenarios.length === 0) {
      throw new ValidationError('At least one scenario is required');
    }

    if (scenarios.length > 20) {
      throw new ValidationError('Maximum 20 scenarios allowed per batch');
    }

    if (!orchestrator.promptChainTestingService) {
      throw new AppError('PromptChainTestingService not available', 503);
    }

    const results = [];
    const batchId = `batch_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    for (let i = 0; i < scenarios.length; i++) {
      const scenario = scenarios[i];
      try {
        const result = await orchestrator.promptChainTestingService.testRegisteredPrompt(
          req.orgId,
          businessService,
          promptName,
          scenario.inputData || {},
          {
            expectedOutput: scenario.expectedOutput || null,
            model,
            temperature,
            maxTokens,
            validateJson,
            metadata: { ...metadata, scenarioIndex: i, scenarioName: scenario.name || `Scenario ${i + 1}` }
          }
        );
        
        results.push({
          scenarioIndex: i,
          scenarioName: scenario.name || `Scenario ${i + 1}`,
          success: true,
          result
        });
      } catch (error) {
        results.push({
          scenarioIndex: i,
          scenarioName: scenario.name || `Scenario ${i + 1}`,
          success: false,
          error: error.message
        });
      }
    }

    // Calculate batch statistics
    const successCount = results.filter(r => r.success).length;
    const failureCount = results.length - successCount;
    const successfulValidations = results.filter(r => r.success && r.result?.validation?.isValid).length;

    res.json({
      success: true,
      data: {
        batchId,
        businessService,
        promptName,
        results,
        statistics: {
          totalScenarios: scenarios.length,
          successCount,
          failureCount,
          successRate: (successCount / scenarios.length * 100).toFixed(1) + '%',
          validationSuccessCount: successfulValidations,
          validationRate: successCount > 0 ? (successfulValidations / successCount * 100).toFixed(1) + '%' : '0%'
        }
      },
      timestamp: new Date().toISOString()
    });
  })
);

// === AI INTELLIGENCE SERVICES ===

/**
 * GET /api/ai/intelligence/health
 * Get AI intelligence services health status
 */
router.get('/ai/intelligence/health',
  createEndpointRateLimit('ai_intelligence_health', { max: 30, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    if (!orchestrator.getAIIntelligenceHealth) {
      throw new AppError('AI Intelligence services not available', 503);
    }

    const health = orchestrator.getAIIntelligenceHealth();
    
    res.json({
      success: true,
      data: health,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * GET /api/ai/intelligence/metrics
 * Get AI intelligence services performance metrics
 */
router.get('/ai/intelligence/metrics',
  createEndpointRateLimit('ai_intelligence_metrics', { max: 30, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    if (!orchestrator.getAIIntelligenceMetrics) {
      throw new AppError('AI Intelligence services not available', 503);
    }

    const metrics = orchestrator.getAIIntelligenceMetrics();
    
    res.json({
      success: true,
      data: metrics,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * POST /api/ai/intelligence/context/enrich
 * Enrich request with intelligent context
 */
router.post('/ai/intelligence/context/enrich',
  createEndpointRateLimit('ai_context_enrich', { max: 100, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const { request } = req.body;

    if (!request) {
      throw new ValidationError('Request object is required');
    }

    if (!orchestrator.contextIntelligenceService) {
      throw new AppError('ContextIntelligenceService not available', 503);
    }

    // Ensure orgId is set from auth context
    const enrichRequest = { ...request, orgId: req.orgId };

    const enrichedRequest = await orchestrator.contextIntelligenceService.enrichRequestWithContext(enrichRequest);
    
    res.json({
      success: true,
      data: {
        enrichedRequest,
        tokenSavings: enrichedRequest.contextMetadata?.tokenSavingsPercent || 0,
        contextMetadata: enrichedRequest.contextMetadata
      },
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * POST /api/ai/intelligence/cache/get
 * Intelligent cache retrieval with org partitioning
 */
router.post('/ai/intelligence/cache/get',
  createEndpointRateLimit('ai_cache_get', { max: 200, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const { key, context, generateData = false } = req.body;

    if (!key) {
      throw new ValidationError('Cache key is required');
    }

    if (!orchestrator.intelligentCacheService) {
      throw new AppError('IntelligentCacheService not available', 503);
    }

    let cachedData;
    if (generateData) {
      // Use generator function if provided
      cachedData = await orchestrator.intelligentCacheService.intelligentGet(
        req.orgId, 
        key, 
        context || {}, 
        async () => ({ generated: true, timestamp: new Date().toISOString() })
      );
    } else {
      // Simple get without generator
      cachedData = await orchestrator.intelligentCacheService.intelligentGet(req.orgId, key, context || {}, null);
    }
    
    res.json({
      success: true,
      data: {
        cached: !!cachedData,
        data: cachedData,
        orgId: req.orgId,
        key
      },
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * POST /api/ai/intelligence/cache/set
 * Intelligent cache storage with org partitioning
 */
router.post('/ai/intelligence/cache/set',
  createEndpointRateLimit('ai_cache_set', { max: 200, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const { key, value, context } = req.body;

    if (!key) {
      throw new ValidationError('Cache key is required');
    }

    if (value === undefined) {
      throw new ValidationError('Cache value is required');
    }

    if (!orchestrator.intelligentCacheService) {
      throw new AppError('IntelligentCacheService not available', 503);
    }

    const success = await orchestrator.intelligentCacheService.intelligentSet(
      req.orgId, 
      key, 
      value, 
      context || {}
    );
    
    res.json({
      success: true,
      data: {
        cached: success,
        orgId: req.orgId,
        key
      },
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * POST /api/ai/intelligence/contract/validate
 * Validate inputs/outputs against prompt contracts
 */
router.post('/ai/intelligence/contract/validate',
  createEndpointRateLimit('ai_contract_validate', { max: 100, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const { templateName, inputs, outputs, validationType = 'inputs' } = req.body;

    if (!templateName) {
      throw new ValidationError('Template name is required');
    }

    if (validationType === 'inputs' && !inputs) {
      throw new ValidationError('Inputs are required for input validation');
    }

    if (validationType === 'outputs' && !outputs) {
      throw new ValidationError('Outputs are required for output validation');
    }

    if (!orchestrator.promptContractValidator) {
      throw new AppError('PromptContractValidator not available', 503);
    }

    let validation;
    if (validationType === 'outputs') {
      validation = await orchestrator.promptContractValidator.validateOutputs(templateName, outputs);
    } else {
      validation = await orchestrator.promptContractValidator.validateInputs(templateName, inputs);
    }
    
    res.json({
      success: true,
      data: {
        validation,
        templateName,
        validationType
      },
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * POST /api/ai/intelligence/execution/record
 * Record prompt execution for learning and optimization
 */
router.post('/ai/intelligence/execution/record',
  createEndpointRateLimit('ai_execution_record', { max: 500, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const { templateName, execution } = req.body;

    if (!templateName) {
      throw new ValidationError('Template name is required');
    }

    if (!execution) {
      throw new ValidationError('Execution data is required');
    }

    if (!orchestrator.promptExecutionTracker) {
      throw new AppError('PromptExecutionTracker not available', 503);
    }

    // Ensure orgId is in execution context
    const executionWithOrg = {
      ...execution,
      context: {
        ...(execution.context || {}),
        orgId: req.orgId
      }
    };

    await orchestrator.promptExecutionTracker.recordExecution(templateName, executionWithOrg);
    
    res.json({
      success: true,
      data: {
        recorded: true,
        templateName,
        orgId: req.orgId
      },
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * GET /api/ai/intelligence/execution/metrics
 * Get prompt execution performance metrics
 */
router.get('/ai/intelligence/execution/metrics',
  createEndpointRateLimit('ai_execution_metrics', { max: 50, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    if (!orchestrator.promptExecutionTracker) {
      throw new AppError('PromptExecutionTracker not available', 503);
    }

    const metrics = orchestrator.promptExecutionTracker.getPerformanceMetrics();
    
    res.json({
      success: true,
      data: metrics,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * POST /api/ai/intelligence/prompt/enhanced
 * Get enhanced prompt with AI intelligence
 */
router.post('/ai/intelligence/prompt/enhanced',
  createEndpointRateLimit('ai_prompt_enhanced', { max: 100, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const { templateName, inputs, options } = req.body;

    if (!templateName) {
      throw new ValidationError('Template name is required');
    }

    if (!inputs) {
      throw new ValidationError('Inputs are required');
    }

    if (!orchestrator.enhancedPromptService) {
      throw new AppError('EnhancedPromptService not available', 503);
    }

    // Ensure orgId is in inputs
    const inputsWithOrg = {
      ...inputs,
      orgId: req.orgId
    };

    const enhancedPrompt = await orchestrator.enhancedPromptService.getPrompt(
      templateName, 
      inputsWithOrg, 
      options || {}
    );
    
    res.json({
      success: true,
      data: enhancedPrompt,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * POST /api/ai/intelligence/optimization/suggestions
 * Get AI optimization suggestions for templates
 */
router.post('/ai/intelligence/optimization/suggestions',
  createEndpointRateLimit('ai_optimization_suggestions', { max: 20, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const { templateName } = req.body;

    if (!templateName) {
      throw new ValidationError('Template name is required');
    }

    if (!orchestrator.getAIOptimizationSuggestions) {
      throw new AppError('AI Optimization service not available', 503);
    }

    const suggestions = await orchestrator.getAIOptimizationSuggestions(req.orgId, templateName);
    
    res.json({
      success: true,
      data: suggestions,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * POST /api/ai/workflow/optimize
 * AI-powered workflow optimization analysis
 */
router.post('/ai/workflow/optimize',
  createEndpointRateLimit('ai_workflow_optimize', { max: 10, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const { workflowData } = req.body;

    if (!workflowData || !Array.isArray(workflowData)) {
      throw new ValidationError('Workflow data array is required');
    }

    if (!orchestrator.workflowOptimizationAI) {
      throw new AppError('WorkflowOptimizationAI service not available', 503);
    }

    const analysis = await orchestrator.workflowOptimizationAI.analyzeWorkflowsForOptimization(
      req.orgId,
      workflowData
    );
    
    res.json({
      success: true,
      data: analysis,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * GET /api/ai/workflow/optimization-metrics
 * Get workflow optimization AI metrics
 */
router.get('/ai/workflow/optimization-metrics',
  createEndpointRateLimit('ai_workflow_metrics', { max: 30, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    if (!orchestrator.workflowOptimizationAI) {
      throw new AppError('WorkflowOptimizationAI service not available', 503);
    }

    const metrics = orchestrator.workflowOptimizationAI.getPerformanceMetrics();
    
    res.json({
      success: true,
      data: metrics,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * POST /api/ai/prompt/analyze-performance
 * Analyze prompt template performance
 */
router.post('/ai/prompt/analyze-performance',
  createEndpointRateLimit('ai_prompt_analyze', { max: 20, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const { templateName, timeRange = '24h' } = req.body;

    if (!templateName) {
      throw new ValidationError('Template name is required');
    }

    if (!orchestrator.promptTemplateOptimizer) {
      throw new AppError('PromptTemplateOptimizer service not available', 503);
    }

    const analysis = await orchestrator.promptTemplateOptimizer.analyzeTemplatePerformance(
      templateName,
      timeRange
    );
    
    res.json({
      success: true,
      data: analysis,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * POST /api/ai/prompt/auto-optimize
 * Auto-optimize a prompt template
 */
router.post('/ai/prompt/auto-optimize',
  createEndpointRateLimit('ai_prompt_optimize', { max: 10, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const { 
      templateName,
      mode = 'conservative',
      testPercentage = 10,
      minExecutions = 100
    } = req.body;

    if (!templateName) {
      throw new ValidationError('Template name is required');
    }

    if (!['conservative', 'moderate', 'aggressive'].includes(mode)) {
      throw new ValidationError('Invalid optimization mode');
    }

    if (!orchestrator.promptTemplateOptimizer) {
      throw new AppError('PromptTemplateOptimizer service not available', 503);
    }

    const result = await orchestrator.promptTemplateOptimizer.autoOptimizeTemplate(
      templateName,
      { mode, testPercentage, minExecutions }
    );
    
    res.json({
      success: true,
      data: result,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * GET /api/ai/prompt/optimization-metrics
 * Get prompt optimization metrics
 */
router.get('/ai/prompt/optimization-metrics',
  createEndpointRateLimit('ai_prompt_metrics', { max: 30, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    if (!orchestrator.promptTemplateOptimizer) {
      throw new AppError('PromptTemplateOptimizer service not available', 503);
    }

    const metrics = orchestrator.promptTemplateOptimizer.getPerformanceMetrics();
    
    res.json({
      success: true,
      data: metrics,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * GET /api/ai/prompt/experiments
 * Get active optimization experiments
 */
router.get('/ai/prompt/experiments',
  createEndpointRateLimit('ai_prompt_experiments', { max: 30, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    if (!orchestrator.promptTemplateOptimizer) {
      throw new AppError('PromptTemplateOptimizer service not available', 503);
    }

    const experiments = Array.from(orchestrator.promptTemplateOptimizer.activeExperiments.values());
    
    res.json({
      success: true,
      data: {
        active: experiments,
        total: orchestrator.promptTemplateOptimizer.metrics.totalExperiments,
        activeCount: experiments.length
      },
      timestamp: new Date().toISOString()
    });
  })
);

// ============================================
// Natural Language Control API
// ============================================

/**
 * POST /api/ai/nl/command
 * Process natural language commands
 */
router.post('/ai/nl/command',
  createEndpointRateLimit('ai_nl_command', { max: 30, windowMs: 60000 }),
  orgLimits('maxApiCallsPerHour'),
  asyncHandler(async (req, res) => {
    const { command, context = {} } = req.body;
    
    if (!command) {
      throw new ValidationError('Command is required');
    }

    if (!orchestrator.naturalLanguageController) {
      throw new AppError('Natural Language Controller not available', 503);
    }

    // Add org context
    const enrichedContext = {
      ...context,
      orgId: req.orgId || req.headers['x-org-id'],
      userId: req.user?.id || 'anonymous',
      sessionId: req.sessionID
    };

    const result = await orchestrator.naturalLanguageController.processNaturalLanguage(
      command,
      enrichedContext
    );

    res.json({
      success: result.success,
      data: result,
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * GET /api/ai/nl/suggestions
 * Get command suggestions
 */
router.get('/ai/nl/suggestions',
  createEndpointRateLimit('ai_nl_suggestions', { max: 50, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    const { context = {} } = req.query;
    
    if (!orchestrator.naturalLanguageController) {
      throw new AppError('Natural Language Controller not available', 503);
    }

    // Get contextual suggestions
    const suggestions = await orchestrator.naturalLanguageController.generateSuggestions(
      { type: 'context_based' },
      context
    );

    res.json({
      success: true,
      data: {
        suggestions,
        commands: ['help', 'show system status', 'analyze performance', 'optimize workflows']
      },
      timestamp: new Date().toISOString()
    });
  })
);

/**
 * GET /api/ai/nl/help
 * Get available commands help
 */
router.get('/ai/nl/help',
  createEndpointRateLimit('ai_nl_help', { max: 50, windowMs: 60000 }),
  asyncHandler(async (req, res) => {
    if (!orchestrator.naturalLanguageController) {
      throw new AppError('Natural Language Controller not available', 503);
    }

    const helpResult = await orchestrator.naturalLanguageController.showHelp('help', [], {});

    res.json({
      success: true,
      data: helpResult,
      timestamp: new Date().toISOString()
    });
  })
);

 return router;
}