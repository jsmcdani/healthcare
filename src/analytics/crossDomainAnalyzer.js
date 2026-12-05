// analytics/crossDomainAnalyzer.js
import { Logger } from '../utils/logger.js';
import { AppError, ValidationError } from '../utils/errors.js';
import crypto from 'crypto';

export class CrossDomainAnalyzer {
  constructor(config = {}) {
    this.logger = new Logger('CrossDomainAnalyzer');
    this.config = {
      correlationWindow: config.correlationWindow || 300000, // 5 minutes
      minCorrelationStrength: config.minCorrelationStrength || 0.7,
      analysisInterval: config.analysisInterval || 900000, // 15 minutes
      maxAnalysisHistory: config.maxAnalysisHistory || 100,
      ...config
    };
    
    this.cache = null;
    this.store = null;
    this.batchAnalytics = null;
    this.analysisTimer = null;
    this.correlationCache = new Map();
    this.patternCache = new Map();
  }
  
  async initialize(dependencies) {
    this.cache = dependencies.cache;
    this.store = dependencies.store;
    this.batchAnalytics = dependencies.batchAnalytics;
    
    if (!this.store) {
      throw new AppError('Storage dependency required', 500, 'MISSING_DEPENDENCY');
    }
    
    await this.setupCollections();
    this.startPeriodicAnalysis();
    
    this.logger.info('CrossDomainAnalyzer initialized', {
      correlationWindow: this.config.correlationWindow,
      analysisInterval: this.config.analysisInterval
    });
  }
  
  async setupCollections() {
    const collections = [
      'cross_domain_correlations',
      'domain_patterns',
      'anomaly_detections',
      'predictive_insights'
    ];
    
    for (const collection of collections) {
      try {
        await this.store.createCollection(collection);
        await this.store.createIndex(collection, ['orgId', 'timestamp']);
        await this.store.createIndex(collection, ['analysisType', 'timestamp']);
        await this.store.createIndex(collection, ['domains']);
      } catch (error) {
        this.logger.warn(`Collection ${collection} may already exist:`, error);
      }
    }
  }
  
  async analyzeCorrelations(orgId, domains, timeRange, options = {}) {
    const analysisId = crypto.randomUUID();
    
    await this.logAnalysis('correlation_analysis_started', {
      analysisId,
      orgId,
      domains,
      timeRange
    });
    
    try {
      const { startTime, endTime } = this.parseTimeRange(timeRange);
      
      // Collect data from all specified domains
      const domainData = await this.collectDomainData(orgId, domains, startTime, endTime);
      
      // Find temporal correlations
      const temporalCorrelations = this.findTemporalCorrelations(domainData);
      
      // Find pattern correlations
      const patternCorrelations = await this.findPatternCorrelations(domainData);
      
      // Find error correlations
      const errorCorrelations = this.findErrorCorrelations(domainData);
      
      // Calculate correlation strength
      const strongCorrelations = this.filterStrongCorrelations([
        ...temporalCorrelations,
        ...patternCorrelations,
        ...errorCorrelations
      ]);
      
      const analysis = {
        analysisId,
        orgId,
        domains,
        timeRange,
        timestamp: new Date().toISOString(),
        correlations: {
          temporal: temporalCorrelations,
          pattern: patternCorrelations,
          error: errorCorrelations,
          strong: strongCorrelations
        },
        insights: this.generateCorrelationInsights(strongCorrelations),
        recommendations: this.generateCorrelationRecommendations(strongCorrelations),
        confidence: this.calculateAnalysisConfidence(domainData, strongCorrelations)
      };
      
      // Store analysis results
      await this.store.insert('cross_domain_correlations', analysis);
      
      // Cache for quick access
      if (this.cache) {
        await this.cache.setJSON(
          `org:${orgId}:correlation:${analysisId}`,
          analysis,
          3600
        );
      }
      
      await this.logAnalysis('correlation_analysis_completed', {
        analysisId,
        orgId,
        correlationsFound: strongCorrelations.length
      });
      
      return analysis;
      
    } catch (error) {
      await this.logAnalysis('correlation_analysis_failed', {
        analysisId,
        orgId,
        error: error.message
      });
      throw error;
    }
  }
  
