import { Database } from 'arangojs';

const db = new Database({
  url: 'http://localhost:8529',
  databaseName: 'servient',
  auth: { username: 'root', password: 'servient123' }
});

console.log('\n=== Removing Test Org (00D-TEST-BSR) ===\n');

try {
  const collection = db.collection('registry_organizations');

  // Delete the test org
  const deleteQuery = `
    FOR org IN registry_organizations
      FILTER org.id == "org:00D-TEST-BSR"
      REMOVE org IN registry_organizations
      RETURN OLD
  `;

  const cursor = await db.query(deleteQuery);
  const deleted = await cursor.all();

  if (deleted.length > 0) {
    console.log('✅ Removed test org:', deleted[0].id);
  } else {
    console.log('❌ Test org not found');
  }

  // Also delete test org policy if it exists
  const policyQuery = `
    FOR policy IN registry_policies
      FILTER policy.id == "policy:org:00D-TEST-BSR:default"
      REMOVE policy IN registry_policies
      RETURN OLD
  `;

  const policyCursor = await db.query(policyQuery);
  const deletedPolicies = await policyCursor.all();

  if (deletedPolicies.length > 0) {
    console.log('✅ Removed test org policy');
  }

  console.log('\n✅ Test org cleanup complete');
  console.log('Now only the real org (00Dcf000002TDjzEAG) remains');

} catch (error) {
  console.error('❌ Error:', error.message);
}
