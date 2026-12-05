// src/services/LLMService.js - COMPLETE with Full MCP Pool Integration + Token-Diet Optimization + Platform-wide Prompt Scrubbing
// UPDATED: Uses Anthropic SDK with proper tool_use for structured outputs (not raw axios)
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import PromptOptimizer from '../utils/prompt-optimizer.js';
import { PromptScrubberService } from './PromptScrubberService.js';
import Anthropic from '@anthropic-ai/sdk';
import crypto from 'crypto';

/**
 * LLM Configuration Profiles - AI-recommended templates for different use cases
 * These can be selected by the admin agent based on workload analysis
 */
export const LLM_PROFILES = {
  'code-generation': {
    name: 'Code Generation',
    description: 'Optimized for generating code, Apex classes, triggers, and technical implementations',
    model: 'claude-sonnet-4-5-20250929',
    temperature: 0.1,
    maxTokens: 4000,
    timeout: 90000,
    retryAttempts: 3,
    useCase: ['apex', 'flow-xml', 'triggers', 'classes']
  },
  'workflow-analysis': {
    name: 'Workflow Analysis',
    description: 'Balanced settings for analyzing workflows, business logic, and metadata',
    model: 'claude-sonnet-4-5-20250929',
    temperature: 0.3,
    maxTokens: 8000,
    timeout: 120000,
    retryAttempts: 3,
    useCase: ['workflow-transform', 'metadata-analysis', 'ir-planning']
  },
  'complex-reasoning': {
    name: 'Complex Reasoning',
    description: 'Premium model for complex multi-step reasoning, architecture decisions, and critical analysis',
    model: 'claude-opus-4-1-20250805',
    temperature: 0.2,
    maxTokens: 16000,
    timeout: 180000,
    retryAttempts: 2,
    useCase: ['architecture', 'security-audit', 'complex-debug']
  },
  'quick-tasks': {
    name: 'Quick Tasks',
    description: 'Fast, cost-effective for simple queries, classifications, and short responses',
    model: 'claude-sonnet-4-5-20250929',
    temperature: 0.1,
    maxTokens: 1000,
    timeout: 30000,
    retryAttempts: 3,
    useCase: ['classification', 'simple-query', 'validation']
  },
  'creative-content': {
    name: 'Creative Content',
    description: 'Higher temperature for documentation, explanations, and varied outputs',
    model: 'claude-sonnet-4-5-20250929',
    temperature: 0.7,
    maxTokens: 4000,
    timeout: 60000,
    retryAttempts: 3,
    useCase: ['documentation', 'explanations', 'suggestions']
  },
  'structured-extraction': {
    name: 'Structured Extraction',
    description: 'Precise extraction with structured outputs, JSON generation',
    model: 'claude-sonnet-4-5-20250929',
    temperature: 0.0,
    maxTokens: 8000,
    timeout: 90000,
    retryAttempts: 3,
    useCase: ['json-extraction', 'schema-generation', 'data-transform']
  }
};

/**
 * Available Anthropic models with capabilities
 */
export const ANTHROPIC_MODELS = {
  'claude-opus-4-1-20250805': {
    name: 'Claude Opus 4.1',
    tier: 'premium',
    costMultiplier: 10,
    maxOutputTokens: 32000,
    contextWindow: 200000,
    strengths: ['complex reasoning', 'nuanced analysis', 'creative tasks', 'multi-step planning'],
    bestFor: ['architecture decisions', 'security audits', 'complex debugging', 'critical business logic']
  },
  'claude-sonnet-4-5-20250929': {
    name: 'Claude Sonnet 4.5',
    tier: 'balanced',
    costMultiplier: 1,
    maxOutputTokens: 16000,
    contextWindow: 200000,
    strengths: ['fast responses', 'structured outputs', 'code generation', 'analysis'],
    bestFor: ['code generation', 'workflow transforms', 'metadata analysis', 'general tasks']
  },
  'claude-sonnet-4-20250514': {
    name: 'Claude Sonnet 4',
    tier: 'standard',
    costMultiplier: 0.8,
    maxOutputTokens: 16000,
    contextWindow: 200000,
    strengths: ['reliable', 'consistent', 'good balance'],
    bestFor: ['standard tasks', 'production workloads']
  }
};

export class LLMService {
  constructor(orchestrator, eventSystem, config = {}) {
    this.orchestrator = orchestrator;
    this.eventSystem = eventSystem;
    this.config = config || {};
    this.logger = new Logger('LLMService');
    
    // MCP Pool Integration
    this.mcpPool = null;
    this.usePooling = false; // Temporarily disable pooling to avoid infinite loop
    
    // Active streams tracking
    this.activeStreams = new Map();
    
    // Provider configurations
    this.providers = {
      ANTHROPIC: {
        baseUrl: 'https://api.anthropic.com',
        endpointPath: '/v1/messages',
        defaultModel: process.env.DEFAULT_MODEL_CLAUDE || 'claude-sonnet-4-5-20250929', // Sonnet 4.5 - cost optimized, supports structured outputs
        opusModel: 'claude-opus-4-1-20250805', // Opus 4.1 - premium quality for complex tasks (10x cost)
        requiresSystemPromptSeparate: true,
        versionHeader: 'anthropic-version',
        versionValue: '2023-06-01'
      },
      OPENAI: {
        baseUrl: 'https://api.openai.com',
        endpointPath: '/v1/chat/completions',
        defaultModel: process.env.DEFAULT_MODEL_OPENAI || 'gpt-4',
        requiresSystemPromptSeparate: false
      }
    };
    
    // Performance tracking
    this.stats = {
      totalRequests: 0,
      pooledRequests: 0,
      directRequests: 0,
      avgResponseTime: 0,
      poolHitRate: 0
    };
    
    // MCP handlers will be registered during initialization
    this.mcpHandlersRegistered = false;
    
    // Platform-wide prompt scrubbing
    this.promptScrubber = new PromptScrubberService(config.promptScrubbing || {});

    // Anthropic SDK client for structured outputs (beta API)
    this.anthropicClient = null;

    // Saved configuration from database (loaded at init, can be updated at runtime)
    this.savedConfig = {
      global: null,        // Global config overrides
      orgConfigs: {},      // Per-org config overrides
      activeProfile: null, // Currently active profile name
      taskRouting: {}      // Task type -> profile mapping
    };

    // Usage analytics for AI recommendations
    this.usageAnalytics = {
      requestsByTaskType: {},
      requestsByModel: {},
      avgLatencyByModel: {},
      errorsByModel: {},
      tokenUsageByModel: {},
      lastAnalyzed: null
    };
  }

  /**
   * Load saved LLM configuration from database
   * Called during initialization and can be refreshed at runtime
   */
  async loadSavedConfig() {
    if (!this.orchestrator?.arango?.db) {
      this.logger.warn('Database not available, using default LLM configuration');
      return;
    }

    try {
      const db = this.orchestrator.arango.db;

      // Check if collection exists
      const collections = await db.listCollections();
      const hasConfigCollection = collections.some(c => c.name === 'admin_service_configs');

      if (!hasConfigCollection) {
        this.logger.info('admin_service_configs collection not found, using defaults');
        return;
      }

      // Load global LLM config
      const globalQuery = `
        FOR config IN admin_service_configs
          FILTER config.serviceName == "LLMService"
          FILTER config.orgId == null
          SORT config.version DESC
          LIMIT 1
          RETURN config
      `;

      const globalCursor = await db.query(globalQuery);
      const globalConfigs = await globalCursor.all();

      if (globalConfigs.length > 0) {
        this.savedConfig.global = globalConfigs[0].configuration;
        this.savedConfig.activeProfile = globalConfigs[0].activeProfile || null;
        this.savedConfig.taskRouting = globalConfigs[0].taskRouting || {};

        // Apply global config to providers
        if (this.savedConfig.global) {
          if (this.savedConfig.global.model) {
            this.providers.ANTHROPIC.defaultModel = this.savedConfig.global.model;
          }
          if (this.savedConfig.global.temperature !== undefined) {
            this.config.defaultTemperature = this.savedConfig.global.temperature;
          }
          if (this.savedConfig.global.maxTokens) {
            this.config.defaultMaxTokens = this.savedConfig.global.maxTokens;
          }
        }

        this.logger.info('✅ Loaded global LLM configuration from database', {
          model: this.savedConfig.global?.model,
          activeProfile: this.savedConfig.activeProfile,
          taskRoutingRules: Object.keys(this.savedConfig.taskRouting).length
        });
      }

      // Load org-specific configs
      const orgQuery = `
        FOR config IN admin_service_configs
          FILTER config.serviceName == "LLMService"
          FILTER config.orgId != null
          SORT config.orgId, config.version DESC
          COLLECT orgId = config.orgId INTO configs
          RETURN { orgId, config: FIRST(configs).config }
      `;

      const orgCursor = await db.query(orgQuery);
      const orgConfigs = await orgCursor.all();

      for (const { orgId, config } of orgConfigs) {
        if (orgId && config) {
          this.savedConfig.orgConfigs[orgId] = config.configuration;
        }
      }

      if (Object.keys(this.savedConfig.orgConfigs).length > 0) {
        this.logger.info(`✅ Loaded ${Object.keys(this.savedConfig.orgConfigs).length} org-specific LLM configurations`);
      }

    } catch (error) {
      this.logger.warn('Failed to load saved LLM config, using defaults:', error.message);
    }
  }

