// Create organization using Universal Entity Registry
import dotenv from 'dotenv';
import { Database } from 'arangojs';
import redis from 'redis';

dotenv.config();

async function getOrgIdFromRegistry() {
  try {
    const response = await fetch('http://localhost:3001/api/org/context');
    const data = await response.json();
    if (data.success && data.data?.orgId) return data.data.orgId;
  } catch (e) { /* ignore */ }
  return null;
}

const orgId = process.argv[2] || await getOrgIdFromRegistry();
const orgName = process.argv[3] || 'CSCSW FULL';

if (!orgId) {
  console.error('No org ID provided. Usage: node scripts/create-org-uer.mjs <orgId> [orgName]');
  process.exit(1);
}

async function createOrganization() {
  console.log('🏢 Creating organization via Universal Entity Registry...');
  console.log(`   Org ID: ${orgId}`);
  console.log(`   Name: ${orgName}`);

  // Connect to ArangoDB
  const db = new Database({
    url: process.env.ARANGO_URL || 'http://127.0.0.1:8529',
    databaseName: process.env.ARANGO_DATABASE || 'servient',
    auth: {
      username: process.env.ARANGO_USERNAME || 'root',
      password: process.env.ARANGO_PASSWORD || 'servient123'
    }
  });

  // Connect to Redis
  const redisClient = redis.createClient({
    url: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
    password: process.env.REDIS_PASSWORD || 'servient123'
  });
  await redisClient.connect();

  try {
    // Create entity in UER (registry_organizations collection)
    const collection = db.collection('registry_organizations');

    const entity = {
      type: 'organization',
      id: orgId,
      name: orgName,
      status: 'active',
      tier: 'enterprise',
      connections: [
        {
          type: 'salesforce',
          connectionId: `sf:${orgId}`,
          status: 'active',
          credentials: 'managed_via_oauth'
        }
      ],
      policies: {
        caching: { strategy: 'full', ttl: 3600 },
        ingestion: { enabled: true, schedule: 'daily' },
        features: { aiRecommendations: true, techDebt: true }
      },
      metadata: {
        region: 'US',
        customFields: {}
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const result = await collection.save(entity);
    console.log(`✅ Created organization in UER: ${result._key}`);

    // Cache in Redis
    await redisClient.setEx(
      `entity:organization:${orgId}`,
      3600,
      JSON.stringify({ ...entity, _key: result._key, _id: result._id })
    );
    console.log(`✅ Cached in Redis: entity:organization:${orgId}`);

    // Also create in old organizations collection for backward compatibility
    const orgsCollection = db.collection('organizations');
    const oldOrg = {
      orgId: orgId,
      name: orgName,
      active: true,
      createdAt: new Date().toISOString()
    };
    await orgsCollection.save(oldOrg);
    console.log(`✅ Created in organizations collection (backward compat)`);

    console.log('\n🎉 Organization created successfully!');
    console.log('\n📝 Next steps:');
    console.log('1. npm run dev');
    console.log(`2. Visit http://localhost:3001`);

  } catch (error) {
    console.error('❌ Failed to create organization:', error);
    throw error;
  } finally {
    await redisClient.quit();
  }
}

createOrganization().catch(console.error);
