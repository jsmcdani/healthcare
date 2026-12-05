/**
 * RecipeExecutor - Orchestrates recipe execution
 *
 * Handles step dependency resolution, parallel execution,
 * conditional execution, early return, and caching.
 *
 * Contract Enforcement:
 * - Validates step input envelopes before execution
 * - Validates step output envelopes after execution
 * - Fails fast on schema mismatch (in strict mode)
 */

import { getConfigLoader } from './ConfigLoader.js';
import { getStepRunner } from './StepRunner.js';
import { Logger } from '../../../utils/logger.js';

// Contract enforcement imports
let ContractEnforcer = null;
try {
  const contractModule = await import('../../../core/contracts/ContractEnforcer.js');
  ContractEnforcer = contractModule.getContractEnforcer;
} catch (e) {
  // Contract module not available - continue without enforcement
}

export class RecipeExecutor {
  constructor(options = {}) {
    this.logger = new Logger('RecipeExecutor');
    this.configLoader = getConfigLoader();
    this.stepRunner = getStepRunner();

    // Contract enforcement
    this.contractEnforcer = ContractEnforcer ? ContractEnforcer() : null;
    this.enforcementEnabled = options.enforcementEnabled !== false && this.contractEnforcer !== null;
  }

  /**
   * Enable/disable contract enforcement
   */
  setEnforcementEnabled(enabled) {
    this.enforcementEnabled = enabled && this.contractEnforcer !== null;
  }

  /**
   * Get contract enforcement status
   */
  isEnforcementEnabled() {
    return this.enforcementEnabled;
  }

  /**
   * Execute a recipe by ID
   */
  async execute(recipeId, inputs, context) {
    const recipe = this.configLoader.getRecipe(recipeId);
    if (!recipe) throw new Error(`Unknown recipe: ${recipeId}`);
    return this.executeRecipe(recipe, inputs, context);
  }

  /**
   * Execute a recipe object
   */
  async executeRecipe(recipe, inputs, context) {
    const startTime = Date.now();
    this.logger.info(`Starting recipe: ${recipe.id}`);

    // Validate required inputs
    for (const required of recipe.input?.required || ['orgId']) {
      if (inputs[required] === undefined && recipe.input?.defaults?.[required] === undefined) {
        throw new Error(`Missing required input: ${required}`);
      }
    }

    // Apply defaults
    const resolvedInputs = { ...recipe.input?.defaults, ...inputs };
    console.log('[DEBUG RecipeExecutor] resolvedInputs:', JSON.stringify(resolvedInputs));
    console.log('[DEBUG RecipeExecutor] hoursAgo value:', resolvedInputs.hoursAgo, 'type:', typeof resolvedInputs.hoursAgo);
    console.log('[DEBUG RecipeExecutor] maxDepth value:', resolvedInputs.maxDepth);

    // Add recipeId to context for recipe-scoped caching
    const enrichedContext = {
      ...context,
      recipeId: recipe.id
    };

    // Initialize execution state
    const state = {
      results: new Map(Object.entries(resolvedInputs)),
      timings: [],
      cacheHits: 0
    };

    // Build execution plan
    const { parallelGroups } = this.buildExecutionPlan(recipe.steps || []);

    try {
      for (const group of parallelGroups) {
        if (group.length === 1) {
          const step = recipe.steps.find(s => s.id === group[0]);
          const earlyReturn = await this.executeStep(step, state, enrichedContext);
          if (earlyReturn !== undefined) {
            return this.buildResult(recipe, state, startTime, earlyReturn);
          }
        } else {
          const results = await Promise.all(
            group.map(async stepId => {
              const step = recipe.steps.find(s => s.id === stepId);
              return this.executeStep(step, state, enrichedContext);
            })
          );
          const earlyReturn = results.find(r => r !== undefined);
          if (earlyReturn !== undefined) {
            return this.buildResult(recipe, state, startTime, earlyReturn);
          }
        }
      }

      return this.buildResult(recipe, state, startTime);
    } catch (error) {
      this.logger.error(`Recipe ${recipe.id} failed:`, error);
      throw error;
    }
  }

