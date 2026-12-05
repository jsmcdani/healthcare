// src/mcp/tools/analytics-tools.js
import { Logger } from '../../utils/logger.js';
import { AnalyticsError } from '../../utils/errors.js';

export class AnalyticsTools {
  constructor(server) {
    this.server = server;
    this.logger = new Logger('AnalyticsTools');
    this.registerTools();
  }
  
  registerTools() {
    // Request Analytics Tool
    this.server.registerTool({
      name: 'analytics_request_metrics',
      description: 'Get request analytics and performance metrics',
      inputSchema: {
        type: 'object',
        properties: {
          timeRange: {
            type: 'string',
            enum: ['1h', '24h', '7d', '30d'],
            description: 'Time range for metrics',
            default: '24h'
          },
          orgId: {
            type: 'string',
            description: 'Organization ID filter'
          },
          endpoint: {
            type: 'string',
            description: 'Specific endpoint filter'
          },
          groupBy: {
            type: 'string',
            enum: ['hour', 'day', 'endpoint', 'org', 'user'],
            description: 'How to group the metrics',
            default: 'hour'
          }
        }
      },
      handler: async (params, context) => {
        const { timeRange = '24h', orgId, endpoint, groupBy = 'hour' } = params;
        const { store, userCache } = context;
        
        if (!store) {
          throw new AnalyticsError('Analytics store not available');
        }
        
        try {
          const metrics = await this.getRequestMetrics(store, {
            timeRange,
            orgId,
            endpoint,
            groupBy
          });
          
          return {
            success: true,
            metrics,
            timeRange,
            groupBy,
            generatedAt: new Date().toISOString()
          };
        } catch (error) {
          throw new AnalyticsError(`Failed to get request metrics: ${error.message}`);
        }
      }
    });
    
    // Performance Analytics Tool
    this.server.registerTool({
      name: 'analytics_performance',
      description: 'Get performance analytics including response times and error rates',
      inputSchema: {
        type: 'object',
        properties: {
          timeRange: {
            type: 'string',
            enum: ['1h', '24h', '7d', '30d'],
            default: '24h'
          },
          orgId: {
            type: 'string',
            description: 'Organization ID filter'
          },
          includePercentiles: {
            type: 'boolean',
            description: 'Include response time percentiles',
            default: true
          }
        }
      },
      handler: async (params, context) => {
        const { timeRange = '24h', orgId, includePercentiles = true } = params;
        const { store } = context;
        
        if (!store) {
          throw new AnalyticsError('Analytics store not available');
        }
        
        try {
          const performance = await this.getPerformanceMetrics(store, {
            timeRange,
            orgId,
            includePercentiles
          });
          
          return {
            success: true,
            performance,
            timeRange,
            generatedAt: new Date().toISOString()
          };
        } catch (error) {
          throw new AnalyticsError(`Failed to get performance metrics: ${error.message}`);
        }
      }
    });
    
    // Salesforce Usage Analytics Tool
    this.server.registerTool({
      name: 'analytics_salesforce_usage',
      description: 'Get Salesforce API usage analytics',
      inputSchema: {
        type: 'object',
        properties: {
          timeRange: {
            type: 'string',
            enum: ['1h', '24h', '7d', '30d'],
            default: '24h'
          },
          orgId: {
            type: 'string',
            description: 'Organization ID filter'
          },
          apiType: {
            type: 'string',
            enum: ['query', 'create', 'update', 'describe'],
            description: 'Specific API type filter'
          }
        }
      },
      handler: async (params, context) => {
        const { timeRange = '24h', orgId, apiType } = params;
        const { store } = context;
        
        if (!store) {
          throw new AnalyticsError('Analytics store not available');
        }
        
        try {
          const salesforceUsage = await this.getSalesforceUsageMetrics(store, {
            timeRange,
            orgId,
            apiType
          });
          
          return {
            success: true,
            salesforceUsage,
            timeRange,
            generatedAt: new Date().toISOString()
          };
        } catch (error) {
          throw new AnalyticsError(`Failed to get Salesforce usage metrics: ${error.message}`);
        }
      }
    });
    
    // Cache Analytics Tool
    this.server.registerTool({
      name: 'analytics_cache_performance',
      description: 'Get cache hit rates and performance metrics',
      inputSchema: {
        type: 'object',
        properties: {
          timeRange: {
            type: 'string',
            enum: ['1h', '24h', '7d', '30d'],
            default: '24h'
          },
          orgId: {
            type: 'string',
            description: 'Organization ID filter'
          },
          cacheType: {
            type: 'string',
            enum: ['user', 'org', 'salesforce'],
            description: 'Cache type filter'
          }
        }
      },
      handler: async (params, context) => {
        const { timeRange = '24h', orgId, cacheType } = params;
        const { store, cache } = context;
        
        if (!store) {
          throw new AnalyticsError('Analytics store not available');
        }
        
        try {
          const cacheMetrics = await this.getCacheMetrics(store, cache, {
            timeRange,
            orgId,
            cacheType
          });
          
          return {
            success: true,
            cacheMetrics,
            timeRange,
            generatedAt: new Date().toISOString()
          };
        } catch (error) {
          throw new AnalyticsError(`Failed to get cache metrics: ${error.message}`);
        }
      }
    });
    
    // Generate Analytics Report Tool
    this.server.registerTool({
      name: 'analytics_generate_report',
      description: 'Generate comprehensive analytics report',
      inputSchema: {
        type: 'object',
        properties: {
          reportType: {
            type: 'string',
            enum: ['executive', 'technical', 'performance', 'usage'],
            description: 'Type of report to generate',
            default: 'executive'
          },
          timeRange: {
            type: 'string',
            enum: ['1h', '24h', '7d', '30d'],
            default: '24h'
          },
          orgId: {
            type: 'string',
            description: 'Organization ID filter'
          },
          includeRecommendations: {
            type: 'boolean',
            description: 'Include optimization recommendations',
            default: true
          }
        }
      },
      handler: async (params, context) => {
        const { 
          reportType = 'executive', 
          timeRange = '24h', 
          orgId, 
          includeRecommendations = true 
        } = params;
        const { store, cache } = context;
        
        if (!store) {
          throw new AnalyticsError('Analytics store not available');
        }
        
        try {
          const report = await this.generateAnalyticsReport(store, cache, {
            reportType,
            timeRange,
            orgId,
            includeRecommendations
          });
          
          return {
            success: true,
            report,
            reportType,
            timeRange,
            generatedAt: new Date().toISOString()
          };
        } catch (error) {
          throw new AnalyticsError(`Failed to generate report: ${error.message}`);
        }
      }
    });
  }
  
