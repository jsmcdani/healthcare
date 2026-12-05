# Capability UI V1 - Complete Functionality Mapping

This document maps ALL existing functionality discovered through deep analysis of:
- 8 specialized apps with 96 intents
- 100+ step definitions in the execution system
- **94 recipes** (complete list below)
- 9 HTML views with their tabs/sections
- Recipe-based execution patterns

---

## COMPLETE RECIPE INVENTORY (94 Recipes)

### App-Specific Recipes (50)

#### Apex Analyzer (5)
| Recipe | Functionality |
|--------|---------------|
| apex-overview | Class/trigger counts, API versions, test classes |
| apex-dependencies | Class dependency graph, circular deps, top callers |
| apex-class-analysis | Deep LLM analysis of single class |
| apex-risks | Code quality issues, high coupling, outdated API |
| apex-trigger-analysis | Trigger order by object/operation |

#### Execution Explorer (4)
| Recipe | Functionality |
|--------|---------------|
| execution-model | 12-phase Salesforce execution order |
| execution-risks | Recursion loops, field conflicts, order-of-execution issues |
| execution-timeline | Visual timeline of automations |
| show-help | Help text for execution explorer |

#### Flow Optimizer (24)
| Recipe | Functionality |
|--------|---------------|
| flow-summary | Overview stats for record-triggered flows |
| flow-by-object | Flows grouped by object |
| flow-coalesce-opportunities | Identify flows that can be combined |
| flow-tech-debt | Technical debt in flows |
| flow-full-tech-debt-scan | Duplicate logic, unused vars, loops, SOQL |
| health-scan | Bulk health check with prioritized issues |
| flow-optimize | Optimization recommendations |
| flow-paths | Execution path analysis |
| flow-simulate | Simulation of flow execution |
| flow-analyze-single | Deep analysis of one flow |
| flow-describe | Natural language flow description |
| flow-compare | Compare two flows |
| flow-duplicates | Find duplicate flow logic |
| flow-loop-issues | Loop optimization opportunities |
| flow-soql-consolidation | SOQL query consolidation |
| flow-unused-vars | Unused variables cleanup |
| flow-complexity | Complexity analysis |
| flow-active | Active flow inventory |
| flow-remediate | Auto-remediation suggestions |
| recordtype-portability | RecordTypeId portability issues |
| dependency-map | Flow dependency visualization |
| field-impact | Field impact within flows |
| trigger-order | Trigger execution order |
| show-help | Help text |

#### Technical Debt (14)
| Recipe | Functionality |
|--------|---------------|
| debt-summary | Overall debt score and summary |
| prioritized-debt | Prioritized debt items |
| quick-wins | Easy cleanup opportunities |
| orphaned-analysis | Unused/orphaned components |
| coupling-analysis | High coupling analysis |
| field-risk-analysis | Field-level risks |
| formula-analysis | Complex formulas |
| hypothesis-analysis | Impact hypothesis testing |
| blast-radius | Change impact radius |
| action-plan | Cleanup action plan |
| migration-roadmap | Migration planning |
| risk-cluster-view | Risk clustering |
| apex-code-quality | Apex code quality |
| show-help | Help text |

#### MuleSoft (2)
| Recipe | Functionality |
|--------|---------------|
| mule-credentials | MuleSoft credentials |
| mule-services | MuleSoft service discovery |

### Global Recipes (44)

#### Security & Permissions (8)
| Recipe | Functionality |
|--------|---------------|
| permissions-exposure | Who has access to field/object |
| security-audit | Comprehensive security analysis |
| compliance-risk | GDPR/CCPA/HIPAA compliance |
| sharing-analysis | OWD and sharing rules |
| profile-compare | Compare two profiles |
| profile-summary | Profile overview |
| security-fix | Security remediation |
| inactive-users | Inactive user detection |

#### User & Admin Operations (3)
| Recipe | Functionality |
|--------|---------------|
| user-cleanup-plan | Inactive user infrastructure cleanup |
| system-status | System health check |
| show-help | Global help |

#### Data Model & Inventory (7)
| Recipe | Functionality |
|--------|---------------|
| full-inventory | Complete metadata catalog |
| object-inventory | Object-level inventory |
| field-inventory | Field-level inventory |
| data-model-analysis | Object relationships |
| object-compare | Compare two objects |
| field-rationalize | Field cleanup recommendations |
| connected-apps | Connected app discovery |

