# Batch Workflow to Flow Conversion Strategy

## Purpose
Develop an optimal strategy for converting multiple workflow rules to Flows, considering dependencies, consolidation opportunities, and migration order.

## Context
You are planning a large-scale workflow-to-Flow migration across multiple objects and business processes. The goal is to minimize disruption while maximizing the benefits of Flow automation.

## Input
Workflow rules data is provided via dynamic macro injection:

```json
{{workflowData}}
```

**Additional Context:**
- **Object Relationships**: Dependencies between objects in the organization
- **Business Priorities**: Critical vs non-critical workflows based on active status
- **Org Constraints**: Governor limits, performance considerations

## Analysis Requirements

### 1. Consolidation Opportunities
Analyze actual workflow data to identify combination opportunities:

**Same Object Analysis:**
- Group by `objectApiName` field
- Compare `triggerType` patterns across workflows
- Identify overlapping criteria in `formula` or `criteriaItems`
- Check for compatible action types that can be combined

**Process Optimization:**
- Find workflows with similar decision logic
- Identify redundant field updates that can be consolidated
- Group time-dependent actions by object and timing patterns
- Reduce total Flow count while maintaining functionality

### 2. Dependency Analysis
Map workflow dependencies and execution order:

**Cross-Object Dependencies:**
- Workflows that update other objects
- Cascading workflow triggers
- Parent-child relationships

**Field Dependencies:**
- Workflows that depend on fields updated by other workflows
- Formula field dependencies
- Lookup relationships

### 3. Migration Batching Strategy
Group workflows into logical migration batches:

**Batch 1 - Simple Field Updates (Low Risk):**
- Workflows with `fieldUpdates > 0` and `emailAlerts = 0`, `tasks = 0`
- Single `objectApiName`, simple `criteriaItems`
- `active = false` (inactive/testing candidates)

**Batch 2 - Standard Actions (Medium Risk):**
- Workflows with `emailAlerts > 0` or `tasks > 0`
- Single object with multiple action types
- `active = true` but non-critical business processes

**Batch 3 - Complex Logic (High Risk):**
- Workflows with complex `formula` containing nested boolean logic
- `workflowTimeTriggers` array not empty (time-dependent)
- Related object field references in criteria

**Batch 4 - Business Critical (Highest Risk):**
- `active = true` workflows on critical objects (Lead, Opportunity, Account)
- Complex formula with `outboundMessages > 0`
- Integration-dependent workflows requiring external system coordination

### 4. Risk Assessment
Evaluate risks for each workflow conversion:

**Technical Risks:**
- Unsupported workflow features in Flow
- Performance impact of Flow vs Workflow
- Governor limit considerations

**Business Risks:**
- Impact on critical business processes
- User adoption challenges
- Data integrity concerns

## Expected Output Format

```json
{
  "conversionStrategy": {
    "totalWorkflows": 249,
    "consolidationOpportunities": [
      {
        "object": "Account", 
        "workflowCount": 5,
        "recommendedFlows": 2,
        "rationale": "Combine field update workflows into single Flow"
      }
    ],
    "migrationBatches": [
      {
        "batchNumber": 1,
        "batchName": "Simple Field Updates",
        "workflowCount": 45,
        "estimatedEffort": "2-3 weeks",
        "riskLevel": "LOW",
        "workflows": ["workflow1", "workflow2"],
        "prerequisites": [],
        "rollbackPlan": "Deactivate Flows, reactivate Workflows"
      }
    ],
    "dependencies": [
      {
        "sourceWorkflow": "Account_Update",
        "dependentWorkflow": "Opportunity_Trigger",
        "relationship": "Parent updates trigger child workflow"
      }
    ],
    "timeline": {
      "totalDuration": "12-16 weeks",
      "phases": [
        {
          "phase": "Planning & Analysis",
          "duration": "2 weeks",
          "activities": ["Workflow analysis", "Flow design", "Testing strategy"]
        },
        {
          "phase": "Batch 1 Implementation", 
          "duration": "3 weeks",
          "activities": ["Flow development", "Testing", "Deployment"]
        }
      ]
    }
  },
  "recommendations": [
    "Start with non-critical workflows to build confidence",
    "Test thoroughly in sandbox before production deployment",
    "Maintain parallel execution initially for validation"
  ],
  "governorLimitConsiderations": [
    "Flow interviews per transaction",
    "DML operations per Flow",
    "SOQL queries in Flow logic"
  ]
}
```

## Special Considerations

### Performance Optimization
- **Bulk Processing**: Ensure Flows handle bulk operations efficiently
- **Query Optimization**: Minimize SOQL queries in Flow logic
- **Transaction Boundaries**: Understand when Flows commit vs rollback

### Testing Strategy
- **Unit Testing**: Individual Flow functionality
- **Integration Testing**: Cross-object Flow interactions  
- **Performance Testing**: Governor limit validation
- **User Acceptance Testing**: Business process validation

### Rollback Planning
- **Parallel Execution**: Run Flows and Workflows simultaneously initially
- **Feature Flags**: Ability to quickly switch back to Workflows
- **Data Validation**: Ensure Flow outputs match Workflow outputs

## Instructions
1. **Parse workflow data** from {{workflowData}} macro to understand actual organizational structure
2. **Group by object and complexity** using actual field values (objectApiName, triggerType, actions counts)
3. **Identify consolidation patterns** based on similar criteria and compatible actions
4. **Create risk-based batches** prioritizing inactive/simple workflows first
5. **Estimate conversion effort** based on complexity factors (formula presence, action counts, time triggers)
6. **Account for organizational constraints** like governor limits and deployment windows
7. **Provide actionable migration roadmap** with specific workflow groupings and conversion order