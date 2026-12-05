/**
 * Graph Query API - Direct graph traversal for impact analysis
 *
 * Uses ArangoDB edge collection for fast field impact queries:
 * - What uses this field?
 * - What does this flow depend on?
 * - What if I delete this field? (hypothetical)
 */
import express from 'express';
import { Logger } from '../../utils/logger.js';
import { asyncHandler } from '../middleware/error-handler.js';

const logger = new Logger('GraphQueryAPI');
const router = express.Router();

/**
 * GET /api/graph/field-impact/:field
 *
 * Find all metadata that references a field
 * Example: /api/graph/field-impact/Lead.Status?orgId=<your-org-id>
 */
router.get('/field-impact/:field', asyncHandler(async (req, res) => {
  const { field } = req.params;
  const orgId = req.query.orgId || req.headers['x-org-id'];

  if (!orgId || !field) {
    return res.status(400).json({ success: false, error: 'orgId and field required' });
  }

  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  // Convert Object.Field format - use case-insensitive lookup
  const [objName, fieldName] = field.includes('.') ? field.split('.') : [null, field];

  // Find actual field document with case-insensitive match
  const findFieldQuery = `
    FOR f IN org_${orgId}_fields
      FILTER LOWER(f.objectName) == LOWER(@objName) AND LOWER(f.name) == LOWER(@fieldName)
         OR LOWER(CONCAT(f.objectName, '.', f.name)) == LOWER(@fullField)
      LIMIT 1
      RETURN f._id
  `;
  const fieldCursor = await db.query(findFieldQuery, { objName: objName || '', fieldName, fullField: field });
  const fieldResults = await fieldCursor.all();
  // Field document IDs use Object.FieldName format (dot separator)
  const fieldId = fieldResults[0] || `org_${orgId}_fields/${field}`;

  const query = `
    FOR e IN org_${orgId}_edges
      FILTER e._to == @fieldId
      COLLECT edgeType = e.edgeType, sourceType = e.sourceType INTO items
      RETURN {
        edgeType,
        sourceType,
        count: LENGTH(items),
        items: items[*].e.sourceName
      }
  `;

  const cursor = await db.query(query, { fieldId });
  const results = await cursor.all();

  // Calculate totals
  const totalReferences = results.reduce((sum, r) => sum + r.count, 0);

  res.json({
    success: true,
    field,
    fieldId,
    totalReferences,
    byType: results,
    query: `What uses ${field}?`
  });
}));

/**
 * GET /api/graph/object-triggers/:object
 *
 * Find all Flows and Triggers that fire on an object
 * Example: /api/graph/object-triggers/Lead?orgId=<your-org-id>
 */
router.get('/object-triggers/:object', asyncHandler(async (req, res) => {
  const { object } = req.params;
  const orgId = req.query.orgId || req.headers['x-org-id'];

  if (!orgId || !object) {
    return res.status(400).json({ success: false, error: 'orgId and object required' });
  }

  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  // Find actual object document with case-insensitive match
  const findObjectQuery = `
    FOR o IN org_${orgId}_objects
      FILTER LOWER(o.name) == LOWER(@objName)
      LIMIT 1
      RETURN o._id
  `;
  const objCursor = await db.query(findObjectQuery, { objName: object });
  const objResults = await objCursor.all();
  const objectId = objResults[0] || `org_${orgId}_objects/${object}`;

  const query = `
    FOR e IN org_${orgId}_edges
      FILTER e._to == @objectId AND e.edgeType == 'TRIGGERS_ON'
      RETURN {
        type: e.sourceType,
        name: e.sourceName,
        from: e._from
      }
  `;

  const cursor = await db.query(query, { objectId });
  const results = await cursor.all();

  // Group by type
  const flows = results.filter(r => r.type === 'Flow');
  const triggers = results.filter(r => r.type === 'ApexTrigger');

  res.json({
    success: true,
    object,
    totalTriggers: results.length,
    flows: { count: flows.length, items: flows.map(f => f.name) },
    apexTriggers: { count: triggers.length, items: triggers.map(t => t.name) },
    query: `What triggers on ${object}?`
  });
}));

/**
 * POST /api/graph/hypothetical
 *
 * Hypothetical analysis: "What if I delete/modify this field?"
 * Body: { orgId, field, action: "delete"|"modify" }
 */
router.post('/hypothetical', asyncHandler(async (req, res) => {
  const { orgId, field, action = 'delete' } = req.body;

  if (!orgId || !field) {
    return res.status(400).json({ success: false, error: 'orgId and field required' });
  }

  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  // Convert Object.Field format - use case-insensitive lookup
  const [objName, fieldName] = field.includes('.') ? field.split('.') : [null, field];

  // Find actual field document with case-insensitive match
  const findFieldQuery = `
    FOR f IN org_${orgId}_fields
      FILTER LOWER(f.objectName) == LOWER(@objName) AND LOWER(f.name) == LOWER(@fieldName)
         OR LOWER(CONCAT(f.objectName, '.', f.name)) == LOWER(@fullField)
      LIMIT 1
      RETURN f._id
  `;
  const fieldCursor = await db.query(findFieldQuery, { objName: objName || '', fieldName: fieldName || field, fullField: field });
  const fieldResults = await fieldCursor.all();
  // Field document IDs use Object.FieldName format (dot separator)
  const fieldId = fieldResults[0] || `org_${orgId}_fields/${field}`;

  // Get all impacted items grouped by type and edge type
  const query = `
    FOR e IN org_${orgId}_edges
      FILTER e._to == @fieldId
      RETURN {
        edgeType: e.edgeType,
        sourceType: e.sourceType,
        sourceName: e.sourceName,
        sourceId: e._from
      }
  `;

  const cursor = await db.query(query, { fieldId });
  const results = await cursor.all();

  // Group and categorize impact
  const impact = {
    willBreak: [],      // READS_FIELD, WRITES_FIELD, VALIDATES, FORMULA_DEPENDS
    willLoseData: [],   // DISPLAYS (UI won't show field but won't break)
    triggerChanges: []  // TRIGGERS_ON (object-level, not field-specific)
  };

  const breakingTypes = ['READS_FIELD', 'WRITES_FIELD', 'VALIDATES', 'FORMULA_DEPENDS', 'REFERENCES'];
  const displayTypes = ['DISPLAYS', 'DISPLAYS_INDIRECT', 'INCLUDES']; // DISPLAYS_INDIRECT = related lists, INCLUDES = field sets

  for (const item of results) {
    const entry = {
      type: item.sourceType,
      name: item.sourceName,
      relationship: item.edgeType
    };

    if (breakingTypes.includes(item.edgeType)) {
      impact.willBreak.push(entry);
    } else if (displayTypes.includes(item.edgeType)) {
      impact.willLoseData.push(entry);
    }
  }

  // Risk assessment
  const riskLevel = impact.willBreak.length > 10 ? 'HIGH' :
                    impact.willBreak.length > 3 ? 'MEDIUM' :
                    impact.willBreak.length > 0 ? 'LOW' : 'SAFE';

  res.json({
    success: true,
    hypothetical: {
      action,
      field,
      question: `What if I ${action} ${field}?`
    },
    riskLevel,
    summary: {
      totalImpacted: results.length,
      willBreak: impact.willBreak.length,
      willLoseDisplay: impact.willLoseData.length
    },
    impact,
    recommendation: riskLevel === 'HIGH'
      ? `High risk: ${impact.willBreak.length} items will break. Review each before proceeding.`
      : riskLevel === 'MEDIUM'
      ? `Medium risk: Review the ${impact.willBreak.length} breaking changes.`
      : riskLevel === 'LOW'
      ? `Low risk: Only ${impact.willBreak.length} item(s) affected.`
      : `Safe to proceed: No breaking changes detected.`
  });
}));

