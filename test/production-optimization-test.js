/**
 * Test Token-Diet optimization on actual production workflow data
 */

import PromptOptimizer from '../src/utils/prompt-optimizer.js';
import fs from 'fs';

console.log('📋 PRODUCTION TEST: Token-Diet on Real Workflow Data');
console.log('='.repeat(60));
console.log();

// Load the actual workflow data from the test logs
const workflowData = JSON.parse(fs.readFileSync('./test/logs/Service_Agreement_Locked_In_2025-08-26T17-44-42-070Z_WORKFLOW_DATA.json'));
const systemPrompt = fs.readFileSync('./test/logs/Service_Agreement_Locked_In_2025-08-26T17-44-42-070Z_SYSTEM_PROMPT.txt', 'utf8');
const userPrompt = fs.readFileSync('./test/logs/Service_Agreement_Locked_In_2025-08-26T17-44-42-070Z_USER_PROMPT.txt', 'utf8');

console.log('Original Prompt Lengths:');
console.log('- System Prompt:', systemPrompt.length, 'chars');
console.log('- User Prompt:', userPrompt.length, 'chars');
console.log('- Combined:', (systemPrompt + userPrompt).length, 'chars');
console.log('- Estimated tokens:', PromptOptimizer.estimateTokens(systemPrompt + userPrompt));
console.log();

// Build optimized workflow prompt
const optimizedPrompt = PromptOptimizer.buildWorkflowPrompt({
  templateIds: ['@WF:base@1'],
  workflowJson: workflowData,
  schemaId: '@SCHEMA:flow@1',
  constraints: ['endpoints', 'processMetadataValues'],
  examples: 'INPUT:ACT.FU→OUTPUT:ELEM.ASSIGN,INPUT:ACT.EMAIL→OUTPUT:ELEM.ACTION'
});

console.log('Optimized Prompt:');
console.log('- Length:', optimizedPrompt.length, 'chars');
console.log('- Estimated tokens:', PromptOptimizer.estimateTokens(optimizedPrompt));
console.log();

// Calculate token reduction
const originalTokens = PromptOptimizer.estimateTokens(systemPrompt + userPrompt);
const optimizedTokens = PromptOptimizer.estimateTokens(optimizedPrompt);
const reduction = ((originalTokens - optimizedTokens) / originalTokens * 100).toFixed(1);

console.log('📊 TOKEN-DIET RESULTS:');
console.log('- Original tokens:', originalTokens);
console.log('- Optimized tokens:', optimizedTokens);
console.log('- Token reduction:', reduction + '%');
console.log('- Savings:', (originalTokens - optimizedTokens), 'tokens');
console.log();

// Test budget validation
const budgetTest = PromptOptimizer.buildOptimizedRequest({
  model: 'claude-3-5-sonnet-20241022',
  profile: PromptOptimizer.PROFILES.WORKFLOW_CONVERSION,
  prompt: optimizedPrompt,
  slots: PromptOptimizer.SALESFORCE_SLOTS,
  budgetTokens: 8000
});

if (budgetTest.ok) {
  console.log('✅ Budget validation passed');
  console.log('- Token usage within budget:', budgetTest.value.tokenUsage.total, '/ 8000');
  console.log('- Temperature:', budgetTest.value.request.temperature);
  console.log('- Max tokens:', budgetTest.value.request.max_tokens);
} else {
  console.log('❌ Budget validation failed:', budgetTest.detail);
}

console.log();
console.log('🎯 OPTIMIZATION SUMMARY:');
console.log(`The Token-Diet system achieved ${reduction}% token reduction`);
console.log(`Saving ${originalTokens - optimizedTokens} tokens per workflow conversion`);
console.log(`With tight decoding parameters (temp=0.1) for consistent output`);