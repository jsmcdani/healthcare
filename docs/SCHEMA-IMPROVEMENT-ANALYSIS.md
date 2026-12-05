# Healthcare Graph Schema - Improvement Analysis

## Executive Summary

This document analyzes the current Healthcare graph schema and provides recommendations for improvements to support production healthcare workflows, regulatory compliance, and advanced clinical decision support.

---

## Current Schema Assessment

### Strengths

1. **Comprehensive Core Entities**: Covers essential healthcare entities (Patient, Encounter, Diagnosis, Medication, etc.)
2. **PHI Classification**: Built-in HIPAA 18 identifier detection
3. **Sensitivity Levels**: Multi-tier data classification (PUBLIC → PHI)
4. **Code System Support**: ICD-10, CPT, LOINC, RxNorm, SNOMED-CT
5. **Validation Functions**: Property validation against schemas
6. **Reasoning Integration**: DecisionArtifact and AuditEntry for AI transparency

### Gaps Identified

| Category | Gap | Impact |
|----------|-----|--------|
| Clinical | No drug interaction edges | Cannot model medication conflicts |
| Clinical | No care gap tracking | Cannot identify overdue screenings |
| Clinical | No treatment plan structure | Cannot model care pathways |
| Temporal | No version history | Cannot track changes over time |
| Compliance | No consent tracking | HIPAA consent requirements |
| Analytics | Missing composite indexes | Query performance issues |
| Relationships | Missing causal links | Cannot trace diagnosis origins |

---

## Recommended Improvements

### 1. New Vertex Types

#### 1.1 CareGap
Track overdue preventive services and screenings.

```javascript
CareGap: {
  required: ['id', 'gapId', 'patientId', 'measureCode'],
  optional: ['measureName', 'category', 'priority', 'status',
             'dueDate', 'lastAssessedDate', 'closedDate',
             'hedisCode', 'nqfCode', 'evidence'],
  indexed: ['gapId', 'patientId', 'measureCode', 'status', 'priority']
}
```

**Rationale**: HEDIS quality measures require tracking care gaps. This enables automated gap detection and closure tracking.

#### 1.2 TreatmentPlan
Structured care plans with goals and interventions.

```javascript
TreatmentPlan: {
  required: ['id', 'planId', 'patientId', 'status'],
  optional: ['title', 'description', 'startDate', 'targetEndDate',
             'authorId', 'conditionId', 'version', 'approvedDate'],
  indexed: ['planId', 'patientId', 'status', 'conditionId']
}
```

**Rationale**: Value-based care requires documented treatment plans. Links diagnoses to interventions.

#### 1.3 CarePlanGoal
Patient-specific measurable goals.

```javascript
CarePlanGoal: {
  required: ['id', 'goalId', 'planId', 'description'],
  optional: ['targetValue', 'targetDate', 'status', 'priority',
             'measureCode', 'currentValue', 'lastAssessedDate'],
  indexed: ['goalId', 'planId', 'status']
}
```

**Rationale**: Outcome tracking requires explicit goals (e.g., "HbA1c < 7%").

#### 1.4 DrugInteraction
Pre-computed drug-drug interactions.

```javascript
DrugInteraction: {
  required: ['id', 'drug1Code', 'drug2Code', 'severity'],
  optional: ['description', 'mechanism', 'clinicalEffect',
             'recommendation', 'evidenceLevel', 'source'],
  indexed: ['drug1Code', 'drug2Code', 'severity']
}
```

**Rationale**: Real-time interaction checking requires indexed interaction data.

#### 1.5 Consent
HIPAA-required consent tracking.

```javascript
Consent: {
  required: ['id', 'consentId', 'patientId', 'consentType', 'status'],
  optional: ['grantedDate', 'expirationDate', 'scope', 'grantor',
             'witnessId', 'documentId', 'revokedDate', 'revokedReason'],
  indexed: ['consentId', 'patientId', 'consentType', 'status']
}
```

**Rationale**: HIPAA requires documented consent for certain PHI uses.