/**
 * GET /api/graph/stats
 *
 * Get graph statistics for an org
 */
router.get('/stats', asyncHandler(async (req, res) => {
  const orgId = req.query.orgId || req.headers['x-org-id'];

  if (!orgId) {
    return res.status(400).json({ success: false, error: 'orgId required' });
  }

  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  // Edge stats
  const edgeQuery = `
    FOR e IN org_${orgId}_edges
      COLLECT edgeType = e.edgeType, sourceType = e.sourceType WITH COUNT INTO cnt
      SORT cnt DESC
      RETURN { edgeType, sourceType, count: cnt }
  `;

  // Field vertex count
  const fieldQuery = `
    RETURN LENGTH(org_${orgId}_fields)
  `;

  const [edgeCursor, fieldCursor] = await Promise.all([
    db.query(edgeQuery),
    db.query(fieldQuery).catch(() => ({ all: () => [0] }))
  ]);

  const edgeStats = await edgeCursor.all();
  const fieldCount = (await fieldCursor.all())[0] || 0;
  const totalEdges = edgeStats.reduce((sum, e) => sum + e.count, 0);

  res.json({
    success: true,
    orgId,
    graph: {
      totalEdges,
      totalFields: fieldCount,
      edgeTypes: [...new Set(edgeStats.map(e => e.edgeType))],
      sourceTypes: [...new Set(edgeStats.map(e => e.sourceType))]
    },
    breakdown: edgeStats
  });
}));

/**
 * GET /api/graph/dependencies/:type/:name
 *
 * Get dependencies OF a specific metadata item (outbound edges)
 * Example: /api/graph/dependencies/Flow/Lead_Status_Update?orgId=<your-org-id>
 */
router.get('/dependencies/:type/:name', asyncHandler(async (req, res) => {
  const { type, name } = req.params;
  const orgId = req.query.orgId || req.headers['x-org-id'];

  if (!orgId || !type || !name) {
    return res.status(400).json({ success: false, error: 'orgId, type, and name required' });
  }

  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  // Build source pattern to match - use case-insensitive lookup
  const collectionMap = {
    Flow: 'flows', ApexClass: 'apex_classes', ApexTrigger: 'apex_triggers',
    ValidationRule: 'validation_rules', Layout: 'layouts', Report: 'reports',
    FlexiPage: 'flexipages', Dashboard: 'dashboards', Object: 'objects'
  };
  const collection = collectionMap[type] || `${type.toLowerCase()}s`;

  // Case-insensitive lookup for the actual document ID
  const findDocQuery = `
    FOR doc IN org_${orgId}_${collection}
      FILTER LOWER(doc.name) == LOWER(@name) OR LOWER(doc.fullName) == LOWER(@name)
      LIMIT 1
      RETURN doc._id
  `;
  let sourcePattern;
  try {
    const docCursor = await db.query(findDocQuery, { name });
    const docResults = await docCursor.all();
    sourcePattern = docResults[0] || `org_${orgId}_${collection}/${name}`;
  } catch (e) {
    sourcePattern = `org_${orgId}_${collection}/${name}`;
  }

  const query = `
    FOR e IN org_${orgId}_edges
      FILTER e._from == @sourcePattern
      RETURN {
        edgeType: e.edgeType,
        target: e._to,
        targetField: e.targetField
      }
  `;

  const cursor = await db.query(query, { sourcePattern });
  const results = await cursor.all();

  // Group by edge type
  const grouped = {};
  for (const r of results) {
    if (!grouped[r.edgeType]) grouped[r.edgeType] = [];
    grouped[r.edgeType].push(r.targetField || r.target);
  }

  res.json({
    success: true,
    source: { type, name },
    totalDependencies: results.length,
    dependencies: grouped,
    query: `What does ${type}:${name} depend on?`
  });
}));

/**
 * POST /api/graph/cascade
 *
 * Multi-hop cascade analysis: "Show me the full blast radius"
 * Traverses N hops to find all transitive dependencies
 *
 * Body: { orgId, field, depth: 2 }
 */
