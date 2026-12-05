/**
 * Confidence Registry Contracts v1
 *
 * Zod schemas for confidence model definitions and registry index.
 * These schemas define how confidence models are structured and how
 * they're mapped to intents/modes/decisions.
 */

import { z } from 'zod';

/**
 * Factor source types - where confidence data comes from
 */
export const FactorSourceEnum = z.enum([
  'data_completeness',
  'data_quality',
  'source_reliability',
  'model_certainty',
  'evidence_level',
  'temporal_relevance'
]);

/**
 * Individual scoring factor schema
 * Each factor contributes to the weighted confidence score
 */
export const ConfidenceFactorSchema = z.object({
  id: z.string().describe('Unique identifier for this factor'),
  name: z.string().describe('Human-readable factor name'),
  weight: z.number().min(0).max(1).describe('Weight in confidence calculation (0-1)'),
  source: FactorSourceEnum.describe('Where this factor data comes from'),
  defaultValue: z.number().min(0).max(1).default(0.5)
    .describe('Default value when source data unavailable')
});

/**
 * Penalty schema - multiplicative reduction when conditions are met
 */
export const ConfidencePenaltySchema = z.object({
  id: z.string().describe('Unique identifier for this penalty'),
  condition: z.string().describe('Expression to evaluate (e.g., "missingCriticalData")'),
  multiplier: z.number().min(0).max(1)
    .describe('Multiplier applied to score when triggered (e.g., 0.7 = 30% penalty)'),
  description: z.string().describe('Human-readable description of this penalty')
});

/**
 * Boost schema - additive increase when conditions are met
 */
export const ConfidenceBoostSchema = z.object({
  id: z.string().describe('Unique identifier for this boost'),
  condition: z.string().describe('Expression to evaluate (e.g., "hasMultipleSources")'),
  additive: z.number().min(0).max(0.2)
    .describe('Value added to score when triggered (max 0.2)'),
  description: z.string().describe('Human-readable description of this boost')
});

/**
 * Threshold configuration for confidence levels
 */
export const ConfidenceThresholdsSchema = z.object({
  high: z.number().min(0).max(1).default(0.85)
    .describe('Minimum score for HIGH confidence'),
  moderate: z.number().min(0).max(1).default(0.65)
    .describe('Minimum score for MODERATE confidence'),
  low: z.number().min(0).max(1).default(0.40)
    .describe('Minimum score for LOW confidence'),
  uncertain: z.number().min(0).max(1).default(0.20)
    .describe('Below this = UNCERTAIN (Mount Sinai "I don\'t know")')
});

/**
 * Model metadata schema
 */
export const ConfidenceModelMetadataSchema = z.object({
  createdAt: z.string().datetime().describe('ISO 8601 timestamp of creation'),
  updatedAt: z.string().datetime().optional().describe('ISO 8601 timestamp of last update'),
  author: z.string().optional().describe('Who created/maintains this model'),
  domain: z.string().describe('Clinical domain (e.g., "clinical", "pharmacy", "quality")'),
  compliance: z.array(z.string()).default([])
    .describe('Compliance frameworks (e.g., ["HIPAA", "HEDIS"])')
});

/**
 * Complete Confidence Model Definition Schema
 *
 * Defines how confidence is calculated for a specific context.
 * Inspired by Mount Sinai InfEHR's approach to uncertainty quantification.
 */
export const ConfidenceModelDefinitionSchema = z.object({
  modelId: z.string().describe('Unique model identifier (e.g., "clinical_readiness_v1")'),
  modelVersion: z.string().regex(/^\d+\.\d+\.\d+$/)
    .describe('Semantic version (e.g., "1.0.0")'),
  name: z.string().describe('Human-readable model name'),
  description: z.string().optional().describe('Detailed description of model purpose'),

  // Scoring configuration
  factors: z.array(ConfidenceFactorSchema)
    .min(1)
    .describe('Factors that contribute to confidence score'),

  penalties: z.array(ConfidencePenaltySchema).default([])
    .describe('Multiplicative penalties applied when conditions met'),

  boosts: z.array(ConfidenceBoostSchema).default([])
    .describe('Additive boosts applied when conditions met'),

  // Safety thresholds (Mount Sinai "I don't know" feature)
  thresholds: ConfidenceThresholdsSchema
    .describe('Thresholds for classifying confidence levels'),

  // When to refuse confidence (return UNCERTAIN)
  uncertaintyTriggers: z.array(z.string()).default([
    'missing_critical_data',
    'conflicting_evidence',
    'insufficient_sample_size',
    'outdated_reference_data'
  ]).describe('Conditions that trigger UNCERTAIN response regardless of score'),

  metadata: ConfidenceModelMetadataSchema
});

