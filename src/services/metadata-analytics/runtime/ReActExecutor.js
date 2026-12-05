/**
 * ReActExecutor - AI-as-Controller for complex queries
 *
 * Uses ReAct pattern (Reasoning + Acting) where the LLM:
 * 1. Receives query + available tools
 * 2. Reasons about what to do
 * 3. Outputs JSON with tool call OR final answer
 * 4. We execute tool and feed result back
 * 5. Repeat until final answer
 *
 * This is used for Tier 3/4 intents where static DAG isn't sufficient.
 * ALL LLM calls go through MCP framework for security.
 */

import { getStepRunner } from './StepRunner.js';
import { getConfigLoader } from './ConfigLoader.js';
import { Logger } from '../../../utils/logger.js';
import { ReActDecisionSchema } from '../../../schemas/ReActDecisionSchema.js';

export class ReActExecutor {
  constructor() {
    this.logger = new Logger('ReActExecutor');
    this.stepRunner = getStepRunner();
    this.configLoader = getConfigLoader();
    this.maxIterations = 6; // Optimized for efficiency - AI should synthesize by iteration 3-4
  }

  /**
   * Build tool descriptions from step definitions, organized by category
   */
  buildToolDescriptions() {
    const stepDefs = this.configLoader.getStepDefinitions();
    const categorized = {
      analysis: [],    // High-level analysis (start here)
      haven: [],       // Graph database queries
      compute: [],     // Data transformation
      cache: [],       // Caching operations
      api: [],         // External API calls
      format: []       // Output formatting
    };

    for (const step of stepDefs) {
      // Skip LLM steps - AI doesn't call itself
      if (step.category === 'llm') continue;

      const params = step.params ? Object.entries(step.params)
        .map(([name, def]) => `${name}${def.required ? '*' : ''}: ${def.type}`)
        .join(', ') : 'none';

      const tool = {
        id: step.id,
        description: step.description,
        params
      };

      const category = categorized[step.category] ? step.category : 'analysis';
      categorized[category].push(tool);
    }

    return categorized;
  }

  /**
   * Detect query category to provide better tool suggestions
   */
  detectQueryCategory(query) {
    const lower = query.toLowerCase();

    if (/security|permission|access|audit|compliance|pii|gdpr/.test(lower)) {
      return 'security';
    }
    if (/automation|workflow|flow|trigger|process/.test(lower)) {
      return 'automation';
    }
    if (/field|object|data\s*model|relationship/.test(lower)) {
      return 'datamodel';
    }
    if (/change|drift|different|modified|history/.test(lower)) {
      return 'changes';
    }
    if (/technical\s*debt|cleanup|orphan|unused|optimize/.test(lower)) {
      return 'debt';
    }
    if (/impact|blast\s*radius|break|affect|depend/.test(lower)) {
      return 'impact';
    }
    if (/compare|difference|vs|between/.test(lower)) {
      return 'comparison';
    }
    return 'general';
  }

  /**
   * Get recommended starting tools based on query category
   */
  getRecommendedTools(category) {
    const recommendations = {
      security: ['analysis/securityAudit', 'haven/query for field_permissions', 'analysis/search for sensitive patterns'],
      automation: ['analysis/objectAutomation', 'haven/query for workflows/flows', 'analysis/search'],
      datamodel: ['analysis/orgSummary', 'haven/traverse for relationships', 'haven/fieldSprawl'],
      changes: ['haven/query for MetadataChange', 'analysis/search'],
      debt: ['analysis/technicalDebt', 'haven/orphanedFields', 'haven/highCoupling'],
      impact: ['analysis/impactAnalysis', 'haven/traverse', 'analysis/fieldReferences'],
      comparison: ['analysis/comparePermissions', 'haven/query for diff'],
      general: ['analysis/orgSummary', 'analysis/search']
    };
    return recommendations[category] || recommendations.general;
  }