  /**
   * Execute a single step
   */
  async executeStep(step, state, context) {
    const stepStart = Date.now();

    // Check condition
    if (step.condition && !this.evaluateCondition(step.condition, state.results, context)) {
      state.timings.push({ stepId: step.id, duration: 0, skipped: true });
      return undefined;
    }

    // Check cache
    if (step.cache) {
      const cacheKey = this.resolveString(step.cache.key, state.results, context);
      const cached = await this.checkCache(cacheKey, context);
      if (cached !== null) {
        state.results.set(step.id, cached);
        state.cacheHits++;
        state.timings.push({ stepId: step.id, duration: Date.now() - stepStart, source: 'cache' });
        return undefined;
      }
    }

    try {
      let result;

      // Resolve parameters
      const resolvedParams = this.resolveParams(step.params || {}, state.results, context);

      // Contract enforcement: validate step input
      if (this.enforcementEnabled && this.contractEnforcer && step.step) {
        const inputValidation = this.contractEnforcer.validateStepInput(
          step.step,
          resolvedParams,
          context,
          state.results
        );
        if (!inputValidation.valid && this.contractEnforcer.isStrict()) {
          throw new Error(`Step input validation failed for ${step.step}: ${inputValidation.errors?.map(e => e.message).join('; ')}`);
        }
      }

      if (step.forEach) {
        result = await this.executeForEach(step, state, context);
      } else if (step.recipe) {
        const subInputs = this.resolveParams(step.params || {}, state.results, context);
        const subResult = await this.execute(step.recipe, subInputs, context);
        result = subResult.data;
      } else if (step.step) {
        result = await this.stepRunner.run(step.step, resolvedParams, context, state.results);
      } else {
        result = resolvedParams;
      }

      // Contract enforcement: validate step output
      if (this.enforcementEnabled && this.contractEnforcer && step.step) {
        const outputValidation = this.contractEnforcer.validateStepOutput(
          step.id,
          step.step,
          'success',
          result,
          { durationMs: Date.now() - stepStart }
        );
        if (!outputValidation.valid && this.contractEnforcer.isStrict()) {
          throw new Error(`Step output validation failed for ${step.step}: ${outputValidation.errors?.map(e => e.message).join('; ')}`);
        }
      }

      state.results.set(step.id, result);

      // Cache result
      if (step.cache) {
        const cacheKey = this.resolveString(step.cache.key, state.results, context);
        await this.setCache(cacheKey, result, step.cache.ttl, context);
      }

      state.timings.push({ stepId: step.id, duration: Date.now() - stepStart, source: 'live' });

      // Check early return
      if (step.returnIf && this.evaluateCondition(step.returnIf, state.results, context)) {
        return result;
      }

      return undefined;
    } catch (error) {
      // Wrap error in error envelope if enforcement enabled
      if (this.enforcementEnabled && this.contractEnforcer) {
        this.contractEnforcer.wrapError(step.id, context.recipeId, error, step.onError === 'skip');
      }

      switch (step.onError) {
        case 'skip':
          this.logger.warn(`Step ${step.id} failed, skipping:`, error.message);
          state.timings.push({ stepId: step.id, duration: Date.now() - stepStart, skipped: true });
          return undefined;
        case 'default':
          state.results.set(step.id, step.defaultValue);
          state.timings.push({ stepId: step.id, duration: Date.now() - stepStart, source: 'default' });
          return undefined;
        default:
          throw error;
      }
    }
  }

