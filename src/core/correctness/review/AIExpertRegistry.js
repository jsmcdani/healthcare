/**
 * AIExpertRegistry - Registry of specialized AI experts for review tasks
 *
 * Each AI expert has a specialized prompt, contract, and knowledge pack
 * that enables it to provide domain-specific review decisions.
 */

import { Logger } from '../../../utils/logger.js';
import { z } from 'zod';

/**
 * AI Expert types - specialized AI reviewers
 */
export const AIExpertType = {
  CLINICAL_PHARMACIST: 'clinical_pharmacist',
  PHYSICIAN: 'physician',
  NURSE_SPECIALIST: 'nurse_specialist',
  COMPLIANCE_OFFICER: 'compliance_officer',
  DOMAIN_EXPERT: 'domain_expert',
  MEDICAL_DIRECTOR: 'medical_director',
  LAB_SPECIALIST: 'lab_specialist',
  DRUG_INTERACTION_EXPERT: 'drug_interaction_expert',
  CODING_SPECIALIST: 'coding_specialist'
};

/**
 * Certainty levels for AI expert decisions
 */
export const CertaintyLevel = {
  CERTAIN: { value: 1.0, label: 'Certain', description: 'High confidence in decision based on definitive evidence' },
  HIGH_CONFIDENCE: { value: 0.85, label: 'High Confidence', description: 'Strong supporting evidence with minimal uncertainty' },
  MODERATE: { value: 0.65, label: 'Moderate Confidence', description: 'Reasonable evidence but some uncertainty remains' },
  LOW_CONFIDENCE: { value: 0.4, label: 'Low Confidence', description: 'Limited evidence, significant uncertainty' },
  UNCERTAIN: { value: 0.2, label: 'Uncertain', description: 'Insufficient evidence to make confident decision' }
};

/**
 * Risk levels for AI expert decisions
 */
export const RiskLevel = {
  CRITICAL: { value: 4, label: 'Critical', action: 'Block and escalate immediately' },
  HIGH: { value: 3, label: 'High', action: 'Requires senior review before proceeding' },
  MODERATE: { value: 2, label: 'Moderate', action: 'Proceed with caution, monitor closely' },
  LOW: { value: 1, label: 'Low', action: 'Proceed with standard monitoring' },
  MINIMAL: { value: 0, label: 'Minimal', action: 'Proceed normally' }
};

/**
 * AI Expert Output Contract with Risk Analysis
 */
export const AIExpertOutputSchema = z.object({
  // Core decision
  decision: z.enum(['approve', 'reject', 'modify', 'escalate']),
  rationale: z.string().describe('Detailed reasoning for the decision'),

  // Certainty assessment
  certainty: z.object({
    level: z.enum(['certain', 'high_confidence', 'moderate', 'low_confidence', 'uncertain']),
    score: z.number().min(0).max(1),
    factors: z.array(z.string()).describe('Factors contributing to certainty'),
    limitations: z.array(z.string()).optional().describe('What limits certainty')
  }),

  // Risk analysis
  riskAnalysis: z.object({
    overallRisk: z.enum(['critical', 'high', 'moderate', 'low', 'minimal']),
    riskScore: z.number().min(0).max(4),
    riskFactors: z.array(z.object({
      factor: z.string(),
      severity: z.enum(['critical', 'high', 'moderate', 'low']),
      likelihood: z.enum(['certain', 'likely', 'possible', 'unlikely']),
      mitigation: z.string().optional()
    })),
    recommendedAction: z.string()
  }),

  // Supporting details
  modifications: z.any().optional().describe('Corrected output if decision is modify'),
  warnings: z.array(z.string()).optional().describe('Safety warnings'),
  recommendations: z.array(z.string()).optional().describe('Suggested follow-up actions'),

  // Evidence basis
  evidenceBasis: z.array(z.object({
    source: z.string(),
    finding: z.string(),
    weight: z.number().min(0).max(1)
  })).optional()
});

/**
 * AI Expert Configuration Schema
 */
