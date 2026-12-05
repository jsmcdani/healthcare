// src/services/OrgAccessControlService.js
/**
 * OrgAccessControlService - Manages user-to-organization access control
 * Supports multi-org access for enterprise customers with data segregation requirements
 */

import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';

export class OrgAccessControlService extends EventEmitter {
  constructor(db, redisClient) {
    super();

    this.db = db;
    this.redisClient = redisClient;
    this.logger = new Logger('OrgAccessControl');
    this.cachePrefix = 'user:org_access';
    this.cacheTTL = 300; // 5 minutes
  }

  /**
   * Get accessible orgs for a user with caching
   * @param {string} userId - User ID or username
   * @returns {Promise<Object>} - { accessible_orgs: [], permissions: {}, role: string }
   */
  async getUserOrgPermissions(userId) {
    // Check cache first
    const cacheKey = `${this.cachePrefix}:${userId}`;

    try {
      const cached = await this.redisClient.get(cacheKey);
      if (cached) {
        this.logger.debug('Cache hit for user org permissions', { userId });
        return JSON.parse(cached);
      }
    } catch (error) {
      this.logger.warn('Cache read error, continuing to database', { userId, error: error.message });
    }

    // Query database
    const usersCollection = this.db.collection('users');

    try {
      // Try to find user by _key first, then by username
      let user;
      try {
        user = await usersCollection.document(userId);
      } catch {
        const cursor = await this.db.query(`
          FOR user IN users
          FILTER user.username == @userId
          LIMIT 1
          RETURN user
        `, { userId });

        const users = await cursor.all();
        if (users.length === 0) {
          throw new Error(`User not found: ${userId}`);
        }
        user = users[0];
      }

      // Build permissions object
      const permissions = {
        accessible_orgs: user.accessible_orgs || (user.orgId ? [user.orgId] : []),
        org_permissions: user.org_permissions || {},
        role: user.role || 'user',
        permissions: user.permissions || []
      };

      // Handle wildcard admin access
      if (permissions.accessible_orgs.includes('*')) {
        const allOrgs = await this.getAllOrgIds();
        permissions.accessible_orgs = allOrgs;
      }

      // Cache for 5 minutes
      try {
        await this.redisClient.setEx(
          cacheKey,
          this.cacheTTL,
          JSON.stringify(permissions)
        );
      } catch (error) {
        this.logger.warn('Failed to cache user permissions', { userId, error: error.message });
      }

      return permissions;

    } catch (error) {
      this.logger.error('Failed to get user org permissions', { userId, error: error.message });
      throw error;
    }
  }

  /**
   * Get all org IDs from organizations collection
   */
  async getAllOrgIds() {
    const cursor = await this.db.query(`
      FOR org IN organizations
      RETURN org.orgId || org.salesforceOrgId || org._key
    `);

    return await cursor.all();
  }

  /**
   * Check if user has access to a specific org
   */
  async hasOrgAccess(userId, orgId) {
    const permissions = await this.getUserOrgPermissions(userId);
    return permissions.accessible_orgs.includes(orgId);
  }

  /**
   * Add org access to a user
   */
  async grantOrgAccess(userId, orgId, orgPermissions = ['read', 'analyze', 'report']) {
    const usersCollection = this.db.collection('users');

    try {
      // Get current user
      const cursor = await this.db.query(`
        FOR user IN users
        FILTER user.username == @userId || user._key == @userId
        LIMIT 1
        RETURN user
      `, { userId });

      const users = await cursor.all();
      if (users.length === 0) {
        throw new Error(`User not found: ${userId}`);
      }

      const user = users[0];

      // Update accessible_orgs
      const accessibleOrgs = user.accessible_orgs || (user.orgId ? [user.orgId] : []);
      if (!accessibleOrgs.includes(orgId)) {
        accessibleOrgs.push(orgId);
      }

      // Update org_permissions
      const orgPerms = user.org_permissions || {};
      orgPerms[orgId] = orgPermissions;

      // Save to database
      await usersCollection.update(user._key, {
        accessible_orgs: accessibleOrgs,
        org_permissions: orgPerms,
        updatedAt: new Date().toISOString()
      });

      // Clear cache
      await this.clearUserCache(userId);

      this.emit('org:access:granted', { userId, orgId, permissions: orgPermissions });

      this.logger.info('Granted org access to user', { userId, orgId, permissions: orgPermissions });

      return { success: true, orgId, permissions: orgPermissions };

    } catch (error) {
      this.logger.error('Failed to grant org access', { userId, orgId, error: error.message });
      throw error;
    }
  }

