/**
 * EdgeBuilder - Creates graph edges from metadata field references
 *
 * SCHEMA CONTRACT (see schemaDed4 CLaudette):
 *
 * refType (edge semantic):
 * - READ: Automation/UI reads a field
 * - WRITE: Automation writes to a field
 * - FILTER: SOQL WHERE, Flow filters, report filters
 * - ASSIGN: Sets a field value
 * - INVOKE: Calls Apex action, subflow, invocable
 * - TRIGGERED_BY: Record-triggered flow, trigger
 * - CONSTRAINED_BY: Validation rules, required fields
 * - USES: Generic fallback
 *
 * refDomain (where the reference comes from):
 * - FLOW, APEX, SECURITY, UI, REPORTING, INTEGRATION, FORMULA, VALIDATION
 *
 * Edge Direction Convention:
 * - _from = consumer (the thing that references)
 * - _to = referenced (the thing being referenced)
 * - INBOUND to X = "what depends on X" (downstream)
 * - OUTBOUND from X = "what X depends on" (upstream)
 */
export class EdgeBuilder {
  constructor(orchestrator, logger) {
    this.orchestrator = orchestrator;
    this.logger = logger;
  }

  // Canonical refType mapping (semantic meaning)
  static REF_TYPES = {
    READ: 'READ',
    WRITE: 'WRITE',
    FILTER: 'FILTER',
    ASSIGN: 'ASSIGN',
    INVOKE: 'INVOKE',
    TRIGGERED_BY: 'TRIGGERED_BY',
    CONSTRAINED_BY: 'CONSTRAINED_BY',
    USES: 'USES'
  };

  // refDomain mapping by source type
  static REF_DOMAINS = {
    Flow: 'FLOW',
    ApexClass: 'APEX',
    ApexTrigger: 'APEX',
    ValidationRule: 'VALIDATION',
    Layout: 'UI',
    FlexiPage: 'UI',
    Report: 'REPORTING',
    Dashboard: 'REPORTING',
    FormulaField: 'FORMULA',
    PermissionSet: 'SECURITY',
    Profile: 'SECURITY',
    EmailTemplate: 'INTEGRATION',
    WorkflowRule: 'FLOW',
    FieldSet: 'UI',
    ListView: 'UI'
  };

  // Edge type mapping by source type - matches app recipe queries
  static EDGE_TYPES = {
    Flow: 'READS_FIELD',       // Flow reads fields
    ApexClass: 'REFERENCES',   // Apex references fields/objects
    ApexTrigger: 'REFERENCES', // Trigger references fields/objects
    ValidationRule: 'VALIDATES', // Validation rule validates on fields
    Layout: 'DISPLAYS',        // Layout displays fields
    FlexiPage: 'DISPLAYS',     // FlexiPage displays fields
    Report: 'DISPLAYS',        // Report displays fields
    Dashboard: 'DISPLAYS',     // Dashboard displays fields
    FormulaField: 'FORMULA_DEPENDS', // Formula depends on fields
    FieldSet: 'INCLUDES',      // FieldSet includes fields
    ListView: 'DISPLAYS'       // ListView displays/filters fields
  };

  // Collection mapping by source type
  static COLLECTIONS = {
    Flow: 'flows',
    ApexClass: 'apex_classes',
    ApexTrigger: 'apex_triggers',
    ValidationRule: 'validation_rules',
    Layout: 'layouts',
    FlexiPage: 'flexipages',
    Report: 'reports',
    Dashboard: 'dashboards',
    FormulaField: 'formula_fields',
    FieldSet: 'field_sets',
    ListView: 'list_views'
  };

  /**
   * Ensure edge collection exists
   */
  async ensureEdgeCollection(orgId) {
    const db = this.orchestrator.arango?.db;
    if (!db) return null;

    const collectionName = `org_${orgId}_edges`;
    try {
      const collection = db.collection(collectionName);
      if (!(await collection.exists())) {
        await db.createEdgeCollection(collectionName);
        this.logger.info(`[EdgeBuilder] Created edge collection: ${collectionName}`);
      }
      return collection;
    } catch (error) {
      this.logger.error(`[EdgeBuilder] Collection error:`, error.message);
      return null;
    }
  }

