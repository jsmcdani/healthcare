# Context Correlation and Root Cause Analysis Task

## Objective
Correlate log evidence with metadata changes, system context, and environmental factors to determine root cause and contributing factors.

## Correlation Analysis Framework

### Temporal Correlation
**Recent Changes Analysis:**
- Metadata deployments within 24-48 hours
- Configuration changes and updates
- User permission modifications
- System maintenance or upgrades

**Timing Pattern Analysis:**
- Error occurrence patterns (time of day, frequency)
- Correlation with peak usage periods
- Relationship to scheduled processes
- Connection to external system maintenance

### Environmental Correlation
**System Context Factors:**
- Organization-specific configurations
- Custom code and automation
- Integration architecture patterns
- Data volume and complexity factors

**User Context Factors:**
- User role and permission levels
- Historical user behavior patterns
- Geographic or network considerations
- Device or browser characteristics

### Dependency Correlation
**Internal Dependencies:**
- Related Salesforce components and features
- Workflow and process automation chains
- Data model relationships and constraints
- Permission and sharing model impacts

**External Dependencies:**
- Third-party integrations and APIs
- Network connectivity and infrastructure
- Authentication providers and SSO
- External data sources and feeds

## Root Cause Determination Process

### Primary Cause Identification
1. **Direct Causation**: Immediate trigger or condition causing the failure
2. **Evidence Strength**: Quality and quantity of supporting evidence
3. **Reproducibility**: Likelihood of issue recurring under similar conditions

### Contributing Factor Analysis
1. **Secondary Causes**: Conditions that enabled or amplified the primary cause
2. **Environmental Factors**: System state or configuration that contributed
3. **Process Factors**: Operational or procedural elements involved

### Systemic Issue Assessment
1. **Pattern Recognition**: Whether this represents a broader system issue
2. **Risk Assessment**: Potential for similar issues in related areas
3. **Prevention Opportunities**: Systemic improvements to prevent recurrence

## Correlation Output Requirements

**Root Cause Summary:**
- Primary cause with supporting evidence
- Contributing factors and their relative importance
- Systemic vs. isolated issue determination

**Evidence Correlation:**
- Timeline of related events and changes
- Metadata correlation findings
- Environmental factor impacts
- User and system context connections

**Risk Assessment:**
- Likelihood of recurrence
- Potential impact scope expansion
- Related vulnerability areas
- Prevention complexity assessment

**Recommended Investigation:**
- Additional data points that would strengthen analysis
- Related areas that should be examined
- Proactive monitoring recommendations