# DEMO HACKS AND TEMPORARY FIXES - POST-DEMO CLEANUP REQUIRED

## Overview
These are temporary hacks implemented for the investor demo that need proper fixes afterward.

## 1. WORKFLOW TRANSFORMATION - BYPASSING MCP ARCHITECTURE

### What We Hacked
- **File**: `src/api/routes.js` (convert-to-flow route)
- **Issue**: MCP routing was completely broken - handlers never called
- **Hack**: Direct API route implementation bypassing orchestrator MCP routing

### The Hack
```javascript
// CRITICAL FIX: Direct workflow transformation bypassing MCP routing issues
console.log('🔧 DIRECT TRANSFORMATION: Starting workflow transformation');

// Direct PromptService call instead of MCP
const prompt = await orchestrator.promptService.getPrompt(
  'WorkflowOrchestrationService', 
  'task_generate-flow-xml', 
  contextData
);

// Direct LLM service call instead of MCP
const llmResult = await orchestrator.llmService.invokeLLM(orgId, userId, {
  provider: 'anthropic',
  model: options.model || 'claude-3-5-sonnet-20241022',
  systemPrompt,
  userPrompt,
  temperature: 0.1,
  maxTokens: 4096,
  useOptimization: false
});
```

### Proper Fix Needed
- Fix MCP server routing so `handleWorkflowTransform` is actually called
- Remove direct service calls and restore proper orchestrator flow
- Fix `ServientOrchestrator.processRequest()` MCP integration

## 2. CACHE BYPASS - NOT USING PROPER CACHE ARCHITECTURE

### What We Hacked
- **File**: `src/api/routes.js` (convert-to-flow route)
- **Issue**: Redis cache had incomplete FieldUpdate metadata (missing field/literalValue)
- **Hack**: Force fresh metadata fetch instead of fixing cache population

### The Hack
```javascript
// ALWAYS fetch fresh metadata with enhanced FieldUpdate details for transformation
// This ensures we get complete field and literalValue information
if (workflowRuleId) {
  console.log('🔧 FORCE FRESH METADATA: Fetching enhanced workflow metadata');
  const metadataResult = await orchestrator.workflowDiscoveryService.getWorkflowRuleMetadata(req.orgId, workflowRuleId);
  workflow = metadataResult; // Override any cached data
}
```

### Proper Fix Needed
- **Root Cause**: Cache was built during workflow discovery but lost enhanced FieldUpdate details during ingestion work
- **Proper Fix**: 
  1. Fix `WorkflowDiscoveryService.discoverAllWorkflowRules()` to cache complete metadata
  2. Ensure `BusinessServiceRegistry` properly stores org-scoped workflow metadata with complete FieldUpdate details
  3. Fix cache invalidation/refresh when metadata structure changes
  4. Restore proper cache-first architecture with fallback to fresh fetch

### Cache Architecture Notes
- Cache is supposed to be **per-org** with **business service scoping**
- During discovery phase, complete metadata should be cached in `BusinessServiceRegistry`
- Individual API calls should use cached data first, fresh fetch as fallback
- Cache was probably corrupted/incomplete during metadata ingestion development

## 3. MANUAL XML CLEANUP - NOT USING LLM OPTIMIZATION

### What We Hacked
- **File**: `src/api/routes.js` (XML cleanup section)
- **Issue**: LLM generates invalid recordUpdate XML with filters/filterLogic/object
- **Hack**: Manual regex cleanup after LLM generation

### The Hack
```javascript
// CRITICAL FIX: Clean up problematic recordUpdate elements
if (flowXml && typeof flowXml === 'string') {
  flowXml = flowXml.replace(/(<recordUpdates>[\s\S]*?)<filterLogic>[\s\S]*?<\/filterLogic>([\s\S]*?<\/recordUpdates>)/g, '$1$2');
  flowXml = flowXml.replace(/(<recordUpdates>[\s\S]*?)<filters>[\s\S]*?<\/filters>([\s\S]*?<\/recordUpdates>)/g, '$1$2');
  flowXml = flowXml.replace(/(<recordUpdates>[\s\S]*?)<object>[\s\S]*?<\/object>([\s\S]*?<\/recordUpdates>)/g, '$1$2');
}
```

### Proper Fix Needed
- Improve prompt template to prevent LLM from generating invalid elements
- Remove manual XML cleanup and rely on proper LLM instruction following
- Add validation step instead of cleanup step

## 4. SAVEFLOW PARAMETER STRUCTURE FIX

### What We Fixed (Correctly)
- **Issue**: `saveFlow(orgId, {...})` vs `saveFlow({orgId, ...})`
- **Fix**: Corrected parameter structure to match FlowPersistenceService API
- **Status**: ✅ This fix is correct and should stay

## 5. FLOW API NAME GENERATION FIX

### What We Fixed (Correctly) 
- **Issue**: Generated Flow names with leading underscores (`_Lead_Interest...`)
- **Fix**: Proper sanitization removing leading/trailing underscores
- **Status**: ✅ This fix is correct and should stay

## POST-DEMO PRIORITIES (In Order)

1. **Fix MCP Architecture** - Restore proper orchestrator flow, remove direct service calls
2. **Fix Cache Population** - Ensure complete metadata is cached during discovery  
3. **Fix LLM Prompts** - Remove need for manual XML cleanup
4. **Test End-to-End** - Verify proper architecture works without hacks

## Files to Review and Clean Up

- `src/api/routes.js` - Remove direct transformation logic, restore MCP flow
- `src/core/ServientOrchestrator.js` - Fix MCP handler registration and routing
- `src/services/WorkflowDiscoveryService.js` - Ensure complete metadata caching
- `src/prompts/service/WorkflowOrchestrationService/task_generate-flow-xml.md` - Improve to eliminate XML cleanup need

## Demo Impact
These hacks enable the demo to work, but create technical debt that must be addressed to maintain the platform's architectural integrity.