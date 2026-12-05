/**
 * MetadataAnalyticsFacade - Main entry point for the Metadata Analytics system
 *
 * Provides a unified interface for:
 * - Processing natural language queries
 * - Intent detection with 4-tier fallback
 * - Recipe execution with caching
 * - Structured responses for UI rendering
 */

import { getConfigLoader } from './runtime/ConfigLoader.js';
import { getIntentDetector } from './runtime/IntentDetector.js';
import { getRecipeExecutor } from './runtime/RecipeExecutor.js';
import { getReActExecutor } from './runtime/ReActExecutor.js';
import { getStepRunner } from './runtime/StepRunner.js';
import { getIntentModeRouter } from './runtime/IntentModeRouter.js';
import { Logger } from '../../utils/logger.js';

export class MetadataAnalyticsFacade {
  constructor() {
    this.logger = new Logger('MetadataAnalytics');
    this.configLoader = getConfigLoader();
    this.intentDetector = getIntentDetector();
    this.recipeExecutor = getRecipeExecutor();
    this.reActExecutor = getReActExecutor();
    this.stepRunner = getStepRunner();
    this.intentModeRouter = getIntentModeRouter();
    this.initialized = false;
    this.context = null;
  }

  /**
   * Initialize the facade with service context
   * @param {Object} context - { orchestrator, cache, llmService }
   */
  async initialize(context) {
    if (this.initialized) return;

    this.context = context;

    try {
      // Load all configurations
      await this.configLoader.load();

      // Validate configurations
      const recipeValidation = this.configLoader.validateRecipeSteps();
      if (!recipeValidation.valid) {
        this.logger.warn('Recipe validation warnings:', recipeValidation.errors);
      }

      const intentValidation = this.configLoader.validateIntentRecipes();
      if (!intentValidation.valid) {
        this.logger.warn('Intent validation warnings:', intentValidation.errors);
      }

      // Initialize step runner
      const stepContext = this.buildStepContext('system');
      await this.stepRunner.initialize(stepContext);

      this.initialized = true;
      this.logger.info('Initialized successfully');
    } catch (error) {
      this.logger.error('Initialization failed:', error);
      throw error;
    }
  }