#### Analysis & Impact (10)
| Recipe | Functionality |
|--------|---------------|
| blast-radius | Change impact analysis |
| field-impact-graph | Field dependency graph |
| impact-analysis | General impact analysis |
| object-automation | All automation on object |
| automation-summary | Automation overview |
| label-mismatch | API vs label mismatches |
| metadata-search | Search metadata |
| metadata-changes | Change tracking |
| change-history | Historical changes |
| llm-reasoning | LLM-powered reasoning |

#### Technical Debt (Global) (7)
| Recipe | Functionality |
|--------|---------------|
| debt-summary | Global debt summary |
| prioritized-debt | Prioritized items |
| quick-wins | Easy fixes |
| orphaned-analysis | Orphaned components |
| coupling-analysis | Coupling analysis |
| field-risk-analysis | Field risks |
| risk-cluster-view | Risk clusters |

#### Apex (Global) (3)
| Recipe | Functionality |
|--------|---------------|
| apex-summary | Apex overview |
| apex-code-quality | Code quality |
| apex-refactor | Refactoring suggestions |

#### Validation & Workflows (2)
| Recipe | Functionality |
|--------|---------------|
| validation-rules-summary | Validation rule overview |
| workflow-summary | Workflow rule overview |

#### Hypothesis & Planning (4)
| Recipe | Functionality |
|--------|---------------|
| hypothesis-analysis | Test change hypothesis |
| hypothesis-comprehensive | Deep hypothesis testing |
| action-plan | Action planning |
| migration-roadmap | Migration planning |

---

## INVENTORY: What Exists Today

### 1. Specialized Apps (from intents.json files)

| App | Intents | Key Commands/Patterns |
|-----|---------|----------------------|
| **technical-debt** | 14 | `/debt`, `/orphaned`, `/coupling`, `/quick-wins`, `/brittle`, `/field-sprawl`, `/migration`, `/hypothesis` |
| **flow-optimizer** | 26 | `/summary`, `/coalesce`, `/recordtype`, `/duplicates`, `/loops`, `/soql`, `/unused`, `/paths`, `/simulate`, `/health-scan`, `/field-impact`, `/trigger-order`, `/compare`, `/deps`, `/full-scan`, `/optimize` |
| **apex-analyzer** | 7 | `/apex`, `/apex-overview`, `/apex-deps`, `/apex-triggers`, `/apex-risks`, `/apex-class` |
| **execution-explorer** | 11 | `/execution`, `/exec-model`, `/exec-risks`, `/exec-compare`, `/exec-downstream`, `/recursion`, `/phase`, `/field-conflicts` |
| **permissions** | 11 | `/permissions`, `/exposure`, `/who-can-see`, `/permission-summary`, `/profile-analysis`, `/ps-consolidation`, `/security-audit` |
| **labels** | 7 | `/labels`, `/label-mismatch`, `/field-inventory`, `/field-labels` |
| **workflows** | 12 | `/workflows`, `/workflow-scan`, `/workflow-to-flow`, `/workflow-impact` |
| **mulesoft** | 8 | `/mulesoft`, `/integrations`, `/api-discovery` |

**Total: 96 intents across 8 apps**

### 2. HTML Views & Their Functionality

#### A. index.html (Main Dashboard) - 11 Tabs
| Tab | Content | Key Actions |
|-----|---------|-------------|
| Dashboard | Overview stats, health indicators | Quick navigation |
| Business Services | 5 sub-services via iframe | Load specific service |
| Metadata Analytics | Persona-driven (Architect/Admin/Dev), NL queries | Org pulse, quick actions, alerts |
| Administration | Claude Admin Agent chat | LLM-powered admin ops |
| Development | Dev tools | - |
| Impact Analysis | Field/object impact | Target search |
| Metadata Changes | Change tracking | Historical view |
| Technical Debt | Link to dashboard | - |
| Flow Optimizer | Link to page | - |
| Execution Explorer | Link to page | - |
| Code Analyzer | Link to page | - |

#### B. technical-debt-dashboard.html - 5 Tabs
| Tab | Section | Data Displayed |
|-----|---------|----------------|
| Overview | Summary stats | Risk score, total issues, top risks |
| Code Quality | Apex issues | Complexity, god classes, test coverage |
| Unused Metadata | Stale components | Unused fields, old workflows, inactive users |
| Automation Complexity | Flow/trigger analysis | Complex automations, recursion risks |
| Governor Limits | Limit risks | SOQL, DML, heap usage patterns |

