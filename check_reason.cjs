const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Check Case.Reason edges
  const q = `
    FOR e IN org_00D60000000Js55EAC_edges
      FILTER e._to == 'org_00D60000000Js55EAC_fields/Case.Reason'
      COLLECT edgeType = e.edgeType, sourceType = e.sourceType WITH COUNT INTO cnt
      SORT cnt DESC
      RETURN { edgeType, sourceType, cnt }
  `;
  const c = await db.query(q);
  const r = await c.all();

  console.log('=== Case.Reason Dependencies ===');
  let total = 0;
  r.forEach(e => {
    console.log(`${e.edgeType} from ${e.sourceType}: ${e.cnt}`);
    total += e.cnt;
  });
  console.log(`\nTOTAL: ${total}`);

  // Get layout names
  console.log('\n=== Layouts using Case.Reason ===');
  const layoutQ = `
    FOR e IN org_00D60000000Js55EAC_edges
      FILTER e._to == 'org_00D60000000Js55EAC_fields/Case.Reason'
      FILTER e.sourceType == 'Layout'
      RETURN DISTINCT e.sourceName
  `;
  const lc = await db.query(layoutQ);
  const lr = await lc.all();
  console.log(`Layout count: ${lr.length}`);
  lr.forEach(n => console.log('  -', n));
})();