router.post('/cascade', asyncHandler(async (req, res) => {
  const { orgId, field, depth = 2 } = req.body;
  const maxDepth = Math.min(depth, 5); // Cap at 5 hops for safety

  if (!orgId || !field) {
    return res.status(400).json({ success: false, error: 'orgId and field required' });
  }

  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  // Convert Object.Field format - use case-insensitive lookup
  const [objName, fieldNamePart] = field.includes('.') ? field.split('.') : [null, field];

  // Find actual field document with case-insensitive match
  const findFieldQuery = `
    FOR f IN org_${orgId}_fields
      FILTER LOWER(f.objectName) == LOWER(@objName) AND LOWER(f.name) == LOWER(@fieldName)
         OR LOWER(CONCAT(f.objectName, '.', f.name)) == LOWER(@fullField)
      LIMIT 1
      RETURN f._id
  `;
  const fieldCursor = await db.query(findFieldQuery, { objName: objName || '', fieldName: fieldNamePart || field, fullField: field });
  const fieldResults = await fieldCursor.all();
  // Field document IDs use Object.FieldName format (dot separator)
  const startVertex = fieldResults[0] || `org_${orgId}_fields/${field}`;

  // Use ArangoDB graph traversal for multi-hop analysis
  // This finds: Field -> FormulaField -> Report (2 hops)
  const query = `
    LET directImpact = (
      FOR e IN org_${orgId}_edges
        FILTER e._to == @startVertex
        RETURN DISTINCT {
          hop: 1,
          sourceId: e._from,
          sourceType: e.sourceType,
          sourceName: e.sourceName,
          edgeType: e.edgeType,
          via: @field
        }
    )

    LET hop2Impact = (
      FOR item IN directImpact
        FILTER item.sourceType == 'FormulaField'
        FOR e IN org_${orgId}_edges
          FILTER e._to == item.sourceId
          RETURN DISTINCT {
            hop: 2,
            sourceId: e._from,
            sourceType: e.sourceType,
            sourceName: e.sourceName,
            edgeType: e.edgeType,
            via: item.sourceName
          }
    )

    LET hop3Impact = @maxDepth >= 3 ? (
      FOR item IN hop2Impact
        FILTER item.sourceType == 'FormulaField'
        FOR e IN org_${orgId}_edges
          FILTER e._to == item.sourceId
          RETURN DISTINCT {
            hop: 3,
            sourceId: e._from,
            sourceType: e.sourceType,
            sourceName: e.sourceName,
            edgeType: e.edgeType,
            via: item.sourceName
          }
    ) : []

    RETURN {
      hop1: directImpact,
      hop2: hop2Impact,
      hop3: hop3Impact
    }
  `;

  const cursor = await db.query(query, { startVertex, field, maxDepth });
  const [results] = await cursor.all();

  // Flatten and dedupe
  const allItems = [
    ...(results.hop1 || []),
    ...(results.hop2 || []),
    ...(results.hop3 || [])
  ];

  // Group by hop level
  const byHop = { 1: [], 2: [], 3: [] };
  const seen = new Set();

  for (const item of allItems) {
    const key = `${item.sourceType}:${item.sourceName}`;
    if (!seen.has(key)) {
      seen.add(key);
      byHop[item.hop].push({
        type: item.sourceType,
        name: item.sourceName,
        relationship: item.edgeType,
        via: item.via
      });
    }
  }

  // Calculate risk
  const totalImpacted = seen.size;
  const cascadeDepth = byHop[3].length > 0 ? 3 : byHop[2].length > 0 ? 2 : 1;

  const riskLevel = totalImpacted > 50 ? 'CRITICAL' :
                    totalImpacted > 20 ? 'HIGH' :
                    totalImpacted > 5 ? 'MEDIUM' :
                    totalImpacted > 0 ? 'LOW' : 'SAFE';

  res.json({
    success: true,
    field,
    analysis: {
      depth: maxDepth,
      cascadeDepth,
      totalImpacted
    },
    riskLevel,
    cascade: {
      hop1_direct: {
        count: byHop[1].length,
        items: byHop[1]
      },
      hop2_transitive: {
        count: byHop[2].length,
        items: byHop[2]
      },
      hop3_deep: {
        count: byHop[3].length,
        items: byHop[3]
      }
    },
    query: `Full blast radius for ${field} (${maxDepth} hops)`,
    explanation: cascadeDepth > 1
      ? `Deleting ${field} will directly break ${byHop[1].length} items. These feed into ${byHop[2].length} more items${byHop[3].length > 0 ? `, which affect ${byHop[3].length} additional items` : ''}.`
      : `${field} has ${byHop[1].length} direct dependencies with no cascade effect.`
  });
}));

/**
 * GET /api/graph/formula-chain/:field
 *
 * Trace formula dependency chain: Field -> Formula1 -> Formula2 -> Report
 */
router.get('/formula-chain/:field', asyncHandler(async (req, res) => {
  const { field } = req.params;
  const orgId = req.query.orgId || req.headers['x-org-id'];

  if (!orgId || !field) {
    return res.status(400).json({ success: false, error: 'orgId and field required' });
  }

  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  // Convert Object.Field format - use case-insensitive lookup
  const [objName, fieldNamePart] = field.includes('.') ? field.split('.') : [null, field];

  // Find actual field document with case-insensitive match
  const findFieldQuery = `
    FOR f IN org_${orgId}_fields
      FILTER LOWER(f.objectName) == LOWER(@objName) AND LOWER(f.name) == LOWER(@fieldName)
         OR LOWER(CONCAT(f.objectName, '.', f.name)) == LOWER(@fullField)
      LIMIT 1
      RETURN f._id
  `;
  const fieldCursor = await db.query(findFieldQuery, { objName: objName || '', fieldName: fieldNamePart || field, fullField: field });
  const fieldResults = await fieldCursor.all();
  // Field document IDs use Object.FieldName format (dot separator)
  const startVertex = fieldResults[0] || `org_${orgId}_fields/${field}`;

  // Find all formula fields that depend on this field, and what depends on them
  const query = `
    LET level1Formulas = (
      FOR e IN org_${orgId}_edges
        FILTER e._to == @startVertex AND e.edgeType == 'FORMULA_DEPENDS'
        RETURN { id: e._from, name: e.sourceName, type: e.sourceType }
    )

    LET level2Consumers = (
      FOR formula IN level1Formulas
        FOR e IN org_${orgId}_edges
          FILTER e._to == formula.id
          RETURN {
            formulaName: formula.name,
            consumer: e.sourceName,
            consumerType: e.sourceType,
            relationship: e.edgeType
          }
    )

    RETURN {
      sourceField: @field,
      formulas: level1Formulas,
      consumers: level2Consumers
    }
  `;

  const cursor = await db.query(query, { startVertex, field });
  const [results] = await cursor.all();

  // Build the chain visualization
  const chain = [];
  const formulaNames = new Set((results.formulas || []).map(f => f.name));

  // Level 1: Field -> Formulas
  for (const formula of (results.formulas || [])) {
    chain.push({
      from: field,
      to: formula.name,
      relationship: 'FORMULA_DEPENDS'
    });
  }

  // Level 2: Formulas -> Consumers
  for (const consumer of (results.consumers || [])) {
    chain.push({
      from: consumer.formulaName,
      to: consumer.consumer,
      relationship: consumer.relationship
    });
  }

  res.json({
    success: true,
    field,
    formulaCount: formulaNames.size,
    consumerCount: (results.consumers || []).length,
    chain,
    query: `Formula dependency chain for ${field}`
  });
}));

/**
 * POST /api/graph/slice
 *
 * Generic graph slice API for visualization
 * Returns nodes and edges suitable for Cytoscape.js/Vis.js rendering
 *
 * Modes:
 * - NODE_NEIGHBORHOOD: Ego graph around a node (1-2 hops)
 * - MOTIF_INSTANCE: Graph for a specific pattern instance
 * - HOTSPOT_CLUSTER: Top N hotspot nodes and their connections
 * - DIFF: Before/after comparison (future)
 *
 * Body: {
 *   orgId: string,
 *   mode: "NODE_NEIGHBORHOOD" | "MOTIF_INSTANCE" | "HOTSPOT_CLUSTER" | "DIFF",
 *   nodeId?: string,           // For NODE_NEIGHBORHOOD - e.g., "Lead.Status" or "Flow:My_Flow"
 *   patternInstanceId?: string, // For MOTIF_INSTANCE
 *   maxDepth?: number,         // Default 2, max 3
 *   maxNodes?: number          // Default 50, max 100
 * }
 */
