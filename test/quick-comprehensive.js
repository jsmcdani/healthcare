// Quick comprehensive test with limited workflows
import { PromptTestingFramework } from './prompt-testing-framework.js';

console.log('🧪 Running Quick Comprehensive Prompt Test...');

const framework = new PromptTestingFramework();

// Override config for quick testing
framework.testConfig.batchSize = 2; // Only test 2 workflows
framework.testConfig.promptVariations = ['v2_deployment_focused']; // Only test 1 variation

(async () => {
  try {
    console.log('📋 Initializing framework...');
    await framework.initialize();
    
    console.log('🔍 Fetching workflows...');
    const workflowCategories = await framework.fetchCategorizedWorkflows();
    
    console.log('📊 Workflow categories found:');
    for (const [category, workflows] of Object.entries(workflowCategories)) {
      console.log(`   ${category}: ${workflows.length} workflows`);
    }
    
    console.log('\n🧪 Testing prompt variations...');
    const abTestResults = await framework.runABTesting(workflowCategories);
    
    console.log('\n📊 QUICK TEST RESULTS:');
    console.log('='.repeat(50));
    
    abTestResults.forEach((result, index) => {
      console.log(`\n${index + 1}. ${result.workflowName} (${result.category})`);
      console.log(`   Complexity: ${result.complexity}`);
      
      for (const [promptId, promptResult] of Object.entries(result.promptResults)) {
        console.log(`   ${promptId}:`);
        console.log(`     ✅ XML Generated: ${promptResult.xmlGenerated ? 'Yes' : 'No'}`);
        console.log(`     ✅ Valid: ${promptResult.xmlValid ? 'Yes' : 'No'}`);
        console.log(`     ⏱️ Time: ${promptResult.generationTime}ms`);
        console.log(`     📏 Length: ${promptResult.xmlLength} chars`);
        if (promptResult.errors?.length > 0) {
          console.log(`     ❌ Errors: ${promptResult.errors.join(', ')}`);
        }
      }
    });
    
    const analysis = framework.analyzeABTestResults(abTestResults);
    
    if (analysis.recommendations?.length > 0) {
      console.log('\n💡 RECOMMENDATIONS:');
      analysis.recommendations.forEach((rec, index) => {
        console.log(`${index + 1}. ${rec.message}`);
      });
    }
    
    console.log('\n🎉 Quick comprehensive test completed!');
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  } finally {
    process.exit(0);
  }
})();