  async collectDomainData(orgId, domains, startTime, endTime) {
    const domainData = {};
    
    for (const domain of domains) {
      try {
        domainData[domain] = await this.collectSingleDomainData(
          orgId, 
          domain, 
          startTime, 
          endTime
        );
      } catch (error) {
        this.logger.warn(`Failed to collect data for domain ${domain}:`, error);
        domainData[domain] = { error: error.message, events: [], metrics: [] };
      }
    }
    
    return domainData;
  }
  
  async collectSingleDomainData(orgId, domain, startTime, endTime) {
    const [events, metrics] = await Promise.all([
      this.batchAnalytics.getEvents(orgId, domain, startTime, endTime),
      this.batchAnalytics.getMetrics(orgId, domain, startTime, endTime)
    ]);
    
    return {
      domain,
      events: events || [],
      metrics: metrics || [],
      timeline: this.createTimeline(events, metrics),
      patterns: this.identifyDomainPatterns(events, metrics),
      anomalies: this.detectDomainAnomalies(events, metrics)
    };
  }
  
  createTimeline(events, metrics) {
    const timeline = [];
    
    // Add events to timeline
    for (const event of events) {
      timeline.push({
        timestamp: event.timestamp,
        type: 'event',
        domain: event.eventType || 'unknown',
        data: event.data,
        severity: this.categorizeEventSeverity(event)
      });
    }
    
    // Add metrics to timeline (sample every minute to avoid overload)
    const metricsByMinute = this.aggregateMetricsByMinute(metrics);
    for (const [minute, minuteMetrics] of metricsByMinute) {
      timeline.push({
        timestamp: minute,
        type: 'metrics',
        data: minuteMetrics,
        aggregated: true
      });
    }
    
    return timeline.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  }
  
  findTemporalCorrelations(domainData) {
    const correlations = [];
    const domains = Object.keys(domainData);
    
    // Compare each pair of domains
    for (let i = 0; i < domains.length; i++) {
      for (let j = i + 1; j < domains.length; j++) {
        const domain1 = domains[i];
        const domain2 = domains[j];
        
        const correlation = this.calculateTemporalCorrelation(
          domainData[domain1],
          domainData[domain2]
        );
        
        if (correlation.strength > this.config.minCorrelationStrength) {
          correlations.push({
            type: 'temporal',
            domains: [domain1, domain2],
            strength: correlation.strength,
            lag: correlation.lag,
            description: correlation.description,
            evidence: correlation.evidence
          });
        }
      }
    }
    
    return correlations;
  }
  
  calculateTemporalCorrelation(data1, data2) {
    const timeline1 = data1.timeline || [];
    const timeline2 = data2.timeline || [];
    
    if (timeline1.length === 0 || timeline2.length === 0) {
      return { strength: 0, lag: 0, description: 'Insufficient data' };
    }
    
    // Look for event clusters within correlation window
    const clusters1 = this.findEventClusters(timeline1);
    const clusters2 = this.findEventClusters(timeline2);
    
    let bestCorrelation = { strength: 0, lag: 0, matches: 0 };
    
    // Test different lag times
    const maxLag = this.config.correlationWindow;
    for (let lag = -maxLag; lag <= maxLag; lag += 60000) { // Test every minute
      const correlation = this.calculateClusterCorrelation(clusters1, clusters2, lag);
      
      if (correlation.strength > bestCorrelation.strength) {
        bestCorrelation = { ...correlation, lag };
      }
    }
    
    return {
      strength: bestCorrelation.strength,
      lag: bestCorrelation.lag,
      description: this.describeTemporalCorrelation(bestCorrelation),
      evidence: {
        matchingClusters: bestCorrelation.matches,
        totalClusters1: clusters1.length,
        totalClusters2: clusters2.length
      }
    };
  }
  
