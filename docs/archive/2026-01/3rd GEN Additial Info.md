Perfect, let’s do both: some concrete AQL skeletons **and** a small “who writes what, in what order” playbook.

I’ll assume slightly generic names so your team can adapt:

* Core graph collections: `nodes`, `edges`

  * `nodes.type` ∈ `["Flow","Field","ApexClass",...]`
  * `nodes.orgId`, `nodes.snapshotId`
  * `nodes.isActive` (for flows), `nodes.isDeprecated` (for fields), etc.
  * you may already have this split by collection; they can just tweak.
* Intelligence collections (as we defined):

  * `motifs`
  * `pattern_instances`
  * `node_stats`
  * `recipe_executions`
  * `motif_recipe_stats`
  * `snapshots`

---

## 1. AQL templates

### 1.1 Motif detection: “Deprecated Field in Active Flow”

**Goal:** Find all `(Flow, Field)` pairs where:

* Flow is active
* Flow references a deprecated field
* For each match, upsert a `pattern_instances` document

Assumptions:

* `nodes`:

  * `type: "Flow" | "Field" | ...`
  * `orgId`, `snapshotId`
  * `isActive` (for flows)
  * `isDeprecated` (for fields)
* `edges`:

  * `_from`, `_to`, `type`
  * `type = "USES_FIELD"` for Flow→Field references

**Step 1: pure detector query**

```aql
// Motif: DeprecatedFieldInActiveFlow
LET motifId = "DeprecatedFieldInActiveFlow"

FOR f IN nodes
  FILTER f.type == "Flow"
  AND f.orgId == @orgId
  AND f.snapshotId == @snapshotId
  AND f.isActive == true

  FOR e IN edges
    FILTER e._from == f._id
    AND e.type == "USES_FIELD"

    FOR fld IN nodes
      FILTER fld._id == e._to
      AND fld.type == "Field"
      AND fld.isDeprecated == true

      RETURN {
        motifId,
        orgId: f.orgId,
        snapshotId: f.snapshotId,
        flowId: f._id,
        fieldId: fld._id
      }
```

**Step 2: upsert into `pattern_instances`**

You can wrap the above in a subquery and `UPSERT`:

```aql
LET motifId = "DeprecatedFieldInActiveFlow"

FOR m IN (
  FOR f IN nodes
    FILTER f.type == "Flow"
    AND f.orgId == @orgId
    AND f.snapshotId == @snapshotId
    AND f.isActive == true

    FOR e IN edges
      FILTER e._from == f._id
      AND e.type == "USES_FIELD"

      FOR fld IN nodes
        FILTER fld._id == e._to
        AND fld.type == "Field"
        AND fld.isDeprecated == true

        RETURN {
          motifId,
          orgId: f.orgId,
          snapshotId: f.snapshotId,
          nodeRefs: [
            { type: "Flow",  id: f._id },
            { type: "Field", id: fld._id }
          ]
        }
)
LET instanceKey = CONCAT(
  m.orgId, "::", m.snapshotId, "::", m.nodeRefs[0].id, "::", m.nodeRefs[1].id
)

UPSERT { _key: instanceKey }
INSERT {
  _key: instanceKey,
  motifId: m.motifId,
  orgId: m.orgId,
  snapshotId: m.snapshotId,
  status: "open",
  firstSeenAt: DATE_ISO8601(DATE_NOW()),
  lastSeenAt: DATE_ISO8601(DATE_NOW()),
  nodeRefs: m.nodeRefs,
  metrics: {
    timesDetected: 1,
    timesRemediatedAttempted: 0
  },
  relatedRecipeExecutionIds: [],
  notes: null,
  llmSummary: {
    instanceSummary: null,
    lastGeneratedAt: null,
    modelVersion: null
  }
}
UPDATE {
  lastSeenAt: DATE_ISO8601(DATE_NOW()),
  "metrics.timesDetected": OLD.metrics.timesDetected + 1
}
IN pattern_instances
```

You can vary the `_key` scheme; the important part is: **same match = same instance** across snapshots.

---

### 1.2 Updating `node_stats` from two snapshots

We’ll do this in **three passes**:

1. Update stats for nodes that changed between snapshots.
2. Update stats for nodes that did **not** change.
3. Recompute degree/importance.

Assumptions:

* `nodes` has per-snapshot rows (same logical node appears with same `nodeId`, different `snapshotId`).
* There is a `nodeId` field that’s stable across snapshots, e.g. `"Flow:MyFlowName"` or the Salesforce Id.
* You store a `hash` or `version` field on each node to cheaply test “changed vs not changed”.

#### 1.2.1. Changed nodes: bump `changeCount` and `totalSnapshots`

```aql
LET currentSnapshotId = @currentSnapshotId
LET previousSnapshotId = @previousSnapshotId

// Find nodes that exist in both snapshots and have changed
FOR cur IN nodes
  FILTER cur.snapshotId == currentSnapshotId
  LET prev = FIRST(
    FOR p IN nodes
      FILTER p.snapshotId == previousSnapshotId
      AND p.nodeId == cur.nodeId
      RETURN p
  )
  FILTER prev != null
  AND cur.hash != prev.hash   // or compare selected fields

  LET nsKey = cur.nodeId      // we key node_stats by nodeId

  UPSERT { _key: nsKey }
  INSERT {
    _key: nsKey,
    nodeId: cur.nodeId,
    nodeType: cur.type,
    orgId: cur.orgId,
    totalSnapshots: 1,
    changeCount: 1,
    volatility: 1.0,
    incidentCount: 0,
    lastIncidentAt: null,
    degreeIn: 0,
    degreeOut: 0,
    importanceScore: 0,
    lastSeenSnapshotId: currentSnapshotId,
    lastUpdatedAt: DATE_ISO8601(DATE_NOW())
  }
  UPDATE {
    totalSnapshots: OLD.totalSnapshots + 1,
    changeCount: OLD.changeCount + 1,
    volatility: (OLD.changeCount + 1) / (OLD.totalSnapshots + 1),
    nodeType: cur.type,
    orgId: cur.orgId,
    lastSeenSnapshotId: currentSnapshotId,
    lastUpdatedAt: DATE_ISO8601(DATE_NOW())
  }
  IN node_stats
```

#### 1.2.2. Unchanged nodes: bump only `totalSnapshots`

```aql
LET currentSnapshotId = @currentSnapshotId
LET previousSnapshotId = @previousSnapshotId

// Nodes that exist in both snapshots and did NOT change
FOR cur IN nodes
  FILTER cur.snapshotId == currentSnapshotId

  LET prev = FIRST(
    FOR p IN nodes
      FILTER p.snapshotId == previousSnapshotId
      AND p.nodeId == cur.nodeId
      RETURN p
  )
  FILTER prev != null
  AND cur.hash == prev.hash

  LET nsKey = cur.nodeId

  UPSERT { _key: nsKey }
  INSERT {
    _key: nsKey,
    nodeId: cur.nodeId,
    nodeType: cur.type,
    orgId: cur.orgId,
    totalSnapshots: 1,
    changeCount: 0,
    volatility: 0.0,
    incidentCount: 0,
    lastIncidentAt: null,
    degreeIn: 0,
    degreeOut: 0,
    importanceScore: 0,
    lastSeenSnapshotId: currentSnapshotId,
    lastUpdatedAt: DATE_ISO8601(DATE_NOW())
  }
  UPDATE {
    totalSnapshots: OLD.totalSnapshots + 1,
    volatility: OLD.changeCount / (OLD.totalSnapshots + 1),
    nodeType: cur.type,
    orgId: cur.orgId,
    lastSeenSnapshotId: currentSnapshotId,
    lastUpdatedAt: DATE_ISO8601(DATE_NOW())
  }
  IN node_stats
```

#### 1.2.3. Recompute degrees & importance

Assume:

* `edges` has `snapshotId`, `_from`, `_to`.
* We treat degree only within the current snapshot.

```aql
LET currentSnapshotId = @currentSnapshotId

// Out-degree
FOR e IN edges
  FILTER e.snapshotId == currentSnapshotId
  COLLECT nodeId = e._from INTO grp
  LET outDeg = LENGTH(grp)
  LET nsKey = nodeId
  UPDATE nsKey WITH {
    degreeOut: outDeg
  } IN node_stats

// In-degree
FOR e IN edges
  FILTER e.snapshotId == currentSnapshotId
  COLLECT nodeId = e._to INTO grp
  LET inDeg = LENGTH(grp)
  LET nsKey = nodeId
  UPDATE nsKey WITH {
    degreeIn: inDeg
  } IN node_stats

// Importance: simple example = normalized degree
FOR ns IN node_stats
  FILTER ns.lastSeenSnapshotId == currentSnapshotId
  LET deg = ns.degreeIn + ns.degreeOut
  UPDATE ns WITH {
    importanceScore: deg    // or normalized/weighted; do your math here
  } IN node_stats
```

