// api/middleware/rate-limit.js
import rateLimit from 'express-rate-limit';
import RedisStore from 'rate-limit-redis';
import { Logger } from '../../utils/logger.js';
import { AppError } from '../../utils/errors.js';
import config from '../../../config/index.js';

const logger = new Logger('RateLimit');

// Create Redis store for rate limiting if available
let redisStore = null;

export const createRateLimitStore = (redisClient) => {
  if (redisClient) {
    redisStore = new RedisStore({
      storeClient: redisClient,
      prefix: 'rl:',
      resetExpiryOnChange: true
    });
    logger.info('Rate limiting using Redis store');
  } else {
    logger.warn('Rate limiting using memory store (not recommended for production)');
  }
  return redisStore;
};

// Default rate limiter
export const defaultRateLimit = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.maxRequests,
  message: {
    error: 'Too Many Requests',
    message: 'Rate limit exceeded. Please try again later.',
    code: 'RATE_LIMIT_EXCEEDED'
  },
  standardHeaders: true,
  legacyHeaders: false,
  store: redisStore,
  keyGenerator: (req) => {
    // Use org + user for key to provide per-org rate limiting
    const orgId = req.orgId || 'system';
    const userId = req.user?.userId || req.ip;
    return `${orgId}:${userId}`;
  },
  handler: (req, res, options) => {
    logger.warn('Rate limit exceeded', {
      orgId: req.orgId,
      userId: req.user?.userId,
      ip: req.ip,
      path: req.path,
      limit: options.max,
      windowMs: options.windowMs
    });
    
    // Record rate limit event
    recordRateLimitEvent(req, 'limit_exceeded');
  },
  skip: (req) => {
    // Skip rate limiting for health checks
    return req.path === '/health' || req.path === '/ping';
  }
});

// Strict rate limiter for sensitive endpoints
export const strictRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 requests per window
  message: {
    error: 'Too Many Requests',
    message: 'Too many requests to this endpoint. Please try again later.',
    code: 'STRICT_RATE_LIMIT_EXCEEDED'
  },
  standardHeaders: true,
  legacyHeaders: false,
  store: redisStore,
  keyGenerator: (req) => {
    const orgId = req.orgId || 'system';
    const userId = req.user?.userId || req.ip;
    return `strict:${orgId}:${userId}:${req.path}`;
  },
  handler: (req, res, options) => {
    logger.warn('Strict rate limit exceeded', {
      orgId: req.orgId,
      userId: req.user?.userId,
      ip: req.ip,
      path: req.path,
      limit: options.max
    });
    
    recordRateLimitEvent(req, 'strict_limit_exceeded');
  }
});

// Authentication rate limiter
export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 login attempts per window
  message: {
    error: 'Too Many Login Attempts',
    message: 'Too many login attempts. Please try again later.',
    code: 'AUTH_RATE_LIMIT_EXCEEDED'
  },
  standardHeaders: true,
  legacyHeaders: false,
  store: redisStore,
  keyGenerator: (req) => {
    return `auth:${req.ip}`;
  },
  skipSuccessfulRequests: true, // Don't count successful logins
  handler: (req, res, options) => {
    logger.warn('Auth rate limit exceeded', {
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      path: req.path
    });
    
    recordRateLimitEvent(req, 'auth_limit_exceeded');
  }
});

