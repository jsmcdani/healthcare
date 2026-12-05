#!/usr/bin/env node
/**
 * Simple Coalescing Test
 * Run object-level analysis and coalescing on Lead workflows
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runSimpleCoalescingTest() {
  console.log('🚀 SIMPLE COALESCING TEST');
  console.log('='.repeat(50));

  try {
    // Load workflow data
    console.log('\n📁 Loading workflow data...');
    const dataFile = path.join(__dirname, '..', 'all-lead-workflows.json');
    const rawData = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    const workflows = rawData.workflowData || rawData.workflows || rawData;

    console.log(`✅ Loaded ${workflows.length} workflows`);

    // Group by object
    const objectGroups = {};
    workflows.forEach(workflow => {
      const object = workflow.objectApiName || 'Unknown';
      if (!objectGroups[object]) {
        objectGroups[object] = [];
      }
      objectGroups[object].push(workflow);
    });

    console.log(`\n📊 Object Analysis:`);
    Object.entries(objectGroups).forEach(([object, group]) => {
      console.log(`   ${object}: ${group.length} workflows`);
    });

    // Test coalescing API for Lead workflows
    const leadWorkflows = objectGroups['Lead'] || [];
    if (leadWorkflows.length > 0) {
      console.log(`\n🔧 Testing Lead Coalescing (${leadWorkflows.length} workflows)...`);

      // Take first 5 Lead workflows for testing
      const testGroup = leadWorkflows.slice(0, 5);

      // Save input
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const resultsDir = path.join(__dirname, '..', 'test-results', 'coalescing-simple', timestamp);
      fs.mkdirSync(resultsDir, { recursive: true });

      const inputFile = path.join(resultsDir, 'lead-input.json');
      fs.writeFileSync(inputFile, JSON.stringify(testGroup, null, 2));
      console.log(`   Saved input: ${inputFile}`);

      // Call coalescing API
      console.log(`   Calling coalescing API...`);
      const response = await callAPI('/api/ai/workflow/coalesce', {
        workflowGroup: testGroup,
        options: {
          groupId: 'lead-test-group',
          optimizationLevel: 'moderate',
          preserveBusinessLogic: true
        }
      });

      // Save response
      const responseFile = path.join(resultsDir, 'lead-response.json');
      fs.writeFileSync(responseFile, JSON.stringify(response, null, 2));
      console.log(`   Saved response: ${responseFile}`);

      if (response.success) {
        console.log(`   ✅ Coalescing successful!`);
        if (response.coalescedGroups) {
          console.log(`   Consolidated ${testGroup.length} workflows into ${response.coalescedGroups.length} groups`);
        }
      } else {
        console.log(`   ❌ Coalescing failed: ${response.error}`);
      }
    }

    console.log('\n✨ Test complete!');

  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

async function callAPI(endpoint, body) {
  const https = await import('https');
  const http = await import('http');
  const url = new URL('http://localhost:3001' + endpoint);

  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https.default : http.default;
    const postData = JSON.stringify(body);

    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      },
      timeout: 90000
    };

    const req = client.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const response = JSON.parse(data);
          resolve(response);
        } catch (e) {
          resolve({ success: false, error: `Failed to parse response: ${e.message}` });
        }
      });
    });

    req.on('error', (err) => {
      resolve({ success: false, error: err.message });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({ success: false, error: 'Request timeout' });
    });

    req.write(postData);
    req.end();
  });
}

// Run test
if (import.meta.url === `file://${process.argv[1]}`) {
  runSimpleCoalescingTest();
}

export default runSimpleCoalescingTest;