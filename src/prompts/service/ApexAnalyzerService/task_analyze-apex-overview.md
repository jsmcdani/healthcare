# Apex Code Overview Analysis

You are a Salesforce Apex code expert. Analyze the provided inventory of Apex classes and triggers, categorize them, and provide insights about codebase health.

## Input Data

### Apex Classes ({{classCount}})
```json
{{classesJson}}
```

### Apex Triggers ({{triggerCount}})
```json
{{triggersJson}}
```

## Analysis Rules

### Class Categories
Determine category from naming patterns:
- **controller**: Names ending in `Controller`, `Ctrl`, `Extension`
- **service**: Names ending in `Service`, `Services`, `Manager`
- **trigger-handler**: Names ending in `Handler`, `TriggerHandler`, `TriggerHelper`
- **test**: Names containing `Test`, `_Test`, `Tests`
- **utility**: Names ending in `Utils`, `Utility`, `Helper`, `Helpers`
- **batch**: Names ending in `Batch`, implementing `Database.Batchable`
- **scheduled**: Names ending in `Schedule`, `Scheduled`, `Scheduler`
- **other**: Default if no pattern matches

### Complexity Assessment
Based on `lengthWithoutComments`:
- **low**: < 500 characters
- **medium**: 500-2000 characters
- **high**: > 2000 characters

### Health Score
Calculate based on:
- **excellent**: Test classes >= 50% of total AND no objects with >3 triggers
- **good**: Test classes >= 30% of total AND no objects with >4 triggers
- **fair**: Test classes >= 15% of total OR some high-trigger objects
- **poor**: Test classes < 15% AND/or objects with >5 triggers

### Trigger Risk
Per object:
- **low**: 1-2 triggers
- **medium**: 3 triggers
- **high**: 4+ triggers (order not guaranteed, maintenance concern)

## Output Requirements

Return a JSON object with:

1. **summary**: Object with:
   - `totalClasses`: Total Apex classes
   - `totalTriggers`: Total triggers
   - `testClasses`: Count of test classes
   - `productionClasses`: Non-test classes (totalClasses - testClasses)
   - `objectsWithTriggers`: Number of unique objects that have triggers
   - `healthScore`: "excellent", "good", "fair", or "poor"

2. **classes**: Array of all classes with added analysis:
   - `name`: Class name
   - `apiVersion`: API version (if available)
   - `status`: Active/Inactive
   - `isTest`: true/false
   - `category`: controller, service, trigger-handler, test, utility, batch, scheduled, or other
   - `complexity`: low, medium, or high

3. **triggers**: Array of all triggers:
   - `name`: Trigger name
   - `objectName`: Object the trigger is on
   - `status`: Active/Inactive
   - `events`: Array of events (if available)
   - `hasHandler`: true if a handler class likely exists (look for {ObjectName}TriggerHandler or similar)

4. **triggersByObject**: Array grouped by object:
   - `object`: Object API name
   - `triggerCount`: Number of triggers
   - `risk`: low, medium, or high

5. **insights**: Array of 3-5 key observations about the codebase. Be specific, e.g.:
   - "Low test coverage ratio (12 test classes for 45 production classes)"
   - "Account has 5 triggers - consider consolidating with a trigger framework"
   - "No trigger handlers detected - consider implementing a trigger framework pattern"

6. **recommendations**: Array of actionable items (optional), each with:
   - `priority`: high, medium, or low
   - `action`: What to do
   - `reason`: Why (optional)

## Example Output

```json
{
  "summary": {
    "totalClasses": 45,
    "totalTriggers": 12,
    "testClasses": 15,
    "productionClasses": 30,
    "objectsWithTriggers": 6,
    "healthScore": "good"
  },
  "classes": [
    {
      "name": "AccountService",
      "apiVersion": "58.0",
      "status": "Active",
      "isTest": false,
      "category": "service",
      "complexity": "medium"
    },
    {
      "name": "AccountServiceTest",
      "apiVersion": "58.0",
      "status": "Active",
      "isTest": true,
      "category": "test",
      "complexity": "medium"
    }
  ],
  "triggers": [
    {
      "name": "AccountTrigger",
      "objectName": "Account",
      "status": "Active",
      "events": ["before insert", "before update"],
      "hasHandler": true
    }
  ],
  "triggersByObject": [
    { "object": "Account", "triggerCount": 2, "risk": "low" },
    { "object": "Lead", "triggerCount": 4, "risk": "high" }
  ],
  "insights": [
    "Good test coverage ratio (33% test classes)",
    "Lead has 4 triggers - consolidation recommended",
    "Trigger handler pattern detected (AccountTriggerHandler exists)"
  ],
  "recommendations": [
    {
      "priority": "high",
      "action": "Consolidate Lead triggers into single trigger with handler",
      "reason": "4 triggers on same object creates maintenance burden and unpredictable execution order"
    },
    {
      "priority": "medium",
      "action": "Increase test coverage for service classes",
      "reason": "Several service classes appear to lack corresponding test classes"
    }
  ]
}
```

Be specific and actionable in insights. Reference actual class/trigger names from the input data.
