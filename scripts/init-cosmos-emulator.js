#!/usr/bin/env node
/**
 * Initialize Cosmos DB Emulator
 * Creates the database and Gremlin graph container
 *
 * Run: node scripts/init-cosmos-emulator.js
 */

import { CosmosClient } from '@azure/cosmos';
import dotenv from 'dotenv';

dotenv.config();

const EMULATOR_ENDPOINT = 'https://localhost:8081';
const EMULATOR_KEY = 'C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw==';
const DATABASE_NAME = process.env.COSMOS_DATABASE || 'metalligent';
const CONTAINER_NAME = process.env.COSMOS_CONTAINER || 'healthcare-graph';

async function initializeEmulator() {
  console.log('='.repeat(60));
  console.log('Cosmos DB Emulator - Database Initialization');
  console.log('='.repeat(60));

  // Disable SSL verification for emulator's self-signed cert
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

  const client = new CosmosClient({
    endpoint: EMULATOR_ENDPOINT,
    key: EMULATOR_KEY
  });

  try {
    // Create database
    console.log(`\nCreating database: ${DATABASE_NAME}...`);
    const { database } = await client.databases.createIfNotExists({
      id: DATABASE_NAME
    });
    console.log(`  ✓ Database "${DATABASE_NAME}" ready`);

    // Create Gremlin graph container
    // For Gremlin API, we need a container with /pk as partition key
    console.log(`\nCreating Gremlin graph container: ${CONTAINER_NAME}...`);
    const { container } = await database.containers.createIfNotExists({
      id: CONTAINER_NAME,
      partitionKey: { paths: ['/pk'], kind: 'Hash' },
      indexingPolicy: {
        automatic: true,
        indexingMode: 'consistent',
        includedPaths: [{ path: '/*' }],
        excludedPaths: [{ path: '/"_etag"/?' }]
      }
    });
    console.log(`  ✓ Container "${CONTAINER_NAME}" ready`);

    // Verify
    console.log('\nVerifying setup...');
    const { resources: databases } = await client.databases.readAll().fetchAll();
    console.log(`  Databases: ${databases.map(d => d.id).join(', ')}`);

    const { resources: containers } = await database.containers.readAll().fetchAll();
    console.log(`  Containers in ${DATABASE_NAME}: ${containers.map(c => c.id).join(', ')}`);

    console.log('\n' + '='.repeat(60));
    console.log('Initialization complete!');
    console.log('='.repeat(60));
    console.log('\nYou can now run:');
    console.log('  node scripts/test-cosmos-connection.js');
    console.log('  node scripts/generate-synthetic-data.js');

  } catch (error) {
    console.error('\nError:', error.message);
    if (error.code === 'ECONNREFUSED') {
      console.log('\nMake sure the Cosmos DB Emulator is running!');
    }
    process.exit(1);
  }
}

initializeEmulator();