  async getRequestMetrics(store, options) {
    const { timeRange, orgId, endpoint, groupBy } = options;
    
    // Build query filters
    const filters = this.buildTimeFilter(timeRange);
    if (orgId) filters.orgId = orgId;
    if (endpoint) filters.endpoint = endpoint;
    
    // Query request logs
    const requests = await store.query('request_logs', filters);
    
    // Group and aggregate data
    const grouped = this.groupData(requests, groupBy);
    
    return {
      totalRequests: requests.length,
      successRate: this.calculateSuccessRate(requests),
      averageResponseTime: this.calculateAverage(requests, 'duration'),
      requestsByTime: grouped,
      topEndpoints: this.getTopEndpoints(requests),
      errorBreakdown: this.getErrorBreakdown(requests)
    };
  }
  
  async getPerformanceMetrics(store, options) {
    const { timeRange, orgId, includePercentiles } = options;
    
    const filters = this.buildTimeFilter(timeRange);
    if (orgId) filters.orgId = orgId;
    
    const requests = await store.query('request_logs', filters);
    const durations = requests.map(r => r.duration).filter(d => d != null);
    
    const metrics = {
      totalRequests: requests.length,
      averageResponseTime: this.calculateAverage(requests, 'duration'),
      medianResponseTime: this.calculateMedian(durations),
      errorRate: this.calculateErrorRate(requests),
      slowestRequests: this.getSlowestRequests(requests, 10)
    };
    
    if (includePercentiles) {
      metrics.percentiles = {
        p50: this.calculatePercentile(durations, 50),
        p90: this.calculatePercentile(durations, 90),
        p95: this.calculatePercentile(durations, 95),
        p99: this.calculatePercentile(durations, 99)
      };
    }
    
    return metrics;
  }
  
