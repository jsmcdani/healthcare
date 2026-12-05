/**
 * ISVGuideService - Orchestrates the 5-step app creation guide
 *
 * The guide walks users through creating domain-specific apps using
 * Natural Language Specifications (NLS) instead of code.
 *
 * Now powered by Claude Agent SDK for:
 * - Reading existing codebase patterns before generating
 * - Generating actual code (not just JSON configs)
 * - Testing in sandbox before deployment
 * - Creating GitHub forks for app distribution
 *
 * Steps:
 * 1. Domain Definition - Describe your app's purpose
 * 2. Data Scope - What Salesforce metadata will this analyze
 * 3. User Questions - What questions should users be able to ask
 * 4. Outputs & Views - What should users see as results
 * 5. Validate & Deploy - Test and publish the app
 */

import { Logger } from '../../utils/logger.js';
import { v4 as uuidv4 } from 'uuid';
import { ISVClaudeAgent } from './ISVClaudeAgent.js';

export class ISVGuideService {
  constructor(options = {}) {
    this.logger = new Logger('ISVGuideService');
    this.artifactGenerator = options.artifactGenerator;
    this.registry = options.registry;
    this.sandbox = options.sandbox;
    this.cache = options.cache;

    // Claude Agent for AI-powered code generation
    this.claudeAgent = null;
    this.useClaudeAgent = options.useClaudeAgent !== false; // Enable by default

    // In-memory session storage (move to Redis for production scale)
    this.sessions = new Map();

    // WebSocket connections for real-time activity streaming
    this.wsConnections = new Map(); // sessionId -> WebSocket[]

    // Valid intent modes for multi-org routing
    this.validIntentModes = ['default', 'homogeneous', 'heterogeneous', 'acquisition'];

    // Guide step definitions
    this.steps = [
      {
        id: 1,
        name: 'domain',
        title: 'Define Your Domain',
        description: 'Describe your app\'s purpose and target users',
        prompt: 'Describe your domain and what this app will help users do. Include the industry, the type of users (e.g., compliance officers, sales managers), and the main problems it solves. Optionally specify target intent modes if this app should behave differently for different org types (homogeneous for regional splits, heterogeneous for business domain splits, acquisition for acquired companies).',
        example: 'Healthcare compliance for clinical trials - helps compliance officers ensure trial protocols are followed, track patient consent, and identify regulatory gaps.',
        generates: ['motif.json'],
        intentModeHint: 'If your customers have multiple orgs (e.g., regional, acquired), you can create mode-specific recipes later.'
      },
      {
        id: 2,
        name: 'data',
        title: 'Define Data Scope',
        description: 'What data/entities will this app analyze',
        prompt: 'What data or entities will this app analyze? Describe them in business terms (not technical). These will be mapped to your data platform.',
        example: 'Patient records, trial protocols, adverse events, consent forms, regulatory submissions',
        generates: ['dataMapping']
      },
      {
        id: 3,
        name: 'questions',
        title: 'User Questions',
        description: 'What questions should users be able to ask',
        prompt: 'What questions should users be able to ask? List the key queries and analyses users will need. These become the commands and intents.',
        example: 'Show me compliance gaps\nFind patients with missing consent\nAnalyze protocol deviations this quarter\nWhich sites have the most issues?',
        generates: ['intents.json', 'recipes']
      },
      {
        id: 4,
        name: 'outputs',
        title: 'Outputs & Views',
        description: 'What should users see as results',
        prompt: 'What should users see as results? Describe the dashboards, reports, lists, and visualizations that answers their questions.',
        example: 'Compliance dashboard with risk scores by site\nPatient list with consent status\nTimeline of protocol deviations\nAction plans for remediation',
        generates: ['uiConfig', 'recipes']
      },
      {
        id: 5,
        name: 'validate',
        title: 'Validate & Deploy',
        description: 'Review, test, and publish your app',
        prompt: 'Review the generated artifacts. Test with sample queries. When satisfied, deploy to your namespace.',
        example: null,
        generates: []
      }
    ];
  }

