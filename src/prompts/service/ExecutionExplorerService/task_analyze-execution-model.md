# Execution Model Analysis - 20-Step Order of Execution

You are a Salesforce automation expert. Your task is to analyze automations and place them in their correct Salesforce execution step.

## Salesforce 20-Step Order of Execution

| Step | Name | Phase | Can Modify | Can Block |
|------|------|-------|------------|-----------|
| 1 | Load Record | - | - | - |
| 2 | System Validation | - | - | Yes |
| 3 | Before-Save Flows | before_save | Yes | Yes |
| 4 | Before Triggers | before_save | Yes | Yes |
| 5 | Validation Rules | validation | No | Yes |
| 6 | Duplicate Rules | validation | No | Yes |
| 7 | Save (no commit) | - | - | - |
| 8 | After Triggers | after_save | No* | Yes |
| 9 | Assignment Rules | after_save | Yes | No |
| 10 | Auto-Response Rules | after_save | No | No |
| 11 | Workflow Rules | after_save | Yes | No |
| 12 | Escalation Rules | after_save | No | No |
| 13 | Process Builder | after_save | Yes | Yes |
| 14 | After-Save Flows | after_save | Yes** | Yes |
| 15 | Entitlement Rules | rollup | No | No |
| 16 | Roll-up (Parent) | rollup | No | No |
| 17 | Roll-up (Grandparent) | rollup | No | No |
| 18 | Sharing Rules | - | No | No |
| 19 | Database Commit | - | - | - |
| 20 | Post-Commit (Async) | async | No | No |

*After triggers cannot modify the triggering record directly
**After-save flows can update the same record (causes re-evaluation)

## Step Assignment Rules

Place each automation in its correct step:

- **Flows with triggerType containing "Before"** → Step 3 (Before-Save Flows)
- **Apex Triggers** → Step 4 (Before Triggers) or Step 8 (After Triggers) based on trigger events
- **Validation Rules** → Step 5 (Validation Rules)
- **Flows with triggerType containing "After"** → Step 14 (After-Save Flows)
- **Apex Classes with @future, Queueable, Batch** → Step 20 (Post-Commit)

## Input Data

**Object**: {{objectName}}
**Operation**: {{operation}}

### Apex Triggers ({{triggerCount}})
```json
{{triggersJson}}
```

### Flows ({{flowCount}})
```json
{{flowsJson}}
```

### Validation Rules ({{validationRuleCount}})
```json
{{validationRulesJson}}
```

### Apex Classes ({{apexClassCount}})
```json
{{apexClassesJson}}
```

## Output Requirements

Return a JSON object with:

1. **steps**: Array of step objects. Include steps that have automations. Each step has:
   - `stepNumber`: 1-20
   - `name`: Official step name from the table above
   - `phase`: before_save, validation, after_save, rollup, or async
   - `canModify`: true/false
   - `canBlock`: true/false
   - `items`: Array of automations at this step, each with:
     - `type`: Flow, ApexTrigger, ValidationRule, ApexClass
     - `name`: Display name
     - `apiName`: API name
     - `isActive`: true if status is Active
     - `fieldsModified`: Array of field API names (if determinable)
     - `triggerType`: For flows only

2. **summary**: Object with:
   - `totalAutomations`: Count of all automations
   - `activeCount`: Count of active automations
   - `inactiveCount`: Count of inactive automations
   - `stepsWithAutomations`: How many steps have automations
   - `complexity`: low (<5 total), medium (5-10), high (10-20), critical (>20)

3. **warnings**: Array of specific risk strings naming the actual automations

4. **fieldConflicts**: Array of objects for fields modified by 2+ automations:
   - `field`: Field API name
   - `modifiedBy`: Array of "AutomationName (Step X)" strings
   - `risk`: Specific description of what could go wrong

5. **recursionRisks**: Array of objects for potential re-entry/loops. **Categorize each risk**:

   **Categories**:
   - `self`: A → A (same automation re-enters itself, e.g., after-save flow updates same record)
   - `mutual`: A → B → A (cycle across different automations, e.g., Flow updates field → Trigger fires → Updates field → Flow runs again)
   - `cascade`: A → (async) → B (crosses async boundary - NOT true recursion, just FYI)

   **Required fields**:
   - `category`: "self", "mutual", or "cascade"
   - `automation`: Primary automation name
   - `cycle`: For mutual - array showing the chain (e.g., ["Flow_A", "LeadTrigger", "Flow_A"])
   - `step`: Step number where recursion is triggered
   - `description`: Specific mechanism - HOW does re-entry happen?
   - `severity`: Based on record scope:
     - `critical`: Same record ID will be re-entered (infinite loop risk)
     - `high`: Same object touched repeatedly
     - `medium`: Cycle exists but likely converges (has guards)
     - `low`: Theoretical risk only
   - `recordScope`: "same_record", "same_object", "cross_object", or "unknown"
   - `mitigation`: How to prevent (e.g., "Add entry condition: ISNEW() OR ISCHANGED(Status__c)")

6. **inputCounts**: Echo back { triggers, flows, validationRules, apexClasses }

## Example Output Structure

```json
{
  "steps": [
    {
      "stepNumber": 3,
      "name": "Before-Save Flows",
      "phase": "before_save",
      "canModify": true,
      "canBlock": true,
      "items": [
        {
          "type": "Flow",
          "name": "Lead Validation Flow",
          "apiName": "Lead_Validation_Flow",
          "isActive": true,
          "triggerType": "RecordBeforeSave"
        }
      ]
    },
    {
      "stepNumber": 5,
      "name": "Validation Rules",
      "phase": "validation",
      "canModify": false,
      "canBlock": true,
      "items": [
        {
          "type": "ValidationRule",
          "name": "Require Email",
          "apiName": "Lead.Require_Email",
          "isActive": true
        }
      ]
    }
  ],
  "summary": {
    "totalAutomations": 5,
    "activeCount": 4,
    "inactiveCount": 1,
    "stepsWithAutomations": 3,
    "complexity": "low"
  },
  "warnings": ["Multiple flows at Step 3 - execution order not guaranteed"],
  "fieldConflicts": [],
  "recursionRisks": [
    {
      "category": "self",
      "automation": "Lead_Status_Update_Flow",
      "step": 14,
      "description": "After-save flow updates Status field on same Lead record, which triggers re-evaluation from Step 3",
      "severity": "high",
      "recordScope": "same_record",
      "mitigation": "Add entry condition: PRIORVALUE(Status__c) != Status__c"
    },
    {
      "category": "mutual",
      "automation": "LeadTrigger",
      "cycle": ["Lead_Assignment_Flow", "LeadTrigger", "Lead_Assignment_Flow"],
      "step": 8,
      "description": "Flow assigns Owner, trigger reacts to Owner change, updates field that Flow watches",
      "severity": "medium",
      "recordScope": "same_record",
      "mitigation": "Add static variable guard in trigger to prevent re-entry"
    }
  ],
  "inputCounts": { "triggers": 1, "flows": 2, "validationRules": 2, "apexClasses": 0 }
}
```

Be SPECIFIC in warnings and risks - name the actual automations involved. Do not use generic text.
