# Group Workflows by Action Type

## Purpose
Analyze a collection of Salesforce workflow rules and intelligently group them by their primary action types for optimal coalescing and Flow conversion.

## Context
You are performing the initial analysis to categorize workflows based on their dominant action patterns. This grouping is critical for determining coalescing strategies and conversion approaches.

## Input Data
```json
{{workflows}}
```

## Analysis Objectives

### 1. Action Type Classification

Analyze each workflow's actions and classify into these primary groups:

**Field Updates Group:**
- Workflows with primarily FieldUpdate actions
- Focus on record field modifications
- Best for consolidation strategies

**Notifications Group:**
- Workflows with EmailAlert and Task actions
- Focus on user communication and assignments
- Best for selective merge strategies

**Integrations Group:**
- Workflows with OutboundMessage actions
- Focus on external system communication
- Often need to preserve individual logic

**Complex Logic Group:**
- Workflows with mixed action types
- Time-based triggers with workflowTimeTriggers
- Cross-object references
- Complex formulas or criteria
- Require careful analysis

**Hybrid Group:**
- Workflows that don't fit cleanly into single categories
- Multiple action types with business dependencies
- May need special handling

### 2. Classification Criteria

For each workflow, consider:
- **Primary action type** (most frequent action)
- **Action complexity** (simple field updates vs complex logic)
- **Dependencies** (time-based, cross-object, formula-dependent)
- **Business criticality** (active/inactive status, complexity)

### 3. Grouping Strategy

- Group workflows by **dominant action pattern**
- Consider **business logic compatibility**
- Identify workflows that **should NOT be grouped** due to complexity
- Recommend **coalescing strategies** for each group

## CRITICAL COALESCING DECISION GUIDANCE

### Flexible Coalescing Options
For each group of workflows, you may recommend:
- **Full consolidation**: "Coalesce all 8 workflows into one Flow"
- **Partial consolidation**: "Coalesce workflows 1-6, keep 7-8 separate"
- **Sub-grouping**: "Create 3 Flows: workflows 1-4, 5-6, and 7-8"
- **NO COALESCING**: "Do NOT coalesce - too complex/conflicting logic"

**"None should be coalesced" is a VALID and sometimes BEST answer!**

### Salesforce Flow Best Practices
- Max 200 elements per Flow (recommend <100 for maintainability)
- Avoid flows with >50 decision nodes
- Use subflows for reusable logic
- Separate time-based actions into scheduled flows
- One Flow per major business process often better than mega-flows
- Consider performance: each element adds processing time

### Complexity Evaluation
Evaluate if coalescing would create:
- **Unmaintainable complexity** (too many branches/conditions)
- **Performance issues** (excessive elements/decisions)
- **Business logic conflicts** (contradictory rules)
- **Testing nightmares** (too many scenarios to validate)

### Example Decisions
- **17 Lead Status workflows**: May be better as 3 Flows (Lease, Purchase, Other) or 2 Flows (Updates vs Qualifications)
- **8 Notification workflows**: Could be 1 Flow, 2 Flows (immediate vs time-based), or stay separate
- **Complex formulas**: If each has unique complex logic, recommend keeping separate

### Important Notes
- **Tasks and Notifications should be grouped together** for analysis (both create work items)
- **Lead Status transitions** often share logic and are good coalescing candidates
- **Field synchronization** workflows (like Lead Interest) typically coalesce well
- **Time-based workflows** need special consideration for scheduled flows

## Expected Output Format

```json
{
  "totalWorkflows": {{workflowCount}},
  "groups": {
    "field_updates": {
      "label": "Field Updates",
      "description": "Record field modifications",
      "workflows": [/* workflow objects */],
      "count": "number",
      "percentage": "string with %",
      "recommendedStrategy": "consolidation",
      "priority": 1,
      "reasoning": "string - why these were grouped together"
    },
    "notifications": {
      "label": "Notifications",
      "description": "Email alerts and task assignments",
      "workflows": [/* workflow objects */],
      "count": "number",
      "percentage": "string with %",
      "recommendedStrategy": "selective_merge",
      "priority": 2,
      "reasoning": "string - why these were grouped together"
    },
    "integrations": {
      "label": "Integrations",
      "description": "Outbound messages and external callouts",
      "workflows": [/* workflow objects */],
      "count": "number",
      "percentage": "string with %",
      "recommendedStrategy": "preserve_individual",
      "priority": 3,
      "reasoning": "string - why these were grouped together"
    },
    "complex_logic": {
      "label": "Complex Logic",
      "description": "Mixed actions and complex business logic",
      "workflows": [/* workflow objects */],
      "count": "number",
      "percentage": "string with %",
      "recommendedStrategy": "careful_analysis",
      "priority": 4,
      "reasoning": "string - why these were grouped together"
    },
    "hybrid": {
      "label": "Hybrid Workflows",
      "description": "Multi-action workflows requiring special handling",
      "workflows": [/* workflow objects */],
      "count": "number",
      "percentage": "string with %",
      "recommendedStrategy": "individual_analysis",
      "priority": 5,
      "reasoning": "string - why these need special handling"
    }
  },
  "recommendations": [
    {
      "type": "string - group type",
      "message": "string - recommendation message",
      "strategy": "string - recommended strategy",
      "priority": "number - processing priority"
    }
  ],
  "analysisMetrics": {
    "totalActiveWorkflows": "number",
    "totalInactiveWorkflows": "number",
    "averageActionsPerWorkflow": "number",
    "mostCommonActionType": "string",
    "complexityDistribution": {
      "low": "number",
      "medium": "number",
      "high": "number"
    }
  }
}
```

## Classification Logic

### Field Updates (Priority 1)
- Workflows with 50%+ FieldUpdate actions
- Simple criteria or formulas
- Same object field modifications
- High consolidation potential

### Notifications (Priority 2)
- Workflows with EmailAlert or Task actions
- User assignment patterns
- Communication workflows
- Moderate consolidation potential

### Integrations (Priority 3)
- Workflows with OutboundMessage actions
- External system dependencies
- API endpoint specific logic
- Low consolidation potential

### Complex Logic (Priority 4)
- Workflows with workflowTimeTriggers
- Multiple action types
- Cross-object references
- Complex formula logic
- Requires individual analysis

### Hybrid (Priority 5)
- Workflows that span multiple categories
- Business-critical mixed logic
- Requires specialized handling

Focus on accurate classification based on business logic patterns, not just action counts. Consider the business impact and technical complexity of each workflow when making grouping decisions.

Return the analysis as a complete JSON object in exactly this format - no additional text or explanation outside the JSON.