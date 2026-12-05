/**
 * FlowDocumentationService - Analyzes Flow XML and generates human-readable documentation
 *
 * Use cases:
 * 1. Technical debt analysis for undocumented Flows
 * 2. Knowledge transfer / onboarding documentation
 * 3. Compliance and audit trails
 * 4. Migration planning and impact analysis
 */

import { Logger } from '../utils/logger.js';
import { EventEmitter } from 'events';
import { cachedLLMCall } from '../utils/cachedLLM.js';

export class FlowDocumentationService extends EventEmitter {
  constructor(orchestrator) {
    super();
    this.orchestrator = orchestrator;
    this.logger = new Logger('FlowDocumentationService');
    this.initialized = false;
  }

  async initialize() {
    this.logger.info('Initializing FlowDocumentationService');
    this.initialized = true;
    return true;
  }

  /**
   * Generate comprehensive documentation from Flow XML
   * @param {Object} params - { flowXML, flowName, objectName, orgId }
   * @returns {Object} - Structured documentation object
   */
  async generateFlowDocumentation(params) {
    const { flowXML, flowName, objectName, orgId } = params;

    try {
      this.logger.info(`Generating documentation for Flow: ${flowName}`);

      // Load prompt template
      const promptTemplate = await this.loadPromptTemplate('analyze-flow-xml');

      if (!promptTemplate.systemPrompt && !promptTemplate.userPrompt) {
        throw new Error('Failed to load prompt template');
      }

      // Define JSON schema for structured output (guarantees valid JSON)
      const outputSchema = this.getFlowDocumentationSchema();

      // Call LLM with structured outputs - guarantees valid JSON response
      this.logger.debug('Calling LLM for Flow analysis with structured outputs', {
        flowName,
        xmlLength: flowXML.length,
        hasSystemPrompt: !!promptTemplate.systemPrompt,
        hasUserPrompt: !!promptTemplate.userPrompt,
        usingStructuredOutputs: true
      });

      // Use cachedLLMCall with recipe-scoped caching for flow documentation
      const cache = this.orchestrator?.cache;
      const userPromptResolved = promptTemplate.userPrompt
        .replace('{{flowName}}', flowName)
        .replace('{{objectName}}', objectName || 'Unknown')
        .replace('{{flowXML}}', flowXML);

      const analysisResult = await cachedLLMCall(
        this.orchestrator,
        cache,
        orgId,
        promptTemplate.systemPrompt,
        userPromptResolved,
        {
          temperature: 0.1,
          maxTokens: 8000,
          outputSchema: outputSchema,  // Structured outputs - guaranteed valid JSON matching schema
          cachePrefix: 'flow-documentation:generate',  // Recipe-scoped cache
          cacheTTL: 7200  // 2 hour cache for flow documentation
        }
      );

      // DEBUG: Log to console and file
      console.log('🔍 LLM RESPONSE DEBUG:', JSON.stringify(analysisResult, null, 2).substring(0, 2000));

      // Write to file for debugging
      try {
        const fs = await import('fs/promises');
        await fs.writeFile('llm-response-debug.json', JSON.stringify(analysisResult, null, 2));
        console.log('✅ Debug output written to llm-response-debug.json');
      } catch (e) {
        console.error('Failed to write debug file:', e.message);
      }

      this.logger.info('LLM analysis result received', {
        hasContent: !!analysisResult.content,
        hasData: !!analysisResult.data,
        hasResponse: !!analysisResult.response,
        resultKeys: Object.keys(analysisResult || {}),
        fullResult: JSON.stringify(analysisResult).substring(0, 1000)
      });

      // Extract content - cachedLLMCall returns parsed result directly or structured response
      let content = analysisResult;

      // If result is a wrapper object, extract the actual content
      if (typeof analysisResult === 'object' && analysisResult !== null) {
        content = analysisResult.result?.response || analysisResult.content || analysisResult.data?.content || analysisResult.response || analysisResult;
      }

      // If content is still an object (already parsed), use it directly
      let documentation;
      if (typeof content === 'object' && content !== null && !Array.isArray(content)) {
        // Already parsed by cachedLLMCall
        documentation = content;
        this.logger.info('Using pre-parsed structured output from cache or LLM', {
          hasManualPlan: !!documentation.manualImplementationPlan
        });
      } else if (typeof content === 'string') {
        // With structured outputs, should already be clean JSON (no markdown)
        // But keep fallback for backwards compatibility with old approach
        if (content.includes('```')) {
          this.logger.warn('Response contains markdown - structured outputs may not be working');
          content = content.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
        }

        // Parse JSON documentation - with structured outputs this is guaranteed valid
        try {
          documentation = JSON.parse(content);
          this.logger.info('Successfully parsed structured output', {
            hasManualPlan: !!documentation.manualImplementationPlan
          });
        } catch (parseError) {
          this.logger.error('Failed to parse LLM response as JSON', {
            content: content.substring(0, 500),
            error: parseError.message
          });
          throw new Error(`Failed to parse LLM response: ${parseError.message}`);
        }
      } else {
        this.logger.error('No content in LLM analysis result', {
          analysisResult: JSON.stringify(analysisResult).substring(0, 500)
        });
        throw new Error('LLM returned no content');
      }

      this.logger.info(`Generated documentation for ${flowName}`, {
        sections: Object.keys(documentation).length,
        hasComplexityScore: !!documentation.complexityScore
      });

      return {
        flowName,
        objectName,
        generatedAt: new Date().toISOString(),
        documentation,
        metadata: {
          xmlLength: flowXML.length,
          analysisModel: analysisResult.model,
          tokensUsed: analysisResult.tokensUsed
        }
      };

    } catch (error) {
      this.logger.error(`Error generating Flow documentation for ${flowName}:`, {
        error: error.message,
        stack: error.stack
      });
      throw error;
    }
  }

