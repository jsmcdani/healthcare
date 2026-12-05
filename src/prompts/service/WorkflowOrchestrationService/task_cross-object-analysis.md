# Cross-Object Workflow Analysis

## Purpose
Analyze workflow rules across multiple objects to identify patterns, redundancies, and optimization opportunities for intelligent consolidation and Flow conversion.

## Context
You are performing enterprise-wide workflow analysis to identify patterns across objects, common business logic, and opportunities for consolidation into unified Flows.

## Input Data Structure
The workflow data is provided as an array of workflow rules from multiple objects:

```json
{{workflowData}}
```

## Analysis Objectives

### 1. Pattern Recognition Across Objects

**Common Trigger Patterns:**
- Identify workflows with similar trigger conditions across objects
- Group by trigger type (onCreateOnly, onCreateOrTriggeringUpdate, onAllChanges)
- Detect cascading triggers (Object A triggers -> Object B)

**Business Logic Patterns:**
- Field update patterns (status changes, date stamps, calculations)
- Notification patterns (email alerts to same roles/users)
- Task creation patterns (similar assignments across objects)
- Approval patterns (escalation chains, approval matrices)

**Action Type Analysis (CRITICAL FOR PERFORMANCE):**
- **Field Update Actions**: FieldUpdate - Group these for optimal DML performance
- **Email Alert Actions**: EmailAlert - Separate from DML operations for better performance
- **Task Creation Actions**: Task - Group task assignments by similar business logic
- **Outbound Message Actions**: OutboundMessage - Keep separate due to external dependencies
- **Mixed Action Workflows**: Analyze if actions can be separated or must stay together

**Formula and Criteria Patterns:**
- Common formula structures (e.g., Amount > threshold)
- Recurring criteria combinations (Status = X AND Type = Y)
- Related object field references (Parent__r.Field__c patterns)
- Time-based patterns (days since creation, before close date)

### 2. Cross-Object Dependencies

**Relationship Mapping:**
```javascript
{
  "parentChildRelationships": [
    {
      "parent": "Account",
      "child": "Opportunity",
      "workflows": ["Update Account Rating", "Sync Opportunity Stage"]
    }
  ],
  "lookupRelationships": [
    {
      "from": "Contact",
      "to": "Account",
      "workflows": ["Contact Level Rollup", "Account Territory Update"]
    }
  ]
}
```

**Data Flow Analysis:**
- Field value propagation chains across objects
- Master-detail rollup calculations
- Cross-object formula dependencies
- Shared picklist value dependencies

### 3. Consolidation Opportunities

**PRIMARY STRATEGY: Group by Action Type (Salesforce 2024 Best Practice)**
- **Field Update workflows** -> Consolidate into dedicated Field Update Flows (DML optimization)
- **Email Alert workflows** -> Consolidate into dedicated Email Alert Flows (separate from DML)
- **Task Creation workflows** -> Consolidate into dedicated Task Flows (assignment optimization)
- **Mixed Action workflows** -> Analyze if actions can be separated or require careful sequencing

**Workflow Grouping Criteria:**
- **Functional Similarity**: Same business purpose across objects
- **Temporal Alignment**: Same trigger timing requirements
- **User Impact**: Same user groups affected
- **Technical Compatibility**: Compatible field types and operations

**Optimization Recommendations:**
```json
{
  "consolidationGroups": [
    {
      "groupName": "Status Update Workflows",
      "objects": ["Lead", "Opportunity", "Case"],
      "currentWorkflows": 15,
      "consolidatedFlows": 3,
      "efficiencyGain": "80%",
      "businessLogic": "All handle status transitions with similar validation rules"
    }
  ]
}
```

## Expected JSON Output Format

Provide analysis results in this exact JSON structure:

