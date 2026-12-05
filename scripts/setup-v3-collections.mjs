/**
 * Setup V3 Collections for Advanced Graph Analytics
 *
 * Creates the following collections per the v3 architecture:
 * - motifs: Reusable graph patterns (FIELD_PERMISSION_CHAIN, AUTOMATION_TRIGGER_CASCADE)
 * - pattern_instances: Detected instances of motifs in the org's graph
 * - node_stats: Centrality, clustering, and risk metrics per node
 * - recipe_executions: Audit log of recipe runs
 * - motif_recipe_stats: Stats for motif-recipe associations
 *
 * Usage:
 *   node scripts/setup-v3-collections.mjs <orgId>
 *
 * Example:
 *   node scripts/setup-v3-collections.mjs <your-org-id>
 */

import { Database } from 'arangojs';
import dotenv from 'dotenv';

dotenv.config();

const ARANGO_URL = process.env.ARANGO_URL || 'http://localhost:8529';
const ARANGO_USER = process.env.ARANGO_USER || 'root';
const ARANGO_PASSWORD = process.env.ARANGO_PASSWORD || 'servient123';
const ARANGO_DATABASE = process.env.ARANGO_DATABASE || 'servient';

// V3 Collection Definitions
const V3_COLLECTIONS = {
  // Global collections (not org-scoped)
  global: [
    {
      name: 'motifs',
      type: 'document',
      description: 'Reusable graph patterns for detection',
      indexes: [
        { type: 'persistent', fields: ['name'], unique: true },
        { type: 'persistent', fields: ['category'] }
      ]
    },
    {
      name: 'recipe_executions',
      type: 'document',
      description: 'Audit log of recipe runs',
      indexes: [
        { type: 'persistent', fields: ['orgId', 'recipeId'] },
        { type: 'persistent', fields: ['executedAt'] }
      ]
    },
    {
      name: 'motif_recipe_stats',
      type: 'document',
      description: 'Statistics for motif-recipe associations',
      indexes: [
        { type: 'persistent', fields: ['motifId', 'recipeId'] }
      ]
    },
    {
      name: 'snapshots',
      type: 'document',
      description: 'Ingestion snapshots for versioning and change tracking',
      indexes: [
        { type: 'persistent', fields: ['orgId'] },
        { type: 'persistent', fields: ['createdAt'] },
        { type: 'persistent', fields: ['orgId', 'createdAt'] }
      ]
    }
  ],
  // Org-scoped collections (created per org)
  orgScoped: [
    {
      suffix: 'pattern_instances',
      type: 'document',
      description: 'Detected instances of motifs in the org graph',
      indexes: [
        { type: 'persistent', fields: ['motifId'] },
        { type: 'persistent', fields: ['detectedAt'] },
        { type: 'persistent', fields: ['riskScore'] }
      ]
    },
    {
      suffix: 'node_stats',
      type: 'document',
      description: 'Centrality, clustering, and risk metrics per node',
      indexes: [
        { type: 'persistent', fields: ['nodeType'] },
        { type: 'persistent', fields: ['inDegree'] },
        { type: 'persistent', fields: ['outDegree'] },
        { type: 'persistent', fields: ['riskScore'] }
      ]
    }
  ]
};

// Pre-defined motifs for pattern detection
const SEED_MOTIFS = [
  {
    _key: 'FIELD_PERMISSION_CHAIN',
    name: 'Field Permission Chain',
    category: 'security',
    description: 'Permission exposure through multiple permission sets/profiles',
    pattern: {
      type: 'path',
      start: 'field',
      traversal: 'INBOUND',
      edge_types: ['GRANTS_ACCESS'],
      end: 'user',
      min_depth: 1,
      max_depth: 3
    },
    risk_weights: {
      sensitive_field: 2.0,
      admin_profile: 0.5,
      integration_user: 1.5
    }
  },
  {
    _key: 'AUTOMATION_TRIGGER_CASCADE',
    name: 'Automation Trigger Cascade',
    category: 'complexity',
    description: 'Flow/Trigger chains that cascade changes across objects',
    pattern: {
      type: 'path',
      start: 'flow|apex_trigger',
      traversal: 'OUTBOUND',
      edge_types: ['TRIGGERS', 'UPDATES_FIELD'],
      end: 'flow|apex_trigger',
      min_depth: 2,
      max_depth: 5
    },
    risk_weights: {
      circular_reference: 3.0,
      cross_object: 1.5,
      bulk_operation: 2.0
    }
  },
  {
    _key: 'FIELD_USAGE_HUB',
    name: 'Field Usage Hub',
    category: 'dependency',
    description: 'Fields with high inbound edges (heavily referenced)',
    pattern: {
      type: 'centrality',
      node_type: 'field',
      metric: 'in_degree',
      threshold: 10
    },
    risk_weights: {
      standard_field: 1.0,
      custom_field: 1.5,
      formula_field: 2.0
    }
  },
  {
    _key: 'ORPHAN_AUTOMATION',
    name: 'Orphan Automation',
    category: 'cleanup',
    description: 'Flows/triggers with no inbound references (potentially unused)',
    pattern: {
      type: 'centrality',
      node_type: 'flow|apex_trigger',
      metric: 'in_degree',
      threshold: 0
    },
    risk_weights: {
      inactive: 0.5,
      active_orphan: 2.0
    }
  },
  {
    _key: 'VALIDATION_COVERAGE_GAP',
    name: 'Validation Coverage Gap',
    category: 'quality',
    description: 'Required fields without validation rules',
    pattern: {
      type: 'missing_edge',
      from_type: 'field',
      to_type: 'validation_rule',
      edge_type: 'VALIDATED_BY',
      filter: { required: true }
    },
    risk_weights: {
      picklist: 1.5,
      lookup: 2.0,
      text: 1.0
    }
  }
];

