// src/services/platformCache/PollingManager.js
import { Logger } from '../../utils/logger.js';

export class PollingManager {
  constructor(ingestionService) {
    this.ingestionService = ingestionService;
    this.logger = new Logger('PollingManager');
    this.cache = ingestionService.cache;
    this.salesforceAPI = ingestionService.salesforceApiOrchestrator;
    
    // Polling state
    this.pollingStats = {
      totalPolls: 0,
      externalChangesDetected: 0,
      pollErrors: 0,
      lastPollTimes: new Map(),
      avgPollDuration: 0
    };
    
    // Adaptive polling
    this.changeFrequency = new Map();
  }

  async pollDataType(dataType, config) {
    const startTime = Date.now();
    this.pollingStats.totalPolls++;
    
    try {
      let changesDetected = 0;
      
      for (const orgId of this.ingestionService.activeOrgs) {
        const orgChanges = await this.pollOrgDataType(orgId, dataType, config);
        changesDetected += orgChanges;
      }
      
      if (changesDetected > 0) {
        this.pollingStats.externalChangesDetected += changesDetected;
        this.ingestionService.processingStats.externalChangesDetected += changesDetected;
      }
      
      const duration = Date.now() - startTime;
      this.updatePollingStats(dataType, duration);
      
      this.logger.debug(`Polling completed for ${dataType}`, {
        orgsPolled: this.ingestionService.activeOrgs.size,
        changesDetected,
        duration
      });
      
    } catch (error) {
      this.pollingStats.pollErrors++;
      this.logger.error(`Polling failed for ${dataType}:`, error);
    }
  }

  async pollOrgDataType(orgId, dataType, config) {
    try {
      const partition = this.ingestionService.getSalesforcePartition(dataType);
      const keyPattern = `${dataType}:${orgId}:*`;
      
      const platformCacheKeys = await this.salesforceAPI.platformCache.getKeys(partition, keyPattern);
      
      if (platformCacheKeys.length === 0) {
        return 0;
      }
      
      const changes = await this.detectChanges(orgId, dataType, platformCacheKeys);
      
      if (changes.length > 0) {
        await this.syncDetectedChanges(orgId, dataType, changes);
        this.trackChangeFrequency(orgId, dataType, changes.length);
        
        for (const change of changes) {
          this.ingestionService.eventSystem.emitEvent('platformCache.external.change', {
            orgId,
            dataType,
            change,
            source: 'polling'
          });
        }
        
        return changes.length;
      }
      
      return 0;
      
    } catch (error) {
      this.logger.error(`Failed to poll ${dataType} for org ${orgId}:`, error);
      return 0;
    }
  }

  async detectChanges(orgId, dataType, platformCacheKeys) {
    const changes = [];
    
    const trackerKey = this.ingestionService.redisPatterns.changeTracker(orgId, dataType);
    let trackerData = null;
    
    try {
      const trackerJson = await this.cache.get(trackerKey);
      trackerData = trackerJson ? JSON.parse(trackerJson) : null;
    } catch (error) {
      this.logger.debug('No tracker data found, treating all as new');
    }
    
    for (const sfKey of platformCacheKeys) {
      const key = sfKey.replace(`${dataType}:${orgId}:`, '');
      const redisKey = this.ingestionService.redisPatterns[dataType](orgId, key);
      
      const existsInRedis = await this.cache.exists(redisKey);
      
      if (!existsInRedis) {
        changes.push({ key, type: 'new', sfKey });
      } else {
        const sfData = await this.salesforceAPI.cacheGet(
          this.ingestionService.getSalesforcePartition(dataType), 
          sfKey
        );
        
        if (sfData) {
          const redisData = JSON.parse(await this.cache.get(redisKey));
          const sfHash = this.ingestionService.hashData(sfData);
          const redisHash = this.ingestionService.hashData(redisData);
          
          if (sfHash !== redisHash) {
            changes.push({ key, type: 'updated', sfKey });
          }
        }
      }
    }
    
    return changes;
  }

  async syncDetectedChanges(orgId, dataType, changes) {
    for (const change of changes) {
      try {
        const partition = this.ingestionService.getSalesforcePartition(dataType);
        const data = await this.salesforceAPI.cacheGet(partition, change.sfKey);
        
        if (data) {
          await this.ingestionService.dualWrite(orgId, dataType, change.key, data, {
            redisTTL: this.ingestionService.volatilityConfig[dataType]?.maxAge / 1000 || 3600,
            persistToArango: true,
            syncToSalesforce: false,
            trackChange: false
          });
          
          await this.logExternalChange(orgId, dataType, change);
        }
        
      } catch (error) {
        this.logger.error(`Failed to sync change ${change.key}:`, error);
      }
    }
  }