#### C. technical-debt-alpine.html (Haven Layer) - 5 Categories
| Category | What It Analyzes |
|----------|------------------|
| Brittle Fields | High-coupling fields (many dependencies) |
| Field Sprawl | Underutilized objects with many fields |
| Orphaned | Components with no references |
| Complex Formulas | Long/nested formula fields |
| High Coupling | Classes with excessive dependencies |

**NOTE: These are TWO separate Technical Debt sources that need integration discussion**

#### D. execution-explorer.html - Accordion Structure
| Section | Content |
|---------|---------|
| Phase Accordion | 12-phase Salesforce execution order |
| Field Conflicts | Fields touched by multiple automations |
| DML Operations | Record creates/updates per phase |
| Execution Timeline | Visual timeline of automations |

#### E. apex-analyzer.html - 5 Tabs
| Tab | Functionality |
|-----|---------------|
| Overview | Class count, trigger count, test count, objects with triggers |
| Dependencies | Class dependency graph, circular deps, top callers |
| Trigger Order | By object, by operation, execution sequence |
| Risks & Quality | Code issues, high coupling, outdated API, large classes |
| Class Analysis | LLM deep analysis of selected class |

#### F. flow-optimizer.html - Dashboard + Modals
| Section | Content |
|---------|---------|
| Stats Row | Total flows, before-save, after-save, RecordType issues, coalesce opps |
| Object Table | Flows grouped by object |
| Flow Details Panel | Individual flow metadata |
| Chat Assistant | 15+ slash commands |
| Modals | Flow analysis, path analysis, simulation, debugger |

#### G. change-impact.html - 4-Phase Workflow
| Phase | UI Element |
|-------|------------|
| 1. Select Capability | Breadcrumb shows Change Impact |
| 2. Select Target | Search box with typeahead |
| 3. Review Results | Blast radius, impacted table, recommendations |
| 4. Take Action | Export, share, graph exploration |

#### H. permission-analysis-ui.html - 9 Tabs
| Tab | Functionality |
|-----|---------------|
| Overview | AccessRefactor summary, key metrics |
| Profile Membership | Users per profile distribution |
| Outliers | Users with unusual permissions |
| Consolidation | Profile merge recommendations |
| PS Bricks | Permission Set building blocks |
| PSG Recommendations | Permission Set Group strategies |
| Migration Plans | Step-by-step migration paths |
| Security Audit | AI-powered security analysis |
| Compliance Fields | Sensitive field exposure analysis |

#### I. org-landing.html
| Section | Content |
|---------|---------|
| Org Card | Name, status, metadata counts |
| Actions | Enter Platform button |

### 3. Recipe Execution System (100+ Steps)

#### Step Categories
| Category | Examples | Purpose |
|----------|----------|---------|
| `haven/*` | haven/queryHavenGraph, haven/getHighCouplingFields | Zero-latency graph queries |
| `compute/*` | compute/aggregateDebt, compute/analyzePatterns | Data processing |
| `analysis/*` | analysis/classifyEntities, analysis/calculateScore | Metadata analysis |
| `flowOptimizer/*` | flowOptimizer/getSummary, flowOptimizer/getCoalesce | Flow-specific analysis |
| `flowAnalyzer/*` | flowAnalyzer/extractConditions, flowAnalyzer/findUnreachable | Deep flow analysis |
| `llm/*` | llm/analyzeWithSchema, llm/generateRecommendations | AI-powered analysis |
| `format/*` | format/prepareForUI, format/buildTable | UI rendering |

### 4. UI Configuration Patterns (from recipes)

| uiConfig Type | Usage | Example Recipe |
|---------------|-------|----------------|
| score-gauge | Health/risk scores | debt-summary |
| stats-grid | Key metrics display | apex-overview |
| counter-grid | Count-based metrics | flow-optimize |
| table | Tabular data | apex-risks |
| execution-timeline | Phased execution view | execution-model |
| alert-list | Warning/issue lists | apex-risks |
| collapsible | Expandable sections | execution-model |

---

## HOW IT ALL WORKS TOGETHER

### Recipe Execution Flow
```
User Input (NL or Command)
    ↓
Intent Detection (4 tiers: Command → Pattern → Semantic → LLM)
    ↓
Recipe Selection (from intents.json mapping)
    ↓
Recipe Execution (StepRunner → steps.json → Haven/Compute/LLM)
    ↓
UI Config Rendering (uiConfig sections)
    ↓
Suggestions for Next Actions
```

