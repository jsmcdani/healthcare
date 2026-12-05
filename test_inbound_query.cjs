const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

  const orgId = '00D60000000Js55EAC';
  const targetNodeId = `org_${orgId}_fields/Case.Reason`;
  const maxDepth = 2;

  const inboundQuery = `
    FOR v, e, p IN 1..${maxDepth} INBOUND @targetNodeId org_${orgId}_edges
      OPTIONS { bfs: true, uniqueVertices: 'global' }
      LET collectionName = SPLIT(v._id, '/')[0]
      LET assetType = (
        collectionName LIKE '%_flows' ? 'Flow' :
        collectionName LIKE '%_fields' ? 'Field' :
        collectionName LIKE '%_apex_classes' ? 'ApexClass' :
        collectionName LIKE '%_apex_triggers' ? 'ApexTrigger' :
        collectionName LIKE '%_validation_rules' ? 'ValidationRule' :
        collectionName LIKE '%_reports' ? 'Report' :
        collectionName LIKE '%_layouts' ? 'Layout' :
        collectionName LIKE '%_objects' ? 'Object' :
        collectionName LIKE '%_profiles' ? 'Profile' :
        collectionName LIKE '%_permission_sets' ? 'PermissionSet' :
        collectionName LIKE '%_dashboards' ? 'Dashboard' :
        collectionName LIKE '%_flexipages' ? 'FlexiPage' :
        collectionName LIKE '%_triggers' ? 'ApexTrigger' :
        SPLIT(collectionName, '_')[LENGTH(SPLIT(collectionName, '_'))-1]
      )
      RETURN DISTINCT {
        _id: v._id,
        name: v.name || v.fullName || SPLIT(v._id, '/')[1],
        type: assetType,
        depth: LENGTH(p.edges),
        edgeType: e.edgeType,
        direction: 'inbound'
      }
  `;

  const c = await db.query(inboundQuery, { targetNodeId });
  const results = await c.all();

  console.log('Total inbound results:', results.length);

  // Group by type
  const byType = {};
  results.forEach(r => {
    byType[r.type] = (byType[r.type] || 0) + 1;
  });

  console.log('\nBy type:');
  Object.entries(byType).sort((a, b) => b[1] - a[1]).forEach(([t, c]) => {
    console.log(`  ${t}: ${c}`);
  });

  // Check layouts specifically
  const layouts = results.filter(r => r.type === 'Layout');
  console.log('\nLayouts found:', layouts.length);
  if (layouts.length < 10) {
    layouts.forEach(l => console.log(' ', l.name, '-', l.edgeType));
  }
})();
