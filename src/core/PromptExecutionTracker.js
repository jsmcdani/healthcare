// src/core/PromptExecutionTracker.js
// Learn from your sophisticated prompt template performance
// Tracks execution patterns and optimizes for better results

import { Logger } from '../utils/logger.js';

export class PromptExecutionTracker {
  constructor() {
    this.logger = new Logger('PromptExecutionTracker');
    
    // Per-template execution history
    this.executionHistory = new Map(); // templateName -> executions[]
    this.performanceMetrics = new Map(); // templateName -> metrics
    this.optimizationSuggestions = new Map(); // templateName -> suggestions[]
    
    // Learning patterns
    this.successPatterns = new Map(); // templateName -> successful patterns
    this.failurePatterns = new Map(); // templateName -> failure patterns
    this.contextPatterns = new Map(); // templateName -> context correlations
    
    // Global metrics
    this.globalMetrics = {
      totalExecutions: 0,
      successfulExecutions: 0,
      averageExecutionTime: 0,
      averageTokenUsage: 0,
      averageSuccessRate: 0
    };
  }

  /**
   * Record execution of a prompt template
   * This is called after every template execution to learn patterns
   */
  recordExecution(templateName, execution) {
    const {
      inputs,
      outputs,
      success,
      executionTime,
      tokenUsage,
      errorMessage,
      validationResult,
      contextMetadata,
      llmMetadata = {}
    } = execution;

    const executionRecord = {
      templateName,
      timestamp: Date.now(),
      inputs: this.sanitizeInputs(inputs),
      outputs: this.sanitizeOutputs(outputs),
      success: success === true,
      executionTime: executionTime || 0,
      tokenUsage: tokenUsage || 0,
      errorMessage: errorMessage || null,
      validationResult: validationResult || null,
      contextMetadata: contextMetadata || null,
      llmMetadata: {
        model: llmMetadata.model || 'unknown',
        temperature: llmMetadata.temperature || 0,
        maxTokens: llmMetadata.maxTokens || 0,
        provider: llmMetadata.provider || 'unknown'
      }
    };

    // Store execution
    this.storeExecution(templateName, executionRecord);
    
    // Update performance metrics
    this.updatePerformanceMetrics(templateName, executionRecord);
    
    // Update global metrics
    this.updateGlobalMetrics(executionRecord);
    
    // Learn patterns
    this.updateLearningPatterns(templateName, executionRecord);
    
    // Generate optimization suggestions
    this.updateOptimizationSuggestions(templateName);

    this.logger.debug(`Execution recorded for ${templateName}`, {
      success,
      executionTime,
      tokenUsage,
      totalExecutions: this.getTemplateExecutionCount(templateName)
    });
  }

  /**
   * Store execution in history with rolling window
   */
  storeExecution(templateName, executionRecord) {
    const history = this.executionHistory.get(templateName) || [];
    history.push(executionRecord);
    
    // Keep rolling window of executions (last 500 per template)
    if (history.length > 500) {
      this.executionHistory.set(templateName, history.slice(-500));
    } else {
      this.executionHistory.set(templateName, history);
    }
  }