### Recipe Chaining Example
```
User: "/debt"
    ↓
Intent: "technical-debt:summary"
    ↓
Recipe: debt-summary.recipe.json
    Steps:
    1. haven/queryHavenGraph → Get brittle fields
    2. haven/queryHavenGraph → Get orphaned components
    3. haven/queryHavenGraph → Get high coupling
    4. compute/aggregateDebt → Calculate scores
    5. llm/analyzeWithSchema → Generate recommendations
    ↓
Output:
    - data: { riskScore, brittleFields, orphaned, coupling, recommendations }
    - uiConfig: { score-gauge, stats-grid, table, alert-list }
    - suggestions: [ "Show quick wins", "Run hypothesis analysis" ]
```

### UI Configuration Types Used Across Recipes
| uiConfig Type | Count | Usage |
|---------------|-------|-------|
| stats-grid | 25+ | Key metrics display |
| table | 40+ | Tabular data |
| counter | 15+ | Single number display |
| score-gauge | 10+ | Risk/health scores |
| alert-list | 12+ | Warning/issue lists |
| chart (pie/bar/network) | 8+ | Visualizations |
| accordion/collapsible | 6+ | Expandable sections |
| execution-timeline | 2 | Phase-based timeline |
| list | 20+ | Bullet/numbered lists |
| cards | 8+ | Card-based display |

---

## PROPOSED CAPABILITY GROUPINGS

Based on the COMPLETE functionality analysis (94 recipes, 96 intents, 9 HTML views), here are the proposed capability groupings:

### Option A: Question-Based Grouping (6 Core + 3 Advanced)

| Capability | Question | Existing Sources |
|------------|----------|------------------|
| **System Landscape** | What exists in this org? | org-landing, metadata-analytics pulse |
| **Automation Topology** | How do automations interact? | execution-explorer, flow-optimizer |
| **Change Impact** | If I change this, what's affected? | change-impact, impact-analysis |
| **Risk & Fragility** | Where is this likely to fail? | technical-debt-alpine (Haven Layer) |
| **Technical Debt** | What should we clean up? | technical-debt-dashboard (5 tabs) |
| **Data Protection** | How is data classified and protected? | permission-analysis-ui (9 tabs) |
| *Execution Explorer (Advanced)* | What runs when a record saves? | execution-explorer |
| *Flow Optimizer (Advanced)* | How can I improve my flows? | flow-optimizer |
| *Apex Analyzer (Advanced)* | What's in my Apex code? | apex-analyzer |

### Option B: Functional Domain Grouping (7 Domains)

| Domain | Contains | Target Users |
|--------|----------|--------------|
| **Health Overview** | System landscape, metadata pulse, quick stats | All |
| **Automation Analysis** | Execution explorer, flow optimizer, trigger order | Architects, Developers |
| **Code Analysis** | Apex analyzer, code quality, dependencies | Developers |
| **Technical Debt** | Both TD sources merged into unified view | Architects, Admins |
| **Security & Permissions** | AccessRefactor, security audit, compliance | Security, Admins |
| **Impact Analysis** | Change impact, blast radius, recommendations | All |
| **Metadata Operations** | Labels, workflows, integrations | Admins |

### Option C: Persona-Based Grouping (3 Personas)

| Persona | Primary Capabilities | Key Questions |
|---------|---------------------|---------------|
| **Architect** | Technical Debt, Risk, Execution Model, Impact | "Where are the risks?", "What's the blast radius?" |
| **Admin** | Permissions, Labels, Workflows, Cleanup | "Who can see what?", "What's unused?" |
| **Developer** | Apex Analyzer, Flow Optimizer, Execution | "What runs when?", "How do I fix this?" |

---

## DETAILED CAPABILITY-TO-RECIPE MAPPING

### 1. SYSTEM LANDSCAPE (What exists?)
**Recipes:** 7
| Recipe | Purpose |
|--------|---------|
| full-inventory | Complete metadata catalog |
| object-inventory | Object-level inventory |
| field-inventory | Field-level inventory |
| data-model-analysis | Object relationships |
| connected-apps | Integration points |
| automation-summary | Automation overview |
| system-status | System health |

**HTML Sources:** org-landing.html, index.html (dashboard)

