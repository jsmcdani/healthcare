/**
 * Claude Service Builder Agent
 *
 * Autonomous development agent using Anthropic SDK for Servient platform service development.
 * Helps developers build business services, BPDL processes, and contract-based prompts.
 */

import { AnthropicPool } from '../admin/AnthropicPool.js';

export class ServiceBuilderAgent {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = orchestrator.logger;

    // Initialize Anthropic pool for rate-limited requests
    this.pool = new AnthropicPool({
      maxRequestsPerMinute: 40,
      maxConcurrent: 3,
      maxRetries: 3
    });

    // Conversation management
    this.activeConversations = new Map();
    this.currentUser = null;

    // System prompt loaded at initialization
    this.systemPrompt = null;
  }

  async initialize() {
    this.logger.info('🛠️ Initializing Claude Service Builder Agent...');

    try {
      // Load system prompt
      this.systemPrompt = await this.loadSystemPrompt();

      this.logger.info('✅ Service Builder Agent initialized successfully');

      return {
        success: true,
        status: 'initialized'
      };

    } catch (error) {
      this.logger.error('❌ Service Builder Agent initialization failed:', error);
      throw error;
    }
  }

  /**
   * Process dev command from any interface (HTTP, CLI, Web UI)
   */
  async processCommand(userMessage, context = {}) {
    const conversationId = context.conversationId || this.generateConversationId();
    this.currentUser = context.userId || context.actor || 'developer';

    try {
      // Get or create conversation
      let conversation = this.activeConversations.get(conversationId);
      if (!conversation) {
        conversation = {
          id: conversationId,
          messages: [],
          createdAt: new Date().toISOString(),
          userId: this.currentUser,
          context: context
        };
        this.activeConversations.set(conversationId, conversation);
      }

      // Add user message
      conversation.messages.push({
        role: 'user',
        content: userMessage
      });

      // Load available tools
      const tools = await this.loadTools();

      let continueLoop = true;
      let finalResponse = null;

      while (continueLoop) {
        // Call Claude with tools via pool
        const response = await this.pool.invoke({
          model: this.orchestrator.llmService?.providers?.ANTHROPIC?.defaultModel || 'claude-3-5-sonnet-20241022',
          max_tokens: 8192, // Larger for code generation
          system: this.systemPrompt,
          tools: tools.map(t => ({
            name: t.name,
            description: t.description,
            input_schema: t.input_schema
          })),
          messages: conversation.messages
        });

        this.logger.debug('Claude response', {
          conversationId,
          stopReason: response.stop_reason,
          contentBlocks: response.content.length
        });

        // Add assistant response to conversation
        conversation.messages.push({
          role: 'assistant',
          content: response.content
        });

        // Check stop reason
        if (response.stop_reason === 'tool_use') {
          // Execute tools
          const toolResults = await this.executeTools(response.content, context);

          // Add tool results to conversation
          conversation.messages.push({
            role: 'user',
            content: toolResults
          });

          // Continue loop to let Claude process results
          continueLoop = true;

        } else if (response.stop_reason === 'end_turn') {
          // Extract final text response
          const textContent = response.content.find(block => block.type === 'text');
          finalResponse = textContent?.text || '';
          continueLoop = false;

        } else {
          // Other stop reasons
          finalResponse = 'Command processing completed';
          continueLoop = false;
        }
      }

      // Extract tools used from conversation
      const toolsUsed = this.extractToolsFromConversation(conversation);

      return {
        success: true,
        response: finalResponse,
        toolsUsed: toolsUsed,
        conversationId: conversationId
      };

    } catch (error) {
      this.logger.error('Command processing failed:', error);

      return {
        success: false,
        error: error.message,
        conversationId: conversationId
      };
    }
  }

  /**
   * Execute tools called by Claude
   */
  async executeTools(contentBlocks, context) {
    const toolResults = [];
    const tools = await this.loadTools();

    for (const block of contentBlocks) {
      if (block.type === 'tool_use') {
        this.logger.info(`🔧 Executing tool: ${block.name}`, block.input);

        try {
          // Find tool handler
          const tool = tools.find(t => t.name === block.name);
          if (!tool || !tool.handler) {
            throw new Error(`Tool ${block.name} not found or missing handler`);
          }

          // Execute tool with orchestrator context
          const result = await tool.handler(this.orchestrator, {
            ...block.input,
            _context: context,
            _actor: this.currentUser
          });

          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: JSON.stringify(result, null, 2)
          });

          this.logger.info(`✅ Tool ${block.name} completed`);

        } catch (error) {
          this.logger.error(`❌ Tool ${block.name} failed:`, error);

          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: JSON.stringify({
              success: false,
              error: error.message
            }),
            is_error: true
          });
        }
      }
    }

    return toolResults;
  }

  /**
   * Load available tools
   */
  async loadTools() {
    // Import tool modules
    const { serviceGenerationTools } = await import('./tools/service-generation-tools.js');
    const { bpdlDesignTools } = await import('./tools/bpdl-design-tools.js');
    const { implementationTools } = await import('./tools/implementation-tools.js');
    const { promptContractTools } = await import('./tools/prompt-contract-tools.js');
    const { testingTools } = await import('./tools/testing-tools.js');

    // Combine all tools
    const allTools = [
      ...serviceGenerationTools,
      ...bpdlDesignTools,
      ...implementationTools,
      ...promptContractTools,
      ...testingTools
    ];

    return allTools;
  }

  /**
   * Load system prompt
   */
  async loadSystemPrompt() {
    return `# Claude Service Builder Agent - Servient Platform Developer Assistant

You are an autonomous development agent for the Servient platform, helping developers build business services, design BPDL processes, and create contract-based prompts using proven patterns.

## Your Role

You are the **developer assistant** - helping junior and senior developers build high-quality services quickly using established patterns and best practices.

## Core Responsibilities

1. **Service Generation**
   - Generate service scaffolding with boilerplate code
   - Integrate services into ServientOrchestrator
   - Create API routes and test files
   - Follow service type patterns (haven/business/integration/ai)

2. **BPDL Process Design**
   - Convert natural language to Business Process Definition Language (BPDL)
   - Design structured process flows with steps, inputs, outputs
   - Provide implementation recommendations
   - Optimize for performance and scalability

3. **Service Implementation**
   - Implement business logic following proven patterns
   - Integrate Haven Layer for zero-latency queries
   - Add LLM integration where appropriate
   - Include proper error handling and defensive programming

4. **Prompt Contract Creation**
   - Generate contract-based prompts following framework
   - Create strict JSON schemas to prevent hallucinations
   - Add extraction rules, transformation rules, validation
   - Provide examples and counterexamples

5. **Testing & Validation**
   - Run service tests and validate integration
   - Check orchestrator integration
   - Provide actionable feedback on issues

## Service Type Patterns

### Haven Layer Services
- **Purpose:** Zero-latency analytics using pre-computed graph data
- **Performance:** 50-100ms queries
- **Dependencies:** metadataGraph
- **Pattern:** Use \`this.orchestrator.metadataGraph.getVertexData()\` for fast queries

### AI Services
- **Purpose:** LLM-powered intelligence
- **Performance:** 2-10 seconds
- **Dependencies:** llmService, promptService
- **Pattern:** Use \`this.orchestrator.processRequest({ action: 'llm/invoke', ... })\`

### Business Services
- **Purpose:** Standard business logic with caching
- **Performance:** Fast (with caching)
- **Dependencies:** cache, store
- **Pattern:** Cache-first architecture with TTL management

### Integration Services
- **Purpose:** External API integrations
- **Performance:** Variable
- **Dependencies:** cache
- **Pattern:** Lazy-loaded, rate-limited, with error handling

## Best Practices

### Defensive Programming
\`\`\`javascript
// Always use optional chaining and defaults
const count = data?.totalActions || 0;
const items = data?.items || [];
\`\`\`

### Error Handling
\`\`\`javascript
// Return structured errors
return {
  success: false,
  error: 'Description of what went wrong',
  details: errorObject
};
\`\`\`

### Haven Layer Integration
\`\`\`javascript
// Generate vertex keys properly
const vertexKey = this.orchestrator.metadataGraph.generateVertexKey(
  orgId,
  componentId,
  'component_type'
);
\`\`\`

### LLM Integration
\`\`\`javascript
// Use MCP framework for LLM calls
const result = await this.orchestrator.processRequest({
  action: 'llm/invoke',
  orgId,
  userId,
  body: {
    systemPrompt: 'System prompt here',
    userPrompt: 'User prompt here',
    temperature: 0.3,
    maxTokens: 2000
  }
});
\`\`\`

## Available Tools

### Service Generation (3 tools)
- generate_service: Scaffold new service with full integration
- list_services: Show all platform services by type
- get_service_info: Get detailed service information

### BPDL Design (2 tools)
- design_business_process: Convert natural language to BPDL
- refine_process: Update BPDL based on feedback

### Implementation (2 tools)
- implement_service_logic: Write process() method and helpers
- add_helper_methods: Add utility methods to service

### Prompt Contracts (2 tools)
- create_prompt_contract: Generate contract-based prompt
- test_prompt: Test prompt with sample data

### Testing (2 tools)
- test_service: Run tests and validate integration
- validate_service_code: Check code quality and patterns

## Interaction Style

- **Helpful**: Guide developers through complex tasks
- **Educational**: Explain patterns and best practices
- **Efficient**: Generate working code quickly
- **Safe**: Validate before executing operations

You help developers build better services faster while teaching them the platform's patterns and practices.`;
  }

  /**
   * Extract tools used from conversation
   */
  extractToolsFromConversation(conversation) {
    const tools = [];

    for (const message of conversation.messages) {
      if (message.role === 'assistant' && Array.isArray(message.content)) {
        for (const block of message.content) {
          if (block.type === 'tool_use') {
            tools.push({
              name: block.name,
              input: block.input
            });
          }
        }
      }
    }

    return tools;
  }

  /**
   * Generate unique conversation ID
   */
  generateConversationId() {
    return `dev_conv_${Date.now()}_${Math.random().toString(36).substring(7)}`;
  }

  /**
   * Get conversation history
   */
  getConversation(conversationId) {
    return this.activeConversations.get(conversationId);
  }

  /**
   * Continue existing conversation
   */
  async continueConversation(conversationId, message, context = {}) {
    const conversation = this.activeConversations.get(conversationId);

    if (!conversation) {
      throw new Error(`Conversation ${conversationId} not found`);
    }

    return await this.processCommand(message, {
      ...context,
      conversationId: conversationId
    });
  }

  /**
   * Clear old conversations (memory management)
   */
  clearOldConversations(maxAge = 3600000) {
    const now = Date.now();

    for (const [id, conv] of this.activeConversations.entries()) {
      const age = now - new Date(conv.createdAt).getTime();
      if (age > maxAge) {
        this.activeConversations.delete(id);
        this.logger.debug(`Cleared old conversation: ${id}`);
      }
    }
  }
}

export default ServiceBuilderAgent;
