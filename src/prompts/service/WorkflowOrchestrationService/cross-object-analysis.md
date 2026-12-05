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
- Detect cascading triggers (Object A triggers → Object B)

**Business Logic Patterns:**
- Field update patterns (status changes, date stamps, calculations)
- Notification patterns (email alerts to same roles/users)
- Task creation patterns (similar assignments across objects)
- Approval patterns (escalation chains, approval matrices)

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
      "source": "Case",
      "target": "Account",
      "workflows": ["Escalate High Value Cases"]
    }
  ],
  "indirectRelationships": [
    {
      "objects": ["Lead", "Campaign", "Opportunity"],
      "commonLogic": "Campaign influence tracking"
    }
  ]
}
```

### 3. Redundancy Detection

**Duplicate Logic Identification:**
- Same field updates across multiple workflows
- Identical email alerts to same recipients
- Duplicate task creation logic
- Overlapping criteria that could conflict

**Near-Duplicate Detection:**
- Similar but not identical criteria (80%+ match)
- Field updates to related fields
- Notifications to same team/role with slight variations

### 4. Consolidation Opportunities

**By Object Grouping:**
```javascript
{
  "Account": {
    "workflowCount": 15,
    "consolidationOpportunities": [
      {
        "pattern": "Status and Rating Updates",
        "workflowIds": ["WF001", "WF002", "WF003"],
        "potentialFlows": 1,
        "complexity": "MODERATE"
      }
    ]
  }
}
```

**By Business Process:**
```javascript
{
  "leadToOpportunity": {
    "involvedObjects": ["Lead", "Account", "Contact", "Opportunity"],
    "workflowCount": 8,
    "recommendedArchitecture": "Orchestrator Flow with subflows",
    "estimatedComplexity": "HIGH"
  }
}
```

### 5. Optimization Recommendations

**Performance Optimizations:**
- Combine multiple field updates into single Flow
- Replace formula criteria with entry conditions
- Consolidate email alerts to reduce sends
- Optimize SOQL through bulkification

**Maintenance Optimizations:**
- Group related business logic
- Standardize naming conventions
- Consolidate similar criteria
- Reduce workflow count by 60-80%

## Analysis Output Format

```json
{
  "summary": {
    "totalWorkflows": 229,
    "activeWorkflows": 115,
    "uniqueObjects": 47,
    "crossObjectPatterns": 23,
    "redundancyScore": 0.67,
    "consolidationPotential": "HIGH"
  },

  "objectAnalysis": {
    "Account": {
      "workflowCount": 24,
      "activeCount": 18,
      "commonPatterns": [
        "Rating calculation based on revenue",
        "Owner assignment by territory",
        "SLA timer triggers"
      ],
      "consolidationOpportunities": 5,
      "recommendedFlows": 3
    }
  },

  "crossObjectPatterns": [
    {
      "pattern": "Cascade Status Updates",
      "description": "Status changes cascade from parent to child objects",
      "objects": ["Account", "Opportunity", "Quote"],
      "workflows": ["WF001", "WF045", "WF089"],
      "recommendation": "Create single orchestrator Flow with subflows"
    }
  ],

  "redundancies": [
    {
      "type": "duplicate_field_update",
      "field": "LastModifiedDate",
      "workflows": ["WF012", "WF034", "WF056"],
      "impact": "Performance degradation, potential conflicts",
      "resolution": "Consolidate into single before-save Flow"
    }
  ],

  "consolidationPlan": {
    "phase1": {
      "description": "Quick wins - simple consolidations",
      "workflows": 45,
      "resultingFlows": 8,
      "effort": "LOW",
      "risk": "LOW"
    },
    "phase2": {
      "description": "Object-specific consolidations",
      "workflows": 89,
      "resultingFlows": 15,
      "effort": "MODERATE",
      "risk": "MODERATE"
    },
    "phase3": {
      "description": "Cross-object orchestrations",
      "workflows": 95,
      "resultingFlows": 12,
      "effort": "HIGH",
      "risk": "MODERATE"
    }
  },

  "metrics": {
    "currentComplexity": {
      "workflows": 229,
      "rules": 476,
      "actions": 892,
      "maintenanceScore": 2.3
    },
    "projectedComplexity": {
      "flows": 35,
      "elements": 420,
      "maintenanceScore": 7.8,
      "improvementFactor": 3.4
    }
  },

  "recommendations": [
    {
      "priority": "HIGH",
      "type": "consolidation",
      "title": "Consolidate Account status workflows",
      "description": "15 workflows updating Account status can be consolidated into 2 Flows",
      "effort": "8 hours",
      "impact": "Reduce execution time by 60%, eliminate conflicts"
    }
  ],

  "risks": [
    {
      "severity": "HIGH",
      "type": "circular_dependency",
      "description": "Potential infinite loop between Account and Opportunity status updates",
      "workflows": ["WF067", "WF089"],
      "mitigation": "Add recursion prevention in consolidated Flow"
    }
  ]
}
```

## Instructions

1. **Scan All Workflows**: Analyze the complete dataset for patterns
2. **Group by Object**: Create object-specific analysis first
3. **Identify Cross-Object Patterns**: Find relationships and dependencies
4. **Detect Redundancies**: Find duplicate and near-duplicate logic
5. **Calculate Metrics**: Quantify complexity and improvement potential
6. **Generate Consolidation Plan**: Create phased approach for migration
7. **Provide Specific Recommendations**: Actionable steps with effort estimates
8. **Identify Risks**: Flag potential issues and provide mitigation strategies

## Key Considerations

- **Business Continuity**: Ensure consolidation doesn't break existing processes
- **Performance Impact**: Consolidation should improve, not degrade performance
- **Testing Requirements**: More complex consolidations need more testing
- **Rollback Strategy**: Each consolidation needs a rollback plan
- **User Training**: Complex changes may require user training
- **Compliance**: Ensure consolidated Flows meet compliance requirements

## Success Metrics

- Reduction in total automation components (60-80%)
- Improved execution performance (2-3x faster)
- Reduced maintenance effort (70% less time)
- Elimination of conflicts and circular dependencies
- Improved visibility and documentation
- Enhanced error handling and recovery