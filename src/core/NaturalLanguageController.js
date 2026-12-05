// src/core/NaturalLanguageController.js
// Natural Language Control Layer - Translates human language to system actions
// Integrates with existing AI services for intelligent command processing

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import { QueryExecutor } from './QueryExecutor.js';

export class NaturalLanguageController {
  constructor(orchestrator, enhancedPromptService, contextIntelligence) {
    this.logger = new Logger('NaturalLanguageController');
    this.orchestrator = orchestrator;
    this.promptService = enhancedPromptService;
    this.contextIntelligence = contextIntelligence;
    this.queryExecutor = new QueryExecutor(orchestrator);
    
    // Command patterns and their mappings
    this.commandPatterns = new Map();
    this.intentClassifier = new Map();
    this.conversationContext = new Map(); // Track conversation state per user
    
    this.setupBuiltinCommands();
    this.setupIntentRecognition();
  }

  /**
   * Setup built-in natural language commands
   */
  setupBuiltinCommands() {
    // Analysis Commands
    this.registerCommand({
      patterns: [
        /show me why (.*) is slow/i,
        /analyze performance of (.*)/i,
        /why is (.*) taking so long/i
      ],
      intent: 'analyze_performance',
      handler: this.analyzePerformance.bind(this),
      description: 'Analyze performance issues'
    });

    // Optimization Commands
    this.registerCommand({
      patterns: [
        /optimize (.*) workflow/i,
        /make (.*) faster/i,
        /improve (.*) performance/i
      ],
      intent: 'optimize_workflow',
      handler: this.optimizeWorkflow.bind(this),
      description: 'Optimize workflows'
    });

    // Status & Monitoring
    this.registerCommand({
      patterns: [
        /what changed (.*)/i,
        /show recent changes/i,
        /what('s| is) new/i
      ],
      intent: 'show_changes',
      handler: this.showChanges.bind(this),
      description: 'Show recent changes'
    });

    // Fix & Repair
    this.registerCommand({
      patterns: [
        /fix (.*) workflow/i,
        /repair (.*)/i,
        /resolve (.*) issue/i
      ],
      intent: 'fix_issue',
      handler: this.fixIssue.bind(this),
      description: 'Fix identified issues'
    });

    // Cost Analysis
    this.registerCommand({
      patterns: [
        /how much are we spending on (.*)/i,
        /show (.*) costs/i,
        /analyze (.*) expenses/i
      ],
      intent: 'cost_analysis',
      handler: this.analyzeCosts.bind(this),
      description: 'Analyze costs and spending'
    });

    // Predictive Queries
    this.registerCommand({
      patterns: [
        /predict (.*) for next (.*)/i,
        /forecast (.*)/i,
        /what will (.*) look like/i
      ],
      intent: 'predict',
      handler: this.predictMetrics.bind(this),
      description: 'Predict future metrics'
    });

    // Services & System Info
    this.registerCommand({
      patterns: [
        /what services are available/i,
        /list.*services/i,
        /show.*services/i,
        /tell me.*services/i,
        /available.*services/i
      ],
      intent: 'list_services',
      handler: this.listServices.bind(this),
      description: 'List available services'
    });

    // System Status
    this.registerCommand({
      patterns: [
        /show system status/i,
        /system status/i,
        /status/i,
        /health/i,
        /show.*status/i
      ],
      intent: 'system_status',
      handler: this.showSystemStatus.bind(this),
      description: 'Show system health and status'
    });

    // General Help
    this.registerCommand({
      patterns: [
        /help/i,
        /what can you do/i,
        /show commands/i
      ],
      intent: 'help',
      handler: this.showHelp.bind(this),
      description: 'Show available commands'
    });
  }

  /**
   * Setup intent recognition for complex queries
   */
  setupIntentRecognition() {
    // Intent keywords mapped to categories
    this.intentClassifier.set('analyze', ['slow', 'performance', 'issue', 'problem', 'bottleneck']);
    this.intentClassifier.set('optimize', ['improve', 'faster', 'better', 'enhance', 'boost']);
    this.intentClassifier.set('fix', ['broken', 'error', 'fail', 'issue', 'problem']);
    this.intentClassifier.set('monitor', ['watch', 'track', 'alert', 'notify']);
    this.intentClassifier.set('report', ['show', 'display', 'summary', 'stats']);
  }

  /**
   * Main entry point for Claudet - Cache-first intelligent analysis
   */
  async processNaturalLanguage(input, context = {}) {
    const startTime = Date.now();
    
    try {
      // Debug: Log what context we received
      this.logger.info('🚀 processNaturalLanguage called with input', {
        input,
        inputType: typeof input,
        hasServiceCache: !!context.serviceCache,
        hasSessionCache: !!context.sessionCache,
        hasMetadataCache: !!context.metadataCache,
        businessService: context.businessService,
        contextKeys: Object.keys(context)
      });
      
      // STEP 1: Analyze what type of question this is
      const questionType = this.analyzeQuestionType(input);
      this.logger.info('🔍 Claudet question type analysis RESULT', {
        input,
        inputLower: input.toLowerCase(),
        questionType,
        hasWorkflowAndRules: input.toLowerCase().includes('workflow') && input.toLowerCase().includes('rules')
      });
      
      // STEP 2: Try to answer from cache data first (like Claude analyzing provided code)
      const cacheResponse = await this.analyzeFromCache(input, questionType, context);
      
      this.logger.info('🔍 Cache response result', {
        canAnswer: cacheResponse.canAnswer,
        reason: cacheResponse.reason,
        hasResponse: !!cacheResponse.response,
        questionType
      });
      
      if (cacheResponse.canAnswer) {
        // We can answer directly from cache analysis - no LLM needed!
        const processingTime = Date.now() - startTime;
        this.logger.info(`Claudet answered from cache analysis in ${processingTime}ms`, {
          questionType,
          dataSource: 'cache'
        });
        
        return {
          success: true,
          response: cacheResponse.response,
          questionType,
          dataSource: 'cache',
          processingTime,
          suggestions: cacheResponse.suggestions
        };
      }
      
      // STEP 3: For complex reasoning questions, use LLM with cache context
      if (questionType === 'complex_analysis' || questionType === 'optimization') {
        const llmResponse = await this.reasonWithLLM(input, context, cacheResponse.analysisContext);
        
        const processingTime = Date.now() - startTime;
        this.logger.info(`Claudet used LLM for complex reasoning in ${processingTime}ms`, {
          questionType,
          dataSource: 'llm_reasoning'
        });
        
        return {
          success: true,
          response: llmResponse.response,
          questionType,
          dataSource: 'llm_reasoning', 
          processingTime,
          suggestions: llmResponse.suggestions
        };
      }
      
      // STEP 4: Fallback for unrecognized questions
      return {
        success: true,
        response: "I'd be happy to help! I can analyze your workflow data, provide summaries, identify optimization opportunities, and answer questions about your Salesforce automation. What would you like to explore?",
        questionType: 'general',
        suggestions: [
          "How many workflow rules do we have?",
          "Which objects have the most automation?", 
          "What optimization opportunities exist?"
        ]
      };
      
    } catch (error) {
      this.logger.error('Claudet processing failed', error);
      return {
        success: false,
        response: "I encountered an issue analyzing your request. Please try rephrasing your question.",
        suggestions: ['Try asking about workflow counts or summaries']
      };
    }
  }

  /**
   * Analyze what type of question this is (like Claude categorizing requests)
   */
  analyzeQuestionType(input) {
    const inputLower = input.toLowerCase();
    
    // Debug logging to see what's happening
    this.logger.info('🔍 analyzeQuestionType called', {
      input,
      inputLower,
      includesSummary: inputLower.includes('summary'),
      includesCount: inputLower.includes('count'),
      includesTotal: inputLower.includes('total'),
      includesHowMany: inputLower.includes('how many'),
      includesWorkflow: inputLower.includes('workflow'),
      includesRules: inputLower.includes('rules')
    });
    
    // ALL queries go to AI decision system - no hardcoded classification
    return 'ai_decision';
  }

  /**
   * Analyze from cache data first (like Claude analyzing provided code/context)
   */
  async analyzeFromCache(input, questionType, context) {
    const { serviceCache, sessionCache, metadataCache } = context;
    
    // Debug cache analysis
    this.logger.debug('Claudet cache analysis', {
      questionType,
      hasServiceCache: !!serviceCache,
      serviceCacheKeys: serviceCache ? Object.keys(serviceCache) : [],
      serviceCacheData: serviceCache
    });
    
    // If no service cache, we can't answer data questions
    if (!serviceCache && (questionType === 'data_query' || questionType === 'object_analysis' || questionType === 'summary')) {
      this.logger.debug('No service cache available for data question');
      return {
        canAnswer: false,
        reason: 'no_cache_data'
      };
    }
    
    try {
      switch (questionType) {
        case 'ai_decision':
          return this.answerDataQuery(input, serviceCache, sessionCache, context);
          
        default:
          return {
            canAnswer: false,
            analysisContext: { serviceCache, sessionCache, metadataCache }
          };
      }
    } catch (error) {
      this.logger.warn('Cache analysis failed', { questionType, error: error.message });
      return {
        canAnswer: false,
        reason: 'analysis_error'
      };
    }
  }

  /**
   * Answer data queries with 3-level routing:
   * 1. Slash commands → direct handler (no LLM)
   * 2. Simple patterns → cache-first with ArangoDB fallback (no LLM)
   * 3. Complex queries → LLM decision system
   */
  async answerDataQuery(input, serviceCache, sessionCache, context = {}) {
    const orgId = context.orgId;
    const inputLower = input.toLowerCase().trim();

    try {
      this.logger.info('🔍 NL Query Router', { input, orgId });

      // ============================================================
      // LEVEL 1: SLASH COMMANDS (No LLM - Direct Handlers)
      // ============================================================
      if (input.startsWith('/')) {
        this.logger.info('🎯 Slash command detected - routing directly');
        return await this.handleSlashCommand(input, context);
      }

      // ============================================================
      // LEVEL 2: SIMPLE PATTERNS (No LLM - Cache First)
      // ============================================================
      const simplePattern = this.matchSimplePattern(inputLower);
      if (simplePattern) {
        this.logger.info('📊 Simple pattern matched - using cache-first approach', { pattern: simplePattern.type });
        return await this.executeSimpleQuery(simplePattern, orgId);
      }

      // ============================================================
      // LEVEL 2.5: METADATA ANALYTICS INTENT/RECIPE SYSTEM
      // Route natural language through intent matching before LLM fallback
      // ============================================================
      try {
        this.logger.info('🎯 Trying MetadataAnalytics Intent/Recipe routing for natural language');
        const { getMetadataAnalytics } = await import('../services/metadata-analytics/index.js');
        const metadataAnalytics = getMetadataAnalytics();

        if (!metadataAnalytics.initialized) {
          await metadataAnalytics.initialize({
            orchestrator: this.orchestrator,
            cache: this.orchestrator?.cache,  // Use CacheManager directly (has get/set/getJSON/setJSON)
            llmService: this.orchestrator?.llmService || this.orchestrator?.services?.llmService
          });
        }

        const result = await metadataAnalytics.processQuery({
          query: input,
          orgId: context.orgId,
          userId: context.userId,
          context: context
        });

        // Only return if we got a meaningful match (not fallback/LLM tier 3)
        if (result.success && result.intent?.tier !== '3') {
          this.logger.info('✅ MetadataAnalytics matched intent', {
            intent: result.intent?.id,
            tier: result.intent?.tier,
            recipe: result.result?.recipe
          });

          const formattedResponse = this.formatRecipeResponse(result);
          return {
            canAnswer: true,
            response: formattedResponse,
            suggestions: result.result?.output?.suggestions?.map(s => s.label || s.intent) || [],
            data: result.result?.data,
            uiConfig: result.result?.output?.uiConfig
          };
        }
      } catch (maError) {
        this.logger.warn('MetadataAnalytics routing failed, falling back to LLM', { error: maError.message });
      }

      // ============================================================
      // LEVEL 3: COMPLEX QUERIES (Use LLM Decision System)
      // ============================================================
      this.logger.info('🤖 Complex query - using LLM decision system');
      return await this.executeLLMDecisionQuery(input, context);

    } catch (error) {
      this.logger.error('❌ Data query failed', {
        error: error.message,
        stack: error.stack,
        input,
        orgId
      });

      return {
        canAnswer: false,
        response: `I encountered an error: ${error.message}`,
        suggestions: [
          "Try asking a simpler question",
          "Use /help to see available commands"
        ]
      };
    }
  }

  /**
   * LEVEL 1: Handle slash commands - Route through MetadataAnalytics Intent/Recipe system
   */
  async handleSlashCommand(input, context) {
    const parts = input.slice(1).split(' ');
    const command = parts[0].toLowerCase();
    const args = parts.slice(1).join(' ');

    this.logger.info('⚡ Executing slash command via Intent/Recipe system', { command, args, input });

    // Special local handlers that don't need Intent/Recipe system
    const localHandlers = {
      'status': () => this.showSystemStatus(input, [], context),
    };

    const localHandler = localHandlers[command];
    if (localHandler) {
      const result = await localHandler();
      return {
        canAnswer: true,
        response: typeof result === 'string' ? result : result.response,
        suggestions: result.suggestions || []
      };
    }

    // Route ALL other slash commands through MetadataAnalytics Intent/Recipe system
    try {
      const { getMetadataAnalytics } = await import('../services/metadata-analytics/index.js');
      const metadataAnalytics = getMetadataAnalytics();

      // Ensure initialized
      if (!metadataAnalytics.initialized) {
        await metadataAnalytics.initialize({
          orchestrator: this.orchestrator,
          cache: this.orchestrator?.cache,  // Use CacheManager directly (has get/set/getJSON/setJSON)
          llmService: this.orchestrator?.llmService || this.orchestrator?.services?.llmService
        });
      }

      // Process through Intent/Recipe system (input already has the slash)
      const result = await metadataAnalytics.processQuery({
        query: input,  // Pass full input including slash command
        orgId: context.orgId,
        userId: context.userId,
        context: context
      });

      this.logger.info('✅ Slash command routed through Intent/Recipe system', {
        success: result.success,
        recipe: result.result?.recipe,
        intent: result.intent?.id
      });

      if (result.success) {
        // Format the response from recipe output
        const formattedResponse = this.formatRecipeResponse(result);
        return {
          canAnswer: true,
          response: formattedResponse,
          suggestions: result.result?.output?.suggestions?.map(s => s.label || s.intent) || [],
          data: result.result?.data,
          uiConfig: result.result?.output?.uiConfig
        };
      } else {
        return {
          canAnswer: false,
          response: result.error || `Command /${command} failed`,
          suggestions: ['/help', '/workflows', '/debt', '/apex']
        };
      }
    } catch (error) {
      this.logger.error('❌ Slash command routing failed', { error: error.message, command });
      return {
        canAnswer: false,
        response: `Error executing /${command}: ${error.message}`,
        suggestions: ['/help', '/workflows', '/debt']
      };
    }
  }

  /**
   * Format recipe output for chat display
   */
  formatRecipeResponse(result) {
    const data = result.result?.data || {};
    const recipe = result.result?.recipe || 'unknown';
    const uiConfig = result.result?.output?.uiConfig || {};

    let response = '';

    // Add title if available
    if (uiConfig.title) {
      response += `**${uiConfig.title}**\n\n`;
    }

    // Handle different recipe types
    if (recipe === 'workflow-summary') {
      const stats = data.stats || {};
      response += `**Overview:**\n`;
      response += `- Total Workflows: ${stats.totalWorkflows || 0}\n`;
      response += `- Active: ${stats.activeWorkflows || 0}\n`;
      response += `- Objects Covered: ${stats.uniqueObjects || 0}\n`;

      if (data.byObject && typeof data.byObject === 'object') {
        response += `\n**By Object:**\n`;
        Object.entries(data.byObject).slice(0, 5).forEach(([obj, info]) => {
          response += `- ${obj}: ${info.count || 0} workflows\n`;
        });
      }
    } else if (recipe === 'apex-code-quality') {
      response += `**Apex Classes:** ${data.classCount || 0}\n`;
      response += `**Apex Triggers:** ${data.triggerCount || 0}\n`;
      response += `**Test Classes:** ${data.testClassCount || 0}\n`;
      response += `**Quality Issues:** ${data.totalIssues || 0}\n`;

      if (data.issuesBySeverity) {
        response += `\n**By Severity:** `;
        response += Object.entries(data.issuesBySeverity).map(([sev, cnt]) => `${sev}: ${cnt}`).join(', ');
      }
    } else if (recipe === 'debt-summary') {
      const stats = data.stats || data;
      response += `**Technical Debt Score:** ${stats.overallScore || stats.debtScore || 'N/A'}\n`;
      response += `**Total Issues:** ${stats.totalIssues || 0}\n`;
      if (stats.brittleComponents) response += `**Brittle Components:** ${stats.brittleComponents}\n`;
      if (stats.fieldSprawl) response += `**Field Sprawl:** ${stats.fieldSprawl}\n`;
    } else if (recipe === 'show-help') {
      response += 'Available commands:\n\n';
      if (data.commands && Array.isArray(data.commands)) {
        data.commands.forEach(cmd => {
          const trigger = cmd.triggers?.[0] || cmd.id || 'unknown';
          response += `**${trigger}** - ${cmd.description || 'No description'}\n`;
        });
      } else {
        response += '/workflows, /apex, /debt, /security, /profiles, /help\n';
      }
    } else if (recipe === 'profile-summary') {
      response += `**Profiles:** ${data.profileCount || data.profiles?.length || 0}\n`;
      response += `**Permission Sets:** ${data.permissionSetCount || data.permissionSets?.length || 0}\n`;
      if (data.customProfiles) response += `**Custom Profiles:** ${data.customProfiles}\n`;
      if (data.stats) {
        response += `\n**Statistics:**\n`;
        Object.entries(data.stats).forEach(([key, val]) => {
          if (typeof val !== 'object') response += `- ${key}: ${val}\n`;
        });
      }
    } else if (recipe === 'automation-summary') {
      response += `**Workflow Rules:** ${data.workflowCount || 0}\n`;
      response += `**Flows:** ${data.flowCount || 0}\n`;
      response += `**Process Builders:** ${data.processBuilderCount || 0}\n`;
      response += `**Apex Triggers:** ${data.triggerCount || 0}\n`;
    } else if (recipe === 'label-mismatch') {
      response += `**Total Fields Analyzed:** ${data.totalFields || 0}\n`;
      response += `**Mismatched Labels:** ${data.mismatchCount || 0}\n`;
      if (data.byObject && Array.isArray(data.byObject)) {
        response += `\n**By Object (Top 5):**\n`;
        data.byObject.slice(0, 5).forEach(obj => {
          response += `- ${obj.objectName || obj._id}: ${obj.count} mismatches\n`;
        });
      }
    } else if (recipe === 'connected-apps') {
      response += `**Connected Apps:** ${data.totalConnectedApps || data.connectedApps?.length || 0}\n`;
      response += `**Named Credentials:** ${data.totalNamedCredentials || data.namedCredentials?.length || 0}\n`;
      response += `**External Data Sources:** ${data.totalExternalDataSources || data.externalDataSources?.length || 0}\n`;
    } else if (recipe === 'coupling-analysis') {
      response += `**High Coupling Fields:** ${data.highCouplingCount || data.hotspots?.length || 0}\n`;
      if (data.hotspots && Array.isArray(data.hotspots)) {
        response += `\n**Top Hotspots:**\n`;
        data.hotspots.slice(0, 5).forEach(h => {
          response += `- ${h.field || h.name}: ${h.dependencyCount || h.connections} dependencies\n`;
        });
      }
    } else if (recipe === 'validation-rules-summary') {
      response += `**Total Validation Rules:** ${data.totalRules || data.rules?.length || 0}\n`;
      response += `**Active Rules:** ${data.activeRules || 0}\n`;
      if (data.byObject) {
        response += `\n**By Object:**\n`;
        Object.entries(data.byObject).slice(0, 5).forEach(([obj, count]) => {
          response += `- ${obj}: ${count} rules\n`;
        });
      }
    } else if (recipe === 'object-inventory') {
      response += `**Total Objects:** ${data.totalObjects || data.objects?.length || 0}\n`;
      response += `**Custom Objects:** ${data.customCount || 0}\n`;
      response += `**Standard Objects:** ${data.standardCount || 0}\n`;
    } else if (recipe === 'field-inventory') {
      response += `**Object:** ${data.object || 'Unknown'}\n`;
      response += `**Total Fields:** ${data.stats?.totalFields || data.fields?.length || 0}\n`;
      if (data.stats?.customFields) response += `**Custom Fields:** ${data.stats.customFields}\n`;
    } else {
      // Generic formatting for other recipes
      if (typeof data === 'object') {
        Object.entries(data).slice(0, 10).forEach(([key, value]) => {
          if (typeof value !== 'object' && typeof value !== 'function') {
            response += `**${key}:** ${value}\n`;
          }
        });
      } else {
        response += String(data);
      }
    }

    return response || 'Command executed successfully.';
  }

  /**
   * Handle /debt-summary command
   */
  async handleDebtSummary(orgId) {
    const techDebtService = this.orchestrator.technicalDebtAnalysisService;
    if (!techDebtService) {
      return {
        response: 'Technical debt analysis service not available.',
        suggestions: ['Try asking about metadata instead']
      };
    }

    const summary = await techDebtService.analyzeTechnicalDebt(orgId);
    return {
      response: `**Technical Debt Summary:**\nOverall Score: ${summary.overallScore}/100\nBrittle Components: ${summary.brittleComponents}\nField Sprawl: ${summary.fieldSprawl}\nOrphaned Fields: ${summary.orphanedFields}`,
      suggestions: [
        'Show me brittle components',
        'Which objects have field sprawl?',
        'Show me orphaned fields'
      ]
    };
  }

  /**
   * LEVEL 2: Match simple query patterns (no LLM needed)
   */
  matchSimplePattern(inputLower) {
    // Pattern: "How many custom objects?"
    if (inputLower.match(/how many.*custom.*object/i) || inputLower.match(/count.*custom.*object/i)) {
      return {
        type: 'custom_object_count',
        cacheKey: 'metadata:summary',
        cacheField: 'customObjectCount',
        arangoCollection: 'metadata_objects',
        arangoQuery: 'FOR obj IN metadata_objects FILTER obj.orgId == @orgId FILTER obj.custom == true COLLECT WITH COUNT INTO count RETURN count',
        responseTemplate: '**Custom Objects:** {count}\n\nYour org has {count} custom objects defined in the metadata.',
        suggestions: [
          'Which objects have field sprawl?',
          'Show me object health metrics',
          'How many fields are there?'
        ]
      };
    }

    // Pattern: "How many objects?"
    if (inputLower.match(/how many.*object/i) || inputLower.match(/count.*object/i)) {
      return {
        type: 'total_object_count',
        cacheKey: 'metadata:summary',
        cacheField: 'totalObjectCount',
        arangoCollection: 'metadata_objects',
        arangoQuery: 'FOR obj IN metadata_objects FILTER obj.orgId == @orgId COLLECT WITH COUNT INTO count RETURN count',
        responseTemplate: '**Total Objects:** {count}\n\nYour org has {count} objects (standard + custom) in the metadata graph.',
        suggestions: [
          'How many custom objects are there?',
          'Which objects have the most fields?',
          'Show me object health summary'
        ]
      };
    }

    // Pattern: "How many fields?"
    if (inputLower.match(/how many.*field/i) || inputLower.match(/count.*field/i)) {
      return {
        type: 'total_field_count',
        cacheKey: 'metadata:summary',
        cacheField: 'totalFieldCount',
        arangoCollection: 'metadata_fields',
        arangoQuery: 'FOR field IN metadata_fields FILTER field.orgId == @orgId COLLECT WITH COUNT INTO count RETURN count',
        responseTemplate: '**Total Fields:** {count}\n\nYour org has {count} total fields across all objects.',
        suggestions: [
          'How many formula fields?',
          'Which objects have the most fields?',
          '/fields <object> to see fields on a specific object'
        ]
      };
    }

    // Pattern: "How many formula fields?"
    if (inputLower.match(/how many.*formula/i) || inputLower.match(/count.*formula/i)) {
      return {
        type: 'formula_field_count',
        cacheKey: 'metadata:summary',
        cacheField: 'formulaFieldCount',
        arangoCollection: 'metadata_fields',
        arangoQuery: 'FOR field IN metadata_fields FILTER field.orgId == @orgId FILTER field.type == "formula" COLLECT WITH COUNT INTO count RETURN count',
        responseTemplate: '**Formula Fields:** {count}\n\nYour org has {count} formula fields defined.',
        suggestions: [
          '/formula-depth <field> to check formula complexity',
          'Show me complex formulas',
          'Which formulas have high coupling?'
        ]
      };
    }

    // Pattern: "Which objects have field sprawl?" or "Show me field sprawl"
    if (inputLower.match(/field sprawl|objects.*100.*field|objects.*many field/i)) {
      return {
        type: 'field_sprawl',
        havenApiEndpoint: '/api/technical-debt/field-sprawl',
        params: {}
      };
    }

    // Pattern: "Show me brittle components" or "What components are brittle?"
    if (inputLower.match(/brittle|dangerous.*component|high.*coupling.*complex/i)) {
      return {
        type: 'brittle_components',
        havenApiEndpoint: '/api/technical-debt/brittle-components',
        params: {}
      };
    }

    // Pattern: "Show me orphaned fields" or "Which fields are orphaned?"
    if (inputLower.match(/orphan.*field|unused.*field|dead.*field/i)) {
      return {
        type: 'orphaned_fields',
        havenApiEndpoint: '/api/technical-debt/orphaned-fields',
        params: { maxResults: 50 }
      };
    }

    // Pattern: "Show me complex formulas" or "Which formulas are complex?"
    if (inputLower.match(/complex.*formula|formula.*complex|deep.*formula/i)) {
      return {
        type: 'complex_formulas',
        havenApiEndpoint: '/api/technical-debt/complex-formulas',
        params: { minComplexity: 3 }
      };
    }

    return null; // No simple pattern matched
  }

  /**
   * Execute simple query with cache-first, ArangoDB fallback, or Haven API
   */
  async executeSimpleQuery(pattern, orgId) {
    try {
      // Check if this is a Haven API call pattern
      if (pattern.havenApiEndpoint) {
        return await this.executeHavenApiQuery(pattern, orgId);
      }

      // Otherwise, it's a cache/ArangoDB query
      let count = null;

      // STEP 1: Try cache first
      const cacheService = this.orchestrator.cacheService;
      if (cacheService) {
        const cacheKey = `${pattern.cacheKey}:${orgId}`;
        const cachedData = await cacheService.get(cacheKey);

        if (cachedData && cachedData[pattern.cacheField] !== undefined) {
          count = cachedData[pattern.cacheField];
          this.logger.info('✅ Cache hit!', { cacheKey, field: pattern.cacheField, count });
        } else {
          this.logger.info('❌ Cache miss', { cacheKey, field: pattern.cacheField });
        }
      }

      // STEP 2: Fallback to ArangoDB
      if (count === null) {
        const metadataGraph = this.orchestrator.metadataGraph;
        if (metadataGraph && metadataGraph.db) {
          const db = metadataGraph.db;
          const cursor = await db.query(pattern.arangoQuery, { orgId });
          count = await cursor.next();
          this.logger.info('✅ ArangoDB fallback succeeded', { count });
        }
      }

      // STEP 3: Format response
      const response = pattern.responseTemplate.replace(/{count}/g, count || 0);

      return {
        canAnswer: true,
        response,
        suggestions: pattern.suggestions
      };

    } catch (error) {
      this.logger.error('Simple query execution failed', {
        error: error.message,
        pattern: pattern.type
      });

      return {
        canAnswer: false,
        response: `Failed to execute query: ${error.message}`,
        suggestions: ['Try asking a different question', '/help']
      };
    }
  }

  /**
   * Execute Haven API query (technical debt endpoints)
   */
  async executeHavenApiQuery(pattern, orgId) {
    try {
      const { havenApiEndpoint, params } = pattern;

      this.logger.info('🔍 Calling Haven API', { endpoint: havenApiEndpoint, params });

      const techDebtService = this.orchestrator.technicalDebtAnalysisService;
      if (!techDebtService) {
        return {
          canAnswer: false,
          response: 'Technical debt analysis service not available.',
          suggestions: ['Try asking about basic metadata counts instead']
        };
      }

      // Route to appropriate method
      let data;
      switch (havenApiEndpoint) {
        case '/api/technical-debt/field-sprawl':
          data = await techDebtService.analyzeFieldSprawl(orgId, params);
          break;
        case '/api/technical-debt/brittle-components':
          data = await techDebtService.findBrittleComponents(orgId, params);
          break;
        case '/api/technical-debt/orphaned-fields':
          data = await techDebtService.findOrphanedFields(orgId, params.maxResults || 50);
          break;
        case '/api/technical-debt/complex-formulas':
          data = await techDebtService.analyzeComplexFormulas(orgId, params.minComplexity || 3);
          break;
        default:
          throw new Error(`Unknown Haven API endpoint: ${havenApiEndpoint}`);
      }

      // Format response based on data type
      const response = this.formatHavenApiResponse(pattern.type, data);

      return {
        canAnswer: true,
        response,
        suggestions: this.getHavenApiSuggestions(pattern.type)
      };

    } catch (error) {
      this.logger.error('Haven API query failed', {
        error: error.message,
        pattern: pattern.type
      });

      return {
        canAnswer: false,
        response: `Technical debt query failed: ${error.message}`,
        suggestions: ['Try /debt-summary for overall analysis', 'Ask about basic metadata counts']
      };
    }
  }

  /**
   * Format Haven API response
   */
  formatHavenApiResponse(queryType, data) {
    switch (queryType) {
      case 'field_sprawl':
        if (!data || data.length === 0) {
          return '✅ **No Field Sprawl Detected**\n\nNone of your objects have excessive field counts (100+).';
        }
        let response = `**Field Sprawl Analysis:**\n\n`;
        data.slice(0, 10).forEach((item, i) => {
          response += `${i + 1}. **${item.object}** - ${item.customFieldCount} custom fields (Risk: ${item.riskScore}/10)\n`;
        });
        if (data.length > 10) {
          response += `\n...and ${data.length - 10} more objects`;
        }
        return response;

      case 'brittle_components':
        if (!data || data.length === 0) {
          return '✅ **No Brittle Components Found**\n\nYour metadata has healthy coupling levels.';
        }
        response = `**Brittle Components (High Coupling + Complexity):**\n\n`;
        data.slice(0, 10).forEach((item, i) => {
          response += `${i + 1}. **${item.component}** - ${item.inboundCount} dependencies, depth ${item.dependencyDepth} (Risk: ${item.riskScore}/10)\n`;
        });
        if (data.length > 10) {
          response += `\n...and ${data.length - 10} more components`;
        }
        return response;

      case 'orphaned_fields':
        if (!data || data.length === 0) {
          return '✅ **No Orphaned Fields Found**\n\nAll fields have automation references.';
        }
        response = `**Orphaned Fields (No Automation References):**\n⚠️ Manual validation required\n\n`;
        data.slice(0, 10).forEach((item, i) => {
          response += `${i + 1}. **${item.component}** on ${item.parentObject}\n`;
        });
        if (data.length > 10) {
          response += `\n...and ${data.length - 10} more fields`;
        }
        return response;

      case 'complex_formulas':
        if (!data || data.length === 0) {
          return '✅ **No Complex Formulas Found**\n\nYour formulas have manageable dependency depths.';
        }
        response = `**Complex Formula Fields:**\n\n`;
        data.slice(0, 10).forEach((item, i) => {
          response += `${i + 1}. **${item.component}** - Depth ${item.dependencyDepth}, ${item.totalDependencies} dependencies (Risk: ${item.riskScore}/10)\n`;
        });
        if (data.length > 10) {
          response += `\n...and ${data.length - 10} more formulas`;
        }
        return response;

      default:
        return JSON.stringify(data, null, 2);
    }
  }

  /**
   * Get suggestions for Haven API queries
   */
  getHavenApiSuggestions(queryType) {
    const suggestions = {
      field_sprawl: [
        'Show me brittle components',
        'Which fields are orphaned?',
        '/debt-summary for full analysis'
      ],
      brittle_components: [
        'Show me complex formulas',
        'Which objects have field sprawl?',
        'How many custom objects?'
      ],
      orphaned_fields: [
        'Show me complex formulas',
        'Which objects have field sprawl?',
        'How many fields are there?'
      ],
      complex_formulas: [
        'Show me brittle components',
        'Which fields are orphaned?',
        '/debt-summary'
      ]
    };

    return suggestions[queryType] || ['Try /help for more options'];
  }

  /**
   * LEVEL 3: Execute complex query using LLM Router + specialized prompts
   */
  async executeLLMDecisionQuery(input, context) {
    const orgId = context.orgId;

    try {
      // STEP 1: Call LLM Router to get routing decision
      this.logger.info('🧭 Calling LLM Router', { input });

      const routerPrompt = await this.promptService.getPrompt('nl_query_router', {
        question: input,
        context: {
          orgId,
          userId: context.userId,
          sessionId: context.sessionId,
          conversationHistory: context.history || []
        }
      });

      const routerResult = await this.orchestrator.processRequest({
        action: 'llm/invoke',
        orgId,
        userId: context.userId,
        body: {
          systemPrompt: 'You are a query router. Return ONLY valid JSON.',
          userPrompt: routerPrompt.prompt,
          temperature: 0.1,
          maxTokens: 4000  // Increased from 1500 to handle large routing prompts
        }
      });

      // STEP 2: Parse router decision
      let routing;
      try {
        const responseText = routerResult.data?.response || routerResult.response || '';
        routing = JSON.parse(responseText);
        this.logger.info('✅ Router decision', {
          intentType: routing.intentType,
          nextPrompt: routing.nextPrompt,
          dataToFetch: routing.dataToFetch
        });
      } catch (parseError) {
        this.logger.error('❌ Failed to parse router JSON', {
          error: parseError.message,
          rawResponse: routerResult.data?.response || routerResult.response
        });
        return {
          canAnswer: false,
          response: `I had trouble routing your question. Error: ${parseError.message}`,
          suggestions: ["Try rephrasing your question", "/help"]
        };
      }

      // STEP 3: Handle cannot_answer
      if (routing.intentType === 'cannot_answer') {
        return {
          canAnswer: false,
          response: routing.responseSchema?.message || "I cannot answer that question with the available data.",
          suggestions: routing.responseSchema?.suggestedQuestions?.map(q => q.label) || ["/help"]
        };
      }

      // STEP 4: Fetch required data
      let fetchedData = {};
      if (routing.dataToFetch && routing.dataToFetch.length > 0) {
        this.logger.info('📦 Fetching required data', { dataToFetch: routing.dataToFetch });
        fetchedData = await this.fetchRequiredData(routing.dataToFetch, orgId);
      }

      // STEP 5: Load specialized prompt and call LLM
      const specializedPrompt = await this.promptService.getPrompt(routing.nextPrompt.replace('.md', ''), {
        question: input,
        data: fetchedData,
        context: routing.context,
        uiConfig: routing.uiConfig,
        responseSchema: routing.responseSchema
      });

      const finalResult = await this.orchestrator.processRequest({
        action: 'llm/invoke',
        orgId,
        userId: context.userId,
        body: {
          systemPrompt: `You must return JSON matching this schema: ${JSON.stringify(routing.responseSchema)}`,
          userPrompt: specializedPrompt.prompt,
          temperature: 0.3,
          maxTokens: 2000
        }
      });

      // STEP 6: Parse final response
      let finalResponse;
      try {
        const responseText = finalResult.data?.response || finalResult.response || '';
        finalResponse = JSON.parse(responseText);
        this.logger.info('✅ Final response generated', { hasData: !!finalResponse });
      } catch (parseError) {
        // If JSON parsing fails, return as text
        this.logger.warn('⚠️  Response not JSON, returning as text', { error: parseError.message });
        finalResponse = {
          response: finalResult.data?.response || finalResult.response,
          nextSteps: []
        };
      }

      // STEP 7: Return UI-ready response
      return {
        canAnswer: true,
        response: finalResponse.response || JSON.stringify(finalResponse, null, 2),
        suggestions: finalResponse.nextSteps?.map(s => s.label) || [],
        uiConfig: routing.uiConfig,
        data: finalResponse
      };

    } catch (error) {
      this.logger.error('❌ LLM decision query failed', {
        error: error.message,
        stack: error.stack,
        input,
        orgId
      });

      return {
        canAnswer: false,
        response: `I encountered an error: ${error.message}`,
        suggestions: [
          "Try asking a simpler question",
          "Use /help to see available commands"
        ]
      };
    }
  }

  /**
   * Fetch required data for specialized prompts
   */
  async fetchRequiredData(dataToFetch, orgId) {
    const data = {};
    const techDebtService = this.orchestrator.technicalDebtAnalysisService;

    for (const dataType of dataToFetch) {
      try {
        switch (dataType) {
          case 'field_sprawl':
            data.field_sprawl = await techDebtService.analyzeFieldSprawl(orgId);
            break;
          case 'brittle_components':
            data.brittle_components = await techDebtService.findBrittleComponents(orgId);
            break;
          case 'orphaned_fields':
            data.orphaned_fields = await techDebtService.findOrphanedFields(orgId, 50);
            break;
          case 'complex_formulas':
            data.complex_formulas = await techDebtService.analyzeComplexFormulas(orgId, 3);
            break;
          case 'object_counts':
            const cacheService = this.orchestrator.cacheService;
            const metadataSummary = await cacheService.get(`metadata:summary:${orgId}`);
            data.object_counts = metadataSummary || {};
            break;
          case 'field_counts':
            const cacheSvc = this.orchestrator.cacheService;
            const metadata = await cacheSvc.get(`metadata:summary:${orgId}`);
            data.field_counts = metadata || {};
            break;
          default:
            this.logger.warn(`Unknown data type: ${dataType}`);
        }
      } catch (error) {
        this.logger.error(`Failed to fetch ${dataType}`, { error: error.message });
        data[dataType] = null;
      }
    }

    return data;
  }


  /**
   * Analyze object-related questions using AI to analyze cache JSON dynamically
   */
  async analyzeObjectData(input, serviceCache) {
    try {
      // Ensure we have object breakdown data
      if (!serviceCache.objectBreakdown && serviceCache.rawRules) {
        serviceCache.objectBreakdown = this.buildObjectBreakdown(serviceCache.rawRules);
      }

      // Use AI to analyze object data and user question
      const aiResult = await this.orchestrator.processRequest({
        action: 'llm/invoke',
        body: {
          prompt: `You are analyzing cached workflow data to answer questions about Salesforce objects and their automation.

CACHED DATA:
${JSON.stringify(serviceCache, null, 2)}

USER QUESTION: "${input}"

Your task: Analyze the object breakdown data and provide a detailed answer about objects and their workflow rules. Be conversational and helpful like Claudet.

Response format (JSON):
{
  "canAnswer": true/false,
  "response": "Detailed answer with **bold** formatting and object names. Include specific numbers and insights.",
  "suggestions": ["follow-up question 1", "follow-up question 2", "follow-up question 3"]
}

Focus on objects, their rule counts, complexity, active/inactive status, and actionable insights.
If you can't answer from the available data, set canAnswer to false.`,
          context: {
            useOptimization: true,
            requireDomainCompliance: true,
            cacheFirst: true
          }
        }
      });

      // Parse AI response
      let parsedResult;
      try {
        parsedResult = JSON.parse(aiResult.response);
      } catch (parseError) {
        parsedResult = {
          canAnswer: true,
          response: aiResult.response || "I can help analyze your workflow objects.",
          suggestions: [
            "Which objects have the most rules?",
            "Show me object automation breakdown", 
            "What objects have inactive rules?"
          ]
        };
      }

      return parsedResult;
      
    } catch (error) {
      this.logger.warn('AI object analysis failed', { error: error.message });
      return {
        canAnswer: false,
        reason: 'ai_analysis_error'
      };
    }
  }

  /**
   * Legacy object analysis methods (kept for chainable helpers)
   */
  _legacyAnalyzeObjectData(input, serviceCache) {
    const inputLower = input.toLowerCase();
    
    if (inputLower.match(/which objects.*most.*actions|objects.*most.*complex|complex.*objects/)) {
      return this.getTopObjectsByActions(serviceCache);
    }
    
    if (inputLower.match(/objects.*have.*rules?|what objects|covered objects/)) {
      return this.getObjectList(serviceCache);
    }
    
    if (inputLower.match(/objects.*inactive.*rules?|inactive.*by.*object/)) {
      return this.getObjectsWithInactiveRules(serviceCache);
    }
    
    return {
      canAnswer: false,
      reason: 'unrecognized_object_query'
    };
  }

  /**
   * Chainable helper: Build object breakdown from rules data
   */
  buildObjectBreakdown(rules) {
    return this.chain(rules)
      .groupBy('tableEnumOrId')
      .mapValues((objectRules) => ({
        totalRules: objectRules.length,
        activeRules: objectRules.filter(r => r.active === true).length,
        inactiveRules: objectRules.filter(r => r.active !== true).length,
        totalActions: objectRules.reduce((sum, r) => sum + (r.actions?.length || 0), 0),
        avgActionsPerRule: Math.round((objectRules.reduce((sum, r) => sum + (r.actions?.length || 0), 0) / objectRules.length) * 10) / 10,
        rules: objectRules
      }))
      .value();
  }

  /**
   * Get objects with most workflow rules
   */
  getTopObjectsByRules(serviceCache) {
    const objectBreakdown = serviceCache.objectBreakdown || this.buildObjectBreakdown(serviceCache.rawRules || []);
    
    const topObjects = this.chain(objectBreakdown)
      .toPairs()
      .sortBy(([, data]) => -data.totalRules)
      .take(5)
      .map(([objectName, data]) => ({
        object: this.formatObjectName(objectName),
        totalRules: data.totalRules,
        activeRules: data.activeRules,
        inactiveRules: data.inactiveRules
      }))
      .value();
    
    if (topObjects.length === 0) {
      return {
        canAnswer: true,
        response: "I couldn't find detailed object breakdown information in the current cache.",
        suggestions: ["Try refreshing the workflow data", "Ask for a workflow summary instead"]
      };
    }
    
    let response = `**Objects with Most Workflow Rules:**\n\n`;
    topObjects.forEach((obj, index) => {
      response += `${index + 1}. **${obj.object}** - ${obj.totalRules} rules (${obj.activeRules} active, ${obj.inactiveRules} inactive)\n`;
    });
    
    const insight = topObjects[0].totalRules > 20 
      ? `${topObjects[0].object} has significantly more automation than other objects - consider reviewing for optimization opportunities.`
      : "Your workflow rules are well-distributed across objects.";
      
    response += `\n💡 **Insight:** ${insight}`;
    
    return {
      canAnswer: true,
      response,
      suggestions: [
        "Which objects have the most complex rules?",
        "Show me objects with inactive rules",
        "Analyze automation distribution patterns"
      ]
    };
  }

  /**
   * Get objects with most actions (complexity)
   */
  getTopObjectsByActions(serviceCache) {
    const objectBreakdown = serviceCache.objectBreakdown || this.buildObjectBreakdown(serviceCache.rawRules || []);
    
    const topObjects = this.chain(objectBreakdown)
      .toPairs()
      .sortBy(([, data]) => -data.totalActions)
      .take(5)
      .map(([objectName, data]) => ({
        object: this.formatObjectName(objectName),
        totalActions: data.totalActions,
        totalRules: data.totalRules,
        avgActionsPerRule: data.avgActionsPerRule
      }))
      .value();
    
    if (topObjects.length === 0) {
      return {
        canAnswer: true,
        response: "I couldn't find detailed action breakdown information in the current cache.",
        suggestions: ["Try asking for rule counts instead", "Request a workflow summary"]
      };
    }
    
    let response = `**Most Complex Objects (by total actions):**\n\n`;
    topObjects.forEach((obj, index) => {
      response += `${index + 1}. **${obj.object}** - ${obj.totalActions} actions across ${obj.totalRules} rules (${obj.avgActionsPerRule} avg per rule)\n`;
    });
    
    const insight = topObjects[0].avgActionsPerRule > 3
      ? `${topObjects[0].object} has complex rules averaging ${topObjects[0].avgActionsPerRule} actions per rule - great candidate for Flow conversion.`
      : "Your workflow rules have reasonable complexity levels.";
      
    response += `\n💡 **Insight:** ${insight}`;
    
    return {
      canAnswer: true,
      response,
      suggestions: [
        "Which specific rules are most complex?",
        "Show me Flow conversion opportunities",
        "Analyze rule complexity patterns"
      ]
    };
  }

  /**
   * Get list of all objects with rules
   */
  getObjectList(serviceCache) {
    const objectBreakdown = serviceCache.objectBreakdown || this.buildObjectBreakdown(serviceCache.rawRules || []);
    
    const objectList = this.chain(objectBreakdown)
      .toPairs()
      .sortBy(([, data]) => -data.totalRules)
      .map(([objectName, data]) => ({
        object: this.formatObjectName(objectName),
        totalRules: data.totalRules,
        activeRules: data.activeRules
      }))
      .value();
    
    if (objectList.length === 0) {
      return {
        canAnswer: true,
        response: "I couldn't find object information in the current cache.",
        suggestions: ["Try refreshing the workflow data"]
      };
    }
    
    let response = `**${objectList.length} Objects with Workflow Rules:**\n\n`;
    objectList.forEach(obj => {
      response += `• **${obj.object}** - ${obj.totalRules} rules (${obj.activeRules} active)\n`;
    });
    
    response += `\n📊 **Coverage:** ${objectList.length} objects have automation, with ${serviceCache.totalRules} total rules.`;
    
    return {
      canAnswer: true,
      response,
      suggestions: [
        "Which objects have the most rules?",
        "Show me objects with complex automation",
        "Are there any objects that need more automation?"
      ]
    };
  }

  /**
   * Get objects with inactive rules
   */
  getObjectsWithInactiveRules(serviceCache) {
    const objectBreakdown = serviceCache.objectBreakdown || this.buildObjectBreakdown(serviceCache.rawRules || []);
    
    const objectsWithInactive = this.chain(objectBreakdown)
      .toPairs()
      .filter(([, data]) => data.inactiveRules > 0)
      .sortBy(([, data]) => -data.inactiveRules)
      .map(([objectName, data]) => ({
        object: this.formatObjectName(objectName),
        inactiveRules: data.inactiveRules,
        totalRules: data.totalRules,
        inactivePercentage: Math.round((data.inactiveRules / data.totalRules) * 100)
      }))
      .value();
    
    if (objectsWithInactive.length === 0) {
      return {
        canAnswer: true,
        response: "🎉 **Great news!** All your workflow rules are active across all objects. No cleanup needed!",
        suggestions: [
          "Show me the most automated objects",
          "Analyze active rule performance",
          "What optimization opportunities exist?"
        ]
      };
    }
    
    let response = `**${objectsWithInactive.length} Objects with Inactive Rules:**\n\n`;
    objectsWithInactive.forEach(obj => {
      response += `• **${obj.object}** - ${obj.inactiveRules} inactive out of ${obj.totalRules} total (${obj.inactivePercentage}%)\n`;
    });
    
    const totalInactive = objectsWithInactive.reduce((sum, obj) => sum + obj.inactiveRules, 0);
    response += `\n🧹 **Cleanup Opportunity:** ${totalInactive} inactive rules across ${objectsWithInactive.length} objects could be reviewed for removal.`;
    
    return {
      canAnswer: true,
      response,
      suggestions: [
        "Should I help you analyze what these inactive rules do?",
        "Show me the specific inactive rule details",
        "What's the impact of removing inactive rules?"
      ]
    };
  }

  /**
   * Format Salesforce object names for display
   */
  formatObjectName(objectName) {
    if (!objectName) return 'Unknown Object';
    
    // Handle standard objects
    const standardObjects = {
      'Account': 'Account',
      'Contact': 'Contact', 
      'Lead': 'Lead',
      'Opportunity': 'Opportunity',
      'Case': 'Case',
      'Task': 'Task',
      'Event': 'Event'
    };
    
    if (standardObjects[objectName]) {
      return standardObjects[objectName];
    }
    
    // Handle custom objects (ending with __c)
    if (objectName.endsWith('__c')) {
      return objectName.replace(/_/g, ' ').replace(/ c$/, '').replace(/\b\w/g, l => l.toUpperCase());
    }
    
    // Default formatting
    return objectName.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  }

  /**
   * Chainable helper functions (recipe pattern)
   */
  chain(data) {
    return new ChainableHelper(data);
  }

  /**
   * Add intelligent insights to responses (like Claude providing context)
   */
  addInsight(serviceCache) {
    if (serviceCache.totalRules > 200) {
      return "That's quite a substantial automation setup! You might want to consider analyzing for optimization opportunities.";
    }
    if (serviceCache.totalRules > 100) {
      return "You have a robust workflow automation system in place.";
    }
    if (serviceCache.totalRules < 20) {
      return "You have room to expand your workflow automation if needed.";
    }
    return "Your workflow automation looks well-established.";
  }

  /**
   * Generate summary from cache data
   */
  generateSummary(serviceCache, sessionCache) {
    const avgActionsPerRule = Math.round(serviceCache.totalActions / serviceCache.totalRules * 10) / 10;
    
    return {
      canAnswer: true,
      response: `## Workflow Automation Summary\n\n**📊 Overview:**\n- **${serviceCache.totalRules}** total workflow rules (${serviceCache.activeRules} active, ${serviceCache.inactiveRules} inactive)\n- **${serviceCache.objectsCount}** objects covered\n- **${serviceCache.totalActions}** total actions (${avgActionsPerRule} avg per rule)\n\n**🎯 Status:** ${serviceCache.inactiveRules === 0 ? 'All rules are active and running' : `${serviceCache.inactiveRules} inactive rules may need attention`}\n\n**💡 Insight:** ${this.addInsight(serviceCache)}`,
      suggestions: [
        "Which objects have the most complex automation?",
        "Show me optimization opportunities", 
        "Analyze workflow performance patterns"
      ]
    };
  }

  /**
   * Generate help response
   */
  generateHelpResponse(context) {
    return {
      canAnswer: true,
      response: `Hi! I'm **Claudet**, your intelligent Salesforce assistant. I can help you with:\n\n**📈 Workflow Analysis:**\n- Count and summarize your workflow rules\n- Identify which objects have the most automation\n- Show breakdowns by active/inactive status\n\n**🔍 Optimization:**\n- Identify improvement opportunities\n- Suggest performance enhancements\n- Recommend best practices\n\n**💾 Data Access:**\n- I have access to your workflow data${context.serviceCache ? ` (${context.serviceCache.totalRules} rules)` : ''}\n- Session history and preferences\n- Comprehensive org insights (coming soon)\n\nWhat would you like to explore?`,
      suggestions: [
        "How many workflow rules do we have?",
        "Show me a workflow summary",
        "What optimization opportunities exist?"
      ]
    };
  }

  /**
   * Get three-level cache data for Claudet
   */
  async getThreeLevelCacheData(businessService, orgId, userId, context) {
    const cacheData = {
      sessionCache: null,
      serviceCache: null, 
      metadataCache: null
    };

    try {
      // 1. Session Context Cache
      cacheData.sessionCache = await this.getSessionCache(userId, context);

      // 2. Business Service Cache  
      cacheData.serviceCache = await this.getServiceCache(businessService, orgId);

      // 3. Metadata API Cache (Future implementation)
      cacheData.metadataCache = await this.getMetadataCache(orgId);

      return cacheData;
      
    } catch (error) {
      this.logger.warn('Failed to get three-level cache data', { businessService, orgId, error: error.message });
      return cacheData; // Return partial data
    }
  }

  /**
   * Get session-level cache data
   */
  async getSessionCache(userId, context) {
    try {
      const sessionKey = `session_context:${userId}`;
      if (this.orchestrator.redisClient) {
        const cached = await this.orchestrator.redisClient.get(sessionKey);
        if (cached) {
          const sessionData = JSON.parse(cached);
          return {
            conversationCount: sessionData.conversations?.length || 0,
            userInterests: sessionData.interests || [],
            recentTopics: sessionData.recentTopics || [],
            lastInteraction: sessionData.lastInteraction
          };
        }
      }
      
      // Return default for new session
      return {
        conversationCount: 0,
        userInterests: [],
        recentTopics: [],
        isFirstInteraction: true
      };
      
    } catch (error) {
      this.logger.warn('Failed to get session cache', { userId, error: error.message });
      return null;
    }
  }

  /**
   * Get business service specific cache data
   */
  async getServiceCache(businessService, orgId) {
    if (!businessService || !orgId) {
      return null;
    }

    try {
      if (businessService === 'WorkflowOrchestrationService') {
        // Try to get cached workflow data
        const cacheKey = `workflow_aggregated_data:${orgId}`;
        if (this.orchestrator.redisClient) {
          const cached = await this.orchestrator.redisClient.get(cacheKey);
          if (cached) {
            return JSON.parse(cached);
          }
        }
        
        // If no cache, get basic workflow data
        if (this.orchestrator.workflowDiscoveryService) {
          const rules = await this.orchestrator.workflowDiscoveryService.getAllWorkflowRules(orgId);
          const activeRules = rules.filter(r => r.active === true);
          
          // Build object breakdown for advanced analysis
          const objectBreakdown = this.chain(rules)
            .groupBy('tableEnumOrId')
            .mapValues((objectRules) => ({
              totalRules: objectRules.length,
              activeRules: objectRules.filter(r => r.active === true).length,
              inactiveRules: objectRules.filter(r => r.active !== true).length,
              totalActions: objectRules.reduce((sum, r) => sum + (r.actions?.length || 0), 0),
              avgActionsPerRule: Math.round((objectRules.reduce((sum, r) => sum + (r.actions?.length || 0), 0) / objectRules.length) * 10) / 10,
              rules: objectRules
            }))
            .value();
          
          return {
            totalRules: rules.length,
            activeRules: activeRules.length,
            inactiveRules: rules.length - activeRules.length,
            objectsCount: [...new Set(rules.map(r => r.tableEnumOrId))].length,
            totalActions: rules.reduce((sum, r) => sum + (r.actions?.length || 0), 0),
            objectBreakdown,
            rawRules: rules,
            lastUpdated: new Date().toISOString()
          };
        }
      }
      
      // Add other service types as needed
      return null;
      
    } catch (error) {
      this.logger.warn('Failed to get service cache', { businessService, orgId, error: error.message });
      return null;
    }
  }

  /**
   * Get comprehensive metadata cache (Future implementation)
   */
  async getMetadataCache(orgId) {
    try {
      const metadataKey = `org_metadata:${orgId}`;
      if (this.orchestrator.redisClient) {
        const cached = await this.orchestrator.redisClient.get(metadataKey);
        if (cached) {
          return JSON.parse(cached);
        }
      }
      
      // Future: Full metadata ingestion and caching
      // This will be the comprehensive org metadata cache
      return null;
      
    } catch (error) {
      this.logger.warn('Failed to get metadata cache', { orgId, error: error.message });
      return null;
    }
  }

  /**
   * Generate generic error response
   */
  getGenericErrorResponse(error) {
    return `I encountered an issue processing your request. Please try rephrasing your question or check if you've selected the appropriate business service. Error: ${error.message}`;
  }

  /**
   * Enrich context using existing AI services
   */
  async enrichContext(input, context) {
    if (!this.contextIntelligence) {
      return context;
    }

    const enrichedRequest = await this.contextIntelligence.enrichRequestWithContext({
      action: 'nl_command',
      input,
      context
    });

    return {
      ...context,
      ...enrichedRequest.enrichedContext,
      tokensSaved: enrichedRequest.tokensSaved || 0
    };
  }

  /**
   * Classify user intent using pattern matching and AI
   */
  async classifyIntent(input, context) {
    // First try pattern matching for known commands
    for (const [commandKey, command] of this.commandPatterns) {
      for (const pattern of command.patterns) {
        const match = input.match(pattern);
        if (match) {
          return {
            type: command.intent,
            confidence: 0.95,
            matches: match.slice(1),
            handler: command.handler
          };
        }
      }
    }

    // Fall back to AI classification for complex queries
    const aiIntent = await this.classifyWithAI(input, context);
    return aiIntent;
  }

  /**
   * Use AI to classify complex intents
   */
  async classifyWithAI(input, context) {
    if (!this.promptService) {
      return {
        type: 'unknown',
        confidence: 0,
        handler: this.handleUnknownIntent.bind(this)
      };
    }

    // Use enhanced prompt service for classification
    const classificationPrompt = await this.promptService.getPrompt('nl_intent_classification', {
      userInput: input,
      context,
      availableIntents: Array.from(this.commandPatterns.values()).map(cmd => ({
        intent: cmd.intent,
        description: cmd.description
      }))
    });

    // Call LLM for intent classification
    try {
      const classificationResult = await this.orchestrator.processRequest({
        action: 'llm/invoke',
        orgId: context.orgId,
        userId: context.userId,
        body: {
          systemPrompt: 'You are an intent classifier. Return ONLY valid JSON with fields: intent, confidence',
          userPrompt: classificationPrompt.prompt,
          temperature: 0.1,
          maxTokens: 500
        }
      });

      const parsed = JSON.parse(classificationResult.data?.response || classificationResult.response || '{}');
      return {
        type: parsed.intent || 'unknown',
        confidence: parsed.confidence || 0.5,
        handler: this.getHandlerForIntent(parsed.intent)
      };
    } catch (error) {
      this.logger.error('Intent classification failed', { error: error.message });
      return {
        type: 'unknown',
        confidence: 0,
        handler: this.handleUnknownIntent.bind(this)
      };
    }
  }

  /**
   * Route command to appropriate handler
   */
  async routeCommand(intent, input, context) {
    if (intent.handler) {
      return await intent.handler(input, intent.matches || [], context);
    }
    
    return await this.handleUnknownIntent(input, context);
  }

  // Command Handlers

  async analyzePerformance(input, matches, context) {
    const target = matches[0] || 'system';
    
    // Use orchestrator to analyze performance
    const result = await this.orchestrator.processRequest({
      action: 'analyze/performance',
      target,
      orgId: context.orgId,
      depth: 'detailed'
    });

    return {
      type: 'performance_analysis',
      target,
      metrics: result.metrics,
      issues: result.issues,
      recommendations: result.recommendations
    };
  }

  async optimizeWorkflow(input, matches, context) {
    const workflowName = matches[0] || 'all';
    
    // Use workflow optimization AI
    if (this.orchestrator.workflowOptimizationAI) {
      const optimization = await this.orchestrator.workflowOptimizationAI.analyzeWorkflowsForOptimization(
        context.orgId,
        { workflowFilter: workflowName }
      );
      
      return {
        type: 'workflow_optimization',
        workflow: workflowName,
        optimizations: optimization,
        expectedImprovement: optimization.summary?.predictedPerformanceGain
      };
    }
    
    return {
      type: 'workflow_optimization',
      workflow: workflowName,
      message: 'Optimization service not available'
    };
  }

  async showChanges(input, matches, context) {
    const timeRange = matches[0] || 'last 24 hours';
    
    const changes = await this.orchestrator.processRequest({
      action: 'audit/changes',
      timeRange,
      orgId: context.orgId
    });

    return {
      type: 'change_report',
      timeRange,
      changes: changes.changes || [],
      summary: changes.summary
    };
  }

  async fixIssue(input, matches, context) {
    const issue = matches[0];
    
    // Analyze issue first
    const analysis = await this.orchestrator.processRequest({
      action: 'diagnose/issue',
      description: issue,
      orgId: context.orgId
    });

    // Attempt auto-fix if confidence is high
    if (analysis.confidence > 0.8 && analysis.fixAvailable) {
      const fixResult = await this.orchestrator.processRequest({
        action: 'apply/fix',
        issueId: analysis.issueId,
        fix: analysis.recommendedFix
      });
      
      return {
        type: 'issue_fixed',
        issue,
        fix: fixResult,
        status: 'resolved'
      };
    }

    return {
      type: 'issue_analysis',
      issue,
      analysis,
      requiresManualIntervention: true
    };
  }

  async analyzeCosts(input, matches, context) {
    const target = matches[0] || 'salesforce';
    
    const costs = await this.orchestrator.processRequest({
      action: 'analyze/costs',
      target,
      orgId: context.orgId,
      timeRange: 'last 30 days'
    });

    return {
      type: 'cost_analysis',
      target,
      totalCost: costs.total,
      breakdown: costs.breakdown,
      savingsOpportunities: costs.opportunities
    };
  }

  async predictMetrics(input, matches, context) {
    const metric = matches[0];
    const timeframe = matches[1] || 'month';
    
    const prediction = await this.orchestrator.processRequest({
      action: 'predict/metrics',
      metric,
      timeframe,
      orgId: context.orgId
    });

    return {
      type: 'prediction',
      metric,
      timeframe,
      prediction: prediction.value,
      confidence: prediction.confidence,
      factors: prediction.factors
    };
  }

  async showSystemStatus(input, matches, context) {
    try {
      // Get real system status without making complex MCP calls
      let response = "System Status Report:\n\n";
      
      // Check if core orchestrator services exist
      const services = [];
      if (this.orchestrator.contextIntelligenceService) services.push("Context Intelligence Service");
      if (this.orchestrator.intelligentCacheService) services.push("Intelligent Cache Service");
      if (this.orchestrator.enhancedPromptService) services.push("Enhanced Prompt Service");
      if (this.orchestrator.promptExecutionTracker) services.push("Prompt Execution Tracker");
      if (this.orchestrator.workflowOptimizationAI) services.push("Workflow Optimization AI");
      if (this.orchestrator.naturalLanguageController) services.push("Natural Language Controller");
      
      response += `✅ Overall Status: System is operational\n`;
      response += `✅ Active Services: ${services.length} core services running\n\n`;
      
      response += "Core Services:\n";
      services.forEach(service => {
        response += `• ${service} - Active\n`;
      });
      
      response += `\nLast checked: ${new Date().toLocaleString()}\n`;
      response += `\nYou can ask me about performance, workflows, or specific services.`;
      
      return response;
      
    } catch (error) {
      this.logger.error('Error getting system status:', error);
      return `System Status: I can see the Natural Language Controller is working (that's me!), but I encountered an error getting detailed status: ${error.message}. The system appears to be operational since you can talk to me.`;
    }
  }

  async listServices(input, matches, context) {
    try {
      // Get services directly from the orchestrator - avoid problematic MCP calls
      const services = [];
      if (this.orchestrator.contextIntelligenceService) services.push("Context Intelligence Service");
      if (this.orchestrator.intelligentCacheService) services.push("Intelligent Cache Service");
      if (this.orchestrator.enhancedPromptService) services.push("Enhanced Prompt Service");
      if (this.orchestrator.promptExecutionTracker) services.push("Prompt Execution Tracker");
      if (this.orchestrator.workflowOptimizationAI) services.push("Workflow Optimization AI");
      if (this.orchestrator.naturalLanguageController) services.push("Natural Language Controller");

      let response = `Available Services (${services.length} active):\n\n`;
      
      services.forEach(serviceName => {
        response += `✅ ${serviceName} - Active and operational\n`;
      });
      
      response += `\nAll services are running properly. You can ask me about system performance, workflows, or specific service functionality.`;
      
      return response;

    } catch (error) {
      this.logger.error('Error getting service list:', error);
      return `I encountered an error getting the service list: ${error.message}. However, I can tell you that the core Servient services should be running, including Enhanced Prompt Service, Context Intelligence, and Workflow Orchestration.`;
    }
  }

  async showHelp(input, matches, context) {
    const commands = Array.from(this.commandPatterns.values());

    let response = `I can help you with these commands:\n\n`;
    
    commands.forEach(cmd => {
      response += `**${cmd.description}**\n`;
      response += `Examples: "${cmd.patterns[0].toString().replace(/[/\\i]/g, '').replace(/\.\*/g, 'workflows')}"`;
      if (cmd.patterns.length > 1) {
        response += `, "${cmd.patterns[1].toString().replace(/[/\\i]/g, '').replace(/\.\*/g, 'performance')}"`;
      }
      response += `\n\n`;
    });
    
    response += `You can also ask questions in plain English, and I'll do my best to understand. Try asking about system status, performance, or workflows!`;

    return response;
  }

  async handleUnknownIntent(input, context) {
    try {
      // Use enhanced prompt service for Salesforce domain-specific responses
      const domainPrompt = await this.promptService.getPrompt('nl_salesforce_domain', {
        userInput: input,
        businessService: context.businessService,
        orgId: context.orgId,
        domain: 'salesforce_business_automation'
      });

      // Call LLM with domain-specific prompt
      const llmResult = await this.orchestrator.processRequest({
        action: 'llm/invoke',
        orgId: context.orgId,
        userId: context.userId,
        body: {
          systemPrompt: 'You are a Salesforce domain expert. Provide helpful, accurate responses about Salesforce automation.',
          userPrompt: domainPrompt.prompt,
          temperature: 0.7,
          maxTokens: 1000
        }
      });

      const responseText = llmResult.data?.response || llmResult.response || '';
      if (responseText) {
        return responseText;
      }

      // Fallback to domain-specific conversational handling
      return this.handleSalesforceDomainQuery(input, context);

    } catch (error) {
      this.logger.error('Error in domain-specific NL processing:', error);
      return this.handleSalesforceDomainQuery(input, context);
    }
  }

  async handleSalesforceDomainQuery(input, context) {
    const lowerInput = input.toLowerCase();
    
    // Salesforce domain guardrails - only respond to business/platform questions
    if (this.isOutsideDomain(lowerInput)) {
      return `I'm focused on helping with Salesforce and business automation questions. I can assist with workflows, processes, system performance, and platform management. Please ask about something related to your Salesforce org or business operations.`;
    }

    // Check if question is for a different business service
    const serviceRecommendation = await this.getServiceRecommendation(lowerInput, context.businessService, context);
    if (serviceRecommendation) {
      return serviceRecommendation.reason;
    }
    
    // Check what capabilities are available through the service registry
    const availableCapabilities = await this.getServiceCapabilities(context.businessService, context.orgId);
    
    // Handle questions based on available capabilities
    if (lowerInput.includes('workflow') || lowerInput.includes('process') || lowerInput.includes('automation')) {
      const serviceName = context.businessService || 'your business service';
      return `I can help with workflow and process questions for ${serviceName}. I can analyze workflow performance, identify bottlenecks, suggest optimizations, and help with process automation. What specific workflow or process would you like to discuss?`;
    }
    
    if (lowerInput.includes('metadata') || lowerInput.includes('schema')) {
      if (availableCapabilities.includes('metadata_inspector')) {
        return `I can help with metadata analysis through the available metadata inspector. I can analyze your org's metadata structure, field configurations, and schema relationships. What specific metadata information would you like me to examine?`;
      } else {
        return `I recognize this as a metadata question, but metadata inspection capabilities are not currently available in ${context.businessService || 'the current service'}. This may require a different service or additional configuration.`;
      }
    }
    
    if (lowerInput.includes('label') || lowerInput.includes('custom label')) {
      if (availableCapabilities.includes('label_inspector')) {
        return `I can help with custom label analysis through the available label inspector. I can show you your custom labels, their usage, and help optimize label management. What specific label information would you like me to provide?`;
      } else {
        return `I recognize this as a label question, but label inspection capabilities are not currently available in ${context.businessService || 'the current service'}. This may require a different service or additional configuration.`;
      }
    }
    
    if (lowerInput.includes('org') || lowerInput.includes('salesforce') || lowerInput.includes('crm')) {
      return `I can provide information about your Salesforce org and CRM operations. I have access to system health, service status, and performance metrics. What specific aspect of your Salesforce org would you like to know about?`;
    }
    
    if (lowerInput.includes('performance') || lowerInput.includes('slow') || lowerInput.includes('speed') || lowerInput.includes('optimization')) {
      return `I can analyze performance issues in your Salesforce environment and business processes. I can examine workflow execution times, system bottlenecks, and suggest optimizations. What performance issue are you experiencing?`;
    }
    
    if (lowerInput.includes('data') || lowerInput.includes('record') || lowerInput.includes('field')) {
      return `I can help with data and record-related questions in your Salesforce org. I can analyze data flows, field usage, and record processing efficiency. What data-related question do you have?`;
    }
    
    // Default Salesforce domain response
    return `I'm here to help with Salesforce and business automation questions. I can assist with:

• Workflow and process analysis
• System performance monitoring  
• Org health and service status
• Data and record management
• Business process optimization

Please ask me something specific about your Salesforce workflows, processes, or system performance. What would you like to know?`;
  }

  async getServiceCapabilities(serviceName, orgId) {
    const capabilities = [];
    
    try {
      // Check service registry for available capabilities
      if (this.orchestrator.serviceRegistry) {
        const services = await this.orchestrator.serviceRegistry.getServices();
        
        // Look for metadata and label inspectors
        const metadataService = services.find(s => s.name && s.name.includes('metadata'));
        const labelService = services.find(s => s.name && s.name.includes('label'));
        
        if (metadataService && metadataService.status === 'healthy') {
          capabilities.push('metadata_inspector');
        }
        
        if (labelService && labelService.status === 'healthy') {
          capabilities.push('label_inspector');
        }
      }
      
      // Also check if business service registry has specific service capabilities
      if (this.orchestrator.businessServiceRegistry && orgId && serviceName) {
        try {
          const serviceTypes = await this.orchestrator.businessServiceRegistry.getOrgServiceTypes(orgId);
          
          // Check if current service has inspector capabilities
          if (serviceTypes.includes(serviceName)) {
            // For now, assume WorkflowOrchestrationService has metadata and label inspectors
            // This should come from actual service configuration
            if (serviceName === 'WorkflowOrchestrationService') {
              capabilities.push('metadata_inspector', 'label_inspector');
            }
          }
        } catch (error) {
          this.logger.debug('Could not check business service capabilities:', error);
        }
      }
      
    } catch (error) {
      this.logger.debug('Error getting service capabilities:', error);
    }
    
    return capabilities;
  }

  async getServiceRecommendation(input, currentService, context) {
    // Service patterns based on actual available services in the AI Assistant
    const servicePatterns = {
      'LabelInspectorService': {
        keywords: ['label', 'custom label'],
        domain: 'label inspection'
      },
      'MetadataInspectionService': {
        keywords: ['metadata', 'schema', 'field', 'object'],
        domain: 'metadata inspection'
      },
      'LeadManagementService': {
        keywords: ['lead', 'assignment', 'routing', 'qualification', 'scoring', 'conversion'],
        domain: 'lead management'
      },
      'SalesAutomationService': {
        keywords: ['opportunity', 'quote', 'pipeline', 'forecast', 'deal', 'close', 'stage'],
        domain: 'sales automation'
      },
      'ServiceCloudService': {
        keywords: ['case', 'support', 'ticket', 'incident', 'knowledge', 'chat', 'service'],
        domain: 'customer service'
      },
      'MarketingAutomationService': {
        keywords: ['campaign', 'email', 'marketing', 'nurture', 'segment', 'journey'],
        domain: 'marketing automation'
      },
      'DataManagementService': {
        keywords: ['report', 'dashboard', 'analytics', 'record'],
        domain: 'data and reporting'
      }
    };

    // Check what services are actually available - use the same list as AI Assistant
    const availableServices = [
      'WorkflowOrchestrationService',
      'LabelInspectorService', 
      'MetadataInspectionService'
    ];

    for (const [service, config] of Object.entries(servicePatterns)) {
      if (service === currentService) continue; // Skip if already in the right service
      
      const hasMatch = config.keywords.some(keyword => input.includes(keyword));
      if (hasMatch) {
        // Check if this service exists
        const serviceExists = availableServices.includes(service);
        
        if (!serviceExists) {
          // Service doesn't exist - provide helpful message
          return { 
            service, 
            reason: `I recognize this as a ${config.domain} question, but the ${service} is not currently available. The only available service is ${currentService || 'WorkflowOrchestrationService'} which handles workflow and process automation. I can try to help within those constraints or you may need to enable the ${service} first.`,
            available: false 
          };
        } else {
          // Service exists - recommend switching
          return { 
            service, 
            reason: `This is a ${config.domain} question. The ${service} would be better suited for this. Please switch to that service for optimal assistance.`,
            available: true 
          };
        }
      }
    }

    return null; // No service recommendation found
  }

  isOutsideDomain(input) {
    const outsideDomainKeywords = [
      'weather', 'sports', 'news', 'cooking', 'recipe', 'movie', 'music', 
      'travel', 'restaurant', 'shopping', 'personal', 'joke', 'story',
      'game', 'entertainment', 'celebrity', 'politics', 'history'
    ];
    
    return outsideDomainKeywords.some(keyword => input.includes(keyword));
  }

  /**
   * Format response for human consumption
   */
  async formatResponse(result, intent) {
    // If result is already a formatted string, return it directly
    if (typeof result === 'string') {
      return result;
    }

    // If result has a response property that's already formatted, use that
    if (result.response && typeof result.response === 'string') {
      return result.response;
    }

    // Fallback to basic formatting for objects
    return this.basicFormat(result);
  }

  /**
   * Basic response formatting
   */
  basicFormat(result) {
    switch (result.type) {
      case 'performance_analysis':
        return `Performance Analysis for ${result.target}:
- Current Status: ${result.metrics?.status || 'Unknown'}
- Issues Found: ${result.issues?.length || 0}
- Top Recommendation: ${result.recommendations?.[0] || 'No recommendations'}`;
      
      case 'workflow_optimization':
        return `Workflow Optimization for ${result.workflow}:
- Expected Improvement: ${result.expectedImprovement || 'Unknown'}
- Optimizations Available: ${result.optimizations?.recommendations?.length || 0}`;
      
      case 'issue_fixed':
        return `✅ Issue Fixed: ${result.issue}
- Status: ${result.status}
- Applied Fix: ${result.fix?.description || 'Automated fix applied'}`;
      
      case 'cost_analysis':
        return `Cost Analysis for ${result.target}:
- Total Cost: $${result.totalCost || 0}
- Potential Savings: $${result.savingsOpportunities?.total || 0}`;
      
      default:
        return JSON.stringify(result, null, 2);
    }
  }

  /**
   * Generate follow-up suggestions
   */
  generateSuggestions(intent, result) {
    const suggestions = [];
    
    switch (intent.type) {
      case 'analyze_performance':
        suggestions.push('Would you like me to optimize the identified bottlenecks?');
        suggestions.push('Show me the performance trend over time');
        break;
      
      case 'optimize_workflow':
        suggestions.push('Apply these optimizations now');
        suggestions.push('Show me the expected ROI');
        break;
      
      case 'cost_analysis':
        suggestions.push('Implement cost-saving recommendations');
        suggestions.push('Set up alerts for unusual spending');
        break;
    }
    
    return suggestions;
  }

  /**
   * Convert technical errors to human-friendly messages
   */
  humanizeError(error) {
    const errorMap = {
      'ECONNREFUSED': 'Unable to connect to the service. Please check if all services are running.',
      'ETIMEDOUT': 'The operation took too long. Try again with a simpler query.',
      'UNAUTHORIZED': 'You don\'t have permission for this action.',
      'NOT_FOUND': 'I couldn\'t find what you\'re looking for.'
    };
    
    return errorMap[error.code] || `I encountered an issue: ${error.message}`;
  }

  /**
   * Get recovery suggestions for errors
   */
  getErrorRecoverySuggestions(input, error) {
    return [
      'Try rephrasing your request',
      'Type "help" to see available commands',
      'Check system status with "show system health"'
    ];
  }

  /**
   * Update conversation context for continuity
   */
  updateConversationContext(userId, input, context) {
    const history = this.conversationContext.get(userId) || [];
    history.push({
      timestamp: Date.now(),
      input,
      context
    });
    
    // Keep only last 10 interactions
    if (history.length > 10) {
      history.shift();
    }
    
    this.conversationContext.set(userId, history);
  }

  /**
   * Register custom command
   */
  registerCommand(command) {
    this.commandPatterns.set(command.intent, command);
    this.logger.info(`Registered NL command: ${command.intent}`);
  }

  /**
   * Get handler for intent
   */
  getHandlerForIntent(intent) {
    const command = this.commandPatterns.get(intent);
    return command?.handler || this.handleUnknownIntent.bind(this);
  }

  /**
   * Enhanced LLM reasoning with cache context (when cache analysis isn't sufficient)
   */
  async reasonWithLLM(input, context, analysisContext) {
    try {
      // Use orchestrator to invoke LLM with enriched context
      const llmResult = await this.orchestrator.processRequest({
        action: 'llm/invoke',
        orgId: context.orgId,
        userId: context.userId,
        body: {
          prompt: input,
          context: {
            ...context,
            analysisContext,
            useOptimization: true,
            requireDomainCompliance: true
          }
        }
      });
      
      return {
        response: llmResult.response || "I need more context to provide a detailed analysis.",
        suggestions: llmResult.suggestions || [
          "Try asking a more specific question",
          "Ask for a data summary instead",
          "Request help with available capabilities"
        ]
      };
      
    } catch (error) {
      this.logger.warn('LLM reasoning failed', { error: error.message });
      return {
        response: "I encountered an issue with complex reasoning. Let me try to help with the data I have available.",
        suggestions: [
          "Try asking for basic counts or summaries",
          "Ask about specific workflow objects",
          "Request help with available features"
        ]
      };
    }
  }

  /**
   * Get metrics for natural language processing
   */
  getMetrics() {
    return {
      totalCommands: this.commandPatterns.size,
      conversationsSaved: this.conversationContext.size,
      availableIntents: Array.from(this.commandPatterns.keys())
    };
  }
}

/**
 * Chainable helper class for functional data processing (recipe pattern)
 */
class ChainableHelper {
  constructor(data) {
    this.data = data;
  }
  
  groupBy(key) {
    const grouped = {};
    this.data.forEach(item => {
      const groupKey = typeof key === 'function' ? key(item) : item[key];
      if (!grouped[groupKey]) grouped[groupKey] = [];
      grouped[groupKey].push(item);
    });
    return new ChainableHelper(grouped);
  }
  
  mapValues(transform) {
    const mapped = {};
    Object.entries(this.data).forEach(([key, value]) => {
      mapped[key] = transform(value, key);
    });
    return new ChainableHelper(mapped);
  }
  
  toPairs() {
    return new ChainableHelper(Object.entries(this.data));
  }
  
  sortBy(iteratee) {
    const sorted = [...this.data].sort((a, b) => {
      const aVal = typeof iteratee === 'function' ? iteratee(a) : a[iteratee];
      const bVal = typeof iteratee === 'function' ? iteratee(b) : b[iteratee];
      return aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
    });
    return new ChainableHelper(sorted);
  }
  
  take(n) {
    return new ChainableHelper(this.data.slice(0, n));
  }
  
  filter(predicate) {
    return new ChainableHelper(this.data.filter(predicate));
  }
  
  map(iteratee) {
    return new ChainableHelper(this.data.map(iteratee));
  }
  
  value() {
    return this.data;
  }
}