  findEventClusters(timeline) {
    const clusters = [];
    let currentCluster = null;
    
    for (const event of timeline) {
      if (event.type !== 'event') continue;
      
      const eventTime = new Date(event.timestamp).getTime();
      
      if (!currentCluster || 
          eventTime - currentCluster.endTime > this.config.correlationWindow / 4) {
        // Start new cluster
        currentCluster = {
          startTime: eventTime,
          endTime: eventTime,
          events: [event],
          severity: event.severity || 'normal'
        };
        clusters.push(currentCluster);
      } else {
        // Add to current cluster
        currentCluster.endTime = eventTime;
        currentCluster.events.push(event);
        currentCluster.severity = this.combineSeverity(currentCluster.severity, event.severity);
      }
    }
    
    return clusters;
  }
  
  calculateClusterCorrelation(clusters1, clusters2, lag) {
    let matches = 0;
    let totalComparisons = 0;
    
    for (const cluster1 of clusters1) {
      for (const cluster2 of clusters2) {
        totalComparisons++;
        
        const adjustedTime2 = cluster2.startTime + lag;
        const timeDiff = Math.abs(cluster1.startTime - adjustedTime2);
        
        if (timeDiff <= this.config.correlationWindow) {
          // Check if clusters have similar characteristics
          const similarityScore = this.calculateClusterSimilarity(cluster1, cluster2);
          
          if (similarityScore > 0.5) {
            matches += similarityScore;
          }
        }
      }
    }
    
    const strength = totalComparisons > 0 ? matches / totalComparisons : 0;
    
    return { strength, matches: Math.round(matches) };
  }
  
  calculateClusterSimilarity(cluster1, cluster2) {
    let similarity = 0;
    
    // Severity similarity
    if (cluster1.severity === cluster2.severity) {
      similarity += 0.4;
    }
    
    // Size similarity (number of events)
    const sizeDiff = Math.abs(cluster1.events.length - cluster2.events.length);
    const maxSize = Math.max(cluster1.events.length, cluster2.events.length);
    similarity += 0.3 * (1 - sizeDiff / maxSize);
    
    // Duration similarity
    const duration1 = cluster1.endTime - cluster1.startTime;
    const duration2 = cluster2.endTime - cluster2.startTime;
    const durationDiff = Math.abs(duration1 - duration2);
    const maxDuration = Math.max(duration1, duration2);
    if (maxDuration > 0) {
      similarity += 0.3 * (1 - durationDiff / maxDuration);
    }
    
    return Math.min(similarity, 1.0);
  }
  
  async findPatternCorrelations(domainData) {
    const correlations = [];
    const domains = Object.keys(domainData);
    
    // Identify recurring patterns in each domain
    const domainPatterns = {};
    for (const domain of domains) {
      domainPatterns[domain] = await this.identifyRecurringPatterns(
        domainData[domain]
      );
    }
    
    // Find similar patterns across domains
    for (let i = 0; i < domains.length; i++) {
      for (let j = i + 1; j < domains.length; j++) {
        const domain1 = domains[i];
        const domain2 = domains[j];
        
        const sharedPatterns = this.findSharedPatterns(
          domainPatterns[domain1],
          domainPatterns[domain2]
        );
        
        for (const pattern of sharedPatterns) {
          if (pattern.similarity > this.config.minCorrelationStrength) {
            correlations.push({
              type: 'pattern',
              domains: [domain1, domain2],
              strength: pattern.similarity,
              pattern: pattern.description,
              frequency: pattern.frequency,
              evidence: pattern.evidence
            });
          }
        }
      }
    }
    
    return correlations;
  }
  
