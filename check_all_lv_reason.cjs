const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // All Case list views with ANY Reason in columns
  const q = `
    FOR lv IN org_00D60000000Js55EAC_list_views
      FILTER STARTS_WITH(lv.fullName, 'Case.')
      FILTER CONTAINS(TO_STRING(lv.columns), 'REASON') OR CONTAINS(TO_STRING(lv.columns), 'Reason')
      RETURN {
        name: lv.fullName,
        reasonCols: (
          FOR col IN (lv.columns || [])
            FILTER CONTAINS(UPPER(col), 'REASON')
            RETURN col
        )
      }
  `;
  const c = await db.query(q);
  const r = await c.all();

  console.log('Case List Views with ANY Reason column:', r.length);
  console.log('\n--- With CASES.REASON (standard field) ---');
  r.filter(lv => lv.reasonCols.includes('CASES.REASON'))
   .forEach(lv => console.log('  ', lv.name));

  console.log('\n--- With other Reason fields ---');
  r.filter(lv => !lv.reasonCols.includes('CASES.REASON'))
   .forEach(lv => console.log('  ', lv.name, ':', lv.reasonCols));

  // User's expected list views
  console.log('\n\n=== User expected these 6 list views ===');
  const expected = [
    'CS Leadership',
    'Client Success - Unassigned',
    'Client Success Cancellations - AIR',
    'Client Success Cancellations - CLR',
    'Quick Action Button Cases',
    'SITES CREATED CASE'
  ];

  for (const name of expected) {
    const searchQ = `
      FOR lv IN org_00D60000000Js55EAC_list_views
        FILTER CONTAINS(LOWER(lv.fullName), '${name.toLowerCase().replace(/ /g, '_')}')
           OR CONTAINS(LOWER(lv.label || ''), '${name.toLowerCase()}')
        RETURN { name: lv.fullName, label: lv.label, cols: lv.columns }
    `;
    const sc = await db.query(searchQ);
    const sr = await sc.all();

    if (sr.length > 0) {
      sr.forEach(lv => {
        const hasReason = (lv.cols || []).some(c => c.toUpperCase().includes('REASON'));
        const reasonCols = (lv.cols || []).filter(c => c.toUpperCase().includes('REASON'));
        console.log(`✓ ${lv.name} - Reason: ${hasReason ? reasonCols.join(', ') : 'NONE'}`);
      });
    } else {
      console.log(`✗ "${name}" - NOT FOUND`);
    }
  }
})();
