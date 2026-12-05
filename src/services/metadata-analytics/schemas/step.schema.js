/**
 * Step Schema - Defines available atomic operations
 *
 * Steps are the building blocks of recipes. Each step has:
 * - A unique ID (category/name format)
 * - Input parameters
 * - A handler function
 * - Return type documentation
 */

/**
 * JSON Schema for Step Parameter Definition
 */
export const StepParamDefSchema = {
  type: "object",
  properties: {
    type: {
      type: "string",
      enum: ["string", "number", "boolean", "array", "object", "any"],
      description: "Parameter data type"
    },
    required: {
      type: "boolean",
      default: true,
      description: "Whether parameter is required"
    },
    default: {
      description: "Default value if not provided"
    },
    description: {
      type: "string",
      description: "Parameter description"
    }
  },
  required: ["type"]
};

/**
 * JSON Schema for Step Definition
 */
export const StepDefinitionSchema = {
  type: "object",
  properties: {
    id: {
      type: "string",
      description: "Unique step identifier (e.g., 'haven/fieldSprawl')"
    },
    description: {
      type: "string",
      description: "Step description"
    },
    category: {
      type: "string",
      enum: ["cache", "haven", "compute", "format", "llm", "api"],
      description: "Step category"
    },
    params: {
      type: "object",
      description: "Parameter definitions",
      additionalProperties: StepParamDefSchema
    },
    returns: {
      type: "string",
      description: "Return type as string"
    },
    handler: {
      type: "string",
      description: "Handler function reference"
    }
  },
  required: ["id", "description", "category", "params", "returns", "handler"]
};

/**
 * JSON Schema for Step Registry
 */
export const StepRegistrySchema = {
  type: "object",
  properties: {
    version: {
      type: "string",
      description: "Registry version"
    },
    steps: {
      type: "array",
      items: StepDefinitionSchema,
      description: "All registered steps"
    }
  },
  required: ["version", "steps"]
};