  async identifyRecurringPatterns(domainData) {
    const patterns = [];
    
    // Daily patterns
    const dailyPattern = this.findDailyPatterns(domainData.timeline);
    if (dailyPattern.confidence > 0.6) {
      patterns.push({
        type: 'daily',
        description: dailyPattern.description,
        confidence: dailyPattern.confidence,
        evidence: dailyPattern.evidence
      });
    }
    
    // Error patterns
    const errorPattern = this.findErrorPatterns(domainData.events);
    if (errorPattern.confidence > 0.6) {
      patterns.push({
        type: 'error',
        description: errorPattern.description,
        confidence: errorPattern.confidence,
        evidence: errorPattern.evidence
      });
    }
    
    // Performance patterns
    const perfPattern = this.findPerformancePatterns(domainData.metrics);
    if (perfPattern.confidence > 0.6) {
      patterns.push({
        type: 'performance',
        description: perfPattern.description,
        confidence: perfPattern.confidence,
        evidence: perfPattern.evidence
      });
    }
    
    return patterns;
  }
  
  findDailyPatterns(timeline) {
    const hourlyActivity = new Array(24).fill(0);
    
    for (const event of timeline) {
      const hour = new Date(event.timestamp).getHours();
      hourlyActivity[hour]++;
    }
    
    // Find peak hours
    const maxActivity = Math.max(...hourlyActivity);
    const peakHours = hourlyActivity
      .map((activity, hour) => ({ hour, activity }))
      .filter(h => h.activity > maxActivity * 0.7)
      .map(h => h.hour);
    
    const confidence = peakHours.length > 0 && maxActivity > 5 ? 
      Math.min(maxActivity / timeline.length, 1.0) : 0;
    
    return {
      confidence,
      description: peakHours.length > 0 ? 
        `Peak activity during hours: ${peakHours.join(', ')}` :
        'No clear daily pattern',
      evidence: {
        peakHours,
        hourlyDistribution: hourlyActivity,
        totalEvents: timeline.length
      }
    };
  }
  
  findErrorPatterns(events) {
    const errorEvents = events.filter(e => 
      e.eventType?.includes('error') || 
      e.data?.status === 'failed' ||
      e.severity === 'high' ||
      e.severity === 'critical'
    );
    
    if (errorEvents.length < 3) {
      return { confidence: 0, description: 'Insufficient error data' };
    }
    
    // Look for error clustering
    const errorClusters = this.findEventClusters(errorEvents.map(e => ({
      ...e,
      type: 'event'
    })));
    
    const clusteringRatio = errorClusters.length / errorEvents.length;
    const confidence = clusteringRatio < 0.5 ? 0.8 : 0.3; // Clustered errors are suspicious
    
    return {
      confidence,
      description: clusteringRatio < 0.5 ? 
        'Errors occur in clusters, suggesting systemic issues' :
        'Errors appear randomly distributed',
      evidence: {
        totalErrors: errorEvents.length,
        errorClusters: errorClusters.length,
        clusteringRatio
      }
    };
  }
  
  findPerformancePatterns(metrics) {
    const performanceMetrics = metrics.filter(m => 
      m.metricName?.includes('duration') || 
      m.metricName?.includes('response_time')
    );
    
    if (performanceMetrics.length < 10) {
      return { confidence: 0, description: 'Insufficient performance data' };
    }
    
    // Calculate performance degradation trend
    const values = performanceMetrics.map(m => m.value);
    const trend = this.calculateTrend(values);
    
    let confidence = 0;
    let description = 'No clear performance pattern';
    
    if (Math.abs(trend.slope) > 0.1) {
      confidence = Math.min(Math.abs(trend.correlation), 1.0);
      description = trend.slope > 0 ? 
        'Performance degrading over time' :
        'Performance improving over time';
    }
    
    return {
      confidence,
      description,
      evidence: {
        trendSlope: trend.slope,
        correlation: trend.correlation,
        sampleCount: performanceMetrics.length
      }
    };
  }
  
  findSharedPatterns(patterns1, patterns2) {
    const sharedPatterns = [];
    
    for (const pattern1 of patterns1) {
      for (const pattern2 of patterns2) {
        if (pattern1.type === pattern2.type) {
          const similarity = this.calculatePatternSimilarity(pattern1, pattern2);
          
          if (similarity > 0.5) {
            sharedPatterns.push({
              type: pattern1.type,
              similarity,
              description: `Both domains show ${pattern1.type} pattern`,
              frequency: Math.min(pattern1.confidence, pattern2.confidence),
              evidence: {
                pattern1: pattern1.evidence,
                pattern2: pattern2.evidence
              }
            });
          }
        }
      }
    }
    
    return sharedPatterns;
  }
  
