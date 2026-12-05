# Log Content Analysis Task

## Objective
Perform deep technical analysis of Salesforce debug log content to identify error patterns, performance issues, and system state indicators.

## Analysis Framework

### Error Pattern Recognition
Scan for and categorize these error types:
- **FATAL_ERROR**: System-level failures requiring immediate attention
- **EXCEPTION**: Application logic failures with stack traces
- **LIMIT_EXCEEDED**: Governor limit violations (CPU, heap, SOQL, DML)
- **VALIDATION_ERROR**: Data validation failures and rule violations
- **PERMISSION_ERROR**: Access control and security violations

### Performance Analysis
Examine these performance indicators:
- CPU time consumption patterns
- Heap memory utilization
- SOQL query efficiency and row counts
- DML operation performance
- Callout duration and success rates

### Execution Flow Analysis
Track the sequence of operations:
- User action triggers and entry points
- Class and method execution chains
- Database interaction patterns
- Integration and API call sequences
- Process automation execution (workflows, flows, triggers)

### System State Evaluation
Assess the runtime environment:
- User context and permissions
- Organization limits and current consumption
- Concurrent operations and resource contention
- External system dependencies and connectivity

## Output Requirements
Provide structured analysis results:

**Error Summary:**
- Primary error type and location in log
- Error message and technical details
- Stack trace analysis (if applicable)
- Affected system components

**Performance Metrics:**
- Resource consumption breakdown
- Performance bottlenecks identified
- Governor limit utilization percentages
- Execution time analysis

**Context Factors:**
- User and organization context
- Recent system changes impact
- Concurrent operation effects
- External dependency status

**Technical Evidence:**
- Specific log lines supporting findings
- Code execution patterns observed
- Data access patterns identified
- System response characteristics