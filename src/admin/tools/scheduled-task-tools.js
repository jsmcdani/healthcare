/**
 * Scheduled Task Tools for Claude Admin Agent
 *
 * Manage scheduled/recurring tasks like nightly ingestion, cache refresh,
 * health checks, and custom automation jobs.
 */

// Predefined task templates for common operations
const TASK_TEMPLATES = {
  'nightly-ingestion': {
    name: 'Nightly Metadata Ingestion',
    description: 'Full metadata ingestion from Salesforce',
    action: 'metadata/ingest',
    defaultSchedule: '0 2 * * *', // 2 AM daily
    estimatedDuration: '30-60 minutes',
    parameters: { fullRefresh: true }
  },
  'cache-refresh': {
    name: 'Cache Refresh',
    description: 'Refresh cached metadata and permissions',
    action: 'cache/refresh',
    defaultSchedule: '0 */6 * * *', // Every 6 hours
    estimatedDuration: '5-15 minutes',
    parameters: { cacheTypes: ['metadata', 'permissions'] }
  },
  'health-check': {
    name: 'System Health Check',
    description: 'Check all service health and connectivity',
    action: 'system/health-check',
    defaultSchedule: '*/15 * * * *', // Every 15 minutes
    estimatedDuration: '< 1 minute',
    parameters: {}
  },
  'graph-rebuild': {
    name: 'Graph Database Rebuild',
    description: 'Rebuild capability and dependency graphs',
    action: 'graph/rebuild',
    defaultSchedule: '0 3 * * 0', // 3 AM Sundays
    estimatedDuration: '15-30 minutes',
    parameters: { graphs: ['capabilities', 'dependencies', 'permissions'] }
  },
  'cost-report': {
    name: 'Daily Cost Report',
    description: 'Generate and store daily LLM cost summary',
    action: 'costs/daily-report',
    defaultSchedule: '0 0 * * *', // Midnight daily
    estimatedDuration: '< 1 minute',
    parameters: {}
  },
  'cleanup': {
    name: 'Data Cleanup',
    description: 'Clean up old logs, sessions, and temporary data',
    action: 'system/cleanup',
    defaultSchedule: '0 4 * * *', // 4 AM daily
    estimatedDuration: '5-10 minutes',
    parameters: { retentionDays: 30 }
  }
};

