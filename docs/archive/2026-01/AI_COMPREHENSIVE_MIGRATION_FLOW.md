# AI-Powered Comprehensive Permission Migration Flow

## Overview

The Permission Sets analysis and migration system now uses **AI to synthesize ALL building blocks** into intelligent, phase-based migration plans with Jaccard REUSE analysis.

## Complete Flow

### 1. Ingestion (Phase 2 Analysis)
**File:** `src/services/PermissionIngestionService.js`
**Method:** `runPhase2Analysis()`

```
Ingestion Pipeline
├── Build user capability graphs (org_${orgId}_user_capabilities)
├── Run security audit (detect toxic perms, excessive profiles, etc.)
├── Run user clustering (hierarchical clustering by capability similarity)
├── Run permission affinity analysis (permissions that co-occur)
└── Cache in Redis (audit:${orgId}:context - 24hr TTL)
```

**Output:**
- `securityFindings` - Anti-patterns detected
- `clusters` - User cohorts by capability similarity
- `affinityGroups` - Permission bundles that appear together

---

### 2. PS Brick & PSG Generation (Algorithmic)
**File:** `src/services/PermissionRecommendationService.js`
**Method:** `generateConsolidationRecommendations()`

```
Algorithmic Generation
├── Generate PS Bricks (3-tier: Base/Read/Persona)
├── Generate PSG Compositions (stacking bricks)
├── Identify outlier profiles (0-5 users, high drift)
└── Ready for AI synthesis...
```

**Output:**
- `psBricks` - 3-tier permission bricks
- `psgCompositions` - Brick stacking strategies
- `outlierProfiles` - Consolidation candidates

---

### 3. AI Comprehensive Migration Plan (NEW!)
**File:** `src/services/PermissionRecommendationService.js`
**Method:** `generateMigrationPlans()`
**Prompt:** `src/prompts/service/PermissionRecommendationService/generate-comprehensive-migration-plan.md`

```
AI Synthesis (ALL Building Blocks)
├── INPUT:
│   ├── Security findings (from Phase 2)
│   ├── User clusters (from Phase 2)
│   ├── Affinity groups (from Phase 2)
│   ├── PS Bricks (algorithmically generated)
│   ├── PSG Compositions (algorithmically generated)
│   ├── Profile membership data
│   ├── Outlier profiles
│   ├── ALL existing Permission Sets (for Jaccard REUSE)
│   └── ALL existing Permission Set Groups (for Jaccard REUSE)
│
├── AI ANALYSIS:
│   ├── Prioritize profiles by risk + user impact
│   ├── Design 5-phase migration strategy:
│   │   ├── Phase 1: Quick Wins - Security Fixes (1-2 days)
│   │   ├── Phase 2: Outlier Consolidation (3-5 days)
│   │   ├── Phase 3: Standard Profile Migration (1-2 weeks)
│   │   ├── Phase 4: Bulk Consolidation (2-4 weeks)
│   │   └── Phase 5: Ongoing Governance (continuous)
│   │
│   ├── Perform Jaccard REUSE analysis:
│   │   ├── Calculate similarity with ALL existing PSs/PSGs
│   │   ├── Jaccard ≥90% → REUSE (use as-is)
│   │   ├── Jaccard 70-89% → MODIFY (add 1-3 perms)
│   │   ├── Jaccard <40% → CREATE (too different)
│   │
│   ├── Generate step-by-step execution plan:
│   │   ├── Ordered by phase (1-5)
│   │   ├── Each step has validation + rollback
│   │   ├── Actions: reusePermissionSet, modifyPermissionSet,
│   │   │           createPermissionSet, createPermissionSetGroup,
│   │   │           stackIntoPermissionSetGroup, bulkAssignPermissionSet,
│   │   │           stripCapabilitiesFromProfile, validateUserAccess
│   │   │
│   ├── Risk assessment:
│   │   ├── Overall risk level (low/medium/high/critical)
│   │   ├── Primary risks identified
│   │   └── Mitigation strategies
│   │
│   └── Validation strategy:
│       ├── Pre-validation (snapshots, test users)
│       ├── During migration (incremental validation)
│       ├── Post-validation (access comparison)
│       └── Rollback criteria (when to abort)
│
└── OUTPUT (JSON):
    ├── executiveSummary - 3-4 sentence overview
    ├── consolidationPriority - Ordered profile list
    ├── migrationPhases - 5 phases with descriptions
    ├── reuseAnalysis:
    │   ├── existingPSsToReuse (Jaccard ≥90%)
    │   ├── existingPSsToModify (Jaccard 70-89%)
    │   └── newPSsToCreate (Jaccard <40%)
    ├── executionSteps - Step-by-step with validation/rollback
    ├── riskAssessment - Risk + mitigations
    └── validationStrategy - Pre/during/post validation
```

---

### 4. Caching
**File:** `src/services/PermissionIngestionService.js`

```
Redis Cache
├── ps_architecture:${orgId} (24hr TTL)
│   ├── psBricks
│   ├── psgCompositions
│   ├── migrationPlans (AI-generated comprehensive plan)
│   └── summary
│
└── audit:${orgId}:context (24hr TTL)
    ├── securityFindings
    ├── clusters
    └── affinityGroups
```