router.post('/slice', asyncHandler(async (req, res) => {
  const {
    orgId,
    mode = 'NODE_NEIGHBORHOOD',
    nodeId,
    nodeType,
    patternInstanceId,
    maxDepth = 2,
    maxNodes = 50
  } = req.body;

  if (!orgId) {
    return res.status(400).json({ success: false, error: 'orgId required' });
  }

  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  const safeMaxDepth = Math.min(maxDepth, 3);
  const safeMaxNodes = Math.min(maxNodes, 100);

  let nodes = [];
  let edges = [];

  try {
    switch (mode) {
      case 'NODE_NEIGHBORHOOD':
        ({ nodes, edges } = await getNodeNeighborhood(db, orgId, nodeId, nodeType, safeMaxDepth, safeMaxNodes));
        break;

      case 'HOTSPOT_CLUSTER':
        ({ nodes, edges } = await getHotspotCluster(db, orgId, safeMaxNodes));
        break;

      case 'MOTIF_INSTANCE':
        ({ nodes, edges } = await getMotifInstance(db, orgId, patternInstanceId, safeMaxDepth));
        break;

      case 'DIFF':
        // Future: Before/after snapshot comparison
        return res.status(501).json({ success: false, error: 'DIFF mode not yet implemented' });

      default:
        return res.status(400).json({ success: false, error: `Unknown mode: ${mode}` });
    }

    res.json({
      success: true,
      orgId,
      mode,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      nodes,
      edges
    });

  } catch (error) {
    logger.error('Graph slice error:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
}));

/**
 * Get node neighborhood (ego graph)
 * Start from a field/flow/etc and get N hops of connections
 */
async function getNodeNeighborhood(db, orgId, nodeId, nodeType, maxDepth, maxNodes) {
  // nodeId can be "Lead.Status" (field) or "Flow:My_Flow" or just a name
  // Determine the collection and vertex ID using case-insensitive lookups

  let startVertex;
  let centerLabel;
  let centerType;

  if (nodeId.includes('.') && !nodeId.includes(':')) {
    // Field format: Object.Field - use case-insensitive lookup
    const [objName, fieldNamePart] = nodeId.split('.');
    const findFieldQuery = `
      FOR f IN org_${orgId}_fields
        FILTER LOWER(f.objectName) == LOWER(@objName) AND LOWER(f.name) == LOWER(@fieldName)
           OR LOWER(CONCAT(f.objectName, '.', f.name)) == LOWER(@fullField)
        LIMIT 1
        RETURN f._id
    `;
    const fieldCursor = await db.query(findFieldQuery, { objName, fieldName: fieldNamePart, fullField: nodeId });
    const fieldResults = await fieldCursor.all();
    // Field document IDs use Object.FieldName format (dot separator)
    startVertex = fieldResults[0] || `org_${orgId}_fields/${nodeId}`;
    centerLabel = nodeId;
    centerType = 'Field';
  } else if (nodeId.includes(':')) {
    // Type:Name format - use case-insensitive lookup
    const [type, name] = nodeId.split(':');
    const collectionMap = {
      Flow: 'flows', ApexClass: 'apex_classes', ApexTrigger: 'apex_triggers',
      ValidationRule: 'validation_rules', FormulaField: 'formula_fields',
      Layout: 'layouts', Object: 'objects'
    };
    const collection = collectionMap[type] || `${type.toLowerCase()}s`;
    const findQuery = `
      FOR doc IN org_${orgId}_${collection}
        FILTER LOWER(doc.name) == LOWER(@name) OR LOWER(doc.fullName) == LOWER(@name)
        LIMIT 1
        RETURN doc._id
    `;
    const cursor = await db.query(findQuery, { name });
    const results = await cursor.all();
    startVertex = results[0] || `org_${orgId}_${collection}/${name}`;
    centerLabel = name;
    centerType = type;
  } else if (nodeType) {
    // Use provided nodeType - use case-insensitive lookup
    const collectionMap = {
      Field: 'fields', Flow: 'flows', ApexClass: 'apex_classes',
      ApexTrigger: 'apex_triggers', ValidationRule: 'validation_rules',
      FormulaField: 'formula_fields', Layout: 'layouts', Object: 'objects'
    };
    const collection = collectionMap[nodeType] || 'fields';
    if (nodeType === 'Field' && nodeId.includes('.')) {
      const [objName, fieldNamePart] = nodeId.split('.');
      const findFieldQuery = `
        FOR f IN org_${orgId}_fields
          FILTER LOWER(f.objectName) == LOWER(@objName) AND LOWER(f.name) == LOWER(@fieldName)
             OR LOWER(CONCAT(f.objectName, '.', f.name)) == LOWER(@fullField)
          LIMIT 1
          RETURN f._id
      `;
      const fieldCursor = await db.query(findFieldQuery, { objName, fieldName: fieldNamePart, fullField: nodeId });
      const fieldResults = await fieldCursor.all();
      // Field document IDs use Object.FieldName format (dot separator)
      startVertex = fieldResults[0] || `org_${orgId}_fields/${nodeId}`;
    } else {
      const findQuery = `
        FOR doc IN org_${orgId}_${collection}
          FILTER LOWER(doc.name) == LOWER(@name) OR LOWER(doc.fullName) == LOWER(@name)
          LIMIT 1
          RETURN doc._id
      `;
      const cursor = await db.query(findQuery, { name: nodeId });
      const results = await cursor.all();
      startVertex = results[0] || `org_${orgId}_${collection}/${nodeId.replace(/\./g, '_')}`;
    }
    centerLabel = nodeId;
    centerType = nodeType;
  } else {
    // Default to field - use case-insensitive lookup
    if (nodeId.includes('.')) {
      const [objName, fieldNamePart] = nodeId.split('.');
      const findFieldQuery = `
        FOR f IN org_${orgId}_fields
          FILTER LOWER(f.objectName) == LOWER(@objName) AND LOWER(f.name) == LOWER(@fieldName)
             OR LOWER(CONCAT(f.objectName, '.', f.name)) == LOWER(@fullField)
          LIMIT 1
          RETURN f._id
      `;
      const fieldCursor = await db.query(findFieldQuery, { objName, fieldName: fieldNamePart, fullField: nodeId });
      const fieldResults = await fieldCursor.all();
      // Field document IDs use Object.FieldName format (dot separator)
      startVertex = fieldResults[0] || `org_${orgId}_fields/${nodeId}`;
    } else {
      startVertex = `org_${orgId}_fields/${nodeId}`;
    }
    centerLabel = nodeId;
    centerType = 'Field';
  }

  // Query for 1-hop and 2-hop neighbors
  const query = `
    // Get edges where our node is the TARGET (incoming - things that depend on us)
    LET incoming1 = (
      FOR e IN org_${orgId}_edges
        FILTER e._to == @startVertex
        LIMIT @maxNodes
        RETURN {
          fromNode: e._from,
          toNode: e._to,
          edgeType: e.edgeType,
          sourceType: e.sourceType,
          sourceName: e.sourceName,
          targetField: e.targetField
        }
    )

    // Get edges where our node is the SOURCE (outgoing - things we depend on)
    LET outgoing1 = (
      FOR e IN org_${orgId}_edges
        FILTER e._from == @startVertex
        LIMIT @maxNodes
        RETURN {
          fromNode: e._from,
          toNode: e._to,
          edgeType: e.edgeType,
          sourceType: e.sourceType,
          sourceName: e.sourceName,
          targetField: e.targetField
        }
    )

    // 2-hop: Get edges from our 1-hop neighbors (if depth >= 2)
    LET hop2Edges = @maxDepth >= 2 ? (
      FOR e1 IN incoming1
        FOR e2 IN org_${orgId}_edges
          FILTER e2._to == e1.fromNode
          LIMIT @maxNodes / 2
          RETURN {
            fromNode: e2._from,
            toNode: e2._to,
            edgeType: e2.edgeType,
            sourceType: e2.sourceType,
            sourceName: e2.sourceName,
            targetField: e2.targetField,
            hop: 2
          }
    ) : []

    RETURN {
      incoming: incoming1,
      outgoing: outgoing1,
      hop2: hop2Edges
    }
  `;

  const cursor = await db.query(query, { startVertex, maxNodes, maxDepth });
  const [results] = await cursor.all();

  // Build nodes and edges
  const nodeMap = new Map();
  const edgeList = [];

  // Add center node
  nodeMap.set(startVertex, {
    id: startVertex,
    type: centerType,
    label: centerLabel,
    flags: ['center']
  });

  // Process incoming edges (things that depend on this node)
  for (const e of (results.incoming || [])) {
    // Add source node
    if (!nodeMap.has(e.fromNode)) {
      nodeMap.set(e.fromNode, {
        id: e.fromNode,
        type: e.sourceType || 'Unknown',
        label: e.sourceName || e.fromNode.split('/').pop(),
        flags: []
      });
    }

    edgeList.push({
      id: `${e.fromNode}->${e.toNode}`,
      from: e.fromNode,
      to: e.toNode,
      type: e.edgeType,
      label: e.edgeType
    });
  }

  // Process outgoing edges (things this node depends on)
  for (const e of (results.outgoing || [])) {
    // Add target node
    if (!nodeMap.has(e.toNode)) {
      const targetLabel = e.targetField || e.toNode.split('/').pop();
      nodeMap.set(e.toNode, {
        id: e.toNode,
        type: inferTypeFromId(e.toNode),
        label: targetLabel,
        flags: []
      });
    }

    edgeList.push({
      id: `${e.fromNode}->${e.toNode}`,
      from: e.fromNode,
      to: e.toNode,
      type: e.edgeType,
      label: e.edgeType
    });
  }

  // Process 2-hop edges
  for (const e of (results.hop2 || [])) {
    if (!nodeMap.has(e.fromNode)) {
      nodeMap.set(e.fromNode, {
        id: e.fromNode,
        type: e.sourceType || 'Unknown',
        label: e.sourceName || e.fromNode.split('/').pop(),
        flags: ['hop2']
      });
    }
    if (!nodeMap.has(e.toNode)) {
      nodeMap.set(e.toNode, {
        id: e.toNode,
        type: inferTypeFromId(e.toNode),
        label: e.toNode.split('/').pop(),
        flags: ['hop2']
      });
    }

    edgeList.push({
      id: `${e.fromNode}->${e.toNode}`,
      from: e.fromNode,
      to: e.toNode,
      type: e.edgeType,
      label: e.edgeType
    });
  }

  // Filter edges to only include those where both nodes exist
  const nodeIds = new Set(nodeMap.keys());
  const validEdges = dedupeEdges(edgeList).filter(e =>
    nodeIds.has(e.from) && nodeIds.has(e.to)
  );

  return {
    nodes: Array.from(nodeMap.values()),
    edges: validEdges
  };
}

/**
 * Get hotspot cluster - top N most connected/risky nodes
 *
 * Design (from NEW GRAPH UI.md):
 * - Pull top N hotspots from node_stats (importance × volatility × incidentCount)
 * - Connect them via edges that represent significant relationships:
 *   - shared flows (Flow references both Field A and Field B)
 *   - shared Apex classes
 *   - shared triggers
 *   - formula dependencies between fields
 *
 * Primary use: "Where are my problem clusters in this org?"
 * Shows HOW hotspots RELATE TO EACH OTHER, not just what references them.
 */
async function getHotspotCluster(db, orgId, maxNodes) {
  // Step 1: Get top hotspot fields by reference count
  const hotspotsQuery = `
    FOR e IN org_${orgId}_edges
      FILTER CONTAINS(e._to, '_fields/')
      COLLECT target = e._to WITH COUNT INTO cnt
      SORT cnt DESC
      LIMIT @limit
      RETURN { node: target, refCount: cnt }
  `;

  const hotspotsCursor = await db.query(hotspotsQuery, { limit: Math.min(maxNodes, 25) });
  const hotspots = await hotspotsCursor.all();

  if (hotspots.length === 0) {
    return { nodes: [], edges: [] };
  }

  const hotspotIds = hotspots.map(h => h.node);

  // Step 2: Find shared sources - automations/flows/apex that reference MULTIPLE hotspots
  // This creates the "cluster" connections between hotspot fields
  const connectionsQuery = `
    // Find sources that reference multiple hotspots
    LET sharedSources = (
      FOR e IN org_${orgId}_edges
        FILTER e._to IN @hotspotIds
        COLLECT source = e._from INTO targets
        LET targetList = targets[*].e._to
        FILTER LENGTH(targetList) >= 2  // Must reference at least 2 hotspots
        RETURN {
          source: source,
          targets: UNIQUE(targetList),
          edgeType: FIRST(targets).e.edgeType,
          sourceType: FIRST(targets).e.sourceType,
          sourceName: FIRST(targets).e.sourceName
        }
    )

    RETURN sharedSources
  `;

  const connectionsCursor = await db.query(connectionsQuery, { hotspotIds });
  const [sharedSources] = await connectionsCursor.all();

  const nodeMap = new Map();
  const edgeList = [];

  // Add hotspot nodes with metrics
  for (const h of hotspots) {
    const label = h.node.split('/').pop().replace(/_/g, '.');
    nodeMap.set(h.node, {
      id: h.node,
      type: 'Field',
      label: label,
      flags: ['hotspot'],
      metrics: {
        inboundCount: h.refCount,
        importanceScore: Math.min(h.refCount / 100, 10)
      }
    });
  }

  // Add shared sources (connectors) and their edges
  for (const source of (sharedSources || [])) {
    // Add the connector node (flow/apex/trigger that connects hotspots)
    if (!nodeMap.has(source.source)) {
      nodeMap.set(source.source, {
        id: source.source,
        type: source.sourceType || inferTypeFromId(source.source),
        label: source.sourceName || source.source.split('/').pop(),
        flags: ['connector'],
        metrics: {
          hotspotConnections: source.targets.length
        }
      });
    }

    // Add edges from connector to each hotspot it references
    for (const target of source.targets) {
      if (hotspotIds.includes(target)) {
        edgeList.push({
          id: `${source.source}->${target}`,
          from: source.source,
          to: target,
          type: source.edgeType || 'REFERENCES',
          label: source.edgeType || 'REFERENCES'
        });
      }
    }
  }

  // Limit nodes: prioritize hotspots, then connectors
  const hotspotNodes = Array.from(nodeMap.values()).filter(n => n.flags.includes('hotspot'));
  const connectorNodes = Array.from(nodeMap.values())
    .filter(n => n.flags.includes('connector'))
    .sort((a, b) => (b.metrics?.hotspotConnections || 0) - (a.metrics?.hotspotConnections || 0));

  // Take all hotspots, fill remaining with best connectors
  const finalNodes = [
    ...hotspotNodes.slice(0, Math.floor(maxNodes * 0.6)),
    ...connectorNodes.slice(0, Math.floor(maxNodes * 0.4))
  ].slice(0, maxNodes);

  const finalNodeIds = new Set(finalNodes.map(n => n.id));

  // Filter edges to only include those where BOTH source and target exist in nodes
  const validEdges = dedupeEdges(edgeList).filter(e =>
    finalNodeIds.has(e.from) && finalNodeIds.has(e.to)
  );

  return {
    nodes: finalNodes,
    edges: validEdges.slice(0, maxNodes * 3)
  };
}

/**
 * Get motif instance graph (pattern-based)
 * Placeholder for when pattern_instances collection is populated
 */
async function getMotifInstance(db, orgId, patternInstanceId, maxDepth) {
  // TODO: Implement when pattern_instances collection exists
  // For now, return empty
  return { nodes: [], edges: [] };
}

/**
 * Infer type from vertex ID
 */
function inferTypeFromId(id) {
  if (id.includes('_fields/')) return 'Field';
  if (id.includes('_flows/')) return 'Flow';
  if (id.includes('_apex_classes/')) return 'ApexClass';
  if (id.includes('_apex_triggers/')) return 'ApexTrigger';
  if (id.includes('_validation_rules/')) return 'ValidationRule';
  if (id.includes('_formula_fields/')) return 'FormulaField';
  if (id.includes('_layouts/')) return 'Layout';
  if (id.includes('_objects/')) return 'Object';
  return 'Unknown';
}

/**
 * Dedupe edges by ID
 */
function dedupeEdges(edges) {
  const seen = new Set();
  return edges.filter(e => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });
}

/**
 * GET /api/graph/hotspots
 *
 * Get top N hotspot fields (most referenced)
 */
router.get('/hotspots', asyncHandler(async (req, res) => {
  const orgId = req.query.orgId || req.headers['x-org-id'];
  const limit = Math.min(parseInt(req.query.limit) || 20, 50);

  if (!orgId) {
    return res.status(400).json({ success: false, error: 'orgId required' });
  }

  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  const query = `
    FOR e IN org_${orgId}_edges
      FILTER CONTAINS(e._to, '_fields/')
      COLLECT field = e._to, fieldName = e.targetField WITH COUNT INTO refCount
      SORT refCount DESC
      LIMIT @limit
      LET displayName = fieldName != null ? fieldName : SUBSTITUTE(LAST(SPLIT(field, '/')), '_', '.')
      RETURN {
        field: displayName,
        fieldId: field,
        referenceCount: refCount,
        riskScore: refCount > 20 ? 'HIGH' : refCount > 10 ? 'MEDIUM' : 'LOW'
      }
  `;

  const cursor = await db.query(query, { limit });
  const hotspots = await cursor.all();

  res.json({
    success: true,
    orgId,
    count: hotspots.length,
    hotspots
  });
}));

/**
 * POST /api/graph/ingest-objects
 *
 * Trigger object graph ingestion (creates object/field vertices + relationship edges)
 */
router.post('/ingest-objects', asyncHandler(async (req, res) => {
  const orgId = req.body.orgId || req.query.orgId || req.headers['x-org-id'];

  if (!orgId) {
    return res.status(400).json({ success: false, error: 'orgId required' });
  }

  const orchestrator = req.app.locals.orchestrator;
  if (!orchestrator?.objectGraphIngestionService) {
    return res.status(503).json({ success: false, error: 'ObjectGraphIngestionService not available' });
  }

  logger.info(`[GraphQuery] Starting object graph ingestion for org ${orgId}`);

  const result = await orchestrator.objectGraphIngestionService.ingestObjectGraph(orgId);

  res.json({
    success: result.success,
    orgId,
    stats: result.stats,
    error: result.error,
    message: result.success
      ? `Ingested ${result.stats?.objects?.created || 0} objects, ${result.stats?.fields?.created || 0} fields, ${result.stats?.relationshipEdges?.created || 0} relationships`
      : result.error
  });
}));

/**
 * POST /api/graph/ingest-full
 *
 * Run full metadata ingestion (all collectors: Reports, Layouts, Flows, Apex, etc.)
 * Creates edges with correct edge types matching app recipes
 */
router.post('/ingest-full', asyncHandler(async (req, res) => {
  const orgId = req.body.orgId || req.query.orgId || req.headers['x-org-id'];

  if (!orgId) {
    return res.status(400).json({ success: false, error: 'orgId required' });
  }

  const orchestrator = req.app.locals.orchestrator;

  // Initialize the MetadataIngestionOrchestrator if needed
  const { MetadataIngestionOrchestrator } = await import('../../services/metadata-ingestion/MetadataIngestionOrchestrator.js');
  const ingestionOrchestrator = new MetadataIngestionOrchestrator(orchestrator, logger);
  await ingestionOrchestrator.initialize();

  logger.info(`[GraphQuery] Starting full metadata ingestion for org ${orgId}`);

  // NOTE: Do NOT call migrateFieldKeysToDoFormat here - it deletes fields!
  // Field migration only runs during object ingestion (ingest-objects endpoint)
  // which recreates the fields after deleting them.

  const result = await ingestionOrchestrator.runFullIngestion(orgId, {
    fresh: true,  // Force fresh start, don't resume
    snapshotId: `manual_${Date.now()}`
  });

  res.json({
    success: result.success,
    orgId,
    snapshotId: result.snapshotId,
    stats: result.stats,
    error: result.error,
    message: result.success
      ? `Full ingestion complete: ${JSON.stringify(result.stats)}`
      : result.error
  });
}));

/**
 * POST /api/graph/ingest-collector
 *
 * Run a specific collector by name (componentized ingestion)
 * Query params: orgId, collector (e.g., FlowCollector, ReportCollector)
 */
router.post('/ingest-collector', asyncHandler(async (req, res) => {
  const orgId = req.body.orgId || req.query.orgId || req.headers['x-org-id'];
  const collectorName = req.body.collector || req.query.collector;

  if (!orgId) {
    return res.status(400).json({ success: false, error: 'orgId required' });
  }
  if (!collectorName) {
    return res.status(400).json({ success: false, error: 'collector name required' });
  }

  const orchestrator = req.app.locals.orchestrator;

  const { MetadataIngestionOrchestrator } = await import('../../services/metadata-ingestion/MetadataIngestionOrchestrator.js');
  const ingestionOrchestrator = new MetadataIngestionOrchestrator(orchestrator, logger);
  await ingestionOrchestrator.initialize();

  logger.info(`[GraphQuery] Running ${collectorName} for org ${orgId}`);

  try {
    const result = await ingestionOrchestrator.runCollector(collectorName, orgId, {
      snapshotId: `manual_${Date.now()}`
    });

    res.json({
      success: true,
      orgId,
      collector: collectorName,
      stats: result
    });
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err.message
    });
  }
}));

