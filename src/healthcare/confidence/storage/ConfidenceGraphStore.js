/**
 * ConfidenceGraphStore
 *
 * Graph database storage for confidence models and registry.
 * Uses Cosmos DB Gremlin for persistent storage of model definitions.
 */

import { Logger } from '../../../utils/logger.js';
import {
  ConfidenceModelDefinitionSchema,
  ConfidenceRegistryIndexSchema
} from '../contracts/confidence_registry.v1.js';
import { ConfidenceModelPackEnvelopeSchema } from '../contracts/confidence_pack.v1.js';

export class ConfidenceGraphStore {
  /**
   * @param {Object} gremlinClient - Initialized Gremlin client
   */
  constructor(gremlinClient) {
    this.client = gremlinClient;
    this.logger = new Logger('ConfidenceGraphStore');
  }

  /**
   * Build vertex ID for a confidence model
   */
  buildModelVertexId(modelId, modelVersion) {
    return `ConfidenceModel:${modelId}:${modelVersion}`;
  }

  /**
   * Build vertex ID for a registry
   */
  buildRegistryVertexId(registryId, registryVersion) {
    return `ConfidenceRegistry:${registryId}:${registryVersion}`;
  }

  /**
   * Build vertex ID for a pack
   */
  buildPackVertexId(packId, packVersion) {
    return `ConfidencePack:${packId}:${packVersion}`;
  }

  /**
   * Store a confidence model definition as a vertex
   */
  async storeModelDefinition(model) {
    // Validate
    const validation = ConfidenceModelDefinitionSchema.safeParse(model);
    if (!validation.success) {
      throw new Error(`Invalid model definition: ${validation.error.message}`);
    }

    const vertexId = this.buildModelVertexId(model.modelId, model.modelVersion);

    try {
      const vertex = await this.client.addVertex('ConfidenceModel', {
        id: vertexId,
        pk: model.modelId, // Partition key
        modelId: model.modelId,
        modelVersion: model.modelVersion,
        name: model.name,
        description: model.description || '',
        domain: model.metadata?.domain || 'general',
        status: 'active',
        factorCount: model.factors.length,
        penaltyCount: model.penalties?.length || 0,
        boostCount: model.boosts?.length || 0,
        // Store full definition as JSON string
        definition: JSON.stringify(model),
        createdAt: model.metadata?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });

      this.logger.info(`Stored confidence model: ${model.modelId}:${model.modelVersion}`);
      return vertex;

    } catch (error) {
      this.logger.error(`Failed to store model ${model.modelId}:${model.modelVersion}`, error);
      throw error;
    }
  }

  /**
   * Store a registry index with edges to models
   */
  async storeRegistryIndex(registry) {
    // Validate
    const validation = ConfidenceRegistryIndexSchema.safeParse(registry);
    if (!validation.success) {
      throw new Error(`Invalid registry index: ${validation.error.message}`);
    }

    const vertexId = this.buildRegistryVertexId(registry.registryId, registry.registryVersion);

    try {
      // Create registry vertex
      const vertex = await this.client.addVertex('ConfidenceRegistry', {
        id: vertexId,
        pk: registry.registryId,
        registryId: registry.registryId,
        registryVersion: registry.registryVersion,
        defaultModelId: registry.defaultModelId,
        defaultModelVersion: registry.defaultModelVersion,
        mappingCount: registry.mappings.length,
        status: 'active',
        createdAt: new Date().toISOString()
      });

      // Create edges to models
      for (const mapping of registry.mappings) {
        const modelVertexId = this.buildModelVertexId(mapping.modelId, mapping.modelVersion);

        try {
          await this.client.addEdge(
            vertexId,
            modelVertexId,
            'MAPS_TO',
            {
              priority: mapping.priority || 0,
              intentId: mapping.intentId || null,
              intentMode: mapping.intentMode || null,
              decisionType: mapping.decisionType || null
            }
          );
        } catch (edgeError) {
          this.logger.warn(`Failed to create edge to model ${modelVertexId}`, edgeError);
          // Continue - model may not exist yet
        }
      }

      this.logger.info(`Stored registry index: ${registry.registryId}:${registry.registryVersion}`);
      return vertex;

    } catch (error) {
      this.logger.error(`Failed to store registry ${registry.registryId}`, error);
      throw error;
    }
  }

