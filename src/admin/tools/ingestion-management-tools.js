/**
 * Ingestion Management Tools for Claude Admin Agent
 *
 * Re-run collectors, recompute stats, and audit edge coverage.
 * Critical for fixing data integrity issues like missing DISPLAYS_INDIRECT edges.
 */

// Available collectors from ingestion system
const AVAILABLE_COLLECTORS = [
  'LayoutCollector',
  'FlowCollector',
  'ApexClassCollector',
  'ApexTriggerCollector',
  'ValidationRuleCollector',
  'ReportCollector',
  'DashboardCollector',
  'FlexiPageCollector',
  'FieldSetCollector',
  'ListViewCollector',
  'PermissionSetCollector',
  'ProfileCollector',
  'FormulaFieldCollector',
  'ObjectCollector'
];

export const ingestionManagementTools = [
  {
    name: 'reingest_collector',
    description: 'Re-run a specific collector to fix missing edges or refresh data. Use this when edges are missing (e.g., DISPLAYS_INDIRECT not created).',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to re-ingest'
        },
        collector: {
          type: 'string',
          enum: AVAILABLE_COLLECTORS,
          description: 'Which collector to run'
        },
        clearExisting: {
          type: 'boolean',
          description: 'Clear existing edges from this collector before re-ingesting. Use when edges have incorrect data.',
          default: false
        },
        confirm: {
          type: 'boolean',
          description: 'Required confirmation for ingestion',
          default: false
        }
      },
      required: ['orgId', 'collector']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Collector re-ingestion requires explicit confirmation.',
          warning: 'This will create new edges and may take several minutes.',
          action_required: 'Set confirm: true to proceed.',
          tip: 'Use clearExisting: true if you need to remove old/incorrect edges first.'
        };
      }

      const timestamp = new Date().toISOString();

      try {
        const db = orchestrator.arango?.db;
        const orgId = input.orgId;
        const collector = input.collector;

        const result = {
          orgId,
          collector,
          startedAt: timestamp,
          clearExisting: input.clearExisting,
          edgesBefore: 0,
          edgesCreated: 0,
          edgesAfter: 0,
          errors: 0
        };

        // Count existing edges from this collector
        const edgeCollection = `org_${orgId}_edges`;
        try {
          const sourceType = collector.replace('Collector', '');
          const countQuery = `
            FOR e IN ${edgeCollection}
              FILTER e.sourceType == @sourceType
              COLLECT WITH COUNT INTO count
              RETURN count
          `;
          const countCursor = await db.query(countQuery, { sourceType });
          const counts = await countCursor.all();
          result.edgesBefore = counts[0] || 0;
        } catch (e) {
          // Collection might not exist
        }

        // Clear existing if requested
        if (input.clearExisting && result.edgesBefore > 0) {
          const sourceType = collector.replace('Collector', '');
          const deleteQuery = `
            FOR e IN ${edgeCollection}
              FILTER e.sourceType == @sourceType
              REMOVE e IN ${edgeCollection}
          `;
          await db.query(deleteQuery, { sourceType });
          result.clearedEdges = result.edgesBefore;
          result.edgesBefore = 0;
        }

        // Call the ingestion API to re-run the collector
        // This uses the existing /api/graph/ingest-collector endpoint internally
        const ingestResult = await orchestrator.metadataIngestionService?.runSingleCollector?.(
          orgId,
          collector
        );

        if (ingestResult) {
          result.edgesCreated = ingestResult.edgesCreated || ingestResult.created || 0;
          result.errors = ingestResult.errors || 0;
        } else {
          // Fallback: try via HTTP if service method not available
          result.note = 'Direct service call not available. Use POST /api/graph/ingest-collector API.';
          result.apiCall = {
            method: 'POST',
            url: '/api/graph/ingest-collector',
            body: { orgId, collector }
          };
        }

        // Count edges after
        try {
          const sourceType = collector.replace('Collector', '');
          const countQuery = `
            FOR e IN ${edgeCollection}
              FILTER e.sourceType == @sourceType
              COLLECT WITH COUNT INTO count
              RETURN count
          `;
          const countCursor = await db.query(countQuery, { sourceType });
          const counts = await countCursor.all();
          result.edgesAfter = counts[0] || 0;
        } catch (e) {
          // Ignore
        }

        result.completedAt = new Date().toISOString();

        // Audit log
        await orchestrator.adminAgent?.auditLogger?.log({
          action: 'reingest_collector',
          actor: input._actor || 'claude-admin-agent',
          resource: orgId,
          resourceType: 'ingestion',
          operation: 'reingest',
          changes: {
            collector,
            edgesCreated: result.edgesCreated,
            clearExisting: input.clearExisting
          },
          status: 'success',
          timestamp
        });

        return {
          success: true,
          ...result,
          message: `Re-ingested ${collector}: ${result.edgesCreated} edges created`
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
    name: 'compute_graph_stats',
    description: 'Recompute pre-computed graph statistics for an org. Use this after ingestion or when stats seem incorrect.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to compute stats for'
        },
        scope: {
          type: 'string',
          enum: ['fields', 'objects', 'all'],
          description: 'Which stats to recompute',
          default: 'all'
        },
        invalidateCache: {
          type: 'boolean',
          description: 'Clear cached stats before recomputing',
          default: true
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      const timestamp = new Date().toISOString();

      try {
        const db = orchestrator.arango?.db;
        const redis = orchestrator.redisClient;
        const orgId = input.orgId;
        const scope = input.scope || 'all';

        const result = {
          orgId,
          scope,
          startedAt: timestamp,
          statsComputed: 0,
          cacheInvalidated: false
        };

        // Clear existing stats if requested
        if (input.invalidateCache) {
          // Clear from ArangoDB stats collection
          try {
            const deleteQuery = scope === 'all'
              ? `FOR s IN stats FILTER s.orgId == @orgId REMOVE s IN stats`
              : `FOR s IN stats FILTER s.orgId == @orgId AND s.type == @scope REMOVE s IN stats`;
            await db.query(deleteQuery, { orgId, scope });
            result.cacheInvalidated = true;
          } catch (e) {
            // Stats collection might not exist
          }

          // Clear from Redis
          const pattern = `stats:${orgId}:*`;
          const keys = await redis.keys(pattern);
          if (keys.length > 0) {
            await redis.del(...keys);
            result.redisCacheCleared = keys.length;
          }
        }

        // Call the stats computation service
        // This recomputes inbound/outbound counts for fields
        if (orchestrator.objectGraphService?.computePrecomputedStats) {
          const statsResult = await orchestrator.objectGraphService.computePrecomputedStats(orgId);
          result.statsComputed = statsResult?.computed || 0;
        } else {
          // Fallback: provide API call info
          result.note = 'Direct service call not available. Use POST /api/graph/compute-stats API.';
          result.apiCall = {
            method: 'POST',
            url: '/api/graph/compute-stats',
            body: { orgId }
          };
        }

        result.completedAt = new Date().toISOString();

        // Audit log
        await orchestrator.adminAgent?.auditLogger?.log({
          action: 'compute_graph_stats',
          actor: input._actor || 'claude-admin-agent',
          resource: orgId,
          resourceType: 'graph-stats',
          operation: 'recompute',
          changes: { scope, statsComputed: result.statsComputed },
          status: 'success',
          timestamp
        });

        return {
          success: true,
          ...result,
          message: `Recomputed ${result.statsComputed} stats for org ${orgId}`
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
    name: 'audit_edges',
    description: 'Audit edge coverage and identify gaps. Compares edge counts by type and can optionally compare to expected Salesforce dependency counts.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to audit'
        },
        edgeType: {
          type: 'string',
          description: 'Optional: filter to specific edge type (e.g., DISPLAYS, READS_FIELD)'
        },
        fieldFilter: {
          type: 'string',
          description: 'Optional: filter to edges involving specific field (e.g., "Case.Reason")'
        },
        includeNodeCoverage: {
          type: 'boolean',
          description: 'Include analysis of which nodes have edges vs orphaned',
          default: false
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        const orgId = input.orgId;

        const result = {
          orgId,
          auditedAt: new Date().toISOString(),
          summary: {
            totalEdges: 0,
            byType: {},
            byDomain: {},
            bySourceType: {}
          },
          coverage: {},
          issues: []
        };

        const edgeCollection = `org_${orgId}_edges`;

        // Get total edge count and breakdown
        let whereClause = '';
        const bindVars = {};

        if (input.edgeType) {
          whereClause += ' FILTER e.edgeType == @edgeType';
          bindVars.edgeType = input.edgeType;
        }

        if (input.fieldFilter) {
          whereClause += ' FILTER CONTAINS(e._to, @fieldFilter) OR CONTAINS(e.targetField, @fieldFilter)';
          bindVars.fieldFilter = input.fieldFilter;
        }

        // Count by edge type
        const byTypeQuery = `
          FOR e IN ${edgeCollection}
            ${whereClause}
            COLLECT edgeType = e.edgeType WITH COUNT INTO count
            SORT count DESC
            RETURN { edgeType, count }
        `;
        const byTypeCursor = await db.query(byTypeQuery, bindVars);
        const byTypeResults = await byTypeCursor.all();

        for (const r of byTypeResults) {
          result.summary.byType[r.edgeType || 'null'] = r.count;
          result.summary.totalEdges += r.count;
        }

        // Count by domain
        const byDomainQuery = `
          FOR e IN ${edgeCollection}
            ${whereClause}
            COLLECT refDomain = e.refDomain WITH COUNT INTO count
            SORT count DESC
            RETURN { refDomain, count }
        `;
        const byDomainCursor = await db.query(byDomainQuery, bindVars);
        const byDomainResults = await byDomainCursor.all();

        for (const r of byDomainResults) {
          result.summary.byDomain[r.refDomain || 'null'] = r.count;
        }

        // Count by source type
        const bySourceQuery = `
          FOR e IN ${edgeCollection}
            ${whereClause}
            COLLECT sourceType = e.sourceType WITH COUNT INTO count
            SORT count DESC
            RETURN { sourceType, count }
        `;
        const bySourceCursor = await db.query(bySourceQuery, bindVars);
        const bySourceResults = await bySourceCursor.all();

        for (const r of bySourceResults) {
          result.summary.bySourceType[r.sourceType || 'null'] = r.count;
        }

        // Node coverage analysis
        if (input.includeNodeCoverage) {
          // Fields with edges vs without
          try {
            const fieldCountQuery = `
              LET fieldsWithEdges = (
                FOR e IN ${edgeCollection}
                  FILTER CONTAINS(e._to, '_fields/')
                  COLLECT field = e._to
                  RETURN 1
              )
              LET totalFields = (
                FOR f IN org_${orgId}_fields
                  RETURN 1
              )
              RETURN {
                fieldsWithEdges: LENGTH(fieldsWithEdges),
                totalFields: LENGTH(totalFields)
              }
            `;
            const coverageCursor = await db.query(fieldCountQuery);
            const coverageResults = await coverageCursor.all();

            if (coverageResults.length > 0) {
              const cov = coverageResults[0];
              result.coverage.fields = {
                withEdges: cov.fieldsWithEdges,
                total: cov.totalFields,
                orphaned: cov.totalFields - cov.fieldsWithEdges,
                coveragePercent: cov.totalFields > 0
                  ? Math.round((cov.fieldsWithEdges / cov.totalFields) * 100)
                  : 0
              };
            }
          } catch (e) {
            result.coverage.fields = { error: e.message };
          }

          // Flows with edges vs without
          try {
            const flowCoverageQuery = `
              LET flowsWithEdges = (
                FOR e IN ${edgeCollection}
                  FILTER CONTAINS(e._from, '_flows/')
                  COLLECT flow = e._from
                  RETURN 1
              )
              LET totalFlows = (
                FOR f IN org_${orgId}_flows
                  RETURN 1
              )
              RETURN {
                flowsWithEdges: LENGTH(flowsWithEdges),
                totalFlows: LENGTH(totalFlows)
              }
            `;
            const flowCursor = await db.query(flowCoverageQuery);
            const flowResults = await flowCursor.all();

            if (flowResults.length > 0) {
              const cov = flowResults[0];
              result.coverage.flows = {
                withEdges: cov.flowsWithEdges,
                total: cov.totalFlows,
                orphaned: cov.totalFlows - cov.flowsWithEdges,
                coveragePercent: cov.totalFlows > 0
                  ? Math.round((cov.flowsWithEdges / cov.totalFlows) * 100)
                  : 0
              };
            }
          } catch (e) {
            result.coverage.flows = { error: e.message };
          }
        }

        // Identify potential issues
        if (result.summary.byType['null'] > 0) {
          result.issues.push({
            severity: 'medium',
            issue: 'Edges with null edgeType',
            count: result.summary.byType['null'],
            recommendation: 'Run validate_schema to identify and fix'
          });
        }

        if (result.summary.byDomain['null'] > 0 || result.summary.byDomain['UNKNOWN'] > 0) {
          result.issues.push({
            severity: 'low',
            issue: 'Edges with unknown/null domain',
            count: (result.summary.byDomain['null'] || 0) + (result.summary.byDomain['UNKNOWN'] || 0),
            recommendation: 'Consider re-ingesting affected collectors'
          });
        }

        // Check for missing edge types (common ones that should exist)
        const expectedTypes = ['READS_FIELD', 'WRITES_FIELD', 'DISPLAYS', 'VALIDATES'];
        for (const expected of expectedTypes) {
          if (!result.summary.byType[expected] || result.summary.byType[expected] === 0) {
            result.issues.push({
              severity: 'medium',
              issue: `No ${expected} edges found`,
              recommendation: `Re-run appropriate collector to create ${expected} edges`
            });
          }
        }

        result.healthStatus = result.issues.length === 0 ? 'healthy'
          : result.issues.some(i => i.severity === 'high') ? 'critical'
          : result.issues.some(i => i.severity === 'medium') ? 'needs_attention'
          : 'minor_issues';

        return {
          success: true,
          ...result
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
    name: 'get_field_dependencies',
    description: 'Get detailed dependency information for a specific field. Shows all inbound and outbound edges grouped by type.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID'
        },
        fieldName: {
          type: 'string',
          description: 'Field to analyze in Object.Field format (e.g., "Case.Reason")'
        },
        direction: {
          type: 'string',
          enum: ['inbound', 'outbound', 'both'],
          description: 'Direction of dependencies to fetch',
          default: 'both'
        }
      },
      required: ['orgId', 'fieldName']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        const orgId = input.orgId;
        const fieldName = input.fieldName;
        const fieldNodeId = `org_${orgId}_fields/${fieldName}`;

        const result = {
          orgId,
          field: fieldName,
          nodeId: fieldNodeId,
          inbound: { count: 0, byType: {}, items: [] },
          outbound: { count: 0, byType: {}, items: [] }
        };

        const edgeCollection = `org_${orgId}_edges`;

        // Inbound edges (things that depend on this field)
        if (input.direction === 'inbound' || input.direction === 'both') {
          const inboundQuery = `
            FOR e IN ${edgeCollection}
              FILTER e._to == @fieldNodeId
              RETURN {
                _from: e._from,
                edgeType: e.edgeType,
                refDomain: e.refDomain,
                sourceType: e.sourceType,
                sourceName: e.sourceName
              }
          `;
          const inboundCursor = await db.query(inboundQuery, { fieldNodeId });
          const inboundEdges = await inboundCursor.all();

          result.inbound.count = inboundEdges.length;
          result.inbound.items = inboundEdges.slice(0, 50);

          for (const edge of inboundEdges) {
            const type = edge.edgeType || 'unknown';
            result.inbound.byType[type] = (result.inbound.byType[type] || 0) + 1;
          }
        }

        // Outbound edges (things this field depends on - rare for fields)
        if (input.direction === 'outbound' || input.direction === 'both') {
          const outboundQuery = `
            FOR e IN ${edgeCollection}
              FILTER e._from == @fieldNodeId
              RETURN {
                _to: e._to,
                edgeType: e.edgeType,
                refDomain: e.refDomain,
                sourceType: e.sourceType
              }
          `;
          const outboundCursor = await db.query(outboundQuery, { fieldNodeId });
          const outboundEdges = await outboundCursor.all();

          result.outbound.count = outboundEdges.length;
          result.outbound.items = outboundEdges.slice(0, 50);

          for (const edge of outboundEdges) {
            const type = edge.edgeType || 'unknown';
            result.outbound.byType[type] = (result.outbound.byType[type] || 0) + 1;
          }
        }

        result.totalDependencies = result.inbound.count + result.outbound.count;

        return {
          success: true,
          ...result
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
    name: 'list_collectors',
    description: 'List all available collectors and their status/configuration.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Optional: show collector stats for specific org'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;

        const result = {
          availableCollectors: AVAILABLE_COLLECTORS,
          collectorInfo: {}
        };

        // Map collectors to their source types and edge types
        const collectorMapping = {
          LayoutCollector: { sourceType: 'Layout', edgeTypes: ['DISPLAYS', 'DISPLAYS_INDIRECT', 'HAS_RELATED_LIST'] },
          FlowCollector: { sourceType: 'Flow', edgeTypes: ['READS_FIELD', 'WRITES_FIELD', 'FILTER', 'ASSIGN', 'INVOKE', 'TRIGGERS_ON'] },
          ApexClassCollector: { sourceType: 'ApexClass', edgeTypes: ['REFERENCES'] },
          ApexTriggerCollector: { sourceType: 'ApexTrigger', edgeTypes: ['REFERENCES', 'TRIGGERS_ON'] },
          ValidationRuleCollector: { sourceType: 'ValidationRule', edgeTypes: ['VALIDATES'] },
          ReportCollector: { sourceType: 'Report', edgeTypes: ['DISPLAYS'] },
          DashboardCollector: { sourceType: 'Dashboard', edgeTypes: ['DISPLAYS'] },
          FlexiPageCollector: { sourceType: 'FlexiPage', edgeTypes: ['DISPLAYS'] },
          FieldSetCollector: { sourceType: 'FieldSet', edgeTypes: ['INCLUDES'] },
          ListViewCollector: { sourceType: 'ListView', edgeTypes: ['DISPLAYS'] },
          PermissionSetCollector: { sourceType: 'PermissionSet', edgeTypes: ['GRANTS'] },
          ProfileCollector: { sourceType: 'Profile', edgeTypes: ['GRANTS'] },
          FormulaFieldCollector: { sourceType: 'FormulaField', edgeTypes: ['FORMULA_DEPENDS'] },
          ObjectCollector: { sourceType: 'Object', edgeTypes: [] }
        };

        for (const collector of AVAILABLE_COLLECTORS) {
          const mapping = collectorMapping[collector] || { sourceType: 'Unknown', edgeTypes: [] };
          result.collectorInfo[collector] = {
            sourceType: mapping.sourceType,
            createsEdgeTypes: mapping.edgeTypes
          };
        }

        // Get edge counts per collector if org specified
        if (input.orgId && db) {
          const edgeCollection = `org_${input.orgId}_edges`;
          try {
            const statsQuery = `
              FOR e IN ${edgeCollection}
                COLLECT sourceType = e.sourceType WITH COUNT INTO count
                RETURN { sourceType, count }
            `;
            const statsCursor = await db.query(statsQuery);
            const stats = await statsCursor.all();

            for (const stat of stats) {
              // Find collector for this source type
              for (const [collector, info] of Object.entries(result.collectorInfo)) {
                if (info.sourceType === stat.sourceType) {
                  result.collectorInfo[collector].edgesInOrg = stat.count;
                  break;
                }
              }
            }
          } catch (e) {
            result.statsError = e.message;
          }
        }

        return {
          success: true,
          ...result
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

export default ingestionManagementTools;
