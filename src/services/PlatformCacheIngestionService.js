// src/services/PlatformCacheIngestionService.js
// Main service coordinating cache management, sync, warming, and pattern analysis

import { Logger } from '../utils/logger.js';
import { EventEmitter } from 'events';
import { CacheSyncManager } from './platformCache/CacheSyncManager.js';
import { CacheWarmer } from './platformCache/CacheWarmer.js';
import { PatternExtractor } from './platformCache/PatternExtractor.js';

export class PlatformCacheIngestionService extends EventEmitter {
  constructor(config = {}) {
    super();
    this.logger = new Logger('PlatformCacheIngestionService');
    this.config = config;
    
    // Initialize cache components
    this.syncManager = new CacheSyncManager(config.sync);
    this.warmer = new CacheWarmer(config.warming);
    this.patternExtractor = new PatternExtractor(config.patterns);
    
    // Cache performance metrics
    this.metrics = {
      hitRate: 0,
      missRate: 0,
      totalRequests: 0,
      totalHits: 0,
      totalMisses: 0,
      avgResponseTime: 0,
      lastReset: new Date().toISOString()
    };
    
    // Cache storage (simple in-memory for this implementation)
    this.cache = new Map();
    this.cacheMetadata = new Map(); // TTL, creation time, access count, etc.
    
    // Configuration
    this.defaultTTL = config.defaultTTL || 3600000; // 1 hour
    this.maxCacheSize = config.maxCacheSize || 10000;
    this.compressionEnabled = config.compressionEnabled || false;
    
    this.setupEventListeners();
  }

  /**
   * Initialize the cache ingestion service
   */
  async initialize() {
    this.logger.info('Initializing Platform Cache Ingestion Service');
    
    try {
      // Initialize cache warmer
      await this.warmer.initialize();
      
      this.logger.info('Platform Cache Ingestion Service initialized successfully', {
        maxCacheSize: this.maxCacheSize,
        defaultTTL: this.defaultTTL,
        compressionEnabled: this.compressionEnabled
      });
      
      // Start metrics collection
      this.startMetricsCollection();
      
      this.emit('initialized');
      
    } catch (error) {
      this.logger.error('Failed to initialize Platform Cache Ingestion Service:', error);
      throw error;
    }
  }

  /**
   * Setup event listeners between components
   */
  setupEventListeners() {
    // Listen to pattern analysis results
    this.patternExtractor.on('patternAnalysisComplete', (results) => {
      this.handlePatternAnalysisResults(results);
    });
    
    // Listen to cache warming events
    this.warmer.on('cacheWarmed', (event) => {
      this.logger.debug('Cache warming completed', event);
    });
    
    // Listen to sync events
    this.syncManager.on('orgSyncComplete', (event) => {
      this.logger.debug('Org sync completed', event);
    });
  }

  /**
   * Get cached data
   */
  async get(orgId, key) {
    const fullKey = this.buildCacheKey(orgId, key);
    const startTime = Date.now();
    
    try {
      // Record access for pattern analysis
      this.patternExtractor.recordAccess(orgId, key, {
        operation: 'get',
        timestamp: new Date().toISOString()
      });
      
      // Check if key exists and is not expired
      if (this.cache.has(fullKey)) {
        const metadata = this.cacheMetadata.get(fullKey);
        
        if (metadata && !this.isExpired(metadata)) {
          // Update access metadata
          metadata.accessCount++;
          metadata.lastAccess = new Date().toISOString();
          
          // Record hit metrics
          this.recordHit(Date.now() - startTime);
          
          const value = this.cache.get(fullKey);
          
          this.logger.debug('Cache hit', { orgId, key, accessCount: metadata.accessCount });
          
          return {
            value,
            cached: true,
            metadata: {
              createdAt: metadata.createdAt,
              accessCount: metadata.accessCount,
              ttl: metadata.ttl
            }
          };
        } else {
          // Expired, remove from cache
          this.cache.delete(fullKey);
          this.cacheMetadata.delete(fullKey);
        }
      }
      
      // Record miss metrics
      this.recordMiss(Date.now() - startTime);
      
      this.logger.debug('Cache miss', { orgId, key });
      
      return {
        value: null,
        cached: false,
        metadata: null
      };
      
    } catch (error) {
      this.logger.error('Cache get operation failed:', error);
      this.recordMiss(Date.now() - startTime);
      throw error;
    }
  }

