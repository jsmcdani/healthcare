/**
 * Recipe Schema - Defines execution steps for an intent
 *
 * Recipes are declarative step sequences loaded from JSON config files.
 * Each step can reference outputs from previous steps using $stepId.path notation.
 */

/**
 * JSON Schema for Step Cache configuration
 */
export const StepCacheSchema = {
  type: "object",
  properties: {
    key: {
      type: "string",
      description: "Cache key pattern with $variables"
    },
    ttl: {
      type: "integer",
      description: "Time-to-live in seconds"
    },
    scope: {
      type: "string",
      enum: ["request", "org", "user", "global"],
      default: "org",
      description: "Cache scope"
    }
  },
  required: ["key", "ttl"]
};

/**
 * JSON Schema for a single Step in a Recipe
 */
export const StepSchema = {
  type: "object",
  properties: {
    id: {
      type: "string",
      description: "Unique step identifier within recipe"
    },
    step: {
      type: "string",
      description: "Step ID from step registry (e.g., 'haven/query')"
    },
    recipe: {
      type: "string",
      description: "Sub-recipe ID for composition"
    },
    params: {
      type: "object",
      description: "Parameters to pass to the step/recipe",
      additionalProperties: true
    },
    condition: {
      type: "string",
      description: "$expression for conditional execution"
    },
    dependsOn: {
      type: "array",
      items: { type: "string" },
      description: "Step IDs that must complete first"
    },
    parallel: {
      type: "boolean",
      default: false,
      description: "Can run parallel with others at same level"
    },
    forEach: {
      type: "string",
      description: "$path to array to iterate"
    },
    as: {
      type: "string",
      description: "Iterator variable name"
    },
    maxParallel: {
      type: "integer",
      description: "Max concurrent iterations"
    },
    returnIf: {
      type: "string",
      description: "$expression to short-circuit recipe"
    },
    cache: StepCacheSchema,
    onError: {
      type: "string",
      enum: ["fail", "skip", "default"],
      default: "fail",
      description: "Error handling strategy"
    },
    defaultValue: {
      description: "Default value if onError='default'"
    }
  },
  required: ["id"]
};

/**
 * JSON Schema for Recipe Input contract
 */
export const RecipeInputSchema = {
  type: "object",
  properties: {
    required: {
      type: "array",
      items: { type: "string" },
      default: ["orgId"],
      description: "Required input parameters"
    },
    optional: {
      type: "array",
      items: { type: "string" },
      default: [],
      description: "Optional input parameters"
    },
    defaults: {
      type: "object",
      default: {},
      description: "Default values for parameters"
    }
  }
};

/**
 * JSON Schema for UI Section configuration
 */
export const UISectionSchema = {
  type: "object",
  properties: {
    type: {
      type: "string",
      description: "Section type (table, cards, summary, scoreCard, graph, list)"
    },
    data: {
      type: "string",
      description: "$path to data"
    },
    title: {
      type: "string",
      description: "Section title"
    }
  },
  required: ["type", "data"]
};

/**
 * JSON Schema for Recipe Output configuration
 */
export const RecipeOutputSchema = {
  type: "object",
  properties: {
    data: {
      description: "$stepId or $expression or object mapping step results"
    },
    uiConfig: {
      type: "object",
      properties: {
        primaryView: {
          type: "string",
          enum: ["table", "cards", "summary", "detailed", "list", "graph"],
          description: "Primary view type"
        },
        title: {
          type: "string",
          description: "Display title"
        },
        columns: {
          type: "array",
          items: { type: "string" },
          description: "Column names for table view"
        },
        sections: {
          type: "array",
          items: UISectionSchema,
          description: "UI sections"
        }
      },
      required: ["primaryView"]
    },
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          condition: { type: "string" },
          intent: { type: "string" },
          label: { type: "string" }
        },
        required: ["intent", "label"]
      },
      description: "Follow-up intent suggestions"
    }
  },
  required: ["data", "uiConfig"]
};

/**
 * JSON Schema for full Recipe definition
 */
export const RecipeSchema = {
  type: "object",
  properties: {
    id: {
      type: "string",
      description: "Unique recipe identifier"
    },
    name: {
      type: "string",
      description: "Human-readable name"
    },
    description: {
      type: "string",
      description: "Recipe description"
    },
    version: {
      type: "string",
      default: "1.0.0",
      description: "Recipe version"
    },
    input: RecipeInputSchema,
    steps: {
      type: "array",
      items: StepSchema,
      description: "Execution steps"
    },
    output: RecipeOutputSchema,
    cacheable: {
      type: "boolean",
      default: true,
      description: "Whether recipe results can be cached"
    },
    ttl: {
      type: "integer",
      default: 3600,
      description: "Cache TTL in seconds"
    }
  },
  required: ["id", "name", "description", "input", "steps", "output"]
};