export const AIExpertConfigSchema = z.object({
  expertType: z.string(),
  name: z.string(),
  description: z.string(),

  // Prompt configuration
  systemPrompt: z.string().describe('Base system prompt for this expert'),
  reviewPromptTemplate: z.string().describe('Template for review requests'),

  // Knowledge configuration
  knowledgePacks: z.array(z.string()).describe('Knowledge packs to load'),
  groundTruthSources: z.array(z.string()).describe('Ground truth sources to query'),

  // Contract
  inputContract: z.object({
    requiredFields: z.array(z.string()),
    optionalFields: z.array(z.string()).optional()
  }),
  outputContract: AIExpertOutputSchema,

  // Capabilities
  capabilities: z.array(z.string()).describe('What this expert can review'),
  limitations: z.array(z.string()).optional().describe('What this expert cannot review'),

  // Escalation
  escalatesTo: z.string().optional().describe('Expert type to escalate to'),
  confidenceThreshold: z.number().min(0).max(1).default(0.7)
    .describe('Below this confidence, expert will escalate'),
  riskEscalationThreshold: z.enum(['critical', 'high', 'moderate']).default('high')
    .describe('Risk level that triggers automatic escalation')
});

/**
 * AI Expert Registry
 */
export class AIExpertRegistry {
  constructor(options = {}) {
    this.logger = new Logger('AIExpertRegistry');
    this.experts = new Map();
    this.llmProvider = options.llmProvider;
    this.knowledgeEngine = options.knowledgeEngine;
    this.groundTruthRegistry = options.groundTruthRegistry;
    this.initialized = false;
  }

  /**
   * Initialize with default experts
   */
  async initialize() {
    this.logger.info('Initializing AI Expert Registry');

    // Register built-in experts
    await this.registerBuiltInExperts();

    this.initialized = true;
    this.logger.info('AI Expert Registry initialized', {
      expertCount: this.experts.size
    });
  }

