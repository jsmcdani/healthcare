/**
 * AppLoader - Loads scoped app configurations (intents, recipes, motif)
 * Each app has its own isolated NLS scope
 */

import { Logger } from '../../utils/logger.js';
import { getIntentModeRouter } from './runtime/IntentModeRouter.js';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class AppLoader {
  constructor() {
    this.logger = new Logger('AppLoader');
    this.apps = new Map();
    this.appsDir = path.join(__dirname, 'config', 'apps');
  }

  /**
   * Load all available apps
   */
  async loadAllApps() {
    try {
      const appDirs = await fs.readdir(this.appsDir);

      for (const appId of appDirs) {
        const appPath = path.join(this.appsDir, appId);
        const stat = await fs.stat(appPath);

        if (stat.isDirectory()) {
          await this.loadApp(appId);
        }
      }

      this.logger.info(`Loaded ${this.apps.size} apps`, {
        apps: Array.from(this.apps.keys())
      });

      return this.apps;
    } catch (error) {
      this.logger.error('Failed to load apps', { error: error.message });
      return this.apps;
    }
  }

  /**
   * Load a specific app by ID
   */
  async loadApp(appId) {
    const appPath = path.join(this.appsDir, appId);

    try {
      const app = {
        id: appId,
        motif: null,
        intents: null,
        recipes: new Map()
      };

      // Load motif.json
      try {
        const motifPath = path.join(appPath, 'motif.json');
        const motifContent = await fs.readFile(motifPath, 'utf-8');
        app.motif = JSON.parse(motifContent);
      } catch (e) {
        this.logger.warn(`No motif.json for app ${appId}`);
      }

      // Load intents.json
      try {
        const intentsPath = path.join(appPath, 'intents.json');
        const intentsContent = await fs.readFile(intentsPath, 'utf-8');
        app.intents = JSON.parse(intentsContent);

        // Register any modeRecipes with IntentModeRouter for intent mode routing
        if (app.intents) {
          const intentModeRouter = getIntentModeRouter();
          intentModeRouter.loadAppModeOverrides(appId, app.intents);
        }
      } catch (e) {
        this.logger.warn(`No intents.json for app ${appId}`);
      }

      // Load recipes
      const recipesPath = path.join(appPath, 'recipes');
      try {
        const recipeFiles = await fs.readdir(recipesPath);

        for (const file of recipeFiles) {
          if (file.endsWith('.recipe.json')) {
            const recipePath = path.join(recipesPath, file);
            const recipeContent = await fs.readFile(recipePath, 'utf-8');
            const recipe = JSON.parse(recipeContent);
            app.recipes.set(recipe.id, recipe);
          }
        }
      } catch (e) {
        this.logger.warn(`No recipes directory for app ${appId}`);
      }

      this.apps.set(appId, app);
      this.logger.info(`Loaded app: ${appId}`, {
        hasMotif: !!app.motif,
        intentCount: app.intents?.intents?.length || 0,
        recipeCount: app.recipes.size
      });

      return app;
    } catch (error) {
      this.logger.error(`Failed to load app ${appId}`, { error: error.message });
      return null;
    }
  }

  /**
   * Get an app by ID
   */
  getApp(appId) {
    return this.apps.get(appId);
  }

  /**
   * Get all loaded apps
   */
  getAllApps() {
    return this.apps;
  }

  /**
   * Check if an app exists
   */
  hasApp(appId) {
    return this.apps.has(appId);
  }

  /**
   * Get app motif
   */
  getMotif(appId) {
    const app = this.apps.get(appId);
    return app?.motif || null;
  }

  /**
   * Get app intents
   */
  getIntents(appId) {
    const app = this.apps.get(appId);
    return app?.intents || null;
  }

  /**
   * Get a specific recipe from an app
   */
  getRecipe(appId, recipeId) {
    const app = this.apps.get(appId);
    return app?.recipes?.get(recipeId) || null;
  }

  /**
   * List available app IDs
   */
  listApps() {
    return Array.from(this.apps.keys());
  }
}

// Singleton instance
let appLoaderInstance = null;

export function getAppLoader() {
  if (!appLoaderInstance) {
    appLoaderInstance = new AppLoader();
  }
  return appLoaderInstance;
}

export default AppLoader;
