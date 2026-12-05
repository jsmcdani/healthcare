const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Check flows that should have Case.Reason
  const flowNames = [
    'Auto_Meeting_Request_Sites',
    'Automate_Meeting_Request_Emails_for_Customer_Cases_V3',
    'Sites_Case_Account_Intro_Email',
    'FT_Test',
    'Field_Tech_Notification_VI',
    'NPS_Case_Create_v2'
  ];

  console.log('=== STORED FIELD REFERENCES IN FLOWS ===\n');

  for (const name of flowNames) {
    const q = `
      FOR f IN org_00D60000000Js55EAC_flows
        FILTER f.fullName == '${name}'
        RETURN {
          name: f.fullName,
          readsFields: f.readsFields,
          writesFields: f.writesFields,
          triggerObject: f.triggerObject
        }
    `;
    const c = await db.query(q);
    const r = await c.all();

    if (r.length > 0) {
      const f = r[0];
      const reasonReads = (f.readsFields || []).filter(x => x.toLowerCase().includes('reason'));
      const reasonWrites = (f.writesFields || []).filter(x => x.toLowerCase().includes('reason'));

      console.log(`${f.name}:`);
      console.log(`  Trigger: ${f.triggerObject}`);
      console.log(`  Reason in reads: ${reasonReads.length > 0 ? reasonReads.join(', ') : 'NONE'}`);
      console.log(`  Reason in writes: ${reasonWrites.length > 0 ? reasonWrites.join(', ') : 'NONE'}`);
      console.log();
    } else {
      console.log(`${name}: NOT FOUND\n`);
    }
  }

  // Also check the edges directly
  console.log('\n=== EDGES TO Case.Reason ===\n');
  const edgeQ = `
    FOR e IN org_00D60000000Js55EAC_edges
      FILTER e._to == 'org_00D60000000Js55EAC_fields/Case.Reason'
      FILTER CONTAINS(e._from, 'flows')
      RETURN { from: e._from, type: e.type }
  `;
  const ec = await db.query(edgeQ);
  const edges = await ec.all();

  console.log(`Flow edges to Case.Reason: ${edges.length}`);
  edges.forEach(e => {
    const flowName = e.from.split('/')[1];
    console.log(`  ${flowName} - ${e.type}`);
  });
})();
