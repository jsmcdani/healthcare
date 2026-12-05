/**
 * ConfigLoader - Loads and validates JSON configuration files
 *
 * Loads intents.json, steps.json, and recipe files from config directory.
 * Provides type-safe access via schemas.
 */

import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { Logger } from '../../../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export class ConfigLoader {
  constructor() {
    this.logger = new Logger('ConfigLoader');
    this.intentsRegistry = null;
    this.stepsRegistry = null;
    this.recipesMap = new Map();
    this.loaded = false;
  }

  /**
   * Load all configuration files
   */
  async load() {
    if (this.loaded) return;

    const configDir = join(__dirname, '..', 'config');

    try {
      // Load intents.json
      const intentsPath = join(configDir, 'intents.json');
      const intentsRaw = JSON.parse(readFileSync(intentsPath, 'utf-8'));
      this.intentsRegistry = intentsRaw;
      this.logger.info(`Loaded ${intentsRaw.intents?.length || 0} intents`);

      // Load steps.json
      const stepsPath = join(configDir, 'steps.json');
      const stepsRaw = JSON.parse(readFileSync(stepsPath, 'utf-8'));
      this.stepsRegistry = stepsRaw;
      this.logger.info(`Loaded ${stepsRaw.steps?.length || 0} steps`);

      // Load all global recipe files
      const recipesDir = join(configDir, 'recipes');
      const recipeFiles = readdirSync(recipesDir).filter(f => f.endsWith('.recipe.json'));

      for (const file of recipeFiles) {
        const recipePath = join(recipesDir, file);
        const recipeRaw = JSON.parse(readFileSync(recipePath, 'utf-8'));
        this.recipesMap.set(recipeRaw.id, recipeRaw);
      }
      this.logger.info(`Loaded ${this.recipesMap.size} global recipes`);

      // Load app-specific intents and recipes from config/apps/*/
      const appsDir = join(configDir, 'apps');
      try {
        const appFolders = readdirSync(appsDir, { withFileTypes: true })
          .filter(d => d.isDirectory())
          .map(d => d.name);

        for (const appFolder of appFolders) {
          // Load app intents
          const appIntentsPath = join(appsDir, appFolder, 'intents.json');
          try {
            const appIntentsRaw = JSON.parse(readFileSync(appIntentsPath, 'utf-8'));
            if (appIntentsRaw.intents && Array.isArray(appIntentsRaw.intents)) {
              // Merge app intents into global registry
              for (const intent of appIntentsRaw.intents) {
                // Tag with source app for debugging
                intent._sourceApp = appFolder;
                this.intentsRegistry.intents.push(intent);
              }
              this.logger.debug(`Loaded ${appIntentsRaw.intents.length} intents from app '${appFolder}'`);
            }
          } catch (e) {
            // App may not have intents.json, that's ok
          }

          // Load app recipes
          const appRecipesDir = join(appsDir, appFolder, 'recipes');
          try {
            const appRecipeFiles = readdirSync(appRecipesDir).filter(f => f.endsWith('.recipe.json'));
            for (const file of appRecipeFiles) {
              const recipePath = join(appRecipesDir, file);
              const recipeRaw = JSON.parse(readFileSync(recipePath, 'utf-8'));
              this.recipesMap.set(recipeRaw.id, recipeRaw);
            }
            if (appRecipeFiles.length > 0) {
              this.logger.debug(`Loaded ${appRecipeFiles.length} recipes from app '${appFolder}'`);
            }
          } catch (e) {
            // App may not have a recipes directory, that's ok
          }
        }
      } catch (e) {
        // Apps directory may not exist, that's ok
      }
      this.logger.info(`Total intents loaded: ${this.intentsRegistry?.intents?.length || 0}`);
      this.logger.info(`Total recipes loaded: ${this.recipesMap.size}`);

      this.loaded = true;
    } catch (error) {
      this.logger.error('Failed to load config files:', error);
      throw error;
    }
  }

  /**
   * Get all intents
   */
  getIntents() {
    this.ensureLoaded();
    return this.intentsRegistry?.intents || [];
  }

  /**
   * Get intent by ID
   */
  getIntent(id) {
    this.ensureLoaded();
    return this.intentsRegistry?.intents?.find(i => i.id === id);
  }

  /**
   * Get intents by tier
   */
  getIntentsByTier(tier) {
    this.ensureLoaded();
    return this.intentsRegistry?.intents?.filter(i => i.tier === tier) || [];
  }

  /**
   * Get all recipes
   */
  getRecipes() {
    this.ensureLoaded();
    return Array.from(this.recipesMap.values());
  }

  /**
   * Get recipe by ID
   */
  getRecipe(id) {
    this.ensureLoaded();
    return this.recipesMap.get(id);
  }

  /**
   * Get step definition by ID
   * Supports both dot notation (analysis.search) and slash notation (analysis/search)
   */
  getStepDefinition(id) {
    this.ensureLoaded();
    // Normalize: convert dots to slashes for lookup
    const normalizedId = id.replace(/\./g, '/');
    return this.stepsRegistry?.steps?.find(s =>
      s.id === id || s.id === normalizedId
    );
  }

  /**
   * Get all step definitions
   */
  getStepDefinitions() {
    this.ensureLoaded();
    return this.stepsRegistry?.steps || [];
  }

  /**
   * Get steps by category
   */
  getStepsByCategory(category) {
    this.ensureLoaded();
    return this.stepsRegistry?.steps?.filter(s => s.category === category) || [];
  }

  /**
   * Validate that all recipe steps reference valid step definitions
   */
  validateRecipeSteps() {
    this.ensureLoaded();
    const errors = [];
    const validStepIds = new Set(this.stepsRegistry?.steps?.map(s => s.id) || []);

    for (const recipe of this.recipesMap.values()) {
      for (const step of recipe.steps || []) {
        if (step.step && !validStepIds.has(step.step)) {
          errors.push(`Recipe '${recipe.id}' references unknown step '${step.step}'`);
        }
        if (step.recipe && !this.recipesMap.has(step.recipe)) {
          errors.push(`Recipe '${recipe.id}' references unknown sub-recipe '${step.recipe}'`);
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Validate that all intents reference valid recipes
   * Also validates modeRecipes for intent mode routing
   */
  validateIntentRecipes() {
    this.ensureLoaded();
    const errors = [];
    const warnings = [];

    for (const intent of this.intentsRegistry?.intents || []) {
      // Validate default recipe
      if (!this.recipesMap.has(intent.recipe)) {
        errors.push(`Intent '${intent.id}' references unknown recipe '${intent.recipe}'`);
      }

      // Validate modeRecipes if defined (for intent mode routing)
      if (intent.modeRecipes) {
        for (const [mode, recipeId] of Object.entries(intent.modeRecipes)) {
          if (!this.recipesMap.has(recipeId)) {
            warnings.push(`Intent '${intent.id}' mode '${mode}' references unknown recipe '${recipeId}'`);
          }
        }
      }
    }

    if (warnings.length > 0) {
      this.logger.warn('Intent modeRecipes validation warnings:', warnings);
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  ensureLoaded() {
    if (!this.loaded) {
      throw new Error('ConfigLoader not loaded. Call load() first.');
    }
  }

  /**
   * Reload all configurations
   */
  async reload() {
    this.loaded = false;
    this.intentsRegistry = null;
    this.stepsRegistry = null;
    this.recipesMap.clear();
    await this.load();
  }
}

// Singleton instance
let instance = null;

export function getConfigLoader() {
  if (!instance) {
    instance = new ConfigLoader();
  }
  return instance;
}
