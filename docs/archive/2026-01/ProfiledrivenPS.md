Absolutely—let’s design this as a repeatable, **profile-first → capability-centric** consolidation engine that ingests access, analyzes it, recommends a target model (Permission Sets + Permission Set Groups), and **executes safely in a sandbox** with rollbacks.

---

# 1) Objectives

* **Shrink & stabilize Profiles** (leave only what *must* stay): login hours/IP ranges, password policies, UI prefs, etc.
* **Move object/FLS/system/feature access into Permission Sets (PS) and Permission Set Groups (PSG)**.
* **Detect drift** and redundancies; **cluster users** into consistent “capability bundles.”
* **AI-assisted recommendations** with an execution plan you can dry-run, simulate, and then apply.

---

# 2) What to ingest (Tooling/REST)

For each **User** (active + selected inactive for history), pull:

* `User`: Id, Username, ProfileId, PermissionSetLicense assignments, FeatureLicenses
* `Profile`: System permissions, App/Tabs, RecordType assignments, ObjectPermissions, FieldPermissions, ApexClassAccesses, ApexPageAccesses
* `PermissionSet` (+ Group + Muting): same as above (PS, `PermissionSetGroup`, `PermissionSetGroupComponent`, `MutingPermissionSet`)
* `PermissionSetAssignment` (PSA) per user
* **Object/FLS**: `ObjectPermissions`, `FieldPermissions`
* **Apex** access: `ApexClassAccess`, `ApexPageAccess`
* **App/Tab** access: `AppMenuItem`, `TabDefinition` visibility via profile/PS
* **Record Types**: profile & PS assignments
* **PSL constraints**: which Permission Sets require a PSL (enforce feasibility)

> You can do this with JSforce (Node) or Python (simple-salesforce). Use REST/Tooling for breadth; Metadata API if you want full Profile XML for cross-check.

---

# 3) Normalize into a “capability graph”

Turn raw permissions into **atomic, diffable capabilities**:

* **Object-level**: `{Object, CRUD set}`
* **Field-level**: `{Object.Field, {Read, Edit}}`
* **System perms**: e.g., `ModifyAllData`, `ViewAllData`, `ManageAppeXchange…`
* **Apex**: `{ApexClassName: Execute}`
* **VF / Lightning**: `{Page|App|Tab: Access/Visible}`
* **Record Types**: `{Object.RecordType: Assignable}`

Represent each user’s effective access as a **set of capability keys**:

```
User U:
  Capabilities = Union(ProfileCaps(Profile(U)), PSACaps(PS assigned to U))
```

This gives you a **boolean feature space** (sparse set). Perfect for Jaccard and clustering.

---

# 4) Profile-first baselining & drift detection

For each **Profile P**:

1. Compute **ProfileBaselineCaps(P)** (capabilities enabled by the profile alone).
2. Partition users by `ProfileId`. Within each profile:

   * Build `EffCaps(U)` and compare to ProfileBaselineCaps(P).
   * **Drift** = users whose EffCaps deviate significantly from the profile median or from intended policy.
   * **Redundancy** = capabilities present both in Profile and in most PS assigned to users in that profile (candidate to move out of Profile).

Produce reports:

* **Keep in Profile** (must-stay items).
* **Move to PS** (object/FLS/system/access items that profiles currently hold but should relocate).
* **Unify via PSG**: recurring combos across users → candidate bundles.

---

# 5) Clustering strategy (from Profiles → user cohorts)

1. **Within each Profile**, cluster users by Jaccard similarity over `EffCaps(U)`:

   * Start with **MinHash + LSH** to quickly bucket similar users.
   * Refine with **HDBSCAN** or **agglomerative** clustering on Jaccard distance.
2. **Across Profiles**, do a second pass to find **cross-profile cohorts** with near-identical capability sets (common for lateral roles).
3. Each stable cluster ⇒ propose a **Permission Set Group (PSG)** composed of a small number of **modular Permission Sets**:

   * **Decompose by domain**: “Object Access – Cases (CRU)”, “FLS – Case Core Fields”, “Apex – ServiceDesk Utilities”, “Analytics – Dashboards View”, etc.
   * Favor **reusable PS** bricks so multiple clusters can share them; PSGs compose bricks.

---

# 6) Recommendation engine (rules + AI)

Heuristics before AI:

* **Safety rules**:

  * Never move **Login Hours, IP Ranges, Session Settings** out of Profiles (not supported in PS).
  * Keep **Password Policies** and some UI prefs on Profiles.
  * **Record Type assignments** *can* live in PS; page layout assignment cannot.
  * Watch **PSL requirements**: if a PS includes features gated by a PSL, assert the PSL first or choose an alternative.