#### 1.6 FamilyHistory
Hereditary risk factors.

```javascript
FamilyHistory: {
  required: ['id', 'patientId', 'relationship', 'condition'],
  optional: ['icdCode', 'onsetAge', 'isDeceased', 'ageAtDeath',
             'notes', 'reportedDate'],
  indexed: ['patientId', 'icdCode', 'relationship']
}
```

**Rationale**: Risk stratification requires family history data.

#### 1.7 ImmunizationRecord
Vaccination tracking.

```javascript
ImmunizationRecord: {
  required: ['id', 'immunizationId', 'patientId', 'vaccineCode'],
  optional: ['vaccineName', 'administrationDate', 'lotNumber',
             'manufacturer', 'site', 'route', 'dose', 'series',
             'administeredBy', 'facilityId', 'expirationDate'],
  indexed: ['immunizationId', 'patientId', 'vaccineCode', 'administrationDate']
}
```

**Rationale**: Immunization tracking is required for quality measures and public health.

#### 1.8 ReferralOrder
Specialist referral tracking.

```javascript
ReferralOrder: {
  required: ['id', 'referralId', 'patientId', 'referringProviderId'],
  optional: ['receivingProviderId', 'specialty', 'priority', 'status',
             'reason', 'diagnosisId', 'requestDate', 'scheduledDate',
             'completedDate', 'notes'],
  indexed: ['referralId', 'patientId', 'status', 'specialty']
}
```

**Rationale**: Care coordination requires referral tracking.

---

### 2. New Edge Types

#### 2.1 Clinical Relationships

| Edge Label | From | To | Purpose |
|------------|------|-----|---------|
| INTERACTS_WITH | Medication | Medication | Drug-drug interactions |
| SUPERSEDES | Medication | Medication | Medication changes |
| RESULTED_FROM | Diagnosis | LabResult | Causal link |
| INDICATES | LabResult | Diagnosis | Diagnostic evidence |
| ADDRESSES | TreatmentPlan | Diagnosis | Plan-condition link |
| HAS_GOAL | TreatmentPlan | CarePlanGoal | Plan goals |
| ACHIEVED_BY | CarePlanGoal | Procedure/Medication | Goal interventions |
| IDENTIFIED_GAP | CareGap | Patient | Gap assignment |
| CLOSES_GAP | Procedure/LabResult | CareGap | Gap closure |
| REFERRED_FOR | ReferralOrder | Diagnosis | Referral reason |
| HAS_FAMILY_HISTORY | Patient | FamilyHistory | Family link |
| HAS_IMMUNIZATION | Patient | ImmunizationRecord | Vaccine record |
| CONSENTED_TO | Patient | Consent | Consent record |

#### 2.2 Temporal Relationships

| Edge Label | Purpose |
|------------|---------|
| PREVIOUS_VERSION | Links to prior version of entity |
| REPLACED_BY | Points to newer version |
| EFFECTIVE_DURING | Time-bounded relationship |

---

### 3. Index Optimizations

#### 3.1 Composite Indexes (New)

```javascript
CompositeIndexes: {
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

  // Audit queries
  'Audit_Actor_Time': ['actor', 'timestamp'],
  'Audit_Entity_Time': ['entityType', 'entityId', 'timestamp']
}
```

#### 3.2 Full-Text Search Indexes

```javascript
FullTextIndexes: [
  'ClinicalNote.content',
  'Diagnosis.description',
  'Procedure.description',
  'Allergy.allergen',
  'KnowledgeEntry.content'
]
```

---

### 4. PHI Handling Enhancements

#### 4.1 Field-Level Encryption Annotations

```javascript
EncryptionRequirements: {
  'Patient.ssn': { algorithm: 'AES-256', keyRotation: '90d' },
  'Patient.dateOfBirth': { algorithm: 'AES-256', keyRotation: '90d' },
  'Insurance.memberId': { algorithm: 'AES-256', keyRotation: '90d' }
}
```

#### 4.2 De-identification Rules