  /**
   * Set cached data
   */
  async set(orgId, key, value, options = {}) {
    const fullKey = this.buildCacheKey(orgId, key);
    
    try {
      // Check cache size limits
      if (this.cache.size >= this.maxCacheSize && !this.cache.has(fullKey)) {
        await this.evictLeastRecentlyUsed();
      }
      
      const ttl = options.ttl || this.defaultTTL;
      const metadata = {
        createdAt: new Date().toISOString(),
        lastAccess: new Date().toISOString(),
        ttl: ttl,
        accessCount: 0,
        size: this.calculateSize(value),
        orgId,
        key
      };
      
      // Store in cache
      this.cache.set(fullKey, value);
      this.cacheMetadata.set(fullKey, metadata);
      
      // Record access for pattern analysis
      this.patternExtractor.recordAccess(orgId, key, {
        operation: 'set',
        timestamp: new Date().toISOString(),
        size: metadata.size
      });
      
      // Queue sync operation if needed
      if (options.sync !== false) {
        this.syncManager.queueSyncOperation(orgId, {
          type: 'update',
          key,
          data: value,
          timestamp: new Date().toISOString()
        });
      }
      
      this.logger.debug('Cache set', { orgId, key, size: metadata.size, ttl });
      
      this.emit('cacheSet', { orgId, key, size: metadata.size });
      
      return true;
      
    } catch (error) {
      this.logger.error('Cache set operation failed:', error);
      throw error;
    }
  }

  /**
   * Delete cached data
   */
  async delete(orgId, key) {
    const fullKey = this.buildCacheKey(orgId, key);
    
    try {
      const existed = this.cache.has(fullKey);
      
      this.cache.delete(fullKey);
      this.cacheMetadata.delete(fullKey);
      
      if (existed) {
        // Queue sync operation
        this.syncManager.queueSyncOperation(orgId, {
          type: 'delete',
          key,
          timestamp: new Date().toISOString()
        });
        
        this.logger.debug('Cache delete', { orgId, key });
        this.emit('cacheDelete', { orgId, key });
      }
      
      return existed;
      
    } catch (error) {
      this.logger.error('Cache delete operation failed:', error);
      throw error;
    }
  }

  /**
   * Invalidate cache entries matching pattern
   */
  async invalidate(orgId, pattern) {
    try {
      const invalidatedKeys = [];
      const prefix = this.buildCacheKey(orgId, '');
      
      for (const [fullKey, metadata] of this.cacheMetadata) {
        if (fullKey.startsWith(prefix)) {
          const key = fullKey.substring(prefix.length);
          
          if (this.matchesPattern(key, pattern)) {
            this.cache.delete(fullKey);
            this.cacheMetadata.delete(fullKey);
            invalidatedKeys.push(key);
            
            // Queue sync operation
            this.syncManager.queueSyncOperation(orgId, {
              type: 'invalidate',
              key,
              timestamp: new Date().toISOString()
            });
          }
        }
      }
      
      this.logger.info('Cache invalidation completed', {
        orgId,
        pattern,
        invalidatedCount: invalidatedKeys.length
      });
      
      this.emit('cacheInvalidated', { orgId, pattern, invalidatedKeys });
      
      return invalidatedKeys;
      
    } catch (error) {
      this.logger.error('Cache invalidation failed:', error);
      throw error;
    }
  }

  /**
   * Get cache statistics
   */
  getCacheStatistics(orgId = null) {
    const stats = {
      ...this.metrics,
      cacheSize: this.cache.size,
      maxCacheSize: this.maxCacheSize,
      memoryUsage: this.calculateMemoryUsage()
    };
    
    if (orgId) {
      // Filter stats for specific org
      let orgEntries = 0;
      let orgSize = 0;
      const prefix = this.buildCacheKey(orgId, '');
      
      for (const [fullKey, metadata] of this.cacheMetadata) {
        if (fullKey.startsWith(prefix)) {
          orgEntries++;
          orgSize += metadata.size || 0;
        }
      }
      
      stats.orgEntries = orgEntries;
      stats.orgSize = orgSize;
    }
    
    return stats;
  }

