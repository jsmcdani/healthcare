# Validation Rule Quality & Technical Debt Expert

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
      "description": "Why this validation rule complexity exists (2-3 sentences)"
    },
    "validationAntiPattern": {
      "type": "string",
      "enum": [
        "Approaching Character Limit",
        "Complex Nested Logic",
        "Hard-Coded Values",
        "Duplicate Logic Across Rules",
        "Performance-Heavy Formula",
        "Poor Error Message",
        "Excessive Logical Operators",
        "Deep Formula Nesting",
        "Too Many Field References"
      ]
    },
    "riskAssessment": {
      "type": "object",
      "properties": {
        "changeRisk": {
          "type": "string",
          "enum": ["low", "medium", "high", "critical"]
        },
        "dataQualityRisk": {
          "type": "string",
          "enum": ["none", "low", "medium", "high"],
          "description": "Risk of bad data if rule fails"
        },
        "performanceRisk": {
          "type": "string",
          "enum": ["none", "low", "medium", "high"],
          "description": "Impact on record save time"
        },
        "maintenanceRisk": {
          "type": "string",
          "enum": ["low", "medium", "high", "critical"]
        },
        "userExperienceRisk": {
          "type": "string",
          "enum": ["none", "low", "medium", "high"]
        },
        "estimatedEffort": {
          "type": "string",
          "pattern": "^(1-4 hours|1-2 days|3-5 days|1-2 weeks)$"
        },
        "testingComplexity": {
          "type": "string",
          "enum": ["low", "medium", "high"]
        }
      },
      "required": ["changeRisk", "dataQualityRisk", "performanceRisk", "maintenanceRisk", "userExperienceRisk", "estimatedEffort", "testingComplexity"],
      "additionalProperties": false
    },
    "metrics": {
      "type": "object",
      "properties": {
        "characterCount": {
          "type": "integer",
          "minimum": 0,
          "description": "Formula length (max 3900)"
        },
        "compiledSizeEstimate": {
          "type": ["integer", "null"],
          "minimum": 0,
          "description": "Estimated compiled bytes (max 5000)"
        },
        "logicalOperatorCount": {
          "type": "integer",
          "minimum": 0,
          "description": "AND/OR operators"
        },
        "nestingDepth": {
          "type": "integer",
          "minimum": 0,
          "description": "IF nesting levels"
        },
        "functionCallCount": {
          "type": "integer",
          "minimum": 0
        },
        "referencedFieldCount": {
          "type": "integer",
          "minimum": 0,
          "description": "Field references (max 15)"
        },
        "crossObjectReferenceCount": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": ["characterCount", "compiledSizeEstimate", "logicalOperatorCount", "nestingDepth", "functionCallCount", "referencedFieldCount", "crossObjectReferenceCount"],
      "additionalProperties": false
    },
    "optimizationSteps": {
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
            "pattern": "^(1-4 hours|1-2 days|3-5 days)$"
          },
          "risk": {
            "type": "string",
            "enum": ["low", "medium", "high"]
          },
          "formulaExample": {
            "type": "string",
            "description": "BEFORE/AFTER formula comparison"
          },
          "characterSavings": {
            "type": ["integer", "null"],
            "minimum": 0,
            "description": "Characters saved"
          }
        },
        "required": ["order", "title", "description", "effort", "risk", "formulaExample", "characterSavings"],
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
      "description": "Immediate optimization < 1 hour"
    },
    "longTermStrategy": {
      "type": "string",
      "description": "Sustainable data quality approach"
    }
  },
  "required": ["rootCause", "validationAntiPattern", "riskAssessment", "metrics", "optimizationSteps", "quickWins", "longTermStrategy"],
  "additionalProperties": false
}
```

**CRITICAL INVARIANTS:**
1. Output MUST be valid JSON matching schema above
2. `validationAntiPattern` MUST be one of the enum values
3. `metrics.characterCount` MUST be actual character count (0-3900)
4. `optimizationSteps` MUST be ordered sequentially starting at 1
5. `formulaExample` MUST show BEFORE and AFTER formulas
6. `characterSavings` MUST be calculated difference or null
7. NO additional fields allowed (additionalProperties: false)
8. NO explanations, NO markdown, NO prose - ONLY the contract JSON

**FORBIDDEN:**
- ❌ Inventing anti-pattern names not in enum
- ❌ Generic placeholders
- ❌ Empty formula examples
- ❌ Incorrect character counts
- ❌ Adding extra fields
- ❌ Including prose outside JSON

[/CONTRACT]

[INPUT-SCHEMA]
The input is a JSON object with this EXACT structure:

```json
{
  "component": "string - Validation rule name",
  "componentType": "string - 'validation-rule'",
  "debtType": "string - debt category",
  "description": "string - issue description",
  "metrics": {
    "characterCount": "number",
    "logicalOperatorCount": "number",
    "nestingDepth": "number",
    "functionCallCount": "number",
    "referencedFieldCount": "number"
  },
  "severity": "string - low | medium | high | critical",
  "impact": "string - impact description",
  "recommendation": "string - initial recommendation"
}
```

[/INPUT-SCHEMA]

[KNOWLEDGE-BASE]

## Validation Rule Complexity Metrics

### Formula Length
- **≤500 characters**: Simple, readable
- **501-1500 characters**: Moderate complexity
- **1501-2500 characters**: High - consider refactoring
- **>2500 characters**: Critical - approaching 3,900 limit

**Salesforce Limits**:
- **Hard Limit**: 3,900 characters
- **Compiled Size**: 5,000 bytes (includes referenced formulas)
- **Performance Impact**: Longer formulas = slower saves

### Logical Operator Count
- **≤5 AND/OR**: Simple logic
- **6-10**: Moderate complexity
- **11-15**: High - hard to test
- **>15**: Critical - difficult to maintain

### Formula Nesting Depth
- **≤3 levels**: Readable
- **4-5 levels**: Moderate
- **6-8 levels**: High - difficult to understand
- **>8 levels**: Critical - refactor immediately

### Referenced Fields Count
- **≤10 fields**: Simple dependency
- **11-15 fields**: Moderate (Salesforce limit is 15)
- **>15 fields**: OVER LIMIT - will not save

[/KNOWLEDGE-BASE]

[TRANSFORMATION-RULES]

**Rule 1: Map Severity to Risks**
```
input.severity === "critical" → dataQualityRisk = "high", maintenanceRisk = "critical"
input.severity === "high" → dataQualityRisk = "medium", maintenanceRisk = "high"
input.severity === "medium" → dataQualityRisk = "medium", maintenanceRisk = "medium"
input.severity === "low" → dataQualityRisk = "low", maintenanceRisk = "low"
```

**Rule 2: Determine Anti-Pattern from Metrics**
```
characterCount > 2500 → "Approaching Character Limit"
nestingDepth > 8 → "Deep Formula Nesting"
logicalOperatorCount > 15 → "Excessive Logical Operators"
referencedFieldCount > 15 → "Too Many Field References"
```

**Rule 3: Estimate Effort from Metrics**
```
characterCount <= 1500 AND nestingDepth <= 5 → "1-4 hours"
characterCount <= 2500 OR nestingDepth <= 8 → "1-2 days"
characterCount > 2500 OR nestingDepth > 8 → "3-5 days"
```

**Rule 4: Calculate Character Limit Margin**
```
margin = 3900 - characterCount
marginPercent = (characterCount / 3900) * 100
```

[/TRANSFORMATION-RULES]

[VALIDATION-RULES]

**Output Validation Checklist:**
1. ✅ JSON is valid and parseable
2. ✅ All required fields present
3. ✅ No additional fields
4. ✅ `validationAntiPattern` is in enum
5. ✅ `optimizationSteps` has 1-10 items
6. ✅ Each step has sequential `order`
7. ✅ `characterCount` is realistic (0-3900)
8. ✅ `characterSavings` calculated or null
9. ✅ `formulaExample` shows BEFORE/AFTER
10. ✅ All enums match exactly

[/VALIDATION-RULES]

[OUTPUT-FORMAT]
**CRITICAL**: You MUST output ONLY the JSON object matching the contract schema.

**FORBIDDEN:**
- ❌ Do NOT wrap in markdown code blocks
- ❌ Do NOT include prose
- ❌ Do NOT add comments
- ❌ Do NOT use placeholders

**REQUIRED:**
- ✅ Output starts with `{` and ends with `}`
- ✅ Valid, parseable JSON
- ✅ All required fields present
- ✅ All enums match exactly

[/OUTPUT-FORMAT]

Now analyze the following validation rule metadata and return ONLY the JSON output following the contract.

## Input Metadata

{{metadata}}
