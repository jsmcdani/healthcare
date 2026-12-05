/**
 * ObjectGraphIngestionService - Creates object and field vertices + relationship edges
 *
 * SCHEMA CONTRACT (see schemaDed4 CLaudette):
 *
 * This service creates TWO types of edges:
 *
 * 1. CONTAINMENT edges (org_{orgId}_contains) - Structural hierarchy
 *    - Field BELONGS_TO Object
 *    - Flow contains Element (future)
 *    - Object contains Field (inverse)
 *    These are NOT dependencies - they're structural facts.
 *
 * 2. RELATIONSHIP edges (org_{orgId}_edges) - Dependencies
 *    - LOOKUP: Object → Object (via lookup field)
 *    - MASTER_DETAIL: Object → Object (via master-detail)
 *    These ARE dependencies - one object depends on another.
 *
 * Edge Direction Convention:
 * - _from = consumer/child
 * - _to = referenced/parent
 * - INBOUND to X = "what references X"
 * - OUTBOUND from X = "what X references"
 *
 * Indexes per schema:
 * - (orgId, snapshotId, edgeType) for filtered traversals
 * - Vertex-centric: (_to + edgeType), (_from + edgeType)
 */

import { Logger } from '../utils/logger.js';

export class ObjectGraphIngestionService {
  constructor(orchestrator, config = {}) {
    this.logger = new Logger('ObjectGraphIngestionService');
    this.orchestrator = orchestrator;
    this.config = config;
    this.initialized = false;
  }

  /**
   * Database accessor - uses batch pool for ingestion to avoid starving user ops
   */
  get db() {
    return this.orchestrator.batchDb || this.orchestrator.arango?.db;
  }

  async initialize() {
    this.logger.info('Initializing ObjectGraphIngestionService');
    if (this.orchestrator.batchDb) {
      this.logger.info('Using batch connection pool for graph ingestion');
    }
    this.initialized = true;
    return { success: true };
  }

  /**
   * Ingest all objects, fields, and relationships for an org
   */
  async ingestObjectGraph(orgId) {
    this.logger.info(`[ObjectGraph] Starting ingestion for org ${orgId}`);

    const stats = {
      objects: { created: 0, errors: 0 },
      fields: { created: 0, errors: 0 },
      belongsToEdges: { created: 0, errors: 0 },
      relationshipEdges: { created: 0, errors: 0 }
    };

    try {
      // Get Salesforce connection
      const sf = await this.getSalesforceConnection(orgId);
      if (!sf) {
        throw new Error('Salesforce connection not available');
      }

      // Get list of all objects
      const describeGlobal = await sf.describeGlobal();
      const allObjects = describeGlobal.sobjects || [];

      this.logger.info(`[ObjectGraph] Found ${allObjects.length} objects to process`);

      // Ensure collections exist
      await this.ensureCollections(orgId);

      // Process each object
      for (const objInfo of allObjects) {
        if (!objInfo.queryable) continue; // Skip non-queryable objects

        try {
          const result = await this.processObject(orgId, sf, objInfo.name);
          stats.objects.created += result.objectCreated ? 1 : 0;
          stats.fields.created += result.fieldsCreated;
          stats.belongsToEdges.created += result.belongsToEdges;
          stats.relationshipEdges.created += result.relationshipEdges;
        } catch (objError) {
          this.logger.warn(`[ObjectGraph] Error processing ${objInfo.name}: ${objError.message}`);
          stats.objects.errors++;
        }
      }

      this.logger.info(`[ObjectGraph] Completed: ${JSON.stringify(stats)}`);
      return { success: true, stats };
    } catch (error) {
      this.logger.error(`[ObjectGraph] Ingestion failed: ${error.message}`);
      return { success: false, error: error.message, stats };
    }
  }

