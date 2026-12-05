#!/usr/bin/env node
/**
 * Apply database schema changes for multi-org subdomain support
 */

import { Database } from 'arangojs';

const ORG_ID = '00DU7000006cZZBMA2';

async function applySchemaChanges() {
  console.log('🔄 APPLYING DATABASE SCHEMA CHANGES');
  console.log('==================================\n');

  // Connect to ArangoDB
  const db = new Database({
    url: 'http://localhost:8529',
    auth: { username: 'root', password: 'servient123' }
  });

  try {
    const orgDbName = `org_${ORG_ID}`;

    // Check if org database exists
    const databases = await db.listDatabases();
    const hasOrgDb = databases.includes(orgDbName);

    let orgDb;
    if (hasOrgDb) {
      console.log(`✅ Using existing org database: ${orgDbName}`);
      orgDb = db.database(orgDbName);
    } else {
      console.log(`📋 Creating org database: ${orgDbName}`);
      await db.createDatabase(orgDbName);
      orgDb = db.database(orgDbName);
    }

    // Check if organizations collection exists
    const collections = await orgDb.listCollections();
    const hasOrgsCollection = collections.some(c => c.name === 'organizations');

    if (!hasOrgsCollection) {
      console.log('📋 Creating organizations collection...');
      await orgDb.createCollection('organizations');
    } else {
      console.log('✅ Organizations collection already exists');
    }

    // Apply new indexes for efficient routing
    console.log('🔧 Creating indexes for subdomain routing...');

    const orgsCollection = orgDb.collection('organizations');

    try {
      await orgsCollection.ensureIndex({
        type: 'hash',
        fields: ['subdomain'],
        unique: true,
        name: 'idx_subdomain'
      });
      console.log('  ✅ Created subdomain index');
    } catch (e) {
      console.log('  ⚠️ Subdomain index already exists');
    }

    try {
      await orgsCollection.ensureIndex({
        type: 'hash',
        fields: ['customer_name'],
        name: 'idx_customer_name'
      });
      console.log('  ✅ Created customer_name index');
    } catch (e) {
      console.log('  ⚠️ Customer_name index already exists');
    }

    try {
      await orgsCollection.ensureIndex({
        type: 'hash',
        fields: ['parent_customer'],
        name: 'idx_parent_customer'
      });
      console.log('  ✅ Created parent_customer index');
    } catch (e) {
      console.log('  ⚠️ Parent_customer index already exists');
    }

    // Check if we need to migrate existing organizations
    const existingOrgs = await orgsCollection.all();
    const orgDocs = await existingOrgs.all();

    console.log(`\n📊 Found ${orgDocs.length} existing organizations`);

    // Create default organization if none exist
    if (orgDocs.length === 0) {
      console.log('📋 Creating default organization...');

      const defaultOrg = {
        _key: `org_servient_main_${Date.now()}`,
        customer_name: 'servient',
        subdomain: 'servient-main',
        org_name: 'Servient Platform - Main',
        org_description: 'Default Servient platform organization',
        salesforce_org_id: ORG_ID,
        parent_customer: 'servient',
        department: 'main',
        status: 'active',
        features: ['ai-analysis', 'workflows', 'salesforce-integration', 'mulesoft-discovery'],
        created_at: new Date().toISOString(),
        billing_account: 'servient',
        admin_contact: 'admin@servient.dev'
      };

      await orgsCollection.save(defaultOrg);
      console.log(`  ✅ Created default org: ${defaultOrg._key}`);
    } else {
      // Check if existing orgs need migration to new schema
      for (const org of orgDocs) {
        if (!org.subdomain) {
          console.log(`🔄 Migrating organization: ${org._key}`);

          const updates = {
            customer_name: org.customer_name || 'legacy',
            subdomain: org.subdomain || `legacy-${org._key}`,
            org_name: org.name || org.org_name || 'Legacy Organization',
            parent_customer: org.parent_customer || 'legacy',
            department: org.department || 'main'
          };

          await orgsCollection.update(org._key, updates);
          console.log(`  ✅ Migrated: ${org._key} → subdomain: ${updates.subdomain}`);
        }
      }
    }

    // List final organization structure
    console.log('\n📋 FINAL ORGANIZATION STRUCTURE');
    console.log('===============================');

    const finalOrgs = await orgsCollection.all();
    const finalOrgDocs = await finalOrgs.all();

    for (const org of finalOrgDocs) {
      console.log(`  🏢 ${org.org_name || org.name}`);
      console.log(`     • Key: ${org._key}`);
      console.log(`     • Subdomain: ${org.subdomain || 'N/A'}`);
      console.log(`     • Customer: ${org.customer_name || 'N/A'}`);
      console.log(`     • Department: ${org.department || 'N/A'}`);
      console.log('');
    }

    console.log('✅ DATABASE SCHEMA CHANGES APPLIED SUCCESSFULLY!');
    console.log('Multi-org subdomain support is now active.');

  } catch (error) {
    console.error('❌ Schema update failed:', error.message);
    throw error;
  }
}

// Run schema changes
applySchemaChanges().catch(error => {
  console.error('❌ Failed to apply schema changes:', error);
  process.exit(1);
});