  /**
   * Update performance metrics for a template
   */
  updatePerformanceMetrics(templateName, execution) {
    const existing = this.performanceMetrics.get(templateName) || {
      totalExecutions: 0,
      successfulExecutions: 0,
      failedExecutions: 0,
      averageExecutionTime: 0,
      averageTokenUsage: 0,
      successRate: 0,
      recentSuccessRate: 0, // Last 50 executions
      fastestExecution: Infinity,
      slowestExecution: 0,
      mostEfficientTokenUsage: Infinity,
      leastEfficientTokenUsage: 0,
      commonErrors: new Map(),
      performanceTrend: 'stable', // 'improving', 'declining', 'stable'
      lastUpdated: Date.now()
    };

    existing.totalExecutions++;
    if (execution.success) {
      existing.successfulExecutions++;
    } else {
      existing.failedExecutions++;
      
      // Track common errors
      if (execution.errorMessage) {
        const errorCount = existing.commonErrors.get(execution.errorMessage) || 0;
        existing.commonErrors.set(execution.errorMessage, errorCount + 1);
      }
    }

    // Update running averages
    existing.averageExecutionTime = this.calculateRunningAverage(
      existing.averageExecutionTime,
      execution.executionTime,
      existing.totalExecutions
    );

    existing.averageTokenUsage = this.calculateRunningAverage(
      existing.averageTokenUsage,
      execution.tokenUsage,
      existing.totalExecutions
    );

    // Update success rate
    existing.successRate = existing.successfulExecutions / existing.totalExecutions;

    // Calculate recent success rate (last 50 executions)
    const recentExecutions = this.getRecentExecutions(templateName, 50);
    const recentSuccesses = recentExecutions.filter(e => e.success).length;
    existing.recentSuccessRate = recentExecutions.length > 0 ? recentSuccesses / recentExecutions.length : 0;

    // Update performance records
    if (execution.executionTime < existing.fastestExecution) {
      existing.fastestExecution = execution.executionTime;
    }
    if (execution.executionTime > existing.slowestExecution) {
      existing.slowestExecution = execution.executionTime;
    }
    if (execution.tokenUsage < existing.mostEfficientTokenUsage && execution.tokenUsage > 0) {
      existing.mostEfficientTokenUsage = execution.tokenUsage;
    }
    if (execution.tokenUsage > existing.leastEfficientTokenUsage) {
      existing.leastEfficientTokenUsage = execution.tokenUsage;
    }

    // Determine performance trend
    existing.performanceTrend = this.calculatePerformanceTrend(templateName);
    existing.lastUpdated = Date.now();

    this.performanceMetrics.set(templateName, existing);
  }

  /**
   * Update global performance metrics
   */
  updateGlobalMetrics(execution) {
    this.globalMetrics.totalExecutions++;
    if (execution.success) {
      this.globalMetrics.successfulExecutions++;
    }

    this.globalMetrics.averageExecutionTime = this.calculateRunningAverage(
      this.globalMetrics.averageExecutionTime,
      execution.executionTime,
      this.globalMetrics.totalExecutions
    );

    this.globalMetrics.averageTokenUsage = this.calculateRunningAverage(
      this.globalMetrics.averageTokenUsage,
      execution.tokenUsage,
      this.globalMetrics.totalExecutions
    );

    this.globalMetrics.averageSuccessRate = 
      this.globalMetrics.successfulExecutions / this.globalMetrics.totalExecutions;
  }

  /**
   * Learn patterns from successful and failed executions
   */
  updateLearningPatterns(templateName, execution) {
    // Learn from successful executions
    if (execution.success) {
      this.updateSuccessPatterns(templateName, execution);
    } else {
      this.updateFailurePatterns(templateName, execution);
    }

    // Learn context correlations
    this.updateContextPatterns(templateName, execution);
  }

  /**
   * Update patterns that lead to successful executions
   */
  updateSuccessPatterns(templateName, execution) {
    const patterns = this.successPatterns.get(templateName) || {
      commonInputPatterns: new Map(),
      optimalContextSizes: [],
      successfulModelSettings: new Map(),
      timeOfDayPatterns: new Map(),
      validationCorrelations: new Map()
    };

    // Track successful input patterns
    const inputSignature = this.createInputSignature(execution.inputs);
    const inputCount = patterns.commonInputPatterns.get(inputSignature) || 0;
    patterns.commonInputPatterns.set(inputSignature, inputCount + 1);

    // Track optimal context sizes
    if (execution.contextMetadata?.intelligentContextSize) {
      patterns.optimalContextSizes.push(execution.contextMetadata.intelligentContextSize);
      // Keep last 100 samples
      if (patterns.optimalContextSizes.length > 100) {
        patterns.optimalContextSizes = patterns.optimalContextSizes.slice(-100);
      }
    }

    // Track successful model settings
    const modelSignature = this.createModelSignature(execution.llmMetadata);
    const modelCount = patterns.successfulModelSettings.get(modelSignature) || 0;
    patterns.successfulModelSettings.set(modelSignature, modelCount + 1);

    // Track time-of-day patterns
    const hour = new Date(execution.timestamp).getHours();
    const hourCount = patterns.timeOfDayPatterns.get(hour) || 0;
    patterns.timeOfDayPatterns.set(hour, hourCount + 1);

    // Track validation correlations
    if (execution.validationResult) {
      const validationScore = this.calculateValidationScore(execution.validationResult);
      const scoreRange = Math.floor(validationScore * 10) * 10; // Round to nearest 10
      const validationCount = patterns.validationCorrelations.get(scoreRange) || 0;
      patterns.validationCorrelations.set(scoreRange, validationCount + 1);
    }

    this.successPatterns.set(templateName, patterns);
  }

