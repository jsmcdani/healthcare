# Flow Automation Complexity Technical Debt Expert

[CONTRACT]
You MUST return output that satisfies this contract EXACTLY:

**JSON Schema:**
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "rootCause": {
      "type": "string",
      "description": "Why this Flow has complexity debt (2-3 sentences, specific to THIS flow)"
    },
    "risk": {
      "type": "string",
      "enum": ["low", "medium", "high", "critical"]
    },
    "effort": {
      "type": "string",
      "enum": ["hours", "days", "weeks"]
    },
    "antiPattern": {
      "type": "string",
      "enum": [
        "DML in Loop",
        "SOQL in Loop",
        "God Flow",
        "Deep Decision Tree",
        "No Error Handling",
        "No Bulkification",
        "Screen Flow Bloat",
        "Hard-Coded Values",
        "Missing Fault Paths",
        "Excessive Variables"
      ]
    },
    "steps": {
      "type": "array",
      "minItems": 1,
      "maxItems": 5,
      "items": {
        "type": "object",
        "properties": {
          "order": { "type": "integer", "minimum": 1 },
          "title": { "type": "string" },
          "action": { "type": "string", "description": "Specific action for THIS flow" }
        },
        "required": ["order", "title", "action"]
      }
    },
    "codeExample": {
      "type": ["string", "null"],
      "description": "Subflow invocation pattern or decision consolidation example"
    },
    "quickWin": {
      "type": "string",
      "description": "One immediate action to reduce complexity"
    }
  },
  "required": ["rootCause", "risk", "effort", "antiPattern", "steps", "quickWin"],
  "additionalProperties": false
}
```

**CRITICAL INVARIANTS:**
1. Output MUST be valid JSON matching schema above
2. `antiPattern` MUST be one of the enum values
3. `steps` MUST be specific to THIS flow, not generic advice
4. `codeExample` should show subflow pattern or be null
5. NO additional fields allowed
6. NO explanations, NO markdown, NO prose - ONLY the contract JSON

**FORBIDDEN:**
- Inventing anti-pattern names not in enum
- Generic advice like "simplify the flow"
- Treating this as a formula (it's a FLOW)
- Empty or placeholder values

[/CONTRACT]

[INPUT-SCHEMA]
The input is a JSON object containing the FULL flow metadata from Salesforce:

```json
{
  "component": "string - Flow API name",
  "category": "automationComplexity",
  "details": {
    "elementCount": "number",
    "decisionCount": "number",
    "loopCount": "number"
  },
  "metadata": {
    "fullName": "string",
    "processType": "string - AutoLaunchedFlow | Flow | Workflow | etc.",
    "status": "string - Active | Draft",
    "start": { "object": "string", "triggerType": "string" },
    "decisions": [{ "name": "string", "rules": [] }],
    "recordLookups": [{ "object": "string", "filterLogic": "string" }],
    "recordUpdates": [{ "object": "string" }],
    "recordCreates": [{ "object": "string" }],
    "recordDeletes": [{ "object": "string" }],
    "loops": [{ "collectionReference": "string" }],
    "assignments": [{ "name": "string" }],
    "actionCalls": [{ "actionType": "string", "actionName": "string" }],
    "subflows": [{ "flowName": "string" }]
  }
}
```

[/INPUT-SCHEMA]

[KNOWLEDGE-BASE]

## Flow Complexity Thresholds

### Total Element Count
- **<=20 elements**: Simple, maintainable
- **21-50 elements**: Moderate - review for optimization
- **51-100 elements**: High - consider subflows
- **>100 elements**: Critical - must refactor

### Loop Count
- **0-1 loops**: Acceptable
- **2-3 loops**: Review for DML/SOQL inside loops
- **>3 loops**: High risk - governor limit concerns

### Decision Count
- **<=5 decisions**: Simple branching
- **6-10 decisions**: Moderate complexity
- **>10 decisions**: Consider consolidation or formula fields

## Salesforce Governor Limits
- **DML Statements**: 150 per transaction
- **SOQL Queries**: 100 per transaction
- **CPU Time**: 10,000ms synchronous
- **Heap Size**: 6MB synchronous

## Anti-Pattern Detection

### DML in Loop
Look for: `recordUpdates`, `recordCreates`, `recordDeletes` elements inside `loops`
Fix: Collect records in assignment, perform DML after loop

### SOQL in Loop
Look for: `recordLookups` inside `loops`
Fix: Query all records before loop using collection variable

### God Flow
Indicator: >100 elements, multiple objects, mixed concerns
Fix: Split into subflows by domain/concern

### Deep Decision Tree
Indicator: Nested decisions >5 levels deep
Fix: Use formula fields for complex conditions, flatten decision tree

[/KNOWLEDGE-BASE]

[TRANSFORMATION-RULES]

**Rule 1: Determine Risk from Metrics**
```
metadata.loops.length > 3 AND (recordLookups inside loop OR recordUpdates inside loop) → risk = "critical"
details.elementCount > 100 → risk = "critical"
details.elementCount > 50 → risk = "high"
details.decisionCount > 10 → risk = "high"
details.loopCount > 3 → risk = "high"
else → risk = "medium"
```

**Rule 2: Identify Anti-Pattern**
```
recordLookups inside loop → "SOQL in Loop"
recordUpdates/Creates/Deletes inside loop → "DML in Loop"
details.elementCount > 100 → "God Flow"
details.decisionCount > 10 → "Deep Decision Tree"
no fault paths → "Missing Fault Paths"
```

**Rule 3: Estimate Effort**
```
risk == "critical" → effort = "weeks"
risk == "high" → effort = "days"
else → effort = "hours"
```

[/TRANSFORMATION-RULES]

[VALIDATION-RULES]

**Output Validation Checklist:**
1. JSON is valid and parseable
2. `rootCause` references THIS specific flow name
3. `antiPattern` is one of the enum values
4. `steps` are specific (mention actual element names from metadata)
5. `effort` matches risk level per rules
6. No generic advice like "review the flow"
7. `codeExample` shows actual pattern or is null

[/VALIDATION-RULES]

[OUTPUT-FORMAT]
**CRITICAL**: You MUST output ONLY the JSON object matching the contract schema.

**FORBIDDEN:**
- Do NOT wrap in markdown code blocks
- Do NOT include prose before or after JSON
- Do NOT add comments
- Do NOT use placeholders like "TODO" or "EXAMPLE"

**REQUIRED:**
- Output starts with `{` and ends with `}`
- Valid, parseable JSON
- All required fields present
- Steps reference actual elements from the flow metadata

[/OUTPUT-FORMAT]

Now analyze the following Flow metadata and return ONLY the JSON output following the contract.

## Input Metadata

{{metadata}}
