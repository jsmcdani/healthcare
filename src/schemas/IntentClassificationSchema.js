/**
 * Intent Classification Schema for Semantic NLU
 *
 * Used with Claude Structured Outputs to classify user queries into
 * predefined intents with entity extraction - BEFORE expensive ReAct.
 *
 * This is Tier 3: Semantic classification (1 LLM call)
 * vs Tier 4: ReAct reasoning (3-6 LLM calls)
 *
 * Architecture: Semantic Intent Classification
 */

export const IntentClassificationSchema = {
  type: "object",
  description: "Semantic intent classification result with entity extraction",
  additionalProperties: false,
  properties: {
    matchedIntent: {
      type: "string",
      description: "The ID of the matched intent (e.g., 'discover:automation', 'analyze:security') or empty string if no match"
    },
    confidence: {
      type: "number",
      description: "Confidence score 0.0-1.0 for the classification"
    },
    reasoning: {
      type: "string",
      description: "Brief explanation of why this intent was chosen"
    },
    extractedObject: {
      type: "string",
      description: "Salesforce object name if mentioned (Lead, Account, etc.) or empty string"
    },
    extractedField: {
      type: "string",
      description: "Field name if mentioned (Status, Email, etc.) or empty string"
    },
    suggestedRecipe: {
      type: "string",
      description: "Suggested recipe to execute if intent matched, or empty string"
    },
    fallbackToReAct: {
      type: "boolean",
      description: "True if query is too complex/ambiguous - needs ReAct reasoning"
    }
  },
  required: ["matchedIntent", "confidence", "reasoning", "fallbackToReAct"]
};

/**
 * Example: Simple automation query
 */
export const SimpleQueryExample = {
  matchedIntent: "discover:automation",
  confidence: 0.95,
  reasoning: "User is asking to see workflows, which maps to automation discovery",
  extractedEntities: {},
  suggestedRecipe: "automation-summary",
  fallbackToReAct: false
};

/**
 * Example: Object-specific query
 */
export const ObjectSpecificExample = {
  matchedIntent: "analyze:object-automation",
  confidence: 0.92,
  reasoning: "User wants to see automation specifically on the Lead object",
  extractedEntities: {
    object: "Lead",
    metadataType: "automation"
  },
  suggestedRecipe: "object-automation",
  fallbackToReAct: false
};

/**
 * Example: Complex query needing ReAct
 */
export const ComplexQueryExample = {
  matchedIntent: null,
  confidence: 0.3,
  reasoning: "Query involves multiple conditions and analysis that requires reasoning",
  extractedEntities: {
    object: "Account"
  },
  suggestedRecipe: null,
  fallbackToReAct: true
};
