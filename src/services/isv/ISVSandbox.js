/**
 * ISVSandbox - Sandboxed execution environment for testing ISV apps
 *
 * Provides:
 * - Isolated execution of recipes before deployment
 * - Mock data injection for testing
 * - Intent matching validation
 * - Recipe execution tracing
 */

import { Logger } from '../../utils/logger.js';
import { getRecipeExecutor } from '../metadata-analytics/runtime/RecipeExecutor.js';

export class ISVSandbox {
  constructor(options = {}) {
    this.logger = new Logger('ISVSandbox');
    this.recipeExecutor = options.recipeExecutor;
    this.orchestrator = options.orchestrator;
    this.cache = options.cache;
  }

  /**
   * Initialize the sandbox with dependencies
   */
  async initialize(context) {
    if (context.recipeExecutor) {
      this.recipeExecutor = context.recipeExecutor;
    } else {
      this.recipeExecutor = getRecipeExecutor();
    }

    if (context.orchestrator) {
      this.orchestrator = context.orchestrator;
    }

    if (context.cache) {
      this.cache = context.cache;
    }

    this.logger.info('ISVSandbox initialized');
  }

  /**
   * Execute a query against ISV app in sandbox mode
   *
   * @param {string} query - The natural language query
   * @param {object} appContext - The ISV app artifacts (motif, intents, recipes)
   * @param {object} options - Execution options
   */
  async executeQuery(query, appContext, options = {}) {
    const { motif, intents, recipes, dataMapping } = appContext;
    const startTime = Date.now();

    this.logger.info(`Sandbox executing: "${query}" for app ${motif?.appId}`);

    // Step 1: Match intent
    const matchedIntent = this.matchIntent(query, intents);

    if (!matchedIntent) {
      return {
        success: false,
        error: 'No matching intent found',
        query,
        suggestions: intents?.intents?.slice(0, 3).map(i => ({
          command: i.triggers?.[0] || `/${i.id}`,
          description: i.description
        })) || [],
        timing: { total: Date.now() - startTime }
      };
    }

    this.logger.info(`Matched intent: ${matchedIntent.intent.id} (confidence: ${matchedIntent.confidence})`);

    // Step 2: Find recipe
    const recipe = recipes?.find(r => r.id === matchedIntent.intent.recipe);

    if (!recipe) {
      return {
        success: false,
        error: `Recipe not found: ${matchedIntent.intent.recipe}`,
        matchedIntent: matchedIntent.intent.id,
        query,
        timing: { total: Date.now() - startTime }
      };
    }

    // Step 3: Execute recipe in sandbox mode
    try {
      const result = await this.executeRecipeInSandbox(recipe, {
        query,
        entities: matchedIntent.entities,
        dataMapping,
        userId: options.userId,
        sessionId: options.sessionId,
        useMockData: options.useMockData !== false
      });

      return {
        success: true,
        query,
        matchedIntent: {
          id: matchedIntent.intent.id,
          confidence: matchedIntent.confidence,
          entities: matchedIntent.entities
        },
        recipe: recipe.id,
        result: result.data,
        uiConfig: result.uiConfig,
        timing: {
          intentMatch: matchedIntent.matchTime || 0,
          recipeExecution: result.meta?.totalDuration || 0,
          total: Date.now() - startTime
        },
        trace: result.trace
      };

    } catch (error) {
      this.logger.error(`Sandbox execution error:`, error);

      return {
        success: false,
        error: error.message,
        query,
        matchedIntent: matchedIntent.intent.id,
        recipe: recipe.id,
        timing: { total: Date.now() - startTime }
      };
    }
  }