  /**
   * Execute a query using ReAct pattern through MCP
   *
   * @param {string} query - User's natural language query
   * @param {Object} context - { orgId, userId, orchestrator, cache }
   * @returns {Promise<Object>} Final answer with reasoning trace
   */
  async execute(query, context) {
    const startTime = Date.now();
    const categorizedTools = this.buildToolDescriptions();
    const queryCategory = this.detectQueryCategory(query);
    const recommendedTools = this.getRecommendedTools(queryCategory);
    const trace = []; // Record of reasoning and actions
    const observations = []; // Accumulated tool results

    this.logger.info(`ReAct executing (category: ${queryCategory}): "${query.substring(0, 100)}..."`);

    if (!context.orchestrator) {
      return {
        success: false,
        answer: 'Orchestrator not available for ReAct execution',
        trace: [{ type: 'error', error: 'No orchestrator', timestamp: Date.now() }],
        meta: { iterations: 0, totalTime: Date.now() - startTime, toolCalls: 0 }
      };
    }

    let iterations = 0;
    let finalAnswer = null;

    while (iterations < this.maxIterations && !finalAnswer) {
      iterations++;

      try {
        // Build the prompt with current state
        const systemPrompt = this.buildSystemPrompt(categorizedTools, context, queryCategory, recommendedTools);
        const userPrompt = this.buildUserPrompt(query, observations, iterations, queryCategory);

        // Call LLM through MCP framework (security layers)
        // Uses Claude Structured Outputs with ReActDecisionSchema for guaranteed valid JSON
        const mcpResult = await context.orchestrator.processRequest({
          action: 'llm/invoke',
          orgId: context.orgId,
          userId: context.userId || 'system',
          body: {
            systemPrompt,
            userPrompt,
            temperature: 0.2,
            maxTokens: 4000,
            outputSchema: ReActDecisionSchema // Claude Structured Outputs - 100% valid JSON
          }
        });

        // Parse response - with Structured Outputs, response is guaranteed valid JSON
        const responseData = mcpResult?.data?.response || mcpResult?.result?.response || mcpResult?.response;

        this.logger.debug(`ReAct iteration ${iterations} response type:`, typeof responseData);

        // Handle structured output (already parsed) vs text response
        let decision;
        if (typeof responseData === 'object' && responseData !== null) {
          // Already parsed JSON from Claude Structured Outputs
          decision = responseData;
          this.logger.debug('ReAct got structured response:', JSON.stringify(decision).substring(0, 200));
        } else if (typeof responseData === 'string') {
          // Text response - try to parse as JSON
          try {
            // Extract JSON from response (might be wrapped in markdown)
            const jsonMatch = responseData.match(/```json\s*([\s\S]*?)\s*```/) ||
                             responseData.match(/\{[\s\S]*\}/);
            const jsonStr = jsonMatch ? (jsonMatch[1] || jsonMatch[0]) : responseData;
            decision = JSON.parse(jsonStr);
          } catch (parseError) {
            // If not JSON, treat as final answer
            this.logger.debug('Response not JSON, treating as final answer');
            finalAnswer = responseData;
            trace.push({
              type: 'final_answer',
              content: responseData.substring(0, 500),
              timestamp: Date.now()
            });
            break;
          }
        } else {
          // Unexpected response format
          this.logger.warn('Unexpected response format:', typeof responseData);
          finalAnswer = 'Unexpected response format from AI';
          trace.push({
            type: 'error',
            error: 'Unexpected response format',
            timestamp: Date.now()
          });
          break;
        }

        // Check decision type
        if (decision.action === 'tool_call' && decision.tool) {
          // Execute the tool
          const stepId = decision.tool;
          const params = decision.params || {};

          this.logger.info(`ReAct calling tool: ${stepId}`, params);

          trace.push({
            type: 'thought',
            content: decision.thought || 'Executing tool',
            timestamp: Date.now()
          });

          trace.push({
            type: 'tool_call',
            step: stepId,
            params,
            timestamp: Date.now()
          });

          try {
            // Execute the step through StepRunner
            const result = await this.stepRunner.run(
              stepId,
              { ...params, orgId: context.orgId },
              context,
              new Map([['orgId', context.orgId]])
            );

            const resultSummary = this.summarizeResult(result);

            trace.push({
              type: 'tool_result',
              step: stepId,
              result: resultSummary,
              timestamp: Date.now()
            });

            // Add to observations for next iteration
            observations.push({
              tool: stepId,
              params,
              result: result
            });

          } catch (toolError) {
            this.logger.warn(`Tool ${stepId} failed:`, toolError.message);

            trace.push({
              type: 'tool_error',
              step: stepId,
              error: toolError.message,
              timestamp: Date.now()
            });

            observations.push({
              tool: stepId,
              params,
              error: toolError.message
            });
          }

        } else if (decision.action === 'final_answer' || decision.answer) {
          // AI is providing final answer
          finalAnswer = decision.answer || decision.response || decision.content;

          trace.push({
            type: 'final_answer',
            content: typeof finalAnswer === 'string' ? finalAnswer.substring(0, 500) : JSON.stringify(finalAnswer).substring(0, 500),
            timestamp: Date.now()
          });

        } else {
          // Unknown decision format - treat response as answer
          finalAnswer = responseText;
          trace.push({
            type: 'final_answer',
            content: responseText.substring(0, 500),
            timestamp: Date.now()
          });
        }

      } catch (error) {
        this.logger.error('ReAct iteration failed:', error);
        trace.push({
          type: 'error',
          error: error.message,
          timestamp: Date.now()
        });

        // If it's an LLM error, break out
        if (error.message?.includes('API') || error.message?.includes('LLM')) {
          finalAnswer = `I encountered an error processing your request: ${error.message}`;
          break;
        }
      }
    }

    // If we hit max iterations without answer, synthesize one
    if (!finalAnswer) {
      finalAnswer = this.synthesizeFallbackAnswer(trace, query, observations);
    }

    const totalTime = Date.now() - startTime;
    this.logger.info(`ReAct completed in ${totalTime}ms with ${iterations} iterations (category: ${queryCategory})`);

    return {
      success: true,
      answer: finalAnswer,
      trace,
      meta: {
        iterations,
        totalTime,
        toolCalls: trace.filter(t => t.type === 'tool_call').length,
        queryCategory,
        recommendedTools
      }
    };
  }

