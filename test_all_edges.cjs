const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  const orgId = '00D60000000Js55EAC';
  const fieldId = `org_${orgId}_fields/Case.Reason`;

  // All edges TO Case.Reason
  const toQ = `
    FOR e IN org_${orgId}_edges
      FILTER e._to == @fieldId
      COLLECT type = e.edgeType WITH COUNT INTO cnt
      RETURN { type, cnt }
  `;
  const tc = await db.query(toQ, { fieldId });
  const toEdges = await tc.all();
  console.log('Edges TO Case.Reason (inbound):');
  toEdges.forEach(e => console.log(`  ${e.type}: ${e.cnt}`));

  // All edges FROM Case.Reason
  const fromQ = `
    FOR e IN org_${orgId}_edges
      FILTER e._from == @fieldId
      COLLECT type = e.edgeType WITH COUNT INTO cnt
      RETURN { type, cnt }
  `;
  const fc = await db.query(fromQ, { fieldId });
  const fromEdges = await fc.all();
  console.log('\nEdges FROM Case.Reason (outbound):');
  if (fromEdges.length > 0) {
    fromEdges.forEach(e => console.log(`  ${e.type}: ${e.cnt}`));
  } else {
    console.log('  (none)');
  }

  // Check if there's a BELONGS_TO edge from field to object
  const objectId = `org_${orgId}_objects/Case`;
  const belongsQ = `
    FOR e IN org_${orgId}_edges
      FILTER (e._from == @fieldId AND e._to == @objectId)
          OR (e._from == @objectId AND e._to == @fieldId)
      RETURN { from: e._from, to: e._to, type: e.edgeType }
  `;
  const bc = await db.query(belongsQ, { fieldId, objectId });
  const belongsEdges = await bc.all();
  console.log('\nField-Object relationship edges:');
  if (belongsEdges.length > 0) {
    belongsEdges.forEach(e => console.log(`  ${e.from} -> ${e.to}: ${e.type}`));
  } else {
    console.log('  (none)');
  }
})();
