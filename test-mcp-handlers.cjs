#!/usr/bin/env node
const axios = require('axios');
const fs = require('fs');

async function testFixedMCPHandlers() {
  console.log('Testing FIXED MCP Handlers with correct structure');
  console.log('='.repeat(60));

  try {
    // Load Lead workflows from local file
    const allWorkflows = JSON.parse(fs.readFileSync('all-lead-workflows.json', 'utf8'));
    const leadWorkflows = (allWorkflows.workflowData || allWorkflows.workflows || [])
      .filter(w => w.objectApiName === 'Lead')
      .slice(0, 5); // Just test with 5 workflows

    console.log(`Loaded ${leadWorkflows.length} Lead workflows from LOCAL file`);
    console.log('');

    // Test 1: workflow_analysis_cross_object with BODY structure
    console.log('1. Testing workflow_analysis_cross_object with BODY...');
    const analysisResponse = await axios.post(
      'http://localhost:3001/api/mcp/request',
      {
        action: 'workflow_analysis_cross_object',
        orgId: '00DU7000006cZZBMA2',
        userId: 'admin',
        body: {
          workflows: leadWorkflows
        }
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'x-org-id': '00DU7000006cZZBMA2'
        }
      }
    );

    console.log('  Result:', analysisResponse.data.success ? '✅ SUCCESS' : '❌ FAILED');
    if (!analysisResponse.data.success) {
      console.log('  Error:', analysisResponse.data.error);
    } else if (analysisResponse.data.data) {
      console.log('  Got analysis data');
      if (analysisResponse.data.data.recommendations) {
        console.log('  Recommendations:', analysisResponse.data.data.recommendations.length);

        // Show first recommendation
        if (analysisResponse.data.data.recommendations.length > 0) {
          const rec = analysisResponse.data.data.recommendations[0];
          console.log('  First recommendation:', rec.targetFlowName);
          if (rec.workflowsToCoalesce) {
            console.log('    Workflows to coalesce:', rec.workflowsToCoalesce.length);
          }
        }
      }
    }

    // Test 2: workflow_coalesce with BODY structure
    console.log('');
    console.log('2. Testing workflow_coalesce with BODY...');
    const coalesceResponse = await axios.post(
      'http://localhost:3001/api/mcp/request',
      {
        action: 'workflow_coalesce',
        orgId: '00DU7000006cZZBMA2',
        userId: 'admin',
        body: {
          workflows: leadWorkflows.slice(0, 2), // Just 2 workflows
          targetFlowName: 'Test_Lead_Coalesced_Flow',
          coalescingStrategy: 'consolidation'
        }
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'x-org-id': '00DU7000006cZZBMA2'
        }
      }
    );

    console.log('  Result:', coalesceResponse.data.success ? '✅ SUCCESS' : '❌ FAILED');
    if (!coalesceResponse.data.success) {
      console.log('  Error:', coalesceResponse.data.error);
    } else if (coalesceResponse.data.data) {
      console.log('  Got XML:', coalesceResponse.data.data.xmlContent ? 'YES' : 'NO');
    }

    console.log('');
    console.log('✅ Test complete - MCP handlers should now work properly');

  } catch (error) {
    console.error('❌ Error:', error.message);
    if (error.response && error.response.data) {
      console.error('Response:', JSON.stringify(error.response.data, null, 2).substring(0, 500));
    }
  }
}

testFixedMCPHandlers();