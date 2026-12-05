/**
 * ISVRegistry - Stores and manages ISV-created apps in ArangoDB
 *
 * Provides:
 * - App deployment and versioning
 * - App discovery and listing
 * - Namespace isolation
 * - App lifecycle management (draft, published, deprecated)
 */

import { Logger } from '../../utils/logger.js';

export class ISVRegistry {
  constructor(options = {}) {
    this.logger = new Logger('ISVRegistry');
    this.arango = options.arango;
    this.collectionName = 'isv_apps';
    this.versionsCollectionName = 'isv_app_versions';
    this.initialized = false;
  }

  /**
   * Initialize the registry with ArangoDB connection
   */
  async initialize(context) {
    if (this.initialized) return;

    if (context.arango) {
      this.arango = context.arango;
    }

    if (!this.arango?.db) {
      this.logger.warn('ArangoDB not available - ISVRegistry will use memory storage');
      this.apps = new Map();
      this.initialized = true;
      return;
    }

    // Ensure collections exist
    await this.ensureCollections();

    this.initialized = true;
    this.logger.info('ISVRegistry initialized');
  }

  /**
   * Ensure required collections exist
   */
  async ensureCollections() {
    const db = this.arango.db;

    // Main apps collection
    try {
      const collection = db.collection(this.collectionName);
      const exists = await collection.exists();
      if (!exists) {
        await db.createCollection(this.collectionName);
        this.logger.info(`Created collection: ${this.collectionName}`);

        // Create indexes
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['appId'],
          unique: true
        });
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['namespace']
        });
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['userId']
        });
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['status']
        });
      }
    } catch (error) {
      this.logger.error('Error creating apps collection:', error);
    }

    // Versions collection for history
    try {
      const versionsCol = db.collection(this.versionsCollectionName);
      const exists = await versionsCol.exists();
      if (!exists) {
        await db.createCollection(this.versionsCollectionName);
        this.logger.info(`Created collection: ${this.versionsCollectionName}`);

        await versionsCol.ensureIndex({
          type: 'persistent',
          fields: ['appId', 'version']
        });
      }
    } catch (error) {
      this.logger.error('Error creating versions collection:', error);
    }
  }

  /**
   * Deploy an app to the registry
   */
  async deployApp(appData) {
    const {
      appId,
      name,
      namespace,
      motif,
      intents,
      recipes,
      dataMapping,
      userId,
      organizationId
    } = appData;

    if (!appId || !name || !namespace) {
      throw new Error('appId, name, and namespace are required');
    }

    const now = new Date().toISOString();

    // Check if app already exists
    const existing = await this.getApp(appId);

    if (existing) {
      // Update existing app - increment version
      const newVersion = this.incrementVersion(existing.version || '1.0.0');

      // Archive current version
      await this.archiveVersion(existing);

      // Update app
      const updated = {
        ...existing,
        name,
        motif,
        intents,
        recipes,
        dataMapping,
        version: newVersion,
        updatedAt: now,
        updatedBy: userId
      };

      if (this.arango?.db) {
        const collection = this.arango.db.collection(this.collectionName);
        await collection.update(existing._key, updated);
      } else {
        this.apps.set(appId, updated);
      }

      this.logger.info(`Updated ISV app: ${appId} to version ${newVersion}`);

      return {
        appId,
        version: newVersion,
        status: 'updated',
        deployedAt: now
      };
    }

    // Create new app
    const app = {
      _key: appId,
      appId,
      name,
      namespace,
      version: '1.0.0',
      status: 'published',

      // Artifacts
      motif,
      intents,
      recipes,
      dataMapping,

      // Metadata
      userId,
      organizationId,
      createdAt: now,
      updatedAt: now,
      createdBy: userId,
      updatedBy: userId,

      // Usage stats
      stats: {
        executions: 0,
        lastExecuted: null,
        errors: 0
      }
    };

    if (this.arango?.db) {
      const collection = this.arango.db.collection(this.collectionName);
      await collection.save(app);
    } else {
      this.apps.set(appId, app);
    }

    this.logger.info(`Deployed new ISV app: ${appId}`);

    return {
      appId,
      version: '1.0.0',
      status: 'published',
      deployedAt: now
    };
  }

  /**
   * Archive a version to history
   */
  async archiveVersion(app) {
    const version = {
      appId: app.appId,
      version: app.version,
      motif: app.motif,
      intents: app.intents,
      recipes: app.recipes,
      dataMapping: app.dataMapping,
      archivedAt: new Date().toISOString(),
      archivedBy: app.updatedBy
    };

    if (this.arango?.db) {
      const collection = this.arango.db.collection(this.versionsCollectionName);
      await collection.save(version);
    }

    this.logger.info(`Archived ${app.appId} version ${app.version}`);
  }

  /**
   * Get an app by ID
   */
  async getApp(appId) {
    if (this.arango?.db) {
      try {
        const collection = this.arango.db.collection(this.collectionName);
        const doc = await collection.document(appId);
        return doc;
      } catch (error) {
        if (error.code === 404 || error.isArangoError) {
          return null;
        }
        throw error;
      }
    }

    return this.apps?.get(appId) || null;
  }

  /**
   * List apps for a user or namespace
   */
  async listApps(options = {}) {
    const { userId, namespace, status, limit = 50, offset = 0 } = options;

    if (this.arango?.db) {
      let aql = `FOR app IN ${this.collectionName}`;
      const filters = [];
      const bindVars = {};

      if (userId) {
        filters.push('app.userId == @userId');
        bindVars.userId = userId;
      }
      if (namespace) {
        filters.push('app.namespace == @namespace');
        bindVars.namespace = namespace;
      }
      if (status) {
        filters.push('app.status == @status');
        bindVars.status = status;
      }

      if (filters.length > 0) {
        aql += ` FILTER ${filters.join(' AND ')}`;
      }

      aql += ` SORT app.updatedAt DESC LIMIT @offset, @limit RETURN app`;
      bindVars.offset = offset;
      bindVars.limit = limit;

      try {
        const cursor = await this.arango.db.query(aql, bindVars);
        return await cursor.all();
      } catch (error) {
        this.logger.error('Error listing apps:', error);
        return [];
      }
    }

    // In-memory fallback
    let apps = Array.from(this.apps?.values() || []);

    if (userId) {
      apps = apps.filter(a => a.userId === userId);
    }
    if (namespace) {
      apps = apps.filter(a => a.namespace === namespace);
    }
    if (status) {
      apps = apps.filter(a => a.status === status);
    }

    apps.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

    return apps.slice(offset, offset + limit);
  }

  /**
   * Delete an app
   */
  async deleteApp(appId, userId) {
    const app = await this.getApp(appId);

    if (!app) {
      throw new Error(`App not found: ${appId}`);
    }

    if (app.userId !== userId) {
      throw new Error('Not authorized to delete this app');
    }

    if (this.arango?.db) {
      const collection = this.arango.db.collection(this.collectionName);
      await collection.remove(appId);
    } else {
      this.apps.delete(appId);
    }

    this.logger.info(`Deleted ISV app: ${appId}`);

    return { deleted: true, appId };
  }

  /**
   * Update app status
   */
  async updateStatus(appId, status, userId) {
    const validStatuses = ['draft', 'published', 'deprecated', 'archived'];

    if (!validStatuses.includes(status)) {
      throw new Error(`Invalid status: ${status}`);
    }

    const app = await this.getApp(appId);

    if (!app) {
      throw new Error(`App not found: ${appId}`);
    }

    if (app.userId !== userId) {
      throw new Error('Not authorized to update this app');
    }

    const update = {
      status,
      updatedAt: new Date().toISOString(),
      updatedBy: userId
    };

    if (this.arango?.db) {
      const collection = this.arango.db.collection(this.collectionName);
      await collection.update(appId, update);
    } else {
      Object.assign(app, update);
    }

    this.logger.info(`Updated ${appId} status to ${status}`);

    return { appId, status };
  }

  /**
   * Record app execution for analytics
   */
  async recordExecution(appId, success = true) {
    const app = await this.getApp(appId);

    if (!app) return;

    const update = {
      'stats.executions': (app.stats?.executions || 0) + 1,
      'stats.lastExecuted': new Date().toISOString()
    };

    if (!success) {
      update['stats.errors'] = (app.stats?.errors || 0) + 1;
    }

    if (this.arango?.db) {
      try {
        const collection = this.arango.db.collection(this.collectionName);
        await collection.update(appId, update);
      } catch (error) {
        this.logger.warn(`Error recording execution for ${appId}:`, error.message);
      }
    } else if (app) {
      app.stats = app.stats || { executions: 0, errors: 0 };
      app.stats.executions++;
      app.stats.lastExecuted = new Date().toISOString();
      if (!success) app.stats.errors++;
    }
  }

  /**
   * Get app version history
   */
  async getVersionHistory(appId, limit = 10) {
    if (this.arango?.db) {
      const aql = `
        FOR v IN ${this.versionsCollectionName}
        FILTER v.appId == @appId
        SORT v.archivedAt DESC
        LIMIT @limit
        RETURN {
          version: v.version,
          archivedAt: v.archivedAt,
          archivedBy: v.archivedBy
        }
      `;

      try {
        const cursor = await this.arango.db.query(aql, { appId, limit });
        return await cursor.all();
      } catch (error) {
        this.logger.error('Error getting version history:', error);
        return [];
      }
    }

    return [];
  }

  /**
   * Restore a previous version
   */
  async restoreVersion(appId, version, userId) {
    if (!this.arango?.db) {
      throw new Error('Version history requires ArangoDB');
    }

    // Get the archived version
    const aql = `
      FOR v IN ${this.versionsCollectionName}
      FILTER v.appId == @appId AND v.version == @version
      LIMIT 1
      RETURN v
    `;

    const cursor = await this.arango.db.query(aql, { appId, version });
    const versions = await cursor.all();

    if (versions.length === 0) {
      throw new Error(`Version ${version} not found for app ${appId}`);
    }

    const archivedVersion = versions[0];

    // Deploy the archived version (this archives current and restores old)
    return await this.deployApp({
      appId,
      name: archivedVersion.motif.name,
      namespace: (await this.getApp(appId)).namespace,
      motif: archivedVersion.motif,
      intents: archivedVersion.intents,
      recipes: archivedVersion.recipes,
      dataMapping: archivedVersion.dataMapping,
      userId
    });
  }

  /**
   * Get apps available in a namespace (for loading into platform)
   */
  async getNamespaceApps(namespace) {
    const apps = await this.listApps({ namespace, status: 'published' });

    // Return in format suitable for AppLoader
    return apps.map(app => ({
      appId: app.appId,
      name: app.name,
      motif: app.motif,
      intents: app.intents,
      recipes: app.recipes,
      dataMapping: app.dataMapping,
      version: app.version,
      source: 'isv-registry'
    }));
  }

  /**
   * Helper: Increment semantic version
   */
  incrementVersion(version) {
    const parts = version.split('.').map(Number);
    parts[2] = (parts[2] || 0) + 1;
    return parts.join('.');
  }
}

// Singleton instance
let instance = null;

export function getISVRegistry() {
  if (!instance) {
    instance = new ISVRegistry();
  }
  return instance;
}

export default ISVRegistry;
