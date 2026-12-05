# Metalligent Healthcare Platform
## Comprehensive Functional & Architectural Documentation

---

# Executive Summary

**Metalligent Healthcare** is an enterprise-grade AI platform purpose-built for healthcare organizations. It combines clinical decision support, HIPAA-compliant governance, and autonomous administrative agents into a unified system that can reason about healthcare data, enforce policies, and ensure clinical correctness.

### What Makes It Unique

1. **Intent-Driven Architecture** - Automatically classifies requests into healthcare modes (Clinical Decision Support, PHI Protection, Emergency Triage, etc.) with mode-specific constraints
2. **Policy-First Governance** - Every operation passes through a policy engine with healthcare-specific rules before execution
3. **Correctness Assurance** - Validates AI outputs against medical ground truth with 7 specialized AI experts (Clinical Pharmacist, Physician, Lab Specialist, etc.) providing structured decisions with risk analysis and certainty levels
4. **Autonomous Admin Agents** - Two Claude-powered agents (70+ tools for platform admin, 27+ tools for healthcare admin) that can be commanded in natural language
5. **ReAct Loop Reasoning** - Dynamic AI reasoning with tool calling for complex clinical scenarios
6. **Contract-Enforced Outputs** - All AI outputs are wrapped in validated envelopes with schemas

---

# Part 1: Core Architecture

## 1.1 System Layers

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         API LAYER (Express.js)                          │
│   Healthcare Routes │ Admin Routes │ Analytics │ Workflows │ Graph      │
├─────────────────────────────────────────────────────────────────────────┤
│                      HEALTHCARE INTELLIGENCE LAYER                       │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────────┐   │
│  │   Intent    │ │   Policy    │ │  Knowledge  │ │     Recipe      │   │
│  │   Router    │ │   Engine    │ │   Engine    │ │     Engine      │   │
│  └─────────────┘ └─────────────┘ └─────────────┘ └─────────────────┘   │
│                              │                                           │
│                    ┌─────────▼─────────┐                                │
│                    │  ReAct Orchestrator │                              │
│                    │   (Dynamic Reasoning) │                            │
│                    └─────────┬─────────┘                                │
│                              │                                           │
│  ┌─────────────┐ ┌──────────▼──────────┐ ┌────────────────────────┐    │
│  │  Reasoning  │ │ Correctness Assurance │ │  Admin Agents (2)     │    │
│  │  Artifacts  │ │  (Ground Truth + Cal) │ │  70+ / 27+ tools      │    │
│  └─────────────┘ └─────────────────────┘ └────────────────────────┘    │
├─────────────────────────────────────────────────────────────────────────┤
│                        DATA LAYER                                        │
│  ┌──────────────────┐  ┌──────────────────┐  ┌────────────────────┐    │
│  │   Cosmos DB      │  │    ArangoDB      │  │      Redis         │    │
│  │  (Healthcare     │  │  (Multi-tenant   │  │   (Caching +       │    │
│  │   Graph)         │  │   Metadata)      │  │    Sessions)       │    │
│  └──────────────────┘  └──────────────────┘  └────────────────────┘    │
├─────────────────────────────────────────────────────────────────────────┤
│                    ORCHESTRATOR (100+ Services)                          │
│   LLM │ Metadata │ Workflow │ Permission │ Compliance │ Integration     │
└─────────────────────────────────────────────────────────────────────────┘
```

## 1.2 Key Architectural Patterns

### Contract-First Design
Every output is wrapped in an **envelope** with:
- **Header**: Schema ID, version, trace ID, timestamp
- **Payload**: The actual data, validated against Zod schema
- **Meta**: Processing metadata, audit info

### Multi-Tenant Isolation
- Per-organization collections in ArangoDB
- Org context middleware enforces isolation
- RBAC scopes all operations to authorized orgs

### Event-Driven Processing
- EventSystem publishes domain events
- WebSocket server streams to clients
- Audit trail captured automatically

---

# Part 2: Healthcare Intelligence System

## 2.1 Intent Detection & Mode Routing

The system automatically classifies every request into one of 6 healthcare intent modes:

| Mode | Priority | Use Case | Constraints |
|------|----------|----------|-------------|
| **EMERGENCY_TRIAGE** | 0 (Highest) | Emergency prioritization | Full PHI access, immediate response |
| **PHI_PROTECTION** | 0 | Maximum data protection | No external calls, full audit, redacted output |
| **CLINICAL_DECISION_SUPPORT** | 1 | Diagnosis, treatment decisions | Patient context required, encrypted PHI |
| **COMPLIANCE_AUDIT** | 1 | HIPAA checking | Audit-only access, no modifications |
| **CARE_COORDINATION** | 2 | Multi-provider coordination | Need-to-know PHI access |
| **POPULATION_HEALTH** | 3 | Analytics across patients | De-identified data only |

### Intent Detection Flow

```
User Query → Intent Pattern Matching → Mode Selection → Policy Validation → Recipe/ReAct
     │              │                        │                │
     │         8 patterns:              Context-based:    Apply rules:
     │         - patient-summary        - Emergency?      - PHI handling
     │         - drug-interaction       - Contains PHI?   - Audit level
     │         - lab-interpretation     - Multi-org?      - Access control
     │         - diagnosis-coding
     │         - care-gap-analysis
     │         - triage-assessment
     │         - risk-stratification
     └─────────────────────────────────────────────────────────────────→ Response
