/**
 * Blast Radius Analyzer Service
 *
 * Computes impact radius when metadata changes by traversing the dependency graph.
 * Uses existing Arango edges created during metadata ingestion:
 * - USES_FIELD: Apex/Flow/Validation references to fields
 * - DISPLAYS: Layouts/Pages display fields
 * - CALLS_ENDPOINT: Apex calls external APIs
 * - TRIGGERS_ON: Triggers execute on objects
 *
 * Architecture: Graph-First Analysis
 * - Traverses Arango graph (not real-time, runs after DiffEngine)
 * - Computes 1-2 hop impacts from changed object
 * - Cross-org awareness (Prod vs Full comparison)
 * - Feeds SuggestionEngine for risk scoring
 */

import { Logger } from '../utils/logger.js';

export class BlastRadiusAnalyzerService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('BlastRadiusAnalyzer');

    // Default traversal settings
    this.defaultMaxDepth = 2;
    this.defaultMaxNodes = 100;

    // Metrics
    this.metrics = {
      analysesRun: 0,
      totalImpactsComputed: 0,
      errors: 0
    };
  }

  /**
   * Initialize service
   */
  async initialize() {
    await this.ensureGraphCollections();
    this.logger.info('Blast Radius Analyzer Service initialized');
    return true;
  }

  /**
   * Ensure graph edge collections exist
   */
  async ensureGraphCollections() {
    const db = this.orchestrator.db;
    const edgeCollections = ['USES_FIELD', 'DISPLAYS', 'CALLS_ENDPOINT', 'TRIGGERS_ON'];

    for (const name of edgeCollections) {
      try {
        const collection = db.collection(name);
        await collection.get();
      } catch (error) {
        if (error.code === 404 || error.errorNum === 1203) {
          await db.createEdgeCollection(name);
          this.logger.info(`Created edge collection: ${name}`);
        }
      }
    }
  }

  /**
   * Compute blast radius for a changed metadata object
   *
   * @param {string} orgId - Organization ID
   * @param {string} metadataId - Metadata object ID or full name
   * @param {Object} options - Analysis options
   * @returns {Object} Blast radius results
   */
  async computeBlastRadius(orgId, metadataId, options = {}) {
    const startTime = Date.now();
    const maxDepth = options.maxDepth || this.defaultMaxDepth;
    const maxNodes = options.maxNodes || this.defaultMaxNodes;

    this.logger.info(`Computing blast radius for ${metadataId} (depth: ${maxDepth}, max nodes: ${maxNodes})`);

    try {
      const db = this.orchestrator.db;

      // Get the metadata object
      const metadataObject = await this.getMetadataObject(db, orgId, metadataId);
      if (!metadataObject) {
        throw new Error(`Metadata object not found: ${metadataId}`);
      }

      // Traverse graph to find impacts - pass orgId to use org-specific edges
      const impacts = await this.traverseGraph(db, metadataObject._id, maxDepth, maxNodes, orgId);

      // Categorize impacts by depth and type
      const categorized = this.categorizeImpacts(impacts, metadataObject);

      // Calculate impact metrics
      const metrics = this.calculateImpactMetrics(categorized);

      this.metrics.analysesRun++;
      this.metrics.totalImpactsComputed += metrics.totalImpacts;

      const duration = Date.now() - startTime;

      return {
        success: true,
        origin: {
          id: metadataObject._id,
          name: metadataObject.fullName,
          type: metadataObject.type
        },
        blastRadius: {
          directImpacts: metrics.directImpacts,
          transitiveImpacts: metrics.transitiveImpacts,
          totalImpacts: metrics.totalImpacts,
          maxDepthReached: impacts.maxDepthReached,
          affectedComponents: categorized.components,
          impactByType: categorized.byType,
          impactByDepth: categorized.byDepth
        },
        duration
      };

    } catch (error) {
      this.logger.error('Blast radius computation failed:', error);
      this.metrics.errors++;
      throw error;
    }
  }

  /**
   * Get metadata object by ID or full name
   *
   * @param {Object} db - ArangoDB database
   * @param {string} orgId - Organization ID
   * @param {string} metadataId - Object ID (_id) or full name
   * @returns {Object|null} Metadata object
   */
  async getMetadataObject(db, orgId, metadataId) {
    let cursor;

    // Try by _id first
    if (metadataId.includes('/')) {
      try {
        const doc = await db.collection('MetadataObject').document(metadataId);
        if (doc && doc.orgId === orgId) {
          return doc;
        }
      } catch (error) {
        // Continue to try by fullName
      }
    }

    // Try by fullName
    cursor = await db.query(`
      FOR obj IN MetadataObject
        FILTER obj.orgId == @orgId
        AND obj.fullName == @metadataId
        LIMIT 1
        RETURN obj
    `, { orgId, metadataId });

    return await cursor.next();
  }

  /**
   * Traverse dependency graph to find impacted components
   *
   * Uses AQL graph traversal on org-specific edges collection:
   * - INBOUND: What uses/depends on this object
   * - OUTBOUND: What this object uses/depends on
   *
   * @param {Object} db - ArangoDB database
   * @param {string} startVertex - Starting vertex _id
   * @param {number} maxDepth - Maximum traversal depth
   * @param {number} maxNodes - Maximum nodes to return
   * @param {string} orgId - Organization ID for org-specific edges
   * @returns {Object} Traversal results
   */
  async traverseGraph(db, startVertex, maxDepth, maxNodes, orgId = null) {
    // Determine the edges collection - use org-specific if orgId provided
    const edgesCollection = orgId ? `org_${orgId}_edges` : 'USES_FIELD, DISPLAYS, CALLS_ENDPOINT, TRIGGERS_ON';

    // For org-specific edges, use collection binding
    if (orgId) {
      // Traverse INBOUND to find what depends on this object (most critical for blast radius)
      const inboundCursor = await db.query(`
        FOR vertex, edge, path IN 1..@maxDepth INBOUND @startVertex @@edges
          OPTIONS {
            uniqueVertices: 'global',
            bfs: true
          }
          LIMIT @maxNodes
          RETURN {
            vertex: vertex,
            edge: edge,
            depth: LENGTH(path.vertices) - 1,
            path: path.vertices[*]._id
          }
      `, { startVertex, maxDepth, maxNodes, '@edges': edgesCollection });

      const inboundImpacts = await inboundCursor.all();

      // Traverse OUTBOUND to find what this object depends on
      const outboundCursor = await db.query(`
        FOR vertex, edge, path IN 1..@maxDepth OUTBOUND @startVertex @@edges
          OPTIONS {
            uniqueVertices: 'global',
            bfs: true
          }
          LIMIT @maxNodes
          RETURN {
            vertex: vertex,
            edge: edge,
            depth: LENGTH(path.vertices) - 1,
            path: path.vertices[*]._id,
            direction: 'outbound'
          }
      `, { startVertex, maxDepth, maxNodes: Math.floor(maxNodes / 2), '@edges': edgesCollection });

      const outboundImpacts = await outboundCursor.all();

      return {
        inbound: inboundImpacts,
        outbound: outboundImpacts,
        maxDepthReached: Math.max(
          ...inboundImpacts.map(i => i.depth),
          ...outboundImpacts.map(i => i.depth),
          0
        )
      };
    }

    // Fallback to named edge collections (legacy - these are mostly empty)
    const inboundCursor = await db.query(`
      FOR vertex, edge, path IN 1..@maxDepth INBOUND @startVertex
        USES_FIELD, DISPLAYS, CALLS_ENDPOINT, TRIGGERS_ON
        OPTIONS {
          uniqueVertices: 'global',
          bfs: true
        }
        LIMIT @maxNodes
        RETURN {
          vertex: vertex,
          edge: edge,
          depth: LENGTH(path.vertices) - 1,
          path: path.vertices[*]._id
        }
    `, { startVertex, maxDepth, maxNodes });

    const inboundImpacts = await inboundCursor.all();

    const outboundCursor = await db.query(`
      FOR vertex, edge, path IN 1..@maxDepth OUTBOUND @startVertex
        USES_FIELD, DISPLAYS, CALLS_ENDPOINT, TRIGGERS_ON
        OPTIONS {
          uniqueVertices: 'global',
          bfs: true
        }
        LIMIT @maxNodes
        RETURN {
          vertex: vertex,
          edge: edge,
          depth: LENGTH(path.vertices) - 1,
          path: path.vertices[*]._id,
          direction: 'outbound'
        }
    `, { startVertex, maxDepth, maxNodes: Math.floor(maxNodes / 2) });

    const outboundImpacts = await outboundCursor.all();

    return {
      inbound: inboundImpacts,
      outbound: outboundImpacts,
      maxDepthReached: Math.max(
        ...inboundImpacts.map(i => i.depth),
        ...outboundImpacts.map(i => i.depth),
        0
      )
    };
  }

  /**
   * Categorize impacts by type and depth
   *
   * @param {Object} impacts - Traversal results
   * @param {Object} origin - Origin metadata object
   * @returns {Object} Categorized impacts
   */
  categorizeImpacts(impacts, origin) {
    const components = [];
    const byType = new Map();
    const byDepth = new Map();

    // Process inbound impacts (what depends on this object)
    for (const impact of impacts.inbound) {
      const component = {
        id: impact.vertex._id,
        name: impact.vertex.fullName || impact.vertex.name,
        type: impact.vertex.type,
        depth: impact.depth,
        edgeType: impact.edge?.type,
        direction: 'inbound',
        risk: this.assessRisk(impact.depth, impact.edge?.type)
      };

      components.push(component);

      // Count by type
      const typeCount = byType.get(component.type) || 0;
      byType.set(component.type, typeCount + 1);

      // Count by depth
      const depthCount = byDepth.get(impact.depth) || 0;
      byDepth.set(impact.depth, depthCount + 1);
    }

    // Process outbound impacts (what this object depends on)
    for (const impact of impacts.outbound) {
      const component = {
        id: impact.vertex._id,
        name: impact.vertex.fullName || impact.vertex.name,
        type: impact.vertex.type,
        depth: impact.depth,
        edgeType: impact.edge?.type,
        direction: 'outbound',
        risk: this.assessRisk(impact.depth, impact.edge?.type, 'outbound')
      };

      components.push(component);

      const typeCount = byType.get(component.type) || 0;
      byType.set(component.type, typeCount + 1);

      const depthCount = byDepth.get(impact.depth) || 0;
      byDepth.set(impact.depth, depthCount + 1);
    }

    return {
      components,
      byType: Array.from(byType.entries()).map(([type, count]) => ({ type, count })),
      byDepth: Array.from(byDepth.entries()).map(([depth, count]) => ({ depth, count }))
    };
  }

  /**
   * Assess risk level based on depth and edge type
   *
   * @param {number} depth - Traversal depth
   * @param {string} edgeType - Type of dependency edge
   * @param {string} direction - 'inbound' or 'outbound'
   * @returns {string} Risk level: 'high', 'medium', 'low'
   */
  assessRisk(depth, edgeType, direction = 'inbound') {
    // Inbound impacts (what depends on this) are higher risk
    if (direction === 'inbound') {
      if (depth === 1) {
        // Direct dependencies are high risk
        return 'high';
      } else if (depth === 2) {
        // Transitive dependencies are medium risk
        return 'medium';
      }
    }

    // Outbound impacts (what this depends on) are lower risk
    if (direction === 'outbound') {
      if (depth === 1) {
        return 'medium';
      }
    }

    return 'low';
  }

  /**
   * Calculate impact metrics
   *
   * @param {Object} categorized - Categorized impacts
   * @returns {Object} Impact metrics
   */
  calculateImpactMetrics(categorized) {
    const directImpacts = categorized.components.filter(c => c.depth === 1 && c.direction === 'inbound').length;
    const transitiveImpacts = categorized.components.filter(c => c.depth > 1 && c.direction === 'inbound').length;
    const totalImpacts = categorized.components.length;

    return {
      directImpacts,
      transitiveImpacts,
      totalImpacts
    };
  }

  /**
   * Batch compute blast radius for multiple changes
   *
   * Efficiently processes multiple changes from DiffEngine results.
   *
   * @param {string} orgId - Organization ID
   * @param {Array} changes - Array of change records from DiffEngine
   * @param {Object} options - Analysis options
   * @returns {Array} Blast radius results for each change
   */
  async batchComputeBlastRadius(orgId, changes, options = {}) {
    this.logger.info(`Batch computing blast radius for ${changes.length} changes`);

    const results = [];

    for (const change of changes) {
      try {
        const blastRadius = await this.computeBlastRadius(orgId, change.objectName, options);
        results.push({
          change,
          blastRadius
        });
      } catch (error) {
        this.logger.error(`Failed to compute blast radius for ${change.objectName}:`, error);
        results.push({
          change,
          error: error.message
        });
      }
    }

    return results;
  }

  /**
   * Run scheduled blast radius for all active orgs (called by BackgroundServiceManager)
   * Wrapper method with no parameters for nightly automation
   */
  async runScheduledBlastRadius() {
    try {
      this.logger.info('🕐 Running scheduled blast radius analysis for all orgs...');

      // Get all active orgs from registry (returns {inbound: [], outbound: []})
      const orgsData = await this.orchestrator.orgRegistry.getAllOrgs();
      const allOrgs = [...(orgsData.inbound || []), ...(orgsData.outbound || [])];
      const activeOrgs = allOrgs.filter(org => org.active !== false);

      this.logger.info(`Found ${activeOrgs.length} active orgs for blast radius analysis`);

      // Get today's date for change filtering
      const today = new Date();
      const todayDate = today.toISOString().split('T')[0];
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayDate = yesterday.toISOString().split('T')[0];

      const results = [];

      for (const org of activeOrgs) {
        try {
          this.logger.info(`📊 Running blast radius analysis for org: ${org.orgId} (${org.name})`);

          // Get recent metadata changes from MetadataChange collection
          const db = this.orchestrator.db;
          const cursor = await db.query(`
            FOR change IN MetadataChange
              FILTER change.orgId == @orgId
              FILTER change.date >= @yesterdayDate AND change.date <= @todayDate
              RETURN change
          `, { orgId: org.orgId, yesterdayDate, todayDate });

          const changes = await cursor.all();

          if (changes.length === 0) {
            this.logger.info(`No changes found for ${org.orgId}, skipping blast radius analysis`);
            continue;
          }

          this.logger.info(`Found ${changes.length} changes for ${org.orgId}, computing blast radius...`);

          // Run batch blast radius analysis
          const blastRadiusResults = await this.batchComputeBlastRadius(org.orgId, changes, {
            maxDepth: 2,
            maxNodes: 100
          });

          // Store results in ImpactAnalysis collection
          for (const result of blastRadiusResults) {
            if (result.blastRadius && result.blastRadius.success) {
              await db.collection('ImpactAnalysis').save({
                orgId: org.orgId,
                changeId: result.change._id,
                objectName: result.change.objectName,
                analysisType: 'blast_radius',
                results: result.blastRadius,
                analyzedAt: new Date().toISOString()
              });
            }
          }

          results.push({
            orgId: org.orgId,
            changesAnalyzed: changes.length,
            successfulAnalyses: blastRadiusResults.filter(r => r.blastRadius?.success).length,
            failedAnalyses: blastRadiusResults.filter(r => r.error).length
          });

        } catch (orgError) {
          this.logger.error(`Failed blast radius analysis for ${org.orgId}:`, {
            error: orgError.message,
            orgId: org.orgId
          });
        }
      }

      this.logger.info('✅ Scheduled blast radius analysis complete for all orgs');
      return {
        success: true,
        orgsProcessed: results.length,
        totalChangesAnalyzed: results.reduce((sum, r) => sum + (r.changesAnalyzed || 0), 0),
        totalSuccessful: results.reduce((sum, r) => sum + (r.successfulAnalyses || 0), 0),
        totalFailed: results.reduce((sum, r) => sum + (r.failedAnalyses || 0), 0)
      };
    } catch (error) {
      this.logger.error('Failed to run scheduled blast radius analysis:', error);
      throw error;
    }
  }

  /**
   * Compare blast radius across orgs (e.g., Prod vs Full)
   *
   * Identifies divergence in dependencies between environments.
   *
   * @param {string} org1Id - First org ID (e.g., Prod)
   * @param {string} org2Id - Second org ID (e.g., Full)
   * @param {string} metadataName - Metadata object full name
   * @param {Object} options - Analysis options
   * @returns {Object} Cross-org comparison
   */
  async compareBlastRadiusAcrossOrgs(org1Id, org2Id, metadataName, options = {}) {
    this.logger.info(`Comparing blast radius for ${metadataName} across ${org1Id} and ${org2Id}`);

    const [org1Radius, org2Radius] = await Promise.all([
      this.computeBlastRadius(org1Id, metadataName, options),
      this.computeBlastRadius(org2Id, metadataName, options)
    ]);

    // Find differences in impacted components
    const org1Components = new Set(org1Radius.blastRadius.affectedComponents.map(c => c.name));
    const org2Components = new Set(org2Radius.blastRadius.affectedComponents.map(c => c.name));

    const onlyInOrg1 = [...org1Components].filter(c => !org2Components.has(c));
    const onlyInOrg2 = [...org2Components].filter(c => !org1Components.has(c));
    const common = [...org1Components].filter(c => org2Components.has(c));

    return {
      metadataName,
      org1: {
        orgId: org1Id,
        totalImpacts: org1Radius.blastRadius.totalImpacts,
        uniqueImpacts: onlyInOrg1.length
      },
      org2: {
        orgId: org2Id,
        totalImpacts: org2Radius.blastRadius.totalImpacts,
        uniqueImpacts: onlyInOrg2.length
      },
      commonImpacts: common.length,
      divergence: {
        onlyInOrg1,
        onlyInOrg2,
        divergenceScore: (onlyInOrg1.length + onlyInOrg2.length) / (common.length + onlyInOrg1.length + onlyInOrg2.length)
      }
    };
  }

  /**
   * Get critical paths (highest risk impact chains)
   *
   * Identifies the most critical dependency paths from changed object.
   *
   * @param {string} orgId - Organization ID
   * @param {string} metadataId - Metadata object ID or full name
   * @param {number} topN - Number of critical paths to return
   * @returns {Array} Critical paths sorted by risk
   */
  async getCriticalPaths(orgId, metadataId, topN = 10) {
    const db = this.orchestrator.db;
    const metadataObject = await this.getMetadataObject(db, orgId, metadataId);
    const edgesCollection = `org_${orgId}_edges`;

    if (!metadataObject) {
      throw new Error(`Metadata object not found: ${metadataId}`);
    }

    // Find all paths up to depth 3 with risk scoring using org-specific edges
    const cursor = await db.query(`
      FOR vertex, edge, path IN 1..3 INBOUND @startVertex @@edges
        OPTIONS {
          bfs: true
        }
        RETURN {
          path: path.vertices[*].fullName,
          depth: LENGTH(path.vertices) - 1,
          edgeTypes: path.edges[*].edgeType,
          endComponent: vertex
        }
    `, { startVertex: metadataObject._id, '@edges': edgesCollection });

    const paths = await cursor.all();

    // Score each path
    const scoredPaths = paths.map(p => ({
      ...p,
      riskScore: this.scorePathRisk(p)
    }));

    // Sort by risk score and return top N
    return scoredPaths
      .sort((a, b) => b.riskScore - a.riskScore)
      .slice(0, topN);
  }

  /**
   * Score a dependency path's risk
   *
   * @param {Object} path - Dependency path
   * @returns {number} Risk score (0-100)
   */
  scorePathRisk(path) {
    let score = 0;

    // Depth penalty (deeper = less risk)
    score += (4 - path.depth) * 20;

    // Edge type bonuses - handle both legacy and org-specific edge types
    const edgeTypes = path.edgeTypes || [];
    for (const edgeType of edgeTypes) {
      if (!edgeType) continue;
      const upperType = edgeType.toUpperCase();

      // High risk: writes, triggers, validates
      if (upperType.includes('TRIGGER') || upperType === 'WRITES_FIELD' || upperType === 'VALIDATES') {
        score += 30;
      }
      // Medium risk: reads, references, formula dependencies
      else if (upperType.includes('READ') || upperType === 'REFERENCES' || upperType === 'FORMULA_DEPENDS') {
        score += 20;
      }
      // Lower risk: displays, lookups
      else if (upperType === 'DISPLAYS' || upperType === 'LOOKUP' || upperType === 'BELONGS_TO') {
        score += 10;
      }
      // Default for other edge types
      else {
        score += 15;
      }
    }

    // Component type bonus (Apex and Flows are higher risk)
    const endType = path.endComponent?.type || path.endComponent?.metadataType || '';
    if (endType.includes('Apex') || endType.includes('Trigger')) {
      score += 20;
    } else if (endType.includes('Flow')) {
      score += 15;
    } else if (endType.includes('Validation')) {
      score += 15;
    }

    return Math.min(score, 100);
  }

  /**
   * Calculate blast radius for a specific field (for hypothetical analysis)
   *
   * @param {string} orgId - Organization ID
   * @param {string} fieldKey - Field key in format "Object.Field"
   * @param {Object} options - Analysis options
   * @returns {Object} Blast radius results
   */
  async calculateBlastRadius(orgId, fieldKey, options = {}) {
    const maxDepth = options.maxDepth || 3;
    const includeTransitive = options.includeTransitive !== false;

    this.logger.info(`Calculating blast radius for field: ${fieldKey} in org ${orgId}`);

    try {
      const db = this.orchestrator.db;
      const fieldsCollection = `org_${orgId}_fields`;
      const edgesCollection = `org_${orgId}_edges`;

      // Convert fieldKey (Object.Field) to collection key format (Object_Field)
      const fieldKeyForCollection = fieldKey.replace('.', '_');

      // Find the field vertex in org-specific fields collection
      const cursor = await db.query(`
        FOR field IN @@fields
          FILTER field.fullName == @fieldKey OR field._key == @fieldKeyForCollection
          LIMIT 1
          RETURN field
      `, { '@fields': fieldsCollection, fieldKey, fieldKeyForCollection });

      const field = await cursor.next();

      if (!field) {
        this.logger.warn(`Field not found in ${fieldsCollection}: ${fieldKey}`);
        return {
          direct: [],
          transitive: [],
          total: 0,
          riskLevel: 'Unknown'
        };
      }

      this.logger.info(`Found field vertex: ${field._id}`);

      // Traverse org-specific edges to find what depends on this field (INBOUND edges)
      const impactCursor = await db.query(`
        FOR vertex, edge, path IN 1..@maxDepth INBOUND @startVertex @@edges
          OPTIONS {
            uniqueVertices: 'global',
            bfs: true
          }
          RETURN {
            vertex: vertex,
            depth: LENGTH(path.vertices) - 1,
            type: vertex.type || vertex.metadataType || 'Unknown',
            name: vertex.fullName || vertex.name || vertex._key,
            edgeType: edge.edgeType
          }
      `, { startVertex: field._id, maxDepth, '@edges': edgesCollection });

      const allImpacts = await impactCursor.all();

      // Categorize by depth
      const directImpacts = allImpacts.filter(i => i.depth === 1);
      const transitiveImpacts = allImpacts.filter(i => i.depth > 1);

      // Calculate risk level based on impact count
      const totalCount = allImpacts.length;
      let riskLevel = 'Low';
      if (totalCount >= 20) {
        riskLevel = 'Critical';
      } else if (totalCount >= 10) {
        riskLevel = 'High';
      } else if (totalCount >= 5) {
        riskLevel = 'Medium';
      }

      this.logger.info(`Blast radius calculated: ${totalCount} total impacts (${directImpacts.length} direct, ${transitiveImpacts.length} transitive)`);

      return {
        direct: directImpacts.map(i => ({
          name: i.name,
          type: i.type
        })),
        transitive: transitiveImpacts.map(i => ({
          name: i.name,
          type: i.type,
          depth: i.depth
        })),
        total: totalCount,
        riskLevel
      };

    } catch (error) {
      this.logger.error(`Failed to calculate blast radius for ${fieldKey}:`, error);
      throw error;
    }
  }

  /**
   * Get service metrics
   */
  getMetrics() {
    return { ...this.metrics };
  }
}
