/**
 * PolicyEvaluationEnvelope - Contract for policy evaluation requests/responses
 *
 * Used when the PolicyEngine evaluates a context against loaded policies.
 * Captures both the evaluation request and the detailed result.
 */

import { z } from 'zod';
import { EnvelopeHeaderSchema, createEnvelopeHeader } from '../../EnvelopeHeader.js';
import { SchemaIds } from '../../schema-ids.js';
import { PolicyActionSchema, PolicySeveritySchema } from './PolicyRuleEnvelope.js';

/**
 * Evaluation context - what we're evaluating
 */
export const EvaluationContextSchema = z.object({
  // Operation being evaluated
  operation: z.object({
    type: z.string().describe('Type of operation (e.g., "recipe_execution", "data_access")'),
    resource: z.string().optional().describe('Resource being accessed'),
    action: z.string().optional().describe('Action being performed')
  }),

  // User/session context
  user: z.object({
    userId: z.string().optional(),
    roles: z.array(z.string()).optional(),
    department: z.string().optional(),
    clearanceLevel: z.string().optional()
  }).optional(),

  // Data sensitivity context
  data: z.object({
    hasPHI: z.boolean().optional(),
    sensitivityLevel: z.string().optional(),
    dataTypes: z.array(z.string()).optional()
  }).optional(),

  // Environmental context
  environment: z.object({
    env: z.string().optional().describe('production, staging, development'),
    timestamp: z.string().datetime().optional(),
    ipAddress: z.string().optional(),
    region: z.string().optional()
  }).optional(),

  // Additional context fields
  custom: z.record(z.string(), z.any()).optional()
    .describe('Additional context-specific fields')
});

/**
 * Individual rule evaluation result
 */
export const RuleEvaluationResultSchema = z.object({
  ruleId: z.string(),
  ruleName: z.string(),
  matched: z.boolean(),
  action: PolicyActionSchema.optional(),
  severity: PolicySeveritySchema.optional(),
  reason: z.string().optional().describe('Why this rule matched/did not match'),
  evaluationTimeMs: z.number().optional()
});

/**
 * Violation record
 */
export const PolicyViolationSchema = z.object({
  ruleId: z.string(),
  ruleName: z.string(),
  severity: PolicySeveritySchema,
  message: z.string(),
  field: z.string().optional().describe('Which field/aspect violated the policy'),
  actualValue: z.any().optional(),
  expectedValue: z.any().optional(),
  remediation: z.string().optional().describe('How to fix this violation')
});

/**
 * Policy evaluation result
 */
export const PolicyEvaluationResultSchema = z.object({
  // Overall result
  allowed: z.boolean().describe('Whether the operation is allowed'),
  requiresApproval: z.boolean().default(false),

  // Details
  matchedRules: z.array(RuleEvaluationResultSchema),
  violations: z.array(PolicyViolationSchema),
  warnings: z.array(z.string()).optional(),

  // Approval info (if required)
  approvalInfo: z.object({
    approvalId: z.string().optional(),
    requiredApprovers: z.number().int().optional(),
    approverRoles: z.array(z.string()).optional(),
    timeoutAt: z.string().datetime().optional()
  }).optional(),

  // Performance metrics
  metrics: z.object({
    totalRulesEvaluated: z.number().int(),
    evaluationTimeMs: z.number(),
    cacheHit: z.boolean().optional()
  }).optional()
});

/**
 * Policy Evaluation Payload (combined request/response)
 */
export const PolicyEvaluationPayloadSchema = z.object({
  // Evaluation request
  evaluationId: z.string().uuid().describe('Unique ID for this evaluation'),
  policyPack: z.string().describe('Name of the policy pack used'),
  context: EvaluationContextSchema,

  // Evaluation result
  result: PolicyEvaluationResultSchema,

  // Trace for debugging/audit
  trace: z.array(z.object({
    timestamp: z.string().datetime(),
    step: z.string(),
    details: z.any()
  })).optional()
});

/**
 * Full Policy Evaluation Envelope
 */
export const PolicyEvaluationEnvelopeSchema = z.object({
  header: EnvelopeHeaderSchema,
  payload: PolicyEvaluationPayloadSchema,
  _meta: z.object({
    validated: z.boolean(),
    validatedAt: z.string().datetime()
  }).optional()
});

/**
 * Create a policy evaluation envelope
 */
export function createPolicyEvaluationEnvelope(options) {
  const {
    evaluationId,
    policyPack,
    context,
    result,
    trace,
    userId,
    sessionId,
    traceId
  } = options;

  const header = createEnvelopeHeader({
    schemaId: SchemaIds.POLICY_EVALUATION,
    schemaVersion: '1.0.0',
    userId,
    sessionId,
    action: 'evaluate_policy',
    source: 'PolicyEngine',
    traceId
  });

  return {
    header,
    payload: {
      evaluationId: evaluationId || crypto.randomUUID(),
      policyPack,
      context,
      result,
      trace
    },
    _meta: {
      validated: true,
      validatedAt: new Date().toISOString()
    }
  };
}

/**
 * Create an allowed evaluation result
 */
export function createAllowedResult(options = {}) {
  return {
    allowed: true,
    requiresApproval: false,
    matchedRules: options.matchedRules || [],
    violations: [],
    warnings: options.warnings,
    metrics: options.metrics
  };
}

/**
 * Create a blocked evaluation result
 */
export function createBlockedResult(violations, options = {}) {
  return {
    allowed: false,
    requiresApproval: false,
    matchedRules: options.matchedRules || [],
    violations,
    warnings: options.warnings,
    metrics: options.metrics
  };
}

/**
 * Create an approval-required result
 */
export function createApprovalRequiredResult(approvalInfo, options = {}) {
  return {
    allowed: false,
    requiresApproval: true,
    matchedRules: options.matchedRules || [],
    violations: options.violations || [],
    approvalInfo,
    warnings: options.warnings,
    metrics: options.metrics
  };
}

/**
 * Validate a policy evaluation envelope
 */
export function validatePolicyEvaluation(envelope) {
  return PolicyEvaluationEnvelopeSchema.safeParse(envelope);
}

export default PolicyEvaluationEnvelopeSchema;