  /**
   * Build system prompt for ReAct execution with categorized tools
   */
  buildSystemPrompt(categorizedTools, context, queryCategory, recommendedTools) {
    // Format tools by category
    const formatCategory = (name, tools, isRecommended) => {
      if (tools.length === 0) return '';
      const header = isRecommended ? `## ${name.toUpperCase()} (RECOMMENDED FOR THIS QUERY)` : `## ${name}`;
      const list = tools.map(t => `- ${t.id}: ${t.description} | Params: ${t.params}`).join('\n');
      return `${header}\n${list}\n`;
    };

    // Build tool sections with analysis first (most useful for initial queries)
    let toolSections = '';
    toolSections += formatCategory('analysis', categorizedTools.analysis || [], true);
    toolSections += formatCategory('haven (graph db)', categorizedTools.haven || [], false);
    toolSections += formatCategory('compute', categorizedTools.compute || [], false);
    toolSections += formatCategory('cache', categorizedTools.cache || [], false);
    toolSections += formatCategory('api', categorizedTools.api || [], false);

    // Query-specific guidance
    const categoryGuidance = {
      security: 'Focus on permissions, field-level security, profile/permset analysis. Check for over-permissioned profiles and PII exposure.',
      automation: 'Look at workflows, flows, triggers on the relevant objects. Check for conflicts and redundancy.',
      datamodel: 'Examine object relationships, field dependencies, and data model complexity.',
      changes: 'Query MetadataChange collection for recent modifications. Compare snapshots if available.',
      debt: 'Check orphaned fields, high coupling, unused components. Prioritize by impact.',
      impact: 'Use graph traversal to find dependencies. Check what references the target component.',
      comparison: 'Use comparePermissions or build comparative queries. Highlight differences clearly.',
      general: 'Start with orgSummary to understand the org, then drill into specifics.'
    };

    return `You are an expert Salesforce architect analyzing metadata for org ${context.orgId}.
Query category detected: **${queryCategory}**

${categoryGuidance[queryCategory] || categoryGuidance.general}

RECOMMENDED STARTING TOOLS: ${recommendedTools.join(', ')}

You operate in a ReAct loop (Reason → Act → Observe). Output JSON:

**TO CALL A TOOL:**
{
  "action": "tool_call",
  "thought": "My reasoning for this action",
  "tool": "tool_id",
  "params": { "paramName": "value" }
}

**TO PROVIDE FINAL ANSWER (when you have enough data):**
{
  "action": "final_answer",
  "thought": "I have gathered enough data to answer",
  "answer": "## Summary\\n\\nYour well-formatted answer with:\\n- Key findings\\n- Counts and metrics\\n- Actionable recommendations",
  "confidence": 0.9
}

AVAILABLE TOOLS:
${toolSections}

RULES:
1. **Start smart** - Use recommended analysis/* tools first (they aggregate data efficiently)
2. **Synthesize by iteration 3-4** - After 2-3 tool calls, you should have enough data
3. **Don't repeat** - Never call the same tool with identical params
4. **orgId is automatic** - Already set to ${context.orgId}, don't include it in params
5. **Format answers** - Use markdown: headers, bullet lists, **bold** for key metrics
6. **Be actionable** - Provide insights and recommendations, not just raw data

For haven/query, use collection: org_${context.orgId}_* (e.g., org_${context.orgId}_workflows)`;
  }

