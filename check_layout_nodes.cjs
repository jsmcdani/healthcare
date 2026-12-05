const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  // Get edge _from IDs
  const edgeQ = `
    FOR e IN org_00D60000000Js55EAC_edges
      FILTER e._to == 'org_00D60000000Js55EAC_fields/Case.Reason'
      FILTER CONTAINS(e._from, 'layouts')
      RETURN DISTINCT e._from
  `;
  const ec = await db.query(edgeQ);
  const edgeFromIds = await ec.all();

  console.log('Edge _from IDs:', edgeFromIds.length);

  // Check if layouts exist for these IDs
  let found = 0;
  let missing = 0;
  for (const fromId of edgeFromIds) {
    const checkQ = `RETURN DOCUMENT('${fromId}') != null`;
    const cc = await db.query(checkQ);
    const exists = (await cc.all())[0];
    if (exists) {
      found++;
    } else {
      missing++;
      console.log('MISSING:', fromId);
    }
  }

  console.log(`\nLayouts found: ${found}, missing: ${missing}`);

  // Check total layouts in collection
  const countQ = `RETURN LENGTH(org_00D60000000Js55EAC_layouts)`;
  const countC = await db.query(countQ);
  const total = (await countC.all())[0];
  console.log(`Total layouts in collection: ${total}`);
})();