  /**
   * Get cache recommendations from pattern analysis
   */
  getCacheRecommendations(key) {
    return this.patternExtractor.getCacheRecommendations(key);
  }

  /**
   * Force cache warming for specific type
   */
  async warmCache(type, orgId = null) {
    return this.warmer.forceWarm(type, orgId);
  }

  /**
   * Force sync for organization
   */
  async syncOrg(orgId) {
    return this.syncManager.forceSyncOrg(orgId);
  }

  /**
   * Helper methods
   */
  buildCacheKey(orgId, key) {
    return `${orgId}:${key}`;
  }

  isExpired(metadata) {
    if (!metadata.ttl) return false;
    const now = Date.now();
    const createdAt = new Date(metadata.createdAt).getTime();
    return (now - createdAt) > metadata.ttl;
  }

  calculateSize(value) {
    // Simple size calculation - in production use more sophisticated approach
    try {
      return JSON.stringify(value).length;
    } catch {
      return 0;
    }
  }

  calculateMemoryUsage() {
    let totalSize = 0;
    for (const metadata of this.cacheMetadata.values()) {
      totalSize += metadata.size || 0;
    }
    return totalSize;
  }

  matchesPattern(key, pattern) {
    // Simple pattern matching - support wildcards
    if (pattern === '*') return true;
    if (pattern.includes('*')) {
      const regex = new RegExp(pattern.replace(/\*/g, '.*'));
      return regex.test(key);
    }
    return key === pattern;
  }

  async evictLeastRecentlyUsed() {
    // Find least recently used entry
    let lruKey = null;
    let oldestAccess = Date.now();
    
    for (const [fullKey, metadata] of this.cacheMetadata) {
      const lastAccess = new Date(metadata.lastAccess).getTime();
      if (lastAccess < oldestAccess) {
        oldestAccess = lastAccess;
        lruKey = fullKey;
      }
    }
    
    if (lruKey) {
      this.cache.delete(lruKey);
      this.cacheMetadata.delete(lruKey);
      this.logger.debug('Evicted LRU cache entry', { key: lruKey });
    }
  }

  recordHit(responseTime) {
    this.metrics.totalRequests++;
    this.metrics.totalHits++;
    this.metrics.hitRate = this.metrics.totalHits / this.metrics.totalRequests;
    this.updateAverageResponseTime(responseTime);
  }

  recordMiss(responseTime) {
    this.metrics.totalRequests++;
    this.metrics.totalMisses++;
    this.metrics.missRate = this.metrics.totalMisses / this.metrics.totalRequests;
    this.updateAverageResponseTime(responseTime);
  }

  updateAverageResponseTime(responseTime) {
    const alpha = 0.1; // Exponential moving average factor
    this.metrics.avgResponseTime = this.metrics.avgResponseTime * (1 - alpha) + responseTime * alpha;
  }

  startMetricsCollection() {
    // Reset metrics periodically
    setInterval(() => {
      this.resetMetrics();
    }, 24 * 60 * 60 * 1000); // Reset daily
  }

  resetMetrics() {
    this.metrics = {
      hitRate: 0,
      missRate: 0,
      totalRequests: 0,
      totalHits: 0,
      totalMisses: 0,
      avgResponseTime: 0,
      lastReset: new Date().toISOString()
    };
  }

  handlePatternAnalysisResults(results) {
    this.logger.info('Received pattern analysis results', {
      frequencyPatterns: results.frequency?.patterns?.length || 0,
      temporalInsights: results.temporal?.insights?.length || 0,
      correlations: results.correlation?.correlations?.length || 0,
      predictions: results.predictive?.predictions?.length || 0
    });
    
    // Could implement automatic cache strategy adjustments here
    this.emit('patternsAnalyzed', results);
  }

  /**
   * Shutdown service
   */
  async shutdown() {
    this.logger.info('Shutting down Platform Cache Ingestion Service');
    
    await Promise.all([
      this.syncManager.shutdown(),
      this.warmer.shutdown(),
      this.patternExtractor.shutdown()
    ]);
    
    this.removeAllListeners();
    this.logger.info('Platform Cache Ingestion Service shutdown complete');
  }
}