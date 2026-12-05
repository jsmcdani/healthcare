/**
 * ConfidenceCalculator
 *
 * Core confidence calculation engine implementing the pluggable model system.
 * Inspired by Mount Sinai's InfEHR approach to uncertainty quantification.
 *
 * Key features:
 * - Multi-factor weighted scoring
 * - "I don't know" responses when evidence is insufficient
 * - Penalty and boost system
 * - Configurable thresholds per model
 */

import { Logger } from '../../../utils/logger.js';
import {
  ConfidenceResultSchema,
  ConfidenceModelDefinitionSchema
} from '../contracts/confidence_registry.v1.js';

export class ConfidenceCalculator {
  /**
   * Create a calculator with a specific model definition
   * @param {Object} modelDefinition - Validated model definition
   */
  constructor(modelDefinition) {
    // Validate model definition
    const validation = ConfidenceModelDefinitionSchema.safeParse(modelDefinition);
    if (!validation.success) {
      throw new Error(`Invalid model definition: ${validation.error.message}`);
    }

    this.model = validation.data;
    this.logger = new Logger('ConfidenceCalculator');
  }

  /**
   * Calculate confidence score for given context and data
   *
   * @param {Object} context - Calculation context
   * @param {Object} context.factors - Factor values keyed by source type
   * @param {Array<string>} context.conditions - Active conditions for penalty/boost evaluation
   * @param {Object} context.metadata - Additional context metadata
   * @returns {Object} Confidence result with level, value, and safety flags
   */
  calculate(context = {}) {
    const factors = context.factors || {};
    const conditions = context.conditions || [];
    const metadata = context.metadata || {};

    // 1. Check uncertainty triggers first (Mount Sinai safety feature)
    const uncertaintyCheck = this.checkUncertaintyTriggers(conditions, factors);
    if (uncertaintyCheck.triggered) {
      return this.buildResult({
        value: 0.0,
        level: 'UNCERTAIN',
        canProceed: false,
        reason: uncertaintyCheck.reason,
        safetyFlag: uncertaintyCheck.safetyFlag,
        factors: {},
        penalties: [],
        boosts: []
      });
    }

    // 2. Calculate weighted factor scores
    const { baseScore, factorBreakdown } = this.calculateFactorScores(factors);

    // 3. Apply penalties (multiplicative)
    const { score: penalizedScore, applied: appliedPenalties } =
      this.applyPenalties(baseScore, conditions);

    // 4. Apply boosts (additive, capped at 1.0)
    const { score: finalScore, applied: appliedBoosts } =
      this.applyBoosts(penalizedScore, conditions);

    // 5. Clamp final score
    const clampedScore = Math.max(0.0, Math.min(1.0, finalScore));

    // 6. Classify confidence level
    const level = this.classifyLevel(clampedScore);

    // 7. Determine if action can proceed
    const canProceed = this.canProceed(clampedScore, level);

    // 8. Build result
    return this.buildResult({
      value: clampedScore,
      level,
      canProceed,
      factors: factorBreakdown,
      penalties: appliedPenalties,
      boosts: appliedBoosts,
      safetyFlag: level === 'UNCERTAIN' ? 'I_DONT_KNOW' : null
    });
  }

  /**
   * Check if uncertainty triggers are active
   * This implements Mount Sinai's "I don't know" safety feature
   */
  checkUncertaintyTriggers(conditions, factors) {
    const triggers = this.model.uncertaintyTriggers || [];

    for (const trigger of triggers) {
      // Check if trigger condition is in active conditions
      if (conditions.includes(trigger)) {
        return {
          triggered: true,
          reason: this.getUncertaintyReason(trigger),
          safetyFlag: this.getSafetyFlagForTrigger(trigger)
        };
      }

      // Check for implicit triggers based on factor values
      if (this.checkImplicitTrigger(trigger, factors)) {
        return {
          triggered: true,
          reason: this.getUncertaintyReason(trigger),
          safetyFlag: this.getSafetyFlagForTrigger(trigger)
        };
      }
    }

    return { triggered: false };
  }

