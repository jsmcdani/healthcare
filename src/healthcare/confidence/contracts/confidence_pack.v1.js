/**
 * Confidence Pack Envelope Contract v1
 *
 * Governed pack envelope for confidence models.
 * Follows the DRAFT → PROPOSED → APPROVED → PUBLISHED workflow.
 */

import { z } from 'zod';
import { EnvelopeHeaderSchema, AuditTraceSchema } from '../../../core/contracts/EnvelopeHeader.js';
import {
  ConfidenceModelDefinitionSchema,
  ConfidenceRegistryIndexSchema
} from './confidence_registry.v1.js';

/**
 * Evidence reference schema - links to supporting documentation
 */
export const EvidenceRefSchema = z.object({
  refId: z.string().describe('Unique identifier for this evidence reference'),
  refType: z.enum([
    'clinical_guideline',
    'regulatory_requirement',
    'validation_study',
    'peer_review',
    'internal_audit',
    'external_audit'
  ]).describe('Type of evidence'),
  uri: z.string().url().optional().describe('URI to evidence document'),
  title: z.string().optional().describe('Title of the evidence'),
  hash: z.string().optional().describe('Hash of evidence content for integrity'),
  description: z.string().optional().describe('Description of what this evidence supports')
});

/**
 * Governance status enum
 */
export const GovernanceStatusEnum = z.enum([
  'DRAFT',     // Initial creation, can be edited freely
  'PROPOSED',  // Submitted for approval, pending review
  'APPROVED',  // Approved by authorized reviewer
  'PUBLISHED'  // Active and in use
]);

/**
 * Governance metadata schema
 */
export const ConfidencePackGovernanceSchema = z.object({
  status: GovernanceStatusEnum.default('DRAFT')
    .describe('Current governance status'),
  requiresApproval: z.boolean().default(true)
    .describe('Whether approval is required before publishing'),
  approvedBy: z.string().optional()
    .describe('User ID who approved (if approved)'),
  approvedAt: z.string().datetime().optional()
    .describe('ISO 8601 timestamp of approval'),
  policyRef: z.string().optional()
    .describe('Reference to governance policy that applies'),
  rejectionReason: z.string().optional()
    .describe('Reason if proposal was rejected'),
  rejectedBy: z.string().optional()
    .describe('User ID who rejected'),
  rejectedAt: z.string().datetime().optional()
    .describe('ISO 8601 timestamp of rejection')
});

/**
 * Audit trace for pack operations
 */
export const ConfidencePackAuditTraceSchema = z.object({
  generatedBy: z.string().optional()
    .describe('System/user that generated this pack'),
  matchedPolicyIds: z.array(z.string()).default([])
    .describe('Policy IDs that this pack complies with'),
  notes: z.string().optional()
    .describe('Additional audit notes'),
  validationResults: z.object({
    isValid: z.boolean(),
    errors: z.array(z.string()).default([]),
    warnings: z.array(z.string()).default([])
  }).optional().describe('Validation results if pack was validated')
});

/**
 * Pack content schema - the actual models and registry
 */
export const ConfidencePackContentSchema = z.object({
  packId: z.string().describe('Unique pack identifier'),
  packVersion: z.string().regex(/^\d+\.\d+\.\d+$/)
    .describe('Semantic version of this pack'),
  description: z.string().optional()
    .describe('Description of this pack\'s purpose'),
  trainedOnSnapshotId: z.string().optional()
    .describe('Data snapshot ID used for training/calibration'),
  createdAt: z.string().datetime().optional()
    .describe('ISO 8601 timestamp of creation'),

  // The actual content
  registryIndex: ConfidenceRegistryIndexSchema
    .describe('Registry mapping contexts to models'),
  models: z.array(ConfidenceModelDefinitionSchema)
    .min(1)
    .describe('Model definitions included in this pack'),

  // Integrity
  checksum: z.string().optional()
    .describe('SHA-256 checksum of pack content for integrity verification')
});

/**
 * Complete Confidence Model Pack Envelope Schema
 *
 * This is the top-level envelope for confidence model packs.
 * It wraps the pack content with governance, audit, and evidence metadata.
 */
export const ConfidenceModelPackEnvelopeSchema = z.object({
  // Standard envelope header
  header: EnvelopeHeaderSchema
    .describe('Standard envelope header with tracing and audit'),

  // Pack content
  pack: ConfidencePackContentSchema
    .describe('The confidence model pack content'),

  // Governance workflow
  governance: ConfidencePackGovernanceSchema
    .describe('Governance status and approval metadata'),

  // Audit information
  auditTrace: ConfidencePackAuditTraceSchema
    .describe('Audit trail for this pack'),

  // Supporting evidence
  evidenceRefs: z.array(EvidenceRefSchema).default([])
    .describe('References to supporting evidence')
});

/**
 * Create a new pack envelope with default values
 */
export function createConfidencePackEnvelope(options) {
  const {
    packId,
    packVersion,
    description,
    models,
    registryIndex,
    userId,
    sessionId,
    source = 'ConfidenceGovernanceService'
  } = options;

  const now = new Date().toISOString();

  return {
    header: {
      envelopeId: crypto.randomUUID(),
      schemaId: 'confidence.pack.v1',
      schemaVersion: '1.0.0',
      timestamp: now,
      traceId: crypto.randomUUID(),
      auditTrace: {
        userId,
        sessionId,
        action: 'create_confidence_pack',
        source,
        timestamp: now,
        correlationId: crypto.randomUUID()
      }
    },

    pack: {
      packId,
      packVersion,
      description,
      createdAt: now,
      registryIndex,
      models
    },

    governance: {
      status: 'DRAFT',
      requiresApproval: true
    },

    auditTrace: {
      generatedBy: userId || source
    },

    evidenceRefs: []
  };
}

/**
 * Validate a pack envelope
 */
export function validatePackEnvelope(envelope) {
  return ConfidenceModelPackEnvelopeSchema.safeParse(envelope);
}

// Type exports
export const ConfidenceModelPackEnvelope = ConfidenceModelPackEnvelopeSchema;

export default {
  EvidenceRefSchema,
  GovernanceStatusEnum,
  ConfidencePackGovernanceSchema,
  ConfidencePackAuditTraceSchema,
  ConfidencePackContentSchema,
  ConfidenceModelPackEnvelopeSchema,
  createConfidencePackEnvelope,
  validatePackEnvelope
};
