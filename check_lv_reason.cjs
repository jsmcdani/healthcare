const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Find all Case list views with CASES.REASON in columns
  const q = `
    FOR lv IN org_00D60000000Js55EAC_list_views
      FILTER STARTS_WITH(lv.fullName, 'Case.')
      FILTER 'CASES.REASON' IN (lv.columns || [])
      RETURN { name: lv.fullName, cols: lv.columns, refs: lv.fieldReferences }
  `;
  const c = await db.query(q);
  const r = await c.all();
  console.log('Case List Views with CASES.REASON column:', r.length);
  r.forEach(lv => {
    console.log('\n' + lv.name);
    console.log('  fieldRefs:', JSON.stringify(lv.refs?.filter(f => f.includes('Reason'))));
  });
})();