// Org-specific rate limiter
export const orgRateLimit = (options = {}) => {
  const {
    windowMs = 60 * 1000, // 1 minute
    maxPerOrg = 100,
    maxPerUser = 20,
    message = 'Organization rate limit exceeded'
  } = options;
  
  return rateLimit({
    windowMs,
    max: (req) => {
      // Use org-specific limits if available
      const orgLimits = req.orgContext?.limits || {};
      const orgMax = orgLimits.maxApiCallsPerMinute || maxPerOrg;
      const userMax = maxPerUser;
      
      // Return the more restrictive limit
      return Math.min(orgMax, userMax);
    },
    message: {
      error: 'Organization Rate Limit Exceeded',
      message,
      code: 'ORG_RATE_LIMIT_EXCEEDED'
    },
    standardHeaders: true,
    legacyHeaders: false,
    store: redisStore,
    keyGenerator: (req) => {
      const orgId = req.orgId || 'system';
      const userId = req.user?.userId || req.ip;
      return `org:${orgId}:${userId}`;
    },
    handler: (req, res, options) => {
      logger.warn('Org rate limit exceeded', {
        orgId: req.orgId,
        userId: req.user?.userId,
        limit: options.max,
        windowMs: options.windowMs
      });
      
      recordRateLimitEvent(req, 'org_limit_exceeded');
    }
  });
};

// API endpoint specific rate limiters
export const createEndpointRateLimit = (endpoint, options = {}) => {
  const {
    windowMs = 60 * 1000, // 1 minute
    max = 30,
    message = `Rate limit exceeded for ${endpoint}`
  } = options;
  
  return rateLimit({
    windowMs,
    max,
    message: {
      error: 'Endpoint Rate Limit Exceeded',
      message,
      code: 'ENDPOINT_RATE_LIMIT_EXCEEDED',
      endpoint
    },
    standardHeaders: true,
    legacyHeaders: false,
    store: redisStore,
    keyGenerator: (req) => {
      const orgId = req.orgId || 'system';
      const userId = req.user?.userId || req.ip;
      return `endpoint:${endpoint}:${orgId}:${userId}`;
    },
    handler: (req, res, options) => {
      logger.warn('Endpoint rate limit exceeded', {
        endpoint,
        orgId: req.orgId,
        userId: req.user?.userId,
        limit: options.max
      });
      
      recordRateLimitEvent(req, 'endpoint_limit_exceeded', { endpoint });
    }
  });
};

// Progressive rate limiter that increases restrictions on repeated violations
export const progressiveRateLimit = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: (req) => {
    // Get violation history
    const violations = getViolationHistory(req);
    
    // Base limit
    let baseLimit = 60;
    
    // Reduce limit based on violations
    if (violations >= 5) {
      baseLimit = 10; // Severe restriction
    } else if (violations >= 3) {
      baseLimit = 20; // Moderate restriction
    } else if (violations >= 1) {
      baseLimit = 40; // Light restriction
    }
    
    return baseLimit;
  },
  message: {
    error: 'Progressive Rate Limit Exceeded',
    message: 'Rate limit exceeded. Repeated violations result in stricter limits.',
    code: 'PROGRESSIVE_RATE_LIMIT_EXCEEDED'
  },
  standardHeaders: true,
  legacyHeaders: false,
  store: redisStore,
  keyGenerator: (req) => {
    const orgId = req.orgId || 'system';
    const userId = req.user?.userId || req.ip;
    return `progressive:${orgId}:${userId}`;
  },
  handler: (req, res, options) => {
    // Record violation
    recordViolation(req);
    
    logger.warn('Progressive rate limit exceeded', {
      orgId: req.orgId,
      userId: req.user?.userId,
      currentLimit: options.max,
      violations: getViolationHistory(req)
    });
    
    recordRateLimitEvent(req, 'progressive_limit_exceeded');
  }
});

// Burst rate limiter for handling traffic spikes
export const burstRateLimit = rateLimit({
  windowMs: 1000, // 1 second
  max: 10, // 10 requests per second
  message: {
    error: 'Burst Rate Limit Exceeded',
    message: 'Too many requests in a short time. Please slow down.',
    code: 'BURST_RATE_LIMIT_EXCEEDED'
  },
  standardHeaders: true,
  legacyHeaders: false,
  store: redisStore,
  keyGenerator: (req) => {
    const orgId = req.orgId || 'system';
    const userId = req.user?.userId || req.ip;
    return `burst:${orgId}:${userId}`;
  },
  handler: (req, res, options) => {
    logger.warn('Burst rate limit exceeded', {
      orgId: req.orgId,
      userId: req.user?.userId,
      ip: req.ip
    });
    
    recordRateLimitEvent(req, 'burst_limit_exceeded');
  }
});

