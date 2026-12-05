#!/usr/bin/env node
/**
 * Setup Intent IR Named Graphs in ArangoDB
 *
 * Creates virtual graph views over existing metadata collections.
 * These graphs are used by Intent IR recipes for filtered traversals.
 *
 * IMPORTANT: This does NOT create new collections or modify existing data.
 * It only creates named graphs (virtual views) over existing collections.
 *
 * Usage:
 *   node scripts/setup-intent-views.mjs
 */

import { Database } from 'arangojs';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

// Load environment variables
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, '..', '.env') });

// Import view definitions
const MetadataViews = {
  field_impact_view: {
    name: 'field_impact_view',
    graphName: 'field_impact_graph',
    description: 'Field impact analysis graph'
  },
  permissions_view: {
    name: 'permissions_view',
    graphName: 'permissions_graph',
    description: 'Permissions exposure graph'
  },
  compliance_view: {
    name: 'compliance_view',
    graphName: 'compliance_graph',
    description: 'Compliance risk graph'
  },
  automation_view: {
    name: 'automation_view',
    graphName: 'automation_graph',
    description: 'Automation overview graph'
  }
};

async function setupIntentViews() {
  console.log('\n=== Setting Up Intent IR Named Graphs ===\n');

  // Connect to ArangoDB
  const dbName = process.env.ARANGO_DATABASE || 'servient';
  const db = new Database({
    url: process.env.ARANGO_URL || 'http://127.0.0.1:8529',
    databaseName: dbName,
    auth: {
      username: process.env.ARANGO_USERNAME || 'root',
      password: process.env.ARANGO_PASSWORD || 'servient123'
    }
  });

  console.log(`✅ Connected to ArangoDB: ${dbName}\n`);

  // Check if metadata collections exist
  console.log('📊 Checking existing collections...');
  const collections = await db.collections();
  const collectionNames = collections.map(c => c.name);

  const requiredCollections = ['metadata_vertices', 'metadata_edges'];
  const missingCollections = requiredCollections.filter(
    name => !collectionNames.includes(name)
  );

  if (missingCollections.length > 0) {
    console.log(`\n⚠️  Missing required collections: ${missingCollections.join(', ')}`);
    console.log('   These collections are created during metadata ingestion.');
    console.log('   Intent IR graphs will be created but won\'t be usable until ingestion runs.\n');
  } else {
    console.log('✅ All required collections exist\n');
  }

  // Define metadata vertex collections (same as existing metadata_graph)
  const vertexCollections = [
    'metadata_code',
    'metadata_fields',
    'metadata_flows',
    'metadata_global_value_sets',
    'metadata_objects',
    'metadata_record_types',
    'metadata_security',
    'metadata_ui'
  ];

  // Define edge collections for each view type
  const viewEdgeCollections = {
    field_impact_graph: [
      'field_references',      // REFERENCE edges
      'flow_references',       // FLOW_USES edges
      'code_references'        // Apex/code references
    ],
    permissions_graph: [
      'security_assignments'   // PERMISSION_GRANTS edges
    ],
    compliance_graph: [
      'field_references',      // FIELD_DEPENDS_ON edges
      'dependencies'           // General dependencies
    ],
    automation_graph: [
      'flow_references',       // Flow references
      'code_references',       // Code/Apex references
      'field_references'       // Field references in automation
    ]
  };

  // Create named graphs for each view
  let createdCount = 0;
  let existingCount = 0;
  let errorCount = 0;

  for (const view of Object.values(MetadataViews)) {
    try {
      console.log(`Creating graph: ${view.graphName}`);
      console.log(`  Description: ${view.description}`);

      const edgeCollections = viewEdgeCollections[view.graphName] || [];

      // Create edge definitions for this graph
      const edgeDefinitions = edgeCollections.map(edgeCollection => ({
        collection: edgeCollection,
        from: vertexCollections,
        to: vertexCollections
      }));

      if (edgeDefinitions.length === 0) {
        console.log(`⚠️  No edge collections defined for ${view.graphName} (skipping)\n`);
        continue;
      }

      await db.createGraph(view.graphName, edgeDefinitions);

      console.log(`✅ Created ${view.graphName}`);
      console.log(`   Edges: ${edgeCollections.join(', ')}\n`);
      createdCount++;

    } catch (error) {
      if (error.errorNum === 1925) {
        // Graph already exists (error code 1925)
        console.log(`⚠️  ${view.graphName} already exists (skipping)\n`);
        existingCount++;
      } else {
        console.error(`❌ Error creating ${view.graphName}:`, error.message, '\n');
        errorCount++;
      }
    }
  }

  // Summary
  console.log('=== Summary ===');
  console.log(`Created:  ${createdCount} graphs`);
  console.log(`Existing: ${existingCount} graphs`);
  console.log(`Errors:   ${errorCount} graphs`);
  console.log();

  // List all graphs
  console.log('📊 Current graphs in database:');
  const graphs = await db.graphs();
  if (graphs.length === 0) {
    console.log('   (none)');
  } else {
    for (const graph of graphs) {
      console.log(`   - ${graph.name}`);
    }
  }
  console.log();

  // Verify Intent IR graphs
  console.log('🔍 Verifying Intent IR graphs:');
  const intentGraphs = graphs.filter(g =>
    Object.values(MetadataViews).some(v => v.graphName === g.name)
  );

  if (intentGraphs.length === Object.keys(MetadataViews).length) {
    console.log(`✅ All ${intentGraphs.length} Intent IR graphs verified\n`);
  } else {
    console.log(`⚠️  Expected ${Object.keys(MetadataViews).length} graphs, found ${intentGraphs.length}\n`);
  }

  console.log('=== Setup Complete ===\n');
}

// Run setup
setupIntentViews()
  .then(() => {
    console.log('✅ Intent IR graph setup completed successfully');
    process.exit(0);
  })
  .catch(error => {
    console.error('\n❌ Setup failed:', error.message);
    console.error(error.stack);
    process.exit(1);
  });