  calculatePatternSimilarity(pattern1, pattern2) {
    if (pattern1.type !== pattern2.type) return 0;
    
    // For daily patterns, compare peak hours
    if (pattern1.type === 'daily') {
      const peaks1 = new Set(pattern1.evidence.peakHours || []);
      const peaks2 = new Set(pattern2.evidence.peakHours || []);
      const intersection = new Set([...peaks1].filter(x => peaks2.has(x)));
      const union = new Set([...peaks1, ...peaks2]);
      
      return union.size > 0 ? intersection.size / union.size : 0;
    }
    
    // For other patterns, use confidence similarity
    const confidenceDiff = Math.abs(pattern1.confidence - pattern2.confidence);
    return 1 - confidenceDiff;
  }
  
  findErrorCorrelations(domainData) {
    const correlations = [];
    const domains = Object.keys(domainData);
    
    // Find domains with error events in similar time windows
    for (let i = 0; i < domains.length; i++) {
      for (let j = i + 1; j < domains.length; j++) {
        const domain1 = domains[i];
        const domain2 = domains[j];
        
        const errors1 = this.extractErrorEvents(domainData[domain1]);
        const errors2 = this.extractErrorEvents(domainData[domain2]);
        
        if (errors1.length > 0 && errors2.length > 0) {
          const errorCorrelation = this.calculateErrorCorrelation(errors1, errors2);
          
          if (errorCorrelation.strength > this.config.minCorrelationStrength) {
            correlations.push({
              type: 'error',
              domains: [domain1, domain2],
              strength: errorCorrelation.strength,
              description: errorCorrelation.description,
              impact: errorCorrelation.impact,
              evidence: errorCorrelation.evidence
            });
          }
        }
      }
    }
    
    return correlations;
  }
  
  extractErrorEvents(domainData) {
    const errors = [];
    
    // Extract from events
    for (const event of domainData.events || []) {
      if (this.isErrorEvent(event)) {
        errors.push({
          timestamp: event.timestamp,
          type: 'event',
          severity: event.severity || 'medium',
          details: event.data
        });
      }
    }
    
    // Extract from metrics (high error rates, etc.)
    for (const metric of domainData.metrics || []) {
      if (this.isErrorMetric(metric)) {
        errors.push({
          timestamp: metric.timestamp,
          type: 'metric',
          severity: this.metricToSeverity(metric),
          details: { metricName: metric.metricName, value: metric.value }
        });
      }
    }
    
    return errors.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  }
  
  calculateErrorCorrelation(errors1, errors2) {
    if (errors1.length === 0 || errors2.length === 0) {
      return { strength: 0, description: 'No errors to correlate' };
    }
    
    let correlatedPairs = 0;
    const window = this.config.correlationWindow;
    
    for (const error1 of errors1) {
      for (const error2 of errors2) {
        const timeDiff = Math.abs(
          new Date(error1.timestamp) - new Date(error2.timestamp)
        );
        
        if (timeDiff <= window) {
          const severityMatch = error1.severity === error2.severity ? 1 : 0.5;
          correlatedPairs += severityMatch;
        }
      }
    }
    
    const maxPossiblePairs = Math.min(errors1.length, errors2.length);
    const strength = maxPossiblePairs > 0 ? correlatedPairs / maxPossiblePairs : 0;
    
    return {
      strength,
      description: strength > 0.7 ? 
        'Strong error correlation - errors occur simultaneously' :
        'Weak error correlation',
      impact: this.calculateErrorImpact(errors1, errors2),
      evidence: {
        correlatedPairs: Math.round(correlatedPairs),
        totalErrors1: errors1.length,
        totalErrors2: errors2.length,
        correlationWindow: window
      }
    };
  }
  
