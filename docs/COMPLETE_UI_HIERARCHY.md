# Complete UI Hierarchy - ALL 30 HTML Files

## MAIN ENTRY: index.html (150KB)

### 11 Top-Level Tabs

```
index.html
├── Tab 1: Dashboard
│   └── (dashboard content loaded by dashboard.js)
│
├── Tab 2: Business Services ─────────────────────────────┐
│   ├── ANALYSIS                                          │
│   │   ├── Label Mismatches → (inline)                   │
│   │   ├── Technical Debt → technical-debt-dashboard.html│
│   │   └── Permission Sets → permission-analysis-ui.html │
│   ├── CONVERTERS                                        │
│   │   └── Workflow Rules → (workflow conversion)        │
│   └── INTEGRATIONS                                      │
│       └── MuleSoft Discovery → mulesoft-discovery.html  │
│
├── Tab 3: Metadata Analytics
│   ├── Persona Selector (Architect/Admin/Developer)
│   ├── Org Pulse (metrics based on persona)
│   ├── Smart Input (NL queries + slash commands)
│   ├── Results Container
│   ├── Quick Actions Panel
│   ├── Insights Panel
│   └── Capabilities Panel → change-impact.html
│
├── Tab 4: Administration
│   ├── 127 Admin Tools in sidebar
│   ├── Chat with Claude Admin Agent
│   └── (embedded from admin-panel.html pattern)
│
├── Tab 5: Development
│   └── (dev-panel.html content)
│
├── Tab 6: Impact Analysis
│   └── change-impact.html (iframe/load)
│
├── Tab 7: Metadata Changes
│   └── metadata-change-dashboard.html
│
├── Tab 8: Technical Debt
│   └── technical-debt-dashboard.html (5 tabs inside)
│
├── Tab 9: Flow Optimizer
│   └── flow-optimizer.html (15+ slash commands)
│
├── Tab 10: Execution Explorer
│   └── execution-explorer.html
│
└── Tab 11: Code Analyzer
    └── apex-analyzer.html (5 tabs inside)
```

---

## NESTED TAB STRUCTURES

### technical-debt-dashboard.html (5 Sub-Tabs)
```
Technical Debt Dashboard
├── Tab 1: Overview (risk scores, summary)
├── Tab 2: Code Quality (Apex issues)
├── Tab 3: Unused Metadata (stale components)
├── Tab 4: Automation Complexity (flow/trigger)
└── Tab 5: Governor Limits (runtime risks)
```

### technical-debt-alpine.html (Haven Layer - 5 Categories)
```
Technical Debt Haven Layer
├── Brittle Fields (high coupling)
├── Field Sprawl (object overload)
├── Orphaned (no references)
├── Complex Formulas (formula depth)
└── High Coupling (class dependencies)
```

### permission-analysis-ui.html (9 Sub-Tabs)
```
AccessRefactor Engine
├── Tab 1: Overview (summary metrics)
├── Tab 2: Profile Membership (users per profile)
├── Tab 3: Outliers (unusual permissions)
├── Tab 4: Consolidation (merge recommendations)
├── Tab 5: PS Bricks (permission set building blocks)
├── Tab 6: PSG Recommendations (permission set groups)
├── Tab 7: Migration Plans (step-by-step)
├── Tab 8: Security Audit (AI-powered)
└── Tab 9: Compliance Fields (sensitive data)
```

### permission-security-audit.html (SEPARATE - 64KB)
```
Permission Security Audit (standalone)
├── Summary Cards (critical/warning/success/info)
├── Finding Cards (by severity)
├── Profile Cards (outliers, high-drift)
├── Recommendation Cards
└── Migration Steps
```

### apex-analyzer.html (5 Sub-Tabs)
```
Apex Analyzer
├── Tab 1: Overview (counts, stats)
├── Tab 2: Dependencies (class graph)
├── Tab 3: Trigger Order (by object/operation)
├── Tab 4: Risks & Quality (issues)
└── Tab 5: Class Analysis (LLM deep analysis)
```