  /**
   * Store a complete pack envelope
   */
  async storePack(pack) {
    // Validate
    const validation = ConfidenceModelPackEnvelopeSchema.safeParse(pack);
    if (!validation.success) {
      throw new Error(`Invalid pack envelope: ${validation.error.message}`);
    }

    const vertexId = this.buildPackVertexId(pack.pack.packId, pack.pack.packVersion);

    try {
      const vertex = await this.client.addVertex('ConfidencePack', {
        id: vertexId,
        pk: pack.pack.packId,
        packId: pack.pack.packId,
        packVersion: pack.pack.packVersion,
        description: pack.pack.description || '',
        status: pack.governance.status,
        modelCount: pack.pack.models.length,
        requiresApproval: pack.governance.requiresApproval,
        approvedBy: pack.governance.approvedBy || null,
        approvedAt: pack.governance.approvedAt || null,
        // Store full pack as JSON
        envelope: JSON.stringify(pack),
        createdAt: pack.pack.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });

      this.logger.info(`Stored pack: ${pack.pack.packId}:${pack.pack.packVersion}`);
      return vertex;

    } catch (error) {
      this.logger.error(`Failed to store pack ${pack.pack.packId}`, error);
      throw error;
    }
  }

  /**
   * Update pack governance status
   */
  async updatePack(pack) {
    const vertexId = this.buildPackVertexId(pack.pack.packId, pack.pack.packVersion);

    try {
      await this.client.updateVertex(vertexId, {
        status: pack.governance.status,
        approvedBy: pack.governance.approvedBy || null,
        approvedAt: pack.governance.approvedAt || null,
        envelope: JSON.stringify(pack),
        updatedAt: new Date().toISOString()
      });

      this.logger.info(`Updated pack: ${pack.pack.packId}:${pack.pack.packVersion}`);
      return pack;

    } catch (error) {
      this.logger.error(`Failed to update pack ${pack.pack.packId}`, error);
      throw error;
    }
  }

  /**
   * Get a model definition by ID and version
   */
  async getModel(modelId, modelVersion = 'latest') {
    try {
      let vertexId;

      if (modelVersion === 'latest') {
        // Query for latest version
        const query = `
          g.V().hasLabel('ConfidenceModel')
            .has('modelId', '${modelId}')
            .has('status', 'active')
            .order().by('createdAt', desc)
            .limit(1)
        `;
        const results = await this.client.query(query);
        if (results.length === 0) return null;

        const definition = results[0].properties?.definition;
        return definition ? JSON.parse(definition) : null;
      }

      vertexId = this.buildModelVertexId(modelId, modelVersion);
      const result = await this.client.getVertex(vertexId);

      if (!result) return null;

      const definition = result.properties?.definition || result.definition;
      return definition ? JSON.parse(definition) : null;

    } catch (error) {
      this.logger.error(`Failed to get model ${modelId}:${modelVersion}`, error);
      throw error;
    }
  }

  /**
   * Get a pack by ID and version
   */
  async getPack(packId, packVersion) {
    const vertexId = this.buildPackVertexId(packId, packVersion);

    try {
      const result = await this.client.getVertex(vertexId);
      if (!result) return null;

      const envelope = result.properties?.envelope || result.envelope;
      return envelope ? JSON.parse(envelope) : null;

    } catch (error) {
      this.logger.error(`Failed to get pack ${packId}:${packVersion}`, error);
      throw error;
    }
  }

