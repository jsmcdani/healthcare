/**
 * Cache Management Tools for Claude Admin Agent
 *
 * Granular cache layer inspection and clearing with dry-run support.
 * Replaces limited clear_cache with comprehensive layer-by-layer control.
 */

export const cacheManagementTools = [
  {
    name: 'inspect_cache',
    description: 'Inspect cache contents and statistics without modifying. Shows key counts, patterns, and age information for any cache layer.',
    input_schema: {
      type: 'object',
      properties: {
        layer: {
          type: 'string',
          enum: ['llm', 'graph_stats', 'cross_org', 'intent_mode', 'recipe', 'all'],
          description: 'Which cache layer to inspect'
        },
        orgId: {
          type: 'string',
          description: 'Optional: filter to specific org'
        },
        limit: {
          type: 'number',
          description: 'Max sample keys to return',
          default: 10
        },
        includeValues: {
          type: 'boolean',
          description: 'Include sample values (may be large)',
          default: false
        }
      },
      required: ['layer']
    },
    handler: async (orchestrator, input) => {
      try {
        const redis = orchestrator.redisClient;
        const db = orchestrator.arango?.db;
        const results = {
          layer: input.layer,
          inspectedAt: new Date().toISOString(),
          layers: {}
        };

        const layersToInspect = input.layer === 'all'
          ? ['llm', 'graph_stats', 'cross_org', 'intent_mode', 'recipe']
          : [input.layer];

        for (const layer of layersToInspect) {
          const layerResult = {
            totalKeys: 0,
            keysByPrefix: {},
            sampleKeys: [],
            oldestKey: null,
            newestKey: null
          };

          switch (layer) {
            case 'llm': {
              // Redis LLM cache: llm_cache:* pattern
              const pattern = input.orgId ? `llm_cache:*${input.orgId}*` : 'llm_cache:*';
              const keys = await redis.keys(pattern);
              layerResult.totalKeys = keys.length;

              // Group by prefix (first 2 segments)
              for (const key of keys) {
                const parts = key.split(':');
                const prefix = parts.slice(0, 2).join(':');
                layerResult.keysByPrefix[prefix] = (layerResult.keysByPrefix[prefix] || 0) + 1;
              }

              // Sample keys
              layerResult.sampleKeys = keys.slice(0, input.limit || 10);

              // Get TTLs for age info
              if (keys.length > 0) {
                const ttls = await Promise.all(keys.slice(0, 5).map(async (key) => {
                  const ttl = await redis.ttl(key);
                  return { key, ttl };
                }));
                layerResult.ttlSamples = ttls;
              }
              break;
            }

            case 'graph_stats': {
              // ArangoDB stats collection
              if (db) {
                const query = input.orgId
                  ? `FOR s IN stats FILTER s.orgId == @orgId COLLECT WITH COUNT INTO count RETURN count`
                  : `FOR s IN stats COLLECT WITH COUNT INTO count RETURN count`;

                try {
                  const cursor = await db.query(query, { orgId: input.orgId });
                  const counts = await cursor.all();
                  layerResult.totalKeys = counts[0] || 0;

                  // Get breakdown by org
                  const breakdownQuery = `
                    FOR s IN stats
                    ${input.orgId ? 'FILTER s.orgId == @orgId' : ''}
                    COLLECT org = s.orgId WITH COUNT INTO count
                    RETURN { orgId: org, count }
                  `;
                  const breakdownCursor = await db.query(breakdownQuery, { orgId: input.orgId });
                  layerResult.byOrg = await breakdownCursor.all();

                  // Sample documents
                  const sampleQuery = `
                    FOR s IN stats
                    ${input.orgId ? 'FILTER s.orgId == @orgId' : ''}
                    LIMIT @limit
                    RETURN { _key: s._key, orgId: s.orgId, type: s.type }
                  `;
                  const sampleCursor = await db.query(sampleQuery, { orgId: input.orgId, limit: input.limit || 10 });
                  layerResult.sampleKeys = await sampleCursor.all();
                } catch (e) {
                  layerResult.error = `Collection may not exist: ${e.message}`;
                }
              } else {
                layerResult.error = 'Database not available';
              }
              break;
            }

            case 'cross_org': {
              // Redis cross-org cache: crossorg:* pattern
              const pattern = input.orgId ? `crossorg:*${input.orgId}*` : 'crossorg:*';
              const keys = await redis.keys(pattern);
              layerResult.totalKeys = keys.length;

              for (const key of keys) {
                const parts = key.split(':');
                const prefix = parts.slice(0, 2).join(':');
                layerResult.keysByPrefix[prefix] = (layerResult.keysByPrefix[prefix] || 0) + 1;
              }

              layerResult.sampleKeys = keys.slice(0, input.limit || 10);
              break;
            }

            case 'intent_mode': {
              // Redis intent mode cache: intent:mode:* pattern
              const pattern = input.orgId ? `intent:mode:*${input.orgId}*` : 'intent:mode:*';
              const keys = await redis.keys(pattern);
              layerResult.totalKeys = keys.length;
              layerResult.sampleKeys = keys.slice(0, input.limit || 10);
              break;
            }

            case 'recipe': {
              // In-memory recipe cache - check ConfigLoader if available
              layerResult.note = 'Recipe cache is in-memory (ConfigLoader). Cannot inspect directly.';
              layerResult.tip = 'Restart server to clear recipe cache, or use clear_cache_layer with layer=recipe.';

              // Try to get recipe stats if available
              if (orchestrator.configLoader) {
                const recipeCount = orchestrator.configLoader.getRecipeCount?.() || 'unknown';
                layerResult.estimatedCount = recipeCount;
              }
              break;
            }
          }

          results.layers[layer] = layerResult;
        }

        // Calculate totals for 'all'
        if (input.layer === 'all') {
          results.totalAcrossLayers = Object.values(results.layers)
            .reduce((sum, l) => sum + (l.totalKeys || 0), 0);
        }

        return {
          success: true,
          ...results
        };

      } catch (error) {
        return {
          success: false,
          error: error.message,
          stack: error.stack
        };
      }
    }
  },

  {
    name: 'clear_cache_layer',
    description: 'Clear specific cache layer with optional pattern matching. ALWAYS runs in dry-run mode by default - set dryRun: false to actually clear.',
    input_schema: {
      type: 'object',
      properties: {
        layer: {
          type: 'string',
          enum: ['llm', 'graph_stats', 'cross_org', 'intent_mode', 'recipe', 'all'],
          description: 'Which cache layer to clear'
        },
        orgId: {
          type: 'string',
          description: 'Optional: limit clearing to specific org'
        },
        pattern: {
          type: 'string',
          description: 'Optional: custom Redis key pattern (e.g., "llm_cache:impact*")'
        },
        dryRun: {
          type: 'boolean',
          description: 'Preview what would be cleared without deleting. Default: true (safe mode)',
          default: true
        },
        confirm: {
          type: 'boolean',
          description: 'Required when dryRun is false. Prevents accidental data loss.',
          default: false
        }
      },
      required: ['layer']
    },
    handler: async (orchestrator, input) => {
      const dryRun = input.dryRun !== false;
      const timestamp = new Date().toISOString();

      // Safety check for non-dry-run
      if (!dryRun && !input.confirm) {
        return {
          success: false,
          error: 'Cache clearing requires explicit confirmation when dryRun is false.',
          warning: 'This will permanently delete cached data.',
          action_required: 'Set confirm: true AND dryRun: false to proceed.',
          tip: 'Run with dryRun: true first to preview what will be deleted.'
        };
      }

      try {
        const redis = orchestrator.redisClient;
        const db = orchestrator.arango?.db;
        const results = {
          layer: input.layer,
          dryRun,
          clearedAt: dryRun ? null : timestamp,
          previewedAt: dryRun ? timestamp : null,
          layers: {}
        };

        const layersToClear = input.layer === 'all'
          ? ['llm', 'graph_stats', 'cross_org', 'intent_mode', 'recipe']
          : [input.layer];

        let totalKeysFound = 0;
        let totalKeysCleared = 0;

        for (const layer of layersToClear) {
          const layerResult = {
            keysFound: 0,
            keysCleared: 0,
            patterns: [],
            sampleKeys: []
          };

          switch (layer) {
            case 'llm': {
              // Build pattern
              const pattern = input.pattern || (input.orgId ? `llm_cache:*${input.orgId}*` : 'llm_cache:*');
              layerResult.patterns.push(pattern);

              const keys = await redis.keys(pattern);
              layerResult.keysFound = keys.length;
              layerResult.sampleKeys = keys.slice(0, 10);

              if (!dryRun && keys.length > 0) {
                // Delete in batches to avoid memory issues
                const BATCH_SIZE = 1000;
                for (let i = 0; i < keys.length; i += BATCH_SIZE) {
                  const batch = keys.slice(i, i + BATCH_SIZE);
                  await redis.del(...batch);
                }
                layerResult.keysCleared = keys.length;
              }
              break;
            }

            case 'graph_stats': {
              if (db) {
                try {
                  // Count first
                  const countQuery = input.orgId
                    ? `FOR s IN stats FILTER s.orgId == @orgId COLLECT WITH COUNT INTO count RETURN count`
                    : `FOR s IN stats COLLECT WITH COUNT INTO count RETURN count`;

                  const countCursor = await db.query(countQuery, { orgId: input.orgId });
                  const counts = await countCursor.all();
                  layerResult.keysFound = counts[0] || 0;
                  layerResult.patterns.push(input.orgId ? `stats where orgId=${input.orgId}` : 'all stats');

                  if (!dryRun && layerResult.keysFound > 0) {
                    const deleteQuery = input.orgId
                      ? `FOR s IN stats FILTER s.orgId == @orgId REMOVE s IN stats`
                      : `FOR s IN stats REMOVE s IN stats`;
                    await db.query(deleteQuery, { orgId: input.orgId });
                    layerResult.keysCleared = layerResult.keysFound;
                  }
                } catch (e) {
                  layerResult.error = `Stats collection error: ${e.message}`;
                }
              } else {
                layerResult.error = 'Database not available';
              }
              break;
            }

            case 'cross_org': {
              const pattern = input.pattern || (input.orgId ? `crossorg:*${input.orgId}*` : 'crossorg:*');
              layerResult.patterns.push(pattern);

              const keys = await redis.keys(pattern);
              layerResult.keysFound = keys.length;
              layerResult.sampleKeys = keys.slice(0, 10);

              if (!dryRun && keys.length > 0) {
                await redis.del(...keys);
                layerResult.keysCleared = keys.length;
              }
              break;
            }

            case 'intent_mode': {
              const pattern = input.pattern || (input.orgId ? `intent:mode:*${input.orgId}*` : 'intent:mode:*');
              layerResult.patterns.push(pattern);

              const keys = await redis.keys(pattern);
              layerResult.keysFound = keys.length;
              layerResult.sampleKeys = keys.slice(0, 10);

              if (!dryRun && keys.length > 0) {
                await redis.del(...keys);
                layerResult.keysCleared = keys.length;
              }
              break;
            }

            case 'recipe': {
              // In-memory cache - trigger reload
              layerResult.note = 'Recipe cache is in-memory. Clearing triggers config reload.';

              if (orchestrator.configLoader) {
                layerResult.keysFound = orchestrator.configLoader.getRecipeCount?.() || 1;

                if (!dryRun) {
                  // Clear in-memory caches
                  orchestrator.configLoader.clearCache?.();
                  layerResult.keysCleared = layerResult.keysFound;
                  layerResult.note = 'Recipe cache cleared. Recipes will reload on next request.';
                }
              } else {
                layerResult.error = 'ConfigLoader not available';
              }
              break;
            }
          }

          totalKeysFound += layerResult.keysFound;
          totalKeysCleared += layerResult.keysCleared;
          results.layers[layer] = layerResult;
        }

        results.summary = {
          totalKeysFound,
          totalKeysCleared,
          wouldClear: dryRun ? totalKeysFound : 0
        };

        // Audit log for actual clears
        if (!dryRun && totalKeysCleared > 0) {
          await orchestrator.adminAgent?.auditLogger?.log({
            action: 'clear_cache_layer',
            actor: input._actor || 'claude-admin-agent',
            resource: input.layer,
            resourceType: 'cache',
            operation: 'delete',
            changes: {
              layer: input.layer,
              orgId: input.orgId,
              keysCleared: totalKeysCleared
            },
            status: 'success',
            timestamp
          });
        }

        return {
          success: true,
          ...results,
          message: dryRun
            ? `Dry run: would clear ${totalKeysFound} keys`
            : `Cleared ${totalKeysCleared} keys from ${layersToClear.join(', ')}`
        };

      } catch (error) {
        // Log failed attempts too
        if (!input.dryRun) {
          await orchestrator.adminAgent?.auditLogger?.log({
            action: 'clear_cache_layer',
            actor: input._actor || 'claude-admin-agent',
            resource: input.layer,
            resourceType: 'cache',
            operation: 'delete',
            status: 'error',
            metadata: { error: error.message }
          });
        }

        return {
          success: false,
          error: error.message,
          stack: error.stack
        };
      }
    }
  },

  {
    name: 'get_cache_health',
    description: 'Get overall cache health metrics including memory usage, hit rates, and potential issues.',
    input_schema: {
      type: 'object',
      properties: {
        includeDetails: {
          type: 'boolean',
          description: 'Include detailed breakdown per layer',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const redis = orchestrator.redisClient;
        const db = orchestrator.arango?.db;
        const health = {
          timestamp: new Date().toISOString(),
          status: 'healthy',
          issues: [],
          layers: {}
        };

        // Redis info
        if (redis) {
          try {
            const info = await redis.info('memory');
            const memoryMatch = info.match(/used_memory_human:(\S+)/);
            const peakMatch = info.match(/used_memory_peak_human:(\S+)/);

            health.redis = {
              connected: true,
              usedMemory: memoryMatch ? memoryMatch[1] : 'unknown',
              peakMemory: peakMatch ? peakMatch[1] : 'unknown'
            };

            // Check for memory pressure
            const usedBytes = parseInt(info.match(/used_memory:(\d+)/)?.[1] || 0);
            const peakBytes = parseInt(info.match(/used_memory_peak:(\d+)/)?.[1] || 1);
            const memoryRatio = usedBytes / peakBytes;

            if (memoryRatio > 0.9) {
              health.issues.push({
                severity: 'high',
                message: 'Redis memory usage above 90% of peak',
                recommendation: 'Consider clearing old cache entries'
              });
              health.status = 'warning';
            }
          } catch (e) {
            health.redis = { connected: false, error: e.message };
            health.status = 'degraded';
            health.issues.push({
              severity: 'high',
              message: 'Redis connection failed',
              error: e.message
            });
          }
        }

        // Count keys by layer
        if (input.includeDetails && redis) {
          const layers = {
            llm: 'llm_cache:*',
            cross_org: 'crossorg:*',
            intent_mode: 'intent:mode:*'
          };

          for (const [layer, pattern] of Object.entries(layers)) {
            const keys = await redis.keys(pattern);
            health.layers[layer] = {
              keyCount: keys.length
            };

            // Check for excessive keys
            if (keys.length > 10000) {
              health.issues.push({
                severity: 'medium',
                layer,
                message: `${layer} cache has ${keys.length} keys`,
                recommendation: `Consider clearing old ${layer} cache entries`
              });
            }
          }
        }

        // ArangoDB stats check
        if (db) {
          try {
            const cursor = await db.query('FOR s IN stats COLLECT WITH COUNT INTO count RETURN count');
            const counts = await cursor.all();
            health.layers.graph_stats = {
              documentCount: counts[0] || 0
            };
          } catch {
            health.layers.graph_stats = { error: 'Stats collection not available' };
          }
        }

        // Update overall status
        if (health.issues.some(i => i.severity === 'high')) {
          health.status = 'degraded';
        } else if (health.issues.some(i => i.severity === 'medium')) {
          health.status = 'warning';
        }

        return {
          success: true,
          ...health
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

export default cacheManagementTools;
