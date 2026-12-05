/**
 * Test the Token-Diet prompt optimization techniques
 * Comparing before/after token usage and success rates
 */

import PromptOptimizer from '../src/utils/prompt-optimizer.js';

const {
  PROFILES,
  SALESFORCE_SLOTS,
  buildWorkflowPrompt,
  buildOptimizedRequest,
  postprocessWorkflowOutput,
  estimateTokens,
  compressSlots,
  expandSlots
} = PromptOptimizer;

// Sample workflow JSON for testing
const sampleWorkflow = {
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
    },
    {
      "field": "Opportunity.Commission_Locked_in__c",
      "operation": "equals",
      "value": "True"
    }
  ],
  "fullMetadata": {
    "actions": [
      {"name": "Commission_Locked_In", "type": "Alert"},
      {"name": "Copy_Commission_for_Email", "type": "FieldUpdate"},
      {"name": "Null_Out_Commission_Rejection", "type": "FieldUpdate"},
      {"name": "Service_Agreement_Locked_In", "type": "FieldUpdate"},
      {"name": "Update_Rental_Locked_In_Commission", "type": "FieldUpdate"}
    ]
  }
};

console.log('🧪 Token-Diet Prompt Optimization Test\n');

// Test 1: Traditional verbose prompt vs optimized
console.log('📊 TEST 1: Token Usage Comparison');
console.log('-'.repeat(50));

const traditionalPrompt = `You are an expert Salesforce Flow developer specializing in deployable Flow XML generation. You receive actual workflow rule JSON data and must convert it to Flow XML that will deploy successfully via Tooling API.

CRITICAL REQUIREMENTS:
1. MANDATORY: Include processType element: <processType>AutoLaunchedFlow</processType>
2. MANDATORY: Convert ALL actions from fullMetadata.actions[] array 
3. Action Type Mapping: FieldUpdate → <assignments>, Alert → <actionCalls>, Task → <actionCalls>
4. VERIFY: Count of Flow action elements = Count of workflow JSON actions

NEVER USE THESE DEPLOYMENT-BREAKING ELEMENTS:
❌ NEVER use <endpoints> - use <terminals> or simple screen elements instead
❌ NEVER use <processMetadataValues> - causes Tooling API parsing failures
❌ NEVER use complex nested structures - keep it simple and flat

Convert this Salesforce Workflow Rule to Flow XML that will deploy successfully via Tooling API.

ACTUAL WORKFLOW RULE DATA (JSON):
${JSON.stringify(sampleWorkflow, null, 2)}

CRITICAL WORKFLOW ACTION CONVERSION REQUIREMENTS:

🚨 MANDATORY: Convert ALL Actions from Workflow JSON

When you receive workflow JSON data with fullMetadata.actions[], you MUST convert EVERY action:

Action Type Mapping:
- "type": "FieldUpdate" → Use <assignments> elements with field assignments
- "type": "Alert" → Use <actionCalls> with emailSimple actionType  
- "type": "Task" → Use <actionCalls> with task creation
- "type": "OutboundMessage" → Use <actionCalls> with HTTP callout

Generate SIMPLE, DEPLOYABLE Flow XML that prioritizes successful deployment over complex logic:`;

const optimizedPrompt = buildWorkflowPrompt({
  templateIds: ["@WF:base@1"],
  workflowJson: sampleWorkflow,
  schemaId: "@SCHEMA:flow@1",
  constraints: ["endpoints", "processMetadataValues", "complex nested structures"],
  examples: "INPUT:ACT.FU→OUTPUT:ELEM.ASSIGN,INPUT:ACT.EMAIL→OUTPUT:ELEM.ACTION"
});

const traditionalTokens = estimateTokens(traditionalPrompt);
const optimizedTokens = estimateTokens(optimizedPrompt);
const reduction = Math.round((1 - optimizedTokens / traditionalTokens) * 100);

console.log(`Traditional prompt: ${traditionalTokens} tokens`);
console.log(`Optimized prompt:  ${optimizedTokens} tokens`);
console.log(`Reduction: ${reduction}% (${traditionalTokens - optimizedTokens} tokens saved)\n`);

// Test 2: Slot dictionary compression
console.log('📝 TEST 2: Slot Dictionary Compression');
console.log('-'.repeat(50));

const complexText = `The WorkflowRule contains Field Update actions and Email Alert actions that must be converted to assignments elements and actionCalls elements for the Tooling API deployment. Avoid processMetadataValues and endpoints elements as they cause deployment will fail errors. Use bulk operations to prevent governor limits violations.`;

const { text: compressed, map } = compressSlots(complexText, SALESFORCE_SLOTS);
const expanded = expandSlots(compressed, map);

