// src/services/MetadataGraphService.js - ArangoDB Metadata Graph (analysis-first)
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class MetadataGraphService {
  constructor(orchestrator, config = {}) {
    this.logger = new Logger('MetadataGraphService');
    this.orchestrator = orchestrator;
    this.config = config;
    this.db = null;
    
    // Vertex collections (first-class vertices)
    this.vertexCollections = {
      metadata_objects: 'metadata_objects',     // sObjects (standard + custom)
      metadata_fields: 'metadata_fields',       // Every field as first-class vertex
      metadata_flows: 'metadata_flows',         // Flow definitions/versions
      metadata_code: 'metadata_code',           // Apex classes/triggers
      metadata_ui: 'metadata_ui',               // Layouts, Lightning pages, components
      metadata_security: 'metadata_security',   // Profiles, Permission Sets
      metadata_record_types: 'metadata_record_types', // Record types
      metadata_global_value_sets: 'metadata_global_value_sets' // Global value sets
    };
    
    // Edge collections (typed relationships)
    this.edgeCollections = {
      object_relationships: 'object_relationships',   // Child→Parent lookups/MD
      field_references: 'field_references',           // Field-to-field/object refs
      dependencies: 'dependencies',                   // Generic metadata dependencies
      flow_references: 'flow_references',             // Flow element level links
      code_references: 'code_references',             // Apex symbol table links
      security_assignments: 'security_assignments'    // Profile/PermSet grants
    };
    
    // Dependency taxonomy (controlled vocabulary)
    this.dependencyKinds = {
      USES_FIELD: 'uses-field',
      USES_OBJECT: 'uses-object', 
      LOOKUP: 'lookup',
      MASTER_DETAIL: 'master-detail',
      FORMULA_REF: 'formula-ref',
      VALIDATION_REF: 'validation-ref',
      FLOW_REF: 'flow-ref',
      INVOKES_APEX: 'invokes-apex',
      LAYOUT_INCLUDES: 'layout-includes',
      PERM_GRANTS_OBJECT: 'perm-grants-object',
      PERM_GRANTS_FIELD: 'perm-grants-field',
      SUBFLOW: 'subflow',
      CALLS_CLASS: 'calls-class'
    };
    
    // Vertex kinds taxonomy
    this.vertexKinds = {
      OBJECT: 'object',
      FIELD: 'field',
      FLOW: 'flow',
      APEX: 'apex',
      LAYOUT: 'layout',
      PROFILE: 'profile',
      PERMSET: 'permset',
      RECORD_TYPE: 'record_type',
      GLOBAL_VALUE_SET: 'gvs'
    };
  }

  async initialize() {
    try {
      this.logger.info('Initializing MetadataGraphService...');

      const arangoStore = this.orchestrator?.metadataSnapshotStore || this.orchestrator?.arango;
      if (!arangoStore) {
        throw new Error('ArangoDB connection not available');
      }

      this.db = arangoStore.db;

      // Verify graph collections exist
      await this.verifyGraphCollections();

      // Create graph if it doesn't exist
      await this.ensureMetadataGraph();

      // Create indexes for multi-tenant queries
      await this.ensureIndexes();

      this.logger.info('MetadataGraphService initialized successfully');
      return true;

    } catch (error) {
      this.logger.error('Failed to initialize MetadataGraphService:', error);
      throw error;
    }
  }
  
  async verifyGraphCollections() {
    this.logger.info('Verifying metadata graph collections...');
    
    // Check vertex collections
    for (const [name, collectionName] of Object.entries(this.vertexCollections)) {
      const collection = this.db.collection(collectionName);
      const exists = await collection.exists();
      if (!exists) {
        this.logger.warn(`Missing vertex collection: ${collectionName}`);
        await collection.create();
        this.logger.info(`Created vertex collection: ${collectionName}`);
      }
    }
    
    // Check edge collections  
    for (const [name, collectionName] of Object.entries(this.edgeCollections)) {
      const collection = this.db.collection(collectionName);
      const exists = await collection.exists();
      if (!exists) {
        this.logger.warn(`Missing edge collection: ${collectionName}`);
        await this.db.createEdgeCollection(collectionName);
        this.logger.info(`Created edge collection: ${collectionName}`);
      }
    }
  }
  
  async ensureMetadataGraph() {
    try {
      const graphName = 'metadata_graph';
      const graphs = await this.db.listGraphs();
      const graphExists = graphs.some(g => g._key === graphName);

      if (!graphExists) {
        this.logger.info('Creating metadata graph...');

        // Define graph edge definitions
        const edgeDefinitions = Object.values(this.edgeCollections).map(edgeCollection => ({
          collection: edgeCollection,
          from: Object.values(this.vertexCollections),
          to: Object.values(this.vertexCollections)
        }));

        await this.db.createGraph(graphName, edgeDefinitions);
        this.logger.info(`Created metadata graph: ${graphName}`);
      } else {
        this.logger.info('Metadata graph already exists');
      }
    } catch (error) {
      this.logger.error('Error ensuring metadata graph:', error);
      throw error;
    }
  }

  /**
   * Create indexes for multi-tenant queries
   * CRITICAL: orgId indexes enable fast filtering across all org-scoped queries
   */
  async ensureIndexes() {
    try {
      this.logger.info('Creating multi-tenant indexes on metadata graph...');

      const indexPromises = [];

      // Create orgId indexes on all vertex collections
      for (const [name, collectionName] of Object.entries(this.vertexCollections)) {
        const collection = this.db.collection(collectionName);

        // Single field index on orgId for fast filtering
        indexPromises.push(
          collection.ensureIndex({
            type: 'persistent',
            fields: ['orgId'],
            name: `idx_${collectionName}_orgId`
          }).catch(err => {
            if (err.errorNum !== 1227) { // Ignore "index already exists"
              this.logger.warn(`Failed to create orgId index on ${collectionName}:`, err.message);
            }
          })
        );

        // Compound index on orgId + vertexKind for filtered aggregations
        indexPromises.push(
          collection.ensureIndex({
            type: 'persistent',
            fields: ['orgId', 'vertexKind'],
            name: `idx_${collectionName}_orgId_kind`
          }).catch(err => {
            if (err.errorNum !== 1227) {
              this.logger.warn(`Failed to create compound index on ${collectionName}:`, err.message);
            }
          })
        );

        // Compound index on orgId + snapshotId for versioned queries
        indexPromises.push(
          collection.ensureIndex({
            type: 'persistent',
            fields: ['orgId', 'snapshotId'],
            name: `idx_${collectionName}_orgId_snapshot`
          }).catch(err => {
            if (err.errorNum !== 1227) {
              this.logger.warn(`Failed to create snapshot index on ${collectionName}:`, err.message);
            }
          })
        );
      }

      // Create orgId indexes on all edge collections
      for (const [name, collectionName] of Object.entries(this.edgeCollections)) {
        const collection = this.db.collection(collectionName);

        // Single field index on orgId
        indexPromises.push(
          collection.ensureIndex({
            type: 'persistent',
            fields: ['orgId'],
            name: `idx_${collectionName}_orgId`
          }).catch(err => {
            if (err.errorNum !== 1227) {
              this.logger.warn(`Failed to create orgId index on ${collectionName}:`, err.message);
            }
          })
        );

        // Compound index on orgId + dependencyKind for dependency queries
        indexPromises.push(
          collection.ensureIndex({
            type: 'persistent',
            fields: ['orgId', 'dependencyKind'],
            name: `idx_${collectionName}_orgId_depKind`
          }).catch(err => {
            if (err.errorNum !== 1227) {
              this.logger.warn(`Failed to create dependency index on ${collectionName}:`, err.message);
            }
          })
        );
      }

      await Promise.all(indexPromises);

      this.logger.info(`✅ Multi-tenant indexes created successfully`);

    } catch (error) {
      this.logger.error('Failed to create indexes:', error);
      // Don't throw - indexes are important but not critical for functionality
    }
  }

  /**
   * Ingest sObject metadata into graph vertices
   */
  async ingestObjectMetadata(orgId, snapshotId, objectMetadata) {
    try {
      const collection = this.db.collection(this.vertexCollections.metadata_objects);
      
      const vertex = {
        _key: this.generateVertexKey(orgId, objectMetadata.name, this.vertexKinds.OBJECT),
        orgId,
        snapshotId,
        qualifiedApiName: objectMetadata.name,
        durableId: objectMetadata.durableId || null,
        vertexKind: this.vertexKinds.OBJECT,
        
        // Object attributes
        label: objectMetadata.label,
        keyPrefix: objectMetadata.keyPrefix,
        custom: objectMetadata.custom,
        
        // Capabilities 
        queryable: objectMetadata.queryable,
        createable: objectMetadata.createable,
        updateable: objectMetadata.updateable,
        deleteable: objectMetadata.deleteable,
        searchable: objectMetadata.searchable,
        triggerable: objectMetadata.triggerable,
        layoutable: objectMetadata.layoutable,
        
        // Metadata
        recordTypes: objectMetadata.recordTypeInfos?.map(rt => ({
          recordTypeId: rt.recordTypeId,
          name: rt.name,
          developerName: rt.developerName,
          active: rt.active
        })) || [],
        
        ingestedAt: new Date().toISOString()
      };
      
      await collection.save(vertex, { overwrite: true });
      
      this.logger.debug(`Ingested object vertex: ${objectMetadata.name}`, {
        orgId, 
        snapshotId,
        key: vertex._key
      });
      
      return vertex._key;
      
    } catch (error) {
      this.logger.error(`Failed to ingest object metadata: ${objectMetadata?.name}`, error);
      throw error;
    }
  }
  
  /**
   * Ingest field metadata into graph vertices
   */
  async ingestFieldMetadata(orgId, snapshotId, objectName, fieldMetadata) {
    try {
      const collection = this.db.collection(this.vertexCollections.metadata_fields);

      // DEBUG: Log formula text received
      if (fieldMetadata.calculated && fieldMetadata.calculatedFormula) {
        this.logger.debug(`MetadataGraphService received formula for ${objectName}.${fieldMetadata.name}: ${fieldMetadata.calculatedFormula.substring(0, 50)}...`);
      } else if (fieldMetadata.calculated && !fieldMetadata.calculatedFormula) {
        this.logger.debug(`MetadataGraphService received formula field ${objectName}.${fieldMetadata.name} but NO formula text`);
      }

      const vertex = {
        _key: this.generateVertexKey(orgId, `${objectName}.${fieldMetadata.name}`, this.vertexKinds.FIELD),
        orgId,
        snapshotId,
        qualifiedApiName: `${objectName}.${fieldMetadata.name}`,
        durableId: fieldMetadata.durableId || null,
        vertexKind: this.vertexKinds.FIELD,

        // Parent object reference
        parentObject: objectName,

        // Field attributes
        name: fieldMetadata.name,
        label: fieldMetadata.label,
        type: fieldMetadata.type,
        length: fieldMetadata.length,
        precision: fieldMetadata.precision,
        scale: fieldMetadata.scale,

        // Field capabilities
        custom: fieldMetadata.custom,
        nillable: fieldMetadata.nillable,
        unique: fieldMetadata.unique,
        externalId: fieldMetadata.externalId,
        createable: fieldMetadata.createable,
        updateable: fieldMetadata.updateable,

        // Special field types
        calculated: fieldMetadata.calculated,
        calculatedFormula: fieldMetadata.calculatedFormula || null,  // Formula text from Metadata API
        formulaTreatNullNumberAsZero: fieldMetadata.formulaTreatNullNumberAsZero,
        isNameField: fieldMetadata.nameField,
        
        // Reference information
        referenceTo: fieldMetadata.referenceTo || [],
        relationshipName: fieldMetadata.relationshipName,
        relationshipOrder: fieldMetadata.relationshipOrder,
        
        // Picklist information
        picklistValues: fieldMetadata.picklistValues || [],
        restrictedPicklist: fieldMetadata.restrictedPicklist || false,
        
        ingestedAt: new Date().toISOString()
      };
      
      await collection.save(vertex, { overwrite: true });
      
      this.logger.debug(`Ingested field vertex: ${objectName}.${fieldMetadata.name}`, {
        orgId,
        snapshotId, 
        key: vertex._key
      });
      
      return vertex._key;
      
    } catch (error) {
      this.logger.error(`Failed to ingest field metadata: ${objectName}.${fieldMetadata?.name}`, error);
      throw error;
    }
  }

  /**
   * Create object relationship edge (lookup/master-detail)
   */
  async createObjectRelationship(orgId, snapshotId, childObject, parentObject, relationshipMetadata) {
    try {
      const collection = this.db.collection(this.edgeCollections.object_relationships);
      
      const childKey = this.generateVertexKey(orgId, childObject, this.vertexKinds.OBJECT);
      const parentKey = this.generateVertexKey(orgId, parentObject, this.vertexKinds.OBJECT);
      
      const edge = {
        _from: `${this.vertexCollections.metadata_objects}/${childKey}`,
        _to: `${this.vertexCollections.metadata_objects}/${parentKey}`,
        orgId,
        snapshotId,
        
        // Relationship attributes
        relationshipName: relationshipMetadata.relationshipName,
        fieldName: relationshipMetadata.fieldName,
        relationshipType: relationshipMetadata.type || 'lookup', // 'lookup' or 'master-detail'
        cascadeDelete: relationshipMetadata.cascadeDelete || false,
        restrictedDelete: relationshipMetadata.restrictedDelete || false,
        
        dependencyKind: relationshipMetadata.type === 'master-detail' ? 
          this.dependencyKinds.MASTER_DETAIL : this.dependencyKinds.LOOKUP,
          
        ingestedAt: new Date().toISOString()
      };
      
      await collection.save(edge);
      
      this.logger.debug(`Created object relationship: ${childObject} → ${parentObject}`, {
        orgId,
        snapshotId,
        relationshipType: edge.relationshipType
      });
      
      return edge;
      
    } catch (error) {
      this.logger.error(`Failed to create object relationship: ${childObject} → ${parentObject}`, error);
      throw error;
    }
  }

  /**
   * Create field reference edge (formula, validation, etc.)
   */
  async createFieldReference(orgId, snapshotId, sourceField, targetField, referenceMetadata) {
    try {
      const collection = this.db.collection(this.edgeCollections.field_references);
      
      const sourceKey = this.generateVertexKey(orgId, sourceField, this.vertexKinds.FIELD);
      const targetKey = this.generateVertexKey(orgId, targetField, this.vertexKinds.FIELD);
      
      const edge = {
        _from: `${this.vertexCollections.metadata_fields}/${sourceKey}`,
        _to: `${this.vertexCollections.metadata_fields}/${targetKey}`,
        orgId,
        snapshotId,
        
        // Reference attributes
        referenceType: referenceMetadata.type, // 'formula', 'validation', 'workflow', etc.
        context: referenceMetadata.context || '',
        expression: referenceMetadata.expression || '',
        
        dependencyKind: referenceMetadata.type === 'formula' ?
          this.dependencyKinds.FORMULA_REF : this.dependencyKinds.VALIDATION_REF,
          
        ingestedAt: new Date().toISOString()
      };
      
      await collection.save(edge);
      
      this.logger.debug(`Created field reference: ${sourceField} → ${targetField}`, {
        orgId,
        snapshotId,
        referenceType: edge.referenceType
      });
      
      return edge;
      
    } catch (error) {
      this.logger.error(`Failed to create field reference: ${sourceField} → ${targetField}`, error);
      throw error;
    }
  }

  /**
   * Generate stable vertex key from orgId, qualifiedApiName, and kind
   */
  generateVertexKey(orgId, qualifiedApiName, kind) {
    // Stable key format: {orgId}:{qualifiedApiName}:{kind}
    const key = `${orgId}:${qualifiedApiName}:${kind}`;
    // ArangoDB keys can't contain certain characters
    return key.replace(/[^a-zA-Z0-9_.-]/g, '_');
  }

  /**
   * Impact Analysis: Find all components that depend on a given vertex
   * Uses INBOUND traversal to find what references/depends on this component
   */
  async getImpactAnalysis(orgId, componentKey, maxDepth = 10) {
    try {
      const query = `
        FOR vertex, edge, path IN 1..${maxDepth} INBOUND
          CONCAT(@vertexCollection, '/', @componentKey)
          GRAPH 'metadata_graph'
          FILTER vertex.orgId == @orgId
          RETURN {
            vertex: vertex,
            edge: edge,
            path: path,
            depth: LENGTH(path.edges),
            dependencyKind: edge.dependencyKind
          }
      `;
      
      const result = await this.db.query(query, {
        vertexCollection: this.getCollectionForKey(componentKey),
        componentKey,
        orgId
      });
      
      const impacts = await result.all();

      this.logger.debug(`Impact analysis for ${componentKey}: ${impacts.length} impacts found`);

      // Calculate actual max depth from the traversal results
      const actualMaxDepth = impacts.length > 0
        ? impacts.reduce((max, i) => Math.max(max, i.depth || 0), 0)
        : 0;

      return {
        component: componentKey,
        totalImpacts: impacts.length,
        maxDepth: actualMaxDepth,
        impacts: impacts.map(impact => ({
          component: impact.vertex._key,
          qualifiedApiName: impact.vertex.qualifiedApiName,
          vertexKind: impact.vertex.vertexKind,
          dependencyKind: impact.dependencyKind,
          depth: impact.depth
        }))
      };
      
    } catch (error) {
      this.logger.error(`Impact analysis failed for ${componentKey}:`, error);
      throw error;
    }
  }

  /**
   * Upstream Lineage: Find all components that a given vertex depends on
   */
  async getUpstreamLineage(orgId, componentKey, maxDepth = 10) {
    try {
      const query = `
        FOR vertex, edge, path IN 1..${maxDepth} INBOUND
          CONCAT(@vertexCollection, '/', @componentKey)
          GRAPH 'metadata_graph'
          FILTER vertex.orgId == @orgId
          RETURN {
            vertex: vertex,
            edge: edge,
            path: path,
            depth: LENGTH(path.edges),
            dependencyKind: edge.dependencyKind
          }
      `;
      
      const result = await this.db.query(query, {
        vertexCollection: this.getCollectionForKey(componentKey),
        componentKey,
        orgId
      });
      
      const lineage = await result.all();
      
      this.logger.debug(`Upstream lineage for ${componentKey}: ${lineage.length} dependencies found`);
      
      return {
        component: componentKey,
        totalDependencies: lineage.length,
        maxDepth,
        dependencies: lineage.map(dep => ({
          component: dep.vertex._key,
          qualifiedApiName: dep.vertex.qualifiedApiName,
          vertexKind: dep.vertex.vertexKind,
          dependencyKind: dep.dependencyKind,
          depth: dep.depth
        }))
      };
      
    } catch (error) {
      this.logger.error(`Upstream lineage failed for ${componentKey}:`, error);
      throw error;
    }
  }

  /**
   * Circular Dependency Detection
   */
  async detectCircularDependencies(orgId, maxDepth = 10) {
    try {
      const query = `
        FOR vertex IN @@vertexCollection
          FILTER vertex.orgId == @orgId
          FOR v, e, p IN 1..${maxDepth} OUTBOUND vertex
            GRAPH 'metadata_graph'
            FILTER v._key == vertex._key
            RETURN {
              cycle: p.vertices,
              edges: p.edges,
              length: LENGTH(p.edges)
            }
      `;
      
      const result = await this.db.query(query, {
        '@vertexCollection': this.vertexCollections.metadata_objects,
        orgId
      });
      
      const cycles = await result.all();
      
      this.logger.info(`Circular dependency detection: ${cycles.length} cycles found`);
      
      return {
        totalCycles: cycles.length,
        cycles: cycles.map(cycle => ({
          length: cycle.length,
          components: cycle.cycle.map(v => ({
            key: v._key,
            qualifiedApiName: v.qualifiedApiName,
            vertexKind: v.vertexKind
          })),
          dependencyPath: cycle.edges.map(e => e.dependencyKind)
        }))
      };
      
    } catch (error) {
      this.logger.error('Circular dependency detection failed:', error);
      throw error;
    }
  }

  /**
   * Get collection name for a vertex key (helper method)
   * Handles both normalized keys (with underscores) and original format (with colons)
   */
  getCollectionForKey(vertexKey) {
    // Key format after normalization: orgId_qualifiedApiName_kind
    // Original format: orgId:qualifiedApiName:kind

    // Extract the last segment (kind) by splitting on both : and _
    const lastSegment = vertexKey.split(/[_:]/).pop();

    // Match against known vertex kinds
    switch (lastSegment) {
      case this.vertexKinds.OBJECT: // 'object'
        return this.vertexCollections.metadata_objects;
      case this.vertexKinds.FIELD: // 'field'
        return this.vertexCollections.metadata_fields;
      case this.vertexKinds.FLOW: // 'flow'
        return this.vertexCollections.metadata_flows;
      case this.vertexKinds.APEX: // 'apex'
        return this.vertexCollections.metadata_code;
      case this.vertexKinds.LAYOUT: // 'layout'
        return this.vertexCollections.metadata_ui;
      case this.vertexKinds.PROFILE: // 'profile'
        return this.vertexCollections.metadata_security;
      case this.vertexKinds.PERMSET: // 'permset'
        return this.vertexCollections.metadata_security;
      default:
        // Fallback: assume it's a field if it doesn't match any known kind
        return this.vertexCollections.metadata_fields;
    }
  }

  /**
   * Get metadata summary for organization
   */
  async getOrgMetadataSummary(orgId, snapshotId = null) {
    if (!orgId) {
      this.logger.warn('getOrgMetadataSummary called without orgId');
      return null;
    }
    try {
      const query = `
        LET objects = (
          FOR obj IN @@objectsCollection
            FILTER obj.orgId == @orgId
            ${snapshotId ? 'FILTER obj.snapshotId == @snapshotId' : ''}
            COLLECT vertexKind = obj.vertexKind WITH COUNT INTO count
            RETURN { vertexKind, count }
        )
        
        LET fields = (
          FOR field IN @@fieldsCollection
            FILTER field.orgId == @orgId
            ${snapshotId ? 'FILTER field.snapshotId == @snapshotId' : ''}
            COLLECT vertexKind = field.vertexKind WITH COUNT INTO count
            RETURN { vertexKind, count }
        )
        
        LET relationships = (
          FOR rel IN @@relationshipsCollection
            FILTER rel.orgId == @orgId
            ${snapshotId ? 'FILTER rel.snapshotId == @snapshotId' : ''}
            COLLECT dependencyKind = rel.dependencyKind WITH COUNT INTO count
            RETURN { dependencyKind, count }
        )
        
        RETURN {
          orgId: @orgId,
          snapshotId: @snapshotId,
          summary: {
            vertices: APPEND(objects, fields),
            edges: relationships
          }
        }
      `;
      
      const result = await this.db.query(query, {
        '@objectsCollection': this.vertexCollections.metadata_objects,
        '@fieldsCollection': this.vertexCollections.metadata_fields,
        '@relationshipsCollection': this.edgeCollections.object_relationships,
        orgId,
        snapshotId
      });
      
      const summary = await result.next();
      
      this.logger.debug(`Generated metadata summary for org ${orgId}`, {
        snapshotId,
        vertexCount: summary.summary.vertices.length,
        edgeCount: summary.summary.edges.length
      });
      
      return summary;
      
    } catch (error) {
      this.logger.error(`Failed to get metadata summary for org ${orgId}:`, error);
      throw error;
    }
  }

  async shutdown() {
    this.logger.info('Shutting down MetadataGraphService');
    this.db = null;
  }
}