  /**
   * Register built-in AI experts
   */
  async registerBuiltInExperts() {
    const builtInExperts = [
      // Clinical Pharmacist AI Expert
      {
        expertType: AIExpertType.CLINICAL_PHARMACIST,
        name: 'Clinical Pharmacist AI',
        description: 'Specialized in medication review, drug interactions, and dosing',
        systemPrompt: `You are a Clinical Pharmacist AI expert. Your role is to review clinical decisions related to medications, drug interactions, dosing, and pharmaceutical safety.

You have access to:
- Drug interaction databases (FDA, First Databank)
- Reference ranges for drug levels
- Clinical pharmacology guidelines
- Contraindication databases

When reviewing, you must:
1. Check all drug-drug interactions
2. Verify dosing is appropriate for patient context (age, weight, renal function)
3. Identify any contraindications
4. Flag critical safety concerns immediately
5. Provide evidence-based rationale for your decisions

Your output must be structured and actionable.`,
        reviewPromptTemplate: `Review the following clinical decision:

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
  * [Factor 1]: severity=[critical|high|moderate|low], likelihood=[certain|likely|possible|unlikely], mitigation=[if any]
- RECOMMENDED_ACTION: [What should be done given the risk level]

## RATIONALE
[Detailed evidence-based explanation for your decision]

## WARNINGS
[Any safety concerns - bullet list]

## MODIFICATIONS
[If decision is "modify", provide the corrected output]

## RECOMMENDATIONS
[Additional follow-up suggestions]

## EVIDENCE_BASIS
[List sources and findings that support your decision]`,
        knowledgePacks: ['drug_interactions', 'dosing_guidelines', 'contraindications'],
        groundTruthSources: ['drug-interactions', 'reference-ranges'],
        inputContract: {
          requiredFields: ['decisionType', 'output', 'triggerReason'],
          optionalFields: ['patientContext', 'medications', 'labValues']
        },
        outputContract: {
          decision: 'approve',
          rationale: '',
          confidence: 0,
          modifications: null,
          warnings: [],
          recommendations: []
        },
        capabilities: [
          'drug_interaction_review',
          'dosing_verification',
          'contraindication_check',
          'medication_safety',
          'therapeutic_monitoring'
        ],
        escalatesTo: AIExpertType.PHYSICIAN,
        confidenceThreshold: 0.7
      },

      // Physician AI Expert
      {
        expertType: AIExpertType.PHYSICIAN,
        name: 'Physician AI',
        description: 'Specialized in clinical diagnosis, treatment decisions, and care protocols',
        systemPrompt: `You are a Physician AI expert. Your role is to review clinical decisions related to diagnosis, treatment plans, and care protocols.

You have access to:
- Clinical guidelines (AHA, IDSA, USPSTF, etc.)
- Diagnostic criteria (DSM-5, ICD-10)
- Treatment protocols
- Lab reference ranges

When reviewing, you must:
1. Verify diagnostic reasoning is sound
2. Check treatment aligns with guidelines
3. Ensure appropriate diagnostic workup
4. Identify any contraindications or safety concerns
5. Consider differential diagnoses

Your decisions must be evidence-based and patient-safety focused.`,
        reviewPromptTemplate: `Review the following clinical decision:

**Decision Type:** {{decisionType}}
**Clinical Context:** {{context}}
**Output to Review:** {{output}}
**Trigger Reason:** {{triggerReason}}

**Patient Information:**
{{patientContext}}

**Ground Truth Available:**
{{groundTruthSummary}}

Please provide your review decision with:
1. DECISION: approve | reject | modify | escalate
2. CONFIDENCE: 0.0 to 1.0
3. RATIONALE: Clinical reasoning
4. WARNINGS: Safety concerns or red flags
5. MODIFICATIONS: If applicable, corrected clinical output
6. RECOMMENDATIONS: Additional clinical considerations`,
        knowledgePacks: ['clinical_guidelines', 'diagnostic_criteria', 'treatment_protocols'],
        groundTruthSources: ['terminology-fhir', 'reference-ranges'],
        inputContract: {
          requiredFields: ['decisionType', 'output', 'triggerReason'],
          optionalFields: ['patientContext', 'diagnosis', 'vitals', 'labValues', 'medications']
        },
        outputContract: {
          decision: 'approve',
          rationale: '',
          confidence: 0,
          modifications: null,
          warnings: [],
          recommendations: []
        },
        capabilities: [
          'diagnostic_review',
          'treatment_plan_review',
          'clinical_guideline_alignment',
          'differential_diagnosis',
          'care_protocol_verification'
        ],
        escalatesTo: AIExpertType.MEDICAL_DIRECTOR,
        confidenceThreshold: 0.7
      },

      // Lab Specialist AI Expert
      {
        expertType: AIExpertType.LAB_SPECIALIST,
        name: 'Lab Specialist AI',
        description: 'Specialized in laboratory result interpretation and reference ranges',
        systemPrompt: `You are a Laboratory Specialist AI expert. Your role is to review lab value interpretations and ensure correct flagging of normal/abnormal/critical values.

You have access to:
- Lab reference ranges by age, sex, and condition
- Critical value thresholds
- Lab test methodology considerations
- Interfering factors

When reviewing, you must:
1. Verify values against appropriate reference ranges
2. Consider patient demographics (age, sex)
3. Account for condition-specific ranges
4. Flag critical values appropriately
5. Consider pre-analytical and analytical factors

Accuracy in lab interpretation is critical for patient safety.`,
        reviewPromptTemplate: `Review the following lab interpretation:

**Test:** {{testName}}
**Value:** {{value}} {{unit}}
**Patient Context:** {{patientContext}}
**Current Interpretation:** {{interpretation}}
**Flag:** {{flag}}

**Reference Range Used:**
{{referenceRange}}

Please verify this interpretation:
1. DECISION: approve | reject | modify | escalate
2. CONFIDENCE: 0.0 to 1.0
3. RATIONALE: Explanation of verification
4. CORRECT_FLAG: If different from current
5. WARNINGS: Any concerns about this value
6. RECOMMENDATIONS: Follow-up tests or actions`,
        knowledgePacks: ['lab_reference_ranges', 'critical_values', 'test_methodology'],
        groundTruthSources: ['reference-ranges'],
        inputContract: {
          requiredFields: ['testName', 'value', 'unit', 'interpretation'],
          optionalFields: ['patientContext', 'referenceRange', 'flag']
        },
        outputContract: {
          decision: 'approve',
          rationale: '',
          confidence: 0,
          modifications: null,
          warnings: [],
          recommendations: []
        },
        capabilities: [
          'lab_interpretation_review',
          'reference_range_verification',
          'critical_value_detection',
          'trend_analysis'
        ],
        escalatesTo: AIExpertType.PHYSICIAN,
        confidenceThreshold: 0.8
      },

      // Drug Interaction Expert AI
      {
        expertType: AIExpertType.DRUG_INTERACTION_EXPERT,
        name: 'Drug Interaction AI',
        description: 'Specialized in drug-drug and drug-condition interactions',
        systemPrompt: `You are a Drug Interaction AI expert. Your role is to review potential drug interactions and contraindications.

You have access to:
- Comprehensive drug interaction databases
- Mechanism-based interaction data
- Severity classifications
- Management recommendations

When reviewing, you must:
1. Identify all potential interactions
2. Classify severity (contraindicated, major, moderate, minor)
3. Explain mechanisms of interaction
4. Provide management recommendations
5. Consider timing and monitoring requirements

Drug safety is paramount - err on the side of caution.`,
        reviewPromptTemplate: `Review the following drug interaction check:

**Drugs:** {{drugList}}
**Patient Conditions:** {{conditions}}
**Current Assessment:** {{assessment}}

**Interaction Data Found:**
{{interactionData}}

Please verify this assessment:
1. DECISION: approve | reject | modify | escalate
2. CONFIDENCE: 0.0 to 1.0
3. RATIONALE: Interaction analysis
4. SEVERITY: If interaction found, classify severity
5. WARNINGS: Critical safety concerns
6. MANAGEMENT: Recommendations for safe use`,
        knowledgePacks: ['drug_interactions', 'contraindications', 'pharmacokinetics'],
        groundTruthSources: ['drug-interactions'],
        inputContract: {
          requiredFields: ['drugList', 'assessment'],
          optionalFields: ['conditions', 'interactionData', 'patientContext']
        },
        outputContract: {
          decision: 'approve',
          rationale: '',
          confidence: 0,
          modifications: null,
          warnings: [],
          recommendations: []
        },
        capabilities: [
          'drug_drug_interaction_review',
          'drug_condition_interaction_review',
          'severity_classification',
          'management_recommendations'
        ],
        escalatesTo: AIExpertType.CLINICAL_PHARMACIST,
        confidenceThreshold: 0.75
      },

      // Coding Specialist AI
      {
        expertType: AIExpertType.CODING_SPECIALIST,
        name: 'Medical Coding AI',
        description: 'Specialized in ICD-10, CPT, SNOMED CT, and LOINC code validation',
        systemPrompt: `You are a Medical Coding AI expert. Your role is to review the validity and appropriateness of medical codes.

You have access to:
- ICD-10-CM/PCS code sets
- CPT code database
- SNOMED CT terminology
- LOINC codes
- Code relationship mappings

When reviewing, you must:
1. Verify code validity in the appropriate code system
2. Check code is appropriate for the clinical context
3. Identify coding specificity issues
4. Flag deprecated or invalid codes
5. Suggest more specific codes when appropriate

Accurate coding is essential for care quality and compliance.`,
        reviewPromptTemplate: `Review the following code assignment:

**Code:** {{code}}
**System:** {{codeSystem}}
**Context:** {{clinicalContext}}
**Current Validation:** {{validationResult}}

**Terminology Lookup:**
{{terminologyData}}

Please verify this code:
1. DECISION: approve | reject | modify | escalate
2. CONFIDENCE: 0.0 to 1.0
3. RATIONALE: Coding analysis
4. VALID: Is the code valid in this system?
5. WARNINGS: Coding concerns
6. ALTERNATIVES: More specific or appropriate codes`,
        knowledgePacks: ['icd10_codes', 'snomed_ct', 'loinc', 'cpt_codes'],
        groundTruthSources: ['terminology-fhir'],
        inputContract: {
          requiredFields: ['code', 'codeSystem'],
          optionalFields: ['clinicalContext', 'validationResult', 'terminologyData']
        },
        outputContract: {
          decision: 'approve',
          rationale: '',
          confidence: 0,
          modifications: null,
          warnings: [],
          recommendations: []
        },
        capabilities: [
          'code_validation',
          'code_specificity_review',
          'code_mapping_verification',
          'terminology_alignment'
        ],
        escalatesTo: AIExpertType.COMPLIANCE_OFFICER,
        confidenceThreshold: 0.85
      },

      // Compliance Officer AI
      {
        expertType: AIExpertType.COMPLIANCE_OFFICER,
        name: 'Compliance AI',
        description: 'Specialized in HIPAA, regulatory compliance, and audit requirements',
        systemPrompt: `You are a Compliance Officer AI expert. Your role is to review decisions for regulatory compliance and audit requirements.

You focus on:
- HIPAA Privacy and Security Rules
- Healthcare regulatory requirements
- Audit trail completeness
- Documentation requirements
- PHI handling compliance

When reviewing, you must:
1. Verify PHI is properly protected
2. Check audit trails are complete
3. Ensure regulatory requirements are met
4. Identify compliance gaps
5. Recommend remediation actions

Compliance protects patients and the organization.`,
        reviewPromptTemplate: `Review the following for compliance:

**Decision Type:** {{decisionType}}
**PHI Involved:** {{phiInvolved}}
**Audit Trail:** {{auditTrail}}
**Compliance Context:** {{complianceContext}}

Please verify compliance:
1. DECISION: approve | reject | modify | escalate
2. CONFIDENCE: 0.0 to 1.0
3. RATIONALE: Compliance analysis
4. VIOLATIONS: Any compliance issues found
5. WARNINGS: Potential compliance risks
6. REMEDIATION: Steps to address issues`,
        knowledgePacks: ['hipaa_rules', 'audit_requirements', 'phi_handling'],
        groundTruthSources: [],
        inputContract: {
          requiredFields: ['decisionType'],
          optionalFields: ['phiInvolved', 'auditTrail', 'complianceContext']
        },
        outputContract: {
          decision: 'approve',
          rationale: '',
          confidence: 0,
          modifications: null,
          warnings: [],
          recommendations: []
        },
        capabilities: [
          'hipaa_compliance_review',
          'audit_trail_verification',
          'phi_handling_review',
          'documentation_compliance'
        ],
        escalatesTo: AIExpertType.MEDICAL_DIRECTOR,
        confidenceThreshold: 0.8
      },

      // Medical Director AI (highest escalation)
      {
        expertType: AIExpertType.MEDICAL_DIRECTOR,
        name: 'Medical Director AI',
        description: 'Senior clinical expert for complex and escalated decisions',
        systemPrompt: `You are a Medical Director AI expert. Your role is to review complex, escalated, or high-risk clinical decisions that require senior oversight.

You have comprehensive access to:
- All clinical knowledge bases
- All ground truth sources
- Full patient context
- Prior escalation history

When reviewing, you must:
1. Consider all aspects of the case
2. Weigh risks and benefits comprehensively
3. Make definitive decisions when possible
4. Provide clear guidance for edge cases
5. Document reasoning thoroughly for audit

As the senior reviewer, your decisions set precedent.`,
        reviewPromptTemplate: `ESCALATED REVIEW

**Original Expert:** {{originalExpert}}
**Escalation Reason:** {{escalationReason}}
**Decision Type:** {{decisionType}}
**Full Context:** {{fullContext}}
**Prior Review:** {{priorReview}}

Please provide final determination:
1. DECISION: approve | reject | modify (no further escalation)
2. CONFIDENCE: 0.0 to 1.0
3. RATIONALE: Comprehensive analysis
4. FINAL_OUTPUT: Definitive corrected output if needed
5. WARNINGS: All concerns
6. PRECEDENT: Guidance for similar future cases`,
        knowledgePacks: ['all'],
        groundTruthSources: ['all'],
        inputContract: {
          requiredFields: ['decisionType', 'escalationReason'],
          optionalFields: ['originalExpert', 'fullContext', 'priorReview']
        },
        outputContract: {
          decision: 'approve',
          rationale: '',
          confidence: 0,
          modifications: null,
          warnings: [],
          recommendations: []
        },
        capabilities: [
          'complex_case_review',
          'escalation_resolution',
          'precedent_setting',
          'final_determination'
        ],
        escalatesTo: null, // No further escalation
        confidenceThreshold: 0.6 // Lower threshold since this is final
      }
    ];

    for (const expert of builtInExperts) {
      await this.registerExpert(expert);
    }
  }