  /**
   * Build edges from collector results
   */
  async buildEdges(orgId, sourceType, items, snapshotId) {
    const collection = await this.ensureEdgeCollection(orgId);
    if (!collection) return { created: 0, errors: 0 };

    const edges = [];

    for (const item of items) {
      const sourceId = this.buildNodeId(orgId, sourceType, item);

      // TRIGGERS_ON edge for Flows and ApexTriggers (when they fire on object changes)
      if (item.triggerObject) {
        edges.push(this.createEdge(
          sourceId,
          `org_${orgId}_objects/${item.triggerObject}`,
          'TRIGGERS_ON',  // Matches app recipe queries
          orgId, snapshotId, sourceType, item, item.triggerObject,
          { evidenceSource: 'metadata', parser: `${sourceType.toLowerCase()}-trigger-parser` }
        ));
      }

      // Categorized edges for Flows (reads vs writes)
      if (sourceType === 'Flow') {
        // READS_FIELD edges for fields the flow reads
        this.addFieldEdges(edges, sourceId, item.readsFields, 'READS_FIELD', orgId, snapshotId, sourceType, item);
        // WRITES_FIELD edges for fields the flow writes
        this.addFieldEdges(edges, sourceId, item.writesFields, 'WRITES_FIELD', orgId, snapshotId, sourceType, item);
        // FILTER edges for fields used in conditions/decisions
        if (item.filterFields?.length) {
          this.addFieldEdges(edges, sourceId, item.filterFields, 'FILTER', orgId, snapshotId, sourceType, item);
        }
        // ASSIGN edges for fields assigned values
        if (item.assignFields?.length) {
          this.addFieldEdges(edges, sourceId, item.assignFields, 'ASSIGN', orgId, snapshotId, sourceType, item);
        }
        // INVOKE edges for subflows/actions called
        if (item.invokes?.length) {
          for (const invoke of item.invokes) {
            edges.push(this.createEdge(
              sourceId,
              `org_${orgId}_flows/${invoke.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
              'INVOKE',
              orgId, snapshotId, sourceType, item, invoke,
              { evidenceSource: 'flow-xml', parser: 'flow-action-parser' }
            ));
          }
        }
      } else if (sourceType === 'Layout') {
        // Layout edges - DIRECT field references (fields placed on the layout)
        const edgeType = EdgeBuilder.EDGE_TYPES[sourceType] || 'DISPLAYS';
        const fieldRefs = item.fieldReferences || item.fieldNames || [];
        this.addFieldEdges(edges, sourceId, fieldRefs, edgeType, orgId, snapshotId, sourceType, item);

        // INDIRECT field dependencies through related lists
        // If Account layout has Case related list showing Case.Reason,
        // then Case.Reason change affects Account layout (INDIRECT dependency)
        if (item.relatedObjects?.length) {
          for (const relObj of item.relatedObjects) {
            // Create HAS_RELATED_LIST edge: Layout -> Object
            edges.push(this.createEdge(
              sourceId,
              `org_${orgId}_objects/${relObj.objectName}`,
              'HAS_RELATED_LIST',
              orgId, snapshotId, sourceType, item, relObj.objectName,
              {
                evidenceSource: 'layout-metadata',
                parser: 'layout-collector',
                isIndirect: false
              }
            ));

            // Create INDIRECT DISPLAYS edges for fields shown in the related list
            // These are critical for proper dependency analysis
            if (relObj.fields?.length) {
              for (const fieldRef of relObj.fields) {
                const { objectName, fieldName } = this.parseFieldRef(fieldRef, { objectName: relObj.objectName });
                if (fieldName) {
                  const targetId = `org_${orgId}_fields/${objectName}.${fieldName}`;
                  edges.push(this.createEdge(
                    sourceId,
                    targetId,
                    'DISPLAYS_INDIRECT',
                    orgId, snapshotId, sourceType, item, fieldRef,
                    {
                      evidenceSource: 'related-list',
                      parser: 'layout-collector',
                      isIndirect: true,
                      via: relObj.relatedListName
                    }
                  ));
                }
              }
            }
          }
        }
      } else {
        // Standard edges for other types
        const edgeType = EdgeBuilder.EDGE_TYPES[sourceType] || 'USES';
        const fieldRefs = item.fieldReferences || item.fieldNames || [];
        this.addFieldEdges(edges, sourceId, fieldRefs, edgeType, orgId, snapshotId, sourceType, item);
      }
    }

    // Bulk insert
    const { created, errors } = await this.bulkInsert(collection, edges, sourceType);
    return { created, errors };
  }

  /**
   * Add field edges to array
   */
  addFieldEdges(edges, sourceId, fieldRefs, edgeType, orgId, snapshotId, sourceType, item) {
    if (!fieldRefs?.length) return;

    for (const fieldRef of fieldRefs) {
      const { objectName, fieldName } = this.parseFieldRef(fieldRef, item);
      if (fieldName) {
        // Field document IDs use Object.FieldName format (dot separator)
        const targetId = `org_${orgId}_fields/${objectName}.${fieldName}`;
        edges.push(this.createEdge(sourceId, targetId, edgeType, orgId, snapshotId, sourceType, item, fieldRef));
      }
    }
  }

  /**
   * Create edge object with full schema contract
   *
   * Schema fields:
   * - refType: READ, WRITE, FILTER, ASSIGN, INVOKE, TRIGGERED_BY, CONSTRAINED_BY, USES
   * - refDomain: FLOW, APEX, SECURITY, UI, REPORTING, INTEGRATION, FORMULA, VALIDATION
   * - evidence: { source, parser, path, snippet }
   * - semantics: { accessMode, fieldLevel, crud, isIndirect }
   */
  createEdge(sourceId, targetId, edgeType, orgId, snapshotId, sourceType, item, targetRef, options = {}) {
    const fromKey = sourceId.split('/').pop();
    const toKey = targetId.split('/').pop();

    // Determine refDomain from source type
    const refDomain = EdgeBuilder.REF_DOMAINS[sourceType] || 'UNKNOWN';

    // Determine access mode from edge type
    const accessMode = edgeType === 'WRITE' || edgeType === 'ASSIGN' ? 'write' : 'read';

    // Build evidence object for provenance tracking
    const evidence = {
      source: options.evidenceSource || 'metadata',
      parser: options.parser || `${sourceType.toLowerCase()}-collector`,
      path: options.path || item.fullName || item.name || null,
      snippet: options.snippet || null
    };

    // Build semantics object
    const semantics = {
      accessMode,
      fieldLevel: targetRef?.includes('.') || targetId.includes('_fields/'),
      crud: accessMode === 'write' ? ['C', 'U'] : ['R'],
      isIndirect: options.isIndirect || false,
      via: options.via || null
    };

    return {
      _from: sourceId,
      _to: targetId,
      _key: `${fromKey}_${edgeType}_${toKey}`.substring(0, 254),
      orgId,
      snapshotId,

      // New schema fields
      refType: edgeType,           // Canonical: READ, WRITE, FILTER, etc.
      refDomain,                    // FLOW, APEX, UI, REPORTING, etc.
      edgeType,                     // Keep for backwards compatibility

      // Source metadata
      sourceType,
      sourceName: item.fullName || item.name,
      targetField: targetRef,

      // Provenance & semantics (new)
      evidence,
      semantics,
      confidence: options.confidence || 1.0,

      // Timestamps
      createdAt: new Date().toISOString()
    };
  }

  /**
   * Build node ID for source metadata
   */
  buildNodeId(orgId, sourceType, item) {
    const collection = EdgeBuilder.COLLECTIONS[sourceType] || `${sourceType.toLowerCase()}s`;
    const key = (item.Id || item.fullName || item.name || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    return `org_${orgId}_${collection}/${key}`;
  }

  /**
   * Parse "Object.Field" reference
   */
  parseFieldRef(fieldRef, item) {
    if (!fieldRef) return { objectName: null, fieldName: null };

    if (fieldRef.includes('.')) {
      const [obj, ...rest] = fieldRef.split('.');
      return { objectName: obj, fieldName: rest.join('.') };
    }

    return {
      objectName: item.objectName || 'Unknown',
      fieldName: fieldRef
    };
  }

  /**
   * Bulk insert edges with fallback
   */
  async bulkInsert(collection, edges, sourceType) {
    if (!edges.length) return { created: 0, errors: 0 };

    let created = 0, errors = 0;
    const BATCH = 500;

    for (let i = 0; i < edges.length; i += BATCH) {
      const batch = edges.slice(i, i + BATCH);
      try {
        const result = await collection.import(batch, { onDuplicate: 'update', complete: true });
        created += (result.created || 0) + (result.updated || 0);
      } catch {
        // Fallback to individual inserts
        for (const edge of batch) {
          try {
            await collection.save(edge, { overwriteMode: 'update' });
            created++;
          } catch { errors++; }
        }
      }
    }

    this.logger.info(`[EdgeBuilder] ${sourceType}: ${created} edges (${errors} errors)`);
    return { created, errors };
  }
}