You’ll probably want to wrap this in a Foxx service or external script and drive it per org.

---

## 2. Tiny dev playbook: jobs and order

This is the “who writes what, in what order” map for your team.

Think of it as your **graph intelligence pipeline**.

---

### Job 0 – Snapshot + core graph ingest (already done today)

**Responsibility:**

* Pull metadata from Salesforce for an `orgId`.
* Write / update:

  * `snapshots`
  * `nodes`
  * `edges`
  * (plus whatever else you already have: permissions, flows, etc.)

**Output collections:**

* `snapshots`
* `nodes`
* `edges`

**Trigger:**

* Scheduled per org, or user-initiated from UI / Admin Agent.

---

### Job 1 – Node stats updater

**Responsibility:**

* Compare `currentSnapshotId` vs `previousSnapshotId` for an org.
* Track volatility & importance.

**Reads:**

* `nodes`
* `edges`
* `snapshots`
* (optionally previous `node_stats`)

**Writes:**

* `node_stats`:

  * `totalSnapshots`
  * `changeCount`
  * `volatility`
  * `degreeIn`
  * `degreeOut`
  * `importanceScore`

**Trigger:**

* After each successful Snapshot ingest (Job 0).

---

### Job 2 – Motif detector(s)

**Responsibility:**

* For each defined motif “prototype” (like `DeprecatedFieldInActiveFlow`), run a detector query against `nodes` + `edges`.
* Upsert `pattern_instances`.

**Reads:**

* `nodes`
* `edges`
* `motifs` (pattern definitions; optional at first)

**Writes:**

* `pattern_instances` (upsert)
* Update `motifs.prevalence.*` (total/open/remediated counts).

**Trigger:**

* After Job 0 & Job 1 for a snapshot, per org.
* You can run multiple motif detector passes in one job.

---

### Job 3 – Recipe execution logger (already part of orchestrator)

**Responsibility:**

* Each time a Recipe runs (analysis, remediation, etc.), log it.

**Reads:**

* `motifs` (if run against a specific motif)
* `pattern_instances` (if run against specific instances)

**Writes:**

* `recipe_executions`
* Optionally update `pattern_instances.metrics.timesRemediatedAttempted`.

**Trigger:**

* Inline in your `Orchestrator` or `Recipe Runner`.

---

### Job 4 – Risk calculator

**Responsibility:**

* Turn motif + instance + node_stats + executions into a **riskScore** per Motif.

**Reads:**

* `motifs`
* `pattern_instances`
* `node_stats`
* `recipe_executions`

**Writes:**

* `motifs.riskScore`
* `motifs.prevalence.*` (lastEvaluatedAt)
* Optionally `motif_recipe_stats` (see next job or combine them).

**Trigger:**

* Nightly per org, or after a full round of motif detection + node_stats update.

A simple pass could:

* For each `motif`:

  * compute:

    * instance counts (open vs total),
    * fraction of instances tied to failed/overridden recipe_executions,
    * average `volatility` & `importanceScore` of the nodes in its instances.
  * compute `riskScore` via your formula.

---

### Job 5 – Motif-recipe stats aggregator (optional but recommended)

**Responsibility:**

* Learn which recipes work best for which motifs.

**Reads:**

* `recipe_executions`
* `pattern_instances`
* `motifs`

**Writes:**

* `motif_recipe_stats`
* Update `motifs.canonicalRecipeIds` based on `successRate` and minimum sample size.

**Trigger:**

* Nightly / low frequency batch.

---

### Job 6 – LLM explainer (explain-only)

**Responsibility:**

* Generate or refresh human-readable summaries for:

  * `motifs.llmSummary`
  * `pattern_instances.llmSummary`
  * maybe snapshot “what changed” summaries.

**Reads:**

* `motifs`
* `pattern_instances`
* `node_stats`
* `snapshots`

**Writes:**

