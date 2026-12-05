/**
 * Intent Schema - Defines intent detection patterns and entity extraction
 *
 * Used with Claude Structured Outputs for guaranteed valid intent classification.
 *
 * Architecture: 4-tier intent detection
 * - Tier 1: Exact match (slash commands)
 * - Tier 2: Pattern matching (regex)
 * - Tier 3: Semantic similarity (embeddings) - future
 * - Tier 4: LLM classification (fallback)
 */

/**
 * JSON Schema for Intent Pattern
 */
export const IntentPatternSchema = {
  type: "object",
  properties: {
    regex: {
      type: "string",
      description: "Regular expression pattern to match"
    },
    groups: {
      type: "object",
      description: "Named capture groups mapping to entity names",
      additionalProperties: { type: "integer" }
    },
    weight: {
      type: "number",
      minimum: 0,
      maximum: 1,
      description: "Confidence weight for this pattern (0-1)"
    }
  },
  required: ["regex", "weight"]
};

/**
 * JSON Schema for Intent Entity Definition
 */
export const IntentEntitySchema = {
  type: "object",
  properties: {
    type: {
      type: "string",
      enum: ["string", "number", "boolean", "enum", "array"],
      description: "Data type of the entity"
    },
    required: {
      type: "boolean",
      description: "Whether this entity is required"
    },
    values: {
      type: "array",
      items: { type: "string" },
      description: "Allowed values for enum type"
    },
    default: {
      description: "Default value if not extracted"
    },
    extractFrom: {
      type: "string",
      enum: ["pattern", "llm", "context"],
      description: "How to extract this entity"
    }
  },
  required: ["type"]
};

/**
 * JSON Schema for a single Intent definition
 */
export const IntentSchema = {
  type: "object",
  properties: {
    id: {
      type: "string",
      description: "Unique identifier (e.g., 'cmd:help', 'analyze:security')"
    },
    description: {
      type: "string",
      description: "Human-readable description"
    },
    tier: {
      type: "string",
      enum: ["1", "2", "3", "4"],
      description: "Detection tier (1=exact, 2=pattern, 3=semantic, 4=llm)"
    },
    triggers: {
      type: "array",
      items: { type: "string" },
      description: "Exact match triggers (Tier 1)"
    },
    patterns: {
      type: "array",
      items: IntentPatternSchema,
      description: "Regex patterns for detection (Tier 2)"
    },
    examples: {
      type: "array",
      items: { type: "string" },
      description: "Example queries for semantic matching (Tier 3) and LLM context (Tier 4)"
    },
    entities: {
      type: "object",
      description: "Entity definitions to extract",
      additionalProperties: IntentEntitySchema
    },
    recipe: {
      type: "string",
      description: "Recipe ID to execute when intent is detected"
    },
    confidenceThreshold: {
      type: "number",
      minimum: 0,
      maximum: 1,
      default: 0.8,
      description: "Minimum confidence to accept this intent"
    }
  },
  required: ["id", "description", "tier", "recipe"]
};

/**
 * JSON Schema for the full Intent Registry
 */
export const IntentRegistrySchema = {
  type: "object",
  properties: {
    version: {
      type: "string",
      description: "Registry version"
    },
    intents: {
      type: "array",
      items: IntentSchema,
      description: "All registered intents"
    }
  },
  required: ["version", "intents"]
};

/**
 * JSON Schema for Intent Detection Result
 * Used as Claude structured output for Tier 4 classification
 */
export const IntentDetectionResultSchema = {
  type: "object",
  description: "Result of intent detection",
  properties: {
    intent_id: {
      type: "string",
      description: "The detected intent ID from the registry"
    },
    confidence: {
      type: "number",
      minimum: 0,
      maximum: 1,
      description: "Confidence score 0-1"
    },
    tier: {
      type: "string",
      enum: ["1", "2", "3", "4"],
      description: "Which tier detected this intent"
    },
    entities: {
      type: "object",
      description: "Extracted entities from the query",
      additionalProperties: true
    },
    reasoning: {
      type: "string",
      description: "Brief explanation of why this intent was chosen"
    }
  },
  required: ["intent_id", "confidence", "tier", "entities"]
};
