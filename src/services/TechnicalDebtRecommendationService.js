/**
 * Technical Debt Recommendation Service
 *
 * AI-powered analysis and recommendations for technical debt items.
 * Takes individual debt items and generates actionable remediation advice
 * using Salesforce best practices and AI analysis.
 */

import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';
import { cachedLLMCall } from '../utils/cachedLLM.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class TechnicalDebtRecommendationService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.serviceName = 'TechnicalDebtRecommendationService';
    this.logger = orchestrator.logger;
    this.initialized = false;

    // Service configuration
    this.config = {
      modelProvider: 'ANTHROPIC',
      temperature: 0.3, // Lower temp for consistent, factual recommendations
      maxTokens: 2000, // Concise responses - schema is simplified
      supportedDebtTypes: [
        'brittle-component',
        'field-sprawl',
        'orphaned-field',
        'complex-formula',
        'high-coupling',
        'circular-dependency',
        'unused-component',
        'consolidation-opportunity',
        'flow-complexity',
        'validation-rule'
      ]
    };
  }

  async initialize() {
    try {
      this.logger.info('Initializing TechnicalDebtRecommendationService');

      // Verify LLM service is available
      if (!this.orchestrator.llmService) {
        throw new Error('LLM service not available');
      }

      // Load prompt template
      await this.loadPromptTemplate();

      this.initialized = true;
      this.logger.info('TechnicalDebtRecommendationService initialized successfully');

      return { success: true, service: this.serviceName };
    } catch (error) {
      this.logger.error('Failed to initialize TechnicalDebtRecommendationService:', error);
      throw error;
    }
  }

  /**
   * Load the AI prompt template for debt analysis
   */
  async loadPromptTemplate() {
    try {
      const promptPath = path.join(
        __dirname,
        '../prompts/service/TechnicalDebtRecommendationService/analyze-debt-item.md'
      );

      this.promptTemplate = await fs.readFile(promptPath, 'utf-8');
      this.logger.info('Loaded prompt template for technical debt analysis');
    } catch (error) {
      this.logger.error('Failed to load prompt template:', error);
      throw new Error('Could not load AI prompt template');
    }
  }

  /**
   * Analyze a technical debt item and generate AI recommendations
   *
   * @param {Object} debtItem - The technical debt item to analyze
   * @param {Object} context - Additional context (orgId, userId)
   * @returns {Object} AI-generated recommendations
   */
  async analyzeDebtItem(debtItem, context = {}) {
    this.logger.info('Analyzing technical debt item with AI', {
      category: debtItem.category,
      component: debtItem.component
    });

    try {
      // Validate input
      this.validateDebtItem(debtItem);

      // Prepare the prompt with debt item data
      const userPrompt = this.buildUserPrompt(debtItem);
      const orgId = context.orgId || 'system';

      // Call LLM via cached utility (avoids repeat calls for same prompts)
      const cache = this.orchestrator.cache;
      const llmResult = await cachedLLMCall(
        this.orchestrator,
        cache,
        orgId,
        this.promptTemplate,
        userPrompt,
        {
          temperature: this.config.temperature,
          maxTokens: this.config.maxTokens
        }
      );

      // Parse LLM response (expecting JSON)
      const recommendations = typeof llmResult === 'string'
        ? this.parseLLMResponse(llmResult)
        : llmResult;

      // Enhance with additional metadata
      const enhancedRecommendations = {
        ...recommendations,
        debtItem: {
          component: debtItem.component,
          category: debtItem.category,
          severity: debtItem.severity
        },
        metadata: {
          analyzedAt: new Date().toISOString(),
          cached: true // May be from cache
        }
      };

      this.logger.info('Technical debt analysis completed', {
        component: debtItem.component,
        recommendationCount: recommendations.steps?.length || 0
      });

      return enhancedRecommendations;

    } catch (error) {
      this.logger.error('Failed to analyze technical debt item:', {
        error: error.message,
        component: debtItem.component
      });
      throw error;
    }
  }

  /**
   * Validate debt item has required fields
   */
  validateDebtItem(debtItem) {
    if (!debtItem) {
      throw new Error('Debt item is required');
    }

    if (!debtItem.category) {
      throw new Error('Debt item must have a category');
    }

    if (!this.config.supportedDebtTypes.includes(debtItem.category)) {
      throw new Error(`Unsupported debt category: ${debtItem.category}`);
    }

    if (!debtItem.component) {
      throw new Error('Debt item must have a component identifier');
    }
  }

  /**
   * Build the user prompt with debt item details
   */
  buildUserPrompt(debtItem) {
    // Format the debt item as JSON for the AI - include ALL relevant data
    const debtItemJson = JSON.stringify({
      category: debtItem.category,
      component: debtItem.component,
      componentType: debtItem.componentType,
      processType: debtItem.processType, // For flows: AutoLaunchedFlow, Flow, Workflow, etc.
      severity: debtItem.severity,
      priority: debtItem.priority,
      description: debtItem.description,
      metrics: debtItem.metrics, // Contains elementCount, decisionCount, loopCount, expressionLength, inboundRefs, etc.
      impact: debtItem.impact,
      recommendation: debtItem.recommendation
    }, null, 2);

    return `Please analyze this technical debt item and provide detailed recommendations.

IMPORTANT: Base your analysis on the ACTUAL metrics provided below. Do NOT assume or hallucinate values.

${debtItemJson}

Provide your response as valid JSON following the exact schema specified in the system prompt.`;
  }

  /**
   * Parse LLM response and validate JSON structure
   */
  parseLLMResponse(content) {
    try {
      // Remove markdown code blocks if present
      let jsonStr = content.trim();

      if (jsonStr.startsWith('```json')) {
        jsonStr = jsonStr.replace(/```json\n?/g, '').replace(/```\n?/g, '');
      } else if (jsonStr.startsWith('```')) {
        jsonStr = jsonStr.replace(/```\n?/g, '');
      }

      const parsed = JSON.parse(jsonStr);

      // Validate required fields (simplified schema)
      if (!parsed.rootCause) {
        throw new Error('Missing rootCause in AI response');
      }

      // Steps can be array or missing (we'll handle gracefully)
      if (parsed.steps && !Array.isArray(parsed.steps)) {
        parsed.steps = [];
      }

      return parsed;

    } catch (error) {
      this.logger.error('Failed to parse LLM response as JSON:', {
        error: error.message,
        content: content.substring(0, 200)
      });
      throw new Error('AI response was not valid JSON: ' + error.message);
    }
  }

  /**
   * Batch analyze multiple debt items
   *
   * @param {Array} debtItems - Array of debt items to analyze
   * @param {Object} context - Additional context
   * @returns {Array} Array of recommendations
   */
  async batchAnalyze(debtItems, context = {}) {
    this.logger.info(`Batch analyzing ${debtItems.length} debt items`);

    const results = [];

    for (const item of debtItems) {
      try {
        const recommendation = await this.analyzeDebtItem(item, context);
        results.push({
          success: true,
          component: item.component,
          recommendation
        });
      } catch (error) {
        results.push({
          success: false,
          component: item.component,
          error: error.message
        });
      }
    }

    return results;
  }

  /**
   * Get service statistics
   */
  getStats() {
    return {
      serviceName: this.serviceName,
      initialized: this.initialized,
      supportedDebtTypes: this.config.supportedDebtTypes,
      modelProvider: this.config.modelProvider
    };
  }
}

export default TechnicalDebtRecommendationService;