  async getSalesforceUsageMetrics(store, options) {
    const { timeRange, orgId, apiType } = options;
    
    const filters = this.buildTimeFilter(timeRange);
    filters.collection = 'salesforce_queries';
    if (orgId) filters.orgId = orgId;
    
    const queries = await store.query('salesforce_queries', filters);
    
    return {
      totalQueries: queries.length,
      uniqueOrgs: new Set(queries.map(q => q.orgId)).size,
      cacheHitRate: this.calculateCacheHitRate(queries),
      avgRecordsPerQuery: this.calculateAverage(queries, 'recordCount'),
      topQueryTypes: this.getTopQueryTypes(queries),
      apiUsageByOrg: this.groupBy(queries, 'orgId'),
      queryComplexity: this.analyzeQueryComplexity(queries)
    };
  }
  
  async getCacheMetrics(store, cache, options) {
    const { timeRange, orgId, cacheType } = options;
    
    // Get cache statistics from Redis
    const cacheStats = await cache.info();
    const hitRate = cacheStats.keyspace_hits / (cacheStats.keyspace_hits + cacheStats.keyspace_misses);
    
    // Get cache usage from logs
    const filters = this.buildTimeFilter(timeRange);
    filters.cacheOperation = { $exists: true };
    if (orgId) filters.orgId = orgId;
    if (cacheType) filters.cacheType = cacheType;
    
    const cacheOps = await store.query('cache_operations', filters);
    
    return {
      overallHitRate: hitRate,
      totalOperations: cacheOps.length,
      hitsByType: this.groupBy(cacheOps.filter(op => op.hit), 'cacheType'),
      missesByType: this.groupBy(cacheOps.filter(op => !op.hit), 'cacheType'),
      averageRetrievalTime: this.calculateAverage(cacheOps, 'duration'),
      mostAccessedKeys: this.getTopCacheKeys(cacheOps),
      cacheSize: cacheStats.used_memory_human
    };
  }
  
  async generateAnalyticsReport(store, cache, options) {
    const { reportType, timeRange, orgId, includeRecommendations } = options;
    
    // Gather all metrics
    const [requestMetrics, performanceMetrics, salesforceMetrics, cacheMetrics] = await Promise.all([
      this.getRequestMetrics(store, { timeRange, orgId }),
      this.getPerformanceMetrics(store, { timeRange, orgId, includePercentiles: true }),
      this.getSalesforceUsageMetrics(store, { timeRange, orgId }),
      this.getCacheMetrics(store, cache, { timeRange, orgId })
    ]);
    
    const report = {
      summary: this.generateSummary(requestMetrics, performanceMetrics, salesforceMetrics),
      details: {
        requests: requestMetrics,
        performance: performanceMetrics,
        salesforce: salesforceMetrics,
        cache: cacheMetrics
      }
    };
    
    if (includeRecommendations) {
      report.recommendations = this.generateRecommendations(
        requestMetrics, 
        performanceMetrics, 
        salesforceMetrics, 
        cacheMetrics
      );
    }
    
    // Format report based on type
    switch (reportType) {
      case 'executive':
        return this.formatExecutiveReport(report);
      case 'technical':
        return this.formatTechnicalReport(report);
      case 'performance':
        return this.formatPerformanceReport(report);
      case 'usage':
        return this.formatUsageReport(report);
      default:
        return report;
    }
  }
  