  /**
   * Get the active registry for a given tenant
   */
  async getActiveRegistry(tenant = 'global') {
    try {
      const query = `
        g.V().hasLabel('ConfidenceRegistry')
          .has('status', 'active')
          .order().by('createdAt', desc)
          .limit(1)
      `;

      const results = await this.client.query(query);
      if (results.length === 0) return null;

      // Return the mapping data, not the full definition
      return {
        registryId: results[0].properties?.registryId,
        registryVersion: results[0].properties?.registryVersion,
        defaultModelId: results[0].properties?.defaultModelId,
        defaultModelVersion: results[0].properties?.defaultModelVersion,
        mappingCount: results[0].properties?.mappingCount
      };

    } catch (error) {
      this.logger.error('Failed to get active registry', error);
      throw error;
    }
  }

  /**
   * Find model for a specific context
   */
  async findModelForContext(intentId, intentMode, decisionType) {
    try {
      // Build filter conditions
      const filters = [];
      if (intentId) {
        filters.push(`.has('intentId', '${intentId}')`);
      }
      if (intentMode) {
        filters.push(`.has('intentMode', '${intentMode}')`);
      }
      if (decisionType) {
        filters.push(`.has('decisionType', '${decisionType}')`);
      }

      const filterStr = filters.join('');

      const query = `
        g.V().hasLabel('ConfidenceRegistry')
          .has('status', 'active')
          .outE('MAPS_TO')${filterStr}
          .order().by('priority', desc)
          .inV()
          .limit(1)
      `;

      const results = await this.client.query(query);
      if (results.length === 0) return null;

      const definition = results[0].properties?.definition;
      return definition ? JSON.parse(definition) : null;

    } catch (error) {
      this.logger.error('Failed to find model for context', error);
      throw error;
    }
  }

  /**
   * List all models
   */
  async listModels(options = {}) {
    const { status = 'active', domain, limit = 100 } = options;

    try {
      let query = `g.V().hasLabel('ConfidenceModel')`;

      if (status !== 'all') {
        query += `.has('status', '${status}')`;
      }
      if (domain) {
        query += `.has('domain', '${domain}')`;
      }

      query += `.order().by('createdAt', desc).limit(${limit})`;

      const results = await this.client.query(query);

      return results.map(v => ({
        modelId: v.properties?.modelId,
        modelVersion: v.properties?.modelVersion,
        name: v.properties?.name,
        domain: v.properties?.domain,
        status: v.properties?.status,
        factorCount: v.properties?.factorCount,
        createdAt: v.properties?.createdAt
      }));

    } catch (error) {
      this.logger.error('Failed to list models', error);
      throw error;
    }
  }

  /**
   * List all packs
   */
  async listPacks(options = {}) {
    const { status, limit = 100 } = options;

    try {
      let query = `g.V().hasLabel('ConfidencePack')`;

      if (status) {
        query += `.has('status', '${status}')`;
      }

      query += `.order().by('createdAt', desc).limit(${limit})`;

      const results = await this.client.query(query);

      return results.map(v => ({
        packId: v.properties?.packId,
        packVersion: v.properties?.packVersion,
        description: v.properties?.description,
        status: v.properties?.status,
        modelCount: v.properties?.modelCount,
        approvedBy: v.properties?.approvedBy,
        createdAt: v.properties?.createdAt
      }));

    } catch (error) {
      this.logger.error('Failed to list packs', error);
      throw error;
    }
  }

  /**
   * Deactivate old model versions
   */
  async deactivateOldVersions(modelId, exceptVersion) {
    try {
      const query = `
        g.V().hasLabel('ConfidenceModel')
          .has('modelId', '${modelId}')
          .has('modelVersion', neq('${exceptVersion}'))
          .has('status', 'active')
          .property('status', 'inactive')
      `;

      await this.client.query(query);
      this.logger.info(`Deactivated old versions of model ${modelId}`);

    } catch (error) {
      this.logger.error(`Failed to deactivate old versions of ${modelId}`, error);
      throw error;
    }
  }
}

export default ConfidenceGraphStore;