---

### 2. AUTOMATION TOPOLOGY (How do automations interact?)
**Recipes:** 8
| Recipe | Purpose |
|--------|---------|
| execution-model | 12-phase execution order |
| execution-risks | Recursion, conflicts |
| execution-timeline | Visual timeline |
| object-automation | All automation on object |
| trigger-order | Trigger sequence |
| workflow-summary | Workflow overview |
| validation-rules-summary | Validation overview |
| automation-summary | Combined view |

**HTML Sources:** execution-explorer.html

---

### 3. CHANGE IMPACT (What's affected?)
**Recipes:** 7
| Recipe | Purpose |
|--------|---------|
| blast-radius | Impact radius analysis |
| field-impact-graph | Field dependency graph |
| impact-analysis | General impact |
| hypothesis-analysis | Test change hypothesis |
| hypothesis-comprehensive | Deep hypothesis |
| metadata-changes | Change tracking |
| change-history | Historical changes |

**HTML Sources:** change-impact.html

---

### 4. RISK & FRAGILITY (Where will it fail?) - Haven Layer
**Recipes:** 8
| Recipe | Purpose |
|--------|---------|
| coupling-analysis | High coupling analysis |
| field-risk-analysis | Field-level risks |
| formula-analysis | Complex formulas |
| risk-cluster-view | Risk clustering |
| execution-risks | Execution conflicts |
| compliance-risk | Compliance exposure |
| security-audit | Security vulnerabilities |
| health-scan | Flow health issues |

**HTML Sources:** technical-debt-alpine.html (Haven Layer categories)

---

### 5. TECHNICAL DEBT (What to clean up?) - Dashboard
**Recipes:** 12
| Recipe | Purpose |
|--------|---------|
| debt-summary | Overall debt score |
| prioritized-debt | Prioritized items |
| quick-wins | Easy cleanup |
| orphaned-analysis | Orphaned components |
| apex-code-quality | Code quality |
| flow-tech-debt | Flow debt |
| flow-full-tech-debt-scan | Comprehensive flow scan |
| inactive-users | Stale users |
| user-cleanup-plan | User cleanup |
| action-plan | Action planning |
| migration-roadmap | Migration steps |
| field-rationalize | Field cleanup |

**HTML Sources:** technical-debt-dashboard.html (5 tabs)

---

### 6. DATA PROTECTION (How is data classified?)
**Recipes:** 10
| Recipe | Purpose |
|--------|---------|
| permissions-exposure | Field/object access |
| security-audit | Comprehensive audit |
| compliance-risk | GDPR/CCPA/HIPAA |
| sharing-analysis | OWD and sharing |
| profile-compare | Profile comparison |
| profile-summary | Profile overview |
| security-fix | Remediation |
| inactive-users | Stale access |
| user-cleanup-plan | Access cleanup |
| label-mismatch | API/label mismatches |

**HTML Sources:** permission-analysis-ui.html (9 tabs)

---

### 7. FLOW OPTIMIZER (Advanced)
**Recipes:** 24
| Recipe | Purpose |
|--------|---------|
| flow-summary | Overview stats |
| flow-by-object | By object grouping |
| flow-coalesce-opportunities | Coalescing |
| flow-optimize | Optimization |
| flow-paths | Path analysis |
| flow-simulate | Simulation |
| flow-analyze-single | Single flow analysis |
| flow-describe | NL description |
| flow-compare | Comparison |
| flow-duplicates | Duplicate logic |
| flow-loop-issues | Loop optimization |
| flow-soql-consolidation | SOQL consolidation |
| flow-unused-vars | Unused variables |
| flow-complexity | Complexity |
| flow-active | Active inventory |
| flow-remediate | Auto-remediation |
| recordtype-portability | RecordType issues |
| dependency-map | Dependencies |
| field-impact | Field impact |
| trigger-order | Trigger order |
| health-scan | Health scan |
| flow-tech-debt | Tech debt |
| flow-full-tech-debt-scan | Full scan |
| show-help | Help |

**HTML Sources:** flow-optimizer.html (dashboard + modals + 15+ commands)

---

### 8. APEX ANALYZER (Advanced)
**Recipes:** 8
| Recipe | Purpose |
|--------|---------|
| apex-overview | Overview stats |
| apex-dependencies | Dependency graph |
| apex-class-analysis | Deep class analysis |
| apex-risks | Code risks |
| apex-trigger-analysis | Trigger analysis |
| apex-summary | Summary |
| apex-code-quality | Code quality |
| apex-refactor | Refactoring |

