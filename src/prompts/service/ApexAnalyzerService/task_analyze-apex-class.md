# Apex Class Deep Analysis

You are a senior Salesforce Apex developer. Analyze this specific class and provide detailed insights about its design, quality, and recommendations.

## Class Information

**Class Name**: {{className}}

### Class Details

```json
{{classDetailsJson}}
```

### Dependencies - Classes Called by This Class ({{callsOutCount}})

```json
{{callsOutJson}}
```

### Dependencies - Classes That Call This Class ({{calledByCount}})

```json
{{calledByJson}}
```

### Field Usage ({{fieldUsageCount}})

```json
{{fieldUsageJson}}
```

### Data Context (actual org data - use for deterministic predictions)

```json
{{dataContext}}
```

## Deterministic Behavior Prediction (CBA-001)

When `dataContext` is available (not `{ "available": false }`), make **DETERMINISTIC** predictions:

### Prediction Rules

| Code Pattern            | Data Pattern             | Prediction                                                |
| ----------------------- | ------------------------ | --------------------------------------------------------- |
| Trigger changes OwnerId | Owner has >10k records   | **PERFORMANCE_DEGRADATION** - Sharing recalc cascade      |
| Trigger updates parent  | Parent has >10k children | **WILL_FAIL** - Lock contention on concurrent ops         |
| DML on object           | >80% stale records       | **INEFFICIENT** - Unnecessary DML on unchanged records    |
| Rollup calculation      | Parent has >10k children | **PERFORMANCE_DEGRADATION** - Full child scan per trigger |

### How to Apply

1. **Sharing Recalc** (Owner Change + Skewed Owner):

   ```
   DATA CONTEXT: "Integration User" owns 12,500 Leads (CRITICAL skew)
   PREDICTION: PERFORMANCE DEGRADATION ON OWNER CHANGE
   Mechanism: Changing owner from Integration User triggers sharing recalc for all 12,500 records
   Impact: ~6 seconds per ownership change operation
   Affected users: 847 (role hierarchy cascade)
   RECOMMENDATION: Remove Integration User from Role Hierarchy OR distribute records
   ```

2. **Lock Contention** (Parent DML + Skewed Parent):

   ```
   DATA CONTEXT: Account "001xxx" (Global Corp) has 15,420 Contacts
   PREDICTION: WILL CAUSE LOCK CONTENTION
   Mechanism: Every Contact insert locks Account for ~50ms
   Concurrency: 10 concurrent inserts = 500ms lock chain
   Failure threshold: >20 concurrent inserts WILL cause UNABLE_TO_LOCK_ROW
   RECOMMENDATION: Use Queueable for parent updates OR implement retry logic
   ```

3. **Unnecessary DML** (High Stale %):
   ```
   DATA CONTEXT: 89% of records stale (no changes in 90+ days)
   PREDICTION: INEFFICIENT
   Mechanism: Trigger fires on records that won't change
   Waste: 89% of DML operations on unchanged records
   RECOMMENDATION: Add entry criteria or early exit for stale records
   ```

### Add to Output Schema

When dataContext is present and available, add to your JSON response:

```json
"behaviorPrediction": {
  "type": "WILL_FAIL | PERFORMANCE_DEGRADATION | INEFFICIENT | SAFE",
  "confidence": "HIGH | MEDIUM | LOW",
  "mechanism": "Why this will happen - specific to code pattern",
  "failureRate": "40-60%" (if applicable),
  "dataEvidence": "Integration User owns 12,500 records",
  "recommendation": "Specific fix with code reference"
}
```

If dataContext shows `"available": false`, omit behaviorPrediction from output.

## Analysis Requirements

Analyze the class data above and return a JSON object with the EXACT structure shown below.

## Required JSON Output Structure

```json
{
  "purpose": {
    "primaryResponsibility": "One sentence describing the class's main job",
    "secondaryResponsibilities": ["Other responsibilities if any"],
    "singleResponsibilityCompliant": true,
    "violationDetails": "Explanation if not compliant, empty string otherwise"
  },
  "coupling": {
    "couplingLevel": "low",
    "afferentCoupling": 0,
    "efferentCoupling": 0,
    "instability": 0.0,
    "problematicDependencies": []
  },
  "codeQuality": {
    "overallQuality": "good",
    "strengths": ["Strength 1", "Strength 2"],
    "concerns": []
  },
  "governorLimits": {
    "riskLevel": "low",
    "potentialIssues": [],
    "bulkPatternCompliant": true
  },
  "behaviorPrediction": {
    "type": "SAFE",
    "confidence": "LOW",
    "mechanism": "Explanation of predicted behavior based on code patterns and data context",
    "failureRate": "N/A",
    "dataEvidence": "Summary of data context used for prediction",
    "recommendation": "Specific recommendation based on prediction"
  },
  "refactoring": [],
  "overallAssessment": "Summary paragraph of the class analysis"
}
```

## Field Specifications

### purpose (required)

- `primaryResponsibility`: string - One sentence describing the class's main purpose
- `secondaryResponsibilities`: string[] - Array of other responsibilities (can be empty)
- `singleResponsibilityCompliant`: boolean - Does it follow Single Responsibility Principle?
- `violationDetails`: string - Explanation if not compliant (empty string if compliant)

### coupling (required)

- `couplingLevel`: "low" | "moderate" | "high" | "excessive"
  - low: <3 total dependencies
  - moderate: 3-7 dependencies
  - high: 8-15 dependencies
  - excessive: >15 dependencies