  /**
   * Initialize the service with dependencies
   */
  async initialize(context) {
    this.logger.info('Initializing ISVGuideService');

    if (context.artifactGenerator) {
      this.artifactGenerator = context.artifactGenerator;
    }
    if (context.registry) {
      this.registry = context.registry;
    }
    if (context.sandbox) {
      this.sandbox = context.sandbox;
    }
    if (context.cache) {
      this.cache = context.cache;
    }

    // Initialize Claude Agent if enabled
    if (this.useClaudeAgent) {
      try {
        this.claudeAgent = new ISVClaudeAgent({
          orchestrator: context.orchestrator,
          cache: context.cache
        });
        await this.claudeAgent.initialize(context);
        this.logger.info('Claude Agent initialized for AI-powered generation');
      } catch (error) {
        this.logger.warn('Failed to initialize Claude Agent, falling back to basic generation:', error.message);
        this.useClaudeAgent = false;
      }
    }

    this.logger.info('ISVGuideService initialized');
  }

  /**
   * Register WebSocket connection for real-time activity
   */
  registerWebSocket(sessionId, ws) {
    if (!this.wsConnections.has(sessionId)) {
      this.wsConnections.set(sessionId, []);
    }
    this.wsConnections.get(sessionId).push(ws);

    // Set up activity callback for Claude Agent
    if (this.claudeAgent) {
      this.claudeAgent.setActivityCallback(sessionId, (activity) => {
        this.broadcastActivity(sessionId, activity);
      });
    }

    this.logger.debug(`WebSocket registered for session ${sessionId}`);
  }

  /**
   * Unregister WebSocket connection
   */
  unregisterWebSocket(sessionId, ws) {
    const connections = this.wsConnections.get(sessionId);
    if (connections) {
      const index = connections.indexOf(ws);
      if (index > -1) {
        connections.splice(index, 1);
      }
      if (connections.length === 0) {
        this.wsConnections.delete(sessionId);
        if (this.claudeAgent) {
          this.claudeAgent.removeActivityCallback(sessionId);
        }
      }
    }
  }

  /**
   * Broadcast activity to all WebSocket connections for a session
   * Uses the platform's WebSocket server if available, falls back to direct connections
   */
  broadcastActivity(sessionId, activity) {
    // Try to use platform's WebSocket server first
    if (this.webSocketServer) {
      try {
        // Broadcast to ISV activity channel for this session
        this.webSocketServer.broadcast(`isv:activity:${sessionId}`, {
          type: 'isv:activity',
          sessionId,
          ...activity
        });
      } catch (error) {
        this.logger.debug('Platform WebSocket broadcast failed, using direct connections:', error.message);
      }
    }

    // Also send to direct WebSocket connections (for dedicated /activity endpoint)
    const connections = this.wsConnections.get(sessionId);
    if (connections) {
      const message = JSON.stringify({ type: 'activity', ...activity });
      for (const ws of connections) {
        try {
          if (ws.readyState === 1) { // WebSocket.OPEN
            ws.send(message);
          }
        } catch (error) {
          this.logger.warn('Failed to send WebSocket message:', error.message);
        }
      }
    }
  }

  /**
   * Set the platform WebSocket server for activity broadcasting
   */
  setWebSocketServer(webSocketServer) {
    this.webSocketServer = webSocketServer;
    this.logger.info('Platform WebSocket server attached for ISV activity broadcasting');
  }

  /**
   * Start a new guide session
   */
  async startSession(userId, organizationId, options = {}) {
    const sessionId = `isv_guide_${uuidv4()}`;

    const session = {
      id: sessionId,
      userId,
      organizationId,
      currentStep: 1,
      status: 'in_progress',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),

      // NLS inputs from user
      inputs: {
        domain: null,
        data: null,
        questions: null,
        outputs: null
      },

      // Intent mode configuration for multi-org routing
      intentModeConfig: {
        targetModes: options.targetIntentModes || ['default'], // Which modes this app supports
        modeSpecificRecipes: {} // intentId -> { mode: recipeId }
      },

      // Generated artifacts
      artifacts: {
        motif: null,
        dataMapping: null,
        intents: null,
        recipes: [],
        uiConfigs: []
      },

      // AI suggestions at each step
      suggestions: {
        domain: [],
        data: [],
        questions: [],
        outputs: []
      },

      // Validation results
      validation: {
        passed: false,
        errors: [],
        warnings: []
      },

      // App metadata
      app: {
        appId: null,
        name: null,
        namespace: options.namespace || `isv_${userId}`
      }
    };

    this.sessions.set(sessionId, session);

    // Persist to cache if available
    if (this.cache) {
      await this.cache.set(`isv:session:${sessionId}`, JSON.stringify(session), 86400); // 24h TTL
    }

