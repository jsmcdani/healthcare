/**
 * IntentDetector - 4-tier intent detection system
 *
 * Tier 1: Exact match (slash commands, triggers) - instant
 * Tier 2: Pattern matching (regex with entity extraction) - instant
 * Tier 3: Semantic LLM classification (1 LLM call) - handles NLU
 * Tier 4: ReAct reasoning (3-6 LLM calls) - complex questions
 */

import { getConfigLoader } from './ConfigLoader.js';
import { getSemanticIntentClassifier } from './SemanticIntentClassifier.js';
import { Logger } from '../../../utils/logger.js';

export class IntentDetector {
  constructor() {
    this.logger = new Logger('IntentDetector');
    this.configLoader = getConfigLoader();
  }

  /**
   * Detect intent from user input
   * @param {string} input - User's natural language input
   * @param {Object} context - Detection context (orgId, userId, llmService)
   * @returns {Promise<Object>} Intent detection result
   */
  async detect(input, context = {}) {
    const normalizedInput = input.trim().toLowerCase();

    // Tier 1: Exact match (slash commands)
    const tier1Result = this.detectTier1(normalizedInput);
    if (tier1Result && tier1Result.confidence >= (tier1Result.intent.confidenceThreshold || 0.8)) {
      this.logger.debug(`Tier 1 match: ${tier1Result.intent.id}`);
      return tier1Result;
    }

    // Tier 2: Pattern matching (legacy - still useful for simple patterns)
    const tier2Result = this.detectTier2(normalizedInput);
    if (tier2Result && tier2Result.confidence >= (tier2Result.intent.confidenceThreshold || 0.8)) {
      this.logger.debug(`Tier 2 match: ${tier2Result.intent.id}`);
      return tier2Result;
    }

    // Tier 3: Semantic LLM classification (handles NLU properly)
    if (context.orchestrator) {
      const tier3Result = await this.detectTier3(input, context);
      if (tier3Result && !tier3Result.fallbackToReAct) {
        this.logger.debug(`Tier 3 semantic match: ${tier3Result.intent?.id}`);
        return tier3Result;
      }
      // If Tier 3 says fallbackToReAct, continue to Tier 4
      if (tier3Result?.fallbackToReAct) {
        this.logger.debug('Tier 3 recommends ReAct for complex query');
      }
    }

    // Tier 4: Fallback to ReAct for complex questions
    const fallbackIntent = this.configLoader.getIntent('complex:question');
    if (fallbackIntent) {
      return {
        intent: fallbackIntent,
        confidence: 0.5,
        tier: '4',
        entities: { question: input },
        reasoning: 'Query requires ReAct reasoning'
      };
    }

    throw new Error('No fallback intent configured');
  }

  /**
   * Tier 1: Exact match detection
   * Extracts arguments after the command for entities with extractFrom: 'args'
   */
  detectTier1(input) {
    const tier1Intents = this.configLoader.getIntentsByTier('1');

    for (const intent of tier1Intents) {
      if (!intent.triggers) continue;

      for (const trigger of intent.triggers) {
        const lowerTrigger = trigger.toLowerCase();
        if (input === lowerTrigger || input.startsWith(lowerTrigger + ' ')) {
          // Extract arguments after the trigger
          const args = input.startsWith(lowerTrigger + ' ')
            ? input.slice(lowerTrigger.length + 1).trim()
            : '';

          // Build entities from args based on intent entity definitions
          const entities = {};
          if (intent.entities && args) {
            const argEntities = Object.entries(intent.entities)
              .filter(([_, def]) => def.extractFrom === 'args');

            if (argEntities.length === 1) {
              // Single arg entity - assign the whole args string
              entities[argEntities[0][0]] = args;
            } else if (argEntities.length > 1) {
              // Multiple arg entities - split by space (can be enhanced later)
              const argParts = args.split(/\s+/);
              argEntities.forEach(([name, _], index) => {
                if (argParts[index]) {
                  entities[name] = argParts[index];
                }
              });
            }
          }

          // Apply defaults for missing required entities
          if (intent.entities) {
            for (const [entityName, entityDef] of Object.entries(intent.entities)) {
              if (entities[entityName] === undefined && entityDef.default !== undefined) {
                entities[entityName] = entityDef.default;
              }
            }
          }

          return {
            intent,
            confidence: 1.0,
            tier: '1',
            entities,
            reasoning: `Exact match on trigger: ${trigger}${args ? ` with args: ${args}` : ''}`
          };
        }
      }
    }

    return null;
  }

