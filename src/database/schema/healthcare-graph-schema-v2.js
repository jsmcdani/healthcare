/**
 * Healthcare Graph Schema v2.0
 * Enhanced schema with care gap tracking, treatment plans, drug interactions,
 * consent management, and temporal versioning support.
 *
 * @version 2.0.0
 * @see docs/SCHEMA-IMPROVEMENT-ANALYSIS.md for rationale
 */

// =============================================================================
// VERTEX LABELS
// =============================================================================

export const VertexLabels = {
  // Core Healthcare Entities
  PATIENT: 'Patient',
  ENCOUNTER: 'Encounter',
  DIAGNOSIS: 'Diagnosis',
  MEDICATION: 'Medication',
  LAB_RESULT: 'LabResult',
  PROCEDURE: 'Procedure',
  PROVIDER: 'Provider',
  FACILITY: 'Facility',
  INSURANCE: 'Insurance',
  ALLERGY: 'Allergy',
  VITAL_SIGNS: 'VitalSigns',
  CLINICAL_NOTE: 'ClinicalNote',
  APPOINTMENT: 'Appointment',

  // NEW v2: Care Management
  CARE_GAP: 'CareGap',
  TREATMENT_PLAN: 'TreatmentPlan',
  CARE_PLAN_GOAL: 'CarePlanGoal',

  // NEW v2: Medication Safety
  DRUG_INTERACTION: 'DrugInteraction',

  // NEW v2: Compliance
  CONSENT: 'Consent',

  // NEW v2: Patient History
  FAMILY_HISTORY: 'FamilyHistory',
  IMMUNIZATION_RECORD: 'ImmunizationRecord',

  // NEW v2: Care Coordination
  REFERRAL_ORDER: 'ReferralOrder',

  // Healthcare Pack Entities
  POLICY_RULE: 'PolicyRule',
  KNOWLEDGE_ENTRY: 'KnowledgeEntry',
  RECIPE: 'Recipe',

  // Reasoning Entities
  DECISION_ARTIFACT: 'DecisionArtifact',
  AUDIT_ENTRY: 'AuditEntry',
  REASON: 'Reason'
};

// =============================================================================
// EDGE LABELS
// =============================================================================

export const EdgeLabels = {
  // Patient Relationships
  HAS_ENCOUNTER: 'HAS_ENCOUNTER',
  HAS_DIAGNOSIS: 'HAS_DIAGNOSIS',
  PRESCRIBED: 'PRESCRIBED',
  HAS_LAB_RESULT: 'HAS_LAB_RESULT',
  UNDERWENT: 'UNDERWENT',
  HAS_ALLERGY: 'HAS_ALLERGY',
  HAS_VITALS: 'HAS_VITALS',
  HAS_INSURANCE: 'HAS_INSURANCE',
  HAS_APPOINTMENT: 'HAS_APPOINTMENT',
  HAS_NOTE: 'HAS_NOTE',

  // Encounter Relationships
  AT_FACILITY: 'AT_FACILITY',
  ATTENDED_BY: 'ATTENDED_BY',
  RESULTED_IN: 'RESULTED_IN',
  INCLUDED: 'INCLUDED',
  ORDERED: 'ORDERED',
  RECORDED: 'RECORDED',

  // Provider Relationships
  WORKS_AT: 'WORKS_AT',
  PERFORMED: 'PERFORMED',
  AUTHORED: 'AUTHORED',

  // Clinical Relationships
  TREATED_WITH: 'TREATED_WITH',
  MONITORED_BY: 'MONITORED_BY',
  CONTRAINDICATED_BY: 'CONTRAINDICATED_BY',
  REQUIRES: 'REQUIRES',

  // NEW v2: Drug Interaction Relationships
  INTERACTS_WITH: 'INTERACTS_WITH',       // Medication -> Medication
  SUPERSEDES: 'SUPERSEDES',               // Medication -> Medication (changes)

  // NEW v2: Causal/Evidence Relationships
  RESULTED_FROM: 'RESULTED_FROM',         // Diagnosis -> LabResult (causal)
  INDICATES: 'INDICATES',                 // LabResult -> Diagnosis (diagnostic evidence)

  // NEW v2: Care Plan Relationships
  ADDRESSES: 'ADDRESSES',                 // TreatmentPlan -> Diagnosis
  HAS_GOAL: 'HAS_GOAL',                   // TreatmentPlan -> CarePlanGoal
  ACHIEVED_BY: 'ACHIEVED_BY',             // CarePlanGoal -> Procedure/Medication

  // NEW v2: Care Gap Relationships
  IDENTIFIED_GAP: 'IDENTIFIED_GAP',       // CareGap -> Patient
  CLOSES_GAP: 'CLOSES_GAP',               // Procedure/LabResult -> CareGap

  // NEW v2: Referral Relationships
  REFERRED_FOR: 'REFERRED_FOR',           // ReferralOrder -> Diagnosis
  REFERRED_TO: 'REFERRED_TO',             // ReferralOrder -> Provider
  REFERRED_BY: 'REFERRED_BY',             // ReferralOrder -> Provider

  // NEW v2: Patient History Relationships
  HAS_FAMILY_HISTORY: 'HAS_FAMILY_HISTORY', // Patient -> FamilyHistory
  HAS_IMMUNIZATION: 'HAS_IMMUNIZATION',     // Patient -> ImmunizationRecord
  CONSENTED_TO: 'CONSENTED_TO',             // Patient -> Consent

  // NEW v2: Temporal Relationships
  PREVIOUS_VERSION: 'PREVIOUS_VERSION',   // Links to prior version
  REPLACED_BY: 'REPLACED_BY',             // Points to newer version
  EFFECTIVE_DURING: 'EFFECTIVE_DURING',   // Time-bounded relationship

  // Policy & Governance
  GOVERNED_BY: 'GOVERNED_BY',
  REQUIRES_APPROVAL: 'REQUIRES_APPROVAL',
  CLASSIFIED_AS: 'CLASSIFIED_AS',

  // Knowledge & Reasoning
  INFORMED_BY: 'INFORMED_BY',
  DERIVED_FROM: 'DERIVED_FROM',
  SUPPORTS: 'SUPPORTS',

  // Execution
  EXECUTED_VIA: 'EXECUTED_VIA',
  PRODUCED: 'PRODUCED'
};

