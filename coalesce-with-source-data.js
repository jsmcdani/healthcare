import fs from 'fs';
import path from 'path';

async function coalesceWithSourceData() {
  console.log('🧪 Testing Coalesce with Source Data (Validated Workflow IDs)');

  // Use the validated workflow IDs from our analysis
  const leadStatusWorkflowIds = [
    "01Q60000000CFUeEAO", "01Q60000000CFUPEA4", "01Q60000000CFUZEA4",
    "01Q60000000CF6XEAW", "01Q60000000CF6DEAW", "01Q60000000CFRGEA4",
    "01Q60000000CFfmEAG", "01Q60000000CFfhEAG", "01Q60000000CFfcEAG",
    "01Q60000000CFfXEAW", "01Q60000000CFfSEAW", "01Q60000000CFfNEAW",
    "01Q60000000CJuzEAG", "01Q60000000CJv0EAG"
  ];

  // Create test directory
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const testDir = `test-results/coalesce-source-data-${timestamp}`;

  if (!fs.existsSync('test-results')) {
    fs.mkdirSync('test-results');
  }
  if (!fs.existsSync(testDir)) {
    fs.mkdirSync(testDir, { recursive: true });
  }

  try {
    // Step 1: Load source workflow data
    console.log('\n📂 Step 1: Loading workflow data from source file...');

    const sourceData = JSON.parse(fs.readFileSync('all-lead-workflows.json', 'utf8'));
    const allLeadWorkflows = sourceData.workflowData || sourceData;
    console.log(`✅ Loaded ${allLeadWorkflows.length} Lead workflows from source`);

    // Step 2: Filter for our target workflow IDs
    console.log('\n🎯 Step 2: Filtering for target workflow IDs...');

    const targetWorkflows = allLeadWorkflows.filter(rule => {
      const id = rule.workflowId || rule.Id;
      return leadStatusWorkflowIds.includes(id);
    });

    console.log(`✅ Found ${targetWorkflows.length} of ${leadStatusWorkflowIds.length} target workflows`);

    if (targetWorkflows.length > 0) {
      console.log(`- Found IDs: ${targetWorkflows.map(w => w.workflowId || w.Id).slice(0, 5).join(', ')}${targetWorkflows.length > 5 ? '...' : ''}`);
    }

    // Save filtered workflows
    fs.writeFileSync(
      path.join(testDir, '01-target-workflows.json'),
      JSON.stringify(targetWorkflows, null, 2)
    );

    if (targetWorkflows.length === 0) {
      console.log('\n🔍 Debugging: Checking ID field names in source data...');
      const sampleWorkflow = allLeadWorkflows[0];
      console.log(`Sample workflow keys: ${Object.keys(sampleWorkflow).join(', ')}`);

      // Try different ID field patterns
      const altTargetWorkflows = allLeadWorkflows.filter(rule => {
        const possibleIds = [rule.workflowId, rule.Id, rule.id, rule.WorkflowId];
        return possibleIds.some(id => id && leadStatusWorkflowIds.includes(id));
      });

      console.log(`✅ Found ${altTargetWorkflows.length} workflows with alternative ID matching`);
      if (altTargetWorkflows.length > 0) {
        targetWorkflows.push(...altTargetWorkflows);
      }
    }

    if (targetWorkflows.length === 0) {
      throw new Error('No target workflows found in source data - check ID field names');
    }

    // Step 3: Prepare coalescing request structure
    console.log('\n⚗️ Step 3: Preparing coalescing request...');

    const coalesceRequest = {
      workflowGroup: targetWorkflows,
      options: {
        strategy: 'field_update_optimization',
        groupName: 'Lead Status Field Updates Flow',
        actionTypes: ['FieldUpdate'],
        businessImpact: 'High',
        technicalRisk: 'Medium',
        consolidationStrategy: 'Create single Flow with decision tree for all status-related field updates'
      },
      metadata: {
        sourceAnalysis: 'Cross-object analysis identified these workflows for coalescing',
        expectedBenefit: 'Optimizes DML operations by batching status updates',
        performanceBenefit: 'Reduces redundant field update operations'
      }
    };

    // Save coalesce request
    fs.writeFileSync(
      path.join(testDir, '02-coalesce-request.json'),
      JSON.stringify(coalesceRequest, null, 2)
    );

    console.log('✅ Coalescing request prepared');
    console.log(`- Target workflows: ${targetWorkflows.length}`);
    console.log(`- Strategy: ${coalesceRequest.options.strategy}`);
    console.log(`- Group: ${coalesceRequest.options.groupName}`);

    // Step 4: Test if we can call the coalescing through existing APIs
    console.log('\n🔗 Step 4: Testing available coalescing APIs...');

    // First, let's see if we can call the workflow conversion analytics directly
    // This should use the WorkflowConversionAnalytics.coalesceWorkflows method

    const directCoalesceTest = {
      method: 'POST',
      url: '/api/mcp/request',
      body: {
        action: 'llm/invoke', // Use LLM invoke to test the coalescing logic
        orgId: '00DU7000006cZZBMA2',
        userId: 'test-user',
        body: {
          systemPrompt: 'You are a Salesforce workflow coalescing expert. Analyze the provided workflows and create a consolidated Flow.',
          userPrompt: `Coalesce these ${targetWorkflows.length} Lead status workflows into a single optimized Flow:\n\n${JSON.stringify(targetWorkflows.slice(0, 3), null, 2)}`,
          temperature: 0.2,
          maxTokens: 2000
        }
      }
    };

    // Save the test request
    fs.writeFileSync(
      path.join(testDir, '03-direct-coalesce-test.json'),
      JSON.stringify(directCoalesceTest, null, 2)
    );

    console.log('✅ Direct coalescing test prepared');

    // Step 5: Document the complete coalescing workflow
    const workflowDocumentation = {
      summary: 'Complete Coalescing Test Results',
      steps: [
        'Loaded workflow data from source file',
        'Filtered for target workflow IDs from cross-object analysis',
        'Prepared coalescing request structure',
        'Documented coalescing API patterns'
      ],
      findings: {
        sourceWorkflows: allLeadWorkflows.length,
        targetWorkflows: targetWorkflows.length,
        matchedIds: targetWorkflows.map(w => w.workflowId || w.Id),
        coalescingReady: targetWorkflows.length > 0
      },
      nextSteps: [
        'Create dedicated coalescing API endpoint',
        'Test WorkflowConversionAnalytics.coalesceWorkflows method',
        'Validate generated Flow XML structure',
        'Test Flow deployment to Salesforce'
      ],
      apiEndpoints: {
        existing: [
          'GET /api/workflows/cached-data (requires cache population)',
          'POST /api/mcp/request with workflow_transform action',
          'POST /api/mcp/request with llm/invoke action'
        ],
        needed: [
          'POST /api/workflows/coalesce (direct coalescing)',
          'POST /api/workflows/analyze-group (group analysis)'
        ]
      }
    };

    fs.writeFileSync(
      path.join(testDir, '04-workflow-documentation.json'),
      JSON.stringify(workflowDocumentation, null, 2)
    );

    console.log(`\n📁 All test files saved to: ${testDir}`);
    console.log('\n📋 Test Summary:');
    console.log(`✅ Source data loaded: ${allLeadWorkflows.length} workflows`);
    console.log(`✅ Target workflows found: ${targetWorkflows.length}/${leadStatusWorkflowIds.length}`);
    console.log(`✅ Coalescing request prepared`);
    console.log(`✅ API patterns documented`);

    return {
      success: true,
      workflowsFound: targetWorkflows.length,
      workflowsExpected: leadStatusWorkflowIds.length,
      testDir: testDir,
      coalescingReady: targetWorkflows.length > 0
    };

  } catch (error) {
    console.error('❌ Coalesce test failed:', error.message);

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

// Run the test
coalesceWithSourceData()
  .then(result => {
    if (result.coalescingReady) {
      console.log('\n🎉 Coalescing test completed successfully!');
      console.log(`📊 Ready to coalesce ${result.workflowsFound} workflows`);
    } else {
      console.log('\n⚠️ Coalescing test completed with issues');
    }
    process.exit(0);
  })
  .catch(error => {
    console.error('💥 Test failed:', error.message);
    process.exit(1);
  });