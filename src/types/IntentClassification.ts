/**
 * Intent Classification TypeScript Interfaces
 *
 * Types for semantic NLU intent classification.
 * Companion to: src/schemas/IntentClassificationSchema.js
 */

/**
 * Extracted entities from user query
 */
export interface ExtractedEntities {
  object?: string | null;
  field?: string | null;
  profile?: string | null;
  metadataType?: string | null;
  [key: string]: string | null | undefined;
}

/**
 * Intent classification result from semantic analysis
 */
export interface IntentClassificationResult {
  matchedIntent: string | null;
  confidence: number;
  reasoning?: string;
  extractedEntities?: ExtractedEntities;
  suggestedRecipe?: string | null;
  fallbackToReAct: boolean;
}

/**
 * Intent definition for classifier context
 */
export interface IntentDefinition {
  id: string;
  description: string;
  tier: string;
  examples?: string[];
  recipe: string;
  entities?: Record<string, EntityDefinition>;
}

/**
 * Entity definition
 */
export interface EntityDefinition {
  type: string;
  required: boolean;
  values?: string[];
  default?: string;
  extractFrom: string;
}

/**
 * Classifier context passed to LLM
 */
export interface ClassifierContext {
  query: string;
  orgId: string;
  availableIntents: IntentDefinition[];
  conversationHistory?: string[];
}

/**
 * Type guard for successful classification
 */
export function isSuccessfulClassification(
  result: IntentClassificationResult
): boolean {
  return result.matchedIntent !== null &&
         result.confidence >= 0.7 &&
         !result.fallbackToReAct;
}

/**
 * Type guard for ReAct fallback needed
 */
export function needsReActFallback(
  result: IntentClassificationResult
): boolean {
  return result.fallbackToReAct ||
         result.matchedIntent === null ||
         result.confidence < 0.7;
}
