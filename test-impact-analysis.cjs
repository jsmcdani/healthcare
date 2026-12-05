/**
 * Test script for Change Impact Analysis
 * Run with: node test-impact-analysis.js
 */

const http = require('http');

async function testImpactAnalysis() {
  // First, get org context
  const orgId = '00Dcf000002TDjzEAG'; // Use your org ID

  // Test target - Lead.Status field
  const testBody = {
    orgId: orgId,
    target: 'Lead.Status',
    targetName: 'Lead.Status',
    targetType: 'field',
    targetNodeId: `org_${orgId}_fields/Lead_Status`,
    maxDepth: 3, // Test with depth 3
    changeType: 'modify'
  };

  console.log('=== Testing Change Impact Analysis ===');
  console.log('Request body:', JSON.stringify(testBody, null, 2));
  console.log('');

  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(testBody);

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

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        try {
          const result = JSON.parse(data);
          console.log('=== Response ===');
          console.log('Success:', result.success);

          if (result.context) {
            console.log('\n--- Summary ---');
            console.log('Total Impacted:', result.context.summary?.stats?.totalImpacted);
            console.log('High Risk:', result.context.summary?.stats?.highRiskCount);
            console.log('Key Points:', result.context.summary?.keyPoints?.length || 0);
            console.log('Recommendations:', result.context.summary?.recommendations?.length || 0);

            console.log('\n--- Raw Data ---');
            const raw = result.context.raw?.result?.data || {};
            console.log('inboundDependents:', raw.inboundDependents?.length || 0);
            console.log('outboundDependencies:', raw.outboundDependencies?.length || 0);
            console.log('Has analysis:', !!raw.analysis);
            console.log('Has migrationPlan:', !!raw.migrationPlan);

            if (raw.inboundDependents?.length > 0) {
              console.log('\n--- Sample Inbound (first 3) ---');
              raw.inboundDependents.slice(0, 3).forEach((dep, i) => {
                console.log(`  ${i+1}. ${dep.name} (${dep.type}) - depth: ${dep.depth}`);
              });
            }

            if (raw.analysis) {
              console.log('\n--- Analysis ---');
              console.log('Insights count:', raw.analysis.insights?.length || 0);
              if (raw.analysis.insights?.[0]) {
                console.log('First insight:', raw.analysis.insights[0].title || raw.analysis.insights[0]);
              }
            }

            if (raw.migrationPlan) {
              console.log('\n--- Migration Plan ---');
              console.log('Recommendations:', raw.migrationPlan.recommendations?.length || 0);
              if (raw.migrationPlan.recommendations?.[0]) {
                console.log('First rec:', raw.migrationPlan.recommendations[0]);
              }
            }
          }

          if (result.error) {
            console.log('\nError:', result.error);
          }

          resolve(result);
        } catch (e) {
          console.log('Failed to parse response:', e.message);
          console.log('Raw response:', data.substring(0, 500));
          reject(e);
        }
      });
    });

    req.on('error', (e) => {
      console.error('Request failed:', e.message);
      reject(e);
    });

    req.write(postData);
    req.end();
  });
}

testImpactAnalysis()
  .then(() => {
    console.log('\n=== Test Complete ===');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Test failed:', err);
    process.exit(1);
  });
