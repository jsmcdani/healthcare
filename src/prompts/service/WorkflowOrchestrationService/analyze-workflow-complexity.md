# Analyze Workflow Rule Complexity

## Context
You are analyzing Salesforce Workflow Rules to assess their complexity for Flow conversion using live organizational data.

## Workflow Data
The workflow rule data is provided via the {{workflowData}} macro:

```json
{{workflowData}}
```

## Complexity Scoring Rules
Analyze the actual workflow data structure:

**Formula Complexity (+2 points each):**
- Complex formula with nested AND/OR logic
- Related object field references (Parent__r.Field__c)
- PRIORVALUE() or ISCHANGED() functions

**Action Complexity (+1-2 points each):**
- +2: Time-dependent actions (workflowTimeTriggers array not empty)
- +2: Outbound messages (outboundMessages > 0)
- +1: Multiple action types (fieldUpdates + emailAlerts + tasks > 0)
- +1: More than 3 total actions

**Integration Complexity (+1 point each):**
- Cross-object field updates
- Email alerts with dynamic recipients
- Task creation with complex assignment logic

## Categories
- **Simple (0-3)**: Single object, basic criteria, field updates only - Before-save Flow
- **Moderate (4-6)**: Multiple actions, email alerts, simple time triggers - After-save Flow  
- **Complex (7+)**: Complex formulas, multiple time triggers, cross-object updates - Multi-element Flow

## Analysis Required
1. **Parse workflow data structure** from {{workflowData}}
2. **Calculate complexity score** based on actual data fields
3. **Identify Flow architecture needs** (decision elements, action types, scheduled paths)
4. **Assess conversion challenges** (formula translation, related object references)
5. **Recommend optimal Flow design** (trigger timing, element structure)

## Output Format
Provide analysis in this structure:

```json
{
  "complexityScore": "number (0-15)",
  "category": "Simple|Moderate|Complex",
  "complexityFactors": [
    "Formula with nested boolean logic",
    "Related object field references",
    "Multiple action types present"
  ],
  "recommendedFlowType": "RecordBeforeSave|RecordAfterSave",
  "flowElements": {
    "decisionElements": "number needed",
    "actionElements": "number needed",
    "scheduledPaths": "number needed"
  },
  "migrationRisks": [
    "Complex formula may need manual review",
    "Time-dependent actions require testing"
  ],
  "optimizationOpportunities": [
    "Combine multiple field updates",
    "Consolidate decision logic"
  ]
}
```