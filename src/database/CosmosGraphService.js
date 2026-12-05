/**
 * Cosmos Graph Service
 * High-level graph operations for Metalligent Healthcare
 * Wraps CosmosGremlinClient with domain-specific operations
 */

import CosmosGremlinClient from './CosmosGremlinClient.js';
import { Logger } from '../utils/logger.js';

export class CosmosGraphService {
  constructor(config = {}) {
    this.logger = new Logger('CosmosGraphService');
    this.client = new CosmosGremlinClient(config);
    this.initialized = false;
  }

  /**
   * Initialize the graph service
   */
  async initialize() {
    const result = await this.client.initialize();
    this.initialized = true;
    return result;
  }

  // ============================================
  // VERTEX OPERATIONS - Domain entities
  // ============================================

  /**
   * Add a Field vertex
   */
  async addField(fieldData) {
    const { id, apiName, objectName, label, dataType, ...rest } = fieldData;
    return this.client.addVertex('Field', {
      id: id || `Field:${objectName}.${apiName}`,
      apiName,
      objectName,
      label: label || apiName,
      dataType,
      ...rest
    });
  }

  /**
   * Add an Object vertex
   */
  async addObject(objectData) {
    const { apiName, label, ...rest } = objectData;
    return this.client.addVertex('Object', {
      id: `Object:${apiName}`,
      apiName,
      label: label || apiName,
      ...rest
    });
  }

  /**
   * Add a Flow vertex
   */
  async addFlow(flowData) {
    const { id, name, type, status, ...rest } = flowData;
    return this.client.addVertex('Flow', {
      id: id || `Flow:${name}`,
      name,
      type,
      status,
      ...rest
    });
  }

  /**
   * Add an ApexClass vertex
   */
  async addApexClass(apexData) {
    const { name, namespace, ...rest } = apexData;
    return this.client.addVertex('ApexClass', {
      id: `ApexClass:${namespace ? namespace + '.' : ''}${name}`,
      name,
      namespace,
      ...rest
    });
  }

  /**
   * Add a ValidationRule vertex
   */
  async addValidationRule(ruleData) {
    const { name, objectName, active, ...rest } = ruleData;
    return this.client.addVertex('ValidationRule', {
      id: `ValidationRule:${objectName}.${name}`,
      name,
      objectName,
      active,
      ...rest
    });
  }

  /**
   * Add a PolicyRule vertex
   */
  async addPolicyRule(policyData) {
    const { name, packName, priority, ...rest } = policyData;
    return this.client.addVertex('PolicyRule', {
      id: `PolicyRule:${packName}.${name}`,
      name,
      packName,
      priority,
      ...rest
    });
  }

  /**
   * Add a KnowledgeEntry vertex
   */
  async addKnowledgeEntry(entryData) {
    const { key, category, source, ...rest } = entryData;
    return this.client.addVertex('KnowledgeEntry', {
      id: `Knowledge:${category}.${key}`,
      key,
      category,
      source,
      ...rest
    });
  }

  /**
   * Add a Recipe vertex
   */
  async addRecipe(recipeData) {
    const { name, packName, intentMode, ...rest } = recipeData;
    return this.client.addVertex('Recipe', {
      id: `Recipe:${packName}.${name}`,
      name,
      packName,
      intentMode,
      ...rest
    });
  }

  /**
   * Add a DecisionArtifact vertex
   */
  async addDecisionArtifact(artifactData) {
    const { id, taskType, decision, timestamp, ...rest } = artifactData;
    return this.client.addVertex('DecisionArtifact', {
      id: id || `Decision:${Date.now()}`,
      taskType,
      decision,
      timestamp: timestamp || new Date().toISOString(),
      ...rest
    });
  }

