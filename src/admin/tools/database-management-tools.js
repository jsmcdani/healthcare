/**
 * Database Management Tools for Claude Admin Agent
 *
 * Backup, restore, migration, and cluster management operations
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';

const execAsync = promisify(exec);

export const databaseManagementTools = [
  // ============================================================================
  // BACKUP OPERATIONS
  // ============================================================================

  {
    name: 'create_database_backup',
    description: 'Create a full backup of the ArangoDB database. Supports local storage and optional cloud upload to Google Cloud Storage. Returns backup location and metadata.',
    input_schema: {
      type: 'object',
      properties: {
        label: {
          type: 'string',
          description: 'Human-readable label for the backup (e.g., "pre-migration", "daily-backup")',
          default: `backup_${new Date().toISOString().replace(/[:.]/g, '_')}`
        },
        uploadToCloud: {
          type: 'boolean',
          description: 'Upload backup to Google Cloud Storage after creation',
          default: false
        },
        gcsBucket: {
          type: 'string',
          description: 'Google Cloud Storage bucket name (e.g., "gs://servient-prod-backups/arangodb")',
          default: 'gs://servient-prod-backups/arangodb'
        },
        compress: {
          type: 'boolean',
          description: 'Compress backup files',
          default: true
        }
      },
      required: []
    },
    handler: async (orchestrator, input) => {
      const backupLabel = input.label || `backup_${Date.now()}`;
      const backupDir = process.env.BACKUP_DIR || '/opt/servient/backups';
      const timestamp = new Date().toISOString();

      try {
        // Ensure backup directory exists
        await fs.mkdir(backupDir, { recursive: true });

        orchestrator.logger.info(`Creating database backup: ${backupLabel}`);

        // Determine if running in Docker
        const isDocker = process.env.DOCKER_CONTAINER === 'true';
        const containerName = process.env.ARANGO_CONTAINER || 'mcp-data-1';

        let backupPath;
        let backupCommand;

        if (isDocker) {
          // Running in Docker - use docker exec to backup from container
          backupCommand = `docker exec ${containerName} arangodump \\
            --server.endpoint tcp://localhost:8529 \\
            --server.username ${process.env.ARANGO_USERNAME || 'root'} \\
            --server.password ${process.env.ARANGO_PASSWORD || 'servient123'} \\
            --server.database ${process.env.ARANGO_DATABASE || 'servient'} \\
            --output-directory /tmp/${backupLabel} \\
            --overwrite true \\
            --compress-output ${input.compress} \\
            --include-system-collections false`;

          await execAsync(backupCommand);

          // Copy backup out of container
          backupPath = path.join(backupDir, backupLabel);
          await execAsync(`docker cp ${containerName}:/tmp/${backupLabel} ${backupPath}`);

        } else {
          // Running on host - direct arangodump
          backupPath = path.join(backupDir, backupLabel);
          backupCommand = `arangodump \\
            --server.endpoint tcp://localhost:8529 \\
            --server.username ${process.env.ARANGO_USERNAME || 'root'} \\
            --server.password ${process.env.ARANGO_PASSWORD || 'servient123'} \\
            --server.database ${process.env.ARANGO_DATABASE || 'servient'} \\
            --output-directory ${backupPath} \\
            --overwrite true \\
            --compress-output ${input.compress} \\
            --include-system-collections false`;

          await execAsync(backupCommand);
        }

        // Get backup size
        const { stdout: sizeOutput } = await execAsync(`du -sh ${backupPath}`);
        const backupSize = sizeOutput.split('\\t')[0];

        const result = {
          success: true,
          backup: {
            label: backupLabel,
            path: backupPath,
            size: backupSize,
            timestamp,
            compressed: input.compress
          }
        };

        // Upload to cloud if requested
        if (input.uploadToCloud) {
          orchestrator.logger.info(`Uploading backup to ${input.gcsBucket}`);

          // Compress for upload
          const tarPath = `${backupPath}.tar.gz`;
          await execAsync(`tar -czf ${tarPath} -C ${backupDir} ${backupLabel}`);

          // Upload to GCS
          const gcsPath = `${input.gcsBucket}/${backupLabel}.tar.gz`;
          await execAsync(`gsutil cp ${tarPath} ${gcsPath}`);

          result.backup.cloudPath = gcsPath;
          result.backup.uploaded = true;

          // Cleanup local tar
          await fs.unlink(tarPath);
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'create_database_backup',
          actor: 'claude-admin-agent',
          details: result,
          timestamp
        });

        return result;

      } catch (error) {
        orchestrator.logger.error('Backup failed:', error);
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'list_backups',
    description: 'List all available database backups from local storage and optionally Google Cloud Storage.',
    input_schema: {
      type: 'object',
      properties: {
        includeCloud: {
          type: 'boolean',
          description: 'Include backups from Google Cloud Storage',
          default: false
        },
        gcsBucket: {
          type: 'string',
          description: 'Google Cloud Storage bucket to search',
          default: 'gs://servient-prod-backups/arangodb'
        }
      },
      required: []
    },
    handler: async (orchestrator, input) => {
      const backupDir = process.env.BACKUP_DIR || '/opt/servient/backups';

      try {
        const backups = {
          local: [],
          cloud: []
        };

        // List local backups
        try {
          const files = await fs.readdir(backupDir);
          for (const file of files) {
            if (file.startsWith('backup_')) {
              const filePath = path.join(backupDir, file);
              const stats = await fs.stat(filePath);
              backups.local.push({
                label: file,
                path: filePath,
                size: `${Math.round(stats.size / 1024 / 1024)}MB`,
                created: stats.birthtime.toISOString()
              });
            }
          }
        } catch (error) {
          orchestrator.logger.warn('Could not list local backups:', error.message);
        }

        // List cloud backups
        if (input.includeCloud) {
          try {
            const { stdout } = await execAsync(`gsutil ls -l ${input.gcsBucket}/`);
            const lines = stdout.split('\\n').filter(l => l.includes('backup_'));

            for (const line of lines) {
              const parts = line.trim().split(/\\s+/);
              if (parts.length >= 3) {
                const size = parseInt(parts[0]);
                const created = parts[1];
                const url = parts[2];
                const label = path.basename(url);

                backups.cloud.push({
                  label: label.replace('.tar.gz', ''),
                  url,
                  size: `${Math.round(size / 1024 / 1024)}MB`,
                  created
                });
              }
            }
          } catch (error) {
            orchestrator.logger.warn('Could not list cloud backups:', error.message);
          }
        }

        return {
          success: true,
          backups,
          total: backups.local.length + backups.cloud.length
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
    name: 'restore_database_backup',
    description: 'Restore database from a backup. WARNING: This will overwrite existing data. Always create a backup before restoring.',
    input_schema: {
      type: 'object',
      properties: {
        backupLabel: {
          type: 'string',
          description: 'Backup label to restore (e.g., "backup_20251116_020000")'
        },
        fromCloud: {
          type: 'boolean',
          description: 'Download backup from Google Cloud Storage before restoring',
          default: false
        },
        gcsBucket: {
          type: 'string',
          description: 'Google Cloud Storage bucket containing the backup',
          default: 'gs://servient-prod-backups/arangodb'
        },
        confirmOverwrite: {
          type: 'boolean',
          description: 'Confirm that you want to overwrite existing database data',
          default: false
        }
      },
      required: ['backupLabel', 'confirmOverwrite']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirmOverwrite) {
        return {
          success: false,
          error: 'Restore cancelled: confirmOverwrite must be true to proceed'
        };
      }

      const backupDir = process.env.BACKUP_DIR || '/opt/servient/backups';
      const timestamp = new Date().toISOString();

      try {
        let backupPath = path.join(backupDir, input.backupLabel);

        // Download from cloud if requested
        if (input.fromCloud) {
          orchestrator.logger.info(`Downloading backup from ${input.gcsBucket}`);

          const cloudPath = `${input.gcsBucket}/${input.backupLabel}.tar.gz`;
          const tarPath = `${backupPath}.tar.gz`;

          await execAsync(`gsutil cp ${cloudPath} ${tarPath}`);
          await execAsync(`tar -xzf ${tarPath} -C ${backupDir}`);
          await fs.unlink(tarPath);
        }

        // Verify backup exists
        await fs.access(backupPath);

        orchestrator.logger.warn(`⚠️  Restoring database from backup: ${input.backupLabel}`);

        // Determine if running in Docker
        const isDocker = process.env.DOCKER_CONTAINER === 'true';
        const containerName = process.env.ARANGO_CONTAINER || 'mcp-data-1';

        if (isDocker) {
          // Copy backup into container
          await execAsync(`docker cp ${backupPath} ${containerName}:/tmp/restore`);

          // Restore from container
          await execAsync(`docker exec ${containerName} arangorestore \\
            --server.endpoint tcp://localhost:8529 \\
            --server.username ${process.env.ARANGO_USERNAME || 'root'} \\
            --server.password ${process.env.ARANGO_PASSWORD || 'servient123'} \\
            --server.database ${process.env.ARANGO_DATABASE || 'servient'} \\
            --input-directory /tmp/restore \\
            --overwrite true`);

        } else {
          // Restore on host
          await execAsync(`arangorestore \\
            --server.endpoint tcp://localhost:8529 \\
            --server.username ${process.env.ARANGO_USERNAME || 'root'} \\
            --server.password ${process.env.ARANGO_PASSWORD || 'servient123'} \\
            --server.database ${process.env.ARANGO_DATABASE || 'servient'} \\
            --input-directory ${backupPath} \\
            --overwrite true`);
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'restore_database_backup',
          actor: 'claude-admin-agent',
          details: {
            backupLabel: input.backupLabel,
            fromCloud: input.fromCloud
          },
          timestamp
        });

        return {
          success: true,
          restored: {
            backupLabel: input.backupLabel,
            restoredAt: timestamp
          },
          message: 'Database restored successfully. Application services may need to be restarted.'
        };

      } catch (error) {
        orchestrator.logger.error('Restore failed:', error);
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  // ============================================================================
  // CLUSTER MIGRATION
  // ============================================================================

  {
    name: 'migrate_to_cluster_mode',
    description: 'Migrate database from per-org collections to shared sharded collections for cluster mode. This enables horizontal scaling and multi-node deployment.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Specific organization ID to migrate, or "all" to migrate all organizations'
        },
        dryRun: {
          type: 'boolean',
          description: 'Perform a dry run without actually migrating data',
          default: true
        },
        verify: {
          type: 'boolean',
          description: 'Verify migration after completion',
          default: true
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      try {
        orchestrator.logger.info(`Starting cluster migration for: ${input.orgId}`);

        // Import migration script
        const migrationModule = await import('../../../scripts/migrate-to-cluster.mjs');

        // This would need to be refactored to be callable as a module
        // For now, execute as subprocess
        const args = [
          input.orgId === 'all' ? '--all' : `--orgId ${input.orgId}`,
          input.dryRun ? '--dry-run' : '',
          input.verify ? '--verify' : ''
        ].filter(Boolean).join(' ');

        const { stdout, stderr } = await execAsync(`node scripts/migrate-to-cluster.mjs ${args}`);

        return {
          success: true,
          migration: {
            orgId: input.orgId,
            dryRun: input.dryRun,
            output: stdout
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message,
          stderr: error.stderr
        };
      }
    }
  },

  {
    name: 'get_database_stats',
    description: 'Get comprehensive database statistics including collection counts, storage size, and cluster health (if applicable).',
    input_schema: {
      type: 'object',
      properties: {
        includeOrgStats: {
          type: 'boolean',
          description: 'Include per-organization statistics',
          default: true
        }
      },
      required: []
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        // Get all collections
        const collections = await db.listCollections();

        const stats = {
          database: process.env.ARANGO_DATABASE || 'servient',
          mode: orchestrator.arango.clusterMode ? 'cluster' : 'single-node',
          collections: {
            total: collections.length,
            byType: {}
          },
          orgs: {}
        };

        // Collect stats per collection
        for (const coll of collections) {
          const collection = db.collection(coll.name);
          const count = await collection.count();

          stats.collections.byType[coll.name] = count.count;

          // Extract org ID from collection name if per-org collection
          const match = coll.name.match(/^org_([^_]+)_/);
          if (match) {
            const orgId = match[1];
            if (!stats.orgs[orgId]) {
              stats.orgs[orgId] = {
                collections: 0,
                documents: 0
              };
            }
            stats.orgs[orgId].collections++;
            stats.orgs[orgId].documents += count.count;
          }
        }

        return {
          success: true,
          stats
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
    name: 'enable_cluster_mode',
    description: 'Enable cluster mode in the application configuration. This switches from per-org collections to shared sharded collections. Requires migration to be completed first.',
    input_schema: {
      type: 'object',
      properties: {
        confirm: {
          type: 'boolean',
          description: 'Confirm that migration has been completed and you want to enable cluster mode',
          default: false
        }
      },
      required: ['confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Must confirm that migration is complete before enabling cluster mode'
        };
      }

      try {
        // Update configuration
        orchestrator.arango.clusterMode = true;

        // Log configuration change
        await orchestrator.adminAgent.auditLogger.log({
          action: 'enable_cluster_mode',
          actor: 'claude-admin-agent',
          details: { enabled: true },
          timestamp: new Date().toISOString()
        });

        return {
          success: true,
          message: 'Cluster mode enabled. Restart application for changes to take effect.',
          config: {
            clusterMode: true,
            requiresRestart: true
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
