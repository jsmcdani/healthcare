# Permission Security Audit UI - Refactoring Proposal

## Current UI Structure

### permission-security-audit.html
**Tabs:**
1. **Security Findings** - Shows detected security issues
2. **Profile Analysis** - Shows profile membership data
3. **Consolidation** - Shows consolidation recommendations
4. **Migration Plans** - Shows migration roadmap

**Features:**
- ✅ "AI Advice" button per finding
- ✅ Modal popup for AI recommendations
- ✅ Calls `/api/permission-analysis/ai-recommendations`
- ✅ Displays Jaccard similarity scores in recommendations

**Missing:**
- ❌ No dedicated tab for Phase 2 Analysis (Jaccard clusters, affinity groups, user clustering)
- ❌ No centralized "AI Generated Tasks" view
- ❌ No way to view all AI recommendations together
- ❌ No visualization of user clusters or permission affinity

---

## Proposed UI Structure (Aligned with 3-Phase Workflow)

### Tab 1: 🔍 Detection (Phase 1)
**Purpose:** Show all detected security findings

**Content:**
```
┌─────────────────────────────────────┐
│ Security Findings (2 Critical, 1 High) │
├─────────────────────────────────────┤
│ [Critical] System Administrator Over-Assignment │
│   • 21 active users (16 excess)    │
│   • Best practice: ≤5 users         │
│   [Get AI Remediation] ────────────►│ Opens Tab 3
├─────────────────────────────────────┤
│ [High] Excessive Custom Profiles    │
│   • 63 custom profiles (53 excess) │
│   • Best practice: ≤10 profiles     │
│   [Get AI Remediation] ────────────►│ Opens Tab 3
└─────────────────────────────────────┘
```

**API:** `GET /api/permission-analysis/security-audit`
**Data Source:** Phase 1 (rule-based detection during ingestion)

---

### Tab 2: 📊 Analysis (Phase 2)
**Purpose:** Show Jaccard similarity, permission affinity, user clustering

**Content:**
```
┌─────────────────────────────────────┐
│ Phase 2 Analysis - Cached Results  │
├─────────────────────────────────────┤
│ 📈 User Similarity (Jaccard)        │
│   • 3,278 users analyzed            │
│   • 0 high-similarity pairs (≥0.7)  │
│   • 1,639,000 comparisons           │
│                                      │
│ 🔗 Permission Affinity              │
│   • 16,131 permissions analyzed     │
│   • Top 100 analyzed for affinity   │
│   • 0 strong affinity pairs (≥0.7)  │
│                                      │
│ 👥 User Clustering                  │
│   • 0 clusters formed               │
│   • No high-similarity users found  │
│                                      │
│ 📦 Affinity Groups                  │
│   • 0 permission groups identified  │
└─────────────────────────────────────┘
```

**API:** `GET /api/permission-analysis/phase2-context` (NEW - reads from Redis `audit:{orgId}:context`)
**Data Source:** Phase 2 (computed during ingestion, cached in Redis)

**Visual Enhancements:**
- Network graph showing user clusters
- Heatmap of permission affinity
- Bar chart of similarity distribution

---

### Tab 3: 🤖 AI Remediation (Phase 3)
**Purpose:** Show all AI-generated remediation plans

**Content:**
```
┌─────────────────────────────────────┐
│ AI-Generated Remediation Plans      │
├─────────────────────────────────────┤
│ [CRITICAL] System Administrator Over-Assignment │
│   📋 10-Step Remediation Plan       │
│   ├─ 1. Create Snapshot             │
│   ├─ 2. Validate User Access        │
│   ├─ 3-6. Create 4 PS Bricks:       │
│   │   • User_Management_Admin       │
│   │   • Data_Management_Admin       │
│   │   • Security_Admin_Limited      │
│   │   • Customization_Admin         │
│   ├─ 7-9. Create 3 PSGs             │
│   └─ 10. Migrate 16 Users           │
│                                      │
│   💡 Quick Wins (4):                │
│   • Identify 3-5 who need full admin│
│   • Create snapshot                 │
│   • Document usage patterns         │
│   • Disable unused accounts         │
│                                      │
│   [View Full Plan] [Export JSON]    │
├─────────────────────────────────────┤
│ [HIGH] Excessive Custom Profiles    │
│   📋 8-Step Remediation Plan        │
│   [View Full Plan] [Export JSON]    │
└─────────────────────────────────────┘
```

**API:** `POST /api/permission-analysis/ai-recommendations` (for each finding)
**Data Source:** Phase 3 (on-demand LLM generation)

**Features:**
- Show all generated plans in one place
- Expandable/collapsible sections
- Export to JSON
- Copy individual steps
- Show metadata (model, tokens, execution time)

---

### Tab 4: 🗺️ Migration Roadmap
**Purpose:** High-level migration strategy (keep existing)

**Content:** Current migration roadmap with 4 phases

---

## Recommended Changes

### Priority 1: Add Phase 2 Analysis Tab ⭐⭐⭐

**Why:**
- Phase 2 data exists in Redis cache but is invisible to users
- Users can't see Jaccard similarity, affinity analysis, or clustering results
- No way to validate that Phase 2 completed successfully

