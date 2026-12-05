/**
 * Recipe Management Tools for Claude Admin Agent
 *
 * Manage and execute analysis recipes (flow-optimizer, apex-analyzer, technical-debt, etc.)
 */

import fs from 'fs/promises';
import path from 'path';

export const recipeManagementTools = [
  {
    name: 'list_recipes',
    description: 'List all available analysis recipes, optionally filtered by app (flow-optimizer, apex-analyzer, technical-debt, execution-explorer, mulesoft).',
    input_schema: {
      type: 'object',
      properties: {
        app: {
          type: 'string',
          enum: ['flow-optimizer', 'apex-analyzer', 'technical-debt', 'execution-explorer', 'mulesoft', 'all'],
          description: 'Filter by app name. Default is "all".',
          default: 'all'
        },
        includeDetails: {
          type: 'boolean',
          description: 'Include recipe descriptions and input requirements',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const recipesBaseDir = './src/services/metadata-analytics/config/apps';
        const recipes = [];

        // Get list of apps
        let apps;
        if (input.app && input.app !== 'all') {
          apps = [input.app];
        } else {
          try {
            const entries = await fs.readdir(recipesBaseDir, { withFileTypes: true });
            apps = entries.filter(e => e.isDirectory()).map(e => e.name);
          } catch (error) {
            return { success: false, error: `Cannot read apps directory: ${error.message}` };
          }
        }

        // Scan each app's recipes folder
        for (const app of apps) {
          const recipesDir = path.join(recipesBaseDir, app, 'recipes');

          try {
            const files = await fs.readdir(recipesDir);
            const recipeFiles = files.filter(f => f.endsWith('.recipe.json'));

            for (const file of recipeFiles) {
              const recipeId = file.replace('.recipe.json', '');

              if (input.includeDetails) {
                try {
                  const content = await fs.readFile(path.join(recipesDir, file), 'utf-8');
                  const recipe = JSON.parse(content);
                  recipes.push({
                    id: recipeId,
                    app: app,
                    name: recipe.name || recipeId,
                    description: recipe.description || '',
                    version: recipe.version || '1.0.0',
                    input: recipe.input || {},
                    stepCount: recipe.steps?.length || 0,
                    cacheable: recipe.cacheable || false
                  });
                } catch (parseError) {
                  recipes.push({
                    id: recipeId,
                    app: app,
                    error: `Failed to parse: ${parseError.message}`
                  });
                }
              } else {
                recipes.push({
                  id: recipeId,
                  app: app
                });
              }
            }
          } catch (error) {
            // App might not have recipes folder
            continue;
          }
        }

        // Group by app
        const byApp = {};
        for (const recipe of recipes) {
          if (!byApp[recipe.app]) byApp[recipe.app] = [];
          byApp[recipe.app].push(recipe);
        }

        return {
          success: true,
          totalRecipes: recipes.length,
          apps: Object.keys(byApp),
          byApp: byApp,
          recipes: recipes
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'get_recipe',
    description: 'Get detailed information about a specific recipe including its steps, inputs, and output configuration.',
    input_schema: {
      type: 'object',
      properties: {
        recipeId: {
          type: 'string',
          description: 'Recipe ID (e.g., "flow-complexity", "apex-risks")'
        },
        app: {
          type: 'string',
          description: 'App containing the recipe (e.g., "flow-optimizer")'
        }
      },
      required: ['recipeId']
    },
    handler: async (orchestrator, input) => {
      try {
        const recipesBaseDir = './src/services/metadata-analytics/config/apps';
        let recipePath = null;

        // If app specified, look directly
        if (input.app) {
          recipePath = path.join(recipesBaseDir, input.app, 'recipes', `${input.recipeId}.recipe.json`);
        } else {
          // Search all apps for the recipe
          const entries = await fs.readdir(recipesBaseDir, { withFileTypes: true });
          const apps = entries.filter(e => e.isDirectory()).map(e => e.name);

          for (const app of apps) {
            const testPath = path.join(recipesBaseDir, app, 'recipes', `${input.recipeId}.recipe.json`);
            try {
              await fs.access(testPath);
              recipePath = testPath;
              break;
            } catch {
              continue;
            }
          }
        }

        if (!recipePath) {
          return {
            success: false,
            error: `Recipe not found: ${input.recipeId}`
          };
        }

        const content = await fs.readFile(recipePath, 'utf-8');
        const recipe = JSON.parse(content);

        return {
          success: true,
          recipe: {
            id: recipe.id || input.recipeId,
            name: recipe.name,
            description: recipe.description,
            version: recipe.version,
            input: recipe.input,
            steps: recipe.steps?.map(s => ({
              id: s.id,
              step: s.step,
              dependsOn: s.dependsOn,
              parallel: s.parallel,
              cache: s.cache ? true : false
            })),
            output: recipe.output,
            cacheable: recipe.cacheable,
            ttl: recipe.ttl
          },
          path: recipePath
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'run_recipe',
    description: 'Execute an analysis recipe for an organization. Returns the recipe execution results.',
    input_schema: {
      type: 'object',
      properties: {
        recipeId: {
          type: 'string',
          description: 'Recipe ID to execute (e.g., "flow-complexity", "apex-risks")'
        },
        orgId: {
          type: 'string',
          description: 'Organization ID to run the recipe against'
        },
        params: {
          type: 'object',
          description: 'Additional parameters required by the recipe (e.g., objectName, flowName)'
        },
        skipCache: {
          type: 'boolean',
          description: 'Skip cache and force fresh execution',
          default: false
        }
      },
      required: ['recipeId', 'orgId']
    },
    handler: async (orchestrator, input) => {
      try {
        // Get the recipe executor from orchestrator
        const recipeExecutor = orchestrator.services?.get('recipeExecutor') ||
                              orchestrator.recipeExecutor;

        if (!recipeExecutor) {
          return {
            success: false,
            error: 'Recipe executor service not available',
            suggestion: 'Ensure the metadata-analytics services are initialized'
          };
        }

        orchestrator.logger.info(`Executing recipe ${input.recipeId} for org ${input.orgId}`);
        const startTime = Date.now();

        // Build execution context
        const context = {
          orgId: input.orgId,
          ...input.params,
          skipCache: input.skipCache
        };

        // Execute the recipe
        const result = await recipeExecutor.execute(input.recipeId, context);
        const duration = Date.now() - startTime;

        // Log to audit
        try {
          await orchestrator.adminAgent?.auditLogger?.log({
            action: 'run_recipe',
            actor: 'claude-admin-agent',
            resource: input.recipeId,
            resourceType: 'recipe',
            operation: 'execute',
            details: {
              orgId: input.orgId,
              params: input.params,
              duration: duration,
              success: result?.success !== false
            },
            timestamp: new Date().toISOString()
          });
        } catch (auditError) {
          // Don't fail if audit logging fails
        }

        return {
          success: true,
          recipeId: input.recipeId,
          orgId: input.orgId,
          duration: `${duration}ms`,
          result: result
        };

      } catch (error) {
        orchestrator.logger.error(`Recipe execution failed: ${error.message}`);
        return {
          success: false,
          error: error.message,
          recipeId: input.recipeId,
          orgId: input.orgId
        };
      }
    }
  },

  {
    name: 'get_recipe_history',
    description: 'Get execution history for recipes, optionally filtered by recipe ID or organization.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Filter by organization ID'
        },
        recipeId: {
          type: 'string',
          description: 'Filter by recipe ID'
        },
        limit: {
          type: 'number',
          description: 'Maximum number of records to return',
          default: 20
        },
        status: {
          type: 'string',
          enum: ['success', 'error', 'all'],
          description: 'Filter by execution status',
          default: 'all'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        // Check if audit log collection exists
        const auditCollection = db.collection('admin_audit_log');
        const exists = await auditCollection.exists();

        if (!exists) {
          return {
            success: true,
            message: 'No recipe execution history available yet',
            executions: [],
            count: 0
          };
        }

        // Build query
        let filters = ["a.action == 'run_recipe'"];
        let bindVars = {};

        if (input.orgId) {
          filters.push('a.details.orgId == @orgId');
          bindVars.orgId = input.orgId;
        }

        if (input.recipeId) {
          filters.push('a.resource == @recipeId');
          bindVars.recipeId = input.recipeId;
        }

        if (input.status && input.status !== 'all') {
          filters.push('a.details.success == @success');
          bindVars.success = input.status === 'success';
        }

        const limit = input.limit || 20;
        const query = `
          FOR a IN admin_audit_log
            FILTER ${filters.join(' AND ')}
            SORT a.timestamp DESC
            LIMIT ${limit}
            RETURN {
              recipeId: a.resource,
              orgId: a.details.orgId,
              timestamp: a.timestamp,
              duration: a.details.duration,
              success: a.details.success,
              params: a.details.params
            }
        `;

        const cursor = await db.query(query, bindVars);
        const executions = await cursor.all();

        return {
          success: true,
          count: executions.length,
          executions: executions
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'validate_recipe',
    description: 'Validate a recipe configuration without executing it. Checks for syntax errors, missing dependencies, and schema issues.',
    input_schema: {
      type: 'object',
      properties: {
        recipeId: {
          type: 'string',
          description: 'Recipe ID to validate'
        },
        app: {
          type: 'string',
          description: 'App containing the recipe'
        }
      },
      required: ['recipeId']
    },
    handler: async (orchestrator, input) => {
      try {
        const recipesBaseDir = './src/services/metadata-analytics/config/apps';
        let recipePath = null;
        let foundApp = null;

        // Find the recipe
        if (input.app) {
          recipePath = path.join(recipesBaseDir, input.app, 'recipes', `${input.recipeId}.recipe.json`);
          foundApp = input.app;
        } else {
          const entries = await fs.readdir(recipesBaseDir, { withFileTypes: true });
          const apps = entries.filter(e => e.isDirectory()).map(e => e.name);

          for (const app of apps) {
            const testPath = path.join(recipesBaseDir, app, 'recipes', `${input.recipeId}.recipe.json`);
            try {
              await fs.access(testPath);
              recipePath = testPath;
              foundApp = app;
              break;
            } catch {
              continue;
            }
          }
        }

        if (!recipePath) {
          return {
            success: false,
            valid: false,
            error: `Recipe not found: ${input.recipeId}`
          };
        }

        const content = await fs.readFile(recipePath, 'utf-8');
        let recipe;

        // Check JSON syntax
        try {
          recipe = JSON.parse(content);
        } catch (parseError) {
          return {
            success: true,
            valid: false,
            errors: [{
              type: 'syntax',
              message: `Invalid JSON: ${parseError.message}`
            }]
          };
        }

        const errors = [];
        const warnings = [];

        // Validate required fields
        if (!recipe.id && !recipe.name) {
          warnings.push({ type: 'missing_field', message: 'Recipe should have id or name' });
        }

        if (!recipe.steps || !Array.isArray(recipe.steps)) {
          errors.push({ type: 'missing_field', message: 'Recipe must have steps array' });
        } else {
          // Validate steps
          const stepIds = new Set();
          for (let i = 0; i < recipe.steps.length; i++) {
            const step = recipe.steps[i];

            if (!step.id) {
              errors.push({ type: 'invalid_step', message: `Step ${i} missing id` });
            } else if (stepIds.has(step.id)) {
              errors.push({ type: 'duplicate_id', message: `Duplicate step id: ${step.id}` });
            } else {
              stepIds.add(step.id);
            }

            if (!step.step) {
              errors.push({ type: 'invalid_step', message: `Step ${step.id || i} missing step type` });
            }

            // Check dependencies reference valid steps
            if (step.dependsOn) {
              const deps = Array.isArray(step.dependsOn) ? step.dependsOn : [step.dependsOn];
              for (const dep of deps) {
                if (!stepIds.has(dep)) {
                  errors.push({
                    type: 'invalid_dependency',
                    message: `Step ${step.id} depends on unknown step: ${dep}`
                  });
                }
              }
            }
          }
        }

        // Validate input schema
        if (recipe.input) {
          if (recipe.input.required && !Array.isArray(recipe.input.required)) {
            errors.push({ type: 'invalid_schema', message: 'input.required must be an array' });
          }
        }

        // Validate output
        if (!recipe.output) {
          warnings.push({ type: 'missing_field', message: 'Recipe should have output configuration' });
        }

        return {
          success: true,
          valid: errors.length === 0,
          recipeId: input.recipeId,
          app: foundApp,
          errors: errors,
          warnings: warnings,
          stats: {
            stepCount: recipe.steps?.length || 0,
            hasCache: recipe.cacheable || false,
            hasUiConfig: !!recipe.output?.uiConfig
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  }
];

export default recipeManagementTools;
