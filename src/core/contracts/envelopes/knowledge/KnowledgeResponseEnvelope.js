/**
 * KnowledgeResponseEnvelope - Contract for knowledge query responses
 *
 * Structured response from knowledge base queries with provenance,
 * evidence levels, and freshness tracking.
 */

import { z } from 'zod';
import { EnvelopeHeaderSchema, createEnvelopeHeader } from '../../EnvelopeHeader.js';
import { SchemaIds } from '../../schema-ids.js';
import { KnowledgeDomainSchema, KnowledgeQueryTypeSchema } from './KnowledgeQueryEnvelope.js';

/**
 * Evidence level for clinical knowledge
 */
export const EvidenceLevelSchema = z.enum([
  'level_1a',     // Systematic review of RCTs
  'level_1b',     // Individual RCT
  'level_2a',     // Systematic review of cohort studies
  'level_2b',     // Individual cohort study
  'level_3a',     // Systematic review of case-control studies
  'level_3b',     // Individual case-control study
  'level_4',      // Case series
  'level_5',      // Expert opinion
  'not_applicable'
]).describe('Evidence level based on study type');

/**
 * Confidence level in the result
 */
export const ConfidenceLevelSchema = z.enum([
  'high',         // Strong evidence, well-established
  'moderate',     // Good evidence, generally accepted
  'low',          // Limited evidence, use with caution
  'very_low',     // Minimal evidence, expert opinion
  'uncertain'     // Cannot determine
]).describe('Confidence in the knowledge');

/**
 * Drug interaction severity
 */
export const InteractionSeveritySchema = z.enum([
  'contraindicated', // Should not be used together
  'major',           // Potentially life-threatening
  'moderate',        // May require intervention
  'minor',           // Minimal clinical significance
  'unknown'          // Severity not established
]).describe('Severity of drug interaction');

/**
 * Knowledge item - single result from query
 */
export const KnowledgeItemSchema = z.object({
  itemId: z.string().describe('Unique identifier for this item'),
  domain: KnowledgeDomainSchema,

  // Content
  title: z.string().describe('Brief title/name'),
  summary: z.string().describe('Summary of the knowledge'),
  details: z.any().optional().describe('Full structured details'),

  // Codes and identifiers
  codes: z.array(z.object({
    system: z.string().describe('Code system (e.g., ICD-10, SNOMED CT)'),
    code: z.string(),
    display: z.string().optional()
  })).optional(),

  // Evidence and confidence
  evidenceLevel: EvidenceLevelSchema.optional(),
  confidenceLevel: ConfidenceLevelSchema.default('moderate'),

  // For drug interactions
  interaction: z.object({
    severity: InteractionSeveritySchema,
    mechanism: z.string().optional(),
    clinicalEffects: z.array(z.string()).optional(),
    management: z.string().optional(),
    documentation: z.string().optional()
  }).optional(),

  // Citations and references
  citations: z.array(z.object({
    source: z.string(),
    title: z.string().optional(),
    authors: z.array(z.string()).optional(),
    year: z.number().int().optional(),
    doi: z.string().optional(),
    url: z.string().optional()
  })).optional(),

  // Relevance scoring
  relevanceScore: z.number().min(0).max(1).optional()
    .describe('How relevant this item is to the query'),

  // Related concepts
  relatedConcepts: z.array(z.object({
    id: z.string(),
    name: z.string(),
    relationship: z.string()
  })).optional()
});

/**
 * Knowledge response payload
 */
export const KnowledgeResponsePayloadSchema = z.object({
  queryId: z.string().uuid().describe('Original query ID'),
  domain: KnowledgeDomainSchema,
  queryType: KnowledgeQueryTypeSchema,

  // Results
  items: z.array(KnowledgeItemSchema),
  totalMatches: z.number().int().describe('Total matching items'),
  returnedCount: z.number().int().describe('Items returned in this response'),

  // Warnings and notes
  warnings: z.array(z.string()).optional()
    .describe('Important warnings about the results'),
  notes: z.array(z.string()).optional()
    .describe('Additional notes about the query'),

  // Sources used
  sourcesQueried: z.array(z.string())
    .describe('Knowledge sources that were queried'),

  // Response metadata
  responseTime: z.object({
    totalMs: z.number(),
    queryMs: z.number().optional(),
    processingMs: z.number().optional()
  })
});

/**
 * Full Knowledge Response Envelope
 */
export const KnowledgeResponseEnvelopeSchema = z.object({
  header: EnvelopeHeaderSchema,
  payload: KnowledgeResponsePayloadSchema,
  _meta: z.object({
    validated: z.boolean(),
    validatedAt: z.string().datetime()
  }).optional()
});

/**
 * Create a knowledge response envelope
 */
export function createKnowledgeResponseEnvelope(options) {
  const {
    queryId,
    domain,
    queryType,
    items,
    totalMatches,
    warnings,
    notes,
    sourcesQueried,
    responseTime,
    userId,
    sessionId,
    traceId
  } = options;

  const header = createEnvelopeHeader({
    schemaId: SchemaIds.KNOWLEDGE_RESPONSE,
    schemaVersion: '1.0.0',
    userId,
    sessionId,
    action: 'return_knowledge',
    source: 'KnowledgeEngine',
    traceId
  });

  return {
    header,
    payload: {
      queryId,
      domain,
      queryType,
      items,
      totalMatches: totalMatches ?? items.length,
      returnedCount: items.length,
      warnings,
      notes,
      sourcesQueried,
      responseTime
    },
    _meta: {
      validated: true,
      validatedAt: new Date().toISOString()
    }
  };
}

/**
 * Create a drug interaction response
 */
export function createDrugInteractionResponse(queryId, interactions, sourcesQueried, options = {}) {
  const items = interactions.map((interaction, idx) => ({
    itemId: `interaction-${idx}`,
    domain: 'drug_interactions',
    title: interaction.title || `${interaction.drug1} + ${interaction.drug2}`,
    summary: interaction.summary,
    interaction: {
      severity: interaction.severity,
      mechanism: interaction.mechanism,
      clinicalEffects: interaction.clinicalEffects,
      management: interaction.management
    },
    confidenceLevel: interaction.confidence || 'moderate'
  }));

  return createKnowledgeResponseEnvelope({
    queryId,
    domain: 'drug_interactions',
    queryType: 'interaction_check',
    items,
    sourcesQueried,
    responseTime: options.responseTime || { totalMs: 0 },
    warnings: options.warnings,
    ...options
  });
}

/**
 * Validate a knowledge response envelope
 */
export function validateKnowledgeResponse(envelope) {
  return KnowledgeResponseEnvelopeSchema.safeParse(envelope);
}

export default KnowledgeResponseEnvelopeSchema;
