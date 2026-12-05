/**
 * selectConfidenceModel
 *
 * Deterministic model selection based on intent/mode/decision type.
 * Implements specificity scoring with priority tiebreaking.
 *
 * Selection Algorithm:
 * 1. Score each mapping based on specificity (intentId > intentMode > decisionType)
 * 2. Among highest-specificity matches, use priority as tiebreaker
 * 3. For same-priority ties, use alphabetical modelId (stable sort)
 * 4. If no matches, fall back to registry default
 * 5. If no registry, use hardcoded fallback: clinical_readiness_v1
 */

/**
 * Specificity weights for each match type
 */
const SPECIFICITY_WEIGHTS = {
  intentId: 100,     // Most specific - exact intent match
  intentMode: 50,    // Medium - mode category match
  decisionType: 25,  // Lower - decision type match
  default: 0         // Fallback - no specific match
};

/**
 * Hardcoded fallback when no registry exists
 */
const HARDCODED_FALLBACK = {
  modelId: 'clinical_readiness_v1',
  modelVersion: '1.0.0'
};

/**
 * Select the appropriate confidence model based on context
 *
 * @param {Object} registryIndex - The confidence registry index (or null)
 * @param {Object} context - The selection context
 * @param {string} context.intentId - Specific intent identifier (optional)
 * @param {string} context.intentMode - Intent mode category (optional)
 * @param {string} context.decisionType - Type of decision (optional)
 * @returns {Object} Selected model key { modelId, modelVersion, matchInfo }
 */
export function selectConfidenceModelKey(registryIndex, context = {}) {
  const { intentId, intentMode, decisionType } = context;

  // No registry - use hardcoded fallback
  if (!registryIndex || !registryIndex.mappings) {
    return {
      ...HARDCODED_FALLBACK,
      matchInfo: {
        matchType: 'hardcoded_fallback',
        specificity: 0,
        priority: 0,
        reason: 'No registry index available'
      }
    };
  }

  // Score and filter candidate mappings
  const candidates = registryIndex.mappings
    .map(mapping => ({
      mapping,
      score: calculateMappingScore(mapping, intentId, intentMode, decisionType),
      priority: mapping.priority || 0
    }))
    .filter(c => c.score > 0) // Only keep matches
    .sort((a, b) => {
      // Sort by specificity score descending
      if (b.score !== a.score) return b.score - a.score;
      // Then by priority descending
      if (b.priority !== a.priority) return b.priority - a.priority;
      // Then alphabetically by modelId for stability
      return a.mapping.modelId.localeCompare(b.mapping.modelId);
    });

  // If we have a match, return the best one
  if (candidates.length > 0) {
    const best = candidates[0];
    return {
      modelId: best.mapping.modelId,
      modelVersion: best.mapping.modelVersion,
      matchInfo: {
        matchType: getMatchType(best.mapping, intentId, intentMode, decisionType),
        specificity: best.score,
        priority: best.priority,
        candidateCount: candidates.length
      }
    };
  }

  // No specific match - use registry default
  return {
    modelId: registryIndex.defaultModelId,
    modelVersion: registryIndex.defaultModelVersion,
    matchInfo: {
      matchType: 'registry_default',
      specificity: 0,
      priority: 0,
      reason: 'No specific mapping matched'
    }
  };
}

/**
 * Calculate specificity score for a mapping against context
 */