```

### Mode Constraints (Enforced Automatically)

```javascript
CLINICAL_DECISION_SUPPORT: {
  requiresPatientContext: true,    // Must have patient ID
  auditLevel: 'full',              // Every action logged
  phiHandling: 'encrypted',        // PHI encrypted in transit
  allowedRecipes: [                // Only these recipes available
    'patient-summary', 'drug-interaction', 'lab-interpretation',
    'diagnosis-coding', 'treatment-recommendation', 'care-gap-analysis'
  ]
}
```

---

## 2.2 Policy Engine

Every operation passes through the policy engine before execution.

### Healthcare Policy Rules (Priority-Ordered)

| Priority | Rule | Action |
|----------|------|--------|
| 250 | Block PHI bulk exports without approval | **BLOCK** |
| 220 | Block schema deletions without approval | **BLOCK** |
| 200 | Enforce PHI_PROTECTION mode for PHI data | **MODE SWITCH** |
| 180 | Enhanced handling for PII fields | **VALIDATE** |
| 175 | Require audit for sensitive operations | **AUDIT** |
| 150 | Block deployments during clinical hours (7am-7pm) | **BLOCK** |
| 140 | Require test coverage for migrations | **VALIDATE** |
| 100 | Warn on automation changes during business hours | **WARN** |
| 1 | Default guardrail enforcement | **ENFORCE** |

### Policy Evaluation Example

```javascript
// Request: Delete patient field from schema
PolicyEngine.evaluate({
  operation: 'schema_change',
  changeType: 'delete',
  affectedFields: ['Patient.SSN']
})

// Result:
{
  allowed: false,
  blockedBy: 'block-schema-deletion',
  reason: 'Schema deletions require approval workflow',
  requiredAction: 'require-approval',
  approvers: ['schema-admin', 'compliance-officer']
}
```

---

## 2.3 Knowledge Engine

Provides domain knowledge for healthcare operations.

### Built-in Heuristics

**PHI Field Detection** - Pattern-based identification:
```javascript
patterns: [
  /ssn|social.?security/i,
  /mrn|medical.?record/i,
  /dob|date.?of.?birth|birth.?date/i,
  /patient.?name|first.?name|last.?name/i,
  /address|street|city|zip|postal/i,
  /phone|fax|email/i,
  /insurance.?id|policy.?number/i,
  /diagnosis|condition|icd/i
]
```

**Healthcare Object Patterns**:
- Patient, Encounter, Diagnosis, Medication
- LabResult, Procedure, Provider, Facility
- Insurance, Allergy, VitalSigns, Appointment

**Automation Best Practices**:
- PHI fields require encryption at rest
- Audit logging mandatory for patient data access
- Batch operations on PHI must run off-hours
- External API calls require data minimization

---

## 2.4 Recipe Engine

Executes predefined multi-step workflows for common healthcare tasks.

### Available Healthcare Recipes

| Recipe | Purpose | Steps |
|--------|---------|-------|
| `phi-field-audit` | Audit all PHI fields and access | Query graph → Classify fields → Generate report |
| `field-impact-analysis` | Analyze impact of field changes | Find dependents → Check automations → Risk score |
| `migration-readiness-check` | Assess data migration safety | Validate schema → Check PHI → Coverage report |
| `clinical-hours-deployment-check` | Validate deployment timing | Check time → Evaluate criticality → Approve/Block |
| `compliance-audit-report` | Generate HIPAA compliance report | Collect policies → Check violations → Format report |
| `automation-phi-scan` | Scan automation for PHI handling | Find flows → Detect PHI access → Flag issues |

### Recipe Step Types

```javascript
// Query step - Gremlin graph query
{ type: 'query', query: "g.V().hasLabel('Patient').out('HAS_DIAGNOSIS')" }

// Transform step - Data transformation
{ type: 'transform', operations: [{ op: 'map', field: 'code', to: 'icd10' }] }

// Validate step - Rule validation
{ type: 'validate', rules: ['phi_encrypted', 'audit_enabled'] }

// Analyze step - Pattern analysis
{ type: 'analyze', extract: ['risk_factors', 'access_patterns'] }

// Aggregate step - Combine results
{ type: 'aggregate', sources: ['step1', 'step2'], method: 'merge' }
```

---

## 2.5 ReAct Loop (Dynamic Reasoning)

For requests that don't match a predefined recipe, the system uses ReAct (Reasoning + Acting):

```
┌─────────────────────────────────────────────────────────┐
│                    ReAct Loop                           │
│                                                         │
│   ┌─────────┐    ┌─────────┐    ┌─────────────┐        │
│   │ THOUGHT │ →  │ ACTION  │ →  │ OBSERVATION │ ──┐    │
│   │ (LLM    │    │ (Tool   │    │ (Tool       │   │    │
│   │ reasons)│    │  call)  │    │  result)    │   │    │
│   └─────────┘    └─────────┘    └─────────────┘   │    │
│        ↑                                          │    │
│        └──────────────────────────────────────────┘    │
│                   (repeat until conclusion)            │
└─────────────────────────────────────────────────────────┘