* **Decomposition rules**:

  * Split object perms and FLS into **few coherent PS** instead of one mega-PS.
  * Keep **“toxic” perms** (e.g., `ModifyAllData`) in a dedicated PS so it’s very visible and auditable.
* **Consolidation rules**:

  * If a capability exists in **N profiles** and is also assigned by PS to many users, migrate it fully into PS/PSG.
  * Minimize **edge cases** by muting PS components (via **Muting Permission Sets**) inside PSGs for exceptions.

Then use AI to:

* Score candidate **PS groupings** for **reusability vs. granularity**.
* Explain trade-offs and produce **human-readable diffs** (“these 18 users lose Edit on Case.CloseDate__c; preserved via ‘Case FLS – Edit CloseDate’ PS in PSG ‘Tier-2 Support’”).

---

# 7) Execution plan (sandbox first)

**Plan objects** (you can store in Arango/JSONB):

* `TargetPermissionSets[]` (name, description, components)
* `TargetPSGs[]` (components = PS, muting map)
* `Assignments[]` (User→PSG/PS)
* `ProfileStrips[]` (what to remove from profiles)
* `Guardrails[]` (PSL grants, license checks)

**Dry-run simulator**:

* Snapshot current `EffCaps(U)` (**BEFORE**).
* Apply plan virtually; compute `EffCaps’(U)` (**AFTER**).
* Diff and **risk score**:

  * Red - loss of access to objects/fields previously used last 90 days.
  * Amber - reductions that match policy but affect a few users.
  * Green - pure dedupe (no capability loss).

**Apply** in a **Partial/Full Sandbox**:

* Create PS/PSG/Muting via Metadata API (or Tooling where available).
* Assign PSGs with `PermissionSetAssignment`.
* Strip from Profiles (metadata deploy).
* Re-snapshot access; run **post-validation** queries:

  * Can sample users still open their key apps, objects, dashboards?
  * Execute SOQL & UI smoke checks (your existing agent can drive this).

**Rollback**:

* Store a **transaction manifest**; revert metadata + assignments if post-checks fail.

---

# 8) What stays on Profiles vs moves to PS

**Stay on Profile (not supported or poor fit in PS):**

* Login Hours / Login IP Ranges
* Password Policies & some Session Settings
* Page Layout Assignment (keep via Record Type + layouts strategy)
* (Org-wide UI prefs, some classic-only toggles)

**Move to PS/PSG where possible:**

* Object CRUD, Field-level Security
* Record Type assignments
* App, Tab, and VF access
* Apex Class access
* Most System Permissions (check specific support)

---

# 9) Minimal data structures (in your cache/graph)

```json
// capability key examples
"obj:Case:CRUD:{C,R,U,D}",
"fls:Case.CloseDate__c:{R,E}",
"apex:ConnectSupportUtils:Execute",
"app:ServiceConsole:Visible",
"tab:Case:Visible",
"recordtype:Case.Incident:Assignable",
"sysperm:ModifyAllData:true"
```

* **Vertex types**: User, Profile, PermissionSet, PermissionSetGroup, Capability
* **Edges**: (User)-[:HAS_PROFILE]->(Profile), (User)-[:ASSIGNED]->(PS|PSG), (Profile/PS/PSG)-[:GRANTS]->(Capability)
* Lets you traverse, explain, and diff **who gets what from where**.

---

# 10) Quick JSforce pull (samples)

```js
// Users and their PSAs
const users = await conn.query(`
  SELECT Id, Username, ProfileId FROM User WHERE IsActive = true
`);
const psas = await conn.query(`
  SELECT AssigneeId, PermissionSetId FROM PermissionSetAssignment
`);
const psets = await conn.query(`
  SELECT Id, Name, Label, IsOwnedByProfile, PermissionSetLicenseId
  FROM PermissionSet
`);
```

**Object perms from Profile & PS** (via Tooling):

```js
const profObjPerms = await conn.tooling.query(`
  SELECT ParentId, SObjectType, PermissionsCreate, PermissionsRead,
         PermissionsEdit, PermissionsDelete
  FROM ObjectPermissions
  WHERE Parent.IsOwnedByProfile = true
`);

const psObjPerms = await conn.tooling.query(`
  SELECT ParentId, SObjectType, PermissionsCreate, PermissionsRead,
         PermissionsEdit, PermissionsDelete
  FROM ObjectPermissions
  WHERE Parent.IsOwnedByProfile = false
`);
```

**Field perms**:

```js
const fieldPerms = await conn.tooling.query(`
  SELECT ParentId, SObjectType, Field, PermissionsRead, PermissionsEdit
  FROM FieldPermissions
