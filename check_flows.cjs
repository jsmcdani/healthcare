const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Check flows collection count
  const countQ = 'RETURN LENGTH(org_00D60000000Js55EAC_flows)';
  const cc = await db.query(countQ);
  const cr = await cc.all();
  console.log('Total flows:', cr[0]);

  // Check flow edges
  const edgeQ = `
    FOR e IN org_00D60000000Js55EAC_edges
      FILTER e.sourceType == 'Flow'
      COLLECT edgeType = e.edgeType WITH COUNT INTO cnt
      RETURN { edgeType, cnt }
  `;
  const ec = await db.query(edgeQ);
  const er = await ec.all();
  console.log('\nFlow edges by type:');
  er.forEach(e => console.log('  ' + e.edgeType + ': ' + e.cnt));

  // Check flows referencing Case.Reason
  const reasonQ = `
    FOR e IN org_00D60000000Js55EAC_edges
      FILTER e._to == 'org_00D60000000Js55EAC_fields/Case.Reason'
      FILTER e.sourceType == 'Flow'
      RETURN { name: e.sourceName, type: e.edgeType }
  `;
  const rc = await db.query(reasonQ);
  const rr = await rc.all();
  console.log('\nFlows using Case.Reason:', rr.length);
  rr.forEach(f => console.log('  -', f.name, '(' + f.type + ')'));

  // Check a sample flow to see its field references
  const sampleQ = `
    FOR f IN org_00D60000000Js55EAC_flows
      FILTER f.triggerObject == 'Case'
      LIMIT 2
      RETURN { name: f.fullName, reads: f.readsFields, writes: f.writesFields, trigger: f.triggerObject }
  `;
  const sc = await db.query(sampleQ);
  const sr = await sc.all();
  console.log('\nSample Case flows:');
  sr.forEach(f => {
    console.log('\n' + f.name);
    console.log('  trigger:', f.trigger);
    console.log('  reads:', JSON.stringify(f.reads?.slice(0,5)));
    console.log('  writes:', JSON.stringify(f.writes?.slice(0,5)));
  });
})();
