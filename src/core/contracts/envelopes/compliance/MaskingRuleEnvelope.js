/**
 * MaskingRuleEnvelope - Contract for data masking/de-identification rules
 *
 * Defines rules for masking PHI and sensitive data for
 * de-identification, display, logging, and export purposes.
 */

import { z } from 'zod';
import { EnvelopeHeaderSchema, createEnvelopeHeader } from '../../EnvelopeHeader.js';
import { SchemaIds } from '../../schema-ids.js';
import { PHIIdentifierTypeSchema, SensitivityLevelSchema } from './PHIClassificationEnvelope.js';

/**
 * Masking strategy types
 */
export const MaskingStrategySchema = z.enum([
  // Character-level masking
  'full_mask',           // Replace all characters with mask char
  'partial_mask',        // Show first/last N characters
  'hash',                // One-way hash (SHA-256)
  'tokenize',            // Replace with lookup token

  // Value transformation
  'redact',              // Replace with [REDACTED]
  'generalize',          // Replace with broader category
  'date_shift',          // Shift dates by random offset
  'age_band',            // Convert DOB to age band
  'zip_truncate',        // Truncate ZIP to 3 digits

  // Synthetic data
  'synthetic',           // Replace with realistic synthetic data
  'random',              // Replace with random value

  // Preserve format
  'format_preserving',   // Mask but keep format (e.g., XXX-XX-1234)

  // Nullification
  'null',                // Set to null
  'remove'               // Remove field entirely
]).describe('How to mask the data');

/**
 * Masking context - when to apply this rule
 */
export const MaskingContextSchema = z.enum([
  'display',             // When showing to users
  'export',              // When exporting data
  'logging',             // When writing to logs
  'analytics',           // For analytics/reporting
  'research',            // For research datasets
  'api_response',        // In API responses
  'storage',             // When storing (at rest)
  'all'                  // Apply in all contexts
]).describe('Context where masking should be applied');

/**
 * Individual masking rule
 */
export const MaskingRuleSchema = z.object({
  ruleId: z.string().describe('Unique rule identifier'),
  name: z.string().describe('Human-readable rule name'),
  description: z.string().optional(),
  enabled: z.boolean().default(true),
  priority: z.number().int().min(0).max(1000).default(100),

  // What to mask
  target: z.object({
    // Field matching
    fieldPatterns: z.array(z.string()).optional()
      .describe('Glob patterns for field paths'),
    fieldNames: z.array(z.string()).optional()
      .describe('Exact field names to match'),

    // Content matching
    phiTypes: z.array(PHIIdentifierTypeSchema).optional()
      .describe('PHI types to target'),
    sensitivityLevels: z.array(SensitivityLevelSchema).optional()
      .describe('Sensitivity levels to target'),

    // Value patterns
    valuePatterns: z.array(z.string()).optional()
      .describe('Regex patterns to match in values')
  }),

  // How to mask
  strategy: MaskingStrategySchema,
  strategyConfig: z.object({
    // For partial_mask
    showFirst: z.number().int().optional(),
    showLast: z.number().int().optional(),
    maskChar: z.string().length(1).default('*'),

    // For hash/tokenize
    salt: z.string().optional()
      .describe('Salt for hashing (reference, not actual value)'),
    tokenPrefix: z.string().optional(),

    // For date_shift
    shiftDays: z.number().int().optional(),
    shiftRange: z.object({
      min: z.number().int(),
      max: z.number().int()
    }).optional(),

    // For age_band
    bandSize: z.number().int().default(5),

    // For zip_truncate
    keepDigits: z.number().int().default(3),

    // For generalize
    generalizationMap: z.record(z.string()).optional(),

    // For synthetic
    syntheticType: z.string().optional(),

    // For format_preserving
    preserveFormat: z.string().optional()
  }).optional(),

  // When to apply
  contexts: z.array(MaskingContextSchema).default(['all']),

  // Exceptions
  exceptions: z.object({
    roles: z.array(z.string()).optional()
      .describe('Roles exempt from this rule'),
    purposes: z.array(z.string()).optional()
      .describe('Purposes exempt from this rule'),
    conditions: z.record(z.string(), z.any()).optional()
      .describe('Conditional exceptions')
  }).optional()
});

/**
 * Masking rule set payload
 */
