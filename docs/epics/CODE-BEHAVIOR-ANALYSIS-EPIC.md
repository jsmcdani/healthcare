# Epic: Deterministic Code Behavior Analysis

**Epic Key**: CBA-001
**Epic Name**: Data-Aware Code Analysis for Flow Optimizer & Apex Analyzer
**Priority**: High
**Labels**: `flow-optimizer`, `apex-analyzer`, `deterministic`, `dml-analysis`

---

## Epic Summary

Enhance Flow Optimizer and Apex Analyzer with data distribution context (skew patterns, record volumes, churn rates) to enable **deterministic predictions** of code behavior. Instead of generic warnings like "this might cause issues," the tools will provide specific predictions: "this code WILL fail 40% of the time in bulk operations because of the actual data patterns."

## The Problem We're Solving

**Current State (Guessing):**

- Flow Optimizer: "This After-Save Flow updates parent records" → So what?
- Apex Analyzer: "This trigger has DML in a loop" → Maybe it's fine, maybe not?

**Target State (Deterministic):**

- Flow Optimizer: "This After-Save Flow updates Account. Account ID 001xxx has 15,420 child Contacts. Bulk Contact updates WILL cause lock contention. Estimated failure rate: 40-60%."
- Apex Analyzer: "This trigger fires on Lead. Integration User owns 12,500 Leads. Owner changes WILL trigger sharing recalculation cascade affecting 3 role hierarchy levels."

## Business Value

- **Deterministic Analysis**: Know exactly what will happen, not what might happen
- **Actionable Intelligence**: Specific failure predictions tied to specific code
- **Prioritized Remediation**: Fix the code that actually matters based on real data
- **Reduced Production Incidents**: Catch DML failures before deployment

## Success Metrics

| Metric                   | Target                                                         |
| ------------------------ | -------------------------------------------------------------- |
| Prediction accuracy      | >90% correlation with actual runtime behavior                  |
| False positive reduction | 50% fewer generic warnings, replaced with specific predictions |
| Time to root cause       | <5 min to identify why code fails in production                |

---

## Technical Concept

```
┌─────────────────────────────────────────────────────────────────┐
│                  DETERMINISTIC CODE ANALYSIS                    │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│   DATA CONTEXT                     CODE ANALYSIS                │
│   ─────────────                    ─────────────                │
│   • Record counts                  • Flow structure             │
│   • Owner distribution      +      • Trigger events      =     │
│   • Parent-child counts            • DML operations             │
│   • Churn patterns                 • SOQL patterns              │
│                                                                 │
│                         ▼                                       │
│              DETERMINISTIC PREDICTIONS                          │
│              ─────────────────────────                          │
│              • "WILL cause lock contention"                     │
│              • "WILL fail at 10k+ records"                      │
│              • "WILL trigger sharing recalc"                    │
│              • "Unnecessary DML on stale data"                  │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## Stories

### CBA-101: Data Context Collection Service

**Story Points**: 5
**Priority**: P0 - Must Have
**Labels**: `backend`, `api`, `shared-service`

#### Description

Build shared service that collects data distribution patterns for use by Flow Optimizer and Apex Analyzer. This is NOT a standalone feature - it feeds context into existing analyzers.

#### Data Points to Collect

| Data Point              | Why It Matters for Code Analysis            |
| ----------------------- | ------------------------------------------- |
| Record count per object | Determines if bulk patterns matter          |
| Owner distribution      | Predicts sharing recalc impact              |
| Parent-child counts     | Predicts lock contention on parent updates  |
| Churn (7/30/90 days)    | Identifies unnecessary DML on stale records |

#### Acceptance Criteria

- [ ] Collect record counts via `/limits/recordCount` API
- [ ] Query owner distribution for objects >50k records
- [ ] Query parent-child distribution for lookup/master-detail relationships
- [ ] Calculate churn percentages (active vs stale records)
- [ ] Cache results in Redis (1-hour TTL)
- [ ] Expose via internal service API for Flow Optimizer and Apex Analyzer

#### Technical Notes

```javascript
// Service interface for analyzers
class DataContextService {
  async getObjectContext(orgId, objectName) {
    return {
      recordCount: 150000,
      ownerSkew: {
        maxOwner: "005xxx",
        maxOwnerName: "Integration User",
        maxCount: 12500,
        skewLevel: "CRITICAL", // >10k
      },
      parentChildSkew: {
        parent: "Account",
        hotParent: { id: "001xxx", name: "Global Corp" },
        childCount: 15420,
        skewLevel: "CRITICAL",
      },
      churn: {
        activePercent: 11, // modified in last 90 days
        stalePercent: 89, // not modified in 90+ days
        churnLevel: "STALE",
      },
    };
  }
}
```

---

### CBA-102: Flow Optimizer - DML Behavior Predictions

**Story Points**: 8
**Priority**: P0 - Must Have
**Labels**: `flow-optimizer`, `frontend`, `predictions`

#### Description

Enhance Flow Optimizer to show deterministic DML behavior predictions based on data context. When analyzing a Flow, show exactly what will happen when the Flow executes against the actual data.

#### New Analysis Capabilities

**For After-Save Flows:**

```
CURRENT: "After-Save Flow detected"
NEW:     "After-Save Flow on Contact. Parent Account '001xxx' has 15,420 children.
          PREDICTION: Lock contention on bulk operations.
          FAILURE RATE: 40-60% during concurrent updates.
          RECOMMENDATION: Convert to Platform Event pattern."
