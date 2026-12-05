# Complete Recipe Inventory - Organized by Functional Domain

## Total: 70 Unique Recipes

---

## DOMAIN 1: TECHNICAL DEBT & CLEANUP (14 recipes)

| Recipe | What It Does | Key Outputs |
|--------|--------------|-------------|
| debt-summary | Overall debt score | riskScore, brittleFields, orphaned, coupling |
| prioritized-debt | Rank by severity | critical, high, medium, low tiers |
| quick-wins | Low-effort fixes | immediate, thisSprint, backlog |
| orphaned-analysis | Unused components | orphanedFields, orphanedClasses, inactiveFlows |
| coupling-analysis | High coupling | highCouplingFields, dependencies |
| field-risk-analysis | Field-level risks | riskScore, brittleFields |
| formula-analysis | Complex formulas | complexFormulas, nestingDepth |
| risk-cluster-view | Risk clustering | clusters, hotspots |
| action-plan | Remediation roadmap | phases, milestones, dependencies |
| migration-roadmap | WF→Flow migration | migrationOrder, testingPlan |
| hypothesis-analysis | What-if testing | immediateImpacts, runtimeRisks |
| hypothesis-comprehensive | Deep hypothesis | fullAnalysis, recommendations |
| apex-code-quality | Code quality issues | issues, highCoupling, outdatedApi |
| field-rationalize | Field cleanup | recommendations |

**Maps to Capability: TECHNICAL DEBT**

---

## DOMAIN 2: FLOW ANALYSIS & OPTIMIZATION (24 recipes)

| Recipe | What It Does | Key Outputs |
|--------|--------------|-------------|
| flow-summary | Overview stats | totalFlows, byObject, byTriggerType |
| flow-by-object | Flows per object | objectTable, flowCounts |
| flow-coalesce-opportunities | Combine flows | opportunities, potentialDmlSavings |
| flow-optimize | Optimization recs | recommendations, priority |
| flow-paths | Execution paths | paths, deadCode, cyclomaticComplexity |
| flow-simulate | Flow simulation | testCases, coverage |
| flow-analyze-single | Deep single flow | analysis, fieldsRead, fieldsWritten |
| flow-describe | NL description | description |
| flow-compare | Compare two flows | differences, similarities |
| flow-duplicates | Duplicate logic | duplicateGroups, affectedFlows |
| flow-loop-issues | Loop problems | loopOptimization, highSeverity |
| flow-soql-consolidation | SOQL cleanup | potentialQuerySavings |
| flow-unused-vars | Unused variables | unusedItems |
| flow-complexity | Complexity score | complexity, depth |
| flow-active | Active inventory | activeFlows |
| flow-remediate | Auto-fix suggestions | fixes |
| flow-tech-debt | Flow-specific debt | debtItems |
| flow-full-tech-debt-scan | Full debt scan | duplicateLogic, unusedVars, loopIssues, soql |
| health-scan | Bulk health check | worstFlows, issuesByPriority |
| recordtype-portability | RecordType issues | portabilityIssues |
| dependency-map | Flow dependencies | dependencyGraph |
| field-impact | Field in flows | affectedFlows, fieldUsage |
| trigger-order | Trigger sequence | triggerOrder |
| show-help | Help text | helpText |

**Maps to Capability: FLOW OPTIMIZER**

---

## DOMAIN 3: APEX CODE ANALYSIS (8 recipes)

| Recipe | What It Does | Key Outputs |
|--------|--------------|-------------|
| apex-overview | Class/trigger counts | classCount, triggerCount, testCount |
| apex-dependencies | Dependency graph | topCallers, mostCalled, circularDeps |
| apex-class-analysis | Deep class analysis | analysis, callsOut, calledBy, fieldUsage |
| apex-risks | Code quality/risks | issues, highCoupling, outdatedApi, largeClasses |
| apex-trigger-analysis | Trigger analysis | triggersByObject, executionOrder |
| apex-summary | Summary stats | summary |
| apex-code-quality | Code issues | qualityIssues |
| apex-refactor | Refactoring recs | refactoringSuggestions |

**Maps to Capability: APEX ANALYZER**

---

## DOMAIN 4: EXECUTION ORDER (4 recipes)