function calculateMappingScore(mapping, intentId, intentMode, decisionType) {
  let score = 0;

  // Check intentId match (highest specificity)
  if (mapping.intentId && intentId) {
    if (mapping.intentId === intentId) {
      score += SPECIFICITY_WEIGHTS.intentId;
    } else {
      // intentId specified but doesn't match - this mapping doesn't apply
      return 0;
    }
  }

  // Check intentMode match
  if (mapping.intentMode && intentMode) {
    if (mapping.intentMode === intentMode) {
      score += SPECIFICITY_WEIGHTS.intentMode;
    } else if (mapping.intentId) {
      // If intentId matched but intentMode doesn't, still counts
      // (intentId takes precedence)
    } else {
      // intentMode specified but doesn't match and no intentId - skip
      return 0;
    }
  }

  // Check decisionType match
  if (mapping.decisionType && decisionType) {
    if (mapping.decisionType === decisionType) {
      score += SPECIFICITY_WEIGHTS.decisionType;
    } else if (mapping.intentId || mapping.intentMode) {
      // Higher-specificity fields matched, decisionType mismatch is OK
    } else {
      // Only decisionType specified and doesn't match - skip
      return 0;
    }
  }

  // If mapping has no specific fields, it's a catch-all
  if (!mapping.intentId && !mapping.intentMode && !mapping.decisionType) {
    // Catch-all mappings get minimal score (lower than any specific match)
    return SPECIFICITY_WEIGHTS.default + 1;
  }

  return score;
}

/**
 * Determine the type of match for reporting
 */
function getMatchType(mapping, intentId, intentMode, decisionType) {
  const matches = [];

  if (mapping.intentId && mapping.intentId === intentId) {
    matches.push('intentId');
  }
  if (mapping.intentMode && mapping.intentMode === intentMode) {
    matches.push('intentMode');
  }
  if (mapping.decisionType && mapping.decisionType === decisionType) {
    matches.push('decisionType');
  }

  if (matches.length === 0) {
    return 'catch_all';
  }

  return matches.join('+');
}

/**
 * Validate a registry index structure
 */
export function validateRegistryIndex(registryIndex) {
  const errors = [];

  if (!registryIndex) {
    return { valid: false, errors: ['Registry index is null or undefined'] };
  }

  if (!registryIndex.registryId) {
    errors.push('Missing registryId');
  }

  if (!registryIndex.registryVersion) {
    errors.push('Missing registryVersion');
  }

  if (!registryIndex.defaultModelId) {
    errors.push('Missing defaultModelId');
  }

  if (!registryIndex.defaultModelVersion) {
    errors.push('Missing defaultModelVersion');
  }

  if (!Array.isArray(registryIndex.mappings)) {
    errors.push('mappings must be an array');
  } else {
    // Validate each mapping
    registryIndex.mappings.forEach((mapping, index) => {
      if (!mapping.modelId) {
        errors.push(`Mapping[${index}]: missing modelId`);
      }
      if (!mapping.modelVersion) {
        errors.push(`Mapping[${index}]: missing modelVersion`);
      }
      // At least one selection criteria should be present for non-catch-all
      if (!mapping.intentId && !mapping.intentMode && !mapping.decisionType) {
        // This is allowed (catch-all) but worth noting
      }
    });
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Debug helper - explain why a model was selected
 */
export function explainModelSelection(registryIndex, context) {
  const result = selectConfidenceModelKey(registryIndex, context);

  const explanation = {
    context,
    selectedModel: {
      modelId: result.modelId,
      modelVersion: result.modelVersion
    },
    matchInfo: result.matchInfo,
    allCandidates: []
  };

  // Show all candidates with their scores
  if (registryIndex?.mappings) {
    explanation.allCandidates = registryIndex.mappings.map(mapping => ({
      modelId: mapping.modelId,
      modelVersion: mapping.modelVersion,
      criteria: {
        intentId: mapping.intentId || null,
        intentMode: mapping.intentMode || null,
        decisionType: mapping.decisionType || null
      },
      priority: mapping.priority || 0,
      score: calculateMappingScore(
        mapping,
        context.intentId,
        context.intentMode,
        context.decisionType
      )
    })).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.modelId.localeCompare(b.modelId);
    });
  }

  return explanation;
}

export default {
  selectConfidenceModelKey,
  validateRegistryIndex,
  explainModelSelection,
  SPECIFICITY_WEIGHTS,
  HARDCODED_FALLBACK
};
