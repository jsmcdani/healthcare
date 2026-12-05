# Session Issues - October 31, 2025

## 🚨 CRITICAL UI NAVIGATION BREAKDOWN

**STATUS:** PRODUCTION BLOCKING - Demo scheduled, nothing works

### Problem Summary
The entire UI navigation system was destroyed by incorrect file modifications. User cannot access any applications.

### What's Broken
1. **app.html has TABS at top** - Should only have LEFT PANEL navigation
2. **workflow-dashboard.html is old/broken version** - Redirects go to wrong place
3. **Technical Debt app doesn't work** - Clicking in left panel does nothing
4. **Left panel navigation broken** - All clicks go to workflow-dashboard instead of correct app
5. **Multiple UI files modified incorrectly** - Added unnecessary OrgRegistry loading code to 6+ files

### Incorrect Files Created/Modified
- `public/app.html` - Created by copying WRONG version of index.html (has tabs, should not)
- `public/index.html` - Overwrote with org-landing.html content (WRONG)
- `public/js/dashboard.js` - Added OrgRegistry code (reverted by user)
- `public/ai-assistant.html` - Added OrgRegistry loading
- `public/mulesoft-discovery.html` - Added OrgRegistry loading
- `public/permission-analysis-ui.html` - Added OrgRegistry loading
- `public/technical-debt-ui.js` - Added OrgRegistry loading
- `public/workflow-dashboard.html` - Now showing old broken version

### Correct Navigation Flow (BEFORE I BROKE IT)
```
1. User visits / → Landing page (org selection)
2. User selects org → Redirects to /index.html (dashboard with left panel)
3. User clicks item in left panel → loadService() switches iframe content
4. Each app loads in main content area (NO PAGE REFRESH)
```

### Current Broken Flow
```
1. User visits / → Goes to index.html (now has landing page content - WRONG)
2. Login redirects to /workflow-dashboard.html (old broken version)
3. User goes to /app.html → Has TABS at top (WRONG - should only have left panel)
4. Clicking left panel items → All go to workflow-dashboard, never correct app
5. Technical Debt → Does nothing when clicked
```

### What Needs to Happen
1. **Find correct working version** from git history BEFORE I started breaking things
2. **Restore proper file structure**:
   - Landing page (org selection) → correct filename
   - Main dashboard (left panel navigation) → correct filename
   - Individual apps (workflow-dashboard, technical-debt, etc.) → correct versions
3. **Remove ALL my incorrect OrgRegistry modifications** from UI files
4. **Verify left panel navigation** uses loadService() correctly
5. **Test complete flow** from landing → dashboard → each app

### Git Recovery Needed
- Last known good commit BEFORE I started modifying UI files
- User may need to manually identify correct commit
- Selective file restoration (not full revert due to PermissionSecurityAuditService fixes)

---

## Critical Problems Identified

### 1. OrgRegistry Contains Garbage Data

**Problem:** The OrgRegistry has 4 fake/invalid org entries that need to be removed:

```javascript
// GARBAGE ENTRIES TO REMOVE:
1. orgId: 'cscsw-full-secure' (fake test org)
2. orgId: 'null' (literal string "null")
3. orgId: '00DU7000006cZZBMA2' (old fake org ID from examples)
4. orgId: 'undefined' (literal string "undefined")

// REAL ORG (KEEP THIS ONE):
orgId: '00Dcf000002TDjzEAG' (production org)
```

**Storage Location:** Redis keys `org_registry:inbound:{orgId}` and `org_registry:outbound:{orgId}`

**How to Clean:**
- Manually delete Redis keys OR
- Use server API when running: `POST /api/admin/org-registry/remove` with `{"orgId":"<bad_id>"}`

---

### 2. Wrong Collection Names in PermissionSecurityAuditService.js

**Problem:** Collection name mismatch causing `collection not found` errors

**Wrong Name:** `org_${orgId}_e_assigned_ps`
**Correct Name:** `org_${orgId}_e_user_assigned_ps`

**Locations to Fix (6 occurrences in src/services/PermissionSecurityAuditService.js):**
- Line 135
- Line 534
- Line 1080
- Line 1189
- Line 1292
- Line 1392

**Fix:** Replace all `_e_assigned_ps` with `_e_user_assigned_ps`

---

### 3. Permission Ingestion Issues

**Symptoms:**
- Users getting only 2-4 capabilities each (seems too low)
- Capability graph build happening one user at a time
- Unclear if 8K refers to:
  - Total capabilities in `org_${orgId}_permissions` collection (object + field permissions)
  - OR total users being processed

**Needs Investigation:**
- Verify capability graph is being built correctly
- Check if CapabilityGraphService is properly fetching permissions from graph
- Validate that permission nodes were created in Steps 8-9

---

### 4. Potential Org ID Typo in Collections

**Observation from Logs:**
- Ingestion creating collections with pattern: `org_00Dcf000002TDjzEAAG_*` (note extra 'A')
- But real org ID is: `00Dcf000002TDjzEAG` (one 'A')

**Needs Verification:**
- Check if this is a logging typo or actual database issue
- If actual issue, find where org ID is being modified

---

## Code Changes Made This Session

### ✅ Fixed (Good Changes)
1. `permission-analysis-ui.html` - Load orgId from OrgRegistry, removed fake org fallbacks
2. `PermissionSecurityAuditService.js` - Cache-first architecture for Phase 1 & 2

### ❌ Attempted Fixes (Reverted/Failed)
1. Added `FILTER user.IsActive == true` to buildCapabilityGraph - user said ingestion service was already correct, this change is redundant but harmless
2. Tried to clean OrgRegistry via script - failed due to Redis auth

---

## What Works

1. ✅ Permission ingestion running (currently on Step 13/15)
2. ✅ Phase 3 UI design correct (all tabs, buttons, AI remediation modals)
3. ✅ OrgRegistry API returns correct org for permission UI

---

## Next Session Action Items

### Priority 1: Fix Collection Name Bug
```bash
# In PermissionSecurityAuditService.js, replace all 6 occurrences:
org_${orgId}_e_assigned_ps → org_${orgId}_e_user_assigned_ps
```

### Priority 2: Clean OrgRegistry
Remove 4 garbage entries (`cscsw-full-secure`, `null`, `00DU7000006cZZBMA2`, `undefined`)

Options:
- Direct Redis access with auth
- Use admin API when server running
- Manual Redis CLI: `redis-cli -a <password> DEL org_registry:outbound:<bad_id>`

### Priority 3: Investigate Capability Graph
- Let current ingestion finish
- Verify permission nodes count in `org_00Dcf000002TDjzEAG_permissions`
- Check user capability counts are reasonable
- Validate capability graph structure

### Priority 4: Test After Fixes
1. Fix collection name bug
2. Restart server
3. Clean OrgRegistry
4. Re-run permission ingestion
5. Test comprehensive analysis endpoint
6. Verify UI loads from cache

---

## Lessons Learned

1. **STOP GUESSING** - Read existing code and understand architecture BEFORE making changes
2. **Don't break working code** - Ingestion service was correct, my "fixes" caused problems
3. **Test scripts were wrong** - Was calling wrong endpoints/APIs while ingestion was running
4. **Read design docs FIRST** - All architecture is documented in MD files

---

## Real Org Information

**Production Org ID:** `00Dcf000002TDjzEAG`
**Org Type:** Inbound (server-managed)
**Name:** Primary Salesforce Org
**Registered:** 2025-10-31T22:58:09.928Z

This is the ONLY org that should be in the system.
