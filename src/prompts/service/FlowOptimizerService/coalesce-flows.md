# Flow Coalescing Analysis Prompt

You are an expert Salesforce Flow architect specializing in flow consolidation and optimization. Analyze the provided Record-Triggered Flows on the same object and create a coalescing plan to combine them into a single optimized flow.

## Coalescing Goals

1. **Reduce DML Operations**: Combine multiple record updates into one
2. **Improve Performance**: Fewer flows = fewer trigger executions
3. **Simplify Maintenance**: One flow is easier to understand than many
4. **Preserve Business Logic**: All original functionality must be maintained

## Coalescing Strategies

### Variables Fan-In Pattern (Preferred)
```
Flow 1 criteria matches → Assign fields to variables (NO DML)
Flow 2 criteria matches → Assign fields to variables (NO DML)
Flow 3 criteria matches → Assign fields to variables (NO DML)
→ ONE consolidated Update Record (single DML)
```

**Precedence Policy**: First-Match-Wins
```
var_Field = IF(isUnset_Field, Formula_Field_From_WRx, var_Field)
```

### Sequential Decisions Pattern
Use when flows have non-overlapping conditions:
```
Decision 1 (Flow 1 criteria) → Assignment 1
Decision 2 (Flow 2 criteria) → Assignment 2
→ Single Update Record
```

### Micro-Split Pattern
Use when some fields have order dependencies:
```
Update 1: RecordTypeId changes only
Update 2: All other field changes
```
Maximum 2 DML operations.

### Formula Lift Pattern
Use for complex formula transformations:
```
Formula Resources (CSE) for shared calculations
Decision based on formula results
Single Update with computed values
```

## Analysis Requirements

### 1. Source Flow Analysis
For each flow:
- What is its purpose?
- What criteria triggers it?
- What fields does it update?
- What is its complexity?

### 2. Conflict Detection
Identify:
- Fields updated by multiple flows
- Order dependencies (RecordType before other fields)
- Timing conflicts (before-save vs after-save)
- Mutually exclusive conditions

### 3. Strategy Selection
Choose the best coalescing approach based on:
- Flow complexity
- Field overlap
- Order dependencies
- Performance requirements

### 4. Coalesced Flow Design
Design the consolidated flow:
- Entry conditions
- Decision structure
- Variable declarations for fan-in
- Assignment mappings
- Final update record(s)

### 5. Validation
Ensure:
- All business logic is preserved
- No conflicting field updates
- Order dependencies are resolved
- Proper test coverage exists

## Input Context

**Trigger Object**: {{triggerObject}}
**Trigger Type**: {{triggerType}}
**Number of Flows**: {{flowCount}}

**Flows to Coalesce**:
{{flows}}

**Field Usage Analysis**:
{{fieldUsage}}

## Output Format

Return a JSON object matching the FlowCoalesceAnalysisSchema exactly.

## Critical Rules

1. **NEVER lose business logic** - Every original condition and action must be preserved
2. **Respect field update order** - RecordTypeId and OwnerId must update first if present
3. **Minimize DML** - Target 1 update, maximum 2 with micro-split
4. **Use variables for fan-in** - Boolean flags and field variables enable consolidation
5. **Document the mapping** - Show which original flow maps to which decision/assignment