  async executeForEach(step, state, context) {
    const items = this.resolveReference(step.forEach, state.results, context);
    if (!Array.isArray(items)) throw new Error(`forEach target is not an array: ${step.forEach}`);

    const iteratorName = step.as || 'item';
    const maxParallel = step.maxParallel || items.length;
    const results = [];

    for (let i = 0; i < items.length; i += maxParallel) {
      const batch = items.slice(i, i + maxParallel);
      const batchResults = await Promise.all(
        batch.map(async (item, index) => {
          const iterState = { results: new Map(state.results), timings: [], cacheHits: 0 };
          iterState.results.set(iteratorName, item);
          iterState.results.set(`${iteratorName}Index`, i + index);

          if (step.step) {
            const params = this.resolveParams(step.params || {}, iterState.results, context);
            return this.stepRunner.run(step.step, params, context, iterState.results);
          } else if (step.recipe) {
            const inputs = this.resolveParams(step.params || {}, iterState.results, context);
            const result = await this.execute(step.recipe, inputs, context);
            return result.data;
          }
          return item;
        })
      );
      results.push(...batchResults);
    }

    return results;
  }

  buildExecutionPlan(steps) {
    const executionOrder = [];
    const parallelGroups = [];
    const completed = new Set();
    const dependencies = new Map();

    for (const step of steps) {
      dependencies.set(step.id, new Set(step.dependsOn || []));
    }

    while (completed.size < steps.length) {
      const ready = steps.filter(s => !completed.has(s.id))
        .filter(s => [...(dependencies.get(s.id) || [])].every(d => completed.has(d)));

      if (ready.length === 0 && completed.size < steps.length) {
        throw new Error('Circular dependency detected');
      }

      const parallel = ready.filter(s => s.parallel);
      const sequential = ready.filter(s => !s.parallel);

      if (parallel.length > 0) {
        const group = parallel.map(s => s.id);
        parallelGroups.push(group);
        executionOrder.push(...group);
        group.forEach(id => completed.add(id));
      }

      for (const step of sequential) {
        parallelGroups.push([step.id]);
        executionOrder.push(step.id);
        completed.add(step.id);
      }
    }

    return { executionOrder, parallelGroups };
  }

  evaluateCondition(condition, results, context) {
    const nullCheck = condition.match(/^\$(\w+(?:\.\w+)*)\s*(==|!=)\s*null$/);
    if (nullCheck) {
      const value = this.resolveReference(`$${nullCheck[1]}`, results, context);
      const isNull = value === null || value === undefined;
      return nullCheck[2] === '==' ? isNull : !isNull;
    }

    if (condition.startsWith('$')) {
      return Boolean(this.resolveReference(condition, results, context));
    }

    const comparison = condition.match(/^\$(\w+(?:\.\w+)*)\s*(==|!=|>|<|>=|<=)\s*(.+)$/);
    if (comparison) {
      const left = this.resolveReference(`$${comparison[1]}`, results, context);
      const op = comparison[2];
      let right = comparison[3].trim();

      if (right === 'true') right = true;
      else if (right === 'false') right = false;
      else if (!isNaN(Number(right))) right = Number(right);
      else if (right.startsWith("'") && right.endsWith("'")) right = right.slice(1, -1);
      else if (right.startsWith('$')) right = this.resolveReference(right, results, context);

      switch (op) {
        case '==': return left === right;
        case '!=': return left !== right;
        case '>': return left > right;
        case '<': return left < right;
        case '>=': return left >= right;
        case '<=': return left <= right;
      }
    }

    return true;
  }