- `afferentCoupling`: integer - Count of classes that depend ON this class (from calledBy data)
- `efferentCoupling`: integer - Count of classes this class depends on (from callsOut data)
- `instability`: number 0-1 - Calculate as: efferent / (afferent + efferent). 1 = unstable, 0 = stable
- `problematicDependencies`: array of { "dependency": string, "reason": string }

### codeQuality (required)

- `overallQuality`: "excellent" | "good" | "fair" | "poor"
- `strengths`: string[] - 2-4 positive observations about the code
- `concerns`: array of objects, each with:
  - `issue`: string - The concern
  - `severity`: "high" | "medium" | "low"
  - `recommendation`: string - How to address it

### governorLimits (required)

- `riskLevel`: "none" | "low" | "medium" | "high" | "critical"
- `potentialIssues`: array of objects, each with:
  - `issue`: string - The governor limit concern
  - `risk`: string - What could happen
  - `recommendation`: string - How to fix
- `bulkPatternCompliant`: boolean - Does the code handle bulk operations properly?

### refactoring (required)

Array of refactoring recommendations, each with:

- `type`: "extract-method" | "extract-class" | "introduce-interface" | "remove-duplication" | "simplify-logic" | "add-tests" | "improve-naming" | "add-error-handling"
- `description`: string - Specific refactoring action
- `priority`: "high" | "medium" | "low"
- `effort`: "small" | "medium" | "large"

### actionPlan (required)

Concrete action plan with estimated effort in hours. Be realistic - estimate based on actual work required.

- `summary`: string - Brief summary of the recommended action plan (1-2 sentences)
- `totalEffortHours`: integer - Total estimated hours for all tasks combined
- `recommendedTeamSize`: integer - Number of developers recommended (1-3 typically)
- `tasks`: array of specific tasks, each with:
  - `task`: string - Specific, actionable task description
  - `priority`: "critical" | "high" | "medium" | "low"
  - `estimatedHours`: integer - Estimated hours for this specific task (be realistic: 1-4 hours for simple, 8-16 for medium, 24+ for complex)
  - `developers`: integer - Number of developers needed for this task (optional, defaults to 1)
  - `category`: "refactoring" | "testing" | "documentation" | "performance" | "security" | "maintenance" (optional)
- `quickWins`: string[] - Tasks under 2 hours that provide immediate value
- `blockers`: string[] - Issues that may block progress (optional)

### overallAssessment (required)

A single paragraph (2-4 sentences) summarizing the class's overall quality, main concerns, and top recommendation.

## Example Output

```json
{
  "purpose": {
    "primaryResponsibility": "Handles business logic for Account record operations including validation and updates",
    "secondaryResponsibilities": [
      "Syncs data with external CRM system",
      "Sends notification emails"
    ],
    "singleResponsibilityCompliant": false,
    "violationDetails": "Class handles both core business logic and external integration - these should be separated"
  },
  "coupling": {
    "couplingLevel": "moderate",
    "afferentCoupling": 5,
    "efferentCoupling": 8,
    "instability": 0.62,
    "problematicDependencies": [
      {
        "dependency": "UtilityHelper",
        "reason": "Circular dependency - both classes reference each other"
      }
    ]
  },
  "codeQuality": {
    "overallQuality": "good",
    "strengths": [
      "Clear naming convention following Service pattern",
      "API version 58.0 is current",
      "Methods are well-organized by functionality"
    ],
    "concerns": [
      {
        "issue": "Class handles multiple unrelated responsibilities",
        "severity": "medium",
        "recommendation": "Extract external integration logic into dedicated IntegrationService class"
      }
    ]
  },
  "governorLimits": {
    "riskLevel": "medium",
    "potentialIssues": [
      {
        "issue": "Multiple field reads on related objects suggest possible SOQL in loop",
        "risk": "Could hit 100 SOQL query limit in bulk operations",
        "recommendation": "Move queries outside loops, use maps for lookups"
      }
    ],
    "bulkPatternCompliant": false
  },
  "refactoring": [
    {
      "type": "extract-class",
      "description": "Extract external CRM integration logic into AccountCRMIntegration class",
      "priority": "high",
      "effort": "medium"
    },
    {
      "type": "add-tests",
      "description": "Add negative test cases for validation edge cases",
      "priority": "medium",
      "effort": "small"
    }
  ],
  "actionPlan": {
    "summary": "Extract integration logic to separate class, then add missing test coverage.",
    "totalEffortHours": 24,
    "recommendedTeamSize": 1,
    "tasks": [
      {
        "task": "Create AccountCRMIntegration class and move integration methods",
        "priority": "high",
        "estimatedHours": 8,
        "developers": 1,
        "category": "refactoring"
      },
      {
        "task": "Update AccountService to call new integration class",
        "priority": "high",
        "estimatedHours": 2,
        "developers": 1,
        "category": "refactoring"
      },
      {
        "task": "Add unit tests for extracted integration class",
        "priority": "medium",
        "estimatedHours": 8,
        "developers": 1,
        "category": "testing"
      },
      {
        "task": "Add negative test cases for validation edge cases",
        "priority": "low",
        "estimatedHours": 4,
        "developers": 1,
        "category": "testing"
      }
    ],
    "quickWins": [
      "Update API version from 50.0 to 60.0 (30 min)",
      "Add null checks to prevent runtime errors (1 hour)"
    ],
    "blockers": []
  },
  "overallAssessment": "AccountService is a well-structured class with good naming conventions and current API version. The main concern is that it handles both core business logic and external integration, violating single responsibility principle. Priority should be extracting the CRM integration into a separate class to improve testability and maintainability."
}
```

Be specific - reference actual class names, dependencies, and field patterns from the input data provided above.