| Recipe | What It Does | Key Outputs |
|--------|--------------|-------------|
| execution-model | 20-step execution | phases, steps, fieldConflicts, recursionRisks |
| execution-risks | Risk analysis | risks, fieldConflicts, recommendations |
| execution-timeline | Visual timeline | timeline, phases |
| show-help | Help text | helpText |

**Maps to Capability: EXECUTION EXPLORER**

---

## DOMAIN 5: PERMISSIONS & SECURITY (10 recipes)

| Recipe | What It Does | Key Outputs |
|--------|--------------|-------------|
| permissions-exposure | Who can access | profilesWithAccess, exposureCount |
| security-audit | Full security audit | vulnerabilities, recommendations |
| compliance-risk | GDPR/CCPA/HIPAA | sensitiveFields, exposures, categoryBreakdown |
| sharing-analysis | OWD & sharing rules | owdSettings, sharingRules, publicObjects |
| profile-compare | Compare profiles | differences, profile1Only, profile2Only |
| profile-summary | Profile overview | summary, permissions |
| security-fix | Remediation | fixes, steps |
| inactive-users | Inactive users | inactiveUsers, referenceCount |
| user-cleanup-plan | User cleanup | cleanupPlan, validation, rollback |
| show-help | Help text | helpText |

**Maps to Capability: DATA PROTECTION**

---

## DOMAIN 6: IMPACT ANALYSIS (7 recipes)

| Recipe | What It Does | Key Outputs |
|--------|--------------|-------------|
| blast-radius | Change impact | riskLevel, affectedComponents, dependencies |
| field-impact-graph | Field dependencies | graph, riskScore, byType |
| impact-analysis | General impact | impacts, recommendations |
| object-automation | All automation on object | workflows, flows, validationRules |
| metadata-changes | Change tracking | changes, byType, highRisk |
| change-history | Historical changes | history |
| label-mismatch | API vs label | mismatches |

**Maps to Capability: CHANGE IMPACT**

---

## DOMAIN 7: SYSTEM INVENTORY (7 recipes)

| Recipe | What It Does | Key Outputs |
|--------|--------------|-------------|
| full-inventory | Complete catalog | objects, fields, automation, profiles, apex |
| object-inventory | Object-level | objects, fieldCounts |
| field-inventory | Field-level | fields, byObject, byType |
| data-model-analysis | Relationships | relationships, hubObjects |
| object-compare | Compare objects | differences |
| connected-apps | Integrations | connectedApps |
| system-status | System health | status, services |

**Maps to Capability: SYSTEM LANDSCAPE**

---

## DOMAIN 8: AUTOMATION OVERVIEW (4 recipes)

| Recipe | What It Does | Key Outputs |
|--------|--------------|-------------|
| automation-summary | All automation | byType, byObject, totals |
| workflow-summary | Workflow rules | workflows, byObject |
| validation-rules-summary | Validation rules | validationRules, active, inactive |
| llm-reasoning | LLM analysis | reasoning |

**Maps to Capability: AUTOMATION TOPOLOGY**

---

## DOMAIN 9: MULESOFT (2 recipes)

| Recipe | What It Does | Key Outputs |
|--------|--------------|-------------|
| mule-credentials | MuleSoft creds | credentials |
| mule-services | Service discovery | services, apis |

**Maps to Capability: INTEGRATIONS**

---

## CAPABILITY MAPPING SUMMARY

| Capability | Recipe Count | Key Question |
|------------|--------------|--------------|
| Technical Debt | 14 | What should we clean up? |
| Flow Optimizer | 24 | How can we improve flows? |
| Apex Analyzer | 8 | What's in our Apex code? |
| Execution Explorer | 4 | What runs when a record saves? |
| Data Protection | 10 | How is data protected? |
| Change Impact | 7 | What's affected if we change this? |
| System Landscape | 7 | What exists in this org? |
| Automation Topology | 4 | How do automations interact? |
| Integrations | 2 | What external connections exist? |

**TOTAL: 70 recipes across 9 capabilities**

---

## TWO TECHNICAL DEBT SOURCES (CRITICAL)

### Source 1: Dashboard (tech-debt-dashboard.html)
- Code Quality tab
- Unused Metadata tab
- Automation Complexity tab
- Governor Limits tab

### Source 2: Haven Layer (tech-debt-alpine.html)
- Brittle Fields
- Field Sprawl
- Orphaned Components
- Complex Formulas
- High Coupling

**DECISION NEEDED: Merge or keep separate?**