Safety Limits:
- MAX_ITERATIONS = 10
- MAX_TOOL_CALLS = 20
- MAX_ACTIONS = 3
```

### Available ReAct Tools

**Data Source Tools:**
- `get_patient_summary` - Demographics, conditions, care summary
- `get_phi_fields` - All PHI-classified fields
- `get_field_dependencies` - Automation/flows using a field
- `get_active_automation` - Active flows, triggers, processes

**Knowledge Tools:**
- `get_healthcare_guidelines` - Clinical guidelines
- `get_automation_constraints` - Best practices
- `check_compliance` - HIPAA checking

**Action Tools:**
- `create_audit_entry` - Log audit events
- `request_approval` - Escalate for approval
- `send_alert` - Security/clinical alerts

---

## 2.6 Reasoning & Decision Artifacts

Every decision is captured in a structured **Decision Artifact**:

```javascript
{
  id: "decision_1234567890",
  timestamp: "2024-01-15T10:30:00Z",

  // What was decided
  outcome: "APPROVED",  // APPROVED | DENIED | CONDITIONAL | DEFERRED | ESCALATED
  category: "CLINICAL_DECISION",

  // Why it was decided
  reasoning: {
    reasons: [
      { type: "POLICY", rule: "phi-protection", description: "PHI handled per policy" },
      { type: "KNOWLEDGE", key: "drug-interaction", description: "No interactions found" },
      { type: "GUIDELINE", source: "AHA", description: "Follows cardiac protocol" }
    ],
    confidence: { level: "HIGH", value: 0.92 }
  },

  // Evidence chain
  policyTrace: [{ ruleId: "rule-1", matched: true, outcome: "allow" }],
  knowledgeUsed: [{ key: "cardiac-guidelines", category: "clinical" }],

  // Correctness validation
  correctness: {
    status: "VALIDATED",
    assertions: { total: 5, passed: 5, failed: 0 },
    groundTruthSources: ["clinical-guidelines", "drug-database"]
  },

  // Full audit trail
  audit: { createdAt: "...", createdBy: "system", version: 1 }
}
```

---

# Part 3: Correctness Assurance (Phase 9)

## 3.1 The Problem This Solves

> **Deterministic ≠ Correct**
>
> A system can produce the same wrong answer every time. The platform needed:
> - ✅ Reproducibility (had this)
> - ✅ Auditability (had this)
> - ✅ Policy compliance (had this)
> - ❌ **Clinical correctness validation** (needed this)

## 3.2 Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    CORRECTNESS ASSURANCE LAYER                          │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────────┐  │
│  │   Ground Truth   │  │    Assertion     │  │    Calibration       │  │
│  │    Registry      │  │     Engine       │  │    Framework         │  │
│  │                  │  │                  │  │                      │  │
│  │  - Terminology   │  │  - CODE_VALID    │  │  - Test Suites       │  │
│  │  - Drug Data     │  │  - VALUE_IN_RANGE│  │  - Accuracy Metrics  │  │
│  │  - Ref Ranges    │  │  - NO_CONTRA     │  │  - Regression Check  │  │
│  │  - Guidelines    │  │  - GUIDELINE     │  │                      │  │
│  └────────┬─────────┘  └────────┬─────────┘  └──────────┬───────────┘  │
│           │                     │                       │               │
│           ▼                     ▼                       ▼               │
│  ┌─────────────────────────────────────────────────────────────────┐   │
│  │                   CORRECTNESS ENVELOPE                           │   │
│  │                                                                  │   │
│  │  - evidenceBasis[]     (what supports this claim)               │   │
│  │  - assertions[]        (what was validated)                     │   │
│  │  - uncertaintyBounds   (confidence intervals)                   │   │
│  │  - reviewRequirement   (AI expert threshold)                    │   │
│  │  - calibrationRef      (benchmark comparison)                   │   │
│  └──────────────────────────────┬──────────────────────────────────┘   │
│                                 │                                       │
│                    ┌────────────▼────────────┐                         │
│                    │   AI EXPERT REGISTRY    │                         │
│                    │   (7 Specialized AIs)   │                         │
│                    └────────────┬────────────┘                         │
│                                 │                                       │
│    ┌─────────────┬──────────────┼──────────────┬─────────────┐        │
│    ▼             ▼              ▼              ▼             ▼        │
│ ┌────────┐ ┌──────────┐ ┌────────────┐ ┌──────────┐ ┌────────────┐   │
│ │Clinical│ │Physician │ │    Lab     │ │  Drug    │ │  Medical   │   │
│ │Pharma- │ │   AI     │ │ Specialist │ │Interact- │ │  Director  │   │
│ │cist AI │ │          │ │    AI      │ │ ion AI   │ │    AI      │   │
│ └────┬───┘ └────┬─────┘ └─────┬──────┘ └────┬─────┘ └──────┬─────┘   │
│      │          │             │             │              │          │
│      └──────────┴──────┬──────┴─────────────┴──────────────┘          │
│                        ▼                                               │
│  ┌─────────────────────────────────────────────────────────────────┐  │
│  │                 AI EXPERT DECISION CONTRACT                      │  │
│  │                                                                  │  │
│  │  decision: approve | reject | modify | escalate                 │  │
│  │  certainty: { level, score, factors, limitations }              │  │
│  │  riskAnalysis: { overallRisk, riskScore, riskFactors, action }  │  │
│  │  rationale: Evidence-based explanation                          │  │
│  │  evidenceBasis: [{ source, finding, weight }]                   │  │
│  └─────────────────────────────────────────────────────────────────┘  │
│                                 │                                       │
│         ┌───────────────────────┼───────────────────────┐              │
│         ▼                       ▼                       ▼              │
│  ┌──────────────┐      ┌──────────────┐      ┌──────────────┐         │
│  │   Outcome    │      │   Feedback   │      │  Auto-       │         │
│  │   Tracking   │      │   Analyzer   │      │  Escalation  │         │
│  └──────────────┘      └──────────────┘      └──────────────┘         │
└─────────────────────────────────────────────────────────────────────────┘
```