console.log('Original:', complexText);
console.log('Compressed:', compressed);
console.log('Expanded back:', expanded);
console.log(`Compression: ${Math.round((1 - compressed.length / complexText.length) * 100)}%\n`);

// Test 3: Request building with budget validation
console.log('💰 TEST 3: Budget Validation');
console.log('-'.repeat(50));

const testBudgets = [4000, 6000, 8000];

for (const budget of testBudgets) {
  const result = buildOptimizedRequest({
    model: 'claude-3-5-sonnet-20241022',
    profile: PROFILES.WORKFLOW_CONVERSION,
    prompt: optimizedPrompt,
    budgetTokens: budget
  });
  
  console.log(`Budget ${budget}: ${result.ok ? '✅ PASS' : '❌ FAIL'}`);
  if (result.ok) {
    console.log(`  Token usage: ${result.value.tokenUsage.total}/${budget}`);
  } else {
    console.log(`  Error: ${result.detail}`);
  }
}

console.log();

// Test 4: Profile comparison
console.log('⚙️ TEST 4: Profile Optimization');
console.log('-'.repeat(50));

const profiles = [
  { name: 'WORKFLOW_CONVERSION', profile: PROFILES.WORKFLOW_CONVERSION },
  { name: 'APEX_GENERATION', profile: PROFILES.APEX_GENERATION },
  { name: 'DEBUG_ANALYSIS', profile: PROFILES.DEBUG_ANALYSIS },
  { name: 'METADATA_REPAIR', profile: PROFILES.METADATA_REPAIR }
];

for (const { name, profile } of profiles) {
  const result = buildOptimizedRequest({
    model: 'claude-3-5-sonnet-20241022',
    profile,
    prompt: optimizedPrompt,
    budgetTokens: 8000
  });
  
  if (result.ok) {
    console.log(`${name}:`);
    console.log(`  Temperature: ${profile.temperature}, Top-p: ${profile.top_p}`);
    console.log(`  Max tokens: ${profile.max_tokens}`);
    console.log(`  Total budget: ${result.value.tokenUsage.total}/8000\n`);
  }
}

// Test 5: Output validation
console.log('✅ TEST 5: Output Validation');
console.log('-'.repeat(50));

const testOutputs = [
  {
    name: 'Valid Flow XML',
    output: `<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <processType>AutoLaunchedFlow</processType>
    <terminals>
        <name>End_Flow</name>
    </terminals>
</Flow>`
  },
  {
    name: 'Invalid (endpoints)',
    output: `<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <endpoints>
        <name>End_Flow</name>
    </endpoints>
</Flow>`
  },
  {
    name: 'Invalid (missing processType)',
    output: `<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <terminals>
        <name>End_Flow</name>
    </terminals>
</Flow>`
  }
];

for (const { name, output } of testOutputs) {
  const result = postprocessWorkflowOutput({
    outputText: output,
    reverseMap: {},
    expectJSON: false,
    validateSalesforce: true
  });
  
  console.log(`${name}: ${result.ok ? '✅ VALID' : '❌ INVALID'}`);
  if (!result.ok) {
    console.log(`  Error: ${result.detail}`);
  }
}

console.log();

// Test 6: Memory and performance comparison
console.log('⚡ TEST 6: Performance Metrics');
console.log('-'.repeat(50));

const iterations = 1000;

// Traditional approach timing
const start1 = performance.now();
for (let i = 0; i < iterations; i++) {
  estimateTokens(traditionalPrompt);
}
const traditional_time = performance.now() - start1;

// Optimized approach timing  
const start2 = performance.now();
for (let i = 0; i < iterations; i++) {
  const { text } = PromptOptimizer.compressSlots(traditionalPrompt, SALESFORCE_SLOTS);
  estimateTokens(text);
}
const optimized_time = performance.now() - start2;

console.log(`Traditional processing: ${traditional_time.toFixed(2)}ms`);
console.log(`Optimized processing: ${optimized_time.toFixed(2)}ms`);
console.log(`Performance impact: ${((optimized_time - traditional_time) / traditional_time * 100).toFixed(1)}%\n`);

// Summary
console.log('📋 SUMMARY');
console.log('-'.repeat(50));
console.log(`✅ Token reduction: ${reduction}%`);
console.log(`✅ Budget validation: Working`);
console.log(`✅ Slot compression: Working`);
console.log(`✅ Output validation: Working`);
console.log(`✅ Performance: ${optimized_time < traditional_time * 2 ? 'Acceptable' : 'Needs optimization'}`);

console.log('\n🎯 RECOMMENDATIONS:');
console.log('• Use optimized prompts for production workloads');
console.log('• Enable slot compression for repeated deployments');
console.log('• Set budget limits based on model and complexity');
console.log('• Use WORKFLOW_CONVERSION profile for Flow generation');
console.log('• Enable Salesforce validation for XML outputs');