/**
 * Registry mapping schema - maps contexts to models
 */
export const ConfidenceRegistryMappingSchema = z.object({
  intentId: z.string().optional()
    .describe('Specific intent ID to match (highest specificity)'),
  intentMode: z.string().optional()
    .describe('Intent mode to match (medium specificity)'),
  decisionType: z.string().optional()
    .describe('Decision type to match (lower specificity)'),
  modelId: z.string().describe('Model to use when this mapping matches'),
  modelVersion: z.string().describe('Version of model to use'),
  priority: z.number().default(0)
    .describe('Tiebreaker when multiple mappings match (higher = preferred)')
});

/**
 * Registry Index Schema
 *
 * Maps contexts (intent/mode/decision) to confidence models.
 * Used by selectConfidenceModel() for deterministic model selection.
 */
export const ConfidenceRegistryIndexSchema = z.object({
  registryId: z.string().describe('Unique registry identifier'),
  registryVersion: z.string().regex(/^\d+\.\d+\.\d+$/)
    .describe('Semantic version of registry'),
  defaultModelId: z.string()
    .describe('Fallback model when no mapping matches'),
  defaultModelVersion: z.string()
    .describe('Version of fallback model'),

  mappings: z.array(ConfidenceRegistryMappingSchema)
    .describe('List of context-to-model mappings')
});

/**
 * Confidence level enum for results
 */
export const ConfidenceLevelEnum = z.enum([
  'HIGH',
  'MODERATE',
  'LOW',
  'UNCERTAIN'
]);

/**
 * Safety flag enum - special conditions
 */
export const SafetyFlagEnum = z.enum([
  'I_DONT_KNOW',      // Insufficient evidence (Mount Sinai feature)
  'CONFLICTING_DATA', // Evidence contradicts itself
  'OUTDATED_SOURCE',  // Reference data may be stale
  'MISSING_CRITICAL'  // Critical data fields missing
]).nullable();

/**
 * Confidence calculation result schema
 */
export const ConfidenceResultSchema = z.object({
  value: z.number().min(0).max(1).describe('Numeric confidence score'),
  level: ConfidenceLevelEnum.describe('Classified confidence level'),
  canProceed: z.boolean().describe('Whether action can proceed with this confidence'),
  factors: z.record(z.number()).optional()
    .describe('Breakdown of individual factor scores'),
  penalties: z.array(z.string()).optional()
    .describe('Penalties that were applied'),
  boosts: z.array(z.string()).optional()
    .describe('Boosts that were applied'),
  reason: z.string().optional()
    .describe('Explanation for uncertain/low results'),
  safetyFlag: SafetyFlagEnum.describe('Special safety condition if applicable'),
  modelId: z.string().optional().describe('Model used for calculation'),
  modelVersion: z.string().optional().describe('Model version used')
});

// Type exports for TypeScript inference
export const ConfidenceModelDefinition = ConfidenceModelDefinitionSchema;
export const ConfidenceRegistryIndex = ConfidenceRegistryIndexSchema;
export const ConfidenceResult = ConfidenceResultSchema;

export default {
  ConfidenceFactorSchema,
  ConfidencePenaltySchema,
  ConfidenceBoostSchema,
  ConfidenceThresholdsSchema,
  ConfidenceModelMetadataSchema,
  ConfidenceModelDefinitionSchema,
  ConfidenceRegistryMappingSchema,
  ConfidenceRegistryIndexSchema,
  ConfidenceLevelEnum,
  SafetyFlagEnum,
  ConfidenceResultSchema,
  FactorSourceEnum
};
