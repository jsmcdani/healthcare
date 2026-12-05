/**
 * Default Confidence Models
 *
 * Pre-configured confidence models that ship with the system.
 * Based on clinical best practices and Mount Sinai InfEHR approach.
 */

/**
 * Clinical Readiness Assessment Model (Default Fallback)
 *
 * General-purpose model for clinical decision support.
 * Used when no more specific model matches the context.
 */
export const CLINICAL_READINESS_V1 = {
  modelId: 'clinical_readiness_v1',
  modelVersion: '1.0.0',
  name: 'Clinical Readiness Assessment',
  description: 'General-purpose confidence model for clinical decision support. Balances data completeness, quality, and evidence level.',

  factors: [
    {
      id: 'data_completeness',
      name: 'Data Completeness',
      weight: 0.25,
      source: 'data_completeness',
      defaultValue: 0.5
    },
    {
      id: 'data_quality',
      name: 'Data Quality',
      weight: 0.20,
      source: 'data_quality',
      defaultValue: 0.5
    },
    {
      id: 'source_reliability',
      name: 'Source Reliability',
      weight: 0.20,
      source: 'source_reliability',
      defaultValue: 0.6
    },
    {
      id: 'model_certainty',
      name: 'Model Certainty',
      weight: 0.20,
      source: 'model_certainty',
      defaultValue: 0.5
    },
    {
      id: 'evidence_level',
      name: 'Evidence Level',
      weight: 0.15,
      source: 'evidence_level',
      defaultValue: 0.7
    }
  ],

  penalties: [
    {
      id: 'missing_critical',
      condition: 'missingCriticalData',
      multiplier: 0.7,
      description: '30% penalty for missing critical data fields'
    },
    {
      id: 'data_conflict',
      condition: 'hasDataConflict',
      multiplier: 0.85,
      description: '15% penalty for conflicting information'
    },
    {
      id: 'outdated',
      condition: 'guidelinesOutdated',
      multiplier: 0.9,
      description: '10% penalty for outdated guidelines'
    },
    {
      id: 'llm_fallback',
      condition: 'llmFallback',
      multiplier: 0.8,
      description: '20% penalty when LLM failed and using fallback'
    },
    {
      id: 'synthetic_data',
      condition: 'syntheticData',
      multiplier: 0.6,
      description: '40% penalty for demo/synthetic data'
    }
  ],

  boosts: [
    {
      id: 'multiple_sources',
      condition: 'hasMultipleSources',
      additive: 0.1,
      description: '10% boost for corroborating sources'
    },
    {
      id: 'recent_validation',
      condition: 'recentlyValidated',
      additive: 0.05,
      description: '5% boost for recently validated data'
    },
    {
      id: 'expert_reviewed',
      condition: 'expertReviewed',
      additive: 0.15,
      description: '15% boost for expert review'
    }
  ],

  thresholds: {
    high: 0.85,
    moderate: 0.65,
    low: 0.40,
    uncertain: 0.20
  },

  uncertaintyTriggers: [
    'missing_critical_data',
    'conflicting_evidence',
    'insufficient_sample_size',
    'outdated_reference_data'
  ],

  metadata: {
    createdAt: '2025-02-04T00:00:00.000Z',
    author: 'Metalligent Healthcare',
    domain: 'clinical',
    compliance: ['HIPAA']
  }
};

/**
 * Drug Interaction Safety Model
 *
 * High-safety model for drug interaction checking.
 * Conservative thresholds to minimize false negatives.
 */
export const DRUG_INTERACTION_V1 = {
  modelId: 'drug_interaction_v1',
  modelVersion: '1.0.0',
  name: 'Drug Interaction Safety Model',
  description: 'High-safety confidence model for drug interaction checking. Uses conservative thresholds to minimize risk of missing dangerous interactions.',

  factors: [
    {
      id: 'interaction_database',
      name: 'Interaction Database Quality',
      weight: 0.35,
      source: 'source_reliability',
      defaultValue: 0.7
    },
    {
      id: 'clinical_evidence',
      name: 'Clinical Evidence',
      weight: 0.30,
      source: 'evidence_level',
      defaultValue: 0.6
    },
    {
      id: 'patient_history',
      name: 'Patient History Completeness',
      weight: 0.20,
      source: 'data_completeness',
      defaultValue: 0.5
    },
    {
      id: 'temporal_relevance',
      name: 'Temporal Relevance',
      weight: 0.15,
      source: 'temporal_relevance',
      defaultValue: 0.7
    }
  ],

  penalties: [
    {
      id: 'unknown_combination',
      condition: 'unknownDrugCombination',
      multiplier: 0.5,
      description: '50% penalty for unknown drug combination'
    },
    {
      id: 'missing_allergies',
      condition: 'missingPatientAllergies',
      multiplier: 0.6,
      description: '40% penalty for missing allergy information'
    },
    {
      id: 'incomplete_meds',
      condition: 'incompleteMedicationList',
      multiplier: 0.7,
      description: '30% penalty for incomplete medication list'
    },
    {
      id: 'contraindicated_condition',
      condition: 'contraindicatedCondition',
      multiplier: 0.4,
      description: '60% penalty for contraindicated condition'
    }
  ],

  boosts: [
    {
      id: 'pharmacist_review',
      condition: 'pharmacistReviewed',
      additive: 0.15,
      description: '15% boost for pharmacist review'
    },
    {
      id: 'multiple_databases',
      condition: 'multipleDatabasesChecked',
      additive: 0.1,
      description: '10% boost when multiple interaction databases consulted'
    }
  ],

  // Higher thresholds for safety
  thresholds: {
    high: 0.90,
    moderate: 0.75,
    low: 0.50,
    uncertain: 0.30
  },

  uncertaintyTriggers: [
    'unknown_drug_combination',
    'missing_patient_allergies',
    'incomplete_medication_list',
    'conflicting_interaction_data'
  ],

  metadata: {
    createdAt: '2025-02-04T00:00:00.000Z',
    author: 'Metalligent Healthcare',
    domain: 'pharmacy',
    compliance: ['HIPAA', 'FDA']
  }
};

