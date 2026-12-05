const http = require('http');

const postData = JSON.stringify({
  orgId: '00D60000000Js55EAC',
  target: 'Case.Reason',
  depth: 2,
  generateFindings: false  // Skip LLM to get raw data faster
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

      const rawResult = json.context?.raw?.result?.data;
      if (rawResult) {
        console.log('=== RAW RESULT FROM API ===');
        console.log('inboundCount:', rawResult.inboundCount);
        console.log('outboundCount:', rawResult.outboundCount);

        console.log('\ninboundClusters:');
        (rawResult.inboundClusters || []).forEach(c => {
          console.log(`  ${c.type}: ${c.count}`);
        });

        console.log('\noutboundClusters:');
        (rawResult.outboundClusters || []).forEach(c => {
          console.log(`  ${c.type}: ${c.count}`);
        });

        // Check topInbound for layout count
        const topInbound = rawResult.topInbound || [];
        const layoutsInTop = topInbound.filter(i => i.type === 'Layout');
        console.log('\nLayouts in topInbound (first 100):', layoutsInTop.length);
      } else {
        console.log('No raw result found');
        console.log('Keys:', Object.keys(json));
        if (json.context) console.log('Context keys:', Object.keys(json.context));
      }
    } catch (e) {
      console.error('Parse error:', e.message);
      console.log('Response:', data.substring(0, 500));
    }
  });
});

req.on('error', (e) => console.error('Request error:', e.message));
req.write(postData);
req.end();
