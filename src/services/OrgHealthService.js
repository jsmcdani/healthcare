// src/services/OrgHealthService.js
/**
 * OrgHealthService - Tracks organization health and sync status
 * Provides visual health indicators based on connection status and sync timing
 */

import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';

export class OrgHealthService extends EventEmitter {
  constructor(db, redisClient) {
    super();

    this.db = db;
    this.redisClient = redisClient;
    this.logger = new Logger('OrgHealth');
    this.cachePrefix = 'org:health';
    this.cacheTTL = 60; // 1 minute cache

    // Health thresholds (in minutes)
    this.thresholds = {
      green: 15,    // < 15 minutes: healthy
      yellow: 60    // 15-60 minutes: delayed
      // > 60 minutes: unhealthy (red)
    };
  }

  /**
   * Get health status for a single org
   * @param {string} orgId - Organization ID
   * @returns {Promise<Object>} - Health status object
   */
  async getOrgHealth(orgId) {
    // Check cache first
    const cacheKey = `${this.cachePrefix}:${orgId}`;

    try {
      const cached = await this.redisClient.get(cacheKey);
      if (cached) {
        this.logger.debug('Cache hit for org health', { orgId });
        return JSON.parse(cached);
      }
    } catch (error) {
      this.logger.warn('Cache read error, continuing to database', { orgId, error: error.message });
    }

    // Get org data from database
    try {
      const org = await this.getOrgFromDatabase(orgId);

      if (!org) {
        return {
          status: 'unknown',
          indicator: 'gray',
          message: 'Organization not found',
          last_update: null
        };
      }

      const health = this.calculateHealthStatus(org);

      // Cache for 1 minute
      try {
        await this.redisClient.setEx(
          cacheKey,
          this.cacheTTL,
          JSON.stringify(health)
        );
      } catch (error) {
        this.logger.warn('Failed to cache org health', { orgId, error: error.message });
      }

      return health;

    } catch (error) {
      this.logger.error('Failed to get org health', { orgId, error: error.message });

      return {
        status: 'error',
        indicator: 'red',
        message: 'Error fetching org health',
        last_update: null,
        error: error.message
      };
    }
  }

  /**
   * Get org record from database
   */
  async getOrgFromDatabase(orgId) {
    const cursor = await this.db.query(`
      FOR org IN organizations
      FILTER org.orgId == @orgId
        OR org.salesforceOrgId == @orgId
        OR org._key == @orgId
      LIMIT 1
      RETURN org
    `, { orgId });

    const orgs = await cursor.all();
    return orgs.length > 0 ? orgs[0] : null;
  }

  /**
   * Calculate health status based on last sync time and connection status
   */
  calculateHealthStatus(org) {
    // Check if org has valid connection info
    if (!org.status || org.status === 'inactive') {
      return {
        status: 'inactive',
        indicator: 'gray',
        message: 'Organization inactive',
        last_update: org.lastUpdated || org.updatedAt
      };
    }

    // Check for explicit error status
    if (org.status === 'error' || org.connectionStatus === 'error') {
      return {
        status: 'unhealthy',
        indicator: 'red',
        message: org.errorMessage || 'Connection error',
        last_update: org.lastUpdated || org.updatedAt
      };
    }

    // Get last sync time
    const lastSyncTime = org.lastSyncTime || org.lastSync || org.last_sync || org.lastUpdated || org.updatedAt;

    if (!lastSyncTime) {
      return {
        status: 'unknown',
        indicator: 'yellow',
        message: 'No sync data available',
        last_update: null
      };
    }

    // Calculate minutes since last sync
    const lastSync = new Date(lastSyncTime);
    const now = new Date();
    const minutesAgo = Math.floor((now.getTime() - lastSync.getTime()) / 1000 / 60);

    // Determine health status based on thresholds
    let health;

    if (minutesAgo < this.thresholds.green) {
      health = {
        status: 'healthy',
        indicator: 'green',
        message: 'Connected & Synced',
        last_update: lastSync.toISOString(),
        minutes_ago: minutesAgo
      };
    } else if (minutesAgo < this.thresholds.yellow) {
      health = {
        status: 'delayed',
        indicator: 'yellow',
        message: 'Sync delayed',
        last_update: lastSync.toISOString(),
        minutes_ago: minutesAgo
      };
    } else {
      health = {
        status: 'unhealthy',
        indicator: 'red',
        message: 'Sync failed or stale',
        last_update: lastSync.toISOString(),
        minutes_ago: minutesAgo
      };
    }

    return health;
  }

  /**
   * Get health status for multiple orgs
   * @param {Array<string>} orgIds - Array of organization IDs
   * @returns {Promise<Object>} - Map of orgId -> health status
   */
  async getMultipleOrgHealth(orgIds) {
    const healthMap = {};

    await Promise.all(
      orgIds.map(async (orgId) => {
        try {
          healthMap[orgId] = await this.getOrgHealth(orgId);
        } catch (error) {
          this.logger.error('Failed to get health for org', { orgId, error: error.message });
          healthMap[orgId] = {
            status: 'error',
            indicator: 'red',
            message: 'Error fetching health',
            last_update: null
          };
        }
      })
    );

    return healthMap;
  }