  /**
   * Get effective configuration for a specific request
   * Merges: defaults < global saved < org saved < profile < request options
   */
  getEffectiveConfig(orgId, taskType, options = {}) {
    // Start with defaults
    const config = {
      provider: 'ANTHROPIC',
      model: this.providers.ANTHROPIC.defaultModel,
      temperature: this.config.defaultTemperature || 0.7,
      maxTokens: this.config.defaultMaxTokens || 4000,
      timeout: 90000,
      retryAttempts: 3
    };

    // Apply global saved config
    if (this.savedConfig.global) {
      Object.assign(config, this.savedConfig.global);
    }

    // Apply org-specific config
    if (orgId && this.savedConfig.orgConfigs[orgId]) {
      Object.assign(config, this.savedConfig.orgConfigs[orgId]);
    }

    // Apply task routing if configured
    if (taskType && this.savedConfig.taskRouting[taskType]) {
      const profileName = this.savedConfig.taskRouting[taskType];
      if (LLM_PROFILES[profileName]) {
        const profile = LLM_PROFILES[profileName];
        config.model = profile.model;
        config.temperature = profile.temperature;
        config.maxTokens = profile.maxTokens;
        config.timeout = profile.timeout;
        config.retryAttempts = profile.retryAttempts;
      }
    }

    // Apply profile if specified in options
    if (options.profile && LLM_PROFILES[options.profile]) {
      const profile = LLM_PROFILES[options.profile];
      config.model = profile.model;
      config.temperature = profile.temperature;
      config.maxTokens = profile.maxTokens;
      config.timeout = profile.timeout;
      config.retryAttempts = profile.retryAttempts;
    }

    // Apply explicit options (highest priority)
    if (options.model) config.model = options.model;
    if (options.temperature !== undefined) config.temperature = options.temperature;
    if (options.maxTokens) config.maxTokens = options.maxTokens;
    if (options.timeout) config.timeout = options.timeout;

    return config;
  }

  /**
   * Record usage analytics for AI recommendations
   */
  recordUsageAnalytics(taskType, model, latency, tokens, success) {
    // Track by task type (in-memory)
    if (taskType) {
      this.usageAnalytics.requestsByTaskType[taskType] =
        (this.usageAnalytics.requestsByTaskType[taskType] || 0) + 1;
    }

    // Track by model
    this.usageAnalytics.requestsByModel[model] =
      (this.usageAnalytics.requestsByModel[model] || 0) + 1;

    // Track latency
    if (!this.usageAnalytics.avgLatencyByModel[model]) {
      this.usageAnalytics.avgLatencyByModel[model] = { total: 0, count: 0 };
    }
    this.usageAnalytics.avgLatencyByModel[model].total += latency;
    this.usageAnalytics.avgLatencyByModel[model].count += 1;

    // Track errors
    if (!success) {
      this.usageAnalytics.errorsByModel[model] =
        (this.usageAnalytics.errorsByModel[model] || 0) + 1;
    }

    // Track tokens
    if (tokens) {
      if (!this.usageAnalytics.tokenUsageByModel[model]) {
        this.usageAnalytics.tokenUsageByModel[model] = { prompt: 0, response: 0 };
      }
      this.usageAnalytics.tokenUsageByModel[model].prompt += tokens.prompt || 0;
      this.usageAnalytics.tokenUsageByModel[model].response += tokens.response || 0;
    }

    // Also persist to database for cross-session tracking
    this.recordUsageToDatabase(taskType, model, latency, tokens, success);
  }

