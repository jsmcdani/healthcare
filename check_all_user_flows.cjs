const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  const userFlows = [
    'Auto_Meeting_Request_Sites',
    'Automate_Meeting_Request_Emails',
    'FT_Test',
    'Field_Tech_Notification_V2',
    'Field_Tech_Notification_VI',
    'NPS_Case_Create',
    'Sites_Case_Account_Intro'
  ];

  console.log('=== CHECKING RAW DATA FOR Case.Reason ===\n');

  for (const name of userFlows) {
    const q = `
      FOR f IN org_00D60000000Js55EAC_flows
        FILTER CONTAINS(LOWER(f.fullName), '${name.toLowerCase()}')
        RETURN f
    `;
    const c = await db.query(q);
    const flows = await c.all();

    for (const flow of flows) {
      const fullStr = JSON.stringify(flow);
      const hasReason = fullStr.toLowerCase().includes('reason');
      const hasCaseReason = fullStr.includes('Case.Reason') || fullStr.includes('"Reason"') || fullStr.includes('.Reason');

      console.log(`${flow.fullName}:`);
      console.log(`  Contains "reason" (any): ${hasReason}`);
      console.log(`  Contains Case.Reason specifically: ${hasCaseReason}`);

      if (hasReason) {
        // Find where
        const matches = fullStr.match(/"[^"]*[Rr]eason[^"]*"/g);
        if (matches) {
          console.log(`  Matches: ${[...new Set(matches)].slice(0, 5).join(', ')}`);
        }
      }

      // Check start filters
      if (flow.start?.filters) {
        const filterFields = flow.start.filters.map(f => f.field);
        console.log(`  Entry filters: ${filterFields.join(', ')}`);
      }
      console.log();
    }
  }

  // Now let's see what Salesforce might be counting differently
  console.log('\n=== FLOWS TRIGGERED ON CASE ===\n');
  const caseFlowsQ = `
    FOR f IN org_00D60000000Js55EAC_flows
      FILTER f.triggerObject == 'Case' OR f.start.object == 'Case'
      RETURN { name: f.fullName, trigger: f.triggerObject || f.start.object }
  `;
  const cfc = await db.query(caseFlowsQ);
  const caseFlows = await cfc.all();
  console.log(`Total Case-triggered flows: ${caseFlows.length}`);
  caseFlows.forEach(f => console.log(`  ${f.name}`));
})();
