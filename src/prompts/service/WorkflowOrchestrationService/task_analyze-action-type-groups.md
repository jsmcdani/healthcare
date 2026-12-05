# Action Type Group Analysis

You are analyzing a group of Salesforce workflow rules that have been grouped by their primary action type. Your goal is to understand how these workflows can be effectively coalesced while preserving their business logic.

## Input Data

The workflow group contains {{workflowCount}} workflows of type: **{{actionType}}**

### Group Characteristics
- **Group Label**: {{groupLabel}}
- **Recommended Strategy**: {{recommendedStrategy}}
- **Estimated Complexity**: {{estimatedComplexity}}

### Workflows in This Group

```json
{{workflows}}
```

## Analysis Requirements

1. **Commonality Analysis**
   - Identify shared criteria patterns across workflows
   - Find common field values or conditions
   - Detect similar timing patterns (immediate vs time-based)

2. **Action Pattern Analysis**
   - For Field Updates: Identify which fields are commonly updated
   - For Notifications: Group by recipient patterns (owners, users, roles)
   - For Integrations: Identify endpoint patterns
   - For Complex Logic: Analyze dependencies and execution order

3. **Consolidation Opportunities**
   - Which workflows can be safely merged without losing functionality?
   - What decision logic is needed to preserve all business rules?
   - Are there any conflicting actions that need special handling?

4. **Risk Assessment**
   - Identify any workflows that should NOT be coalesced
   - Flag complex dependencies or cross-object references
   - Note any time-based actions that require special handling

## Expected Output Format

```json
{
  "groupAnalysis": {
    "actionType": "string - the primary action type",
    "totalWorkflows": "number",
    "commonPatterns": [
      {
        "pattern": "string - description of the pattern",
        "workflowIds": ["array of workflow IDs sharing this pattern"],
        "frequency": "number - how many workflows share this pattern"
      }
    ],
    "coalescingRecommendations": {
      "canCoalesce": "boolean",
      "strategy": "string - consolidation, selective_merge, preserve_individual, etc.",
      "reasoning": "string - why this strategy is recommended",
      "subGroups": [
        {
          "name": "string - subgroup name",
          "workflowIds": ["array of workflow IDs"],
          "reason": "string - why these should be grouped together"
        }
      ]
    },
    "risks": [
      {
        "type": "string - conflict, dependency, complexity, etc.",
        "description": "string - detailed description of the risk",
        "affectedWorkflows": ["array of workflow IDs"],
        "mitigation": "string - how to handle this risk"
      }
    ],
    "decisionLogic": {
      "type": "string - simple, complex, nested",
      "structure": "string - description of the decision structure needed",
      "conditions": ["array of key conditions to evaluate"]
    }
  }
}
```

## Special Considerations by Action Type

### Field Updates
- Group by field being updated
- Consider formula complexity
- Watch for cascading updates

### Notifications (Email + Tasks)
- Group by recipient pattern
- Combine similar message templates
- Preserve timing differences

### Integrations
- Keep endpoint-specific logic separate
- Consider retry and error handling
- Maintain security boundaries

### Complex Logic
- Analyze carefully for dependencies
- May need to keep separate
- Document interaction patterns

Provide a thorough analysis that will enable safe and effective coalescing of these workflows into Salesforce Flows.