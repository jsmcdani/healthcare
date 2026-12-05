/**
 * Graph Query Tools for Claude Admin Agent
 *
 * Execute AQL queries, explore graph structure, and manage Haven layer
 */

export const graphQueryTools = [
  {
    name: 'run_graph_query',
    description: 'Execute an AQL query against the graph database. Has built-in safety limits. For exploratory queries only - not for data modification.',
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'AQL query to execute (SELECT queries only)'
        },
        bindVars: {
          type: 'object',
          description: 'Bind variables for the query'
        },
        limit: {
          type: 'number',
          description: 'Maximum rows to return (safety limit)',
          default: 100,
          maximum: 1000
        },
        explain: {
          type: 'boolean',
          description: 'Return query execution plan instead of results',
          default: false
        }
      },
      required: ['query']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        // Safety checks
        const queryLower = input.query.toLowerCase().trim();

        // Block dangerous operations
        const blockedKeywords = ['insert', 'update', 'remove', 'replace', 'upsert', 'create', 'drop', 'truncate'];
        for (const keyword of blockedKeywords) {
          if (queryLower.includes(keyword)) {
            return {
              success: false,
              error: `Blocked: Query contains "${keyword}" which is not allowed for safety. Use read-only queries.`,
              allowedOperations: ['FOR', 'FILTER', 'RETURN', 'COLLECT', 'SORT', 'LIMIT', 'LET']
            };
          }
        }

        // Ensure query has a LIMIT
        const limit = Math.min(input.limit || 100, 1000);
        let query = input.query;

        if (!queryLower.includes('limit')) {
          query = `${query} LIMIT ${limit}`;
        }

        // Explain mode
        if (input.explain) {
          const plan = await db.explain(query, input.bindVars || {});
          return {
            success: true,
            explain: {
              estimatedCost: plan.plan?.estimatedCost,
              estimatedNrItems: plan.plan?.estimatedNrItems,
              nodes: plan.plan?.nodes?.length,
              collections: plan.plan?.collections
            }
          };
        }

        // Execute query
        const startTime = Date.now();
        const cursor = await db.query(query, input.bindVars || {});
        const results = await cursor.all();
        const duration = Date.now() - startTime;

        // Log to audit
        try {
          await orchestrator.adminAgent?.auditLogger?.log({
            action: 'run_graph_query',
            actor: 'claude-admin-agent',
            resource: 'graph',
            resourceType: 'database',
            operation: 'query',
            details: {
              queryHash: Buffer.from(input.query).toString('base64').slice(0, 20),
              resultCount: results.length,
              duration: duration
            },
            timestamp: new Date().toISOString()
          });
        } catch (auditError) {
          // Don't fail if audit logging fails
        }

        return {
          success: true,
          query: input.query,
          resultCount: results.length,
          duration: `${duration}ms`,
          results: results.slice(0, limit)
        };

      } catch (error) {
        return {
          success: false,
          error: error.message,
          errorNum: error.errorNum
        };
      }
    }
  },

  {
    name: 'get_graph_stats',
    description: 'Get statistics about the graph database including node counts, edge counts, and collection sizes.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Filter stats by organization ID (optional)'
        },
        detailed: {
          type: 'boolean',
          description: 'Include detailed per-collection stats',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const collections = await db.listCollections();

        const stats = {
          totalCollections: collections.length,
          documentCollections: 0,
          edgeCollections: 0,
          orgCollections: {},
          systemCollections: [],
          totalDocuments: 0
        };

        const collectionStats = [];

        for (const colInfo of collections) {
          const col = db.collection(colInfo.name);

          try {
            const count = await col.count();
            const docCount = count.count || 0;
            stats.totalDocuments += docCount;

            const colStat = {
              name: colInfo.name,
              type: colInfo.type === 3 ? 'edge' : 'document',
              documents: docCount
            };

            if (colInfo.type === 3) {
              stats.edgeCollections++;
            } else {
              stats.documentCollections++;
            }

            // Categorize by org
            const orgMatch = colInfo.name.match(/^org_([^_]+)_/);
            if (orgMatch) {
              const orgId = orgMatch[1];

              // Filter by orgId if specified
              if (input.orgId && orgId !== input.orgId) continue;

              if (!stats.orgCollections[orgId]) {
                stats.orgCollections[orgId] = {
                  collections: 0,
                  documents: 0,
                  types: {}
                };
              }

              stats.orgCollections[orgId].collections++;
              stats.orgCollections[orgId].documents += docCount;

              const colType = colInfo.name.replace(`org_${orgId}_`, '');
              stats.orgCollections[orgId].types[colType] = docCount;
            } else {
              stats.systemCollections.push(colStat);
            }

            if (input.detailed) {
              collectionStats.push(colStat);
            }

          } catch (error) {
            // Skip collections we can't access
          }
        }

        // Sort and limit detailed stats
        if (input.detailed) {
          collectionStats.sort((a, b) => b.documents - a.documents);
          stats.collections = collectionStats.slice(0, 50);
        }

        // Summary
        stats.summary = {
          orgs: Object.keys(stats.orgCollections).length,
          largestOrg: Object.entries(stats.orgCollections)
            .sort((a, b) => b[1].documents - a[1].documents)[0] || null
        };

        return {
          success: true,
          stats: stats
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
    name: 'explore_edges',
    description: 'Explore edges in the graph for a specific organization. Find relationships between metadata components.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID'
        },
        edgeType: {
          type: 'string',
          description: 'Filter by edge type (e.g., "REFERENCES", "READS_FIELD", "WRITES_FIELD", "DEPENDS_ON")'
        },
        fromType: {
          type: 'string',
          description: 'Filter by source collection type (e.g., "apex_classes", "flows")'
        },
        toType: {
          type: 'string',
          description: 'Filter by target collection type'
        },
        limit: {
          type: 'number',
          description: 'Maximum edges to return',
          default: 50
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const edgeCollection = `org_${input.orgId}_edges`;

        // Check if collection exists
        const col = db.collection(edgeCollection);
        const exists = await col.exists();

        if (!exists) {
          return {
            success: false,
            error: `Edge collection not found: ${edgeCollection}`,
            suggestion: 'Run metadata ingestion to populate graph edges'
          };
        }

        // Build query
        let filters = [];
        let bindVars = {};

        if (input.edgeType) {
          filters.push('e.edgeType == @edgeType');
          bindVars.edgeType = input.edgeType;
        }

        if (input.fromType) {
          filters.push(`CONTAINS(e._from, @fromType)`);
          bindVars.fromType = input.fromType;
        }

        if (input.toType) {
          filters.push(`CONTAINS(e._to, @toType)`);
          bindVars.toType = input.toType;
        }

        const filterClause = filters.length > 0 ? `FILTER ${filters.join(' AND ')}` : '';
        const limit = Math.min(input.limit || 50, 200);

        const query = `
          FOR e IN ${edgeCollection}
            ${filterClause}
            LIMIT ${limit}
            RETURN {
              from: e._from,
              to: e._to,
              edgeType: e.edgeType,
              metadata: e.metadata
            }
        `;

        const cursor = await db.query(query, bindVars);
        const edges = await cursor.all();

        // Get edge type summary
        const summaryQuery = `
          FOR e IN ${edgeCollection}
            COLLECT edgeType = e.edgeType WITH COUNT INTO count
            SORT count DESC
            RETURN { edgeType, count }
        `;

        const summaryCursor = await db.query(summaryQuery);
        const edgeTypeSummary = await summaryCursor.all();

        return {
          success: true,
          orgId: input.orgId,
          edgeCount: edges.length,
          edges: edges,
          summary: {
            totalEdgeTypes: edgeTypeSummary.length,
            byType: edgeTypeSummary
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
    name: 'find_node_connections',
    description: 'Find all connections (incoming and outgoing edges) for a specific node in the graph.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID'
        },
        nodeId: {
          type: 'string',
          description: 'Full node ID (e.g., "org_00D123_apex_classes/MyClass") or just the key'
        },
        direction: {
          type: 'string',
          enum: ['inbound', 'outbound', 'any'],
          description: 'Direction of edges to find',
          default: 'any'
        },
        depth: {
          type: 'number',
          description: 'Traversal depth (1-3)',
          default: 1,
          minimum: 1,
          maximum: 3
        }
      },
      required: ['orgId', 'nodeId']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const edgeCollection = `org_${input.orgId}_edges`;

        // Check if collection exists
        const col = db.collection(edgeCollection);
        const exists = await col.exists();

        if (!exists) {
          return {
            success: false,
            error: `Edge collection not found: ${edgeCollection}`
          };
        }

        // Normalize nodeId - could be full ID or partial
        let nodeId = input.nodeId;
        if (!nodeId.includes('/')) {
          // Try to find it
          return {
            success: false,
            error: 'Please provide full node ID (e.g., "org_00D123_apex_classes/MyClass")'
          };
        }

        const connections = {
          nodeId: nodeId,
          inbound: [],
          outbound: []
        };

        // Find inbound edges
        if (input.direction === 'inbound' || input.direction === 'any') {
          const inQuery = `
            FOR e IN ${edgeCollection}
              FILTER e._to == @nodeId
              LIMIT 100
              RETURN { from: e._from, edgeType: e.edgeType }
          `;
          const inCursor = await db.query(inQuery, { nodeId: nodeId });
          connections.inbound = await inCursor.all();
        }

        // Find outbound edges
        if (input.direction === 'outbound' || input.direction === 'any') {
          const outQuery = `
            FOR e IN ${edgeCollection}
              FILTER e._from == @nodeId
              LIMIT 100
              RETURN { to: e._to, edgeType: e.edgeType }
          `;
          const outCursor = await db.query(outQuery, { nodeId: nodeId });
          connections.outbound = await outCursor.all();
        }

        return {
          success: true,
          connections: connections,
          summary: {
            inboundCount: connections.inbound.length,
            outboundCount: connections.outbound.length,
            totalConnections: connections.inbound.length + connections.outbound.length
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
    name: 'get_collection_schema',
    description: 'Analyze the schema/structure of documents in a collection by sampling documents.',
    input_schema: {
      type: 'object',
      properties: {
        collection: {
          type: 'string',
          description: 'Collection name to analyze'
        },
        sampleSize: {
          type: 'number',
          description: 'Number of documents to sample',
          default: 10
        }
      },
      required: ['collection']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const col = db.collection(input.collection);
        const exists = await col.exists();

        if (!exists) {
          return {
            success: false,
            error: `Collection not found: ${input.collection}`
          };
        }

        // Get sample documents
        const sampleSize = Math.min(input.sampleSize || 10, 50);
        const query = `FOR doc IN ${input.collection} LIMIT ${sampleSize} RETURN doc`;
        const cursor = await db.query(query);
        const samples = await cursor.all();

        if (samples.length === 0) {
          return {
            success: true,
            collection: input.collection,
            documentCount: 0,
            schema: null,
            message: 'Collection is empty'
          };
        }

        // Analyze schema from samples
        const fieldCounts = {};
        const fieldTypes = {};

        for (const doc of samples) {
          analyzeObject(doc, '', fieldCounts, fieldTypes);
        }

        // Build schema
        const schema = {};
        for (const [field, count] of Object.entries(fieldCounts)) {
          schema[field] = {
            occurrences: count,
            frequency: `${Math.round(count / samples.length * 100)}%`,
            types: Array.from(fieldTypes[field] || [])
          };
        }

        // Get collection count
        const countResult = await col.count();

        return {
          success: true,
          collection: input.collection,
          documentCount: countResult.count || 0,
          sampleSize: samples.length,
          schema: schema,
          sampleDocument: samples[0]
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
    name: 'list_org_collections',
    description: 'List all collections for a specific organization with document counts.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID'
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const prefix = `org_${input.orgId}_`;
        const collections = await db.listCollections();

        const orgCollections = [];
        let totalDocuments = 0;

        for (const colInfo of collections) {
          if (colInfo.name.startsWith(prefix)) {
            const col = db.collection(colInfo.name);
            const count = await col.count();
            const docCount = count.count || 0;

            orgCollections.push({
              name: colInfo.name,
              shortName: colInfo.name.replace(prefix, ''),
              type: colInfo.type === 3 ? 'edge' : 'document',
              documents: docCount
            });

            totalDocuments += docCount;
          }
        }

        // Sort by document count
        orgCollections.sort((a, b) => b.documents - a.documents);

        return {
          success: true,
          orgId: input.orgId,
          collectionCount: orgCollections.length,
          totalDocuments: totalDocuments,
          collections: orgCollections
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

// Helper function to analyze object structure
function analyzeObject(obj, prefix, fieldCounts, fieldTypes) {
  for (const [key, value] of Object.entries(obj)) {
    const fieldPath = prefix ? `${prefix}.${key}` : key;

    fieldCounts[fieldPath] = (fieldCounts[fieldPath] || 0) + 1;

    if (!fieldTypes[fieldPath]) {
      fieldTypes[fieldPath] = new Set();
    }

    const type = value === null ? 'null' :
                 Array.isArray(value) ? 'array' :
                 typeof value;

    fieldTypes[fieldPath].add(type);

    // Recurse into nested objects (but not arrays)
    if (type === 'object' && !Array.isArray(value)) {
      analyzeObject(value, fieldPath, fieldCounts, fieldTypes);
    }
  }
}

export default graphQueryTools;