  resolveReference(ref, results, context) {
    if (!ref.startsWith('$')) return ref;
    const path = ref.slice(1);

    // Handle array index notation like $targetNode[0]._id
    // Split on . but preserve array indices
    const tokens = [];
    let buffer = '';
    for (let i = 0; i < path.length; i++) {
      const char = path[i];
      if (char === '.') {
        if (buffer) tokens.push(buffer);
        buffer = '';
      } else if (char === '[') {
        if (buffer) tokens.push(buffer);
        buffer = '';
        // Find closing bracket
        const endBracket = path.indexOf(']', i);
        if (endBracket > i) {
          const index = path.slice(i + 1, endBracket);
          tokens.push({ arrayIndex: parseInt(index, 10) });
          i = endBracket;
        }
      } else {
        buffer += char;
      }
    }
    if (buffer) tokens.push(buffer);

    if (tokens.length === 0) return undefined;

    // Check for context variables
    const firstToken = typeof tokens[0] === 'string' ? tokens[0] : null;
    if (firstToken === 'orgId') return context.orgId;
    if (firstToken === 'userId') return context.userId;

    // Start with the base variable
    let current = firstToken ? results.get(firstToken) : undefined;

    // Traverse the path
    for (let i = 1; i < tokens.length && current !== undefined; i++) {
      const token = tokens[i];
      if (typeof token === 'object' && 'arrayIndex' in token) {
        // Array index access
        current = Array.isArray(current) ? current[token.arrayIndex] : undefined;
      } else {
        // Property access
        current = current?.[token];
      }
    }
    return current;
  }

  resolveString(str, results, context) {
    // Updated regex to handle array indices like $targetNode[0]._id
    // First handle {{$var}} template syntax
    let resolved = str.replace(/\{\{\$(\w+(?:(?:\[\d+\])|(?:\.\w+))*)\}\}/g, (match, path) => {
      const value = this.resolveReference(`$${path}`, results, context);
      return String(value ?? '');
    });
    // Then handle bare $var syntax
    resolved = resolved.replace(/\$(\w+(?:(?:\[\d+\])|(?:\.\w+))*)/g, (match, path) => {
      const value = this.resolveReference(`$${path}`, results, context);
      return String(value ?? '');
    });
    return resolved;
  }

  resolveParams(params, results, context) {
    const resolved = {};
    for (const [key, value] of Object.entries(params)) {
      resolved[key] = this.resolveValue(value, results, context);
    }
    // Debug: log if bindVars contains maxDepth
    if (resolved.bindVars?.maxDepth !== undefined) {
      console.log('[DEBUG RecipeExecutor.resolveParams] bindVars.maxDepth resolved to:', resolved.bindVars.maxDepth);
    }
    return resolved;
  }

  resolveValue(value, results, context) {
    if (typeof value === 'string') {
      // Direct $var reference
      if (value.startsWith('$') && !value.includes(' ') && !value.includes('{')) {
        return this.resolveReference(value, results, context);
      }
      // Template string with {{$var}} or bare $var
      if (value.includes('$')) {
        return this.resolveString(value, results, context);
      }
    }
    if (Array.isArray(value)) {
      return value.map(v => this.resolveValue(v, results, context));
    }
    if (value && typeof value === 'object') {
      const resolved = {};
      for (const [k, v] of Object.entries(value)) {
        resolved[k] = this.resolveValue(v, results, context);
      }
      return resolved;
    }
    return value;
  }

  async checkCache(key, context) {
    const cache = context.cache;
    if (!cache) {
      this.logger.warn(`Cache MISS (no cache instance): ${key}`);
      return null;
    }

    try {
      // Use getJSON if available (CacheManager), otherwise fall back to get with JSON parsing
      if (cache.getJSON) {
        const result = await cache.getJSON(key);
        if (result !== null) {
          this.logger.info(`Cache HIT: ${key}`);
        } else {
          this.logger.info(`Cache MISS: ${key}`);
        }
        return result;
      } else if (cache.get) {
        // Use type='json' if CacheManager supports it
        const result = await cache.get(key, 'json');
        if (result !== null) {
          this.logger.info(`Cache HIT: ${key}`);
        } else {
          this.logger.info(`Cache MISS: ${key}`);
        }
        return result;
      } else {
        this.logger.warn(`Cache MISS (no get method): ${key}`);
      }
    } catch (error) {
      this.logger.warn(`Cache get error for ${key}:`, error.message);
    }
    return null;
  }