  filterStrongCorrelations(allCorrelations) {
    return allCorrelations
      .filter(c => c.strength >= this.config.minCorrelationStrength)
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 20); // Keep top 20 correlations
  }
  
  generateCorrelationInsights(correlations) {
    const insights = [];
    
    // System-wide insights
    if (correlations.length > 5) {
      insights.push({
        type: 'systemic',
        priority: 'high',
        message: 'Multiple strong correlations detected across domains',
        details: `${correlations.length} correlations suggest interconnected system behavior`
      });
    }
    
    // Error cascade insights
    const errorCorrelations = correlations.filter(c => c.type === 'error');
    if (errorCorrelations.length > 2) {
      insights.push({
        type: 'error_cascade',
        priority: 'critical',
        message: 'Error cascade detected across multiple domains',
        details: 'Errors in one domain are triggering errors in others'
      });
    }
    
    // Performance insights
    const perfCorrelations = correlations.filter(c => c.type === 'pattern' && 
      c.pattern?.includes('performance'));
    if (perfCorrelations.length > 0) {
      insights.push({
        type: 'performance',
        priority: 'medium',
        message: 'Performance patterns are correlated across domains',
        details: 'System-wide performance bottlenecks detected'
      });
    }
    
    return insights;
  }
  
  generateCorrelationRecommendations(correlations) {
    const recommendations = [];
    
    // High-strength correlations
    const strongCorrelations = correlations.filter(c => c.strength > 0.9);
    if (strongCorrelations.length > 0) {
      recommendations.push({
        type: 'monitoring',
        priority: 'high',
        message: 'Implement cross-domain monitoring for highly correlated systems',
        actions: [
          'Set up alerts that trigger when correlated domains show issues',
          'Create dashboard showing correlated domain health',
          'Implement circuit breaker patterns between correlated services'
        ]
      });
    }
    
    // Error correlations
    const errorCorrelations = correlations.filter(c => c.type === 'error');
    if (errorCorrelations.length > 1) {
      recommendations.push({
        type: 'error_handling',
        priority: 'high',
        message: 'Improve error isolation between correlated domains',
        actions: [
          'Implement bulkhead patterns to prevent error propagation',
          'Add retry logic with exponential backoff',
          'Consider degraded service modes for dependent systems'
        ]
      });
    }
    
    return recommendations;
  }
  
  calculateAnalysisConfidence(domainData, correlations) {
    let confidence = 0;
    let factors = 0;
    
    // Data quality factor
    const totalDataPoints = Object.values(domainData).reduce((sum, data) => 
      sum + (data.events?.length || 0) + (data.metrics?.length || 0), 0
    );
    
    if (totalDataPoints > 100) {
      confidence += 0.4;
    } else if (totalDataPoints > 50) {
      confidence += 0.2;
    }
    factors++;
    
    // Correlation strength factor
    if (correlations.length > 0) {
      const avgStrength = correlations.reduce((sum, c) => sum + c.strength, 0) / correlations.length;
      confidence += avgStrength * 0.4;
    }
    factors++;
    
    // Time range factor
    const domains = Object.keys(domainData);
    if (domains.length > 0) {
      const firstDomain = domainData[domains[0]];
      const timeSpan = this.calculateTimeSpan(firstDomain.timeline || []);
      
      if (timeSpan > 24 * 60 * 60 * 1000) { // More than 24 hours
        confidence += 0.2;
      }
    }
    factors++;
    
    return Math.min(confidence / factors, 1.0);
  }
  
  startPeriodicAnalysis() {
    this.analysisTimer = setInterval(() => {
      this.performPeriodicAnalysis();
    }, this.config.analysisInterval);
    
    this.logger.info('Periodic cross-domain analysis started', {
      interval: this.config.analysisInterval
    });
  }
  
  async performPeriodicAnalysis() {
    try {
      // Get list of active organizations
      const activeOrgs = await this.getActiveOrganizations();
      
      for (const orgId of activeOrgs) {
        await this.analyzeOrgCorrelations(orgId);
      }
      
    } catch (error) {
      this.logger.error('Periodic analysis failed:', error);
    }
  }
  
  async getActiveOrganizations() {
    try {
      // Get organizations that have had activity in the last hour
      const recentTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      
      const recentEvents = await this.store.find('analytics_events', {
        timestamp: { $gte: recentTime }
      });
      
      const activeOrgs = [...new Set(recentEvents.map(e => e.orgId))];
      return activeOrgs;
      
    } catch (error) {
      this.logger.error('Failed to get active organizations:', error);
      return [];
    }
  }
  
  async analyzeOrgCorrelations(orgId) {
    try {
      const domains = ['debugLog', 'deployment', 'flow', 'apex'];
      const analysis = await this.analyzeCorrelations(orgId, domains, '1h');
      
      // Store significant findings
      if (analysis.correlations.strong.length > 0) {
        await this.storeSignificantFindings(analysis);
      }
      
    } catch (error) {
      this.logger.warn(`Failed to analyze correlations for org ${orgId}:`, error);
    }
  }
  
  async storeSignificantFindings(analysis) {
    const findings = {
      findingId: crypto.randomUUID(),
      orgId: analysis.orgId,
      type: 'correlation_analysis',
      timestamp: new Date().toISOString(),
      severity: this.calculateFindingSeverity(analysis),
      summary: this.generateFindingSummary(analysis),
      correlations: analysis.correlations.strong,
      insights: analysis.insights,
      recommendations: analysis.recommendations
    };
    
    await this.store.insert('domain_patterns', findings);
    
    // Alert if critical findings
    if (findings.severity === 'critical') {
      await this.triggerAlert(findings);
    }
  }
  
  calculateFindingSeverity(analysis) {
    const errorCorrelations = analysis.correlations.strong.filter(c => c.type === 'error');
    
    if (errorCorrelations.length > 2) return 'critical';
    if (analysis.correlations.strong.length > 5) return 'high';
    if (analysis.correlations.strong.length > 2) return 'medium';
    return 'low';
  }
  
  generateFindingSummary(analysis) {
    const strongCount = analysis.correlations.strong.length;
    const errorCount = analysis.correlations.strong.filter(c => c.type === 'error').length;
    
    let summary = `Found ${strongCount} strong correlations across domains`;
    
    if (errorCount > 0) {
      summary += `, including ${errorCount} error correlations`;
    }
    
    return summary;
  }
  
  async triggerAlert(findings) {
    // This would integrate with alerting system
    this.logger.warn('Critical cross-domain correlation detected', {
      orgId: findings.orgId,
      severity: findings.severity,
      summary: findings.summary
    });
  }
  
  // Utility methods
  parseTimeRange(timeRange) {
    const endTime = new Date().toISOString();
    let startTime;
    
    switch (timeRange) {
      case '1h':
        startTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        break;
      case '24h':
        startTime = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        break;
      case '7d':
        startTime = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
        break;
      default:
        startTime = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    }
    
    return { startTime, endTime };
  }
  
  categorizeEventSeverity(event) {
    if (event.eventType?.includes('error') || event.eventType?.includes('failed')) {
      return 'high';
    }
    if (event.eventType?.includes('warning') || event.eventType?.includes('timeout')) {
      return 'medium';
    }
    return 'normal';
  }
  
  aggregateMetricsByMinute(metrics) {
    const metricsByMinute = new Map();
    
    for (const metric of metrics) {
      const minute = new Date(metric.timestamp);
      minute.setSeconds(0, 0);
      const minuteKey = minute.toISOString();
      
      if (!metricsByMinute.has(minuteKey)) {
        metricsByMinute.set(minuteKey, []);
      }
      
      metricsByMinute.get(minuteKey).push(metric);
    }
    
    return metricsByMinute;
  }
  
  combineSeverity(severity1, severity2) {
    const severityLevels = { normal: 1, medium: 2, high: 3, critical: 4 };
    const level1 = severityLevels[severity1] || 1;
    const level2 = severityLevels[severity2] || 1;
    
    const maxLevel = Math.max(level1, level2);
    return Object.keys(severityLevels).find(k => severityLevels[k] === maxLevel);
  }
  
  calculateTrend(values) {
    if (values.length < 2) return { slope: 0, correlation: 0 };
    
    const n = values.length;
    const indices = Array.from({ length: n }, (_, i) => i);
    
    const sumX = indices.reduce((sum, x) => sum + x, 0);
    const sumY = values.reduce((sum, y) => sum + y, 0);
    const sumXY = indices.reduce((sum, x, i) => sum + x * values[i], 0);
    const sumXX = indices.reduce((sum, x) => sum + x * x, 0);
    const sumYY = values.reduce((sum, y) => sum + y * y, 0);
    
    const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
    const correlation = (n * sumXY - sumX * sumY) / 
      Math.sqrt((n * sumXX - sumX * sumX) * (n * sumYY - sumY * sumY));
    
    return { slope, correlation: isNaN(correlation) ? 0 : correlation };
  }
  
  isErrorEvent(event) {
    return event.eventType?.includes('error') || 
           event.eventType?.includes('failed') ||
           event.data?.status === 'failed' ||
           event.data?.error;
  }
  
  isErrorMetric(metric) {
    return metric.metricName?.includes('error') ||
           metric.metricName?.includes('failed') ||
           (metric.metricName?.includes('response') && metric.value > 5000);
  }
  
  metricToSeverity(metric) {
    if (metric.metricName?.includes('error')) return 'high';
    if (metric.value > 10000) return 'medium';
    return 'normal';
  }
  
  calculateErrorImpact(errors1, errors2) {
    const totalErrors = errors1.length + errors2.length;
    const criticalErrors = [...errors1, ...errors2]
      .filter(e => e.severity === 'critical' || e.severity === 'high').length;
    
    return {
      totalErrors,
      criticalErrors,
      impactScore: totalErrors > 0 ? criticalErrors / totalErrors : 0
    };
  }
  
  calculateTimeSpan(timeline) {
    if (timeline.length < 2) return 0;
    
    const times = timeline.map(t => new Date(t.timestamp));
    const earliest = Math.min(...times);
    const latest = Math.max(...times);
    
    return latest - earliest;
  }
  
  identifyDomainPatterns(events, metrics) {
    // Simplified pattern identification
    return {
      eventFrequency: events.length,
      metricCount: metrics.length,
      hasErrors: events.some(e => this.isErrorEvent(e)),
      hasPerformanceIssues: metrics.some(m => this.isErrorMetric(m))
    };
  }
  
  detectDomainAnomalies(events, metrics) {
    // Simplified anomaly detection
    const errorRate = events.length > 0 ? 
      events.filter(e => this.isErrorEvent(e)).length / events.length : 0;
    
    return {
      highErrorRate: errorRate > 0.1,
      errorRate,
      anomalyScore: errorRate
    };
  }
  
  async logAnalysis(eventType, data) {
    if (this.batchAnalytics) {
      this.batchAnalytics.recordEvent(
        data.orgId || 'system',
        `cross_domain.${eventType}`,
        data
      );
    }
  }
  
  describeTemporalCorrelation(correlation) {
    if (correlation.lag === 0) {
      return 'Events occur simultaneously across domains';
    } else if (correlation.lag > 0) {
      return `Events in second domain lag behind first by ${Math.abs(correlation.lag / 1000)}s`;
    } else {
      return `Events in first domain lag behind second by ${Math.abs(correlation.lag / 1000)}s`;
    }
  }
  
  async shutdown() {
    this.logger.info('Shutting down CrossDomainAnalyzer');
    
    if (this.analysisTimer) {
      clearInterval(this.analysisTimer);
    }
    
    this.correlationCache.clear();
    this.patternCache.clear();
    
    this.logger.info('CrossDomainAnalyzer shutdown complete');
  }
}