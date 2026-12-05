// src/services/platformCache/PatternExtractor.js
// Analyzes usage patterns to optimize cache strategies

import { Logger } from '../../utils/logger.js';
import { EventEmitter } from 'events';

export class PatternExtractor extends EventEmitter {
  constructor(config = {}) {
    super();
    this.logger = new Logger('PatternExtractor');
    this.config = config;
    
    // Pattern tracking
    this.accessPatterns = new Map(); // key -> access pattern data
    this.usageMetrics = new Map(); // orgId -> usage metrics
    this.temporalPatterns = new Map(); // time-based access patterns
    this.correlationData = new Map(); // correlated access patterns
    
    // Analysis configuration
    this.analysisWindow = config.analysisWindow || 24 * 60 * 60 * 1000; // 24 hours
    this.minAccessThreshold = config.minAccessThreshold || 5;
    this.correlationThreshold = config.correlationThreshold || 0.7;
    this.patternExpiryTime = config.patternExpiryTime || 7 * 24 * 60 * 60 * 1000; // 7 days
    
    // Pattern analysis types
    this.analysisTypes = new Set([
      'frequency', 'temporal', 'correlation', 'geographical', 
      'user_based', 'object_based', 'api_based'
    ]);
    
    // Start pattern analysis
    this.startPatternAnalysis();
  }

  /**
   * Start continuous pattern analysis
   */
  startPatternAnalysis() {
    this.logger.info('Starting pattern analysis');
    
    // Analyze patterns every hour
    this.analysisTimer = setInterval(() => {
      this.performPatternAnalysis();
    }, 60 * 60 * 1000); // 1 hour
    
    // Cleanup expired patterns every 6 hours
    this.cleanupTimer = setInterval(() => {
      this.cleanupExpiredPatterns();
    }, 6 * 60 * 60 * 1000); // 6 hours
  }

  /**
   * Record cache access for pattern analysis
   */
  recordAccess(orgId, key, accessInfo = {}) {
    const timestamp = new Date();
    const hour = timestamp.getHours();
    const dayOfWeek = timestamp.getDay();
    
    // Initialize pattern data if needed
    if (!this.accessPatterns.has(key)) {
      this.initializePatternData(key);
    }
    
    const patternData = this.accessPatterns.get(key);
    
    // Update access frequency
    patternData.totalAccesses++;
    patternData.lastAccess = timestamp.toISOString();
    
    // Update hourly patterns
    patternData.hourlyPattern[hour] = (patternData.hourlyPattern[hour] || 0) + 1;
    
    // Update daily patterns
    patternData.dailyPattern[dayOfWeek] = (patternData.dailyPattern[dayOfWeek] || 0) + 1;
    
    // Record access details
    patternData.recentAccesses.push({
      timestamp: timestamp.toISOString(),
      orgId,
      ...accessInfo
    });
    
    // Keep only recent accesses (last 1000)
    if (patternData.recentAccesses.length > 1000) {
      patternData.recentAccesses = patternData.recentAccesses.slice(-1000);
    }
    
    // Update org-specific metrics
    this.updateOrgMetrics(orgId, key, accessInfo);
    
    this.emit('accessRecorded', { orgId, key, timestamp, accessInfo });
  }

  /**
   * Initialize pattern data structure for a key
   */
  initializePatternData(key) {
    this.accessPatterns.set(key, {
      key,
      totalAccesses: 0,
      firstAccess: new Date().toISOString(),
      lastAccess: null,
      hourlyPattern: {}, // 0-23 hours
      dailyPattern: {}, // 0-6 days (0=Sunday)
      recentAccesses: [],
      correlatedKeys: new Set(),
      predictedNextAccess: null,
      cacheStrategy: 'default',
      priority: 0
    });
  }