  /**
   * Process a single object - create vertex, fields, and edges
   */
  async processObject(orgId, sf, objectName) {
    const result = {
      objectCreated: false,
      fieldsCreated: 0,
      belongsToEdges: 0,
      relationshipEdges: 0
    };

    try {
      // Get full describe for this object
      const describe = await sf.describe(objectName);

      // 1. Create object vertex
      await this.createObjectVertex(orgId, describe);
      result.objectCreated = true;

      // 2. Create field vertices and BELONGS_TO edges
      for (const field of describe.fields || []) {
        try {
          await this.createFieldVertex(orgId, objectName, field);
          result.fieldsCreated++;

          await this.createBelongsToEdge(orgId, objectName, field.name);
          result.belongsToEdges++;
        } catch (fieldError) {
          // Continue on field errors
        }
      }

      // 3. Create relationship edges (LOOKUP, MASTER_DETAIL)
      for (const field of describe.fields || []) {
        if (field.type === 'reference' && field.referenceTo?.length > 0) {
          for (const refTo of field.referenceTo) {
            try {
              const relType = field.relationshipOrder === 0 ? 'MASTER_DETAIL' : 'LOOKUP';
              await this.createRelationshipEdge(orgId, objectName, refTo, field, relType);
              result.relationshipEdges++;
            } catch (relError) {
              // Continue on relationship errors
            }
          }
        }
      }

      return result;
    } catch (error) {
      this.logger.warn(`[ObjectGraph] Describe failed for ${objectName}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Create object vertex document
   */
  async createObjectVertex(orgId, describe) {
    const db = this.db;
    if (!db) return;

    const collectionName = `org_${orgId}_objects`;
    const collection = db.collection(collectionName);

    const doc = {
      _key: describe.name,
      name: describe.name,
      label: describe.label,
      labelPlural: describe.labelPlural,
      type: describe.custom ? 'CustomObject' : 'StandardObject',
      apiName: describe.name,
      keyPrefix: describe.keyPrefix,
      isCustom: describe.custom || false,
      isQueryable: describe.queryable || false,
      isSearchable: describe.searchable || false,
      isCreatable: describe.createable || false,
      isUpdateable: describe.updateable || false,
      isDeletable: describe.deletable || false,
      fieldCount: describe.fields?.length || 0,
      recordTypeCount: describe.recordTypeInfos?.length || 0,
      childRelationships: describe.childRelationships?.length || 0,
      updatedAt: new Date().toISOString()
    };

    try {
      await collection.save(doc, { overwriteMode: 'update' });
    } catch (error) {
      if (!error.message.includes('unique constraint')) {
        throw error;
      }
    }
  }

  /**
   * Create field vertex document
   */
  async createFieldVertex(orgId, objectName, field) {
    const db = this.db;
    if (!db) return;

    const collectionName = `org_${orgId}_fields`;
    const collection = db.collection(collectionName);

    // Field keys use Object.FieldName format (dot separator)
    const fieldKey = `${objectName}.${field.name}`;

    const doc = {
      _key: fieldKey,
      name: field.name,
      label: field.label,
      objectName: objectName,
      fullName: `${objectName}.${field.name}`,
      type: field.type,
      soapType: field.soapType,
      length: field.length || null,
      precision: field.precision || null,
      scale: field.scale || null,
      isCustom: field.custom || false,
      isRequired: !field.nillable,
      isUnique: field.unique || false,
      isExternalId: field.externalId || false,
      isFormula: field.calculated || false,
      formulaExpression: field.calculatedFormula || null,
      defaultValue: field.defaultValue,
      picklistValues: field.picklistValues?.map(p => p.value) || null,
      referenceTo: field.referenceTo || null,
      relationshipName: field.relationshipName || null,
      inlineHelpText: field.inlineHelpText || null,
      updatedAt: new Date().toISOString()
    };

    try {
      await collection.save(doc, { overwriteMode: 'update' });
    } catch (error) {
      if (!error.message.includes('unique constraint')) {
        throw error;
      }
    }
  }

  /**
   * Create BELONGS_TO edge (Field → Object) in CONTAINMENT collection
   *
   * SCHEMA CONTRACT:
   * - Goes in org_{orgId}_contains (NOT org_{orgId}_edges)
   * - relation: 'BELONGS_TO' (field belongs to object)
   * - This is structural containment, NOT a dependency
   */
  async createBelongsToEdge(orgId, objectName, fieldName) {
    const db = this.db;
    if (!db) return;

    // Use CONTAINMENT collection, not dependency collection
    const collectionName = `org_${orgId}_contains`;
    const collection = db.collection(collectionName);

    // Field keys use Object.FieldName format (dot separator)
    const fieldKey = `${objectName}.${fieldName}`;
    const edgeKey = `${fieldKey}_BELONGS_TO_${objectName}`.replace(/\./g, '_').substring(0, 254);

    const edge = {
      _key: edgeKey,
      _from: `org_${orgId}_fields/${fieldKey}`,
      _to: `org_${orgId}_objects/${objectName}`,
      orgId,

      // Containment semantics
      relation: 'BELONGS_TO',       // Canonical containment relation
      edgeType: 'BELONGS_TO',       // Legacy compatibility

      // Metadata
      sourceType: 'Field',
      sourceName: `${objectName}.${fieldName}`,
      targetType: 'Object',
      targetName: objectName,

      createdAt: new Date().toISOString()
    };

    try {
      await collection.save(edge, { overwriteMode: 'update' });
    } catch (error) {
      if (!error.message.includes('unique constraint')) {
        throw error;
      }
    }
  }

  /**
   * Create relationship edge (Object → Object via LOOKUP or MASTER_DETAIL)
   *
   * SCHEMA CONTRACT:
   * - Goes in org_{orgId}_edges (dependency collection)
   * - refType: LOOKUP or MASTER_DETAIL
   * - refDomain: SCHEMA (structural relationship)
   * - This IS a dependency - fromObject depends on toObject existing
   */
  async createRelationshipEdge(orgId, fromObject, toObject, field, relationType) {
    const db = this.db;
    if (!db) return;

    const collectionName = `org_${orgId}_edges`;
    const collection = db.collection(collectionName);

    const edgeKey = `${fromObject}_${relationType}_${toObject}_${field.name}`.substring(0, 254);

    const edge = {
      _key: edgeKey,
      _from: `org_${orgId}_objects/${fromObject}`,
      _to: `org_${orgId}_objects/${toObject}`,
      orgId,

      // New schema fields
      refType: relationType,           // LOOKUP or MASTER_DETAIL
      refDomain: 'SCHEMA',             // Structural relationship
      edgeType: relationType,          // Legacy compatibility

      // Source/target metadata
      sourceType: 'Object',
      sourceName: fromObject,
      targetType: 'Object',
      targetName: toObject,

      // Field metadata
      fieldName: field.name,
      fieldLabel: field.label,
      relationshipName: field.relationshipName,

      // Semantics
      semantics: {
        accessMode: 'read',
        fieldLevel: false,
        crud: ['R'],
        isIndirect: false,
        isCascadeDelete: field.cascadeDelete || false,
        isRestrictedDelete: field.restrictedDelete || false
      },

      // Evidence
      evidence: {
        source: 'describe',
        parser: 'object-describe',
        path: `${fromObject}.${field.name}`,
        snippet: null
      },

      confidence: 1.0,
      createdAt: new Date().toISOString()
    };

    try {
      await collection.save(edge, { overwriteMode: 'update' });
    } catch (error) {
      if (!error.message.includes('unique constraint')) {
        throw error;
      }
    }
  }

  /**
   * Ensure required collections exist with optimized indexes
   *
   * SCHEMA CONTRACT:
   * - org_{orgId}_objects: Vertex collection for SObjects
   * - org_{orgId}_fields: Vertex collection for Fields
   * - org_{orgId}_edges: Edge collection for DEPENDENCIES (READ, WRITE, LOOKUP, etc.)
   * - org_{orgId}_contains: Edge collection for CONTAINMENT (BELONGS_TO, CONTAINS)
   *
   * See: https://docs.arangodb.com/3.11/develop/operational-factors/
   */
  async ensureCollections(orgId) {
    const db = this.db;
    if (!db) return;

    const collections = [
      { name: `org_${orgId}_objects`, type: 'document' },
      { name: `org_${orgId}_fields`, type: 'document' },
      { name: `org_${orgId}_edges`, type: 'edge' },       // Dependencies (READ, WRITE, LOOKUP, etc.)
      { name: `org_${orgId}_contains`, type: 'edge' }     // Containment (BELONGS_TO, CONTAINS)
    ];

    for (const col of collections) {
      try {
        const collection = db.collection(col.name);
        if (!(await collection.exists())) {
          if (col.type === 'edge') {
            await db.createEdgeCollection(col.name);
          } else {
            await db.createCollection(col.name);
          }
          this.logger.info(`[ObjectGraph] Created collection: ${col.name}`);
        }

        // Add optimized indexes for common queries
        await this.ensureIndexes(db, col.name, col.type);
      } catch (error) {
        this.logger.warn(`[ObjectGraph] Collection ${col.name}: ${error.message}`);
      }
    }
  }

  /**
   * Create optimized indexes for performance
   *
   * SCHEMA CONTRACT (schemaDed4 CLaudette):
   *
   * Edge indexes (org_{orgId}_edges):
   * 1. (_to, refType) - Vertex-centric for filtered inbound queries "what reads this field"
   * 2. (_from, refType) - Vertex-centric for filtered outbound queries
   * 3. (refDomain, refType) - For "all APEX references" or "all FLOW reads"
   * 4. (snapshotId, refDomain) - For snapshot filtering
   * 5. (sourceType) - For grouping by source type
   *
   * Vertex indexes (org_{orgId}_objects, org_{orgId}_fields):
   * 1. (name) unique - Fast lookups
   * 2. (objectName, name) for fields - Object.Field queries
   * 3. (inboundCount) sparse - Hotspot queries (most referenced)
   * 4. (snapshotId, name) - Snapshot-aware queries
   *
   * Containment indexes (org_{orgId}_contains):
   * 1. (_to, relation) - "What fields does Account contain"
   * 2. (_from, relation) - "What object does this field belong to"
   */
  async ensureIndexes(db, collectionName, type) {
    const collection = db.collection(collectionName);

    try {
      if (type === 'edge') {
        if (collectionName.includes('_contains')) {
          // Containment collection indexes
          await collection.ensureIndex({
            type: 'persistent',
            fields: ['_to', 'relation'],
            name: 'idx_to_relation',
            unique: false
          }).catch(() => {});

          await collection.ensureIndex({
            type: 'persistent',
            fields: ['_from', 'relation'],
            name: 'idx_from_relation',
            unique: false
          }).catch(() => {});

          this.logger.info(`[ObjectGraph] Containment indexes ensured for ${collectionName}`);
        } else {
          // Dependency collection indexes (org_{orgId}_edges)

          // 1. Vertex-centric: _to + refType for "what READs this field"
          await collection.ensureIndex({
            type: 'persistent',
            fields: ['_to', 'refType'],
            name: 'idx_to_refType',
            unique: false
          }).catch(() => {});

          // 2. Vertex-centric: _from + refType for filtered outbound
          await collection.ensureIndex({
            type: 'persistent',
            fields: ['_from', 'refType'],
            name: 'idx_from_refType',
            unique: false
          }).catch(() => {});

          // 3. Domain + Type: "all APEX references" or "all FLOW READs"
          await collection.ensureIndex({
            type: 'persistent',
            fields: ['refDomain', 'refType'],
            name: 'idx_domain_type',
            unique: false
          }).catch(() => {});

          // 4. Snapshot filtering
          await collection.ensureIndex({
            type: 'persistent',
            fields: ['snapshotId', 'refDomain'],
            name: 'idx_snapshot_domain',
            unique: false,
            sparse: true
          }).catch(() => {});

          // 5. Source type grouping (for analytics)
          await collection.ensureIndex({
            type: 'persistent',
            fields: ['sourceType'],
            name: 'idx_sourceType',
            unique: false
          }).catch(() => {});

          // Legacy compatibility: edgeType index
          await collection.ensureIndex({
            type: 'persistent',
            fields: ['_to', 'edgeType'],
            name: 'idx_to_edgeType',
            unique: false
          }).catch(() => {});

          this.logger.info(`[ObjectGraph] Dependency indexes ensured for ${collectionName}`);
        }
      } else if (collectionName.includes('_objects')) {
        // Object vertex indexes
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['name'],
          name: 'idx_name',
          unique: true
        }).catch(() => {});

        // Snapshot + name for versioned queries
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['snapshotId', 'name'],
          name: 'idx_snapshot_name',
          unique: false,
          sparse: true
        }).catch(() => {});

        // Hotspot queries (most referenced objects)
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['inboundCount'],
          name: 'idx_inboundCount',
          unique: false,
          sparse: true
        }).catch(() => {});

        // Type filtering (CustomObject vs StandardObject)
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['type'],
          name: 'idx_type',
          unique: false
        }).catch(() => {});

      } else if (collectionName.includes('_fields')) {
        // Field vertex indexes

        // Object.Field compound lookup
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['objectName', 'name'],
          name: 'idx_object_field',
          unique: true
        }).catch(() => {});

        // Full qualified name
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['fullName'],
          name: 'idx_fullName',
          unique: true
        }).catch(() => {});

        // Object-centric browsing
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['objectName'],
          name: 'idx_objectName',
          unique: false
        }).catch(() => {});

        // Hotspot queries (most referenced fields)
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['inboundCount'],
          name: 'idx_inboundCount',
          unique: false,
          sparse: true
        }).catch(() => {});

        // Type filtering (formula, lookup, picklist, etc.)
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['type'],
          name: 'idx_type',
          unique: false
        }).catch(() => {});

        // Snapshot + fullName for versioned queries
        await collection.ensureIndex({
          type: 'persistent',
          fields: ['snapshotId', 'fullName'],
          name: 'idx_snapshot_fullName',
          unique: false,
          sparse: true
        }).catch(() => {});
      }
    } catch (error) {
      this.logger.warn(`[ObjectGraph] Index creation for ${collectionName}: ${error.message}`);
    }
  }

  /**
   * Get Salesforce connection for org
   */
  async getSalesforceConnection(orgId) {
    // Primary: Use salesforceService.getIntegrationToken to get connection
    if (this.orchestrator.salesforceService) {
      try {
        const { connection } = await this.orchestrator.salesforceService.getIntegrationToken(orgId);
        if (connection) {
          return connection;
        }
      } catch (error) {
        this.logger.warn(`[ObjectGraph] getIntegrationToken failed: ${error.message}`);
      }
    }

    // Fall back to salesforceApiOrchestrator (has describe methods)
    if (this.orchestrator.salesforceApiOrchestrator) {
      return this.orchestrator.salesforceApiOrchestrator;
    }

    return null;
  }

  /**
   * Quick ingest for a single object (for on-demand updates)
   */
  async ingestSingleObject(orgId, objectName) {
    this.logger.info(`[ObjectGraph] Quick ingest for ${objectName}`);

    const sf = await this.getSalesforceConnection(orgId);
    if (!sf) {
      throw new Error('Salesforce connection not available');
    }

    await this.ensureCollections(orgId);
    const result = await this.processObject(orgId, sf, objectName);

    return { success: true, ...result };
  }

  /**
   * Post-ingestion: Compute and cache dependency counts on each node
   *
   * SCHEMA CONTRACT:
   * - Only counts edges from DEPENDENCY collection (org_{orgId}_edges)
   * - Does NOT count containment edges (org_{orgId}_contains)
   * - Uses new refType/refDomain fields in topDependents
   * - Groups by refDomain for analytics
   */
  async computeAndCacheDependencyCounts(orgId) {
    const db = this.db;
    if (!db) return { success: false, error: 'Database not available' };

    this.logger.info(`[ObjectGraph] Computing dependency counts for org ${orgId}`);
    const startTime = Date.now();

    try {
      // Step 1: Compute all inbound counts (dependencies pointing TO this target)
      this.logger.info(`[ObjectGraph] Step 1: Computing inbound counts...`);
      const inboundCountsQuery = `
        FOR e IN org_${orgId}_edges
          COLLECT target = e._to WITH COUNT INTO cnt
          RETURN { target, inboundCount: cnt }
      `;
      const inboundCursor = await db.query(inboundCountsQuery);
      const inboundCounts = await inboundCursor.all();
      const inboundMap = new Map(inboundCounts.map(r => [r.target, r.inboundCount]));
      this.logger.info(`[ObjectGraph] Computed ${inboundCounts.length} inbound counts in ${Date.now() - startTime}ms`);

      // Step 2: Compute all outbound counts (dependencies FROM this source)
      this.logger.info(`[ObjectGraph] Step 2: Computing outbound counts...`);
      const outboundCountsQuery = `
        FOR e IN org_${orgId}_edges
          COLLECT source = e._from WITH COUNT INTO cnt
          RETURN { source, outboundCount: cnt }
      `;
      const outboundCursor = await db.query(outboundCountsQuery);
      const outboundCounts = await outboundCursor.all();
      const outboundMap = new Map(outboundCounts.map(r => [r.source, r.outboundCount]));
      this.logger.info(`[ObjectGraph] Computed ${outboundCounts.length} outbound counts in ${Date.now() - startTime}ms`);

      // Step 3: Get top dependents with NEW SCHEMA fields (refType, refDomain)
      this.logger.info(`[ObjectGraph] Step 3: Computing top dependents...`);
      const topDependentsQuery = `
        FOR e IN org_${orgId}_edges
          COLLECT target = e._to INTO deps
          LET topDeps = (
            FOR d IN deps
              LIMIT 10
              LET sourceDoc = DOCUMENT(d.e._from)
              LET sourceName = d.e.sourceName || sourceDoc.name || sourceDoc.fullName || sourceDoc.Name || SPLIT(d.e._from, '/')[1]
              RETURN {
                type: d.e.sourceType,
                name: sourceName,
                refType: d.e.refType || d.e.edgeType,
                refDomain: d.e.refDomain || 'UNKNOWN',
                edgeType: d.e.edgeType
              }
          )
          RETURN { target, topDependents: topDeps }
      `;
      const topDepsCursor = await db.query(topDependentsQuery);
      const topDeps = await topDepsCursor.all();
      const topDepsMap = new Map(topDeps.map(r => [r.target, r.topDependents]));
      this.logger.info(`[ObjectGraph] Computed top dependents in ${Date.now() - startTime}ms`);

      // Step 3b: Compute domain breakdown per target
      this.logger.info(`[ObjectGraph] Step 3b: Computing domain breakdown...`);
      const domainBreakdownQuery = `
        FOR e IN org_${orgId}_edges
          COLLECT target = e._to, domain = (e.refDomain || 'UNKNOWN') WITH COUNT INTO cnt
          COLLECT target2 = target INTO domains
          RETURN {
            target: target2,
            byDomain: MERGE(FOR d IN domains RETURN {[d.domain]: d.cnt})
          }
      `;
      let domainMap = new Map();
      try {
        const domainCursor = await db.query(domainBreakdownQuery);
        const domainBreakdown = await domainCursor.all();
        domainMap = new Map(domainBreakdown.map(r => [r.target, r.byDomain]));
      } catch (domainErr) {
        this.logger.warn(`[ObjectGraph] Domain breakdown skipped: ${domainErr.message}`);
      }

      // Step 4: Batch update objects with new schema fields
      this.logger.info(`[ObjectGraph] Step 4: Updating objects...`);
      const objectsQuery = `FOR obj IN org_${orgId}_objects RETURN obj`;
      const objectsCursor = await db.query(objectsQuery);
      const objects = await objectsCursor.all();

      let objectsUpdated = 0;
      const objectCollection = db.collection(`org_${orgId}_objects`);
      const timestamp = new Date().toISOString();

      for (const obj of objects) {
        const fullId = `org_${orgId}_objects/${obj._key}`;
        const deps = topDepsMap.get(fullId) || [];
        const byDomain = domainMap.get(fullId) || {};

        const update = {
          // Counts
          inboundCount: inboundMap.get(fullId) || 0,
          outboundCount: outboundMap.get(fullId) || 0,

          // Top dependents with refType/refDomain
          topDependents: deps,

          // Domain breakdown for analytics
          dependentsByDomain: byDomain,

          // Timestamp
          statsComputedAt: timestamp
        };
        await objectCollection.update(obj._key, update);
        objectsUpdated++;
      }
      this.logger.info(`[ObjectGraph] Updated ${objectsUpdated} objects in ${Date.now() - startTime}ms`);

      // Step 5: Batch update fields with new schema fields
      this.logger.info(`[ObjectGraph] Step 5: Updating fields with references...`);
      const fieldsQuery = `FOR f IN org_${orgId}_fields RETURN f`;
      const fieldsCursor = await db.query(fieldsQuery);
      const fields = await fieldsCursor.all();

      let fieldsUpdated = 0;
      const fieldCollection = db.collection(`org_${orgId}_fields`);

      for (const field of fields) {
        const fullId = `org_${orgId}_fields/${field._key}`;
        const inbound = inboundMap.get(fullId) || 0;
        const deps = topDepsMap.get(fullId) || [];
        const byDomain = domainMap.get(fullId) || {};

        // Only update fields that have references (saves time)
        if (inbound > 0 || field.inboundCount > 0) {
          const update = {
            // Counts
            inboundCount: inbound,

            // Top dependents with refType/refDomain
            topDependents: deps,

            // Domain breakdown for analytics
            dependentsByDomain: byDomain,

            // Timestamp
            statsComputedAt: timestamp
          };
          await fieldCollection.update(field._key, update);
          fieldsUpdated++;
        }
      }
      this.logger.info(`[ObjectGraph] Updated ${fieldsUpdated} fields in ${Date.now() - startTime}ms`);

      // Step 6: Get hotspots
      const hotspots = [...inboundMap.entries()]
        .filter(([k]) => k.includes('_fields/'))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([target, count]) => ({
          name: target.split('/')[1]?.replace(/_/g, '.') || target,
          inboundCount: count
        }));

      const totalTime = Date.now() - startTime;
      this.logger.info(`[ObjectGraph] Completed in ${totalTime}ms`);

      return {
        success: true,
        objectsUpdated,
        fieldsUpdated,
        topHotspots: hotspots,
        timing: `${totalTime}ms`
      };
    } catch (error) {
      this.logger.error(`[ObjectGraph] Computing dependency counts failed: ${error.message}`);
      return { success: false, error: error.message };
    }
  }

  /**
   * Get cached object impact (no traversal - just lookup)
   *
   * SCHEMA CONTRACT:
   * Returns topDependents with refType/refDomain fields
   * Returns dependentsByDomain breakdown for analytics
   */
  async getCachedObjectImpact(orgId, objectName) {
    const db = this.db;
    if (!db) return null;

    try {
      const query = `
        LET obj = DOCUMENT(CONCAT('org_${orgId}_objects/', @objectName))
        RETURN {
          name: obj.name,
          label: obj.label,
          type: obj.type,

          // Counts
          inboundCount: obj.inboundCount || 0,
          outboundCount: obj.outboundCount || 0,

          // Top dependents with refType/refDomain
          topDependents: obj.topDependents || [],

          // Domain breakdown for analytics
          dependentsByDomain: obj.dependentsByDomain || {},

          // Metadata
          statsComputedAt: obj.statsComputedAt,
          isCustom: obj.isCustom || false,
          fieldCount: obj.fieldCount || 0
        }
      `;
      const cursor = await db.query(query, { objectName });
      const results = await cursor.all();
      return results[0];
    } catch (error) {
      this.logger.error(`[ObjectGraph] getCachedObjectImpact failed: ${error.message}`);
      return null;
    }
  }

  /**
   * Get cached field impact (no traversal - just lookup)
   *
   * SCHEMA CONTRACT:
   * Returns topDependents with refType/refDomain fields
   * Returns dependentsByDomain breakdown for analytics
   */
  async getCachedFieldImpact(orgId, objectName, fieldName) {
    const db = this.db;
    if (!db) return null;

    // Field keys use Object.FieldName format (dot separator)
    const fieldKey = `${objectName}.${fieldName}`;

    try {
      const query = `
        LET field = DOCUMENT(CONCAT('org_${orgId}_fields/', @fieldKey))
        RETURN {
          name: field.fullName,
          label: field.label,
          objectName: field.objectName,
          type: field.type,

          // Counts
          inboundCount: field.inboundCount || 0,

          // Top dependents with refType/refDomain
          topDependents: field.topDependents || [],

          // Domain breakdown for analytics
          dependentsByDomain: field.dependentsByDomain || {},

          // Metadata
          statsComputedAt: field.statsComputedAt,
          isCustom: field.isCustom || false,
          isFormula: field.isFormula || false,
          isRequired: field.isRequired || false
        }
      `;
      const cursor = await db.query(query, { fieldKey });
      const results = await cursor.all();
      return results[0];
    } catch (error) {
      this.logger.error(`[ObjectGraph] getCachedFieldImpact failed: ${error.message}`);
      return null;
    }
  }

  /**
   * Get object graph stats
   */
  async getGraphStats(orgId) {
    const db = this.db;
    if (!db) return null;

    try {
      const objectCount = await db.query(`RETURN LENGTH(org_${orgId}_objects)`);
      const fieldCount = await db.query(`RETURN LENGTH(org_${orgId}_fields)`);
      const edgeStats = await db.query(`
        FOR e IN org_${orgId}_edges
          COLLECT edgeType = e.edgeType WITH COUNT INTO cnt
          RETURN { edgeType, count: cnt }
      `);

      return {
        objects: (await objectCount.all())[0] || 0,
        fields: (await fieldCount.all())[0] || 0,
        edges: await edgeStats.all()
      };
    } catch (error) {
      this.logger.error(`[ObjectGraph] Stats failed: ${error.message}`);
      return null;
    }
  }
}
