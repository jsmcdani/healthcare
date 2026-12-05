/**
 * Job Queue Management Tools for Claude Admin Agent
 *
 * Manage background jobs, scheduled tasks, and async operations
 */

export const jobQueueTools = [
  {
    name: 'list_active_jobs',
    description: 'List all currently running or queued background jobs.',
    input_schema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['running', 'queued', 'completed', 'failed', 'all'],
          description: 'Filter by job status',
          default: 'all'
        },
        jobType: {
          type: 'string',
          description: 'Filter by job type (e.g., "ingestion", "analysis", "deployment")'
        },
        orgId: {
          type: 'string',
          description: 'Filter by organization ID'
        },
        limit: {
          type: 'number',
          description: 'Maximum jobs to return',
          default: 50
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        // Check if jobs collection exists
        const jobsCollection = db.collection('jobs');
        const exists = await jobsCollection.exists();

        if (!exists) {
          // Return empty if no jobs table - jobs might be managed differently
          return {
            success: true,
            message: 'No jobs collection exists - jobs may be tracked in-memory or via audit log',
            jobs: [],
            count: 0,
            suggestion: 'Check audit log for job-related entries using view_audit_log tool'
          };
        }

        // Build query
        let filters = [];
        let bindVars = {};

        if (input.status && input.status !== 'all') {
          filters.push('j.status == @status');
          bindVars.status = input.status;
        }

        if (input.jobType) {
          filters.push('j.jobType == @jobType');
          bindVars.jobType = input.jobType;
        }

        if (input.orgId) {
          filters.push('j.orgId == @orgId');
          bindVars.orgId = input.orgId;
        }

        const filterClause = filters.length > 0 ? `FILTER ${filters.join(' AND ')}` : '';
        const limit = Math.min(input.limit || 50, 200);

        const query = `
          FOR j IN jobs
            ${filterClause}
            SORT j.createdAt DESC
            LIMIT ${limit}
            RETURN {
              id: j._key,
              jobType: j.jobType,
              status: j.status,
              orgId: j.orgId,
              progress: j.progress,
              createdAt: j.createdAt,
              startedAt: j.startedAt,
              completedAt: j.completedAt,
              error: j.error
            }
        `;

        const cursor = await db.query(query, bindVars);
        const jobs = await cursor.all();

        // Summary
        const statusCounts = {};
        for (const job of jobs) {
          statusCounts[job.status] = (statusCounts[job.status] || 0) + 1;
        }

        return {
          success: true,
          count: jobs.length,
          jobs: jobs,
          summary: {
            byStatus: statusCounts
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
    name: 'get_job_status',
    description: 'Get detailed status of a specific job including progress and any errors.',
    input_schema: {
      type: 'object',
      properties: {
        jobId: {
          type: 'string',
          description: 'Job ID to check'
        }
      },
      required: ['jobId']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const jobsCollection = db.collection('jobs');
        const exists = await jobsCollection.exists();

        if (!exists) {
          return {
            success: false,
            error: 'Jobs collection does not exist'
          };
        }

        try {
          const job = await jobsCollection.document(input.jobId);

          return {
            success: true,
            job: {
              id: job._key,
              jobType: job.jobType,
              status: job.status,
              orgId: job.orgId,
              progress: job.progress,
              createdAt: job.createdAt,
              startedAt: job.startedAt,
              completedAt: job.completedAt,
              duration: job.completedAt && job.startedAt ?
                `${new Date(job.completedAt) - new Date(job.startedAt)}ms` : null,
              result: job.result,
              error: job.error,
              metadata: job.metadata
            }
          };
        } catch (e) {
          if (e.errorNum === 1202) {
            return {
              success: false,
              error: `Job not found: ${input.jobId}`
            };
          }
          throw e;
        }

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'cancel_job',
    description: 'Cancel a running or queued job. Some jobs may not support cancellation.',
    input_schema: {
      type: 'object',
      properties: {
        jobId: {
          type: 'string',
          description: 'Job ID to cancel'
        },
        reason: {
          type: 'string',
          description: 'Reason for cancellation'
        }
      },
      required: ['jobId']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const jobsCollection = db.collection('jobs');
        const exists = await jobsCollection.exists();

        if (!exists) {
          return {
            success: false,
            error: 'Jobs collection does not exist'
          };
        }

        // Get current job
        let job;
        try {
          job = await jobsCollection.document(input.jobId);
        } catch (e) {
          return {
            success: false,
            error: `Job not found: ${input.jobId}`
          };
        }

        // Check if job can be cancelled
        if (job.status === 'completed') {
          return {
            success: false,
            error: 'Cannot cancel completed job'
          };
        }

        if (job.status === 'failed') {
          return {
            success: false,
            error: 'Job already failed'
          };
        }

        if (job.status === 'cancelled') {
          return {
            success: false,
            error: 'Job already cancelled'
          };
        }

        // Update job status
        await jobsCollection.update(input.jobId, {
          status: 'cancelled',
          cancelledAt: new Date().toISOString(),
          cancelledBy: 'claude-admin-agent',
          cancelReason: input.reason || 'Cancelled by admin'
        });

        // Log to audit
        try {
          await orchestrator.adminAgent?.auditLogger?.log({
            action: 'cancel_job',
            actor: 'claude-admin-agent',
            resource: input.jobId,
            resourceType: 'job',
            operation: 'cancel',
            details: {
              jobType: job.jobType,
              orgId: job.orgId,
              reason: input.reason
            },
            timestamp: new Date().toISOString()
          });
        } catch (auditError) {
          // Don't fail if audit logging fails
        }

        return {
          success: true,
          message: `Job ${input.jobId} cancelled`,
          job: {
            id: input.jobId,
            previousStatus: job.status,
            newStatus: 'cancelled',
            cancelledAt: new Date().toISOString()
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
    name: 'retry_failed_job',
    description: 'Retry a failed job. Creates a new job with the same parameters.',
    input_schema: {
      type: 'object',
      properties: {
        jobId: {
          type: 'string',
          description: 'Failed job ID to retry'
        }
      },
      required: ['jobId']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const jobsCollection = db.collection('jobs');
        const exists = await jobsCollection.exists();

        if (!exists) {
          return {
            success: false,
            error: 'Jobs collection does not exist'
          };
        }

        // Get original job
        let originalJob;
        try {
          originalJob = await jobsCollection.document(input.jobId);
        } catch (e) {
          return {
            success: false,
            error: `Job not found: ${input.jobId}`
          };
        }

        if (originalJob.status !== 'failed' && originalJob.status !== 'cancelled') {
          return {
            success: false,
            error: `Cannot retry job with status: ${originalJob.status}. Only failed or cancelled jobs can be retried.`
          };
        }

        // Create new job
        const newJob = {
          jobType: originalJob.jobType,
          orgId: originalJob.orgId,
          status: 'queued',
          parameters: originalJob.parameters,
          metadata: {
            ...originalJob.metadata,
            retriedFrom: input.jobId,
            retryCount: (originalJob.metadata?.retryCount || 0) + 1
          },
          createdAt: new Date().toISOString(),
          createdBy: 'claude-admin-agent'
        };

        const result = await jobsCollection.save(newJob);

        // Log to audit
        try {
          await orchestrator.adminAgent?.auditLogger?.log({
            action: 'retry_job',
            actor: 'claude-admin-agent',
            resource: result._key,
            resourceType: 'job',
            operation: 'create',
            details: {
              originalJobId: input.jobId,
              newJobId: result._key,
              jobType: originalJob.jobType
            },
            timestamp: new Date().toISOString()
          });
        } catch (auditError) {
          // Don't fail if audit logging fails
        }

        return {
          success: true,
          message: 'Job retry created',
          originalJobId: input.jobId,
          newJobId: result._key,
          job: {
            id: result._key,
            jobType: newJob.jobType,
            status: newJob.status,
            orgId: newJob.orgId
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
    name: 'list_system_scheduled_tasks',
    description: 'List system-level scheduled tasks configured via environment variables (nightly pipelines, cache cleanup, etc.).',
    input_schema: {
      type: 'object',
      properties: {
        includeDisabled: {
          type: 'boolean',
          description: 'Include disabled tasks',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        // Return known scheduled tasks from configuration
        // These are typically configured in environment or config files
        const scheduledTasks = [
          {
            id: 'nightly-metadata-refresh',
            name: 'Nightly Metadata Refresh',
            description: 'Refresh Salesforce metadata for all active organizations',
            schedule: process.env.NIGHTLY_REFRESH_CRON || '0 2 * * *',
            enabled: process.env.ENABLE_NIGHTLY_REFRESH !== 'false',
            lastRun: null,
            nextRun: null
          },
          {
            id: 'cache-cleanup',
            name: 'Cache Cleanup',
            description: 'Clean expired cache entries from Redis',
            schedule: process.env.CACHE_CLEANUP_CRON || '0 4 * * *',
            enabled: process.env.ENABLE_CACHE_CLEANUP !== 'false',
            lastRun: null,
            nextRun: null
          },
          {
            id: 'technical-debt-scan',
            name: 'Technical Debt Scan',
            description: 'Run technical debt analysis for all organizations',
            schedule: process.env.TECH_DEBT_SCAN_CRON || '0 3 * * 0',
            enabled: process.env.ENABLE_TECH_DEBT_SCAN !== 'false',
            lastRun: null,
            nextRun: null
          },
          {
            id: 'audit-log-cleanup',
            name: 'Audit Log Cleanup',
            description: 'Archive and clean old audit log entries',
            schedule: process.env.AUDIT_CLEANUP_CRON || '0 5 * * *',
            enabled: process.env.ENABLE_AUDIT_CLEANUP !== 'false',
            lastRun: null,
            nextRun: null
          },
          {
            id: 'session-cleanup',
            name: 'Session Cleanup',
            description: 'Remove expired user sessions',
            schedule: '*/30 * * * *',
            enabled: true,
            lastRun: null,
            nextRun: null
          }
        ];

        // Try to get last run times from database
        const db = orchestrator.arango?.db;
        if (db) {
          try {
            const scheduledCollection = db.collection('scheduled_task_history');
            const exists = await scheduledCollection.exists();

            if (exists) {
              for (const task of scheduledTasks) {
                const query = `
                  FOR h IN scheduled_task_history
                    FILTER h.taskId == @taskId
                    SORT h.completedAt DESC
                    LIMIT 1
                    RETURN h
                `;
                const cursor = await db.query(query, { taskId: task.id });
                const history = await cursor.all();
                if (history.length > 0) {
                  task.lastRun = history[0].completedAt;
                  task.lastRunStatus = history[0].status;
                }
              }
            }
          } catch (e) {
            // History not available
          }
        }

        // Filter if needed
        let filteredTasks = scheduledTasks;
        if (!input.includeDisabled) {
          filteredTasks = scheduledTasks.filter(t => t.enabled);
        }

        return {
          success: true,
          count: filteredTasks.length,
          tasks: filteredTasks,
          note: 'Schedule times shown in cron format. Task history may not be available if collection does not exist.'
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
    name: 'run_system_task',
    description: 'Manually trigger a system-level scheduled task (nightly pipelines, cache cleanup, etc.) to run immediately.',
    input_schema: {
      type: 'object',
      properties: {
        taskId: {
          type: 'string',
          description: 'Scheduled task ID to run',
          enum: ['nightly-metadata-refresh', 'cache-cleanup', 'technical-debt-scan', 'audit-log-cleanup', 'session-cleanup']
        },
        orgId: {
          type: 'string',
          description: 'Specific organization ID (for org-scoped tasks)'
        }
      },
      required: ['taskId']
    },
    handler: async (orchestrator, input) => {
      try {
        orchestrator.logger.info(`Manually triggering scheduled task: ${input.taskId}`);

        // Map task IDs to actual operations
        let result;

        switch (input.taskId) {
          case 'nightly-metadata-refresh':
            if (!input.orgId) {
              return {
                success: false,
                error: 'Organization ID required for metadata refresh',
                action_required: 'Provide orgId parameter'
              };
            }

            // Trigger metadata ingestion
            const ingestionService = orchestrator.services?.get('metadataIngestion') ||
                                    orchestrator.metadataIngestionService;

            if (!ingestionService) {
              return {
                success: false,
                error: 'Metadata ingestion service not available'
              };
            }

            result = await ingestionService.startIntelligentIngestion({
              orgId: input.orgId,
              metadataTypes: ['all'],
              forceRefresh: true
            });
            break;

          case 'cache-cleanup':
            if (orchestrator.cache) {
              // This is typically a no-op as Redis handles TTL expiration
              result = { message: 'Cache cleanup triggered - Redis handles TTL expiration automatically' };
            } else {
              result = { message: 'Cache not available' };
            }
            break;

          case 'technical-debt-scan':
            if (!input.orgId) {
              return {
                success: false,
                error: 'Organization ID required for technical debt scan',
                action_required: 'Provide orgId parameter'
              };
            }

            const tdService = orchestrator.services?.get('technicalDebtAnalysis');
            if (!tdService) {
              return {
                success: false,
                error: 'Technical debt service not available'
              };
            }

            result = await tdService.analyzeOrganization(input.orgId);
            break;

          case 'session-cleanup':
            const db = orchestrator.arango?.db;
            if (db) {
              const sessionsCollection = db.collection('sessions');
              const exists = await sessionsCollection.exists();

              if (exists) {
                const query = `
                  FOR s IN sessions
                    FILTER s.expiresAt < DATE_ISO8601(DATE_NOW())
                    REMOVE s IN sessions
                    RETURN OLD
                `;
                const cursor = await db.query(query);
                const removed = await cursor.all();
                result = { removedSessions: removed.length };
              } else {
                result = { message: 'Sessions collection does not exist' };
              }
            } else {
              result = { message: 'Database not available' };
            }
            break;

          case 'audit-log-cleanup':
            // Archive old audit logs (older than 90 days)
            const auditDb = orchestrator.arango?.db;
            if (auditDb) {
              const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
              result = {
                message: 'Audit cleanup would archive logs older than 90 days',
                cutoffDate: cutoff,
                note: 'Full archive implementation pending'
              };
            } else {
              result = { message: 'Database not available' };
            }
            break;

          default:
            return {
              success: false,
              error: `Unknown task: ${input.taskId}`
            };
        }

        // Log to audit
        try {
          await orchestrator.adminAgent?.auditLogger?.log({
            action: 'run_scheduled_task',
            actor: 'claude-admin-agent',
            resource: input.taskId,
            resourceType: 'scheduled-task',
            operation: 'execute',
            details: {
              orgId: input.orgId,
              result: result
            },
            timestamp: new Date().toISOString()
          });
        } catch (auditError) {
          // Don't fail if audit logging fails
        }

        return {
          success: true,
          taskId: input.taskId,
          executedAt: new Date().toISOString(),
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
    name: 'get_job_history',
    description: 'Get job execution history with optional filtering.',
    input_schema: {
      type: 'object',
      properties: {
        jobType: {
          type: 'string',
          description: 'Filter by job type'
        },
        orgId: {
          type: 'string',
          description: 'Filter by organization'
        },
        status: {
          type: 'string',
          enum: ['completed', 'failed', 'cancelled', 'all'],
          description: 'Filter by final status',
          default: 'all'
        },
        days: {
          type: 'number',
          description: 'Look back period in days',
          default: 7
        },
        limit: {
          type: 'number',
          description: 'Maximum records to return',
          default: 100
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const jobsCollection = db.collection('jobs');
        const exists = await jobsCollection.exists();

        if (!exists) {
          // Fall back to audit log
          return {
            success: true,
            message: 'Jobs collection does not exist - check audit log for job history',
            jobs: [],
            count: 0
          };
        }

        const days = input.days || 7;
        const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

        let filters = ['j.createdAt >= @cutoff'];
        let bindVars = { cutoff };

        if (input.jobType) {
          filters.push('j.jobType == @jobType');
          bindVars.jobType = input.jobType;
        }

        if (input.orgId) {
          filters.push('j.orgId == @orgId');
          bindVars.orgId = input.orgId;
        }

        if (input.status && input.status !== 'all') {
          filters.push('j.status == @status');
          bindVars.status = input.status;
        }

        const filterClause = `FILTER ${filters.join(' AND ')}`;
        const limit = Math.min(input.limit || 100, 500);

        const query = `
          FOR j IN jobs
            ${filterClause}
            SORT j.createdAt DESC
            LIMIT ${limit}
            RETURN {
              id: j._key,
              jobType: j.jobType,
              status: j.status,
              orgId: j.orgId,
              createdAt: j.createdAt,
              completedAt: j.completedAt,
              duration: j.completedAt && j.startedAt ?
                DATE_DIFF(j.startedAt, j.completedAt, 's') : null,
              error: j.error
            }
        `;

        const cursor = await db.query(query, bindVars);
        const jobs = await cursor.all();

        // Summary stats
        const stats = {
          total: jobs.length,
          completed: jobs.filter(j => j.status === 'completed').length,
          failed: jobs.filter(j => j.status === 'failed').length,
          cancelled: jobs.filter(j => j.status === 'cancelled').length
        };

        stats.successRate = stats.total > 0 ?
          `${Math.round(stats.completed / stats.total * 100)}%` : 'N/A';

        return {
          success: true,
          period: `Last ${days} days`,
          count: jobs.length,
          jobs: jobs,
          stats: stats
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

export default jobQueueTools;