  /**
   * Remove org access from a user
   */
  async revokeOrgAccess(userId, orgId) {
    const usersCollection = this.db.collection('users');

    try {
      // Get current user
      const cursor = await this.db.query(`
        FOR user IN users
        FILTER user.username == @userId || user._key == @userId
        LIMIT 1
        RETURN user
      `, { userId });

      const users = await cursor.all();
      if (users.length === 0) {
        throw new Error(`User not found: ${userId}`);
      }

      const user = users[0];

      // Remove from accessible_orgs
      const accessibleOrgs = (user.accessible_orgs || []).filter(id => id !== orgId);

      // Remove from org_permissions
      const orgPerms = user.org_permissions || {};
      delete orgPerms[orgId];

      // Save to database
      await usersCollection.update(user._key, {
        accessible_orgs: accessibleOrgs,
        org_permissions: orgPerms,
        updatedAt: new Date().toISOString()
      });

      // Clear cache
      await this.clearUserCache(userId);

      this.emit('org:access:revoked', { userId, orgId });

      this.logger.info('Revoked org access from user', { userId, orgId });

      return { success: true, orgId };

    } catch (error) {
      this.logger.error('Failed to revoke org access', { userId, orgId, error: error.message });
      throw error;
    }
  }

  /**
   * Bulk grant access to multiple users
   */
  async bulkGrantOrgAccess(userIds, orgId, orgPermissions = ['read', 'analyze', 'report']) {
    const results = {
      success: [],
      failed: []
    };

    for (const userId of userIds) {
      try {
        await this.grantOrgAccess(userId, orgId, orgPermissions);
        results.success.push(userId);
      } catch (error) {
        results.failed.push({ userId, error: error.message });
      }
    }

    this.logger.info('Bulk grant org access completed', {
      orgId,
      totalUsers: userIds.length,
      successful: results.success.length,
      failed: results.failed.length
    });

    return results;
  }

  /**
   * Clear user permissions cache
   */
  async clearUserCache(userId) {
    const cacheKey = `${this.cachePrefix}:${userId}`;

    try {
      await this.redisClient.del(cacheKey);
      this.logger.debug('Cleared user cache', { userId });
    } catch (error) {
      this.logger.warn('Failed to clear user cache', { userId, error: error.message });
    }
  }

  /**
   * Migrate users from single orgId to accessible_orgs array
   */
  async migrateUsersToMultiOrg() {
    this.logger.info('Starting user migration to multi-org model...');

    const cursor = await this.db.query(`
      FOR user IN users
      FILTER user.orgId != null AND user.accessible_orgs == null
      RETURN user
    `);

    const users = await cursor.all();
    this.logger.info(`Found ${users.length} users to migrate`);

    const usersCollection = this.db.collection('users');
    let migrated = 0;

    for (const user of users) {
      try {
        await usersCollection.update(user._key, {
          accessible_orgs: [user.orgId],
          org_permissions: {
            [user.orgId]: user.permissions || ['read']
          },
          updatedAt: new Date().toISOString()
        });

        migrated++;
      } catch (error) {
        this.logger.error('Failed to migrate user', { userId: user._key, error: error.message });
      }
    }

    this.logger.info(`Migration complete: ${migrated}/${users.length} users migrated`);

    return { total: users.length, migrated, failed: users.length - migrated };
  }

  /**
   * Get access audit log for an org
   */
  async getOrgAccessAudit(orgId) {
    const cursor = await this.db.query(`
      FOR user IN users
      FILTER @orgId IN user.accessible_orgs || user.orgId == @orgId
      RETURN {
        userId: user._key,
        username: user.username,
        role: user.role,
        permissions: user.org_permissions[@orgId] || user.permissions,
        lastLogin: user.lastLogin,
        status: user.status
      }
    `, { orgId });

    return await cursor.all();
  }
}
