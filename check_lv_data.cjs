const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Check Case list views
  const q = `
    FOR lv IN org_00D60000000Js55EAC_list_views
      FILTER STARTS_WITH(lv.fullName, 'Case.')
      LIMIT 3
      RETURN { name: lv.fullName, columns: lv.columns, fieldRefs: lv.fieldReferences }
  `;
  const c = await db.query(q);
  const r = await c.all();
  console.log('Sample Case List Views:');
  r.forEach(lv => {
    console.log('\n' + lv.name);
    console.log('  columns:', JSON.stringify(lv.columns));
    console.log('  fieldRefs:', JSON.stringify(lv.fieldRefs));
  });

  // Search for any with "Reason" in columns
  const reasonQ = `
    FOR lv IN org_00D60000000Js55EAC_list_views
      FILTER CONTAINS(TO_STRING(lv.columns), 'Reason')
      RETURN { name: lv.fullName, cols: lv.columns }
  `;
  const rc = await db.query(reasonQ);
  const rr = await rc.all();
  console.log('\n\nList Views with Reason in columns:', rr.length);
  rr.slice(0,5).forEach(lv => console.log('  -', lv.name, ':', JSON.stringify(lv.cols)));
})();
