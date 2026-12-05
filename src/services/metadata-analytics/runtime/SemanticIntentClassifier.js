/**
 * SemanticIntentClassifier - NLU-based intent classification using Claude
 *
 * This is Tier 3 in the intent detection hierarchy:
 * - Tier 1: Exact command match (/workflows, /status)
 * - Tier 2: Regex pattern match (legacy, limited)
 * - Tier 3: Semantic LLM classification (THIS) - 1 LLM call
 * - Tier 4: ReAct reasoning - 3-6 LLM calls
 *
 * Uses Claude Structured Outputs for guaranteed valid classification.
 * Much cheaper than ReAct while handling natural language variations.
 */

import { Logger } from '../../../utils/logger.js';
import { IntentClassificationSchema } from '../../../schemas/IntentClassificationSchema.js';
import { getConfigLoader } from './ConfigLoader.js';

export class SemanticIntentClassifier {
  constructor() {
    this.logger = new Logger('SemanticIntentClassifier');
    this.configLoader = getConfigLoader();
    this.initialized = false;
  }

  /**
   * Classify a user query into a predefined intent using semantic understanding
   *
   * @param {string} query - User's natural language query
   * @param {Object} context - { orgId, orchestrator }
   * @returns {Promise<Object>} Classification result with intent, confidence, entities
   */
  async classify(query, context) {
    const startTime = Date.now();

    if (!context.orchestrator) {
      this.logger.warn('No orchestrator available for semantic classification');
      return this.fallbackResult('No orchestrator available');
    }

    try {
      // Build the classification prompt
      const { systemPrompt, userPrompt } = this.buildClassificationPrompt(query, context);

      // Call LLM through MCP framework with structured output
      const mcpResult = await context.orchestrator.processRequest({
        action: 'llm/invoke',
        orgId: context.orgId,
        userId: context.userId || 'system',
        body: {
          systemPrompt,
          userPrompt,
          temperature: 0.1, // Low temperature for consistent classification
          maxTokens: 500,   // Classification is concise
          outputSchema: IntentClassificationSchema
        }
      });

      // Parse response - debug logging to trace issues
      this.logger.debug('MCP Result keys:', Object.keys(mcpResult || {}));
      this.logger.debug('MCP Result:', JSON.stringify(mcpResult, null, 2)?.substring(0, 500));

      const responseData = mcpResult?.data?.response || mcpResult?.result?.response || mcpResult?.response || mcpResult?.data;

      this.logger.debug('Response data type:', typeof responseData);
      this.logger.debug('Response data:', JSON.stringify(responseData)?.substring(0, 300));

      let classification;
      if (typeof responseData === 'object' && responseData !== null) {
        // Check if it's the classification object directly or wrapped
        if (responseData.matchedIntent !== undefined || responseData.fallbackToReAct !== undefined) {
          classification = responseData;
        } else if (responseData.content) {
          // Claude API sometimes wraps in content
          classification = typeof responseData.content === 'string'
            ? JSON.parse(responseData.content)
            : responseData.content;
        } else {
          classification = responseData;
        }
      } else if (typeof responseData === 'string') {
        try {
          classification = JSON.parse(responseData);
        } catch (e) {
          this.logger.warn('Failed to parse classification response as JSON:', responseData?.substring(0, 200));
          return this.fallbackResult('Invalid response format');
        }
      } else {
        this.logger.warn('Unexpected response type:', typeof responseData, mcpResult);
        return this.fallbackResult('Unexpected response type');
      }

      const duration = Date.now() - startTime;
      this.logger.info(`Classified "${query.substring(0, 50)}..." → ${classification.matchedIntent || 'null'} (${classification.confidence}) in ${duration}ms`);

      return {
        ...classification,
        tier: classification.fallbackToReAct ? '4' : '3',
        classificationTime: duration
      };

    } catch (error) {
      this.logger.error('Semantic classification failed:', error);
      return this.fallbackResult(error.message);
    }
  }

  /**
   * Build the classification prompt with available intents
   */
  buildClassificationPrompt(query, context) {
    // Get all intent definitions for context
    const intents = this.configLoader.getIntents();

    // Build intent catalog for LLM (exclude Tier 4 fallback)
    const intentCatalog = intents
      .filter(i => i.tier !== '4')
      .map(i => ({
        id: i.id,
        description: i.description,
        examples: i.examples || [],
        recipe: i.recipe,
        entities: i.entities ? Object.keys(i.entities) : []
      }));

    const systemPrompt = `You are a Salesforce metadata query classifier. Your job is to match user queries to predefined intents.

AVAILABLE INTENTS:
${JSON.stringify(intentCatalog, null, 2)}

CLASSIFICATION RULES:
1. Match the query to the BEST fitting intent based on meaning, not exact words
2. Extract any entities mentioned (object names like Lead/Account, field names, etc.)
3. Set confidence 0.8+ if clear match, 0.5-0.8 if partial match, <0.5 if unclear
4. Set fallbackToReAct=true ONLY if:
   - Query requires multi-step analysis
   - Query asks "why" or "how" questions needing reasoning
   - Query involves comparisons or complex conditions
   - No intent is a good fit

ENTITY EXTRACTION:
- object: Salesforce object names (Lead, Account, Contact, Opportunity, Case, or custom like MyObject__c)
- field: Field names (Status, Email, Name, or custom like My_Field__c)
- metadataType: workflow, flow, trigger, validation rule, apex, profile, permission set

Return the classification as structured JSON.`;

    const userPrompt = `Classify this query: "${query}"

Org context: ${context.orgId}`;

    return { systemPrompt, userPrompt };
  }

  /**
   * Return a fallback result when classification fails
   */
  fallbackResult(reason) {
    return {
      matchedIntent: null,
      confidence: 0,
      reasoning: `Classification failed: ${reason}`,
      extractedEntities: {},
      suggestedRecipe: null,
      fallbackToReAct: true,
      tier: '4',
      classificationTime: 0
    };
  }
}

// Singleton
let instance = null;

export function getSemanticIntentClassifier() {
  if (!instance) {
    instance = new SemanticIntentClassifier();
  }
  return instance;
}
