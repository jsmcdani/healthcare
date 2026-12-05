# COMPLETE UI INVENTORY - January 2026

## 33 HTML FILES

### SIZE ORDER (Functional Pages Only)

| # | File | Size | Purpose |
|---|------|------|---------|
| 1 | workflow-dashboard.html | 269KB | Workflow management (largest!) |
| 2 | flow-optimizer.html | 179KB | Flow analysis, 15+ slash commands |
| 3 | index.html | 150KB | Main app - 11 tabs |
| 4 | permission-analysis-ui.html | 89KB | AccessRefactor - 9 tabs |
| 5 | execution-explorer.html | 87KB | Execution order, phases |
| 6 | apex-analyzer.html | 71KB | Apex code - 5 tabs |
| 7 | permission-security-audit.html | 64KB | Security audit standalone |
| 8 | mulesoft-discovery.html | 41KB | MuleSoft integration |
| 9 | technical-debt-dashboard.html | 37KB | Tech debt - 5 tabs |
| 10 | technical-debt-alpine.html | 34KB | Haven Layer tech debt |
| 11 | admin-panel.html | 32KB | 127 admin tools |
| 12 | package-discovery.html | 32KB | Package impact analysis |
| 13 | ai-assistant.html | 31KB | NL assistant (iframe) |
| 14 | metadata-change-dashboard.html | 25KB | Change tracking/timeline |
| 15 | dev-panel.html | 21KB | Development tools |
| 16 | capability-gallery.html | 15KB | Capability selection grid |
| 17 | change-impact.html | 13KB | Impact analysis 4-phase |
| 18 | app.html | 11KB | NEW SPA shell |
| 19 | org-landing.html | 10KB | Org landing page |
| 20 | ir-plan-viewer.html | 9KB | IR Plan viewer |

### AUTH PAGES (4 files)
| File | Size |
|------|------|
| reset-password.html | 15KB |
| forgot-password.html | 9KB |
| login.html | 7KB |
| verify-email.html | 6KB |

### UTILITY/SMALL (4 files)
| File | Size |
|------|------|
| agent-conversation.html | 5KB |
| ai-interface.html | 5KB |
| index-new.html | 2KB |
| templates/TechnicalDebt.html | ? |

### TEST FILES (5 files - can ignore)
- test-ui-direct.html, test-dashboard.html, simple-test.html, test-api-service.html, test-admin-agent.html

---

## 11 TOP-LEVEL TABS (index.html)

| Tab # | ID | Name | Content Source |
|-------|-----|------|----------------|
| 1 | #dashboard | Dashboard | dashboard.js |
| 2 | #services | Business Services | Sub-menu with 5 items |
| 3 | #analytics | Metadata Analytics | Inline + capabilities panel |
| 4 | #ops | Administration | 127 tools + Claude chat |
| 5 | #dev | Development | dev-panel.html |
| 6 | #impact-analysis | Impact Analysis | change-impact.html |
| 7 | #metadata-changes | Metadata Changes | Inline (3 sub-tabs) |
| 8 | #tech-debt | Technical Debt | technical-debt-dashboard.html |
| 9 | #flow-optimizer | Flow Optimizer | flow-optimizer.html |
| 10 | #execution-explorer | Execution Explorer | execution-explorer.html |
| 11 | #code-analyzer | Code Analyzer | apex-analyzer.html |

---

## BUSINESS SERVICES SUB-MENU (Tab 2 - #services)

```
Business Services
├── ANALYSIS
│   ├── Label Mismatches ──────────→ loadService('label-mismatches') [INLINE]
│   ├── Technical Debt ────────────→ loadService('technical-debt') → technical-debt-dashboard.html
│   └── Permission Sets ───────────→ loadService('permission-sets') → permission-analysis-ui.html
│
├── CONVERTERS
│   └── Workflow Rules ────────────→ loadService('workflow-rules') [INLINE + workflow-dashboard.html?]
│
└── INTEGRATIONS
    └── MuleSoft Discovery ────────→ loadService('mulesoft-discovery') → mulesoft-discovery.html
```

---

## CRITICAL: TWO TECHNICAL DEBT LOCATIONS

### Location 1: Top-Level Tab 8
- Tab: `#tech-debt`
- Button: "Technical Debt" in main nav
- Loads: technical-debt-dashboard.html (5 sub-tabs)

### Location 2: Under Business Services
- Path: Business Services → ANALYSIS → Technical Debt
- Function: loadService('technical-debt')
- Loads: technical-debt-dashboard.html

### ALSO: Haven Layer Version
- File: technical-debt-alpine.html
- Uses: ArangoDB graph queries
- Categories: Brittle, Field Sprawl, Orphaned, Complex Formulas, High Coupling

---

## NESTED TAB STRUCTURES

### technical-debt-dashboard.html (5 tabs)
1. Overview - risk scores, summary
2. Code Quality - Apex issues
3. Unused Metadata - stale components
4. Automation Complexity - flow/trigger
5. Governor Limits - runtime risks