  /**
   * Match a query to an intent
   */
  matchIntent(query, intentsConfig) {
    const startTime = Date.now();
    const intents = intentsConfig?.intents || [];

    if (!intents.length) {
      return null;
    }

    // Normalize query
    const normalizedQuery = query.toLowerCase().trim();

    // Check for trigger matches first (highest priority)
    for (const intent of intents) {
      for (const trigger of intent.triggers || []) {
        if (normalizedQuery === trigger.toLowerCase() ||
            normalizedQuery.startsWith(trigger.toLowerCase() + ' ')) {
          return {
            intent,
            confidence: 1.0,
            matchType: 'trigger',
            matchedTrigger: trigger,
            entities: this.extractEntities(query, trigger, intent),
            matchTime: Date.now() - startTime
          };
        }
      }
    }

    // Check pattern matches
    let bestMatch = null;
    let bestScore = 0;

    for (const intent of intents) {
      for (const pattern of intent.patterns || []) {
        try {
          const regex = new RegExp(pattern.regex, 'i');
          const match = normalizedQuery.match(regex);

          if (match) {
            const score = pattern.weight || 0.8;

            if (score > bestScore) {
              bestScore = score;
              bestMatch = {
                intent,
                confidence: score,
                matchType: 'pattern',
                matchedPattern: pattern.regex,
                patternMatch: match,
                entities: this.extractEntitiesFromPattern(match, pattern, intent),
                matchTime: Date.now() - startTime
              };
            }
          }
        } catch (e) {
          this.logger.warn(`Invalid regex pattern: ${pattern.regex}`);
        }
      }
    }

    // Apply confidence threshold
    if (bestMatch && bestMatch.confidence >= (bestMatch.intent.confidenceThreshold || 0.7)) {
      return bestMatch;
    }

    return null;
  }

  /**
   * Extract entities from trigger-based match
   */
  extractEntities(query, trigger, intent) {
    const entities = {};
    const afterTrigger = query.substring(trigger.length).trim();

    // Simple entity extraction - get remaining text as primary entity
    if (afterTrigger && intent.entities) {
      const primaryEntity = Object.keys(intent.entities)[0];
      if (primaryEntity) {
        entities[primaryEntity] = afterTrigger;
      }
    }

    return entities;
  }

  /**
   * Extract entities from pattern match groups
   */
  extractEntitiesFromPattern(match, pattern, intent) {
    const entities = {};

    // Use named groups if pattern defines them
    if (pattern.groups && match.groups) {
      for (const [name, value] of Object.entries(match.groups)) {
        if (value) {
          entities[name] = value;
        }
      }
    }

    // Use capture groups by index
    if (pattern.groups) {
      for (const [name, index] of Object.entries(pattern.groups)) {
        if (typeof index === 'number' && match[index]) {
          entities[name] = match[index];
        }
      }
    }

    return entities;
  }

  /**
   * Execute a recipe in sandbox mode with tracing
   */
  async executeRecipeInSandbox(recipe, options = {}) {
    const trace = [];
    const { entities = {}, dataMapping, userId, sessionId, useMockData } = options;

    // Build execution context
    const context = {
      orgId: 'sandbox_org',
      userId: userId || 'sandbox_user',
      sessionId: sessionId || 'sandbox_session',
      orchestrator: this.orchestrator,
      cache: this.cache,
      sandbox: true
    };

    // Build inputs
    const inputs = {
      orgId: context.orgId,
      ...entities
    };

    // If using mock data, inject mock handlers
    if (useMockData) {
      trace.push({ step: 'setup', message: 'Using mock data mode' });
    }

    try {
      // Log recipe start
      trace.push({
        step: 'start',
        recipe: recipe.id,
        inputs: Object.keys(inputs),
        timestamp: new Date().toISOString()
      });

      // Execute through real RecipeExecutor if available
      if (this.recipeExecutor) {
        // Create a modified recipe for sandbox execution
        const sandboxRecipe = this.wrapRecipeForSandbox(recipe, dataMapping, useMockData);

        const result = await this.recipeExecutor.executeRecipe(sandboxRecipe, inputs, context);

        trace.push({
          step: 'complete',
          success: true,
          stepCount: result.meta?.totalSteps,
          duration: result.meta?.totalDuration
        });

        return {
          ...result,
          trace
        };
      }

      // Fallback: simulate execution
      trace.push({
        step: 'simulate',
        message: 'RecipeExecutor not available, simulating execution'
      });

      const simulatedResult = await this.simulateRecipeExecution(recipe, inputs, dataMapping);

      trace.push({
        step: 'complete',
        success: true,
        simulated: true
      });

      return {
        success: true,
        data: simulatedResult,
        uiConfig: recipe.output?.uiConfig,
        meta: { totalSteps: recipe.steps?.length || 0 },
        trace
      };

    } catch (error) {
      trace.push({
        step: 'error',
        error: error.message,
        timestamp: new Date().toISOString()
      });

      throw error;
    }
  }

