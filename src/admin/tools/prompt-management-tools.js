/**
 * Prompt Management Tools for Claude Admin Agent
 *
 * Intelligent prompt template management with versioning and testing
 */

export const promptManagementTools = [
  {
    name: 'list_prompts',
    description: 'List all prompt templates in the system with their versions and status. Can filter by service name or task.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Filter by service name (e.g., "WorkflowPrefilterService")'
        },
        taskName: {
          type: 'string',
          description: 'Filter by task name (e.g., "analyze_workflows")'
        },
        status: {
          type: 'string',
          enum: ['active', 'draft', 'archived'],
          description: 'Filter by prompt status'
        },
        includeArchived: {
          type: 'boolean',
          description: 'Include archived prompts in results',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const store = orchestrator.arango;

        // Build query
        const filters = [];
        const bindVars = {};

        if (input.serviceName) {
          filters.push('prompt.serviceName == @serviceName');
          bindVars.serviceName = input.serviceName;
        }

        if (input.taskName) {
          filters.push('prompt.taskName == @taskName');
          bindVars.taskName = input.taskName;
        }

        if (input.status) {
          filters.push('prompt.status == @status');
          bindVars.status = input.status;
        } else if (!input.includeArchived) {
          filters.push('prompt.status != "archived"');
        }

        const filterClause = filters.length > 0
          ? `FILTER ${filters.join(' AND ')}`
          : '';

        const query = `
          FOR prompt IN admin_prompts
            ${filterClause}
            SORT prompt.serviceName, prompt.taskName, prompt.version DESC
            RETURN {
              id: prompt._key,
              serviceName: prompt.serviceName,
              taskName: prompt.taskName,
              version: prompt.version,
              status: prompt.status,
              description: prompt.description,
              createdAt: prompt.createdAt,
              updatedAt: prompt.updatedAt,
              createdBy: prompt.createdBy
            }
        `;

        const cursor = await store.db.query(query, bindVars);
        const prompts = await cursor.all();

        // Group by service
        const byService = {};
        prompts.forEach(p => {
          if (!byService[p.serviceName]) {
            byService[p.serviceName] = [];
          }
          byService[p.serviceName].push(p);
        });

        return {
          success: true,
          prompts: prompts,
          count: prompts.length,
          byService: byService,
          summary: {
            totalPrompts: prompts.length,
            services: Object.keys(byService).length,
            statusBreakdown: {
              active: prompts.filter(p => p.status === 'active').length,
              draft: prompts.filter(p => p.status === 'draft').length,
              archived: prompts.filter(p => p.status === 'archived').length
            }
          }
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
    name: 'get_prompt',
    description: 'Get a specific prompt template with full content, metadata, and version history.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Service name (e.g., "WorkflowPrefilterService")'
        },
        taskName: {
          type: 'string',
          description: 'Task name (e.g., "analyze_workflows")'
        },
        version: {
          type: 'number',
          description: 'Specific version to retrieve (defaults to latest active)',
          default: null
        },
        includeHistory: {
          type: 'boolean',
          description: 'Include version history',
          default: false
        }
      },
      required: ['serviceName', 'taskName']
    },
    handler: async (orchestrator, input) => {
      try {
        const store = orchestrator.arango;

        // Get specific version or latest
        let query;
        let bindVars = {
          serviceName: input.serviceName,
          taskName: input.taskName
        };

        if (input.version !== null && input.version !== undefined) {
          query = `
            FOR prompt IN admin_prompts
              FILTER prompt.serviceName == @serviceName
              FILTER prompt.taskName == @taskName
              FILTER prompt.version == @version
              RETURN prompt
          `;
          bindVars.version = input.version;
        } else {
          query = `
            FOR prompt IN admin_prompts
              FILTER prompt.serviceName == @serviceName
              FILTER prompt.taskName == @taskName
              FILTER prompt.status == "active"
              SORT prompt.version DESC
              LIMIT 1
              RETURN prompt
          `;
        }

        const cursor = await store.db.query(query, bindVars);
        const prompts = await cursor.all();

        if (prompts.length === 0) {
          return {
            success: false,
            error: `Prompt not found: ${input.serviceName}.${input.taskName}` +
              (input.version ? ` v${input.version}` : '')
          };
        }

        const prompt = prompts[0];

        // Get version history if requested
        let history = [];
        if (input.includeHistory) {
          const historyQuery = `
            FOR prompt IN admin_prompts
              FILTER prompt.serviceName == @serviceName
              FILTER prompt.taskName == @taskName
              SORT prompt.version DESC
              RETURN {
                version: prompt.version,
                status: prompt.status,
                createdAt: prompt.createdAt,
                createdBy: prompt.createdBy,
                changeNotes: prompt.changeNotes
              }
          `;

          const historyCursor = await store.db.query(historyQuery, {
            serviceName: input.serviceName,
            taskName: input.taskName
          });
          history = await historyCursor.all();
        }

        return {
          success: true,
          prompt: {
            id: prompt._key,
            serviceName: prompt.serviceName,
            taskName: prompt.taskName,
            version: prompt.version,
            status: prompt.status,
            description: prompt.description,
            systemPrompt: prompt.systemPrompt,
            userPromptTemplate: prompt.userPromptTemplate,
            temperature: prompt.temperature,
            maxTokens: prompt.maxTokens,
            createdAt: prompt.createdAt,
            updatedAt: prompt.updatedAt,
            createdBy: prompt.createdBy,
            changeNotes: prompt.changeNotes
          },
          history: input.includeHistory ? history : null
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
    name: 'update_prompt',
    description: 'Update or create a new version of a prompt template. Creates a new version while preserving history.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Service name'
        },
        taskName: {
          type: 'string',
          description: 'Task name'
        },
        systemPrompt: {
          type: 'string',
          description: 'System prompt content (instructions for the LLM)'
        },
        userPromptTemplate: {
          type: 'string',
          description: 'User prompt template with placeholders (e.g., "{{workflowData}}")'
        },
        description: {
          type: 'string',
          description: 'Description of what this prompt does'
        },
        temperature: {
          type: 'number',
          description: 'LLM temperature (0-1)',
          minimum: 0,
          maximum: 1,
          default: 0.7
        },
        maxTokens: {
          type: 'number',
          description: 'Maximum tokens for LLM response',
          default: 2000
        },
        changeNotes: {
          type: 'string',
          description: 'Notes about what changed in this version'
        },
        status: {
          type: 'string',
          enum: ['active', 'draft'],
          description: 'Prompt status (new versions are draft by default)',
          default: 'draft'
        }
      },
      required: ['serviceName', 'taskName', 'systemPrompt', 'changeNotes']
    },
    handler: async (orchestrator, input) => {
      try {
        const store = orchestrator.arango;
        const collection = store.db.collection('admin_prompts');

        // Get latest version
        const query = `
          FOR prompt IN admin_prompts
            FILTER prompt.serviceName == @serviceName
            FILTER prompt.taskName == @taskName
            SORT prompt.version DESC
            LIMIT 1
            RETURN prompt.version
        `;

        const cursor = await store.db.query(query, {
          serviceName: input.serviceName,
          taskName: input.taskName
        });

        const versions = await cursor.all();
        const newVersion = versions.length > 0 ? versions[0] + 1 : 1;

        // Create new prompt version
        const promptDoc = {
          serviceName: input.serviceName,
          taskName: input.taskName,
          version: newVersion,
          status: input.status || 'draft',
          description: input.description || '',
          systemPrompt: input.systemPrompt,
          userPromptTemplate: input.userPromptTemplate || '',
          temperature: input.temperature !== undefined ? input.temperature : 0.7,
          maxTokens: input.maxTokens || 2000,
          changeNotes: input.changeNotes,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          createdBy: input._actor || 'claude-admin-agent'
        };

        const result = await collection.save(promptDoc);

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'update_prompt',
          actor: input._actor || 'claude-admin-agent',
          resource: `${input.serviceName}.${input.taskName}`,
          resourceType: 'prompt',
          operation: 'create',
          changes: {
            version: newVersion,
            status: promptDoc.status,
            changeNotes: input.changeNotes
          },
          status: 'success',
          metadata: { promptId: result._key }
        });

        return {
          success: true,
          message: `Created prompt version ${newVersion} for ${input.serviceName}.${input.taskName}`,
          prompt: {
            id: result._key,
            version: newVersion,
            status: promptDoc.status,
            serviceName: input.serviceName,
            taskName: input.taskName
          },
          nextSteps: promptDoc.status === 'draft'
            ? [
                'Test the prompt using test_prompt tool',
                'Activate the prompt using activate_prompt tool when ready'
              ]
            : [
                'Prompt is now active and will be used by the service'
              ]
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'update_prompt',
          actor: input._actor || 'claude-admin-agent',
          resource: `${input.serviceName}.${input.taskName}`,
          resourceType: 'prompt',
          operation: 'create',
          status: 'error',
          metadata: { error: error.message }
        });

        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'activate_prompt',
    description: 'Activate a draft prompt version, making it the active version for the service. Deactivates previous active version.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Service name'
        },
        taskName: {
          type: 'string',
          description: 'Task name'
        },
        version: {
          type: 'number',
          description: 'Version to activate'
        },
        confirm: {
          type: 'boolean',
          description: 'Required confirmation for activation',
          default: false
        }
      },
      required: ['serviceName', 'taskName', 'version', 'confirm']
    },
    handler: async (orchestrator, input) => {
      // Safety check
      if (!input.confirm) {
        return {
          success: false,
          error: 'Prompt activation requires explicit confirmation. Set confirm: true to proceed.',
          warning: 'This will activate a new prompt version and deactivate the current one.',
          impact: 'All services using this prompt will immediately use the new version.',
          action_required: 'Add confirm: true to activate the prompt'
        };
      }

      try {
        const store = orchestrator.arango;
        const collection = store.db.collection('admin_prompts');

        // Get the prompt to activate
        const query = `
          FOR prompt IN admin_prompts
            FILTER prompt.serviceName == @serviceName
            FILTER prompt.taskName == @taskName
            FILTER prompt.version == @version
            RETURN prompt
        `;

        const cursor = await store.db.query(query, {
          serviceName: input.serviceName,
          taskName: input.taskName,
          version: input.version
        });

        const prompts = await cursor.all();

        if (prompts.length === 0) {
          return {
            success: false,
            error: `Prompt not found: ${input.serviceName}.${input.taskName} v${input.version}`
          };
        }

        const prompt = prompts[0];

        if (prompt.status === 'active') {
          return {
            success: false,
            error: `Prompt v${input.version} is already active`
          };
        }

        // Deactivate all other versions
        await store.db.query(`
          FOR prompt IN admin_prompts
            FILTER prompt.serviceName == @serviceName
            FILTER prompt.taskName == @taskName
            FILTER prompt.status == "active"
            UPDATE prompt WITH { status: "archived", updatedAt: @now } IN admin_prompts
        `, {
          serviceName: input.serviceName,
          taskName: input.taskName,
          now: new Date().toISOString()
        });

        // Activate the specified version
        await collection.update(prompt._key, {
          status: 'active',
          updatedAt: new Date().toISOString(),
          activatedAt: new Date().toISOString(),
          activatedBy: input._actor || 'claude-admin-agent'
        });

        // Clear prompt cache in orchestrator (if using cached prompts)
        if (orchestrator.cache) {
          try {
            await orchestrator.cache.delete(`prompt:${input.serviceName}:${input.taskName}`);
          } catch (error) {
            // Cache miss is fine
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'activate_prompt',
          actor: input._actor || 'claude-admin-agent',
          resource: `${input.serviceName}.${input.taskName}`,
          resourceType: 'prompt',
          operation: 'update',
          changes: {
            version: input.version,
            status: { from: prompt.status, to: 'active' }
          },
          status: 'success'
        });

        return {
          success: true,
          message: `Activated prompt v${input.version} for ${input.serviceName}.${input.taskName}`,
          prompt: {
            serviceName: input.serviceName,
            taskName: input.taskName,
            version: input.version,
            status: 'active',
            activatedAt: new Date().toISOString()
          },
          impact: 'All services using this prompt will now use the new version',
          monitoring: 'Monitor service logs and error rates for any issues'
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'activate_prompt',
          actor: input._actor || 'claude-admin-agent',
          resource: `${input.serviceName}.${input.taskName}`,
          resourceType: 'prompt',
          operation: 'update',
          status: 'error',
          metadata: { error: error.message }
        });

        return {
          success: false,
          error: error.message
        };
      }
    }
  }
];

export default promptManagementTools;