    this.logger.info(`Started ISV guide session: ${sessionId}`);

    return {
      sessionId,
      currentStep: this.steps[0],
      totalSteps: this.steps.length
    };
  }

  /**
   * Start a session to extend an existing app
   * Pre-populates session with existing app artifacts
   *
   * @param {string} userId - User ID
   * @param {string} organizationId - Organization ID
   * @param {string} appId - Existing app ID to extend
   * @param {object} options - Options like startStep
   * @returns {object} Session info with existing artifacts
   */
  async startExtendSession(userId, organizationId, appId, options = {}) {
    // 1. Try to load existing app from registry first (ISV-created apps)
    let existingApp = await this.registry.getApp(appId);
    let isSystemApp = false;

    // 2. If not found in registry, try to load from system config
    if (!existingApp) {
      existingApp = await this.loadSystemApp(appId);
      isSystemApp = true;
    }

    if (!existingApp) {
      throw new Error(`App not found: ${appId}`);
    }

    // 3. Verify ownership - user can only extend their own apps or system/published apps
    if (!isSystemApp && existingApp.userId !== userId && existingApp.status !== 'published') {
      throw new Error('You can only extend your own apps or published apps');
    }

    const sessionId = `isv_guide_${uuidv4()}`;
    const startStep = options.startStep || 3; // Default to Questions step

    // 3. Create session with pre-populated artifacts
    const session = {
      id: sessionId,
      userId,
      organizationId,
      currentStep: startStep,
      status: 'in_progress',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),

      // Pre-populate inputs from existing app
      inputs: {
        domain: existingApp.motif?.description || '',
        data: this.extractDataDescription(existingApp.dataMapping),
        questions: this.extractExistingQuestions(existingApp.intents),
        outputs: null
      },

      // Pre-populate artifacts from existing app
      artifacts: {
        motif: existingApp.motif,
        dataMapping: existingApp.dataMapping,
        intents: existingApp.intents,
        recipes: existingApp.recipes || [],
        uiConfigs: existingApp.uiConfigs || []
      },

      suggestions: {
        domain: [],
        data: [],
        questions: [],
        outputs: []
      },

      validation: {
        passed: false,
        errors: [],
        warnings: []
      },

      // Track that we're extending an existing app
      extendingFrom: {
        appId: existingApp.appId,
        version: existingApp.version,
        name: existingApp.name
      },

      // App metadata - keep same appId for version increment
      app: {
        appId: existingApp.appId,
        name: existingApp.name,
        namespace: existingApp.namespace || `isv_${userId}`
      }
    };

    this.sessions.set(sessionId, session);

    // Persist to cache if available
    if (this.cache) {
      await this.cache.set(`isv:session:${sessionId}`, JSON.stringify(session), 86400);
    }

    this.logger.info(`Started extend session for app ${appId}: ${sessionId}`);

    return {
      sessionId,
      currentStep: this.steps[startStep - 1],
      totalSteps: this.steps.length,
      extendingFrom: session.extendingFrom,
      existingArtifacts: {
        intentsCount: existingApp.intents?.intents?.length || 0,
        recipesCount: existingApp.recipes?.length || 0
      }
    };
  }

  /**
   * Extract data description from dataMapping for display
   */
  extractDataDescription(dataMapping) {
    if (!dataMapping?.entities) return '';
    return dataMapping.entities.map(e => e.name).join(', ');
  }

  /**
   * Extract existing questions from intents for display
   */
  extractExistingQuestions(intents) {
    if (!intents?.intents) return '';
    return intents.intents.map(i => i.description).join('\n');
  }

  /**
   * Load a system app from config/apps directory
   * @param {string} appId - App ID (directory name or motif appId)
   * @returns {object|null} App data or null if not found
   */
  async loadSystemApp(appId) {
    const fs = await import('fs/promises');
    const path = await import('path');
    const configPath = path.join(process.cwd(), 'src/services/metadata-analytics/config/apps');

    try {
      // Try direct directory name first
      let appDir = path.join(configPath, appId);
      let dirExists = false;

      try {
        await fs.access(appDir);
        dirExists = true;
      } catch (e) {
        // Directory doesn't exist, try to find by motif appId
        const dirs = await fs.readdir(configPath, { withFileTypes: true });
        for (const dir of dirs) {
          if (!dir.isDirectory()) continue;
          try {
            const motifPath = path.join(configPath, dir.name, 'motif.json');
            const motifData = await fs.readFile(motifPath, 'utf-8');
            const motif = JSON.parse(motifData);
            if (motif.appId === appId) {
              appDir = path.join(configPath, dir.name);
              dirExists = true;
              break;
            }
          } catch (e) { /* skip */ }
        }
      }

      if (!dirExists) return null;

      // Load motif.json
      const motifPath = path.join(appDir, 'motif.json');
      const motifData = await fs.readFile(motifPath, 'utf-8');
      const motif = JSON.parse(motifData);

      // Load intents.json if exists
      let intents = null;
      try {
        const intentsPath = path.join(appDir, 'intents.json');
        const intentsData = await fs.readFile(intentsPath, 'utf-8');
        intents = JSON.parse(intentsData);
      } catch (e) { /* no intents */ }

      // Load recipes if exists
      const recipes = [];
      try {
        const recipesDir = path.join(appDir, 'recipes');
        const recipeFiles = await fs.readdir(recipesDir);
        for (const file of recipeFiles) {
          if (!file.endsWith('.json')) continue;
          try {
            const recipeData = await fs.readFile(path.join(recipesDir, file), 'utf-8');
            recipes.push(JSON.parse(recipeData));
          } catch (e) { /* skip invalid recipe */ }
        }
      } catch (e) { /* no recipes dir */ }

      this.logger.info(`Loaded system app: ${motif.appId || appId}`);

      return {
        appId: motif.appId || appId,
        name: motif.name || appId,
        version: motif.version || '1.0.0',
        status: 'published',
        namespace: 'system',
        motif,
        intents,
        recipes,
        dataMapping: null, // System apps may not have dataMapping
        isSystem: true
      };
    } catch (error) {
      this.logger.warn(`Could not load system app ${appId}: ${error.message}`);
      return null;
    }
  }

  /**
   * Get current session state
   */
  async getSession(sessionId) {
    let session = this.sessions.get(sessionId);

    // Try to recover from cache if not in memory
    if (!session && this.cache) {
      const cached = await this.cache.get(`isv:session:${sessionId}`);
      if (cached) {
        session = JSON.parse(cached);
        this.sessions.set(sessionId, session);
      }
    }

    if (!session) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    return session;
  }

  /**
   * Process NLS input for current step
   *
   * When Claude Agent is enabled, uses AI with tool calling for:
   * - Reading existing patterns before generating
   * - Writing actual code to sandbox
   * - Real-time activity streaming via WebSocket
   */
  async processStep(sessionId, nlsInput) {
    const session = await this.getSession(sessionId);
    const stepIndex = session.currentStep - 1;
    const step = this.steps[stepIndex];

    if (!step) {
      throw new Error(`Invalid step: ${session.currentStep}`);
    }

    this.logger.info(`Processing step ${step.name} for session ${sessionId}`);

    // Store the NLS input
    session.inputs[step.name] = nlsInput;
    session.updatedAt = new Date().toISOString();

    // Broadcast activity start
    this.broadcastActivity(sessionId, {
      type: 'thinking',
      title: `Processing Step ${session.currentStep}`,
      detail: `Analyzing: "${nlsInput.substring(0, 100)}${nlsInput.length > 100 ? '...' : ''}"`,
      timestamp: new Date().toISOString()
    });

    // Generate artifacts for this step
    let artifacts = {};
    let suggestions = [];

    try {
      // Use Claude Agent if available, otherwise fall back to basic generation
      if (this.claudeAgent && this.useClaudeAgent) {
        const agentResult = await this.claudeAgent.processStep(
          sessionId,
          session.currentStep,
          nlsInput,
          session
        );

        if (agentResult.success) {
          artifacts = agentResult.artifacts || {};
          suggestions = agentResult.suggestions || [];
        } else {
          // Fall back to basic generation on agent failure
          this.logger.warn('Claude Agent failed, falling back to basic generation:', agentResult.error);
          const fallbackResult = await this.processStepBasic(session, step, nlsInput);
          artifacts = fallbackResult.artifacts;
          suggestions = fallbackResult.suggestions;
        }
      } else {
        // Basic generation without Claude Agent
        const basicResult = await this.processStepBasic(session, step, nlsInput);
        artifacts = basicResult.artifacts;
        suggestions = basicResult.suggestions;
      }

      // Store artifacts and suggestions
      Object.assign(session.artifacts, artifacts);
      session.suggestions[step.name] = suggestions;

      // Persist session
      await this.persistSession(session);

      // Broadcast completion
      this.broadcastActivity(sessionId, {
        type: 'success',
        title: `Step ${session.currentStep} Complete`,
        detail: `Generated: ${Object.keys(artifacts).join(', ') || 'artifacts'}`,
        timestamp: new Date().toISOString()
      });

      return {
        success: true,
        step: step,
        artifacts,
        suggestions,
        nextStep: stepIndex < this.steps.length - 1 ? this.steps[stepIndex + 1] : null
      };

    } catch (error) {
      this.logger.error(`Error processing step ${step.name}:`, error);

      // Broadcast error
      this.broadcastActivity(sessionId, {
        type: 'error',
        title: 'Processing Failed',
        detail: error.message,
        timestamp: new Date().toISOString()
      });

      throw error;
    }
  }

  /**
   * Process step using basic generation (fallback without Claude Agent)
   */
  async processStepBasic(session, step, nlsInput) {
    let artifacts = {};
    let suggestions = [];

    switch (step.name) {
      case 'domain':
        const domainResult = await this.processDomainStep(session, nlsInput);
        artifacts = domainResult.artifacts;
        suggestions = domainResult.suggestions;
        break;

      case 'data':
        const dataResult = await this.processDataStep(session, nlsInput);
        artifacts = dataResult.artifacts;
        suggestions = dataResult.suggestions;
        break;

      case 'questions':
        const questionsResult = await this.processQuestionsStep(session, nlsInput);
        artifacts = questionsResult.artifacts;
        suggestions = questionsResult.suggestions;
        break;

      case 'outputs':
        const outputsResult = await this.processOutputsStep(session, nlsInput);
        artifacts = outputsResult.artifacts;
        suggestions = outputsResult.suggestions;
        break;

      case 'validate':
        // Validation step doesn't take NLS input
        break;
    }

    return { artifacts, suggestions };
  }

  /**
   * Process Step 1: Domain Definition
   * Generates: motif.json
   */
  async processDomainStep(session, nlsInput) {
    if (!this.artifactGenerator) {
      throw new Error('ArtifactGenerator not initialized');
    }

    const result = await this.artifactGenerator.generateMotif(nlsInput, {
      namespace: session.app.namespace,
      userId: session.userId
    });

    // Store appId and name from generated motif
    session.app.appId = result.motif.appId;
    session.app.name = result.motif.name;

    return {
      artifacts: { motif: result.motif },
      suggestions: result.suggestions || []
    };
  }

  /**
   * Process Step 2: Data Scope
   * Generates: dataMapping (platform-agnostic entity definitions)
   */
  async processDataStep(session, nlsInput) {
    if (!this.artifactGenerator) {
      throw new Error('ArtifactGenerator not initialized');
    }

    const result = await this.artifactGenerator.generateDataMapping(nlsInput, {
      motif: session.artifacts.motif,
      namespace: session.app.namespace
    });

    return {
      artifacts: { dataMapping: result.dataMapping },
      suggestions: result.suggestions || []
    };
  }

  /**
   * Process Step 3: User Questions
   * Generates: intents.json and initial recipes
   */
  async processQuestionsStep(session, nlsInput) {
    if (!this.artifactGenerator) {
      throw new Error('ArtifactGenerator not initialized');
    }

    const result = await this.artifactGenerator.generateIntents(nlsInput, {
      motif: session.artifacts.motif,
      dataMapping: session.artifacts.dataMapping,
      namespace: session.app.namespace
    });

    return {
      artifacts: {
        intents: result.intents,
        recipes: result.recipes || []
      },
      suggestions: result.suggestions || []
    };
  }

  /**
   * Process Step 4: Outputs & Views
   * Generates: uiConfig for recipes
   */
  async processOutputsStep(session, nlsInput) {
    if (!this.artifactGenerator) {
      throw new Error('ArtifactGenerator not initialized');
    }

    const result = await this.artifactGenerator.generateOutputs(nlsInput, {
      motif: session.artifacts.motif,
      dataMapping: session.artifacts.dataMapping,
      intents: session.artifacts.intents,
      recipes: session.artifacts.recipes,
      namespace: session.app.namespace
    });

    // Merge uiConfigs into existing recipes
    const updatedRecipes = session.artifacts.recipes.map(recipe => {
      const uiConfig = result.uiConfigs.find(ui => ui.recipeId === recipe.id);
      if (uiConfig) {
        return { ...recipe, output: { ...recipe.output, uiConfig: uiConfig.config } };
      }
      return recipe;
    });

    return {
      artifacts: {
        recipes: updatedRecipes,
        uiConfigs: result.uiConfigs
      },
      suggestions: result.suggestions || []
    };
  }

  /**
   * Advance to next step
   */
  async nextStep(sessionId) {
    const session = await this.getSession(sessionId);

    if (session.currentStep >= this.steps.length) {
      throw new Error('Already at final step');
    }

    session.currentStep++;
    session.updatedAt = new Date().toISOString();

    await this.persistSession(session);

    return {
      currentStep: this.steps[session.currentStep - 1],
      stepNumber: session.currentStep,
      totalSteps: this.steps.length
    };
  }

  /**
   * Go back to previous step
   */
  async previousStep(sessionId) {
    const session = await this.getSession(sessionId);

    if (session.currentStep <= 1) {
      throw new Error('Already at first step');
    }

    session.currentStep--;
    session.updatedAt = new Date().toISOString();

    await this.persistSession(session);

    return {
      currentStep: this.steps[session.currentStep - 1],
      stepNumber: session.currentStep,
      totalSteps: this.steps.length
    };
  }

  /**
   * Validate generated artifacts
   */
  async validate(sessionId) {
    const session = await this.getSession(sessionId);

    const errors = [];
    const warnings = [];

    // Check required artifacts exist
    if (!session.artifacts.motif) {
      errors.push({ code: 'MISSING_MOTIF', message: 'App definition (motif) is required' });
    }

    if (!session.artifacts.intents || session.artifacts.intents.intents?.length === 0) {
      errors.push({ code: 'MISSING_INTENTS', message: 'At least one user question (intent) is required' });
    }

    if (!session.artifacts.recipes || session.artifacts.recipes.length === 0) {
      errors.push({ code: 'MISSING_RECIPES', message: 'At least one recipe is required' });
    }

    // Validate motif structure
    if (session.artifacts.motif) {
      if (!session.artifacts.motif.appId) {
        errors.push({ code: 'INVALID_MOTIF', message: 'App ID is required in motif' });
      }
      if (!session.artifacts.motif.name) {
        errors.push({ code: 'INVALID_MOTIF', message: 'App name is required in motif' });
      }
    }

    // Validate intents reference valid recipes
    if (session.artifacts.intents?.intents && session.artifacts.recipes) {
      const recipeIds = new Set(session.artifacts.recipes.map(r => r.id));
      for (const intent of session.artifacts.intents.intents) {
        if (intent.recipe && !recipeIds.has(intent.recipe)) {
          warnings.push({
            code: 'ORPHAN_INTENT',
            message: `Intent "${intent.id}" references non-existent recipe "${intent.recipe}"`
          });
        }

        // Validate modeRecipes if defined (for intent mode routing)
        if (intent.modeRecipes) {
          for (const [mode, modeRecipeId] of Object.entries(intent.modeRecipes)) {
            // Validate mode is valid
            if (!this.validIntentModes.includes(mode)) {
              warnings.push({
                code: 'INVALID_INTENT_MODE',
                message: `Intent "${intent.id}" has invalid mode "${mode}". Valid modes: ${this.validIntentModes.join(', ')}`
              });
            }
            // Validate mode-specific recipe exists
            if (!recipeIds.has(modeRecipeId)) {
              warnings.push({
                code: 'ORPHAN_MODE_RECIPE',
                message: `Intent "${intent.id}" mode "${mode}" references non-existent recipe "${modeRecipeId}"`
              });
            }
          }
        }
      }
    }

    // Validate data mappings if Salesforce platform
    if (session.artifacts.dataMapping?.platform === 'salesforce') {
      // Check for standard object references that should work
      const validObjects = ['Account', 'Contact', 'Lead', 'Opportunity', 'Case', 'Task', 'Event'];
      for (const entity of session.artifacts.dataMapping.entities || []) {
        if (entity.mappedObject && !entity.mappedObject.endsWith('__c') && !validObjects.includes(entity.mappedObject)) {
          warnings.push({
            code: 'UNKNOWN_OBJECT',
            message: `Entity "${entity.name}" maps to unknown object "${entity.mappedObject}"`
          });
        }
      }
    }

    session.validation = {
      passed: errors.length === 0,
      errors,
      warnings,
      validatedAt: new Date().toISOString()
    };

    await this.persistSession(session);

    return session.validation;
  }

  /**
   * Test the app in sandbox mode
   */
  async testInSandbox(sessionId, query) {
    const session = await this.getSession(sessionId);

    if (!this.sandbox) {
      throw new Error('Sandbox not initialized');
    }

    // Create temporary app context
    const appContext = {
      motif: session.artifacts.motif,
      intents: session.artifacts.intents,
      recipes: session.artifacts.recipes,
      dataMapping: session.artifacts.dataMapping
    };

    // Execute query in sandbox
    const result = await this.sandbox.executeQuery(query, appContext, {
      userId: session.userId,
      sessionId: session.id
    });

    return result;
  }

  /**
   * Deploy the app to registry
   */
  async deploy(sessionId) {
    const session = await this.getSession(sessionId);

    // Validate first
    const validation = await this.validate(sessionId);
    if (!validation.passed) {
      throw new Error(`Validation failed: ${validation.errors.map(e => e.message).join(', ')}`);
    }

    if (!this.registry) {
      throw new Error('Registry not initialized');
    }

    // Deploy to registry
    const deployment = await this.registry.deployApp({
      appId: session.app.appId,
      name: session.app.name,
      namespace: session.app.namespace,
      motif: session.artifacts.motif,
      intents: session.artifacts.intents,
      recipes: session.artifacts.recipes,
      dataMapping: session.artifacts.dataMapping,
      userId: session.userId,
      organizationId: session.organizationId
    });

    // Update session status
    session.status = 'deployed';
    session.deployment = deployment;
    session.updatedAt = new Date().toISOString();

    await this.persistSession(session);

    this.logger.info(`Deployed ISV app: ${session.app.appId}`);

    return deployment;
  }

  /**
   * Get all guide step definitions
   */
  getStepDefinitions() {
    return this.steps;
  }

  /**
   * Get step by number
   */
  getStepByNumber(stepNumber) {
    return this.steps[stepNumber - 1] || null;
  }

  /**
   * Persist session to cache
   */
  async persistSession(session) {
    this.sessions.set(session.id, session);

    if (this.cache) {
      await this.cache.set(`isv:session:${session.id}`, JSON.stringify(session), 86400);
    }
  }

  /**
   * List sessions for a user
   */
  async listSessions(userId, options = {}) {
    const sessions = [];

    for (const [id, session] of this.sessions) {
      if (session.userId === userId) {
        sessions.push({
          id: session.id,
          appName: session.app.name,
          appId: session.app.appId,
          currentStep: session.currentStep,
          status: session.status,
          createdAt: session.createdAt,
          updatedAt: session.updatedAt
        });
      }
    }

    // Sort by updatedAt descending
    sessions.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

    return sessions;
  }

  /**
   * Delete a session
   */
  async deleteSession(sessionId, userId) {
    const session = await this.getSession(sessionId);

    if (session.userId !== userId) {
      throw new Error('Not authorized to delete this session');
    }

    this.sessions.delete(sessionId);

    if (this.cache) {
      await this.cache.del(`isv:session:${sessionId}`);
    }

    return { deleted: true };
  }

  // ===========================================
  // INTENT MODE SUPPORT
  // ===========================================

  /**
   * Set target intent modes for the app being built
   * This determines which org types the app will support with specialized behavior
   *
   * @param {string} sessionId - Session ID
   * @param {string[]} modes - Array of intent modes: 'default', 'homogeneous', 'heterogeneous', 'acquisition'
   * @returns {object} Updated intent mode config
   */
  async setTargetIntentModes(sessionId, modes) {
    const session = await this.getSession(sessionId);

    // Validate modes
    const invalidModes = modes.filter(m => !this.validIntentModes.includes(m));
    if (invalidModes.length > 0) {
      throw new Error(`Invalid intent modes: ${invalidModes.join(', ')}. Valid modes: ${this.validIntentModes.join(', ')}`);
    }

    // Ensure 'default' is always included
    if (!modes.includes('default')) {
      modes.unshift('default');
    }

    session.intentModeConfig.targetModes = modes;
    session.updatedAt = new Date().toISOString();

    await this.persistSession(session);

    this.logger.info(`Set target intent modes for session ${sessionId}: ${modes.join(', ')}`);

    return {
      targetModes: session.intentModeConfig.targetModes,
      modeDescriptions: {
        default: 'Standard single-org or homogeneous customer',
        homogeneous: 'Regional splits (US, EU, APAC) - same domain, cross-org patterns',
        heterogeneous: 'Business domain splits (Sales vs Service) - different KPIs',
        acquisition: 'Acquired company with legacy metadata conventions'
      }
    };
  }

  /**
   * Get current intent mode configuration
   *
   * @param {string} sessionId - Session ID
   * @returns {object} Intent mode config
   */
  async getIntentModeConfig(sessionId) {
    const session = await this.getSession(sessionId);
    return session.intentModeConfig;
  }

  /**
   * Add a mode-specific recipe for an intent
   * Creates a recipe variant that will be used when the org is in the specified intent mode
   *
   * @param {string} sessionId - Session ID
   * @param {string} intentId - Intent ID (e.g., 'myapp:summary')
   * @param {string} mode - Intent mode ('homogeneous', 'heterogeneous', 'acquisition')
   * @param {object} recipeSpec - Recipe specification or modifications
   * @returns {object} Created recipe info
   */
  async addModeSpecificRecipe(sessionId, intentId, mode, recipeSpec) {
    const session = await this.getSession(sessionId);

    // Validate mode
    if (!this.validIntentModes.includes(mode)) {
      throw new Error(`Invalid intent mode: ${mode}. Valid modes: ${this.validIntentModes.join(', ')}`);
    }

    if (mode === 'default') {
      throw new Error('Cannot add mode-specific recipe for "default" mode - use the standard recipe instead');
    }

    // Find the intent
    const intent = session.artifacts.intents?.intents?.find(i => i.id === intentId);
    if (!intent) {
      throw new Error(`Intent not found: ${intentId}`);
    }

    // Find the base recipe
    const baseRecipe = session.artifacts.recipes.find(r => r.id === intent.recipe);
    if (!baseRecipe) {
      throw new Error(`Base recipe not found for intent: ${intentId}`);
    }

    // Create mode-specific recipe ID
    const modeRecipeId = `${intent.recipe}-${mode}`;

    // Check if recipe already exists
    const existingRecipe = session.artifacts.recipes.find(r => r.id === modeRecipeId);
    if (existingRecipe) {
      // Update existing recipe
      Object.assign(existingRecipe, recipeSpec, { id: modeRecipeId });
    } else {
      // Create new recipe based on base recipe with modifications
      const modeRecipe = {
        ...baseRecipe,
        ...recipeSpec,
        id: modeRecipeId,
        name: `${baseRecipe.name} (${mode} mode)`,
        description: recipeSpec.description || `${baseRecipe.description} - ${mode} org variant`
      };
      session.artifacts.recipes.push(modeRecipe);
    }

    // Add modeRecipes to intent if not exists
    if (!intent.modeRecipes) {
      intent.modeRecipes = {};
    }
    intent.modeRecipes[mode] = modeRecipeId;

    // Track in session config
    if (!session.intentModeConfig.modeSpecificRecipes[intentId]) {
      session.intentModeConfig.modeSpecificRecipes[intentId] = {};
    }
    session.intentModeConfig.modeSpecificRecipes[intentId][mode] = modeRecipeId;

    session.updatedAt = new Date().toISOString();
    await this.persistSession(session);

    this.logger.info(`Added mode-specific recipe: ${intentId} -> ${mode} -> ${modeRecipeId}`);

    return {
      intentId,
      mode,
      recipeId: modeRecipeId,
      intent: intent,
      message: `Created ${mode} variant for ${intentId}`
    };
  }

  /**
   * Get available intent modes with descriptions
   */
  getAvailableIntentModes() {
    return {
      modes: this.validIntentModes,
      descriptions: {
        default: 'Standard single-org or homogeneous customer - uses default recipes',
        homogeneous: 'Regional splits (US, EU, APAC) - enables cross-org pattern detection',
        heterogeneous: 'Business domain splits (Sales vs Service) - uses domain-specific recipes with different KPIs',
        acquisition: 'Acquired company - uses legacy-aware recipes with metadata mapping support'
      },
      usage: 'Set target modes with setTargetIntentModes(), then add mode-specific recipes with addModeSpecificRecipe()'
    };
  }
}

// Singleton instance
let instance = null;

export function getISVGuideService() {
  if (!instance) {
    instance = new ISVGuideService();
  }
  return instance;
}

export default ISVGuideService;