## 3.3 Ground Truth Registry

Links AI outputs to authoritative sources:

| Source Type | Examples | Update Frequency |
|-------------|----------|------------------|
| **Terminology** | ICD-10, SNOMED CT, LOINC, RxNorm | Quarterly |
| **Drug Data** | First Databank, Medi-Span | Daily |
| **Guidelines** | NICE, AHA, USPSTF | As published |
| **Reference Ranges** | Lab ranges by age/sex | Yearly |
| **Formularies** | Insurance formulary lists | Monthly |
| **Contraindications** | Drug-drug, drug-condition | Daily |

### Example: Lab Value Evaluation

```javascript
// Query ground truth for glucose reference range
const result = await registry.evaluateLabValue('glucose', 95, 'mg/dL', { sex: 'male', age: 45 });

// Result:
{
  found: true,
  flag: 'normal',           // normal | high | low | critical_high | critical_low
  inRange: true,
  referenceRange: { low: 70, high: 100, criticalLow: 50, criticalHigh: 400 },
  interpretation: "Glucose is within normal limits at 95 mg/dL",
  source: "reference-ranges",
  confidence: 1.0
}
```

## 3.4 Assertion Engine

Creates testable claims that can be validated against ground truth:

| Assertion Type | What It Validates | Example |
|----------------|-------------------|---------|
| **CODE_VALID** | Code exists in terminology | "ICD-10 code J18.9 is valid" |
| **VALUE_IN_RANGE** | Value within reference range | "Creatinine 1.2 is normal for adult male" |
| **NO_CONTRAINDICATION** | No drug/condition conflicts | "Metformin ok with eGFR 45" |
| **GUIDELINE_ALIGNED** | Matches clinical guideline | "A1c target <7% for diabetic" |
| **LOGICAL_CONSISTENT** | No internal contradictions | "Diagnosis and treatment match" |
| **TEMPORALLY_VALID** | Timing makes clinical sense | "Post-op antibiotics within 24h" |

### Assertion Validation Flow

```javascript
// Create assertion
const assertion = createRangeAssertion({
  test: 'glucose',
  value: 250,
  unit: 'mg/dL',
  expectation: 'NORMAL',  // We expect it to be normal
  severity: 'MAJOR'
});

// Validate against ground truth
const validated = await validateRangeAssertion(assertion, groundTruthRegistry);

// Result:
{
  valid: false,
  violations: [{
    code: 'VALUE_NOT_NORMAL',
    message: 'Glucose 250 mg/dL is HIGH, expected normal range 70-100',
    severity: 'MAJOR',
    groundTruthRef: 'reference-ranges'
  }]
}
```

## 3.5 Calibration Framework

Benchmarks system outputs against known-correct answers:

```javascript
// Define calibration test case
{
  testId: 'glucose-critical-detection',
  category: 'lab_interpretation',
  input: {
    scenario: 'Critical glucose level',
    data: { test: 'glucose', value: 450, unit: 'mg/dL' }
  },
  expectedOutput: {
    value: { flag: 'critical_high' },
    source: 'Clinical Guidelines',
    expertValidated: true
  },
  difficulty: 'intermediate',
  clinicalRisk: 'critical'
}

// Run calibration
const run = await framework.runTestSuite('lab_interpretation');

// Results:
{
  accuracy: 1.0,        // 100% accuracy
  passed: 3,
  failed: 0,
  totalTests: 3,
  trend: { significantRegression: false }
}
```

## 3.6 AI Expert Registry

When outputs are uncertain or require domain-specific review, they are routed to **specialized AI experts** - each with its own system prompt, knowledge packs, and output contract.

### Available AI Experts

| AI Expert | Specialty | Knowledge Packs | Escalates To |
|-----------|-----------|-----------------|--------------|
| **Clinical Pharmacist AI** | Drug interactions, dosing, contraindications | drug_interactions, dosing_guidelines, contraindications | Physician AI |
| **Physician AI** | Diagnosis, treatment, clinical guidelines | clinical_guidelines, diagnostic_criteria, treatment_protocols | Medical Director AI |
| **Lab Specialist AI** | Lab interpretation, reference ranges | lab_reference_ranges, critical_values, test_methodology | Physician AI |
| **Drug Interaction AI** | Drug-drug, drug-condition interactions | drug_interactions, contraindications, pharmacokinetics | Clinical Pharmacist AI |
| **Coding Specialist AI** | ICD-10, SNOMED CT, LOINC validation | icd10_codes, snomed_ct, loinc, cpt_codes | Compliance AI |
| **Compliance AI** | HIPAA, regulatory, audit requirements | hipaa_rules, audit_requirements, phi_handling | Medical Director AI |
| **Medical Director AI** | Final authority, complex/escalated cases | ALL knowledge packs | None (final) |