  /**
   * Process a natural language query
   * @param {Object} request - { query, orgId, userId?, context? }
   * @returns {Promise<Object>} Response with intent, result, processing time
   */
  async processQuery(request) {
    const startTime = Date.now();

    if (!this.initialized) {
      return {
        success: false,
        intent: { id: 'unknown', confidence: 0, tier: '0' },
        result: null,
        error: 'MetadataAnalyticsFacade not initialized',
        processingTime: Date.now() - startTime
      };
    }

    try {
      // Check if scoped intent was pre-matched by ScopedNLSProcessor
      let intentResult;

      if (request.context?.scopedIntent) {
        // Use the pre-matched scoped intent (from ScopedNLSProcessor)
        const scopedIntent = request.context.scopedIntent;
        intentResult = {
          intent: scopedIntent,
          confidence: scopedIntent.confidence || 1.0,
          tier: scopedIntent.tier || '1',
          entities: scopedIntent.entities || {},
          reasoning: `Scoped intent matched via ${scopedIntent.matchType || 'trigger'}`
        };
        this.logger.info(`Using scoped intent: ${scopedIntent.id} (recipe: ${scopedIntent.recipe})`);
      } else {
        // Step 1: Detect intent (Tier 1-3, or fallback to Tier 4/ReAct)
        intentResult = await this.intentDetector.detect(request.query, {
          orgId: request.orgId,
          userId: request.userId,
          orchestrator: this.context?.orchestrator,  // Needed for Tier 3 semantic classification
          llmService: this.context?.llmService,
          cache: this.context?.cache
        });
      }

      this.logger.info(`Detected intent: ${intentResult.intent.id} (confidence: ${intentResult.confidence}, tier: ${intentResult.tier})`);

      // Step 2: Decide execution mode - Static Recipe vs ReAct AI-Controller
      const useReAct = this.shouldUseReAct(intentResult, request);

      if (useReAct) {
        // AI-as-Controller: Use ReAct for complex/open-ended queries
        this.logger.info('Using ReAct AI-Controller for complex query');

        const reActContext = {
          orgId: request.orgId,
          userId: request.userId,
          llmService: this.context?.llmService,
          orchestrator: this.context?.orchestrator,
          cache: this.context?.cache
        };

        const reActResult = await this.reActExecutor.execute(request.query, reActContext);

        return {
          success: true,
          intent: {
            id: intentResult.intent.id,
            confidence: intentResult.confidence,
            tier: intentResult.tier,
            reasoning: intentResult.reasoning
          },
          result: reActResult,
          executionMode: 'react',
          processingTime: Date.now() - startTime
        };
      }

      // Static Recipe Execution: Use predefined DAG
      this.logger.info('Using static recipe execution');

      // Step 3: Extract additional entities if needed
      const entities = await this.extractEntities(request.query, intentResult, request);

      // Step 4: Route through IntentModeRouter for mode-specific recipe selection
      const routedResult = await this.intentModeRouter.routeIntent(
        intentResult.intent,
        {
          orgId: request.orgId,
          orchestrator: this.context?.orchestrator,
          appId: request.context?.appId
        }
      );

      // Log if intent mode routing occurred
      if (routedResult.overridden) {
        this.logger.info(`Intent mode routing: ${intentResult.intent.id} → ${routedResult.recipeId}`, {
          intentMode: routedResult.intentMode,
          orgId: request.orgId
        });
      }

      // Step 5: Execute recipe (potentially mode-specific)
      const stepContext = this.buildStepContext(request.orgId, request.userId);
      const recipeInputs = {
        orgId: request.orgId,
        userId: request.userId,
        intentMode: routedResult.intentMode,  // Pass intent mode to recipe
        ...entities,
        ...request.context
      };

      // Use routed recipe if available, otherwise fall back to intent's recipe
      const recipeId = routedResult.recipe?.id || intentResult.intent.recipe;

      const recipeResult = await this.recipeExecutor.execute(
        recipeId,
        recipeInputs,
        stepContext
      );

      return {
        success: true,
        intent: {
          id: intentResult.intent.id,
          confidence: intentResult.confidence,
          tier: intentResult.tier,
          reasoning: intentResult.reasoning
        },
        result: recipeResult,
        executionMode: 'static',
        intentMode: routedResult.intentMode,
        recipeOverridden: routedResult.overridden,
        processingTime: Date.now() - startTime
      };
    } catch (error) {
      this.logger.error('Query processing failed:', error);
      return {
        success: false,
        intent: { id: 'unknown', confidence: 0, tier: '0' },
        result: null,
        error: error.message,
        processingTime: Date.now() - startTime
      };
    }
  }

  /**
   * Execute a recipe directly by ID
   */
  async executeRecipe(recipeId, inputs, orgId, userId) {
    if (!this.initialized) {
      throw new Error('MetadataAnalyticsFacade not initialized');
    }

    const stepContext = this.buildStepContext(orgId, userId);
    return this.recipeExecutor.execute(recipeId, { orgId, userId, ...inputs }, stepContext);
  }

  /**
   * Get available intents for documentation/help
   */
  getAvailableIntents() {
    if (!this.initialized) return [];

    return this.configLoader.getIntents().map(intent => ({
      id: intent.id,
      description: intent.description,
      tier: intent.tier,
      triggers: intent.triggers,
      examples: intent.examples
    }));
  }

  /**
   * Get available recipes
   */
  getAvailableRecipes() {
    if (!this.initialized) return [];

    return this.configLoader.getRecipes().map(recipe => ({
      id: recipe.id,
      name: recipe.name,
      description: recipe.description,
      inputs: {
        required: recipe.input?.required || ['orgId'],
        optional: recipe.input?.optional || []
      }
    }));
  }

  /**
   * Get available tools for AI reasoning
   */
  getAvailableTools() {
    if (!this.initialized) return [];

    return this.configLoader.getStepDefinitions()
      .filter(step => step.category !== 'llm') // AI doesn't call itself
      .map(step => ({
        id: step.id,
        description: step.description,
        category: step.category,
        params: step.params
      }));
  }