  /**
   * Update patterns that lead to failed executions
   */
  updateFailurePatterns(templateName, execution) {
    const patterns = this.failurePatterns.get(templateName) || {
      commonFailureInputs: new Map(),
      problematicContextSizes: [],
      failedModelSettings: new Map(),
      errorCategories: new Map(),
      timeToFailure: []
    };

    // Track inputs that often fail
    const inputSignature = this.createInputSignature(execution.inputs);
    const inputCount = patterns.commonFailureInputs.get(inputSignature) || 0;
    patterns.commonFailureInputs.set(inputSignature, inputCount + 1);

    // Track problematic context sizes
    if (execution.contextMetadata?.intelligentContextSize) {
      patterns.problematicContextSizes.push(execution.contextMetadata.intelligentContextSize);
      if (patterns.problematicContextSizes.length > 100) {
        patterns.problematicContextSizes = patterns.problematicContextSizes.slice(-100);
      }
    }

    // Track failed model settings
    const modelSignature = this.createModelSignature(execution.llmMetadata);
    const modelCount = patterns.failedModelSettings.get(modelSignature) || 0;
    patterns.failedModelSettings.set(modelSignature, modelCount + 1);

    // Categorize errors
    if (execution.errorMessage) {
      const category = this.categorizeError(execution.errorMessage);
      const categoryCount = patterns.errorCategories.get(category) || 0;
      patterns.errorCategories.set(category, categoryCount + 1);
    }

    // Track time to failure
    patterns.timeToFailure.push(execution.executionTime);
    if (patterns.timeToFailure.length > 100) {
      patterns.timeToFailure = patterns.timeToFailure.slice(-100);
    }

    this.failurePatterns.set(templateName, patterns);
  }

  /**
   * Update context patterns to understand what context leads to better results
   */
  updateContextPatterns(templateName, execution) {
    const patterns = this.contextPatterns.get(templateName) || {
      contextTypeCorrelations: new Map(), // context type -> success rate
      contextSizeOptimization: [],
      tokenSavingsCorrelations: []
    };

    if (execution.contextMetadata) {
      const { contextSources, tokenSavingsPercent, relevanceConfidence } = execution.contextMetadata;
      
      // Track context type correlations
      if (contextSources && Array.isArray(contextSources)) {
        for (const contextType of contextSources) {
          const correlation = patterns.contextTypeCorrelations.get(contextType) || { 
            successes: 0, 
            total: 0, 
            successRate: 0 
          };
          
          correlation.total++;
          if (execution.success) {
            correlation.successes++;
          }
          correlation.successRate = correlation.successes / correlation.total;
          
          patterns.contextTypeCorrelations.set(contextType, correlation);
        }
      }

      // Track context size optimization
      if (typeof tokenSavingsPercent === 'number') {
        patterns.contextSizeOptimization.push({
          tokenSavings: tokenSavingsPercent,
          success: execution.success,
          executionTime: execution.executionTime,
          timestamp: execution.timestamp
        });

        if (patterns.contextSizeOptimization.length > 200) {
          patterns.contextSizeOptimization = patterns.contextSizeOptimization.slice(-200);
        }
      }

      // Track token savings correlations
      if (typeof tokenSavingsPercent === 'number' && typeof relevanceConfidence === 'number') {
        patterns.tokenSavingsCorrelations.push({
          tokenSavings: tokenSavingsPercent,
          confidence: relevanceConfidence,
          success: execution.success
        });

        if (patterns.tokenSavingsCorrelations.length > 100) {
          patterns.tokenSavingsCorrelations = patterns.tokenSavingsCorrelations.slice(-100);
        }
      }
    }

    this.contextPatterns.set(templateName, patterns);
  }

