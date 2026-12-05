# Severity Classification and Impact Assessment Task

## Objective
Classify the incident severity and assess business/technical impact based on analysis results and organizational context.

## Severity Classification Framework

### Critical (P0) - Immediate Response Required
**Criteria:**
- Complete system unavailability or data corruption
- Security breaches or unauthorized access
- Financial transaction failures
- Regulatory compliance violations

**Business Impact:**
- Service completely unusable
- Revenue directly affected
- Customer-facing functionality broken
- Data integrity compromised

### High (P1) - Urgent Response Required
**Criteria:**
- Major feature functionality broken
- Performance degradation >50%
- Integration failures affecting core processes
- Governor limit violations causing systematic failures

**Business Impact:**
- Core business processes impacted
- Significant user productivity loss
- Customer experience degradation
- Potential revenue impact

### Medium (P2) - Scheduled Response
**Criteria:**
- Minor feature issues or workarounds available
- Performance degradation 10-50%
- Intermittent failures or edge case issues
- Non-critical integration problems

**Business Impact:**
- Limited user impact
- Business processes continue with reduced efficiency
- Customer experience minimally affected
- No immediate revenue impact

### Low (P3) - Planned Response
**Criteria:**
- Cosmetic issues or enhancement requests
- Performance degradation <10%
- Documentation or configuration improvements
- Optimization opportunities

**Business Impact:**
- Minimal or no user impact
- Business processes unaffected
- No customer experience impact
- Potential future benefits from resolution

## Impact Assessment Dimensions

### User Impact
- Number of users affected
- User roles and business criticality
- Geographic or organizational scope
- Time sensitivity of affected processes

### System Impact
- System components affected
- Integration dependencies impacted
- Data consistency implications
- Performance ripple effects

### Business Impact
- Revenue implications
- Customer satisfaction effects
- Regulatory or compliance considerations
- Operational efficiency impacts

## Classification Output
Provide detailed classification results:

**Severity Level:** [Critical/High/Medium/Low]
**Confidence Score:** [0-100%]
**Primary Impact Vector:** [User/System/Business/Security]
**Affected Population:** [Number and roles of impacted users]
**Business Criticality:** [Mission Critical/Important/Standard/Low]
**Estimated Resolution Urgency:** [Immediate/24h/72h/Planned]