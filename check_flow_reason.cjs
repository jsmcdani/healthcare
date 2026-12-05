const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Search flows for Reason in any field reference
  const q = `
    FOR f IN org_00D60000000Js55EAC_flows
      LET allFields = APPEND(f.readsFields || [], f.writesFields || [])
      LET hasReason = LENGTH(
        FOR field IN allFields
          FILTER CONTAINS(LOWER(field), 'reason')
          RETURN field
      ) > 0
      FILTER hasReason
      LET reasonFields = (
        FOR field IN allFields
          FILTER CONTAINS(LOWER(field), 'reason')
          RETURN field
      )
      RETURN { name: f.fullName, reasonFields }
  `;
  const c = await db.query(q);
  const r = await c.all();
  console.log('Flows with any Reason field:', r.length);
  r.forEach(f => console.log('  -', f.name, ':', JSON.stringify(f.reasonFields)));

  // Check if Case.Reason specifically is in any flow
  const specificQ = `
    FOR f IN org_00D60000000Js55EAC_flows
      FILTER 'Case.Reason' IN (f.readsFields || []) OR 'Case.Reason' IN (f.writesFields || [])
      RETURN { name: f.fullName, reads: f.readsFields, writes: f.writesFields }
  `;
  const sc = await db.query(specificQ);
  const sr = await sc.all();
  console.log('\nFlows with exactly Case.Reason:', sr.length);
  sr.forEach(f => console.log('  -', f.name));
})();
