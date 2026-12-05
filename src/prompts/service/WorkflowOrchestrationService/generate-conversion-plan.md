# Generate Workflow to Flow Conversion Plan

## Context
Create a comprehensive migration plan for converting Salesforce Workflow Rules to Flows based on complexity analysis and consolidation opportunities.

## Analysis Summary
```
Total Workflows: {{totalWorkflows}}
Objects Affected: {{objectCount}}
Complexity Breakdown:
- Simple: {{simpleCount}} (Before-save candidates)
- Moderate: {{moderateCount}} (After-save required)
- Complex: {{complexCount}} (Multi-flow needed)

Consolidation Opportunities:
- Current: {{totalWorkflows}} workflow rules
- Recommended: {{recommendedFlows}} flows
- Reduction: {{reductionPercent}}%
```

## Migration Strategy Requirements

### Batch Planning
Create migration batches based on:
1. **Risk Level**: Start with low-risk, simple workflows
2. **Business Impact**: Non-critical → Critical
3. **Technical Dependencies**: Independent → Dependent
4. **Testing Complexity**: Simple validation → Complex scenarios

### For Each Batch Define:
- Batch name and number
- Workflows included
- Risk level (LOW/MEDIUM/HIGH)
- Estimated effort (weeks)
- Prerequisites
- Testing approach
- Rollback strategy

### Timeline Considerations
- Planning and setup phase
- Development sprints per batch
- Testing windows
- Production deployment schedule
- Parallel run period
- Decommission timeline

## Risk Assessment
Identify and categorize risks:
- **Technical Risks**: Governor limits, unsupported features, performance
- **Business Risks**: Process disruption, data integrity, user adoption
- **Migration Risks**: Data loss, automation gaps, timing issues

## Output Format
```
Migration Plan:
Phase 1: Planning (2 weeks)
- Detailed analysis
- Environment setup
- Test data preparation

Phase 2: Batch 1 - Simple Field Updates ({{batch1Weeks}} weeks)
- Workflows: [list]
- Risk: LOW
- Approach: Direct conversion to Before-save Flows

Phase 3: Batch 2 - Moderate Complexity ({{batch2Weeks}} weeks)
- Workflows: [list]
- Risk: MEDIUM
- Approach: After-save Flows with decision routing

Phase 4: Batch 3 - Complex Workflows ({{batch3Weeks}} weeks)
- Workflows: [list]
- Risk: HIGH
- Approach: Multi-flow architecture with subflows

Total Duration: {{totalWeeks}} weeks

Critical Success Factors:
1. [Factor 1]
2. [Factor 2]
3. [Factor 3]

Recommended Testing Strategy:
- Unit tests per Flow
- Integration testing per object
- End-to-end business process validation
- Performance benchmarking
```