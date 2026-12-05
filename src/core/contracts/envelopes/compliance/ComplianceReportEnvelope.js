/**
 * ComplianceReportEnvelope - Contract for compliance status reports
 *
 * Aggregates compliance metrics, findings, and status
 * for healthcare regulatory compliance reporting.
 */

import { z } from 'zod';
import { EnvelopeHeaderSchema, createEnvelopeHeader } from '../../EnvelopeHeader.js';
import { SchemaIds } from '../../schema-ids.js';

/**
 * Compliance standards
 */
export const ComplianceStandardSchema = z.enum([
  'hipaa_privacy',       // HIPAA Privacy Rule
  'hipaa_security',      // HIPAA Security Rule
  'hipaa_breach',        // HIPAA Breach Notification
  'hitech',              // HITECH Act
  'gdpr',                // GDPR (for EU data)
  'ccpa',                // California Consumer Privacy Act
  'state_privacy',       // State-specific privacy laws
  '42_cfr_part_2',       // Substance abuse records
  'clia',                // Lab compliance
  'meaningful_use',      // CMS Meaningful Use
  'interoperability',    // CMS Interoperability rules
  'information_blocking', // 21st Century Cures Act
  'custom'               // Custom/internal standards
]).describe('Compliance standard being assessed');

/**
 * Compliance status
 */
export const ComplianceStatusSchema = z.enum([
  'compliant',           // Fully compliant
  'substantially_compliant', // Minor issues
  'partially_compliant', // Significant gaps
  'non_compliant',       // Major violations
  'not_assessed',        // Not yet evaluated
  'not_applicable'       // Standard doesn't apply
]).describe('Overall compliance status');

/**
 * Finding severity
 */
export const FindingSeveritySchema = z.enum([
  'critical',            // Immediate action required
  'high',                // Must be addressed soon
  'medium',              // Should be addressed
  'low',                 // Minor improvement
  'informational'        // For awareness
]).describe('Severity of compliance finding');

/**
 * Compliance finding
 */
export const ComplianceFindingSchema = z.object({
  findingId: z.string().describe('Unique finding identifier'),
  standard: ComplianceStandardSchema,
  requirement: z.string()
    .describe('Specific requirement being assessed'),
  requirementRef: z.string().optional()
    .describe('Reference to regulation (e.g., "164.312(a)(1)")'),

  // Assessment
  status: ComplianceStatusSchema,
  severity: FindingSeveritySchema,

  // Details
  title: z.string().describe('Brief finding title'),
  description: z.string().describe('Detailed description'),
  evidence: z.array(z.string()).optional()
    .describe('Evidence supporting the finding'),

  // Location
  scope: z.object({
    systems: z.array(z.string()).optional(),
    processes: z.array(z.string()).optional(),
    locations: z.array(z.string()).optional(),
    dataTypes: z.array(z.string()).optional()
  }).optional(),

  // Remediation
  remediation: z.object({
    recommendation: z.string(),
    priority: z.enum(['immediate', 'short_term', 'long_term']),
    effort: z.enum(['low', 'medium', 'high']).optional(),
    owner: z.string().optional(),
    dueDate: z.string().datetime().optional(),
    status: z.enum(['open', 'in_progress', 'resolved', 'accepted_risk'])
      .default('open')
  }).optional(),

  // Risk
  risk: z.object({
    likelihood: z.enum(['rare', 'unlikely', 'possible', 'likely', 'certain']).optional(),
    impact: z.enum(['minimal', 'minor', 'moderate', 'major', 'severe']).optional(),
    riskScore: z.number().min(0).max(100).optional()
  }).optional(),

  // Tracking
  identifiedDate: z.string().datetime(),
  lastAssessedDate: z.string().datetime().optional(),
  resolvedDate: z.string().datetime().optional()
});

/**
 * Compliance metrics
 */
export const ComplianceMetricsSchema = z.object({
  // Finding counts
  totalFindings: z.number().int(),
  findingsBySeverity: z.object({
    critical: z.number().int().default(0),
    high: z.number().int().default(0),
    medium: z.number().int().default(0),
    low: z.number().int().default(0),
    informational: z.number().int().default(0)
  }),
  findingsByStatus: z.object({
    open: z.number().int().default(0),
    inProgress: z.number().int().default(0),
    resolved: z.number().int().default(0),
    acceptedRisk: z.number().int().default(0)
  }),

  // Compliance scores
  overallScore: z.number().min(0).max(100).optional()
    .describe('Overall compliance score (0-100)'),
  scoresByStandard: z.record(z.number().min(0).max(100)).optional(),

  // Trends
  trends: z.object({
    previousPeriodScore: z.number().min(0).max(100).optional(),
    scoreChange: z.number().optional(),
    newFindings: z.number().int().optional(),
    resolvedFindings: z.number().int().optional()
  }).optional(),

  // Audit metrics
  auditMetrics: z.object({
    totalAuditEvents: z.number().int().optional(),
    phiAccessEvents: z.number().int().optional(),
    unauthorizedAttempts: z.number().int().optional(),
    breakGlassEvents: z.number().int().optional()
  }).optional()
});

