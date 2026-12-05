// src/mcp/orchestrator-cached.js
import { MCPOrchestrator } from './orchestrator.js';
import { UserCacheManager } from '../cache/user-cache.js';
import { Logger } from '../utils/logger.js';

export class CachedMCPOrchestrator extends MCPOrchestrator {
  constructor(config = {}) {
    super(config);
    this.logger = new Logger('CachedMCPOrchestrator');
    this.userCache = null;
    this.cacheManager = config.cacheManager;
  }
  
  async initialize() {
    this.logger.info('Initializing Cached MCP Orchestrator...');
    
    try {
      // Initialize base orchestrator
      await super.initialize();
      
      // Initialize cache managers
      this.userCache = new UserCacheManager(this.cache, this.config.redis);
      
      this.logger.info('Cached MCP Orchestrator initialized');
      
    } catch (error) {
      this.logger.error('Failed to initialize cached orchestrator:', error);
      throw error;
    }
  }
  
  async processRequest(expressReq) {
    const startTime = Date.now();
    const requestId = this.generateRequestId();
    
    this.logger.info(`Processing cached request ${requestId}`, {
      method: expressReq.method,
      path: expressReq.path,
      orgId: expressReq.orgId
    });
    
    try {
      // Create request context
      const context = this.createRequestContext(expressReq, requestId);
      
      // Check cache first
      const cached = await this.checkCache(expressReq, context);
      if (cached) {
        this.logger.info(`Cache hit for request ${requestId}`);
        return cached;
      }
      
      // Process normally if not cached
      const response = await super.processRequest(expressReq);
      
      // Cache the response
      await this.cacheResponse(expressReq, context, response);
      
      // Log success
      const duration = Date.now() - startTime;
      this.logger.info(`Cached request ${requestId} completed`, { duration });
      
      return response;
      
    } catch (error) {
      this.logger.error(`Cached request ${requestId} failed:`, error);
      throw error;
    }
  }
  
  async checkCache(req, context) {
    const { orgId, userId } = context;
    const requestType = this.getRequestType(req.path);
    
    // Skip cache for certain operations
    if (this.shouldSkipCache(req)) {
      return null;
    }
    
    // Check user-specific cache
    const cached = await this.userCache.getCachedResponse(
      userId,
      orgId,
      requestType,
      req.body,
      context
    );
    
    if (cached) {
      // Add cache headers to response
      if (req.res) {
        req.res.set({
          'X-Cache': 'HIT',
          'X-Cache-Key': cached.cacheKey
        });
      }
      
      return cached.response;
    }
    
    return null;
  }
  
  async cacheResponse(req, context, response) {
    const { orgId, userId } = context;
    const requestType = this.getRequestType(req.path);
    
    // Skip caching for certain operations
    if (this.shouldSkipCache(req) || response.error) {
      return;
    }
    
    // Cache the response
    await this.userCache.setCachedResponse(
      userId,
      orgId,
      requestType,
      req.body,
      context,
      response
    );
    
    // Add cache headers
    if (req.res) {
      req.res.set({
        'X-Cache': 'MISS'
      });
    }
  }
  
  shouldSkipCache(req) {
    // Don't cache mutations or real-time data
    return req.method !== 'GET' && 
           (req.path.includes('/create') ||
            req.path.includes('/update') ||
            req.path.includes('/delete') ||
            req.query.noCache === 'true');
  }
  
  getRequestType(path) {
    if (path.includes('/generate')) return 'generated';
    if (path.includes('/query')) return 'query';
    if (path.includes('/analyze')) return 'analysis';
    if (path.includes('/chat')) return 'chat';
    return 'general';
  }
}