const http = require('http');

const postData = JSON.stringify({
  orgId: '00D60000000Js55EAC',
  target: 'Case.Reason',
  depth: 2
});

const options = {
  hostname: 'localhost',
  port: 3001,
  path: '/api/capabilities/change-impact/analyze',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(postData)
  }
};

const req = http.request(options, (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    try {
      const json = JSON.parse(data);
      const items = json.impact?.items || [];

      console.log('Total items:', items.length);

      // Group by type
      const byType = {};
      items.forEach(item => {
        const t = item.type || 'unknown';
        byType[t] = byType[t] || [];
        byType[t].push(item);
      });

      console.log('\nBy type:');
      Object.entries(byType).sort((a, b) => b[1].length - a[1].length).forEach(([t, arr]) => {
        console.log(`  ${t}: ${arr.length}`);
      });

      // Check layouts specifically
      console.log('\nLayouts:', byType.Layout?.length || 0);
      if (byType.Layout) {
        const byEdge = {};
        byType.Layout.forEach(l => {
          const e = l.metadata?.edgeType || l.edgeType || 'unknown';
          byEdge[e] = (byEdge[e] || 0) + 1;
        });
        console.log('Layout edge types:', byEdge);
      }

      // Check direction
      console.log('\nBy direction:');
      const inbound = items.filter(i => i.direction === 'inbound' || i.metadata?.direction === 'inbound');
      const outbound = items.filter(i => i.direction === 'outbound' || i.metadata?.direction === 'outbound');
      console.log('  Inbound:', inbound.length);
      console.log('  Outbound:', outbound.length);

      // Check outbound items
      if (outbound.length > 0) {
        console.log('\nOutbound items:');
        outbound.slice(0, 10).forEach(i => {
          console.log(`  ${i.type}: ${i.name} (${i.metadata?.edgeType || i.edgeType})`);
        });
      }
    } catch (e) {
      console.error('Parse error:', e.message);
      console.log('Raw response:', data.substring(0, 500));
    }
  });
});

req.on('error', (e) => {
  console.error('Request error:', e.message);
});

req.write(postData);
req.end();