  /**
   * Analyze multiple Flows for technical debt
   * Used by TechnicalDebtAnalysisService
   */
  async analyzeFlowsForTechnicalDebt(flows, orgId) {
    this.logger.info(`Analyzing ${flows.length} Flows for technical debt`);

    const results = [];

    for (const flow of flows) {
      try {
        const doc = await this.generateFlowDocumentation({
          flowXML: flow.xml,
          flowName: flow.name,
          objectName: flow.object,
          orgId
        });

        results.push({
          flowName: flow.name,
          objectName: flow.object,
          complexityScore: doc.documentation.complexityScore || 0,
          technicalDebtIssues: doc.documentation.technicalDebtIssues || [],
          maintainabilityScore: doc.documentation.maintainabilityScore || 0,
          summary: doc.documentation.summary,
          recommendedActions: doc.documentation.recommendedActions || []
        });
      } catch (error) {
        this.logger.error(`Failed to analyze Flow ${flow.name}:`, error.message);
        results.push({
          flowName: flow.name,
          error: error.message
        });
      }
    }

    return {
      totalFlows: flows.length,
      analyzedFlows: results.filter(r => !r.error).length,
      failedFlows: results.filter(r => r.error).length,
      flows: results,
      summary: this.summarizeTechnicalDebt(results)
    };
  }

  /**
   * Summarize technical debt across multiple Flows
   * @private
   */
  summarizeTechnicalDebt(results) {
    const validResults = results.filter(r => !r.error);

    const avgComplexity = validResults.reduce((sum, r) => sum + (r.complexityScore || 0), 0) / validResults.length;
    const avgMaintainability = validResults.reduce((sum, r) => sum + (r.maintainabilityScore || 0), 0) / validResults.length;

    const allIssues = validResults.flatMap(r => r.technicalDebtIssues || []);
    const issuesByType = {};
    allIssues.forEach(issue => {
      issuesByType[issue.type] = (issuesByType[issue.type] || 0) + 1;
    });

    return {
      averageComplexity: Math.round(avgComplexity * 10) / 10,
      averageMaintainability: Math.round(avgMaintainability * 10) / 10,
      totalIssues: allIssues.length,
      issuesByType,
      highRiskFlows: validResults.filter(r => r.complexityScore > 7).length,
      lowMaintainabilityFlows: validResults.filter(r => r.maintainabilityScore < 5).length
    };
  }