`);
```

**Apex access**:

```js
const apexAccess = await conn.tooling.query(`
  SELECT ParentId, ApexClass.Name
  FROM ApexClassAccess
`);
```

---

# 11) Tiny Python sketch (Jaccard & clustering seed)

```python
# assumes you built a dict: user_caps[user_id] = set(capability_keys)
from collections import defaultdict
import random

def jaccard(a, b):
    if not a and not b: return 1.0
    return len(a & b) / len(a | b)

# naive seed clusters per profile
def cluster_users_by_profile(profile_users, user_caps, threshold=0.85):
    clusters = []
    unassigned = set(profile_users)
    while unassigned:
        seed = unassigned.pop()
        group = {seed}
        seed_caps = user_caps[seed]
        to_remove = set()
        for u in unassigned:
            if jaccard(seed_caps, user_caps[u]) >= threshold:
                group.add(u); to_remove.add(u)
        unassigned -= to_remove
        clusters.append(group)
    return clusters
```

Use this as a **first pass**, then upgrade to **MinHash + LSH** and a density-based algorithm to handle noise/outliers.

---

# 12) AI deep analysis hooks

* **Explainability**: For each recommendation, generate human-readable **rationales** and **risk notes** (“these users have created Case records in last 30 days; removing ‘C’ requires compensating PS”).
* **What-if**: Let the user select a proposed **PSG** per cohort; re-simulate instantly; display **capability gains/losses** and a **Pass/Fail** checklist.
* **Auto-fixes**: Offer **Muting PS** when most of a PSG is right but 1–2 perms must be suppressed for a subset.

---

# 13) UI blueprint (admin-friendly)

* **Overview (Profiles heatmap)**: profile size, drift %, redundancy score.
* **Cohorts view**: clusters per profile, top 10 common capability bundles.
* **Recommendation pane**: proposed PS bricks + PSGs, assignments, impact diff.
* **Simulator**: before/after matrix, red/amber/green risks, recent usage overlay.
* **Execute**: Sandbox deployment plan with **Downloadable manifest** (JSON/YAML), approval gate, and **Rollback** button.

---

# 14) Rollout playbook

1. **Ingest & Baseline** → 2) **Drift/Redundancy reports** → 3) **Cohort clustering** →
2. **PS/PSG design (bricks + muting)** → 5) **AI explanation + admin edits** →
3. **Dry-run & simulate** → 7) **Sandbox apply & validate** → 8) **Prod phased rollout** → 9) **Continuous drift watch**.

---

If you want, I can generate:

* the **capability key schema** (TypeScript types/JSON Schema),
* a **PS/PSG naming convention** set,
* a **sandbox execution manifest** template,
* or a **Node (JSforce) ingester** that builds the user×capability matrix and produces first-pass clusters.
# AI-First Profile→Permission Sets Consolidation — Complete Design

Below is the merged “perfect model”: your **profile-first, capability-graph** approach combined with an **AI-orchestrated, prompt-driven analysis** that chooses the right algorithms internally and produces a deployable plan for sandbox execution and safe rollout.

---

## 1) Target Outcomes

* **Minimize & stabilize Profiles** (keep only what must remain on profiles).
* **Consolidate access into modular Permission Sets (PS) and Permission Set Groups (PSG)** with **Muting PS** for exceptions.
* **Continuously detect drift** and auto-recommend fixes.
* **AI-generated plan** you can **simulate, execute in sandbox, validate, and roll back**.

---

## 2) High-Level Architecture (fits OrgAgent)

**Ingestion (existing)**

* Pull Users, Profiles, Permission Sets/Groups/Muting, PSLs, ObjectPerms, FieldPerms, ApexClassAccess, App/Tab/RT access (via JSforce Tooling/REST).
* Store into your **Context Fabric** (Redis tiers) and **Metadata Graph** (Arango).

**Normalization → Capability Graph**

* Convert all grants into **atomic capability keys** (boolean feature space):

  * `obj:<SObject>:CRUD:{C,R,U,D}`
  * `fls:<SObject>.<Field>:{R,E}`
  * `sysperm:<PermName>:true`
  * `apex:<ClassName>:Execute`
  * `tab:<TabName>:Visible`
  * `app:<AppName>:Visible`
  * `recordtype:<SObject>.<RT>:Assignable`

**AI Analysis Layer (declarative prompts)**

* Provide compact JSON contexts (users×capabilities, profile baselines, PSL constraints).
* The **Prompt Engine** instructs the model to:

  * baseline by profile,
  * detect drift/outliers,
  * cluster similar users,
  * propose **PS bricks** and **PSGs**,
  * generate **muting maps** and **assignment plans**,
  * emit **sandbox execution manifest** + **risk assessment**.