  /**
   * Record usage to database (admin_llm_usage collection)
   */
  async recordUsageToDatabase(taskType, model, latency, tokens, success) {
    if (!this.orchestrator?.arango?.db) {
      return; // No database available
    }

    try {
      const db = this.orchestrator.arango.db;

      // Ensure collection exists
      const collections = await db.listCollections();
      const hasCollection = collections.some(c => c.name === 'admin_llm_usage');

      if (!hasCollection) {
        await db.createCollection('admin_llm_usage');
        this.logger.info('Created admin_llm_usage collection');
      }

      // Calculate cost based on model
      const modelCosts = {
        'claude-opus-4-1-20250805': { input: 15.0, output: 75.0 },
        'claude-sonnet-4-5-20250929': { input: 3.0, output: 15.0 },
        'claude-sonnet-4-20250514': { input: 3.0, output: 15.0 },
        'claude-3-5-sonnet-20241022': { input: 3.0, output: 15.0 },
        'claude-haiku-3-5-20241022': { input: 0.25, output: 1.25 }
      };

      const inputTokens = tokens?.prompt || 0;
      const outputTokens = tokens?.response || 0;
      const rates = modelCosts[model] || modelCosts['claude-sonnet-4-5-20250929'];
      const inputCost = (inputTokens / 1_000_000) * rates.input;
      const outputCost = (outputTokens / 1_000_000) * rates.output;
      const totalCost = inputCost + outputCost;

      const usageDoc = {
        _key: `usage_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        requestId: `llm_${Date.now()}`,
        taskType: taskType || 'general',
        model,
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        responseTimeMs: latency,
        success,
        source: 'llm_service', // Distinguish from 'admin_agent'
        costUSD: totalCost,
        inputCostUSD: inputCost,
        outputCostUSD: outputCost,
        timestamp: new Date().toISOString(),
        date: new Date().toISOString().split('T')[0]
      };

      const collection = db.collection('admin_llm_usage');
      await collection.save(usageDoc);

    } catch (error) {
      // Don't fail the request if usage recording fails
      this.logger.warn('Failed to record LLM usage to database:', error.message);
    }
  }

  /**
   * Get usage analytics for AI recommendation engine
   */
  getUsageAnalytics() {
    // Calculate averages
    const avgLatencies = {};
    for (const [model, data] of Object.entries(this.usageAnalytics.avgLatencyByModel)) {
      avgLatencies[model] = data.count > 0 ? Math.round(data.total / data.count) : 0;
    }

    // Calculate error rates
    const errorRates = {};
    for (const model of Object.keys(this.usageAnalytics.requestsByModel)) {
      const total = this.usageAnalytics.requestsByModel[model] || 0;
      const errors = this.usageAnalytics.errorsByModel[model] || 0;
      errorRates[model] = total > 0 ? (errors / total * 100).toFixed(2) + '%' : '0%';
    }

    return {
      requestsByTaskType: this.usageAnalytics.requestsByTaskType,
      requestsByModel: this.usageAnalytics.requestsByModel,
      avgLatencyByModel: avgLatencies,
      errorRateByModel: errorRates,
      tokenUsageByModel: this.usageAnalytics.tokenUsageByModel,
      totalRequests: this.stats.totalRequests,
      lastAnalyzed: this.usageAnalytics.lastAnalyzed
    };
  }

  /**
   * Initialize LLMService with MCP pool integration
   */
  async initialize() {
    this.logger.info('Initializing LLMService with MCP pool integration');

    try {
      // Load saved configuration from database first
      await this.loadSavedConfig();

      // Initialize Anthropic SDK client for structured outputs
      const apiKey = process.env.ANTHROPIC_API_KEY;
      if (apiKey) {
        this.anthropicClient = new Anthropic({
          apiKey,
          maxRetries: 0  // We handle retries ourselves
        });
        this.logger.info('✅ Anthropic SDK client initialized for structured outputs');
      } else {
        this.logger.warn('⚠️ ANTHROPIC_API_KEY not set - structured outputs will not work');
      }

      // Get reference to the MCP connection pool from orchestrator
      if (this.orchestrator.mcpConnectionPool) {
        this.mcpPool = this.orchestrator.mcpConnectionPool;
        this.logger.info('LLMService connected to MCP connection pool', {
          poolSize: this.mcpPool.connections?.size || 0,
          usePooling: this.usePooling
        });
      } else {
        this.logger.warn('MCP connection pool not available - falling back to direct API calls');
        this.usePooling = false;
      }

      // Register LLM-specific MCP request handler in the pool
      if (this.mcpPool) {
        this.registerPoolRequestHandler();
      }

      // Register MCP handlers with orchestrator
      if (this.orchestrator && !this.mcpHandlersRegistered) {
        this.registerMCPHandlers();
        this.mcpHandlersRegistered = true;
      }

      // Validate authentication for each provider
      const authStatus = {};
      for (const providerName of Object.keys(this.providers)) {
        const apiKey = this.getApiKey(providerName);
        authStatus[providerName] = {
          configured: !!apiKey,
          keyLength: apiKey ? apiKey.length : 0,
          masked: apiKey ? `${apiKey.substring(0, 8)}...${apiKey.substring(apiKey.length - 4)}` : 'Not configured'
        };
        
        if (apiKey) {
          this.logger.info(`✅ ${providerName} API authentication configured`, {
            keyMasked: authStatus[providerName].masked,
            keyLength: authStatus[providerName].keyLength
          });
        } else {
          this.logger.warn(`⚠️ ${providerName} API key not configured - provider will be unavailable`);
        }
      }

      this.logger.info('LLMService initialized with pooling and authentication', {
        providers: Object.keys(this.providers).length,
        poolingEnabled: this.usePooling,
        mcpHandlers: 8,
        authStatus: Object.keys(authStatus).reduce((acc, provider) => {
          acc[provider] = authStatus[provider].configured ? 'CONFIGURED' : 'MISSING';
          return acc;
        }, {}),
        poolConnections: this.mcpPool?.connections?.size || 0
      });

    } catch (error) {
      this.logger.error('Failed to initialize LLMService:', error);
      throw error;
    }
  }

  /**
   * Register LLM request handler with MCP pool
   */
  registerPoolRequestHandler() {
    // This integrates with your existing MCP pool's request processing
    this.logger.info('Registering LLM handler with MCP connection pool');
    
    // The pool will route llm/* requests to this handler
    this.mcpPool.registerRequestHandler = this.mcpPool.registerRequestHandler || (() => {});
    this.mcpPool.registerRequestHandler('llm/*', this.handlePooledLLMRequest.bind(this));
  }

  /**
   * Handle LLM requests that come through the MCP pool
   */
  async handlePooledLLMRequest(request, context) {
    const { method, params } = request;
    
    switch (method) {
      case 'llm/invoke':
        return await this.processPooledInvoke(params, context);
      case 'llm/stream':
        return await this.processPooledStream(params, context);
      case 'llm/health':
        return await this.processPooledHealth(params, context);
      default:
        throw new AppError(`Unsupported LLM method: ${method}`, 400);
    }
  }

  /**
   * Process LLM invoke request through pool
   */
  async processPooledInvoke(params, context) {
    const {
      provider = 'ANTHROPIC',
      model,
      systemPrompt = '',
      userPrompt,
      temperature = 0.7,
      maxTokens = 4000,
      timeout = 30000
    } = params;

    if (!userPrompt) {
      throw new AppError('userPrompt is required', 400);
    }

    const startTime = Date.now();

    try {
      // Get provider config
      const providerConfig = this.providers[provider.toUpperCase()];
      if (!providerConfig) {
        throw new AppError(`Unsupported provider: ${provider}`, 400);
      }

      // Get API key
      const apiKey = this.getApiKey(provider);
      if (!apiKey) {
        throw new AppError(`API key not configured for ${provider}`, 500);
      }

      // Format request for the LLM API
      const requestBody = this.formatRequestBody(
        provider,
        providerConfig,
        systemPrompt,
        userPrompt,
        model || providerConfig.defaultModel,
        { temperature, maxTokens }
      );

      const headers = this.setupRequestHeaders(provider, apiKey, providerConfig, options);

      // Make the API call (this will use the connection pool's HTTP client)
      const response = await this.makePooledAPICall(
        `${providerConfig.baseUrl}${providerConfig.endpointPath}`,
        requestBody,
        headers,
        timeout,
        context
      );

      // Extract response
      const responseText = this.extractResponseText(provider, response);
      const duration = Date.now() - startTime;

      // Update stats
      this.updateStats('pooled', duration);

      // Log success
      this.logger.info('Pooled LLM request completed', {
        orgId: context.orgId,
        provider,
        duration,
        responseLength: (responseText && typeof responseText === 'string') ? responseText.length : 0,
        connectionId: context.connectionId
      });

      return {
        response: responseText,
        provider,
        model: model || providerConfig.defaultModel,
        duration,
        estimatedTokens: {
          prompt: this.estimateTokens(systemPrompt + userPrompt),
          response: this.estimateTokens(responseText),
          total: this.estimateTokens(systemPrompt + userPrompt + responseText)
        },
        pooled: true,
        connectionId: context.connectionId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      const duration = Date.now() - startTime;
      this.updateStats('pooled_error', duration);
      
      this.logger.error('Pooled LLM request failed', {
        orgId: context.orgId,
        provider,
        error: error.message,
        duration
      });

      throw this.processApiError(error, provider);
    }
  }

  /**
   * Make API call using the connection pool's infrastructure
   */
  async makePooledAPICall(url, requestBody, headers, timeout, context) {
    // This leverages your connection pool's HTTP client capabilities
    // The pool manages the actual HTTP connections, keep-alive, retries, etc.
    
    const axios = await import('axios');
    
    // Use the pool's connection management
    const response = await axios.default.post(url, requestBody, {
      headers,
      timeout,
      // These options leverage connection pool benefits
      httpAgent: context.httpAgent, // Pool-managed agent
      httpsAgent: context.httpsAgent, // Pool-managed agent
      validateStatus: (status) => status < 500 // Let pool handle retries on 5xx
    });

    return response.data;
  }

  /**
   * Register all MCP request handlers
   */
  registerMCPHandlers() {
    if (!this.orchestrator || !this.orchestrator.registerMCPHandler) {
      this.logger.warn('Cannot register MCP handlers - orchestrator not available');
      return;
    }

    this.logger.info('Registering LLM MCP handlers');
    
    this.orchestrator.registerMCPHandler('llm/invoke', this.handleMCPInvoke.bind(this));
    this.orchestrator.registerMCPHandler('llm/stream', this.handleMCPStream.bind(this));
    this.orchestrator.registerMCPHandler('llm/generate-prompt', this.handleMCPGeneratePrompt.bind(this));
    this.orchestrator.registerMCPHandler('llm/health', this.handleMCPHealth.bind(this));
    this.orchestrator.registerMCPHandler('llm/cancel-stream', this.handleMCPCancelStream.bind(this));
    this.orchestrator.registerMCPHandler('llm/providers', this.handleMCPGetProviders.bind(this));
    this.orchestrator.registerMCPHandler('llm/models', this.handleMCPGetModels.bind(this));
    this.orchestrator.registerMCPHandler('llm/usage', this.handleMCPGetUsage.bind(this));
    
    this.logger.info('LLM MCP handlers registered successfully');
  }

  /**
   * Handle MCP request for LLM invocation - UPDATED to use pool + Token-Diet Optimization
   */
  async handleMCPInvoke(mcpRequest) {
    try {
      const { orgId, userId, body, requestId } = mcpRequest;
      
      // Check if optimization is requested
      // DEPRECATED: Prompt optimizer corrupts JSON data and is incompatible with Claude structured outputs
      // Default to false - the optimizer is a v1 artifact that should be removed
      const useOptimization = body.useOptimization === true; // default to false
      
      if (!body) {
        throw new AppError('Request body is required', 400);
      }

      const {
        provider,
        model,
        systemPrompt,
        userPrompt,
        temperature,
        maxTokens,
        timeout,
        outputSchema,  // Claude Structured Outputs schema
        options = {},
        capsule: capsuleRef
      } = body;

      if (!userPrompt) {
        throw new AppError('userPrompt is required', 400);
      }

      this.logger.info(`Processing LLM invoke request`, {
        orgId,
        userId,
        requestId,
        provider: provider || 'default',
        promptLength: (userPrompt && typeof userPrompt === 'string') ? userPrompt.length : 0,
        usePool: this.usePooling
      });

      console.log('\n🔍 LLM SERVICE - STEP 3: Before scrubbing');
      console.log('📝 User Prompt received (full):');
      console.log(userPrompt);
      console.log('\n✅ Contains "FieldUpdate_Consolidated":', userPrompt?.includes('FieldUpdate_Consolidated'));
      console.log('✅ Contains "fieldUpdates":', userPrompt?.includes('fieldUpdates'));

      // CRITICAL: Scrub all prompts before sending to LLM (platform-wide security)
      const scrubbedRequest = await this.promptScrubber.scrubLLMRequest(body);

      console.log('\n🔍 LLM SERVICE - STEP 4: After scrubbing');
      console.log('📝 Scrubbed User Prompt (full):');
      console.log(scrubbedRequest.userPrompt);
      console.log('\n✅ Contains "FieldUpdate_Consolidated":', scrubbedRequest.userPrompt?.includes('FieldUpdate_Consolidated'));
      console.log('✅ Contains "fieldUpdates":', scrubbedRequest.userPrompt?.includes('fieldUpdates'));

      this.logger.info('Prompt scrubbing completed', {
        orgId,
        requestId,
        originalLength: (systemPrompt || '').length + (userPrompt || '').length,
        scrubbedLength: (scrubbedRequest.systemPrompt || '').length + (scrubbedRequest.userPrompt || '').length,
        scrubbed: true
      });

      // Use pool if available, otherwise fallback to direct
      const mergedOptions = { ...options, capsule: capsuleRef || options.capsule };
      const result = await this.invokeLLM(orgId, userId, {
        provider,
        model,
        systemPrompt: scrubbedRequest.systemPrompt,
        userPrompt: scrubbedRequest.userPrompt,
        temperature,
        maxTokens,
        timeout,
        outputSchema,  // Claude Structured Outputs schema
        useOptimization,  // CRITICAL: Pass through to disable prompt optimizer
        ...mergedOptions
      });

      // Emit success event
      this.eventSystem.emitEvent('llm:invoke_completed', {
        orgId,
        userId,
        requestId,
        provider: result.provider,
        model: result.model,
        duration: result.duration,
        responseLength: (result.response && typeof result.response === 'string') ? result.response.length : 0,
        pooled: result.pooled || false
      });

      return {
        success: true,
        result,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('LLM invoke MCP request failed:', error);
      
      this.eventSystem.emitEvent('llm:invoke_failed', {
        orgId: mcpRequest.orgId,
        userId: mcpRequest.userId,
        requestId: mcpRequest.requestId,
        error: error.message
      });

      throw error;
    }
  }

  /**
   * Main method to invoke LLM - UPDATED with full pool integration + CACHING
   *
   * CACHING: LLM responses are cached by default using a hash of the prompts.
   * Set skipCache: true to bypass caching for dynamic/unique prompts.
   * Cache TTL defaults to 24 hours (86400 seconds).
   */
  async invokeLLM(orgId, userId, options = {}) {
    const {
      provider = this.config.defaultProvider || 'ANTHROPIC',
      model = null,
      systemPrompt = '',
      userPrompt = '',
      temperature = 0.7,
      maxTokens = 4000,
      timeout = 90000,
      autoCompress = true,  // New option for automatic compression
      useOptimization = false,  // DEPRECATED: Prompt optimizer disabled - incompatible with structured outputs
      budgetTokens = 32000,    // Token budget limit (must account for prompt + output tokens)
      profile = null,          // Optional optimization profile
      taskType = 'general',    // Task type for profile selection
      maxRetries = 3,          // Maximum retry attempts for API overload
      retryDelay = 1000,       // Base delay between retries (ms)
      outputSchema = null,     // Claude Structured Outputs schema
      capsule = null,
      skipCache = false,       // Skip cache check/set (default: false - caching enabled)
      cacheTTL = 86400,        // Cache TTL in seconds (default: 24 hours)
      cachePrefix = null       // Optional prefix for scoped caching (e.g., recipe ID)
    } = options;

    if (!userPrompt) {
      throw new AppError('User prompt is required', 400);
    }

    // ========================================================================
    // CACHE CHECK - Return cached response if available
    // ========================================================================
    const cache = this.orchestrator?.cache;
    let cacheKey = null;

    if (cache && !skipCache) {
      // Generate cache key from orgId + hash of prompts + key params
      // If cachePrefix provided, use scoped caching (e.g., recipe-scoped)
      const promptHash = crypto.createHash('sha256')
        .update(systemPrompt || '')
        .update(userPrompt || '')
        .update(String(temperature))
        .update(String(maxTokens))
        .update(outputSchema ? JSON.stringify(outputSchema) : '')
        .digest('hex')
        .substring(0, 16);

      // Recipe-scoped: llm:recipe:{prefix}:{orgId}:{hash}
      // Global:        llm:service:{orgId}:{hash}
      cacheKey = cachePrefix
        ? `llm:recipe:${cachePrefix}:${orgId}:${promptHash}`
        : `llm:service:${orgId}:${promptHash}`;

      try {
        const cached = cache.getJSON ? await cache.getJSON(cacheKey) : await cache.get(cacheKey);
        if (cached !== null && cached !== undefined) {
          this.logger.info(`LLM cache HIT: ${cacheKey}`);
          return typeof cached === 'string' ? JSON.parse(cached) : cached;
        }
        this.logger.debug(`LLM cache MISS: ${cacheKey}`);
      } catch (cacheErr) {
        this.logger.warn(`LLM cache check failed: ${cacheErr.message}`);
      }
    }

    // ========================================================================
    // LLM REQUEST - With retry logic for API overload
    // ========================================================================
    let result = null;

    // Retry wrapper for API overload scenarios
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        result = await this._executeLLMRequest(orgId, userId, {
          provider, model, systemPrompt, userPrompt, temperature, maxTokens,
          timeout, autoCompress, useOptimization, budgetTokens, profile, taskType,
          outputSchema, capsule  // Pass structured output schema & capsule ref
        });
        break; // Success - exit retry loop
      } catch (error) {
        const isOverloaded = error?.response?.status === 529 ||
                           (error?.message && error.message.toLowerCase().includes('overloaded'));

        if (isOverloaded && attempt < maxRetries) {
          const delay = retryDelay * Math.pow(2, attempt - 1); // Exponential backoff
          console.log(`🔄 LLM API overloaded (attempt ${attempt}/${maxRetries}), retrying in ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }

        // If not overloaded or max retries reached, throw the error
        throw error;
      }
    }