  /**
   * Build user prompt with query and accumulated observations
   */
  buildUserPrompt(query, observations, iteration, queryCategory) {
    let prompt = `**Question:** ${query}\n\n`;

    if (observations.length > 0) {
      prompt += `## Data Gathered So Far\n\n`;
      for (const obs of observations) {
        if (obs.error) {
          prompt += `### ❌ ${obs.tool} - FAILED\nError: ${obs.error}\n\n`;
        } else {
          // Summarize large results
          let resultStr;
          if (Array.isArray(obs.result)) {
            if (obs.result.length > 10) {
              const sample = obs.result.slice(0, 5);
              resultStr = `Array of ${obs.result.length} items. First 5:\n${JSON.stringify(sample, null, 2)}`;
            } else {
              resultStr = JSON.stringify(obs.result, null, 2);
            }
          } else if (typeof obs.result === 'object') {
            resultStr = JSON.stringify(obs.result, null, 2).substring(0, 2000);
          } else {
            resultStr = String(obs.result).substring(0, 2000);
          }
          prompt += `### ✓ ${obs.tool}\nParams: ${JSON.stringify(obs.params)}\nResult:\n\`\`\`json\n${resultStr}\n\`\`\`\n\n`;
        }
      }

      // Calculate data quality
      const successfulCalls = observations.filter(o => !o.error).length;
      const hasGoodData = successfulCalls >= 2;

      // Add guidance based on iteration count and data quality
      if (iteration >= 5) {
        prompt += `\n⚠️ **FINAL ITERATION** (${iteration}/${this.maxIterations}) - You MUST provide your final answer NOW with the data you have.`;
      } else if (iteration >= 4) {
        prompt += `\n⚡ Iteration ${iteration}/${this.maxIterations} - Time to synthesize. You have ${successfulCalls} successful data sources. **Provide your final answer.**`;
      } else if (hasGoodData) {
        prompt += `\nIteration ${iteration}/${this.maxIterations}. You have ${successfulCalls} data sources. Consider synthesizing an answer unless you need specific additional data.`;
      } else {
        prompt += `\nIteration ${iteration}/${this.maxIterations}. You have ${successfulCalls} data source(s). What's your next action?`;
      }
    } else {
      prompt += `## Getting Started\n\n`;
      prompt += `Iteration 1/${this.maxIterations}. Query category: **${queryCategory}**\n\n`;
      prompt += `Analyze the question and decide what data you need. Start with a high-level analysis tool.`;
    }

    return prompt;
  }