  async setCache(key, value, ttl, context) {
    const cache = context.cache;
    if (!cache) {
      this.logger.warn(`Cache SET skipped (no cache instance): ${key}`);
      return;
    }

    try {
      const valueSize = JSON.stringify(value).length;
      // Use setJSON if available (CacheManager), otherwise fall back to set with JSON type
      if (cache.setJSON) {
        await cache.setJSON(key, value, ttl);
        this.logger.info(`Cache SET: ${key} (TTL: ${ttl}s, size: ${valueSize} bytes)`);
      } else if (cache.set) {
        // Use type='json' if CacheManager supports it
        await cache.set(key, value, ttl, 'json');
        this.logger.info(`Cache SET: ${key} (TTL: ${ttl}s, size: ${valueSize} bytes)`);
      } else {
        this.logger.warn(`Cache SET skipped (no set method): ${key}`);
      }
    } catch (error) {
      this.logger.warn(`Cache set error for ${key}:`, error.message);
    }
  }

  buildResult(recipe, state, startTime, earlyReturnData) {
    const totalDuration = Date.now() - startTime;

    let data;
    if (earlyReturnData !== undefined) {
      data = earlyReturnData;
    } else {
      data = this.resolveValue(
        recipe.output?.data || '$formatSummary',
        state.results,
        { orgId: '', orchestrator: null, cache: null, llm: null }
      );
    }

    this.logger.info(`Recipe ${recipe.id} completed in ${totalDuration}ms (${state.cacheHits} cache hits)`);

    // Debug: include step results info in response
    const debugInfo = {
      stepResultKeys: [...state.results.keys()],
      analyzeStored: !!state.results.get('analyzeExecutionModel'),
      analyzeType: typeof state.results.get('analyzeExecutionModel'),
      analyzeKeys: state.results.get('analyzeExecutionModel') && typeof state.results.get('analyzeExecutionModel') === 'object'
        ? Object.keys(state.results.get('analyzeExecutionModel'))
        : null
    };

    // Also resolve uiConfig and suggestions (they may have $var and {{$var}} references)
    const resolvedUiConfig = recipe.output?.uiConfig
      ? this.resolveDeep(recipe.output.uiConfig, state.results, { orgId: '', orchestrator: null, cache: null, llm: null })
      : undefined;
    const resolvedSuggestions = recipe.output?.suggestions
      ? this.resolveDeep(recipe.output.suggestions, state.results, { orgId: '', orchestrator: null, cache: null, llm: null })
      : undefined;

    return {
      success: true,
      recipe: recipe.id,
      data,
      _debug: debugInfo,
      uiConfig: resolvedUiConfig,
      suggestions: resolvedSuggestions,
      meta: {
        timing: state.timings,
        totalDuration,
        cacheHits: state.cacheHits,
        totalSteps: recipe.steps?.length || 0,
        contractEnforcement: this.enforcementEnabled ? {
          enabled: true,
          mode: this.contractEnforcer?.getMode() || 'unknown'
        } : { enabled: false }
      }
    };
  }

  /**
   * Deep resolve all $var and {{$var}} references in an object/array/string
   */
  resolveDeep(value, results, context) {
    if (typeof value === 'string') {
      // Check if it's a direct $var reference
      if (value.startsWith('$') && !value.includes(' ')) {
        return this.resolveReference(value, results, context);
      }
      // Otherwise resolve as template string
      return this.resolveString(value, results, context);
    }
    if (Array.isArray(value)) {
      return value.map(v => this.resolveDeep(v, results, context));
    }
    if (value && typeof value === 'object') {
      const resolved = {};
      for (const [k, v] of Object.entries(value)) {
        resolved[k] = this.resolveDeep(v, results, context);
      }
      return resolved;
    }
    return value;
  }
}

let instance = null;
export function getRecipeExecutor() {
  if (!instance) instance = new RecipeExecutor();
  return instance;
}
