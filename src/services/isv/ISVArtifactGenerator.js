/**
 * ISVArtifactGenerator - Generates platform artifacts from Natural Language Specifications
 *
 * Uses the Recipe-based architecture with proper JSON contracts:
 * - RecipeExecutor.execute() for orchestrated LLM calls
 * - JSON schemas from ISVSchemas.js for structured outputs
 * - Function chaining via $stepId references
 *
 * Design Pattern: ReAct + JSON Contracts + Function Chaining
 */

import { Logger } from '../../utils/logger.js';
import { getRecipeExecutor } from '../metadata-analytics/runtime/RecipeExecutor.js';
import { getConfigLoader } from '../metadata-analytics/runtime/ConfigLoader.js';
import { cachedLLMCall } from '../../utils/cachedLLM.js';

let instance = null;

export class ISVArtifactGenerator {
  constructor() {
    this.logger = new Logger('ISVArtifactGenerator');
    this.recipeExecutor = getRecipeExecutor();
    this.configLoader = getConfigLoader();
    this.orchestrator = null;
    this.cache = null;
    this.initialized = false;
  }

  async initialize(context) {
    this.orchestrator = context.orchestrator;
    this.cache = context.cache || context.orchestrator?.cache;
    // Ensure config is loaded so ISV recipes are available
    await this.configLoader.load();
    this.initialized = true;
    this.logger.info('ISVArtifactGenerator initialized with Recipe-based architecture');
  }

  /**
   * Build execution context for RecipeExecutor
   * CRITICAL: Must pass cache for LLM response caching
   */
  buildContext(options = {}) {
    return {
      orgId: options.orgId || 'system',
      orchestrator: this.orchestrator,
      cache: this.cache || this.orchestrator?.cache,  // Enable LLM caching
      llm: null    // LLM access via orchestrator
    };
  }

