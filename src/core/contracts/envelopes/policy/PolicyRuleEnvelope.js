/**
 * PolicyRuleEnvelope - Contract for policy rule definitions
 *
 * Defines the structure for healthcare policy rules that govern
 * AI reasoning boundaries, sensitive operations, and approval workflows.
 */

import { z } from 'zod';
import { EnvelopeHeaderSchema, createEnvelopeHeader } from '../../EnvelopeHeader.js';
import { SchemaIds } from '../../schema-ids.js';

/**
 * Policy condition operators for complex matching
 */
export const PolicyOperatorSchema = z.enum([
  'eq', 'ne', 'gt', 'gte', 'lt', 'lte',
  'in', 'nin', 'exists', 'regex',
  'contains', 'startsWith', 'endsWith',
  'and', 'or', 'not'
]).describe('Comparison operator');

/**
 * Policy condition - matches against context
 */
export const PolicyConditionSchema = z.object({
  field: z.string().describe('Field path to evaluate (dot notation)'),
  operator: PolicyOperatorSchema,
  value: z.any().describe('Value to compare against'),
  children: z.lazy(() => z.array(PolicyConditionSchema)).optional()
    .describe('Child conditions for and/or/not operators')
}).describe('Single condition in a policy rule');

/**
 * Policy action to take when rule matches
 */
export const PolicyActionSchema = z.enum([
  'allow',           // Permit operation
  'block',           // Deny operation
  'require_approval', // Requires human approval
  'audit',           // Log for audit but allow
  'mask',            // Apply data masking
  'warn',            // Log warning but allow
  'escalate'         // Escalate to supervisor
]).describe('Action to take when rule matches');

/**
 * Severity levels for policy violations
 */
export const PolicySeveritySchema = z.enum([
  'critical',   // Immediate block required
  'high',       // Should block unless overridden
  'medium',     // Warning, may require justification
  'low',        // Informational, logged only
  'info'        // Purely informational
]).describe('Severity of policy violation');

/**
 * Guardrail definition for AI reasoning boundaries
 */
export const GuardrailSchema = z.object({
  name: z.string().describe('Guardrail identifier'),
  description: z.string().describe('Human-readable description'),
  enforcementLevel: z.enum(['strict', 'advisory', 'disabled'])
    .describe('How strictly to enforce this guardrail'),
  conditions: z.array(PolicyConditionSchema)
    .describe('Conditions that trigger this guardrail'),
  action: PolicyActionSchema,
  message: z.string().optional()
    .describe('Message to display when guardrail triggers')
}).describe('AI reasoning boundary guardrail');

/**
 * Policy rule payload
 */
export const PolicyRulePayloadSchema = z.object({
  ruleId: z.string().describe('Unique rule identifier'),
  name: z.string().describe('Human-readable rule name'),
  description: z.string().describe('What this rule enforces'),
  version: z.string().regex(/^\d+\.\d+\.\d+$/).describe('Rule version'),

  // Rule configuration
  priority: z.number().int().min(0).max(1000).default(100)
    .describe('Higher priority rules evaluated first'),
  enabled: z.boolean().default(true),

  // Matching conditions
  conditions: z.array(PolicyConditionSchema)
    .describe('All conditions must match for rule to apply'),

  // What happens when rule matches
  action: PolicyActionSchema,
  severity: PolicySeveritySchema.default('medium'),

  // Guardrails (for AI reasoning boundaries)
  guardrails: z.array(GuardrailSchema).optional()
    .describe('AI reasoning guardrails attached to this rule'),

  // Approval workflow configuration
  approvalConfig: z.object({
    requiredApprovers: z.number().int().min(1).default(1),
    approverRoles: z.array(z.string()).optional(),
    timeoutHours: z.number().positive().default(24),
    escalationPath: z.array(z.string()).optional()
  }).optional().describe('Configuration for approval workflow'),

  // Metadata
  category: z.string().optional().describe('Rule category for grouping'),
  tags: z.array(z.string()).optional().describe('Tags for filtering'),
  effectiveFrom: z.string().datetime().optional(),
  effectiveUntil: z.string().datetime().optional(),

  // Documentation
  rationale: z.string().optional().describe('Why this rule exists'),
  references: z.array(z.string()).optional()
    .describe('Reference documents, regulations, etc.')
});

/**
 * Full Policy Rule Envelope
 */
export const PolicyRuleEnvelopeSchema = z.object({
  header: EnvelopeHeaderSchema,
  payload: PolicyRulePayloadSchema,
  _meta: z.object({
    validated: z.boolean(),
    validatedAt: z.string().datetime()
  }).optional()
});

/**
 * Create a policy rule envelope
 */
export function createPolicyRuleEnvelope(options) {
  const {
    ruleId,
    name,
    description,
    version,
    priority,
    enabled,
    conditions,
    action,
    severity,
    guardrails,
    approvalConfig,
    category,
    tags,
    effectiveFrom,
    effectiveUntil,
    rationale,
    references,
    userId,
    sessionId,
    traceId
  } = options;

  const header = createEnvelopeHeader({
    schemaId: SchemaIds.POLICY_RULE,
    schemaVersion: '1.0.0',
    userId,
    sessionId,
    action: 'define_policy_rule',
    source: 'PolicyEngine',
    traceId
  });

  return {
    header,
    payload: {
      ruleId,
      name,
      description,
      version,
      priority,
      enabled,
      conditions,
      action,
      severity,
      guardrails,
      approvalConfig,
      category,
      tags,
      effectiveFrom,
      effectiveUntil,
      rationale,
      references
    },
    _meta: {
      validated: true,
      validatedAt: new Date().toISOString()
    }
  };
}

/**
 * Validate a policy rule envelope
 */
export function validatePolicyRule(envelope) {
  return PolicyRuleEnvelopeSchema.safeParse(envelope);
}

export default PolicyRuleEnvelopeSchema;
