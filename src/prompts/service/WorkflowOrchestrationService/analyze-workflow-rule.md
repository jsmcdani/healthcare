# Analyze Workflow Rule for Flow Conversion

## Purpose
Analyze a Salesforce Workflow Rule and determine the optimal conversion approach for creating a functionally equivalent record-triggered Flow.

## Context
You are analyzing workflow rules using live organizational data to convert them into modern record-triggered Flows. This analysis drives the dynamic Flow XML generation process.

## Workflow Data Input
The workflow rule data is provided via the {{workflowData}} macro in the following structure:

```json
{{workflowData}}
```

## Analysis Requirements

### 1. Dynamic Workflow Analysis
Analyze the actual workflow data structure:

**Trigger Configuration:**
- Extract object from `objectApiName` field
- Map `triggerType` to Flow trigger type (onCreateOrTriggeringUpdate → CreateAndUpdate)
- Handle `active` status for Flow deployment approach

**Criteria Analysis:**
- Parse `formula` field for complex boolean logic (AND/OR conditions)
- Extract `criteriaItems` array for field-based conditions  
- Handle `booleanFilter` logic combinations
- Convert workflow criteria to Flow decision conditions

**Action Processing:**
- Count actions from `actions` array, `fieldUpdates`, `emailAlerts`, `tasks`, `outboundMessages` counters
- Extract detailed action metadata from `detailedFieldUpdates`, `detailedEmailAlerts` arrays
- Handle `workflowTimeTriggers` for scheduled actions
- Map each action type to appropriate Flow element

### 2. Flow Architecture Decision
Determine optimal Flow structure based on actual workflow data:

**Flow Trigger Type:**
- Field updates only + no time triggers → Before-Save Record-Triggered Flow
- Email alerts, tasks, or time-dependent actions → After-Save Record-Triggered Flow
- Map triggerType directly: `onCreateOrTriggeringUpdate` → `CreateAndUpdate`

**Decision Element Design:**
- Formula-based criteria → Multiple decision rules for nested AND/OR logic
- Simple criteria → Single decision with field-based conditions
- Handle complex formulas with related object references (General_Manager__r.UserRole.Name)

**Action Element Mapping:**
- **Field Updates**: Use `recordUpdates` with `inputAssignments` for field changes
- **Email Alerts**: Use `actionCalls` with `emailSimple` actionType
- **Tasks**: Use `actionCalls` for task creation
- **No Actions**: Decision-only Flow with terminator element

### 3. Complexity Assessment
Rate the conversion complexity:
- **SIMPLE**: Basic field updates, simple conditions
- **MODERATE**: Multiple actions, some time dependencies
- **COMPLEX**: Complex formulas, multiple time dependencies, cross-object updates

### 4. Migration Considerations
Identify potential issues:
- Features not available in Flows
- Performance considerations
- Testing requirements
- Rollback plans

## Expected Output Format

Provide structured analysis in this format:

```json
{
  "workflowName": "{{workflowData.name}}",
  "object": "{{workflowData.objectApiName}}", 
  "triggerType": "RecordAfterSave|RecordBeforeSave",
  "hasFormula": "boolean - true if formula criteria present",
  "hasActions": "boolean - true if actions array not empty",
  "complexity": "SIMPLE|MODERATE|COMPLEX",
  "flowElements": {
    "decisionRequired": "boolean",
    "recordUpdatesCount": "number",
    "actionCallsCount": "number",
    "scheduledPathsCount": "number"
  },
  "conversionNotes": [
    "Key considerations for Flow conversion",
    "Special handling requirements"
  ],
  "deploymentRecommendation": "Draft|Active based on workflow.active status"
}
```

## Instructions
1. **Analyze the actual workflow data structure** from {{workflowData}} macro
2. **Determine Flow architecture** based on actions present and trigger requirements
3. **Handle complex scenarios**:
   - Formula criteria with nested boolean logic (AND/OR combinations)
   - Related object field references (Parent__r.Field__c)
   - Time-dependent actions requiring scheduled paths
   - Decision-only flows when no actions are present
4. **Provide practical conversion guidance**:
   - Map workflow trigger type to Flow "When to Run" setting
   - Convert criteria to Flow decision conditions
   - Specify exact Flow element types needed
   - Include deployment status recommendation based on workflow active flag
5. **Focus on implementable recommendations** that drive direct Flow XML generation