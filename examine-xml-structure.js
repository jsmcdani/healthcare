import fs from 'fs';

const report = JSON.parse(fs.readFileSync('test-results/comprehensive-test-report-1758305770976.json', 'utf8'));

console.log('🔬 EXAMINING XML STRUCTURE FOR BUSINESS LOGIC FAILURES');
console.log('======================================================');

const failures = report.failureAnalysis.failedWorkflows;
const businessLogicFailures = failures.filter(f =>
  f.issues.includes('Workflow actions not preserved in Flow elements')
);

// Let's look at the first few failures in detail
const samplesToAnalyze = businessLogicFailures.slice(0, 3);

samplesToAnalyze.forEach((failure, index) => {
  console.log(`\n📋 ${index + 1}. ${failure.workflowName}`);
  console.log('=' .repeat(50));

  if (failure.flowXml) {
    const xml = failure.flowXml;

    // Extract the actionCalls section
    const actionCallsMatch = xml.match(/<actionCalls>[\s\S]*?<\/actionCalls>/g);
    if (actionCallsMatch) {
      console.log('📤 GENERATED actionCalls SECTION:');
      actionCallsMatch.forEach(actionCall => {
        console.log(actionCall);
      });
    }

    // Look for any issues in the actionCalls structure
    console.log('\n🔍 STRUCTURAL ANALYSIS:');

    // Check required actionCalls fields
    const hasActionName = xml.includes('<actionName>');
    const hasActionType = xml.includes('<actionType>');
    const hasFlowTransactionModel = xml.includes('<flowTransactionModel>');
    const hasInputParameters = xml.includes('<inputParameters>');

    console.log(`   ✓ Has actionName: ${hasActionName}`);
    console.log(`   ✓ Has actionType: ${hasActionType}`);
    console.log(`   ✓ Has flowTransactionModel: ${hasFlowTransactionModel}`);
    console.log(`   ✓ Has inputParameters: ${hasInputParameters}`);

    // Check if start connector points to the action
    const startConnectorMatch = xml.match(/<start>[\s\S]*?<targetReference>([^<]+)<\/targetReference>/);
    const actionNameMatch = xml.match(/<actionName>([^<]+)<\/actionName>/);

    if (startConnectorMatch && actionNameMatch) {
      const startTarget = startConnectorMatch[1];
      const actionNameValue = actionNameMatch[1];

      console.log(`   🔗 Start connector targets: "${startTarget}"`);
      console.log(`   🎯 Action name value: "${actionNameValue}"`);
      console.log(`   ✓ Connector matches action: ${startTarget === actionNameValue}`);
    }

    // Check for Flow structure completeness
    console.log('\n🏗️ FLOW STRUCTURE COMPLETENESS:');
    const hasProcessType = xml.includes('<processType>AutoLaunchedFlow</processType>');
    const hasStart = xml.includes('<start>');
    const hasStatus = xml.includes('<status>Draft</status>');

    console.log(`   ✓ Has processType: ${hasProcessType}`);
    console.log(`   ✓ Has start element: ${hasStart}`);
    console.log(`   ✓ Has status: ${hasStatus}`);
  }
});

console.log('\n🤔 HYPOTHESIS:');
console.log('==============');
console.log('The XML appears to have actionCalls elements with proper structure.');
console.log('The issue might be:');
console.log('1. Validation logic is too strict');
console.log('2. Missing required actionCall attributes');
console.log('3. Flow element ordering issues');
console.log('4. Name mismatch between action definition and start connector');
console.log('');