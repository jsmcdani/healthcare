const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // User's expected flows
  const expectedFlows = [
    'Auto_Meeting_Request_Sites',
    'Automate_Meeting_Request_Emails',
    'FT_Test',
    'Field_Tech_Notification',
    'NPS_Case_Create',
    'Sites_Case_Account_Intro'
  ];

  console.log('=== Searching for user-expected flows ===\n');

  for (const name of expectedFlows) {
    const q = `
      FOR f IN org_00D60000000Js55EAC_flows
        FILTER CONTAINS(LOWER(f.fullName), '${name.toLowerCase()}')
        RETURN {
          name: f.fullName,
          trigger: f.triggerObject,
          reads: f.readsFields,
          writes: f.writesFields
        }
    `;
    const c = await db.query(q);
    const r = await c.all();

    if (r.length > 0) {
      r.forEach(f => {
        console.log(f.name);
        console.log('  trigger:', f.trigger);
        const allFields = [...(f.reads || []), ...(f.writes || [])];
        const reasonFields = allFields.filter(field => field.toLowerCase().includes('reason'));
        console.log('  reason fields:', reasonFields.length > 0 ? reasonFields : 'NONE');
        console.log();
      });
    } else {
      console.log(`${name}: NOT FOUND\n`);
    }
  }

  // Also search for any flow with Reason in its fields
  console.log('=== All flows with any Reason field ===\n');
  const allReasonQ = `
    FOR f IN org_00D60000000Js55EAC_flows
      LET allFields = APPEND(f.readsFields || [], f.writesFields || [])
      LET reasonFields = (
        FOR field IN allFields
          FILTER CONTAINS(LOWER(field), 'reason')
          RETURN field
      )
      FILTER LENGTH(reasonFields) > 0
      RETURN { name: f.fullName, reasonFields }
  `;
  const arc = await db.query(allReasonQ);
  const arr = await arc.all();
  arr.forEach(f => console.log(f.name + ':', JSON.stringify(f.reasonFields)));
})();
