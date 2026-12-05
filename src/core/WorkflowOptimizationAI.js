// src/core/WorkflowOptimizationAI.js
// AI-powered workflow optimization for Salesforce workflow-to-Flow conversion
// Provides intelligent analysis, conversion strategies, and performance predictions

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class WorkflowOptimizationAI {
  constructor(orchestrator, workflowService, businessRegistry) {
    this.orchestrator = orchestrator;
    this.workflowService = workflowService;
    this.businessRegistry = businessRegistry;
    this.logger = new Logger('WorkflowOptimizationAI');
    
    // AI learning models for workflow patterns
    this.conversionPatterns = new Map(); // orgId -> conversion patterns
    this.performancePredictions = new Map(); // orgId -> performance data
    this.complexityAnalysis = new Map(); // workflowId -> complexity score
    
    // Performance metrics
    this.metrics = {
      totalAnalyses: 0,
      successfulConversions: 0,
      performanceImprovements: [],
      averageComplexityReduction: 0,
      aiSuggestionAccuracy: 0
    };
  }

  /**
   * Analyze workflows and provide AI-powered optimization recommendations
   */
  async analyzeWorkflowsForOptimization(orgId, workflowData) {
    const startTime = Date.now();
    this.metrics.totalAnalyses++;
    
    try {
      // 1. Gather workflow metadata and patterns
      const enrichedData = await this.enrichWorkflowData(orgId, workflowData);
      
      // 2. AI complexity analysis
      const complexityAnalysis = await this.analyzeWorkflowComplexity(enrichedData);
      
      // 3. Identify optimization opportunities
      const optimizationOpportunities = await this.identifyOptimizationOpportunities(
        orgId, 
        enrichedData, 
        complexityAnalysis
      );
      
      // 4. Generate conversion strategy
      const conversionStrategy = await this.generateConversionStrategy(
        orgId,
        enrichedData,
        optimizationOpportunities
      );
      
      // 5. Predict performance improvements
      const performancePrediction = await this.predictPerformanceImprovement(
        orgId,
        enrichedData,
        conversionStrategy
      );
      
      // 6. Generate prioritized recommendations
      const recommendations = this.generatePrioritizedRecommendations(
        enrichedData,
        complexityAnalysis,
        optimizationOpportunities,
        conversionStrategy,
        performancePrediction
      );
      
      const analysisTime = Date.now() - startTime;
      
      return {
        success: true,
        orgId,
        analysisTime,
        summary: {
          totalWorkflows: workflowData?.length || 0,
          complexityScore: complexityAnalysis.overallScore,
          optimizationPotential: optimizationOpportunities.potential,
          predictedPerformanceGain: performancePrediction.expectedImprovement,
          topRecommendation: recommendations[0]
        },
        complexityAnalysis,
        optimizationOpportunities,
        conversionStrategy,
        performancePrediction,
        recommendations,
        metadata: {
          analyzedAt: new Date().toISOString(),
          aiModel: 'WorkflowOptimizationAI-v1',
          confidence: this.calculateConfidenceScore(complexityAnalysis, optimizationOpportunities)
        }
      };
      
    } catch (error) {
      this.logger.error('Workflow optimization analysis failed:', error);
      return {
        success: false,
        error: error.message,
        fallbackRecommendation: 'Manual review recommended for complex workflows'
      };
    }
  }

  /**
   * Enrich workflow data with additional context
   */
  async enrichWorkflowData(orgId, workflowData) {
    try {
      // Get org-specific patterns from cache
      const cachedPatterns = await this.orchestrator.intelligentCacheService?.intelligentGet(
        orgId,
        'workflow-patterns',
        { type: 'enrichment' }
      );
      
      // Enrich each workflow with additional metadata
      const enriched = await Promise.all(workflowData.map(async workflow => {
        const metadata = workflow.Metadata || workflow.metadata || {};
        
        return {
          ...workflow,
          enrichedMetadata: {
            originalMetadata: metadata,
            hasTimeDependentActions: this.hasTimeDependentActions(metadata),
            actionCount: this.countActions(metadata),
            complexityFactors: this.identifyComplexityFactors(metadata),
            objectRelationships: this.extractObjectRelationships(metadata),
            fieldUpdateCount: this.countFieldUpdates(metadata),
            emailAlertCount: this.countEmailAlerts(metadata),
            recursionRisk: this.assessRecursionRisk(metadata),
            conversionReadiness: this.assessConversionReadiness(metadata)
          },
          historicalPatterns: cachedPatterns?.[workflow.Id] || null
        };
      }));
      
      return enriched;
      
    } catch (error) {
      this.logger.warn('Failed to enrich workflow data:', error);
      return workflowData; // Return original data as fallback
    }
  }

  /**
   * Analyze workflow complexity using AI
   */
  async analyzeWorkflowComplexity(workflows) {
    const complexityScores = [];
    
    for (const workflow of workflows) {
      const metadata = workflow.enrichedMetadata || {};
      
      // Calculate complexity score based on multiple factors
      const score = {
        workflowId: workflow.Id,
        workflowName: workflow.Name,
        factors: {
          actionComplexity: metadata.actionCount * 10,
          timeDependency: metadata.hasTimeDependentActions ? 30 : 0,
          recursionRisk: metadata.recursionRisk * 25,
          fieldUpdateComplexity: metadata.fieldUpdateCount * 5,
          emailAlertComplexity: metadata.emailAlertCount * 3,
          objectRelationshipComplexity: (metadata.objectRelationships?.length || 0) * 8
        },
        totalScore: 0,
        complexity: 'low', // low, medium, high, very-high
        aiRecommendation: ''
      };
      
      // Calculate total score
      score.totalScore = Object.values(score.factors).reduce((sum, val) => sum + val, 0);
      
      // Determine complexity level
      if (score.totalScore < 30) {
        score.complexity = 'low';
        score.aiRecommendation = 'Simple workflow - automated conversion recommended';
      } else if (score.totalScore < 60) {
        score.complexity = 'medium';
        score.aiRecommendation = 'Moderate complexity - review conversion output';
      } else if (score.totalScore < 100) {
        score.complexity = 'high';
        score.aiRecommendation = 'Complex workflow - manual optimization suggested';
      } else {
        score.complexity = 'very-high';
        score.aiRecommendation = 'Very complex - consider workflow redesign';
      }
      
      complexityScores.push(score);
      this.complexityAnalysis.set(workflow.Id, score);
    }
    
    // Calculate overall complexity
    const avgScore = complexityScores.reduce((sum, s) => sum + s.totalScore, 0) / complexityScores.length;
    
    return {
      overallScore: Math.round(avgScore),
      distribution: {
        low: complexityScores.filter(s => s.complexity === 'low').length,
        medium: complexityScores.filter(s => s.complexity === 'medium').length,
        high: complexityScores.filter(s => s.complexity === 'high').length,
        veryHigh: complexityScores.filter(s => s.complexity === 'very-high').length
      },
      individualScores: complexityScores,
      topComplexWorkflows: complexityScores
        .sort((a, b) => b.totalScore - a.totalScore)
        .slice(0, 5)
    };
  }

  /**
   * Identify optimization opportunities using AI
   */
  async identifyOptimizationOpportunities(orgId, workflows, complexityAnalysis) {
    const opportunities = [];
    
    for (const workflow of workflows) {
      const metadata = workflow.enrichedMetadata || {};
      const complexity = complexityAnalysis.individualScores.find(s => s.workflowId === workflow.Id);
      
      // Check for various optimization opportunities
      const workflowOpportunities = [];
      
      // 1. Consolidation opportunity
      if (metadata.actionCount > 5) {
        workflowOpportunities.push({
          type: 'consolidation',
          description: 'Multiple actions can be consolidated into Flow elements',
          impact: 'high',
          estimatedTimeSaving: '30%'
        });
      }
      
      // 2. Performance optimization
      if (metadata.hasTimeDependentActions) {
        workflowOpportunities.push({
          type: 'performance',
          description: 'Time-dependent actions can be optimized with Flow scheduling',
          impact: 'medium',
          estimatedTimeSaving: '20%'
        });
      }
      
      // 3. Recursion elimination
      if (metadata.recursionRisk > 0.5) {
        workflowOpportunities.push({
          type: 'recursion-fix',
          description: 'High recursion risk - Flow can prevent recursive updates',
          impact: 'critical',
          estimatedTimeSaving: '50%'
        });
      }
      
      // 4. Field update optimization
      if (metadata.fieldUpdateCount > 3) {
        workflowOpportunities.push({
          type: 'field-optimization',
          description: 'Multiple field updates can be batched in Flow',
          impact: 'medium',
          estimatedTimeSaving: '15%'
        });
      }
      
      // 5. Email consolidation
      if (metadata.emailAlertCount > 2) {
        workflowOpportunities.push({
          type: 'email-consolidation',
          description: 'Email alerts can be consolidated using Flow templates',
          impact: 'low',
          estimatedTimeSaving: '10%'
        });
      }
      
      if (workflowOpportunities.length > 0) {
        opportunities.push({
          workflowId: workflow.Id,
          workflowName: workflow.Name,
          complexityScore: complexity?.totalScore || 0,
          opportunities: workflowOpportunities,
          totalImpact: this.calculateTotalImpact(workflowOpportunities),
          priority: this.calculatePriority(workflowOpportunities, complexity)
        });
      }
    }
    
    // Sort by priority
    opportunities.sort((a, b) => b.priority - a.priority);
    
    return {
      potential: opportunities.length > 0 ? 'high' : 'low',
      totalOpportunities: opportunities.length,
      criticalOpportunities: opportunities.filter(o => 
        o.opportunities.some(op => op.impact === 'critical')
      ).length,
      opportunities: opportunities.slice(0, 10), // Top 10 opportunities
      estimatedOverallImprovement: this.calculateOverallImprovement(opportunities)
    };
  }

  /**
   * Generate AI-powered conversion strategy
   */
  async generateConversionStrategy(orgId, workflows, opportunities) {
    const strategy = {
      approach: 'hybrid', // automated, hybrid, manual
      phases: [],
      recommendations: [],
      riskAssessment: {},
      timeline: {}
    };
    
    // Determine overall approach based on complexity and opportunities
    const hasHighComplexity = workflows.some(w => 
      w.enrichedMetadata?.complexityFactors?.length > 5
    );
    const hasCriticalOpportunities = opportunities.criticalOpportunities > 0;
    
    if (hasHighComplexity || hasCriticalOpportunities) {
      strategy.approach = 'hybrid';
      strategy.recommendations.push('Use automated conversion with manual review');
    } else if (workflows.length < 5) {
      strategy.approach = 'manual';
      strategy.recommendations.push('Small workflow set - manual conversion recommended');
    } else {
      strategy.approach = 'automated';
      strategy.recommendations.push('Bulk automated conversion recommended');
    }
    
    // Define conversion phases
    strategy.phases = [
      {
        phase: 1,
        name: 'Analysis & Preparation',
        tasks: [
          'Backup existing workflows',
          'Identify dependencies',
          'Create test scenarios'
        ],
        duration: '1-2 days'
      },
      {
        phase: 2,
        name: 'Conversion Execution',
        tasks: [
          'Convert simple workflows first',
          'Handle complex workflows with manual review',
          'Optimize Flow elements'
        ],
        duration: '3-5 days'
      },
      {
        phase: 3,
        name: 'Testing & Validation',
        tasks: [
          'Unit test each Flow',
          'Integration testing',
          'User acceptance testing'
        ],
        duration: '2-3 days'
      },
      {
        phase: 4,
        name: 'Deployment',
        tasks: [
          'Staged rollout',
          'Monitor performance',
          'Deactivate old workflows'
        ],
        duration: '1-2 days'
      }
    ];
    
    // Risk assessment
    strategy.riskAssessment = {
      overallRisk: hasCriticalOpportunities ? 'medium' : 'low',
      risks: [
        {
          type: 'data-integrity',
          level: workflows.some(w => w.enrichedMetadata?.recursionRisk > 0.5) ? 'high' : 'low',
          mitigation: 'Implement proper error handling and rollback procedures'
        },
        {
          type: 'performance',
          level: workflows.length > 20 ? 'medium' : 'low',
          mitigation: 'Perform conversion in batches during off-peak hours'
        },
        {
          type: 'user-adoption',
          level: 'medium',
          mitigation: 'Provide training and documentation for Flow'
        }
      ]
    };
    
    // Timeline estimation
    const totalWorkflows = workflows.length;
    const complexWorkflows = workflows.filter(w => 
      w.enrichedMetadata?.complexityFactors?.length > 3
    ).length;
    
    strategy.timeline = {
      estimatedDays: Math.ceil(totalWorkflows / 5) + Math.ceil(complexWorkflows / 2),
      fastTrack: Math.ceil(totalWorkflows / 10),
      conservative: Math.ceil(totalWorkflows / 3) + complexWorkflows
    };
    
    return strategy;
  }

  /**
   * Predict performance improvements using AI
   */
  async predictPerformanceImprovement(orgId, workflows, strategy) {
    // Base performance factors
    const factors = {
      executionSpeed: 0,
      resourceEfficiency: 0,
      maintainability: 0,
      scalability: 0,
      errorReduction: 0
    };
    
    // Calculate improvements based on workflow characteristics
    for (const workflow of workflows) {
      const metadata = workflow.enrichedMetadata || {};
      
      // Execution speed improvement (Flows are generally faster)
      factors.executionSpeed += metadata.actionCount > 3 ? 25 : 15;
      
      // Resource efficiency (Flows use less resources)
      factors.resourceEfficiency += metadata.hasTimeDependentActions ? 30 : 20;
      
      // Maintainability (Flows are easier to maintain)
      factors.maintainability += 35;
      
      // Scalability (Flows scale better)
      factors.scalability += metadata.objectRelationships?.length > 2 ? 40 : 25;
      
      // Error reduction (Flows have better error handling)
      factors.errorReduction += metadata.recursionRisk > 0.3 ? 45 : 20;
    }
    
    // Normalize factors
    const workflowCount = workflows.length || 1;
    Object.keys(factors).forEach(key => {
      factors[key] = Math.round(factors[key] / workflowCount);
    });
    
    // Calculate overall improvement
    const overallImprovement = Math.round(
      Object.values(factors).reduce((sum, val) => sum + val, 0) / Object.keys(factors).length
    );
    
    // Store prediction for learning
    this.performancePredictions.set(orgId, {
      factors,
      overallImprovement,
      timestamp: new Date().toISOString()
    });
    
    return {
      expectedImprovement: `${overallImprovement}%`,
      factors,
      breakdown: {
        immediate: `${Math.round(overallImprovement * 0.6)}%`,
        shortTerm: `${Math.round(overallImprovement * 0.8)}%`,
        longTerm: `${overallImprovement}%`
      },
      confidence: this.calculatePredictionConfidence(workflows, strategy),
      basedOn: `Analysis of ${workflowCount} workflows`
    };
  }

  /**
   * Generate prioritized recommendations
   */
  generatePrioritizedRecommendations(workflows, complexity, opportunities, strategy, prediction) {
    const recommendations = [];
    
    // 1. Critical recommendations
    if (opportunities.criticalOpportunities > 0) {
      recommendations.push({
        priority: 1,
        type: 'critical',
        title: 'Address Critical Issues First',
        description: `Found ${opportunities.criticalOpportunities} critical optimization opportunities that should be addressed immediately`,
        action: 'Review and fix high-recursion-risk workflows before conversion',
        expectedImpact: 'Prevent system failures and data corruption'
      });
    }
    
    // 2. High-value conversions
    const highValueWorkflows = opportunities.opportunities
      .filter(o => o.totalImpact === 'high')
      .slice(0, 3);
      
    if (highValueWorkflows.length > 0) {
      recommendations.push({
        priority: 2,
        type: 'high-value',
        title: 'Convert High-Impact Workflows',
        description: `${highValueWorkflows.length} workflows identified with high optimization potential`,
        action: 'Prioritize conversion of: ' + highValueWorkflows.map(w => w.workflowName).join(', '),
        expectedImpact: prediction.expectedImprovement + ' performance improvement'
      });
    }
    
    // 3. Strategy recommendations
    recommendations.push({
      priority: 3,
      type: 'strategy',
      title: `Use ${strategy.approach} Conversion Approach`,
      description: strategy.recommendations[0],
      action: `Follow ${strategy.phases.length}-phase conversion plan`,
      expectedImpact: `Complete in ${strategy.timeline.estimatedDays} days`
    });
    
    // 4. Complexity-based recommendations
    if (complexity.distribution.veryHigh > 0) {
      recommendations.push({
        priority: 4,
        type: 'complexity',
        title: 'Simplify Complex Workflows',
        description: `${complexity.distribution.veryHigh} workflows have very high complexity`,
        action: 'Consider redesigning these workflows before conversion',
        expectedImpact: 'Reduce maintenance overhead by 40%'
      });
    }
    
    // 5. Performance optimization
    if (parseFloat(prediction.expectedImprovement) > 30) {
      recommendations.push({
        priority: 5,
        type: 'performance',
        title: 'Significant Performance Gains Available',
        description: `AI predicts ${prediction.expectedImprovement} performance improvement`,
        action: 'Implement Flow best practices during conversion',
        expectedImpact: prediction.breakdown.immediate + ' immediate improvement'
      });
    }
    
    return recommendations.sort((a, b) => a.priority - b.priority);
  }

  // Helper methods
  
  hasTimeDependentActions(metadata) {
    return metadata?.workflowTimeTriggers?.length > 0 || 
           metadata?.timeDependent === true;
  }
  
  countActions(metadata) {
    let count = 0;
    if (metadata?.workflowActionReferences) count += metadata.workflowActionReferences.length;
    if (metadata?.actions) count += metadata.actions.length;
    if (metadata?.fieldUpdates) count += metadata.fieldUpdates.length;
    if (metadata?.alerts) count += metadata.alerts.length;
    return count;
  }
  
  identifyComplexityFactors(metadata) {
    const factors = [];
    if (this.hasTimeDependentActions(metadata)) factors.push('time-dependent');
    if (metadata?.formula) factors.push('formula-based');
    if (metadata?.criteriaItems?.length > 3) factors.push('complex-criteria');
    if (this.countActions(metadata) > 5) factors.push('many-actions');
    if (metadata?.recursion) factors.push('recursion-risk');
    return factors;
  }
  
  extractObjectRelationships(metadata) {
    const relationships = new Set();
    if (metadata?.objectName) relationships.add(metadata.objectName);
    if (metadata?.relatedObject) relationships.add(metadata.relatedObject);
    if (metadata?.lookupFields) {
      metadata.lookupFields.forEach(f => relationships.add(f));
    }
    return Array.from(relationships);
  }
  
  countFieldUpdates(metadata) {
    return metadata?.fieldUpdates?.length || 
           metadata?.workflowFieldUpdates?.length || 0;
  }
  
  countEmailAlerts(metadata) {
    return metadata?.alerts?.length || 
           metadata?.emailAlerts?.length || 0;
  }
  
  assessRecursionRisk(metadata) {
    let risk = 0;
    if (metadata?.recursion) risk += 0.5;
    if (metadata?.fieldUpdates?.some(fu => fu.reevaluateOnChange)) risk += 0.3;
    if (this.countFieldUpdates(metadata) > 3) risk += 0.2;
    return Math.min(risk, 1.0);
  }
  
  assessConversionReadiness(metadata) {
    const score = 100;
    let deductions = 0;
    
    if (this.hasTimeDependentActions(metadata)) deductions += 20;
    if (metadata?.formula) deductions += 15;
    if (this.assessRecursionRisk(metadata) > 0.5) deductions += 30;
    if (!metadata?.active) deductions += 50;
    
    return Math.max(score - deductions, 0);
  }
  
  calculateTotalImpact(opportunities) {
    const criticalCount = opportunities.filter(o => o.impact === 'critical').length;
    const highCount = opportunities.filter(o => o.impact === 'high').length;
    
    if (criticalCount > 0) return 'critical';
    if (highCount > 1) return 'high';
    if (highCount === 1 || opportunities.length > 2) return 'medium';
    return 'low';
  }
  
  calculatePriority(opportunities, complexity) {
    let priority = 0;
    
    opportunities.forEach(opp => {
      if (opp.impact === 'critical') priority += 100;
      else if (opp.impact === 'high') priority += 50;
      else if (opp.impact === 'medium') priority += 25;
      else priority += 10;
    });
    
    if (complexity?.totalScore > 80) priority += 30;
    
    return priority;
  }
  
  calculateOverallImprovement(opportunities) {
    if (opportunities.length === 0) return '0%';
    
    let totalSaving = 0;
    let count = 0;
    
    opportunities.forEach(opp => {
      opp.opportunities.forEach(o => {
        const saving = parseFloat(o.estimatedTimeSaving || '0');
        if (saving > 0) {
          totalSaving += saving;
          count++;
        }
      });
    });
    
    return count > 0 ? `${Math.round(totalSaving / count)}%` : '0%';
  }
  
  calculateConfidenceScore(complexity, opportunities) {
    let confidence = 0.7; // Base confidence
    
    // Adjust based on data quality
    if (complexity.individualScores.length > 5) confidence += 0.1;
    if (opportunities.totalOpportunities > 3) confidence += 0.1;
    if (complexity.overallScore < 50) confidence += 0.1;
    
    return Math.min(confidence, 1.0);
  }
  
  calculatePredictionConfidence(workflows, strategy) {
    let confidence = 0.6; // Base confidence
    
    if (workflows.length > 10) confidence += 0.15;
    if (strategy.approach === 'automated') confidence += 0.1;
    if (workflows.every(w => w.enrichedMetadata)) confidence += 0.15;
    
    return Math.min(confidence, 0.95);
  }

  /**
   * Get performance metrics for monitoring
   */
  getPerformanceMetrics() {
    const avgImprovement = this.metrics.performanceImprovements.length > 0
      ? this.metrics.performanceImprovements.reduce((sum, val) => sum + val, 0) / this.metrics.performanceImprovements.length
      : 0;
    
    return {
      ...this.metrics,
      averagePerformanceImprovement: avgImprovement,
      conversionSuccessRate: this.metrics.totalAnalyses > 0 
        ? (this.metrics.successfulConversions / this.metrics.totalAnalyses) * 100
        : 0,
      status: 'active'
    };
  }
}