  /**
   * Check implicit triggers based on factor data
   */
  checkImplicitTrigger(trigger, factors) {
    switch (trigger) {
      case 'missing_critical_data':
        // Check if any factor source has zero/null value
        return this.model.factors.some(f =>
          f.weight > 0.2 && (factors[f.source] === 0 || factors[f.source] === null)
        );

      case 'conflicting_evidence':
        // Detected if explicitly passed or if evidence_level is very low
        // while source_reliability is high (contradictory)
        if (factors.evidence_level !== undefined && factors.source_reliability !== undefined) {
          return factors.evidence_level < 0.3 && factors.source_reliability > 0.8;
        }
        return false;

      case 'insufficient_sample_size':
        // Check if data_completeness is below threshold
        return factors.data_completeness !== undefined && factors.data_completeness < 0.2;

      case 'outdated_reference_data':
        // Check temporal relevance
        return factors.temporal_relevance !== undefined && factors.temporal_relevance < 0.3;

      default:
        return false;
    }
  }

  /**
   * Get human-readable reason for uncertainty trigger
   */
  getUncertaintyReason(trigger) {
    const reasons = {
      'missing_critical_data': 'Critical data required for this assessment is missing. Cannot provide reliable confidence.',
      'conflicting_evidence': 'Available evidence contains contradictions. Unable to determine confidence.',
      'insufficient_sample_size': 'Insufficient data available to make a reliable assessment.',
      'outdated_reference_data': 'Reference data may be outdated. Recommend refreshing sources before proceeding.'
    };
    return reasons[trigger] || `Uncertainty triggered: ${trigger}`;
  }

  /**
   * Map trigger to safety flag
   */
  getSafetyFlagForTrigger(trigger) {
    const flagMap = {
      'missing_critical_data': 'MISSING_CRITICAL',
      'conflicting_evidence': 'CONFLICTING_DATA',
      'insufficient_sample_size': 'I_DONT_KNOW',
      'outdated_reference_data': 'OUTDATED_SOURCE'
    };
    return flagMap[trigger] || 'I_DONT_KNOW';
  }

  /**
   * Calculate weighted factor scores
   */
  calculateFactorScores(factors) {
    let baseScore = 0;
    const factorBreakdown = {};
    let totalWeight = 0;

    for (const factorDef of this.model.factors) {
      // Get value from provided factors or use default
      const value = factors[factorDef.source] ?? factorDef.defaultValue;

      // Ensure value is in valid range
      const clampedValue = Math.max(0, Math.min(1, value));

      // Calculate weighted contribution
      const contribution = clampedValue * factorDef.weight;
      baseScore += contribution;
      totalWeight += factorDef.weight;

      // Store breakdown
      factorBreakdown[factorDef.id] = {
        source: factorDef.source,
        value: clampedValue,
        weight: factorDef.weight,
        contribution
      };
    }

    // Normalize if weights don't sum to 1
    if (totalWeight > 0 && Math.abs(totalWeight - 1) > 0.01) {
      baseScore = baseScore / totalWeight;
    }

    return { baseScore, factorBreakdown };
  }

  /**
   * Apply penalty multipliers
   */
  applyPenalties(score, conditions) {
    let currentScore = score;
    const applied = [];

    for (const penalty of this.model.penalties || []) {
      // Check if penalty condition is active
      if (this.evaluateCondition(penalty.condition, conditions)) {
        currentScore *= penalty.multiplier;
        applied.push({
          id: penalty.id,
          multiplier: penalty.multiplier,
          description: penalty.description
        });
      }
    }

    return { score: currentScore, applied };
  }

  /**
   * Apply boost additions
   */
  applyBoosts(score, conditions) {
    let currentScore = score;
    const applied = [];

    for (const boost of this.model.boosts || []) {
      // Check if boost condition is active
      if (this.evaluateCondition(boost.condition, conditions)) {
        currentScore += boost.additive;
        applied.push({
          id: boost.id,
          additive: boost.additive,
          description: boost.description
        });
      }
    }

    // Cap at 1.0
    return { score: Math.min(1.0, currentScore), applied };
  }

  /**
   * Evaluate a condition expression
   * Currently supports simple string matching against conditions array
   */
  evaluateCondition(condition, activeConditions) {
    // Direct match
    if (activeConditions.includes(condition)) {
      return true;
    }

    // Support for camelCase to snake_case conversion
    const snakeCase = condition.replace(/([A-Z])/g, '_$1').toLowerCase();
    if (activeConditions.includes(snakeCase)) {
      return true;
    }

    return false;
  }