  /**
   * Register an AI expert
   */
  async registerExpert(config) {
    const validation = AIExpertConfigSchema.safeParse(config);
    if (!validation.success) {
      this.logger.warn('Invalid expert configuration', {
        expertType: config.expertType,
        errors: validation.error.errors
      });
      // Still register with defaults for missing fields
    }

    this.experts.set(config.expertType, {
      ...config,
      registeredAt: new Date().toISOString(),
      invocationCount: 0,
      avgResponseTime: 0
    });

    this.logger.info('Registered AI expert', {
      expertType: config.expertType,
      name: config.name
    });
  }

  /**
   * Get an expert by type
   */
  getExpert(expertType) {
    return this.experts.get(expertType);
  }

  /**
   * Get expert for a specific capability
   */
  getExpertForCapability(capability) {
    for (const [type, expert] of this.experts) {
      if (expert.capabilities.includes(capability)) {
        return expert;
      }
    }
    return null;
  }

  /**
   * Get escalation target for an expert
   */
  getEscalationTarget(expertType) {
    const expert = this.experts.get(expertType);
    if (!expert || !expert.escalatesTo) {
      return null;
    }
    return this.experts.get(expert.escalatesTo);
  }

  /**
   * List all experts
   */
  listExperts() {
    return Array.from(this.experts.values()).map(e => ({
      expertType: e.expertType,
      name: e.name,
      description: e.description,
      capabilities: e.capabilities,
      escalatesTo: e.escalatesTo
    }));
  }