  /**
   * Generate optimization suggestions based on learned patterns
   */
  updateOptimizationSuggestions(templateName) {
    const executions = this.getRecentExecutions(templateName, 100);
    if (executions.length < 10) return; // Need enough data

    const suggestions = [];
    const successPatterns = this.successPatterns.get(templateName);
    const failurePatterns = this.failurePatterns.get(templateName);
    const contextPatterns = this.contextPatterns.get(templateName);
    const metrics = this.performanceMetrics.get(templateName);

    // Performance suggestions
    if (metrics) {
      if (metrics.recentSuccessRate < 0.8 && metrics.successRate > 0.8) {
        suggestions.push({
          type: 'performance_decline',
          priority: 'high',
          suggestion: 'Recent success rate has declined. Consider reviewing recent input patterns or context changes.',
          data: {
            recentSuccessRate: metrics.recentSuccessRate,
            overallSuccessRate: metrics.successRate
          }
        });
      }

      if (metrics.averageExecutionTime > 30000) { // 30 seconds
        suggestions.push({
          type: 'performance_slow',
          priority: 'medium',
          suggestion: 'Average execution time is high. Consider optimizing context size or model settings.',
          data: {
            averageExecutionTime: metrics.averageExecutionTime,
            fastestExecution: metrics.fastestExecution
          }
        });
      }
    }

    // Context optimization suggestions
    if (contextPatterns && contextPatterns.contextSizeOptimization.length > 20) {
      const avgTokenSavings = contextPatterns.contextSizeOptimization
        .reduce((sum, item) => sum + item.tokenSavings, 0) / contextPatterns.contextSizeOptimization.length;
      
      if (avgTokenSavings < 40) {
        suggestions.push({
          type: 'context_optimization',
          priority: 'medium',
          suggestion: 'Context intelligence could be more aggressive in reducing tokens.',
          data: {
            averageTokenSavings: avgTokenSavings,
            target: 60
          }
        });
      }
    }

    // Model settings suggestions
    if (successPatterns && successPatterns.successfulModelSettings.size > 0) {
      const mostSuccessfulSettings = Array.from(successPatterns.successfulModelSettings.entries())
        .sort((a, b) => b[1] - a[1])[0];
      
      suggestions.push({
        type: 'model_optimization',
        priority: 'low',
        suggestion: 'Consider using the most successful model settings more often.',
        data: {
          recommendedSettings: mostSuccessfulSettings[0],
          successCount: mostSuccessfulSettings[1]
        }
      });
    }

    // Error pattern suggestions
    if (failurePatterns && failurePatterns.errorCategories.size > 0) {
      const topError = Array.from(failurePatterns.errorCategories.entries())
        .sort((a, b) => b[1] - a[1])[0];
      
      suggestions.push({
        type: 'error_pattern',
        priority: 'high',
        suggestion: `Address the most common error category: ${topError[0]}`,
        data: {
          errorCategory: topError[0],
          occurrences: topError[1]
        }
      });
    }

    this.optimizationSuggestions.set(templateName, {
      suggestions,
      generatedAt: Date.now(),
      basedOnExecutions: executions.length
    });
  }

  /**
   * Get optimization recommendations for a template
   */
  getOptimizationRecommendations(templateName) {
    return this.optimizationSuggestions.get(templateName) || {
      suggestions: [],
      generatedAt: Date.now(),
      basedOnExecutions: 0
    };
  }

  /**
   * Get performance metrics for a template
   */
  getTemplatePerformance(templateName) {
    return this.performanceMetrics.get(templateName) || null;
  }

  /**
   * Get recent executions for analysis
   */
  getRecentExecutions(templateName, limit = 50) {
    const history = this.executionHistory.get(templateName) || [];
    return history.slice(-limit);
  }

  /**
   * Get execution count for a template
   */
  getTemplateExecutionCount(templateName) {
    const history = this.executionHistory.get(templateName) || [];
    return history.length;
  }

  /**
   * Get global performance metrics
   */
  getGlobalMetrics() {
    return {
      ...this.globalMetrics,
      totalTemplates: this.executionHistory.size,
      templatesWithSuggestions: this.optimizationSuggestions.size
    };
  }