**Execution & Validation (existing OrgAgent executors)**

* Apply manifest to sandbox (Metadata API + Tooling).
* Recompute effective access; run functional smoke tests; confirm PSL/license gates; produce **diffs + pass/fail**.
* Rollback with stored manifest if needed.

**Continuous Watch**

* Nightly/weekly drift watch job → AI re-analysis → change recommendations.

---

## 3) Profile-First Baseline & What Stays on Profiles

**Keep on Profiles** (not supported or poor fit in PS):

* Login Hours / IP Ranges / some Session & Password policies
* Page Layout assignment (layout mapping stays via profile; RT assignment can move to PS)
* Misc. legacy UI prefs

**Move to PS/PSG**:

* Object CRUD, FLS, Record Types (assignable), App/Tab access, ApexClass access, most System Perms (validate support)

---

## 4) Deliverables & Data Contracts

### 4.1 AI Analysis Output (canonical contract)

```json
{
  "profilesAnalyzed": 42,
  "driftSummary": [
    {
      "profileId": "00eP...AAA",
      "profileName": "Custom Support",
      "users": 183,
      "driftRate": 0.31,
      "topRedundantCaps": ["obj:Case:CRUD:{R,U}", "sysperm:ViewAllData:true"],
      "keepOnProfile": ["loginHours", "ipRanges"]
    }
  ],
  "clusters": [
    {
      "clusterId": "C-T1SD-001",
      "profileScope": ["Custom Support"],
      "users": ["005U...1","005U...2","005U...8"],
      "centroidCapsSample": ["obj:Case:CRUD:{C,R,U}", "fls:Case.Subject:{R,E}", "apex:SupportUtils:Execute"],
      "recommendedPSBricks": [
        {"name": "PS-Case-CRU", "caps": ["obj:Case:CRUD:{C,R,U}"]},
        {"name": "PS-Case-FLS-Core", "caps": ["fls:Case.Subject:{R,E}","fls:Case.Description:{R}"]},
        {"name": "PS-Apex-SupportUtils", "caps": ["apex:SupportUtils:Execute"]}
      ],
      "recommendedPSG": {
        "name": "PSG-Tier1-ServiceDesk",
        "components": ["PS-Case-CRU", "PS-Case-FLS-Core", "PS-Apex-SupportUtils"],
        "muting": [
          {"mute": "fls:Case.Description:{R}", "forUsers": ["005U...8"]}
        ]
      },
      "confidence": 0.93,
      "rationale": "High Jaccard overlap on Case access; minor FLS exception for one user"
    }
  ],
  "removalCandidates": [
    {
      "profileId": "00eP...AAA",
      "permission": "sysperm:ViewAllData:true",
      "reason": "Duplicated widely via PS; moving fully to PS improves auditability",
      "risk": "HIGH",
      "compensateWithPS": "PS-Sys-ViewAllData"
    }
  ],
  "pslRequirements": [
    {
      "psName": "PS-Knowledge-User",
      "pslName": "Knowledge User",
      "assigneesMissingLicense": ["005U...99"]
    }
  ],
  "sandboxManifest": { /* see section 4.2 */ }
}
```

### 4.2 Sandbox Execution Manifest (idempotent)

```yaml
version: 1
transactionId: txn-2025-10-19-001
targets:
  permissionSets:
    - name: PS-Case-CRU
      label: "Case – Create/Read/Update"
      capabilities:
        - obj:Case:CRUD:{C,R,U}
    - name: PS-Case-FLS-Core
      label: "Case – Core FLS"
      capabilities:
        - fls:Case.Subject:{R,E}
        - fls:Case.Description:{R}
    - name: PS-Apex-SupportUtils
      label: "Apex – Support Utilities"
      capabilities:
        - apex:SupportUtils:Execute
  permissionSetGroups:
    - name: PSG-Tier1-ServiceDesk
      label: "Tier 1 – Service Desk"
      components: [PS-Case-CRU, PS-Case-FLS-Core, PS-Apex-SupportUtils]
      muting:
        - mute: fls:Case.Description:{R}
          users: [005U...8]
  assignments:
    - userId: 005U...1
      grant: [PSG-Tier1-ServiceDesk]
    - userId: 005U...8
      grant: [PSG-Tier1-ServiceDesk]
  profilesToStrip:
    - profileId: 00eP...AAA
      removeCapabilities:
        - obj:Case:CRUD:{C,R,U}
        - sysperm:ViewAllData:true
  prerequisites:
    - type: PSL
      name: Knowledge User
      assignToUsers: [005U...1, 005U...8]
guards:
  forbidLossOf:
    - obj:Case:CRUD:{R}
    - sysperm:RunReports:true
simulation:
  sampleUsersPerCluster: 5
  usageLookbackDays: 90
rollback:
  mode: atomic
  snapshotRef: snap-2025-10-19-pre
```

