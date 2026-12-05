import { Logger } from '../utils/logger.js';

export class PromptChainTestingService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('PromptChainTestingService');
    this.llmService = null;
    this.compressionService = null;
    this.chains = new Map(); // Store active chains
    this.results = new Map(); // Store chain results
  }

  async initialize() {
    // Access LLMService directly from orchestrator
    this.llmService = this.orchestrator.llmService;
    if (!this.llmService) {
      this.logger.warn('LLMService not available for PromptChainTestingService - will retry on first use');
    }

    // Access PromptService for working with registered prompts
    this.promptService = this.orchestrator.promptService;
    if (!this.promptService) {
      this.logger.warn('PromptService not available for PromptChainTestingService');
    }

    // Initialize compression service if available
    if (this.orchestrator.promptCompressionService) {
      this.compressionService = this.orchestrator.promptCompressionService;
      this.logger.info('Prompt compression service available');
    }

    this.logger.info('PromptChainTestingService initialized successfully');
  }

  async testSinglePrompt(orgId, promptConfig) {
    try {
      const {
        prompt,
        expectedOutput = null,
        model = null,
        temperature = null,
        maxTokens = null,
        metadata = {}
      } = promptConfig;

      if (!prompt || typeof prompt !== 'string') {
        throw new Error('Valid prompt string is required');
      }

      // Get LLMService if we don't have it yet
      if (!this.llmService) {
        this.llmService = this.orchestrator.llmService;
        if (!this.llmService) {
          throw new Error('LLMService not available');
        }
      }

      const startTime = Date.now();
      
      // Execute the prompt using LLMService
      const llmResult = await this.llmService.invokeLLM(orgId, null, {
        userPrompt: prompt,
        model: model || undefined,
        temperature: temperature || undefined,
        maxTokens: maxTokens || undefined
      });
      
      const response = llmResult?.response || '';

      const endTime = Date.now();
      const executionTime = endTime - startTime;

      // Analyze response vs expected output
      const analysis = this.analyzeResponse(response, expectedOutput);

      const result = {
        promptId: this.generateId(),
        timestamp: new Date().toISOString(),
        executionTime,
        prompt,
        response: response || '',
        expectedOutput,
        analysis,
        metadata,
        success: true
      };

      this.logger.info('Single prompt test completed', { 
        orgId, 
        promptId: result.promptId, 
        executionTime,
        responseLength: (response || '').length 
      });

      return result;

    } catch (error) {
      this.logger.error('Single prompt test failed', { orgId, error: error.message });
      
      return {
        promptId: this.generateId(),
        timestamp: new Date().toISOString(),
        executionTime: 0,
        prompt: promptConfig.prompt || '',
        response: '',
        expectedOutput: promptConfig.expectedOutput || null,
        analysis: { match: false, confidence: 0, reasons: [`Error: ${error.message}`] },
        metadata: promptConfig.metadata || {},
        success: false,
        error: error.message
      };
    }
  }

  async executeChain(orgId, chainConfig) {
    try {
      const {
        chainId = this.generateId(),
        steps = [],
        globalVariables = {},
        metadata = {},
        parallelExecution = false,
        stopOnError = true
      } = chainConfig;

      if (!Array.isArray(steps) || steps.length === 0) {
        throw new Error('Chain must contain at least one step');
      }

      // Validate and prepare chain
      const validatedChain = this.validateChain(steps);
      const executionPlan = this.createExecutionPlan(validatedChain, parallelExecution);

      // Initialize chain state
      const chainState = {
        chainId,
        orgId,
        startTime: Date.now(),
        globalVariables: { ...globalVariables },
        stepResults: new Map(),
        executionPlan,
        metadata,
        status: 'running'
      };

      this.chains.set(chainId, chainState);

      this.logger.info('Starting chain execution', { orgId, chainId, stepCount: steps.length });

      // Execute steps according to plan
      const results = await this.executeSteps(chainState, stopOnError);

      // Finalize chain
      chainState.endTime = Date.now();
      chainState.executionTime = chainState.endTime - chainState.startTime;
      chainState.status = 'completed';

      const finalResult = {
        chainId,
        success: results.every(r => r?.success === true),
        executionTime: chainState.executionTime,
        results,
        globalVariables: chainState.globalVariables,
        metadata,
        timestamp: new Date().toISOString()
      };

      this.results.set(chainId, finalResult);
      
      this.logger.info('Chain execution completed', { 
        orgId, 
        chainId, 
        success: finalResult.success,
        executionTime: finalResult.executionTime 
      });

      return finalResult;

    } catch (error) {
      this.logger.error('Chain execution failed', { orgId, error: error.message });
      throw error;
    }
  }

  validateChain(steps) {
    const stepIds = new Set();
    const dependencies = new Map();

    for (const step of steps) {
      const {
        stepId,
        prompt,
        dependsOn = [],
        outputVariable = null
      } = step;

      if (!stepId || typeof stepId !== 'string') {
        throw new Error('Each step must have a valid stepId');
      }

      if (stepIds.has(stepId)) {
        throw new Error(`Duplicate stepId: ${stepId}`);
      }

      if (!prompt || typeof prompt !== 'string') {
        throw new Error(`Step ${stepId} must have a valid prompt`);
      }

      stepIds.add(stepId);
      dependencies.set(stepId, dependsOn);
    }

    // Check for circular dependencies
    this.detectCircularDependencies(dependencies);

    return steps;
  }

  detectCircularDependencies(dependencies) {
    const visited = new Set();
    const inPath = new Set();

    const visit = (stepId) => {
      if (inPath.has(stepId)) {
        throw new Error(`Circular dependency detected involving step: ${stepId}`);
      }
      
      if (visited.has(stepId)) {
        return;
      }

      visited.add(stepId);
      inPath.add(stepId);

      const deps = dependencies.get(stepId) || [];
      for (const dep of deps) {
        if (dependencies.has(dep)) {
          visit(dep);
        }
      }

      inPath.delete(stepId);
    };

    for (const stepId of dependencies.keys()) {
      visit(stepId);
    }
  }

  createExecutionPlan(steps, parallelExecution) {
    if (parallelExecution) {
      // Group steps by dependency level
      const levels = [];
      const processed = new Set();
      const stepMap = new Map(steps.map(s => [s.stepId, s]));

      while (processed.size < steps.length) {
        const currentLevel = [];
        
        for (const step of steps) {
          if (processed.has(step.stepId)) continue;
          
          const dependencies = step.dependsOn || [];
          const canExecute = dependencies.every(dep => processed.has(dep));
          
          if (canExecute) {
            currentLevel.push(step);
          }
        }

        if (currentLevel.length === 0) {
          throw new Error('Unable to resolve dependencies - possible circular reference');
        }

        levels.push(currentLevel);
        currentLevel.forEach(step => processed.add(step.stepId));
      }

      return { type: 'parallel', levels };
    } else {
      // Topological sort for sequential execution
      return { type: 'sequential', steps: this.topologicalSort(steps) };
    }
  }

  topologicalSort(steps) {
    const stepMap = new Map(steps.map(s => [s.stepId, s]));
    const inDegree = new Map();
    const graph = new Map();

    // Initialize
    for (const step of steps) {
      inDegree.set(step.stepId, 0);
      graph.set(step.stepId, []);
    }

    // Build graph and calculate in-degrees
    for (const step of steps) {
      const dependencies = step.dependsOn || [];
      for (const dep of dependencies) {
        if (stepMap.has(dep)) {
          graph.get(dep).push(step.stepId);
          inDegree.set(step.stepId, inDegree.get(step.stepId) + 1);
        }
      }
    }

    // Kahn's algorithm
    const queue = [];
    const result = [];

    // Find all steps with no dependencies
    for (const [stepId, degree] of inDegree) {
      if (degree === 0) {
        queue.push(stepId);
      }
    }

    while (queue.length > 0) {
      const stepId = queue.shift();
      result.push(stepMap.get(stepId));

      // Process neighbors
      for (const neighbor of graph.get(stepId)) {
        inDegree.set(neighbor, inDegree.get(neighbor) - 1);
        if (inDegree.get(neighbor) === 0) {
          queue.push(neighbor);
        }
      }
    }

    if (result.length !== steps.length) {
      throw new Error('Circular dependency detected in chain');
    }

    return result;
  }

  async executeSteps(chainState, stopOnError) {
    const { executionPlan } = chainState;
    const results = [];

    if (executionPlan.type === 'sequential') {
      for (const step of executionPlan.steps) {
        const result = await this.executeStep(step, chainState);
        results.push(result);

        if (stopOnError && !result.success) {
          this.logger.warn('Chain stopped due to step failure', { 
            chainId: chainState.chainId, 
            stepId: step.stepId 
          });
          break;
        }
      }
    } else {
      // Parallel execution by levels
      for (const level of executionPlan.levels) {
        const levelPromises = level.map(step => this.executeStep(step, chainState));
        const levelResults = await Promise.all(levelPromises);
        results.push(...levelResults);

        if (stopOnError && levelResults.some(r => !r.success)) {
          this.logger.warn('Chain stopped due to level failure', { 
            chainId: chainState.chainId 
          });
          break;
        }
      }
    }

    return results;
  }

  async executeStep(step, chainState) {
    try {
      const {
        stepId,
        prompt,
        expectedOutput = null,
        outputVariable = null,
        model = null,
        temperature = null,
        maxTokens = null,
        metadata = {}
      } = step;

      // Substitute variables in prompt
      const processedPrompt = this.substituteVariables(prompt, chainState.globalVariables);

      const startTime = Date.now();

      // Execute using LLMService
      const llmResult = await this.llmService.invokeLLM(chainState.orgId, null, {
        userPrompt: processedPrompt,
        model: model || undefined,
        temperature: temperature || undefined,
        maxTokens: maxTokens || undefined
      });
      
      const response = llmResult?.response || '';

      const endTime = Date.now();
      const executionTime = endTime - startTime;

      // Store output as variable if specified
      if (outputVariable && response) {
        chainState.globalVariables[outputVariable] = response;
      }

      // Analyze response
      const analysis = this.analyzeResponse(response, expectedOutput);

      const result = {
        stepId,
        success: true,
        executionTime,
        prompt: processedPrompt,
        originalPrompt: prompt,
        response: response || '',
        expectedOutput,
        analysis,
        outputVariable,
        metadata,
        timestamp: new Date().toISOString()
      };

      chainState.stepResults.set(stepId, result);
      
      this.logger.info('Chain step completed', { 
        chainId: chainState.chainId, 
        stepId, 
        executionTime 
      });

      return result;

    } catch (error) {
      this.logger.error('Chain step failed', { 
        chainId: chainState.chainId, 
        stepId: step.stepId, 
        error: error.message 
      });

      const result = {
        stepId: step.stepId,
        success: false,
        executionTime: 0,
        prompt: step.prompt,
        originalPrompt: step.prompt,
        response: '',
        expectedOutput: step.expectedOutput || null,
        analysis: { match: false, confidence: 0, reasons: [`Error: ${error.message}`] },
        outputVariable: step.outputVariable || null,
        metadata: step.metadata || {},
        error: error.message,
        timestamp: new Date().toISOString()
      };

      chainState.stepResults.set(step.stepId, result);
      return result;
    }
  }

  substituteVariables(prompt, variables) {
    if (!prompt || typeof prompt !== 'string') return prompt;
    
    let result = prompt;
    for (const [key, value] of Object.entries(variables || {})) {
      const pattern = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
      result = result.replace(pattern, String(value || ''));
    }
    
    return result;
  }

  analyzeResponse(response, expectedOutput) {
    if (!expectedOutput) {
      return {
        match: null,
        confidence: null,
        reasons: ['No expected output provided for comparison']
      };
    }

    if (!response || typeof response !== 'string') {
      return {
        match: false,
        confidence: 0,
        reasons: ['No response generated']
      };
    }

    // Simple text matching analysis
    const exactMatch = response.trim() === expectedOutput.trim();
    if (exactMatch) {
      return {
        match: true,
        confidence: 1.0,
        reasons: ['Exact match with expected output']
      };
    }

    // Similarity analysis
    const similarity = this.calculateSimilarity(response, expectedOutput);
    const containsExpected = response.toLowerCase().includes(expectedOutput.toLowerCase());
    const expectedContainsResponse = expectedOutput.toLowerCase().includes(response.toLowerCase());

    const reasons = [];
    let confidence = similarity;

    if (containsExpected) {
      reasons.push('Response contains expected output');
      confidence += 0.2;
    } else if (expectedContainsResponse) {
      reasons.push('Expected output contains response');
      confidence += 0.1;
    } else {
      reasons.push(`Similarity score: ${(similarity * 100).toFixed(1)}%`);
    }

    return {
      match: confidence > 0.7,
      confidence: Math.min(confidence, 1.0),
      reasons
    };
  }

  calculateSimilarity(str1, str2) {
    if (!str1 || !str2) return 0;
    
    // Simple Jaccard similarity
    const words1 = new Set(str1.toLowerCase().split(/\s+/));
    const words2 = new Set(str2.toLowerCase().split(/\s+/));
    
    const intersection = new Set([...words1].filter(x => words2.has(x)));
    const union = new Set([...words1, ...words2]);
    
    return intersection.size / union.size;
  }

  getChainStatus(chainId) {
    const chain = this.chains.get(chainId);
    if (!chain) {
      return null;
    }

    return {
      chainId,
      status: chain.status,
      startTime: chain.startTime,
      endTime: chain.endTime || null,
      executionTime: chain.endTime ? chain.endTime - chain.startTime : Date.now() - chain.startTime,
      stepCount: chain.executionPlan?.steps?.length || chain.executionPlan?.levels?.flat()?.length || 0,
      completedSteps: chain.stepResults.size,
      metadata: chain.metadata
    };
  }

  getChainResult(chainId) {
    return this.results.get(chainId) || null;
  }

  getAllChains(orgId = null) {
    const allChains = Array.from(this.chains.values());
    if (orgId) {
      return allChains.filter(chain => chain.orgId === orgId);
    }
    return allChains;
  }

  /**
   * Test a registered prompt template with different context scenarios
   */
  async testRegisteredPrompt(orgId, businessService, promptName, inputData = {}, options = {}) {
    const {
      expectedOutput = null,
      model = null,
      temperature = null,
      maxTokens = null,
      metadata = {},
      validateJson = true,
      expectedSchema = null,
      strictValidation = false
    } = options;

    const startTime = Date.now();

    try {
      // Get the prompt service
      if (!this.promptService) {
        this.promptService = this.orchestrator.promptService;
        if (!this.promptService) {
          throw new Error('PromptService not available');
        }
      }

      // Get the LLM service  
      if (!this.llmService) {
        this.llmService = this.orchestrator.llmService;
        if (!this.llmService) {
          throw new Error('LLMService not available');
        }
      }

      // Step 1: Load the prompt file directly
      const promptPath = `C:\\Users\\jsmcd\\MCP\\Servient\\src\\prompts\\${businessService}\\${promptName}.md`;
      const promptTemplate = await this.promptService.loadPromptFile(promptPath);

      // Step 2: Build the prompt with macro resolution and input data
      const promptContext = {
        orgId,
        ...inputData,
        // Add any additional context needed
        businessService,
        promptName,
        timestamp: new Date().toISOString()
      };

      const processedPrompt = await this.promptService.buildPromptWithMacros(
        promptTemplate,
        promptContext
      );

      // Step 3: Analyze macro resolution
      const macroAnalysis = this.analyzeMacroResolution(processedPrompt, inputData);

      // Step 3.5: Check token count and compression needs
      let compressionAnalysis = null;
      let actualPrompt = processedPrompt;
      
      if (this.compressionService) {
        compressionAnalysis = this.compressionService.needsCompression(
          processedPrompt,
          model
        );
        
        if (compressionAnalysis.needsCompression) {
          this.logger.warn('Prompt exceeds optimal token limit', {
            tokenEstimate: compressionAnalysis.tokenEstimate,
            modelLimit: compressionAnalysis.modelLimit,
            usage: `${compressionAnalysis.usage}%`,
            compressionLevel: compressionAnalysis.compressionLevel,
            tokensOver: compressionAnalysis.tokensOver
          });
          
          // Apply compression
          const compressionResult = await this.compressionService.compress(
            processedPrompt, 
            compressionAnalysis.compressionLevel
          );
          actualPrompt = compressionResult.compressed;
          
          // Add compression details to analysis
          compressionAnalysis.compressionApplied = true;
          compressionAnalysis.compressionResult = compressionResult.stats;
        }
      } else {
        // Fallback to simple token estimation
        const tokenEstimate = this.llmService?.estimateTokens ? 
          this.llmService.estimateTokens(processedPrompt) : 
          Math.ceil(processedPrompt.length / 4);
          
        this.logger.debug('Token estimate for prompt', { tokenEstimate });
      }

      // Step 4: Send to LLM
      const llmResult = await this.llmService.invokeLLM(orgId, null, {
        userPrompt: actualPrompt,
        model: model || undefined,
        temperature: temperature || undefined,
        maxTokens: maxTokens || undefined
      });

      const response = llmResult.response;
      const executionTime = Date.now() - startTime;

      // Step 5: Perform structured validation
      let validation = { isValid: true, checks: [], note: 'No validation performed' };
      
      if (validateJson && (expectedOutput || expectedSchema)) {
        validation = this.validateStructuredResponse(response, {
          expectedOutput,
          validateJson,
          expectedSchema,
          strictValidation
        });
      } else if (expectedOutput) {
        // Fallback to simple validation
        validation = this.validateScenarioResponse(response, { expectedOutput });
      }

      // Step 6: Compile comprehensive result
      const result = {
        success: true,
        businessService,
        promptName,
        inputData,
        processedPrompt,
        response,
        validation,
        macroAnalysis,
        compressionAnalysis,  // Include token analysis
        llmMeta: {
          model: llmResult.model || model || 'default',
          usage: llmResult.usage || {},
          temperature: temperature || undefined,
          maxTokens: maxTokens || undefined
        },
        executionTime,
        metadata: {
          ...metadata,
          testType: 'registered_prompt',
          timestamp: new Date().toISOString()
        }
      };

      this.logger.info('Registered prompt test completed', {
        businessService,
        promptName,
        success: true,
        executionTime,
        validationPassed: validation.isValid
      });

      return result;

    } catch (error) {
      const executionTime = Date.now() - startTime;
      
      this.logger.error('Failed to test registered prompt', { 
        businessService,
        promptName,
        error: error.message,
        executionTime
      });
      
      return {
        success: false,
        businessService,
        promptName,
        inputData,
        error: error.message,
        executionTime,
        metadata: {
          ...metadata,
          testType: 'registered_prompt',
          timestamp: new Date().toISOString()
        }
      };
    }
  }

  /**
   * Test a single scenario for a registered prompt
   */
  async testRegisteredPromptScenario(orgId, config) {
    const { serviceName, promptType, action, scenario, metadata } = config;
    const {
      name,
      description,
      context = {},
      expectedOutput = null,
      expectedMacros = {},
      expectedContains = [],
      expectedExcludes = []
    } = scenario;

    try {
      const startTime = Date.now();

      // Build the prompt using your existing PromptService
      let builtPrompt;
      if (action) {
        // Test a specific action prompt
        builtPrompt = await this.promptService.getServicePrompt(serviceName, promptType, action, context);
      } else {
        // Test a controller prompt
        builtPrompt = await this.promptService.buildPrompt(serviceName, promptType, context);
      }

      const processedPrompt = builtPrompt.prompt || builtPrompt;

      // Analyze macro usage
      const macroAnalysis = this.analyzeMacroResolution(scenario.originalTemplate || '', processedPrompt, context);

      // Execute the processed prompt if we have LLM service
      let response = '';
      let llmExecutionTime = 0;
      if (this.llmService) {
        const llmStartTime = Date.now();
        const llmResult = await this.llmService.invokeLLM(orgId, null, {
          userPrompt: processedPrompt
        });
        response = llmResult?.response || '';
        llmExecutionTime = Date.now() - llmStartTime;
      }

      const totalExecutionTime = Date.now() - startTime;

      // Validate the results
      const validation = this.validateScenarioResponse(response, {
        expectedOutput,
        expectedContains,
        expectedExcludes
      });

      // Validate macro resolution
      const macroValidation = this.validateMacroResolution(expectedMacros, processedPrompt);

      return {
        scenario: name,
        description,
        success: validation.isValid && macroValidation.isValid,
        context,
        processedPrompt,
        response,
        executionTime: totalExecutionTime,
        llmExecutionTime,
        validation,
        macroAnalysis,
        macroValidation,
        metadata,
        debug: {
          serviceName,
          promptType,
          action,
          contextKeys: Object.keys(context),
          promptLength: processedPrompt.length,
          responseLength: response.length
        },
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Failed to test registered prompt scenario', {
        serviceName,
        promptType,
        scenario: name,
        error: error.message
      });

      return {
        scenario: name,
        description,
        success: false,
        error: error.message,
        context,
        serviceName,
        promptType,
        action,
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Discover all available prompts in the system
   */
  async discoverAvailablePrompts(orgId) {
    if (!this.promptService) {
      throw new Error('PromptService not available');
    }

    try {
      const discovery = {
        systemPrompts: [],
        servicePrompts: {},
        totalPrompts: 0,
        timestamp: new Date().toISOString()
      };

      // Get system prompts
      const systemPrompts = await this.promptService.getAvailableSystemPrompts();
      discovery.systemPrompts = Object.keys(systemPrompts || {});

      // Get service prompts
      const serviceInfo = await this.promptService.getServiceDiscoveryInfo();
      
      for (const [serviceName, info] of Object.entries(serviceInfo.services || {})) {
        discovery.servicePrompts[serviceName] = {
          capabilities: info.capabilities || [],
          tasks: Object.keys(info.tasks || {}),
          executionVariants: Object.keys(info.executionVariants || {}),
          promptTypes: ['controller']
        };

        // Add specific prompt types if they exist
        if (info.tasks && Object.keys(info.tasks).length > 0) {
          discovery.servicePrompts[serviceName].promptTypes.push('task');
        }
        if (info.executionVariants && Object.keys(info.executionVariants).length > 0) {
          discovery.servicePrompts[serviceName].promptTypes.push('execution');
        }
      }

      // Count total prompts
      discovery.totalPrompts = discovery.systemPrompts.length + 
        Object.values(discovery.servicePrompts).reduce((sum, service) => {
          return sum + service.tasks.length + service.executionVariants.length + 1; // +1 for controller
        }, 0);

      return discovery;

    } catch (error) {
      this.logger.error('Failed to discover available prompts', { orgId, error: error.message });
      throw error;
    }
  }

  /**
   * Generate test scenarios for a registered prompt
   */
  async generateScenariosForPrompt(serviceName, promptType, action = null) {
    try {
      // Get org ID from registry - NEVER hardcode
      const orgs = await this.orchestrator?.orgRegistry?.getAllOrgsWithPrimary?.() || [];
      const orgId = orgs[0]?.orgId || null;

      // Get the raw template
      let template = '';
      if (action) {
        const promptInfo = await this.promptService.getServicePrompt(serviceName, promptType, action, {});
        template = promptInfo.template || '';
      } else {
        // For controller prompts, we need to analyze the built prompt structure
        const builtPrompt = await this.promptService.buildPrompt(serviceName, promptType, {});
        template = builtPrompt.prompt || builtPrompt;
      }

      // Extract macros from the template
      const macros = this.extractMacrosFromTemplate(template);

      const scenarios = [];

      // Base scenario with minimal context
      scenarios.push({
        name: 'Minimal Context',
        description: 'Test with minimal required context',
        context: {
          orgId: orgId,
          serviceName: serviceName
        },
        expectedMacros: {
          'ORG_CONTEXT': 'should contain organization info',
          'SERVICE_CONTEXT': `should contain ${serviceName}`
        }
      });

      // Complete context scenario
      scenarios.push({
        name: 'Complete Context',
        description: 'Test with full context including user and service info',
        context: {
          orgId: orgId,
          userId: 'test_user_123',
          serviceName: serviceName,
          object: {
            type: 'Account',
            name: 'Test Account',
            id: '001XX000001234'
          },
          workflow: {
            name: 'Test Workflow',
            status: 'active'
          }
        },
        expectedMacros: {
          'ORG_CONTEXT': 'should contain organization info',
          'USER_CONTEXT': 'should contain user info',
          'SERVICE_CONTEXT': `should contain ${serviceName}`,
          'object.type': 'Account',
          'object.name': 'Test Account',
          'workflow.status': 'active'
        }
      });

      // Edge case scenarios
      if (macros.includes('object.')) {
        scenarios.push({
          name: 'Missing Object Properties',
          description: 'Test behavior when expected object properties are missing',
          context: {
            orgId: orgId,
            serviceName: serviceName,
            object: {} // Empty object
          },
          expectedMacros: {
            'object.type': '[object.type]', // Should show unresolved
            'object.name': '[object.name]'
          }
        });
      }

      // Service-specific scenarios based on service name
      if (serviceName.includes('salesforce') || serviceName.includes('metadata')) {
        scenarios.push({
          name: 'Salesforce Context',
          description: 'Test with Salesforce-specific context',
          context: {
            orgId: orgId,
            serviceName: serviceName,
            sobject: 'Account',
            apiVersion: '59.0',
            metadata: {
              type: 'CustomObject',
              fullName: 'Custom_Object__c'
            }
          }
        });
      }

      if (serviceName.includes('workflow')) {
        scenarios.push({
          name: 'Workflow Context',
          description: 'Test with workflow-specific context',
          context: {
            orgId: orgId,
            serviceName: serviceName,
            workflow: {
              id: 'WF001',
              name: 'Sample Workflow',
              object: 'Opportunity',
              active: true,
              rules: 5
            }
          }
        });
      }

      return scenarios;

    } catch (error) {
      this.logger.error('Failed to generate scenarios', { serviceName, promptType, action, error: error.message });
      return [];
    }
  }

  /**
   * Extract macros from a template string
   */
  extractMacrosFromTemplate(template) {
    const macroMatches = template.match(/\{\{([^}]+)\}\}/g) || [];
    return [...new Set(macroMatches.map(match => match.replace(/[{}]/g, '').trim()))];
  }

  /**
   * Analyze how macros were resolved in the final prompt
   */
  analyzeMacroResolution(originalTemplate, processedPrompt, context) {
    const macros = this.extractMacrosFromTemplate(originalTemplate || processedPrompt);
    const analysis = {
      totalMacros: macros.length,
      resolvedMacros: [],
      unresolvedMacros: [],
      contextMacros: [],
      systemMacros: []
    };

    for (const macro of macros) {
      const macroPattern = `{{${macro}}}`;
      const isUnresolved = processedPrompt.includes(`[${macro}]`) || processedPrompt.includes(`[ERROR:${macro}]`);
      
      if (isUnresolved) {
        analysis.unresolvedMacros.push(macro);
      } else {
        analysis.resolvedMacros.push(macro);
      }

      // Categorize macro type
      if (context && context[macro] !== undefined) {
        analysis.contextMacros.push(macro);
      } else if (['ORG_CONTEXT', 'USER_CONTEXT', 'SERVICE_CONTEXT', 'ORCHESTRATOR_CONTEXT'].includes(macro)) {
        analysis.systemMacros.push(macro);
      }
    }

    return analysis;
  }

  /**
   * Validate that expected macros resolved correctly
   */
  analyzeMacroResolution(processedPrompt, inputData) {
    const analysis = {
      macrosDetected: [],
      unresolvedMacros: [],
      resolvedCount: 0,
      unresolvedCount: 0,
      inputDataUsed: {},
      warnings: []
    };

    // Find all macro patterns in the processed prompt
    const macroPattern = /\{\{([^}]+)\}\}/g;
    const foundMacros = [...processedPrompt.matchAll(macroPattern)];

    // Analyze each found macro
    for (const match of foundMacros) {
      const fullMatch = match[0]; // {{MACRO_NAME}}
      const macroName = match[1].trim(); // MACRO_NAME
      
      analysis.macrosDetected.push(macroName);
      
      // Check if still unresolved (still contains {{ }})
      if (processedPrompt.includes(fullMatch)) {
        analysis.unresolvedMacros.push(macroName);
        analysis.unresolvedCount++;
        analysis.warnings.push(`Unresolved macro: ${macroName}`);
      } else {
        analysis.resolvedCount++;
      }
    }

    // Check which input data was used
    for (const [key, value] of Object.entries(inputData || {})) {
      if (processedPrompt.includes(String(value)) || processedPrompt.includes(JSON.stringify(value))) {
        analysis.inputDataUsed[key] = value;
      }
    }

    // Add recommendations
    if (analysis.unresolvedCount > 0) {
      analysis.warnings.push(`${analysis.unresolvedCount} macros remain unresolved - check macro definitions`);
    }

    if (Object.keys(analysis.inputDataUsed).length === 0 && Object.keys(inputData || {}).length > 0) {
      analysis.warnings.push('Input data provided but none appears to be used in prompt');
    }

    return analysis;
  }

  validateMacroResolution(expectedMacros, processedPrompt) {
    const validation = {
      isValid: true,
      checks: []
    };

    for (const [macro, expectedValue] of Object.entries(expectedMacros || {})) {
      const check = {
        macro,
        expectedValue,
        resolved: true,
        found: false
      };

      // Check if macro was left unresolved
      if (processedPrompt.includes(`[${macro}]`) || processedPrompt.includes(`[ERROR:${macro}]`)) {
        check.resolved = false;
        check.found = false;
        validation.isValid = false;
      } else if (typeof expectedValue === 'string' && expectedValue.startsWith('should contain ')) {
        // Fuzzy matching for "should contain X" expectations
        const expectedContent = expectedValue.replace('should contain ', '');
        check.found = processedPrompt.toLowerCase().includes(expectedContent.toLowerCase());
        if (!check.found) {
          validation.isValid = false;
        }
      } else {
        // Exact matching
        check.found = processedPrompt.includes(expectedValue);
        if (!check.found) {
          validation.isValid = false;
        }
      }

      validation.checks.push(check);
    }

    return validation;
  }

  /**
   * Validate scenario response (similar to existing validation but simpler)
   */
  validateScenarioResponse(response, expectations) {
    const validation = {
      isValid: true,
      checks: []
    };

    // Check exact match
    if (expectations.expectedOutput) {
      const matches = response === expectations.expectedOutput;
      validation.checks.push({
        type: 'exact_match',
        expected: expectations.expectedOutput,
        passed: matches
      });
      if (!matches) validation.isValid = false;
    }

    // Check contains
    for (const item of expectations.expectedContains || []) {
      const contains = response.includes(item);
      validation.checks.push({
        type: 'contains',
        expected: item,
        passed: contains
      });
      if (!contains) validation.isValid = false;
    }

    // Check excludes
    for (const item of expectations.expectedExcludes || []) {
      const contains = response.includes(item);
      validation.checks.push({
        type: 'excludes',
        unexpected: item,
        passed: !contains
      });
      if (contains) validation.isValid = false;
    }

    return validation;
  }

  /**
   * Enhanced JSON/XML validation for structured prompt testing
   */
  validateStructuredResponse(response, options = {}) {
    const {
      expectedOutput = null,
      validateJson = true,
      expectedFormat = 'auto', // 'json', 'xml', 'auto'
      expectedSchema = null,
      strictValidation = false
    } = options;

    const validation = {
      isValid: true,
      checks: [],
      format: null,
      parsedResponse: null,
      expectedParsed: null,
      structuralComparison: null
    };

    // Step 1: Detect and validate response format
    const formatDetection = this.detectResponseFormat(response);
    validation.format = formatDetection.format;
    validation.checks.push({
      type: 'format_detection',
      detected: formatDetection.format,
      confidence: formatDetection.confidence,
      passed: formatDetection.isValid
    });

    if (!formatDetection.isValid) {
      validation.isValid = false;
      validation.checks.push({
        type: 'format_validation',
        error: formatDetection.error,
        passed: false
      });
      return validation;
    }

    // Step 2: Parse the response
    try {
      if (formatDetection.format === 'json') {
        validation.parsedResponse = JSON.parse(response.trim());
      } else if (formatDetection.format === 'xml') {
        validation.parsedResponse = this.parseXmlResponse(response.trim());
      } else {
        validation.parsedResponse = response.trim();
      }

      validation.checks.push({
        type: 'response_parsing',
        format: formatDetection.format,
        passed: true
      });
    } catch (error) {
      validation.isValid = false;
      validation.checks.push({
        type: 'response_parsing',
        error: error.message,
        passed: false
      });
      return validation;
    }

    // Step 3: Parse and validate expected output if provided
    if (expectedOutput) {
      try {
        const expectedFormat = this.detectResponseFormat(expectedOutput);
        if (expectedFormat.format === 'json') {
          validation.expectedParsed = JSON.parse(expectedOutput.trim());
        } else if (expectedFormat.format === 'xml') {
          validation.expectedParsed = this.parseXmlResponse(expectedOutput.trim());
        } else {
          validation.expectedParsed = expectedOutput.trim();
        }

        validation.checks.push({
          type: 'expected_parsing',
          format: expectedFormat.format,
          passed: true
        });
      } catch (error) {
        validation.checks.push({
          type: 'expected_parsing',
          error: error.message,
          passed: true // Don't fail validation if expected is malformed
        });
      }
    }

    // Step 4: Structural comparison
    if (validation.parsedResponse && validation.expectedParsed) {
      validation.structuralComparison = this.compareStructures(
        validation.parsedResponse,
        validation.expectedParsed,
        strictValidation
      );

      validation.checks.push({
        type: 'structural_comparison',
        ...validation.structuralComparison,
        passed: validation.structuralComparison.isEqual
      });

      if (!validation.structuralComparison.isEqual) {
        validation.isValid = false;
      }
    }

    // Step 5: Schema validation if provided
    if (expectedSchema && validation.parsedResponse) {
      const schemaValidation = this.validateAgainstSchema(validation.parsedResponse, expectedSchema);
      validation.checks.push({
        type: 'schema_validation',
        ...schemaValidation,
        passed: schemaValidation.isValid
      });

      if (!schemaValidation.isValid) {
        validation.isValid = false;
      }
    }

    return validation;
  }

  /**
   * Detect response format (JSON, XML, or plain text)
   */
  detectResponseFormat(response) {
    const trimmed = response.trim();
    
    // JSON detection
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || 
        (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        JSON.parse(trimmed);
        return { format: 'json', confidence: 0.95, isValid: true };
      } catch (error) {
        return { format: 'json', confidence: 0.7, isValid: false, error: error.message };
      }
    }

    // XML detection
    if (trimmed.startsWith('<') && trimmed.endsWith('>')) {
      try {
        // Basic XML validation
        const xmlPattern = /^<([^>]+)>[\s\S]*<\/\1>$/;
        const selfClosingPattern = /^<[^>]+\/>$/;
        if (xmlPattern.test(trimmed) || selfClosingPattern.test(trimmed)) {
          return { format: 'xml', confidence: 0.9, isValid: true };
        }
        return { format: 'xml', confidence: 0.6, isValid: false, error: 'Invalid XML structure' };
      } catch (error) {
        return { format: 'xml', confidence: 0.6, isValid: false, error: error.message };
      }
    }

    // Plain text
    return { format: 'text', confidence: 1.0, isValid: true };
  }

  /**
   * Simple XML parsing for validation purposes
   */
  parseXmlResponse(xmlString) {
    // For validation purposes, we'll create a simple object representation
    // In a production environment, you'd use a proper XML parser like xml2js
    const result = {
      _raw: xmlString,
      _isXml: true
    };

    // Extract root element name
    const rootMatch = xmlString.match(/<([^>\s]+)/);
    if (rootMatch) {
      result._rootElement = rootMatch[1];
    }

    // Count elements (simple heuristic for structure comparison)
    const elementMatches = xmlString.match(/<[^/][^>]*>/g) || [];
    result._elementCount = elementMatches.length;

    return result;
  }

  /**
   * Compare two structures (objects, arrays, or primitives)
   */
  compareStructures(actual, expected, strict = false) {
    const comparison = {
      isEqual: false,
      differences: [],
      similarityScore: 0,
      type: 'unknown'
    };

    // Handle XML comparison
    if (actual._isXml && expected._isXml) {
      comparison.type = 'xml';
      const rootEqual = actual._rootElement === expected._rootElement;
      const countSimilar = Math.abs(actual._elementCount - expected._elementCount) <= 2;
      
      comparison.isEqual = rootEqual && (strict ? actual._raw === expected._raw : countSimilar);
      comparison.similarityScore = rootEqual ? (countSimilar ? 0.9 : 0.6) : 0.2;
      
      if (!rootEqual) {
        comparison.differences.push({
          path: 'root',
          expected: expected._rootElement,
          actual: actual._rootElement,
          type: 'root_element_mismatch'
        });
      }
      
      return comparison;
    }

    // Handle JSON comparison
    if (typeof actual === 'object' && typeof expected === 'object') {
      comparison.type = 'object';
      return this.compareObjects(actual, expected, '', strict);
    }

    if (Array.isArray(actual) && Array.isArray(expected)) {
      comparison.type = 'array';
      return this.compareArrays(actual, expected, '', strict);
    }

    // Primitive comparison
    comparison.type = 'primitive';
    comparison.isEqual = strict ? actual === expected : actual == expected;
    comparison.similarityScore = comparison.isEqual ? 1.0 : 0.0;
    
    if (!comparison.isEqual) {
      comparison.differences.push({
        path: '',
        expected: expected,
        actual: actual,
        type: 'value_mismatch'
      });
    }

    return comparison;
  }

  /**
   * Deep comparison of objects
   */
  compareObjects(actual, expected, path = '', strict = false) {
    const comparison = {
      isEqual: true,
      differences: [],
      similarityScore: 1.0,
      type: 'object'
    };

    const actualKeys = Object.keys(actual || {});
    const expectedKeys = Object.keys(expected || {});
    const allKeys = [...new Set([...actualKeys, ...expectedKeys])];

    let matchingKeys = 0;

    for (const key of allKeys) {
      const currentPath = path ? `${path}.${key}` : key;
      const hasActual = key in actual;
      const hasExpected = key in expected;

      if (!hasActual) {
        comparison.differences.push({
          path: currentPath,
          expected: expected[key],
          actual: undefined,
          type: 'missing_key'
        });
        comparison.isEqual = false;
      } else if (!hasExpected) {
        comparison.differences.push({
          path: currentPath,
          expected: undefined,
          actual: actual[key],
          type: 'extra_key'
        });
        comparison.isEqual = false;
      } else {
        const subComparison = this.compareStructures(actual[key], expected[key], strict);
        if (!subComparison.isEqual) {
          comparison.differences.push(...subComparison.differences.map(diff => ({
            ...diff,
            path: diff.path ? `${currentPath}.${diff.path}` : currentPath
          })));
          comparison.isEqual = false;
        } else {
          matchingKeys++;
        }
      }
    }

    comparison.similarityScore = allKeys.length > 0 ? matchingKeys / allKeys.length : 1.0;
    return comparison;
  }

  /**
   * Deep comparison of arrays
   */
  compareArrays(actual, expected, path = '', strict = false) {
    const comparison = {
      isEqual: true,
      differences: [],
      similarityScore: 1.0,
      type: 'array'
    };

    if (actual.length !== expected.length) {
      comparison.differences.push({
        path: path,
        expected: expected.length,
        actual: actual.length,
        type: 'array_length_mismatch'
      });
      comparison.isEqual = false;
    }

    const maxLength = Math.max(actual.length, expected.length);
    let matchingElements = 0;

    for (let i = 0; i < maxLength; i++) {
      const currentPath = `${path}[${i}]`;
      const hasActual = i < actual.length;
      const hasExpected = i < expected.length;

      if (!hasActual) {
        comparison.differences.push({
          path: currentPath,
          expected: expected[i],
          actual: undefined,
          type: 'missing_element'
        });
      } else if (!hasExpected) {
        comparison.differences.push({
          path: currentPath,
          expected: undefined,
          actual: actual[i],
          type: 'extra_element'
        });
      } else {
        const subComparison = this.compareStructures(actual[i], expected[i], strict);
        if (!subComparison.isEqual) {
          comparison.differences.push(...subComparison.differences.map(diff => ({
            ...diff,
            path: diff.path ? `${currentPath}.${diff.path}` : currentPath
          })));
          comparison.isEqual = false;
        } else {
          matchingElements++;
        }
      }
    }

    comparison.similarityScore = maxLength > 0 ? matchingElements / maxLength : 1.0;
    return comparison;
  }

  /**
   * Simple schema validation
   */
  validateAgainstSchema(data, schema) {
    const validation = {
      isValid: true,
      errors: []
    };

    try {
      this.validateSchemaRecursive(data, schema, '', validation);
    } catch (error) {
      validation.isValid = false;
      validation.errors.push({
        path: '',
        message: `Schema validation error: ${error.message}`
      });
    }

    return validation;
  }

  /**
   * Recursive schema validation helper
   */
  validateSchemaRecursive(data, schema, path, validation) {
    if (schema.type) {
      const actualType = Array.isArray(data) ? 'array' : typeof data;
      if (actualType !== schema.type) {
        validation.isValid = false;
        validation.errors.push({
          path: path,
          message: `Expected type '${schema.type}', got '${actualType}'`
        });
        return;
      }
    }

    if (schema.required && Array.isArray(schema.required)) {
      for (const requiredField of schema.required) {
        if (!(requiredField in data)) {
          validation.isValid = false;
          validation.errors.push({
            path: path ? `${path}.${requiredField}` : requiredField,
            message: `Required field '${requiredField}' is missing`
          });
        }
      }
    }

    if (schema.properties && typeof data === 'object' && !Array.isArray(data)) {
      for (const [key, subSchema] of Object.entries(schema.properties)) {
        if (key in data) {
          const currentPath = path ? `${path}.${key}` : key;
          this.validateSchemaRecursive(data[key], subSchema, currentPath, validation);
        }
      }
    }
  }

  /**
   * Summarize results from multiple scenario tests
   */
  summarizeScenarioResults(results) {
    const summary = {
      total: results.length,
      passed: results.filter(r => r.success).length,
      failed: results.filter(r => !r.success).length,
      averageExecutionTime: 0,
      macroIssues: [],
      commonFailures: []
    };

    if (results.length > 0) {
      const times = results.filter(r => r.executionTime).map(r => r.executionTime);
      summary.averageExecutionTime = times.reduce((a, b) => a + b, 0) / times.length;
    }

    // Analyze macro issues
    const macroIssues = {};
    for (const result of results) {
      if (result.macroAnalysis?.unresolvedMacros) {
        for (const macro of result.macroAnalysis.unresolvedMacros) {
          macroIssues[macro] = (macroIssues[macro] || 0) + 1;
        }
      }
    }
    
    summary.macroIssues = Object.entries(macroIssues)
      .map(([macro, count]) => ({ macro, count }))
      .sort((a, b) => b.count - a.count);

    return summary;
  }

  generateId() {
    return `prompt_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  async discoverAvailablePrompts(businessService = null) {
    try {
      const prompts = [];
      const promptsBasePath = 'C:\\Users\\jsmcd\\MCP\\Servient\\src\\prompts';
      
      // Use the known prompt files from your system
      const knownPrompts = [
        { businessService: 'service', promptName: 'db-log-triage/execution/quick' },
        { businessService: 'service', promptName: 'db-log-triage/execution/planning' },
        { businessService: 'service', promptName: 'db-log-triage/execution/detailed' },
        { businessService: 'service', promptName: 'db-log-triage/system' },
        { businessService: 'service', promptName: 'db-log-triage/task_analyze' },
        { businessService: 'service', promptName: 'db-log-triage/task_classify' },
        { businessService: 'service', promptName: 'db-log-triage/task_correlate' },
        { businessService: 'service', promptName: 'db-log-triage/task_recommend' },
        { businessService: 'service', promptName: 'db-log-triage/plan' },
        { businessService: 'workflow-conversion', promptName: 'generate-flow-xml' },
        { businessService: 'workflow-conversion', promptName: 'batch-conversion-strategy' },
        { businessService: 'workflow-conversion', promptName: 'analyze-workflow-complexity' },
        { businessService: 'workflow-conversion', promptName: 'consolidation-strategy' },
        { businessService: 'workflow-conversion', promptName: 'generate-conversion-plan' },
        { businessService: 'workflow-conversion', promptName: 'generate-flow-model' },
        { businessService: 'workflow-conversion', promptName: 'conflict-resolution' },
        { businessService: 'workflow-conversion', promptName: 'analyze-workflow-rule' }
      ];

      // Filter by business service if specified
      const filteredPrompts = businessService 
        ? knownPrompts.filter(p => p.businessService === businessService)
        : knownPrompts;

      // Try to load each prompt file and extract metadata
      for (const promptInfo of filteredPrompts) {
        try {
          const promptPath = `${promptsBasePath}\\${promptInfo.businessService}\\${promptInfo.promptName}.md`;
          const content = await this.promptService.loadPromptFile(promptPath);
          
          prompts.push({
            businessService: promptInfo.businessService,
            promptName: promptInfo.promptName,
            description: this.extractDescriptionFromPrompt(content),
            macros: this.extractMacrosFromPrompt(content),
            metadata: {
              lastModified: null,
              version: '1.0',
              type: 'markdown'
            }
          });
        } catch (error) {
          // Skip prompts that can't be loaded
          this.logger.warn(`Could not load prompt: ${promptInfo.businessService}/${promptInfo.promptName}`, {
            error: error.message
          });
        }
      }

      this.logger.info('Discovered available prompts', {
        totalPrompts: prompts.length,
        businessService,
        businessServices: [...new Set(prompts.map(p => p.businessService))]
      });

      return prompts;

    } catch (error) {
      this.logger.error('Failed to discover available prompts', {
        businessService,
        error: error.message
      });
      throw error;
    }
  }

  extractDescriptionFromPrompt(content) {
    // Try to extract description from markdown content
    const firstLine = content.split('\n')[0];
    if (firstLine.startsWith('#')) {
      return firstLine.replace(/^#+\s*/, '');
    }
    return 'No description available';
  }

  extractMacrosFromPrompt(promptTemplate) {
    const macroPattern = /\{\{([^}]+)\}\}/g;
    const macros = [];
    let match;
    
    while ((match = macroPattern.exec(promptTemplate)) !== null) {
      const macroName = match[1].trim();
      if (!macros.includes(macroName)) {
        macros.push(macroName);
      }
    }
    
    return macros;
  }

  async generateScenariosForPrompt(orgId, businessService, promptName, scenarioCount = 3) {
    try {
      // Get the prompt service
      if (!this.promptService) {
        this.promptService = this.orchestrator.promptService;
        if (!this.promptService) {
          throw new Error('PromptService not available');
        }
      }

      // Load the prompt file directly
      const promptPath = `C:\\Users\\jsmcd\\MCP\\Servient\\src\\prompts\\${businessService}\\${promptName}.md`;
      const promptTemplate = await this.promptService.loadPromptFile(promptPath);
      const macros = this.extractMacrosFromPrompt(promptTemplate);

      // Generate scenarios based on the prompt characteristics
      const scenarios = [];

      // Scenario 1: Minimal data
      if (scenarios.length < scenarioCount) {
        scenarios.push({
          name: 'Minimal Data',
          description: 'Test with minimal required data',
          inputData: await this.generateMinimalInputData(macros, businessService),
          expectedOutput: null
        });
      }

      // Scenario 2: Complex data
      if (scenarios.length < scenarioCount) {
        scenarios.push({
          name: 'Complex Data',
          description: 'Test with complex, realistic data',
          inputData: await this.generateComplexInputData(macros, businessService),
          expectedOutput: null
        });
      }

      // Scenario 3: Edge cases
      if (scenarios.length < scenarioCount) {
        scenarios.push({
          name: 'Edge Cases',
          description: 'Test with edge case data (empty, null, special characters)',
          inputData: this.generateEdgeCaseInputData(macros, businessService),
          expectedOutput: null
        });
      }

      // Additional scenarios if requested
      while (scenarios.length < scenarioCount) {
        scenarios.push({
          name: `Scenario ${scenarios.length + 1}`,
          description: `Generated test scenario ${scenarios.length + 1}`,
          inputData: await this.generateVariedInputData(macros, businessService, scenarios.length),
          expectedOutput: null
        });
      }

      this.logger.info('Generated test scenarios', {
        orgId,
        businessService,
        promptName,
        scenarioCount: scenarios.length,
        macros
      });

      return scenarios;

    } catch (error) {
      this.logger.error('Failed to generate scenarios', {
        orgId,
        businessService,
        promptName,
        error: error.message
      });
      throw error;
    }
  }

  async generateMinimalInputData(macros, businessService) {
    const data = {};

    for (const macro of macros) {
      const lowerMacro = macro.toLowerCase();

      if (lowerMacro.includes('org')) {
        // Get org ID from registry - NEVER hardcode
        const orgs = await this.orchestrator?.orgRegistry?.getAllOrgsWithPrimary?.() || [];
        data.orgId = orgs[0]?.orgId || null;
      } else if (lowerMacro.includes('user')) {
        data.userId = '005000000000000AAA';
        data.userName = 'test.user@example.com';
      } else if (lowerMacro.includes('object') || lowerMacro.includes('sobject')) {
        data.objectName = 'Account';
        data.objectType = 'Standard';
      } else if (lowerMacro.includes('field')) {
        data.fieldName = 'Name';
        data.fieldType = 'Text';
      } else if (lowerMacro.includes('workflow')) {
        data.workflowId = 'WF001';
        data.workflowName = 'Test Workflow';
      } else {
        // Generic fallback
        data[macro.toLowerCase()] = 'test_value';
      }
    }

    return data;
  }

  async generateComplexInputData(macros, businessService) {
    const data = await this.generateMinimalInputData(macros, businessService);
    
    // Add more complex data structures
    data.metadata = {
      apiVersion: '59.0',
      timestamp: new Date().toISOString(),
      environment: 'sandbox'
    };

    data.records = [
      { Id: '001000000000001AAA', Name: 'Acme Corp', Industry: 'Technology' },
      { Id: '001000000000002AAA', Name: 'Global Industries', Industry: 'Manufacturing' }
    ];

    data.criteria = {
      conditions: [
        { field: 'Industry', operator: 'equals', value: 'Technology' },
        { field: 'AnnualRevenue', operator: 'greaterThan', value: 1000000 }
      ],
      logicOperator: 'AND'
    };

    if (businessService === 'salesforce' || businessService === 'flow') {
      data.flowMetadata = {
        flowApiName: 'Sample_Flow',
        version: 1,
        status: 'Active',
        elements: ['Start', 'Decision', 'Action', 'End']
      };
    }

    return data;
  }

  generateEdgeCaseInputData(macros, businessService) {
    const data = {};
    
    for (const macro of macros) {
      const lowerMacro = macro.toLowerCase();
      
      if (lowerMacro.includes('name')) {
        data[macro.toLowerCase()] = ''; // Empty string
      } else if (lowerMacro.includes('id')) {
        data[macro.toLowerCase()] = null; // Null value
      } else if (lowerMacro.includes('text') || lowerMacro.includes('description')) {
        data[macro.toLowerCase()] = 'Special chars: !@#$%^&*()_+{}|:<>?[]\\;\'",./'; // Special characters
      } else {
        data[macro.toLowerCase()] = undefined; // Undefined value
      }
    }

    return data;
  }

  async generateVariedInputData(macros, businessService, index) {
    const variations = [
      async () => await this.generateMinimalInputData(macros, businessService),
      async () => await this.generateComplexInputData(macros, businessService),
      () => this.generateEdgeCaseInputData(macros, businessService)
    ];

    return await variations[index % variations.length]();
  }

  async cleanup() {
    this.logger.info('Cleaning up PromptChainTestingService');
    this.chains.clear();
    this.results.clear();
  }
}