  /**
   * Wrap recipe for sandbox execution
   * - Replaces haven queries with mock data
   * - Adds tracing to steps
   */
  wrapRecipeForSandbox(recipe, dataMapping, useMockData) {
    if (!useMockData) {
      return recipe;
    }

    const wrappedSteps = recipe.steps?.map(step => {
      // Replace haven/query steps with mock data
      if (step.step?.startsWith('haven/')) {
        return {
          ...step,
          step: 'sandbox/mockQuery',
          params: {
            ...step.params,
            originalStep: step.step,
            dataMapping
          }
        };
      }

      return step;
    }) || [];

    return {
      ...recipe,
      steps: wrappedSteps
    };
  }

  /**
   * Simulate recipe execution without real data
   */
  async simulateRecipeExecution(recipe, inputs, dataMapping) {
    // Generate sample output based on recipe structure
    const output = recipe.output?.data || {};

    // If output references step results, generate mock data
    const mockData = {};

    for (const step of recipe.steps || []) {
      if (step.step?.startsWith('haven/')) {
        // Generate mock query results
        mockData[step.id] = this.generateMockQueryResults(step, dataMapping);
      } else if (step.step?.startsWith('llm/')) {
        // Generate mock LLM response
        mockData[step.id] = this.generateMockLLMResponse(step);
      } else if (step.step?.startsWith('compute/')) {
        // Generate mock computed results
        mockData[step.id] = this.generateMockComputeResults(step);
      }
    }

    // Build output with mock data
    return {
      simulated: true,
      message: 'This is a sandbox simulation. Deploy the app to see real data.',
      sampleData: mockData,
      recipe: recipe.id
    };
  }

  /**
   * Generate mock query results
   */
  generateMockQueryResults(step, dataMapping) {
    const entities = dataMapping?.entities || [];
    const sampleEntity = entities[0] || { name: 'Record' };

    return [
      { _id: 'mock/1', name: `Sample ${sampleEntity.name} 1`, status: 'Active' },
      { _id: 'mock/2', name: `Sample ${sampleEntity.name} 2`, status: 'Pending' },
      { _id: 'mock/3', name: `Sample ${sampleEntity.name} 3`, status: 'Completed' }
    ];
  }

  /**
   * Generate mock LLM response
   */
  generateMockLLMResponse(step) {
    return {
      analysis: 'This is a simulated AI analysis.',
      recommendations: [
        'Sample recommendation 1',
        'Sample recommendation 2'
      ],
      riskLevel: 'Medium',
      summary: 'Sandbox simulation - deploy to see real AI analysis.'
    };
  }

  /**
   * Generate mock compute results
   */
  generateMockComputeResults(step) {
    if (step.step === 'compute/aggregate') {
      return {
        total: 42,
        average: 14,
        groups: [
          { name: 'Group A', count: 15 },
          { name: 'Group B', count: 27 }
        ]
      };
    }

    return { computed: true, result: 'sample' };
  }