  async logExternalChange(orgId, dataType, change) {
    try {
      const changeRecord = {
        orgId,
        dataType,
        key: change.key,
        changeId: `${orgId}-${dataType}-${change.key}-${Date.now()}`,
        timestamp: new Date().toISOString(),
        source: 'external',
        changeType: change.type
      };
      
      const collection = this.ingestionService.store.collection(this.ingestionService.collections.changeLog);
      await collection.save(changeRecord);
      
    } catch (error) {
      this.logger.warn('Failed to log external change:', error);
    }
  }

  trackChangeFrequency(orgId, dataType, changeCount) {
    const key = `${orgId}:${dataType}`;
    
    if (!this.changeFrequency.has(key)) {
      this.changeFrequency.set(key, {
        totalChanges: 0,
        pollCycles: 0,
        avgChangesPerPoll: 0,
        lastUpdate: Date.now()
      });
    }
    
    const freq = this.changeFrequency.get(key);
    freq.totalChanges += changeCount;
    freq.pollCycles++;
    freq.avgChangesPerPoll = freq.totalChanges / freq.pollCycles;
    freq.lastUpdate = Date.now();
  }

  async triggerImmediatePoll(orgId, dataType) {
    this.logger.info(`Triggering immediate poll for ${orgId}:${dataType}`);
    
    const config = this.ingestionService.volatilityConfig[dataType];
    if (config) {
      return await this.pollOrgDataType(orgId, dataType, config);
    }
    
    return 0;
  }

  async optimizePollingIntervals(orgId) {
    this.logger.info(`Optimizing polling intervals for org: ${orgId}`);
    
    for (const [key, freq] of this.changeFrequency.entries()) {
      if (key.startsWith(`${orgId}:`)) {
        const dataType = key.split(':')[1];
        
        const currentConfig = this.ingestionService.volatilityConfig[dataType];
        let newInterval = currentConfig.pollInterval;
        
        if (freq.avgChangesPerPoll > 0.5) {
          newInterval = Math.max(30000, currentConfig.pollInterval * 0.75);
        } else if (freq.avgChangesPerPoll < 0.1) {
          newInterval = Math.min(600000, currentConfig.pollInterval * 1.25);
        }
        
        if (newInterval !== currentConfig.pollInterval) {
          this.logger.info(`Adjusting polling interval for ${dataType}`, {
            oldInterval: currentConfig.pollInterval,
            newInterval,
            avgChangesPerPoll: freq.avgChangesPerPoll
          });
          
          this.ingestionService.volatilityConfig[dataType].pollInterval = newInterval;
        }
      }
    }
  }

  async adjustPollingIntervals() {
    for (const orgId of this.ingestionService.activeOrgs) {
      await this.optimizePollingIntervals(orgId);
    }
  }

  updatePollingStats(dataType, duration) {
    this.pollingStats.lastPollTimes.set(dataType, Date.now());
    
    if (this.pollingStats.avgPollDuration === 0) {
      this.pollingStats.avgPollDuration = duration;
    } else {
      this.pollingStats.avgPollDuration = 
        (this.pollingStats.avgPollDuration * 0.9) + (duration * 0.1);
    }
  }

  getPollingStats() {
    return {
      ...this.pollingStats,
      changeFrequency: Object.fromEntries(this.changeFrequency),
      adaptiveIntervals: Object.fromEntries(
        Object.entries(this.ingestionService.volatilityConfig).map(([type, config]) => [
          type, config.pollInterval
        ])
      )
    };
  }

  async trackExternalChange(orgId, change) {
    this.trackChangeFrequency(orgId, change.dataType, 1);
    
    const key = `${orgId}:${change.dataType}`;
    const freq = this.changeFrequency.get(key);
    
    if (freq && freq.avgChangesPerPoll > 1.0) {
      const config = this.ingestionService.volatilityConfig[change.dataType];
      const tempInterval = Math.max(15000, config.pollInterval * 0.5);
      
      this.logger.info(`Temporarily increasing polling frequency due to change spike`, {
        dataType: change.dataType,
        orgId,
        newInterval: tempInterval
      });
      
      setTimeout(() => {
        this.ingestionService.volatilityConfig[change.dataType].pollInterval = config.pollInterval;
      }, 600000);
    }
  }
}