> Your executor already knows how to translate **capability keys** into actual Metadata API components (ObjectPermissions, FieldPermissions, ApexClassAccess, etc.). The manifest is the single source of truth for apply/rollback.

---

## 5) Prompt Set (macro-style, no JSON prompts)

### 5.1 System Prompt — Security Architect

```
ROLE: Expert Salesforce Security Architect
CONTEXT: You analyze large-scale User/Profile/PermissionSet data to minimize Profiles and migrate access into modular Permission Sets and Permission Set Groups with Muting where needed.
RULES:
- Keep on Profile only what cannot be moved (login hours, IP ranges, password/session policies, page layout assignment).
- Everything else should move to PS/PSG with clean modular decomposition (Object CRUD, FLS, RTs, Apex, Tabs/Apps, most system perms).
- Enforce PSL prerequisites and license constraints.
OUTPUT: Produce clustered cohorts, PS bricks, PSGs, muting plans, profile strip candidates, and a sandbox execution manifest.
```

### 5.2 Planning Prompt — Profile Baseline & Drift

```
GOAL: Baseline each Profile, detect drift, and identify redundant capabilities currently on Profiles that should move to PS.
INPUTS:
- profileBaselines, userEffectiveCaps, pslCatalog, supportMatrix
TASKS:
1) For each Profile, compute driftRate and list topRedundantCaps.
2) Propose "keepOnProfile" vs "moveToPS".
3) Identify cross-profile common bundles ripe for PS reuse.
RISK: Flag any capability whose removal could break access used in the last 90 days.
```

### 5.3 Execution Prompt — Clusters → PS/PSG Plan

```
GOAL: Group users into clusters by effective capability overlap. Decompose clusters into reusable Permission Set "bricks". Compose PSGs from bricks. Use Muting PS to carve exceptions.
POLICY:
- Prefer coarse-grained bricks by domain (Object CRUD, FLS sets, Apex bundles).
- Isolate toxic perms (ModifyAllData, ManageUsers) in dedicated, explicit PS bricks.
- Make PSL dependencies explicit.
DELIVERABLES:
- clusters[], recommendedPSBricks[], recommendedPSGs[], muting[], assignments[], profilesToStrip[], pslRequirements[], sandboxManifest (idempotent).
```

### 5.4 Validation Prompt — Post-Apply Checks

```
GOAL: Assess sandbox apply results.
INPUTS: beforeCaps, afterCaps, uiSmokeResults, querySmokeResults, errorLogs
TASKS:
- Compute capability deltas by user.
- Classify impact (GREEN no-loss, AMBER acceptable reduction, RED unexpected loss).
- Recommend rollback or minor patch bricks/muting where needed.
```

---

## 6) Naming & Composition Conventions

* **PS bricks**: `PS-<Domain>-<Scope>`

  * `PS-Case-CRU`, `PS-Case-FLS-Core`, `PS-Analytics-View`, `PS-Sys-ModifyAllData`
* **PS Groups**: `PSG-<Role>-<Level>`

  * `PSG-Tier1-ServiceDesk`, `PSG-BackOffice-AR`
* **Muting PS** inside a PSG: `PSM-<PSG>-<Exception>` (auto-generated; internal)
* **Descriptions** must include business intent + audit note (“Grants Case create/update for T1 desk”).

---

## 7) Guardrails & Feasibility

* **License/PSL checks**: enforce before assignment (contract includes `pslRequirements`).
* **Prohibit silent capability loss**: manifest `guards.forbidLossOf` lists invariants.
* **Toxic perms isolation**: dedicated PS bricks, explicit approvals.
* **Idempotency & Rollback**: transactionId + pre-snapshot + reverse manifest.

---

## 8) UI/Workflow (Admin-friendly)

1. **Profiles Heatmap**: size, drift %, redundancy score, recommended strip list.
2. **Cohorts View**: clusters per profile + cross-profile; show PS bricks & PSGs.
3. **Impact Simulator**: before/after matrix, usage overlay (last 90d), risk flags.
4. **Execute to Sandbox**: show manifest; require PSL grants; run smoke tests.
5. **Review Results**: GREEN/AMBER/RED, drill into diffs; approve/rollback.
6. **Schedule Drift Watch**: recurring AI analysis, show incremental deltas.

---