### AI Expert Decision Contract

Every AI expert decision follows a strict contract with risk analysis and certainty:

```javascript
// AI Expert Decision Output Contract
{
  // Core decision
  decision: 'approve' | 'reject' | 'modify' | 'escalate',
  rationale: 'Detailed evidence-based explanation',

  // Certainty Assessment (quantified confidence)
  certainty: {
    level: 'certain' | 'high_confidence' | 'moderate' | 'low_confidence' | 'uncertain',
    score: 0.0 - 1.0,
    factors: ['Evidence supporting certainty'],
    limitations: ['What limits certainty']
  },

  // Risk Analysis (structured risk assessment)
  riskAnalysis: {
    overallRisk: 'critical' | 'high' | 'moderate' | 'low' | 'minimal',
    riskScore: 0 - 4,
    riskFactors: [{
      factor: 'Description of risk',
      severity: 'critical' | 'high' | 'moderate' | 'low',
      likelihood: 'certain' | 'likely' | 'possible' | 'unlikely',
      mitigation: 'How to mitigate this risk'
    }],
    recommendedAction: 'What to do given the risk level'
  },

  // Supporting details
  warnings: ['Safety concerns'],
  modifications: { /* corrected output if decision is modify */ },
  recommendations: ['Follow-up suggestions'],

  // Evidence basis
  evidenceBasis: [{
    source: 'Ground truth source consulted',
    finding: 'What was found',
    weight: 0.0 - 1.0
  }]
}
```

### Certainty Levels

| Level | Score | Description | Action |
|-------|-------|-------------|--------|
| **CERTAIN** | ≥0.95 | High confidence based on definitive evidence | Proceed automatically |
| **HIGH_CONFIDENCE** | 0.80-0.94 | Strong supporting evidence with minimal uncertainty | Proceed with logging |
| **MODERATE** | 0.60-0.79 | Reasonable evidence but some uncertainty remains | Consider escalation |
| **LOW_CONFIDENCE** | 0.35-0.59 | Limited evidence, significant uncertainty | Escalate to senior expert |
| **UNCERTAIN** | <0.35 | Insufficient evidence to make confident decision | Block + escalate |

### Risk Levels

| Level | Score | Description | Required Action |
|-------|-------|-------------|-----------------|
| **CRITICAL** | 4 | Immediate patient safety concern | Block and escalate immediately |
| **HIGH** | 3 | Significant safety/compliance concern | Requires senior AI expert review |
| **MODERATE** | 2 | Notable concern requiring attention | Proceed with caution, monitor |
| **LOW** | 1 | Minor concern with low impact | Proceed with standard monitoring |
| **MINIMAL** | 0 | No significant concerns | Proceed normally |

### AI Expert Invocation Flow

```javascript
// 1. Review trigger detected (low confidence, assertion failure, etc.)
const review = await workflow.createReviewRequest({
  target: { artifactId: 'decision-001', correctnessEnvelopeId: 'env-001' },
  trigger: { type: 'low_confidence', details: 'Confidence 0.65 below 0.7 threshold' },
  reviewerRole: AIExpertType.CLINICAL_PHARMACIST,
  urgency: 'routine'
});

// 2. AI Expert automatically invoked with specialized prompt + knowledge
// The AI Expert reviews the decision using its domain-specific knowledge

// 3. AI Expert returns structured decision
{
  decision: 'approve',
  certainty: {
    level: 'high_confidence',
    score: 0.88,
    factors: ['Drug interaction database confirms no conflicts', 'Dosing within guidelines'],
    limitations: ['No renal function data available']
  },
  riskAnalysis: {
    overallRisk: 'low',
    riskScore: 1,
    riskFactors: [{
      factor: 'Missing renal function data',
      severity: 'low',
      likelihood: 'possible',
      mitigation: 'Recommend eGFR check before next dose adjustment'
    }],
    recommendedAction: 'Proceed with standard monitoring'
  },
  rationale: 'Metformin 500mg is appropriate. FDA drug interaction database shows no conflicts with current medications. Dosing aligns with ADA guidelines for T2DM.',
  evidenceBasis: [
    { source: 'drug-interactions', finding: 'No interactions found', weight: 0.95 },
    { source: 'reference-ranges', finding: 'Standard dosing range', weight: 0.90 }
  ]
}
```

### Auto-Escalation Rules

| Condition | Action |
|-----------|--------|
| Risk level = CRITICAL | Auto-escalate to Medical Director AI |
| Risk level = HIGH and threshold not set to 'critical' | Auto-escalate to senior expert |
| Certainty < confidenceThreshold (default 0.7) | Auto-escalate in chain |
| Unable to parse AI response | Escalate with 'uncertain' status |

### AI Expert Prompt Template

Each AI expert has a specialized prompt template that ensures structured output:

```markdown
Review the following clinical decision:

**Decision Type:** {{decisionType}}
**Context:** {{context}}
**Output to Review:** {{output}}
**Trigger Reason:** {{triggerReason}}

**Ground Truth Available:**
{{groundTruthSummary}}

Provide your structured review:

## DECISION
[approve | reject | modify | escalate]

## CERTAINTY ASSESSMENT
- LEVEL: [certain | high_confidence | moderate | low_confidence | uncertain]
- SCORE: [0.0 to 1.0]
- FACTORS: [List factors supporting your certainty]
- LIMITATIONS: [What limits your certainty, if any]

## RISK ANALYSIS
- OVERALL_RISK: [critical | high | moderate | low | minimal]
- RISK_SCORE: [0-4]
- RISK_FACTORS:
  * [Factor 1]: severity=[...], likelihood=[...], mitigation=[...]
- RECOMMENDED_ACTION: [What should be done given the risk level]

## RATIONALE
[Detailed evidence-based explanation for your decision]

## WARNINGS
[Any safety concerns - bullet list]

## EVIDENCE_BASIS
[List sources and findings that support your decision]
```

## 3.7 Outcome Tracking & Feedback

Learns from real-world outcomes to improve over time:

```javascript
// Record outcome
await tracker.recordOutcome({
  decisionRef: { artifactId: 'decision-001', timestamp: '2024-01-15T10:30:00Z' },
  outcome: {
    type: 'positive_outcome',  // or 'adverse_event', 'near_miss', etc.
    description: 'Patient improved with prescribed treatment',
    severity: 'none'
  },
  category: 'clinical_decision'
});

// Assess retrospectively
await tracker.assessOutcome(outcomeId, {
  decisionWasCorrect: true,
  assessedBy: 'physician-001'
});

// Analyze patterns
const analysis = analyzer.analyze(outcomes);
// Returns: patterns, recommendations, learning actions
```

## 3.8 Full Correctness Stack Integration

The entire correctness assurance system is available as a unified stack:

```javascript
// Create the full correctness stack
const stack = await createCorrectnessStack({
  groundTruthOptions: { enableBuiltInRanges: true },
  autoInvokeAI: true,  // AI experts review automatically
  llmProvider: anthropicProvider  // LLM for AI expert invocation
});

// Evaluate a decision artifact
const envelope = await stack.evaluate(artifact, { recipeId: 'drug-interaction-check' });

// Quick check for simple validations
const result = await stack.quickCheck(artifact, assertions);

// Run calibration suite
const calibrationRun = await stack.runCalibration('lab_interpretation');

// Request explicit AI expert review
const review = await stack.requestReview({
  target: { artifactId: artifact.id },
  trigger: { type: 'manual_request', details: 'User requested review' },
  reviewerRole: AIExpertType.PHYSICIAN
});

// Record outcome for learning
const outcome = await stack.recordOutcome({
  decisionRef: { artifactId: artifact.id },
  outcome: { type: 'positive_outcome', description: 'Success' }
});

// Get statistics
const stats = stack.expertReviewWorkflow.getStats();
// { pending, completed, aiDecisionRate, aiExpertStats: { totalExperts, byType } }
```

---

# Part 4: Autonomous Admin Agents

## 4.1 Platform Admin Agent (70+ Tools)

Claude-powered agent for Servient platform administration.

### Tool Categories

| Category | Tools | Examples |
|----------|-------|----------|
| **Organization Management** | 5 | create_organization, list_organizations, update_organization |
| **Salesforce Integration** | 4 | add_salesforce_connection, test_salesforce_connection |
| **Service Configuration** | 3 | configure_org_services, get_service_status |
| **Feature Flags** | 5 | enable_feature, disable_feature, rollout_feature |
| **Prompt Management** | 4 | list_prompts, update_prompt, activate_prompt |
| **LLM Configuration** | 3 | get_llm_config, update_llm_config, test_llm_connection |
| **AI-Powered LLM Recommendations** | 7 | analyze_llm_usage, recommend_llm_settings, apply_llm_profile |
| **Cache Management** | 9 | inspect_cache, clear_cache_layer, validate_schema |
| **User Management** | 11 | create_user, update_user, assign_user_to_org |
| **Session & Security** | 7 | list_active_sessions, revoke_session, view_audit_log |
| **Alerting** | 8 | configure_alert, test_notification_channel |
| **Scheduled Tasks** | 8 | create_scheduled_task, trigger_task_now |
| **Cost Management** | 7 | get_llm_costs, set_spending_limit, get_cost_forecast |
| **Compliance** | Various | compliance_audit, policy_check |
| **Graph Queries** | 5 | execute_gremlin, get_graph_stats |

### LLM Configuration Profiles

| Profile | Temperature | Use Case |
|---------|-------------|----------|
| `code-generation` | 0.1 | Apex, triggers, flows |
| `workflow-analysis` | 0.3 | Metadata analysis, transforms |
| `complex-reasoning` | 0.5 (Opus) | Architecture, security decisions |
| `quick-tasks` | 0.2 (Haiku) | Classifications, simple queries |
| `creative-content` | 0.7 | Documentation, explanations |
| `structured-extraction` | 0.0 | JSON, schema extraction |

### Natural Language Examples

```
User: "Create a new organization called HealthCorp with Salesforce connection"
Agent: Uses complete_org_setup → Creates org → Configures Salesforce → Auto-configures services

User: "What's causing the high LLM costs this week?"
Agent: Uses get_llm_costs → analyze_llm_usage → get_cost_anomalies → Provides breakdown + recommendations

User: "Enable the new drug-interaction feature for HealthCorp only"
Agent: Uses enable_feature with orgId scope → Audits the change → Confirms enablement

User: "Show me all PHI fields accessed in the last 24 hours"
Agent: Uses audit_phi_access → Filters by timeframe → Formats report
```