  /**
   * Generate motif.json from domain description using isv:generate-motif recipe
   *
   * Recipe steps:
   * 1. generateMotif - LLM generates motif with ISVMotifSchema
   * 2. generateSuggestions - LLM suggests capabilities using ISVMotifSuggestionsSchema
   *    (depends on step 1, uses $generateMotif.name, $generateMotif.description)
   */
  async generateMotif(domainDescription, options = {}) {
    if (!this.orchestrator) {
      throw new Error('Orchestrator not available - ISVArtifactGenerator not initialized');
    }

    const recipeId = 'isv:generate-motif';
    const inputs = {
      domainDescription,
      namespace: options.namespace || 'default',
      orgId: options.orgId || 'system'
    };

    try {
      this.logger.info(`Executing recipe: ${recipeId}`);
      const result = await this.recipeExecutor.execute(
        recipeId,
        inputs,
        this.buildContext(options)
      );

      if (!result.success) {
        throw new Error(result.error || 'Recipe execution failed');
      }

      // Ensure version is set
      const motif = result.data?.motif;
      if (motif && !motif.version) {
        motif.version = '1.0.0';
      }

      return {
        success: true,
        motif,
        suggestions: result.data?.suggestions || []
      };
    } catch (error) {
      this.logger.error('Failed to generate motif:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Generate data mapping from data description using isv:generate-data-mapping recipe
   *
   * Recipe steps:
   * 1. generateDataMapping - LLM generates mapping with ISVDataMappingSchema
   * 2. generateDataSuggestions - LLM suggests fields using ISVDataSuggestionsSchema
   *    (depends on step 1, uses $generateDataMapping.entities, $generateDataMapping.primaryEntity)
   */
  async generateDataMapping(dataDescription, options = {}) {
    if (!this.orchestrator) {
      throw new Error('Orchestrator not available');
    }

    const recipeId = 'isv:generate-data-mapping';
    const inputs = {
      dataDescription,
      motif: options.motif || null,
      platform: options.platform || 'salesforce',
      orgId: options.orgId || 'system'
    };

    try {
      this.logger.info(`Executing recipe: ${recipeId}`);
      const result = await this.recipeExecutor.execute(
        recipeId,
        inputs,
        this.buildContext(options)
      );

      if (!result.success) {
        throw new Error(result.error || 'Recipe execution failed');
      }

      return {
        success: true,
        dataMapping: result.data?.dataMapping,
        suggestions: result.data?.suggestions || {}
      };
    } catch (error) {
      this.logger.error('Failed to generate data mapping:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Generate intents.json from user questions using isv:generate-intents recipe
   *
   * Recipe steps:
   * 1. generateIntents - LLM generates intents with ISVIntentsSchema
   * 2. generateIntentSuggestions - LLM suggests questions using ISVIntentSuggestionsSchema
   *    (depends on step 1, uses $generateIntents.intents)
   */
  async generateIntents(questionsDescription, options = {}) {
    if (!this.orchestrator) {
      throw new Error('Orchestrator not available');
    }

    const recipeId = 'isv:generate-intents';
    const inputs = {
      userQuestions: questionsDescription,
      motif: options.motif || { appId: 'app', name: 'Unknown app', capabilities: [] },
      dataMapping: options.dataMapping || null,
      orgId: options.orgId || 'system'
    };

    try {
      this.logger.info(`Executing recipe: ${recipeId}`);
      const result = await this.recipeExecutor.execute(
        recipeId,
        inputs,
        this.buildContext(options)
      );

      if (!result.success) {
        throw new Error(result.error || 'Recipe execution failed');
      }

      // Normalize intents structure
      let intents = result.data?.intents;
      intents = this.normalizeIntentsResponse(intents, options.motif?.appId);

      // Generate recipes for each intent (still uses direct LLM for now)
      const recipesResult = await this.generateRecipes(intents, options);

      return {
        success: true,
        intents,
        recipes: recipesResult.recipes || [],
        suggestions: result.data?.suggestions || {}
      };
    } catch (error) {
      this.logger.error('Failed to generate intents:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Normalize intents response - handle various wrapped structures
   */
  normalizeIntentsResponse(rawIntents, appId = 'app') {
    if (!rawIntents) return { appId, intents: [] };

    // Already properly structured
    if (Array.isArray(rawIntents.intents)) {
      return rawIntents;
    }

    // Check for wrapped structure (e.g., { $PARAMETER_NAME: { intents: [...] } })
    const keys = Object.keys(rawIntents);
    for (const key of keys) {
      const value = rawIntents[key];
      if (value && Array.isArray(value.intents)) {
        this.logger.info(`Unwrapping intents from key: ${key}`);
        return value;
      }
    }

    // If rawIntents itself is an array, wrap it
    if (Array.isArray(rawIntents)) {
      return { appId, intents: rawIntents };
    }

    this.logger.warn('Could not normalize intents structure, returning as-is');
    return rawIntents;
  }

  /**
   * Generate recipes for each intent
   * Note: This still uses direct LLM calls as each recipe is unique
   */
  async generateRecipes(intents, options = {}) {
    if (!this.orchestrator) {
      throw new Error('Orchestrator not available');
    }

    const recipes = [];

    for (const intent of intents?.intents || []) {
      try {
        const recipe = await this.generateRecipeForIntent(intent, options);
        if (recipe.success) {
          recipes.push(recipe.recipe);
        }
      } catch (error) {
        this.logger.warn(`Failed to generate recipe for ${intent.id}:`, error.message);
      }
    }

    return {
      success: true,
      recipes
    };
  }

  /**
   * Generate a single recipe for an intent using ISVRecipeSchema
   */
  async generateRecipeForIntent(intent, options = {}) {
    // Import schema for structured output
    const { ISVRecipeSchema } = await import('../../schemas/ISVSchemas.js');

    const systemPrompt = `You are an expert at designing recipe workflows for the Servient platform.

Available step types:
- haven/query: Execute AQL query against graph database
- haven/traverse: Graph traversal from a node
- compute/aggregate: Aggregate data with grouping
- compute/filter: Filter array by conditions
- compute/sort: Sort array
- compute/top: Get top N items
- format/table: Format as table
- format/cards: Format as cards
- format/graph: Format as graph visualization
- llm/analyze: AI analysis of data

Recipe structure:
{
  "id": "recipe-id",
  "name": "Human Name",
  "description": "What it does",
  "version": "1.0.0",
  "input": { "required": [], "optional": [], "defaults": {} },
  "steps": [
    { "id": "stepId", "step": "haven/query", "params": { "aql": "...", "bindVars": {} } }
  ],
  "output": {
    "data": { "results": "$stepId" },
    "uiConfig": { "primaryView": "table", "title": "..." }
  }
}

Use $variableName to reference previous step results.
Return ONLY valid JSON.`;

    const userPrompt = `Intent: ${intent.description}
Intent ID: ${intent.id}
Recipe ID: ${intent.recipe || intent.id.replace(':', '-')}
Data entities: ${options.dataMapping?.entities?.map(e => `${e.name} (${e.platformObject})`).join(', ') || 'Unknown'}

Generate a recipe that fulfills this intent.`;

    try {
      const recipe = await cachedLLMCall(
        this.orchestrator,
        null,
        options.orgId || 'system',
        systemPrompt,
        userPrompt,
        { temperature: 0.3, maxTokens: 2000, outputSchema: ISVRecipeSchema, skipCache: true }
      );

      return {
        success: true,
        recipe
      };
    } catch (error) {
      this.logger.error('Failed to generate recipe:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Generate output/uiConfig from outputs description using isv:generate-outputs recipe
   *
   * Recipe steps:
   * 1. generateRecipes - LLM generates recipe with ISVRecipeSchema
   * 2. generateUIConfigs - LLM generates UI configs using ISVUIConfigsSchema
   *    (depends on step 1, uses $generateRecipes)
   */
  async generateOutputs(outputsDescription, options = {}) {
    if (!this.orchestrator) {
      throw new Error('Orchestrator not available');
    }

    const recipeId = 'isv:generate-outputs';
    const inputs = {
      outputDescription: outputsDescription,
      motif: options.motif || { name: 'Unknown app', theme: {} },
      intents: options.intents || { intents: [] },
      dataMapping: options.dataMapping || null,
      orgId: options.orgId || 'system'
    };

    try {
      this.logger.info(`Executing recipe: ${recipeId}`);
      const result = await this.recipeExecutor.execute(
        recipeId,
        inputs,
        this.buildContext(options)
      );

      if (!result.success) {
        throw new Error(result.error || 'Recipe execution failed');
      }

      // Extract uiConfigs from response
      const uiConfigs = result.data?.uiConfigs?.uiConfigs || result.data?.uiConfigs || [];

      return {
        success: true,
        uiConfigs,
        recipes: result.data?.recipes ? [result.data.recipes] : [],
        suggestions: []
      };
    } catch (error) {
      this.logger.error('Failed to generate outputs:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

export function getISVArtifactGenerator() {
  if (!instance) {
    instance = new ISVArtifactGenerator();
  }
  return instance;
}
