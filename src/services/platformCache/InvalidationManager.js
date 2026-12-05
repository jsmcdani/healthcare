// src/services/platformCache/InvalidationManager.js
export class InvalidationManager {
  constructor(ingestionService) {
    this.ingestionService = ingestionService;
    this.logger = ingestionService.logger;
    this.cache = ingestionService.cache;
    this.store = ingestionService.store;
    
    // Invalidation state
    this.invalidationStats = {
      totalInvalidations: 0,
      relatedInvalidations: 0,
      ageBasedInvalidations: 0,
      manualInvalidations: 0,
      invalidationErrors: 0
    };
    
    // Relationship mapping for related invalidations
    this.relationshipMap = {
      investigation: ['strategy', 'routing'],
      strategy: ['routing'],
      routing: [], // Nothing depends on routing
      pattern: ['strategy', 'routing'],
      context: ['strategy', 'routing']
    };
  }

  async processInvalidationQueue() {
    const queue = this.ingestionService.invalidationQueue;
    
    while (!queue.isEmpty()) {
      const job = queue.dequeue();
      
      try {
        await this.processInvalidationJob(job);
      } catch (error) {
        this.invalidationStats.invalidationErrors++;
        this.logger.error('Invalidation job failed:', error);
      }
    }
  }

  async processInvalidationJob(job) {
    const { type, orgId, target, reason } = job;
    
    switch (type) {
      case 'single':
        await this.invalidateSingle(orgId, target.dataType, target.key, reason);
        break;
        
      case 'related':
        await this.invalidateRelated(target.sourceType, orgId, target.sourceData);
        break;
        
      case 'pattern':
        await this.invalidateByPattern(orgId, target.pattern, reason);
        break;
        
      case 'age':
        await this.invalidateByAge(orgId, target.dataType, target.maxAge);
        break;
        
      case 'service_performance':
        await this.invalidateByServicePerformance(target.serviceName, target.metrics);
        break;
        
      default:
        this.logger.warn(`Unknown invalidation job type: ${type}`);
    }
  }

  async invalidateSingle(orgId, dataType, key, reason = 'manual') {
    try {
      // Remove from Redis
      const redisKey = this.ingestionService.redisPatterns[dataType](orgId, key);
      await this.cache.del(redisKey);
      
      // Remove from Salesforce Platform Cache
      const partition = this.ingestionService.getSalesforcePartition(dataType);
      const sfKey = `${dataType}:${orgId}:${key}`;
      await this.ingestionService.salesforceApiOrchestrator.cacheDelete(partition, sfKey);
      
      // Log the invalidation
      await this.logInvalidation(orgId, dataType, key, 'single', reason);
      
      this.invalidationStats.totalInvalidations++;
      this.invalidationStats.manualInvalidations++;
      
      this.logger.debug(`Invalidated single cache entry`, { orgId, dataType, key, reason });
      
    } catch (error) {
      this.logger.error(`Failed to invalidate single cache entry:`, error);
      throw error;
    }
  }

  async invalidateRelated(sourceType, orgId, sourceData) {
    try {
      const relatedTypes = this.relationshipMap[sourceType] || [];
      let invalidatedCount = 0;
      
      for (const relatedType of relatedTypes) {
        const relatedKeys = await this.findRelatedKeys(sourceType, relatedType, orgId, sourceData);
        
        for (const key of relatedKeys) {
          await this.invalidateSingle(orgId, relatedType, key, `related_to_${sourceType}`);
          invalidatedCount++;
        }
      }
      
      this.invalidationStats.relatedInvalidations += invalidatedCount;
      
      this.logger.info(`Invalidated ${invalidatedCount} related cache entries`, {
        sourceType,
        orgId,
        relatedTypes
      });
      
    } catch (error) {
      this.logger.error(`Failed to invalidate related cache entries:`, error);
      throw error;
    }
  }

