/**
 * PHIClassificationEnvelope - Contract for PHI field classification
 *
 * Classifies data fields based on HIPAA PHI identifiers and
 * other sensitive data categories for healthcare compliance.
 */

import { z } from 'zod';
import { EnvelopeHeaderSchema, createEnvelopeHeader } from '../../EnvelopeHeader.js';
import { SchemaIds } from '../../schema-ids.js';

/**
 * HIPAA PHI Identifier Categories
 * Based on HIPAA Safe Harbor 18 identifiers
 */
export const PHIIdentifierTypeSchema = z.enum([
  // Direct identifiers
  'name',                    // Names
  'geographic',              // Geographic data smaller than state
  'dates',                   // Dates (except year) related to individual
  'phone',                   // Phone numbers
  'fax',                     // Fax numbers
  'email',                   // Email addresses
  'ssn',                     // Social Security numbers
  'mrn',                     // Medical record numbers
  'health_plan_id',          // Health plan beneficiary numbers
  'account_number',          // Account numbers
  'license_number',          // Certificate/license numbers
  'vehicle_id',              // Vehicle identifiers
  'device_id',               // Device identifiers and serial numbers
  'url',                     // Web URLs
  'ip_address',              // IP addresses
  'biometric',               // Biometric identifiers
  'photo',                   // Full-face photos and comparable images
  'unique_identifier',       // Any other unique identifying number

  // Healthcare-specific
  'diagnosis',               // Diagnosis codes/information
  'procedure',               // Procedure codes/information
  'medication',              // Medication information
  'lab_result',              // Lab test results
  'vital_sign',              // Vital sign measurements
  'clinical_note',           // Clinical narrative notes
  'provider_info',           // Provider identifying information

  // Other sensitive
  'financial',               // Financial information
  'insurance',               // Insurance information
  'employment',              // Employment information
  'none'                     // Not PHI
]).describe('Type of PHI identifier');

/**
 * Sensitivity level
 */
export const SensitivityLevelSchema = z.enum([
  'public',          // Non-sensitive, can be freely shared
  'internal',        // Internal use only
  'confidential',    // Confidential business data
  'restricted',      // Restricted access required
  'phi',             // Protected Health Information
  'phi_sensitive'    // Highly sensitive PHI (HIV, mental health, etc.)
]).describe('Data sensitivity classification');

/**
 * Field classification result
 */
export const FieldClassificationSchema = z.object({
  fieldPath: z.string().describe('Path to the field (e.g., "patient.name.first")'),
  fieldName: z.string().describe('Field name'),
  dataType: z.string().optional().describe('Data type of the field'),

  // Classification
  isPHI: z.boolean().describe('Whether this field contains PHI'),
  phiTypes: z.array(PHIIdentifierTypeSchema)
    .describe('Types of PHI identifiers detected'),
  sensitivityLevel: SensitivityLevelSchema,

  // Detection details
  detection: z.object({
    method: z.enum(['rule_based', 'pattern_match', 'ml_model', 'manual', 'metadata'])
      .describe('How PHI was detected'),
    confidence: z.number().min(0).max(1)
      .describe('Confidence in classification'),
    patterns: z.array(z.string()).optional()
      .describe('Patterns that matched')
  }),

  // Handling requirements
  handling: z.object({
    requiresEncryption: z.boolean().default(false),
    requiresMasking: z.boolean().default(false),
    requiresAudit: z.boolean().default(false),
    retentionPolicy: z.string().optional(),
    accessRestrictions: z.array(z.string()).optional()
  }),

  // Sample value (masked for PHI)
  sampleValue: z.string().optional()
    .describe('Masked sample value for verification')
});

/**
 * PHI Classification payload
 */
