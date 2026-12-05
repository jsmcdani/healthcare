/**
 * Test the integrated token-diet optimization in the production workflow
 */

import { LLMService } from '../src/services/LLMService.js';
import PromptOptimizer from '../src/utils/prompt-optimizer.js';

console.log('🧪 Integration Optimization Test\n');

// Mock orchestrator and event system for testing
const mockOrchestrator = {
  registerMCPHandler: () => {},
  processRequest: async (req) => req
};

const mockEventSystem = {
  emitEvent: () => {}
};

// Initialize LLMService
const llmService = new LLMService(mockOrchestrator, mockEventSystem);

// Test workflow JSON
const testWorkflow = {
  "id": "01Q0z000000N6nzEAC", 
  "name": "Service Agreement Locked In",
  "object": "Opportunity",
  "active": false,
  "triggerType": "onCreateOrTriggeringUpdate",
  "criteriaItems": [
    {
      "field": "Opportunity.RecordTypeId",
      "operation": "equals",
      "value": "Service Agreement - Approved"
    }
  ],
  "fullMetadata": {
    "actions": [
      {"name": "Commission_Locked_In", "type": "Alert"},
      {"name": "Copy_Commission_for_Email", "type": "FieldUpdate"}
    ]
  }
};

async function testOptimization() {
  console.log('📋 TEST 1: Direct Optimization Building');
  console.log('-'.repeat(50));
  
  // Test 1: Direct optimization
  const workflowPrompt = PromptOptimizer.buildWorkflowPrompt({
    templateIds: ["@WF:base@1"],
    workflowJson: testWorkflow,
    schemaId: "@SCHEMA:flow@1",
    constraints: ["endpoints", "processMetadataValues"],
    examples: "INPUT:ACT.FU→OUTPUT:ELEM.ASSIGN"
  });
  
  console.log('Generated workflow prompt:');
  console.log(workflowPrompt);
  console.log(`Length: ${workflowPrompt.length} chars`);
  console.log(`Estimated tokens: ${PromptOptimizer.estimateTokens(workflowPrompt)}\n`);
  
  console.log('📋 TEST 2: Optimized Request Building');
  console.log('-'.repeat(50));
  
  const optimizedRequest = PromptOptimizer.buildOptimizedRequest({
    model: 'claude-3-5-sonnet-20241022',
    profile: PromptOptimizer.PROFILES.WORKFLOW_CONVERSION,
    prompt: workflowPrompt,
    slots: PromptOptimizer.SALESFORCE_SLOTS,
    budgetTokens: 8000
  });
  
  if (optimizedRequest.ok) {
    console.log('✅ Optimization successful');
    console.log('Token usage:', optimizedRequest.value.tokenUsage);
    console.log('Request length:', optimizedRequest.value.request.prompt.length);
    console.log('Temperature:', optimizedRequest.value.request.temperature);
    console.log('Max tokens:', optimizedRequest.value.request.max_tokens);
  } else {
    console.log('❌ Optimization failed:', optimizedRequest.detail);
  }
  
  console.log('\n📋 TEST 3: Template Expansion');
  console.log('-'.repeat(50));
  
  // Check template expansion
  const templateTest = "@WF:base@1 with @SCHEMA:flow@1";
  console.log('Before expansion:', templateTest);
  
  let expanded = templateTest;
  for (const [templateId, expansion] of Object.entries(PromptOptimizer.TEMPLATE_IDS)) {
    expanded = expanded.replace(new RegExp(templateId.replace(/[{}]/g, '\\$&'), 'g'), expansion);
  }
  console.log('After expansion:', expanded.substring(0, 200) + '...');
  
  console.log('\n📋 TEST 4: Slot Compression Test');
  console.log('-'.repeat(50));
  
  const testText = "The WorkflowRule contains Field Update actions and Email Alert actions for the Tooling API deployment.";
  const { text: compressed, map } = PromptOptimizer.compressSlots(testText, PromptOptimizer.SALESFORCE_SLOTS);
  
  console.log('Original:', testText);
  console.log('Compressed:', compressed);
  console.log('Reverse map keys:', Object.keys(map));
  
  const expanded_back = PromptOptimizer.expandSlots(compressed, map);
  console.log('Expanded back:', expanded_back);
  console.log('Round-trip success:', testText === expanded_back);
}

// Run tests
testOptimization().then(() => {
  console.log('\n✅ Integration optimization tests completed!');
}).catch(error => {
  console.error('❌ Test failed:', error);
});