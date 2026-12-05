const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  const orgId = '00D60000000Js55EAC';
  const targetNodeId = `org_${orgId}_fields/Case.Reason`;

  // Direct edge query - what edges exist
  const edgeQ = `
    FOR e IN org_${orgId}_edges
      FILTER e._to == @targetNodeId
      FILTER CONTAINS(e._from, 'layouts')
      RETURN { from: e._from, type: e.edgeType }
  `;
  const ec = await db.query(edgeQ, { targetNodeId });
  const edges = await ec.all();
  console.log('Direct edge query - Layout edges to Case.Reason:', edges.length);
  const byType = {};
  edges.forEach(e => { byType[e.type] = (byType[e.type] || 0) + 1; });
  console.log('By edge type:', byType);

  // Graph traversal - same as API
  const traversalQ = `
    FOR v, e, p IN 1..2 INBOUND @targetNodeId org_${orgId}_edges
      OPTIONS { bfs: true, uniqueVertices: 'global' }
      LET collectionName = SPLIT(v._id, '/')[0]
      FILTER collectionName LIKE '%_layouts'
      RETURN DISTINCT {
        _id: v._id,
        name: v.name || v.fullName,
        edgeType: e.edgeType
      }
  `;
  const tc = await db.query(traversalQ, { targetNodeId });
  const traversalResults = await tc.all();
  console.log('\nGraph traversal - Layouts found:', traversalResults.length);

  const travByType = {};
  traversalResults.forEach(r => { travByType[r.edgeType] = (travByType[r.edgeType] || 0) + 1; });
  console.log('By edge type:', travByType);

  if (traversalResults.length < 10) {
    traversalResults.forEach(r => console.log(' ', r.name, '-', r.edgeType));
  }
})();
