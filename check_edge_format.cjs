const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Check if there are any edges with underscore format targeting Reason
  const q = `
    FOR e IN org_00D60000000Js55EAC_edges
      FILTER CONTAINS(LOWER(e._to), 'reason')
      FILTER e.sourceType == 'Flow'
      RETURN { to: e._to, source: e.sourceName, type: e.edgeType }
  `;
  const c = await db.query(q);
  const r = await c.all();
  console.log('Flow edges with Reason in target:', r.length);
  r.forEach(e => console.log('  -', e.to, 'from', e.source, '(' + e.type + ')'));

  // Check all field targets from Flow edges
  console.log('\n--- Sample Flow edge targets ---');
  const sampleQ = `
    FOR e IN org_00D60000000Js55EAC_edges
      FILTER e.sourceType == 'Flow'
      FILTER e.edgeType IN ['READS_FIELD', 'WRITES_FIELD']
      LIMIT 10
      RETURN { to: e._to, source: e.sourceName }
  `;
  const sc = await db.query(sampleQ);
  const sr = await sc.all();
  sr.forEach(e => console.log('  ', e.to, '←', e.source));
})();