  async findRelatedKeys(sourceType, targetType, orgId, sourceData) {
    const relatedKeys = [];
    
    try {
      // Query ArangoDB to find related entries
      const collection = this.ingestionService.collections[targetType + 's'];
      
      let query = '';
      let params = { orgId };
      
      switch (`${sourceType}_to_${targetType}`) {
        case 'investigation_to_strategy':
          // Find strategies related to this investigation type
          query = `
            FOR doc IN ${collection}
            FILTER doc.orgId == @orgId
            FILTER doc.data.relatedTo == @investigationType OR doc.data.issueType == @investigationType
            RETURN doc.key
          `;
          params.investigationType = sourceData.type;
          break;
          
        case 'investigation_to_routing':
          // Find routing decisions for this investigation pattern
          query = `
            FOR doc IN ${collection}
            FILTER doc.orgId == @orgId
            FILTER doc.data.requestType == @investigationType
            RETURN doc.key
          `;
          params.investigationType = sourceData.type;
          break;
          
        case 'strategy_to_routing':
          // Find routing decisions that use this strategy
          query = `
            FOR doc IN ${collection}
            FILTER doc.orgId == @orgId
            FILTER doc.data.strategyUsed == @strategyId
            RETURN doc.key
          `;
          params.strategyId = sourceData.id;
          break;
          
        default:
          // Generic relationship - look for any reference
          query = `
            FOR doc IN ${collection}
            FILTER doc.orgId == @orgId
            FILTER CONTAINS(TO_STRING(doc.data), @sourceId)
            RETURN doc.key
          `;
          params.sourceId = sourceData.id;
      }
      
      if (query) {
        const results = await this.store.query(query, params);
        relatedKeys.push(...results);
      }
      
    } catch (error) {
      this.logger.error(`Failed to find related keys for ${sourceType} -> ${targetType}:`, error);
    }
    
    return relatedKeys;
  }

  async invalidateByPattern(orgId, pattern, reason = 'pattern_match') {
    try {
      // Find Redis keys matching pattern
      const redisPattern = `servient:${orgId}:*${pattern}*`;
      const matchingKeys = await this.cache.keys(redisPattern);
      
      let invalidatedCount = 0;
      
      for (const redisKey of matchingKeys) {
        // Parse the key to get dataType and key
        const { dataType, key } = this.parseRedisKey(redisKey);
        
        if (dataType && key) {
          await this.invalidateSingle(orgId, dataType, key, reason);
          invalidatedCount++;
        }
      }
      
      this.logger.info(`Invalidated ${invalidatedCount} cache entries by pattern`, {
        orgId,
        pattern,
        reason
      });
      
    } catch (error) {
      this.logger.error(`Failed to invalidate by pattern:`, error);
      throw error;
    }
  }

  async invalidateByAge(orgId, dataType, maxAge) {
    try {
      const cutoffTime = Date.now() - maxAge;
      const collection = this.ingestionService.collections[dataType + 's'];
      
      // Find old entries in ArangoDB
      const query = `
        FOR doc IN ${collection}
        FILTER doc.orgId == @orgId
        FILTER DATE_TIMESTAMP(doc.updatedAt) < @cutoffTime
        RETURN doc.key
      `;
      
      const oldKeys = await this.store.query(query, { orgId, cutoffTime });
      
      for (const key of oldKeys) {
        await this.invalidateSingle(orgId, dataType, key, 'age_expired');
      }
      
      this.invalidationStats.ageBasedInvalidations += oldKeys.length;
      
      this.logger.info(`Invalidated ${oldKeys.length} expired cache entries`, {
        orgId,
        dataType,
        maxAge
      });
      
    } catch (error) {
      this.logger.error(`Failed to invalidate by age:`, error);
      throw error;
    }
  }

  async invalidateByServicePerformance(serviceName, metrics) {
    try {
      // Invalidate routing decisions that might be affected by service performance changes
      let invalidatedCount = 0;
      
      for (const orgId of this.ingestionService.activeOrgs) {
        // Find routing decisions that involve this service
        const collection = this.ingestionService.collections.routing;
        
        const query = `
          FOR doc IN ${collection}
          FILTER doc.orgId == @orgId
          FILTER doc.data.primaryRoute == @serviceName OR @serviceName IN doc.data.fallbackRoutes
          RETURN doc.key
        `;
        
        const affectedRoutes = await this.store.query(query, { orgId, serviceName });
        
        for (const key of affectedRoutes) {
          await this.invalidateSingle(orgId, 'routing', key, `service_${serviceName}_performance_change`);
          invalidatedCount++;
        }
      }
      
      this.logger.info(`Invalidated ${invalidatedCount} routing decisions due to service performance change`, {
        serviceName,
        metrics
      });
      
    } catch (error) {
      this.logger.error(`Failed to invalidate by service performance:`, error);
      throw error;
    }
  }

