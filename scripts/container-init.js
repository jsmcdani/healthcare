#!/usr/bin/env node
/**
 * Container Initialization Script
 * 
 * Automatically sets up:
 * - Database schemas and collections
 * - Cache structure and keys
 * - Default admin user
 * - System organization
 * - Sample customer data (optional)
 * 
 * Usage in container startup:
 *   node scripts/container-init.js
 *   node scripts/container-init.js --with-sample-data
 */

import { program } from 'commander';
import { config } from 'dotenv';
import { Database } from 'arangojs';
import redis from 'redis';
import bcrypt from 'bcrypt';
import { setTimeout as delay } from 'timers/promises';

config();

program
  .name('container-init')
  .description('Initialize containers with schemas, cache, and default data')
  .option('--with-sample-data', 'Include sample customers and orgs')
  .option('--admin-email <email>', 'Default admin email', 'admin@platform.local')
  .option('--admin-password <password>', 'Default admin password', 'Platform2024!')
  .option('--max-wait <seconds>', 'Max wait time for services', '120')
  .parse();

const options = program.opts();

const DB_CONFIG = {
  url: process.env.ARANGO_URL || 'http://arangodb:8529',
  username: process.env.ARANGO_USERNAME || 'root',
  password: process.env.ARANGO_PASSWORD || 'servient123',
  database: process.env.ARANGO_DATABASE || 'servient'
};

const REDIS_CONFIG = {
  url: process.env.REDIS_URL || 'redis://redis:6379',
  password: process.env.REDIS_PASSWORD || 'servient123'
};

async function initializeContainer() {
  console.log('🚀 Starting Container Initialization...');
  console.log(`📧 Default Admin: ${options.adminEmail}`);
  console.log(`🔧 Sample Data: ${options.withSampleData ? 'Yes' : 'No'}`);
  console.log('');

  try {
    // Step 1: Wait for services
    console.log('⏳ Step 1: Waiting for services to be ready...');
    await waitForServices();
    console.log('✅ Services ready');
    console.log('');

    // Step 2: Initialize database
    console.log('📊 Step 2: Initializing database...');
    await initializeDatabase();
    console.log('✅ Database initialized');
    console.log('');

    // Step 3: Initialize cache
    console.log('🗄️ Step 3: Initializing cache structure...');
    await initializeCache();
    console.log('✅ Cache initialized');
    console.log('');

    // Step 4: Create default admin
    console.log('👤 Step 4: Creating default admin user...');
    const adminToken = await createDefaultAdmin();
    console.log('✅ Default admin created');
    console.log('');

    // Step 5: Sample data (optional)
    if (options.withSampleData) {
      console.log('🎯 Step 5: Creating sample data...');
      await createSampleData();
      console.log('✅ Sample data created');
      console.log('');
    }

    // Success summary
    console.log('🎉 Container initialization completed successfully!');
    console.log('');
    console.log('📋 Container Ready State:');
    console.log(`   • Database: ${DB_CONFIG.database} - Fully initialized`);
    console.log(`   • Cache: Redis - Structure ready`);
    console.log(`   • Admin User: ${options.adminEmail}`);
    console.log(`   • Admin Token: ${adminToken.substring(0, 20)}...`);
    console.log('');
    console.log('🔗 Ready for application startup');

  } catch (error) {
    console.error('❌ Container initialization failed:', error.message);
    console.error('Stack:', error.stack);
    process.exit(1);
  }
}

async function waitForServices() {
  const maxWait = parseInt(options.maxWait) * 1000;
  const start = Date.now();

  // Wait for ArangoDB
  console.log('   🔍 Waiting for ArangoDB...');
  while (Date.now() - start < maxWait) {
    try {
      const response = await fetch(`${DB_CONFIG.url}/_api/version`, {
        headers: {
          'Authorization': `Basic ${Buffer.from(`${DB_CONFIG.username}:${DB_CONFIG.password}`).toString('base64')}`
        },
        signal: AbortSignal.timeout(5000)
      });
      if (response.ok) {
        console.log('   ✅ ArangoDB ready');
        break;
      }
    } catch (error) {
      console.log(`   ⏳ ArangoDB not ready... (${Math.floor((Date.now() - start) / 1000)}s)`);
      await delay(2000);
    }
  }

  // Wait for Redis
  console.log('   🔍 Waiting for Redis...');
  let redisReady = false;
  while (Date.now() - start < maxWait && !redisReady) {
    try {
      const client = redis.createClient({
        url: REDIS_CONFIG.url,
        password: REDIS_CONFIG.password,
        socket: { connectTimeout: 5000 }
      });
      await client.connect();
      await client.ping();
      await client.disconnect();
      console.log('   ✅ Redis ready');
      redisReady = true;
    } catch (error) {
      console.log(`   ⏳ Redis not ready... (${Math.floor((Date.now() - start) / 1000)}s)`);
      await delay(2000);
    }
  }

  if (Date.now() - start >= maxWait) {
    throw new Error('Services did not become ready within timeout');
  }
}

