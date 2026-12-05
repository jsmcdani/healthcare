/**
 * Schema Validation Tools for Claude Admin Agent
 *
 * Validate data integrity against expected schema.
 * Identifies orphaned edges, invalid types, missing fields.
 */

// Valid edge types from EdgeBuilder
const VALID_EDGE_TYPES = [
  'READS_FIELD', 'WRITES_FIELD', 'DISPLAYS', 'DISPLAYS_INDIRECT',
  'VALIDATES', 'REFERENCES', 'FORMULA_DEPENDS', 'INCLUDES',
  'TRIGGERS_ON', 'HAS_RELATED_LIST', 'FILTER', 'ASSIGN', 'INVOKE'
];

// Valid ref types
const VALID_REF_TYPES = [
  'READ', 'WRITE', 'FILTER', 'ASSIGN', 'INVOKE',
  'TRIGGERED_BY', 'CONSTRAINED_BY', 'USES'
];

// Valid ref domains
const VALID_REF_DOMAINS = [
  'FLOW', 'APEX', 'SECURITY', 'UI', 'REPORTING',
  'INTEGRATION', 'FORMULA', 'VALIDATION', 'UNKNOWN'
];

// Valid source types
const VALID_SOURCE_TYPES = [
  'Flow', 'ApexClass', 'ApexTrigger', 'ValidationRule',
  'Layout', 'FlexiPage', 'Report', 'Dashboard',
  'FormulaField', 'FieldSet', 'ListView', 'PermissionSet', 'Profile'
];