## 9) Minimal Business-Service Interfaces (augment only; no backend redesign)

* **PermissionAnalysisService.runProfileFirstAnalysis(ctx)**
  Input: graphs + support matrix → Output: `driftSummary`, `clusters`, `removalCandidates`.
* **PermissionRecommendationService.buildPlan(ctx, analysis)**
  Output: `recommendedPSBricks`, `PSGs`, `muting`, `assignments`, `profilesToStrip`, `pslRequirements`, `sandboxManifest`.
* **SandboxExecutor.apply(manifest)** → `applyResult` (snap refs, logs)
* **PostValidator.validate(before, after, logs)** → `impactReport` with RAG status
* **RollbackManager.revert(transactionId)**

These align with your orchestrator’s plan-task-execution flow and your macro prompts.

---

## 10) Rollout Playbook

1. **Ingest & Baseline**
2. **AI Drift Analysis (profile-first)**
3. **AI Cohort Clustering & Plan Synthesis**
4. **Sandbox Simulation & Guard Checks**
5. **Apply + Validate + Patch (muting/bricks)**
6. **Approved Promotion to Prod (phased)**
7. **Continuous Drift Watch + Auto-recommendations**

---

If you want, I can generate ready-to-drop **prompt files** (System / Planning / Execution / Validation) and a **starter capability-to-metadata mapping table** your executor uses to translate capability keys into concrete Metadata API elements.
Awesome — here’s a ready-to-drop **Risk Matrix Blueprint** you can plug into OrgAgent today. It’s AI-friendly (promptable), metadata-grounded (Tooling/REST/Metadata/Shield), and execution-aware (pre/post deltas).

---

# Risk Matrix Blueprint (for Profile/PS/PSG Consolidation)

## 1) Categories, Signals, Default Weights

| Cat                          | Key                   | What it measures                                             | Primary signals (API/Obj)                                                             | Default weight                   |
| ---------------------------- | --------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------- | -------------------------------- |
| Over-Privileged System Perms | `sys.toxicPerms`      | Users with powerful perms (e.g., ModifyAllData, ManageUsers) | `Profile`, `PermissionSet`, `PermissionSetAssignment`, `SetupAuditTrail` (changes)    | **+10** per toxic perm           |
| Broad Object CRUD            | `obj.overCrud`        | Full CRUD on sensitive/PII objects                           | `ObjectPermissions`, `FieldPermissions`, `FieldDefinition.DataSensitivityLevel`       | **+9**                           |
| Excessive FLS                | `fls.excess`          | Edit on sensitive fields; Read where restricted              | `FieldPermissions`, `FieldDefinition` (+ Data Classification)                         | **+8**                           |
| Profile Drift                | `profile.drift`       | Intra-profile variance of effective caps                     | Your user×cap set vs. profile baseline                                                | **+8** (scaled by drift %)       |
| Unused Access                | `access.unused`       | Perms not exercised in N days                                | `EventLogFile`/Real-Time Events + last use; `LoginHistory`                            | **+6** (decays risk if unused*)  |
| Integration Surface          | `api.exposure`        | API perms on human users; Apex exec + Connected Apps         | `PermissionSet` (API perms), `ApexClassAccess`, `ConnectedApplication`, `AuthSession` | **+5**                           |
| Weak Auth/Posture            | `auth.weak`           | MFA off, permissive sessions, weak health settings           | **Metadata** `SecuritySettings` (mdapi), `SecurityHealthCheck` score                  | **+7**                           |
| Data Export/Report Risk      | `export.risk`         | High-volume exports (reports/API)                            | `EventLogFile` (ReportExport, API, URI)                                               | **+7**                           |
| Anomalous Behavior           | `behavior.anomaly`    | Spikes, geo anomalies, failed logins                         | `LoginEvent`, `LoginHistory`, RTEM anomalies                                          | **+6**                           |
| Admin Concentration          | `admin.concentration` | Admin perms concentrated in few users                        | Aggregate of sys perms across org                                                     | **+4** (scaled)                  |
| Inactive Stale Users         | `user.stale`          | Inactive > N days with active perms                          | `User.IsActive`, last login                                                           | **+3** (mitigate by deprovision) |
| Compensating Controls        | `controls.compensate` | Encryption, Data Mask, Field Audit Trail                     | **Shield**/Metadata flags                                                             | **−5** (reduces risk)            |

* You can invert unused access to *reduce* risk or treat “unused but powerful” as **latent risk** (choose policy).

---

## 2) Scoring Formula (deterministic + explainable)

For each **User** (and rollups for Profile/PS/PSG/org):