  /**
   * Summarize large results for trace logging
   */
  summarizeResult(result) {
    if (Array.isArray(result)) {
      return `Array with ${result.length} items`;
    }
    if (typeof result === 'object' && result !== null) {
      const keys = Object.keys(result);
      return `Object with keys: ${keys.slice(0, 5).join(', ')}${keys.length > 5 ? '...' : ''}`;
    }
    return String(result).substring(0, 200);
  }

  /**
   * Create fallback answer if max iterations reached
   * Extracts meaningful data from observations to provide useful response
   */
  synthesizeFallbackAnswer(trace, query, observations) {
    const toolResults = observations.filter(o => !o.error);
    const failedTools = observations.filter(o => o.error);

    if (toolResults.length === 0) {
      let errorInfo = '';
      if (failedTools.length > 0) {
        errorInfo = `\n\nErrors encountered:\n${failedTools.map(f => `- ${f.tool}: ${f.error}`).join('\n')}`;
      }
      return `## Unable to Complete Analysis\n\nI was unable to gather sufficient data to answer: "${query}"${errorInfo}\n\n**Try:**\n- Use a specific command like \`/workflows\`, \`/status\`, or \`/debt\`\n- Ask about a specific object (e.g., "automation on Lead")\n- Rephrase with more specific terms`;
    }

    let answer = `## Analysis Results\n\n`;
    answer += `Based on ${toolResults.length} successful data queries for: *"${query}"*\n\n`;

    // Collect all counts and metrics
    const metrics = {};
    const items = {};

    for (const obs of toolResults) {
      const result = obs.result;
      const toolName = obs.tool.split('/').pop();

      if (Array.isArray(result)) {
        metrics[toolName] = result.length;

        // Collect named items
        const named = result.slice(0, 8).filter(r => r?.name || r?.fullName || r?.label || r?.apiName);
        if (named.length > 0) {
          items[toolName] = named.map(r => r.name || r.fullName || r.label || r.apiName);
        }
      } else if (typeof result === 'object' && result !== null) {
        // Extract all numeric properties as metrics
        for (const [key, value] of Object.entries(result)) {
          if (typeof value === 'number') {
            metrics[key] = value;
          } else if (Array.isArray(value)) {
            metrics[key] = value.length;
          }
        }
      }
    }

    // Format metrics as a summary
    if (Object.keys(metrics).length > 0) {
      answer += `### Key Metrics\n\n`;
      for (const [name, value] of Object.entries(metrics)) {
        const displayName = name.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase());
        answer += `- **${displayName}:** ${value}\n`;
      }
      answer += '\n';
    }

    // Format sample items
    if (Object.keys(items).length > 0) {
      answer += `### Sample Data\n\n`;
      for (const [category, itemList] of Object.entries(items)) {
        answer += `**${category}:** ${itemList.slice(0, 5).join(', ')}${itemList.length > 5 ? '...' : ''}\n`;
      }
      answer += '\n';
    }

    // Add warnings for failed tools
    if (failedTools.length > 0) {
      answer += `### ⚠️ Partial Data\n\nSome queries failed: ${failedTools.map(f => f.tool).join(', ')}\n\n`;
    }

    answer += `---\n\n*For more detailed analysis, try specific commands like \`/workflows\`, \`/status\`, \`/debt\`, or ask about a specific object.*`;
    return answer;
  }
}

// Singleton
let instance = null;

export function getReActExecutor() {
  if (!instance) {
    instance = new ReActExecutor();
  }
  return instance;
}