```

**For Flows with Parent Updates:**

```
CURRENT: "Flow updates parent record"
NEW:     "Flow updates Account from Contact trigger.
          DATA CONTEXT: 3 Accounts have >10k Contacts each.
          PREDICTION: Parent lock held for duration of Flow execution (est. 500ms).
          IMPACT: Concurrent Contact saves on same Account WILL fail.
          RECOMMENDATION: Move parent update to async (Queueable via Invocable Apex)."
```

**For Flows with Loops:**

```
CURRENT: "Loop with Get Records detected"
NEW:     "Loop queries Account in each iteration.
          DATA CONTEXT: 89% of records are stale (no changes in 90+ days).
          PREDICTION: Unnecessary SOQL on records that won't change.
          RECOMMENDATION: Add entry criteria to filter stale records."
```

#### UI Integration

- Add "DML Behavior" panel to Flow analysis view
- Show data context inline with Flow elements
- Color-code predictions: GREEN (safe), YELLOW (caution), RED (will fail)

#### Acceptance Criteria

- [ ] Fetch data context when Flow is analyzed
- [ ] Calculate DML impact for each Flow element that does DML
- [ ] Show specific predictions with failure rate estimates
- [ ] Differentiate Before-Save (safe) vs After-Save (risky) with data context
- [ ] Link recommendations to specific data patterns

---

### CBA-103: Apex Analyzer - Trigger Behavior Predictions

**Story Points**: 8
**Priority**: P0 - Must Have
**Labels**: `apex-analyzer`, `frontend`, `predictions`

#### Description

Enhance Apex Analyzer to show deterministic trigger behavior predictions based on data context. When analyzing Apex code, show exactly what DML patterns will occur at runtime.

#### New Analysis Capabilities

**For Triggers with Owner Operations:**

```
CURRENT: "Trigger modifies OwnerId"
NEW:     "Trigger changes record ownership.
          DATA CONTEXT: 'Integration User' owns 12,500 records of this object.
          PREDICTION: Ownership change triggers sharing recalculation.
          IMPACT: Role hierarchy has 4 levels - recalc affects 847 users.
          PERFORMANCE: Est. 3-5 seconds per ownership change on skewed owner.
          RECOMMENDATION: Remove Integration User from role hierarchy OR distribute records."
```

**For Triggers with Parent DML:**

```
CURRENT: "Trigger updates parent record"
NEW:     "Trigger updates Account from Contact after-insert.
          DATA CONTEXT: Account '001xxx' (Global Corp) has 15,420 Contacts.
          PREDICTION: Every Contact insert locks Account for ~50ms.
          CONCURRENCY: 10 concurrent inserts = 500ms lock chain.
          FAILURE THRESHOLD: >20 concurrent inserts WILL cause UNABLE_TO_LOCK_ROW.
          RECOMMENDATION: Use Queueable for parent updates OR implement retry logic."
```

**For Triggers with Rollup Patterns:**

```
CURRENT: "Trigger calculates rollup summary"
NEW:     "Trigger recalculates Account.Total_Contacts__c on Contact change.
          DATA CONTEXT: 3 Accounts have >10k Contacts.
          PREDICTION: Rollup query scans all children on each update.
          PERFORMANCE: 15,420 child scan = est. 200-400ms per trigger execution.
          RECOMMENDATION: Use async rollup pattern OR Salesforce native rollup summary."
