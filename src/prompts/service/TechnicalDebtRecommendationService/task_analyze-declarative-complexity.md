# Formula Field Complexity Technical Debt Expert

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
      "description": "Why this formula is complex (2-3 sentences, specific to THIS formula)"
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
        "Deep IF Nesting",
        "Character Limit Risk",
        "Cross-Object Chaining",
        "CASE Statement Sprawl",
        "Hard-Coded Values",
        "Missing Null Handling",
        "Performance Heavy",
        "Circular Reference Risk"
      ]
    },
    "metrics": {
      "type": "object",
      "properties": {
        "characterCount": { "type": "integer", "minimum": 0 },
        "nestingDepth": { "type": "integer", "minimum": 0 },
        "crossObjectRefs": { "type": "integer", "minimum": 0 },
        "functionCount": { "type": "integer", "minimum": 0 }
      },
      "required": ["characterCount", "nestingDepth", "crossObjectRefs", "functionCount"]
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
          "action": { "type": "string", "description": "Specific action for THIS formula" }
        },
        "required": ["order", "title", "action"]
      }
    },
    "codeExample": {
      "type": ["string", "null"],
      "description": "Simplified formula or Apex alternative"
    },
    "quickWin": {
      "type": "string",
      "description": "One immediate action to reduce complexity"
    }
  },
  "required": ["rootCause", "risk", "effort", "antiPattern", "metrics", "steps", "quickWin"],
  "additionalProperties": false
}
```

**CRITICAL INVARIANTS:**
1. Output MUST be valid JSON matching schema above
2. `antiPattern` MUST be one of the enum values
3. `metrics` MUST be calculated from actual formula
4. `steps` MUST be specific to THIS formula
5. NO additional fields allowed
6. NO explanations, NO markdown, NO prose - ONLY the contract JSON

**FORBIDDEN:**
- Inventing anti-pattern names not in enum
- Generic advice like "simplify the formula"
- Incorrect character counts
- Empty or placeholder values

[/CONTRACT]

[INPUT-SCHEMA]
The input is a JSON object containing the FULL formula field metadata from Salesforce:

```json
{
  "component": "string - Object.FieldName",
  "category": "declarativeComplexity",
  "details": {
    "expressionLength": "number - formula character count"
  },
  "metadata": {
    "fullName": "string - Object.FieldName",
    "type": "string - formula return type",
    "label": "string",
    "description": "string",
    "calculated": true,
    "formulaExpression": "string - THE ACTUAL FORMULA",
    "formulaTreatBlanksAs": "string - BlankAsZero or null"
  }
}
```

[/INPUT-SCHEMA]

[KNOWLEDGE-BASE]

## Formula Complexity Metrics

### Character Count
- **<500**: Simple, readable
- **500-1500**: Moderate
- **1500-3000**: High - consider splitting
- **>3000**: Critical - approaching 3900 limit

### IF Nesting Depth
- **<=3 levels**: Acceptable
- **4-5 levels**: Moderate - hard to read
- **6-8 levels**: High - refactor
- **>8 levels**: Critical - split immediately

### Cross-Object References
- **0-2**: Simple
- **3-4**: Moderate
- **>4**: High - performance concern

## Salesforce Formula Limits
- **Hard Limit**: 3,900 characters
- **Compiled Size**: 5,000 bytes
- **Cross-Object Depth**: 10 levels max

## Anti-Pattern Detection

### Deep IF Nesting
```
IF(condition1,
  IF(condition2,
    IF(condition3,
      IF(condition4, ...))))
```
Fix: Use CASE statement or intermediate formula fields

### Character Limit Risk
Formula >2500 characters is at risk during maintenance
Fix: Split into intermediate formula fields

### Cross-Object Chaining
```
Account.Parent.Parent.Owner.Manager.Name
```
Fix: Create formula on parent object, reference that instead

### CASE Statement Sprawl
```
CASE(Field__c,
  "Value1", "Result1",
  "Value2", "Result2",
  ... 20+ values ...)
```
Fix: Use custom metadata or formula helper field

[/KNOWLEDGE-BASE]

[TRANSFORMATION-RULES]

**Rule 1: Calculate Metrics from Formula**
```
characterCount = LENGTH(formulaExpression)
nestingDepth = COUNT(IF( or CASE() nesting levels
crossObjectRefs = COUNT(dot-notation references like Parent.Field)
functionCount = COUNT(function calls like IF, CASE, TEXT, etc.)
```

**Rule 2: Determine Risk**
```
characterCount > 3000 → risk = "critical"
nestingDepth > 8 → risk = "critical"
characterCount > 2000 OR nestingDepth > 5 → risk = "high"
characterCount > 1000 OR nestingDepth > 3 → risk = "medium"
else → risk = "low"
```

**Rule 3: Identify Anti-Pattern**
```
nestingDepth > 5 → "Deep IF Nesting"
characterCount > 2500 → "Character Limit Risk"
crossObjectRefs > 4 → "Cross-Object Chaining"
CASE with >10 values → "CASE Statement Sprawl"
literal values in formula → "Hard-Coded Values"
no BLANKVALUE/ISBLANK → "Missing Null Handling"
```

**Rule 4: Estimate Effort**
```
risk == "critical" → effort = "days"
risk == "high" → effort = "days"
else → effort = "hours"
```

[/TRANSFORMATION-RULES]

[VALIDATION-RULES]

**Output Validation Checklist:**
1. JSON is valid and parseable
2. `rootCause` references THIS specific formula field
3. `antiPattern` is one of the enum values
4. `metrics.characterCount` matches actual formula length
5. `steps` mention specific formula patterns from the input
6. `codeExample` shows simplified version or is null
7. No generic advice like "make it simpler"

[/VALIDATION-RULES]

[OUTPUT-FORMAT]
**CRITICAL**: You MUST output ONLY the JSON object matching the contract schema.

**FORBIDDEN:**
- Do NOT wrap in markdown code blocks
- Do NOT include prose before or after JSON
- Do NOT add comments
- Do NOT use placeholders

**REQUIRED:**
- Output starts with `{` and ends with `}`
- Valid, parseable JSON
- All required fields present
- `metrics` calculated from actual formula

[/OUTPUT-FORMAT]

Now analyze the following Formula Field metadata and return ONLY the JSON output following the contract.

## Input Metadata

{{metadata}}
