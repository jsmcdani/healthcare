/**
 * Regenerate PS Architecture in HAVEN Layer
 * Clears old collections and regenerates with fixed code
 */

import { ServientOrchestrator } from './src/core/ServientOrchestrator.js';
import { Logger } from './src/utils/logger.js';

const logger = new Logger('RegeneratePS');
const ORG_ID = '00DU7000006cZZBMA2';

async function regeneratePSArchitecture() {
  logger.info('🔄 Regenerating PS Architecture in HAVEN Layer');

  const orchestrator = new ServientOrchestrator({
    redis: { url: process.env.REDIS_URL || 'redis://localhost:6379' },
    arango: {
      url: process.env.ARANGODB_URL || 'http://localhost:8529',
      database: process.env.ARANGO_DB_NAME || '_system'
    }
  });

  try {
    // Initialize orchestrator
    await orchestrator.initialize();
    logger.info('✅ Orchestrator initialized');

    const db = orchestrator.arango.db;

    // Step 1: Clear old PS Architecture collections
    logger.info('🗑️  Clearing old PS Architecture collections...');

    const psBricksCollection = `org_${ORG_ID}_ps_bricks`;
    const psgCollection = `org_${ORG_ID}_psg_compositions`;

    try {
      const psBricksExists = await db.collection(psBricksCollection).exists();
      if (psBricksExists) {
        await db.query(`FOR doc IN ${psBricksCollection} REMOVE doc IN ${psBricksCollection}`);
        logger.info(`✅ Cleared ${psBricksCollection}`);
      }
    } catch (error) {
      logger.warn(`Could not clear ${psBricksCollection}:`, error.message);
    }

    try {
      const psgExists = await db.collection(psgCollection).exists();
      if (psgExists) {
        await db.query(`FOR doc IN ${psgCollection} REMOVE doc IN ${psgCollection}`);
        logger.info(`✅ Cleared ${psgCollection}`);
      }
    } catch (error) {
      logger.warn(`Could not clear ${psgCollection}:`, error.message);
    }

    // Step 2: Generate PS Architecture using PermissionRecommendationService
    logger.info('🤖 Generating PS Architecture with fixed code...');

    const permissionRecommendationService = orchestrator.permissionRecommendationService;
    if (!permissionRecommendationService) {
      throw new Error('PermissionRecommendationService not available');
    }

    const psArchitecture = await permissionRecommendationService.generateConsolidationRecommendations(ORG_ID);

    logger.info(`Generated ${psArchitecture.psBricks?.length || 0} PS Bricks and ${psArchitecture.psgCompositions?.length || 0} PSGs`);

    // Validate tier values
    const baseBricks = psArchitecture.psBricks.filter(b => b.tier === 'Base');
    const readBricks = psArchitecture.psBricks.filter(b => b.tier === 'Read');
    const personaBricks = psArchitecture.psBricks.filter(b => b.tier === 'Persona');

    logger.info('📊 Tier validation:');
    logger.info(`  Base tier: ${baseBricks.length} bricks`);
    logger.info(`  Read tier: ${readBricks.length} bricks`);
    logger.info(`  Persona tier: ${personaBricks.length} bricks`);

    // Validate Read bricks have capabilities
    const readBricksWithCapabilities = readBricks.filter(b => b.capabilities && b.capabilities.length > 0);
    logger.info(`  Read bricks with capabilities: ${readBricksWithCapabilities.length}/${readBricks.length}`);

    // Validate PSG tierBreakdown
    const psgsWithTierBreakdown = psArchitecture.psgCompositions.filter(p =>
      p.tierBreakdown &&
      p.tierBreakdown.base && p.tierBreakdown.base !== 'none' &&
      p.tierBreakdown.persona && p.tierBreakdown.persona !== 'none'
    );
    logger.info(`  PSGs with proper tierBreakdown: ${psgsWithTierBreakdown.length}/${psArchitecture.psgCompositions.length}`);

    // Step 3: Store in HAVEN Layer (ArangoDB)
    logger.info('💾 Storing PS Architecture in HAVEN Layer...');

    // Store PS Bricks
    if (psArchitecture.psBricks && psArchitecture.psBricks.length > 0) {
      const bricksCollectionExists = await db.collection(psBricksCollection).exists();
      if (!bricksCollectionExists) {
        await db.createCollection(psBricksCollection);
      }
      const collection = db.collection(psBricksCollection);
      await collection.saveAll(psArchitecture.psBricks);
      logger.info(`✅ Stored ${psArchitecture.psBricks.length} PS Bricks in ${psBricksCollection}`);
    }

    // Store PSG Compositions
    if (psArchitecture.psgCompositions && psArchitecture.psgCompositions.length > 0) {
      const psgCollectionExists = await db.collection(psgCollection).exists();
      if (!psgCollectionExists) {
        await db.createCollection(psgCollection);
      }
      const collection = db.collection(psgCollection);
      await collection.saveAll(psArchitecture.psgCompositions);
      logger.info(`✅ Stored ${psArchitecture.psgCompositions.length} PSGs in ${psgCollection}`);
    }

    logger.info('✅ PS Architecture regenerated successfully!');
    logger.info('');
    logger.info('📌 Next steps:');
    logger.info('   1. Run: node test-ps-bricks-output.js');
    logger.info('   2. Verify tier values are strings (Base, Read, Persona)');
    logger.info('   3. Verify Read bricks have 7-10 capabilities');
    logger.info('   4. Verify PSG tierBreakdown shows actual brick names');

  } catch (error) {
    logger.error('❌ Failed to regenerate PS Architecture:', error);
    process.exit(1);
  } finally {
    await orchestrator.shutdown();
  }
}

regeneratePSArchitecture();
