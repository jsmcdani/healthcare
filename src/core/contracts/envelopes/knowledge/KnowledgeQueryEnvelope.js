/**
 * KnowledgeQueryEnvelope - Contract for knowledge base queries
 *
 * Used to query clinical knowledge bases, drug interactions,
 * clinical guidelines, and other healthcare knowledge sources.
 */

import { z } from 'zod';
import { EnvelopeHeaderSchema, createEnvelopeHeader } from '../../EnvelopeHeader.js';
import { SchemaIds } from '../../schema-ids.js';

/**
 * Knowledge domain categories
 */
export const KnowledgeDomainSchema = z.enum([
  'clinical_guidelines',   // Clinical practice guidelines
  'drug_interactions',     // Drug-drug and drug-condition interactions
  'drug_information',      // Drug monographs, dosing
  'diagnosis_codes',       // ICD-10, SNOMED CT
  'procedure_codes',       // CPT, HCPCS
  'lab_reference',         // Lab test reference ranges
  'clinical_pathways',     // Treatment pathways
  'formulary',             // Insurance formularies
  'contraindications',     // Clinical contraindications
  'allergies',             // Allergy cross-reactivity
  'patient_education',     // Patient education materials
  'regulatory',            // Healthcare regulations
  'general'                // General medical knowledge
]).describe('Knowledge domain to query');

/**
 * Query type - how to search
 */
export const KnowledgeQueryTypeSchema = z.enum([
  'exact_match',       // Exact code/identifier lookup
  'semantic_search',   // Natural language search
  'relationship',      // Find related concepts
  'hierarchy',         // Navigate taxonomy
  'interaction_check', // Check for interactions
  'validation'         // Validate code/concept
]).describe('Type of knowledge query');

/**
 * Query filter schema
 */
export const KnowledgeFilterSchema = z.object({
  sources: z.array(z.string()).optional()
    .describe('Limit to specific knowledge sources'),
  dateRange: z.object({
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional()
  }).optional().describe('Filter by publication/update date'),
  evidenceLevel: z.array(z.string()).optional()
    .describe('Filter by evidence level (e.g., Level I, II)'),
  jurisdiction: z.string().optional()
    .describe('Geographic/regulatory jurisdiction'),
  includeDeprecated: z.boolean().default(false)
    .describe('Include deprecated/superseded content')
});

/**
 * Knowledge query payload
 */
export const KnowledgeQueryPayloadSchema = z.object({
  queryId: z.string().uuid().describe('Unique query identifier'),
  domain: KnowledgeDomainSchema,
  queryType: KnowledgeQueryTypeSchema,

  // Query content
  query: z.object({
    text: z.string().optional().describe('Natural language query'),
    codes: z.array(z.string()).optional().describe('Specific codes to look up'),
    concepts: z.array(z.string()).optional().describe('Concept identifiers'),
    drugs: z.array(z.string()).optional().describe('Drug names/codes for interaction check'),
    conditions: z.array(z.string()).optional().describe('Condition codes for context')
  }),

  // Query configuration
  filters: KnowledgeFilterSchema.optional(),
  maxResults: z.number().int().positive().default(10),
  includeEvidence: z.boolean().default(true)
    .describe('Include evidence citations'),
  includeRelated: z.boolean().default(false)
    .describe('Include related concepts'),

  // Context for relevance
  clinicalContext: z.object({
    patientAge: z.number().int().optional(),
    patientSex: z.enum(['male', 'female', 'other']).optional(),
    conditions: z.array(z.string()).optional(),
    currentMedications: z.array(z.string()).optional(),
    allergies: z.array(z.string()).optional(),
    labValues: z.record(z.number()).optional()
  }).optional().describe('Clinical context for relevance ranking')
});

/**
 * Full Knowledge Query Envelope
 */
export const KnowledgeQueryEnvelopeSchema = z.object({
  header: EnvelopeHeaderSchema,
  payload: KnowledgeQueryPayloadSchema,
  _meta: z.object({
    validated: z.boolean(),
    validatedAt: z.string().datetime()
  }).optional()
});

/**
 * Create a knowledge query envelope
 */
export function createKnowledgeQueryEnvelope(options) {
  const {
    queryId,
    domain,
    queryType,
    query,
    filters,
    maxResults,
    includeEvidence,
    includeRelated,
    clinicalContext,
    userId,
    sessionId,
    traceId
  } = options;

  const header = createEnvelopeHeader({
    schemaId: SchemaIds.KNOWLEDGE_QUERY,
    schemaVersion: '1.0.0',
    userId,
    sessionId,
    action: 'query_knowledge',
    source: 'KnowledgeEngine',
    traceId
  });

  return {
    header,
    payload: {
      queryId: queryId || crypto.randomUUID(),
      domain,
      queryType,
      query,
      filters,
      maxResults,
      includeEvidence,
      includeRelated,
      clinicalContext
    },
    _meta: {
      validated: true,
      validatedAt: new Date().toISOString()
    }
  };
}

/**
 * Create a drug interaction query
 */
export function createDrugInteractionQuery(drugs, options = {}) {
  return createKnowledgeQueryEnvelope({
    domain: 'drug_interactions',
    queryType: 'interaction_check',
    query: { drugs },
    ...options
  });
}

/**
 * Create a clinical guideline query
 */
export function createGuidelineQuery(text, conditions = [], options = {}) {
  return createKnowledgeQueryEnvelope({
    domain: 'clinical_guidelines',
    queryType: 'semantic_search',
    query: { text, conditions },
    ...options
  });
}

/**
 * Validate a knowledge query envelope
 */
export function validateKnowledgeQuery(envelope) {
  return KnowledgeQueryEnvelopeSchema.safeParse(envelope);
}

export default KnowledgeQueryEnvelopeSchema;