async function initializeDatabase() {
  console.log('   📦 Creating database and collections...');
  
  // Connect to system database
  const systemDb = new Database({
    url: DB_CONFIG.url,
    databaseName: '_system'
  });
  await systemDb.useBasicAuth(DB_CONFIG.username, DB_CONFIG.password);

  // Create database
  try {
    await systemDb.createDatabase(DB_CONFIG.database);
    console.log(`   ✅ Created database: ${DB_CONFIG.database}`);
  } catch (error) {
    if (error.message.includes('duplicate')) {
      console.log(`   📊 Database exists: ${DB_CONFIG.database}`);
    } else {
      throw error;
    }
  }

  // Connect to our database
  const db = new Database({
    url: DB_CONFIG.url,
    databaseName: DB_CONFIG.database
  });
  await db.useBasicAuth(DB_CONFIG.username, DB_CONFIG.password);

  // Create all collections
  const collections = [
    'organizations', 'users', 'workflows', 'workflow_executions',
    'customers', 'salesforce_orgs', 'system_events', 'audit_logs',
    'api_usage', 'mcp_requests', 'prompt_templates'
  ];

  for (const collectionName of collections) {
    try {
      await db.collection(collectionName).create();
      console.log(`   ✅ Created: ${collectionName}`);
    } catch (error) {
      if (error.message.includes('duplicate')) {
        console.log(`   📋 Exists: ${collectionName}`);
      } else {
        throw error;
      }
    }
  }

  // Haven Layer collections (vertex collections for metadata graph)
  console.log('   🔮 Creating Haven Layer collections...');
  const havenVertexCollections = ['metadata_fields', 'metadata_objects'];

  for (const collectionName of havenVertexCollections) {
    try {
      await db.collection(collectionName).create();
      console.log(`   ✅ Haven vertex: ${collectionName}`);
    } catch (error) {
      if (error.message.includes('duplicate')) {
        console.log(`   📋 Haven exists: ${collectionName}`);
      } else {
        throw error;
      }
    }
  }

  // Haven Layer edge collections (for dependency graph)
  const havenEdgeCollections = ['field_references', 'object_relationships'];

  for (const collectionName of havenEdgeCollections) {
    try {
      await db.collection(collectionName).create({ type: 3 }); // type: 3 = edge collection
      console.log(`   ✅ Haven edge: ${collectionName}`);
    } catch (error) {
      if (error.message.includes('duplicate')) {
        console.log(`   📋 Haven exists: ${collectionName}`);
      } else {
        throw error;
      }
    }
  }

  // Create indexes
  console.log('   🔍 Creating indexes...');
  
  // Users indexes
  const users = db.collection('users');
  try {
    await users.ensureIndex({ type: 'hash', fields: ['username'], unique: true });
    await users.ensureIndex({ type: 'hash', fields: ['orgId'] });
    console.log('   ✅ User indexes created');
  } catch (error) {
    console.log('   📋 User indexes exist');
  }

  // Customers indexes  
  const customers = db.collection('customers');
  try {
    await customers.ensureIndex({ type: 'hash', fields: ['customerId'], unique: true });
    console.log('   ✅ Customer indexes created');
  } catch (error) {
    console.log('   📋 Customer indexes exist');
  }

  // Organizations indexes
  const orgs = db.collection('organizations');
  try {
    await orgs.ensureIndex({ type: 'hash', fields: ['orgId'], unique: true });
    await orgs.ensureIndex({ type: 'hash', fields: ['salesforceOrgId'], sparse: true });
    console.log('   ✅ Organization indexes created');
  } catch (error) {
    console.log('   📋 Organization indexes exist');
  }

  // Haven Layer indexes (critical for Technical Debt performance)
  console.log('   🔮 Creating Haven Layer indexes...');

  // metadata_fields indexes
  const metadataFields = db.collection('metadata_fields');
  try {
    await metadataFields.ensureIndex({ type: 'hash', fields: ['orgId'] });
    await metadataFields.ensureIndex({ type: 'hash', fields: ['qualifiedApiName'] });
    await metadataFields.ensureIndex({ type: 'hash', fields: ['parentObject'] });
    await metadataFields.ensureIndex({ type: 'hash', fields: ['calculated'] });
    await metadataFields.ensureIndex({ type: 'hash', fields: ['custom'] });
    console.log('   ✅ Haven field indexes created');
  } catch (error) {
    console.log('   📋 Haven field indexes exist');
  }

  // metadata_objects indexes
  const metadataObjects = db.collection('metadata_objects');
  try {
    await metadataObjects.ensureIndex({ type: 'hash', fields: ['orgId'] });
    await metadataObjects.ensureIndex({ type: 'hash', fields: ['qualifiedApiName'] });
    console.log('   ✅ Haven object indexes created');
  } catch (error) {
    console.log('   📋 Haven object indexes exist');
  }

  // field_references edge indexes
  const fieldRefs = db.collection('field_references');
  try {
    await fieldRefs.ensureIndex({ type: 'edge', fields: ['_from', '_to'] });
    await fieldRefs.ensureIndex({ type: 'hash', fields: ['dependencyKind'] });
    console.log('   ✅ Haven edge indexes created');
  } catch (error) {
    console.log('   📋 Haven edge indexes exist');
  }
}