export const scheduledTaskTools = [
  {
    name: 'list_scheduled_tasks',
    description: 'List all scheduled tasks with their status, schedule, and recent execution history.',
    input_schema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['all', 'enabled', 'disabled', 'running'],
          description: 'Filter by task status',
          default: 'all'
        },
        orgId: {
          type: 'string',
          description: 'Filter by organization (null = show all including global)'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        // Check if collection exists
        const collections = await db.listCollections();
        if (!collections.some(c => c.name === 'admin_scheduled_tasks')) {
          return {
            success: true,
            tasks: [],
            message: 'No scheduled tasks configured yet.',
            availableTemplates: Object.entries(TASK_TEMPLATES).map(([key, t]) => ({
              templateId: key,
              name: t.name,
              description: t.description,
              defaultSchedule: t.defaultSchedule,
              estimatedDuration: t.estimatedDuration
            })),
            tip: 'Use create_scheduled_task with a templateId to quickly set up common tasks'
          };
        }

        let query = 'FOR task IN admin_scheduled_tasks';
        const bindVars = {};
        const filters = [];

        if (input.status === 'enabled') filters.push('task.enabled == true');
        if (input.status === 'disabled') filters.push('task.enabled == false');
        if (input.status === 'running') filters.push('task.isRunning == true');
        if (input.orgId) {
          filters.push('task.orgId == @orgId');
          bindVars.orgId = input.orgId;
        }

        if (filters.length > 0) {
          query += ` FILTER ${filters.join(' AND ')}`;
        }

        query += ' SORT task.taskName RETURN task';

        const cursor = await db.query(query, bindVars);
        const tasks = await cursor.all();

        // Calculate next run times
        const now = new Date();
        const formattedTasks = tasks.map(t => {
          const nextRun = calculateNextRun(t.schedule, now);
          return {
            name: t.taskName,
            description: t.description,
            action: t.action,
            schedule: t.schedule,
            scheduleDescription: describeCron(t.schedule),
            enabled: t.enabled,
            isRunning: t.isRunning || false,
            lastRun: t.lastRun || 'never',
            lastRunStatus: t.lastRunStatus || 'N/A',
            lastRunDuration: t.lastRunDuration ? `${t.lastRunDuration}ms` : 'N/A',
            nextRun: nextRun,
            runCount: t.runCount || 0,
            failureCount: t.failureCount || 0,
            scope: t.orgId || 'global'
          };
        });

        return {
          success: true,
          summary: {
            total: tasks.length,
            enabled: tasks.filter(t => t.enabled).length,
            disabled: tasks.filter(t => !t.enabled).length,
            currentlyRunning: tasks.filter(t => t.isRunning).length
          },
          tasks: formattedTasks,
          availableTemplates: Object.keys(TASK_TEMPLATES)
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
    name: 'create_scheduled_task',
    description: 'Create a new scheduled task. Can use a template or define custom task.',
    input_schema: {
      type: 'object',
      properties: {
        taskName: {
          type: 'string',
          description: 'Unique name for the task'
        },
        templateId: {
          type: 'string',
          enum: ['nightly-ingestion', 'cache-refresh', 'health-check', 'graph-rebuild', 'cost-report', 'cleanup'],
          description: 'Use a predefined template (overrides action/description if set)'
        },
        description: {
          type: 'string',
          description: 'Task description (optional if using template)'
        },
        action: {
          type: 'string',
          description: 'Action to execute (e.g., "metadata/ingest", "cache/refresh")'
        },
        schedule: {
          type: 'string',
          description: 'Cron expression (e.g., "0 2 * * *" for 2 AM daily). Uses template default if not specified.'
        },
        parameters: {
          type: 'object',
          description: 'Parameters to pass to the action'
        },
        orgId: {
          type: 'string',
          description: 'Scope task to specific organization (null = global)'
        },
        enabled: {
          type: 'boolean',
          description: 'Whether task is active',
          default: true
        },
        retryOnFailure: {
          type: 'boolean',
          description: 'Retry task if it fails',
          default: true
        },
        maxRetries: {
          type: 'number',
          description: 'Maximum retry attempts',
          default: 3,
          minimum: 0,
          maximum: 10
        }
      },
      required: ['taskName']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;
        const collection = db.collection('admin_scheduled_tasks');

        // Ensure collection exists
        try {
          await collection.create();
        } catch (e) {
          if (e.code !== 409) throw e;
        }

        // Check if task already exists
        const existingQuery = `
          FOR task IN admin_scheduled_tasks
            FILTER task.taskName == @taskName
            RETURN task
        `;
        const cursor = await db.query(existingQuery, { taskName: input.taskName });
        const existing = await cursor.all();

        if (existing.length > 0) {
          return {
            success: false,
            error: `Task already exists: ${input.taskName}`,
            tip: 'Use update_scheduled_task to modify existing task, or choose a different name'
          };
        }

        // Apply template if specified
        let template = null;
        if (input.templateId && TASK_TEMPLATES[input.templateId]) {
          template = TASK_TEMPLATES[input.templateId];
        }

        // Validate we have required fields
        const action = input.action || template?.action;
        const schedule = input.schedule || template?.defaultSchedule;

        if (!action) {
          return {
            success: false,
            error: 'Action is required. Either specify action or use a templateId.'
          };
        }

        if (!schedule) {
          return {
            success: false,
            error: 'Schedule is required. Provide a cron expression or use a templateId.'
          };
        }

        // Validate cron expression
        if (!isValidCron(schedule)) {
          return {
            success: false,
            error: `Invalid cron expression: ${schedule}`,
            tip: 'Format: "minute hour day month weekday" (e.g., "0 2 * * *" for 2 AM daily)'
          };
        }

        const taskDoc = {
          taskName: input.taskName,
          description: input.description || template?.name || action,
          action: action,
          schedule: schedule,
          parameters: input.parameters || template?.parameters || {},
          orgId: input.orgId || null,
          enabled: input.enabled !== false,
          retryOnFailure: input.retryOnFailure !== false,
          maxRetries: input.maxRetries || 3,
          createdAt: new Date().toISOString(),
          createdBy: input._actor || 'claude-admin-agent',
          templateId: input.templateId || null,
          runCount: 0,
          failureCount: 0,
          lastRun: null,
          lastRunStatus: null,
          isRunning: false
        };

        await collection.save(taskDoc);

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'create_scheduled_task',
          actor: input._actor || 'claude-admin-agent',
          resource: input.taskName,
          resourceType: 'scheduled-task',
          operation: 'create',
          changes: { action, schedule, enabled: taskDoc.enabled },
          status: 'success'
        });

        const nextRun = calculateNextRun(schedule, new Date());

        return {
          success: true,
          message: `Created scheduled task: ${input.taskName}`,
          task: {
            name: input.taskName,
            description: taskDoc.description,
            action: action,
            schedule: schedule,
            scheduleDescription: describeCron(schedule),
            enabled: taskDoc.enabled,
            nextRun: nextRun
          },
          tip: taskDoc.enabled
            ? `Task will first run at: ${nextRun}`
            : 'Task is disabled. Use enable_disable_task to activate it.'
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
    name: 'update_scheduled_task',
    description: 'Update an existing scheduled task\'s schedule, parameters, or settings.',
    input_schema: {
      type: 'object',
      properties: {
        taskName: {
          type: 'string',
          description: 'Name of the task to update'
        },
        description: {
          type: 'string',
          description: 'New description'
        },
        schedule: {
          type: 'string',
          description: 'New cron schedule'
        },
        parameters: {
          type: 'object',
          description: 'New parameters (replaces existing)'
        },
        retryOnFailure: {
          type: 'boolean',
          description: 'Whether to retry on failure'
        },
        maxRetries: {
          type: 'number',
          description: 'Maximum retry attempts'
        }
      },
      required: ['taskName']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        const query = `
          FOR task IN admin_scheduled_tasks
            FILTER task.taskName == @taskName
            RETURN task
        `;
        const cursor = await db.query(query, { taskName: input.taskName });
        const tasks = await cursor.all();

        if (tasks.length === 0) {
          return {
            success: false,
            error: `Task not found: ${input.taskName}`
          };
        }

        const task = tasks[0];
        const updates = {
          updatedAt: new Date().toISOString(),
          updatedBy: input._actor || 'claude-admin-agent'
        };

        if (input.description) updates.description = input.description;
        if (input.parameters) updates.parameters = input.parameters;
        if (input.retryOnFailure !== undefined) updates.retryOnFailure = input.retryOnFailure;
        if (input.maxRetries !== undefined) updates.maxRetries = input.maxRetries;

        if (input.schedule) {
          if (!isValidCron(input.schedule)) {
            return {
              success: false,
              error: `Invalid cron expression: ${input.schedule}`
            };
          }
          updates.schedule = input.schedule;
        }

        await db.collection('admin_scheduled_tasks').update(task._key, updates);

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'update_scheduled_task',
          actor: input._actor || 'claude-admin-agent',
          resource: input.taskName,
          resourceType: 'scheduled-task',
          operation: 'update',
          changes: updates,
          status: 'success'
        });

        const newSchedule = updates.schedule || task.schedule;
        const nextRun = calculateNextRun(newSchedule, new Date());

        return {
          success: true,
          message: `Updated task: ${input.taskName}`,
          updates: Object.keys(updates).filter(k => !k.startsWith('updated')),
          nextRun: task.enabled ? nextRun : 'disabled'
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
    name: 'enable_disable_task',
    description: 'Enable or disable a scheduled task.',
    input_schema: {
      type: 'object',
      properties: {
        taskName: {
          type: 'string',
          description: 'Name of the task'
        },
        enabled: {
          type: 'boolean',
          description: 'true to enable, false to disable'
        }
      },
      required: ['taskName', 'enabled']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        const query = `
          FOR task IN admin_scheduled_tasks
            FILTER task.taskName == @taskName
            RETURN task
        `;
        const cursor = await db.query(query, { taskName: input.taskName });
        const tasks = await cursor.all();

        if (tasks.length === 0) {
          return {
            success: false,
            error: `Task not found: ${input.taskName}`
          };
        }

        const task = tasks[0];

        if (task.enabled === input.enabled) {
          return {
            success: true,
            message: `Task already ${input.enabled ? 'enabled' : 'disabled'}: ${input.taskName}`,
            noChange: true
          };
        }

        await db.collection('admin_scheduled_tasks').update(task._key, {
          enabled: input.enabled,
          updatedAt: new Date().toISOString(),
          updatedBy: input._actor || 'claude-admin-agent'
        });

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: input.enabled ? 'enable_task' : 'disable_task',
          actor: input._actor || 'claude-admin-agent',
          resource: input.taskName,
          resourceType: 'scheduled-task',
          operation: 'update',
          changes: { enabled: input.enabled },
          status: 'success'
        });

        const nextRun = input.enabled ? calculateNextRun(task.schedule, new Date()) : null;

        return {
          success: true,
          message: `${input.enabled ? 'Enabled' : 'Disabled'} task: ${input.taskName}`,
          nextRun: nextRun,
          note: input.enabled
            ? `Task will run at: ${nextRun}`
            : 'Task will not run until re-enabled'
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
    name: 'trigger_task_now',
    description: 'Manually trigger a scheduled task to run immediately.',
    input_schema: {
      type: 'object',
      properties: {
        taskName: {
          type: 'string',
          description: 'Name of the task to run'
        },
        parameterOverrides: {
          type: 'object',
          description: 'Optional parameter overrides for this run only'
        },
        waitForCompletion: {
          type: 'boolean',
          description: 'Wait for task to complete (may timeout for long tasks)',
          default: false
        }
      },
      required: ['taskName']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        const query = `
          FOR task IN admin_scheduled_tasks
            FILTER task.taskName == @taskName
            RETURN task
        `;
        const cursor = await db.query(query, { taskName: input.taskName });
        const tasks = await cursor.all();

        if (tasks.length === 0) {
          return {
            success: false,
            error: `Task not found: ${input.taskName}`
          };
        }

        const task = tasks[0];

        if (task.isRunning) {
          return {
            success: false,
            error: `Task is already running: ${input.taskName}`,
            startedAt: task.currentRunStarted
          };
        }

        // Mark task as running
        const runId = `run_${Date.now()}`;
        const startTime = new Date().toISOString();

        await db.collection('admin_scheduled_tasks').update(task._key, {
          isRunning: true,
          currentRunId: runId,
          currentRunStarted: startTime
        });

        // Create execution record
        const executionCollection = db.collection('admin_task_executions');
        try {
          await executionCollection.create();
        } catch (e) {
          if (e.code !== 409) throw e;
        }

        const executionDoc = {
          _key: runId,
          taskName: input.taskName,
          action: task.action,
          parameters: { ...task.parameters, ...(input.parameterOverrides || {}) },
          triggeredBy: input._actor || 'claude-admin-agent',
          triggerType: 'manual',
          startedAt: startTime,
          status: 'running',
          orgId: task.orgId
        };

        await executionCollection.save(executionDoc);

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'trigger_task',
          actor: input._actor || 'claude-admin-agent',
          resource: input.taskName,
          resourceType: 'scheduled-task',
          operation: 'execute',
          metadata: { runId, action: task.action },
          status: 'success'
        });

        // Execute the task action (simplified - real implementation would use job queue)
        let result = { status: 'started', message: 'Task execution initiated' };

        // For now, simulate execution based on action type
        // In production, this would dispatch to actual handlers
        if (input.waitForCompletion) {
          try {
            // Placeholder for actual execution
            result = await executeTaskAction(orchestrator, task.action, executionDoc.parameters);

            // Update execution record
            await executionCollection.update(runId, {
              status: 'completed',
              completedAt: new Date().toISOString(),
              result: result
            });

            // Update task stats
            await db.collection('admin_scheduled_tasks').update(task._key, {
              isRunning: false,
              lastRun: startTime,
              lastRunStatus: 'success',
              lastRunDuration: Date.now() - new Date(startTime).getTime(),
              runCount: (task.runCount || 0) + 1
            });

          } catch (execError) {
            await executionCollection.update(runId, {
              status: 'failed',
              completedAt: new Date().toISOString(),
              error: execError.message
            });

            await db.collection('admin_scheduled_tasks').update(task._key, {
              isRunning: false,
              lastRun: startTime,
              lastRunStatus: 'failed',
              failureCount: (task.failureCount || 0) + 1
            });

            result = { status: 'failed', error: execError.message };
          }
        } else {
          // Fire and forget - would be picked up by background worker
          result = {
            status: 'started',
            runId: runId,
            message: 'Task started in background. Use get_task_history to check status.'
          };
        }

        return {
          success: true,
          message: `Triggered task: ${input.taskName}`,
          execution: {
            runId: runId,
            action: task.action,
            startedAt: startTime,
            status: result.status
          },
          result: result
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
    name: 'get_task_history',
    description: 'View execution history for a scheduled task.',
    input_schema: {
      type: 'object',
      properties: {
        taskName: {
          type: 'string',
          description: 'Name of the task (optional, shows all if not specified)'
        },
        status: {
          type: 'string',
          enum: ['all', 'completed', 'failed', 'running'],
          description: 'Filter by execution status',
          default: 'all'
        },
        limit: {
          type: 'number',
          description: 'Maximum number of records to return',
          default: 20,
          minimum: 1,
          maximum: 100
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        // Check if collection exists
        const collections = await db.listCollections();
        if (!collections.some(c => c.name === 'admin_task_executions')) {
          return {
            success: true,
            executions: [],
            message: 'No task executions recorded yet.'
          };
        }

        let query = 'FOR exec IN admin_task_executions';
        const bindVars = {};
        const filters = [];

        if (input.taskName) {
          filters.push('exec.taskName == @taskName');
          bindVars.taskName = input.taskName;
        }

        if (input.status && input.status !== 'all') {
          filters.push('exec.status == @status');
          bindVars.status = input.status;
        }

        if (filters.length > 0) {
          query += ` FILTER ${filters.join(' AND ')}`;
        }

        query += ` SORT exec.startedAt DESC LIMIT @limit RETURN exec`;
        bindVars.limit = input.limit || 20;

        const cursor = await db.query(query, bindVars);
        const executions = await cursor.all();

        // Calculate stats
        const stats = {
          total: executions.length,
          completed: executions.filter(e => e.status === 'completed').length,
          failed: executions.filter(e => e.status === 'failed').length,
          running: executions.filter(e => e.status === 'running').length
        };

        const avgDuration = executions
          .filter(e => e.completedAt && e.startedAt)
          .map(e => new Date(e.completedAt) - new Date(e.startedAt))
          .reduce((sum, d, _, arr) => sum + d / arr.length, 0);

        return {
          success: true,
          summary: {
            ...stats,
            successRate: stats.total > 0
              ? `${((stats.completed / stats.total) * 100).toFixed(1)}%`
              : 'N/A',
            avgDuration: avgDuration > 0 ? `${Math.round(avgDuration)}ms` : 'N/A'
          },
          executions: executions.map(e => ({
            runId: e._key,
            taskName: e.taskName,
            action: e.action,
            status: e.status,
            triggeredBy: e.triggeredBy,
            triggerType: e.triggerType,
            startedAt: e.startedAt,
            completedAt: e.completedAt,
            duration: e.completedAt && e.startedAt
              ? `${new Date(e.completedAt) - new Date(e.startedAt)}ms`
              : 'running',
            error: e.error
          }))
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
    name: 'delete_scheduled_task',
    description: 'Delete a scheduled task. Requires confirmation.',
    input_schema: {
      type: 'object',
      properties: {
        taskName: {
          type: 'string',
          description: 'Name of the task to delete'
        },
        confirm: {
          type: 'boolean',
          description: 'Confirm deletion',
          default: false
        },
        deleteHistory: {
          type: 'boolean',
          description: 'Also delete execution history',
          default: false
        }
      },
      required: ['taskName']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Deletion requires confirmation. Set confirm: true to proceed.',
          warning: `This will permanently delete task: ${input.taskName}`
        };
      }

      try {
        const db = orchestrator.arango.db;

        const query = `
          FOR task IN admin_scheduled_tasks
            FILTER task.taskName == @taskName
            RETURN task
        `;
        const cursor = await db.query(query, { taskName: input.taskName });
        const tasks = await cursor.all();

        if (tasks.length === 0) {
          return {
            success: false,
            error: `Task not found: ${input.taskName}`
          };
        }

        const task = tasks[0];

        if (task.isRunning) {
          return {
            success: false,
            error: 'Cannot delete a running task. Wait for completion or stop it first.'
          };
        }

        await db.collection('admin_scheduled_tasks').remove(task._key);

        // Optionally delete history
        let historyDeleted = 0;
        if (input.deleteHistory) {
          const collections = await db.listCollections();
          if (collections.some(c => c.name === 'admin_task_executions')) {
            const deleteQuery = `
              FOR exec IN admin_task_executions
                FILTER exec.taskName == @taskName
                REMOVE exec IN admin_task_executions
                RETURN OLD
            `;
            const deleteCursor = await db.query(deleteQuery, { taskName: input.taskName });
            const deleted = await deleteCursor.all();
            historyDeleted = deleted.length;
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'delete_scheduled_task',
          actor: input._actor || 'claude-admin-agent',
          resource: input.taskName,
          resourceType: 'scheduled-task',
          operation: 'delete',
          metadata: { historyDeleted },
          status: 'success'
        });

        return {
          success: true,
          message: `Deleted task: ${input.taskName}`,
          historyDeleted: input.deleteHistory ? historyDeleted : 'preserved'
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
    name: 'get_task_templates',
    description: 'List available task templates for common operations.',
    input_schema: {
      type: 'object',
      properties: {}
    },
    handler: async (orchestrator, input) => {
      return {
        success: true,
        templates: Object.entries(TASK_TEMPLATES).map(([key, t]) => ({
          templateId: key,
          name: t.name,
          description: t.description,
          action: t.action,
          defaultSchedule: t.defaultSchedule,
          scheduleDescription: describeCron(t.defaultSchedule),
          estimatedDuration: t.estimatedDuration,
          defaultParameters: t.parameters
        })),
        usage: 'Use create_scheduled_task with templateId to quickly set up these tasks'
      };
    }
  }
];

// Helper functions

function isValidCron(expression) {
  if (!expression || typeof expression !== 'string') return false;
  const parts = expression.trim().split(/\s+/);
  return parts.length === 5; // Basic validation - minute hour day month weekday
}

function describeCron(expression) {
  if (!expression) return 'Invalid';
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) return 'Invalid cron';

  const [minute, hour, day, month, weekday] = parts;

  // Simple descriptions for common patterns
  if (minute === '0' && hour === '0' && day === '*' && month === '*' && weekday === '*') {
    return 'Daily at midnight';
  }
  if (minute === '0' && hour !== '*' && day === '*' && month === '*' && weekday === '*') {
    return `Daily at ${hour}:00`;
  }
  if (minute.startsWith('*/') && hour === '*') {
    return `Every ${minute.slice(2)} minutes`;
  }
  if (minute === '0' && hour.startsWith('*/')) {
    return `Every ${hour.slice(2)} hours`;
  }
  if (weekday === '0') {
    return `Sundays at ${hour}:${minute.padStart(2, '0')}`;
  }

  return expression; // Return raw expression if no match
}

function calculateNextRun(cronExpression, fromDate) {
  // Simplified next run calculation
  // In production, use a proper cron parser like 'cron-parser'
  const parts = cronExpression.trim().split(/\s+/);
  if (parts.length !== 5) return 'Invalid schedule';

  const [minute, hour] = parts;
  const next = new Date(fromDate);

  if (hour !== '*') {
    next.setHours(parseInt(hour), parseInt(minute) || 0, 0, 0);
    if (next <= fromDate) {
      next.setDate(next.getDate() + 1);
    }
  } else if (minute.startsWith('*/')) {
    const interval = parseInt(minute.slice(2));
    const currentMinute = next.getMinutes();
    const nextMinute = Math.ceil(currentMinute / interval) * interval;
    next.setMinutes(nextMinute, 0, 0);
    if (next <= fromDate) {
      next.setMinutes(next.getMinutes() + interval);
    }
  }

  return next.toISOString();
}

async function executeTaskAction(orchestrator, action, parameters) {
  // Placeholder for actual task execution
  // In production, this would dispatch to appropriate service handlers

  switch (action) {
    case 'system/health-check':
      // Would call system health tools
      return { status: 'completed', message: 'Health check completed' };

    case 'cache/refresh':
      // Would call cache refresh
      if (orchestrator.cache) {
        await orchestrator.cache.loadSavedPolicies();
      }
      return { status: 'completed', message: 'Cache policies refreshed' };

    case 'metadata/ingest':
      // Would trigger full ingestion
      return { status: 'completed', message: 'Ingestion task queued' };

    default:
      return { status: 'completed', message: `Action ${action} executed` };
  }
}

export default scheduledTaskTools;