/**
 * GET /api/graph/object-impact/:object
 *
 * Bi-directional dependency analysis for an object (3 levels deep)
 * Returns everything that uses or is-used-by the object
 */
router.get('/object-impact/:object', asyncHandler(async (req, res) => {
  const { object } = req.params;
  const orgId = req.query.orgId || req.headers['x-org-id'];
  const depth = parseInt(req.query.depth) || 3;

  if (!orgId || !object) {
    return res.status(400).json({ success: false, error: 'orgId and object required' });
  }

  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  // Find actual object document with case-insensitive match
  const findObjectQuery = `
    FOR o IN org_${orgId}_objects
      FILTER LOWER(o.name) == LOWER(@objName)
      LIMIT 1
      RETURN o._id
  `;
  const objCursor = await db.query(findObjectQuery, { objName: object });
  const objResults = await objCursor.all();
  const objectId = objResults[0] || `org_${orgId}_objects/${object}`;

  // Bi-directional traversal: ANY direction, up to 3 levels
  // Note: inbound/outbound are reserved words in AQL, use different names
  const query = `
    LET startNode = DOCUMENT(@objectId)

    LET inboundRefs = (
      FOR v, e, p IN 1..@depth INBOUND @objectId org_${orgId}_edges
        OPTIONS { bfs: true, uniqueVertices: 'global' }
        RETURN {
          vertex: v,
          edge: e,
          depth: LENGTH(p.edges),
          direction: 'inbound',
          path: p.vertices[*].name
        }
    )

    LET outboundRefs = (
      FOR v, e, p IN 1..@depth OUTBOUND @objectId org_${orgId}_edges
        OPTIONS { bfs: true, uniqueVertices: 'global' }
        RETURN {
          vertex: v,
          edge: e,
          depth: LENGTH(p.edges),
          direction: 'outbound',
          path: p.vertices[*].name
        }
    )

    RETURN {
      object: startNode,
      inboundRefs: inboundRefs,
      outboundRefs: outboundRefs,
      totalInbound: LENGTH(inboundRefs),
      totalOutbound: LENGTH(outboundRefs)
    }
  `;

  try {
    const cursor = await db.query(query, { objectId, depth });
    const results = await cursor.all();
    const data = results[0] || { inboundRefs: [], outboundRefs: [], totalInbound: 0, totalOutbound: 0 };

    // Group by edge type
    const groupByEdgeType = (items) => {
      const grouped = {};
      for (const item of items) {
        const type = item.edge?.edgeType || 'UNKNOWN';
        if (!grouped[type]) grouped[type] = [];
        grouped[type].push({
          name: item.vertex?.name || item.vertex?._key,
          type: item.vertex?._id?.split('/')[0]?.replace(`org_${orgId}_`, '') || 'unknown',
          depth: item.depth,
          edgeType: type
        });
      }
      return grouped;
    };

    res.json({
      success: true,
      object,
      objectId,
      depth,
      summary: {
        totalInbound: data.totalInbound,
        totalOutbound: data.totalOutbound,
        total: data.totalInbound + data.totalOutbound
      },
      inbound: groupByEdgeType(data.inboundRefs),
      outbound: groupByEdgeType(data.outboundRefs),
      objectDetails: data.object
    });
  } catch (error) {
    logger.error(`[GraphQuery] Object impact failed: ${error.message}`);
    res.status(500).json({
      success: false,
      error: error.message,
      hint: 'Object vertex may not exist. Run POST /api/graph/ingest-objects first.'
    });
  }
}));

