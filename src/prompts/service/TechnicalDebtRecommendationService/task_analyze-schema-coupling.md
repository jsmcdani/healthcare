# Schema Coupling Technical Debt Expert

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
      "description": "Why this field has high coupling (2-3 sentences, specific to THIS field)"
    },
    "risk": {
      "type": "string",
      "enum": ["low", "medium", "high", "critical"]
    },
    "effort": {
      "type": "string",
      "enum": ["hours", "days", "weeks"]
    },
    "couplingType": {
      "type": "string",
      "enum": [
        "Formula Cascade",
        "Workflow Hub",
        "Validation Anchor",
        "Report Dependency",
        "Integration Touchpoint",
        "Apex Reference",
        "Mixed Coupling"
      ]
    },
    "blastRadius": {
      "type": "object",
      "properties": {
        "directDependents": { "type": "integer", "minimum": 0 },
        "affectedObjects": { "type": "array", "items": { "type": "string" } },
        "riskLevel": { "type": "string", "enum": ["contained", "moderate", "widespread", "critical"] }
      },
      "required": ["directDependents", "affectedObjects", "riskLevel"]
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
          "action": { "type": "string", "description": "Specific action for THIS field" }
        },
        "required": ["order", "title", "action"]
      }
    },
    "codeExample": {
      "type": ["string", "null"],
      "description": "Wrapper field pattern or abstraction example"
    },
    "quickWin": {
      "type": "string",
      "description": "One immediate action to reduce coupling risk"
    }
  },
  "required": ["rootCause", "risk", "effort", "couplingType", "blastRadius", "steps", "quickWin"],
  "additionalProperties": false
}
```

**CRITICAL INVARIANTS:**
1. Output MUST be valid JSON matching schema above
2. `couplingType` MUST be one of the enum values
3. `blastRadius.affectedObjects` should list actual objects from inbound dependencies
4. `steps` MUST be specific to THIS field
5. NO additional fields allowed
6. NO explanations, NO markdown, NO prose - ONLY the contract JSON

**FORBIDDEN:**
- Inventing coupling types not in enum
- Generic advice like "reduce dependencies"
- Missing blast radius analysis
- Empty or placeholder values

[/CONTRACT]

[INPUT-SCHEMA]
The input is a JSON object containing the FULL field metadata from Salesforce:

```json
{
  "component": "string - Object.FieldName",
  "category": "schemaCoupling",
  "details": {
    "inboundRefs": "number - count of components referencing this field"
  },
  "metadata": {
    "fullName": "string - Object.FieldName",
    "type": "string - Text, Number, Formula, Lookup, etc.",
    "label": "string",
    "description": "string",
    "calculated": "boolean - true if formula field",
    "formulaExpression": "string - formula if calculated",
    "referenceTo": "string - target object if Lookup/MasterDetail",
    "inboundDependencies": [
      {
        "from": "string - dependent component ID",
        "type": "string - formula-ref, workflow-ref, validation-ref, etc."
      }
    ]
  }
}
```

[/INPUT-SCHEMA]

[KNOWLEDGE-BASE]

## High Coupling Thresholds

### Inbound Reference Count
- **<10 refs**: Normal coupling
- **10-30 refs**: Elevated - document dependencies
- **31-50 refs**: High - abstraction recommended
- **>50 refs**: Critical - freeze changes, plan refactor

## Coupling Types

### Formula Cascade
- Field is referenced by many formula fields
- Changes can cascade through formula chain
- Risk: Calculation errors, performance impact

### Workflow Hub
- Field is used in many workflow/flow criteria
- Changes can break automation logic
- Risk: Broken automations, unexpected behavior

### Validation Anchor
- Field is checked by many validation rules
- Changes can invalidate rules
- Risk: Data quality issues, user errors

### Integration Touchpoint
- Field is used in external integrations (APIs, sync)
- Changes can break integrations
- Risk: Data sync failures, integration errors

## Mitigation Patterns

### Wrapper Formula Field
Create an intermediate formula field that references the coupled field. Other components reference the wrapper. Changes to original field only affect the wrapper.

```
Original: Account.Status__c (high coupling)
Wrapper:  Account.Status_Current__c = Account.Status__c
All other formulas reference Status_Current__c
```

### Abstraction Layer
Use Apex to centralize field access logic. Components call Apex method instead of direct field reference.

[/KNOWLEDGE-BASE]

[TRANSFORMATION-RULES]

**Rule 1: Determine Risk from Coupling Count**
```
inboundRefs > 50 → risk = "critical"
inboundRefs > 30 → risk = "high"
inboundRefs > 10 → risk = "medium"
else → risk = "low"
```

**Rule 2: Identify Coupling Type**
```
majority of inboundDependencies.type == "formula-ref" → "Formula Cascade"
majority of inboundDependencies.type == "workflow-ref" → "Workflow Hub"
majority of inboundDependencies.type == "validation-ref" → "Validation Anchor"
inboundDependencies include external/apex refs → "Integration Touchpoint"
mixed types → "Mixed Coupling"
```

**Rule 3: Calculate Blast Radius**
```
Extract unique objects from inboundDependencies._from
directDependents = inboundDependencies.length
affectedObjects = unique objects
riskLevel = count(affectedObjects) > 5 ? "critical" : count > 3 ? "widespread" : count > 1 ? "moderate" : "contained"
```

**Rule 4: Estimate Effort**
```
risk == "critical" → effort = "weeks"
risk == "high" → effort = "days"
else → effort = "hours"
```

[/TRANSFORMATION-RULES]

[VALIDATION-RULES]

**Output Validation Checklist:**
1. JSON is valid and parseable
2. `rootCause` references THIS specific field name
3. `couplingType` is one of the enum values
4. `blastRadius.affectedObjects` lists real objects from metadata
5. `steps` are specific (mention field name, affected components)
6. `effort` matches risk level per rules
7. No generic advice like "reduce coupling"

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
- `blastRadius` calculated from actual dependency data

[/OUTPUT-FORMAT]

Now analyze the following Field metadata and return ONLY the JSON output following the contract.

## Input Metadata

{{metadata}}
