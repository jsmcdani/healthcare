/**
 * Initialize IR Plan Collection in ArangoDB
 *
 * This script creates the ir_plans collection and indexes for storing
 * Intermediate Representation plans from workflow transformations.
 */

import { Database } from 'arangojs';
import { IR_PLAN_COLLECTION, IR_PLAN_INDEXES } from '../src/storage/schemas/ir-plan-schema.js';
import config from '../config/index.js';

const ARANGO_URL = config.arango.url;
const ARANGO_DB = config.arango.database;
const ARANGO_USER = config.arango.username;
const ARANGO_PASSWORD = config.arango.password;

async function initializeIRPlanCollection() {
  console.log('🚀 Initializing IR Plan Collection...\n');

  try {
    // Connect to ArangoDB
    console.log(`📡 Connecting to ArangoDB at ${ARANGO_URL}...`);
    const db = new Database({
      url: ARANGO_URL,
      databaseName: ARANGO_DB,
      auth: { username: ARANGO_USER, password: ARANGO_PASSWORD }
    });

    // Check connection
    const version = await db.version();
    console.log(`✅ Connected to ArangoDB ${version.version}\n`);

    // Create collection if it doesn't exist
    console.log(`📦 Creating collection: ${IR_PLAN_COLLECTION}...`);
    const collection = db.collection(IR_PLAN_COLLECTION);

    const exists = await collection.exists();
    if (exists) {
      console.log(`⚠️  Collection ${IR_PLAN_COLLECTION} already exists`);
      console.log(`   Updating indexes...\n`);
    } else {
      await collection.create();
      console.log(`✅ Collection ${IR_PLAN_COLLECTION} created successfully\n`);
    }

    // Create indexes
    console.log(`🔍 Creating indexes...`);
    for (const indexDef of IR_PLAN_INDEXES) {
      try {
        await collection.ensureIndex({
          type: indexDef.type,
          fields: indexDef.fields,
          unique: indexDef.unique || false,
          name: indexDef.name
        });
        console.log(`   ✅ Index created: ${indexDef.name} on [${indexDef.fields.join(', ')}]`);
      } catch (error) {
        if (error.message.includes('already exists')) {
          console.log(`   ⚠️  Index exists: ${indexDef.name}`);
        } else {
          throw error;
        }
      }
    }

    console.log('\n📊 Collection Statistics:');
    const count = await collection.count();
    console.log(`   Documents: ${count.count}`);

    const indexes = await collection.indexes();
    console.log(`   Indexes: ${indexes.length}`);

    console.log('\n✅ IR Plan Collection initialized successfully!\n');

    // Display example queries
    console.log('📋 Example Queries:');
    console.log('\n1. Get all IR plans for an org:');
    console.log(`   FOR doc IN ${IR_PLAN_COLLECTION}`);
    console.log(`     FILTER doc.orgId == "<your-org-id>"`);
    console.log(`     SORT doc.createdAt DESC`);
    console.log(`     RETURN doc\n`);

    console.log('2. Get transformation success rate:');
    console.log(`   FOR doc IN ${IR_PLAN_COLLECTION}`);
    console.log(`     FILTER doc.orgId == "<your-org-id>"`);
    console.log(`     COLLECT method = doc.transformationMethod`);
    console.log(`     AGGREGATE count = LENGTH(1),`);
    console.log(`               successful = SUM(doc.deploymentStatus.successful ? 1 : 0)`);
    console.log(`     RETURN { method, count, successRate: successful / count }\n`);

    console.log('3. Compare IR Plan vs Bypass:');
    console.log(`   FOR doc IN ${IR_PLAN_COLLECTION}`);
    console.log(`     FILTER doc.bypassResult != null`);
    console.log(`     RETURN {`);
    console.log(`       workflow: doc.workflowRuleName,`);
    console.log(`       irPlanTokens: doc.llmMetadata.tokensUsed,`);
    console.log(`       bypassTokens: doc.bypassResult.tokensUsed,`);
    console.log(`       preferred: doc.comparisonAnalysis.preferredMethod`);
    console.log(`     }\n`);

  } catch (error) {
    console.error('❌ Error initializing IR Plan collection:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

// Run initialization
initializeIRPlanCollection()
  .then(() => {
    console.log('🎉 Initialization complete!');
    process.exit(0);
  })
  .catch(error => {
    console.error('💥 Initialization failed:', error);
    process.exit(1);
  });