/**
 * GET /api/graph/object-stats
 *
 * Get statistics about objects and relationships in the graph
 */
router.get('/object-stats', asyncHandler(async (req, res) => {
  const orgId = req.query.orgId || req.headers['x-org-id'];

  if (!orgId) {
    return res.status(400).json({ success: false, error: 'orgId required' });
  }

  const orchestrator = req.app.locals.orchestrator;
  if (orchestrator?.objectGraphIngestionService) {
    const stats = await orchestrator.objectGraphIngestionService.getGraphStats(orgId);
    if (stats) {
      return res.json({ success: true, orgId, stats });
    }
  }

  // Fallback to direct query
  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  try {
    const objectCount = await db.query(`RETURN LENGTH(org_${orgId}_objects)`);
    const fieldCount = await db.query(`RETURN LENGTH(org_${orgId}_fields)`);
    const edgeStats = await db.query(`
      FOR e IN org_${orgId}_edges
        COLLECT edgeType = e.edgeType WITH COUNT INTO cnt
        SORT cnt DESC
        RETURN { edgeType, count: cnt }
    `);

    res.json({
      success: true,
      orgId,
      stats: {
        objects: (await objectCount.all())[0] || 0,
        fields: (await fieldCount.all())[0] || 0,
        edges: await edgeStats.all()
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
}));

/**
 * POST /api/graph/ensure-indexes
 *
 * Create optimized indexes for better query performance
 * Run this once after initial ingestion
 */
router.post('/ensure-indexes', asyncHandler(async (req, res) => {
  const orgId = req.body.orgId || req.query.orgId || req.headers['x-org-id'];

  if (!orgId) {
    return res.status(400).json({ success: false, error: 'orgId required' });
  }

  const orchestrator = req.app.locals.orchestrator;
  if (!orchestrator?.objectGraphIngestionService) {
    return res.status(503).json({ success: false, error: 'ObjectGraphIngestionService not available' });
  }

  logger.info(`[GraphQuery] Ensuring indexes for org ${orgId}`);

  // Call ensureCollections which now creates indexes
  await orchestrator.objectGraphIngestionService.ensureCollections(orgId);

  res.json({
    success: true,
    message: 'Indexes ensured for objects, fields, edges, and contains collections',
    indexes: {
      edges: [
        'idx_to_refType (vertex-centric for "what READs this?")',
        'idx_from_refType (filtered outbound)',
        'idx_domain_type (refDomain + refType)',
        'idx_snapshot_domain',
        'idx_sourceType',
        'idx_to_edgeType (legacy)'
      ],
      contains: [
        'idx_to_relation (containment inbound)',
        'idx_from_relation (containment outbound)'
      ],
      objects: [
        'idx_name (unique)',
        'idx_snapshot_name',
        'idx_inboundCount (hotspots)',
        'idx_type'
      ],
      fields: [
        'idx_object_field (compound unique)',
        'idx_fullName (unique)',
        'idx_objectName',
        'idx_inboundCount (hotspots)',
        'idx_type',
        'idx_snapshot_fullName'
      ]
    }
  });
}));

/**
 * POST /api/graph/compute-stats
 *
 * Compute and cache dependency counts for all objects/fields
 * Run this after ingestion to enable fast lookups
 */
router.post('/compute-stats', asyncHandler(async (req, res) => {
  const orgId = req.body.orgId || req.query.orgId || req.headers['x-org-id'];

  if (!orgId) {
    return res.status(400).json({ success: false, error: 'orgId required' });
  }

  const orchestrator = req.app.locals.orchestrator;
  if (!orchestrator?.objectGraphIngestionService) {
    return res.status(503).json({ success: false, error: 'ObjectGraphIngestionService not available' });
  }

  logger.info(`[GraphQuery] Computing dependency stats for org ${orgId}`);

  const result = await orchestrator.objectGraphIngestionService.computeAndCacheDependencyCounts(orgId);

  res.json(result);
}));

/**
 * GET /api/graph/object-impact-cached/:object
 *
 * FAST: Get cached impact data for an object (no traversal)
 * Returns pre-computed counts and top dependents directly from DB
 */
router.get('/object-impact-cached/:object', asyncHandler(async (req, res) => {
  const { object } = req.params;
  const orgId = req.query.orgId || req.headers['x-org-id'];

  if (!orgId || !object) {
    return res.status(400).json({ success: false, error: 'orgId and object required' });
  }

  const orchestrator = req.app.locals.orchestrator;
  const db = orchestrator?.arango?.db;

  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  // Direct DB lookup - no service needed
  const collectionName = `org_${orgId}_objects`;
  const docId = `${collectionName}/${object}`;

  try {
    const cached = await db.collection(collectionName).document(object);

    if (!cached || !cached.statsComputedAt) {
      return res.json({
        success: false,
        error: 'Stats not computed yet. Run POST /api/graph/compute-stats first.',
        hint: `curl -X POST "http://localhost:3001/api/graph/compute-stats?orgId=${orgId}"`
      });
    }

    // Resolve names for topDependents that have null names
    let topDependents = cached.topDependents || [];
    const needsResolution = topDependents.some(d => !d.name);
    if (needsResolution) {
      const resolvedQuery = `
        FOR dep IN @topDependents
          LET edgeFrom = CONCAT('org_${orgId}_', LOWER(dep.type), 's/', dep.name)
          LET sourceDoc = dep.name ? null : (
            FOR e IN org_${orgId}_edges
              FILTER e._to == @targetId
              FILTER e.sourceType == dep.type
              LIMIT 1
              LET src = DOCUMENT(e._from)
              RETURN src.name || src.fullName || src.Name || SPLIT(e._from, '/')[1]
          )[0]
          RETURN MERGE(dep, { name: dep.name || sourceDoc })
      `;
      try {
        const cursor = await db.query(resolvedQuery, {
          topDependents,
          targetId: docId
        });
        topDependents = await cursor.all();
      } catch (resolveErr) {
        // If resolution fails, use original data
        console.warn('Failed to resolve topDependents names:', resolveErr.message);
      }
    }

    res.json({
      success: true,
      object,
      cached: true,
      name: cached.name,
      label: cached.label,
      type: cached.type,
      inboundCount: cached.inboundCount,
      outboundCount: cached.outboundCount,
      topDependents,
      dependentsByDomain: cached.dependentsByDomain,
      statsComputedAt: cached.statsComputedAt,
      isCustom: cached.isCustom,
      fieldCount: cached.fieldCount
    });
  } catch (err) {
    if (err.code === 404 || err.isArangoError) {
      return res.json({ success: false, error: `Object ${object} not found in cache` });
    }
    throw err;
  }
}));

/**
 * GET /api/graph/field-impact-cached/:field
 *
 * FAST: Get cached impact data for a field (no traversal)
 * Field format: Object.Field (e.g., Account.OwnerId) or Object_Field
 */
router.get('/field-impact-cached/:field', asyncHandler(async (req, res) => {
  const { field } = req.params;
  const orgId = req.query.orgId || req.headers['x-org-id'];

  if (!orgId || !field) {
    return res.status(400).json({ success: false, error: 'orgId and field required' });
  }

  // Support both Object.Field and Object_Field formats
  const [objectName, fieldName] = field.includes('.') ? field.split('.') : field.split('_');
  if (!objectName || !fieldName) {
    return res.status(400).json({ success: false, error: 'Field must be in Object.Field or Object_Field format' });
  }

  const orchestrator = req.app.locals.orchestrator;
  const db = orchestrator?.arango?.db;

  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  // Direct DB lookup - no service needed
  const collectionName = `org_${orgId}_fields`;
  // Field document IDs use Object.FieldName format (dot separator)
  const fieldKey = `${objectName}.${fieldName}`;

  try {
    const cached = await db.collection(collectionName).document(fieldKey);

    if (!cached || !cached.statsComputedAt) {
      return res.json({
        success: false,
        error: 'Stats not computed yet. Run POST /api/graph/compute-stats first.'
      });
    }

    res.json({
      success: true,
      field,
      cached: true,
      name: cached.name,
      label: cached.label,
      objectName: cached.objectName,
      type: cached.type,
      inboundCount: cached.inboundCount,
      topDependents: cached.topDependents,
      dependentsByDomain: cached.dependentsByDomain,
      statsComputedAt: cached.statsComputedAt,
      isCustom: cached.isCustom,
      isFormula: cached.isFormula,
      isRequired: cached.isRequired
    });
  } catch (err) {
    if (err.code === 404 || err.isArangoError) {
      return res.json({ success: false, error: `Field ${field} not found in cache` });
    }
    throw err;
  }
}));

/**
 * POST /api/graph/cleanup-underscore-edges
 *
 * Delete edges that use underscore format for field targets
 * These are old edges that should point to dot-format field IDs
 */
router.post('/cleanup-underscore-edges', asyncHandler(async (req, res) => {
  const orgId = req.body.orgId || req.query.orgId || req.headers['x-org-id'];

  if (!orgId) {
    return res.status(400).json({ success: false, error: 'orgId required' });
  }

  const db = req.app.locals.orchestrator?.arango?.db;
  if (!db) {
    return res.status(503).json({ success: false, error: 'Database not available' });
  }

  logger.info(`[GraphQuery] Cleaning up underscore-format edges for org ${orgId}`);

  // Delete edges where _to points to fields with underscore format (Object_Field)
  // but NOT dot format (Object.Field)
  // Pattern: _to contains "_fields/" and the key after "/" has underscore but no dot
  const cleanupQuery = `
    FOR e IN org_${orgId}_edges
      LET fieldKey = LAST(SPLIT(e._to, '/'))
      FILTER CONTAINS(e._to, '_fields/')
      FILTER NOT CONTAINS(fieldKey, '.')
      FILTER CONTAINS(fieldKey, '_')
      REMOVE e IN org_${orgId}_edges
      RETURN OLD._key
  `;

  try {
    const cursor = await db.query(cleanupQuery);
    const deleted = await cursor.all();

    logger.info(`[GraphQuery] Deleted ${deleted.length} underscore-format edges`);

    res.json({
      success: true,
      orgId,
      deletedCount: deleted.length,
      message: `Cleaned up ${deleted.length} edges with underscore format`
    });
  } catch (error) {
    logger.error(`[GraphQuery] Cleanup failed: ${error.message}`);
    res.status(500).json({ success: false, error: error.message });
  }
}));

export default router;