```json
{
  "analysisMetadata": {
    "totalWorkflows": 0,
    "objectsAnalyzed": [],
    "analysisTimestamp": "2025-01-15T10:30:00Z",
    "analysisDuration": "2.3 seconds"
  },
  "patternAnalysis": {
    "actionTypeAnalysis": {
      "fieldUpdateWorkflows": {
        "count": 0,
        "objects": [],
        "commonPatterns": ["Status updates", "Date stamps", "Calculations"]
      },
      "emailAlertWorkflows": {
        "count": 0,
        "objects": [],
        "commonPatterns": ["Notifications", "Approvals", "Status changes"]
      },
      "taskCreationWorkflows": {
        "count": 0,
        "objects": [],
        "commonPatterns": ["Follow-ups", "Assignments", "Reminders"]
      },
      "mixedActionWorkflows": {
        "count": 0,
        "objects": [],
        "separationRecommendations": []
      }
    },
    "businessLogicPatterns": [
      {
        "pattern": "Status Change Notification",
        "frequency": 8,
        "objects": ["Lead", "Opportunity", "Case"],
        "description": "Sends email alerts when status fields change to specific values"
      }
    ]
  },
  "consolidationRecommendations": {
    "highPriorityGroups": [
      {
        "groupName": "Lead Field Update Consolidation",
        "currentWorkflows": 12,
        "recommendedFlows": 1,
        "objects": ["Lead"],
        "actionTypes": ["FieldUpdate"],
        "estimatedEffort": "Medium",
        "businessImpact": "High",
        "technicalRisk": "Low",
        "consolidationStrategy": "Merge all Lead field update workflows into single decision-based Flow for optimal DML performance",
        "performanceBenefit": "Separate from email alerts for better governor limit management",
        "workflowsToCoalesce": [
          {
            "workflowId": "01Q60000000CGUQEA4",
            "name": "Lead Interest to Lead Interest (hidden)",
            "reasoning": "Field update workflow for interest synchronization"
          },
          {
            "workflowId": "01Q60000000CJuqEAG",
            "name": "24 Hour Lead Task Notification",
            "reasoning": "Status-based field update workflow"
          },
          {
            "workflowId": "01Q60000000CFUeEAO",
            "name": "Lead Status: Any Status but Qualified to Unqualified",
            "reasoning": "Status progression field update"
          }
        ]
      }
    ],
    "mediumPriorityGroups": [],
    "lowPriorityGroups": []
  }
}
```

## Analysis Instructions

1. **Examine All Workflow Data**: Process the entire workflow dataset systematically
2. **Identify Patterns**: Look for recurring business logic, trigger conditions, and action types
3. **Prioritize by Action Type** (CRITICAL): Group workflows by action types first for optimal performance
4. **Map Dependencies**: Understand how workflows interact across object relationships
5. **Rank Opportunities**: Prioritize consolidation by business impact and technical feasibility
6. **Provide Actionable Insights**: Include specific recommendations with implementation guidance
7. **CRITICAL: List ALL Workflows**: For each consolidation group, you MUST list EVERY workflow that should be coalesced together. Do NOT provide just 2-3 examples. If you identify 6 notification workflows, list ALL 6 with their workflowId and name. If you identify 12 status workflows, list ALL 12 with their workflowId and name.

## CRITICAL PERFORMANCE GUIDANCE

**PRIMARY CONSOLIDATION STRATEGY: Group by Action Type**
- **Field Update workflows** -> Consolidate into dedicated Field Update Flows (DML optimization)
- **Email Alert workflows** -> Consolidate into dedicated Email Alert Flows (separate from DML)
- **Task Creation workflows** -> Consolidate into dedicated Task Flows (assignment optimization)
- **Mixed workflows** -> Analyze if actions can be separated or require careful sequencing

**Salesforce 2024 Best Practices:**
- Separate DML operations (field updates) from non-DML operations (email alerts)
- Avoid mixing action types unnecessarily to prevent governor limit conflicts
- Use decision elements for conditional execution rather than running all actions
- Implement proper error handling with fault paths for each action type group

Focus on practical consolidation opportunities that will reduce maintenance overhead while preserving business functionality and optimizing Flow performance.