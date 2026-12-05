/**
 * Initialize IR Plans Collection in ArangoDB
 *
 * Creates the ir_plans collection with proper indexes for multi-tenant queries.
 */

import { MultiOrgArangoStore } from '../src/storage/arango-multi-org.js';
import { IR_PLAN_COLLECTION, createIndexes } from '../src/storage/schemas/ir-plan-schema.js';
import config from '../config/index.js';
import { Logger } from '../src/utils/logger.js';

const logger = new Logger('InitIRPlans');

async function initializeCollection() {
  try {
    logger.info('Initializing IR Plans collection...');

    const arango = new MultiOrgArangoStore(config.arango);
    await arango.initialize();

    const db = arango.db;

    // Check if collection exists
    const collections = await db.collections();
    const exists = collections.some(c => c.name === IR_PLAN_COLLECTION);

    if (!exists) {
      logger.info(`Creating collection: ${IR_PLAN_COLLECTION}`);
      await db.createCollection(IR_PLAN_COLLECTION);
      logger.info(`✅ Collection created: ${IR_PLAN_COLLECTION}`);
    } else {
      logger.info(`✅ Collection already exists: ${IR_PLAN_COLLECTION}`);
    }

    // Create indexes
    logger.info('Creating indexes...');
    await createIndexes(db);
    logger.info('✅ Indexes created successfully');

    logger.info('✅ IR Plans collection initialized successfully');

    process.exit(0);
  } catch (error) {
    logger.error('Failed to initialize IR Plans collection', { error: error.message });
    console.error(error);
    process.exit(1);
  }
}

initializeCollection();
