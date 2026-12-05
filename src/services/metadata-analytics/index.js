/**
 * Metadata Analytics Module
 *
 * A data-driven, intent-based analytics system for Salesforce metadata.
 *
 * Architecture:
 * - Intents: NL patterns mapped to recipes (config/intents.json)
 * - Recipes: Declarative step sequences (config/recipes/*.recipe.json)
 * - Steps: Atomic operations (config/steps.json)
 * - Runtime: Intent detection, recipe execution, step running
 *
 * Usage:
 * ```javascript
 * import { getMetadataAnalytics } from './services/metadata-analytics/index.js';
 *
 * const analytics = getMetadataAnalytics();
 * await analytics.initialize({
 *   orchestrator: servientOrchestrator,
 *   cache: cacheManager,
 *   llmService: llmService
 * });
 *
 * const response = await analytics.processQuery({
 *   query: "show me field sprawl",
 *   orgId: "<your-org-id>"
 * });
 * ```
 */

// Main facade
export {
  MetadataAnalyticsFacade,
  getMetadataAnalytics
} from './MetadataAnalyticsFacade.js';

// Runtime components
export {
  ConfigLoader,
  getConfigLoader,
  IntentDetector,
  getIntentDetector,
  RecipeExecutor,
  getRecipeExecutor,
  StepRunner,
  getStepRunner
} from './runtime/index.js';

// Schemas
export * from './schemas/index.js';
