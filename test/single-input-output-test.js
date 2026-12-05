// Single test to capture complete input/output for one workflow
import { PromptTestingFramework } from './prompt-testing-framework.js';

console.log('🔍 Single Input/Output Test - Capturing Complete Prompt Exchange...');

const framework = new PromptTestingFramework();

(async () => {
  try {
    console.log('📋 Initializing framework...');
    await framework.initialize();
    
    console.log('🔍 Fetching a single workflow with actions...');
    const workflowCategories = await framework.fetchCategorizedWorkflows();
    
    // Find a workflow with actions
    let testWorkflow = null;
    for (const [category, workflows] of Object.entries(workflowCategories)) {
      const workflowWithActions = workflows.find(w => 
        w.actions && 
        (w.actions.immediate?.length > 0 || w.actions.timeBased?.length > 0)
      );
      if (workflowWithActions) {
        testWorkflow = workflowWithActions;
        console.log(`✅ Found workflow with actions: ${testWorkflow.name} (${category})`);
        console.log(`   Actions: ${testWorkflow.actions.immediate?.length || 0} immediate, ${testWorkflow.actions.timeBased?.length || 0} time-based`);
        break;
      }
    }
    
    if (!testWorkflow) {
      // If no workflow with actions found, use any workflow
      for (const workflows of Object.values(workflowCategories)) {
        if (workflows.length > 0) {
          testWorkflow = workflows[0];
          console.log(`⚠️ No workflows with actions found, using: ${testWorkflow.name}`);
          break;
        }
      }
    }
    
    if (!testWorkflow) {
      console.log('❌ No workflows found for testing');
      return;
    }
    
    console.log('\n📊 WORKFLOW DATA TO BE SENT:');
    console.log('='.repeat(80));
    console.log(JSON.stringify(testWorkflow, null, 2));
    console.log('='.repeat(80));
    
    // Test with v2_deployment_focused (our enhanced prompt with JSON data)
    const promptConfig = framework.promptVariations.get('v2_deployment_focused');
    
    console.log('\n📤 SYSTEM PROMPT:');
    console.log('='.repeat(80));
    console.log(promptConfig.systemPrompt);
    console.log('='.repeat(80));
    
    const userPrompt = framework.formatPromptTemplate(promptConfig.userPromptTemplate, testWorkflow);
    console.log('\n📤 USER PROMPT:');
    console.log('='.repeat(80));
    console.log(userPrompt);
    console.log('='.repeat(80));
    
    console.log('\n🤖 Calling LLM...');
    const startTime = Date.now();
    
    // Call LLM with this prompt
    const response = await framework.orchestrator.processRequest({
      action: 'llm/invoke',
      orgId: 'default',
      userId: 'test-user',
      requestId: `input-output-test-${Date.now()}`,
      body: {
        systemPrompt: promptConfig.systemPrompt,
        userPrompt: userPrompt,
        model: 'claude-3-5-sonnet-20241022',
        maxTokens: 4000,
        provider: 'ANTHROPIC'
      }
    });
    
    const duration = Date.now() - startTime;
    
    // Extract response
    let rawResponse = response.success ? (response.result?.response || response.data?.content || response.data) : response.content || response;
    
    console.log('\n📥 LLM RESPONSE:');
    console.log('='.repeat(80));
    console.log(rawResponse);
    console.log('='.repeat(80));
    
    // Extract and validate XML
    const flowXML = framework.extractCleanXML(rawResponse);
    const validation = framework.validateFlowXML(flowXML);
    
    console.log('\n📄 EXTRACTED XML:');
    console.log('='.repeat(80));
    console.log(flowXML);
    console.log('='.repeat(80));
    
    console.log('\n📊 FINAL RESULTS:');
    console.log('='.repeat(50));
    console.log(`✅ XML Generated: ${!!flowXML ? 'Yes' : 'No'}`);
    console.log(`✅ XML Valid: ${validation.isValid ? 'Yes' : 'No'}`);
    console.log(`⏱️ Generation Time: ${duration}ms`);
    console.log(`📏 XML Length: ${flowXML?.length || 0} characters`);
    console.log(`📏 Input Length: ${userPrompt.length} characters`);
    console.log(`📏 Output Length: ${rawResponse.length} characters`);
    
    if (validation.errors?.length > 0) {
      console.log('\n❌ VALIDATION ERRORS:');
      validation.errors.forEach(err => console.log(`   - ${err}`));
    }
    
    if (validation.warnings?.length > 0) {
      console.log('\n⚠️ VALIDATION WARNINGS:');
      validation.warnings.forEach(warn => console.log(`   - ${warn}`));
    }
    
    console.log('\n🎉 Single input/output test completed!');
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  } finally {
    process.exit(0);
  }
})();