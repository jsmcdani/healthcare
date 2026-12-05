#!/usr/bin/env node
/**
 * Migrate from per-org collections to shared sharded collections
 *
 * Usage:
 *   node scripts/migrate-to-cluster.mjs --orgId <your-org-id>
 *   node scripts/migrate-to-cluster.mjs --all
 *   node scripts/migrate-to-cluster.mjs --dry-run --orgId <your-org-id>
 */

import { Database } from 'arangojs';

class ClusterMigration {
  constructor(config) {
    this.config = config;
    this.stats = {
      orgs: 0,
      collections: 0,
      documents: 0,
      errors: []
    };
  }

  async connect() {
    this.db = new Database({
      url: this.config.url || 'http://localhost:8529',
      auth: {
        username: this.config.username || 'root',
        password: this.config.password || 'servient123'
      }
    });

    this.db = this.db.database(this.config.database || 'servient');
    console.log(`✅ Connected to ArangoDB: ${this.config.url}`);
  }

  /**
   * Get all orgs from per-org collection names
   */
  async discoverOrgs() {
    const collections = await this.db.listCollections();
    const orgIds = new Set();

    for (const coll of collections) {
      const match = coll.name.match(/^org_([^_]+)_/);
      if (match) {
        orgIds.add(match[1]);
      }
    }

    return Array.from(orgIds);
  }

  /**
   * Map collection type to shared collection name
   */
  mapToSharedCollection(collectionType) {
    const mapping = {
      'technical_debt_items': 'technical_debt_items',
      'technical_debt_history': 'technical_debt_history',
      'technical_debt_remediation': 'technical_debt_remediation',
      'apex_classes': 'metadata_vertices',
      'flows': 'metadata_vertices',
      'validation_rules': 'metadata_vertices',
      'objects': 'metadata_vertices',
      'fields': 'metadata_vertices',
      'workflows': 'metadata_vertices',
      'process_builders': 'metadata_vertices'
    };

    return mapping[collectionType] || 'metadata_vertices';
  }

  /**
   * Ensure shared collections exist with shard configuration
   */
  async ensureSharedCollections() {
    console.log('\\n📦 Ensuring shared collections exist...');

    const shardConfig = {
      numberOfShards: 6,
      replicationFactor: 2,
      writeConcern: 1
    };

    const collections = [
      {
        name: 'metadata_vertices',
        config: { ...shardConfig, shardKeys: ['orgId', '_key'] }
      },
      {
        name: 'metadata_edges',
        config: { ...shardConfig, shardKeys: ['orgId', '_from'] },
        type: 'edge'
      },
      {
        name: 'technical_debt_items',
        config: { ...shardConfig, shardKeys: ['orgId', '_key'] }
      },
      {
        name: 'technical_debt_history',
        config: { ...shardConfig, shardKeys: ['orgId', 'snapshotDate'] }
      },
      {
        name: 'technical_debt_remediation',
        config: { ...shardConfig, shardKeys: ['orgId', '_key'] }
      }
    ];

    for (const { name, config, type } of collections) {
      const collection = this.db.collection(name);
      const exists = await collection.exists();

      if (!exists) {
        if (type === 'edge') {
          await this.db.createEdgeCollection(name, config);
        } else {
          await this.db.createCollection(name, config);
        }
        console.log(`  ✅ Created sharded collection: ${name}`);
      } else {
        console.log(`  ⏭️  Collection already exists: ${name}`);
      }
    }
  }

  /**
   * Migrate a single org's data
   */
  async migrateOrg(orgId, dryRun = false) {
    console.log(`\\n🔄 Migrating org: ${orgId}`);

    const collections = await this.db.listCollections();
    const orgCollections = collections.filter(c => c.name.startsWith(`org_${orgId}_`));

    console.log(`  Found ${orgCollections.length} collections for org ${orgId}`);

    for (const collInfo of orgCollections) {
      const collectionType = collInfo.name.replace(`org_${orgId}_`, '');
      const sharedCollection = this.mapToSharedCollection(collectionType);

      await this.migrateCollection(orgId, collInfo.name, collectionType, sharedCollection, dryRun);
    }

    this.stats.orgs++;
  }