---

### 5. UI Display
**File:** `public/permission-analysis-ui.html`

```
Permission Sets Page
├── Auto-load on page load (window.addEventListener)
├── Load from cache (fast - 200ms)
│   ├── /api/permission-analysis/comprehensive
│   └── Returns: runComprehensiveAnalysis() result
│
├── Display 8 Tabs:
│   ├── Overview (executiveSummary)
│   ├── Profile Membership (profileMembership)
│   ├── Outlier Profiles (psArch.outlierProfiles)
│   ├── Consolidation (consolidation.recommendations)
│   │   └── Shows Jaccard scores: "Best Migration Target: ProfileX (85.3% match)"
│   ├── PS Bricks (psArch.psBricks) - 3-tier architecture
│   ├── PSG Recommendations (psArch.psgCompositions)
│   ├── Migration Plans (migrationRoadmap) - AI-generated phases
│   └── Security Audit (security.findings)
│
└── "Refresh Analysis" button (only if want to regenerate)
```

---

## Key Features

### ✅ Jaccard REUSE-First Strategy
- Every PS/PSG operation includes Jaccard similarity score
- AI calculates overlap with ALL existing Permission Sets
- Decision matrix: REUSE (≥90%) → MODIFY (70-89%) → CREATE (<40%)
- Prevents proliferation of duplicate Permission Sets

### ✅ Phase-Based Migration
- Phase 1: Critical security fixes (1-2 days)
- Phase 2: Low-hanging fruit - outliers (3-5 days)
- Phase 3: Standard profiles (1-2 weeks)
- Phase 4: Bulk consolidation (2-4 weeks)
- Phase 5: Ongoing governance

### ✅ Risk Assessment + Mitigation
- Analyzes user count, security severity, profile criticality
- Provides specific mitigation strategies
- Defines rollback criteria

### ✅ Validation at Every Step
- Pre-validation: Snapshots, test users
- During migration: Incremental validation
- Post-validation: Access comparison
- Automated rollback if criteria met

---

## Files Modified

### New Files
1. `src/prompts/service/PermissionRecommendationService/generate-comprehensive-migration-plan.md`
   - 33KB prompt contract for AI migration plan generation
   - Input: ALL building blocks
   - Output: Comprehensive migration plan with Jaccard REUSE analysis

### Modified Files
1. `src/services/PermissionSecurityAuditService.js`
   - Implemented `analyzeUserClustering()` - Real hierarchical clustering
   - Implemented `analyzeAffinityGroups()` - Permission co-occurrence analysis
   - Implemented `findSimilarProfiles()` - User capability similarity (not profile perms)

2. `src/services/PermissionRecommendationService.js`
   - Added `generateMigrationPlans()` - AI-powered comprehensive plan generation
   - Added `getAllPermissionSets()` - Fetch all PSs for Jaccard analysis
   - Added `getAllPermissionSetGroups()` - Fetch all PSGs for Jaccard analysis
   - Modified `loadPromptTemplates()` - Load comprehensive migration plan prompt

3. `public/permission-analysis-ui.html`
   - Added `window.addEventListener('load')` - Auto-load on page load
   - Fixed outlier data source (psArch.outlierProfiles)
   - Enhanced Consolidation tab to show Jaccard scores
   - Fixed applicableProfiles display (handle 'ALL' and arrays)

---

## Testing

### Re-run Ingestion
```bash
# This will now populate REAL clusters and affinity groups
node run-fresh-ingestion.js
```

**Expected Output:**
```
✅ Phase 2 analysis complete
   Total findings: 5
   Total clusters: 12 (user cohorts by capability similarity)
   Total affinity groups: 8 (permission bundles)
```

### Test Permission Sets UI
```bash
# Start server
npm run dev

# Open browser
http://localhost:3001/permission-analysis-ui.html
```

**Expected Behavior:**
1. Page loads automatically (no manual button click)
2. All 8 tabs populated with data
3. Outlier Profiles tab shows 40 profiles with recommendations
4. Consolidation tab shows Jaccard scores: "Best Migration Target: X (87.5% match)"
5. Migration Plans tab shows 5 phases with step-by-step execution
6. Security Audit tab shows real anti-patterns (not placeholders)

---

## Architecture Principles

1. **Algorithmic Building Blocks** - Fast, deterministic analysis (clustering, affinity, PS bricks)
2. **AI Synthesis** - Intelligent integration of all building blocks into actionable plan
3. **REUSE First** - Jaccard similarity prevents PS/PSG proliferation
4. **Validation Everywhere** - Every step has validation + rollback
5. **Phase-Based Execution** - Risk-managed rollout over 4 weeks

---

## Next Steps

1. **Test in Sandbox** - Validate AI-generated plans before production
2. **Execute Phase 1** - Address critical security findings (1-2 days)
3. **Validate Phase 1** - Ensure users retain access, no regressions
4. **Execute Phase 2-5** - Progressive rollout with validation gates
5. **Ongoing Governance** - Regular permission audits, PSG-based access control