  /**
   * Validate app artifacts
   */
  async validateApp(appContext) {
    const errors = [];
    const warnings = [];
    const { motif, intents, recipes, dataMapping } = appContext;

    // Validate motif
    if (!motif?.appId) {
      errors.push({ code: 'MOTIF_001', message: 'Missing appId in motif' });
    }
    if (!motif?.name) {
      errors.push({ code: 'MOTIF_002', message: 'Missing name in motif' });
    }

    // Validate intents
    if (!intents?.intents?.length) {
      errors.push({ code: 'INTENT_001', message: 'No intents defined' });
    } else {
      const intentIds = new Set();
      for (const intent of intents.intents) {
        if (intentIds.has(intent.id)) {
          errors.push({ code: 'INTENT_002', message: `Duplicate intent id: ${intent.id}` });
        }
        intentIds.add(intent.id);

        if (!intent.triggers?.length && !intent.patterns?.length) {
          warnings.push({ code: 'INTENT_003', message: `Intent ${intent.id} has no triggers or patterns` });
        }

        if (!intent.recipe) {
          errors.push({ code: 'INTENT_004', message: `Intent ${intent.id} has no recipe` });
        }
      }
    }

    // Validate recipes
    const recipeIds = new Set(recipes?.map(r => r.id) || []);
    for (const intent of intents?.intents || []) {
      if (intent.recipe && !recipeIds.has(intent.recipe)) {
        errors.push({
          code: 'RECIPE_001',
          message: `Intent ${intent.id} references non-existent recipe: ${intent.recipe}`
        });
      }
    }

    for (const recipe of recipes || []) {
      if (!recipe.steps?.length) {
        warnings.push({ code: 'RECIPE_002', message: `Recipe ${recipe.id} has no steps` });
      }

      // Validate step references
      const stepIds = new Set();
      for (const step of recipe.steps || []) {
        stepIds.add(step.id);

        // Check dependsOn references
        for (const dep of step.dependsOn || []) {
          if (!stepIds.has(dep)) {
            warnings.push({
              code: 'RECIPE_003',
              message: `Recipe ${recipe.id}, step ${step.id} depends on non-existent step: ${dep}`
            });
          }
        }
      }
    }

    // Validate data mapping
    if (dataMapping?.entities?.length) {
      for (const entity of dataMapping.entities) {
        if (!entity.name) {
          warnings.push({ code: 'DATA_001', message: 'Entity missing name' });
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      summary: {
        intentsCount: intents?.intents?.length || 0,
        recipesCount: recipes?.length || 0,
        entitiesCount: dataMapping?.entities?.length || 0
      }
    };
  }

  /**
   * Test multiple queries against app
   */
  async runTestSuite(appContext, testQueries = []) {
    const results = [];

    // If no test queries provided, generate from intents
    const queries = testQueries.length > 0 ? testQueries :
      this.generateTestQueries(appContext.intents);

    for (const query of queries) {
      const result = await this.executeQuery(query, appContext, { useMockData: true });
      results.push({
        query,
        success: result.success,
        matchedIntent: result.matchedIntent?.id,
        confidence: result.matchedIntent?.confidence,
        error: result.error
      });
    }

    // Summary
    const passed = results.filter(r => r.success).length;
    const failed = results.length - passed;

    return {
      total: results.length,
      passed,
      failed,
      passRate: results.length > 0 ? (passed / results.length * 100).toFixed(1) + '%' : '0%',
      results
    };
  }

  /**
   * Generate test queries from intents
   */
  generateTestQueries(intentsConfig) {
    const queries = [];
    const intents = intentsConfig?.intents || [];

    for (const intent of intents) {
      // Add trigger-based queries
      if (intent.triggers?.length) {
        queries.push(intent.triggers[0]);
      }

      // Add example queries if defined
      if (intent.examples?.length) {
        queries.push(intent.examples[0]);
      }
    }

    return queries;
  }
}

// Singleton instance
let instance = null;

export function getISVSandbox() {
  if (!instance) {
    instance = new ISVSandbox();
  }
  return instance;
}

export default ISVSandbox;
