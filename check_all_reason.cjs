const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Check ALL edges to any field containing "Reason"
  const q = `
    FOR e IN org_00D60000000Js55EAC_edges
      FILTER CONTAINS(LOWER(e._to), 'reason')
      COLLECT sourceType = e.sourceType WITH COUNT INTO cnt
      SORT cnt DESC
      RETURN { sourceType, cnt }
  `;
  const c = await db.query(q);
  const r = await c.all();
  console.log('=== ALL Reason field dependencies ===');
  let total = 0;
  r.forEach(e => { console.log(e.sourceType + ': ' + e.cnt); total += e.cnt; });
  console.log('TOTAL:', total);

  // What Reason fields exist?
  console.log('\n=== Reason fields in database ===');
  const fieldsQ = `
    FOR f IN org_00D60000000Js55EAC_fields
      FILTER CONTAINS(LOWER(f._key), 'reason')
      RETURN f._key
  `;
  const fc = await db.query(fieldsQ);
  const fr = await fc.all();
  fr.slice(0,20).forEach(f => console.log('  ', f));
  if (fr.length > 20) console.log('  ... and', fr.length - 20, 'more');
})();