  async runAgeBasedInvalidation() {
    this.logger.debug('Running age-based cache invalidation');
    
    for (const orgId of this.ingestionService.activeOrgs) {
      for (const [dataType, config] of Object.entries(this.ingestionService.volatilityConfig)) {
        await this.invalidateByAge(orgId, dataType, config.maxAge);
      }
    }
  }

  async runDailyCleanup(orgId = null) {
    this.logger.info('Running daily invalidation cleanup', { orgId });
    
    const orgsToClean = orgId ? [orgId] : Array.from(this.ingestionService.activeOrgs);
    
    for (const currentOrgId of orgsToClean) {
      try {
        // Clean up old change log entries
        await this.cleanupChangeLogs(currentOrgId);
        
        // Remove orphaned cache entries
        await this.removeOrphanedEntries(currentOrgId);
        
        // Cleanup expired invalidation logs
        await this.cleanupInvalidationLogs(currentOrgId);
        
      } catch (error) {
        this.logger.error(`Daily cleanup failed for org ${currentOrgId}:`, error);
      }
    }
  }

  async cleanupChangeLogs(orgId) {
    const cutoffDate = new Date(Date.now() - (7 * 24 * 60 * 60 * 1000)); // 7 days ago
    
    const query = `
      FOR doc IN ${this.ingestionService.collections.changeLog}
      FILTER doc.orgId == @orgId AND doc.timestamp < @cutoffDate
      REMOVE doc IN ${this.ingestionService.collections.changeLog}
    `;
    
    await this.store.query(query, { orgId, cutoffDate: cutoffDate.toISOString() });
  }

  async removeOrphanedEntries(orgId) {
    // Find Redis keys that don't have corresponding ArangoDB entries
    const redisKeys = await this.cache.keys(`servient:${orgId}:*`);
    
    for (const redisKey of redisKeys) {
      if (redisKey.includes(':tracker:')) continue; // Skip tracker keys
      
      const { dataType, key } = this.parseRedisKey(redisKey);
      
      if (dataType && key) {
        const arangoData = await this.ingestionService.getFromArangoDB(orgId, dataType, key);
        
        if (!arangoData) {
          // Orphaned Redis entry - remove it
          await this.cache.del(redisKey);
          this.logger.debug(`Removed orphaned Redis entry: ${redisKey}`);
        }
      }
    }
  }

  async cleanupInvalidationLogs(orgId) {
    // Clean up old invalidation logs if you decide to keep them
    // Implementation depends on how you want to store invalidation logs
  }

  parseRedisKey(redisKey) {
    // servient:orgId:dataType:key
    const parts = redisKey.split(':');
    
    if (parts.length >= 4) {
      return {
        orgId: parts[1],
        dataType: parts[2],
        key: parts.slice(3).join(':')
      };
    }
    
    return { dataType: null, key: null };
  }

  async logInvalidation(orgId, dataType, key, invalidationType, reason) {
    try {
      const invalidationRecord = {
        orgId,
        dataType,
        key,
        invalidationType,
        reason,
        timestamp: new Date().toISOString(),
        invalidationId: `${orgId}-${dataType}-${key}-${Date.now()}`
      };
      
      // You could store these in ArangoDB if you want to track invalidations
      // For now, just log them
      this.logger.debug('Cache invalidation logged', invalidationRecord);
      
    } catch (error) {
      this.logger.warn('Failed to log invalidation:', error);
    }
  }

  getInvalidationStats() {
    return {
      ...this.invalidationStats,
      relationshipMap: this.relationshipMap
    };
  }

  // Public API for manual invalidation
  async invalidateCache(orgId, dataType, key, reason = 'manual') {
    this.ingestionService.invalidationQueue.enqueue({
      type: 'single',
      orgId,
      target: { dataType, key },
      reason,
      priority: 'high'
    });
  }

  async invalidatePattern(orgId, pattern, reason = 'manual') {
    this.ingestionService.invalidationQueue.enqueue({
      type: 'pattern',
      orgId,
      target: { pattern },
      reason,
      priority: 'normal'
    });
  }
}