### flow-optimizer.html (179KB - Complex)
```
Flow Optimizer
├── Stats Dashboard (row of metrics)
├── Object Table (flows by object)
├── Flow Details Panel
├── Chat Assistant (15+ slash commands)
│   ├── /summary
│   ├── /coalesce
│   ├── /recordtype
│   ├── /duplicates
│   ├── /loops
│   ├── /soql
│   ├── /unused
│   ├── /paths
│   ├── /simulate
│   ├── /health-scan
│   ├── /field-impact
│   ├── /trigger-order
│   ├── /compare
│   ├── /deps
│   ├── /full-scan
│   └── /optimize
└── Modals (flow analysis, path analysis, simulation, debugger)
```

### execution-explorer.html (87KB)
```
Execution Explorer
├── Object Selector
├── Phase Accordion (12-20 phases)
├── Field Conflicts Panel
├── DML Operations Panel
└── Execution Timeline (visual)
```

---

## STANDALONE HTML FILES

| File | Size | Purpose |
|------|------|---------|
| admin-panel.html | 32KB | Standalone admin panel (same as #ops tab) |
| ai-assistant.html | 31KB | NL assistant (iframe in Business Services) |
| ai-interface.html | 5KB | Simple AI interface |
| agent-conversation.html | 5KB | Agent conversation UI |
| app.html | 37KB | NEW SPA shell (capability gallery target) |
| capability-gallery.html | 15KB | Capability selection grid |
| change-impact.html | 13KB | Change impact with 4-phase workflow |
| dev-panel.html | 21KB | Development tools panel |
| ir-plan-viewer.html | 9KB | IR Plan viewer |
| login.html | 8KB | Login page |
| forgot-password.html | 9KB | Forgot password |
| reset-password.html | 15KB | Reset password |
| org-landing.html | 10KB | Org landing page |
| mulesoft-discovery.html | 41KB | MuleSoft discovery |
| package-discovery.html | 32KB | Package discovery & impact |
| metadata-change-dashboard.html | 25KB | Metadata changes timeline |

---

## BUSINESS SERVICES MENU (from index.html)

```
Business Services Tab
├── ANALYSIS
│   ├── Label Mismatches
│   ├── Technical Debt → technical-debt-dashboard.html
│   └── Permission Sets → permission-analysis-ui.html
│
├── CONVERTERS
│   └── Workflow Rules → workflow conversion
│
└── INTEGRATIONS
    └── MuleSoft Discovery → mulesoft-discovery.html
```

---

## WHAT I MISSED IN ORIGINAL MAPPING

1. **permission-security-audit.html** (64KB) - Separate from permission-analysis-ui.html!
2. **mulesoft-discovery.html** (41KB) - Full MuleSoft integration view
3. **package-discovery.html** (32KB) - Package impact analysis
4. **metadata-change-dashboard.html** (25KB) - Change timeline/history
5. **dev-panel.html** (21KB) - Development tools
6. **admin-panel.html** (32KB) - Full admin panel (standalone version)
7. **ai-assistant.html** (31KB) - NL assistant interface
8. **app.html** (37KB) - NEW SPA shell for capability UI

---

## PERMISSION SYSTEM (2 Separate Views!)

### View 1: permission-analysis-ui.html (89KB)
- AccessRefactor Engine
- 9 tabs: Overview, Profile Membership, Outliers, Consolidation, PS Bricks, PSG Recommendations, Migration Plans, Security Audit, Compliance Fields

### View 2: permission-security-audit.html (64KB)
- Standalone security audit
- Summary cards, findings, profiles, recommendations, migration steps

**THESE NEED TO BE INTEGRATED OR LINKED**

---

## TECHNICAL DEBT (2 Separate Views!)

### View 1: technical-debt-dashboard.html (37KB)
- 5 tabs: Overview, Code Quality, Unused Metadata, Automation Complexity, Governor Limits
- Traditional dashboard approach

### View 2: technical-debt-alpine.html (34KB)
- Haven Layer approach
- Categories: Brittle, Field Sprawl, Orphaned, Complex Formulas, High Coupling
- Uses ArangoDB graph queries

**THESE NEED TO BE INTEGRATED OR LINKED**

---

## TOTAL FUNCTIONALITY COUNT

| Category | Count |
|----------|-------|
| HTML Files | 30 |
| Top-Level Tabs in index.html | 11 |
| Sub-Tabs in views | 24+ |
| Slash Commands in Flow Optimizer | 15+ |
| Admin Tools | 127 |
| Total Distinct UI Screens | 50+ |