  /**
   * Get performance comparison between templates
   */
  getTemplateComparison() {
    const comparison = [];
    
    for (const [templateName, metrics] of this.performanceMetrics) {
      comparison.push({
        templateName,
        successRate: metrics.successRate,
        recentSuccessRate: metrics.recentSuccessRate,
        averageExecutionTime: metrics.averageExecutionTime,
        averageTokenUsage: metrics.averageTokenUsage,
        totalExecutions: metrics.totalExecutions,
        performanceTrend: metrics.performanceTrend
      });
    }

    return comparison.sort((a, b) => b.successRate - a.successRate);
  }

  /**
   * Utility methods
   */
  calculateRunningAverage(currentAvg, newValue, count) {
    if (count === 1) return newValue;
    return ((currentAvg * (count - 1)) + newValue) / count;
  }

  createInputSignature(inputs) {
    // Create a signature based on input structure and key characteristics
    const keys = Object.keys(inputs || {}).sort();
    const types = keys.map(k => typeof inputs[k]);
    return `${keys.join(',')}:${types.join(',')}`;
  }

  createModelSignature(llmMetadata) {
    return `${llmMetadata.model}:${llmMetadata.temperature}:${llmMetadata.provider}`;
  }

  calculateValidationScore(validationResult) {
    if (!validationResult || typeof validationResult !== 'object') return 0;
    
    const hasErrors = validationResult.errors?.length > 0;
    const hasWarnings = validationResult.warnings?.length > 0;
    
    if (!hasErrors && !hasWarnings) return 1.0;
    if (!hasErrors && hasWarnings) return 0.8;
    if (hasErrors) return 0.4;
    return 0.0;
  }

  categorizeError(errorMessage) {
    if (!errorMessage || typeof errorMessage !== 'string') return 'unknown';
    
    const message = errorMessage.toLowerCase();
    
    if (message.includes('timeout') || message.includes('time')) return 'timeout';
    if (message.includes('token') || message.includes('limit')) return 'token_limit';
    if (message.includes('validation') || message.includes('invalid')) return 'validation';
    if (message.includes('network') || message.includes('connection')) return 'network';
    if (message.includes('auth') || message.includes('permission')) return 'authorization';
    if (message.includes('parse') || message.includes('json')) return 'parsing';
    
    return 'other';
  }

  calculatePerformanceTrend(templateName) {
    const recentExecutions = this.getRecentExecutions(templateName, 20);
    if (recentExecutions.length < 10) return 'stable';

    const firstHalf = recentExecutions.slice(0, Math.floor(recentExecutions.length / 2));
    const secondHalf = recentExecutions.slice(Math.floor(recentExecutions.length / 2));

    const firstHalfSuccessRate = firstHalf.filter(e => e.success).length / firstHalf.length;
    const secondHalfSuccessRate = secondHalf.filter(e => e.success).length / secondHalf.length;

    const difference = secondHalfSuccessRate - firstHalfSuccessRate;
    
    if (difference > 0.1) return 'improving';
    if (difference < -0.1) return 'declining';
    return 'stable';
  }

  sanitizeInputs(inputs) {
    if (!inputs || typeof inputs !== 'object') return {};
    
    const sanitized = {};
    for (const [key, value] of Object.entries(inputs)) {
      if (typeof value === 'string' && value.length > 1000) {
        sanitized[key] = `[String: ${value.length} chars]`;
      } else if (typeof value === 'object' && value !== null) {
        const jsonString = JSON.stringify(value);
        if (jsonString.length > 2000) {
          sanitized[key] = `[Object: ${jsonString.length} chars]`;
        } else {
          sanitized[key] = value;
        }
      } else {
        sanitized[key] = value;
      }
    }
    return sanitized;
  }

  sanitizeOutputs(outputs) {
    return this.sanitizeInputs(outputs); // Same logic
  }