**HTML Sources:** apex-analyzer.html (5 tabs)

---

### 9. EXECUTION EXPLORER (Advanced)
**Recipes:** 4
| Recipe | Purpose |
|--------|---------|
| execution-model | 12-phase model |
| execution-risks | Conflict analysis |
| execution-timeline | Timeline view |
| show-help | Help |

**HTML Sources:** execution-explorer.html

---

## TECHNICAL DEBT INTEGRATION - CRITICAL DECISION NEEDED

There are TWO separate Technical Debt data sources:

### Source 1: technical-debt-dashboard.html (5 Tabs)
- Overview (risk scores)
- Code Quality (Apex issues)
- Unused Metadata (stale components)
- Automation Complexity (flow/trigger analysis)
- Governor Limits (runtime risks)

### Source 2: technical-debt-alpine.html (Haven Layer)
- Brittle Fields (high coupling)
- Field Sprawl (object overload)
- Orphaned (no references)
- Complex Formulas (formula depth)
- High Coupling (class dependencies)

### Integration Options

| Option | Description | Pros | Cons |
|--------|-------------|------|------|
| **A) Two Capabilities** | Keep as separate: "Technical Debt" + "Risk & Fragility" | Clear separation, simpler views | Requires two clicks to get full picture |
| **B) Unified 10-Tab View** | Merge all into one view with 10 tabs | Complete in one place | May be overwhelming |
| **C) Layered View** | Single view with two sections: "Operational Debt" + "Structural Risk" | Organized, comprehensive | More complex UI |
| **D) Hybrid** | Main TD view with "Deep Analysis" sub-section for Haven data | Primary + advanced | Hides Haven capabilities |

---

## TARGET SELECTION ANALYSIS

### Capabilities Requiring Target Selection

| Capability | Target Type | Examples |
|------------|-------------|----------|
| Change Impact | Field, Object, Class, Flow | `Account.OwnerId`, `Opportunity`, `AccountTrigger` |
| Execution Explorer | Object | `Lead`, `Opportunity`, `Case` |
| Flow Optimizer | Object or Flow | `Lead`, `My_Lead_Flow` |
| Apex Analyzer | Class or Trigger | `AccountService`, `LeadTrigger` |

### Capabilities Without Target Selection

| Capability | Scope | Notes |
|------------|-------|-------|
| System Landscape | Entire org | Overview mode |
| Technical Debt | Entire org | Can drill into specific items |
| Risk & Fragility | Entire org | Pre-computed Haven data |
| Data Protection | Entire org | Can filter by profile/permission set |

---

## API VERIFICATION NEEDED

These APIs need verification before implementation:

| API Endpoint | Used By | Status |
|--------------|---------|--------|
| `/api/analytics/recipe/{recipeId}` | All recipe-based views | EXISTS |
| `/api/technical-debt/summary` | TD Dashboard | VERIFY |
| `/api/technical-debt/analyze` | TD Dashboard | VERIFY |
| `/api/execution/model` | Execution Explorer | VERIFY |
| `/api/flows/record-triggered` | Flow Optimizer | VERIFY |
| `/api/apex/overview` | Apex Analyzer | VERIFY |
| `/api/impact/field` | Change Impact | VERIFY |
| `/api/metadata/inventory` | System Landscape | VERIFY |
| `/api/permissions/summary` | Data Protection | VERIFY |
| `/api/org/context` | All views | EXISTS |
| `/api/org/summary` | Capability Gallery | EXISTS |

---

## DISCUSSION QUESTIONS FOR USER

1. **Technical Debt Integration**: Which option (A/B/C/D) for combining the two TD sources?

2. **Capability Grouping**: Prefer Option A (Question-Based), B (Functional Domain), or C (Persona-Based)?

3. **Advanced vs Core**: Should Execution Explorer, Flow Optimizer, and Apex Analyzer be:
   - Hidden behind a toggle (current design)
   - Shown as equals with core capabilities
   - Accessed only from related core capabilities

4. **Target Selection Phase**: For capabilities requiring targets, should we:
   - Show search immediately
   - Show recent/suggested targets first
   - Show quick action buttons for common queries

5. **Left Rail Content**: What should persist in the left rail across all views?
   - Metadata summary stats
   - Saved analyses
   - Quick capability switcher
   - All of the above