    // ========================================================================
    // CACHE SET - Store successful response
    // ========================================================================
    if (cache && !skipCache && cacheKey && result) {
      try {
        if (cache.setJSON) {
          await cache.setJSON(cacheKey, result, cacheTTL);
        } else if (cache.set) {
          await cache.set(cacheKey, JSON.stringify(result), cacheTTL);
        }
        this.logger.info(`LLM cache SET: ${cacheKey} (TTL: ${cacheTTL}s)`);
      } catch (cacheErr) {
        this.logger.warn(`LLM cache set failed: ${cacheErr.message}`);
      }
    }

    return result;
  }

  async _executeLLMRequest(orgId, userId, options) {
    const { provider, model, systemPrompt, userPrompt, temperature, maxTokens, timeout, autoCompress, useOptimization, budgetTokens, profile, taskType, outputSchema, capsule } = options;
    const startTime = Date.now();
    this.stats.totalRequests++;
    
    let optimizedSystemPrompt = systemPrompt;
    let optimizedUserPrompt = userPrompt;
    let reverseMap = {};
    let tokenUsage = {};

    // REMOVED: Token-diet optimization was corrupted code that never worked correctly
    // It corrupts JSON field names (processType → ELEM.PT) and is incompatible with Claude structured outputs
    // The optimization block below is completely disabled - do not re-enable
    if (false && useOptimization) {  // PERMANENTLY DISABLED
      try {
        // Select appropriate profile based on task type
        let optimizationProfile = profile;
        if (!optimizationProfile) {
          switch (taskType) {
            case 'workflow':
              optimizationProfile = PromptOptimizer.PROFILES.WORKFLOW_CONVERSION;
              break;
            case 'apex':
              optimizationProfile = PromptOptimizer.PROFILES.APEX_GENERATION;
              break;
            case 'debug':
              optimizationProfile = PromptOptimizer.PROFILES.DEBUG_ANALYSIS;
              break;
            case 'repair':
              optimizationProfile = PromptOptimizer.PROFILES.METADATA_REPAIR;
              break;
            default:
              optimizationProfile = PromptOptimizer.PROFILES.WORKFLOW_CONVERSION;
          }
        }
        
        // Build optimized request
        const fullPrompt = systemPrompt + '\n' + userPrompt;
        const optimizedResult = PromptOptimizer.buildOptimizedRequest({
          model: model || this.providers[provider]?.defaultModel,
          profile: optimizationProfile,
          prompt: fullPrompt,
          slots: PromptOptimizer.SALESFORCE_SLOTS,
          budgetTokens
        });
        
        if (!optimizedResult.ok) {
          this.logger.warn('Optimization failed, using original prompt', {
            orgId,
            reason: optimizedResult.detail,
            tokenUsage: optimizedResult.ctx
          });
        } else {
          // Extract optimized components
          const optimizedPromptParts = optimizedResult.value.request.prompt.split('\n');
          optimizedSystemPrompt = optimizedPromptParts[0] || systemPrompt;
          optimizedUserPrompt = optimizedPromptParts.slice(1).join('\n') || userPrompt;
          reverseMap = optimizedResult.value.reverseMap;
          tokenUsage = optimizedResult.value.tokenUsage;
          
          // Update options with optimized profile parameters
          temperature = optimizationProfile.temperature || temperature;
          maxTokens = optimizationProfile.max_tokens || maxTokens;
          
          this.logger.info('Applied token-diet optimization', {
            orgId,
            originalTokens: PromptOptimizer.estimateTokens(fullPrompt),
            optimizedTokens: tokenUsage.total,
            reduction: Math.round((1 - tokenUsage.total / PromptOptimizer.estimateTokens(fullPrompt)) * 100) + '%'
          });
        }
      } catch (optimizationError) {
        this.logger.error('Optimization error, falling back to original prompt', {
          orgId,
          error: optimizationError.message
        });
      }
    }
    
    // Check token count 
    const fullPrompt = optimizedSystemPrompt + '\n' + optimizedUserPrompt;
    const tokenEstimate = this.estimateTokens(fullPrompt);
    
    // CRITICAL: Check against API token limit (1,048,576 for Gemini)
    const API_TOKEN_LIMIT = 1048576;
    if (tokenEstimate > API_TOKEN_LIMIT) {
      this.logger.error('Prompt exceeds API token limit', {
        orgId,
        userId,
        tokenEstimate,
        limit: API_TOKEN_LIMIT,
        excess: tokenEstimate - API_TOKEN_LIMIT
      });
      
      // Try to truncate the user prompt to fit
      const systemTokens = this.estimateTokens(optimizedSystemPrompt);
      const availableForUser = API_TOKEN_LIMIT - systemTokens - maxTokens - 1000; // Buffer for safety
      
      if (availableForUser > 0) {
        // Truncate user prompt to fit
        const truncateRatio = availableForUser / this.estimateTokens(optimizedUserPrompt);
        const truncatedLength = Math.floor(optimizedUserPrompt.length * truncateRatio * 0.9); // 90% to be safe
        optimizedUserPrompt = optimizedUserPrompt.substring(0, truncatedLength) + '\n\n[TRUNCATED DUE TO TOKEN LIMIT]';
        
        this.logger.warn('Truncated prompt to fit token limit', {
          orgId,
          originalTokens: tokenEstimate,
          newTokens: this.estimateTokens(optimizedSystemPrompt + '\n' + optimizedUserPrompt)
        });
      } else {
        throw new AppError(
          `Prompt too large: ${tokenEstimate} tokens exceeds API limit of ${API_TOKEN_LIMIT} tokens. Please reduce the input data size.`,
          400
        );
      }
    }
    
    try {
      this.logger.info(`Invoking LLM: ${provider}`, {
        orgId,
        userId,
        model: model || 'default',
        promptLength: (userPrompt && typeof userPrompt === 'string') ? userPrompt.length : 0,
        tokenEstimate,
        pooling: this.usePooling && Boolean(this.mcpPool),
        autoCompress
      });

      let result;

      // Use MCP pool if available and enabled
      if (this.usePooling && this.mcpPool) {
        result = await this.invokeLLMThroughPool(
          orgId,
          provider,
          optimizedSystemPrompt,
          optimizedUserPrompt,
          model,
          { temperature, maxTokens, timeout, outputSchema }
        );
        this.stats.pooledRequests++;
      } else {
        // Fallback to direct API call
        result = await this.invokeLLMDirect(
          provider,
          optimizedSystemPrompt,
          optimizedUserPrompt,
          model,
          { temperature, maxTokens, timeout, outputSchema }
        );
        this.stats.directRequests++;
      }
      
      // REMOVED: Response expansion disabled - optimization was corrupted code
      if (false && useOptimization && Object.keys(reverseMap).length > 0) {  // PERMANENTLY DISABLED
        try {
          const expandedResponse = PromptOptimizer.expandSlots(result.response, reverseMap);
          const validationResult = PromptOptimizer.postprocessWorkflowOutput({
            outputText: expandedResponse,
            reverseMap: {},
            expectJSON: false,
            validateSalesforce: taskType === 'workflow'
          });
          
          if (validationResult.ok) {
            result.response = validationResult.value;
            result.optimized = true;
            result.tokenUsage = tokenUsage;
          } else {
            this.logger.warn('Post-processing validation failed', {
              orgId,
              error: validationResult.detail
            });
            result.response = expandedResponse; // Use expanded but unvalidated response
            result.optimized = true;
            result.tokenUsage = tokenUsage;
            result.validationWarning = validationResult.detail;
          }
        } catch (expansionError) {
          this.logger.error('Response expansion failed', {
            orgId,
            error: expansionError.message
          });
          // Keep original response
        }
      }

      const duration = Date.now() - startTime;
      this.updateStats('success', duration);

      // Record usage analytics for tracking/recommendations
      const actualModel = result.model || model || this.providers[provider.toUpperCase()]?.defaultModel;
      const tokenInfo = result.estimatedTokens || {
        prompt: this.estimateTokens(systemPrompt + userPrompt),
        response: this.estimateTokens(result.response)
      };
      this.recordUsageAnalytics(
        taskType,
        actualModel,
        duration,
        { prompt: tokenInfo.prompt, response: tokenInfo.response },
        true // success
      );

      // Log usage analytics
      this.eventSystem.emitEvent('llm:request_completed', {
        orgId,
        userId,
        provider,
        model: model || this.providers[provider.toUpperCase()]?.defaultModel,
        promptTokens: this.estimateTokens(systemPrompt + userPrompt),
        responseTokens: this.estimateTokens(result.response),
        duration,
        success: true,
        pooled: this.usePooling && Boolean(this.mcpPool)
      });

      this.logger.info(`LLM request completed successfully`, {
        orgId,
        provider,
        duration,
        responseLength: (result.response && typeof result.response === 'string') ? result.response.length : 0,
        pooled: result.pooled || false
      });

      const schemaId = this.getSchemaId(outputSchema);
      let structuredOutputRef = null;
      if (outputSchema) {
        const parsed = this.safeParseJSON(result.response);
        if (parsed) {
          structuredOutputRef = this.appendCapsuleStructuredOutput(capsule, {
            schemaId,
            data: parsed,
            validated: true
          });
        } else {
          this.appendCapsuleStructuredOutput(capsule, {
            schemaId,
            data: null,
            validated: false,
            error: 'Failed to parse structured output'
          });
        }
      }

      this.appendCapsuleLLMCall(capsule, {
        orgId,
        userId,
        provider,
        model: result.model || model || this.providers[provider.toUpperCase()]?.defaultModel,
        durationMs: duration,
        temperature,
        maxTokens,
        promptTokens: result.estimatedTokens?.prompt || null,
        responseTokens: result.estimatedTokens?.response || null,
        totalTokens: result.estimatedTokens?.total || null,
        structuredOutput: Boolean(outputSchema),
        schemaId,
        structuredOutputRef,
        status: 'success'
      });

      return {
        ...result,
        duration,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      const duration = Date.now() - startTime;
      this.updateStats('error', duration);

      // Record failed request in analytics
      const failedModel = model || this.providers[provider.toUpperCase()]?.defaultModel;
      this.recordUsageAnalytics(
        taskType,
        failedModel,
        duration,
        null, // no tokens for failed request
        false // failed
      );

      this.eventSystem.emitEvent('llm:request_failed', {
        orgId,
        userId,
        provider,
        error: error.message,
        duration,
        pooled: this.usePooling && Boolean(this.mcpPool)
      });

      this.logger.error(`LLM request failed`, {
        orgId,
        provider,
        error: error.message,
        duration
      });
      this.appendCapsuleLLMCall(capsule, {
        orgId,
        userId,
        provider,
        model: model || this.providers[provider.toUpperCase()]?.defaultModel,
        durationMs: duration,
        status: 'error',
        error: error.message
      });

      // Ultra-safe error debugging at invokeLLM level
      try {
        console.log('🔧 DEBUG: invokeLLM caught error - type:', typeof error);
        console.log('🔧 DEBUG: invokeLLM error is null/undefined:', error == null);
        if (error && typeof error === 'object') {
          console.log('🔧 DEBUG: invokeLLM error keys:', Object.keys(error) || []);
        }
        console.log('🔧 DEBUG: invokeLLM error as string:', String(error));
      } catch (debugError) {
        console.log('🔧 DEBUG: invokeLLM debug failed:', debugError.message);
      }
      throw this.processApiError(error, provider);
    }
  }

  /**
   * Invoke LLM through MCP connection pool
   */
  async invokeLLMThroughPool(orgId, provider, systemPrompt, userPrompt, model, options) {
    // Create MCP-style request
    const mcpRequest = {
      method: 'llm/invoke',
      params: {
        provider: provider.toUpperCase(),
        model,
        systemPrompt,
        userPrompt,
        temperature: options.temperature,
        maxTokens: options.maxTokens,
        timeout: options.timeout,
        outputSchema: options.outputSchema  // Pass structured outputs schema
      }
    };

    // Process through your existing connection pool
    const mcpResponse = await this.mcpPool.processRequest(
      orgId,
      mcpRequest,
      {
        orgId,
        requestType: 'llm_invoke',
        provider,
        timeout: options.timeout,
        priority: 'normal'
      }
    );

    // Handle MCP response
    if (mcpResponse.error) {
      throw new Error(`MCP LLM request failed: ${mcpResponse.error.message}`);
    }

    const result = mcpResponse.result || mcpResponse;
    
    return {
      response: result.response,
      provider: result.provider,
      model: result.model,
      estimatedTokens: result.estimatedTokens,
      pooled: true,
      connectionId: result.connectionId
    };
  }

  /**
   * Direct LLM invocation (fallback)
   * UPDATED: Uses Anthropic SDK with beta.messages.create() for structured outputs
   */
  async invokeLLMDirect(provider, systemPrompt, userPrompt, model, options) {
    const providerConfig = this.providers[provider.toUpperCase()];
    if (!providerConfig) {
      throw new AppError(`Unsupported LLM provider: ${provider}`, 400);
    }

    const apiKey = this.getApiKey(provider);
    if (!apiKey) {
      throw new AppError(`API key not configured for provider: ${provider}`, 500);
    }

    const selectedModel = model || providerConfig.defaultModel;

    // Log the complete prompt being sent to LLM
    console.log('\n=== COMPLETE LLM REQUEST ===');
    console.log('Provider:', provider);
    console.log('Model:', selectedModel);
    console.log('Has outputSchema:', !!options.outputSchema);
    console.log('System Prompt length:', systemPrompt?.length || 0);
    console.log('User Prompt length:', userPrompt?.length || 0);
    console.log('=== END LLM REQUEST ===\n');

    // STRUCTURED OUTPUTS: Disabled - was causing server to become unavailable
    // The SDK beta.messages.create() blocked the event loop during LLM processing
    // Falling back to axios with tool_use pattern for structured outputs
    if (provider.toUpperCase() === 'ANTHROPIC' && options.outputSchema) {
      console.log('🔧 Using tool_use pattern for structured outputs (axios)');

      // Convert schema to a tool definition for tool_use pattern
      const tool = {
        name: 'structured_output',
        description: 'Return structured data matching the required schema',
        input_schema: this.ensureSchemaConstraints(options.outputSchema)
      };

      const requestBody = {
        model: selectedModel,
        max_tokens: options.maxTokens || 4000,
        temperature: options.temperature || 0.1,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        tools: [tool],
        tool_choice: { type: 'tool', name: 'structured_output' }
      };

      const headers = this.setupRequestHeaders(provider, apiKey, providerConfig, options);

      const axios = await import('axios');
      const response = await axios.default.post(
        `${providerConfig.baseUrl}${providerConfig.endpointPath}`,
        requestBody,
        { headers, timeout: options.timeout || 120000 }
      );

      // Extract from tool_use content block
      const toolUseBlock = response.data?.content?.find(b => b.type === 'tool_use');
      const responseText = toolUseBlock?.input
        ? JSON.stringify(toolUseBlock.input)
        : this.extractResponseText(provider, response.data);

      console.log('✅ Structured output via tool_use, stop_reason:', response.data?.stop_reason);

      return {
        response: responseText,
        provider,
        model: selectedModel,
        estimatedTokens: {
          prompt: response.data?.usage?.input_tokens || this.estimateTokens(systemPrompt + userPrompt),
          response: response.data?.usage?.output_tokens || this.estimateTokens(responseText),
          total: (response.data?.usage?.input_tokens || 0) + (response.data?.usage?.output_tokens || 0)
        },
        pooled: false,
        structured: true
      };
    }

    // FALLBACK: Use axios for non-structured or non-Anthropic requests
    const requestBody = this.formatRequestBody(
      provider,
      providerConfig,
      systemPrompt,
      userPrompt,
      selectedModel,
      options
    );

    const headers = this.setupRequestHeaders(provider, apiKey, providerConfig, options);

    const axios = await import('axios');
    const response = await axios.default.post(
      `${providerConfig.baseUrl}${providerConfig.endpointPath}`,
      requestBody,
      { headers, timeout: options.timeout }
    );

    const responseText = this.extractResponseText(provider, response.data);

    return {
      response: responseText,
      provider,
      model: selectedModel,
      estimatedTokens: {
        prompt: this.estimateTokens(systemPrompt + userPrompt),
        response: this.estimateTokens(responseText),
        total: this.estimateTokens(systemPrompt + userPrompt + responseText)
      },
      pooled: false
    };
  }

  /**
   * Ensure schema has required constraints for Claude structured outputs
   * - additionalProperties must be false for all objects
   * - Remove unsupported constraints (minimum, maximum, etc.)
   */
  ensureSchemaConstraints(schema) {
    if (!schema || typeof schema !== 'object') return schema;

    const processed = { ...schema };

    // Add additionalProperties: false to root if it's an object
    if (processed.type === 'object' && processed.additionalProperties === undefined) {
      processed.additionalProperties = false;
    }

    // Process properties recursively
    if (processed.properties) {
      processed.properties = {};
      for (const [key, value] of Object.entries(schema.properties)) {
        processed.properties[key] = this.ensureSchemaConstraints(value);
      }
    }

    // Process array items
    if (processed.items) {
      processed.items = this.ensureSchemaConstraints(schema.items);
    }

    // Remove unsupported constraints
    delete processed.minimum;
    delete processed.maximum;
    delete processed.minLength;
    delete processed.maxLength;
    delete processed.multipleOf;

    return processed;
  }

  /**
   * Estimate token count for a prompt
   * Quick estimation without loading full compression service
   */
  estimateTokens(text) {
    if (!text) return 0;
    
    // Quick estimation: ~4 chars per token (conservative)
    const charCount = text.length;
    const wordCount = text.split(/\s+/).length;
    
    // Use the higher estimate
    const charBasedEstimate = Math.ceil(charCount / 4);
    const wordBasedEstimate = Math.ceil(wordCount * 1.3);
    
    return Math.max(charBasedEstimate, wordBasedEstimate);
  }

  /**
   * Update service statistics
   */
  updateStats(type, duration) {
    switch (type) {
      case 'success':
      case 'pooled':
        this.stats.avgResponseTime = (this.stats.avgResponseTime + duration) / 2;
        break;
      case 'error':
      case 'pooled_error':
        // Error handling stats
        break;
    }
    
    // Calculate pool hit rate
    if (this.stats.totalRequests > 0) {
      this.stats.poolHitRate = this.stats.pooledRequests / this.stats.totalRequests;
    }
  }

  /**
   * Stream LLM responses through pool
   */
  async handleMCPStream(mcpRequest) {
    // Enhanced streaming with pool support
    try {
      const { orgId, userId, body, requestId } = mcpRequest;
      
      if (!body?.userPrompt) {
        throw new AppError('userPrompt is required', 400);
      }

      const streamId = `stream_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      this.logger.info(`Starting pooled LLM stream`, {
        orgId,
        userId,
        requestId,
        streamId,
        usePool: this.usePooling && Boolean(this.mcpPool)
      });

      // Register stream with WebSocket server
      if (this.orchestrator.wsServer) {
        this.orchestrator.wsServer.registerStreamHandler(streamId, async (ws) => {
          try {
            await this.streamLLM(orgId, userId, body, (chunk) => {
              if (ws.readyState === ws.OPEN) {
                ws.send(JSON.stringify({
                  type: 'llm_stream_chunk',
                  streamId,
                  requestId,
                  data: chunk,
                  pooled: chunk.pooled || false,
                  timestamp: new Date().toISOString()
                }));
              }
            });
          } catch (error) {
            if (ws.readyState === ws.OPEN) {
              ws.send(JSON.stringify({
                type: 'llm_stream_error',
                streamId,
                requestId,
                error: error.message,
                timestamp: new Date().toISOString()
              }));
            }
          }
        });
      }

      this.activeStreams.set(streamId, {
        orgId,
        userId,
        requestId,
        startTime: Date.now(),
        status: 'active',
        pooled: this.usePooling && Boolean(this.mcpPool)
      });

      return {
        success: true,
        streamId,
        requestId,
        websocketUrl: this.orchestrator.wsServer ? `/ws?streamId=${streamId}` : null,
        pooled: this.usePooling && Boolean(this.mcpPool),
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('LLM stream MCP request failed:', error);
      throw error;
    }
  }

  /**
   * Generate prompt for service using PromptService
   */
  async handleMCPGeneratePrompt(mcpRequest) {
    try {
      const { orgId, userId, body, requestId } = mcpRequest;
      
      if (!body?.serviceName) {
        throw new AppError('serviceName is required', 400);
      }

      const { serviceName, action, promptType = 'auto', context = {} } = body;

      this.logger.info(`Generating prompt for service`, {
        orgId,
        userId,
        requestId,
        serviceName,
        action
      });

      const result = await this.generatePromptForService(orgId, userId, serviceName, action, promptType, context);

      return {
        success: true,
        result,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Generate prompt MCP request failed:', error);
      throw error;
    }
  }

  async generatePromptForService(orgId, userId, serviceName, action, promptType = 'auto', context = {}) {
    try {
      if (!this.orchestrator.promptService) {
        throw new AppError('PromptService not available', 500);
      }

      const promptResult = await this.orchestrator.promptService.getPromptForService(
        serviceName,
        action,
        promptType,
        {
          ...context,
          orgId,
          userId
        }
      );

      return {
        prompt: promptResult.prompt,
        systemPrompt: promptResult.systemPrompt?.prompt || '',
        serviceName,
        action,
        promptType: promptResult.type,
        context,
        metadata: {
          promptLevel: promptResult.level,
          promptType: promptResult.type
        },
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error(`Failed to generate prompt for service`, {
        orgId,
        serviceName,
        action,
        error: error.message
      });
      throw new AppError(`Failed to generate prompt: ${error.message}`, 500);
    }
  }

  /**
   * Stream LLM responses with pool support
   */
  async streamLLM(orgId, userId, options = {}, onChunk = null) {
    if (!onChunk || typeof onChunk !== 'function') {
      throw new AppError('Chunk callback function is required for streaming', 400);
    }

    try {
      // For now, simulate streaming by getting full response and chunking
      const result = await this.invokeLLM(orgId, userId, {
        ...options,
        stream: false
      });

      const chunks = this.chunkResponse(result.response);
      
      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const isLast = i === chunks.length - 1;
        
        await new Promise(resolve => setTimeout(resolve, 100));
        
        onChunk({
          chunk,
          finished: isLast,
          progress: (i + 1) / chunks.length,
          pooled: result.pooled || false,
          connectionId: result.connectionId,
          timestamp: new Date().toISOString()
        });
      }

      return result;

    } catch (error) {
      onChunk({
        chunk: '',
        finished: true,
        error: error.message,
        timestamp: new Date().toISOString()
      });
      throw error;
    }
  }

  /**
   * Health check with pool integration
   */
  async handleMCPHealth(mcpRequest) {
    try {
      const { body } = mcpRequest;
      const { provider } = body || {};

      this.logger.debug('Processing LLM health check');

      const result = await this.checkHealth(provider);

      return {
        success: true,
        health: {
          ...result,
          pool: this.mcpPool ? {
            enabled: this.usePooling,
            stats: this.mcpPool.getPoolStats()
          } : { enabled: false }
        },
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('LLM health check failed:', error);
      return {
        success: false,
        health: {
          healthy: false,
          error: error.message,
          pool: { enabled: false }
        },
        timestamp: new Date().toISOString()
      };
    }
  }

  async checkHealth(provider = null) {
    const targetProvider = provider || this.config.defaultProvider || 'ANTHROPIC';
    
    try {
      const providerConfig = this.providers[targetProvider.toUpperCase()];
      if (!providerConfig) {
        return {
          healthy: false,
          provider: targetProvider,
          reason: 'Provider not configured',
          availableProviders: Object.keys(this.providers)
        };
      }

      const apiKey = this.getApiKey(targetProvider);
      if (!apiKey) {
        return {
          healthy: false,
          provider: targetProvider,
          reason: 'API key not configured'
        };
      }

      const startTime = Date.now();
      
      const healthCheck = await this.invokeLLM('health-check', 'system', {
        provider: targetProvider,
        userPrompt: 'Health check',
        maxTokens: 10,
        timeout: 10000
      });

      const responseTime = Date.now() - startTime;

      return {
        healthy: true,
        provider: targetProvider,
        model: providerConfig.defaultModel,
        responseTime,
        status: 'operational',
        pooled: healthCheck.pooled || false,
        lastChecked: new Date().toISOString()
      };

    } catch (error) {
      return {
        healthy: false,
        provider: targetProvider,
        reason: error.message,
        lastChecked: new Date().toISOString()
      };
    }
  }

  // Keep all your existing MCP handlers
  async handleMCPCancelStream(mcpRequest) {
    try {
      const { body, requestId } = mcpRequest;
      const { streamId } = body || {};

      if (!streamId) {
        throw new AppError('streamId is required', 400);
      }

      this.logger.info(`Cancelling stream: ${streamId}`);

      const streamInfo = this.activeStreams.get(streamId);
      if (!streamInfo) {
        throw new AppError(`Stream not found: ${streamId}`, 404);
      }

      streamInfo.status = 'cancelled';
      streamInfo.endTime = Date.now();
      this.activeStreams.delete(streamId);

      if (this.orchestrator.wsServer) {
        this.orchestrator.wsServer.broadcastToStream(streamId, {
          type: 'llm_stream_cancelled',
          streamId,
          requestId,
          timestamp: new Date().toISOString()
        });
      }

      return {
        success: true,
        streamId,
        status: 'cancelled',
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Cancel stream MCP request failed:', error);
      throw error;
    }
  }

  async handleMCPGetProviders(mcpRequest) {
    try {
      this.logger.debug('Getting available LLM providers');

      const providers = Object.keys(this.providers).map(providerName => {
        const config = this.providers[providerName];
        const apiKey = this.getApiKey(providerName);
        
        return {
          name: providerName,
          available: Boolean(apiKey),
          defaultModel: config.defaultModel,
          baseUrl: config.baseUrl,
          features: {
            streaming: true,
            systemPrompts: true,
            separateSystemPrompt: config.requiresSystemPromptSeparate
          }
        };
      });

      return {
        success: true,
        providers,
        defaultProvider: this.config.defaultProvider || 'ANTHROPIC',
        pooling: {
          enabled: this.usePooling && Boolean(this.mcpPool),
          stats: this.mcpPool ? this.mcpPool.getPoolStats() : null
        },
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Get providers MCP request failed:', error);
      throw error;
    }
  }

  async handleMCPGetModels(mcpRequest) {
    try {
      const { body } = mcpRequest;
      const { provider } = body || {};

      const targetProvider = provider || this.config.defaultProvider || 'ANTHROPIC';
      
      this.logger.debug(`Getting models for provider: ${targetProvider}`);

      const providerConfig = this.providers[targetProvider.toUpperCase()];
      if (!providerConfig) {
        throw new AppError(`Provider not supported: ${targetProvider}`, 400);
      }

      let models = [];
      
      switch (targetProvider.toUpperCase()) {
        case 'ANTHROPIC':
          models = [
            { name: 'claude-3-opus-20240229', description: 'Claude 3 Opus' },
            { name: 'claude-3-sonnet-20240229', description: 'Claude 3 Sonnet' },
            { name: 'claude-3-haiku-20240307', description: 'Claude 3 Haiku' }
          ];
          break;
          
        case 'OPENAI':
          models = [
            { name: 'gpt-4', description: 'GPT-4' },
            { name: 'gpt-4-turbo-preview', description: 'GPT-4 Turbo' },
            { name: 'gpt-3.5-turbo', description: 'GPT-3.5 Turbo' }
          ];
          break;
      }

      return {
        success: true,
        provider: targetProvider,
        models,
        defaultModel: providerConfig.defaultModel,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Get models MCP request failed:', error);
      throw error;
    }
  }

  async handleMCPGetUsage(mcpRequest) {
    try {
      const { orgId, body } = mcpRequest;
      const { timeRange = '24h' } = body || {};

      this.logger.debug(`Getting LLM usage statistics for org: ${orgId}`);

      const events = await this.eventSystem.getEventsByType('llm:invoke_completed', {
        orgId,
        timeRange
      });

      const usage = {
        totalRequests: events.length,
        successfulRequests: events.filter(e => e.success !== false).length,
        failedRequests: events.filter(e => e.success === false).length,
        pooledRequests: events.filter(e => e.pooled === true).length,
        directRequests: events.filter(e => e.pooled !== true).length,
        totalTokensEstimated: events.reduce((sum, e) => sum + (e.tokens || 0), 0),
        averageResponseTime: events.length > 0 ? 
          events.reduce((sum, e) => sum + (e.duration || 0), 0) / events.length : 0,
        providerUsage: {},
        modelUsage: {},
        poolStats: this.stats,
        timeRange
      };

      events.forEach(event => {
        const provider = event.provider || 'unknown';
        const model = event.model || 'unknown';
        
        usage.providerUsage[provider] = (usage.providerUsage[provider] || 0) + 1;
        usage.modelUsage[model] = (usage.modelUsage[model] || 0) + 1;
      });

      return {
        success: true,
        usage,
        orgId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Get usage MCP request failed:', error);
      throw error;
    }
  }

  // Helper methods (keep all your existing ones)
  getApiKey(provider) {
    switch (provider.toUpperCase()) {
      case 'ANTHROPIC':
        return process.env.ANTHROPIC_API_KEY;
      case 'OPENAI':
        return process.env.OPENAI_API_KEY;
      default:
        return null;
    }
  }

  formatRequestBody(provider, providerConfig, systemPrompt, userPrompt, model, options) {
    // Ensure systemPrompt is always a string
    if (systemPrompt && typeof systemPrompt !== 'string') {
      console.warn('⚠️ systemPrompt is not a string, converting:', typeof systemPrompt, systemPrompt);
      systemPrompt = String(systemPrompt);
    }

    const requestBody = {
      model,
      max_tokens: options.maxTokens,
      temperature: options.temperature,
      messages: []
    };

    // NOTE: Structured outputs are now handled by SDK in invokeLLMDirect
    // This formatRequestBody is only used for non-structured axios fallback

    if (systemPrompt) {
      if (providerConfig.requiresSystemPromptSeparate) {
        // Anthropic API requires system to be an array of message objects
        if (Array.isArray(systemPrompt)) {
          requestBody.system = systemPrompt;
        } else {
          requestBody.system = [{ type: 'text', text: systemPrompt }];
        }
      } else {
        requestBody.messages.push({ role: 'system', content: systemPrompt });
      }
    }

    requestBody.messages.push({ role: 'user', content: userPrompt });

    return requestBody;
  }

  setupRequestHeaders(provider, apiKey, providerConfig, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    };

    switch (provider.toUpperCase()) {
      case 'ANTHROPIC':
        headers['x-api-key'] = apiKey;
        if (providerConfig.versionHeader) {
          headers[providerConfig.versionHeader] = providerConfig.versionValue;
        }
        // NOTE: Structured outputs beta header is handled by SDK in invokeLLMDirect
        break;
      case 'OPENAI':
        headers['Authorization'] = `Bearer ${apiKey}`;
        break;
    }

    return headers;
  }

  /**
   * Select appropriate model based on task complexity
   * Hybrid approach: Sonnet 4.5 (cheap) for simple tasks, Opus 4.1 (expensive) for complex
   * @param {Object} options - Task options
   * @returns {string} Model name
   */
  selectModel(options = {}) {
    const { useOpus, complexityHint, provider = 'ANTHROPIC' } = options;

    if (provider.toUpperCase() !== 'ANTHROPIC') {
      return this.providers[provider.toUpperCase()].defaultModel;
    }

    // Explicit Opus request
    if (useOpus === true) {
      this.logger.info('Using Opus 4.1 (premium) - explicitly requested');
      return this.providers.ANTHROPIC.opusModel;
    }

    // Complexity-based selection
    if (complexityHint === 'high' || complexityHint === 'critical') {
      this.logger.info('Using Opus 4.1 (premium) - high complexity task');
      return this.providers.ANTHROPIC.opusModel;
    }

    // Default: cost-optimized Sonnet 4.5
    return this.providers.ANTHROPIC.defaultModel;
  }

  extractResponseText(provider, responseData) {
    let text = null;

    switch (provider.toUpperCase()) {
      case 'ANTHROPIC':
        // Handle structured outputs (json content block) and regular text
        const contentBlock = responseData?.content?.[0];
        console.log('extractResponseText contentBlock type:', contentBlock?.type);
        if (contentBlock?.type === 'json') {
          // Structured output - return JSON string
          text = typeof contentBlock.json === 'string'
            ? contentBlock.json
            : JSON.stringify(contentBlock.json);
        } else {
          text = contentBlock?.text;
        }
        break;
      case 'OPENAI':
        text = responseData?.choices?.[0]?.message?.content;
        break;
    }

    if (!text?.trim()) {
      throw new Error(`Empty or invalid response from ${provider}`);
    }

    return text;
  }

  processApiError(error, provider) {
    // Ultra-safe error logging
    try {
      console.log('🔧 DEBUG: processApiError called - basic info:', typeof error, typeof provider);
      console.log('🔧 DEBUG: error object keys:', error ? (Object.keys(error) || []).join(',') : 'null');
    } catch (logError) {
      console.log('🔧 DEBUG: Cannot even log error safely:', String(logError));
    }

    let message = 'Unknown LLM API error';
    let statusCode = 500;

    // Handle different error types safely
    if (error && typeof error === 'object') {
      message = error.message || error.toString() || 'Unknown error object';
      
      if (error.response) {
        statusCode = error.response.status || 500;
        
        if (error.response.data) {
          try {
            const apiError = error.response.data.error?.message || JSON.stringify(error.response.data);
            message = `${provider} API error: ${apiError}`;
          } catch (jsonErr) {
            message = `${provider} API error: [Unable to parse response data]`;
          }
        } else if (statusCode === 529) {
          message = `${provider} API error: Overloaded`;
        }
      }
    } else if (typeof error === 'string') {
      message = error;
    }

    // Ultra-safe originalError assignment
    let originalError = 'No error details';
    try {
      if (error) {
        originalError = String(error);
      }
    } catch (stringifyError) {
      originalError = 'Error object cannot be converted to string';
    }

    return new AppError(message, statusCode, 'LLM_API_ERROR', {
      provider,
      originalError
    });
  }

  estimateTokens(text) {
    return Math.ceil((text || '').length / 4);
  }

  chunkResponse(response, chunkSize = 20) {
    if (!response || typeof response !== 'string') {
      return [''];
    }
    
    const words = response.split(' ');
    const chunks = [];
    
    for (let i = 0; i < words.length; i += chunkSize) {
      chunks.push(words.slice(i, i + chunkSize).join(' '));
    }
    
    return chunks;
  }

  getSchemaId(schema) {
    if (!schema) return null;
    return schema.$id || schema.id || schema.title || schema.name || null;
  }

  safeParseJSON(payload) {
    if (!payload) return null;
    if (typeof payload === 'object') {
      return payload;
    }
    if (typeof payload === 'string') {
      try {
        return JSON.parse(payload);
      } catch {
        return null;
      }
    }
    return null;
  }

  appendCapsuleLLMCall(capsule, entry = {}) {
    if (!capsule) return;
    capsule.llmCalls = capsule.llmCalls || [];
    capsule.llmCalls.push({
      timestamp: new Date().toISOString(),
      ...entry
    });
  }

  appendCapsuleStructuredOutput(capsule, entry = {}) {
    if (!capsule) return null;
    capsule.structuredOutputs = capsule.structuredOutputs || [];
    const id = entry.id || `structured:${Date.now()}_${capsule.structuredOutputs.length}`;
    capsule.structuredOutputs.push({
      id,
      timestamp: new Date().toISOString(),
      ...entry
    });
    return id;
  }

  /**
   * Get comprehensive service statistics including pool integration
   */
  getServiceStatistics() {
    return {
      activeStreams: this.activeStreams.size,
      supportedProviders: Object.keys(this.providers),
      configuredProviders: Object.keys(this.providers).filter(p => Boolean(this.getApiKey(p))),
      mcpHandlersRegistered: 8,
      pooling: {
        enabled: this.usePooling && Boolean(this.mcpPool),
        stats: this.mcpPool ? this.mcpPool.getPoolStats() : null,
        performance: this.stats
      },
      totalRequests: this.stats.totalRequests,
      pooledRequests: this.stats.pooledRequests,
      directRequests: this.stats.directRequests,
      poolHitRate: this.stats.poolHitRate,
      avgResponseTime: this.stats.avgResponseTime
    };
  }

  /**
   * Shutdown method for cleanup
   */
  async shutdown() {
    this.logger.info('Shutting down LLMService');
    
    // Cancel active streams
    for (const [streamId, streamInfo] of this.activeStreams) {
      streamInfo.status = 'cancelled';
      streamInfo.endTime = Date.now();
    }
    this.activeStreams.clear();
    
    // Clear references
    this.mcpPool = null;
    
    this.logger.info('LLMService shutdown complete');
  }
}
