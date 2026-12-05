// src/services/platformCache/CacheSyncManager.js
// Manages cache synchronization across multiple orgs and services

import { Logger } from '../../utils/logger.js';
import { EventEmitter } from 'events';

export class CacheSyncManager extends EventEmitter {
  constructor(config = {}) {
    super();
    this.logger = new Logger('CacheSyncManager');
    this.config = config;
    
    // Sync state tracking
    this.syncStates = new Map(); // orgId -> sync state
    this.syncQueue = new Map(); // orgId -> pending sync operations
    this.syncInProgress = new Set(); // orgIds currently syncing
    
    // Sync intervals and timeouts
    this.syncInterval = config.syncInterval || 300000; // 5 minutes
    this.maxSyncTime = config.maxSyncTime || 60000; // 1 minute max per sync
    this.batchSize = config.batchSize || 100;
    
    // Conflict resolution strategy
    this.conflictResolution = config.conflictResolution || 'server_wins';
    
    // Start periodic sync
    this.startPeriodicSync();
  }

  /**
   * Start periodic synchronization
   */
  startPeriodicSync() {
    this.syncTimer = setInterval(() => {
      this.performPeriodicSync();
    }, this.syncInterval);
    
    this.logger.info('Cache sync manager started', {
      syncInterval: this.syncInterval,
      batchSize: this.batchSize
    });
  }

  /**
   * Perform periodic sync for all active orgs
   */
  async performPeriodicSync() {
    this.logger.debug('Starting periodic cache sync');
    
    try {
      const activeOrgs = Array.from(this.syncStates.keys());
      const syncPromises = activeOrgs.map(orgId => this.syncOrg(orgId));
      
      await Promise.allSettled(syncPromises);
      
      this.emit('periodicSyncComplete', {
        orgsProcessed: activeOrgs.length,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      this.logger.error('Periodic sync failed:', error);
      this.emit('syncError', { error: error.message, type: 'periodic' });
    }
  }

  /**
   * Sync cache for a specific organization
   */
  async syncOrg(orgId) {
    if (this.syncInProgress.has(orgId)) {
      this.logger.debug(`Sync already in progress for org: ${orgId}`);
      return;
    }

    this.syncInProgress.add(orgId);
    const syncStartTime = Date.now();
    
    try {
      this.logger.debug(`Starting cache sync for org: ${orgId}`);
      
      // Get pending sync operations
      const pendingOps = this.syncQueue.get(orgId) || [];
      this.syncQueue.delete(orgId);
      
      // Process in batches
      for (let i = 0; i < pendingOps.length; i += this.batchSize) {
        const batch = pendingOps.slice(i, i + this.batchSize);
        await this.processSyncBatch(orgId, batch);
      }
      
      // Update sync state
      this.updateSyncState(orgId, {
        lastSync: new Date().toISOString(),
        syncDuration: Date.now() - syncStartTime,
        operationsProcessed: pendingOps.length,
        status: 'completed'
      });
      
      this.emit('orgSyncComplete', {
        orgId,
        operationsProcessed: pendingOps.length,
        duration: Date.now() - syncStartTime
      });
      
    } catch (error) {
      this.logger.error(`Cache sync failed for org ${orgId}:`, error);
      this.updateSyncState(orgId, {
        lastSync: new Date().toISOString(),
        error: error.message,
        status: 'failed'
      });
      
      this.emit('syncError', { orgId, error: error.message, type: 'org' });
    } finally {
      this.syncInProgress.delete(orgId);
    }
  }

  /**
   * Add sync operation to queue
   */
  queueSyncOperation(orgId, operation) {
    if (!this.syncQueue.has(orgId)) {
      this.syncQueue.set(orgId, []);
    }
    
    this.syncQueue.get(orgId).push({
      ...operation,
      queuedAt: new Date().toISOString()
    });
    
    // Initialize sync state if needed
    if (!this.syncStates.has(orgId)) {
      this.initializeSyncState(orgId);
    }
  }

  /**
   * Initialize sync state for an organization
   */
  initializeSyncState(orgId) {
    this.syncStates.set(orgId, {
      orgId,
      initialized: new Date().toISOString(),
      lastSync: null,
      syncCount: 0,
      status: 'pending'
    });
  }

  /**
   * Get sync status for organization
   */
  getSyncStatus(orgId) {
    return this.syncStates.get(orgId) || null;
  }

  /**
   * Get overall sync statistics
   */
  getSyncStatistics() {
    const stats = {
      activeOrgs: this.syncStates.size,
      syncsInProgress: this.syncInProgress.size,
      queuedOperations: Array.from(this.syncQueue.values())
        .reduce((total, ops) => total + ops.length, 0),
      totalSyncs: Array.from(this.syncStates.values())
        .reduce((total, state) => total + (state.syncCount || 0), 0)
    };
    
    return stats;
  }

  /**
   * Force sync for specific organization
   */
  async forceSyncOrg(orgId) {
    this.logger.info(`Force syncing org: ${orgId}`);
    return this.syncOrg(orgId);
  }

  /**
   * Shutdown sync manager
   */
  async shutdown() {
    this.logger.info('Shutting down cache sync manager');
    
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
    }
    
    // Wait for in-progress syncs to complete
    const maxWait = 30000; // 30 seconds
    const startTime = Date.now();
    
    while (this.syncInProgress.size > 0 && (Date.now() - startTime) < maxWait) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    
    this.removeAllListeners();
    this.logger.info('Cache sync manager shutdown complete');
  }
}