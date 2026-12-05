# Context Reconstruction - What I Found

## Architecture Built in Last 5 Days

### Day 1 (Nov 24): Pass 3 Implementation + Nightly Pipeline Fixes
**Commits**: `90f5f8816`, `ff9c208be`

**What Was Built**:
- Pass 3 metadata ingestion to canonical collections (metadata_code, metadata_flows)
- Fixed ApexClasses to use direct Tooling API queries with snapshotId in _key
- Fixed ValidationRules same way
- Fixed WorkflowRules same way
- Fixed orgRegistry bugs in 5 nightly pipeline services

**Key Pattern Established**:
```javascript
// Direct Salesforce query, no service discovery
const query = `SELECT ... FROM ApexClass ORDER BY Name`;
const result = await this.orchestrator.salesforceService.toolingQuery(query, { orgId });

// Store with snapshotId in _key for multiple daily snapshots
await codeCollection.save({
  _key: `${snapshotId}_ApexClass_${Id}`,
  orgId,
  snapshotId,
  metadataType: 'ApexClass',
  // ... fields
});
```

### Days 2-5 (Nov 27-29): Intent IR + Recipe Architecture
**Commits**: `dccbbde81`, `ebf745ff0`, `17a68a373`, `671f9b045`

**Massive Architecture Addition**:
1. **Intent IR Schema** - Claude Structured Outputs for guaranteed valid queries
2. **Recipe System** - 42 declarative recipes for metadata analysis
3. **Intent Detector** - 4-tier detection (exact → pattern → semantic → ReAct)
4. **Recipe Executor** - DAG-based step execution
5. **Step Runners** - haven, cache, compute, LLM, API steps
6. **ReAct Executor** - AI-as-Controller for complex queries
7. **Metadata Analytics Facade** - Main entry point

**Files Added**:
- `src/modules/metadata-analytics/` - Complete analytics engine
- `src/modules/metadata-analytics/config/intents.json` - 53KB intent definitions
- `src/modules/metadata-analytics/config/steps.json` - Reusable step library
- 42 recipe JSON files in `config/recipes/`
- Schemas, runners, executors

## Current State

### Pass 3 Status (My Commit ea636122e - TODAY)
**What I Added**:
- Section 3.2: Apex Triggers → metadata_code
- Section 3.5: Flows → metadata_flows  
- Updated stats tracking

**Pattern Used**: Same as ApexClasses - direct Tooling API query

**Potential Issues User Identified**:
1. "Cannot inject flow metadata XML with tooling API" - Flows section may not work
2. I didn't fully understand the architecture before making changes
3. May have missed something about how triggers/flows should actually be ingested

## What I Don't Understand Yet

1. **Is my Flows implementation wrong?** 
   - I query `FlowDefinitionView` via Tooling API
   - FlowDefinitionService DOES use this same query (line 82)
   - But maybe I'm missing something about XML/metadata API

2. **Is there a DIFFERENT ingestion issue?**
   - Maybe triggers/flows aren't appearing in the RECIPE SYSTEM?
   - Maybe there's a caching issue?
   - Maybe the Haven Layer isn't seeing them?

3. **What does the Recipe System need?**
   - Does it need triggers/flows in specific collections?
   - Does it need specific graph edges?
   - Does Pass 3 feed into the Recipe analytics?

## Questions for User

1. Is my implementation of Triggers/Flows in Pass 3 correct or wrong?
2. If wrong, what's the correct way to ingest Flows (Metadata API vs Tooling API)?
3. Is there a different issue - like triggers/flows not appearing in analytics/recipes?
4. What was the actual problem you were trying to solve when sessions got corrupted?

---
**Status**: Waiting for clarification before proceeding
