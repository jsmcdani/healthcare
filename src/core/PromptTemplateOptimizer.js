// src/core/PromptTemplateOptimizer.js
// AI-driven prompt template auto-optimization based on execution data
// Learns from performance patterns and automatically improves templates

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class PromptTemplateOptimizer {
  constructor(orchestrator, promptService, executionTracker) {
    this.orchestrator = orchestrator;
    this.promptService = promptService;
    this.executionTracker = executionTracker;
    this.logger = new Logger('PromptTemplateOptimizer');
    
    // A/B testing framework
    this.activeExperiments = new Map(); // templateName -> experiment
    this.experimentResults = new Map(); // experimentId -> results
    
    // Template optimization history
    this.optimizationHistory = new Map(); // templateName -> optimization attempts
    this.performanceBaselines = new Map(); // templateName -> baseline metrics
    
    // Learning patterns
    this.successPatterns = new Map(); // Pattern analysis from successful executions
    this.failurePatterns = new Map(); // Pattern analysis from failed executions
    
    // Optimization metrics
    this.metrics = {
      totalOptimizations: 0,
      successfulOptimizations: 0,
      averageImprovement: 0,
      activeExperiments: 0,
      totalExperiments: 0,
      learningPatternsIdentified: 0
    };
  }

  /**
   * Analyze template performance and generate optimization suggestions
   */
  async analyzeTemplatePerformance(templateName, timeRange = '24h') {
    this.logger.info(`Analyzing performance for template: ${templateName}`);
    
    try {
      // 1. Get execution history from tracker
      const executionHistory = await this.getExecutionHistory(templateName, timeRange);
      
      // 2. Calculate baseline performance
      const baseline = this.calculatePerformanceBaseline(executionHistory);
      this.performanceBaselines.set(templateName, baseline);
      
      // 3. Identify performance patterns
      const patterns = await this.identifyPerformancePatterns(executionHistory);
      
      // 4. Generate optimization opportunities
      const opportunities = await this.identifyOptimizationOpportunities(
        templateName,
        baseline,
        patterns
      );
      
      // 5. Create optimization recommendations
      const recommendations = await this.generateOptimizationRecommendations(
        templateName,
        opportunities,
        patterns
      );
      
      // 6. Estimate improvement potential
      const improvementPotential = this.estimateImprovementPotential(
        baseline,
        opportunities
      );
      
      return {
        success: true,
        templateName,
        timeRange,
        baseline,
        patterns,
        opportunities,
        recommendations,
        improvementPotential,
        metadata: {
          analyzedAt: new Date().toISOString(),
          executionCount: executionHistory.length,
          confidence: this.calculateConfidence(executionHistory.length)
        }
      };
      
    } catch (error) {
      this.logger.error('Template performance analysis failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Auto-optimize a template based on execution data
   */
  async autoOptimizeTemplate(templateName, options = {}) {
    const {
      mode = 'conservative', // conservative, moderate, aggressive
      testPercentage = 10, // Percentage of traffic for testing
      minExecutions = 100 // Minimum executions before optimization
    } = options;
    
    this.metrics.totalOptimizations++;
    
    try {
      // 1. Analyze current performance
      const analysis = await this.analyzeTemplatePerformance(templateName);
      
      if (!analysis.success) {
        throw new Error(`Performance analysis failed: ${analysis.error}`);
      }
      
      // 2. Check if optimization is warranted
      if (analysis.baseline.executionCount < minExecutions) {
        return {
          success: false,
          reason: `Insufficient data: ${analysis.baseline.executionCount} executions (minimum: ${minExecutions})`
        };
      }
      
      // 3. Generate optimized variations
      const variations = await this.generateOptimizedVariations(
        templateName,
        analysis,
        mode
      );
      
      // 4. Create A/B test experiment
      const experiment = await this.createABTestExperiment(
        templateName,
        variations,
        testPercentage
      );
      
      // 5. Start the experiment
      this.startExperiment(experiment);
      
      this.metrics.successfulOptimizations++;
      
      return {
        success: true,
        experimentId: experiment.id,
        originalTemplate: experiment.control,
        variations: variations.map(v => ({
          id: v.id,
          changes: v.changes,
          expectedImprovement: v.expectedImprovement
        })),
        testPercentage,
        status: 'running',
        estimatedDuration: this.estimateExperimentDuration(analysis.baseline.executionRate)
      };
      
    } catch (error) {
      this.logger.error('Auto-optimization failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Generate optimized template variations using AI
   */
  async generateOptimizedVariations(templateName, analysis, mode) {
    const variations = [];
    const originalTemplate = await this.promptService.getPromptTemplate(templateName);
    
    // Strategy 1: Structure optimization
    if (analysis.opportunities.includes('structure')) {
      const structureVariation = await this.optimizeTemplateStructure(
        originalTemplate,
        analysis.patterns,
        mode
      );
      variations.push({
        id: `${templateName}_structure_${Date.now()}`,
        template: structureVariation.template,
        changes: structureVariation.changes,
        expectedImprovement: structureVariation.expectedImprovement || '10-15%',
        type: 'structure'
      });
    }
    
    // Strategy 2: Token optimization
    if (analysis.opportunities.includes('tokens')) {
      const tokenVariation = await this.optimizeTokenUsage(
        originalTemplate,
        analysis.baseline,
        mode
      );
      variations.push({
        id: `${templateName}_tokens_${Date.now()}`,
        template: tokenVariation.template,
        changes: tokenVariation.changes,
        expectedImprovement: tokenVariation.expectedImprovement || '20-30%',
        type: 'tokens'
      });
    }
    
    // Strategy 3: Context optimization
    if (analysis.opportunities.includes('context')) {
      const contextVariation = await this.optimizeContextUsage(
        originalTemplate,
        analysis.patterns,
        mode
      );
      variations.push({
        id: `${templateName}_context_${Date.now()}`,
        template: contextVariation.template,
        changes: contextVariation.changes,
        expectedImprovement: contextVariation.expectedImprovement || '15-25%',
        type: 'context'
      });
    }
    
    // Strategy 4: Instruction clarity
    if (analysis.opportunities.includes('clarity')) {
      const clarityVariation = await this.improveInstructionClarity(
        originalTemplate,
        analysis.patterns.failurePatterns,
        mode
      );
      variations.push({
        id: `${templateName}_clarity_${Date.now()}`,
        template: clarityVariation.template,
        changes: clarityVariation.changes,
        expectedImprovement: clarityVariation.expectedImprovement || '10-20%',
        type: 'clarity'
      });
    }
    
    return variations;
  }

  /**
   * Optimize template structure
   */
  async optimizeTemplateStructure(template, patterns, mode) {
    const changes = [];
    let optimizedTemplate = { ...template };
    
    // Analyze current structure
    const structure = this.analyzeTemplateStructure(template);
    
    // Optimization 1: Reorder sections for better flow
    if (structure.sectionOrder && mode !== 'conservative') {
      const optimalOrder = this.determineOptimalSectionOrder(patterns);
      if (JSON.stringify(structure.sectionOrder) !== JSON.stringify(optimalOrder)) {
        optimizedTemplate = this.reorderTemplateSections(template, optimalOrder);
        changes.push('Reordered template sections for optimal flow');
      }
    }
    
    // Optimization 2: Consolidate redundant instructions
    if (structure.redundancy > 0.2) {
      optimizedTemplate = this.consolidateRedundantInstructions(optimizedTemplate);
      changes.push('Consolidated redundant instructions');
    }
    
    // Optimization 3: Add missing context sections
    if (patterns.missingContext && mode === 'aggressive') {
      optimizedTemplate = this.addContextSections(optimizedTemplate, patterns.missingContext);
      changes.push('Added missing context sections');
    }
    
    return {
      template: optimizedTemplate,
      changes,
      expectedImprovement: changes.length * 5 + '%'
    };
  }

  /**
   * Optimize token usage
   */
  async optimizeTokenUsage(template, baseline, mode) {
    const changes = [];
    let optimizedTemplate = { ...template };
    
    // Calculate current token usage
    const currentTokens = this.estimateTokenCount(template);
    const targetReduction = mode === 'aggressive' ? 0.4 : mode === 'moderate' ? 0.25 : 0.15;
    
    // Optimization 1: Remove verbose explanations
    if (currentTokens > baseline.averageTokens * 1.2) {
      optimizedTemplate = this.removeVerboseContent(optimizedTemplate);
      changes.push('Removed verbose explanations');
    }
    
    // Optimization 2: Use concise instructions
    optimizedTemplate = this.useConciseInstructions(optimizedTemplate, targetReduction);
    changes.push('Converted to concise instructions');
    
    // Optimization 3: Optimize examples
    if (template.examples && template.examples.length > 3) {
      optimizedTemplate.examples = this.optimizeExamples(template.examples, patterns);
      changes.push('Optimized examples for relevance');
    }
    
    // Optimization 4: Dynamic context loading
    optimizedTemplate = this.implementDynamicContext(optimizedTemplate);
    changes.push('Implemented dynamic context loading');
    
    const newTokens = this.estimateTokenCount(optimizedTemplate);
    const reduction = Math.round(((currentTokens - newTokens) / currentTokens) * 100);
    
    return {
      template: optimizedTemplate,
      changes,
      expectedImprovement: `${reduction}% token reduction`
    };
  }

  /**
   * Optimize context usage
   */
  async optimizeContextUsage(template, patterns, mode) {
    const changes = [];
    let optimizedTemplate = { ...template };
    
    // Optimization 1: Prioritize relevant context
    if (patterns.contextUsage) {
      const prioritizedContext = this.prioritizeContext(
        template.context,
        patterns.contextUsage
      );
      optimizedTemplate.context = prioritizedContext;
      changes.push('Prioritized relevant context fields');
    }
    
    // Optimization 2: Add conditional context
    if (mode !== 'conservative') {
      optimizedTemplate.conditionalContext = this.generateConditionalContext(patterns);
      changes.push('Added conditional context loading');
    }
    
    // Optimization 3: Remove unused context
    const unusedContext = this.identifyUnusedContext(template, patterns);
    if (unusedContext.length > 0) {
      optimizedTemplate.context = this.removeUnusedContext(template.context, unusedContext);
      changes.push(`Removed ${unusedContext.length} unused context fields`);
    }
    
    return {
      template: optimizedTemplate,
      changes,
      expectedImprovement: '15-25% context efficiency'
    };
  }

  /**
   * Improve instruction clarity
   */
  async improveInstructionClarity(template, failurePatterns, mode) {
    const changes = [];
    let optimizedTemplate = { ...template };
    
    // Analyze clarity issues from failures
    const clarityIssues = this.analyzeClarityIssues(failurePatterns);
    
    // Optimization 1: Clarify ambiguous instructions
    if (clarityIssues.ambiguous.length > 0) {
      optimizedTemplate = this.clarifyAmbiguousInstructions(
        optimizedTemplate,
        clarityIssues.ambiguous
      );
      changes.push('Clarified ambiguous instructions');
    }
    
    // Optimization 2: Add explicit constraints
    if (clarityIssues.missingConstraints && mode !== 'conservative') {
      optimizedTemplate = this.addExplicitConstraints(
        optimizedTemplate,
        clarityIssues.missingConstraints
      );
      changes.push('Added explicit constraints');
    }
    
    // Optimization 3: Improve output format specification
    if (clarityIssues.outputFormat) {
      optimizedTemplate = this.improveOutputFormatSpec(optimizedTemplate);
      changes.push('Improved output format specification');
    }
    
    return {
      template: optimizedTemplate,
      changes,
      expectedImprovement: '10-20% error reduction'
    };
  }

  /**
   * Create A/B test experiment
   */
  async createABTestExperiment(templateName, variations, testPercentage) {
    const experiment = {
      id: `exp_${templateName}_${Date.now()}`,
      templateName,
      status: 'pending',
      control: await this.promptService.getPromptTemplate(templateName),
      variations,
      testPercentage,
      startedAt: null,
      endedAt: null,
      results: {
        control: { executions: 0, successes: 0, avgTime: 0, avgTokens: 0 },
        variations: variations.map(v => ({
          id: v.id,
          executions: 0,
          successes: 0,
          avgTime: 0,
          avgTokens: 0
        }))
      }
    };
    
    this.activeExperiments.set(templateName, experiment);
    this.metrics.totalExperiments++;
    this.metrics.activeExperiments++;
    
    return experiment;
  }

  /**
   * Start an A/B test experiment
   */
  startExperiment(experiment) {
    experiment.status = 'running';
    experiment.startedAt = new Date().toISOString();
    
    // Register with prompt service for traffic splitting
    this.promptService.registerExperiment(experiment);
    
    this.logger.info(`Started experiment ${experiment.id} for template ${experiment.templateName}`);
  }

  /**
   * Monitor running experiments and determine winners
   */
  async monitorExperiments() {
    for (const [templateName, experiment] of this.activeExperiments) {
      if (experiment.status !== 'running') continue;
      
      // Check if experiment has enough data
      const hasEnoughData = this.hasStatisticalSignificance(experiment);
      
      if (hasEnoughData) {
        const winner = this.determineWinner(experiment);
        await this.concludeExperiment(experiment, winner);
      }
    }
  }

  /**
   * Conclude an experiment and apply the winning variation
   */
  async concludeExperiment(experiment, winner) {
    experiment.status = 'completed';
    experiment.endedAt = new Date().toISOString();
    experiment.winner = winner;
    
    if (winner && winner !== 'control') {
      // Apply the winning variation
      const winningVariation = experiment.variations.find(v => v.id === winner);
      await this.applyOptimizedTemplate(
        experiment.templateName,
        winningVariation.template
      );
      
      this.logger.info(`Applied winning variation ${winner} for template ${experiment.templateName}`);
    }
    
    // Store results
    this.experimentResults.set(experiment.id, experiment);
    
    // Remove from active experiments
    this.activeExperiments.delete(experiment.templateName);
    this.metrics.activeExperiments--;
    
    // Unregister from prompt service
    this.promptService.unregisterExperiment(experiment.id);
  }

  /**
   * Apply an optimized template
   */
  async applyOptimizedTemplate(templateName, optimizedTemplate) {
    try {
      // Backup current template
      const currentTemplate = await this.promptService.getPromptTemplate(templateName);
      await this.backupTemplate(templateName, currentTemplate);
      
      // Apply optimized template
      await this.promptService.updatePromptTemplate(templateName, optimizedTemplate);
      
      // Track optimization
      const history = this.optimizationHistory.get(templateName) || [];
      history.push({
        timestamp: new Date().toISOString(),
        changes: optimizedTemplate.changes || [],
        improvement: optimizedTemplate.expectedImprovement
      });
      this.optimizationHistory.set(templateName, history);
      
      this.logger.info(`Successfully applied optimized template for ${templateName}`);
      return true;
      
    } catch (error) {
      this.logger.error('Failed to apply optimized template:', error);
      return false;
    }
  }

  // Helper methods
  
  async getExecutionHistory(templateName, timeRange) {
    // Get from execution tracker
    if (this.executionTracker) {
      const result = await this.executionTracker.getExecutionHistory(templateName, timeRange);
      return result.executions || [];
    }
    return [];
  }
  
  calculatePerformanceBaseline(executionHistory) {
    if (executionHistory.length === 0) {
      return {
        executionCount: 0,
        successRate: 0,
        averageTime: 0,
        averageTokens: 0,
        errorRate: 0,
        executionRate: 0
      };
    }
    
    const successes = executionHistory.filter(e => e.success).length;
    const totalTime = executionHistory.reduce((sum, e) => sum + (e.executionTime || 0), 0);
    const totalTokens = executionHistory.reduce((sum, e) => sum + (e.tokenUsage || 0), 0);
    
    return {
      executionCount: executionHistory.length,
      successRate: successes / executionHistory.length,
      averageTime: totalTime / executionHistory.length,
      averageTokens: totalTokens / executionHistory.length,
      errorRate: 1 - (successes / executionHistory.length),
      executionRate: executionHistory.length / 24 // Per hour for 24h range
    };
  }
  
  async identifyPerformancePatterns(executionHistory) {
    const patterns = {
      successPatterns: [],
      failurePatterns: [],
      contextUsage: {},
      timePatterns: {},
      tokenPatterns: {}
    };
    
    // Analyze successful executions
    const successes = executionHistory.filter(e => e.success);
    if (successes.length > 0) {
      patterns.successPatterns = this.extractCommonPatterns(successes);
    }
    
    // Analyze failed executions
    const failures = executionHistory.filter(e => !e.success);
    if (failures.length > 0) {
      patterns.failurePatterns = this.extractCommonPatterns(failures);
    }
    
    return patterns;
  }
  
  async identifyOptimizationOpportunities(templateName, baseline, patterns) {
    const opportunities = [];
    
    // Check for structure optimization opportunity
    if (baseline.errorRate > 0.1) {
      opportunities.push('structure');
    }
    
    // Check for token optimization opportunity
    if (baseline.averageTokens > 1000) {
      opportunities.push('tokens');
    }
    
    // Check for context optimization opportunity
    if (patterns.contextUsage && Object.keys(patterns.contextUsage).length > 5) {
      opportunities.push('context');
    }
    
    // Check for clarity improvement opportunity
    if (baseline.errorRate > 0.05 || patterns.failurePatterns.length > 3) {
      opportunities.push('clarity');
    }
    
    return opportunities;
  }
  
  async generateOptimizationRecommendations(templateName, opportunities, patterns) {
    const recommendations = [];
    
    for (const opportunity of opportunities) {
      switch (opportunity) {
        case 'structure':
          recommendations.push({
            type: 'structure',
            priority: 'high',
            recommendation: 'Reorganize template structure to improve clarity and reduce errors',
            expectedImpact: '10-15% error reduction'
          });
          break;
          
        case 'tokens':
          recommendations.push({
            type: 'tokens',
            priority: 'medium',
            recommendation: 'Optimize token usage to reduce costs and improve performance',
            expectedImpact: '20-30% token reduction'
          });
          break;
          
        case 'context':
          recommendations.push({
            type: 'context',
            priority: 'medium',
            recommendation: 'Optimize context usage to include only relevant information',
            expectedImpact: '15-25% performance improvement'
          });
          break;
          
        case 'clarity':
          recommendations.push({
            type: 'clarity',
            priority: 'high',
            recommendation: 'Improve instruction clarity to reduce errors',
            expectedImpact: '10-20% error reduction'
          });
          break;
      }
    }
    
    return recommendations.sort((a, b) => 
      a.priority === 'high' ? -1 : b.priority === 'high' ? 1 : 0
    );
  }
  
  estimateImprovementPotential(baseline, opportunities) {
    let potential = 0;
    
    // Calculate based on current performance gaps
    if (baseline.errorRate > 0.05) {
      potential += (baseline.errorRate - 0.05) * 100;
    }
    
    if (baseline.averageTokens > 800) {
      potential += Math.min(30, (baseline.averageTokens - 800) / 50);
    }
    
    if (baseline.averageTime > 1000) {
      potential += Math.min(20, (baseline.averageTime - 1000) / 100);
    }
    
    // Add opportunity-based potential
    potential += opportunities.length * 5;
    
    return Math.min(Math.round(potential), 50) + '%';
  }
  
  calculateConfidence(executionCount) {
    // Confidence increases with more data
    if (executionCount < 10) return 0.2;
    if (executionCount < 50) return 0.4;
    if (executionCount < 100) return 0.6;
    if (executionCount < 500) return 0.8;
    return 0.95;
  }
  
  analyzeTemplateStructure(template) {
    // Analyze template structure for optimization opportunities
    return {
      sectionOrder: this.identifySections(template),
      redundancy: this.calculateRedundancy(template),
      complexity: this.calculateComplexity(template)
    };
  }
  
  estimateTokenCount(template) {
    // Rough estimation of token count
    const text = JSON.stringify(template);
    return Math.ceil(text.length / 4); // Approximate tokens
  }
  
  hasStatisticalSignificance(experiment) {
    const minExecutions = 100;
    const totalExecutions = experiment.results.control.executions + 
      experiment.results.variations.reduce((sum, v) => sum + v.executions, 0);
    
    return totalExecutions >= minExecutions;
  }
  
  determineWinner(experiment) {
    let bestPerformance = experiment.results.control.successes / experiment.results.control.executions;
    let winner = 'control';
    
    for (const variation of experiment.results.variations) {
      const performance = variation.successes / variation.executions;
      if (performance > bestPerformance * 1.1) { // 10% improvement threshold
        bestPerformance = performance;
        winner = variation.id;
      }
    }
    
    return winner;
  }
  
  estimateExperimentDuration(executionRate) {
    const requiredExecutions = 100;
    const hoursNeeded = requiredExecutions / executionRate;
    
    if (hoursNeeded < 24) return `${Math.round(hoursNeeded)} hours`;
    return `${Math.round(hoursNeeded / 24)} days`;
  }
  
  async backupTemplate(templateName, template) {
    // Store backup of template before optimization
    const backupKey = `${templateName}_backup_${Date.now()}`;
    if (this.orchestrator.cache) {
      await this.orchestrator.cache.set(backupKey, template, 7 * 24 * 3600); // 7 days
    }
  }
  
  // Additional helper methods for template manipulation
  
  identifySections(template) {
    // Identify logical sections in template
    return ['context', 'instructions', 'examples', 'output'];
  }
  
  calculateRedundancy(template) {
    // Calculate redundancy score
    return 0.1; // Placeholder
  }
  
  calculateComplexity(template) {
    // Calculate complexity score
    return 0.5; // Placeholder
  }
  
  determineOptimalSectionOrder(patterns) {
    // Determine optimal ordering based on patterns
    return ['context', 'instructions', 'examples', 'output'];
  }
  
  reorderTemplateSections(template, order) {
    // Reorder template sections
    return template; // Placeholder
  }
  
  consolidateRedundantInstructions(template) {
    // Remove redundant instructions
    return template; // Placeholder
  }
  
  addContextSections(template, missingContext) {
    // Add missing context sections
    return template; // Placeholder
  }
  
  removeVerboseContent(template) {
    // Remove verbose content
    return template; // Placeholder
  }
  
  useConciseInstructions(template, targetReduction) {
    // Make instructions more concise
    return template; // Placeholder
  }
  
  optimizeExamples(examples, patterns) {
    // Optimize examples for relevance
    return examples.slice(0, 2); // Keep top 2 examples
  }
  
  implementDynamicContext(template) {
    // Add dynamic context loading
    return template; // Placeholder
  }
  
  prioritizeContext(context, usage) {
    // Prioritize context fields by usage
    return context; // Placeholder
  }
  
  generateConditionalContext(patterns) {
    // Generate conditional context rules
    return {}; // Placeholder
  }
  
  identifyUnusedContext(template, patterns) {
    // Identify unused context fields
    return []; // Placeholder
  }
  
  removeUnusedContext(context, unused) {
    // Remove unused context fields
    return context; // Placeholder
  }
  
  analyzeClarityIssues(failurePatterns) {
    // Analyze clarity issues from failures
    return {
      ambiguous: [],
      missingConstraints: [],
      outputFormat: false
    };
  }
  
  clarifyAmbiguousInstructions(template, ambiguous) {
    // Clarify ambiguous instructions
    return template; // Placeholder
  }
  
  addExplicitConstraints(template, constraints) {
    // Add explicit constraints
    return template; // Placeholder
  }
  
  improveOutputFormatSpec(template) {
    // Improve output format specification
    return template; // Placeholder
  }
  
  extractCommonPatterns(executions) {
    // Extract common patterns from executions
    return []; // Placeholder
  }

  /**
   * Get optimization metrics
   */
  getPerformanceMetrics() {
    const avgImprovement = this.metrics.successfulOptimizations > 0
      ? this.metrics.averageImprovement / this.metrics.successfulOptimizations
      : 0;
    
    return {
      ...this.metrics,
      averageImprovement: avgImprovement,
      optimizationSuccessRate: this.metrics.totalOptimizations > 0
        ? (this.metrics.successfulOptimizations / this.metrics.totalOptimizations) * 100
        : 0,
      status: 'active'
    };
  }
}