**Implementation:**
```javascript
async function loadPhase2Analysis() {
  const response = await fetch('/api/permission-analysis/phase2-context', {
    headers: { 'X-Org-Id': orgId }
  });

  const data = await response.json();

  // Display:
  // - data.jaccardMetadata (totalUsers, totalComparisons, highSimilarityPairs)
  // - data.affinityMetadata (totalPermissions, strongAffinityPairs)
  // - data.clusters (array of user clusters)
  // - data.affinityGroups (array of permission groups)
}
```

**New API Endpoint Needed:**
```javascript
// src/api/routes/permission-analysis.js
router.get('/permission-analysis/phase2-context', async (req, res) => {
  const orgId = req.headers['x-org-id'];
  const cacheKey = `audit:${orgId}:context`;
  const cached = await redis.get(cacheKey);

  if (!cached) {
    return res.status(404).json({
      success: false,
      error: 'Phase 2 analysis not available. Run ingestion first.'
    });
  }

  res.json({
    success: true,
    data: JSON.parse(cached)
  });
});
```

---

### Priority 2: Add "AI Generated Tasks" Tab ⭐⭐

**Why:**
- Currently, AI recommendations are modal popups per finding
- No centralized view of all AI-generated remediation plans
- Users can't compare plans or export them together

**Implementation:**
```javascript
// Store AI recommendations in component state
const aiRecommendations = {};

async function getAIRecommendation(finding) {
  const response = await fetch('/api/permission-analysis/ai-recommendations', {
    method: 'POST',
    headers: { 'X-Org-Id': orgId, 'Content-Type': 'application/json' },
    body: JSON.stringify(finding)
  });

  const data = await response.json();

  // Store for centralized view
  aiRecommendations[finding.component] = {
    finding: finding,
    plan: data.data,
    generatedAt: new Date().toISOString()
  };

  renderAITasksTab();
}
```

---

### Priority 3: Improve Tab Organization ⭐

**Current:** Security Findings → Profile Analysis → Consolidation → Migration
**Proposed:** Detection → Analysis → AI Remediation → Migration Roadmap

**Why:** Matches the actual workflow (detect → analyze → AI plan → migrate)

---

## Wireframe: Tab Flow

```
User Journey:
1. Run Ingestion → Populates Phase 1 & 2
2. Click "Detection" tab → See all findings
3. Click "Get AI Remediation" button → Generates AI plan, switches to "AI Remediation" tab
4. Click "Analysis" tab → View Jaccard/affinity data
5. Click "Migration Roadmap" → See high-level strategy
6. Export all AI plans → Download JSON for execution
```

---

## Implementation Checklist

### Phase 1: Add Phase 2 Analysis Tab
- [ ] Create new API endpoint `/api/permission-analysis/phase2-context`
- [ ] Add "Analysis" tab after "Detection" tab
- [ ] Display Jaccard metadata (users, comparisons, high-similarity pairs)
- [ ] Display affinity metadata (permissions, pairs, threshold)
- [ ] Display clusters array (if any exist)
- [ ] Display affinity groups array (if any exist)
- [ ] Add refresh button to reload Phase 2 cache

### Phase 2: Centralize AI Recommendations
- [ ] Rename "Security Findings" tab to "Detection"
- [ ] Add "AI Remediation" tab after "Analysis"
- [ ] Store AI recommendations in global state
- [ ] Render all AI plans in dedicated tab
- [ ] Add expand/collapse for each plan
- [ ] Add export functionality (JSON, CSV)
- [ ] Show metadata (model, tokens, execution time)

### Phase 3: Polish & Visuals
- [ ] Add network graph for user clusters (if any)
- [ ] Add heatmap for permission affinity
- [ ] Add progress indicators for AI generation
- [ ] Add "Generate All AI Plans" button (bulk)
- [ ] Add filtering/sorting for findings
- [ ] Add search functionality

---

## Example: New Tab Structure

```html
<ul class="nav nav-tabs mb-4">
  <li class="nav-item">
    <button class="nav-link active" data-bs-toggle="tab" data-bs-target="#detection">
      <i class="bi bi-search"></i> Detection
      <span class="badge bg-danger">2</span>
    </button>
  </li>
  <li class="nav-item">
    <button class="nav-link" data-bs-toggle="tab" data-bs-target="#analysis">
      <i class="bi bi-graph-up"></i> Analysis (Phase 2)
    </button>
  </li>
  <li class="nav-item">
    <button class="nav-link" data-bs-toggle="tab" data-bs-target="#ai-remediation">
      <i class="bi bi-robot"></i> AI Remediation
      <span class="badge bg-success">2</span>
    </button>
  </li>
  <li class="nav-item">
    <button class="nav-link" data-bs-toggle="tab" data-bs-target="#migration">
      <i class="bi bi-arrow-right-circle"></i> Migration Roadmap
    </button>
  </li>
</ul>
```

---

## Summary

**Current State:** ✅ Working but incomplete UI
- Detection works
- AI recommendations work (modal per finding)
- Phase 2 data invisible

**Proposed State:** ⭐ Complete workflow
- Detection tab (findings)
- Analysis tab (Phase 2 cached data)
- AI Remediation tab (all plans centralized)
- Migration Roadmap tab (strategy)

**Key Benefit:** Users can see the FULL picture:
1. What's wrong (Detection)
2. How users/permissions cluster (Analysis)
3. How to fix it (AI Remediation)
4. Long-term strategy (Migration)