  /**
   * Add an AuditEntry vertex
   */
  async addAuditEntry(auditData) {
    const { action, actor, entityType, entityId, ...rest } = auditData;
    return this.client.addVertex('AuditEntry', {
      id: `Audit:${Date.now()}`,
      action,
      actor,
      entityType,
      entityId,
      timestamp: new Date().toISOString(),
      ...rest
    });
  }

  // ============================================
  // EDGE OPERATIONS - Relationships
  // ============================================

  /**
   * Create READS_FIELD edge (Flow/Apex reads a field)
   */
  async addReadsField(sourceId, fieldId, properties = {}) {
    return this.client.addEdge(sourceId, fieldId, 'READS_FIELD', properties);
  }

  /**
   * Create WRITES_FIELD edge (Flow/Apex writes a field)
   */
  async addWritesField(sourceId, fieldId, properties = {}) {
    return this.client.addEdge(sourceId, fieldId, 'WRITES_FIELD', properties);
  }

  /**
   * Create DISPLAYS edge (Layout/Page displays a field)
   */
  async addDisplays(layoutId, fieldId, properties = {}) {
    return this.client.addEdge(layoutId, fieldId, 'DISPLAYS', properties);
  }

  /**
   * Create GOVERNED_BY edge (Field governed by policy)
   */
  async addGovernedBy(entityId, policyId, properties = {}) {
    return this.client.addEdge(entityId, policyId, 'GOVERNED_BY', properties);
  }

  /**
   * Create INFORMED_BY edge (Decision informed by knowledge)
   */
  async addInformedBy(decisionId, knowledgeId, properties = {}) {
    return this.client.addEdge(decisionId, knowledgeId, 'INFORMED_BY', properties);
  }

  /**
   * Create EXECUTED_VIA edge (Task executed via recipe)
   */
  async addExecutedVia(taskId, recipeId, properties = {}) {
    return this.client.addEdge(taskId, recipeId, 'EXECUTED_VIA', properties);
  }

  /**
   * Create BELONGS_TO edge (Field belongs to object)
   */
  async addBelongsTo(fieldId, objectId, properties = {}) {
    return this.client.addEdge(fieldId, objectId, 'BELONGS_TO', properties);
  }

  /**
   * Create TRIGGERS edge (Field change triggers flow)
   */
  async addTriggers(fieldId, flowId, properties = {}) {
    return this.client.addEdge(fieldId, flowId, 'TRIGGERS', properties);
  }

  // ============================================
  // QUERY OPERATIONS - Graph traversals
  // ============================================

  /**
   * Get all fields that a flow reads
   */
  async getFlowReadFields(flowId) {
    return this.client.traverse(flowId, "outE('READS_FIELD').inV()");
  }

  /**
   * Get all fields that a flow writes
   */
  async getFlowWriteFields(flowId) {
    return this.client.traverse(flowId, "outE('WRITES_FIELD').inV()");
  }

  /**
   * Get all flows that read a specific field
   */
  async getFieldReaders(fieldId) {
    return this.client.traverse(fieldId, "inE('READS_FIELD').outV()");
  }

  /**
   * Get all flows that write to a specific field
   */
  async getFieldWriters(fieldId) {
    return this.client.traverse(fieldId, "inE('WRITES_FIELD').outV()");
  }

  /**
   * Get field dependencies (what depends on this field)
   */
  async getFieldDependencies(fieldId) {
    const query = `g.V('${fieldId}').union(
      inE('READS_FIELD').outV(),
      inE('WRITES_FIELD').outV(),
      inE('DISPLAYS').outV()
    ).dedup()`;
    return this.client.query(query);
  }

  /**
   * Get governing policies for an entity
   */
  async getGoverningPolicies(entityId) {
    return this.client.traverse(entityId, "outE('GOVERNED_BY').inV()");
  }

  /**
   * Get knowledge entries for a decision
   */
  async getDecisionKnowledge(decisionId) {
    return this.client.traverse(decisionId, "outE('INFORMED_BY').inV()");
  }