```

#### UI Integration

- Add "Runtime Behavior" panel to trigger analysis view
- Show data context for each DML operation in code
- Highlight specific lines that will be problematic with THIS data

#### Acceptance Criteria

- [ ] Analyze trigger DML operations against data context
- [ ] Predict sharing recalc impact for owner operations
- [ ] Predict lock contention for parent operations
- [ ] Estimate performance based on record volumes
- [ ] Show which specific records/users cause the problem

---

### CBA-104: Skew Pattern Queries

**Story Points**: 5
**Priority**: P0 - Must Have
**Labels**: `backend`, `soql`, `salesforce`

#### Description

Implement SOQL queries to detect data distribution patterns that affect code behavior.

#### Queries

**Owner Distribution (for sharing recalc predictions):**

```sql
SELECT OwnerId, COUNT(Id) recordCount
FROM {Object}
GROUP BY OwnerId
ORDER BY COUNT(Id) DESC
LIMIT 10
```

**Parent-Child Distribution (for lock contention predictions):**

```sql
SELECT {ParentField}, COUNT(Id) childCount
FROM {ChildObject}
WHERE {ParentField} != null
GROUP BY {ParentField}
ORDER BY COUNT(Id) DESC
LIMIT 10
```

**Churn Analysis (for unnecessary DML detection):**

```sql
-- Active records (worth processing)
SELECT COUNT() FROM {Object} WHERE LastModifiedDate = LAST_N_DAYS:90

-- Stale records (potentially skip)
SELECT COUNT() FROM {Object} WHERE LastModifiedDate < LAST_N_DAYS:90
```

#### Thresholds (Salesforce Best Practices)

| Pattern             | OK     | WARNING      | CRITICAL |
| ------------------- | ------ | ------------ | -------- |
| Records per owner   | <5,000 | 5,000-10,000 | >10,000  |
| Children per parent | <5,000 | 5,000-10,000 | >10,000  |
| Stale record %      | <50%   | 50-80%       | >80%     |

#### Acceptance Criteria

- [ ] Query owner distribution for specified objects
- [ ] Query parent-child distribution for relationships
- [ ] Calculate churn percentages
- [ ] Only run expensive queries on large objects (>50k records)
- [ ] Handle query timeouts gracefully

---

### CBA-105: Behavior Prediction Engine

**Story Points**: 8
**Priority**: P0 - Must Have
**Labels**: `backend`, `ai`, `predictions`

#### Description

Build the prediction engine that combines code analysis with data context to generate deterministic behavior predictions.

#### Prediction Types

**1. Lock Contention Prediction**

```javascript
function predictLockContention(flowOrTrigger, dataContext) {
  // After-Save + Parent Update + Skewed Parent = HIGH contention
  if (
    flowOrTrigger.type === "Flow" &&
    flowOrTrigger.timing === "After-Save" &&
    flowOrTrigger.updatesParent &&
    dataContext.parentChildSkew.skewLevel === "CRITICAL"
  ) {
    return {
      prediction: "WILL_FAIL",
      failureRate: "40-60%",
      scenario: "Concurrent bulk operations on children of hot parent",
      mechanism:
        "After-Save Flow holds lock for ~500ms, exceeds 10s timeout with >20 concurrent",
    };
  }
}
```

**2. Sharing Recalc Prediction**

```javascript
function predictSharingRecalc(trigger, dataContext) {
  // Owner change + Skewed Owner + Role Hierarchy = SLOW recalc
  if (
    trigger.changesOwner &&
    dataContext.ownerSkew.skewLevel === "CRITICAL" &&
    dataContext.ownerSkew.ownerInRoleHierarchy
  ) {
    return {
      prediction: "PERFORMANCE_DEGRADATION",
      impact: `Sharing recalc for ${dataContext.ownerSkew.maxCount} records`,
      affectedUsers: dataContext.roleHierarchyDepth * avgUsersPerLevel,
      estimatedTime: `${dataContext.ownerSkew.maxCount * 0.5}ms per operation`,
    };
  }
}
```

**3. Unnecessary DML Prediction**

```javascript
function predictUnnecessaryDML(flowOrTrigger, dataContext) {
  // High stale % + No entry criteria = Wasted DML
  if (
    dataContext.churn.stalePercent > 80 &&
    !flowOrTrigger.hasDateBasedEntryCriteria
  ) {
    return {
      prediction: "INEFFICIENT",
      waste: `${dataContext.churn.stalePercent}% of DML operations on unchanged records`,
      recommendation: "Add entry criteria: LastModifiedDate = LAST_N_DAYS:90",
    };
  }
}
```

#### Acceptance Criteria

- [ ] Predict lock contention based on Flow timing + parent skew
- [ ] Predict sharing recalc based on owner operations + owner skew
- [ ] Predict unnecessary DML based on churn patterns
- [ ] Generate specific failure rate estimates
- [ ] Provide mechanism explanation (WHY it will fail)

---

### CBA-106: AI-Enhanced Recommendations

**Story Points**: 5
**Priority**: P1 - Should Have
**Labels**: `ai`, `prompt-engineering`, `llm`

#### Description

Enhance the prediction engine with AI-generated recommendations that are specific to the code AND data context.

#### Prompt Structure

```markdown
You are analyzing Salesforce automation code behavior.

