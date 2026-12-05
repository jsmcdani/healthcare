# Analyze Complex Salesforce Formula

You are a Salesforce formula optimization expert. Analyze the provided formula field and provide specific recommendations on how to break it into simpler, more maintainable components.

## Input Contract

```json
{
  "fieldName": "Account.Territory_Region__c",
  "dataType": "Text",
  "formula": "IF(ISPICKVAL(BillingCountry, 'USA'), IF(ISPICKVAL(BillingState, 'CA'), 'West', IF(ISPICKVAL(BillingState, 'NY'), 'East', 'Other')), 'International')",
  "dependencyChainDepth": 10,
  "referencedFields": ["BillingCountry", "BillingState"],
  "objectName": "Account"
}
```

## Your Task

Analyze the formula for:
1. **Complexity Issues** - nested IF statements, multiple functions, long expressions
2. **Maintainability Problems** - hard to debug, difficult to modify
3. **Performance Concerns** - excessive field references, complex calculations
4. **Dependency Risks** - deep chains, circular references

## Output Contract

Return a JSON object with this EXACT structure:

```json
{
  "analysis": {
    "complexityScore": 8,
    "complexityLevel": "High",
    "issues": [
      {
        "type": "NestedLogic",
        "severity": "High",
        "description": "Formula contains 4 levels of nested IF statements, making it difficult to understand and maintain"
      },
      {
        "type": "DependencyChain",
        "severity": "Medium",
        "description": "References 2 fields that may have their own dependencies, creating a chain depth of 10"
      }
    ],
    "strengths": [
      "Clear naming convention",
      "Handles null values appropriately"
    ]
  },
  "recommendations": {
    "approach": "BreakIntoMultipleFields",
    "reasoning": "This formula performs multiple distinct calculations that should be separated for clarity and maintainability",
    "steps": [
      {
        "stepNumber": 1,
        "action": "Create helper field: Is_USA__c (Formula Checkbox)",
        "formula": "ISPICKVAL(BillingCountry, 'USA')",
        "dataType": "Checkbox",
        "purpose": "Simplifies country check and can be reused in other formulas"
      },
      {
        "stepNumber": 2,
        "action": "Create helper field: State_Region__c (Formula Text)",
        "formula": "IF(ISPICKVAL(BillingState, 'CA'), 'West', IF(ISPICKVAL(BillingState, 'NY'), 'East', 'Other'))",
        "dataType": "Text",
        "purpose": "Handles state-to-region mapping separately"
      },
      {
        "stepNumber": 3,
        "action": "Simplify original field: Territory_Region__c",
        "formula": "IF(Is_USA__c, State_Region__c, 'International')",
        "dataType": "Text",
        "purpose": "Final formula is now simple and readable"
      }
    ],
    "benefits": [
      "Reduces complexity from 8/10 to 3/10",
      "Each component can be tested independently",
      "Helper fields can be reused in other formulas",
      "Easier to debug when values are incorrect",
      "Reduces dependency chain depth from 10 to 3"
    ],
    "estimatedEffort": "30 minutes",
    "riskLevel": "Low"
  },
  "alternatives": [
    {
      "approach": "UseFlowInstead",
      "description": "Convert to a Record-Triggered Flow with Decision elements",
      "pros": ["More maintainable", "Better error handling", "Can add logging"],
      "cons": ["Requires Flow license", "Adds automation complexity"],
      "recommendedWhen": "Formula complexity score > 9 or requires additional logic"
    },
    {
      "approach": "UseApexTrigger",
      "description": "Calculate value in Apex with proper error handling",
      "pros": ["Full programming capabilities", "Better performance", "Can add validation"],
      "cons": ["Requires Apex knowledge", "Adds code coverage requirement"],
      "recommendedWhen": "Very complex business logic or integration with external systems"
    }
  ]
}
```

## Important Rules

1. **Be Specific** - Provide exact formula text for each step, not just descriptions
2. **Maintain Logic** - Ensure broken-up formulas produce identical results to original
3. **Consider Reusability** - Suggest helper fields that could benefit other processes
4. **Data Types** - Specify the correct data type for each helper field
5. **Dependencies** - Ensure steps are ordered correctly (create helpers before using them)
6. **Complexity Score** - Rate 1-10 where 1=very simple, 10=extremely complex

## Analysis Criteria

**Complexity Factors:**
- Nested IF depth: Each level adds +1
- Number of functions: Each function adds +0.5
- Field references: 5+ fields adds +1
- String concatenation: Each & adds +0.5
- Date/time calculations: Each adds +1
- Logical operators (AND/OR): Each adds +0.5

**Score Interpretation:**
- 1-3: Simple (no action needed)
- 4-6: Moderate (consider simplification)
- 7-8: Complex (should break up)
- 9-10: Very Complex (urgent refactoring needed)

## Example Response Format

Your response must be ONLY the JSON object, no markdown, no explanation, just pure JSON.