```javascript
DeidentificationRules: {
  'Patient.dateOfBirth': 'generalize_to_year_if_over_89',
  'Patient.zip': 'truncate_to_3_digits',
  'Encounter.admitDate': 'shift_random_within_year',
  'Patient.age': 'cap_at_90'
}
```

#### 4.3 Minimum Necessary Access

```javascript
AccessLevels: {
  TREATMENT: ['Patient.*', 'Diagnosis.*', 'Medication.*', 'Allergy.*'],
  PAYMENT: ['Patient.name', 'Patient.insurance', 'Encounter.charges'],
  OPERATIONS: ['aggregated_only'],
  RESEARCH: ['deidentified_only']
}
```

---

### 5. Temporal Versioning

#### 5.1 Version Tracking Properties

Add to all clinical vertices:

```javascript
VersionProperties: {
  _version: 'integer',           // Version number
  _validFrom: 'datetime',        // When this version became active
  _validTo: 'datetime',          // When this version was superseded (null if current)
  _modifiedBy: 'string',         // Who made the change
  _modificationReason: 'string', // Why (correction, update, etc.)
  _isCurrent: 'boolean'          // Quick filter for current version
}
```

#### 5.2 Audit Trail Integration

```javascript
// Automatic audit entry creation on vertex modification
AuditTriggers: {
  onVertexCreate: true,
  onVertexUpdate: true,
  onVertexDelete: true,  // Soft delete only
  onEdgeCreate: true,
  onSensitiveAccess: true
}
```

---

### 6. Quality Measure Support

#### 6.1 HEDIS Measure Definitions

```javascript
HEDISMeasures: {
  'CDC': {  // Comprehensive Diabetes Care
    required_tests: ['HbA1c', 'Eye Exam', 'Nephropathy Screening'],
    population: 'Diagnosis.icdCode STARTS WITH E11',
    frequency: 'annual'
  },
  'BCS': {  // Breast Cancer Screening
    required_tests: ['Mammogram'],
    population: 'Patient.gender = Female AND Patient.age >= 50',
    frequency: 'biennial'
  },
  'COL': {  // Colorectal Cancer Screening
    required_tests: ['Colonoscopy', 'FIT'],
    population: 'Patient.age >= 50',
    frequency: { colonoscopy: '10y', fit: 'annual' }
  }
}
```

---

## Implementation Priority

| Priority | Change | Effort | Impact |
|----------|--------|--------|--------|
| P0 | CareGap vertex + edges | Medium | High - Quality measures |
| P0 | Consent vertex | Low | High - Compliance |
| P1 | DrugInteraction vertex | Medium | High - Patient safety |
| P1 | Composite indexes | Low | High - Performance |
| P1 | TreatmentPlan + CarePlanGoal | Medium | Medium - Care coordination |
| P2 | Temporal versioning | High | Medium - Audit trail |
| P2 | ImmunizationRecord | Low | Medium - Public health |
| P2 | FamilyHistory | Low | Medium - Risk assessment |
| P3 | Full encryption annotations | Medium | Medium - Security |
| P3 | ReferralOrder | Low | Low - Care coordination |

---

## Migration Strategy

### Phase 1: Non-Breaking Additions
1. Add new vertex types (CareGap, Consent, DrugInteraction)
2. Add new edge types
3. Add composite indexes
4. No changes to existing data

### Phase 2: Enhancement
1. Add TreatmentPlan, CarePlanGoal structures
2. Add ImmunizationRecord, FamilyHistory
3. Populate DrugInteraction from FDA database

### Phase 3: Versioning
1. Add version properties to existing vertices
2. Implement audit triggers
3. Backfill version history where available

---

## Gremlin Instance Setup Script

A setup script will be created to:
1. Create all vertex labels
2. Create all edge labels
3. Create indexes
4. Validate schema
5. Load reference data (drug interactions, HEDIS measures)

See: `scripts/setup-healthcare-gremlin.js`

---

## Appendix: Complete Enhanced Schema

The enhanced schema file will be created at:
`src/database/schema/healthcare-graph-schema-v2.js`

This includes all improvements documented above.