  /**
   * Migrate documents from per-org collection to shared collection
   */
  async migrateCollection(orgId, sourceCollName, collectionType, targetCollName, dryRun) {
    const sourceCollection = this.db.collection(sourceCollName);
    const targetCollection = this.db.collection(targetCollName);

    // Count documents
    const count = await sourceCollection.count();
    console.log(`    📋 ${sourceCollName} → ${targetCollName}: ${count.count} documents`);

    if (count.count === 0) {
      return;
    }

    if (dryRun) {
      console.log(`    ⏭️  DRY RUN - would migrate ${count.count} documents`);
      return;
    }

    try {
      // Read all documents from source
      const cursor = await this.db.query(`
        FOR doc IN ${sourceCollName}
          RETURN doc
      `);

      const documents = await cursor.all();

      // Transform and insert into target
      const transformedDocs = documents.map(doc => ({
        ...doc,
        orgId,  // Ensure orgId is set
        type: collectionType,  // Add type field for shared collection
        _key: undefined,  // Let ArangoDB generate new _key
        _id: undefined,
        _rev: undefined
      }));

      // Batch insert
      const batchSize = 1000;
      for (let i = 0; i < transformedDocs.length; i += batchSize) {
        const batch = transformedDocs.slice(i, i + batchSize);
        await targetCollection.saveAll(batch);
        console.log(`      ✅ Migrated ${Math.min(i + batchSize, transformedDocs.length)}/${transformedDocs.length}`);
      }

      this.stats.collections++;
      this.stats.documents += documents.length;

    } catch (error) {
      console.error(`    ❌ Error migrating ${sourceCollName}:`, error.message);
      this.stats.errors.push({
        collection: sourceCollName,
        error: error.message
      });
    }
  }

  /**
   * Verify migration
   */
  async verifyMigration(orgId) {
    console.log(`\\n🔍 Verifying migration for org: ${orgId}`);

    const sharedCollections = [
      'metadata_vertices',
      'metadata_edges',
      'technical_debt_items',
      'technical_debt_history',
      'technical_debt_remediation'
    ];

    for (const collName of sharedCollections) {
      const cursor = await this.db.query(`
        FOR doc IN ${collName}
          FILTER doc.orgId == @orgId
          COLLECT WITH COUNT INTO count
          RETURN count
      `, { orgId });

      const count = (await cursor.all())[0] || 0;
      console.log(`  ${collName}: ${count} documents`);
    }
  }

  /**
   * Print migration summary
   */
  printSummary() {
    console.log('\\n' + '='.repeat(60));
    console.log('MIGRATION SUMMARY');
    console.log('='.repeat(60));
    console.log(`Orgs migrated: ${this.stats.orgs}`);
    console.log(`Collections migrated: ${this.stats.collections}`);
    console.log(`Documents migrated: ${this.stats.documents}`);

    if (this.stats.errors.length > 0) {
      console.log(`\\nErrors: ${this.stats.errors.length}`);
      this.stats.errors.forEach(err => {
        console.log(`  ❌ ${err.collection}: ${err.error}`);
      });
    } else {
      console.log('\\n✅ Migration completed successfully!');
    }
    console.log('='.repeat(60));
  }
}

// Parse command line arguments
function parseArgs() {
  const args = process.argv.slice(2);
  const config = {
    url: process.env.ARANGO_URL || 'http://localhost:8529',
    username: process.env.ARANGO_USERNAME || 'root',
    password: process.env.ARANGO_PASSWORD || 'servient123',
    database: process.env.ARANGO_DATABASE || 'servient',
    orgId: null,
    all: false,
    dryRun: false,
    verify: false
  };

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--orgId' && args[i + 1]) {
      config.orgId = args[i + 1];
      i++;
    } else if (args[i] === '--all') {
      config.all = true;
    } else if (args[i] === '--dry-run') {
      config.dryRun = true;
    } else if (args[i] === '--verify') {
      config.verify = true;
    }
  }

  return config;
}

// Main execution
async function main() {
  const config = parseArgs();

  console.log('🚀 ArangoDB Cluster Migration');
  console.log('========================================');
  console.log(`Database: ${config.database}`);
  console.log(`Dry run: ${config.dryRun ? 'YES' : 'NO'}`);

  if (!config.orgId && !config.all) {
    console.error('\\n❌ Error: Specify --orgId <orgId> or --all');
    console.log('\\nUsage:');
    console.log('  node scripts/migrate-to-cluster.mjs --orgId <your-org-id>');
    console.log('  node scripts/migrate-to-cluster.mjs --all');
    console.log('  node scripts/migrate-to-cluster.mjs --dry-run --orgId <your-org-id>');
    console.log('  node scripts/migrate-to-cluster.mjs --verify --orgId <your-org-id>');
    process.exit(1);
  }

  const migration = new ClusterMigration(config);
  await migration.connect();

  // Ensure shared collections exist
  await migration.ensureSharedCollections();

  // Get orgs to migrate
  let orgs = [];
  if (config.all) {
    orgs = await migration.discoverOrgs();
    console.log(`\\nDiscovered ${orgs.length} orgs: ${orgs.join(', ')}`);
  } else {
    orgs = [config.orgId];
  }

  // Migrate each org
  for (const orgId of orgs) {
    await migration.migrateOrg(orgId, config.dryRun);

    if (config.verify) {
      await migration.verifyMigration(orgId);
    }
  }

  migration.printSummary();
}

main().catch(error => {
  console.error('\\n❌ Migration failed:', error);
  process.exit(1);
});