  /**
   * Classify score into confidence level
   */
  classifyLevel(score) {
    const thresholds = this.model.thresholds;

    if (score >= thresholds.high) return 'HIGH';
    if (score >= thresholds.moderate) return 'MODERATE';
    if (score >= thresholds.low) return 'LOW';
    return 'UNCERTAIN';
  }

  /**
   * Determine if action can proceed based on score and level
   */
  canProceed(score, level) {
    // UNCERTAIN always blocks
    if (level === 'UNCERTAIN') return false;

    // LOW may proceed with caution
    return score >= this.model.thresholds.low;
  }

  /**
   * Build the final result object
   */
  buildResult(data) {
    const result = {
      value: Math.round(data.value * 1000) / 1000, // Round to 3 decimals
      level: data.level,
      canProceed: data.canProceed,
      safetyFlag: data.safetyFlag || null,
      modelId: this.model.modelId,
      modelVersion: this.model.modelVersion
    };

    // Include detailed breakdown if available
    if (data.factors && Object.keys(data.factors).length > 0) {
      result.factors = data.factors;
    }

    if (data.penalties && data.penalties.length > 0) {
      result.penalties = data.penalties.map(p => p.id);
      result.penaltyDetails = data.penalties;
    }

    if (data.boosts && data.boosts.length > 0) {
      result.boosts = data.boosts.map(b => b.id);
      result.boostDetails = data.boosts;
    }

    if (data.reason) {
      result.reason = data.reason;
    }

    // Validate result
    const validation = ConfidenceResultSchema.safeParse(result);
    if (!validation.success) {
      this.logger.warn('Confidence result validation warning', {
        errors: validation.error.errors
      });
    }

    return result;
  }

  /**
   * Get model information
   */
  getModelInfo() {
    return {
      modelId: this.model.modelId,
      modelVersion: this.model.modelVersion,
      name: this.model.name,
      description: this.model.description,
      domain: this.model.metadata?.domain,
      factorCount: this.model.factors.length,
      penaltyCount: this.model.penalties?.length || 0,
      boostCount: this.model.boosts?.length || 0,
      thresholds: this.model.thresholds,
      uncertaintyTriggers: this.model.uncertaintyTriggers
    };
  }

  /**
   * Explain how a score would be calculated for given context
   * Useful for debugging and transparency
   */
  explain(context = {}) {
    const factors = context.factors || {};
    const conditions = context.conditions || [];

    const explanation = {
      model: this.getModelInfo(),
      input: { factors, conditions },
      steps: []
    };

    // Step 1: Uncertainty check
    const uncertaintyCheck = this.checkUncertaintyTriggers(conditions, factors);
    explanation.steps.push({
      step: 1,
      name: 'Uncertainty Check',
      triggered: uncertaintyCheck.triggered,
      reason: uncertaintyCheck.triggered ? uncertaintyCheck.reason : 'No uncertainty triggers active'
    });

    if (uncertaintyCheck.triggered) {
      explanation.result = {
        value: 0,
        level: 'UNCERTAIN',
        reason: uncertaintyCheck.reason
      };
      return explanation;
    }

    // Step 2: Factor calculation
    const { baseScore, factorBreakdown } = this.calculateFactorScores(factors);
    explanation.steps.push({
      step: 2,
      name: 'Factor Calculation',
      baseScore,
      factors: factorBreakdown
    });

    // Step 3: Penalties
    const { score: penalizedScore, applied: appliedPenalties } =
      this.applyPenalties(baseScore, conditions);
    explanation.steps.push({
      step: 3,
      name: 'Penalties',
      scoreBefore: baseScore,
      scoreAfter: penalizedScore,
      applied: appliedPenalties
    });

    // Step 4: Boosts
    const { score: finalScore, applied: appliedBoosts } =
      this.applyBoosts(penalizedScore, conditions);
    explanation.steps.push({
      step: 4,
      name: 'Boosts',
      scoreBefore: penalizedScore,
      scoreAfter: finalScore,
      applied: appliedBoosts
    });

    // Final result
    const level = this.classifyLevel(finalScore);
    explanation.result = {
      value: Math.round(finalScore * 1000) / 1000,
      level,
      canProceed: this.canProceed(finalScore, level)
    };

    return explanation;
  }
}

export default ConfidenceCalculator;
