/**
 * Metadata Image Renderer Service
 *
 * Exports Arango metadata snapshots to Git repository for:
 * - Historical drift analysis
 * - Backup and disaster recovery
 * - Audit trail and compliance
 * - CI/CD integration (future)
 *
 * Architecture: Arango → Git Projection
 * - Reads metadata objects from Arango (system of record)
 * - Serializes to filesystem format (mimics Salesforce metadata structure)
 * - Commits to Git via Claude Git Agent
 * - Creates daily snapshot tags
 * - Enables DiffEngine historical comparisons
 *
 * Git Repository Structure:
 * - snapshots/{orgId}/{YYYY-MM-DD}/objects/*.xml
 * - snapshots/{orgId}/{YYYY-MM-DD}/classes/*.cls
 * - snapshots/{orgId}/{YYYY-MM-DD}/flows/*.flow
 * - Tags: snapshot-{orgId}-{YYYY-MM-DD}
 */

import { Logger } from '../utils/logger.js';
import fs from 'fs/promises';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export class MetadataImageRendererService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('MetadataImageRenderer');

    // Git repository configuration
    this.gitRepoPath = process.env.GIT_SNAPSHOT_REPO_PATH || '/tmp/metadata-snapshots';
    this.gitRemoteUrl = process.env.GIT_SNAPSHOT_REMOTE_URL || null;
    this.gitBranch = process.env.GIT_SNAPSHOT_BRANCH || 'main';

    // Metrics
    this.metrics = {
      snapshotsRendered: 0,
      filesWritten: 0,
      gitCommits: 0,
      errors: 0
    };
  }

  /**
   * Initialize service
   */
  async initialize() {
    await this.ensureGitRepository();
    this.logger.info('Metadata Image Renderer Service initialized');
    return true;
  }

  /**
   * Ensure Git repository exists and is configured
   */
  async ensureGitRepository() {
    try {
      // Check if repo path exists
      await fs.access(this.gitRepoPath);
      this.logger.info(`Git repository found at ${this.gitRepoPath}`);
    } catch (error) {
      // Create directory and initialize Git repo
      this.logger.info(`Initializing new Git repository at ${this.gitRepoPath}`);
      await fs.mkdir(this.gitRepoPath, { recursive: true });

      try {
        await execAsync('git init', { cwd: this.gitRepoPath });
        await execAsync('git config user.name "Servient Platform"', { cwd: this.gitRepoPath });
        await execAsync('git config user.email "servient@platform.local"', { cwd: this.gitRepoPath });

        if (this.gitRemoteUrl) {
          await execAsync(`git remote add origin ${this.gitRemoteUrl}`, { cwd: this.gitRepoPath });
          this.logger.info(`Added remote: ${this.gitRemoteUrl}`);
        }
      } catch (gitError) {
        this.logger.warn('Git initialization failed (may already be initialized):', gitError.message);
      }
    }
  }

  /**
   * Render nightly snapshot to Git
   *
   * @param {string} orgId - Organization ID
   * @param {string} snapshotDate - Snapshot date (YYYY-MM-DD)
   * @param {Object} options - Rendering options
   * @returns {Object} Render results
   */
  async renderNightlySnapshot(orgId, snapshotDate, options = {}) {
    const startTime = Date.now();
    this.logger.info(`Rendering snapshot to Git: ${orgId}/${snapshotDate}`);

    try {
      const db = this.orchestrator.db;

      // Get metadata objects from Arango
      const metadataObjects = await this.getSnapshotMetadata(db, orgId, snapshotDate);
      this.logger.info(`Fetched ${metadataObjects.length} metadata objects from Arango`);

      if (metadataObjects.length === 0) {
        this.logger.warn('No metadata objects found for snapshot');
        return {
          success: false,
          error: 'No metadata objects found'
        };
      }

      // Serialize to filesystem
      const snapshotPath = path.join(this.gitRepoPath, 'snapshots', orgId, snapshotDate);
      await fs.mkdir(snapshotPath, { recursive: true });

      const filesWritten = await this.serializeMetadataToFiles(metadataObjects, snapshotPath);
      this.logger.info(`Wrote ${filesWritten} files to ${snapshotPath}`);

      // Commit to Git
      const commitResult = await this.commitSnapshot(orgId, snapshotDate, filesWritten);

      // Create tag
      if (options.createTag !== false) {
        await this.createSnapshotTag(orgId, snapshotDate);
      }

      // Push to remote (if configured)
      if (options.push !== false && this.gitRemoteUrl) {
        await this.pushToRemote();
      }

      this.metrics.snapshotsRendered++;
      this.metrics.filesWritten += filesWritten;
      this.metrics.gitCommits++;

      const duration = Date.now() - startTime;

      return {
        success: true,
        orgId,
        snapshotDate,
        filesWritten,
        commitHash: commitResult.commitHash,
        tag: `snapshot-${orgId}-${snapshotDate}`,
        duration
      };

    } catch (error) {
      this.logger.error('Snapshot rendering failed:', error);
      this.metrics.errors++;
      throw error;
    }
  }

  /**
   * Run scheduled snapshot for all active orgs (called by BackgroundServiceManager)
   * Wrapper method with no parameters for nightly automation
   */
  async runScheduledSnapshot() {
    try {
      this.logger.info('🕐 Running scheduled snapshot export for all orgs...');

      // Get all active orgs from registry (returns {inbound: [], outbound: []})
      const orgsData = await this.orchestrator.orgRegistry.getAllOrgs();
      const allOrgs = [...(orgsData.inbound || []), ...(orgsData.outbound || [])];
      const activeOrgs = allOrgs.filter(org => org.active !== false);

      this.logger.info(`Found ${activeOrgs.length} active orgs for snapshot export`);

      // Get today's date (YYYY-MM-DD format)
      const today = new Date();
      const snapshotDate = today.toISOString().split('T')[0];

      const results = [];

      for (const org of activeOrgs) {
        try {
          this.logger.info(`📊 Running snapshot export for org: ${org.orgId} (${org.name})`);

          // Render snapshot to Git
          const snapshotResult = await this.renderNightlySnapshot(org.orgId, snapshotDate, {
            createTag: true,
            push: true // Push to remote if configured
          });

          if (snapshotResult.success) {
            results.push({
              orgId: org.orgId,
              filesWritten: snapshotResult.filesWritten,
              commitHash: snapshotResult.commitHash,
              tag: snapshotResult.tag
            });
          } else {
            this.logger.warn(`Snapshot failed for ${org.orgId}: ${snapshotResult.error}`);
          }

        } catch (orgError) {
          this.logger.error(`Failed snapshot export for ${org.orgId}:`, {
            error: orgError.message,
            orgId: org.orgId
          });
        }
      }

      this.logger.info('✅ Scheduled snapshot export complete for all orgs');
      return {
        success: true,
        snapshotDate,
        orgsProcessed: results.length,
        totalFilesWritten: results.reduce((sum, r) => sum + (r.filesWritten || 0), 0),
        snapshots: results
      };
    } catch (error) {
      this.logger.error('Failed to run scheduled snapshot:', error);
      throw error;
    }
  }

  /**
   * Get metadata objects from Arango snapshot
   * Uses org-specific collections for comprehensive field-level snapshots
   *
   * @param {Object} db - ArangoDB database
   * @param {string} orgId - Organization ID
   * @param {string} snapshotDate - Snapshot date (YYYY-MM-DD format)
   * @returns {Array} Metadata objects
   */
  async getSnapshotMetadata(db, orgId, snapshotDate) {
    const allObjects = [];

    // 1. Get fields from org-specific fields collection (most granular - Object.Field level)
    const fieldsCollection = `org_${orgId}_fields`;
    try {
      const fieldsCol = db.collection(fieldsCollection);
      if (await fieldsCol.exists()) {
        const fieldsCursor = await db.query(`
          FOR f IN @@collection
            RETURN {
              fullName: f.fullName,
              type: 'Field',
              objectName: f.objectName,
              fieldName: f.name,
              dataType: f.dataType,
              label: f.label,
              isCustom: f.isCustom,
              hash: f._rev,
              content: {
                dataType: f.dataType,
                label: f.label,
                description: f.description,
                isNillable: f.isNillable,
                length: f.length,
                precision: f.precision,
                scale: f.scale
              }
            }
        `, { '@collection': fieldsCollection });
        const fields = await fieldsCursor.all();
        allObjects.push(...fields);
        this.logger.info(`Fetched ${fields.length} fields from ${fieldsCollection}`);
      }
    } catch (e) {
      this.logger.warn(`Failed to query ${fieldsCollection}:`, e.message);
    }

    // 2. Get objects from org-specific objects collection
    const objectsCollection = `org_${orgId}_objects`;
    try {
      const objectsCol = db.collection(objectsCollection);
      if (await objectsCol.exists()) {
        const objectsCursor = await db.query(`
          FOR obj IN @@collection
            RETURN {
              fullName: obj.name || obj._key,
              type: obj.type || 'CustomObject',
              label: obj.label,
              apiName: obj.apiName,
              keyPrefix: obj.keyPrefix,
              isCustom: obj.isCustom,
              fieldCount: obj.fieldCount,
              hash: obj._rev,
              content: {
                label: obj.label,
                labelPlural: obj.labelPlural,
                isQueryable: obj.isQueryable,
                isSearchable: obj.isSearchable
              }
            }
        `, { '@collection': objectsCollection });
        const objects = await objectsCursor.all();
        allObjects.push(...objects);
        this.logger.info(`Fetched ${objects.length} objects from ${objectsCollection}`);
      }
    } catch (e) {
      this.logger.warn(`Failed to query ${objectsCollection}:`, e.message);
    }

    // 3. Fallback to legacy metadata_objects if no org-specific data
    if (allObjects.length === 0) {
      this.logger.info('No org-specific data found, falling back to metadata_objects');
      const startOfDay = new Date(snapshotDate);
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(snapshotDate);
      endOfDay.setHours(23, 59, 59, 999);

      const startTimestamp = startOfDay.getTime();
      const endTimestamp = endOfDay.getTime();

      const cursor = await db.query(`
        FOR obj IN metadata_objects
          FILTER obj.orgId == @orgId
          AND obj.snapshotId >= @startSnapshotId
          AND obj.snapshotId <= @endSnapshotId
          RETURN obj
      `, {
        orgId,
        startSnapshotId: `snapshot_${startTimestamp}`,
        endSnapshotId: `snapshot_${endTimestamp}`
      });

      return await cursor.all();
    }

    return allObjects;
  }

  /**
   * Serialize metadata objects to filesystem
   *
   * @param {Array} metadataObjects - Metadata objects from Arango
   * @param {string} basePath - Base directory path
   * @returns {number} Number of files written
   */
  async serializeMetadataToFiles(metadataObjects, basePath) {
    let filesWritten = 0;

    // Group objects by type
    const byType = new Map();
    for (const obj of metadataObjects) {
      if (!byType.has(obj.type)) {
        byType.set(obj.type, []);
      }
      byType.get(obj.type).push(obj);
    }

    // Write each type to its directory
    for (const [type, objects] of byType) {
      const typeDir = this.getDirectoryForType(type);
      const typePath = path.join(basePath, typeDir);
      await fs.mkdir(typePath, { recursive: true });

      for (const obj of objects) {
        const fileName = this.getFileNameForObject(obj);
        const filePath = path.join(typePath, fileName);
        const content = this.serializeObject(obj);

        await fs.writeFile(filePath, content, 'utf8');
        filesWritten++;
      }
    }

    // Write manifest file
    const manifest = {
      orgId: metadataObjects[0]?.orgId,
      snapshotDate: metadataObjects[0]?.snapshotDate,
      totalObjects: metadataObjects.length,
      objectsByType: Array.from(byType.entries()).map(([type, objs]) => ({
        type,
        count: objs.length
      })),
      generatedAt: new Date().toISOString()
    };

    await fs.writeFile(
      path.join(basePath, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf8'
    );
    filesWritten++;

    return filesWritten;
  }

  /**
   * Get directory name for metadata type
   *
   * @param {string} type - Metadata type
   * @returns {string} Directory name
   */
  getDirectoryForType(type) {
    const typeMap = {
      'Field': 'fields',
      'CustomField': 'fields',
      'CustomObject': 'objects',
      'StandardObject': 'objects',
      'ApexClass': 'classes',
      'ApexTrigger': 'triggers',
      'Flow': 'flows',
      'Layout': 'layouts',
      'FlexiPage': 'flexipages',
      'PermissionSet': 'permissionsets',
      'Profile': 'profiles',
      'Workflow': 'workflows',
      'ValidationRule': 'validationRules'
    };

    return typeMap[type] || 'other';
  }

  /**
   * Get file name for metadata object
   *
   * @param {Object} obj - Metadata object
   * @returns {string} File name
   */
  getFileNameForObject(obj) {
    const sanitizedName = obj.fullName.replace(/[^a-zA-Z0-9_]/g, '_');

    const extensionMap = {
      'ApexClass': 'cls',
      'ApexTrigger': 'trigger',
      'Flow': 'flow',
      'default': 'xml'
    };

    const extension = extensionMap[obj.type] || extensionMap.default;

    return `${sanitizedName}.${extension}`;
  }

  /**
   * Serialize metadata object to string content
   *
   * @param {Object} obj - Metadata object
   * @returns {string} Serialized content
   */
  serializeObject(obj) {
    // If rawContent exists, use it (original from Salesforce)
    if (obj.rawContent) {
      return obj.rawContent;
    }

    // Otherwise, serialize from parsed content
    if (obj.content?.xml) {
      return obj.content.xml;
    }

    if (obj.content?.body) {
      return obj.content.body;
    }

    // Fallback: JSON representation
    return JSON.stringify(obj, null, 2);
  }

  /**
   * Commit snapshot to Git
   *
   * @param {string} orgId - Organization ID
   * @param {string} snapshotDate - Snapshot date
   * @param {number} filesWritten - Number of files written
   * @returns {Object} Commit result
   */
  async commitSnapshot(orgId, snapshotDate, filesWritten) {
    try {
      // Stage all changes
      await execAsync('git add .', { cwd: this.gitRepoPath });

      // Commit with descriptive message
      const commitMessage = `Snapshot ${orgId} - ${snapshotDate}\n\nRendered ${filesWritten} metadata files\n\nGenerated by Servient Platform`;

      const { stdout } = await execAsync(`git commit -m "${commitMessage}"`, { cwd: this.gitRepoPath });

      // Get commit hash
      const { stdout: commitHash } = await execAsync('git rev-parse HEAD', { cwd: this.gitRepoPath });

      return {
        commitHash: commitHash.trim(),
        message: commitMessage
      };

    } catch (error) {
      // If no changes, that's okay
      if (error.message.includes('nothing to commit')) {
        this.logger.info('No changes to commit');
        return {
          commitHash: null,
          message: 'No changes'
        };
      }
      throw error;
    }
  }

  /**
   * Create Git tag for snapshot
   *
   * @param {string} orgId - Organization ID
   * @param {string} snapshotDate - Snapshot date
   */
  async createSnapshotTag(orgId, snapshotDate) {
    const tagName = `snapshot-${orgId}-${snapshotDate}`;

    try {
      await execAsync(`git tag -a ${tagName} -m "Snapshot ${orgId} ${snapshotDate}"`, {
        cwd: this.gitRepoPath
      });
      this.logger.info(`Created tag: ${tagName}`);
    } catch (error) {
      if (error.message.includes('already exists')) {
        this.logger.warn(`Tag ${tagName} already exists`);
      } else {
        throw error;
      }
    }
  }

  /**
   * Push to remote repository
   */
  async pushToRemote() {
    if (!this.gitRemoteUrl) {
      this.logger.warn('No remote URL configured, skipping push');
      return;
    }

    try {
      await execAsync(`git push origin ${this.gitBranch}`, { cwd: this.gitRepoPath });
      await execAsync('git push --tags', { cwd: this.gitRepoPath });
      this.logger.info('Pushed to remote repository');
    } catch (error) {
      this.logger.error('Failed to push to remote:', error.message);
      // Don't throw - push failure shouldn't fail the entire operation
    }
  }

  /**
   * Get snapshot from Git for historical diff
   *
   * Used by DiffEngineService for historical comparisons.
   *
   * @param {string} orgId - Organization ID
   * @param {string} dateOrTag - Date (YYYY-MM-DD) or Git tag
   * @returns {Object} Snapshot data
   */
  async getSnapshotFromGit(orgId, dateOrTag) {
    try {
      const snapshotPath = path.join(this.gitRepoPath, 'snapshots', orgId, dateOrTag);

      // Checkout the specific tag/commit if specified
      if (dateOrTag !== 'latest' && !dateOrTag.match(/^\d{4}-\d{2}-\d{2}$/)) {
        // It's a tag or commit hash
        await execAsync(`git checkout ${dateOrTag}`, { cwd: this.gitRepoPath });
      }

      // Read manifest
      const manifestPath = path.join(snapshotPath, 'manifest.json');
      const manifestContent = await fs.readFile(manifestPath, 'utf8');
      const manifest = JSON.parse(manifestContent);

      // Read metadata objects
      const objects = [];

      for (const typeInfo of manifest.objectsByType) {
        const typeDir = this.getDirectoryForType(typeInfo.type);
        const typePath = path.join(snapshotPath, typeDir);

        try {
          const files = await fs.readdir(typePath);

          for (const file of files) {
            const filePath = path.join(typePath, file);
            const content = await fs.readFile(filePath, 'utf8');
            const hash = this.computeHash(content);

            objects.push({
              fullName: file.replace(/\.(cls|trigger|flow|xml)$/, ''),
              type: typeInfo.type,
              hash,
              content
            });
          }
        } catch (error) {
          this.logger.warn(`Failed to read ${typeDir}:`, error.message);
        }
      }

      // Checkout back to main branch
      await execAsync(`git checkout ${this.gitBranch}`, { cwd: this.gitRepoPath });

      return {
        date: manifest.snapshotDate,
        commit: dateOrTag,
        objects,
        manifest
      };

    } catch (error) {
      this.logger.error('Failed to get snapshot from Git:', error);
      return null;
    }
  }

  /**
   * Compute content hash (same as DiffEngine uses)
   *
   * @param {string} content - File content
   * @returns {string} SHA-256 hash
   */
  computeHash(content) {
    const crypto = require('crypto');
    return crypto.createHash('sha256').update(content).digest('hex');
  }

  /**
   * List available snapshots in Git
   *
   * @param {string} orgId - Organization ID (optional)
   * @returns {Array} Available snapshots
   */
  async listSnapshots(orgId = null) {
    try {
      const snapshotsPath = orgId
        ? path.join(this.gitRepoPath, 'snapshots', orgId)
        : path.join(this.gitRepoPath, 'snapshots');

      const orgs = orgId ? [orgId] : await fs.readdir(snapshotsPath);

      const snapshots = [];

      for (const org of orgs) {
        const orgPath = path.join(this.gitRepoPath, 'snapshots', org);

        try {
          const dates = await fs.readdir(orgPath);

          for (const date of dates) {
            const manifestPath = path.join(orgPath, date, 'manifest.json');

            try {
              const manifestContent = await fs.readFile(manifestPath, 'utf8');
              const manifest = JSON.parse(manifestContent);

              snapshots.push({
                orgId: org,
                date,
                objectCount: manifest.totalObjects,
                generatedAt: manifest.generatedAt
              });
            } catch (error) {
              // Skip if manifest doesn't exist
            }
          }
        } catch (error) {
          this.logger.warn(`Failed to read org directory ${org}:`, error.message);
        }
      }

      return snapshots.sort((a, b) => b.date.localeCompare(a.date));

    } catch (error) {
      this.logger.error('Failed to list snapshots:', error);
      return [];
    }
  }

  /**
   * Get service metrics
   */
  getMetrics() {
    return { ...this.metrics };
  }
}