// Sliding window rate limiter for more accurate limiting
export const slidingWindowRateLimit = (options = {}) => {
  const {
    windowMs = 60 * 1000,
    max = 100,
    message = 'Sliding window rate limit exceeded'
  } = options;
  
  return async (req, res, next) => {
    try {
      const key = generateSlidingWindowKey(req);
      const now = Date.now();
      const windowStart = now - windowMs;
      
      // Get Redis client
      const redis = req.app.locals.cache?.client;
      if (!redis) {
        return next(); // Skip if no Redis
      }
      
      // Use Redis sorted set for sliding window
      const pipeline = redis.pipeline();
      
      // Remove old entries
      pipeline.zremrangebyscore(key, 0, windowStart);
      
      // Count current requests
      pipeline.zcard(key);
      
      // Add current request
      pipeline.zadd(key, now, `${now}-${Math.random()}`);
      
      // Set expiry
      pipeline.expire(key, Math.ceil(windowMs / 1000));
      
      const results = await pipeline.exec();
      const currentCount = results[1][1];
      
      if (currentCount >= max) {
        logger.warn('Sliding window rate limit exceeded', {
          orgId: req.orgId,
          userId: req.user?.userId,
          currentCount,
          max
        });
        
        recordRateLimitEvent(req, 'sliding_window_limit_exceeded');
        
        return res.status(429).json({
          error: 'Rate Limit Exceeded',
          message,
          code: 'SLIDING_WINDOW_RATE_LIMIT_EXCEEDED',
          retryAfter: Math.ceil(windowMs / 1000)
        });
      }
      
      // Set rate limit headers
      res.set({
        'X-RateLimit-Limit': max,
        'X-RateLimit-Remaining': Math.max(0, max - currentCount - 1),
        'X-RateLimit-Reset': new Date(now + windowMs).toISOString()
      });
      
      next();
      
    } catch (error) {
      logger.error('Sliding window rate limit error:', error);
      next(); // Continue on error
    }
  };
};

function generateSlidingWindowKey(req) {
  const orgId = req.orgId || 'system';
  const userId = req.user?.userId || req.ip;
  return `sliding:${orgId}:${userId}`;
}

// IP-based rate limiter for unauthenticated requests
export const ipRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200, // 200 requests per IP
  message: {
    error: 'IP Rate Limit Exceeded',
    message: 'Too many requests from this IP address.',
    code: 'IP_RATE_LIMIT_EXCEEDED'
  },
  standardHeaders: true,
  legacyHeaders: false,
  store: redisStore,
  keyGenerator: (req) => req.ip,
  handler: (req, res, options) => {
    logger.warn('IP rate limit exceeded', {
      ip: req.ip,
      userAgent: req.get('User-Agent')
    });
    
    recordRateLimitEvent(req, 'ip_limit_exceeded');
  }
});

// Rate limiter that considers user tier/subscription
export const tieredRateLimit = (req, res, next) => {
  const userTier = req.user?.tier || req.orgContext?.tier || 'basic';
  
  const tierLimits = {
    basic: { windowMs: 60 * 1000, max: 30 },
    premium: { windowMs: 60 * 1000, max: 100 },
    enterprise: { windowMs: 60 * 1000, max: 500 }
  };
  
  const limits = tierLimits[userTier] || tierLimits.basic;
  
  const limiter = rateLimit({
    windowMs: limits.windowMs,
    max: limits.max,
    message: {
      error: 'Tier Rate Limit Exceeded',
      message: `Rate limit for ${userTier} tier exceeded. Upgrade for higher limits.`,
      code: 'TIER_RATE_LIMIT_EXCEEDED',
      tier: userTier
    },
    standardHeaders: true,
    legacyHeaders: false,
    store: redisStore,
    keyGenerator: (req) => {
      const orgId = req.orgId || 'system';
      const userId = req.user?.userId || req.ip;
      return `tier:${userTier}:${orgId}:${userId}`;
    },
    handler: (req, res, options) => {
      logger.warn('Tier rate limit exceeded', {
        tier: userTier,
        orgId: req.orgId,
        userId: req.user?.userId,
        limit: limits.max
      });
      
      recordRateLimitEvent(req, 'tier_limit_exceeded', { tier: userTier });
    }
  });
  
  return limiter(req, res, next);
};

