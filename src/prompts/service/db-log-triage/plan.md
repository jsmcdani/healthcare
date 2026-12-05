# Database Log Triage Orchestration Plan

## Analysis Strategy Overview

### Phase 1: Initial Assessment and Context Gathering
1. **Quick Scan**: Examine the provided log slice for immediate error indicators
2. **Context Evaluation**: Assess available metadata, execution chain, and concurrent operations
3. **Complexity Determination**: Decide on analysis depth needed (quick/standard/detailed/planning)

### Phase 2: Primary Analysis Selection
Based on initial assessment, choose your analysis approach:

**For Critical/Fatal Errors:**
- Execute immediate severity classification
- Focus on root cause identification
- Prioritize rapid remediation recommendations

**For Performance Issues:**
- Analyze governor limits and resource consumption
- Examine execution patterns and bottlenecks
- Consider metadata changes that might impact performance

**For Integration Failures:**
- Review API call patterns and external dependencies
- Check authentication and permission contexts
- Analyze data transformation and mapping issues

**For Unknown/Complex Issues:**
- Execute comprehensive analysis across multiple tasks
- Gather additional context through metadata correlation
- Request reproduction if insufficient data available

### Phase 3: Multi-Task Coordination
You can execute multiple tasks in parallel or sequence:
- **task_analyze**: Deep log content analysis
- **task_classify**: Severity and impact classification  
- **task_correlate**: Context and metadata correlation
- **task_recommend**: Remediation strategy generation

### Phase 4: Decision Points and Flow Control

**If Analysis is Conclusive:**
- Proceed to final triage result compilation
- Generate confidence score based on evidence strength
- Provide specific remediation steps

**If Analysis Needs More Data:**
- Identify specific missing information
- Request targeted reproduction with additional logging
- Document limitations and assumptions

**If Multiple Issues Detected:**
- Prioritize issues by business impact
- Address primary root cause first
- Document secondary issues for follow-up

### Phase 5: Quality Assurance and Output
- Validate consistency  across all analysis results
- Ensure recommendations are actionable and specific
- Provide confidence metrics and uncertainty indicators
- Format output for appropriate audience (developer/admin/business)

## Execution Guidelines
- Always start with the highest-impact analysis for the given context
- Use execution variants (quick/detailed/planning) based on urgency and available time
- Maintain awareness of organizational context and business impact
- Document your reasoning and decision points for auditability
- Escalate to REQUEST_REPRODUCE when data is genuinely insufficient