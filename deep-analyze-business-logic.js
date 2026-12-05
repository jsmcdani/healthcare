import fs from 'fs';

const report = JSON.parse(fs.readFileSync('test-results/comprehensive-test-report-1758305770976.json', 'utf8'));

console.log('🔍 DEEP ANALYSIS OF BUSINESS LOGIC FAILURES');
console.log('==========================================');

const failures = report.failureAnalysis.failedWorkflows;
const businessLogicFailures = failures.filter(f =>
  f.issues.includes('Workflow actions not preserved in Flow elements')
);

console.log(`Found ${businessLogicFailures.length} business logic failures to analyze:`);
console.log('');

businessLogicFailures.forEach((failure, index) => {
  console.log(`📋 ${index + 1}. ${failure.workflowName} (${failure.objectApiName})`);
  console.log('   Issue:', failure.issues[0]);

  // Find the workflow in all-lead-workflows.json to see original actions
  try {
    const workflowData = JSON.parse(fs.readFileSync('./all-lead-workflows.json', 'utf8'));
    const allData = workflowData.workflowData || workflowData;
    const originalWorkflow = allData.find(w => w.name === failure.workflowName);

    if (originalWorkflow && originalWorkflow.metadata && originalWorkflow.metadata.actions) {
      console.log('   📥 ORIGINAL WORKFLOW ACTIONS:');
      originalWorkflow.metadata.actions.forEach((action, i) => {
        console.log(`      ${i+1}. ${action.name} (type: ${action.type})`);
      });
    }

    // Analyze the generated XML to see what's missing
    if (failure.flowXml) {
      const xml = failure.flowXml;

      // Check for actionCalls elements
      const actionCallsMatches = xml.match(/<actionCalls>/g);
      const actionCallsCount = actionCallsMatches ? actionCallsMatches.length : 0;

      // Check for recordUpdates elements
      const recordUpdatesMatches = xml.match(/<recordUpdates>/g);
      const recordUpdatesCount = recordUpdatesMatches ? recordUpdatesMatches.length : 0;

      console.log('   📤 GENERATED FLOW XML ANALYSIS:');
      console.log(`      actionCalls elements: ${actionCallsCount}`);
      console.log(`      recordUpdates elements: ${recordUpdatesCount}`);

      // Extract actionCall names if any
      const actionCallNameMatches = xml.match(/<actionName>([^<]+)<\/actionName>/g);
      if (actionCallNameMatches) {
        console.log('      Found actionCall names:');
        actionCallNameMatches.forEach(match => {
          const name = match.replace(/<\/?actionName>/g, '');
          console.log(`         - ${name}`);
        });
      }

      // Extract recordUpdate names if any
      const recordUpdateNameMatches = xml.match(/<recordUpdates>[^]*?<name>([^<]+)<\/name>/g);
      if (recordUpdateNameMatches) {
        console.log('      Found recordUpdate names:');
        recordUpdateNameMatches.forEach(match => {
          const nameMatch = match.match(/<name>([^<]+)<\/name>/);
          if (nameMatch) {
            console.log(`         - ${nameMatch[1]}`);
          }
        });
      }
    }

  } catch (error) {
    console.log('   ❌ Could not load original workflow data');
  }

  console.log('');
});

console.log('🎯 PATTERN ANALYSIS:');
console.log('===================');
console.log('Most business logic failures appear to be email alert workflows');
console.log('where Alert-type actions should become actionCalls but may be');
console.log('getting lost or converted incorrectly in the transformation.');
console.log('');