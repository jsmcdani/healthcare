/**
 * KnowledgeSourceEnvelope - Contract for knowledge source provenance
 *
 * Tracks knowledge sources, their freshness, and quality metrics.
 * Used to manage and audit knowledge base integrations.
 */

import { z } from 'zod';
import { EnvelopeHeaderSchema, createEnvelopeHeader } from '../../EnvelopeHeader.js';
import { SchemaIds } from '../../schema-ids.js';
import { KnowledgeDomainSchema } from './KnowledgeQueryEnvelope.js';

/**
 * Knowledge source type
 */
export const KnowledgeSourceTypeSchema = z.enum([
  'database',        // Structured database (e.g., RxNorm)
  'api',             // External API
  'document_store',  // Document/guideline repository
  'ontology',        // Semantic ontology (e.g., SNOMED CT)
  'terminology',     // Code terminology (e.g., ICD-10)
  'curated_set',     // Manually curated knowledge set
  'ml_model',        // ML-derived knowledge
  'literature'       // Medical literature database
]).describe('Type of knowledge source');

/**
 * Source status
 */
export const SourceStatusSchema = z.enum([
  'active',          // Source is active and current
  'stale',           // Source needs refresh
  'updating',        // Source is being updated
  'deprecated',      // Source is deprecated
  'error',           // Source has errors
  'disabled'         // Source is disabled
]).describe('Current status of the source');

/**
 * Quality metrics for the source
 */
export const SourceQualityMetricsSchema = z.object({
  completeness: z.number().min(0).max(1).optional()
    .describe('How complete the source coverage is'),
  accuracy: z.number().min(0).max(1).optional()
    .describe('Validated accuracy of the source'),
  consistency: z.number().min(0).max(1).optional()
    .describe('Internal consistency score'),
  timeliness: z.number().min(0).max(1).optional()
    .describe('How current the information is'),
  overallScore: z.number().min(0).max(1).optional()
    .describe('Overall quality score')
});

/**
 * Refresh configuration
 */
export const RefreshConfigSchema = z.object({
  schedule: z.string().optional()
    .describe('Cron expression for refresh schedule'),
  lastRefresh: z.string().datetime().optional(),
  nextRefresh: z.string().datetime().optional(),
  refreshIntervalHours: z.number().positive().optional(),
  autoRefresh: z.boolean().default(true)
});

/**
 * Knowledge source payload
 */
export const KnowledgeSourcePayloadSchema = z.object({
  sourceId: z.string().describe('Unique source identifier'),
  name: z.string().describe('Human-readable source name'),
  description: z.string().optional(),

  // Source type and domains
  sourceType: KnowledgeSourceTypeSchema,
  domains: z.array(KnowledgeDomainSchema)
    .describe('Knowledge domains this source covers'),

  // Connection/access info
  connection: z.object({
    type: z.enum(['rest_api', 'graphql', 'database', 'file', 'embedded']),
    endpoint: z.string().optional(),
    credentials: z.string().optional()
      .describe('Reference to credential store, NOT actual credentials'),
    rateLimit: z.object({
      requestsPerMinute: z.number().int().positive().optional(),
      requestsPerDay: z.number().int().positive().optional()
    }).optional()
  }),

  // Version and freshness
  version: z.string().describe('Source version'),
  dataVersion: z.string().optional()
    .describe('Version of the underlying data'),
  lastUpdated: z.string().datetime()
    .describe('When source data was last updated'),

  // Status and health
  status: SourceStatusSchema,
  health: z.object({
    lastCheck: z.string().datetime().optional(),
    isHealthy: z.boolean(),
    latencyMs: z.number().optional(),
    errorCount: z.number().int().default(0),
    lastError: z.string().optional()
  }),

  // Quality metrics
  quality: SourceQualityMetricsSchema.optional(),

  // Refresh configuration
  refresh: RefreshConfigSchema.optional(),

  // Usage statistics
  usage: z.object({
    totalQueries: z.number().int().default(0),
    queriesLast24h: z.number().int().default(0),
    avgResponseMs: z.number().optional(),
    cacheHitRate: z.number().min(0).max(1).optional()
  }).optional(),

  // Licensing and compliance
  licensing: z.object({
    license: z.string().optional(),
    attribution: z.string().optional(),
    usageRestrictions: z.array(z.string()).optional(),
    expiresAt: z.string().datetime().optional()
  }).optional(),

  // Metadata
  tags: z.array(z.string()).optional(),
  priority: z.number().int().min(0).max(100).default(50)
    .describe('Priority for source selection when multiple sources available')
});

/**
 * Full Knowledge Source Envelope
 */
export const KnowledgeSourceEnvelopeSchema = z.object({
  header: EnvelopeHeaderSchema,
  payload: KnowledgeSourcePayloadSchema,
  _meta: z.object({
    validated: z.boolean(),
    validatedAt: z.string().datetime()
  }).optional()
});

/**
 * Create a knowledge source envelope
 */
export function createKnowledgeSourceEnvelope(options) {
  const {
    sourceId,
    name,
    description,
    sourceType,
    domains,
    connection,
    version,
    dataVersion,
    lastUpdated,
    status,
    health,
    quality,
    refresh,
    usage,
    licensing,
    tags,
    priority,
    userId,
    sessionId,
    traceId
  } = options;

  const header = createEnvelopeHeader({
    schemaId: SchemaIds.KNOWLEDGE_SOURCE,
    schemaVersion: '1.0.0',
    userId,
    sessionId,
    action: 'register_knowledge_source',
    source: 'KnowledgeEngine',
    traceId
  });

  return {
    header,
    payload: {
      sourceId,
      name,
      description,
      sourceType,
      domains,
      connection,
      version,
      dataVersion,
      lastUpdated: lastUpdated || new Date().toISOString(),
      status: status || 'active',
      health: health || { isHealthy: true },
      quality,
      refresh,
      usage,
      licensing,
      tags,
      priority
    },
    _meta: {
      validated: true,
      validatedAt: new Date().toISOString()
    }
  };
}

/**
 * Create a source health check result
 */
export function createSourceHealthCheck(sourceId, isHealthy, latencyMs, error = null) {
  return {
    sourceId,
    lastCheck: new Date().toISOString(),
    isHealthy,
    latencyMs,
    lastError: error
  };
}

/**
 * Validate a knowledge source envelope
 */
export function validateKnowledgeSource(envelope) {
  return KnowledgeSourceEnvelopeSchema.safeParse(envelope);
}

export default KnowledgeSourceEnvelopeSchema;
