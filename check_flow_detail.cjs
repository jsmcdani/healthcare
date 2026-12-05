const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Get full flow data for one of the missing ones
  const q = `
    FOR f IN org_00D60000000Js55EAC_flows
      FILTER f.fullName == 'Field_Tech_Notification_V2'
      RETURN f
  `;
  const c = await db.query(q);
  const r = await c.all();

  if (r.length > 0) {
    const flow = r[0];
    console.log('Flow:', flow.fullName);
    console.log('Trigger:', flow.triggerObject);
    console.log('ProcessType:', flow.processType);
    console.log('TriggerType:', flow.triggerType);

    // Stringify and search for Reason
    const str = JSON.stringify(flow);
    const hasReason = str.toLowerCase().includes('reason');
    console.log('\nContains "reason":', hasReason);

    if (hasReason) {
      // Find where
      const matches = str.match(/[^"]*reason[^"]*/gi);
      console.log('Matches:', matches?.slice(0, 10));
    }

    // Check decisions
    if (flow.decisions) {
      console.log('\n--- Decisions ---');
      const decisions = Array.isArray(flow.decisions) ? flow.decisions : [flow.decisions];
      for (const d of decisions) {
        console.log('Decision:', d.name);
        const rules = Array.isArray(d.rules) ? d.rules : [d.rules];
        for (const rule of rules) {
          if (!rule) continue;
          const conds = Array.isArray(rule.conditions) ? rule.conditions : [rule.conditions];
          for (const cond of conds) {
            if (!cond) continue;
            console.log('  Condition:', cond.leftValueReference, cond.operator, cond.rightValue);
          }
        }
      }
    }

    // Check recordLookups
    if (flow.recordLookups) {
      console.log('\n--- Record Lookups ---');
      const lookups = Array.isArray(flow.recordLookups) ? flow.recordLookups : [flow.recordLookups];
      for (const l of lookups) {
        console.log('Lookup:', l.name, '→', l.object);
        if (l.queriedFields) console.log('  fields:', l.queriedFields);
        if (l.filters) {
          const filters = Array.isArray(l.filters) ? l.filters : [l.filters];
          filters.forEach(f => console.log('  filter:', f.field, f.operator, f.value));
        }
      }
    }
  }
})();
