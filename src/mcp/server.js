// src/mcp/server.js
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { Logger } from '../utils/logger.js';
import { MCPError } from '../utils/errors.js';

export class ServientMCPServer {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('MCPServer');
    this.server = null;
    this.tools = new Map();
    this.resources = new Map();
    this.prompts = new Map();
    this.cache = config.cache;
    this.store = config.store;
    this.orchestrator = config.orchestrator;
    this.started = false;
  }
  
  async start() {
    if (this.started) {
      this.logger.warn('MCP Server already started');
      return;
    }
    
    this.logger.info('Starting MCP Server...');
    
    try {
      // Create MCP server instance
      this.server = new Server({
        name: 'servient-mcp-server',
        version: '1.0.0'
      }, {
        capabilities: {
          tools: {},
          resources: {},
          prompts: {}
        }
      });
      
      // Register all tools
      await this.registerTools();
      
      // Register all resources
      await this.registerResources();
      
      // Register all prompts
      await this.registerPrompts();
      
      // Add specific handler for llm/invoke
      this.server.setRequestHandler({
        method: 'llm/invoke',
        handler: async (request) => {
          console.log('🔧 DEBUG: MCP llm/invoke handler called!');
          console.log('🔧 DEBUG: request:', JSON.stringify(request, null, 2));
          
          const { provider, model, systemPrompt, userPrompt, temperature, maxTokens, timeout, useOptimization } = request.params;
          
          this.logger.info('🔥 LLM invoke called through MCP', { 
            provider, 
            model, 
            userPromptLength: userPrompt?.length,
            useOptimization 
          });
          
          // CRITICAL: Check for template placeholders that should never reach the LLM
          if (userPrompt?.includes('{{workflowData}}') || systemPrompt?.includes('{{workflowData}}')) {
            console.error('🚨 CRITICAL ERROR: Raw template placeholders found in prompts!');
            console.error('UserPrompt contains {{workflowData}}:', userPrompt?.includes('{{workflowData}}'));
            console.error('SystemPrompt contains {{workflowData}}:', systemPrompt?.includes('{{workflowData}}'));
            throw new Error('Template substitution failure: {{workflowData}} placeholder found in final prompt');
          }
          
          // Connect to the actual LLM service - get it from orchestrator
          if (!this.orchestrator?.llmService) {
            console.log('🔧 DEBUG: No LLM service in orchestrator!');
            throw new Error('LLM Service not available');
          }
          
          console.log('🔧 DEBUG: About to call invokeLLMDirect...');
          
          // Call the direct LLM method, bypassing the pool to avoid infinite loop
          const result = await this.orchestrator.llmService.invokeLLMDirect(
            provider,
            systemPrompt || '',
            userPrompt,
            model,
            { temperature, maxTokens, timeout }
          );
          
          console.log('🔧 DEBUG: invokeLLMDirect result:', JSON.stringify(result, null, 2));
          
          return result;
        }
      });

      this.started = true;
      this.logger.info('MCP Server started successfully');
      
    } catch (error) {
      this.logger.error('Failed to start MCP Server:', error);
      throw new MCPError('MCP Server startup failed', { error: error.message });
    }
  }
  
  async stop() {
    if (!this.started) {
      return;
    }
    
    this.logger.info('Stopping MCP Server...');
    
    try {
      if (this.server) {
        await this.server.close();
      }
      
      this.tools.clear();
      this.resources.clear();
      this.prompts.clear();
      this.started = false;
      
      this.logger.info('MCP Server stopped');
      
    } catch (error) {
      this.logger.error('Error stopping MCP Server:', error);
    }
  }
  
  async registerTools() {
    // Cache management tools
    this.registerTool({
      name: 'cache_get',
      description: 'Get value from cache',
      inputSchema: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'Cache key' }
        },
        required: ['key']
      },
      handler: async ({ key }) => {
        const value = await this.cache.get(key);
        return {
          found: value !== null,
          value: value
        };
      }
    });
    
    this.registerTool({
      name: 'cache_set',
      description: 'Set value in cache',
      inputSchema: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'Cache key' },
          value: { type: 'string', description: 'Value to cache' },
          ttl: { type: 'number', description: 'TTL in seconds' }
        },
        required: ['key', 'value']
      },
      handler: async ({ key, value, ttl }) => {
        await this.cache.set(key, value, ttl);
        return { success: true };
      }
    });
    
    // Analytics tools
    this.registerTool({
      name: 'track_event',
      description: 'Track analytics event',
      inputSchema: {
        type: 'object',
        properties: {
          eventType: { type: 'string' },
          properties: { type: 'object' }
        },
        required: ['eventType']
      },
      handler: async ({ eventType, properties = {} }, context) => {
        if (this.store && this.store.saveOrgDocument) {
          await this.store.saveOrgDocument(context.orgId, 'analytics', {
            eventType,
            properties,
            userId: context.userId,
            timestamp: new Date().toISOString()
          });
        }
        return { tracked: true };
      }
    });
    
    // Code generation tracking
    this.registerTool({
      name: 'save_generated_code',
      description: 'Save generated code for future reference',
      inputSchema: {
        type: 'object',
        properties: {
          codeType: { type: 'string' },
          code: { type: 'string' },
          description: { type: 'string' },
          metadata: { type: 'object' }
        },
        required: ['codeType', 'code']
      },
      handler: async ({ codeType, code, description, metadata = {} }, context) => {
        if (this.store && this.store.saveOrgDocument) {
          const result = await this.store.saveOrgDocument(context.orgId, 'generated_code', {
            codeType,
            code,
            description,
            metadata,
            userId: context.userId
          });
          return { id: result._id };
        }
        return { id: 'mock-id' };
      }
    });

    // LLM invoke tool - THIS WAS MISSING!
    this.registerTool({
      name: 'llm_invoke',
      description: 'Invoke LLM through MCP',
      inputSchema: {
        type: 'object',
        properties: {
          provider: { type: 'string', description: 'LLM provider' },
          model: { type: 'string', description: 'Model name' },
          systemPrompt: { type: 'string', description: 'System prompt' },
          userPrompt: { type: 'string', description: 'User prompt' },
          temperature: { type: 'number', description: 'Temperature' },
          maxTokens: { type: 'number', description: 'Max tokens' },
          timeout: { type: 'number', description: 'Timeout' }
        },
        required: ['provider', 'userPrompt']
      },
      handler: async ({ provider, model, systemPrompt, userPrompt, temperature, maxTokens, timeout }, context) => {
        // This should connect to your actual LLM service
        // For now, let's add a placeholder that we can fix
        this.logger.info('LLM invoke called through MCP', { provider, model });
        
        // TODO: Connect to actual LLM service here
        return {
          success: false,
          error: 'LLM invoke handler not fully implemented yet',
          response: '',
          model: model || 'default',
          usage: {}
        };
      }
    });
  }
  
  async registerResources() {
    // Organization context resource
    this.registerResource({
      name: 'org_context',
      description: 'Get organization context and metadata',
      handler: async (context) => {
        const cacheKey = `org:${context.orgId}:context`;
        let orgContext = null;
        
        if (this.cache) {
          orgContext = await this.cache.getJSON(cacheKey);
        }
        
        if (!orgContext && this.store) {
          // Try to get from storage
          orgContext = { orgId: context.orgId, initialized: true };
          if (this.cache) {
            await this.cache.setJSON(cacheKey, orgContext, 3600);
          }
        }
        
        return { organization: orgContext };
      }
    });
  }
  
  async registerPrompts() {
    // Code review prompt
    this.registerPrompt({
      name: 'code_review',
      description: 'Review code for best practices and issues',
      arguments: [
        {
          name: 'code',
          description: 'Code to review',
          required: true
        },
        {
          name: 'language',
          description: 'Programming language',
          required: false
        }
      ],
      handler: ({ code, language = 'javascript' }) => {
        return {
          messages: [{
            role: 'system',
            content: {
              type: 'text',
              text: `You are an expert ${language} code reviewer. Review the following code for:
              - Best practices
              - Potential bugs
              - Security issues
              - Performance improvements
              - Code style and readability`
            }
          }, {
            role: 'user',
            content: {
              type: 'text',
              text: `Please review this ${language} code:\n\n${code}`
            }
          }]
        };
      }
    });
  }
  
  // Tool registration helper
  registerTool({ name, description, inputSchema, handler }) {
    this.tools.set(name, {
      name,
      description,
      inputSchema,
      handler
    });
    
    if (this.server) {
      this.server.setRequestHandler({
        method: `tools/${name}`,
        handler: async (request) => {
          const context = request.params.context || {};
          return await handler(request.params.arguments || {}, context);
        }
      });
    }
  }
  
  // Resource registration helper
  registerResource({ name, description, handler }) {
    this.resources.set(name, {
      name,
      description,
      handler
    });
    
    if (this.server) {
      this.server.setRequestHandler({
        method: `resources/${name}`,
        handler: async (request) => {
          const context = request.params.context || {};
          return await handler(context);
        }
      });
    }
  }
  
  // Prompt registration helper
  registerPrompt({ name, description, arguments: args, handler }) {
    this.prompts.set(name, {
      name,
      description,
      arguments: args,
      handler
    });
    
    if (this.server) {
      this.server.setRequestHandler({
        method: `prompts/${name}`,
        handler: async (request) => {
          return handler(request.params.arguments || {});
        }
      });
    }
  }
  
  // Execute tool by name
  async executeTool(name, args, context = {}) {
    const tool = this.tools.get(name);
    
    if (!tool) {
      throw new MCPError(`Tool not found: ${name}`);
    }
    
    try {
      this.logger.info(`Executing tool: ${name}`, { args });
      const result = await tool.handler(args, context);
      this.logger.info(`Tool ${name} completed`, { result });
      return result;
    } catch (error) {
      this.logger.error(`Tool ${name} failed:`, error);
      throw new MCPError(`Tool execution failed: ${name}`, {
        error: error.message
      });
    }
  }
  
  // Get available tools
  getAvailableTools() {
    return Array.from(this.tools.values()).map(tool => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema
    }));
  }
  
  // Get available resources
  getAvailableResources() {
    return Array.from(this.resources.values()).map(resource => ({
      name: resource.name,
      description: resource.description
    }));
  }
  
  // Get available prompts
  getAvailablePrompts() {
    return Array.from(this.prompts.values()).map(prompt => ({
      name: prompt.name,
      description: prompt.description,
      arguments: prompt.arguments
    }));
  }
}