/**
 * Care Gap Assessment Model
 *
 * Quality measure-focused model for identifying care gaps.
 * Aligned with HEDIS and quality reporting requirements.
 */
export const CARE_GAP_V1 = {
  modelId: 'care_gap_v1',
  modelVersion: '1.0.0',
  name: 'Care Gap Assessment Model',
  description: 'Quality measure-focused model for identifying care gaps. Aligned with HEDIS metrics and population health management.',

  factors: [
    {
      id: 'hedis_compliance',
      name: 'HEDIS Compliance Data',
      weight: 0.30,
      source: 'evidence_level',
      defaultValue: 0.7
    },
    {
      id: 'patient_data',
      name: 'Patient Data Completeness',
      weight: 0.25,
      source: 'data_completeness',
      defaultValue: 0.6
    },
    {
      id: 'guideline_currency',
      name: 'Guideline Currency',
      weight: 0.25,
      source: 'temporal_relevance',
      defaultValue: 0.8
    },
    {
      id: 'source_quality',
      name: 'Source Quality',
      weight: 0.20,
      source: 'source_reliability',
      defaultValue: 0.7
    }
  ],

  penalties: [
    {
      id: 'missing_encounters',
      condition: 'missingEncounterData',
      multiplier: 0.75,
      description: '25% penalty for missing encounter data'
    },
    {
      id: 'outdated_guidelines',
      condition: 'outdatedClinicalGuidelines',
      multiplier: 0.85,
      description: '15% penalty for outdated clinical guidelines'
    },
    {
      id: 'claims_only',
      condition: 'claimsDataOnly',
      multiplier: 0.9,
      description: '10% penalty when only claims data available'
    }
  ],

  boosts: [
    {
      id: 'ehr_integration',
      condition: 'ehrIntegrated',
      additive: 0.1,
      description: '10% boost for EHR integration'
    },
    {
      id: 'recent_visit',
      condition: 'recentPatientVisit',
      additive: 0.08,
      description: '8% boost for recent patient visit'
    },
    {
      id: 'complete_history',
      condition: 'completePatientHistory',
      additive: 0.12,
      description: '12% boost for complete patient history'
    }
  ],

  thresholds: {
    high: 0.80,
    moderate: 0.60,
    low: 0.40,
    uncertain: 0.25
  },

  uncertaintyTriggers: [
    'missing_critical_data',
    'insufficient_sample_size',
    'incomplete_patient_history'
  ],

  metadata: {
    createdAt: '2025-02-04T00:00:00.000Z',
    author: 'Metalligent Healthcare',
    domain: 'quality',
    compliance: ['HIPAA', 'HEDIS', 'CMS']
  }
};

/**
 * Diagnostic Assessment Model
 *
 * Model for diagnostic decision support.
 * Emphasizes differential diagnosis and evidence strength.
 */
