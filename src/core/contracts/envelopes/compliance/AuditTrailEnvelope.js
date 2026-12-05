/**
 * AuditTrailEnvelope - Contract for HIPAA-compliant audit trails
 *
 * Records access, modifications, and operations on PHI
 * for compliance with HIPAA audit requirements.
 */

import { z } from 'zod';
import { EnvelopeHeaderSchema, createEnvelopeHeader } from '../../EnvelopeHeader.js';
import { SchemaIds } from '../../schema-ids.js';

/**
 * Audit event types
 */
export const AuditEventTypeSchema = z.enum([
  // Access events
  'access',              // PHI was accessed/viewed
  'query',               // PHI was queried/searched
  'export',              // PHI was exported
  'print',               // PHI was printed
  'download',            // PHI was downloaded

  // Modification events
  'create',              // PHI record created
  'update',              // PHI record modified
  'delete',              // PHI record deleted
  'merge',               // PHI records merged
  'unmerge',             // PHI records unmerged

  // Disclosure events
  'disclose',            // PHI disclosed to third party
  'transmit',            // PHI transmitted externally
  'share',               // PHI shared internally

  // Administrative events
  'permission_grant',    // Access permission granted
  'permission_revoke',   // Access permission revoked
  'break_glass',         // Emergency access override
  'consent_update',      // Patient consent changed

  // Security events
  'login',               // User login
  'logout',              // User logout
  'auth_failure',        // Authentication failure
  'access_denied',       // Authorization failure

  // System events
  'backup',              // PHI data backed up
  'restore',             // PHI data restored
  'archive',             // PHI data archived
  'purge'                // PHI data purged
]).describe('Type of audit event');

/**
 * Audit outcome
 */
export const AuditOutcomeSchema = z.enum([
  'success',             // Operation completed successfully
  'failure',             // Operation failed
  'partial',             // Operation partially completed
  'denied'               // Operation was denied/blocked
]).describe('Outcome of the audited operation');

/**
 * Actor (who performed the action)
 */
export const AuditActorSchema = z.object({
  userId: z.string().describe('User identifier'),
  userName: z.string().optional().describe('User display name'),
  userRole: z.string().optional().describe('User role at time of action'),
  department: z.string().optional(),

  // Authentication context
  authMethod: z.string().optional()
    .describe('How user was authenticated'),
  sessionId: z.string().optional(),

  // Network context
  ipAddress: z.string().optional(),
  userAgent: z.string().optional(),
  location: z.string().optional(),

  // On behalf of
  onBehalfOf: z.object({
    userId: z.string(),
    userName: z.string().optional(),
    reason: z.string().optional()
  }).optional().describe('If acting on behalf of another user')
});

/**
 * Resource (what was accessed/modified)
 */
export const AuditResourceSchema = z.object({
  resourceType: z.string()
    .describe('Type of resource (e.g., "Patient", "Encounter")'),
  resourceId: z.string()
    .describe('Identifier of the resource'),
  resourceName: z.string().optional()
    .describe('Human-readable resource name (masked if PHI)'),

  // Patient association
  patientId: z.string().optional()
    .describe('Associated patient ID'),

  // Specific fields accessed/modified
  fields: z.array(z.string()).optional()
    .describe('Specific fields involved'),

  // Data sensitivity
  containsPHI: z.boolean().default(true),
  sensitivityLevel: z.string().optional()
});

/**
 * Audit trail entry payload
 */
export const AuditTrailEntryPayloadSchema = z.object({
  auditId: z.string().uuid().describe('Unique audit entry identifier'),

  // Event details
  eventType: AuditEventTypeSchema,
  eventSubtype: z.string().optional()
    .describe('More specific event type'),
  outcome: AuditOutcomeSchema,

  // When
  timestamp: z.string().datetime()
    .describe('When the event occurred'),
  duration: z.number().optional()
    .describe('Duration of operation in milliseconds'),

  // Who
  actor: AuditActorSchema,

  // What
  resource: AuditResourceSchema,

  // How/Why
  action: z.object({
    description: z.string()
      .describe('Human-readable description of the action'),
    purpose: z.string().optional()
      .describe('Purpose/reason for access (e.g., "Treatment", "Payment")'),
    method: z.string().optional()
      .describe('How access was performed (e.g., "API", "UI", "Report")'),
    application: z.string().optional()
      .describe('Application used')
  }),

  // Additional context
  context: z.object({
    requestId: z.string().optional(),
    traceId: z.string().optional(),
    workflowId: z.string().optional(),
    encounterId: z.string().optional(),
    orderNumber: z.string().optional()
  }).optional(),

  // Changes (for modification events)
  changes: z.array(z.object({
    field: z.string(),
    oldValue: z.string().optional()
      .describe('Previous value (masked if PHI)'),
    newValue: z.string().optional()
      .describe('New value (masked if PHI)')
  })).optional(),

  // Risk and compliance
  risk: z.object({
    score: z.number().min(0).max(100).optional(),
    flags: z.array(z.string()).optional()
      .describe('Risk indicators triggered'),
    requiresReview: z.boolean().default(false)
  }).optional(),

  // Compliance
  compliance: z.object({
    hipaaRelevant: z.boolean().default(true),
    minimumNecessary: z.boolean().optional()
      .describe('Whether access met minimum necessary standard'),
    consentVerified: z.boolean().optional(),
    disclosureAuthorization: z.string().optional()
  }).optional()
});