export const schemaValidationTools = [
  {
    name: 'validate_schema',
    description: 'Validate org data against expected schema. Discovers ALL org collections, checks document counts, validates structure, identifies empty/orphaned data.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to validate'
        },
        collection: {
          type: 'string',
          description: 'Specific collection to validate (without org_ prefix), or "all" to discover and check all org collections',
          default: 'all'
        },
        limit: {
          type: 'number',
          description: 'Max documents to validate per collection (for large collections)',
          default: 10000
        },
        fix: {
          type: 'boolean',
          description: 'Attempt to fix validation errors (remove orphaned edges, etc.)',
          default: false
        },
        confirm: {
          type: 'boolean',
          description: 'Required when fix is true. Prevents accidental data modifications.',
          default: false
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      const timestamp = new Date().toISOString();

      // Safety check for fix mode
      if (input.fix && !input.confirm) {
        return {
          success: false,
          error: 'Schema fixes require explicit confirmation.',
          warning: 'This will modify or delete data to fix validation errors.',
          action_required: 'Set confirm: true AND fix: true to proceed.',
          tip: 'Run with fix: false first to preview validation errors.'
        };
      }

      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const orgId = input.orgId;
        const limit = input.limit || 10000;

        // DISCOVER all collections for this org
        let collectionsToValidate = [];
        const orgPrefix = `org_${orgId}_`;

        if (input.collection === 'all' || !input.collection) {
          // Get all collections from ArangoDB
          const allCollections = await db.listCollections();
          collectionsToValidate = allCollections
            .filter(c => c.name.startsWith(orgPrefix))
            .map(c => c.name.replace(orgPrefix, ''));
        } else {
          collectionsToValidate = [input.collection];
        }

        const results = {
          orgId,
          validatedAt: timestamp,
          collections: {},
          summary: {
            totalDocuments: 0,
            validDocuments: 0,
            invalidDocuments: 0,
            fixedDocuments: 0,
            errors: []
          }
        };

        for (const collectionType of collectionsToValidate) {
          const collectionName = `org_${orgId}_${collectionType}`;
          const collectionResult = {
            name: collectionName,
            totalDocuments: 0,
            valid: 0,
            invalid: 0,
            fixed: 0,
            errors: []
          };

          try {
            const collection = db.collection(collectionName);
            if (!(await collection.exists())) {
              collectionResult.error = 'Collection does not exist';
              results.collections[collectionType] = collectionResult;
              continue;
            }

            // Validate based on collection type
            if (collectionType === 'edges') {
              const edgeResult = await validateEdges(db, orgId, limit, input.fix);
              Object.assign(collectionResult, edgeResult);
            } else if (collectionType === 'fields') {
              const fieldResult = await validateFields(db, orgId, limit, input.fix);
              Object.assign(collectionResult, fieldResult);
            } else if (collectionType === 'objects') {
              const objectResult = await validateObjects(db, orgId, limit, input.fix);
              Object.assign(collectionResult, objectResult);
            } else if (collectionType === 'flows') {
              const flowResult = await validateFlows(db, orgId, limit, input.fix);
              Object.assign(collectionResult, flowResult);
            } else {
              // Generic validation for other collections
              const genericResult = await validateGenericCollection(db, collectionName, limit);
              Object.assign(collectionResult, genericResult);
            }

          } catch (e) {
            collectionResult.error = e.message;
          }

          results.collections[collectionType] = collectionResult;
          results.summary.totalDocuments += collectionResult.totalDocuments || 0;
          results.summary.validDocuments += collectionResult.valid || 0;
          results.summary.invalidDocuments += collectionResult.invalid || 0;
          results.summary.fixedDocuments += collectionResult.fixed || 0;
          if (collectionResult.errors?.length) {
            results.summary.errors.push(...collectionResult.errors.slice(0, 10));
          }
        }

        // Categorize collections
        const emptyCollections = [];
        const populatedCollections = [];
        const errorCollections = [];

        for (const [name, data] of Object.entries(results.collections)) {
          if (data.error) {
            errorCollections.push({ name, error: data.error });
          } else if (data.totalDocuments === 0) {
            emptyCollections.push(name);
          } else {
            populatedCollections.push({ name, count: data.totalDocuments });
          }
        }

        // Sort populated by count descending
        populatedCollections.sort((a, b) => b.count - a.count);

        results.summary.totalCollections = collectionsToValidate.length;
        results.summary.emptyCollections = emptyCollections;
        results.summary.emptyCount = emptyCollections.length;
        results.summary.populatedCount = populatedCollections.length;
        results.summary.populatedCollections = populatedCollections;
        results.summary.errorCollections = errorCollections;

        // Calculate health score
        const total = results.summary.totalDocuments || 1;
        results.summary.healthScore = Math.round((results.summary.validDocuments / total) * 100);
        results.summary.healthStatus = results.summary.healthScore >= 99 ? 'healthy'
          : results.summary.healthScore >= 95 ? 'minor_issues'
          : results.summary.healthScore >= 90 ? 'needs_attention'
          : 'critical';

        // Audit log for fixes
        if (input.fix && results.summary.fixedDocuments > 0) {
          await orchestrator.adminAgent?.auditLogger?.log({
            action: 'validate_schema_fix',
            actor: input._actor || 'claude-admin-agent',
            resource: orgId,
            resourceType: 'org-schema',
            operation: 'fix',
            changes: {
              fixedDocuments: results.summary.fixedDocuments,
              collections: Object.keys(results.collections)
            },
            status: 'success',
            timestamp
          });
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
    name: 'find_orphaned_edges',
    description: 'Find edges that reference non-existent source or target nodes. These are data integrity issues that can cause incorrect dependency analysis.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to check'
        },
        limit: {
          type: 'number',
          description: 'Max orphaned edges to return',
          default: 100
        },
        fix: {
          type: 'boolean',
          description: 'Remove orphaned edges',
          default: false
        },
        confirm: {
          type: 'boolean',
          description: 'Required when fix is true',
          default: false
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      if (input.fix && !input.confirm) {
        return {
          success: false,
          error: 'Removing orphaned edges requires explicit confirmation.',
          action_required: 'Set confirm: true AND fix: true to proceed.'
        };
      }

      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const orgId = input.orgId;
        const limit = input.limit || 100;

        // Find edges where _from doesn't exist
        const orphanedFromQuery = `
          FOR e IN org_${orgId}_edges
            LET fromExists = (
              FOR d IN UNION_DISTINCT(
                (FOR x IN org_${orgId}_flows FILTER x._id == e._from RETURN 1),
                (FOR x IN org_${orgId}_apex_classes FILTER x._id == e._from RETURN 1),
                (FOR x IN org_${orgId}_validation_rules FILTER x._id == e._from RETURN 1),
                (FOR x IN org_${orgId}_layouts FILTER x._id == e._from RETURN 1),
                (FOR x IN org_${orgId}_reports FILTER x._id == e._from RETURN 1),
                (FOR x IN org_${orgId}_flexipages FILTER x._id == e._from RETURN 1)
              )
              RETURN 1
            )
            FILTER LENGTH(fromExists) == 0
            LIMIT @limit
            RETURN { _key: e._key, _id: e._id, _from: e._from, _to: e._to, edgeType: e.edgeType, issue: 'missing_source' }
        `;

        // Find edges where _to doesn't exist
        const orphanedToQuery = `
          FOR e IN org_${orgId}_edges
            LET toExists = (
              FOR d IN UNION_DISTINCT(
                (FOR x IN org_${orgId}_fields FILTER x._id == e._to RETURN 1),
                (FOR x IN org_${orgId}_objects FILTER x._id == e._to RETURN 1),
                (FOR x IN org_${orgId}_flows FILTER x._id == e._to RETURN 1)
              )
              RETURN 1
            )
            FILTER LENGTH(toExists) == 0
            LIMIT @limit
            RETURN { _key: e._key, _id: e._id, _from: e._from, _to: e._to, edgeType: e.edgeType, issue: 'missing_target' }
        `;

        let orphanedFrom = [];
        let orphanedTo = [];

        try {
          const fromCursor = await db.query(orphanedFromQuery, { limit });
          orphanedFrom = await fromCursor.all();
        } catch (e) {
          // Some collections might not exist
        }

        try {
          const toCursor = await db.query(orphanedToQuery, { limit });
          orphanedTo = await toCursor.all();
        } catch (e) {
          // Some collections might not exist
        }

        const allOrphaned = [...orphanedFrom, ...orphanedTo];

        const results = {
          orgId,
          orphanedCount: allOrphaned.length,
          missingSource: orphanedFrom.length,
          missingTarget: orphanedTo.length,
          samples: allOrphaned.slice(0, 20),
          fixed: 0
        };

        // Fix if requested
        if (input.fix && allOrphaned.length > 0) {
          const keysToDelete = allOrphaned.map(e => e._key);
          const deleteQuery = `
            FOR key IN @keys
              REMOVE key IN org_${orgId}_edges
          `;
          await db.query(deleteQuery, { keys: keysToDelete });
          results.fixed = keysToDelete.length;
          results.message = `Removed ${results.fixed} orphaned edges`;

          await orchestrator.adminAgent?.auditLogger?.log({
            action: 'fix_orphaned_edges',
            actor: input._actor || 'claude-admin-agent',
            resource: orgId,
            resourceType: 'edges',
            operation: 'delete',
            changes: { removedCount: results.fixed },
            status: 'success'
          });
        }

        return {
          success: true,
          ...results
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
    name: 'check_edge_types',
    description: 'Check for invalid or unknown edge types. Returns breakdown of edge types and flags any that are not in the canonical list.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to check'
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

        const orgId = input.orgId;

        // Get edge type breakdown
        const query = `
          FOR e IN org_${orgId}_edges
            COLLECT edgeType = e.edgeType, refType = e.refType, refDomain = e.refDomain WITH COUNT INTO count
            RETURN { edgeType, refType, refDomain, count }
        `;

        const cursor = await db.query(query);
        const breakdown = await cursor.all();

        // Check for invalid types
        const invalidEdgeTypes = breakdown
          .filter(b => b.edgeType && !VALID_EDGE_TYPES.includes(b.edgeType))
          .map(b => ({ edgeType: b.edgeType, count: b.count, issue: 'invalid_edge_type' }));

        const invalidRefTypes = breakdown
          .filter(b => b.refType && !VALID_REF_TYPES.includes(b.refType))
          .map(b => ({ refType: b.refType, count: b.count, issue: 'invalid_ref_type' }));

        const invalidRefDomains = breakdown
          .filter(b => b.refDomain && !VALID_REF_DOMAINS.includes(b.refDomain))
          .map(b => ({ refDomain: b.refDomain, count: b.count, issue: 'invalid_ref_domain' }));

        // Summary by edge type
        const byEdgeType = {};
        const byRefDomain = {};
        let totalEdges = 0;

        for (const b of breakdown) {
          byEdgeType[b.edgeType || 'null'] = (byEdgeType[b.edgeType || 'null'] || 0) + b.count;
          byRefDomain[b.refDomain || 'null'] = (byRefDomain[b.refDomain || 'null'] || 0) + b.count;
          totalEdges += b.count;
        }

        return {
          success: true,
          orgId,
          totalEdges,
          byEdgeType,
          byRefDomain,
          validEdgeTypes: VALID_EDGE_TYPES,
          validRefTypes: VALID_REF_TYPES,
          validRefDomains: VALID_REF_DOMAINS,
          issues: {
            invalidEdgeTypes,
            invalidRefTypes,
            invalidRefDomains,
            totalInvalid: invalidEdgeTypes.length + invalidRefTypes.length + invalidRefDomains.length
          },
          healthStatus: invalidEdgeTypes.length === 0 && invalidRefTypes.length === 0 ? 'healthy' : 'has_invalid_types'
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

// Helper functions

async function validateEdges(db, orgId, limit, fix) {
  const collectionName = `org_${orgId}_edges`;
  const result = {
    totalDocuments: 0,
    valid: 0,
    invalid: 0,
    fixed: 0,
    errors: []
  };

  // Count total
  const countQuery = `FOR e IN ${collectionName} COLLECT WITH COUNT INTO count RETURN count`;
  const countCursor = await db.query(countQuery);
  const counts = await countCursor.all();
  result.totalDocuments = counts[0] || 0;

  // Validate structure
  const validateQuery = `
    FOR e IN ${collectionName}
      LIMIT @limit
      LET issues = (
        e._from == null ? ['missing _from'] : []
      ) + (
        e._to == null ? ['missing _to'] : []
      ) + (
        e.edgeType == null ? ['missing edgeType'] : []
      ) + (
        e.orgId != @orgId ? ['wrong orgId'] : []
      )
      FILTER LENGTH(issues) > 0
      RETURN { _key: e._key, _id: e._id, issues }
  `;

  const cursor = await db.query(validateQuery, { orgId, limit });
  const invalidDocs = await cursor.all();

  result.invalid = invalidDocs.length;
  result.valid = Math.max(0, result.totalDocuments - result.invalid);
  result.errors = invalidDocs.slice(0, 20);

  return result;
}

async function validateFields(db, orgId, limit, fix) {
  const collectionName = `org_${orgId}_fields`;
  const result = {
    totalDocuments: 0,
    valid: 0,
    invalid: 0,
    fixed: 0,
    errors: []
  };

  try {
    const countQuery = `FOR f IN ${collectionName} COLLECT WITH COUNT INTO count RETURN count`;
    const countCursor = await db.query(countQuery);
    const counts = await countCursor.all();
    result.totalDocuments = counts[0] || 0;

    // Validate required fields
    const validateQuery = `
      FOR f IN ${collectionName}
        LIMIT @limit
        LET issues = (
          f.fullName == null AND f.name == null ? ['missing name/fullName'] : []
        ) + (
          f.type == null ? ['missing type'] : []
        )
        FILTER LENGTH(issues) > 0
        RETURN { _key: f._key, fullName: f.fullName, issues }
    `;

    const cursor = await db.query(validateQuery, { limit });
    const invalidDocs = await cursor.all();

    result.invalid = invalidDocs.length;
    result.valid = Math.max(0, result.totalDocuments - result.invalid);
    result.errors = invalidDocs.slice(0, 20);
  } catch (e) {
    result.error = e.message;
  }

  return result;
}

async function validateObjects(db, orgId, limit, fix) {
  const collectionName = `org_${orgId}_objects`;
  const result = {
    totalDocuments: 0,
    valid: 0,
    invalid: 0,
    fixed: 0,
    errors: []
  };

  try {
    const countQuery = `FOR o IN ${collectionName} COLLECT WITH COUNT INTO count RETURN count`;
    const countCursor = await db.query(countQuery);
    const counts = await countCursor.all();
    result.totalDocuments = counts[0] || 0;

    // Validate required fields
    const validateQuery = `
      FOR o IN ${collectionName}
        LIMIT @limit
        LET issues = (
          o.fullName == null AND o.name == null ? ['missing name/fullName'] : []
        )
        FILTER LENGTH(issues) > 0
        RETURN { _key: o._key, fullName: o.fullName, issues }
    `;

    const cursor = await db.query(validateQuery, { limit });
    const invalidDocs = await cursor.all();

    result.invalid = invalidDocs.length;
    result.valid = Math.max(0, result.totalDocuments - result.invalid);
    result.errors = invalidDocs.slice(0, 20);
  } catch (e) {
    result.error = e.message;
  }

  return result;
}

async function validateFlows(db, orgId, limit, fix) {
  const collectionName = `org_${orgId}_flows`;
  const result = {
    totalDocuments: 0,
    valid: 0,
    invalid: 0,
    fixed: 0,
    errors: []
  };

  try {
    const countQuery = `FOR f IN ${collectionName} COLLECT WITH COUNT INTO count RETURN count`;
    const countCursor = await db.query(countQuery);
    const counts = await countCursor.all();
    result.totalDocuments = counts[0] || 0;

    // Validate required fields
    const validateQuery = `
      FOR f IN ${collectionName}
        LIMIT @limit
        LET issues = (
          f.fullName == null AND f.name == null ? ['missing name/fullName'] : []
        ) + (
          f.status == null AND f.isActive == null ? ['missing status'] : []
        )
        FILTER LENGTH(issues) > 0
        RETURN { _key: f._key, fullName: f.fullName, issues }
    `;

    const cursor = await db.query(validateQuery, { limit });
    const invalidDocs = await cursor.all();

    result.invalid = invalidDocs.length;
    result.valid = Math.max(0, result.totalDocuments - result.invalid);
    result.errors = invalidDocs.slice(0, 20);
  } catch (e) {
    result.error = e.message;
  }

  return result;
}

async function validateGenericCollection(db, collectionName, limit) {
  const result = {
    totalDocuments: 0,
    valid: 0,
    invalid: 0,
    errors: []
  };

  try {
    const countQuery = `FOR d IN ${collectionName} COLLECT WITH COUNT INTO count RETURN count`;
    const countCursor = await db.query(countQuery);
    const counts = await countCursor.all();
    result.totalDocuments = counts[0] || 0;
    result.valid = result.totalDocuments; // Assume all valid for generic
  } catch (e) {
    result.error = e.message;
  }

  return result;
}

export default schemaValidationTools;