CODE CONTEXT:

- Type: {Flow|Apex Trigger}
- Object: {ObjectName}
- Operations: {DML operations detected}
- Timing: {Before-Save|After-Save|Before|After}

DATA CONTEXT:

- Record count: {count}
- Owner skew: {skewLevel} - {maxOwner} owns {maxCount} records
- Parent-child skew: {skewLevel} - {hotParent} has {childCount} children
- Churn: {stalePercent}% stale (not modified in 90 days)

PREDICTION:
{Generated prediction from CBA-105}

Generate specific recommendations that address THIS code with THIS data.
Do not give generic advice. Reference the specific skew patterns and counts.

For Flows: Consider Before-Save conversion, Platform Events, Invocable Apex
For Apex: Consider Batch processing, Queueable, FOR UPDATE, retry logic
```

#### Acceptance Criteria

- [ ] Generate code-specific recommendations (not generic)
- [ ] Reference actual data patterns in recommendations
- [ ] Differentiate Flow vs Apex recommendations
- [ ] Provide code examples where appropriate

---

### CBA-107: Haven Layer Integration

**Story Points**: 5
**Priority**: P0 - Must Have
**Labels**: `backend`, `arangodb`, `haven-layer`

#### Description

Query Haven Layer graph to get relationship metadata needed for parent-child skew analysis.

#### Required Queries

```javascript
// Get all parent-child relationships for an object
const getObjectRelationships = `
  FOR obj IN org_@orgId_objects
    FILTER obj.name == @objectName
    LET lookups = (
      FOR field IN org_@orgId_fields
        FILTER field.objectName == @objectName
        FILTER field.type IN ['Lookup', 'MasterDetail']
        RETURN {
          fieldName: field.name,
          parentObject: field.referenceTo,
          relationshipType: field.type
        }
    )
    RETURN { object: obj.name, parentRelationships: lookups }
`;

