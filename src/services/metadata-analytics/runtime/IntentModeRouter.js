/**
 * IntentModeRouter - Routes intents to mode-specific recipes
 *
 * This router sits BETWEEN intent detection and recipe execution:
 * Query → IntentDetector → IntentModeRouter → RecipeExecutor
 *
 * Intent Mode classifies how an org is partitioned within a customer:
 * - 'default': Standard single-org or homogeneous customer
 * - 'homogeneous': Split by region (same domain, cross-org patterns)
 * - 'heterogeneous': Split by business domain (different KPIs)
 * - 'acquisition': Acquired company (legacy handling)
 *
 * The router selects the appropriate recipe based on:
 * 1. Intent's modeRecipes (if defined)
 * 2. Registered mode overrides
 * 3. Default recipe from intent definition
 */

import { Logger } from '../../../utils/logger.js';
import { getConfigLoader } from './ConfigLoader.js';

export class IntentModeRouter {
  constructor() {
    this.logger = new Logger('IntentModeRouter');
    this.configLoader = getConfigLoader();

    // Mode overrides: Map<"intentId:mode", recipeId>
    this.modeOverrides = new Map();

    // App-specific overrides: Map<"appId:intentId:mode", recipeId>
    this.appModeOverrides = new Map();

    // Cache layer references (initialized lazily)
    this.intentModeCache = null;
    this.crossOrgCache = null;
  }

  /**
   * Initialize cache layer references
   */
  async initializeCaches(orchestrator) {
    if (this.intentModeCache) return;

    try {
      const { IntentModeCache } = await import('../../../services/IntentModeCache.js');
      this.intentModeCache = new IntentModeCache(orchestrator);
      await this.intentModeCache.initialize();

      const { CrossOrgIndexCache } = await import('../../../services/CrossOrgIndexCache.js');
      this.crossOrgCache = new CrossOrgIndexCache(orchestrator);
      await this.crossOrgCache.initialize();

      this.logger.info('Cache layers initialized');
    } catch (error) {
      this.logger.warn(`Cache layer initialization failed: ${error.message}`);
    }
  }

  /**
   * Route an intent to the appropriate recipe based on org's intent mode
   *
   * @param {Object} intent - The detected intent
   * @param {Object} context - Routing context { orgId, orchestrator, appId, customerId }
   * @returns {Object} { intent, recipe, intentMode, overridden, crossOrgData }
   */
  async routeIntent(intent, context) {
    const { orgId, orchestrator, appId, customerId } = context;

    if (!intent) {
      throw new Error('Intent is required for routing');
    }

    // Initialize cache layers if orchestrator available
    if (orchestrator && !this.intentModeCache) {
      await this.initializeCaches(orchestrator);
    }

    // Get org's intent mode from registry
    let intentMode = 'default';
    if (orchestrator?.orgRegistry) {
      try {
        intentMode = await orchestrator.orgRegistry.getOrgIntentMode(orgId);
      } catch (error) {
        this.logger.warn(`Failed to get intent mode for org ${orgId}, using default:`, error.message);
      }
    }

    // Try to find mode-specific recipe in this order:
    // 1. Intent's modeRecipes definition
    // 2. IntentModeCache recipe overrides (Layer 2)
    // 3. App-specific override
    // 4. Global override
    // 5. Default recipe

    let recipeId = null;
    let overridden = false;
    let crossOrgData = null;

    // 1. Check intent's modeRecipes
    if (intent.modeRecipes && intent.modeRecipes[intentMode]) {
      recipeId = intent.modeRecipes[intentMode];
      overridden = true;
      this.logger.debug(`Found modeRecipe for ${intent.id}:${intentMode} → ${recipeId}`);
    }

    // 2. Check IntentModeCache for recipe overrides (Layer 2)
    if (!recipeId && customerId && this.intentModeCache) {
      try {
        const cacheOverrides = await this.intentModeCache.getRecipeOverrides(customerId, intentMode);
        if (cacheOverrides?.recipeOverrides?.[intent.id]) {
          recipeId = cacheOverrides.recipeOverrides[intent.id];
          overridden = true;
          this.logger.debug(`Found cache override for ${intent.id}:${intentMode} → ${recipeId}`);
        }
      } catch (error) {
        this.logger.warn(`Failed to get cache overrides: ${error.message}`);
      }
    }

    // 3. Check app-specific override
    if (!recipeId && appId) {
      const appOverride = this.getAppModeOverride(appId, intent.id, intentMode);
      if (appOverride) {
        recipeId = appOverride;
        overridden = true;
        this.logger.debug(`Found app override for ${appId}:${intent.id}:${intentMode} → ${recipeId}`);
      }
    }

    // 4. Check global override
    if (!recipeId) {
      const globalOverride = this.getModeOverride(intent.id, intentMode);
      if (globalOverride) {
        recipeId = globalOverride;
        overridden = true;
        this.logger.debug(`Found global override for ${intent.id}:${intentMode} → ${recipeId}`);
      }
    }

    // 5. Fall back to default recipe
    if (!recipeId) {
      recipeId = intent.recipe;
    }

    // For cross-org intents, load cross-org data from Layer 1
    if (intent.crossOrg && customerId && this.crossOrgCache) {
      try {
        if (intentMode === 'homogeneous') {
          crossOrgData = {
            objectIndex: await this.crossOrgCache.getObjectIndex(customerId),
            patterns: await this.crossOrgCache.getPatterns(customerId)
          };
        } else if (intent.dataType) {
          // Load specific data type requested by intent
          const dataMethod = `get${intent.dataType.charAt(0).toUpperCase() + intent.dataType.slice(1)}`;
          if (typeof this.crossOrgCache[dataMethod] === 'function') {
            crossOrgData = await this.crossOrgCache[dataMethod](customerId);
          }
        }
        this.logger.debug(`Loaded cross-org data for ${intent.id}`, { hasCrossOrgData: !!crossOrgData });
      } catch (error) {
        this.logger.warn(`Failed to load cross-org data: ${error.message}`);
      }
    }

    // Load the recipe
    const recipe = this.configLoader.getRecipe(recipeId);

    if (!recipe) {
      this.logger.warn(`Recipe not found: ${recipeId} for intent ${intent.id}`);
      return {
        intent,
        recipe: null,
        recipeId,
        intentMode,
        overridden,
        crossOrgData,
        error: `Recipe not found: ${recipeId}`
      };
    }

    if (overridden) {
      this.logger.info(`Routed ${intent.id} to mode-specific recipe: ${recipeId}`, {
        intentMode,
        orgId,
        overridden
      });
    }

    return {
      intent,
      recipe,
      recipeId,
      intentMode,
      overridden,
      crossOrgData
    };
  }

