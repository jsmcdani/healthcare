/**
 * Healthcare Confidence Model Module
 *
 * Pluggable confidence model system inspired by Mount Sinai's InfEHR approach.
 *
 * Features:
 * - Deterministic model selection based on intent/mode/decision type
 * - Governed publishing workflow (DRAFT → PROPOSED → APPROVED → PUBLISHED)
 * - Graph database registry for model definitions and mappings
 * - "I don't know" safety feature - models can express uncertainty
 *
 * @module healthcare/confidence
 */

// Contracts
export {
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
} from './contracts/confidence_registry.v1.js';

export {
  EvidenceRefSchema,
  GovernanceStatusEnum,
  ConfidencePackGovernanceSchema,
  ConfidencePackAuditTraceSchema,
  ConfidencePackContentSchema,
  ConfidenceModelPackEnvelopeSchema,
  createConfidencePackEnvelope,
  validatePackEnvelope
} from './contracts/confidence_pack.v1.js';

// Core
export { ConfidenceCalculator } from './core/ConfidenceCalculator.js';
export {
  selectConfidenceModelKey,
  validateRegistryIndex,
  explainModelSelection,
  SPECIFICITY_WEIGHTS,
  HARDCODED_FALLBACK
} from './core/selectConfidenceModel.js';

// Storage
export { ConfidenceGraphStore } from './storage/ConfidenceGraphStore.js';

// Cache
export { ConfidenceCache } from './cache/ConfidenceCache.js';

// Governance
export { ConfidenceGovernanceService } from './governance/ConfidenceGovernanceService.js';

// Default Models
export {
  CLINICAL_READINESS_V1,
  DRUG_INTERACTION_V1,
  CARE_GAP_V1,
  DIAGNOSTIC_ASSESSMENT_V1,
  DEFAULT_MODELS,
  DEFAULT_REGISTRY_INDEX,
  createDefaultPack
} from './config/default-models.js';

/**
 * Initialize the confidence model system
 *
 * @param {Object} options
 * @param {Object} options.gremlinClient - Gremlin client for graph storage
 * @param {Object} options.redisClient - Redis client for caching
 * @param {Object} options.auditLogger - Optional audit logger
 * @returns {Object} Initialized confidence services
 */
export async function initializeConfidenceSystem(options = {}) {
  const { gremlinClient, redisClient, auditLogger } = options;

  // Initialize components
  const graphStore = gremlinClient
    ? new (await import('./storage/ConfidenceGraphStore.js')).ConfidenceGraphStore(gremlinClient)
    : null;

  const cache = redisClient
    ? new (await import('./cache/ConfidenceCache.js')).ConfidenceCache(redisClient)
    : null;

  const governance = new (await import('./governance/ConfidenceGovernanceService.js')).ConfidenceGovernanceService({
    graphStore,
    cache,
    auditLogger
  });

  return {
    graphStore,
    cache,
    governance,

    /**
     * Get a calculator for a specific context
     */
    async getCalculatorForContext(context) {
      const { selectConfidenceModelKey } = await import('./core/selectConfidenceModel.js');
      const { ConfidenceCalculator } = await import('./core/ConfidenceCalculator.js');
      const { DEFAULT_MODELS, DEFAULT_REGISTRY_INDEX } = await import('./config/default-models.js');

      // Get registry from cache or use default
      const registry = cache
        ? await cache.getRegistry('global') || DEFAULT_REGISTRY_INDEX
        : DEFAULT_REGISTRY_INDEX;

      // Select model
      const modelKey = selectConfidenceModelKey(registry, context);

      // Load model definition
      let model = null;

      // Try cache first
      if (cache) {
        model = await cache.getModel('global', modelKey.modelId, modelKey.modelVersion);
      }

      // Try graph store
      if (!model && graphStore) {
        model = await graphStore.getModel(modelKey.modelId, modelKey.modelVersion);
      }

      // Fall back to default models
      if (!model) {
        model = DEFAULT_MODELS.find(m =>
          m.modelId === modelKey.modelId && m.modelVersion === modelKey.modelVersion
        );
      }

      if (!model) {
        throw new Error(`Model not found: ${modelKey.modelId}:${modelKey.modelVersion}`);
      }

      return new ConfidenceCalculator(model);
    },

    /**
     * Calculate confidence for a context
     */
    async calculateConfidence(context, data) {
      const calculator = await this.getCalculatorForContext(context);
      return calculator.calculate(data);
    }
  };
}

export default {
  initializeConfidenceSystem
};