/**
 * Compliance report payload
 */
export const ComplianceReportPayloadSchema = z.object({
  reportId: z.string().uuid().describe('Unique report identifier'),
  reportType: z.enum([
    'periodic',            // Regular compliance report
    'assessment',          // Full assessment
    'audit',               // Audit findings
    'incident',            // Incident-specific
    'risk_assessment',     // Risk assessment
    'remediation_status'   // Remediation tracking
  ]),

  // Report scope
  scope: z.object({
    standards: z.array(ComplianceStandardSchema),
    reportingPeriod: z.object({
      from: z.string().datetime(),
      to: z.string().datetime()
    }),
    organizationUnit: z.string().optional(),
    systems: z.array(z.string()).optional()
  }),

  // Overall status
  overallStatus: ComplianceStatusSchema,

  // Summary
  executiveSummary: z.string()
    .describe('Executive summary of compliance status'),

  // Metrics
  metrics: ComplianceMetricsSchema,

  // Findings
  findings: z.array(ComplianceFindingSchema),

  // Recommendations
  keyRecommendations: z.array(z.object({
    priority: z.number().int().min(1).max(10),
    recommendation: z.string(),
    rationale: z.string().optional(),
    estimatedImpact: z.string().optional()
  })).optional(),

  // Attestations
  attestations: z.array(z.object({
    standard: ComplianceStandardSchema,
    attestedBy: z.string(),
    attestedAt: z.string().datetime(),
    statement: z.string()
  })).optional(),

  // Report metadata
  preparedBy: z.string(),
  preparedAt: z.string().datetime(),
  approvedBy: z.string().optional(),
  approvedAt: z.string().datetime().optional(),
  version: z.string().default('1.0'),
  confidentiality: z.enum(['public', 'internal', 'confidential', 'restricted'])
    .default('confidential')
});

/**
 * Full Compliance Report Envelope
 */
export const ComplianceReportEnvelopeSchema = z.object({
  header: EnvelopeHeaderSchema,
  payload: ComplianceReportPayloadSchema,
  _meta: z.object({
    validated: z.boolean(),
    validatedAt: z.string().datetime()
  }).optional()
});

/**
 * Create a compliance report envelope
 */
export function createComplianceReportEnvelope(options) {
  const {
    reportId,
    reportType,
    scope,
    overallStatus,
    executiveSummary,
    metrics,
    findings,
    keyRecommendations,
    attestations,
    preparedBy,
    approvedBy,
    approvedAt,
    version,
    confidentiality,
    userId,
    sessionId,
    traceId
  } = options;

  const header = createEnvelopeHeader({
    schemaId: SchemaIds.COMPLIANCE_REPORT,
    schemaVersion: '1.0.0',
    userId,
    sessionId,
    action: 'generate_compliance_report',
    source: 'ComplianceEngine',
    traceId
  });

  // Calculate metrics if not provided
  const calculatedMetrics = metrics || calculateMetrics(findings);

  return {
    header,
    payload: {
      reportId: reportId || crypto.randomUUID(),
      reportType: reportType || 'periodic',
      scope,
      overallStatus,
      executiveSummary,
      metrics: calculatedMetrics,
      findings,
      keyRecommendations,
      attestations,
      preparedBy,
      preparedAt: new Date().toISOString(),
      approvedBy,
      approvedAt,
      version,
      confidentiality
    },
    _meta: {
      validated: true,
      validatedAt: new Date().toISOString()
    }
  };
}

/**
 * Calculate metrics from findings
 */
function calculateMetrics(findings) {
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0, informational: 0 };
  const byStatus = { open: 0, inProgress: 0, resolved: 0, acceptedRisk: 0 };

  findings.forEach(f => {
    if (f.severity) bySeverity[f.severity]++;
    const remediationStatus = f.remediation?.status || 'open';
    const statusKey = remediationStatus === 'in_progress' ? 'inProgress' :
                      remediationStatus === 'accepted_risk' ? 'acceptedRisk' :
                      remediationStatus;
    if (byStatus[statusKey] !== undefined) byStatus[statusKey]++;
  });

  return {
    totalFindings: findings.length,
    findingsBySeverity: bySeverity,
    findingsByStatus: byStatus
  };
}

/**
 * Create a HIPAA compliance report
 */
export function createHIPAAComplianceReport(findings, options = {}) {
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  return createComplianceReportEnvelope({
    reportType: 'periodic',
    scope: {
      standards: ['hipaa_privacy', 'hipaa_security'],
      reportingPeriod: {
        from: options.periodFrom || thirtyDaysAgo.toISOString(),
        to: options.periodTo || now.toISOString()
      }
    },
    findings,
    preparedBy: options.preparedBy || 'ComplianceEngine',
    ...options
  });
}

/**
 * Validate a compliance report envelope
 */
export function validateComplianceReport(envelope) {
  return ComplianceReportEnvelopeSchema.safeParse(envelope);
}

export default ComplianceReportEnvelopeSchema;