// Helper functions for violation tracking
function getViolationHistory(req) {
  const key = generateViolationKey(req);
  // This would query Redis/cache for violation history
  // For now, return simulated value
  return Math.floor(Math.random() * 6); // 0-5 violations
}

function recordViolation(req) {
  const key = generateViolationKey(req);
  // This would record violation in Redis with expiry
  logger.debug('Rate limit violation recorded', {
    key,
    orgId: req.orgId,
    userId: req.user?.userId
  });
}

function generateViolationKey(req) {
  const orgId = req.orgId || 'system';
  const userId = req.user?.userId || req.ip;
  return `violations:${orgId}:${userId}`;
}

function recordRateLimitEvent(req, eventType, additionalData = {}) {
  try {
    if (req.app.locals.batchAnalytics) {
      req.app.locals.batchAnalytics.recordEvent(
        req.orgId || 'system',
        `rate_limit.${eventType}`,
        {
          path: req.path,
          method: req.method,
          userAgent: req.get('User-Agent'),
          ...additionalData
        },
        {
          userId: req.user?.userId,
          ip: req.ip,
          requestId: req.requestId
        }
      );
    }
  } catch (error) {
    logger.warn('Failed to record rate limit event:', error);
  }
}

// Middleware to add rate limit info to responses
export const rateLimitHeaders = (req, res, next) => {
  const originalJson = res.json;
  
  res.json = function(body) {
    // Add rate limit info to response if available
    const rateLimitInfo = {
      limit: res.get('X-RateLimit-Limit'),
      remaining: res.get('X-RateLimit-Remaining'),
      reset: res.get('X-RateLimit-Reset')
    };
    
    if (rateLimitInfo.limit) {
      body.rateLimit = rateLimitInfo;
    }
    
    return originalJson.call(this, body);
  };
  
  next();
};

// Rate limit bypass for admin users
export const adminBypass = (req, res, next) => {
  if (req.user?.permissions?.includes('admin')) {
    req.skipRateLimit = true;
  }
  next();
};

// Dynamic rate limiter based on system load
export const adaptiveRateLimit = (req, res, next) => {
  // This would check system metrics and adjust limits accordingly
  const systemLoad = getSystemLoad(); // 0-1
  
  let maxRequests = 100;
  
  if (systemLoad > 0.8) {
    maxRequests = 20; // Severe throttling
  } else if (systemLoad > 0.6) {
    maxRequests = 50; // Moderate throttling
  } else if (systemLoad > 0.4) {
    maxRequests = 75; // Light throttling
  }
  
  const limiter = rateLimit({
    windowMs: 60 * 1000,
    max: maxRequests,
    message: {
      error: 'Adaptive Rate Limit Exceeded',
      message: `System under load. Current limit: ${maxRequests} requests/minute`,
      code: 'ADAPTIVE_RATE_LIMIT_EXCEEDED',
      systemLoad
    },
    store: redisStore,
    keyGenerator: (req) => {
      const orgId = req.orgId || 'system';
      const userId = req.user?.userId || req.ip;
      return `adaptive:${orgId}:${userId}`;
    }
  });
  
  return limiter(req, res, next);
};

function getSystemLoad() {
  // This would check actual system metrics
  // For now, return simulated value
  return Math.random();
}