  /**
   * Get comprehensive performance metrics for monitoring
   */
  getPerformanceMetrics() {
    const templateCount = this.performanceMetrics.size;
    const totalSuggestions = Array.from(this.optimizationSuggestions.values())
      .reduce((sum, suggestions) => sum + suggestions.length, 0);
    
    const allExecutions = Array.from(this.executionHistory.values())
      .flat();
    
    return {
      ...this.globalMetrics,
      templatesTracked: templateCount,
      totalOptimizationSuggestions: totalSuggestions,
      learningPatterns: this.successPatterns.size + this.failurePatterns.size,
      recentExecutions: allExecutions.slice(-10), // Last 10 executions
      topFailingTemplates: this.getTopFailingTemplates(),
      topSlowTemplates: this.getTopSlowTemplates(),
      overallHealthScore: this.calculateHealthScore(),
      status: 'active'
    };
  }

  /**
   * Get top failing templates
   */
  getTopFailingTemplates() {
    const templateFailures = new Map();
    
    for (const [templateName, executions] of this.executionHistory) {
      const failures = executions.filter(e => !e.success);
      if (failures.length > 0) {
        templateFailures.set(templateName, {
          failures: failures.length,
          total: executions.length,
          failureRate: (failures.length / executions.length) * 100
        });
      }
    }
    
    return Array.from(templateFailures.entries())
      .sort((a, b) => b[1].failureRate - a[1].failureRate)
      .slice(0, 5)
      .map(([name, stats]) => ({ templateName: name, ...stats }));
  }

  /**
   * Get top slow templates
   */
  getTopSlowTemplates() {
    const templateTimes = new Map();
    
    for (const [templateName, executions] of this.executionHistory) {
      const avgTime = executions.reduce((sum, e) => sum + e.executionTimeMs, 0) / executions.length;
      templateTimes.set(templateName, { averageTime: avgTime, executions: executions.length });
    }
    
    return Array.from(templateTimes.entries())
      .sort((a, b) => b[1].averageTime - a[1].averageTime)
      .slice(0, 5)
      .map(([name, stats]) => ({ templateName: name, ...stats }));
  }

  /**
   * Calculate overall health score
   */
  calculateHealthScore() {
    if (this.globalMetrics.totalExecutions === 0) return 100;
    
    const successRate = (this.globalMetrics.successfulExecutions / this.globalMetrics.totalExecutions) * 100;
    const speedScore = this.globalMetrics.averageExecutionTime < 1000 ? 100 : 
                     this.globalMetrics.averageExecutionTime < 3000 ? 75 : 50;
    
    return Math.round((successRate * 0.7) + (speedScore * 0.3));
  }

  /**
   * Get execution history for a template within a time range
   */
  async getExecutionHistory(templateName, timeRange = '24h') {
    const history = this.executionHistory.get(templateName) || [];
    
    // Parse time range
    const now = Date.now();
    const timeRangeMs = this.parseTimeRange(timeRange);
    const cutoffTime = now - timeRangeMs;
    
    // Filter by time range
    const filteredHistory = history.filter(execution => 
      execution.timestamp >= cutoffTime
    );
    
    return {
      templateName,
      timeRange,
      totalExecutions: filteredHistory.length,
      executions: filteredHistory.sort((a, b) => b.timestamp - a.timestamp) // Most recent first
    };
  }

  /**
   * Parse time range string to milliseconds
   */
  parseTimeRange(timeRange) {
    const regex = /^(\d+)([hdwm])$/;
    const match = timeRange.match(regex);
    
    if (!match) {
      // Default to 24 hours
      return 24 * 60 * 60 * 1000;
    }
    
    const value = parseInt(match[1]);
    const unit = match[2];
    
    switch (unit) {
      case 'h': return value * 60 * 60 * 1000;
      case 'd': return value * 24 * 60 * 60 * 1000;
      case 'w': return value * 7 * 24 * 60 * 60 * 1000;
      case 'm': return value * 30 * 24 * 60 * 60 * 1000;
      default: return 24 * 60 * 60 * 1000;
    }
  }

  /**
   * Reset tracking data (useful for testing)
   */
  reset() {
    this.executionHistory.clear();
    this.performanceMetrics.clear();
    this.optimizationSuggestions.clear();
    this.successPatterns.clear();
    this.failurePatterns.clear();
    this.contextPatterns.clear();
    
    this.globalMetrics = {
      totalExecutions: 0,
      successfulExecutions: 0,
      averageExecutionTime: 0,
      averageTokenUsage: 0,
      averageSuccessRate: 0
    };
  }
}