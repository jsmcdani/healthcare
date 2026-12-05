/**
 * List all collections in ArangoDB to find org IDs
 */
import 'dotenv/config';
import { Database } from 'arangojs';

const db = new Database({
  url: 'http://localhost:8529',
  databaseName: 'servient'
});
db.useBasicAuth('root', 'servient123');

async function listCollections() {
  console.log('Listing all collections in servient database...\n');

  const collections = await db.listCollections();

  // Group by org
  const orgCollections = {};
  const otherCollections = [];

  for (const col of collections) {
    const match = col.name.match(/^org_([^_]+)_(.+)$/);
    if (match) {
      const orgId = match[1];
      const type = match[2];
      if (!orgCollections[orgId]) {
        orgCollections[orgId] = [];
      }
      orgCollections[orgId].push(type);
    } else {
      otherCollections.push(col.name);
    }
  }

  console.log('=== Org Collections ===');
  for (const [orgId, types] of Object.entries(orgCollections)) {
    console.log(`\nOrg ${orgId}:`);
    types.forEach(t => console.log(`  - ${t}`));
  }

  console.log('\n=== Other Collections ===');
  otherCollections.forEach(c => console.log(`  ${c}`));

  // Get counts for each org
  console.log('\n=== Collection Counts ===');
  for (const orgId of Object.keys(orgCollections)) {
    console.log(`\n${orgId}:`);
    for (const type of orgCollections[orgId]) {
      try {
        const col = db.collection(`org_${orgId}_${type}`);
        const count = await col.count();
        console.log(`  ${type}: ${count.count}`);
      } catch (e) {
        console.log(`  ${type}: error - ${e.message}`);
      }
    }
  }
}

listCollections().catch(console.error).finally(() => process.exit(0));
