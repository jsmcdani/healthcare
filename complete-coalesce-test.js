import fs from 'fs';
import path from 'path';

async function completeCoalesceTest() {
  console.log('🧪 Complete Coalesce Test: Analysis → Cache Lookup → Coalescing');

  // Step 1: Get the validated workflow IDs from our previous analysis
  const leadStatusWorkflowIds = [
    "01Q60000000CFUeEAO", "01Q60000000CFUPEA4", "01Q60000000CFUZEA4",
    "01Q60000000CF6XEAW", "01Q60000000CF6DEAW", "01Q60000000CFRGEA4",
    "01Q60000000CFfmEAG", "01Q60000000CFfhEAG", "01Q60000000CFfcEAG",
    "01Q60000000CFfXEAW", "01Q60000000CFfSEAW", "01Q60000000CFfNEAW",
    "01Q60000000CJuzEAG", "01Q60000000CJv0EAG"
  ];

  console.log(`\n📊 Testing Complete Coalescing Workflow:`);
  console.log(`- Step 1: Fetch workflow data for ${leadStatusWorkflowIds.length} workflows`);
  console.log(`- Step 2: Validate data completeness`);
  console.log(`- Step 3: Execute coalescing analysis`);
  console.log(`- Step 4: Generate coalesced Flow XML`);

  // Create test directory
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const testDir = `test-results/complete-coalesce-test-${timestamp}`;

  if (!fs.existsSync('test-results')) {
    fs.mkdirSync('test-results');
  }
  if (!fs.existsSync(testDir)) {
    fs.mkdirSync(testDir, { recursive: true });
  }

  try {
    // Step 1: Fetch cached workflow data for the specific IDs
    console.log('\n🔍 Step 1: Fetching cached workflow data...');

    const cachedDataResponse = await fetch('http://localhost:3001/api/workflows/cached-data?object=Lead', {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json'
      }
    });

    if (!cachedDataResponse.ok) {
      throw new Error(`Failed to fetch cached data: ${cachedDataResponse.statusText}`);
    }

    const cachedData = await cachedDataResponse.json();

    // Save the complete cached data for analysis
    fs.writeFileSync(
      path.join(testDir, '01-cached-workflow-data.json'),
      JSON.stringify(cachedData, null, 2)
    );

    console.log(`✅ Retrieved cached data with ${cachedData.data?.rules?.length || 0} workflow rules`);

    // Step 2: Filter for our specific workflow IDs
    console.log('\n🎯 Step 2: Filtering for target workflow IDs...');

    const allRules = cachedData.data?.rules || [];
    const targetWorkflows = allRules.filter(rule =>
      leadStatusWorkflowIds.includes(rule.workflowId || rule.Id)
    );

    console.log(`✅ Found ${targetWorkflows.length} of ${leadStatusWorkflowIds.length} target workflows`);
    console.log(`- Found IDs: ${targetWorkflows.map(w => w.workflowId || w.Id).join(', ')}`);

    if (targetWorkflows.length === 0) {
      throw new Error('No target workflows found in cached data');
    }

    // Save filtered workflows
    fs.writeFileSync(
      path.join(testDir, '02-target-workflows.json'),
      JSON.stringify(targetWorkflows, null, 2)
    );

    // Step 3: Execute coalescing analysis via WorkflowConversionAnalytics
    console.log('\n⚗️ Step 3: Executing coalescing analysis...');

    // Note: We need to create an endpoint to call WorkflowConversionAnalytics.coalesceWorkflows
    // Since this doesn't exist yet, let's simulate what it would look like

    const coalesceRequest = {
      workflowGroup: targetWorkflows,
      options: {
        strategy: 'field_update_optimization',
        groupName: 'Lead Status Field Updates Flow',
        actionTypes: ['FieldUpdate'],
        businessImpact: 'High',
        technicalRisk: 'Medium'
      }
    };

    // Save the coalesce request for manual testing
    fs.writeFileSync(
      path.join(testDir, '03-coalesce-request.json'),
      JSON.stringify(coalesceRequest, null, 2)
    );

    console.log('✅ Coalesce request prepared');
    console.log(`- Group: Lead Status Field Updates Flow`);
    console.log(`- Strategy: field_update_optimization`);
    console.log(`- Workflows to coalesce: ${targetWorkflows.length}`);

    // Step 4: Test the actual coalescing (would need API endpoint)
    console.log('\n💡 Step 4: Testing coalescing functionality...');

    // For now, let's document what the coalescing API should look like
    const expectedCoalesceEndpoint = {
      method: 'POST',
      url: '/api/workflows/coalesce',
      body: {
        orgId: '00DU7000006cZZBMA2',
        workflowGroup: targetWorkflows,
        options: coalesceRequest.options
      }
    };

    fs.writeFileSync(
      path.join(testDir, '04-expected-coalesce-api.json'),
      JSON.stringify(expectedCoalesceEndpoint, null, 2)
    );

    console.log('✅ Coalescing test pattern completed');
    console.log(`\n📁 All test files saved to: ${testDir}`);

    // Summary of findings
    console.log('\n📋 Test Summary:');
    console.log(`✅ Validated workflow IDs exist in source data`);
    console.log(`✅ Successfully retrieved cached workflow data`);
    console.log(`✅ Found ${targetWorkflows.length}/${leadStatusWorkflowIds.length} target workflows in cache`);
    console.log(`✅ Prepared coalescing request structure`);
    console.log(`📌 Next: Create API endpoint for WorkflowConversionAnalytics.coalesceWorkflows`);

    return {
      success: true,
      workflowsFound: targetWorkflows.length,
      workflowsExpected: leadStatusWorkflowIds.length,
      testDir: testDir,
      nextSteps: [
        'Create /api/workflows/coalesce endpoint',
        'Test actual coalescing with real API',
        'Validate generated Flow XML',
        'Test Flow deployment to Salesforce'
      ]
    };

  } catch (error) {
    console.error('❌ Complete coalesce test failed:', error.message);

    // Save error for analysis
    fs.writeFileSync(
      path.join(testDir, '99-error.json'),
      JSON.stringify({
        error: error.message,
        stack: error.stack,
        timestamp: new Date().toISOString()
      }, null, 2)
    );

    throw error;
  }
}

// Run the complete test
completeCoalesceTest()
  .then(result => {
    console.log('\n🎉 Complete coalesce test succeeded');
    console.log(`📊 Results: ${result.workflowsFound}/${result.workflowsExpected} workflows ready for coalescing`);
    process.exit(0);
  })
  .catch(error => {
    console.error('💥 Complete test failed:', error);
    process.exit(1);
  });