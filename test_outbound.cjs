const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  const orgId = '00D60000000Js55EAC';
  const targetNodeId = `org_${orgId}_fields/Case.Reason`;

  // Outbound traversal - what does Case.Reason reference?
  const outboundQ = `
    FOR v, e, p IN 1..2 OUTBOUND @targetNodeId org_${orgId}_edges
      OPTIONS { bfs: true, uniqueVertices: 'global' }
      LET collectionName = SPLIT(v._id, '/')[0]
      RETURN DISTINCT {
        _id: v._id,
        name: v.name || v.fullName || SPLIT(v._id, '/')[1],
        type: collectionName,
        edgeType: e.edgeType
      }
  `;
  const oc = await db.query(outboundQ, { targetNodeId });
  const outbound = await oc.all();

  console.log('Outbound from Case.Reason:', outbound.length);
  if (outbound.length > 0) {
    outbound.forEach(o => console.log(' ', o.name, '-', o.type, '-', o.edgeType));
  } else {
    console.log('  (none)');
  }

  // Also check what edges exist FROM Case.Reason
  const edgesFromQ = `
    FOR e IN org_${orgId}_edges
      FILTER e._from == @targetNodeId
      RETURN { to: e._to, type: e.edgeType }
  `;
  const efc = await db.query(edgesFromQ, { targetNodeId });
  const edgesFrom = await efc.all();

  console.log('\nDirect edges FROM Case.Reason:', edgesFrom.length);
  if (edgesFrom.length > 0) {
    edgesFrom.slice(0, 10).forEach(e => console.log(' ', e.to, '-', e.type));
  } else {
    console.log('  (none)');
  }
})();