  /**
   * Get mode-specific recipe override (global)
   * @param {string} intentId - Intent ID
   * @param {string} intentMode - Intent mode
   * @returns {string|null} Recipe ID or null
   */
  getModeOverride(intentId, intentMode) {
    if (intentMode === 'default') {
      return null; // No override needed for default mode
    }
    const modeKey = `${intentId}:${intentMode}`;
    return this.modeOverrides.get(modeKey) || null;
  }

  /**
   * Get app-specific mode override
   * @param {string} appId - App ID
   * @param {string} intentId - Intent ID
   * @param {string} intentMode - Intent mode
   * @returns {string|null} Recipe ID or null
   */
  getAppModeOverride(appId, intentId, intentMode) {
    if (intentMode === 'default') {
      return null;
    }
    const modeKey = `${appId}:${intentId}:${intentMode}`;
    return this.appModeOverrides.get(modeKey) || null;
  }

  /**
   * Register a global mode override
   * Called by ISV apps or configuration to specify mode-specific recipes
   *
   * @param {string} intentId - Intent ID (e.g., 'td:summary')
   * @param {string} intentMode - Intent mode (e.g., 'acquisition')
   * @param {string} recipeId - Recipe ID to use (e.g., 'td:summary-legacy')
   */
  registerModeOverride(intentId, intentMode, recipeId) {
    const modeKey = `${intentId}:${intentMode}`;
    this.modeOverrides.set(modeKey, recipeId);
    this.logger.info(`Registered global mode override: ${modeKey} → ${recipeId}`);
  }

  /**
   * Register an app-specific mode override
   *
   * @param {string} appId - App ID
   * @param {string} intentId - Intent ID
   * @param {string} intentMode - Intent mode
   * @param {string} recipeId - Recipe ID to use
   */
  registerAppModeOverride(appId, intentId, intentMode, recipeId) {
    const modeKey = `${appId}:${intentId}:${intentMode}`;
    this.appModeOverrides.set(modeKey, recipeId);
    this.logger.info(`Registered app mode override: ${modeKey} → ${recipeId}`);
  }

  /**
   * Load mode overrides from an app's intents.json
   * Extracts modeRecipes from each intent and registers them
   *
   * @param {string} appId - App ID
   * @param {Object} appIntents - App's intents configuration
   */
  loadAppModeOverrides(appId, appIntents) {
    if (!appIntents?.intents) return;

    let overrideCount = 0;

    for (const intent of appIntents.intents) {
      if (intent.modeRecipes) {
        for (const [mode, recipeId] of Object.entries(intent.modeRecipes)) {
          this.registerAppModeOverride(appId, intent.id, mode, recipeId);
          overrideCount++;
        }
      }
    }

    if (overrideCount > 0) {
      this.logger.info(`Loaded ${overrideCount} mode overrides for app ${appId}`);
    }
  }

  /**
   * Load global mode overrides from configuration
   * @param {Object} config - Mode overrides configuration
   */
  loadGlobalModeOverrides(config) {
    if (!config?.overrides) return;

    for (const override of config.overrides) {
      if (override.intentId && override.intentMode && override.recipeId) {
        this.registerModeOverride(override.intentId, override.intentMode, override.recipeId);
      }
    }

    this.logger.info(`Loaded ${config.overrides.length} global mode overrides`);
  }

  /**
   * Clear all overrides (useful for testing)
   */
  clearOverrides() {
    this.modeOverrides.clear();
    this.appModeOverrides.clear();
    this.logger.debug('Cleared all mode overrides');
  }

  /**
   * Get all registered overrides (for debugging/admin)
   * @returns {Object} { global: [...], app: [...] }
   */
  getAllOverrides() {
    const global = [];
    for (const [key, recipeId] of this.modeOverrides) {
      const [intentId, intentMode] = key.split(':');
      global.push({ intentId, intentMode, recipeId });
    }

    const app = [];
    for (const [key, recipeId] of this.appModeOverrides) {
      const parts = key.split(':');
      const appId = parts[0];
      const intentId = parts.slice(1, -1).join(':');
      const intentMode = parts[parts.length - 1];
      app.push({ appId, intentId, intentMode, recipeId });
    }

    return { global, app };
  }
}

// Singleton instance
let instance = null;

export function getIntentModeRouter() {
  if (!instance) {
    instance = new IntentModeRouter();
  }
  return instance;
}

export default IntentModeRouter;