  // Utility methods
  buildTimeFilter(timeRange) {
    const now = new Date();
    const timeMap = {
      '1h': 1 * 60 * 60 * 1000,
      '24h': 24 * 60 * 60 * 1000,
      '7d': 7 * 24 * 60 * 60 * 1000,
      '30d': 30 * 24 * 60 * 60 * 1000
    };
    
    const start = new Date(now.getTime() - timeMap[timeRange]);
    
    return {
      timestamp: {
        $gte: start.toISOString(),
        $lte: now.toISOString()
      }
    };
  }
  
  groupData(data, groupBy) {
    const grouped = {};
    
    data.forEach(item => {
      let key;
      const date = new Date(item.timestamp);
      
      switch (groupBy) {
        case 'hour':
          key = date.toISOString().substring(0, 13) + ':00:00.000Z';
          break;
        case 'day':
          key = date.toISOString().substring(0, 10);
          break;
        case 'endpoint':
          key = item.endpoint || 'unknown';
          break;
        case 'org':
          key = item.orgId || 'unknown';
          break;
        case 'user':
          key = item.userId || 'anonymous';
          break;
        default:
          key = 'all';
      }
      
      if (!grouped[key]) {
        grouped[key] = [];
      }
      grouped[key].push(item);
    });
    
    return grouped;
  }
  
  calculateSuccessRate(requests) {
    const successful = requests.filter(r => r.statusCode < 400).length;
    return requests.length > 0 ? (successful / requests.length) * 100 : 0;
  }
  
  calculateErrorRate(requests) {
    const errors = requests.filter(r => r.statusCode >= 400).length;
    return requests.length > 0 ? (errors / requests.length) * 100 : 0;
  }
  
  calculateAverage(data, field) {
    const values = data.map(item => item[field]).filter(v => v != null);
    return values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  }
  
  calculateMedian(values) {
    if (values.length === 0) return 0;
    const sorted = values.sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }
  
  calculatePercentile(values, percentile) {
    if (values.length === 0) return 0;
    const sorted = values.sort((a, b) => a - b);
    const index = Math.ceil((percentile / 100) * sorted.length) - 1;
    return sorted[index];
  }
  
  generateRecommendations(requestMetrics, performanceMetrics, salesforceMetrics, cacheMetrics) {
    const recommendations = [];
    
    // Performance recommendations
    if (performanceMetrics.percentiles.p95 > 5000) {
      recommendations.push({
        type: 'performance',
        priority: 'high',
        title: 'High Response Times Detected',
        description: '95th percentile response time exceeds 5 seconds',
        action: 'Review slow endpoints and consider caching or optimization'
      });
    }
    
    // Cache recommendations
    if (cacheMetrics.overallHitRate < 0.7) {
      recommendations.push({
        type: 'cache',
        priority: 'medium',
        title: 'Low Cache Hit Rate',
        description: `Cache hit rate is ${(cacheMetrics.overallHitRate * 100).toFixed(1)}%`,
        action: 'Review caching strategy and TTL settings'
      });
    }
    
    // Salesforce recommendations
    if (salesforceMetrics.cacheHitRate < 0.5) {
      recommendations.push({
        type: 'salesforce',
        priority: 'medium',
        title: 'Salesforce Query Optimization',
        description: 'Low cache hit rate for Salesforce queries',
        action: 'Implement better query caching and optimize SOQL queries'
      });
    }
    
    return recommendations;
  }
  
  formatExecutiveReport(report) {
    return {
      type: 'executive',
      summary: {
        totalRequests: report.details.requests.totalRequests,
        successRate: `${report.details.requests.successRate.toFixed(1)}%`,
        averageResponseTime: `${report.details.performance.averageResponseTime.toFixed(0)}ms`,
        cacheEfficiency: `${(report.details.cache.overallHitRate * 100).toFixed(1)}%`
      },
      highlights: [
        `Processed ${report.details.requests.totalRequests.toLocaleString()} requests`,
        `${report.details.requests.successRate.toFixed(1)}% success rate`,
        `${report.details.salesforce.uniqueOrgs} active organizations`
      ],
      recommendations: report.recommendations || []
    };
  }
}