  /**
   * Traverse impact chain from a field change
   * Returns all entities affected by changing this field
   */
  async traverseImpact(fieldId, depth = 3) {
    const query = `g.V('${fieldId}')
      .repeat(
        union(
          inE('READS_FIELD', 'WRITES_FIELD', 'DISPLAYS').outV(),
          outE('TRIGGERS').inV()
        ).dedup()
      )
      .times(${depth})
      .path()`;
    return this.client.query(query);
  }

  /**
   * Find PHI-sensitive fields
   */
  async findPHIFields() {
    return this.client.query(
      "g.V().hasLabel('Field').has('sensitivity', 'PHI')"
    );
  }

  /**
   * Get all automation touching a field
   */
  async getFieldAutomation(fieldId) {
    const query = `g.V('${fieldId}').union(
      inE('READS_FIELD').outV().hasLabel('Flow', 'ApexClass'),
      inE('WRITES_FIELD').outV().hasLabel('Flow', 'ApexClass'),
      inE().outV().hasLabel('ValidationRule')
    ).dedup()`;
    return this.client.query(query);
  }

  // ============================================
  // BATCH OPERATIONS - For ingestion
  // ============================================

  /**
   * Batch add vertices
   */
  async batchAddVertices(label, items) {
    const results = [];
    for (const item of items) {
      try {
        const result = await this.client.addVertex(label, item);
        results.push({ success: true, id: item.id, result });
      } catch (error) {
        results.push({ success: false, id: item.id, error: error.message });
      }
    }
    return results;
  }

  /**
   * Batch add edges
   */
  async batchAddEdges(edges) {
    const results = [];
    for (const { from, to, label, properties } of edges) {
      try {
        const result = await this.client.addEdge(from, to, label, properties || {});
        results.push({ success: true, from, to, label, result });
      } catch (error) {
        results.push({ success: false, from, to, label, error: error.message });
      }
    }
    return results;
  }

  /**
   * Ingest a complete metadata snapshot
   */
  async ingestSnapshot(snapshot) {
    const stats = {
      objects: 0,
      fields: 0,
      flows: 0,
      edges: 0,
      errors: []
    };

    // Ingest objects
    if (snapshot.objects) {
      for (const obj of snapshot.objects) {
        try {
          await this.addObject(obj);
          stats.objects++;
        } catch (e) {
          stats.errors.push({ type: 'object', id: obj.apiName, error: e.message });
        }
      }
    }

    // Ingest fields
    if (snapshot.fields) {
      for (const field of snapshot.fields) {
        try {
          await this.addField(field);
          stats.fields++;

          // Create BELONGS_TO edge
          if (field.objectName) {
            await this.addBelongsTo(
              `Field:${field.objectName}.${field.apiName}`,
              `Object:${field.objectName}`
            );
            stats.edges++;
          }
        } catch (e) {
          stats.errors.push({ type: 'field', id: field.apiName, error: e.message });
        }
      }
    }

    // Ingest flows
    if (snapshot.flows) {
      for (const flow of snapshot.flows) {
        try {
          await this.addFlow(flow);
          stats.flows++;

          // Create field relationship edges
          if (flow.readsFields) {
            for (const fieldRef of flow.readsFields) {
              await this.addReadsField(`Flow:${flow.name}`, fieldRef);
              stats.edges++;
            }
          }
          if (flow.writesFields) {
            for (const fieldRef of flow.writesFields) {
              await this.addWritesField(`Flow:${flow.name}`, fieldRef);
              stats.edges++;
            }
          }
        } catch (e) {
          stats.errors.push({ type: 'flow', id: flow.name, error: e.message });
        }
      }
    }

    this.logger.info('Snapshot ingestion complete', stats);
    return stats;
  }

  /**
   * Get graph statistics
   */
  async getStats() {
    return this.client.getStats();
  }

  /**
   * Close the connection
   */
  async close() {
    return this.client.close();
  }
}

export default CosmosGraphService;
