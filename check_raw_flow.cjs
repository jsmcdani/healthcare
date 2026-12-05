const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Get FULL raw flow data
  const flowName = 'Field_Tech_Notification_V2';
  const q = `
    FOR f IN org_00D60000000Js55EAC_flows
      FILTER f.fullName == '${flowName}'
      RETURN f
  `;
  const c = await db.query(q);
  const r = await c.all();

  if (r.length > 0) {
    const flow = r[0];

    // Stringify EVERYTHING and search for Reason
    const fullStr = JSON.stringify(flow, null, 2);

    console.log('=== FULL SEARCH FOR "Reason" (case insensitive) ===\n');

    // Search line by line
    const lines = fullStr.split('\n');
    lines.forEach((line, i) => {
      if (line.toLowerCase().includes('reason')) {
        console.log(`Line ${i}: ${line.trim()}`);
      }
    });

    // Also check the START element - entry conditions
    console.log('\n\n=== START ELEMENT ===');
    console.log(JSON.stringify(flow.start, null, 2));

    // Check for any filterLogic or filters at top level
    console.log('\n\n=== TOP LEVEL FILTERS ===');
    if (flow.start?.filterLogic) console.log('filterLogic:', flow.start.filterLogic);
    if (flow.start?.filters) console.log('filters:', JSON.stringify(flow.start.filters, null, 2));
    if (flow.start?.scheduledPaths) console.log('scheduledPaths:', JSON.stringify(flow.start.scheduledPaths, null, 2));
  }
})();