export const MaskingRuleSetPayloadSchema = z.object({
  ruleSetId: z.string().describe('Unique rule set identifier'),
  name: z.string().describe('Rule set name'),
  description: z.string().optional(),
  version: z.string().regex(/^\d+\.\d+\.\d+$/).describe('Rule set version'),

  // Rules
  rules: z.array(MaskingRuleSchema),

  // Default behavior
  defaults: z.object({
    unmatchedPHI: MaskingStrategySchema.default('redact')
      .describe('Strategy for PHI not matched by any rule'),
    unmatchedSensitive: MaskingStrategySchema.default('partial_mask')
      .describe('Strategy for sensitive data not matched')
  }).optional(),

  // Metadata
  effectiveFrom: z.string().datetime().optional(),
  effectiveUntil: z.string().datetime().optional(),
  approvedBy: z.string().optional(),
  approvedAt: z.string().datetime().optional(),

  // Compliance reference
  compliance: z.object({
    standards: z.array(z.string()).optional()
      .describe('Compliance standards this supports (e.g., HIPAA, GDPR)'),
    safeharbor: z.boolean().default(false)
      .describe('Whether this achieves HIPAA Safe Harbor')
  }).optional()
});

/**
 * Full Masking Rule Envelope
 */
export const MaskingRuleEnvelopeSchema = z.object({
  header: EnvelopeHeaderSchema,
  payload: MaskingRuleSetPayloadSchema,
  _meta: z.object({
    validated: z.boolean(),
    validatedAt: z.string().datetime()
  }).optional()
});

/**
 * Create a masking rule envelope
 */
export function createMaskingRuleEnvelope(options) {
  const {
    ruleSetId,
    name,
    description,
    version,
    rules,
    defaults,
    effectiveFrom,
    effectiveUntil,
    approvedBy,
    approvedAt,
    compliance,
    userId,
    sessionId,
    traceId
  } = options;

  const header = createEnvelopeHeader({
    schemaId: SchemaIds.MASKING_RULE,
    schemaVersion: '1.0.0',
    userId,
    sessionId,
    action: 'define_masking_rules',
    source: 'PHIMaskingEngine',
    traceId
  });

  return {
    header,
    payload: {
      ruleSetId: ruleSetId || crypto.randomUUID(),
      name,
      description,
      version: version || '1.0.0',
      rules,
      defaults,
      effectiveFrom,
      effectiveUntil,
      approvedBy,
      approvedAt,
      compliance
    },
    _meta: {
      validated: true,
      validatedAt: new Date().toISOString()
    }
  };
}

/**
 * Create a standard HIPAA Safe Harbor masking rule set
 */
export function createHIPAASafeHarborRuleSet(options = {}) {
  const rules = [
    {
      ruleId: 'hipaa-names',
      name: 'Names',
      target: { phiTypes: ['name'] },
      strategy: 'redact',
      priority: 100
    },
    {
      ruleId: 'hipaa-ssn',
      name: 'Social Security Numbers',
      target: { phiTypes: ['ssn'] },
      strategy: 'full_mask',
      priority: 100
    },
    {
      ruleId: 'hipaa-mrn',
      name: 'Medical Record Numbers',
      target: { phiTypes: ['mrn'] },
      strategy: 'tokenize',
      strategyConfig: { tokenPrefix: 'MRN-' },
      priority: 100
    },
    {
      ruleId: 'hipaa-dates',
      name: 'Dates',
      target: { phiTypes: ['dates'] },
      strategy: 'date_shift',
      strategyConfig: { shiftRange: { min: -90, max: 90 } },
      priority: 90
    },
    {
      ruleId: 'hipaa-geographic',
      name: 'Geographic Data',
      target: { phiTypes: ['geographic'] },
      strategy: 'zip_truncate',
      strategyConfig: { keepDigits: 3 },
      priority: 90
    },
    {
      ruleId: 'hipaa-contact',
      name: 'Contact Information',
      target: { phiTypes: ['phone', 'fax', 'email'] },
      strategy: 'redact',
      priority: 100
    },
    {
      ruleId: 'hipaa-identifiers',
      name: 'Other Identifiers',
      target: {
        phiTypes: [
          'health_plan_id', 'account_number', 'license_number',
          'vehicle_id', 'device_id', 'url', 'ip_address'
        ]
      },
      strategy: 'redact',
      priority: 100
    },
    {
      ruleId: 'hipaa-biometric',
      name: 'Biometric Data',
      target: { phiTypes: ['biometric'] },
      strategy: 'remove',
      priority: 100
    },
    {
      ruleId: 'hipaa-photos',
      name: 'Photos',
      target: { phiTypes: ['photo'] },
      strategy: 'remove',
      priority: 100
    }
  ];

  return createMaskingRuleEnvelope({
    name: 'HIPAA Safe Harbor',
    description: 'Masking rules to achieve HIPAA Safe Harbor de-identification',
    version: '1.0.0',
    rules,
    defaults: {
      unmatchedPHI: 'redact',
      unmatchedSensitive: 'redact'
    },
    compliance: {
      standards: ['HIPAA'],
      safeharbor: true
    },
    ...options
  });
}

/**
 * Validate a masking rule envelope
 */
export function validateMaskingRule(envelope) {
  return MaskingRuleEnvelopeSchema.safeParse(envelope);
}

export default MaskingRuleEnvelopeSchema;