* Only into `llmSummary` fields on those docs (derived, safe-to-erase cache).

**Trigger:**

* On-demand when an admin opens a view.
* Or scheduled “refresh stale summaries” pass.

**Critical rule:**

* This job **never** updates:

  * `riskScore`
  * `status`
  * `canonicalRecipeIds`
  * any structural state.
    It only writes explanatory text.

---

If you want, next step could be:

* I sketch one concrete **motif-risk calculator** AQL pass (just to make the math tangible), or
* A short **README.md** you can drop in your repo (`/docs/graph-intelligence-layer.md`) that explains this for the rest of the team.


## 1. Concrete AQL: Motif Risk Calculator

This pass computes a `riskScore` for **each motif** based on:

* how many instances it has,
* how many of those tie to failed or manually overridden recipes,
* average `volatility` and `importanceScore` of involved nodes.

You can tune the weights at the top (`alpha`, `beta`, `gamma`, `delta`).

Assumptions:

* `motifs`
* `pattern_instances` with:

  * `motifId`
  * `orgId`
  * `status`
  * `nodeRefs[]` with `id`
* `recipe_executions` with:

  * `patternInstanceIds[]`
  * `status` (`success`, `failure`, `manual_override`, `partial`)
* `node_stats` with:

  * `nodeId`
  * `volatility`
  * `importanceScore`

### AQL: compute and update `motifs.riskScore` + `prevalence`

```aql
// TUNE THESE WEIGHTS
LET alpha = 0.5   // weight for failure rate
LET beta  = 0.3   // weight for manual overrides
LET gamma = 0.1   // weight for avg volatility
LET delta = 0.1   // weight for avg importance

// Optional: scope by orgId
LET orgFilter = @orgId   // pass null for all orgs

FOR m IN motifs
  // collect instances for this motif (optionally per org)
  LET instances = (
    FOR pi IN pattern_instances
      FILTER pi.motifId == m._key
      AND (orgFilter == null OR pi.orgId == orgFilter)
      RETURN pi
  )

  LET instancesTotal = LENGTH(instances)
  LET instancesOpen = LENGTH(
    FOR pi IN instances
      FILTER pi.status == "open"
      RETURN 1
  )
  LET instancesRemediated = LENGTH(
    FOR pi IN instances
      FILTER pi.status == "remediated"
      RETURN 1
  )
  LET instancesIgnored = LENGTH(
    FOR pi IN instances
      FILTER pi.status == "ignored"
      RETURN 1
  )

  // collect recipe executions tied to these instances
  LET instanceIds = (
    FOR pi IN instances
      RETURN pi._key
  )

  LET executions = (
    FOR re IN recipe_executions
      FILTER LENGTH(re.patternInstanceIds) > 0
      AND LENGTH(
        INTERSECTION(re.patternInstanceIds, instanceIds)
      ) > 0
      RETURN re
  )

  LET executionsTotal = LENGTH(executions)
  LET executionsFailure = LENGTH(
    FOR re IN executions
      FILTER re.status == "failure"
      RETURN 1
  )
  LET executionsManualOverride = LENGTH(
    FOR re IN executions
      FILTER re.status == "manual_override"
      RETURN 1
  )

  // basic rates (avoid div by zero)
  LET failureRate = executionsTotal > 0
    ? executionsFailure / executionsTotal
    : 0

  LET manualRate = executionsTotal > 0
    ? executionsManualOverride / executionsTotal
    : 0

  // collect node stats for nodes involved in instances
  LET allNodeIds = UNIQUE(
    FLATTEN(
      FOR pi IN instances
        RETURN (
          FOR r IN pi.nodeRefs
            RETURN r.id
        )
    )
  )

  LET nodeStats = (
    FOR ns IN node_stats
      FILTER ns.nodeId IN allNodeIds
      RETURN ns
  )

  LET avgVol = LENGTH(nodeStats) > 0
    ? AVERAGE(FOR ns IN nodeStats RETURN ns.volatility)
    : 0

  LET avgImportance = LENGTH(nodeStats) > 0
    ? AVERAGE(FOR ns IN nodeStats RETURN ns.importanceScore)
    : 0

  // final risk score
  LET baseRisk = alpha * failureRate
               + beta  * manualRate
               + gamma * avgVol
               + delta * avgImportance

  LET riskScore = baseRisk   // could clamp or normalize if you want

  // UPDATE motif
  UPDATE m WITH {
    riskScore,
    prevalence: {
      instancesTotal,
      instancesOpen,
      instancesRemediated,
      instancesIgnored,
      lastEvaluatedAt: DATE_ISO8601(DATE_NOW())
    }
  } IN motifs
```