export const PHIClassificationPayloadSchema = z.object({
  classificationId: z.string().uuid()
    .describe('Unique classification job identifier'),

  // What was classified
  source: z.object({
    type: z.enum(['object', 'table', 'document', 'api_payload', 'file']),
    name: z.string(),
    location: z.string().optional()
  }),

  // Classification results
  fields: z.array(FieldClassificationSchema),

  // Summary statistics
  summary: z.object({
    totalFields: z.number().int(),
    phiFields: z.number().int(),
    sensitivityBreakdown: z.record(z.number().int())
      .describe('Count by sensitivity level'),
    phiTypeBreakdown: z.record(z.number().int())
      .describe('Count by PHI type')
  }),

  // Overall assessment
  overallRisk: z.enum(['low', 'medium', 'high', 'critical']),
  complianceStatus: z.enum([
    'compliant',
    'review_required',
    'remediation_required',
    'non_compliant'
  ]),

  // Recommendations
  recommendations: z.array(z.object({
    priority: z.enum(['high', 'medium', 'low']),
    field: z.string().optional(),
    recommendation: z.string(),
    rationale: z.string().optional()
  })).optional(),

  // Classification metadata
  classifiedAt: z.string().datetime(),
  classifiedBy: z.string().optional(),
  version: z.string().default('1.0.0')
});

/**
 * Full PHI Classification Envelope
 */
export const PHIClassificationEnvelopeSchema = z.object({
  header: EnvelopeHeaderSchema,
  payload: PHIClassificationPayloadSchema,
  _meta: z.object({
    validated: z.boolean(),
    validatedAt: z.string().datetime()
  }).optional()
});

/**
 * Create a PHI classification envelope
 */
export function createPHIClassificationEnvelope(options) {
  const {
    classificationId,
    source,
    fields,
    summary,
    overallRisk,
    complianceStatus,
    recommendations,
    classifiedBy,
    version,
    userId,
    sessionId,
    traceId
  } = options;

  const header = createEnvelopeHeader({
    schemaId: SchemaIds.PHI_CLASSIFICATION,
    schemaVersion: '1.0.0',
    userId,
    sessionId,
    action: 'classify_phi',
    source: 'PHIClassifier',
    traceId
  });

  // Calculate summary if not provided
  const calculatedSummary = summary || {
    totalFields: fields.length,
    phiFields: fields.filter(f => f.isPHI).length,
    sensitivityBreakdown: fields.reduce((acc, f) => {
      acc[f.sensitivityLevel] = (acc[f.sensitivityLevel] || 0) + 1;
      return acc;
    }, {}),
    phiTypeBreakdown: fields.reduce((acc, f) => {
      f.phiTypes.forEach(t => {
        acc[t] = (acc[t] || 0) + 1;
      });
      return acc;
    }, {})
  };

  return {
    header,
    payload: {
      classificationId: classificationId || crypto.randomUUID(),
      source,
      fields,
      summary: calculatedSummary,
      overallRisk,
      complianceStatus,
      recommendations,
      classifiedAt: new Date().toISOString(),
      classifiedBy,
      version
    },
    _meta: {
      validated: true,
      validatedAt: new Date().toISOString()
    }
  };
}

/**
 * Create a field classification
 */
export function createFieldClassification(options) {
  const {
    fieldPath,
    fieldName,
    dataType,
    isPHI,
    phiTypes,
    sensitivityLevel,
    detection,
    handling,
    sampleValue
  } = options;

  return {
    fieldPath,
    fieldName,
    dataType,
    isPHI,
    phiTypes: phiTypes || (isPHI ? ['unique_identifier'] : ['none']),
    sensitivityLevel: sensitivityLevel || (isPHI ? 'phi' : 'internal'),
    detection: detection || {
      method: 'rule_based',
      confidence: 0.9
    },
    handling: handling || {
      requiresEncryption: isPHI,
      requiresMasking: isPHI,
      requiresAudit: isPHI
    },
    sampleValue
  };
}

/**
 * Validate a PHI classification envelope
 */
export function validatePHIClassification(envelope) {
  return PHIClassificationEnvelopeSchema.safeParse(envelope);
}

export default PHIClassificationEnvelopeSchema;