  /**
   * Load prompt template from file system
   * @private
   */
  async loadPromptTemplate(templateName) {
    try {
      const fs = await import('fs/promises');
      const path = await import('path');

      const templatePath = path.join(
        process.cwd(),
        'src',
        'prompts',
        'service',
        'FlowDocumentationService',
        `task_${templateName}.md`
      );

      const content = await fs.readFile(templatePath, 'utf-8');

      // Split into system and user prompts (separated by "---")
      const parts = content.split('---').map(p => p.trim());

      return {
        systemPrompt: parts[0] || content,
        userPrompt: parts[1] || ''
      };
    } catch (error) {
      this.logger.warn(`Failed to load template ${templateName}, using default`);
      return this.getDefaultPrompt();
    }
  }

  /**
   * Default prompt if template file not found
   * @private
   */
  getDefaultPrompt() {
    return {
      systemPrompt: `You are a Salesforce Flow expert specializing in documentation and technical debt analysis.

Your task is to analyze Flow XML and generate comprehensive, human-readable documentation.

Output JSON with this structure:
{
  "summary": "Brief description of what this Flow does",
  "triggerConditions": "When this Flow runs",
  "steps": ["Step 1...", "Step 2..."],
  "fieldsUpdated": ["Field1", "Field2"],
  "complexityScore": 1-10,
  "maintainabilityScore": 1-10,
  "technicalDebtIssues": [
    {"type": "complexity", "severity": "high", "description": "..."}
  ],
  "recommendedActions": ["Action 1...", "Action 2..."]
}`,
      userPrompt: `Analyze this Flow and generate documentation:

Flow Name: {{flowName}}
Object: {{objectName}}

Flow XML:
{{flowXML}}

Provide a comprehensive analysis with complexity scoring and technical debt assessment.`
    };
  }

  /**
   * Get JSON Schema for Flow documentation - enforces structured output
   * @returns {Object} JSON Schema
   */
  getFlowDocumentationSchema() {
    return {
      type: "object",
      properties: {
        summary: { type: "string", description: "1-2 sentence summary of Flow purpose" },
        purpose: { type: "string", description: "Business purpose and use case" },
        triggerConditions: {
          type: "object",
          properties: {
            object: { type: "string" },
            timing: { type: "string" },
            criteria: { type: "string" }
          },
          required: ["object", "timing", "criteria"]
        },
        steps: {
          type: "array",
          items: { type: "string" },
          description: "Numbered step-by-step logic"
        },
        fieldsUpdated: {
          type: "array",
          items: {
            type: "object",
            properties: {
              field: { type: "string" },
              newValue: { type: "string" }
            }
          }
        },
        complexityScore: { type: "integer", minimum: 1, maximum: 10 },
        complexityReason: { type: "string" },
        maintainabilityScore: { type: "integer", minimum: 1, maximum: 10 },
        maintainabilityReason: { type: "string" },
        technicalDebtIssues: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string" },
              severity: { type: "string", enum: ["low", "medium", "high", "critical"] },
              description: { type: "string" },
              location: { type: "string" },
              recommendation: { type: "string" }
            },
            required: ["type", "severity", "description"]
          }
        },
        recommendedActions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              priority: {
                type: "string",
                enum: ["Critical", "High", "Medium", "Low"],
                description: "Priority level for this action"
              },
              action: {
                type: "string",
                description: "Short description of the action to take"
              },
              details: {
                type: "string",
                description: "Detailed explanation of how to implement this action"
              },
              effort: {
                type: "string",
                description: "Optional: Estimated effort (e.g., '2-4 hours', '1 day')"
              },
              impact: {
                type: "string",
                description: "Optional: Expected impact of taking this action"
              }
            },
            required: ["priority", "action", "details"]
          }
        },
        manualImplementationPlan: {
          type: "object",
          properties: {
            description: { type: "string" },
            steps: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  stepNumber: { type: "integer" },
                  elementType: { type: "string" },
                  action: { type: "string" },
                  details: { type: "object" },
                  instructions: {
                    type: "array",
                    items: { type: "string" }
                  }
                },
                required: ["stepNumber", "elementType", "action", "instructions"]
              }
            },
            testingInstructions: {
              type: "array",
              items: { type: "string" }
            },
            commonPitfalls: {
              type: "array",
              items: { type: "string" }
            }
          },
          required: ["description", "steps"]
        }
      },
      required: ["summary", "steps", "complexityScore", "maintainabilityScore", "manualImplementationPlan"]
    };
  }
}
