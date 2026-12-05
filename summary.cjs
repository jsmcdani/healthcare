const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });
  
  console.log('=== Collection Counts ===');
  const collections = ['objects', 'fields', 'layouts', 'flows', 'apex_classes', 'reports', 'edges'];
  for (const c of collections) {
    const q = `RETURN LENGTH(org_00D60000000Js55EAC_${c})`;
    try {
      const cursor = await db.query(q);
      const r = await cursor.all();
      console.log(`  ${c}: ${r[0]}`);
    } catch (e) {
      console.log(`  ${c}: ERROR - ${e.message}`);
    }
  }
  
  console.log('\n=== Edge Types ===');
  const eq = `
    FOR e IN org_00D60000000Js55EAC_edges
      COLLECT sourceType = e.sourceType WITH COUNT INTO cnt
      SORT cnt DESC
      RETURN { sourceType, cnt }
  `;
  const ec = await db.query(eq);
  const er = await ec.all();
  er.forEach(e => console.log(`  ${e.sourceType}: ${e.cnt}`));
})();
