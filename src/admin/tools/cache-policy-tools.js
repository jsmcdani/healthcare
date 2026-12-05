/**
 * Cache Policy Management Tools for Claude Admin Agent
 *
 * Manage cache TTLs, invalidation policies, and cache health
 */

export const cachePolicyTools = [
  {
    name: 'get_cache_policies',
    description: 'Get current cache policies including TTLs, eviction policies, and cache statistics.',
    input_schema: {
      type: 'object',
      properties: {
        cacheType: {
          type: 'string',
          enum: ['workflows', 'metadata', 'permissions', 'all'],
          description: 'Filter by cache type',
          default: 'all'
        },
        includeStats: {
          type: 'boolean',
          description: 'Include cache hit/miss statistics',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const policies = {
          workflows: {
            ttl: parseInt(process.env.WORKFLOW_CACHE_TTL || '3600'),
            maxSize: parseInt(process.env.WORKFLOW_CACHE_MAX_SIZE || '1000'),
            evictionPolicy: 'LRU',
            keyPattern: 'org:${orgId}:workflows',
            description: 'Workflow discovery and analysis cache'
          },
          metadata: {
            ttl: parseInt(process.env.METADATA_CACHE_TTL || '7200'),
            maxSize: parseInt(process.env.METADATA_CACHE_MAX_SIZE || '5000'),
            evictionPolicy: 'LRU',
            keyPattern: 'org:${orgId}:metadata',
            description: 'Salesforce metadata cache'
          },
          permissions: {
            ttl: parseInt(process.env.PERMISSION_CACHE_TTL || '3600'),
            maxSize: parseInt(process.env.PERMISSION_CACHE_MAX_SIZE || '500'),
            evictionPolicy: 'LRU',
            keyPattern: 'org:${orgId}:permissions',
            description: 'Permission set and profile cache'
          },
          prompts: {
            ttl: parseInt(process.env.PROMPT_CACHE_TTL || '86400'),
            maxSize: parseInt(process.env.PROMPT_CACHE_MAX_SIZE || '100'),
            evictionPolicy: 'LRU',
            keyPattern: 'prompt:${serviceName}:${taskName}',
            description: 'Prompt template cache'
          },
          llmResponses: {
            ttl: parseInt(process.env.LLM_RESPONSE_CACHE_TTL || '1800'),
            maxSize: parseInt(process.env.LLM_RESPONSE_CACHE_MAX_SIZE || '200'),
            evictionPolicy: 'LRU',
            keyPattern: 'llm:response:${hash}',
            description: 'LLM response cache for identical requests'
          }
        };

        // Filter by type if specified
        let filteredPolicies = policies;
        if (input.cacheType !== 'all') {
          filteredPolicies = { [input.cacheType]: policies[input.cacheType] };
        }

        // Get cache stats if requested
        let stats = null;
        if (input.includeStats && orchestrator.cache) {
          stats = {};

          for (const [cacheType, policy] of Object.entries(filteredPolicies)) {
            try {
              // Try to get cache stats from Redis INFO command
              const cacheStats = await orchestrator.cache.getStats?.(cacheType);
              stats[cacheType] = cacheStats || {
                hitRate: 'N/A',
                missRate: 'N/A',
                keyCount: 'N/A',
                memoryUsage: 'N/A'
              };
            } catch (error) {
              stats[cacheType] = {
                error: 'Stats not available',
                message: error.message
              };
            }
          }
        }

        return {
          success: true,
          policies: filteredPolicies,
          stats: stats,
          globalSettings: {
            enabled: process.env.CACHE_ENABLED !== 'false',
            redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
            defaultEvictionPolicy: 'LRU',
            maxMemory: process.env.REDIS_MAX_MEMORY || '256mb'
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
    name: 'update_cache_policy',
    description: 'Update cache policy for a specific cache type. Can change TTL, max size, or eviction policy.',
    input_schema: {
      type: 'object',
      properties: {
        cacheType: {
          type: 'string',
          enum: ['workflows', 'metadata', 'permissions', 'prompts', 'llmResponses'],
          description: 'Cache type to update'
        },
        ttl: {
          type: 'number',
          description: 'Time-to-live in seconds',
          minimum: 60,
          maximum: 604800
        },
        maxSize: {
          type: 'number',
          description: 'Maximum number of cached items',
          minimum: 10,
          maximum: 100000
        },
        evictionPolicy: {
          type: 'string',
          enum: ['LRU', 'LFU', 'FIFO'],
          description: 'Cache eviction policy'
        },
        confirm: {
          type: 'boolean',
          description: 'Required confirmation for policy changes',
          default: false
        }
      },
      required: ['cacheType']
    },
    handler: async (orchestrator, input) => {
      // Safety check
      if (!input.confirm) {
        return {
          success: false,
          error: 'Cache policy updates require explicit confirmation. Set confirm: true to proceed.',
          warning: 'Changing cache policies may affect system performance and behavior.',
          action_required: 'Add confirm: true to update cache policy'
        };
      }

      try {
        const store = orchestrator.arango;
        const collection = store.db.collection('admin_service_configs');

        // Build policy updates
        const updates = {};
        if (input.ttl) updates.ttl = input.ttl;
        if (input.maxSize) updates.maxSize = input.maxSize;
        if (input.evictionPolicy) updates.evictionPolicy = input.evictionPolicy;

        if (Object.keys(updates).length === 0) {
          return {
            success: false,
            error: 'No policy updates provided'
          };
        }

        // Get latest version
        const versionQuery = `
          FOR config IN admin_service_configs
            FILTER config.serviceName == "CachePolicy"
            FILTER config.configKey == @cacheType
            SORT config.version DESC
            LIMIT 1
            RETURN config.version
        `;

        const versionCursor = await store.db.query(versionQuery, {
          cacheType: input.cacheType
        });
        const versions = await versionCursor.all();
        const newVersion = versions.length > 0 ? versions[0] + 1 : 1;

        // Create new policy version
        const policyDoc = {
          serviceName: 'CachePolicy',
          configKey: input.cacheType,
          version: newVersion,
          configuration: updates,
          appliedAt: new Date().toISOString(),
          appliedBy: input._actor || 'claude-admin-agent',
          previousVersion: versions.length > 0 ? versions[0] : null
        };

        const result = await collection.save(policyDoc);

        // Update cache manager configuration if available
        if (orchestrator.cache && orchestrator.cache.updatePolicy) {
          try {
            await orchestrator.cache.updatePolicy(input.cacheType, updates);
          } catch (error) {
            // Cache manager may not support dynamic policy updates
            console.warn('Cache policy update requires restart:', error.message);
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'update_cache_policy',
          actor: input._actor || 'claude-admin-agent',
          resource: input.cacheType,
          resourceType: 'cache-policy',
          operation: 'update',
          changes: updates,
          status: 'success',
          metadata: { version: newVersion }
        });

        return {
          success: true,
          message: `Updated cache policy for ${input.cacheType}`,
          policy: {
            cacheType: input.cacheType,
            version: newVersion,
            updates: updates
          },
          impact: 'New cache policy is active immediately for new cache entries',
          note: 'Existing cached items will expire according to their original TTL',
          monitoring: 'Monitor cache hit rates and memory usage'
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'update_cache_policy',
          actor: input._actor || 'claude-admin-agent',
          resource: input.cacheType,
          resourceType: 'cache-policy',
          operation: 'update',
          status: 'error',
          metadata: { error: error.message }
        });

        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'clear_cache',
    description: 'Clear cache entries for a specific type or organization. Use for troubleshooting or forcing fresh data retrieval.',
    input_schema: {
      type: 'object',
      properties: {
        cacheType: {
          type: 'string',
          enum: ['workflows', 'metadata', 'permissions', 'prompts', 'llmResponses', 'all'],
          description: 'Type of cache to clear'
        },
        orgId: {
          type: 'string',
          description: 'Clear cache only for specific organization (org-scoped caches only)'
        },
        pattern: {
          type: 'string',
          description: 'Custom Redis key pattern to match (advanced use)'
        },
        confirm: {
          type: 'boolean',
          description: 'Required confirmation for cache clearing',
          default: false
        }
      },
      required: ['cacheType', 'confirm']
    },
    handler: async (orchestrator, input) => {
      // Safety check
      if (!input.confirm) {
        return {
          success: false,
          error: 'Cache clearing requires explicit confirmation. Set confirm: true to proceed.',
          warning: 'Clearing cache will force fresh data retrieval from Salesforce.',
          impact: input.cacheType === 'all'
            ? 'ALL cached data will be cleared'
            : `${input.cacheType} cache will be cleared`,
          action_required: 'Add confirm: true to clear cache'
        };
      }

      try {
        if (!orchestrator.cache) {
          return {
            success: false,
            error: 'Cache service not available'
          };
        }

        let keysCleared = 0;
        const cachePatterns = [];

        // Build cache key patterns
        if (input.pattern) {
          cachePatterns.push(input.pattern);
        } else if (input.cacheType === 'all') {
          if (input.orgId) {
            cachePatterns.push(`org:${input.orgId}:*`);
          } else {
            cachePatterns.push('org:*');
            cachePatterns.push('prompt:*');
            cachePatterns.push('llm:*');
          }
        } else {
          // Specific cache type
          switch (input.cacheType) {
            case 'workflows':
            case 'metadata':
            case 'permissions':
              const pattern = input.orgId
                ? `org:${input.orgId}:${input.cacheType}`
                : `org:*:${input.cacheType}`;
              cachePatterns.push(pattern);
              break;
            case 'prompts':
              cachePatterns.push('prompt:*');
              break;
            case 'llmResponses':
              cachePatterns.push('llm:response:*');
              break;
          }
        }

        // Clear cache keys matching patterns
        for (const pattern of cachePatterns) {
          try {
            // Use Redis SCAN or DEL command via cache manager
            if (orchestrator.cache.deletePattern) {
              const deleted = await orchestrator.cache.deletePattern(pattern);
              keysCleared += deleted;
            } else if (orchestrator.cache.delete) {
              // Fallback: try direct delete if pattern not supported
              await orchestrator.cache.delete(pattern);
              keysCleared += 1;
            }
          } catch (error) {
            // Key might not exist, that's okay
            console.warn(`Failed to clear pattern ${pattern}:`, error.message);
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'clear_cache',
          actor: input._actor || 'claude-admin-agent',
          resource: input.cacheType,
          resourceType: 'cache',
          operation: 'delete',
          changes: {
            cacheType: input.cacheType,
            orgId: input.orgId,
            patterns: cachePatterns,
            keysCleared: keysCleared
          },
          status: 'success'
        });

        return {
          success: true,
          message: `Cleared ${keysCleared} cache keys`,
          cleared: {
            cacheType: input.cacheType,
            orgId: input.orgId || 'all',
            patterns: cachePatterns,
            keysCleared: keysCleared
          },
          impact: 'Next requests will fetch fresh data from source systems',
          note: keysCleared === 0
            ? 'No matching cache keys found (may already be empty)'
            : `Cleared ${keysCleared} cache entries`
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'clear_cache',
          actor: input._actor || 'claude-admin-agent',
          resource: input.cacheType,
          resourceType: 'cache',
          operation: 'delete',
          status: 'error',
          metadata: { error: error.message }
        });

        return {
          success: false,
          error: error.message
        };
      }
    }
  }
];

export default cachePolicyTools;