You can:

* run this **per org** (pass `@orgId`),
* or globally (`@orgId = null`) and interpret `riskScore` as “global risk”.

---

## 2. `README.md` for `/docs/graph-intelligence-layer.md`

Here’s something you can drop straight into your repo and tweak names.

````md
# Graph Intelligence Layer

## 1. What This Is

The **Graph Intelligence Layer** is the part of Servient that:

- detects recurring patterns in the metadata graph (“motifs”),
- tracks where they occur across orgs and snapshots,
- measures how volatile and important different nodes are,
- scores the risk of each motif,
- and feeds that back into analysis / remediation flows and the UI.

This is **not** an AI black box. It’s mostly:

- Arango collections,
- AQL jobs,
- and some simple statistics.

The LLM is used only to **explain** what we’ve found in human language, not to drive decisions or store state.

---

## 2. Core Concepts

### 2.1. Motifs

A **Motif** is a named structural pattern in the graph, e.g.:

- “Deprecated field used in an active flow”
- “Active flow that has no test coverage”
- “Permission set that grants broad access to a sensitive object”

Motifs are stored in the `motifs` collection.

Key fields:

- `_key`: stable id, e.g. `DeprecatedFieldInActiveFlow`
- `name`, `description`
- `category`, `severity`
- `patternId`: optional link to a structural pattern definition
- `canonicalRecipeIds[]`: recipes that are the preferred fix for this motif
- `riskScore`: numeric risk (computed by a job)
- `prevalence`: counts of instances (open, remediated, ignored)
- `llmSummary`: optional explanation text (derived, safe to delete)

### 2.2. Pattern Instances

A **PatternInstance** is one concrete occurrence of a motif in a specific org + snapshot.

Example:  
“Org 00D…, snapshot snap_2025-12-02, Flow X -> Field Y (deprecated).”

Stored in `pattern_instances`:

- `motifId`: FK → `motifs._key`
- `orgId`
- `snapshotId`
- `status`: `open | remediated | ignored`
- `nodeRefs[]`: which nodes are involved (flows, fields, apex, etc.)
- `metrics.timesDetected`: how many snapshots we’ve seen this recurrence in
- `relatedRecipeExecutionIds[]`: fix attempts
- `llmSummary`: optional per-instance explanation

### 2.3. Node Stats

`node_stats` tracks how each node behaves over time:

- `totalSnapshots`: how many snapshots we’ve seen it in
- `changeCount`: # snapshots where it changed vs previous
- `volatility`: `changeCount / totalSnapshots`
- `incidentCount`: how many pattern instances it’s involved in
- `degreeIn` / `degreeOut`: structural degree in the graph
- `importanceScore`: simple centrality / importance measure

This lets us talk about:

- “This flow is highly volatile and participates in many risky motifs.”
- “This field is stable and rarely involved in incidents.”

### 2.4. Recipe Executions

`recipe_executions` logs the outcome of each remediation / analysis run:

- `recipeId`
- `orgId`, `snapshotId`
- `status`: `success | failure | partial | manual_override`
- `boundNodeIds[]`: which nodes were touched
- `patternInstanceIds[]`: which instances we were trying to fix
- `metrics`: duration, steps, etc.

This is the data we use to answer:

> “For this motif, which recipes actually work in the real world?”

### 2.5. Motif / Recipe Stats

`motif_recipe_stats` is an optional helper collection that aggregates:

- how often a given `recipeId` is used for a given `motifId`,
- how often it succeeds vs fails,
- and whether we should treat it as “recommended” for this motif.

---

## 3. Jobs and Flow

### 3.1. Snapshot + Core Graph Ingest (Job 0)

**Responsibility**

- Pull metadata from Salesforce and write:

  - `snapshots`
  - `nodes`
  - `edges`
  - plus any other core collections we already use.

**Run after**

- Ingestion completes for an `orgId` and `snapshotId`.

---

### 3.2. Node Stats Updater (Job 1)

**Responsibility**

