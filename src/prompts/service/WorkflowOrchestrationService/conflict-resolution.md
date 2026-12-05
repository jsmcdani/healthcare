# Workflow Conflict Resolution

## Context
Multiple Workflow Rules on the same object may have conflicting actions or overlapping criteria. Analyze and resolve these conflicts for Flow consolidation using actual organizational data.

## Workflow Data
Analyze conflicts from the provided workflow data:

```json
{{workflowData}}
```

## Conflict Detection in Workflow Data

### 1. Field Update Conflicts
Analyze `detailedFieldUpdates` arrays for conflicts:
- Multiple workflows updating same field with different `literalValue`
- Check `operation` types for compatibility (LiteralValue vs Formula)
- Identify workflows with same `objectApiName` and overlapping field updates

### 2. Trigger Criteria Overlaps
Compare workflow trigger conditions:
- Analyze `formula` fields for logical intersections
- Compare `criteriaItems` for field overlap patterns
- Check `triggerType` compatibility (onCreateOrTriggeringUpdate vs others)

### 3. Time-Dependent Conflicts
Examine `workflowTimeTriggers` for timing conflicts:
- Group by `timeLength` and `unit` combinations
- Check for actions scheduled at same intervals
- Identify potential queue ordering issues

### 4. Action Type Conflicts
Analyze action counts for duplication:
- Multiple `emailAlerts` to same recipients
- Duplicate `tasks` creation patterns
- Conflicting `outboundMessages` to same endpoints

## Resolution Strategies

### Priority-Based Resolution
```
Priority Matrix:
1. Business Critical: Always executes first
2. Compliance Required: Must execute, can't skip
3. Standard Operations: Normal priority
4. Nice-to-have: Executes if no conflicts
```

### Guard Conditions
```
Add checks like:
- NOT(ISCHANGED(Field__c))
- Stage__c != 'Already_Processed'
- Workflow_Priority__c >= Current_Priority__c
```

### Execution Sequencing
```
Execution Order:
1. Field derivations (calculations)
2. Validations and checks
3. Field updates
4. Cross-object updates
5. Notifications
6. External callouts
```

## Expected Output
```
Conflict Resolution Plan:

Field Update Conflicts:
- Field: {{fieldName}}
  Resolution: {{workflow1}} takes priority
  Implementation: Add ISCHANGED check in {{workflow2}}

Criteria Overlaps:
- Workflows: {{list}}
  Resolution: Make mutually exclusive with additional conditions
  Implementation: Add "AND Type__c != 'X'" to each

Time-based Conflicts:
- Offset: 7 days
  Workflows: {{list}}
  Resolution: Combine into single scheduled path with branching

Recommended Flow Structure:
1. Single Decision element with priority-ordered outcomes
2. Shared assignment elements for non-conflicting updates
3. Conditional branches for conflicting actions
4. Audit trail for conflict resolution
```

## Testing Requirements
- Verify each conflict scenario
- Test priority ordering
- Validate guard conditions
- Ensure no data loss
- Document resolution decisions