  /**
   * Update org sync timestamp (called after successful sync)
   */
  async updateOrgSyncTime(orgId) {
    try {
      const orgsCollection = this.db.collection('organizations');

      const cursor = await this.db.query(`
        FOR org IN organizations
        FILTER org.orgId == @orgId
          OR org.salesforceOrgId == @orgId
          OR org._key == @orgId
        LIMIT 1
        RETURN org
      `, { orgId });

      const orgs = await cursor.all();

      if (orgs.length === 0) {
        this.logger.warn('Org not found for sync update', { orgId });
        return false;
      }

      const org = orgs[0];

      await orgsCollection.update(org._key, {
        lastSyncTime: new Date().toISOString(),
        lastUpdated: new Date().toISOString(),
        status: 'active',
        connectionStatus: 'connected'
      });

      // Clear cache to force refresh
      await this.clearOrgCache(orgId);

      this.emit('org:synced', { orgId, timestamp: new Date().toISOString() });

      this.logger.info('Updated org sync time', { orgId });

      return true;

    } catch (error) {
      this.logger.error('Failed to update org sync time', { orgId, error: error.message });
      return false;
    }
  }

  /**
   * Mark org as having an error
   */
  async markOrgError(orgId, errorMessage) {
    try {
      const orgsCollection = this.db.collection('organizations');

      const cursor = await this.db.query(`
        FOR org IN organizations
        FILTER org.orgId == @orgId
          OR org.salesforceOrgId == @orgId
          OR org._key == @orgId
        LIMIT 1
        RETURN org
      `, { orgId });

      const orgs = await cursor.all();

      if (orgs.length === 0) {
        this.logger.warn('Org not found for error update', { orgId });
        return false;
      }

      const org = orgs[0];

      await orgsCollection.update(org._key, {
        status: 'error',
        connectionStatus: 'error',
        errorMessage,
        lastErrorTime: new Date().toISOString(),
        lastUpdated: new Date().toISOString()
      });

      // Clear cache
      await this.clearOrgCache(orgId);

      this.emit('org:error', { orgId, error: errorMessage });

      this.logger.warn('Marked org as error', { orgId, error: errorMessage });

      return true;

    } catch (error) {
      this.logger.error('Failed to mark org error', { orgId, error: error.message });
      return false;
    }
  }

  /**
   * Clear org health cache
   */
  async clearOrgCache(orgId) {
    const cacheKey = `${this.cachePrefix}:${orgId}`;

    try {
      await this.redisClient.del(cacheKey);
      this.logger.debug('Cleared org health cache', { orgId });
    } catch (error) {
      this.logger.warn('Failed to clear org cache', { orgId, error: error.message });
    }
  }

  /**
   * Get aggregated health statistics
   */
  async getHealthStatistics() {
    const cursor = await this.db.query(`
      FOR org IN organizations
      RETURN {
        orgId: org.orgId || org.salesforceOrgId || org._key,
        status: org.status,
        lastSyncTime: org.lastSyncTime || org.lastUpdated
      }
    `);

    const orgs = await cursor.all();

    const stats = {
      total: orgs.length,
      healthy: 0,
      delayed: 0,
      unhealthy: 0,
      inactive: 0,
      unknown: 0
    };

    for (const org of orgs) {
      const health = this.calculateHealthStatus(org);

      switch (health.status) {
        case 'healthy':
          stats.healthy++;
          break;
        case 'delayed':
          stats.delayed++;
          break;
        case 'unhealthy':
          stats.unhealthy++;
          break;
        case 'inactive':
          stats.inactive++;
          break;
        default:
          stats.unknown++;
      }
    }

    return stats;
  }

  /**
   * Format last sync time for display (e.g., "2m ago", "45m ago")
   */
  formatLastSync(lastSyncTime) {
    if (!lastSyncTime) {
      return 'Never';
    }

    const now = Date.now();
    const syncTime = new Date(lastSyncTime).getTime();
    const minutesAgo = Math.floor((now - syncTime) / 1000 / 60);

    if (minutesAgo < 1) return 'Just now';
    if (minutesAgo < 60) return `${minutesAgo}m ago`;

    const hoursAgo = Math.floor(minutesAgo / 60);
    if (hoursAgo < 24) return `${hoursAgo}h ago`;

    const daysAgo = Math.floor(hoursAgo / 24);
    return `${daysAgo}d ago`;
  }

  /**
   * Get health indicator icon
   */
  getHealthIcon(indicator) {
    const icons = {
      green: '✓',
      yellow: '⚠',
      red: '✗',
      gray: '○'
    };

    return icons[indicator] || '?';
  }
}