async function setupV3Collections(orgId) {
  console.log('='.repeat(60));
  console.log('V3 Collection Setup');
  console.log('='.repeat(60));

  const db = new Database({
    url: ARANGO_URL,
    databaseName: ARANGO_DATABASE,
    auth: { username: ARANGO_USER, password: ARANGO_PASSWORD }
  });

  // 1. Create global collections
  console.log('\n📦 Creating global collections...');
  for (const collDef of V3_COLLECTIONS.global) {
    try {
      const collection = db.collection(collDef.name);
      const exists = await collection.exists();

      if (!exists) {
        if (collDef.type === 'edge') {
          await db.createEdgeCollection(collDef.name);
        } else {
          await db.createCollection(collDef.name);
        }
        console.log(`   ✅ Created: ${collDef.name}`);
      } else {
        console.log(`   ⏭️  Exists: ${collDef.name}`);
      }

      // Create indexes
      for (const idx of collDef.indexes || []) {
        try {
          await collection.ensureIndex(idx);
        } catch (e) {
          // Index may already exist
        }
      }
    } catch (error) {
      console.log(`   ❌ Error creating ${collDef.name}: ${error.message}`);
    }
  }

  // 2. Create org-scoped collections
  if (orgId) {
    console.log(`\n📦 Creating org-scoped collections for ${orgId}...`);
    for (const collDef of V3_COLLECTIONS.orgScoped) {
      const collectionName = `org_${orgId}_${collDef.suffix}`;
      try {
        const collection = db.collection(collectionName);
        const exists = await collection.exists();

        if (!exists) {
          if (collDef.type === 'edge') {
            await db.createEdgeCollection(collectionName);
          } else {
            await db.createCollection(collectionName);
          }
          console.log(`   ✅ Created: ${collectionName}`);
        } else {
          console.log(`   ⏭️  Exists: ${collectionName}`);
        }

        // Create indexes
        for (const idx of collDef.indexes || []) {
          try {
            await collection.ensureIndex(idx);
          } catch (e) {
            // Index may already exist
          }
        }
      } catch (error) {
        console.log(`   ❌ Error creating ${collectionName}: ${error.message}`);
      }
    }
  }

  // 3. Seed motifs
  console.log('\n🧬 Seeding motif definitions...');
  const motifsCollection = db.collection('motifs');

  for (const motif of SEED_MOTIFS) {
    try {
      await motifsCollection.save(motif, { overwriteMode: 'update' });
      console.log(`   ✅ Motif: ${motif.name}`);
    } catch (error) {
      if (error.errorNum === 1210) {
        // Duplicate key - update instead
        try {
          await motifsCollection.update(motif._key, motif);
          console.log(`   🔄 Updated: ${motif.name}`);
        } catch (e) {
          console.log(`   ⚠️  ${motif.name}: ${e.message}`);
        }
      } else {
        console.log(`   ❌ ${motif.name}: ${error.message}`);
      }
    }
  }

  // 4. Summary
  console.log('\n' + '='.repeat(60));
  console.log('V3 Collections Setup Complete!');
  console.log('='.repeat(60));

  console.log('\n📊 Collections created:');
  console.log('   Global:');
  for (const c of V3_COLLECTIONS.global) {
    console.log(`     - ${c.name}: ${c.description}`);
  }

  if (orgId) {
    console.log(`\n   Org-scoped (${orgId}):`);
    for (const c of V3_COLLECTIONS.orgScoped) {
      console.log(`     - org_${orgId}_${c.suffix}: ${c.description}`);
    }
  }

  console.log(`\n🧬 Motifs seeded: ${SEED_MOTIFS.length}`);
  for (const m of SEED_MOTIFS) {
    console.log(`     - ${m._key}: ${m.description}`);
  }
}

// Main
const orgId = process.argv[2];

setupV3Collections(orgId)
  .then(() => process.exit(0))
  .catch(err => {
    console.error('Setup failed:', err);
    process.exit(1);
  });
