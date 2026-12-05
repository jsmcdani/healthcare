const http = require('http');

const postData = JSON.stringify({
  orgId: '00D60000000Js55EAC',
  target: 'Case.Reason',
  depth: 2,
  generateFindings: false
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

      // FIXED: Correct path is json.context.impact.items, not json.impact.items
      const items = json.context?.impact?.items || [];
      console.log('=== IMPACT.ITEMS (what UI receives) ===');
      console.log('Total items:', items.length);

      const byType = {};
      items.forEach(item => {
        const t = item.type || 'unknown';
        byType[t] = (byType[t] || 0) + 1;
      });

      console.log('\nBy type:');
      Object.entries(byType).sort((a, b) => b[1] - a[1]).forEach(([t, c]) => {
        console.log(`  ${t}: ${c}`);
      });

      // Check layouts specifically (case-insensitive - items have lowercase types)
      const layouts = items.filter(i => i.type?.toLowerCase() === 'layout');
      console.log('\nLayout items (in items array):', layouts.length);
      if (layouts.length > 0 && layouts.length <= 10) {
        layouts.forEach(l => console.log('  ', l.name, '-', l.metadata?.edgeType || l.refType));
      }

      // Also check context.raw data
      const rawData = json.context?.raw?.result?.data;

      console.log('\n=== RAW DATA (source of truth) ===');
      console.log('inboundCount:', rawData?.inboundCount);
      console.log('outboundCount:', rawData?.outboundCount);

      if (rawData?.inboundClusters) {
        console.log('\ninboundClusters:');
        rawData.inboundClusters.forEach(c => console.log(`  ${c.type}: ${c.count}`));
      }

      if (rawData?.outboundClusters) {
        console.log('\noutboundClusters:');
        rawData.outboundClusters.forEach(c => console.log(`  ${c.type}: ${c.count}`));
      }

      // Check topInbound (what buildImpactItems reads)
      const topInbound = rawData?.topInbound || [];
      const topOutbound = rawData?.topOutbound || [];
      console.log('\ntopInbound length:', topInbound.length);
      console.log('topOutbound length:', topOutbound.length);

      // Sample first item to check structure
      if (topInbound.length > 0) {
        console.log('\nSample topInbound item:');
        console.log(JSON.stringify(topInbound[0], null, 2));
      }

      // Count layouts in topInbound specifically
      const layoutsInTop = topInbound.filter(i => i.type === 'Layout');
      console.log('\nLayouts in topInbound:', layoutsInTop.length);

    } catch (e) {
      console.error('Parse error:', e.message);
    }
  });
});

req.on('error', (e) => console.error('Request error:', e.message));
req.write(postData);
req.end();