// =============================================================================
// VERTEX SCHEMAS
// =============================================================================

export const VertexSchemas = {
  // ---------------------------------------------------------------------------
  // Core Healthcare Entities
  // ---------------------------------------------------------------------------

  Patient: {
    required: ['id', 'patientId'],
    optional: ['firstName', 'lastName', 'middleName', 'dateOfBirth', 'gender',
               'ssn', 'address', 'city', 'state', 'zip', 'phone', 'email',
               'emergencyContact', 'primaryLanguage', 'maritalStatus', 'race', 'ethnicity',
               'sensitivity',
               // NEW v2: Version properties
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['patientId', 'lastName', 'dateOfBirth', '_isCurrent'],
    phiFields: ['firstName', 'lastName', 'ssn', 'address', 'phone', 'email', 'dateOfBirth']
  },

  Encounter: {
    required: ['id', 'encounterId', 'patientId'],
    optional: ['encounterType', 'admitDate', 'dischargeDate', 'chiefComplaint',
               'status', 'facilityId', 'attendingProviderId', 'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['encounterId', 'patientId', 'encounterType', 'status', 'admitDate', '_isCurrent']
  },

  Diagnosis: {
    required: ['id', 'diagnosisId', 'icdCode'],
    optional: ['description', 'diagnosisDate', 'status', 'severity', 'isPrimary',
               'patientId', 'encounterId', 'sensitivity',
               // NEW v2: Causal tracking
               'originLabResultId', 'diagnosedById', 'clinicalEvidence',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['diagnosisId', 'icdCode', 'patientId', 'status', '_isCurrent']
  },

  Medication: {
    required: ['id', 'medicationId'],
    optional: ['rxNormCode', 'name', 'genericName', 'dosage', 'unit', 'frequency',
               'route', 'startDate', 'endDate', 'status', 'patientId', 'prescriberId',
               'forDiagnosisId', 'sensitivity',
               // NEW v2: Medication tracking
               'supersededById', 'discontinuedReason', 'ndcCode',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['medicationId', 'rxNormCode', 'patientId', 'status', 'ndcCode', '_isCurrent']
  },

  LabResult: {
    required: ['id', 'labResultId'],
    optional: ['loincCode', 'testName', 'value', 'unit', 'referenceRange', 'status',
               'collectionDate', 'resultDate', 'patientId', 'encounterId',
               'orderingProviderId', 'sensitivity',
               // NEW v2: Result interpretation
               'interpretation', 'criticalFlag', 'deltaFromPrevious',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['labResultId', 'loincCode', 'patientId', 'status', 'resultDate', '_isCurrent']
  },

  Procedure: {
    required: ['id', 'procedureId'],
    optional: ['cptCode', 'description', 'procedureDate', 'status',
               'performingProviderId', 'facilityId', 'patientId', 'encounterId', 'sensitivity',
               // NEW v2: Procedure details
               'snomedCode', 'outcome', 'complications',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['procedureId', 'cptCode', 'patientId', 'snomedCode', '_isCurrent']
  },

  Provider: {
    required: ['id', 'providerId'],
    optional: ['npi', 'firstName', 'lastName', 'credentials', 'specialty',
               'department', 'facilityId', 'phone', 'email', 'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['providerId', 'npi', 'specialty', '_isCurrent']
  },

  Facility: {
    required: ['id', 'facilityId', 'name'],
    optional: ['type', 'address', 'city', 'state', 'zip', 'phone', 'npi', 'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['facilityId', 'type', 'name', '_isCurrent']
  },

  Insurance: {
    required: ['id', 'insuranceId'],
    optional: ['payerName', 'planType', 'memberId', 'groupNumber',
               'effectiveDate', 'terminationDate', 'copay', 'deductible',
               'patientId', 'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['insuranceId', 'payerName', 'patientId', '_isCurrent']
  },

  Allergy: {
    required: ['id', 'allergyId', 'allergen'],
    optional: ['reaction', 'severity', 'onsetDate', 'status', 'patientId', 'sensitivity',
               // NEW v2: Allergy details
               'verificationStatus', 'recordedDate', 'recordedById',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['allergyId', 'allergen', 'patientId', 'severity', '_isCurrent']
  },

  VitalSigns: {
    required: ['id', 'vitalId', 'measurementDate'],
    optional: ['bloodPressureSystolic', 'bloodPressureDiastolic', 'heartRate',
               'temperature', 'respiratoryRate', 'oxygenSaturation', 'weight', 'height', 'bmi',
               'patientId', 'encounterId', 'sensitivity',
               // NEW v2: Context
               'position', 'recordedById',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['vitalId', 'patientId', 'measurementDate', '_isCurrent']
  },

  ClinicalNote: {
    required: ['id', 'noteId'],
    optional: ['noteType', 'content', 'authorId', 'signedDate', 'status',
               'patientId', 'encounterId', 'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['noteId', 'noteType', 'patientId', 'authorId', '_isCurrent']
  },

  Appointment: {
    required: ['id', 'appointmentId'],
    optional: ['appointmentDate', 'appointmentTime', 'duration', 'type', 'status',
               'patientId', 'providerId', 'facilityId', 'sensitivity',
               // NEW v2: Scheduling details
               'bookedDate', 'cancelledDate', 'cancellationReason', 'reminderSent',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['appointmentId', 'patientId', 'providerId', 'status', 'appointmentDate', '_isCurrent']
  },

  // ---------------------------------------------------------------------------
  // NEW v2: Care Management Entities
  // ---------------------------------------------------------------------------

  CareGap: {
    required: ['id', 'gapId', 'patientId', 'measureCode'],
    optional: ['measureName', 'category', 'priority', 'status',
               'dueDate', 'lastAssessedDate', 'closedDate', 'closedById',
               'hedisCode', 'nqfCode', 'evidence', 'recommendations',
               'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['gapId', 'patientId', 'measureCode', 'status', 'priority', 'hedisCode', '_isCurrent']
  },

  TreatmentPlan: {
    required: ['id', 'planId', 'patientId', 'status'],
    optional: ['title', 'description', 'startDate', 'targetEndDate', 'actualEndDate',
               'authorId', 'conditionId', 'version', 'approvedDate', 'approvedById',
               'category', 'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['planId', 'patientId', 'status', 'conditionId', 'category', '_isCurrent']
  },

  CarePlanGoal: {
    required: ['id', 'goalId', 'planId', 'description'],
    optional: ['targetValue', 'targetDate', 'status', 'priority',
               'measureCode', 'currentValue', 'lastAssessedDate', 'achievedDate',
               'category', 'notes', 'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['goalId', 'planId', 'status', 'measureCode', '_isCurrent']
  },

  // ---------------------------------------------------------------------------
  // NEW v2: Medication Safety Entities
  // ---------------------------------------------------------------------------

  DrugInteraction: {
    required: ['id', 'drug1Code', 'drug2Code', 'severity'],
    optional: ['drug1Name', 'drug2Name', 'description', 'mechanism', 'clinicalEffect',
               'recommendation', 'evidenceLevel', 'source', 'sourceDate',
               'onsetTiming', 'affectedPopulations'],
    indexed: ['drug1Code', 'drug2Code', 'severity', 'evidenceLevel']
  },

  // ---------------------------------------------------------------------------
  // NEW v2: Compliance Entities
  // ---------------------------------------------------------------------------

  Consent: {
    required: ['id', 'consentId', 'patientId', 'consentType', 'status'],
    optional: ['grantedDate', 'expirationDate', 'scope', 'grantor', 'grantorRelation',
               'witnessId', 'documentId', 'revokedDate', 'revokedReason',
               'policyReference', 'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['consentId', 'patientId', 'consentType', 'status', 'expirationDate', '_isCurrent']
  },

  // ---------------------------------------------------------------------------
  // NEW v2: Patient History Entities
  // ---------------------------------------------------------------------------

  FamilyHistory: {
    required: ['id', 'patientId', 'relationship', 'condition'],
    optional: ['icdCode', 'snomedCode', 'onsetAge', 'isDeceased', 'ageAtDeath',
               'causeOfDeath', 'notes', 'reportedDate', 'reportedById',
               'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['patientId', 'icdCode', 'relationship', 'snomedCode', '_isCurrent']
  },

  ImmunizationRecord: {
    required: ['id', 'immunizationId', 'patientId', 'vaccineCode'],
    optional: ['vaccineName', 'administrationDate', 'lotNumber',
               'manufacturer', 'site', 'route', 'dose', 'series', 'seriesNumber',
               'administeredById', 'facilityId', 'expirationDate',
               'reaction', 'nextDueDate', 'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['immunizationId', 'patientId', 'vaccineCode', 'administrationDate', '_isCurrent']
  },

  // ---------------------------------------------------------------------------
  // NEW v2: Care Coordination Entities
  // ---------------------------------------------------------------------------

  ReferralOrder: {
    required: ['id', 'referralId', 'patientId', 'referringProviderId'],
    optional: ['receivingProviderId', 'receivingFacilityId', 'specialty', 'priority', 'status',
               'reason', 'diagnosisId', 'requestDate', 'scheduledDate',
               'completedDate', 'notes', 'urgencyReason', 'sensitivity',
               '_version', '_validFrom', '_validTo', '_modifiedBy', '_modificationReason', '_isCurrent'],
    indexed: ['referralId', 'patientId', 'status', 'specialty', 'receivingProviderId', '_isCurrent']
  },

  // ---------------------------------------------------------------------------
  // Healthcare Pack Entities
  // ---------------------------------------------------------------------------

  PolicyRule: {
    required: ['id', 'name', 'packName'],
    optional: ['priority', 'condition', 'intentMode', 'overrides', 'enabled',
               'description', 'version'],
    indexed: ['name', 'packName', 'intentMode']
  },

  KnowledgeEntry: {
    required: ['id', 'key', 'category'],
    optional: ['source', 'content', 'confidence', 'tags', 'validFrom', 'validTo',
               'version', 'lastUpdated'],
    indexed: ['key', 'category', 'source']
  },

  Recipe: {
    required: ['id', 'name', 'packName'],
    optional: ['intentMode', 'taskType', 'steps', 'inputs', 'outputs',
               'version', 'description'],
    indexed: ['name', 'packName', 'intentMode', 'taskType']
  },

  // ---------------------------------------------------------------------------
  // Reasoning Entities
  // ---------------------------------------------------------------------------

  DecisionArtifact: {
    required: ['id', 'taskType', 'decision'],
    optional: ['timestamp', 'intentMode', 'policyTrace', 'knowledgeUsed',
               'recipeExecuted', 'reasons', 'confidence', 'actor', 'context'],
    indexed: ['taskType', 'intentMode', 'timestamp']
  },

  AuditEntry: {
    required: ['id', 'action', 'actor'],
    optional: ['entityType', 'entityId', 'timestamp', 'details', 'outcome',
               'sessionId', 'ipAddress',
               // NEW v2: Enhanced audit
               'phiAccessed', 'accessReason', 'patientId'],
    indexed: ['action', 'actor', 'entityType', 'timestamp', 'patientId']
  }
};

// =============================================================================
// COMPOSITE INDEXES (NEW v2)
// =============================================================================

export const CompositeIndexes = {
  // High-frequency query patterns
  'Patient_Diagnosis': ['patientId', 'status'],
  'Patient_Medication': ['patientId', 'status'],
  'Patient_Encounter_Date': ['patientId', 'admitDate'],
  'Patient_VitalSigns_Date': ['patientId', 'measurementDate'],
  'Patient_LabResult_Date': ['patientId', 'resultDate'],
  'Patient_CareGap_Status': ['patientId', 'status', 'priority'],
  'Medication_Interaction': ['drug1Code', 'drug2Code'],

  // Quality measure queries
  'CareGap_Measure_Status': ['measureCode', 'status'],
  'Diagnosis_Code_Status': ['icdCode', 'status'],

  // Care plan queries
  'TreatmentPlan_Patient_Status': ['patientId', 'status'],
  'CarePlanGoal_Plan_Status': ['planId', 'status'],

  // Consent queries
  'Consent_Patient_Type': ['patientId', 'consentType', 'status'],

  // Audit queries
  'Audit_Actor_Time': ['actor', 'timestamp'],
  'Audit_Entity_Time': ['entityType', 'entityId', 'timestamp'],
  'Audit_Patient_Time': ['patientId', 'timestamp']
};

// =============================================================================
// FULL-TEXT SEARCH INDEXES (NEW v2)
// =============================================================================

export const FullTextIndexes = [
  'ClinicalNote.content',
  'Diagnosis.description',
  'Procedure.description',
  'Allergy.allergen',
  'KnowledgeEntry.content',
  'TreatmentPlan.description',
  'CarePlanGoal.description',
  'FamilyHistory.notes'
];

// =============================================================================
// PHI HANDLING (NEW v2 Enhanced)
// =============================================================================

/**
 * Field-level encryption requirements
 */
export const EncryptionRequirements = {
  'Patient.ssn': { algorithm: 'AES-256-GCM', keyRotation: '90d' },
  'Patient.dateOfBirth': { algorithm: 'AES-256-GCM', keyRotation: '90d' },
  'Insurance.memberId': { algorithm: 'AES-256-GCM', keyRotation: '90d' },
  'Patient.address': { algorithm: 'AES-256-GCM', keyRotation: '90d' },
  'Patient.phone': { algorithm: 'AES-256-GCM', keyRotation: '90d' },
  'Patient.email': { algorithm: 'AES-256-GCM', keyRotation: '90d' }
};

/**
 * De-identification rules (Safe Harbor method)
 */
export const DeidentificationRules = {
  'Patient.dateOfBirth': 'generalize_to_year_if_over_89',
  'Patient.zip': 'truncate_to_3_digits',
  'Encounter.admitDate': 'shift_random_within_year',
  'Patient.age': 'cap_at_90',
  'Patient.firstName': 'remove',
  'Patient.lastName': 'remove',
  'Patient.ssn': 'remove',
  'Patient.address': 'remove',
  'Patient.phone': 'remove',
  'Patient.email': 'remove'
};

/**
 * Access levels (Minimum Necessary principle)
 */
export const AccessLevels = {
  TREATMENT: ['Patient.*', 'Diagnosis.*', 'Medication.*', 'Allergy.*', 'LabResult.*',
              'VitalSigns.*', 'Procedure.*', 'ClinicalNote.*', 'TreatmentPlan.*',
              'CarePlanGoal.*', 'CareGap.*', 'Consent.*'],
  PAYMENT: ['Patient.name', 'Patient.insurance', 'Encounter.charges', 'Insurance.*'],
  OPERATIONS: ['aggregated_only'],
  RESEARCH: ['deidentified_only'],
  AUDIT: ['AuditEntry.*', 'DecisionArtifact.*']
};

// =============================================================================
// DATA SENSITIVITY CLASSIFICATIONS
// =============================================================================

export const SensitivityLevels = {
  PUBLIC: 'PUBLIC',
  INTERNAL: 'INTERNAL',
  CONFIDENTIAL: 'CONFIDENTIAL',
  PHI: 'PHI',           // Protected Health Information
  PII: 'PII',           // Personally Identifiable Information
  SENSITIVE: 'SENSITIVE' // Other sensitive data
};

/**
 * PHI sub-classifications (HIPAA 18 identifiers)
 */
export const PHIClassifications = {
  // Direct identifiers
  PATIENT_NAME: 'PATIENT_NAME',
  DATE_OF_BIRTH: 'DATE_OF_BIRTH',
  ADDRESS: 'ADDRESS',
  PHONE_NUMBER: 'PHONE_NUMBER',
  EMAIL: 'EMAIL',
  SSN: 'SSN',
  MEDICAL_RECORD_NUMBER: 'MEDICAL_RECORD_NUMBER',
  HEALTH_PLAN_ID: 'HEALTH_PLAN_ID',
  ACCOUNT_NUMBER: 'ACCOUNT_NUMBER',
  CERTIFICATE_LICENSE: 'CERTIFICATE_LICENSE',
  VEHICLE_ID: 'VEHICLE_ID',
  DEVICE_ID: 'DEVICE_ID',
  URL: 'URL',
  IP_ADDRESS: 'IP_ADDRESS',
  BIOMETRIC: 'BIOMETRIC',
  PHOTO: 'PHOTO',

  // Clinical data
  DIAGNOSIS: 'DIAGNOSIS',
  TREATMENT: 'TREATMENT',
  PRESCRIPTION: 'PRESCRIPTION',
  LAB_RESULT: 'LAB_RESULT',
  GENETIC_DATA: 'GENETIC_DATA',
  VITAL_SIGNS: 'VITAL_SIGNS'
};

// =============================================================================
// INTENT MODES
// =============================================================================

export const IntentModes = {
  GUARDRAIL_ENFORCEMENT: 'GUARDRAIL_ENFORCEMENT',
  MIGRATION_READINESS: 'MIGRATION_READINESS',
  PHI_PROTECTION: 'PHI_PROTECTION',
  CLINICAL_HOURS: 'CLINICAL_HOURS',
  AUDIT_COMPLIANCE: 'AUDIT_COMPLIANCE',
  OPTIMIZATION: 'OPTIMIZATION',
  // NEW v2
  EMERGENCY_TRIAGE: 'EMERGENCY_TRIAGE',
  CARE_COORDINATION: 'CARE_COORDINATION',
  QUALITY_MEASURES: 'QUALITY_MEASURES'
};

// =============================================================================
// HEALTHCARE CODE SYSTEMS
// =============================================================================

export const CodeSystems = {
  ICD10: 'ICD-10',       // Diagnosis codes
  CPT: 'CPT',            // Procedure codes
  LOINC: 'LOINC',        // Lab test codes
  RXNORM: 'RxNorm',      // Medication codes
  SNOMED: 'SNOMED-CT',   // Clinical terminology
  NPI: 'NPI',            // Provider identifiers
  HCPCS: 'HCPCS',        // Healthcare supplies/services
  // NEW v2
  CVX: 'CVX',            // Vaccine codes
  NDC: 'NDC',            // National Drug Codes
  HEDIS: 'HEDIS',        // Quality measure codes
  NQF: 'NQF'             // National Quality Forum codes
};

// =============================================================================
// HEDIS MEASURE DEFINITIONS (NEW v2)
// =============================================================================

export const HEDISMeasures = {
  'CDC': {
    name: 'Comprehensive Diabetes Care',
    required_tests: ['HbA1c', 'Eye Exam', 'Nephropathy Screening', 'Blood Pressure'],
    population: 'Diagnosis.icdCode STARTS WITH E11 OR E10',
    frequency: 'annual',
    nqfCode: '0059'
  },
  'BCS': {
    name: 'Breast Cancer Screening',
    required_tests: ['Mammogram'],
    population: 'Patient.gender = Female AND Patient.age BETWEEN 50 AND 74',
    frequency: 'biennial',
    nqfCode: '2372'
  },
  'COL': {
    name: 'Colorectal Cancer Screening',
    required_tests: ['Colonoscopy', 'FIT', 'Cologuard'],
    population: 'Patient.age BETWEEN 50 AND 75',
    frequency: { colonoscopy: '10y', fit: 'annual', cologuard: '3y' },
    nqfCode: '0034'
  },
  'CCS': {
    name: 'Cervical Cancer Screening',
    required_tests: ['Pap Smear', 'HPV Test'],
    population: 'Patient.gender = Female AND Patient.age BETWEEN 21 AND 64',
    frequency: { pap: '3y', hpv_cotesting: '5y' },
    nqfCode: '0032'
  },
  'SPR': {
    name: 'Statin Therapy for Cardiovascular Disease',
    required_tests: ['Statin Prescription'],
    population: 'Diagnosis.icdCode IN ASCVD_CODES AND Patient.age BETWEEN 21 AND 75',
    frequency: 'ongoing',
    nqfCode: '0543'
  },
  'CBP': {
    name: 'Controlling High Blood Pressure',
    required_tests: ['Blood Pressure Check'],
    population: 'Diagnosis.icdCode STARTS WITH I10',
    frequency: 'annual',
    nqfCode: '0018'
  }
};

// =============================================================================
// CONSENT TYPES (NEW v2)
// =============================================================================

export const ConsentTypes = {
  TREATMENT: 'TREATMENT',                   // General treatment consent
  RESEARCH: 'RESEARCH',                     // Research participation
  MARKETING: 'MARKETING',                   // Marketing communications
  HIE: 'HIE',                               // Health Information Exchange
  SUBSTANCE_ABUSE: 'SUBSTANCE_ABUSE',       // 42 CFR Part 2
  PSYCHOTHERAPY_NOTES: 'PSYCHOTHERAPY_NOTES', // Special PHI category
  GENETIC: 'GENETIC',                       // GINA compliance
  MINOR_CARE: 'MINOR_CARE',                // Minors seeking care
  RELEASE_TO_THIRD_PARTY: 'RELEASE_TO_THIRD_PARTY'
};

// =============================================================================
// DRUG INTERACTION SEVERITY LEVELS (NEW v2)
// =============================================================================

export const InteractionSeverity = {
  CONTRAINDICATED: 'CONTRAINDICATED',   // Never use together
  MAJOR: 'MAJOR',                       // Life-threatening potential
  MODERATE: 'MODERATE',                 // May exacerbate condition
  MINOR: 'MINOR',                       // Minimal clinical significance
  UNKNOWN: 'UNKNOWN'                    // Insufficient data
};

// =============================================================================
// VALIDATION FUNCTIONS
// =============================================================================

/**
 * Validate vertex properties against schema
 */
export function validateVertex(label, properties) {
  const schema = VertexSchemas[label];
  if (!schema) {
    throw new Error(`Unknown vertex label: ${label}`);
  }

  const errors = [];

  // Check required properties
  for (const prop of schema.required) {
    if (properties[prop] === undefined || properties[prop] === null) {
      errors.push(`Missing required property: ${prop}`);
    }
  }

  // Check for unknown properties (excluding version properties)
  const allKnown = [...schema.required, ...schema.optional];
  for (const prop of Object.keys(properties)) {
    if (!allKnown.includes(prop) && prop !== 'label') {
      errors.push(`Unknown property: ${prop}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Field patterns that indicate PHI
 */
export const PHIFieldPatterns = [
  { pattern: /^(Patient|First|Last|Middle).*Name$/i, classification: PHIClassifications.PATIENT_NAME },
  { pattern: /^(DOB|DateOfBirth|BirthDate|birthDate)$/i, classification: PHIClassifications.DATE_OF_BIRTH },
  { pattern: /SSN|SocialSecurity|ssn/i, classification: PHIClassifications.SSN },
  { pattern: /^(MRN|patientId|MedicalRecord)/i, classification: PHIClassifications.MEDICAL_RECORD_NUMBER },
  { pattern: /^(address|street|city|zip|state)$/i, classification: PHIClassifications.ADDRESS },
  { pattern: /^(phone|fax|mobile|cell)/i, classification: PHIClassifications.PHONE_NUMBER },
  { pattern: /^email$/i, classification: PHIClassifications.EMAIL },
  { pattern: /(Diagnosis|icdCode|DxCode)/i, classification: PHIClassifications.DIAGNOSIS },
  { pattern: /(Prescription|RxNumber|medication)/i, classification: PHIClassifications.PRESCRIPTION },
  { pattern: /(LabResult|TestResult|loincCode)/i, classification: PHIClassifications.LAB_RESULT },
  { pattern: /(Treatment|Procedure|cptCode)/i, classification: PHIClassifications.TREATMENT },
  { pattern: /(bloodPressure|heartRate|temperature|weight|height)/i, classification: PHIClassifications.VITAL_SIGNS },
  { pattern: /(memberId|insuranceId|groupNumber)/i, classification: PHIClassifications.HEALTH_PLAN_ID }
];

/**
 * Detect PHI classification from field name
 */
export function detectPHIClassification(fieldName) {
  for (const { pattern, classification } of PHIFieldPatterns) {
    if (pattern.test(fieldName)) {
      return classification;
    }
  }
  return null;
}

/**
 * Check if a vertex type contains PHI
 */
export function vertexContainsPHI(label) {
  const phiVertices = ['Patient', 'Encounter', 'Diagnosis', 'Medication',
                       'LabResult', 'Procedure', 'Allergy', 'VitalSigns',
                       'ClinicalNote', 'Insurance', 'Appointment',
                       // NEW v2
                       'CareGap', 'TreatmentPlan', 'CarePlanGoal', 'Consent',
                       'FamilyHistory', 'ImmunizationRecord', 'ReferralOrder'];
  return phiVertices.includes(label);
}

/**
 * Get PHI fields for a vertex type
 */
export function getPHIFields(label) {
  const schema = VertexSchemas[label];
  return schema?.phiFields || [];
}

/**
 * NEW v2: Apply de-identification to a record
 */
export function deidentifyRecord(label, properties, options = {}) {
  const result = { ...properties };
  const schema = VertexSchemas[label];

  if (!schema) return result;

  // Apply de-identification rules
  for (const [field, rule] of Object.entries(DeidentificationRules)) {
    const [vertexLabel, fieldName] = field.split('.');
    if (vertexLabel === label && result[fieldName] !== undefined) {
      switch (rule) {
        case 'remove':
          delete result[fieldName];
          break;
        case 'generalize_to_year_if_over_89':
          if (result[fieldName]) {
            const age = calculateAge(result[fieldName]);
            if (age > 89) {
              result[fieldName] = new Date(result[fieldName]).getFullYear() + '-01-01';
            }
          }
          break;
        case 'truncate_to_3_digits':
          if (result[fieldName] && typeof result[fieldName] === 'string') {
            result[fieldName] = result[fieldName].substring(0, 3) + '00';
          }
          break;
        case 'cap_at_90':
          if (typeof result[fieldName] === 'number' && result[fieldName] > 90) {
            result[fieldName] = 90;
          }
          break;
        case 'shift_random_within_year':
          if (result[fieldName] && options.dateShift) {
            const date = new Date(result[fieldName]);
            date.setDate(date.getDate() + options.dateShift);
            result[fieldName] = date.toISOString();
          }
          break;
      }
    }
  }

  return result;
}

function calculateAge(dateOfBirth) {
  const today = new Date();
  const birth = new Date(dateOfBirth);
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return age;
}

/**
 * NEW v2: Create a versioned copy of a vertex
 */
export function createVersionedVertex(label, originalProperties, modifiedBy, modificationReason) {
  const now = new Date().toISOString();

  // Create the new version
  const newVersion = {
    ...originalProperties,
    _version: (originalProperties._version || 0) + 1,
    _validFrom: now,
    _validTo: null,
    _modifiedBy: modifiedBy,
    _modificationReason: modificationReason,
    _isCurrent: true
  };

  // Update properties to mark old version as superseded
  const oldVersionUpdate = {
    _validTo: now,
    _isCurrent: false
  };

  return {
    newVersion,
    oldVersionUpdate
  };
}

// =============================================================================
// DEFAULT EXPORT
// =============================================================================

export default {
  VertexLabels,
  EdgeLabels,
  VertexSchemas,
  CompositeIndexes,
  FullTextIndexes,
  EncryptionRequirements,
  DeidentificationRules,
  AccessLevels,
  SensitivityLevels,
  PHIClassifications,
  IntentModes,
  CodeSystems,
  HEDISMeasures,
  ConsentTypes,
  InteractionSeverity,
  validateVertex,
  detectPHIClassification,
  vertexContainsPHI,
  getPHIFields,
  deidentifyRecord,
  createVersionedVertex
};