export const DIAGNOSTIC_ASSESSMENT_V1 = {
  modelId: 'diagnostic_assessment_v1',
  modelVersion: '1.0.0',
  name: 'Diagnostic Assessment Model',
  description: 'Confidence model for diagnostic decision support. Emphasizes differential diagnosis quality and evidence strength.',

  factors: [
    {
      id: 'symptom_completeness',
      name: 'Symptom Completeness',
      weight: 0.25,
      source: 'data_completeness',
      defaultValue: 0.5
    },
    {
      id: 'test_results',
      name: 'Test Result Quality',
      weight: 0.25,
      source: 'data_quality',
      defaultValue: 0.6
    },
    {
      id: 'differential_evidence',
      name: 'Differential Evidence',
      weight: 0.30,
      source: 'evidence_level',
      defaultValue: 0.6
    },
    {
      id: 'guideline_adherence',
      name: 'Guideline Adherence',
      weight: 0.20,
      source: 'source_reliability',
      defaultValue: 0.7
    }
  ],

  penalties: [
    {
      id: 'missing_history',
      condition: 'missingPatientHistory',
      multiplier: 0.7,
      description: '30% penalty for missing patient history'
    },
    {
      id: 'incomplete_workup',
      condition: 'incompleteDiagnosticWorkup',
      multiplier: 0.75,
      description: '25% penalty for incomplete diagnostic workup'
    },
    {
      id: 'conflicting_symptoms',
      condition: 'conflictingSymptoms',
      multiplier: 0.8,
      description: '20% penalty for conflicting symptoms'
    }
  ],

  boosts: [
    {
      id: 'confirmed_test',
      condition: 'confirmatoryTestPositive',
      additive: 0.15,
      description: '15% boost for positive confirmatory test'
    },
    {
      id: 'specialist_consult',
      condition: 'specialistConsulted',
      additive: 0.1,
      description: '10% boost for specialist consultation'
    }
  ],

  thresholds: {
    high: 0.85,
    moderate: 0.65,
    low: 0.45,
    uncertain: 0.25
  },

  uncertaintyTriggers: [
    'missing_critical_data',
    'conflicting_evidence',
    'rare_presentation',
    'atypical_symptoms'
  ],

  metadata: {
    createdAt: '2025-02-04T00:00:00.000Z',
    author: 'Metalligent Healthcare',
    domain: 'diagnostic',
    compliance: ['HIPAA']
  }
};

/**
 * All default models
 */
export const DEFAULT_MODELS = [
  CLINICAL_READINESS_V1,
  DRUG_INTERACTION_V1,
  CARE_GAP_V1,
  DIAGNOSTIC_ASSESSMENT_V1
];

/**
 * Default Registry Index
 *
 * Maps contexts to models using the specificity-based selection algorithm.
 */
export const DEFAULT_REGISTRY_INDEX = {
  registryId: 'healthcare-confidence-registry',
  registryVersion: '1.0.0',
  defaultModelId: 'clinical_readiness_v1',
  defaultModelVersion: '1.0.0',

  mappings: [
    // High specificity: exact intent matches
    {
      intentId: 'drug-interaction-check',
      modelId: 'drug_interaction_v1',
      modelVersion: '1.0.0',
      priority: 100
    },
    {
      intentId: 'medication-review',
      modelId: 'drug_interaction_v1',
      modelVersion: '1.0.0',
      priority: 100
    },
    {
      intentId: 'care-gaps',
      modelId: 'care_gap_v1',
      modelVersion: '1.0.0',
      priority: 100
    },
    {
      intentId: 'quality-measures',
      modelId: 'care_gap_v1',
      modelVersion: '1.0.0',
      priority: 100
    },
    {
      intentId: 'diagnosis-support',
      modelId: 'diagnostic_assessment_v1',
      modelVersion: '1.0.0',
      priority: 100
    },

    // Medium specificity: intent mode matches
    {
      intentMode: 'CLINICAL_DECISION_SUPPORT',
      modelId: 'clinical_readiness_v1',
      modelVersion: '1.0.0',
      priority: 50
    },
    {
      intentMode: 'PHI_PROTECTION',
      modelId: 'clinical_readiness_v1',
      modelVersion: '1.0.0',
      priority: 50
    },
    {
      intentMode: 'PHARMACY',
      modelId: 'drug_interaction_v1',
      modelVersion: '1.0.0',
      priority: 50
    },
    {
      intentMode: 'QUALITY',
      modelId: 'care_gap_v1',
      modelVersion: '1.0.0',
      priority: 50
    },

    // Lower specificity: decision type matches
    {
      decisionType: 'diagnostic',
      modelId: 'diagnostic_assessment_v1',
      modelVersion: '1.0.0',
      priority: 25
    },
    {
      decisionType: 'treatment',
      modelId: 'clinical_readiness_v1',
      modelVersion: '1.0.0',
      priority: 25
    },
    {
      decisionType: 'medication',
      modelId: 'drug_interaction_v1',
      modelVersion: '1.0.0',
      priority: 25
    },
    {
      decisionType: 'quality',
      modelId: 'care_gap_v1',
      modelVersion: '1.0.0',
      priority: 25
    }
  ]
};

/**
 * Create a default pack with all default models
 */
export function createDefaultPack() {
  return {
    packId: 'healthcare-default-pack',
    packVersion: '1.0.0',
    description: 'Default healthcare confidence model pack with clinical readiness, drug interaction, care gap, and diagnostic models.',
    registryIndex: DEFAULT_REGISTRY_INDEX,
    models: DEFAULT_MODELS
  };
}

export default {
  CLINICAL_READINESS_V1,
  DRUG_INTERACTION_V1,
  CARE_GAP_V1,
  DIAGNOSTIC_ASSESSMENT_V1,
  DEFAULT_MODELS,
  DEFAULT_REGISTRY_INDEX,
  createDefaultPack
};