/**
 * Full Audit Trail Envelope
 */
export const AuditTrailEnvelopeSchema = z.object({
  header: EnvelopeHeaderSchema,
  payload: AuditTrailEntryPayloadSchema,
  _meta: z.object({
    validated: z.boolean(),
    validatedAt: z.string().datetime()
  }).optional()
});

/**
 * Create an audit trail envelope
 */
export function createAuditTrailEnvelope(options) {
  const {
    auditId,
    eventType,
    eventSubtype,
    outcome,
    timestamp,
    duration,
    actor,
    resource,
    action,
    context,
    changes,
    risk,
    compliance,
    userId,
    sessionId,
    traceId
  } = options;

  const header = createEnvelopeHeader({
    schemaId: SchemaIds.AUDIT_TRAIL,
    schemaVersion: '1.0.0',
    userId: userId || actor?.userId,
    sessionId: sessionId || actor?.sessionId,
    action: 'audit_log',
    source: 'AuditService',
    traceId: traceId || context?.traceId
  });

  return {
    header,
    payload: {
      auditId: auditId || crypto.randomUUID(),
      eventType,
      eventSubtype,
      outcome: outcome || 'success',
      timestamp: timestamp || new Date().toISOString(),
      duration,
      actor,
      resource,
      action,
      context,
      changes,
      risk,
      compliance: compliance || { hipaaRelevant: true }
    },
    _meta: {
      validated: true,
      validatedAt: new Date().toISOString()
    }
  };
}

/**
 * Create an access audit entry
 */
export function createAccessAudit(actor, resource, purpose, options = {}) {
  return createAuditTrailEnvelope({
    eventType: 'access',
    outcome: 'success',
    actor,
    resource,
    action: {
      description: `Accessed ${resource.resourceType} ${resource.resourceId}`,
      purpose
    },
    ...options
  });
}

/**
 * Create a modification audit entry
 */
export function createModificationAudit(actor, resource, changes, options = {}) {
  return createAuditTrailEnvelope({
    eventType: 'update',
    outcome: 'success',
    actor,
    resource,
    action: {
      description: `Modified ${resource.resourceType} ${resource.resourceId}`,
      purpose: options.purpose || 'Treatment'
    },
    changes,
    ...options
  });
}

/**
 * Create a disclosure audit entry
 */
export function createDisclosureAudit(actor, resource, recipient, options = {}) {
  return createAuditTrailEnvelope({
    eventType: 'disclose',
    outcome: 'success',
    actor,
    resource,
    action: {
      description: `Disclosed ${resource.resourceType} to ${recipient}`,
      purpose: options.purpose || 'Healthcare Operations'
    },
    context: {
      ...options.context,
      recipient
    },
    compliance: {
      hipaaRelevant: true,
      disclosureAuthorization: options.authorization
    },
    ...options
  });
}

/**
 * Create a break-glass audit entry
 */
export function createBreakGlassAudit(actor, resource, reason, options = {}) {
  return createAuditTrailEnvelope({
    eventType: 'break_glass',
    outcome: 'success',
    actor,
    resource,
    action: {
      description: `Emergency access to ${resource.resourceType} ${resource.resourceId}`,
      purpose: 'Emergency Treatment'
    },
    risk: {
      flags: ['break_glass', 'emergency_access'],
      requiresReview: true
    },
    context: {
      ...options.context,
      breakGlassReason: reason
    },
    ...options
  });
}

/**
 * Validate an audit trail envelope
 */
export function validateAuditTrail(envelope) {
  return AuditTrailEnvelopeSchema.safeParse(envelope);
}

export default AuditTrailEnvelopeSchema;