## 4.2 Healthcare Admin Agent (27+ Tools)

Claude-powered agent for HIPAA-compliant healthcare administration.

### Tool Categories

| Category | Tools | Examples |
|----------|-------|----------|
| **PHI Protection** | 5 | audit_phi_access, detect_phi_fields, configure_phi_masking |
| **Policy Engine** | 4 | list_policies, evaluate_policy, get_policy_violations |
| **Knowledge Engine** | 4 | query_clinical_knowledge, check_drug_interactions |
| **Intent Modes** | 4 | list_intent_modes, switch_intent_mode |
| **Cosmos Gremlin** | 5 | gremlin_query, find_phi_automations, audit_graph_permissions |
| **Schema Tools** | 3 | get_schema_overview, visualize_schema |
| **Cache Management** | 6 | list_caches, get_llm_cache_stats, warm_cache |

### HIPAA-Aware Behavior

The Healthcare Admin Agent has special safety guidelines:

```
CRITICAL - PHI Protection:
- NEVER expose raw PHI in responses
- ALWAYS mask sensitive identifiers
- Log ALL PHI access attempts
- Require MFA for PHI-related operations

ALWAYS Require Confirmation For:
- PHI policy changes
- De-identification rule updates
- Global feature enables
- User permission escalations
- Knowledge base updates
```

### Natural Language Examples

```
User: "Audit all PHI access for the last 7 days"
Agent: Uses audit_phi_access → Masks identifiers → Generates compliance report

User: "Find all automations that access SSN fields"
Agent: Uses find_phi_automations → Filters by SSN patterns → Lists violating flows

User: "Switch to PHI_PROTECTION mode for this session"
Agent: Uses switch_intent_mode → Confirms constraints activated

User: "Check if metformin interacts with lisinopril"
Agent: Uses check_drug_interactions → Queries drug database → Returns clinical guidance
```

---

# Part 5: Database Architecture

## 5.1 Cosmos DB Gremlin (Healthcare Graph)

Stores healthcare entities and relationships.

### Vertex Types (22)

**Clinical Entities:**
- Patient, Encounter, Diagnosis, Medication, LabResult
- Procedure, Provider, Facility, Insurance
- Allergy, VitalSigns, ClinicalNote, Appointment

**Governance Entities:**
- PolicyRule, KnowledgeEntry, Recipe
- DecisionArtifact, AuditEntry, Reason

### Edge Types (29)

**Patient Relationships:**
```
Patient ──HAS_ENCOUNTER──→ Encounter
Patient ──HAS_DIAGNOSIS──→ Diagnosis
Patient ──PRESCRIBED──→ Medication
Patient ──HAS_LAB_RESULT──→ LabResult
Patient ──UNDERWENT──→ Procedure
```

**Clinical Relationships:**
```
Encounter ──AT_FACILITY──→ Facility
Encounter ──ATTENDED_BY──→ Provider
Diagnosis ──TREATED_WITH──→ Medication
Medication ──CONTRAINDICATED_BY──→ Condition
```

**Governance Relationships:**
```
DecisionArtifact ──GOVERNED_BY──→ PolicyRule
DecisionArtifact ──INFORMED_BY──→ KnowledgeEntry
DecisionArtifact ──EXECUTED_VIA──→ Recipe
```

## 5.2 ArangoDB (Multi-Tenant Metadata)

Stores organizational metadata with tenant isolation.

### Collections

**Global:**
- customers, organizations
- ingestion_jobs, system_config
- api_usage_tracking

**Per-Customer (templated):**
- customer_{id}_metadata
- customer_{id}_analytics
- customer_{id}_changes
- customer_{id}_workflows

## 5.3 Redis (Caching & Sessions)

**Cache Layers:**
- LLM response cache (with semantic matching)
- Graph statistics cache
- Cross-org analysis cache
- Intent mode cache
- Recipe result cache

**Session Management:**
- Active user sessions
- Admin agent conversations
- Real-time WebSocket state

---

# Part 6: API Reference

## 6.1 Healthcare Endpoints

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/healthcare/chat` | POST | Natural language chat with ReAct loop |
| `/api/healthcare/task` | POST | Execute structured healthcare task |
| `/api/healthcare/recipes` | GET | List available recipes |
| `/api/healthcare/modes` | GET | List available intent modes |
| `/api/healthcare/evaluate` | POST | Evaluate artifact for correctness |

## 6.2 Admin Endpoints

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/admin/command` | POST | Send command to Admin Agent |
| `/admin/conversation/:id` | GET | Get conversation history |
| `/admin/tools` | GET | List available admin tools |

