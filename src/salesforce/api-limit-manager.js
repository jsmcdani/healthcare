// src/salesforce/api-limit-manager.js
import { Logger } from '../utils/logger.js';

export class SalesforceAPILimitManager {
  constructor(config = {}) {
    this.logger = new Logger('SalesforceAPILimitManager');
    this.limits = {
      dailyLimit: config.dailyLimit || 100000,
      dailyUsed: 0,
      perOrgLimits: new Map(),
      lastReset: new Date().toDateString()
    };
    
    this.rateLimits = {
      requestsPerSecond: config.requestsPerSecond || 25,
      requestsPerMinute: config.requestsPerMinute || 1000,
      requestQueue: [],
      processing: false
    };
  }

  /**
   * Check if API request is allowed for organization
   */
  async checkLimit(orgId, requestType = 'default') {
    const now = new Date();
    
    // Reset daily counters if new day
    if (now.toDateString() !== this.limits.lastReset) {
      this.resetDailyLimits();
    }
    
    // Check global daily limit
    if (this.limits.dailyUsed >= this.limits.dailyLimit) {
      throw new Error('Daily Salesforce API limit exceeded');
    }
    
    // Check org-specific limits
    const orgLimits = this.limits.perOrgLimits.get(orgId) || {
      dailyUsed: 0,
      dailyLimit: Math.floor(this.limits.dailyLimit / 10) // 10% of global limit per org
    };
    
    if (orgLimits.dailyUsed >= orgLimits.dailyLimit) {
      throw new Error(`Daily Salesforce API limit exceeded for org: ${orgId}`);
    }
    
    return true;
  }

  /**
   * Record API usage
   */
  async recordUsage(orgId, requestType = 'default', cost = 1) {
    this.limits.dailyUsed += cost;
    
    const orgLimits = this.limits.perOrgLimits.get(orgId) || {
      dailyUsed: 0,
      dailyLimit: Math.floor(this.limits.dailyLimit / 10)
    };
    
    orgLimits.dailyUsed += cost;
    this.limits.perOrgLimits.set(orgId, orgLimits);
    
    this.logger.info(`API usage recorded for org ${orgId}: ${cost} units`);
  }

  /**
   * Get current usage statistics
   */
  getUsageStats(orgId = null) {
    if (orgId) {
      const orgLimits = this.limits.perOrgLimits.get(orgId) || { dailyUsed: 0, dailyLimit: 0 };
      return {
        orgId,
        dailyUsed: orgLimits.dailyUsed,
        dailyLimit: orgLimits.dailyLimit,
        remainingRequests: Math.max(0, orgLimits.dailyLimit - orgLimits.dailyUsed),
        percentageUsed: (orgLimits.dailyUsed / orgLimits.dailyLimit) * 100
      };
    }
    
    return {
      global: {
        dailyUsed: this.limits.dailyUsed,
        dailyLimit: this.limits.dailyLimit,
        remainingRequests: Math.max(0, this.limits.dailyLimit - this.limits.dailyUsed),
        percentageUsed: (this.limits.dailyUsed / this.limits.dailyLimit) * 100
      },
      organizations: Array.from(this.limits.perOrgLimits.entries()).map(([orgId, limits]) => ({
        orgId,
        dailyUsed: limits.dailyUsed,
        dailyLimit: limits.dailyLimit,
        remainingRequests: Math.max(0, limits.dailyLimit - limits.dailyUsed)
      }))
    };
  }

  /**
   * Reset daily limits (called automatically at midnight)
   */
  resetDailyLimits() {
    this.limits.dailyUsed = 0;
    this.limits.lastReset = new Date().toDateString();
    this.limits.perOrgLimits.clear();
    this.logger.info('Daily Salesforce API limits reset');
  }

  /**
   * Rate limiting with queue
   */
  async throttleRequest(fn, priority = 'normal') {
    return new Promise((resolve, reject) => {
      const request = {
        fn,
        priority,
        resolve,
        reject,
        timestamp: Date.now()
      };
      
      this.rateLimits.requestQueue.push(request);
      this.processQueue();
    });
  }

  /**
   * Process queued requests with rate limiting
   */
  async processQueue() {
    if (this.rateLimits.processing || this.rateLimits.requestQueue.length === 0) {
      return;
    }
    
    this.rateLimits.processing = true;
    
    while (this.rateLimits.requestQueue.length > 0) {
      const request = this.rateLimits.requestQueue.shift();
      
      try {
        const result = await request.fn();
        request.resolve(result);
      } catch (error) {
        request.reject(error);
      }
      
      // Rate limiting delay
      await new Promise(resolve => setTimeout(resolve, 1000 / this.rateLimits.requestsPerSecond));
    }
    
    this.rateLimits.processing = false;
  }

  /**
   * Set organization-specific limits
   */
  setOrgLimits(orgId, dailyLimit) {
    const existing = this.limits.perOrgLimits.get(orgId) || { dailyUsed: 0 };
    this.limits.perOrgLimits.set(orgId, {
      ...existing,
      dailyLimit
    });
    
    this.logger.info(`Set daily limit for org ${orgId}: ${dailyLimit}`);
  }

  /**
   * Check if approaching limits (for warnings)
   */
  isApproachingLimit(orgId = null, threshold = 0.8) {
    const stats = this.getUsageStats(orgId);
    
    if (orgId) {
      return stats.percentageUsed > (threshold * 100);
    }
    
    return stats.global.percentageUsed > (threshold * 100);
  }
}