```
risk(user) = clip_0_100(
  Σ weight_i * indicator_i(user) 
  + Σ weight_i * scale_i(user) 
  + controls_offset(user)
)
```

* `indicator_i` → 0/1 (e.g., has ModifyAllData)
* `scale_i` → 0..1 scaler (e.g., drift %, export volume normalized)
* `controls_offset` → negative offsets if Shield/Encryption/Data Mask present

**Severity bands (defaults):**

* 0–24 = Low, 25–49 = Medium, 50–74 = High, 75–100 = Critical

---

## 3) Policy Config JSON (weights, thresholds, mappings)

Use this as the **authoritative config** (store in Redis/Arango). Your AI prompts and executors read from this.

```json
{
  "version": "1.0",
  "lookbackDays": 90,
  "severityBands": { "low": [0,24], "medium": [25,49], "high": [50,74], "critical": [75,100] },
  "weights": {
    "sys.toxicPerms": 10,
    "obj.overCrud": 9,
    "fls.excess": 8,
    "profile.drift": 8,
    "access.unused": 6,
    "api.exposure": 5,
    "auth.weak": 7,
    "export.risk": 7,
    "behavior.anomaly": 6,
    "admin.concentration": 4,
    "user.stale": 3,
    "controls.compensate": -5
  },
  "toxicPerms": [
    "ModifyAllData","ViewAllData","ManageUsers","AuthorApex","CustomizeApplication",
    "ModifyAllRecords","ManageProfilesPermissionsets","ModifyMetadata"
  ],
  "sensitiveObjectPatterns": ["^Account$", "^Contact$", ".*__c$"],
  "sensitiveFieldLevels": ["CONFIDENTIAL","RESTRICTED","PII","PHI"],
  "authWeakSettings": {
    "requireMfa": true,
    "minSessionTimeoutMins": 30,
    "lockoutThresholdMax": 5
  },
  "exportRiskEvents": ["ReportExport","API","URI"],
  "anomalySignals": { "failedLoginsSpike": 5, "geoImpossibleTravelMins": 60 },
  "controls": { "platformEncryption": true, "fieldAuditTrail": true, "dataMaskInSandbox": true },
  "policy": {
    "treatUnusedPowerPermsAsLatentRisk": true,
    "maxAdminPermsPer100Users": 2
  }
}
```

---

## 4) Computed Entity Risk Schema (results you persist)

```json
{
  "entityType": "User|Profile|PS|PSG|Org",
  "entityId": "005xxxxxxxxxxx",
  "asOf": "2025-10-19T20:00:00Z",
  "score": 78,
  "severity": "critical",
  "contributors": [
    { "key": "sys.toxicPerms", "weight": 10, "detail": ["ModifyAllData","ManageUsers"] },
    { "key": "fls.excess", "weight": 8, "detail": ["Contact.SSN__c:Edit"] },
    { "key": "auth.weak", "weight": 7, "detail": ["MFA disabled", "SessionTimeout=8h"] }
  ],
  "controlsApplied": ["platformEncryption"],
  "explanations": [
    "User has ModifyAllData and ManageUsers (toxic perms).",
    "User can edit PII field Contact.SSN__c.",
    "MFA disabled; session timeout exceeds policy."
  ],
  "recommendedActions": [
    "Move toxic perms to isolated PS; remove from profile.",
    "Create PS-FLS-Contact-Restrict; remove Edit on SSN__c.",
    "Enable MFA; reduce session timeout to 30 minutes."
  ],
  "prePostDelta": { "before": 91, "after": 78 }
}
```

---