  /**
   * Conversational chat with history
   * @param {Object} request - { message, orgId, sessionId?, history? }
   */
  async chat(request) {
    const startTime = Date.now();

    if (!this.initialized) {
      return {
        success: false,
        error: 'MetadataAnalyticsFacade not initialized',
        processingTime: Date.now() - startTime
      };
    }

    try {
      // Build conversation context from history
      const conversationContext = this.buildConversationContext(request.history);

      // Create enhanced query with conversation context
      const enhancedQuery = conversationContext
        ? `Previous conversation:\n${conversationContext}\n\nCurrent question: ${request.message}`
        : request.message;

      // Use ReAct for conversational queries
      const reActContext = {
        orgId: request.orgId,
        userId: request.userId,
        llmService: this.context?.llmService,
        orchestrator: this.context?.orchestrator,
        cache: this.context?.cache,
        conversationHistory: request.history
      };

      const result = await this.reActExecutor.execute(enhancedQuery, reActContext);

      return {
        success: true,
        response: result.answer,
        sessionId: request.sessionId || this.generateSessionId(),
        executionMode: 'react',
        trace: result.trace,
        processingTime: Date.now() - startTime
      };

    } catch (error) {
      this.logger.error('Chat failed:', error);
      return {
        success: false,
        error: error.message,
        processingTime: Date.now() - startTime
      };
    }
  }

  /**
   * Build conversation context from history
   */
  buildConversationContext(history) {
    if (!history || !Array.isArray(history) || history.length === 0) {
      return null;
    }

    return history
      .slice(-6) // Last 6 messages for context window
      .map(msg => `${msg.role}: ${msg.content}`)
      .join('\n');
  }

  /**
   * Generate a session ID for conversation continuity
   */
  generateSessionId() {
    return `chat_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  }

  /**
   * Health check
   */
  async healthCheck() {
    return {
      initialized: this.initialized,
      intents: this.initialized ? this.configLoader.getIntents().length : 0,
      recipes: this.initialized ? this.configLoader.getRecipes().length : 0,
      steps: this.initialized ? this.configLoader.getStepDefinitions().length : 0
    };
  }

  /**
   * Reload configurations
   */
  async reload() {
    await this.configLoader.reload();
    this.logger.info('Configurations reloaded');
  }

  // Private helpers

  /**
   * Decide whether to use ReAct AI-Controller vs Static Recipe
   *
   * Use ReAct when:
   * - Intent is Tier 3 or 4 (complex patterns requiring LLM)
   * - Intent recipe is 'llm-reasoning' (explicit AI reasoning)
   * - Confidence is low and query seems complex
   * - Request explicitly requests AI reasoning
   *
   * Use Static Recipe when:
   * - Intent is Tier 1 or 2 with high confidence
   * - Query matches known patterns well
   * - Performance is critical (static is faster)
   */
  shouldUseReAct(intentResult, request) {
    // Explicit request for AI reasoning
    if (request.forceReAct === true) {
      return true;
    }

    // Explicit request for static execution
    if (request.forceStatic === true) {
      return false;
    }

    // Tier 4 (fallback/complex) always uses ReAct
    if (intentResult.tier === '4') {
      return true;
    }

    // Tier 3 with low confidence or no recipe falls back to ReAct
    if (intentResult.tier === '3') {
      // High confidence with valid recipe → use static recipe
      if (intentResult.confidence >= 0.7 && intentResult.intent?.recipe && intentResult.intent.recipe !== 'llm-reasoning') {
        return false;
      }
      // Otherwise use ReAct
      return true;
    }

    // llm-reasoning recipe uses ReAct
    if (intentResult.intent.recipe === 'llm-reasoning') {
      return true;
    }

    // Low confidence on Tier 2 might benefit from ReAct
    if (intentResult.tier === '2' && intentResult.confidence < 0.7) {
      // Only if LLM service is available
      return !!this.context?.llmService;
    }

    // Default: use static recipe
    return false;
  }

  async extractEntities(query, intentResult, request) {
    const entities = { ...intentResult.entities };
    const intent = intentResult.intent;

    if (intent?.entities) {
      const needsLLM = Object.entries(intent.entities)
        .filter(([name, def]) => def?.extractFrom === 'llm' && entities[name] === undefined)
        .map(([name]) => name);

      if (needsLLM.length > 0 && this.context?.llmService) {
        const extracted = await this.intentDetector.extractEntities(query, intent, {
          orgId: request.orgId,
          userId: request.userId,
          llmService: this.context.llmService
        });
        Object.assign(entities, extracted);
      }
    }

    return entities;
  }

  buildStepContext(orgId, userId) {
    return {
      orgId,
      userId,
      orchestrator: this.context?.orchestrator,
      cache: this.context?.cache,
      llm: this.context?.llmService
    };
  }
}

// Singleton
let instance = null;

export function getMetadataAnalytics() {
  if (!instance) {
    instance = new MetadataAnalyticsFacade();
  }
  return instance;
}