  /**
   * Tier 2: Pattern matching with entity extraction
   */
  detectTier2(input) {
    const tier2Intents = this.configLoader.getIntentsByTier('2');
    let bestMatch = null;

    for (const intent of tier2Intents) {
      if (!intent.patterns) continue;

      for (const pattern of intent.patterns) {
        try {
          const regex = new RegExp(pattern.regex, 'i');
          const match = input.match(regex);

          if (match) {
            const confidence = pattern.weight || 0.8;
            const entities = {};

            // Extract entities from capture groups
            if (pattern.groups) {
              for (const [entityName, groupIndex] of Object.entries(pattern.groups)) {
                if (typeof groupIndex === 'number' && match[groupIndex]) {
                  entities[entityName] = match[groupIndex];
                }
              }
            }

            // Apply defaults
            if (intent.entities) {
              for (const [entityName, entityDef] of Object.entries(intent.entities)) {
                if (entities[entityName] === undefined && entityDef.default !== undefined) {
                  entities[entityName] = entityDef.default;
                }
              }
            }

            if (!bestMatch || confidence > bestMatch.confidence) {
              bestMatch = {
                intent,
                confidence,
                tier: '2',
                entities,
                reasoning: `Pattern match: ${pattern.regex}`
              };
            }
          }
        } catch (e) {
          this.logger.warn(`Invalid regex in intent ${intent.id}: ${pattern.regex}`);
        }
      }
    }

    return bestMatch;
  }

  /**
   * Tier 3: Semantic LLM classification using Claude Structured Outputs
   * Single LLM call for intent classification - much cheaper than ReAct
   */
  async detectTier3(input, context) {
    try {
      const classifier = getSemanticIntentClassifier();
      const classification = await classifier.classify(input, context);

      // If no match or low confidence, signal to use ReAct
      if (!classification.matchedIntent || classification.confidence < 0.7) {
        return {
          fallbackToReAct: true,
          reasoning: classification.reasoning || 'Low confidence classification'
        };
      }

      // Look up the matched intent definition
      const matchedIntent = this.configLoader.getIntent(classification.matchedIntent);
      if (!matchedIntent) {
        this.logger.warn(`Semantic classifier returned unknown intent: ${classification.matchedIntent}`);
        return {
          fallbackToReAct: true,
          reasoning: `Unknown intent: ${classification.matchedIntent}`
        };
      }

      // Map extracted entities from classifier schema to recipe inputs
      const entities = {};
      if (classification.extractedObject) {
        entities.object = classification.extractedObject;
      }
      if (classification.extractedField) {
        entities.field = classification.extractedField;
      }
      // Also support legacy extractedEntities format
      if (classification.extractedEntities) {
        Object.assign(entities, classification.extractedEntities);
      }

      return {
        intent: matchedIntent,
        confidence: classification.confidence,
        tier: '3',
        entities,
        reasoning: classification.reasoning,
        fallbackToReAct: classification.fallbackToReAct
      };
    } catch (error) {
      this.logger.error('Tier 3 semantic classification failed:', error);
      return {
        fallbackToReAct: true,
        reasoning: `Classification error: ${error.message}`
      };
    }
  }

  /**
   * Extract entities using LLM when pattern extraction is insufficient
   */
  async extractEntities(input, intent, context) {
    const entities = {};

    if (!intent.entities || !context.llmService) return entities;

    const llmEntities = Object.entries(intent.entities)
      .filter(([_, def]) => def.extractFrom === 'llm');

    if (llmEntities.length === 0) return entities;

    try {
      const entityDefs = llmEntities.map(([name, def]) => ({
        name,
        type: def.type,
        required: def.required,
        description: name
      }));

      const response = await context.llmService.invoke({
        systemPrompt: `Extract the following entities from the user query:\n${JSON.stringify(entityDefs, null, 2)}\n\nReturn a JSON object with entity names as keys.`,
        userPrompt: input,
        temperature: 0.1
      });

      const extracted = typeof response === 'string' ? JSON.parse(response) : response;
      Object.assign(entities, extracted);
    } catch (error) {
      this.logger.error('Entity extraction failed:', error);
    }

    return entities;
  }
}

// Singleton
let instance = null;

export function getIntentDetector() {
  if (!instance) {
    instance = new IntentDetector();
  }
  return instance;
}
