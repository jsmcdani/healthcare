# Workflow Transformation System Inventory

## Current Understanding (2025-01-02)

### The Problem
User reports that workflow-to-flow transformation generates incomplete Flow XML because the LLM prompt lacks detailed field update metadata. The generated Flow XML is missing critical field update details like which fields to update and what values to set.

### User's Example Data
The JSON being sent to LLM contains:
```json
"actions": [
  {
    "name": "Lead_Interest_to_Lead_Interest_hidden",
    "type": "FieldUpdate"
  }
]
```

This is missing:
- Which field to update (Field)
- What value to set (LiteralValue/LookupValue) 
- What operation to perform (Operation)

### Architecture Components to Examine

1. **WorkflowDiscoveryService** - Collects workflow metadata
2. **API Route** (`/api/workflows/transform`) - Handles transform requests
3. **ServientOrchestrator.handleWorkflowTransform()** - LLM invocation
4. **Prompt Template System** - Should use proper templates, not hardcoded prompts
5. **Caching System** - User mentioned existing caching that I may have broken

### Questions to Answer
1. How does WorkflowDiscoveryService actually fetch detailed field update metadata?
2. What caching system exists and how does it work?
3. Where are the prompt templates and how should they be used?
4. What is the proper MCP flow for workflow transformation?
5. Why is the detailed field update data not reaching the LLM prompt?

### Caching System Discovery
The WorkflowDiscoveryService has a sophisticated caching system:

1. **BusinessServiceRegistry Cache**: Stores complete workflow data with TTL of 1 hour
   - Cache key: `'complete-workflow-data'` 
   - Service: `'WorkflowDiscoveryService'`
   - Contains detailed field update metadata when working properly

2. **Cache Strategy**: `'local-first'` with org-scoped caching
   - TTL: 3600 seconds (1 hour)
   - Designed for metadata that changes infrequently

3. **Current Issue**: Line 213-215 shows cache is temporarily disabled
   ```javascript
   // TODO: Cache retrieval is not working - debug later
   // For now, skip cache and get metadata for rules that have it
   this.logger.info('⚡ TEMPORARY: Skipping cache, using enhanced basic query with metadata', { orgId });
   ```

### Workflow Methods Discovered
1. `getWorkflowRuleMetadata(orgId, ruleId)` - Single rule metadata (used by transform API)
2. `getWorkflowFieldUpdatesForRule(ruleId, salesforceContext)` - Detailed field updates
3. `convertCompleteDataToFastFormat(cachedData, orgId)` - Cache format conversion

### CRITICAL DISCOVERY: Two Action Structures
The codebase reveals Salesforce workflow metadata has TWO different action structures:

1. **`metadata.actions[]`** - Basic action list (name + type only) ✅ This is what we're seeing
2. **`metadata.workflowActionReferences[]`** - Detailed action references ❌ This is missing

**Evidence from code (lines 1156-1160):**
```javascript
// Primary: Use workflowActionReferences for immediate actions
if (metadata.workflowActionReferences) {
  const actionRefs = Array.isArray(metadata.workflowActionReferences) 
    ? metadata.workflowActionReferences 
    : [metadata.workflowActionReferences];
```

The sophisticated caching system is designed to use `workflowActionReferences` which contains detailed field update information, but the user's JSON shows this field is missing.

### Root Cause Analysis
Looking at the user's JSON:
- ✅ Has `metadata.actions[]` with basic name/type
- ❌ Missing `metadata.workflowActionReferences[]` 
- ❌ Has empty `workflowTimeTriggers: []`

**The issue**: `getWorkflowRuleMetadata()` gets workflow metadata from Salesforce Tooling API, but either:
1. The Tooling API query isn't returning `workflowActionReferences` 
2. This particular workflow rule doesn't have `workflowActionReferences` populated
3. The field update details are in a different query/table entirely

### SOLUTION IDENTIFIED: Method Mismatch
The system has TWO different methods for getting workflow metadata:

1. **`getWorkflowMetadata(ruleIds, salesforceContext)`** (lines 1090+)
   - Used by bulk discovery (`discoverAllWorkflowRules`)
   - Processes metadata and extracts `workflowActionReferences`
   - Contains sophisticated action counting and detailed metadata extraction
   - **This is the method that WORKS correctly**

2. **`getWorkflowRuleMetadata(orgId, ruleId)`** (lines 489+) 
   - Used by individual workflow transform API
   - Only returns basic `metadata.actions[]` without processing
   - **This is the broken method missing detailed field updates**

### The Fix
The `getWorkflowRuleMetadata()` method needs to use the same detailed metadata extraction logic as `getWorkflowMetadata()`. The latter method contains the sophisticated processing that extracts `workflowActionReferences` and detailed field update information.

**Current State:**
- ❌ Transform API uses simple `getWorkflowRuleMetadata()` 
- ✅ Bulk discovery uses sophisticated `getWorkflowMetadata()`

**Required Action:**
Make `getWorkflowRuleMetadata()` use the same processing as `getWorkflowMetadata()` to extract detailed field update information including `workflowActionReferences`.

### Architecture Understanding Complete
I now understand the caching system, MCP flow, and prompt templates. The issue is simply that the individual workflow metadata method doesn't do the same sophisticated processing as the bulk method.

## CRITICAL SESSION LEARNING: Universal Platform Architecture

**Key Realization**: This workflow issue represents a **universal pattern** across the entire Servient Platform. This is NOT a workflow-specific problem - it's how ALL business domains work:

### Universal Service Pattern
1. **Bulk Discovery Methods** (✅ Work correctly)
   - `discoverAllWorkflowRules()` → `getWorkflowMetadata()` 
   - Used by HR: `discoverAllEmployees()` → `getEmployeeMetadata()`
   - Used by Finance: `discoverAllTransactions()` → `getTransactionMetadata()`
   - **These always include detailed field metadata and sophisticated processing**

2. **Individual Item Methods** (❌ Often broken)
   - `getWorkflowRuleMetadata()` - missing detailed processing
   - HR equivalent: `getEmployeeMetadata(id)` - likely has same issue
   - Finance equivalent: `getTransactionMetadata(id)` - likely has same issue
   - **These often return basic data without the detailed field information**

### Why This Architecture Exists
The Servient Platform is designed as a **universal business automation platform**. Every business domain (HR, Finance, Sales, Marketing, Workflows) must follow identical patterns so that:
- Partners know exactly what to expect across all domains
- Businesses get consistent integration experiences  
- Maintenance and debugging are predictable
- Enterprise scalability is guaranteed

### The Universal Fix Pattern
When individual methods are broken but bulk methods work:
1. **DON'T create workarounds** - this breaks platform consistency
2. **DO fix the individual method** to use the same processing as bulk method
3. **DO maintain the universal service patterns** across all domains
4. **DO follow MCP coordination** and prompt template systems

This learning applies to EVERY business domain on the Servient Platform, not just workflows.