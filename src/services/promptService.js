// src/services/promptService.js - Complete Enhanced Implementation
import fs from 'fs/promises';
import path from 'path';
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class PromptService {
  constructor(orchestrator, eventSystem, config) {
    this.orchestrator = orchestrator;
    this.eventSystem = eventSystem;
    this.config = config;
    this.logger = new Logger('PromptService');
    
    // Cache
    this.templateCache = new Map();
    this.serviceCache = new Map();
    this.compiledPromptCache = new Map();
    
    // Directory structure - enhanced for full platform integration
    this.promptsDir = config.prompts?.directory || './src/prompts';
    this.systemPromptsDir = path.join(this.promptsDir, 'system');
    this.servicesPromptsDir = path.join(this.promptsDir, 'service');
    
    // Discovered structure - enhanced for orchestrator integration
    this.discoveredPrompts = {
      system: new Map(),
      services: new Map()
    };
    
    // Enhanced macros for orchestrator integration
    this.coreMacros = {
      'CURRENT_DATE': () => new Date().toISOString().split('T')[0],
      'CURRENT_DATETIME': () => new Date().toISOString(),
      'CURRENT_TIMESTAMP': () => Date.now(),
      'PLATFORM_INFO': () => 'Servient MCP Platform',
      'API_VERSION': () => this.config.api?.version || '1.0',
      
      // Orchestrator-aware macros
      'AVAILABLE_SERVICES': () => this.getAvailableServices(),
      'ACTIVE_AGENTS': () => this.getActiveAgents(),
      'SERVICE_MESH_STATUS': () => this.getServiceMeshStatus(),
      'WORKFLOW_STATE': () => this.getWorkflowStateInfo()
    };

    // Service mesh integration
    this.serviceMeshIntegration = {
      routingAware: config.serviceMesh?.routingAware !== false,
      loadBalancingPrompts: config.serviceMesh?.loadBalancingPrompts || false,
      contextualPrompts: config.serviceMesh?.contextualPrompts !== false
    };
  }

  async initialize() {
    try {
      this.registerMCPHandlers();
      await this.ensureDirectoryStructure();
      await this.waitForOrchestratorReady();
      await this.discoverServicesFromOrchestrator();
      await this.scanSystemPrompts();
      await this.scanServiceDirectories();
      await this.setupServiceMeshIntegration();
      await this.setupOrchestratorEventSubscriptions();
      
      this.logger.info('Enhanced PromptService initialized with full orchestrator integration', {
        discoveredServices: this.discoveredPrompts.services.size,
        systemPrompts: this.discoveredPrompts.system.size,
        serviceMeshIntegration: this.serviceMeshIntegration.routingAware,
        structure: 'controller-based with orchestrator awareness'
      });
      
    } catch (error) {
      this.logger.error('Failed to initialize PromptService', error);
      throw new AppError('PromptService initialization failed', 500, 'PROMPT_SERVICE_INIT_ERROR');
    }
  }

  async waitForOrchestratorReady() {
    let attempts = 0;
    const maxAttempts = 50;
    
    while (attempts < maxAttempts) {
      if (this.orchestrator && typeof this.orchestrator === 'object') {
        if (this.orchestrator.metaAgentRouter || this.orchestrator.debugLogAgent) {
          this.logger.debug('Orchestrator is ready for service discovery');
          return;
        }
      }
      
      attempts++;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    this.logger.warn('Orchestrator may not be fully ready, proceeding with discovery');
  }

  async ensureDirectoryStructure() {
    const directories = [
      this.promptsDir,
      this.systemPromptsDir,
      this.servicesPromptsDir
    ];
    
    for (const dir of directories) {
      try {
        await fs.access(dir);
      } catch (error) {
        if (error.code === 'ENOENT') {
          await fs.mkdir(dir, { recursive: true });
          this.logger.info(`Created directory: ${dir}`);
        }
      }
    }
  }

  async discoverServicesFromOrchestrator() {
    const discoveredServices = [];
    const orchestratorProps = Object.getOwnPropertyNames(this.orchestrator);
    
    for (const prop of orchestratorProps) {
      let serviceName = null;
      let serviceType = null;
      
      if (prop.endsWith('Service') && 
          this.orchestrator[prop] && 
          typeof this.orchestrator[prop] === 'object' &&
          prop !== 'promptService') {
        
        serviceName = this.convertServicePropertyToName(prop);
        serviceType = 'service';
      }
      else if (prop.endsWith('Agent') && 
               this.orchestrator[prop] && 
               typeof this.orchestrator[prop] === 'object') {
        
        serviceName = this.convertAgentPropertyToName(prop);
        serviceType = 'agent';
      }
      else if (['metaAgentRouter', 'workflowStateManager', 'serviceMeshGateway'].includes(prop) &&
               this.orchestrator[prop] && 
               typeof this.orchestrator[prop] === 'object') {
        
        serviceName = this.convertSpecialPropertyToName(prop);
        serviceType = 'orchestrator-component';
      }
      
      if (serviceName) {
        discoveredServices.push(serviceName);
        
        this.discoveredPrompts.services.set(serviceName, {
          propertyName: prop,
          serviceType,
          directoryExists: false,
          hasServiceSystem: false,
          hasPlan: false,
          tasks: new Map(),
          executionVariants: new Map(),
          capabilities: this.getServiceCapabilities(prop),
          isAgent: serviceType === 'agent',
          isService: serviceType === 'service',
          isOrchestratorComponent: serviceType === 'orchestrator-component',
          prompts: {
            'action-plans': [],
            'action-execution': [],
            'tasks': []
          }
        });
      }
    }
    
    this.logger.info(`Discovered ${discoveredServices.length} services/agents from orchestrator:`, {
      services: discoveredServices,
      breakdown: this.getServiceTypeBreakdown()
    });
    
    return discoveredServices;
  }

  getServiceCapabilities(propertyName) {
    try {
      const serviceInstance = this.orchestrator[propertyName];
      
      if (serviceInstance && typeof serviceInstance.getCapabilities === 'function') {
        return serviceInstance.getCapabilities();
      }
      
      if (serviceInstance && serviceInstance.capabilities) {
        return serviceInstance.capabilities;
      }
      
      return this.inferServiceCapabilities(propertyName);
      
    } catch (error) {
      this.logger.debug(`Could not get capabilities for ${propertyName}:`, error);
      return [];
    }
  }

  inferServiceCapabilities(propertyName) {
    const capabilityMap = {
      'debugLogAgent': ['log_analysis', 'trace_flags', 'execution_context'],
      'apexAgent': ['code_analysis', 'performance_analysis', 'security_review'],
      'flowAgent': ['flow_analysis', 'bottleneck_detection', 'optimization'],
      'deploymentAgent': ['deployment_analysis', 'rollback_guidance', 'change_correlation'],
      'metaAgentRouter': ['agent_coordination', 'workflow_orchestration', 'cross_domain_analysis'],
      'workflowOrchestrationService': ['workflow_execution', 'process_automation', 'approval_workflows'],
      'metadataIngestionService': ['metadata_ingestion', 'org_analysis', 'customer_profiling'],
      'businessIntelligenceService': ['data_analysis', 'insights_generation', 'forecasting']
    };
    
    return capabilityMap[propertyName] || [];
  }

  convertServicePropertyToName(propertyName) {
    return propertyName
      .replace(/Service$/, '')
      .replace(/([A-Z])/g, '-$1')
      .toLowerCase()
      .replace(/^-/, '');
  }

  convertAgentPropertyToName(propertyName) {
    return propertyName
      .replace(/Agent$/, '-agent')
      .replace(/([A-Z])/g, '-$1')
      .toLowerCase()
      .replace(/^-/, '');
  }

  convertSpecialPropertyToName(propertyName) {
    return propertyName
      .replace(/([A-Z])/g, '-$1')
      .toLowerCase()
      .replace(/^-/, '');
  }

  async scanSystemPrompts() {
    try {
      const files = await fs.readdir(this.systemPromptsDir);
      
      for (const file of files) {
        if (file.endsWith('.md') || file.endsWith('.txt')) {
          const promptType = file.replace(/\.(md|txt)$/, '').replace('system_', '');
          this.discoveredPrompts.system.set(promptType, {
            filename: file,
            path: path.join(this.systemPromptsDir, file),
            type: 'system'
          });
        }
      }
      
      this.logger.debug(`Found ${this.discoveredPrompts.system.size} global system prompts`);
      
    } catch (error) {
      if (error.code === 'ENOENT') {
        this.logger.debug('System prompts directory does not exist yet');
      } else {
        this.logger.warn('Error scanning system prompts:', error);
      }
    }
  }

  async scanServiceDirectories() {
    try {
      const serviceDirectories = await this.getServiceDirectories();
      
      for (const serviceDir of serviceDirectories) {
        await this.scanSingleServiceDirectory(serviceDir);
      }
      
      for (const serviceName of this.discoveredPrompts.services.keys()) {
        if (!serviceDirectories.includes(serviceName)) {
          this.logger.debug(`Service ${serviceName} exists in orchestrator but has no prompt directory`);
        }
      }
      
    } catch (error) {
      this.logger.error('Failed to scan service directories:', error);
    }
  }

  async getServiceDirectories() {
    try {
      const entries = await fs.readdir(this.servicesPromptsDir, { withFileTypes: true });
      return entries
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name);
        
    } catch (error) {
      if (error.code === 'ENOENT') {
        this.logger.debug('Services prompts directory does not exist yet');
        return [];
      }
      throw error;
    }
  }

  async scanSingleServiceDirectory(serviceName) {
    try {
      const serviceDir = path.join(this.servicesPromptsDir, serviceName);
      
      if (!this.discoveredPrompts.services.has(serviceName)) {
        this.discoveredPrompts.services.set(serviceName, {
          propertyName: null,
          directoryExists: true,
          hasServiceSystem: false,
          hasPlan: false,
          tasks: new Map(),
          executionVariants: new Map(),
          prompts: {
            'action-plans': [],
            'action-execution': [],
            'tasks': []
          }
        });
      }
      
      const serviceInfo = this.discoveredPrompts.services.get(serviceName);
      serviceInfo.directoryExists = true;
      
      const files = await fs.readdir(serviceDir);
      
      for (const file of files) {
        if (file.endsWith('.md')) {
          await this.processServiceFile(serviceName, file, serviceDir, serviceInfo);
        } else if (file.endsWith('.txt')) {
          await this.processLegacyServiceFile(serviceName, file, serviceDir, serviceInfo);
        }
      }
      
      await this.scanExecutionDirectory(serviceName, serviceDir, serviceInfo);
      
      this.logger.debug(`Scanned service directory: ${serviceName}`, {
        hasServiceSystem: serviceInfo.hasServiceSystem,
        hasPlan: serviceInfo.hasPlan,
        tasks: serviceInfo.tasks.size,
        executionVariants: serviceInfo.executionVariants.size,
        actionPlans: serviceInfo.prompts['action-plans'].length,
        actionExecution: serviceInfo.prompts['action-execution'].length,
        legacyTasks: serviceInfo.prompts['tasks'].length
      });
      
    } catch (error) {
      this.logger.error(`Failed to scan service directory ${serviceName}:`, error);
    }
  }

  async processServiceFile(serviceName, filename, serviceDir, serviceInfo) {
    const filePath = path.join(serviceDir, filename);
    const baseName = filename.replace('.md', '');
    
    if (baseName === 'system') {
      serviceInfo.hasServiceSystem = true;
      serviceInfo.serviceSystemPath = filePath;
    } else if (baseName === 'plan') {
      serviceInfo.hasPlan = true;
      serviceInfo.planPath = filePath;
    } else if (baseName.startsWith('task_')) {
      const taskName = baseName.replace('task_', '');
      serviceInfo.tasks.set(taskName, {
        name: taskName,
        filename,
        path: filePath,
        type: 'task'
      });
    }
  }

  async processLegacyServiceFile(serviceName, filename, serviceDir, serviceInfo) {
    const promptInfo = this.parseServicePromptFile(serviceName, filename, serviceDir);
    
    if (promptInfo) {
      const { promptType, action } = promptInfo;
      serviceInfo.prompts[promptType].push({
        action,
        filename,
        path: path.join(serviceDir, filename),
        type: promptType
      });
    }
  }

  async scanExecutionDirectory(serviceName, serviceDir, serviceInfo) {
    try {
      const executionDir = path.join(serviceDir, 'execution');
      const executionFiles = await fs.readdir(executionDir);
      
      for (const file of executionFiles) {
        if (file.endsWith('.md')) {
          const variantName = file.replace('.md', '');
          serviceInfo.executionVariants.set(variantName, {
            name: variantName,
            filename: file,
            path: path.join(executionDir, file),
            type: 'execution'
          });
        }
      }
      
    } catch (error) {
      if (error.code !== 'ENOENT') {
        this.logger.warn(`Failed to scan execution directory for ${serviceName}:`, error);
      }
    }
  }

  parseServicePromptFile(serviceName, filename, serviceDir) {
    const baseName = filename.replace('.txt', '');
    
    if (baseName.startsWith('action_plan_')) {
      return {
        promptType: 'action-plans',
        action: baseName.replace('action_plan_', '') || 'default'
      };
    }
    
    if (baseName.startsWith('action_execution_')) {
      return {
        promptType: 'action-execution',
        action: baseName.replace('action_execution_', '') || 'default'
      };
    }
    
    if (baseName.startsWith('task_')) {
      return {
        promptType: 'tasks',
        action: baseName.replace('task_', '') || 'default'
      };
    }
    
    this.logger.warn(`Unknown legacy prompt file pattern: ${filename} in service ${serviceName}`);
    return null;
  }

  async buildPrompt(serviceName, promptType = 'controller', variables = {}) {
    const cacheKey = `${serviceName}:${promptType}:${JSON.stringify(variables)}`;
    
    if (this.compiledPromptCache.has(cacheKey)) {
      const cached = this.compiledPromptCache.get(cacheKey);
      if (Date.now() - cached.timestamp < 60000) {
        return cached.prompt;
      }
    }

    const serviceInfo = this.discoveredPrompts.services.get(serviceName);
    
    if (!serviceInfo) {
      throw new AppError(`Service not found: ${serviceName}`, 404, 'SERVICE_NOT_FOUND');
    }

    if (!serviceInfo.directoryExists) {
      return await this.buildDynamicPrompt(serviceName, serviceInfo, promptType, variables);
    }

    const promptComponents = await this.loadPromptComponents(serviceInfo);
    
    const enhancedVariables = {
      ...variables,
      serviceName,
      promptType,
      orchestratorContext: await this.getOrchestratorContext(),
      serviceCapabilities: serviceInfo.capabilities,
      availableServices: this.getAvailableServicesList(),
      meshContext: this.serviceMeshIntegration.contextualPrompts ? 
        await this.getServiceMeshContext(serviceName) : null
    };

    const combinedPrompt = await this.buildEnhancedControllerPrompt(
      promptComponents, 
      enhancedVariables,
      serviceInfo
    );

    const finalPrompt = await this.buildPromptWithMacros(combinedPrompt, enhancedVariables);

    const result = {
      prompt: finalPrompt,
      components: promptComponents,
      serviceName,
      serviceType: serviceInfo.serviceType,
      promptType,
      isController: true,
      availableTasks: Array.from(serviceInfo.tasks.keys()),
      availableExecutionVariants: Array.from(serviceInfo.executionVariants.keys()),
      capabilities: serviceInfo.capabilities,
      orchestratorIntegration: true,
      timestamp: new Date().toISOString()
    };

    this.compiledPromptCache.set(cacheKey, {
      prompt: result,
      timestamp: Date.now()
    });

    return result;
  }

  async buildDynamicPrompt(serviceName, serviceInfo, promptType, variables) {
    this.logger.debug(`Building dynamic prompt for ${serviceName}`);
    
    const systemPrompt = await this.getSystemPrompt('core');
    const dynamicPrompt = await this.generateDynamicControllerPrompt(serviceName, serviceInfo, variables);

    return {
      prompt: dynamicPrompt,
      serviceName,
      serviceType: serviceInfo.serviceType,
      promptType: 'dynamic',
      isController: true,
      isDynamic: true,
      capabilities: serviceInfo.capabilities,
      systemPrompt: systemPrompt.prompt,
      timestamp: new Date().toISOString()
    };
  }

  async generateDynamicControllerPrompt(serviceName, serviceInfo, variables) {
    const capabilities = serviceInfo.capabilities || [];
    const serviceType = serviceInfo.serviceType;
    
    let prompt = `# ${serviceName.toUpperCase().replace(/-/g, ' ')} Controller\n\n`;
    
    if (serviceType === 'agent') {
      prompt += `You are the intelligent controller for the ${serviceName} agent. You specialize in domain-specific analysis and coordination with other agents through the meta-agent router.\n\n`;
    } else if (serviceType === 'service') {
      prompt += `You are the intelligent controller for the ${serviceName} service. You manage complex operations and coordinate with other services in the platform.\n\n`;
    } else {
      prompt += `You are the intelligent controller for the ${serviceName} orchestrator component. You coordinate platform-level operations.\n\n`;
    }
    
    if (capabilities.length > 0) {
      prompt += `## Your Capabilities\n`;
      for (const capability of capabilities) {
        prompt += `- ${capability.replace(/_/g, ' ')}\n`;
      }
      prompt += '\n';
    }
    
    prompt += `## Available Context\n`;
    prompt += `- Orchestrator: {{ORCHESTRATOR_CONTEXT}}\n`;
    prompt += `- Available Services: {{AVAILABLE_SERVICES}}\n`;
    prompt += `- Service Mesh: {{SERVICE_MESH_STATUS}}\n\n`;
    
    prompt += `## Controller Responsibilities\n`;
    prompt += `- Analyze incoming requests and determine appropriate actions\n`;
    prompt += `- Coordinate with other services/agents as needed\n`;
    prompt += `- Provide clear, actionable results\n`;
    prompt += `- Handle errors gracefully and suggest alternatives\n`;
    
    return prompt;
  }

  async loadPromptComponents(serviceInfo) {
    const components = {
      serviceSystem: null,
      plan: null,
      tasks: new Map(),
      execution: null,
      orchestratorIntegration: null,
      meshCoordination: null
    };

    if (serviceInfo.hasServiceSystem) {
      components.serviceSystem = await this.loadPromptFile(serviceInfo.serviceSystemPath);
    }

    if (serviceInfo.hasPlan) {
      components.plan = await this.loadPromptFile(serviceInfo.planPath);
    }

    for (const [taskName, taskInfo] of serviceInfo.tasks) {
      components.tasks.set(taskName, await this.loadPromptFile(taskInfo.path));
    }

    await this.loadEnhancedComponents(serviceInfo, components);

    return components;
  }

  async loadEnhancedComponents(serviceInfo, components) {
    try {
      const serviceDir = path.dirname(serviceInfo.serviceSystemPath || 
                                    path.join(this.servicesPromptsDir, serviceInfo.propertyName));
      
      const orchestratorPath = path.join(serviceDir, 'orchestrator.md');
      try {
        await fs.access(orchestratorPath);
        components.orchestratorIntegration = await this.loadPromptFile(orchestratorPath);
      } catch (error) {
        // File doesn't exist
      }

      const meshPath = path.join(serviceDir, 'mesh.md');
      try {
        await fs.access(meshPath);
        components.meshCoordination = await this.loadPromptFile(meshPath);
      } catch (error) {
        // File doesn't exist
      }
      
    } catch (error) {
      this.logger.debug('No enhanced components found, using standard structure');
    }
  }

  async buildEnhancedControllerPrompt(components, variables, serviceInfo) {
    const sections = [];

    if (components.serviceSystem) {
      sections.push('# SERVICE CONTROLLER INSTRUCTIONS\n' + components.serviceSystem);
    }

    if (components.orchestratorIntegration) {
      sections.push('# ORCHESTRATOR INTEGRATION\n' + components.orchestratorIntegration);
    } else {
      sections.push(await this.buildDefaultOrchestratorIntegration(serviceInfo, variables));
    }

    if (components.meshCoordination) {
      sections.push('# SERVICE MESH COORDINATION\n' + components.meshCoordination);
    } else if (this.serviceMeshIntegration.contextualPrompts) {
      sections.push(await this.buildDefaultMeshCoordination(serviceInfo, variables));
    }

    if (components.plan) {
      sections.push('# ORCHESTRATION PLAN\n' + components.plan);
    }

    if (components.tasks.size > 0) {
      sections.push('# AVAILABLE TASKS');
      sections.push('You have the following tasks available to execute:');
      
      for (const [taskName, taskContent] of components.tasks) {
        sections.push(`\n## TASK: ${taskName.toUpperCase()}\n${taskContent}`);
      }
    }

    sections.push(await this.buildEnhancedControllerResponsibilities(serviceInfo, variables));

    return sections.join('\n\n---\n\n');
  }

  async buildDefaultOrchestratorIntegration(serviceInfo, variables) {
    return `# ORCHESTRATOR INTEGRATION

You are part of the Servient Platform orchestrator ecosystem. You have access to:

## Available Services
{{AVAILABLE_SERVICES}}

## Active Agents
{{ACTIVE_AGENTS}}

## Cross-Service Coordination
- Use the orchestrator context to understand the current state
- Coordinate with other services through the service mesh
- Share state through the workflow state manager when appropriate
- Emit events for cross-service coordination

## Service Type: ${serviceInfo.serviceType}
${serviceInfo.isAgent ? '- You are a domain-specific agent that can be coordinated by the meta-agent router' : ''}
${serviceInfo.isService ? '- You are a platform service that provides capabilities to other components' : ''}
${serviceInfo.isOrchestratorComponent ? '- You are a core orchestrator component managing platform operations' : ''}
`;
  }

  async buildDefaultMeshCoordination(serviceInfo, variables) {
    return `# SERVICE MESH COORDINATION

You operate within an intelligent service mesh that provides:

## Mesh Capabilities
- Circuit breaker protection
- Load balancing across instances
- Distributed tracing
- Service health monitoring
- Intelligent routing

## Mesh Integration
- Your responses may be cached and load balanced
- Report health status through your execution results
- Consider downstream service health in your decisions
- Use circuit breaker patterns for external dependencies

## Service Mesh Status
{{SERVICE_MESH_STATUS}}
`;
  }

  async buildEnhancedControllerResponsibilities(serviceInfo, variables) {
    return `# ENHANCED CONTROLLER RESPONSIBILITIES

As an intelligent service controller, you must:

## Decision Making
- Analyze requests using your specialized capabilities: ${serviceInfo.capabilities?.join(', ') || 'general capabilities'}
- Choose appropriate tasks and execution strategies
- Adapt to the current orchestrator context

## Cross-Service Coordination
${serviceInfo.isAgent ? '- Coordinate with other agents through the meta-agent router when needed' : ''}
${serviceInfo.isService ? '- Integrate with other platform services for complex operations' : ''}
- Use workflow state management for long-running operations
- Emit appropriate events for orchestrator coordination

## Quality and Performance
- Provide clear, actionable results
- Include confidence levels in your analysis
- Suggest next steps and alternative approaches
- Handle errors gracefully with fallback strategies

## Context Awareness
- Consider the current orchestrator state: {{ORCHESTRATOR_CONTEXT}}
- Leverage available platform capabilities: {{AVAILABLE_SERVICES}}
- Adapt to service mesh conditions: {{SERVICE_MESH_STATUS}}

YOU are the intelligent decision-maker for this service. Use your capabilities wisely and coordinate effectively with the broader platform.
`;
  }

  async getSystemPrompt(type = 'core') {
    const systemPrompt = this.discoveredPrompts.system.get(type);
    
    if (!systemPrompt) {
      throw new AppError(`System prompt not found: ${type}`, 404, 'SYSTEM_PROMPT_NOT_FOUND');
    }
    
    const content = await this.loadPromptFile(systemPrompt.path);
    
    return {
      prompt: content,
      type: 'system',
      promptType: type,
      level: 1,
      enforcesDomainBoundaries: type === 'domain_boundaries',
      timestamp: new Date().toISOString()
    };
  }

  async getPromptForService(serviceName, action, promptType = 'auto', context = {}) {
    const serviceInfo = this.discoveredPrompts.services.get(serviceName);
    
    if (!serviceInfo) {
      throw new AppError(`Service not found: ${serviceName}`, 404, 'SERVICE_NOT_FOUND');
    }

    if (!serviceInfo.directoryExists) {
      throw new AppError(`No prompts directory for service: ${serviceName}`, 404, 'SERVICE_PROMPTS_NOT_FOUND');
    }

    if (promptType === 'auto') {
      promptType = this.determinePromptType(action, context);
    }

    let prompts, promptInfo;
    
    // Handle task_ files stored in tasks Map
    if (promptType === 'tasks' && serviceInfo.tasks && serviceInfo.tasks.has(action)) {
      promptInfo = serviceInfo.tasks.get(action);
    } else {
      // Handle legacy prompts stored in prompts arrays
      prompts = serviceInfo.prompts[promptType];
      if (!prompts || prompts.length === 0) {
        throw new AppError(
          `No ${promptType} prompts found for service: ${serviceName}`,
          404,
          'PROMPT_TYPE_NOT_FOUND'
        );
      }
      
      promptInfo = prompts.find(p => p.action === action);
      if (!promptInfo) {
        promptInfo = prompts.find(p => p.action === 'default') || prompts[0];
      }
    }

    if (!promptInfo) {
      throw new AppError(
        `No prompt found for ${serviceName}:${action} (${promptType})`,
        404,
        'PROMPT_NOT_FOUND'
      );
    }

    const template = await this.loadPromptFile(promptInfo.path);
    
    // DEBUG STAGE 3: Context received in PromptService
    const fullContext = {
      ...context,
      serviceName,
      action,
      promptType
    };
    
    this.logger.info('🐛 STAGE 3 - PromptService context:', {
      serviceName,
      action,
      promptType,
      contextKeys: Object.keys(fullContext),
      hasWorkflowData: !!fullContext.workflowData,
      workflowDataType: typeof fullContext.workflowData,
      templateContainsPlaceholder: template.includes('{{workflowData}}')
    });
    
    const finalPrompt = await this.buildPromptWithMacros(template, fullContext);

    const systemPromptData = await this.getSystemPrompt('core');
    return {
      systemPrompt: systemPromptData.prompt,
      prompt: finalPrompt,
      type: promptType,
      level: this.getPromptLevel(promptType),
      serviceName,
      action: promptInfo.action,
      context,
      timestamp: new Date().toISOString()
    };
  }

  async buildPromptWithMacros(template, context = {}) {
    let result = template;
    
    const macroMatches = template.match(/\{\{([^}]+)\}\}/g) || [];
    const macros = [...new Set(macroMatches)];
    
    // DEBUG STAGE 4: Macro processing
    this.logger.info('🐛 STAGE 4 - buildPromptWithMacros:', {
      macrosFound: macros,
      contextKeys: Object.keys(context),
      hasWorkflowDataInContext: !!context.workflowData,
      hasQuestionInContext: !!context.question,
      questionValue: context.question
    });
    
    for (const macroMatch of macros) {
      const macroName = macroMatch.replace(/[{}]/g, '');
      const macroValue = await this.resolveMacro(macroName, context);
      
      // DEBUG STAGE 5: Individual macro resolution
      this.logger.info('🐛 STAGE 5 - macro resolution:', {
        macroMatch,
        macroName,
        macroValue: macroValue?.substring(0, 50) + '...',
        macroValueType: typeof macroValue
      });
      
      // Escape special regex characters properly
      const escapedMatch = macroMatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escapedMatch, 'g');
      const beforeReplace = result.includes(macroMatch);
      result = result.replace(regex, macroValue);
      const afterReplace = result.includes(macroMatch);
      
      this.logger.info('🐛 STAGE 5b - replacement result:', {
        macroMatch,
        beforeReplace,
        afterReplace,
        regexPattern: regex.toString()
      });
    }
    
    // DEBUG STAGE 6: Final result
    this.logger.info('🐛 STAGE 6 - Final prompt result:', {
      stillContainsPlaceholder: result.includes('{{workflowData}}'),
      resultLength: result.length,
      containsWorkflowJSON: result.includes('"TableEnumOrId"')
    });
    
    return result;
  }

  async resolveMacro(macroName, context) {
    try {
      if (context[macroName] !== undefined) {
        const value = context[macroName];

        // JSON stringify any object/array values for proper template substitution
        if (value !== null && typeof value === 'object') {
          return JSON.stringify(value, null, 2);
        }

        return String(value);
      }
      
      const macroFunction = this.coreMacros[macroName];
      if (macroFunction) {
        if (typeof macroFunction === 'function') {
          const result = await macroFunction();
          return String(result);
        }
        return String(macroFunction);
      }
      
      if (macroName === 'ORCHESTRATOR_CONTEXT') {
        return await this.getOrchestratorContextString(context);
      }
      
      if (macroName === 'SERVICE_CAPABILITIES' && context.serviceName) {
        const serviceInfo = this.discoveredPrompts.services.get(context.serviceName);
        return serviceInfo?.capabilities?.join(', ') || 'No specific capabilities';
      }

      if (macroName === 'MESH_ROUTING_CONTEXT' && context.meshContext) {
        return JSON.stringify(context.meshContext, null, 2);
      }
      
      if (macroName === 'ORG_CONTEXT' && context.orgId) {
        return `Organization: ${context.orgId}`;
      }
      
      if (macroName === 'USER_CONTEXT' && context.userId) {
        return `User: ${context.userId} | Org: ${context.orgId || 'unknown'}`;
      }
      
      if (macroName === 'SERVICE_CONTEXT' && context.serviceName) {
        return `Service: ${context.serviceName}`;
      }
      
      if (macroName.includes('.')) {
        const [objectName, property] = macroName.split('.');
        const object = context[objectName];
        
        if (object && typeof object === 'object') {
          return String(object[property] || `[${macroName}]`);
        }
      }
      
      this.logger.debug(`Unresolved macro: ${macroName}`, { macroName, contextKeys: Object.keys(context) });
      return `[${macroName}]`;
      
    } catch (error) {
      this.logger.error(`Error resolving macro ${macroName}:`, error);
      return `[ERROR:${macroName}]`;
    }
  }

  async loadPromptFile(filePath) {
    const cacheKey = `file:${filePath}`;
    
    if (this.templateCache.has(cacheKey)) {
      const cached = this.templateCache.get(cacheKey);
      if (Date.now() - cached.timestamp < 300000) {
        return cached.content;
      }
    }
    
    try {
      const content = await fs.readFile(filePath, 'utf8');
      
      this.templateCache.set(cacheKey, {
        content,
        timestamp: Date.now()
      });
      
      return content;
      
    } catch (error) {
      throw new AppError(`Failed to load prompt file: ${filePath}`, 500, 'PROMPT_FILE_ERROR');
    }
  }

  registerMCPHandlers() {
    this.logger.info('Registering enhanced PromptService MCP handlers');
    
    this.orchestrator.registerMCPHandler('prompts/build', this.handleMCPBuildPrompt.bind(this));
    this.orchestrator.registerMCPHandler('prompts/get-controller', this.handleMCPGetControllerPrompt.bind(this));
    this.orchestrator.registerMCPHandler('prompts/get-for-service', this.handleMCPGetPrompt.bind(this));
    this.orchestrator.registerMCPHandler('prompts/get-system', this.handleMCPGetSystemPrompt.bind(this));
    this.orchestrator.registerMCPHandler('prompts/get-template', this.handleMCPGetTemplate.bind(this));
    this.orchestrator.registerMCPHandler('prompts/refresh-discovery', this.handleMCPRefreshDiscovery.bind(this));
    this.orchestrator.registerMCPHandler('prompts/list-services', this.handleMCPListServices.bind(this));
    this.orchestrator.registerMCPHandler('prompts/statistics', this.handleMCPGetStatistics.bind(this));
    
    this.logger.info('Enhanced PromptService MCP handlers registered successfully');
  }

  async setupServiceMeshIntegration() {
    if (!this.serviceMeshIntegration.routingAware) return;

    this.logger.debug('Setting up service mesh integration for prompt service');

    if (this.orchestrator.serviceMeshGateway) {
      this.orchestrator.serviceMeshGateway.registerRoute({
        path: '/api/prompts/*',
        service: 'promptService',
        timeout: 30000,
        promptAware: true
      });
    }
  }

  async setupOrchestratorEventSubscriptions() {
    if (!this.eventSystem) return;

    this.eventSystem.subscribe('service.registered', async (event) => {
      this.logger.debug('New service registered, refreshing discovery');
      await this.discoverServicesFromOrchestrator();
    });

    this.eventSystem.subscribe('agent.coordination.started', async (event) => {
      this.clearCacheForService(event.data.agentName);
    });

    this.eventSystem.subscribe('workflow.state.changed', async (event) => {
      this.updateWorkflowContext(event.data);
    });
  }

  async handleMCPBuildPrompt(mcpRequest) {
    try {
      const { body, requestId, orgId, userId } = mcpRequest;
      
      if (!body?.serviceName) {
        throw new AppError('serviceName is required', 400, 'MISSING_SERVICE_NAME');
      }

      const { serviceName, promptType = 'controller', variables = {} } = body;

      const enhancedVariables = {
        ...variables,
        orgId,
        userId,
        requestId,
        requestContext: {
          timestamp: new Date().toISOString(),
          source: 'mcp_request'
        }
      };

      const result = await this.buildPrompt(serviceName, promptType, enhancedVariables);

      return {
        success: true,
        result,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Build prompt MCP request failed:', error);
      throw error;
    }
  }

  async handleMCPGetControllerPrompt(mcpRequest) {
    try {
      const { body, requestId } = mcpRequest;
      
      if (!body?.serviceName) {
        throw new AppError('serviceName is required', 400, 'MISSING_SERVICE_NAME');
      }

      const result = await this.buildPrompt(body.serviceName, 'controller', body.variables || {});

      return {
        success: true,
        result,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Get controller prompt MCP request failed:', error);
      throw error;
    }
  }

  async handleMCPGetPrompt(mcpRequest) {
    try {
      const { orgId, userId, body, requestId } = mcpRequest;
      
      if (!body || !body.serviceName) {
        throw new AppError('serviceName is required', 400, 'MISSING_SERVICE_NAME');
      }

      const { serviceName, action = 'default', promptType = 'auto', context = {} } = body;

      const result = await this.getPromptForService(serviceName, action, promptType, {
        ...context,
        orgId,
        userId,
        requestId
      });

      return {
        success: true,
        result,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Get prompt MCP request failed:', error);
      throw error;
    }
  }

  async handleMCPGetSystemPrompt(mcpRequest) {
    try {
      const { body, requestId } = mcpRequest;
      const { type = 'core' } = body || {};

      const result = await this.getSystemPrompt(type);

      return {
        success: true,
        result,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Get system prompt MCP request failed:', error);
      throw error;
    }
  }

  async handleMCPGetTemplate(mcpRequest) {
    try {
      const { body, requestId } = mcpRequest;
      
      if (!body || !body.templateName) {
        throw new AppError('templateName is required', 400, 'MISSING_TEMPLATE_NAME');
      }

      const { templateName, variables = {} } = body;

      this.logger.debug(`Getting template ${templateName} with variables:`, Object.keys(variables));

      const result = await this.getPrompt(templateName, variables);

      // Verify the substitution worked
      if (variables.question && result.prompt.includes('{{question}}')) {
        this.logger.warn('Template substitution failed - {{question}} still present');
      }

      return {
        success: true,
        result,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Get template MCP request failed:', error);
      throw error;
    }
  }

  async handleMCPRefreshDiscovery(mcpRequest) {
    try {
      const { requestId } = mcpRequest;

      this.logger.info('Refreshing service discovery via MCP');

      this.serviceCache.clear();
      this.templateCache.clear();
      
      await this.discoverServicesFromOrchestrator();
      await this.scanSystemPrompts();
      await this.scanServiceDirectories();

      const stats = this.getServiceStatistics();

      return {
        success: true,
        result: {
          message: 'Service discovery refreshed successfully',
          statistics: stats
        },
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Refresh discovery MCP request failed:', error);
      throw error;
    }
  }

  async handleMCPListServices(mcpRequest) {
    try {
      const { requestId } = mcpRequest;

      const services = [];
      
      for (const [serviceName, serviceInfo] of this.discoveredPrompts.services) {
        services.push({
          name: serviceName,
          propertyName: serviceInfo.propertyName,
          directoryExists: serviceInfo.directoryExists,
          hasServiceSystem: serviceInfo.hasServiceSystem,
          hasPlan: serviceInfo.hasPlan,
          tasks: Array.from(serviceInfo.tasks.keys()),
          executionVariants: Array.from(serviceInfo.executionVariants.keys()),
          promptCounts: {
            actionPlans: serviceInfo.prompts['action-plans'].length,
            actionExecution: serviceInfo.prompts['action-execution'].length,
            tasks: serviceInfo.prompts['tasks'].length
          },
          totalPrompts: serviceInfo.prompts['action-plans'].length + 
                       serviceInfo.prompts['action-execution'].length + 
                       serviceInfo.prompts['tasks'].length +
                       serviceInfo.tasks.size +
                       serviceInfo.executionVariants.size
        });
      }

      return {
        success: true,
        result: {
          services,
          totalServices: services.length,
          systemPrompts: Array.from(this.discoveredPrompts.system.keys()),
          structure: 'enhanced controller-based + legacy support'
        },
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('List services MCP request failed:', error);
      throw error;
    }
  }

  async handleMCPGetStatistics(mcpRequest) {
    try {
      const { requestId } = mcpRequest;
      const stats = this.getServiceStatistics();

      return {
        success: true,
        result: stats,
        requestId,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Get statistics MCP request failed:', error);
      throw error;
    }
  }

  determinePromptType(action, context) {
    if (action && (action.includes('plan') || context.needsPlan)) {
      return 'action-plans';
    }
    
    if (action && (action.includes('execute') || context.isExecution)) {
      return 'action-execution';
    }
    
    return 'tasks';
  }

  getPromptLevel(promptType) {
    switch (promptType) {
      case 'action-plans': return 2;
      case 'action-execution': return 3;
      case 'tasks': return 4;
      default: return 1;
    }
  }

  getServiceStatistics() {
    const stats = {
      totalServices: this.discoveredPrompts.services.size,
      systemPrompts: this.discoveredPrompts.system.size,
      cachedTemplates: this.templateCache.size,
      directoryStructure: 'enhanced controller-based',
      services: {}
    };
    
    for (const [serviceName, serviceInfo] of this.discoveredPrompts.services) {
      stats.services[serviceName] = {
        propertyName: serviceInfo.propertyName,
        directoryExists: serviceInfo.directoryExists,
        hasServiceSystem: serviceInfo.hasServiceSystem,
        hasPlan: serviceInfo.hasPlan,
        tasks: serviceInfo.tasks.size,
        executionVariants: serviceInfo.executionVariants.size,
        actionPlans: serviceInfo.prompts['action-plans'].length,
        actionExecution: serviceInfo.prompts['action-execution'].length,
        legacyTasks: serviceInfo.prompts['tasks'].length
      };
    }
    
    return stats;
  }

  getAvailableServices() {
    const services = [];
    for (const [serviceName, serviceInfo] of this.discoveredPrompts.services) {
      services.push({
        name: serviceName,
        type: serviceInfo.serviceType,
        capabilities: serviceInfo.capabilities
      });
    }
    return JSON.stringify(services, null, 2);
  }

  getActiveAgents() {
    const agents = [];
    for (const [serviceName, serviceInfo] of this.discoveredPrompts.services) {
      if (serviceInfo.isAgent) {
        agents.push({
          name: serviceName,
          capabilities: serviceInfo.capabilities
        });
      }
    }
    return JSON.stringify(agents, null, 2);
  }

  getServiceMeshStatus() {
    if (this.orchestrator.serviceMeshGateway) {
      return 'Service mesh active with intelligent routing';
    }
    return 'Service mesh not available';
  }

  getWorkflowStateInfo() {
    if (this.orchestrator.workflowStateManager) {
      const activeWorkflows = this.orchestrator.workflowStateManager.activeWorkflows?.size || 0;
      const activeInvestigations = this.orchestrator.workflowStateManager.activeInvestigations?.size || 0;
      return `Active workflows: ${activeWorkflows}, Active investigations: ${activeInvestigations}`;
    }
    return 'Workflow state manager not available';
  }

  async getOrchestratorContext() {
    return {
      activeServices: this.orchestrator.getActiveServices?.() || [],
      poolStats: this.orchestrator.getPoolStats?.() || {},
      serviceMeshAvailable: !!this.orchestrator.serviceMeshGateway,
      workflowStateAvailable: !!this.orchestrator.workflowStateManager,
      metaAgentRouterAvailable: !!this.orchestrator.metaAgentRouter
    };
  }

  async getOrchestratorContextString(context) {
    const orchContext = await this.getOrchestratorContext();
    return JSON.stringify(orchContext, null, 2);
  }

  getAvailableServicesList() {
    return Array.from(this.discoveredPrompts.services.keys());
  }

  async getServiceMeshContext(serviceName) {
    if (!this.orchestrator.serviceMeshGateway) return null;
    
    try {
      const meshStats = await this.orchestrator.serviceMeshGateway.getGatewayStats();
      const serviceHealth = await this.orchestrator.serviceMeshGateway.getServiceHealth();
      
      return {
        serviceName,
        meshStats,
        serviceHealth: serviceHealth[serviceName],
        routingAvailable: true
      };
    } catch (error) {
      this.logger.debug('Could not get service mesh context:', error);
      return null;
    }
  }

  getServiceTypeBreakdown() {
    const breakdown = { agents: 0, services: 0, orchestratorComponents: 0 };
    
    for (const serviceInfo of this.discoveredPrompts.services.values()) {
      if (serviceInfo.isAgent) breakdown.agents++;
      else if (serviceInfo.isService) breakdown.services++;
      else if (serviceInfo.isOrchestratorComponent) breakdown.orchestratorComponents++;
    }
    
    return breakdown;you
  }

  async getPrompt(templateName, variables = {}) {
    try {
      // Check if it's a system prompt first
      if (this.discoveredPrompts.system.has(templateName)) {
        const systemPrompt = this.discoveredPrompts.system.get(templateName);
        const content = await this.loadPromptFile(systemPrompt.path);
        const finalPrompt = await this.buildPromptWithMacros(content, variables);
        
        return {
          prompt: finalPrompt,
          type: 'system',
          templateName,
          timestamp: new Date().toISOString()
        };
      }
      
      // Check if it's in the main prompts directory
      const promptPath = path.join(this.promptsDir, `${templateName}.md`);
      
      try {
        await fs.access(promptPath);
        const content = await this.loadPromptFile(promptPath);
        const finalPrompt = await this.buildPromptWithMacros(content, variables);
        
        return {
          prompt: finalPrompt,
          type: 'template',
          templateName,
          timestamp: new Date().toISOString()
        };
      } catch (accessError) {
        // File doesn't exist in main prompts directory
      }
      
      throw new AppError(`Prompt template not found: ${templateName}`, 404, 'PROMPT_TEMPLATE_NOT_FOUND');
      
    } catch (error) {
      this.logger.error(`Failed to get prompt template ${templateName}:`, error);
      throw error;
    }
  }

  clearCacheForService(serviceName) {
    const keysToDelete = [];
    
    for (const key of this.compiledPromptCache.keys()) {
      if (key.startsWith(`${serviceName}:`)) {
        keysToDelete.push(key);
      }
    }
    
    for (const key of keysToDelete) {
      this.compiledPromptCache.delete(key);
    }
    
    this.logger.debug(`Cleared ${keysToDelete.length} cached prompts for ${serviceName}`);
  }

  updateWorkflowContext(workflowData) {
    this.logger.debug('Workflow context updated', workflowData);
    
  }
}