import { Database } from 'arangojs';

const {
  ARANGO_URL = 'http://localhost:8529',
  ARANGO_DB = 'servient',
  ARANGO_USERNAME = 'root',
  ARANGO_PASSWORD = 'servient123'
} = process.env;

const orgId = process.argv[2];

if (!orgId) {
  console.error('Usage: node scripts/remove-org-from-registry.mjs <ORG_ID>');
  console.error('Example: node scripts/remove-org-from-registry.mjs <your-salesforce-org-id>');
  process.exit(1);
}

const db = new Database({
  url: ARANGO_URL,
  databaseName: ARANGO_DB,
  auth: { username: ARANGO_USERNAME, password: ARANGO_PASSWORD }
});

const registryId = `org:${orgId}`;

async function removeOrg() {
  console.log(`\n=== Registry Cleanup: ${orgId} ===\n`);
  try {
    const policyCursor = await db.query(
      `
        FOR policy IN registry_policies
          FILTER STARTS_WITH(policy.id, CONCAT('policy:org:', @orgId))
          REMOVE policy IN registry_policies
          RETURN policy.id
      `,
      { orgId }
    );
    const removedPolicies = await policyCursor.all();

    const orgCursor = await db.query(
      `
        FOR org IN registry_organizations
          FILTER org.id == @registryId
          REMOVE org IN registry_organizations
          RETURN org.id
      `,
      { registryId }
    );
    const removedOrgs = await orgCursor.all();

    if (removedOrgs.length === 0 && removedPolicies.length === 0) {
      console.log('ℹ️  No registry entries found for that org.');
    } else {
      if (removedOrgs.length > 0) {
        console.log(`🗑️  Removed organization record: ${removedOrgs[0]}`);
      }
      if (removedPolicies.length > 0) {
        console.log(`🗑️  Removed ${removedPolicies.length} policy record(s).`);
      }
    }

    console.log('\n✅ Registry cleanup complete.\n');
  } catch (error) {
    console.error('❌ Error removing org from registry:', error.message);
    process.exit(1);
  }
}

removeOrg();
