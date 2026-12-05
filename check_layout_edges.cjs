const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  const q = `
    FOR e IN org_00D60000000Js55EAC_edges
      FILTER e._to == 'org_00D60000000Js55EAC_fields/Case.Reason'
      FILTER CONTAINS(e._from, 'layouts')
      RETURN { from: e._from, type: e.edgeType }
  `;
  const c = await db.query(q);
  const r = await c.all();

  console.log('Layout edges to Case.Reason:', r.length);
  const byType = {};
  r.forEach(e => { byType[e.type] = (byType[e.type] || 0) + 1; });
  console.log('By type:', JSON.stringify(byType));

  // Check if DISPLAYS_INDIRECT edges exist
  console.log('\nFirst 5 DISPLAYS_INDIRECT:');
  r.filter(e => e.type === 'DISPLAYS_INDIRECT').slice(0, 5).forEach(e => {
    console.log(' ', e.from.split('/')[1]);
  });

  console.log('\nFirst 5 DISPLAYS:');
  r.filter(e => e.type === 'DISPLAYS').slice(0, 5).forEach(e => {
    console.log(' ', e.from.split('/')[1]);
  });
})();