## 5) JSON Schema (for `RiskPolicyConfig`)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "RiskPolicyConfig",
  "type": "object",
  "required": ["version","weights","severityBands"],
  "properties": {
    "version": { "type": "string" },
    "lookbackDays": { "type": "integer", "minimum": 1 },
    "severityBands": {
      "type": "object",
      "properties": {
        "low": { "type": "array", "items": { "type": "integer" }, "minItems": 2, "maxItems": 2 },
        "medium": { "type": "array", "items": { "type": "integer" }, "minItems": 2, "maxItems": 2 },
        "high": { "type": "array", "items": { "type": "integer" }, "minItems": 2, "maxItems": 2 },
        "critical": { "type": "array", "items": { "type": "integer" }, "minItems": 2, "maxItems": 2 }
      },
      "additionalProperties": false
    },
    "weights": {
      "type": "object",
      "patternProperties": { "^[a-z]+\\.[a-z]+$": { "type": "number" } },
      "additionalProperties": false
    },
    "toxicPerms": { "type": "array", "items": { "type": "string" } },
    "sensitiveObjectPatterns": { "type": "array", "items": { "type": "string" } },
    "sensitiveFieldLevels": { "type": "array", "items": { "type": "string" } },
    "authWeakSettings": {
      "type": "object",
      "properties": {
        "requireMfa": { "type": "boolean" },
        "minSessionTimeoutMins": { "type": "integer" },
        "lockoutThresholdMax": { "type": "integer" }
      }
    },
    "exportRiskEvents": { "type": "array", "items": { "type": "string" } },
    "anomalySignals": {
      "type": "object",
      "properties": {
        "failedLoginsSpike": { "type": "integer" },
        "geoImpossibleTravelMins": { "type": "integer" }
      }
    },
    "controls": {
      "type": "object",
      "properties": {
        "platformEncryption": { "type": "boolean" },
        "fieldAuditTrail": { "type": "boolean" },
        "dataMaskInSandbox": { "type": "boolean" }
      }
    },
    "policy": {
      "type": "object",
      "properties": {
        "treatUnusedPowerPermsAsLatentRisk": { "type": "boolean" },
        "maxAdminPermsPer100Users": { "type": "number" }
      }
    }
  }
}
```

---

## 6) Mapping → Salesforce Data Sources

* **Profiles/PS/PSA/System Perms**: `Profile`, `PermissionSet`, `PermissionSetAssignment`, `SetupEntityAccess`, `ApexClassAccess`, `ApexPageAccess` (Tooling/REST)
* **Object & Field Perms**: `ObjectPermissions`, `FieldPermissions` (Tooling)
* **Field Sensitivity**: `FieldDefinition` (`DataSensitivityLevel`, `ComplianceGroup`, `DataOwner`) (Tooling/REST)
* **Security Settings / Health**: `SecuritySettings` via **Metadata API retrieve**; `SecurityHealthCheck` (Metadata retrieve result)
* **Events**: `EventLogFile` (REST) or **Real-Time Event Monitoring** (Streaming/Platform Events)
* **Login/Anomalies**: `LoginHistory`, `LoginEvent` (REST/Streaming)
* **Connected Apps / Sessions**: `ConnectedApplication`, `AuthSession` (REST)
* **Shield Controls**: Platform Encryption enabled (Metadata), Field Audit Trail (Metadata), Data Mask configured (Sandbox)

---

## 7) How AI Uses It (prompt snippets)

**System (Risk-aware execution):**

```
You are a Salesforce Security Architect.
Objective: Reduce total risk score while consolidating profiles into Permission Sets/Groups.
Constraints: Do not break daily operations. Respect PSL/license requirements.
Inputs: capability graph, RiskPolicyConfig, current risk scores, last-90-day usage.
Output: plan manifest (PS bricks, PSG composition, muting, profile strips) + expected risk deltas.
```

**Planner (Prioritize high-value fixes):**

```
Prioritize removing toxic system perms and sensitive-field Edit first.
If permission not used in 90 days AND is toxic, mark for removal or isolation PS with explicit approval.
Produce before/after risk comparison by user, profile, org.
```

---

## 8) Execution Guardrails (manifest additions)

Add to your manifest:

```yaml
guards:
  maxResidualRisk:
    user: 60        # any user >60 after apply ⇒ fail or require exception
    profileAvg: 45
  forbidResidualCaps:
    - sysperm:ModifyAllData:true
    - fls:Contact.SSN__c:{E}
  requireControlsForSensitive:
    - control: platformEncryption
      fields: [Contact.SSN__c, Account.TaxId__c]
```

---

## 9) KPIs (prove value after apply)

* **Risk Score Δ (Org)**: before vs after
* **# Users with Toxic Perms**: ↓ %
* **Sensitive-Field Edit Access**: ↓ %
* **Profile Count**: ↓
* **PS/PSG Coverage**: ↑ %
* **Security Health Check Score**: ↑
* **Incidents/Alerts from Events** (normalized): ↓

---

## 10) Example: Pre/Post (single user)

```json
{
  "userId": "005xx000001ABC",
  "before": { "score": 91, "contributors": ["sys.toxicPerms","fls.excess","auth.weak"] },
  "after":  { "score": 38, "contributors": ["api.exposure"], "notes": [
    "Removed ModifyAllData to PS-Sys-ModifyAllData and unassigned",
    "Created PS-FLS-Contact-Restrict, removed Edit on SSN__c",
    "Enabled MFA, session timeout set to 30m"
  ]}
}
```

---

This gives you a **deterministic, explainable** risk framework the AI can optimize against — and your executor can enforce with hard guardrails. If you want, I can also produce a **capability→Metadata mapping table** (exact XML elements per key) or a **starter manifest generator** that converts “contributors” into suggested PS bricks automatically.
