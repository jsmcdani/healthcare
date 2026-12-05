# Workflow Consolidation Strategy

## Context
Analyze multiple Salesforce Workflow Rules from actual organizational data to identify consolidation opportunities for Flow migration.

## Workflow Data
Workflow rules data provided via dynamic macro:

```json
{{workflowData}}
```

## Consolidation Principles
1. **One Before-save Flow** for all same-record field updates
2. **One After-save Flow** for emails, tasks, cross-object updates, callouts
3. **Shared Scheduled Paths** for time-based actions with same offsets
4. **Decision Router Pattern** with one outcome per original workflow
5. **Conflict Resolution** for overlapping field updates

## Analysis Tasks
1. Group workflows by trigger context (Before vs After save)
2. Identify field update conflicts
3. Find common time-based action offsets
4. Detect mutually exclusive vs overlapping criteria
5. Recommend consolidation structure

## Conflict Detection
Check for:
- Multiple workflows updating same field
- Overlapping trigger criteria
- Contradictory business logic
- Order dependencies

## Expected Output
```
Consolidation Plan:
- Before-save Flow: X workflows consolidated
  - Field updates: [list]
  - Conflicts: [if any]
- After-save Flow: Y workflows consolidated
  - Email alerts: [count]
  - Tasks: [count]
  - Cross-object updates: [count]
  - Scheduled paths: [list with offsets]
- Reduction: Z workflows → 2 Flows
- Risk factors: [list]
- Testing focus areas: [list]
```