  /**
   * Update organization-specific metrics
   */
  updateOrgMetrics(orgId, key, accessInfo) {
    if (!this.usageMetrics.has(orgId)) {
      this.usageMetrics.set(orgId, {
        orgId,
        totalAccesses: 0,
        uniqueKeys: new Set(),
        accessPatterns: {},
        peakHours: [],
        mostAccessedKeys: new Map()
      });
    }
    
    const metrics = this.usageMetrics.get(orgId);
    metrics.totalAccesses++;
    metrics.uniqueKeys.add(key);
    
    // Update most accessed keys
    const keyCount = metrics.mostAccessedKeys.get(key) || 0;
    metrics.mostAccessedKeys.set(key, keyCount + 1);
    
    // Update access patterns
    const hour = new Date().getHours();
    metrics.accessPatterns[hour] = (metrics.accessPatterns[hour] || 0) + 1;
  }

  /**
   * Perform comprehensive pattern analysis
   */
  async performPatternAnalysis() {
    this.logger.debug('Performing pattern analysis');
    
    try {
      const analyses = await Promise.allSettled([
        this.analyzeFrequencyPatterns(),
        this.analyzeTemporalPatterns(),
        this.analyzeCorrelationPatterns(),
        this.analyzePredictivePatterns()
      ]);
      
      const results = {
        frequency: analyses[0].status === 'fulfilled' ? analyses[0].value : null,
        temporal: analyses[1].status === 'fulfilled' ? analyses[1].value : null,
        correlation: analyses[2].status === 'fulfilled' ? analyses[2].value : null,
        predictive: analyses[3].status === 'fulfilled' ? analyses[3].value : null
      };
      
      // Update cache strategies based on analysis
      await this.updateCacheStrategies(results);
      
      this.emit('patternAnalysisComplete', results);
      
    } catch (error) {
      this.logger.error('Pattern analysis failed:', error);
      this.emit('analysisError', { error: error.message });
    }
  }