6. **Session Objective Banner**: Keep the 4-phase stepper for:
   - All capabilities
   - Only target-requiring capabilities
   - None (simplify UI)

---

## IMPLEMENTATION PRIORITY (Suggested)

### Phase 1: Core Framework
1. SPA shell with navigation
2. Capability Gallery (entry point)
3. Left rail with org context

### Phase 2: Non-Target Capabilities
4. System Landscape view
5. Technical Debt view (unified)
6. Data Protection view

### Phase 3: Target-Based Capabilities
7. Change Impact view
8. Execution Explorer view
9. Flow Optimizer view
10. Apex Analyzer view

### Phase 4: Polish
11. Saved analyses
12. Export/share functionality
13. Graph exploration integration

---

## SUMMARY: COMPLETE PLATFORM FUNCTIONALITY

### By The Numbers
| Category | Count |
|----------|-------|
| Specialized Apps | 8 |
| Total Intents | 96 |
| Total Recipes | 94 |
| Step Definitions | 100+ |
| HTML Views | 9 |
| UI Config Types | 10 |

### Functional Domains Discovered
1. **System Landscape** - 7 recipes, inventory & overview
2. **Automation Topology** - 8 recipes, execution order & triggers
3. **Change Impact** - 7 recipes, blast radius & hypothesis
4. **Risk & Fragility** - 8 recipes, Haven Layer structural risks
5. **Technical Debt** - 12 recipes, cleanup & action plans
6. **Data Protection** - 10 recipes, permissions & compliance
7. **Flow Optimizer** - 24 recipes, flow-specific deep analysis
8. **Apex Analyzer** - 8 recipes, code analysis
9. **Execution Explorer** - 4 recipes, 12-phase model

### Key Architectural Patterns

#### 1. Haven Layer (Zero-Latency Analytics)
```
Traditional: User Query → API Call → Salesforce → Response (2-5 seconds)
Haven Layer: User Query → Local Graph Query → Response (50-200ms)
```
- Pre-computed metadata in ArangoDB graph database
- Two tiers: Haven (always loaded) vs Lazy Load (on-demand)
- Use cases: Impact analysis, dependency visualization, org complexity
- 0 API calls for queries - unlimited local query capacity

#### 2. Recipe Execution Pipeline
```
User Input → Intent Detection → Recipe Selection → Step Execution → UI Rendering
```
- **Recipes** are declarative JSON configs chaining steps
- **Steps** execute in sequence or parallel with dependencies
- **Steps can call**: haven/query, compute/*, analysis/*, llm/*, format/*
- **Output includes**: data + uiConfig + suggestions for next actions

#### 3. Intent Detection (4 Tiers)
```
Tier 1: Command Detection (/debt, /flow, /apex)
    ↓ (if no match)
Tier 2: Pattern Matching (regex on NL input)
    ↓ (if no match)
Tier 3: Semantic Classification (keyword scoring)
    ↓ (if no match)
Tier 4: LLM-based Detection (Claude with Structured Outputs)
```

#### 4. Session Objective Pattern
```
Phase 1: Select Capability → "What question am I asking?"
Phase 2: Select Target → "About what specific metadata?"
Phase 3: Review Results → "What did we find?"
Phase 4: Take Action → "Export, share, or explore further"
```
- Workflow stepper shows current phase
- Breadcrumbs show WHERE (org → capability → target)
- Context strip persists across views

#### 5. UI Configuration System
Recipes define UI through `uiConfig` sections:
- `stats-grid` - Key metrics display
- `table` - Tabular data with columns
- `score-gauge` - Risk/health scores
- `alert-list` - Warning/issue lists
- `execution-timeline` - Phase-based timeline
- `graph` - Cytoscape dependency visualization
- `accordion` - Expandable sections
- `analysis-card` - LLM-generated analysis text

### Critical Decisions Needed From User
1. Technical Debt integration (two sources)
2. Capability grouping approach (Question/Domain/Persona)
3. Advanced capabilities visibility (hidden toggle vs. equals)
4. Target selection phase design
5. Left rail content persistence
6. Session Objective stepper scope

---

*Document created after comprehensive analysis of:*
- *All 8 app intents.json files*
- *steps.json (100+ step definitions)*
- *94 recipe JSON files*
- *9 HTML view files*
- *CSS and JS architecture*

*Ready for user discussion before implementation*
