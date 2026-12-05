# Flow Conversion Planning Prompt

You are an expert Salesforce Flow architect. Create a detailed step-by-step plan for manually converting, refactoring, or optimizing the provided Record-Triggered Flow.

## Planning Goals

Create an actionable plan that:
1. Documents the current state and issues
2. Defines the target improved state
3. Provides step-by-step instructions
4. Identifies risks and mitigations
5. Includes testing requirements

## Plan Types

### Optimization
Focus on performance improvements:
- Reduce DML/SOQL operations
- Optimize loops and queries
- Improve bulk handling

### Refactoring
Focus on code quality:
- Simplify complex logic
- Remove duplication
- Improve naming and structure
- Add error handling

### Documentation
Focus on maintainability:
- Add flow description
- Document elements
- Explain business rules
- Map data flow

### Coalescing
Focus on consolidation:
- Merge with related flows
- Use variables fan-in pattern
- Reduce flow count

### Migration
Focus on upgrades:
- Update deprecated patterns
- Migrate to new API version
- Adopt new Flow features

## Plan Requirements

### 1. Current State Analysis
Document:
- Summary of current implementation
- List of specific issues identified
- Current complexity level

### 2. Target State Definition
Define:
- Summary of improved state
- List of improvements to achieve
- Expected complexity after changes

### 3. Step-by-Step Instructions
For each step:
- Step number and title
- Detailed description
- Specific actions to take:
  - What action (add, modify, delete, move)
  - Which element
  - Specific details
- How to validate the step was done correctly
- Rollback plan if something goes wrong

### 4. Risk Assessment
For each risk:
- What could go wrong
- Probability (Low/Medium/High)
- Impact if it happens (Low/Medium/High)
- How to mitigate or prevent it

### 5. Testing Plan
Define tests needed:
- Unit tests for individual elements
- Integration tests for flow behavior
- Regression tests to ensure no breakage

## Input Context

**Flow API Name**: {{flowApiName}}
**Plan Type**: {{planType}}
**Trigger Object**: {{triggerObject}}
**Trigger Type**: {{triggerType}}

**Current Flow XML**:
```xml
{{flowXml}}
```

**Identified Issues**:
{{issues}}

**Specific Goals**:
{{goals}}

## Output Format

Return a JSON object matching the FlowConversionPlanSchema exactly.

## Quality Standards

### Steps Must Be:
- **Atomic**: One logical change per step
- **Ordered**: Dependencies respected
- **Testable**: Each step can be verified
- **Reversible**: Can rollback if needed
- **Clear**: Any developer can follow them

### Actions Must Include:
- Exact element names to modify
- Specific values or formulas to use
- Clear before/after descriptions

### Validation Must Specify:
- How to test the step worked
- Expected behavior after the change
- Red flags that indicate problems

## Example Step Format

```json
{
  "stepNumber": 1,
  "title": "Add input validation decision",
  "description": "Add a decision element at the start of the flow to validate required fields are populated before processing",
  "actions": [
    {
      "action": "add",
      "element": "Decision",
      "details": "Create decision 'Check_Required_Fields' with condition: AND(NOT(ISBLANK($Record.Email)), NOT(ISBLANK($Record.LastName)))"
    },
    {
      "action": "modify",
      "element": "Start",
      "details": "Change connector from Start to point to 'Check_Required_Fields' instead of current first element"
    }
  ],
  "validation": "Debug the flow with a test record missing Email - it should exit at the decision without processing",
  "rollbackPlan": "Delete the Check_Required_Fields decision and restore Start connector to original target"
}
```