  /**
   * Analyze frequency patterns
   */
  async analyzeFrequencyPatterns() {
    this.logger.debug('Analyzing frequency patterns');
    
    const patterns = [];
    
    for (const [key, data] of this.accessPatterns) {
      if (data.totalAccesses >= this.minAccessThreshold) {
        const avgAccessesPerHour = data.totalAccesses / 
          ((Date.now() - new Date(data.firstAccess).getTime()) / (60 * 60 * 1000));
        
        patterns.push({
          key,
          totalAccesses: data.totalAccesses,
          avgAccessesPerHour,
          priority: this.calculatePriority(data),
          recommendation: this.getFrequencyRecommendation(avgAccessesPerHour)
        });
      }
    }
    
    // Sort by access frequency
    patterns.sort((a, b) => b.totalAccesses - a.totalAccesses);
    
    return {
      type: 'frequency',
      patterns: patterns.slice(0, 100), // Top 100 patterns
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Analyze temporal patterns
   */
  async analyzeTemporalPatterns() {
    this.logger.debug('Analyzing temporal patterns');
    
    const temporalInsights = [];
    
    for (const [key, data] of this.accessPatterns) {
      if (data.totalAccesses >= this.minAccessThreshold) {
        // Find peak hours
        const peakHour = Object.entries(data.hourlyPattern)
          .reduce((max, [hour, count]) => 
            count > max.count ? { hour: parseInt(hour), count } : max, 
            { hour: 0, count: 0 });
        
        // Find peak days
        const peakDay = Object.entries(data.dailyPattern)
          .reduce((max, [day, count]) => 
            count > max.count ? { day: parseInt(day), count } : max,
            { day: 0, count: 0 });
        
        temporalInsights.push({
          key,
          peakHour: peakHour.hour,
          peakHourCount: peakHour.count,
          peakDay: peakDay.day,
          peakDayCount: peakDay.count,
          pattern: this.classifyTemporalPattern(data),
          recommendation: this.getTemporalRecommendation(data)
        });
      }
    }
    
    return {
      type: 'temporal',
      insights: temporalInsights,
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Analyze correlation patterns
   */
  async analyzeCorrelationPatterns() {
    this.logger.debug('Analyzing correlation patterns');
    
    const correlations = [];
    const keys = Array.from(this.accessPatterns.keys());
    
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const key1 = keys[i];
        const key2 = keys[j];
        
        const correlation = this.calculateCorrelation(key1, key2);
        
        if (correlation > this.correlationThreshold) {
          correlations.push({
            key1,
            key2,
            correlation,
            recommendation: 'cache_together'
          });
        }
      }
    }
    
    // Sort by correlation strength
    correlations.sort((a, b) => b.correlation - a.correlation);
    
    return {
      type: 'correlation',
      correlations: correlations.slice(0, 50), // Top 50 correlations
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Analyze predictive patterns
   */
  async analyzePredictivePatterns() {
    this.logger.debug('Analyzing predictive patterns');
    
    const predictions = [];
    
    for (const [key, data] of this.accessPatterns) {
      if (data.recentAccesses.length >= 5) {
        const prediction = this.predictNextAccess(data);
        
        if (prediction.confidence > 0.5) {
          predictions.push({
            key,
            predictedTime: prediction.time,
            confidence: prediction.confidence,
            recommendation: prediction.recommendation
          });
        }
      }
    }
    
    return {
      type: 'predictive',
      predictions,
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Calculate correlation between two keys
   */
  calculateCorrelation(key1, key2) {
    const data1 = this.accessPatterns.get(key1);
    const data2 = this.accessPatterns.get(key2);
    
    if (!data1 || !data2) return 0;
    
    // Simple correlation based on hourly patterns
    let correlation = 0;
    let totalHours = 0;
    
    for (let hour = 0; hour < 24; hour++) {
      const count1 = data1.hourlyPattern[hour] || 0;
      const count2 = data2.hourlyPattern[hour] || 0;
      
      if (count1 > 0 || count2 > 0) {
        correlation += Math.min(count1, count2) / Math.max(count1, count2, 1);
        totalHours++;
      }
    }
    
    return totalHours > 0 ? correlation / totalHours : 0;
  }

  /**
   * Predict next access time for a key
   */
  predictNextAccess(data) {
    // Simple prediction based on recent access intervals
    const recentTimes = data.recentAccesses
      .slice(-5)
      .map(access => new Date(access.timestamp).getTime());
    
    if (recentTimes.length < 2) {
      return { time: null, confidence: 0, recommendation: 'insufficient_data' };
    }
    
    // Calculate average interval
    const intervals = [];
    for (let i = 1; i < recentTimes.length; i++) {
      intervals.push(recentTimes[i] - recentTimes[i - 1]);
    }
    
    const avgInterval = intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length;
    const lastAccess = recentTimes[recentTimes.length - 1];
    const predictedTime = lastAccess + avgInterval;
    
    // Calculate confidence based on interval consistency
    const variance = intervals.reduce((sum, interval) => 
      sum + Math.pow(interval - avgInterval, 2), 0) / intervals.length;
    const confidence = Math.max(0, 1 - (variance / Math.pow(avgInterval, 2)));
    
    return {
      time: new Date(predictedTime).toISOString(),
      confidence,
      recommendation: confidence > 0.7 ? 'proactive_cache' : 'reactive_cache'
    };
  }

  /**
   * Calculate priority score for a key
   */
  calculatePriority(data) {
    const recencyWeight = 0.4;
    const frequencyWeight = 0.6;
    
    const timeSinceLastAccess = Date.now() - new Date(data.lastAccess).getTime();
    const recencyScore = Math.max(0, 1 - (timeSinceLastAccess / this.analysisWindow));
    const frequencyScore = Math.min(1, data.totalAccesses / 100); // Normalize to max 100 accesses
    
    return (recencyScore * recencyWeight) + (frequencyScore * frequencyWeight);
  }

  /**
   * Classify temporal pattern
   */
  classifyTemporalPattern(data) {
    // Analyze hourly distribution
    const hourlyValues = Object.values(data.hourlyPattern);
    const maxHourly = Math.max(...hourlyValues, 0);
    const avgHourly = hourlyValues.reduce((sum, val) => sum + val, 0) / 24;
    
    if (maxHourly > avgHourly * 3) {
      return 'peaked'; // Clear peak hours
    } else if (maxHourly < avgHourly * 1.5) {
      return 'uniform'; // Evenly distributed
    } else {
      return 'moderate'; // Some variation
    }
  }

  /**
   * Get frequency-based recommendations
   */
  getFrequencyRecommendation(avgAccessesPerHour) {
    if (avgAccessesPerHour > 10) {
      return 'high_priority_cache';
    } else if (avgAccessesPerHour > 2) {
      return 'medium_priority_cache';
    } else {
      return 'low_priority_cache';
    }
  }

  /**
   * Get temporal-based recommendations
   */
  getTemporalRecommendation(data) {
    const pattern = this.classifyTemporalPattern(data);
    
    switch (pattern) {
      case 'peaked':
        return 'scheduled_warming';
      case 'uniform':
        return 'always_cached';
      default:
        return 'adaptive_caching';
    }
  }

  /**
   * Update cache strategies based on analysis results
   */
  async updateCacheStrategies(analysisResults) {
    this.logger.debug('Updating cache strategies based on pattern analysis');
    
    // Update strategies based on frequency analysis
    if (analysisResults.frequency) {
      for (const pattern of analysisResults.frequency.patterns) {
        const data = this.accessPatterns.get(pattern.key);
        if (data) {
          data.cacheStrategy = pattern.recommendation;
          data.priority = pattern.priority;
        }
      }
    }
    
    // Update correlations
    if (analysisResults.correlation) {
      for (const correlation of analysisResults.correlation.correlations) {
        const data1 = this.accessPatterns.get(correlation.key1);
        const data2 = this.accessPatterns.get(correlation.key2);
        
        if (data1 && data2) {
          data1.correlatedKeys.add(correlation.key2);
          data2.correlatedKeys.add(correlation.key1);
        }
      }
    }
    
    this.emit('strategiesUpdated', analysisResults);
  }

  /**
   * Get cache recommendations for a key
   */
  getCacheRecommendations(key) {
    const data = this.accessPatterns.get(key);
    
    if (!data) {
      return { strategy: 'default', priority: 0, recommendations: [] };
    }
    
    const recommendations = [];
    
    // Add frequency-based recommendations
    if (data.totalAccesses > 50) {
      recommendations.push('Consider high-priority caching');
    }
    
    // Add temporal recommendations
    const pattern = this.classifyTemporalPattern(data);
    if (pattern === 'peaked') {
      recommendations.push('Schedule cache warming before peak hours');
    }
    
    // Add correlation recommendations
    if (data.correlatedKeys.size > 0) {
      recommendations.push(`Consider caching with: ${Array.from(data.correlatedKeys).slice(0, 3).join(', ')}`);
    }
    
    return {
      strategy: data.cacheStrategy,
      priority: data.priority,
      recommendations
    };
  }

  /**
   * Get overall pattern statistics
   */
  getPatternStatistics() {
    return {
      totalKeys: this.accessPatterns.size,
      totalOrgs: this.usageMetrics.size,
      totalAccesses: Array.from(this.accessPatterns.values())
        .reduce((sum, data) => sum + data.totalAccesses, 0),
      analysisWindow: this.analysisWindow,
      lastAnalysis: new Date().toISOString()
    };
  }

  /**
   * Clean up expired patterns
   */
  cleanupExpiredPatterns() {
    this.logger.debug('Cleaning up expired patterns');
    
    const now = Date.now();
    let cleanedCount = 0;
    
    for (const [key, data] of this.accessPatterns) {
      const timeSinceLastAccess = now - new Date(data.lastAccess).getTime();
      
      if (timeSinceLastAccess > this.patternExpiryTime) {
        this.accessPatterns.delete(key);
        cleanedCount++;
      }
    }
    
    this.logger.info(`Cleaned up ${cleanedCount} expired patterns`);
    this.emit('patternsCleanedUp', { cleanedCount });
  }

  /**
   * Shutdown pattern extractor
   */
  async shutdown() {
    this.logger.info('Shutting down pattern extractor');
    
    if (this.analysisTimer) {
      clearInterval(this.analysisTimer);
    }
    
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
    }
    
    this.removeAllListeners();
    this.logger.info('Pattern extractor shutdown complete');
  }
}