const { Database } = require('arangojs');

const db = new Database({
  url: 'http://localhost:8529',
  databaseName: 'servient',
  auth: { username: 'root', password: 'servient123' }
});

const orgId = '00Dcf000002TDjzEAG';

async function testJaccardThreshold() {
  console.log('Testing Jaccard with threshold 0.3...\n');

  const query = `
    FOR u1 IN org_${orgId}_user_capabilities
      LIMIT 10
      FOR u2 IN org_${orgId}_user_capabilities
        FILTER u1._key < u2._key

        LET intersection = LENGTH(INTERSECTION(u1.capabilities, u2.capabilities))
        LET union = LENGTH(UNION(u1.capabilities, u2.capabilities))
        LET jaccard = union > 0 ? intersection / union : 0

        FILTER jaccard >= 0.3

        RETURN {
          u1: u1.userId,
          u2: u2.userId,
          jaccard: ROUND(jaccard * 100) / 100,
          u1Count: LENGTH(u1.capabilities),
          u2Count: LENGTH(u2.capabilities),
          intersection: intersection
        }
  `;

  try {
    const cursor = await db.query(query);
    const results = await cursor.all();

    console.log(`Found ${results.length} pairs with similarity >= 0.3\n`);

    if (results.length > 0) {
      console.log('Sample results:');
      results.slice(0, 5).forEach(r => {
        console.log(`  ${r.u1} (${r.u1Count}) vs ${r.u2} (${r.u2Count}): ${r.jaccard} similarity`);
      });
    } else {
      console.log('No similar pairs found with 0.3 threshold.');
      console.log('Users may have very different capability sets.');
    }

    process.exit(0);
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

testJaccardThreshold();
