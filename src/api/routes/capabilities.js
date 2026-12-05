import { Router } from 'express';
import { asyncHandler } from '../middleware/error-handler.js';
import { getMetadataAnalytics } from '../../services/metadata-analytics/index.js';
import { Logger } from '../../utils/logger.js';
import { cachedLLMCall } from '../../utils/cachedLLM.js';
import { ClaudeImpactFindingsSchema } from '../../services/metadata-analytics/schemas/index.js';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const logger = new Logger('CapabilitiesRoutes');

export default function capabilitiesRoutes(orchestrator) {
  const router = Router();
  const metadataAnalytics = getMetadataAnalytics();
  let initialized = false;

  async function ensureMetadataAnalyticsInitialized() {
    if (initialized) {
      return;
    }

    await metadataAnalytics.initialize({
      orchestrator,
      cache: orchestrator?.cache,
      llmService: orchestrator?.llmService || orchestrator?.services?.llmService
    });

    initialized = true;
  }

  function resolveOrgId(req) {
    return (
      req.query.orgId ||
      req.body?.orgId ||
      req.headers['x-org-id'] ||
      req.org?.orgId ||
      req.user?.orgId ||
      null
    );
  }

  function normalizeMetadataType(type) {
    if (!type) return 'metadata';
    const clean = type.toString().toLowerCase();
    if (clean.includes('workflow')) return 'workflow';
    if (clean.includes('flow')) return 'flow';
    if (clean.includes('validation')) return 'validation_rule';
    if (clean.includes('permission')) return 'permission';
    if (clean.includes('profile')) return 'profile';
    if (clean.includes('apex')) return 'apex';
    if (clean.includes('trigger')) return 'trigger';
    if (clean.includes('field')) return 'field';
    if (clean.includes('object')) return 'object';
    return clean.replace(/[^a-z0-9_]/g, '') || 'metadata';
  }

  function sanitizeKey(value) {
    return (value || '').toString().replace(/[^a-zA-Z0-9_-]/g, '_');
  }

  function inferObjectName(name) {
    if (!name) return null;
    if (name.includes('.')) {
      return name.split('.')[0];
    }
    return null;
  }

  function resolveTargetNodeId(orgId, body = {}, normalizedTarget = {}) {
    if (body.targetNodeId) {
      return body.targetNodeId;
    }

    if (body.targetCollection && body.targetNodeKey) {
      return `org_${orgId}_${body.targetCollection}/${body.targetNodeKey}`;
    }

    const rawTargetName =
      body.target ||
      body.targetName ||
      normalizedTarget.targetName ||
      normalizedTarget.displayLabel;

    const targetType = normalizedTarget.targetType;
    const hasDot = (rawTargetName || '').includes('.') || (body.fieldName || '').includes('.');
    const explicitField = body.fieldName;

    const isFieldTarget =
      targetType === 'field' ||
      (normalizedTarget.objectName && (normalizedTarget.targetName || '').includes('.')) ||
      hasDot;

    const isObjectTarget =
      targetType === 'object' ||
      (!hasDot && targetType === 'metadata');

    if (isObjectTarget) {
      const keySource =
        body.targetNodeKey ||
        normalizedTarget.objectName ||
        rawTargetName;

      if (keySource) {
        return `org_${orgId}_objects/${sanitizeKey(keySource)}`;
      }
    }

    if (isFieldTarget) {
      let fieldReference = explicitField || rawTargetName;
      let objectName =
        normalizedTarget.objectName ||
        inferObjectName(fieldReference);

      if (explicitField && explicitField.includes('.')) {
        const [obj, ...rest] = explicitField.split('.');
        objectName = objectName || obj;
        fieldReference = rest.join('.');
      } else if (fieldReference && fieldReference.includes('.')) {
        const [obj, ...rest] = fieldReference.split('.');
        objectName = objectName || obj;
        fieldReference = rest.join('.');
      }

      if (objectName && fieldReference) {
        // Fields use Object.FieldName format with DOT separator in ArangoDB
        const key = `${objectName}.${fieldReference}`;
        return `org_${orgId}_fields/${key}`;
      }
    }

    return null;
  }

  function extractNodeMetadata(item = {}) {
    const nodeId =
      item._id ||
      item.nodeId ||
      (item.collection && item._key
        ? `${item.collection}/${item._key}`
        : null);

    if (!nodeId) {
      return {
        targetNodeId: null,
        targetNodeKey: item._key || null,
        targetCollection: item.collection || null,
      };
    }

    const [rawCollection = null, rawKey = null] = nodeId.split('/');
    let targetCollection = item.collection || rawCollection;

    if (rawCollection?.startsWith('org_')) {
      const collectionParts = rawCollection.split('_');
      if (collectionParts.length >= 3) {
        targetCollection = collectionParts.slice(2).join('_');
      }
    }

    return {
      targetNodeId: nodeId,
      targetNodeKey: rawKey || item._key || null,
      targetCollection,
    };
  }

  function buildTargetDescriptor(item, fallbackTerm = '') {
    if (!item) return null;
    const metadataType = normalizeMetadataType(
      item.type || item.metadataType || item.collection
    );
    const objectName =
      item.object ||
      item.objectName ||
      inferObjectName(item.name || item.fullName || fallbackTerm);
    const targetName = item.name || item.fullName || fallbackTerm;
    const displayLabel =
      item.label || targetName || item.component || item.field || fallbackTerm;
    const targetId =
      item.id ||
      item._id ||
      item._key ||
      `${metadataType}:${targetName || fallbackTerm}`;

    const nodeMetadata = extractNodeMetadata(item);

    return {
      targetId,
      targetType: metadataType,
      targetName,
      objectName,
      displayLabel,
      metadataType,
      location: item.location || null,
      details: item,
      targetNodeId: nodeMetadata.targetNodeId,
      targetNodeKey: nodeMetadata.targetNodeKey,
      targetCollection: nodeMetadata.targetCollection,
    };
  }

  function buildScope(scope = {}) {
    if (!scope || typeof scope !== 'object') {
      scope = {};
    }

    return {
      snapshotLabel: scope.snapshotLabel || 'Active Snapshot',
      snapshotId: scope.snapshotId || null,
      baselineLabel: scope.baselineLabel || null,
      baselineId: scope.baselineId || null,
      timeMode: scope.timeMode || 'Current',
      filters: scope.filters || [],
    };
  }

  function severityToRisk(severity) {
    const s = (severity || '').toString().toLowerCase();
    if (s.includes('critical')) return 'critical';
    if (s.includes('high')) return 'high';
    if (s.includes('medium')) return 'medium';
    if (s.includes('info')) return 'info';
    return 'low';
  }

  /**
   * Map legacy edge types to canonical refType per schema:
   * READ, WRITE, FILTER, ASSIGN, INVOKE, TRIGGERED_BY, CONSTRAINED_BY, USES
   */
  function canonicalRefType(edgeType) {
    if (!edgeType) return 'USES';
    const upper = edgeType.toUpperCase();

    // Canonical types - pass through
    if (['READ', 'WRITE', 'FILTER', 'ASSIGN', 'INVOKE', 'TRIGGERED_BY', 'CONSTRAINED_BY', 'USES'].includes(upper)) {
      return upper;
    }

    // Map legacy types to canonical
    const mapping = {
      // Trigger/Flow execution
      'TRIGGERS_ON': 'TRIGGERED_BY',
      'TRIGGERS': 'TRIGGERED_BY',
      'TRIGGER': 'TRIGGERED_BY',

      // Read operations
      'READS_FIELD': 'READ',
      'READS': 'READ',
      'REFERENCES': 'READ',
      'DISPLAYS': 'READ',
      'DISPLAYS_INDIRECT': 'READ',  // Related list displays
      'INCLUDES': 'READ',           // Field set includes
      'FORMULA_DEPENDS': 'READ',

      // Write operations
      'WRITES_FIELD': 'WRITE',
      'WRITES': 'WRITE',
      'UPDATES': 'WRITE',
      'SETS': 'ASSIGN',

      // Filter operations
      'FILTERS_ON': 'FILTER',
      'QUERIES': 'FILTER',

      // Validation
      'VALIDATES': 'CONSTRAINED_BY',
      'REQUIRED_BY': 'CONSTRAINED_BY',

      // Relationships (containment - should be separate but map for now)
      'LOOKUP': 'USES',
      'MASTER_DETAIL': 'USES',
      'BELONGS_TO': 'USES',  // Containment - ideally filter out

      // Invocations
      'CALLS': 'INVOKE',
      'INVOKES': 'INVOKE',
    };

    return mapping[upper] || 'USES';
  }

  /**
   * Determine refDomain from asset type
   * FLOW, APEX, SECURITY, UI, REPORTING, INTEGRATION, FORMULA, VALIDATION
   */
  function inferRefDomain(assetType) {
    if (!assetType) return null;
    const upper = assetType.toUpperCase();

    if (upper.includes('FLOW')) return 'FLOW';
    if (upper.includes('APEX') || upper.includes('TRIGGER') || upper.includes('CLASS')) return 'APEX';
    if (upper.includes('PERMISSION') || upper.includes('PROFILE')) return 'SECURITY';
    if (upper.includes('LAYOUT') || upper.includes('PAGE') || upper.includes('FLEXIPAGE')) return 'UI';
    if (upper.includes('REPORT') || upper.includes('DASHBOARD')) return 'REPORTING';
    if (upper.includes('VALIDATION')) return 'VALIDATION';
    if (upper.includes('FORMULA')) return 'FORMULA';

    return null;
  }

  function describeReference(ref) {
    if (!ref) return 'Impacted component';
    if (ref.description) return ref.description;
    if (ref.component && ref.type) {
      return `${ref.component} (${ref.type}) depends on this target`;
    }
    if (ref.vertex?.name) {
      return `${ref.vertex.name} depends on this target`;
    }
    if (ref.field && ref.object) {
      return `${ref.object}.${ref.field} references this target`;
    }
    if (ref.object) {
      return `${ref.object} references this target`;
    }
    return 'Impacted component';
  }

  function buildImpactItems(data = {}) {
    const items = [];
    const seen = new Set();
    // Use topInbound/topOutbound (limited to 100 each) instead of full allReferences
    const merged = [
      ...(Array.isArray(data.topInbound) ? data.topInbound : []),
      ...(Array.isArray(data.topOutbound) ? data.topOutbound : []),
      ...(Array.isArray(data.allReferences) ? data.allReferences : [])  // fallback for old format
    ];

    merged.forEach((ref, index) => {
      const vertex = ref.vertex;
      let id = ref.id || ref._id || ref._key;
      let name =
        ref.name ||
        ref.fullName ||
        ref.field ||
        ref.component ||
        ref.object ||
        vertex?.name ||
        vertex?.fullName ||
        `Impact ${index + 1}`;
      let type =
        ref.type ||
        ref.metadataType ||
        ref.collection ||
        vertex?._id?.split('/')?.[0] ||
        'metadata';

      if (!id && vertex?._id) {
        id = vertex._id;
      }

      if (!seen.has(id)) {
        seen.add(id);

        // Extract edge type info from ref
        const refType = ref.refType || ref.edgeType || null;
        const edgeType = ref.edgeType || ref.refType || null;
        const direction = ref.direction || 'inbound';
        const depth = ref.depth || 1;

        items.push({
          id: id || `impact-${index}`,
          type: normalizeMetadataType(type),
          name,
          refType,      // Schema: READ, WRITE, FILTER, ASSIGN, INVOKE, TRIGGERED_BY, CONSTRAINED_BY, USES
          edgeType,     // Legacy edge type for backwards compatibility
          direction,    // inbound or outbound
          depth,        // Traversal depth level
          impactDescription: describeReference(ref),
          recommendedAction:
            ref.recommendation ||
            (refType
              ? `Review for ${refType.toLowerCase().replace('_', ' ')} impact`
              : ref.type
              ? `Review ${ref.type} for regressions`
              : 'Review dependent component'),
          riskLevel: ref.severity
            ? severityToRisk(ref.severity)
            : refType === 'WRITE' || refType === 'TRIGGERED_BY'
            ? 'high'
            : refType === 'FILTER' || refType === 'CONSTRAINED_BY'
            ? 'medium'
            : vertex
            ? 'high'
            : 'medium',
          metadata: ref,
        });
      }
    });

    if (!items.length && Array.isArray(data.directDependents)) {
      data.directDependents.forEach((ref, index) => {
        const vertex = ref.vertex || ref;
        const refType = ref.refType || ref.edgeType || vertex?.refType || vertex?.edgeType || null;
        items.push({
          id: vertex?._id || `direct-${index}`,
          type: normalizeMetadataType(vertex?._id?.split('/')?.[0] || 'dependency'),
          name: vertex?.name || vertex?.fullName || `Dependency ${index + 1}`,
          refType,
          edgeType: ref.edgeType || vertex?.edgeType || refType,
          direction: ref.direction || 'inbound',
          depth: ref.depth || 1,
          impactDescription: 'Direct dependency',
          recommendedAction: 'Validate this dependency before deployment',
          riskLevel: 'high',
          metadata: ref,
        });
      });
    }

    return items;
  }

  function extractKeyPoints(analysis) {
    if (!analysis || !Array.isArray(analysis.insights)) return [];
    return analysis.insights.slice(0, 5).map((insight) => {
      if (insight.title && insight.description) {
        return `${insight.title}: ${insight.description}`;
      }
      return insight.description || insight.title;
    });
  }

  function extractRecommendations(migrationPlan) {
    if (!migrationPlan) return [];

    if (Array.isArray(migrationPlan.recommendations)) {
      return migrationPlan.recommendations.map((rec) => {
        if (typeof rec === 'string') return rec;
        const parts = [rec.title, rec.description]
          .filter(Boolean)
          .join(' — ');
        if (rec.steps && rec.steps.length) {
          return `${parts} (Steps: ${rec.steps.join(', ')})`;
        }
        return parts;
      });
    }

    if (Array.isArray(migrationPlan)) {
      return migrationPlan.map((rec) => rec.toString());
    }

    if (migrationPlan.description) {
      return [migrationPlan.description];
    }

    return [];
  }

  function buildImpactCategories(summary = {}) {
    return Object.entries(summary).map(([type, metrics]) => ({
      type: normalizeMetadataType(type),
      count:
        typeof metrics === 'number'
          ? metrics
          : metrics?.count || metrics?.value || 0,
    }));
  }

  function buildChangeImpactContext(recipeResult, target, scope) {
    const data = recipeResult?.data || recipeResult || {};
    const impactItems = buildImpactItems(data);
    const keyPoints = extractKeyPoints(data.analysis);
    const recommendations = extractRecommendations(data.migrationPlan);
    const categories = buildImpactCategories(data.impactSummary);
    const insights = data.analysis?.insights || [];
    const highRiskCount = insights.filter((insight) =>
      ['high', 'critical'].includes(severityToRisk(insight.severity))
    ).length;

    return {
      capabilityKey: 'change-impact',
      target,
      scope,
      summary: {
        targetDescription:
          data.analysis?.summary ||
          `Analyzing impact for ${target.displayLabel || target.targetName}`,
        keyPoints,
        recommendations,
        stats: {
          totalImpacted: impactItems.length,
          highRiskCount,
          complianceCount: categories.find((c) => c.type === 'compliance')?.count || 0,
        },
      },
      impact: {
        items: impactItems,
        categories,
      },
      blastRadius: data.blastRadius || null,
      analysis: data.analysis || null,
      migrationPlan: data.migrationPlan || null,
      raw: {
        result: recipeResult,
      },
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * GET /api/capabilities/change-impact/targets
   * Search metadata catalog for viable targets.
   */
  router.get(
    '/change-impact/targets',
    asyncHandler(async (req, res) => {
      await ensureMetadataAnalyticsInitialized();

      const orgId = resolveOrgId(req);
      const searchTerm = (req.query.query || req.query.term || '').trim();
      const typeFilter = req.query.types
        ? req.query.types.split(',').map((t) => t.trim()).filter(Boolean)
        : null;

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: 'orgId is required',
        });
      }

      if (!searchTerm || searchTerm.length < 2) {
        return res.status(400).json({
          success: false,
          error: 'query parameter must be at least 2 characters',
        });
      }

      try {
        const recipeResult = await metadataAnalytics.executeRecipe(
          'metadata-search',
          {
            searchTerm,
            metadataTypes: typeFilter || undefined,
            limit: req.query.limit ? Number(req.query.limit) : 50,
          },
          orgId,
          req.user?.id
        );

        const topResults =
          recipeResult?.data?.topResults ||
          recipeResult?.data?.searchMetadata?.results ||
          recipeResult?.searchMetadata?.results ||
          recipeResult?.results ||
          [];

        const targets = topResults
          .map((item, index) => buildTargetDescriptor(item, searchTerm) || {
            targetId: `result-${index}`,
            targetType: 'metadata',
            targetName: searchTerm,
            displayLabel: item?.name || searchTerm,
            details: item,
          })
          .filter(Boolean);

        return res.json({
          success: true,
          targets,
          meta: {
            totalResults:
              recipeResult?.data?.totalResults ||
              recipeResult?.data?.searchMetadata?.totalCount ||
              targets.length,
          },
        });
      } catch (error) {
        logger.error('Target search failed:', error);
        return res.status(500).json({
          success: false,
          error: error.message || 'Failed to search metadata targets',
        });
      }
    })
  );

  /**
   * POST /api/capabilities/change-impact/analyze
   * Execute the impact-analysis recipe and normalize the response.
   */
  router.post(
    '/change-impact/analyze',
    asyncHandler(async (req, res) => {
      await ensureMetadataAnalyticsInitialized();

      const orgId = resolveOrgId(req);
      const {
        target,
        targetName,
        objectName,
        fieldName,
        targetType,
        targetId,
        displayLabel,
        changeType = 'modify',
        scope: scopeInput,
        userId,
      } = req.body || {};

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: 'orgId is required',
        });
      }

      const resolvedTarget =
        target ||
        targetName ||
        (objectName && fieldName ? `${objectName}.${fieldName}` : null);

      if (!resolvedTarget) {
        return res.status(400).json({
          success: false,
          error: 'target (or targetName/objectName + fieldName) is required',
        });
      }

      const inferredType =
        targetType ||
        (resolvedTarget.includes('.') ? 'field' : 'metadata');

      const normalizedTarget = {
        targetId: targetId || `${inferredType}:${resolvedTarget}`,
        targetType: normalizeMetadataType(inferredType),
        targetName: targetName || resolvedTarget,
        objectName: objectName || inferObjectName(resolvedTarget),
        displayLabel: displayLabel || resolvedTarget,
      };

      const scope = buildScope(scopeInput);

      // Get maxDepth from request, default to 2
      const maxDepth = Math.min(Math.max(Number(req.body.maxDepth) || 2, 1), 5);

      // Build nodeId for graph traversal
      const targetNodeId = resolveTargetNodeId(orgId, req.body, normalizedTarget);

      try {
        // Direct DB queries - fast path (recipe is too slow with LLM steps)
          const orchestrator = req.app.locals.orchestrator;
          const db = orchestrator?.arango?.db;

          if (!db) {
            throw new Error('Database not available');
          }

          if (!targetNodeId) {
            throw new Error('targetNodeId required for deep analysis');
          }

        // Case-insensitive lookup for the actual node ID
        let resolvedTargetNodeId = targetNodeId;
        if (targetNodeId.includes('_fields/')) {
          // Field lookup - case insensitive
          const [objName, fieldNamePart] = resolvedTarget.includes('.') ? resolvedTarget.split('.') : [null, resolvedTarget];
          const findFieldQuery = `
            FOR f IN org_${orgId}_fields
              FILTER LOWER(f.objectName) == LOWER(@objName) AND LOWER(f.name) == LOWER(@fieldName)
                 OR LOWER(CONCAT(f.objectName, '.', f.name)) == LOWER(@fullField)
              LIMIT 1
              RETURN f._id
          `;
          const fieldCursor = await db.query(findFieldQuery, { objName: objName || '', fieldName: fieldNamePart || resolvedTarget, fullField: resolvedTarget });
          const fieldResults = await fieldCursor.all();
          if (fieldResults.length > 0) {
            resolvedTargetNodeId = fieldResults[0];
          }
        } else if (targetNodeId.includes('_objects/')) {
          // Object lookup - case insensitive
          const objName = resolvedTarget.includes('.') ? resolvedTarget.split('.')[0] : resolvedTarget;
          const findObjectQuery = `
            FOR o IN org_${orgId}_objects
              FILTER LOWER(o.name) == LOWER(@objName)
              LIMIT 1
              RETURN o._id
          `;
          const objCursor = await db.query(findObjectQuery, { objName });
          const objResults = await objCursor.all();
          if (objResults.length > 0) {
            resolvedTargetNodeId = objResults[0];
          }
        }

        // NOTE: Removed object-level trigger query for field targets
        // Field-level analysis should only show direct field references (READS_FIELD, WRITES_FIELD)
        // Not all flows/triggers that fire on the parent object
        let objectTriggers = [];

        // Bi-directional traversal queries with depth info
        // Extract assetType from collection name: org_xxx_flows -> Flow, org_xxx_fields -> Field
        // Include both edges (dependencies) and contains (BELONGS_TO/CONTAINS) collections
        const inboundQuery = `
          FOR v, e, p IN 1..${maxDepth} INBOUND @targetNodeId org_${orgId}_edges, org_${orgId}_contains
            OPTIONS { bfs: true, uniqueVertices: 'global' }
            LET collectionName = SPLIT(v._id, '/')[0]
            LET assetType = (
              collectionName LIKE '%_flows' ? 'Flow' :
              collectionName LIKE '%_fields' ? 'Field' :
              collectionName LIKE '%_apex_classes' ? 'ApexClass' :
              collectionName LIKE '%_apex_triggers' ? 'ApexTrigger' :
              collectionName LIKE '%_validation_rules' ? 'ValidationRule' :
              collectionName LIKE '%_reports' ? 'Report' :
              collectionName LIKE '%_layouts' ? 'Layout' :
              collectionName LIKE '%_objects' ? 'Object' :
              collectionName LIKE '%_profiles' ? 'Profile' :
              collectionName LIKE '%_permission_sets' ? 'PermissionSet' :
              collectionName LIKE '%_dashboards' ? 'Dashboard' :
              collectionName LIKE '%_flexipages' ? 'FlexiPage' :
              collectionName LIKE '%_triggers' ? 'ApexTrigger' :
              collectionName LIKE '%_field_sets' ? 'FieldSet' :
              collectionName LIKE '%_list_views' ? 'ListView' :
              SPLIT(collectionName, '_')[LENGTH(SPLIT(collectionName, '_'))-1]
            )
            RETURN DISTINCT {
              _id: v._id,
              name: v.name || v.fullName || SPLIT(v._id, '/')[1],
              type: assetType,
              fieldType: v.type,
              depth: LENGTH(p.edges),
              edgeType: e.edgeType,
              refType: e.refType || e.edgeType,
              refDomain: e.refDomain,
              direction: 'inbound'
            }
        `;

        const outboundQuery = `
          FOR v, e, p IN 1..${maxDepth} OUTBOUND @targetNodeId org_${orgId}_edges, org_${orgId}_contains
            OPTIONS { bfs: true, uniqueVertices: 'global' }
            LET collectionName = SPLIT(v._id, '/')[0]
            LET assetType = (
              collectionName LIKE '%_flows' ? 'Flow' :
              collectionName LIKE '%_fields' ? 'Field' :
              collectionName LIKE '%_apex_classes' ? 'ApexClass' :
              collectionName LIKE '%_apex_triggers' ? 'ApexTrigger' :
              collectionName LIKE '%_validation_rules' ? 'ValidationRule' :
              collectionName LIKE '%_reports' ? 'Report' :
              collectionName LIKE '%_layouts' ? 'Layout' :
              collectionName LIKE '%_objects' ? 'Object' :
              collectionName LIKE '%_profiles' ? 'Profile' :
              collectionName LIKE '%_permission_sets' ? 'PermissionSet' :
              collectionName LIKE '%_dashboards' ? 'Dashboard' :
              collectionName LIKE '%_flexipages' ? 'FlexiPage' :
              collectionName LIKE '%_triggers' ? 'ApexTrigger' :
              collectionName LIKE '%_field_sets' ? 'FieldSet' :
              collectionName LIKE '%_list_views' ? 'ListView' :
              SPLIT(collectionName, '_')[LENGTH(SPLIT(collectionName, '_'))-1]
            )
            RETURN DISTINCT {
              _id: v._id,
              name: v.name || v.fullName || SPLIT(v._id, '/')[1],
              type: assetType,
              fieldType: v.type,
              depth: LENGTH(p.edges),
              edgeType: e.edgeType,
              refType: e.refType || e.edgeType,
              refDomain: e.refDomain,
              direction: 'outbound'
            }
        `;

        const [inboundCursor, outboundCursor] = await Promise.all([
          db.query(inboundQuery, { targetNodeId: resolvedTargetNodeId }),
          db.query(outboundQuery, { targetNodeId: resolvedTargetNodeId })
        ]);

        let inboundDependents = await inboundCursor.all();
        const outboundDependencies = await outboundCursor.all();

        // Merge object-level triggers into inbound (dedupe by _id)
        if (objectTriggers.length > 0) {
          const existingIds = new Set(inboundDependents.map(d => d._id));
          const newTriggers = objectTriggers.filter(t => !existingIds.has(t._id));
          inboundDependents = [...inboundDependents, ...newTriggers];
          logger.info(`Merged ${newTriggers.length} object triggers into inbound dependents`);
        }

        // Group by type for summary
        const impactSummary = {};
        [...inboundDependents, ...outboundDependencies].forEach(item => {
          const type = item.type || 'Unknown';
          impactSummary[type] = (impactSummary[type] || 0) + 1;
        });

        // Build aggregated summary by direction, type, and refType
        // This is the "compute node" style summary for the UI
        const buildAggregatedSummary = (items, direction) => {
          const byType = {};
          const byRefType = {};

          items.forEach(item => {
            const type = item.type || 'Unknown';
            const refType = canonicalRefType(item.refType || item.edgeType);
            const refDomain = item.refDomain || inferRefDomain(type);

            // Group by asset type
            if (!byType[type]) {
              byType[type] = { count: 0, items: [], byRefType: {} };
            }
            byType[type].count++;
            byType[type].items.push(item);

            // Group by refType within type
            if (!byType[type].byRefType[refType]) {
              byType[type].byRefType[refType] = 0;
            }
            byType[type].byRefType[refType]++;

            // Overall refType counts
            if (!byRefType[refType]) {
              byRefType[refType] = { count: 0, types: {} };
            }
            byRefType[refType].count++;
            if (!byRefType[refType].types[type]) {
              byRefType[refType].types[type] = 0;
            }
            byRefType[refType].types[type]++;
          });

          // Calculate risk for each type based on refTypes
          Object.keys(byType).forEach(type => {
            const typeData = byType[type];
            const hasWrite = typeData.byRefType['WRITE'] > 0;
            const hasTriggeredBy = typeData.byRefType['TRIGGERED_BY'] > 0;
            const hasConstrainedBy = typeData.byRefType['CONSTRAINED_BY'] > 0;

            if (hasWrite || hasTriggeredBy) {
              typeData.risk = 'high';
            } else if (hasConstrainedBy || typeData.byRefType['FILTER'] > 0) {
              typeData.risk = 'medium';
            } else {
              typeData.risk = 'low';
            }
          });

          return { byType, byRefType, total: items.length };
        };

        const inboundSummary = buildAggregatedSummary(inboundDependents, 'inbound');
        const outboundSummary = buildAggregatedSummary(outboundDependencies, 'outbound');

        // Build cluster nodes for graph (aggregated by type)
        const buildClusterNodes = (summary, direction) => {
          return Object.entries(summary.byType).map(([type, data]) => ({
            id: `cluster_${direction}_${type}`,
            type,
            direction,
            count: data.count,
            risk: data.risk,
            byRefType: data.byRefType,
            isCluster: true,
            // Include top 5 items for preview
            topItems: data.items.slice(0, 5).map(item => ({
              id: item._id,
              name: item.name || item.fullName || (item._id ? item._id.split('/')[1] : 'Unknown'),
              refType: canonicalRefType(item.refType || item.edgeType)
            }))
          }));
        };

        const inboundClusters = buildClusterNodes(inboundSummary, 'inbound');
        const outboundClusters = buildClusterNodes(outboundSummary, 'outbound');

        // Build result
        const recipeResult = {
          data: {
            target: resolvedTarget,
            changeType,
            maxDepth,
            blastRadius: {
              score: Math.min(1, (inboundDependents.length + outboundDependencies.length) / 100)
            },
            impactSummary,
            // New aggregated summaries
            inboundSummary,
            outboundSummary,
            inboundClusters,
            outboundClusters,
            // Counts only - full data available via drill-down endpoint
            // (Sending 10K+ items freezes browser)
            inboundCount: inboundDependents.length,
            outboundCount: outboundDependencies.length,
            totalReferences: inboundDependents.length + outboundDependencies.length,
            directDependentsCount: inboundDependents.filter(d => d.depth === 1).length,
            // Top items for immediate display (limit to prevent freeze)
            topInbound: inboundDependents.slice(0, 100),
            topOutbound: outboundDependencies.slice(0, 100)
          }
        };

        const context = buildChangeImpactContext(
          recipeResult,
          normalizedTarget,
          scope
        );

        // Add raw traversal data for UI
        context.raw = { result: recipeResult };

        // Check if AI findings generation is requested
        const generateFindings = req.body.generateFindings !== false; // Default to true

        if (generateFindings && orchestrator?.llmService) {
          try {
            logger.info('Generating AI impact findings...');

            // Load the impact findings prompt template
            const promptPath = path.resolve(__dirname, '../../prompts/impact_findings_prompt.md');
            let promptTemplate = await fs.readFile(promptPath, 'utf-8');

            // Prepare data for LLM - separate inbound/outbound type counts
            // Build simple type counts for each direction
            const inboundTypeCounts = {};
            inboundDependents.forEach(item => {
              const type = item.type || 'Unknown';
              inboundTypeCounts[type] = (inboundTypeCounts[type] || 0) + 1;
            });
            const outboundTypeCounts = {};
            outboundDependencies.forEach(item => {
              const type = item.type || 'Unknown';
              outboundTypeCounts[type] = (outboundTypeCounts[type] || 0) + 1;
            });

            // Sort by risk priority so high-risk items (Flows, Apex, Triggers) come before low-risk (Reports, Layouts)
            const riskPriority = { 'ApexTrigger': 0, 'Flow': 1, 'ApexClass': 2, 'ValidationRule': 3, 'Field': 4, 'Layout': 5, 'FlexiPage': 6, 'Report': 7 };
            const sortedInbound = [...inboundDependents].sort((a, b) => {
              const aPriority = riskPriority[a.type] ?? 10;
              const bPriority = riskPriority[b.type] ?? 10;
              return aPriority - bPriority;
            });
            const sortedOutbound = [...outboundDependencies].sort((a, b) => {
              const aPriority = riskPriority[a.type] ?? 10;
              const bPriority = riskPriority[b.type] ?? 10;
              return aPriority - bPriority;
            });

            const llmData = {
              target: resolvedTarget,
              changeType,
              maxDepth,
              inboundDependents: sortedInbound.slice(0, 50), // Limit to prevent token overflow, high-risk first
              outboundDependencies: sortedOutbound.slice(0, 50),
              inboundTypeCounts,  // Separate counts by direction - USE THESE for accurate totals
              outboundTypeCounts,
              totalInbound: inboundDependents.length,
              totalOutbound: outboundDependencies.length
            };
            logger.info('LLM data inboundTypeCounts:', JSON.stringify(inboundTypeCounts));

            // Replace template variables
            const userPrompt = promptTemplate
              .replace('{{target}}', resolvedTarget)
              .replace('{{changeType}}', changeType)
              .replace('{{data}}', JSON.stringify(llmData, null, 2))
              .replace('{{impactSummary}}', JSON.stringify({ inbound: inboundTypeCounts, outbound: outboundTypeCounts }, null, 2));

            // Call LLM service with caching
            // Use cachedLLMCall to avoid redundant LLM calls for same target/changeType
            // Include data fingerprint in cache prefix so cache invalidates when data changes
            const skipLLMCache = req.body.skipLLMCache === true;
            const cache = skipLLMCache ? null : orchestrator?.cache;
            // Create fingerprint from type breakdown: "Flow:5,Object:3,ApexTrigger:2"
            const dataFingerprint = Object.entries(impactSummary)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([type, count]) => `${type}:${count}`)
              .join(',');
            logger.info(`LLM cache key fingerprint: ${dataFingerprint}${skipLLMCache ? ' (CACHE SKIPPED)' : ''}`);
            const llmResult = await cachedLLMCall(
              orchestrator,
              cache,  // Enable caching
              orgId,
              'You are a Salesforce metadata dependency analyst. Analyze the dependency data and generate findings based ONLY on the actual counts provided. Do not make up numbers.',
              userPrompt,
              {
                temperature: 0.2,
                maxTokens: 2000,
                cacheTTL: 3600,  // Cache impact analysis for 1 hour
                cachePrefix: `impact_${resolvedTarget}_${changeType}_${dataFingerprint}`,
                outputSchema: ClaudeImpactFindingsSchema  // Structured output for guaranteed JSON shape
              }
            );

            // Process LLM result (cachedLLMCall returns parsed JSON directly)
            if (llmResult) {
              try {
                // cachedLLMCall already parses JSON, but handle string fallback
                let findings = llmResult;
                if (typeof llmResult === 'string') {
                  // Extract JSON from response if still a string (handle markdown code blocks)
                  let jsonStr = llmResult;
                  if (jsonStr.includes('```json')) {
                    jsonStr = jsonStr.split('```json')[1].split('```')[0].trim();
                  } else if (jsonStr.includes('```')) {
                    jsonStr = jsonStr.split('```')[1].split('```')[0].trim();
                  }
                  findings = JSON.parse(jsonStr);
                }

                // Update context with AI-generated findings
                if (findings.topFindings) {
                  context.summary.keyPoints = findings.topFindings.map(f =>
                    `[${f.severity?.toUpperCase() || 'INFO'}] ${f.message}`
                  );
                }
                if (findings.keyPoints) {
                  context.summary.keyPoints = [
                    ...(context.summary.keyPoints || []),
                    ...findings.keyPoints
                  ];
                }
                if (findings.recommendation) {
                  context.summary.recommendations = [findings.recommendation];
                }
                if (findings.riskLevel) {
                  context.summary.riskLevel = findings.riskLevel;
                }

                // Store raw findings
                context.aiFindings = findings;

                logger.info('AI impact findings generated successfully', {
                  findingsCount: findings.topFindings?.length || 0,
                  riskLevel: findings.riskLevel
                });
              } catch (parseError) {
                logger.warn('Failed to parse LLM response as JSON:', parseError.message);
                // Continue without AI findings - don't fail the request
              }
            }
          } catch (llmError) {
            logger.warn('AI findings generation failed (continuing without):', llmError.message);
            // Continue without AI findings - don't fail the request
          }
        }

        return res.json({
          success: true,
          context,
        });
      } catch (error) {
        const message = error?.message || '';
        logger.error('Change impact analysis failed:', error);

        return res.status(500).json({
          success: false,
          error: message || 'Change impact analysis failed',
        });
      }
    })
  );

  /**
   * POST /api/capabilities/change-impact/drill-down
   * Fetch more items for a specific type (used by "Show more" in UI)
   * Prevents sending 10K+ items in initial response
   */
  router.post(
    '/change-impact/drill-down',
    asyncHandler(async (req, res) => {
      const orgId = resolveOrgId(req);
      if (!orgId) {
        return res.status(400).json({ success: false, error: 'orgId is required' });
      }

      const { targetNodeId, type, direction, offset = 0, limit = 100 } = req.body;

      if (!targetNodeId || !type || !direction) {
        return res.status(400).json({
          success: false,
          error: 'targetNodeId, type, and direction are required'
        });
      }

      try {
        const orchestrator = req.app.locals.orchestrator;
        const db = orchestrator?.arango?.db;

        if (!db) {
          return res.status(500).json({ success: false, error: 'Database not available' });
        }

        // Query items of specific type
        const directionKeyword = direction === 'inbound' ? 'INBOUND' : 'OUTBOUND';
        const query = `
          FOR v, e, p IN 1..5 ${directionKeyword} @targetNodeId org_${orgId}_edges
            OPTIONS { bfs: true, uniqueVertices: 'global' }
            LET collectionName = SPLIT(v._id, '/')[0]
            FILTER collectionName LIKE @typePattern
            LIMIT @offset, @limit
            RETURN DISTINCT {
              _id: v._id,
              name: v.name || v.fullName || SPLIT(v._id, '/')[1],
              type: @type,
              depth: LENGTH(p.edges),
              edgeType: e.edgeType,
              refType: e.refType || e.edgeType,
              direction: @direction
            }
        `;

        const typePattern = `%_${type.toLowerCase()}%`;
        const cursor = await db.query(query, {
          targetNodeId,
          typePattern,
          type,
          direction,
          offset: Math.max(0, offset),
          limit: Math.min(500, Math.max(10, limit))
        });

        const items = await cursor.all();

        return res.json({
          success: true,
          items,
          pagination: {
            offset,
            limit,
            returned: items.length,
            hasMore: items.length === limit
          }
        });
      } catch (error) {
        logger.error('Drill-down query failed:', error);
        return res.status(500).json({
          success: false,
          error: error.message || 'Drill-down query failed'
        });
      }
    })
  );

  return router;
}
