/**
 * Setup Named Graphs for Dynamic Traversal
 *
 * Creates ArangoDB named graphs that enable:
 * - Hypothetical analysis ("what uses Lead.Status?")
 * - Blast radius ("what breaks if I delete this field?")
 * - Dependency analysis ("what does this flow depend on?")
 *
 * Usage:
 *   node scripts/setup-graph-views.mjs <orgId>
 *
 * Example:
 *   node scripts/setup-graph-views.mjs <your-org-id>
 */

import { Database } from 'arangojs';
import dotenv from 'dotenv';

dotenv.config();

const ARANGO_URL = process.env.ARANGO_URL || 'http://localhost:8529';
const ARANGO_USER = process.env.ARANGO_USER || 'root';
const ARANGO_PASSWORD = process.env.ARANGO_PASSWORD || 'servient123';
const ARANGO_DATABASE = process.env.ARANGO_DATABASE || 'servient';

async function setupGraphViews(orgId) {
  console.log(`Setting up named graphs for org: ${orgId}`);

  const db = new Database({
    url: ARANGO_URL,
    databaseName: ARANGO_DATABASE,
    auth: { username: ARANGO_USER, password: ARANGO_PASSWORD }
  });

  // Define edge collection for this org
  const edgeCollection = `org_${orgId}_edges`;

  // Define node collections for this org
  const nodeCollections = [
    `org_${orgId}_fields`,
    `org_${orgId}_flows`,
    `org_${orgId}_apex_classes`,
    `org_${orgId}_apex_triggers`,
    `org_${orgId}_validation_rules`,
    `org_${orgId}_layouts`,
    `org_${orgId}_flexipages`,
    `org_${orgId}_reports`,
    `org_${orgId}_dashboards`,
    `org_${orgId}_profiles`,
    `org_${orgId}_permission_sets`,
    `org_${orgId}_users`
  ];

  // Ensure edge collection exists
  try {
    const edgeColl = db.collection(edgeCollection);
    const exists = await edgeColl.exists();
    if (!exists) {
      await db.createEdgeCollection(edgeCollection);
      console.log(`✅ Created edge collection: ${edgeCollection}`);
    } else {
      console.log(`   Edge collection exists: ${edgeCollection}`);
    }
  } catch (error) {
    console.error(`❌ Failed to create edge collection:`, error.message);
    return;
  }

  // Create named graphs

  // 1. Field Impact Graph - for "what uses this field?" queries
  const fieldImpactGraphName = `field_impact_graph_${orgId}`;
  try {
    const existingGraphs = await db.listGraphs();
    const graphExists = existingGraphs.some(g => g._key === fieldImpactGraphName);

    if (!graphExists) {
      await db.createGraph(fieldImpactGraphName, [
        {
          collection: edgeCollection,
          from: nodeCollections,
          to: [`org_${orgId}_fields`]
        }
      ]);
      console.log(`✅ Created graph: ${fieldImpactGraphName}`);
    } else {
      console.log(`   Graph exists: ${fieldImpactGraphName}`);
    }
  } catch (error) {
    console.log(`   Graph ${fieldImpactGraphName}: ${error.message}`);
  }

  // 2. Metadata Dependencies Graph - for full dependency analysis
  const dependencyGraphName = `metadata_graph_${orgId}`;
  try {
    const existingGraphs = await db.listGraphs();
    const graphExists = existingGraphs.some(g => g._key === dependencyGraphName);

    if (!graphExists) {
      await db.createGraph(dependencyGraphName, [
        {
          collection: edgeCollection,
          from: nodeCollections,
          to: nodeCollections
        }
      ]);
      console.log(`✅ Created graph: ${dependencyGraphName}`);
    } else {
      console.log(`   Graph exists: ${dependencyGraphName}`);
    }
  } catch (error) {
    console.log(`   Graph ${dependencyGraphName}: ${error.message}`);
  }

  // 3. Create indexes for efficient traversal
  console.log('\nCreating indexes for efficient traversal...');

  try {
    const edgeColl = db.collection(edgeCollection);

    // Index on _from for outbound traversal
    await edgeColl.ensureIndex({
      type: 'persistent',
      fields: ['_from'],
      name: 'idx_from'
    });

    // Index on _to for inbound traversal (blast radius)
    await edgeColl.ensureIndex({
      type: 'persistent',
      fields: ['_to'],
      name: 'idx_to'
    });

    // Composite index for edge type queries
    await edgeColl.ensureIndex({
      type: 'persistent',
      fields: ['edgeType', '_to'],
      name: 'idx_edgetype_to'
    });

    console.log('✅ Created traversal indexes');
  } catch (error) {
    console.log(`   Index creation: ${error.message}`);
  }

  console.log('\n✅ Graph setup complete!');
  console.log('\nExample AQL queries:');
  console.log(`
  // Find all metadata that references Lead.Status
  FOR v, e, p IN 1..3 INBOUND 'org_${orgId}_fields/Lead_Status'
    GRAPH '${fieldImpactGraphName}'
    RETURN { type: e.sourceType, name: e.sourceName, edgeType: e.edgeType }

  // Blast radius: what breaks if Lead.Status is deleted?
  FOR v, e, p IN 1..5 INBOUND 'org_${orgId}_fields/Lead_Status'
    GRAPH '${dependencyGraphName}'
    RETURN DISTINCT {
      depth: LENGTH(p.edges),
      type: PARSE_IDENTIFIER(v._id).collection,
      name: v.fullName || v.name,
      path: p.edges[*].sourceName
    }
  `);
}

// Main
const orgId = process.argv[2];
if (!orgId) {
  console.error('Usage: node scripts/setup-graph-views.mjs <orgId>');
  console.error('Example: node scripts/setup-graph-views.mjs <your-org-id>');
  process.exit(1);
}

setupGraphViews(orgId)
  .then(() => process.exit(0))
  .catch(err => {
    console.error('Setup failed:', err);
    process.exit(1);
  });