## 6.3 Analytics Endpoints

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/analytics/blast-radius` | POST | Calculate change impact |
| `/api/analytics/field-dependencies` | GET | Get field dependency graph |
| `/api/analytics/compliance` | GET | Get compliance status |

---

# Part 7: Service Ecosystem (100+ Services)

The platform includes 100+ specialized services:

### AI & LLM Services
- LLMService, PromptService, AnthropicPool
- PromptContractValidator, PromptCompressionEngine

### Metadata Services
- MetadataService, MetadataIngestionService
- MetadataGraphService, MetadataImageRendererService

### Analysis Services
- BlastRadiusAnalyzerService
- FieldImpactAnalysisService
- ComplianceFieldAnalysisService
- TechnicalDebtAnalysisService

### Workflow Services
- WorkflowOrchestrationService
- WorkflowDiscoveryService
- FlowOptimizerService, FlowDeploymentService

### Permission Services
- PermissionDiscoveryService
- PermissionSecurityAuditService
- OrgAccessControlService

### Integration Services
- SalesforceService, MultiOrgSalesforceService
- GitHubIntegrationService, MuleSoftDiscoveryService

---

# Part 8: Security & Compliance

## 8.1 HIPAA Compliance Features

- **PHI Detection**: Automatic identification of protected health information
- **Field-Level Encryption**: Encryption at rest for sensitive fields
- **Audit Logging**: Complete audit trail for all PHI access
- **Access Control**: Role-based access with need-to-know enforcement
- **Data Masking**: Automatic masking in logs and non-privileged responses
- **De-identification**: Population health mode uses de-identified data only

## 8.2 Authentication & Authorization

- JWT-based authentication
- Role-Based Access Control (RBAC)
- Multi-tenant isolation
- Session management with revocation
- MFA support for sensitive operations

## 8.3 Audit Trail

Every operation is logged with:
- Actor (user/system)
- Action performed
- Resources affected
- Timestamp
- IP address
- Session context
- Policy evaluation trace

---

# Part 9: Deployment & Operations

## 9.1 Environment Modes

| Mode | Database | Use Case |
|------|----------|----------|
| **Development** | Local Cosmos emulator, localhost ArangoDB | Local development |
| **Production** | Azure Cosmos DB, managed ArangoDB | Production deployment |
| **Healthcare** | Minimal routes (admin + healthcare only) | Focused healthcare deployment |

## 9.2 Health Monitoring

- System health tools (CPU, memory, disk)
- Service health checks
- Database connection monitoring
- LLM API health and latency
- Cache hit rate tracking
- Alerting with multiple channels (email, Slack, webhook)

## 9.3 Cost Management

- LLM cost tracking by org, task, model
- Spending limits with alerts
- Cost forecasting
- Anomaly detection
- Usage analytics

---

# Appendix A: File Structure

```
src/
├── index.js                    # Main Express application
├── core/
│   ├── ServientOrchestrator.js # Central orchestrator (100+ services)
│   ├── contracts/              # Contract enforcement system
│   ├── artifacts/              # Structured output artifacts
│   ├── correctness/            # Phase 9: Correctness Assurance
│   │   ├── ground-truth/       # External source adapters
│   │   ├── assertions/         # Testable claims
│   │   ├── calibration/        # Benchmark testing
│   │   ├── review/             # Expert review workflow
│   │   └── feedback/           # Outcome tracking
│   ├── publication/            # Artifact gating
│   └── versioning/             # Schema versioning
├── healthcare/
│   ├── index.js                # Healthcare stack factory
│   ├── intent/                 # Intent detection & routing
│   ├── packs/
│   │   ├── policy/             # Policy engine + rules
│   │   ├── knowledge/          # Knowledge engine
│   │   └── recipe/             # Recipe engine + definitions
│   ├── react/                  # ReAct orchestrator + tools
│   ├── reasoning/              # ReasonBuilder, DecisionArtifact
│   ├── admin/                  # HealthcareAdminAgent + tools
│   └── auth/                   # Healthcare authentication
├── admin/
│   ├── AdminAgent.js           # Platform admin agent (70+ tools)
│   ├── tools/                  # 25+ tool modules
│   ├── storage/                # Audit, feature flags
│   └── AnthropicPool.js        # Rate-limited Claude API
├── database/
│   ├── CosmosGremlinClient.js  # Healthcare graph
│   ├── ArangoMetadataSchema.js # Multi-tenant metadata
│   └── schema/                 # Graph schema definitions
├── api/
│   ├── routes/                 # 30+ route modules
│   └── middleware/             # Auth, RBAC, org context
├── services/                   # 100+ business services
└── utils/                      # Logging, errors, validation
```

---

# Appendix B: Quick Start

## Create Healthcare Stack

```javascript
import { createHealthcareStack } from './src/healthcare/index.js';

const stack = await createHealthcareStack({
  groundTruthOptions: { enableBuiltInRanges: true },
  triggerConfig: { confidenceThreshold: 0.7 }
});

// Chat with the system
const response = await stack.chat("What are the drug interactions for metformin?");

// Execute a structured task
const result = await stack.processTask({
  taskType: 'drug-interaction-check',
  inputs: { medications: ['metformin', 'lisinopril'] }
});

// Evaluate correctness
const correctness = await stack.evaluateCorrectness(decisionArtifact);
```

## Use Admin Agent

```javascript
const result = await adminAgent.processCommand(
  "Enable the new drug-interaction feature for HealthCorp",
  { userId: 'admin-001', role: 'platform_admin' }
);

console.log(result.response);      // Natural language response
console.log(result.toolsUsed);     // Tools that were called
```

---

*Document Version: 1.0*
*Platform Version: 2.7.0*
*Last Updated: February 2026*