### permission-analysis-ui.html (9 tabs)
1. Overview
2. Profile Membership
3. Outliers
4. Consolidation
5. PS Bricks
6. PSG Recommendations
7. Migration Plans
8. Security Audit
9. Compliance Fields

### apex-analyzer.html (5 tabs)
1. Overview - counts, stats
2. Dependencies - class graph
3. Trigger Order - by object
4. Risks & Quality
5. Class Analysis - LLM deep dive

### flow-optimizer.html (15+ slash commands)
- /summary, /coalesce, /recordtype, /duplicates, /loops
- /soql, /unused, /paths, /simulate, /health-scan
- /field-impact, /trigger-order, /compare, /deps, /full-scan, /optimize

### metadata-changes (3 sub-tabs inline)
1. Changes List
2. Timeline
3. Recommendations

---

## COMPLETE CAPABILITY → PAGE MAPPING

### 1. SYSTEM LANDSCAPE
**Question:** What exists in this org?
**Pages:**
- index.html → Tab 1: Dashboard
- index.html → Tab 3: Metadata Analytics (Org Pulse)
- package-discovery.html
**Recipes:** 7 (full-inventory, object-inventory, field-inventory, data-model-analysis, object-compare, connected-apps, system-status)

### 2. AUTOMATION TOPOLOGY
**Question:** How do automations interact?
**Pages:**
- flow-optimizer.html (179KB - 15+ slash commands)
- execution-explorer.html (87KB)
- apex-analyzer.html → Tab 3: Trigger Order
- workflow-dashboard.html (269KB)
- index.html → Tab 9: Flow Optimizer
- index.html → Tab 10: Execution Explorer
**Recipes:** 28 (24 flow + 4 execution)

### 3. CHANGE IMPACT
**Question:** If I change this, what breaks?
**Pages:**
- change-impact.html (4-phase workflow)
- metadata-change-dashboard.html
- index.html → Tab 6: Impact Analysis
- index.html → Tab 7: Metadata Changes
**Recipes:** 7 (blast-radius, field-impact-graph, impact-analysis, object-automation, metadata-changes, change-history, label-mismatch)

### 4. RISK & FRAGILITY
**Question:** Where is this system likely to fail?
**Pages:**
- technical-debt-alpine.html (Haven Layer)
- technical-debt-dashboard.html → Tab 5: Governor Limits
- apex-analyzer.html → Tab 4: Risks & Quality
- flow-optimizer.html → /health-scan, /loops
**Recipes:** 6+ (coupling-analysis, field-risk-analysis, risk-cluster-view, apex-risks, flow-loop-issues, health-scan)

### 5. TECHNICAL DEBT
**Question:** What should we clean up?
**Pages:**
- technical-debt-dashboard.html (5 tabs) - PRIMARY
- technical-debt-alpine.html (Haven Layer) - SECONDARY
- index.html → Tab 8: Technical Debt
- index.html → Tab 2: Business Services → ANALYSIS → Technical Debt
- apex-analyzer.html (dependencies, risks tabs)
**Recipes:** 14

### 6. DATA SEMANTICS
**Question:** What do the fields mean?
**Pages:**
- index.html → Tab 2: Business Services → ANALYSIS → Label Mismatches
- index.html → Tab 3: Metadata Analytics
**Recipes:** 3 (label-mismatch, field-inventory, data-model-analysis)

### 7. COMPLIANCE & DRIFT
**Question:** Is this org in compliance?
**Pages:**
- permission-analysis-ui.html (89KB - 9 tabs) - PRIMARY
- permission-security-audit.html (64KB) - STANDALONE
- index.html → Tab 2: Business Services → ANALYSIS → Permission Sets
**Recipes:** 10

### 8. WHAT-IF / HYPOTHETICALS
**Question:** What if I change this?
**Pages:**
- change-impact.html (with target selection)
- flow-optimizer.html → /simulate, /compare
**Recipes:** 4 (hypothesis-analysis, hypothesis-comprehensive, flow-simulate, flow-compare)

---

## ADDITIONAL STANDALONE PAGES

| Page | Purpose |
|------|---------|
| admin-panel.html | 127 admin tools (standalone version of Tab 4) |
| ai-assistant.html | NL assistant (iframe in Business Services) |
| dev-panel.html | Development tools (Tab 5 content) |
| org-landing.html | Org selection/landing |
| ir-plan-viewer.html | IR Plan visualization |
| mulesoft-discovery.html | MuleSoft integration discovery |
| workflow-dashboard.html | Full workflow management (269KB!) |
| capability-gallery.html | Existing capability selection UI |

---

## TOTALS

| Category | Count |
|----------|-------|
| HTML Files (functional) | 20 |
| HTML Files (auth) | 4 |
| HTML Files (test/utility) | 9 |
| Top-Level Tabs | 11 |
| Sub-Tabs (nested) | 22+ |
| Business Services Menu Items | 5 |
| Slash Commands (flow-optimizer) | 15+ |
| Admin Tools | 127 |
| Recipes | 70 |
| Total Distinct UI Screens | 50+ |