async function initializeCache() {
  console.log('   🔧 Setting up cache structure...');
  
  const client = redis.createClient({
    url: REDIS_CONFIG.url,
    password: REDIS_CONFIG.password
  });
  
  await client.connect();

  // Initialize cache namespaces
  const cacheStructure = {
    'system:initialized': new Date().toISOString(),
    'cache:version': '1.0.0',
    'cache:structure:customers': '{}',
    'cache:structure:orgs': '{}',
    'cache:structure:users': '{}',
    'session:config': JSON.stringify({
      ttl: 3600,
      maxSessions: 1000
    })
  };

  for (const [key, value] of Object.entries(cacheStructure)) {
    await client.set(key, value, { EX: 86400 }); // 24 hour TTL
    console.log(`   ✅ Cache key: ${key}`);
  }

  await client.disconnect();
}

async function createDefaultAdmin() {
  console.log(`   👤 Creating admin user: ${options.adminEmail}...`);
  
  const db = new Database({
    url: DB_CONFIG.url,
    databaseName: DB_CONFIG.database
  });
  await db.useBasicAuth(DB_CONFIG.username, DB_CONFIG.password);

  // Create system organization first
  const systemOrg = {
    _key: 'system-platform',
    orgId: 'system-platform',
    name: 'Platform System',
    type: 'system',
    status: 'active',
    createdAt: new Date().toISOString(),
    settings: {
      features: ['admin:read', 'admin:write', 'admin:delete'],
      limits: { maxUsers: -1 }
    }
  };

  try {
    await db.collection('organizations').save(systemOrg);
    console.log('   ✅ System organization created');
  } catch (error) {
    if (error.message.includes('unique constraint')) {
      console.log('   📋 System organization exists');
    } else {
      throw error;
    }
  }

  // Create admin user
  const passwordHash = await bcrypt.hash(options.adminPassword, 12);
  const adminUser = {
    _key: 'platform-admin',
    username: options.adminEmail,
    passwordHash,
    orgId: 'system-platform',
    permissions: [
      'admin:read', 'admin:write', 'admin:delete',
      'users:read', 'users:write', 
      'orgs:read', 'orgs:write',
      'customers:read', 'customers:write',
      'system:admin'
    ],
    status: 'active',
    createdAt: new Date().toISOString(),
    role: 'platform_admin',
    containerInit: true
  };

  try {
    await db.collection('users').save(adminUser);
    console.log('   ✅ Platform admin user created');
  } catch (error) {
    if (error.message.includes('unique constraint')) {
      console.log('   📋 Platform admin user exists');
    } else {
      throw error;
    }
  }

  // Generate admin token (simplified for container init)
  const tokenPayload = {
    userId: 'platform-admin',
    username: options.adminEmail,
    orgId: 'system-platform',
    permissions: adminUser.permissions,
    containerInit: true
  };

  return Buffer.from(JSON.stringify(tokenPayload)).toString('base64');
}

async function createSampleData() {
  console.log('   🎯 Creating sample customers and orgs...');
  
  const db = new Database({
    url: DB_CONFIG.url,
    databaseName: DB_CONFIG.database
  });
  await db.useBasicAuth(DB_CONFIG.username, DB_CONFIG.password);

  // Sample customers
  const sampleCustomers = [
    {
      _key: 'demo-corp',
      customerId: 'demo-corp',
      name: 'Demo Corporation',
      tier: 'enterprise',
      status: 'active',
      createdAt: new Date().toISOString()
    },
    {
      _key: 'test-company',
      customerId: 'test-company', 
      name: 'Test Company Inc',
      tier: 'professional',
      status: 'active',
      createdAt: new Date().toISOString()
    }
  ];

  for (const customer of sampleCustomers) {
    try {
      await db.collection('customers').save(customer);
      console.log(`   ✅ Sample customer: ${customer.name}`);
    } catch (error) {
      if (error.message.includes('unique constraint')) {
        console.log(`   📋 Customer exists: ${customer.name}`);
      }
    }
  }

  // Sample Salesforce orgs
  const sampleOrgs = [
    {
      _key: 'demo-prod-org',
      orgId: '00D000000000001',
      customerId: 'demo-corp',
      name: 'Demo Production',
      orgType: 'production',
      connectionType: 'R',
      status: 'active',
      createdAt: new Date().toISOString()
    },
    {
      _key: 'demo-sandbox-org',
      orgId: '00D000000000002',
      customerId: 'demo-corp', 
      name: 'Demo Sandbox',
      orgType: 'sandbox',
      connectionType: 'RW',
      status: 'active',
      createdAt: new Date().toISOString()
    }
  ];

  for (const org of sampleOrgs) {
    try {
      await db.collection('salesforce_orgs').save(org);
      console.log(`   ✅ Sample org: ${org.name}`);
    } catch (error) {
      if (error.message.includes('unique constraint')) {
        console.log(`   📋 Org exists: ${org.name}`);
      }
    }
  }
}

// Run initialization
initializeContainer();