- Compare `currentSnapshotId` vs `previousSnapshotId` per org.
- Update `node_stats`:

  - `totalSnapshots`
  - `changeCount`
  - `volatility`
  - `degreeIn` / `degreeOut`
  - `importanceScore`

**Reads**

- `nodes`, `edges`, `snapshots`, existing `node_stats`.

**Writes**

- `node_stats`.

---

### 3.3. Motif Detectors (Job 2)

**Responsibility**

- For each motif definition, run an AQL detector to find matching structures.
- Upsert `pattern_instances` for each match.
- Update `motifs.prevalence.*`.

**Reads**

- `nodes`, `edges`, `motifs`.

**Writes**

- `pattern_instances`
- `motifs.prevalence`.

**Example**  
Motif: `DeprecatedFieldInActiveFlow`  
Detector: find active flows that reference fields where `isDeprecated = true`.

---

### 3.4. Recipe Execution Logger (Job 3 / inline)

**Responsibility**

- Every time the Orchestrator runs a recipe, log it.

**Reads**

- `motifs`, `pattern_instances` (for context).

**Writes**

- `recipe_executions`.
- Optionally updates `pattern_instances.metrics.timesRemediatedAttempted`.

This is typically called from inside the recipe execution pipeline.

---

### 3.5. Risk Calculator (Job 4)

**Responsibility**

- For each motif (and optionally per org):

  - compute:

    - how many instances exist,
    - how many are tied to failed / overridden recipe executions,
    - average `volatility` and `importanceScore` of involved nodes,
  - produce a `riskScore`.

**Reads**

- `motifs`
- `pattern_instances`
- `recipe_executions`
- `node_stats`

**Writes**

- `motifs.riskScore`
- `motifs.prevalence.lastEvaluatedAt`.

**Formula (example, configurable)**

```text
failureRate = executionsFailure / executionsTotal
manualRate  = executionsManualOverride / executionsTotal

avgVol       = average(node_stats.volatility for involved nodes)
avgImportance = average(node_stats.importanceScore for involved nodes)

riskScore = α * failureRate
          + β * manualRate
          + γ * avgVol
          + δ * avgImportance
````

Weights `α, β, γ, δ` are configured in the AQL job.

---

### 3.6. Motif / Recipe Aggregator (Job 5 – optional)

**Responsibility**

* Aggregate `recipe_executions` to derive `motif_recipe_stats`:

  * success rate per (motif, recipe),
  * mark recommended recipes.

**Reads**

* `recipe_executions`, `pattern_instances`.

**Writes**

* `motif_recipe_stats`
* optionally `motifs.canonicalRecipeIds[]`.

---

## 4. LLM: What It Does and Does Not Do

### 4.1. Allowed

The LLM is only used to **generate human-readable text** from structured data:

* explain what a given motif means,
* summarize a specific pattern instance,
* draft step-by-step remediation guides (based on our data and recipes),
* explain “what changed” between two snapshots.

Generated text is stored under `llmSummary` fields:

* `motifs.llmSummary`
* `pattern_instances.llmSummary`
* (optional) `snapshots.llmSummary`.

These are **derived** and can be deleted and regenerated at any time.

### 4.2. Not allowed

The LLM **never**:

* creates or deletes motifs,
* sets `riskScore`,
* changes `status` of `pattern_instances`,
* changes which recipe is canonical,
* mutates structural collections (`nodes`, `edges`, `node_stats`, `recipe_executions`).

All “learning” lives in Arango collections and AQL jobs.
The LLM is a describer and planner on top.

---

## 5. How This Shows Up in the Product

This layer powers:

* “Top risky motifs for this org”
* “Where does this motif occur?”
* “Which flows / fields are volatile hotspots?”
* “Which recipes are actually working to fix this pattern?”
* Natural language explanations and remediation plans driven by real graph data.

It is **incremental** and **explainable**:

* You can inspect the raw AQL queries.
* You can inspect the docs in `motifs`, `pattern_instances`, `node_stats`, etc.
* You can tune the risk formula and thresholds without touching any AI prompts.

```

If you want, I can next:

- add a short “For Devs: First Motif to Implement” section (with concrete tasks),
- or draft a separate `MOTIF_DETECTORS.md` documenting how to write new motif detector queries.
::contentReference[oaicite:0]{index=0}
```
