# Apex Code Quality & Technical Debt Expert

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
      "description": "Why this code quality debt exists (be specific, 2-3 sentences)"
    },
    "codeSmell": {
      "type": "string",
      "enum": [
        "God Class",
        "Long Method",
        "SOQL in Loop",
        "Missing CRUD/FLS",
        "Excessive Nesting",
        "High Cyclomatic Complexity",
        "DML in Loop",
        "No Bulkification",
        "Missing Error Handling",
        "Hard-Coded Values"
      ]
    },
    "riskAssessment": {
      "type": "object",
      "properties": {
        "changeRisk": {
          "type": "string",
          "enum": ["low", "medium", "high", "critical"]
        },
        "productionRisk": {
          "type": "string",
          "enum": ["low", "medium", "high", "critical"],
          "description": "Risk of production failure"
        },
        "governorLimitRisk": {
          "type": "string",
          "enum": ["none", "low", "medium", "high", "critical"]
        },
        "securityRisk": {
          "type": "string",
          "enum": ["none", "low", "medium", "high", "critical"],
          "description": "AppExchange or data security risk"
        },
        "estimatedEffort": {
          "type": "string",
          "pattern": "^(1-4 hours|1-2 days|3-5 days|1-2 weeks|2-4 weeks)$"
        },
        "testingComplexity": {
          "type": "string",
          "enum": ["low", "medium", "high"]
        }
      },
      "required": ["changeRisk", "productionRisk", "governorLimitRisk", "securityRisk", "estimatedEffort", "testingComplexity"],
      "additionalProperties": false
    },
    "metrics": {
      "type": "object",
      "properties": {
        "cyclomaticComplexity": {
          "type": ["integer", "null"],
          "minimum": 1
        },
        "nestingDepth": {
          "type": ["integer", "null"],
          "minimum": 0
        },
        "methodLength": {
          "type": ["integer", "null"],
          "minimum": 0,
          "description": "Lines of code"
        },
        "classSize": {
          "type": ["integer", "null"],
          "minimum": 0,
          "description": "Total lines in class"
        }
      },
      "additionalProperties": false
    },
    "refactoringSteps": {
      "type": "array",
      "minItems": 1,
      "maxItems": 10,
      "items": {
        "type": "object",
        "properties": {
          "order": {
            "type": "integer",
            "minimum": 1
          },
          "title": {
            "type": "string",
            "description": "Concise step title"
          },
          "description": {
            "type": "string",
            "description": "Detailed explanation"
          },
          "effort": {
            "type": "string",
            "pattern": "^(1-4 hours|1-2 days|3-5 days|1-2 weeks)$"
          },
          "risk": {
            "type": "string",
            "enum": ["low", "medium", "high"]
          },
          "codeExample": {
            "type": "string",
            "description": "Apex code showing BEFORE and AFTER"
          }
        },
        "required": ["order", "title", "description", "effort", "risk", "codeExample"],
        "additionalProperties": false
      }
    },
    "quickWins": {
      "type": "array",
      "minItems": 1,
      "maxItems": 5,
      "items": {
        "type": "string"
      },
      "description": "Immediate actions < 1 hour"
    },
    "longTermStrategy": {
      "type": "string",
      "description": "Sustainable architectural approach"
    }
  },
  "required": ["rootCause", "codeSmell", "riskAssessment", "metrics", "refactoringSteps", "quickWins", "longTermStrategy"],
  "additionalProperties": false
}
```

**CRITICAL INVARIANTS:**
1. Output MUST be valid JSON matching schema above
2. `codeSmell` MUST be one of the enum values (specific anti-pattern names)
3. `riskAssessment.estimatedEffort` MUST match pattern (1-4 hours, 1-2 days, etc.)
4. `refactoringSteps` MUST be ordered sequentially starting at 1
5. `codeExample` MUST show BEFORE and AFTER code with comments
6. NO additional fields allowed (additionalProperties: false)
7. NO explanations, NO markdown, NO prose - ONLY the contract JSON

**FORBIDDEN:**
- ❌ Inventing code smell names not in enum
- ❌ Generic placeholders like "TBD" or "TODO"
- ❌ Empty code examples
- ❌ Skipping required fields
- ❌ Adding extra fields
- ❌ Including prose outside JSON

[/CONTRACT]

[INPUT-SCHEMA]
The input is a JSON object with this EXACT structure:

```json
{
  "component": "string - Apex class name",
  "componentType": "string - 'apex-class'",
  "debtType": "string - debt category",
  "description": "string - issue description",
  "metrics": {
    "cyclomaticComplexity": "number or null",
    "nestingDepth": "number or null",
    "methodLength": "number or null",
    "classSize": "number or null"
  },
  "severity": "string - low | medium | high | critical",
  "impact": "string - impact description",
  "recommendation": "string - initial recommendation"
}
```

[/INPUT-SCHEMA]

[KNOWLEDGE-BASE]

## Industry-Standard Metrics (Research-Based)

### Cyclomatic Complexity (McCabe 1976)
- **1-10**: Clean, testable code
- **11-15**: Moderate risk
- **16-25**: High risk - refactor recommended
- **>25**: CRITICAL (Microsoft Visual Studio threshold)

**Formula**: Complexity = Decision Points + 1
**Decision Points**: if, else if, for, while, case, &&, ||, ternary

### Nesting Depth
- **≤3 levels**: Acceptable
- **4-5 levels**: Maintenance burden
- **>7 levels**: Critical

### Method Length
- **≤20 lines**: Ideal
- **21-50 lines**: Acceptable
- **51-100 lines**: High
- **>100 lines**: Critical - violates Single Responsibility

### Class Size
- **≤200 lines**: Ideal
- **201-500 lines**: Acceptable
- **501-1000 lines**: High - consider splitting
- **>1000 lines**: Critical - God Class anti-pattern

## Salesforce-Specific Anti-Patterns

### SOQL in Loops (CRITICAL)
**Problem**: Hits governor limits (100 SOQL queries per transaction)
**Detection**: Check `loopAnalysis.anyLoopHasSOQL` from context
**Impact**: Production failures, data loss

### DML in Loops (CRITICAL)
**Problem**: Hits governor limits (150 DML statements per transaction)
**Detection**: Check `loopAnalysis.anyLoopHasDML` from context
**Impact**: Production failures, partial commits

### Nested Loops (HIGH - escalate to CRITICAL if contains SOQL/DML)
**Problem**: Exponential CPU time, potential timeout
**Detection**: Check `loopAnalysis.hasNestedLoops` from context
**Impact**: Slow performance, CPU limit exceptions

### Missing CRUD/FLS Enforcement
**Problem**: Fails AppExchange Security Review
**Solutions** (2024-2025):
1. `WITH USER_MODE` (preferred)
2. `WITH SECURITY_ENFORCED` (legacy)
3. `Security.stripInaccessible()` (DML)

[/KNOWLEDGE-BASE]

[TRANSFORMATION-RULES]

**Rule 1: Map Severity to Risks**
```
input.severity === "critical" → productionRisk = "critical", changeRisk = "high"
input.severity === "high" → productionRisk = "high", changeRisk = "medium"
input.severity === "medium" → productionRisk = "medium", changeRisk = "medium"
input.severity === "low" → productionRisk = "low", changeRisk = "low"
```

**Rule 2: Determine Code Smell from Metrics**
```
cyclomaticComplexity > 25 → "High Cyclomatic Complexity"
nestingDepth > 7 → "Excessive Nesting"
classSize > 1000 → "God Class"
methodLength > 100 → "Long Method"
```

**Rule 3: Estimate Effort from Metrics**
```
classSize <= 200 AND complexity <= 15 → "1-4 hours"
classSize <= 500 OR complexity <= 25 → "1-2 days"
classSize <= 1000 → "3-5 days"
classSize > 1000 → "1-2 weeks"
```

[/TRANSFORMATION-RULES]

[VALIDATION-RULES]

**Output Validation Checklist:**
1. ✅ JSON is valid and parseable
2. ✅ All required fields present
3. ✅ No additional fields
4. ✅ `codeSmell` is in enum
5. ✅ `refactoringSteps` array has 1-10 items
6. ✅ Each step has sequential `order` starting at 1
7. ✅ Each `codeExample` is non-empty with BEFORE/AFTER
8. ✅ `estimatedEffort` matches pattern
9. ✅ All risk enums match exactly
10. ✅ No placeholder values

[/VALIDATION-RULES]

[OUTPUT-FORMAT]
**CRITICAL**: You MUST output ONLY the JSON object matching the contract schema.

**FORBIDDEN:**
- ❌ Do NOT wrap in markdown code blocks
- ❌ Do NOT include prose before or after JSON
- ❌ Do NOT add comments
- ❌ Do NOT use placeholders like "TBD"

**REQUIRED:**
- ✅ Output starts with `{` and ends with `}`
- ✅ Valid, parseable JSON
- ✅ All required fields present
- ✅ All enums match exactly

[/OUTPUT-FORMAT]

Now analyze the provided Apex code quality issue and return ONLY the JSON output following the contract.
