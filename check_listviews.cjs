const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Check Case list views with Reason
  const q = `
    FOR lv IN org_00D60000000Js55EAC_list_views
      FILTER STARTS_WITH(lv.fullName, 'Case.')
      FILTER 'Case.Reason' IN (lv.fieldReferences || []) OR 'Reason' IN (lv.columns || [])
      RETURN { name: lv.fullName, fields: lv.fieldReferences }
  `;
  const c = await db.query(q);
  const r = await c.all();
  console.log('Case List Views with Reason:', r.length);
  r.forEach(lv => console.log('  -', lv.name));

  // Check edges to Case.Reason from ListView
  const edgeQ = `
    FOR e IN org_00D60000000Js55EAC_edges
      FILTER e._to == 'org_00D60000000Js55EAC_fields/Case.Reason'
      FILTER e.sourceType == 'ListView'
      RETURN DISTINCT e.sourceName
  `;
  const ec = await db.query(edgeQ);
  const er = await ec.all();
  console.log('\nList View edges to Case.Reason:', er.length);
  er.forEach(n => console.log('  -', n));
})();
