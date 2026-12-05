/**
 * Database Layer Exports
 * Cosmos DB Gremlin graph database for Metalligent Healthcare
 */

export { CosmosGremlinClient } from './CosmosGremlinClient.js';
export { CosmosGraphService } from './CosmosGraphService.js';

// Schema exports
export {
  VertexLabels,
  EdgeLabels,
  VertexSchemas,
  EdgeSchemas,
  SensitivityLevels,
  PHIClassifications,
  IntentModes,
  validateVertex,
  detectPHIClassification,
  getIndexDefinitions
} from './schema/healthcare-graph-schema.js';

/**
 * Create a configured graph service
 */
export async function createGraphService(options = {}) {
  const { CosmosGraphService } = await import('./CosmosGraphService.js');

  const service = new CosmosGraphService({
    endpoint: options.endpoint || process.env.COSMOS_GREMLIN_ENDPOINT,
    primaryKey: options.primaryKey || process.env.COSMOS_PRIMARY_KEY,
    database: options.database || process.env.COSMOS_DATABASE,
    container: options.container || process.env.COSMOS_CONTAINER,
    rejectUnauthorized: options.rejectUnauthorized
  });

  if (options.initialize !== false) {
    await service.initialize();
  }

  return service;
}

export default { createGraphService };
