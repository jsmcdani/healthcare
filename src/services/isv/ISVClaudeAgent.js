/**
 * ISVClaudeAgent - Claude Agent SDK orchestrator for ISV app generation
 *
 * This agent uses the Claude SDK with tool calling to:
 * 1. Read existing codebase patterns (motif.json, intents.json examples)
 * 2. Generate actual code files (not just JSON configs)
 * 3. Test generated code in sandbox
 * 4. Create GitHub forks for ISV apps
 *
 * The agent operates within the 5-step guide workflow:
 * Step 1: Domain Definition - reads motif examples, generates motif.json
 * Step 2: Data Scope - reads recipes/queries, generates data mapping
 * Step 3: User Questions - reads intent examples, generates intents.json
 * Step 4: Outputs & Custom Logic - may generate custom step handlers
 * Step 5: Validate & Deploy - tests in sandbox, creates GitHub fork
 */

import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '../../utils/logger.js';
import { ISVAgentTools } from './ISVAgentTools.js';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class ISVClaudeAgent {
  constructor(context = {}) {
    this.logger = new Logger('ISVClaudeAgent');
    this.orchestrator = context.orchestrator;
    this.cache = context.cache;

    // Initialize Claude SDK
    this.client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY
    });

    // Initialize agent tools
    this.tools = new ISVAgentTools({
      orchestrator: this.orchestrator,
      cache: this.cache,
      baseDir: path.resolve(__dirname, '../../..'),
      sandboxDir: path.resolve(__dirname, '../../../sandbox')
    });

    // Activity callback for WebSocket streaming
    this.activityCallbacks = new Map(); // sessionId -> callback

    // Conversation history per session
    this.sessions = new Map();

    // Default model
    this.model = process.env.DEFAULT_MODEL_CLAUDE || 'claude-sonnet-4-20250514';

    this.logger.info('ISVClaudeAgent initialized with Claude SDK');
  }

  /**
   * Initialize the agent with dependencies
   */
  async initialize(context) {
    if (context.orchestrator) {
      this.orchestrator = context.orchestrator;
      this.tools.setOrchestrator(context.orchestrator);
    }
    if (context.cache) {
      this.cache = context.cache;
      this.tools.setCache(context.cache);
    }

    // Ensure sandbox directory exists
    await this.tools.ensureSandboxDir();

    this.logger.info('ISVClaudeAgent initialized');
    return true;
  }

  /**
   * Register activity callback for real-time streaming
   */
  setActivityCallback(sessionId, callback) {
    this.activityCallbacks.set(sessionId, callback);
  }

  /**
   * Remove activity callback
   */
  removeActivityCallback(sessionId) {
    this.activityCallbacks.delete(sessionId);
  }

  /**
   * Emit activity event to WebSocket
   */
  emitActivity(sessionId, type, title, detail, data = null) {
    const callback = this.activityCallbacks.get(sessionId);
    if (callback) {
      try {
        callback({
          type,
          title,
          detail,
          data,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        this.logger.warn('Failed to emit activity:', error.message);
      }
    }

    // Also log for debugging
    this.logger.debug(`[${sessionId}] ${type}: ${title} - ${detail}`);
  }

  /**
   * Get or create session
   */
  getSession(sessionId) {
    if (!this.sessions.has(sessionId)) {
      this.sessions.set(sessionId, {
        history: [],
        context: {},
        createdAt: new Date()
      });
    }
    return this.sessions.get(sessionId);
  }

  /**
   * Clear session history (for fresh start on each step)
   */
  clearSessionHistory(sessionId) {
    const session = this.getSession(sessionId);
    session.history = [];
  }

  /**
   * Process a guide step with Claude Agent
   *
   * @param {string} sessionId - Guide session ID
   * @param {number} step - Step number (1-5)
   * @param {string} userInput - NLS input from user
   * @param {object} guideState - Current guide state (inputs, artifacts, etc.)
   * @returns {object} Generated artifacts and suggestions
   */
  async processStep(sessionId, step, userInput, guideState) {
    const startTime = Date.now();
    this.emitActivity(sessionId, 'thinking', `Processing Step ${step}`, 'Agent analyzing your input...');

    try {
      // Build system prompt for this step
      const systemPrompt = this.buildSystemPrompt(step, guideState);

      // Build user message
      const userMessage = this.buildUserMessage(step, userInput, guideState);

      // Get session for conversation continuity within step
      this.clearSessionHistory(sessionId); // Fresh start for each step
      const session = this.getSession(sessionId);

      // Add user message to history
      session.history.push({
        role: 'user',
        content: userMessage
      });

      // Agent loop with tool use
      let iterationCount = 0;
      const maxIterations = 10;

      while (iterationCount < maxIterations) {
        iterationCount++;
        this.logger.debug(`Agent iteration ${iterationCount} for step ${step}`);

        // Call Claude with tools
        const response = await this.client.messages.create({
          model: this.model,
          max_tokens: 4096,
          system: systemPrompt,
          tools: this.tools.getToolDefinitions(),
          messages: session.history
        });

        // Check for tool use
        const toolUseBlocks = response.content.filter(b => b.type === 'tool_use');

        if (toolUseBlocks.length === 0) {
          // Agent is done - extract final result
          const textBlocks = response.content.filter(b => b.type === 'text');
          const textContent = textBlocks.map(b => b.text).join('\n');

          this.emitActivity(sessionId, 'response', 'Agent Complete',
            `Completed in ${Date.now() - startTime}ms`);

          // Extract structured result from agent output
          return this.extractStepResult(step, textContent, sessionId, guideState);
        }

        // Process tool calls
        const toolResults = [];
        for (const toolUse of toolUseBlocks) {
          this.emitActivity(sessionId, 'prompt', `Tool: ${toolUse.name}`,
            this.formatToolInput(toolUse.input));

          try {
            const result = await this.tools.execute(
              toolUse.name,
              toolUse.input,
              sessionId
            );

            this.emitActivity(sessionId, 'response', `Result: ${toolUse.name}`,
              this.formatToolResult(result));

            toolResults.push({
              type: 'tool_result',
              tool_use_id: toolUse.id,
              content: typeof result === 'string' ? result : JSON.stringify(result)
            });
          } catch (error) {
            this.emitActivity(sessionId, 'error', `Tool Error: ${toolUse.name}`,
              error.message);

            toolResults.push({
              type: 'tool_result',
              tool_use_id: toolUse.id,
              content: JSON.stringify({ error: error.message }),
              is_error: true
            });
          }
        }

        // Add assistant response and tool results to history
        session.history.push({ role: 'assistant', content: response.content });
        session.history.push({ role: 'user', content: toolResults });
      }

      // Max iterations reached
      this.emitActivity(sessionId, 'error', 'Max Iterations',
        'Agent reached maximum iterations without completing');

      return {
        success: false,
        error: 'Agent reached maximum iterations'
      };

    } catch (error) {
      this.logger.error(`Step ${step} processing failed:`, error);
      this.emitActivity(sessionId, 'error', 'Processing Failed', error.message);

      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Build system prompt for a specific step
   */
  buildSystemPrompt(step, guideState) {
    const basePrompt = `You are an ISV App Builder agent for the Servient platform.
You help business analysts create Salesforce metadata analysis apps using natural language.

CRITICAL INSTRUCTIONS:
1. You MUST use the read_file tool to read example files BEFORE generating any artifacts.
2. Study the patterns in existing files carefully.
3. Generate artifacts that match the established patterns exactly.
4. Use write_file to save generated artifacts to the sandbox.

Current guide state:
${JSON.stringify(guideState, null, 2)}

Available config files to reference:
- Motif examples: src/services/metadata-analytics/config/apps/*/motif.json
- Intent examples: src/services/metadata-analytics/config/apps/*/intents.json
- Recipe examples: src/services/metadata-analytics/config/apps/*/recipes/*.json
- Step definitions: src/services/metadata-analytics/config/steps.json
`;

    // Add extension context if extending an existing app
    let extensionContext = '';
    if (guideState.extendingFrom) {
      const existingIntentIds = guideState.artifacts?.intents?.intents?.map(i => i.id) || [];
      const existingRecipeIds = guideState.artifacts?.recipes?.map(r => r.id) || [];

      extensionContext = `

EXTENDING EXISTING APP: "${guideState.extendingFrom.name}" v${guideState.extendingFrom.version}

The user wants to ADD new features to this existing app, NOT replace it.

Existing intents (DO NOT DUPLICATE): ${JSON.stringify(existingIntentIds)}
Existing recipes (DO NOT DUPLICATE): ${JSON.stringify(existingRecipeIds)}

IMPORTANT RULES FOR EXTENSION:
1. Generate NEW intents/recipes with UNIQUE IDs that don't conflict with existing ones
2. Use a different namespace prefix if needed (e.g., "security-analyzer-v2:new-feature")
3. Reference the existing dataMapping patterns - don't create new entities
4. Maintain consistent naming conventions with existing content
5. When saving intents.json, MERGE with existing intents - don't overwrite
6. The existing motif, dataMapping are already loaded - focus on new capabilities
`;
    }

    const stepPrompts = {
      1: `${basePrompt}

STEP 1: Domain Definition
Your task is to generate a motif.json file for the user's app.

Required actions:
1. Use read_file to read at least 2 example motif.json files:
   - src/services/metadata-analytics/config/apps/permissions/motif.json
   - src/services/metadata-analytics/config/apps/technical-debt/motif.json

2. Analyze the user's domain description and create a motif.json that:
   - Has a unique appId (kebab-case)
   - Clear name and description
   - 5-10 specific capabilities
   - 3-5 limitations
   - Welcoming message
   - 5-6 suggested queries
   - Appropriate theme color and icon

3. Use write_file to save the generated motif.json to:
   sandbox/apps/{sessionId}/config/motif.json

4. Return a summary of what you created.

After saving, respond with a JSON block containing the generated motif.`,

      2: `${basePrompt}

STEP 2: Data Scope
Your task is to generate a data mapping for the user's app based on their description of Salesforce metadata to analyze.

Required actions:
1. Use read_file to understand available metadata types:
   - Look at existing recipes to see what Salesforce metadata is queryable
   - Check the schema context if available

2. Create a dataMapping object that defines:
   - entities: Array of metadata types to analyze
   - Each entity has: name, description, platform (salesforce), platformObject, keyFields, relationships
   - primaryEntity: The main focus of the app
   - dataOperations: Types of operations (query, aggregate, traverse, etc.)

3. Use write_file to save to:
   sandbox/apps/{sessionId}/config/dataMapping.json

4. Return the generated data mapping as JSON.`,

      3: `${basePrompt}

STEP 3: User Questions
Your task is to generate intents.json from the user's questions description.

Required actions:
1. Use read_file to read example intents.json files:
   - src/services/metadata-analytics/config/apps/permissions/intents.json
   - src/services/metadata-analytics/config/apps/technical-debt/intents.json

2. For each user question, create an intent with:
   - id: namespaced like "appid:action" (e.g., "security-analyzer:show-risks")
   - description: What the intent does
   - tier: "1" for exact match, "2" for pattern match
   - triggers: Slash commands like "/risks", "/audit"
   - patterns: Array of regex patterns with weights (0.0-1.0)
   - recipe: The recipe ID to execute (matches intent id pattern)
   - confidenceThreshold: Typically 0.8
   - entities: Optional extracted parameters

3. Use write_file to save to:
   sandbox/apps/{sessionId}/config/intents.json

4. Also generate basic recipe stubs for each intent and save to:
   sandbox/apps/{sessionId}/config/recipes/{recipe-id}.json

5. Return the generated intents and recipes as JSON.`,

      4: `${basePrompt}

STEP 4: Outputs & Custom Logic
Your task is to enhance the recipes with uiConfig and potentially generate custom step handlers.

Required actions:
1. Use read_file to understand uiConfig patterns from existing recipes

2. For each recipe, add/enhance the output.uiConfig with:
   - primaryView: "table" | "cards" | "chart" | "graph" | "dashboard"
   - title: View title
   - sections: Array of UI components (tables, counters, charts)

3. If the user describes custom logic that can't be achieved with standard steps,
   generate a custom step handler JavaScript file:
   - Read src/services/metadata-analytics/runtime/StepRunner.js for patterns
   - Create a handler function that can be registered
   - Save to sandbox/apps/{sessionId}/src/handlers/custom-handler.js

4. Use write_file to save updated recipes to:
   sandbox/apps/{sessionId}/config/recipes/{recipe-id}.json

5. Return the generated uiConfigs and any custom handler code.`,

      5: `${basePrompt}

STEP 5: Validate & Deploy
Your task is to validate the generated artifacts and prepare for deployment.

Required actions:
1. Use read_file to read all generated artifacts in the sandbox:
   - sandbox/apps/{sessionId}/config/motif.json
   - sandbox/apps/{sessionId}/config/intents.json
   - sandbox/apps/{sessionId}/config/recipes/*.json

2. Validate the artifacts:
   - Check all required fields are present
   - Verify intent-recipe references are valid
   - Validate regex patterns compile correctly

3. Use sandbox_execute to test the app with sample queries

4. If validation passes, use github_fork to create a repository with:
   - All generated config files
   - Any custom handlers
   - README.md with app documentation
   - package.json for the app

5. Return validation results and deployment status with GitHub repo URL if created.`
    };

    // Return step prompt with extension context appended if applicable
    const stepPrompt = stepPrompts[step] || basePrompt;
    return extensionContext ? stepPrompt + extensionContext : stepPrompt;
  }

  /**
   * Build user message for a specific step
   */
  buildUserMessage(step, userInput, guideState) {
    const sessionId = guideState.id || 'unknown';
    const appId = guideState.app?.appId || 'new-app';

    let message = `Session ID: ${sessionId}\n`;
    message += `App ID: ${appId}\n\n`;
    message += `User Input:\n${userInput}\n\n`;

    // Add context from previous steps
    if (step >= 2 && guideState.artifacts?.motif) {
      message += `Previous Step - Motif:\n${JSON.stringify(guideState.artifacts.motif, null, 2)}\n\n`;
    }

    if (step >= 3 && guideState.artifacts?.dataMapping) {
      message += `Previous Step - Data Mapping:\n${JSON.stringify(guideState.artifacts.dataMapping, null, 2)}\n\n`;
    }

    if (step >= 4 && guideState.artifacts?.intents) {
      message += `Previous Step - Intents:\n${JSON.stringify(guideState.artifacts.intents, null, 2)}\n\n`;
    }

    if (step >= 4 && guideState.artifacts?.recipes) {
      message += `Previous Step - Recipes:\n${JSON.stringify(guideState.artifacts.recipes, null, 2)}\n\n`;
    }

    message += `Please proceed with Step ${step} as described in your instructions.`;

    return message;
  }

  /**
   * Extract structured result from agent output
   */
  extractStepResult(step, textContent, sessionId, guideState) {
    const result = {
      success: true,
      artifacts: {},
      suggestions: []
    };

    try {
      // Try to extract JSON from the response
      const jsonMatch = textContent.match(/```json\n?([\s\S]*?)\n?```/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[1]);

        // Map to appropriate artifact based on step
        switch (step) {
          case 1:
            if (parsed.appId) {
              result.artifacts.motif = parsed;
            }
            break;
          case 2:
            if (parsed.entities || parsed.dataMapping) {
              result.artifacts.dataMapping = parsed.dataMapping || parsed;
            }
            break;
          case 3:
            if (parsed.intents) {
              result.artifacts.intents = parsed;
            }
            if (parsed.recipes) {
              result.artifacts.recipes = parsed.recipes;
            }
            break;
          case 4:
            if (parsed.uiConfigs) {
              result.artifacts.uiConfigs = parsed.uiConfigs;
            }
            if (parsed.recipes) {
              result.artifacts.recipes = parsed.recipes;
            }
            if (parsed.customHandler) {
              result.artifacts.customHandler = parsed.customHandler;
            }
            break;
          case 5:
            result.validation = parsed.validation || { passed: true };
            result.deployment = parsed.deployment;
            result.githubUrl = parsed.githubUrl;
            break;
        }
      }

      // Read artifacts from sandbox if not in response
      if (Object.keys(result.artifacts).length === 0 && step < 5) {
        // Agent may have written to files - read them
        result.artifacts = this.readSandboxArtifacts(sessionId, step);
      }

      // Extract suggestions from text
      const suggestionsMatch = textContent.match(/suggestions?:?\s*\n([\s\S]*?)(?:\n\n|$)/i);
      if (suggestionsMatch) {
        const lines = suggestionsMatch[1].split('\n');
        result.suggestions = lines
          .filter(line => line.trim().startsWith('-') || line.trim().startsWith('*'))
          .map(line => line.replace(/^[-*]\s*/, '').trim());
      }

    } catch (error) {
      this.logger.warn('Failed to extract JSON from response:', error.message);
      // Return partial success with text content
      result.rawResponse = textContent;
    }

    return result;
  }

  /**
   * Read artifacts from sandbox directory
   */
  async readSandboxArtifacts(sessionId, step) {
    const artifacts = {};
    const sandboxPath = `sandbox/apps/${sessionId}/config`;

    try {
      if (step >= 1) {
        const motifContent = await this.tools.execute('read_file', {
          path: `${sandboxPath}/motif.json`
        }, sessionId);
        if (motifContent && !motifContent.error) {
          artifacts.motif = JSON.parse(motifContent);
        }
      }

      if (step >= 2) {
        const dataMappingContent = await this.tools.execute('read_file', {
          path: `${sandboxPath}/dataMapping.json`
        }, sessionId);
        if (dataMappingContent && !dataMappingContent.error) {
          artifacts.dataMapping = JSON.parse(dataMappingContent);
        }
      }

      if (step >= 3) {
        const intentsContent = await this.tools.execute('read_file', {
          path: `${sandboxPath}/intents.json`
        }, sessionId);
        if (intentsContent && !intentsContent.error) {
          artifacts.intents = JSON.parse(intentsContent);
        }
      }

    } catch (error) {
      this.logger.debug('Could not read all sandbox artifacts:', error.message);
    }

    return artifacts;
  }

  /**
   * Format tool input for display
   */
  formatToolInput(input) {
    const str = JSON.stringify(input, null, 2);
    return str.length > 500 ? str.substring(0, 500) + '...' : str;
  }

  /**
   * Format tool result for display
   */
  formatToolResult(result) {
    const str = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
    return str.length > 500 ? str.substring(0, 500) + '...' : str;
  }

  /**
   * Get agent health status
   */
  getHealth() {
    return {
      status: 'healthy',
      sessions: this.sessions.size,
      model: this.model,
      toolsAvailable: this.tools.getToolDefinitions().length
    };
  }
}

// Singleton instance
let instance = null;

export function getISVClaudeAgent(context) {
  if (!instance) {
    instance = new ISVClaudeAgent(context);
  }
  return instance;
}

export default ISVClaudeAgent;