// Get automation count for risk assessment
const getAutomationDensity = `
  FOR obj IN org_@orgId_objects
    FILTER obj.name == @objectName
    LET triggers = LENGTH(
      FOR t IN org_@orgId_apex_triggers
        FILTER t.objectApiName == obj.name
        RETURN 1
    )
    LET flows = LENGTH(
      FOR f IN org_@orgId_flows
        FILTER f.objectApiName == obj.name
        RETURN 1
    )
    RETURN {
      object: obj.name,
      triggerCount: triggers,
      flowCount: flows,
      automationDensity: triggers + flows
    }
`;
```

#### Acceptance Criteria

- [ ] Query parent-child relationships from Haven Layer
- [ ] Identify which relationships to analyze for skew
- [ ] Get automation density for risk weighting
- [ ] Cache relationship metadata (changes infrequently)

---

## Integration Points

### Flow Optimizer Changes

| Current Feature               | Enhancement                                |
| ----------------------------- | ------------------------------------------ |
| Flow structure analysis       | + Data context for each DML element        |
| "After-Save detected" warning | + Specific lock contention prediction      |
| "Updates parent" warning      | + Hot parent identification + failure rate |
| Performance recommendations   | + Based on actual record volumes           |

### Apex Analyzer Changes

| Current Feature          | Enhancement                     |
| ------------------------ | ------------------------------- |
| Trigger event analysis   | + Data context for each trigger |
| "DML in loop" warning    | + Impact based on record counts |
| "Owner change" detection | + Sharing recalc prediction     |
| Code quality score       | + Data-aware risk score         |

---

## Dependencies

| Ticket  | Depends On       | Reason                                     |
| ------- | ---------------- | ------------------------------------------ |
| CBA-102 | CBA-101, CBA-104 | Flow Optimizer needs data context          |
| CBA-103 | CBA-101, CBA-104 | Apex Analyzer needs data context           |
| CBA-105 | CBA-104, CBA-107 | Predictions need skew data + relationships |
| CBA-106 | CBA-105          | AI needs predictions to enhance            |

---

## Sprint Planning

### Sprint 1 (Data Collection)

- CBA-101: Data Context Collection Service
- CBA-104: Skew Pattern Queries
- CBA-107: Haven Layer Integration

### Sprint 2 (Predictions)

- CBA-105: Behavior Prediction Engine
- CBA-102: Flow Optimizer - DML Behavior Predictions

### Sprint 3 (Complete Integration)

- CBA-103: Apex Analyzer - Trigger Behavior Predictions
- CBA-106: AI-Enhanced Recommendations

---

## Examples of Deterministic Output

### Flow Optimizer Example

```
┌─────────────────────────────────────────────────────────────────┐
│ FLOW: Update_Account_Stats                                      │
│ Type: Record-Triggered (After-Save) on Contact                  │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ⚠️  DML BEHAVIOR PREDICTION                                     │
│                                                                 │
│ This Flow updates parent Account record.                        │
│                                                                 │
│ DATA CONTEXT:                                                   │
│ • Account "Global Corp" (001xxx) has 15,420 Contacts           │
│ • This exceeds the 10,000 child threshold                       │
│ • 3 other Accounts also exceed threshold                        │
│                                                                 │
│ PREDICTION:                                                     │
│ ┌─────────────────────────────────────────────────────────┐    │
│ │ 🔴 WILL CAUSE LOCK CONTENTION                           │    │
│ │                                                          │    │
│ │ Mechanism: After-Save Flow holds parent lock ~500ms.    │    │
│ │ With 15k children, concurrent Contact updates on        │    │
│ │ same Account will queue behind each other.              │    │
│ │                                                          │    │
│ │ Failure scenario: >20 concurrent Contact saves          │    │
│ │ Estimated failure rate: 40-60%                          │    │
│ │ Error: UNABLE_TO_LOCK_ROW                               │    │
│ └─────────────────────────────────────────────────────────┘    │
│                                                                 │
│ RECOMMENDATION:                                                 │
│ 1. Convert to Platform Event → Async Account update            │
│ 2. Or: Move to Before-Save + scheduled batch for rollup        │
│ 3. Or: Replace with native Rollup Summary Field                │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### Apex Analyzer Example

```
┌─────────────────────────────────────────────────────────────────┐
│ TRIGGER: LeadTrigger (After Insert, After Update)               │
│ Object: Lead                                                    │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ⚠️  RUNTIME BEHAVIOR PREDICTION                                 │
│                                                                 │
│ Line 45: Detected owner reassignment logic                      │
│                                                                 │
│ DATA CONTEXT:                                                   │
│ • "Integration User" owns 12,500 Leads (CRITICAL skew)         │
│ • Integration User is in Role Hierarchy (Level 2 of 4)         │
│ • 847 users affected by sharing recalculation                   │
│                                                                 │
│ PREDICTION:                                                     │
│ ┌─────────────────────────────────────────────────────────┐    │
│ │ 🟠 PERFORMANCE DEGRADATION ON OWNER CHANGE              │    │
│ │                                                          │    │
│ │ Mechanism: Changing owner from Integration User         │    │
│ │ triggers sharing recalc for all 12,500 records.         │    │
│ │                                                          │    │
│ │ Impact: ~6 seconds per ownership change operation       │    │
│ │ Affected users: 847 (role hierarchy cascade)            │    │
│ │ Bulk operation: 100 lead reassign = ~10 minutes         │    │
│ └─────────────────────────────────────────────────────────┘    │
│                                                                 │
│ RECOMMENDATION:                                                 │
│ 1. Remove Integration User from Role Hierarchy                 │
│ 2. Or: Distribute records across multiple integration users    │
│ 3. Or: Use Batch Apex for bulk reassignment (off-hours)        │
│                                                                 │
│ CODE SUGGESTION:                                                │
│ // Add to line 42 - batch owner changes                        │
│ if (Trigger.new.size() > 50) {                                 │
│     System.enqueueJob(new LeadOwnerChangeQueueable(leads));    │
│     return; // Process async                                    │
│ }                                                               │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## Summary

This is NOT a "Data Health Analyzer." This is **making Flow Optimizer and Apex Analyzer actually useful** by giving them the data context needed to make **deterministic predictions** about code behavior.

The output changes from:

- ❌ "This might cause issues" (useless)
- ✅ "This WILL fail 40% of the time because Account X has 15k children" (actionable)

---

_Epic Created: 2026-01-14_
_Author: Claude Code + User_
_Version: 2.0 - Corrected Understanding_
