/**
 * ISV App Builder JSON Schemas for LLM Structured Outputs
 *
 * These schemas define the expected output structure for ISV artifact generation.
 * Used by recipes to ensure consistent, parseable LLM responses via function chaining.
 *
 * Pattern: additionalProperties: false required for Claude structured outputs
 */

/**
 * Motif Schema - App definition configuration
 */
export const ISVMotifSchema = {
  type: 'object',
  description: 'ISV app motif configuration',
  additionalProperties: false,
  properties: {
    appId: { type: 'string', description: 'Kebab-case unique identifier' },
    name: { type: 'string', description: 'Human-readable app name' },
    version: { type: 'string', description: 'Semantic version' },
    description: { type: 'string', description: 'App description' },
    capabilities: {
      type: 'array',
      items: { type: 'string' },
      description: 'Key features/capabilities'
    },
    limitations: {
      type: 'array',
      items: { type: 'string' },
      description: 'What it cannot do'
    },
    welcomeMessage: { type: 'string', description: 'Greeting for users' },
    suggestedQueries: {
      type: 'array',
      items: { type: 'string' },
      description: 'Example queries'
    },
    theme: {
      type: 'object',
      additionalProperties: false,
      properties: {
        primaryColor: { type: 'string' },
        icon: { type: 'string' }
      }
    }
  },
  required: ['appId', 'name', 'description', 'capabilities']
};

/**
 * Motif Suggestions Schema
 */
export const ISVMotifSuggestionsSchema = {
  type: 'object',
  description: 'Suggested capabilities for app enhancement',
  additionalProperties: false,
  properties: {
    suggestions: {
      type: 'array',
      items: { type: 'string' },
      description: 'List of suggested capabilities'
    }
  },
  required: ['suggestions']
};

/**
 * Data Mapping Schema - Entity definitions
 */
export const ISVDataMappingSchema = {
  type: 'object',
  description: 'Data mapping for ISV app entities',
  additionalProperties: false,
  properties: {
    entities: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string', description: 'Entity display name' },
          description: { type: 'string' },
          platform: { type: 'string', description: 'Platform type (salesforce, etc)' },
          platformObject: { type: 'string', description: 'Salesforce object API name' },
          keyFields: { type: 'array', items: { type: 'string' } },
          relationships: { type: 'array', items: { type: 'string' } }
        },
        required: ['name', 'platformObject']
      }
    },
    primaryEntity: { type: 'string', description: 'Main entity the app focuses on' },
    dataOperations: {
      type: 'array',
      items: { type: 'string' },
      description: 'Supported data operations (read, aggregate, etc)'
    }
  },
  required: ['entities', 'primaryEntity']
};

/**
 * Data Suggestions Schema
 */
export const ISVDataSuggestionsSchema = {
  type: 'object',
  description: 'Suggested data model enhancements',
  additionalProperties: false,
  properties: {
    suggestedFields: {
      type: 'array',
      items: { type: 'string' },
      description: 'Additional fields to consider'
    },
    suggestedRelationships: {
      type: 'array',
      items: { type: 'string' },
      description: 'Additional relationships to consider'
    },
    derivedFields: {
      type: 'array',
      items: { type: 'string' },
      description: 'Calculated/derived fields to add'
    }
  },
  required: ['suggestedFields', 'suggestedRelationships', 'derivedFields']
};

/**
 * Intents Schema - NLU intent definitions
 */
export const ISVIntentsSchema = {
  type: 'object',
  description: 'Intent definitions for ISV app',
  additionalProperties: false,
  properties: {
    appId: { type: 'string' },
    version: { type: 'string' },
    intents: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', description: 'Namespaced intent ID (appid:action)' },
          description: { type: 'string', description: 'What this intent does' },
          tier: { type: 'string', description: 'Intent tier (1=exact, 2=pattern, 3=semantic)' },
          triggers: {
            type: 'array',
            items: { type: 'string' },
            description: 'Slash commands like /pipeline, /deals'
          },
          patterns: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: true,
              properties: {
                regex: { type: 'string' },
                weight: { type: 'number' }
              }
            },
            description: 'Regex patterns with weights'
          },
          entities: { type: 'object', additionalProperties: true },
          recipe: { type: 'string', description: 'Recipe ID to execute' },
          confidenceThreshold: { type: 'number' }
        },
        required: ['id', 'description', 'recipe']
      }
    }
  },
  required: ['appId', 'intents']
};

/**
 * Intent Suggestions Schema
 */
export const ISVIntentSuggestionsSchema = {
  type: 'object',
  description: 'Suggested additional intents',
  additionalProperties: false,
  properties: {
    additionalQuestions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Additional questions users might ask'
    }
  },
  required: ['additionalQuestions']
};

/**
 * Recipe Schema - Workflow definition
 */
export const ISVRecipeSchema = {
  type: 'object',
  description: 'Recipe workflow definition for ISV app',
  additionalProperties: false,
  properties: {
    id: { type: 'string', description: 'Recipe ID (kebab-case)' },
    name: { type: 'string', description: 'Human-readable name' },
    description: { type: 'string' },
    version: { type: 'string' },
    input: {
      type: 'object',
      additionalProperties: true,
      properties: {
        required: { type: 'array', items: { type: 'string' } },
        optional: { type: 'array', items: { type: 'string' } },
        defaults: { type: 'object', additionalProperties: true }
      }
    },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          id: { type: 'string' },
          step: { type: 'string' },
          params: { type: 'object', additionalProperties: true },
          dependsOn: { type: 'array', items: { type: 'string' } }
        },
        required: ['id', 'step']
      }
    },
    output: {
      type: 'object',
      additionalProperties: true,
      properties: {
        data: { type: 'object', additionalProperties: true },
        uiConfig: { type: 'object', additionalProperties: true }
      }
    }
  },
  required: ['id', 'name', 'steps', 'output']
};

/**
 * UI Config Schema - View configuration
 */
export const ISVUIConfigSchema = {
  type: 'object',
  description: 'UI configuration for recipe output',
  additionalProperties: false,
  properties: {
    primaryView: {
      type: 'string',
      enum: ['table', 'cards', 'chart', 'graph', 'dashboard', 'markdown'],
      description: 'Primary view type'
    },
    title: { type: 'string' },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          type: { type: 'string' },
          title: { type: 'string' },
          data: { type: 'string' },
          columns: { type: 'array', items: { type: 'object', additionalProperties: true } }
        }
      }
    }
  },
  required: ['primaryView', 'title']
};

/**
 * UI Configs Array Schema
 */
export const ISVUIConfigsSchema = {
  type: 'object',
  description: 'UI configurations for multiple recipes',
  additionalProperties: false,
  properties: {
    uiConfigs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          recipeId: { type: 'string' },
          config: {
            type: 'object',
            additionalProperties: true,
            properties: {
              primaryView: { type: 'string' },
              title: { type: 'string' },
              sections: { type: 'array', items: { type: 'object', additionalProperties: true } }
            }
          }
        },
        required: ['recipeId', 'config']
      }
    }
  },
  required: ['uiConfigs']
};

// Export all schemas
export default {
  ISVMotifSchema,
  ISVMotifSuggestionsSchema,
  ISVDataMappingSchema,
  ISVDataSuggestionsSchema,
  ISVIntentsSchema,
  ISVIntentSuggestionsSchema,
  ISVRecipeSchema,
  ISVUIConfigSchema,
  ISVUIConfigsSchema
};