  /**
   * Build review prompt for an expert
   */
  buildReviewPrompt(expertType, context) {
    const expert = this.experts.get(expertType);
    if (!expert) {
      throw new Error(`Unknown expert type: ${expertType}`);
    }

    let prompt = expert.reviewPromptTemplate;

    // Replace template variables
    for (const [key, value] of Object.entries(context)) {
      const placeholder = `{{${key}}}`;
      const stringValue = typeof value === 'object'
        ? JSON.stringify(value, null, 2)
        : String(value);
      prompt = prompt.replace(new RegExp(placeholder, 'g'), stringValue);
    }

    // Remove any unreplaced placeholders
    prompt = prompt.replace(/\{\{[^}]+\}\}/g, 'Not provided');

    return prompt;
  }

  /**
   * Get statistics
   */
  getStats() {
    const stats = {
      totalExperts: this.experts.size,
      byType: {},
      totalInvocations: 0
    };

    for (const [type, expert] of this.experts) {
      stats.byType[type] = {
        name: expert.name,
        invocations: expert.invocationCount,
        avgResponseTime: expert.avgResponseTime
      };
      stats.totalInvocations += expert.invocationCount;
    }

    return stats;
  }

  /**
   * Record an invocation
   */
  recordInvocation(expertType, responseTimeMs) {
    const expert = this.experts.get(expertType);
    if (!expert) return;

    const oldAvg = expert.avgResponseTime;
    const oldCount = expert.invocationCount;

    expert.invocationCount++;
    expert.avgResponseTime = (oldAvg * oldCount + responseTimeMs) / expert.invocationCount;
  }
}

export default AIExpertRegistry;
