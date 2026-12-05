Here’s a first “master doc” version plus some SVG diagrams you can drop into files and open directly. Then we can iterate.

---

# OrgAgent / Servient Metadata Graph Architecture

### Canonical Base Graph, Views, Intents, Sharding, and Caching

## 1. Problem & Motivation

You started with **separate, purpose-built graphs**:

* Compliance graph
* Permissions graph
* Field impact graph
* Possibly others (automation, notifications, etc.)

That worked for **single-domain** questions, but:

* Cross-domain questions (“Which compliance-sensitive fields are overexposed via permissions and heavily used in automations?”) require stitching across graphs.
* Level-3 NLS (“ask anything about my metadata and risk”) becomes brittle, because the system/LLM has to:

  * pick the *right* graph(s),
  * and manually reconcile the results.
* Each graph has its own ingestion, precompute, and caching quirks → operational sprawl.

You’ve also got:

* Hard tenancy boundaries (no cross-customer data mixing).
* A planned **cluster sharded by `orgId`**.
* A 5-level cache, but user/context profiles and views aren’t first-class in its key space.

You want:

> A **single, canonical metadata graph**, sharded by org, with **logical views** and **intent-aware query recipes**, so Level-1/2/3 interactions all use the same engine.

---

## 2. Target Architecture: Big Picture

**Core ideas:**

1. **One canonical metadata graph**:

   * All orgs’ metadata lives in the same schema,
   * Every node and edge tagged with `orgId` and `type`.

2. **Logical views over the base graph**:

   * `automation_view`, `field_impact_view`, `permissions_view`, `compliance_view`, etc.
   * Views are *config* (what node/edge types are relevant and how to traverse).

3. **Intent IR (Intermediate Representation)**:

   * Natural Language → **Intent IR** → **View** → **Graph recipe** → Query → Results.
   * The LLM picks **what** we’re doing (`intent_type`), the engine decides **how**.

4. **Org-sharded cluster**:

   * `orgId` is the shard key.
   * Every query includes an `orgId` filter, preserving tenant isolation.

5. **Cache keyed by (orgId, view, intent, parameters)**:

   * Reuse graph slices and query results across levels and sessions.
   * Profiles and views become first-class cache dimensions.

---

## 3. Canonical Metadata Graph Model

### 3.1 Vertex Model

Single vertex collection (or multiple, but conceptually unified) with typed nodes:

* **Common fields**:

  * `orgId` – tenant/org identifier (also shard key).
  * `type` – `"Object" | "Field" | "Flow" | "Trigger" | "ApexClass" | "WorkflowRule" | "EmailTemplate" | "PermissionSet" | "Profile" | "ValidationRule" | "FormulaField" | ...`
  * `name` / `fullName`
  * `namespace` (for managed packages)
  * `metadata` – JSON blob for type-specific attributes.

Example:

```json
{
  "_key": "Account.ERP_ID__c",
  "orgId": "00Dxxx",
  "type": "Field",
  "name": "ERP_ID__c",
  "parentObject": "Account",
  "metadata": {
    "dataType": "Text",
    "required": true,
    "label": "ERP ID",
    "complianceTags": ["PII", "ExternalIdentifier"]
  }
}
```

### 3.2 Edge Model

One or more edge collections with typed relationships:

* `TRIGGERS` (Object → Flow/Trigger/WorkflowRule/ProcessBuilder)
* `CALLS` (Flow/Trigger/Apex → ApexClass, or Flow → Subflow)
* `READS_FIELD` (Flow/Apex/Trigger/ValidationRule/FormulaField → Field)
* `WRITES_FIELD` (Flow/Apex/Trigger → Field)
* `DEPENDS_ON` (FormulaField/ValidationRule → Field/Object)
* `GRANTS_OBJECT_ACCESS`, `GRANTS_FIELD_ACCESS` (Perm/Profile → Object/Field)
* `CLASSIFIED_AS` (Field → ComplianceCategory)
* `USES_TEMPLATE` (WorkflowRule/Flow/Apex → EmailTemplate)
* `BELONGS_TO_PACKAGE` (Artifact → PackageVersion)
* etc.

Every edge also has `orgId`:

```json
{
  "_from": "fields/Account.ERP_ID__c",
  "_to": "flows/Contract_Cancellation_Flow",
  "orgId": "00Dxxx",
  "edgeType": "READS_FIELD",
  "metadata": {
    "path": "DecisionNode1.Condition1",
    "conditionExpression": "ISBLANK(Account.ERP_ID__c)"
  }
}
```

---

## 4. Views: Logical Projections Over the Base Graph

A **View** defines:

* which node types are relevant,
* which edge types are traversable,
* optional **derived edges** (patterns treated as single edges).

### 4.1 ViewDefinition Schema (conceptual)

```json
{
  "name": "field_impact_view",
  "nodeTypes": [
    "Field",
    "Object",
    "Flow",
    "Trigger",
    "WorkflowRule",
    "ValidationRule",
    "FormulaField",
    "ApexClass"
  ],
  "edgeTypes": [
    "READS_FIELD",
    "WRITES_FIELD",
    "REFERENCES_FIELD",
    "DEPENDS_ON",
    "TRIGGERS",
    "CALLS"
  ],
  "derivedEdges": [
    {
      "name": "INDIRECTLY_AFFECTS_FIELD",
      "pattern": [
        "ApexClass --CALLS--> ApexClass --WRITES_FIELD--> Field"
      ]
    }
  ]
}
```

Example views:

* **automation_view**: automations + their relationships to objects/fields.
* **field_impact_view**: anything that reads/writes/depends on fields.
* **permissions_view**: PermissionSet/Profile/User ↔ Object/Field.
* **compliance_view**: Fields + compliance tags + where they are used/exposed.
* **notification_view**: Email templates, alerts, Apex/Flow that send messages.

Implementation-wise, you can:

* start with purely **logical views in code** (filters in AQL based on `type` and `edgeType`),
* later add named graphs or materialized subgraphs for hot views.

---

## 5. Intent IR: Structured Meaning Between NLS and Graph

Instead of going:

> NLS → arbitrary graph query

You introduce a small, stable **Intent IR**:

```json
{
  "intent_type": "impact_analysis",
  "focus_entities": [
    { "kind": "Field", "id": "Account.ERP_ID__c" }
  ],
  "scope": {
    "orgId": "00Dxxx",
    "includeManaged": false,
    "maxDepth": 4
  },
  "constraints": {
    "includeApex": true,
    "includeFlows": true,
    "includeReports": false
  },
  "output_shape": "grouped_by_artifact_type"
}
```

Key fields:

* `intent_type` – semantic class of analysis:

  * `impact_analysis`
  * `overlap_analysis`
  * `origin_analysis`
  * `redundancy_detection`
  * `permissions_exposure`
  * `compliance_risk`
  * …
* `focus_entities` – the starting nodes (fields, objects, flows, packages, etc.).
* `scope` – `orgId`, managed/unmanaged, depth, namespaces, etc.
* `constraints` – toggles for which artifact types to include.
* `output_shape` – list, graph, grouped summary, diff, “top N hotspots”, etc.

The LLM’s job at Level-3 is **only**:

* map NLS → `intent_type`
* identify `focus_entities`
* fill in `scope` / `constraints` as best as possible.

The **graph engine** then selects:

* the appropriate **view** for that `intent_type`,
* and runs the **recipe**.

---

## 6. The Three Levels of Querying, Reframed

### 6.1 Level 1 – Slash / Command-Based

Example:
`/impact field Account.ERP_ID__c`

* No LLM needed for structure.
* Directly construct Intent IR:

```json
{
  "intent_type": "impact_analysis",
  "focus_entities": [{ "kind": "Field", "id": "Account.ERP_ID__c" }],
  "scope": { "orgId": "00Dxxx" },
  "constraints": {},
  "output_shape": "grouped_by_artifact_type"
}
```

* `intent_type ⇒ view = "field_impact_view"`.
* Graph engine runs impact recipe in that view.
* LLM only used (optionally) to summarize/explain results.

---

### 6.2 Level 2 – Semi-Structured / AI-Assisted

User uses a richer UI (“Automations that overlap on contract cancellation”), but the UI hints the **intent type** (“overlap analysis”).

* UI → initial IR (partial).
* LLM fills gaps (e.g., interpret “cancellation” into status values).
* `intent_type = "overlap_analysis" ⇒ view = "automation_view"`.
* Graph engine runs `overlap_analysis` recipe using that view.

---

### 6.3 Level 3 – Pure NLS

User:

> “What will break if I make ERP ID optional on Account?”

Pipeline:

1. LLM → Intent IR:

   * `intent_type = "impact_analysis"`
   * `focus_entities = [Field Account.ERP_ID__c]`
   * `scope.orgId = 00Dxxx`
   * maybe `constraints` like `includeApex = true`, `includeFlows = true`.

2. `intent_type ⇒ view = "field_impact_view"`.

3. Graph recipe for `impact_analysis` runs on that view.

4. Results returned; LLM formats/summarizes for the user.

All three levels converge onto the **same IR / View / Recipe / Graph engine stack**.

---

## 7. Sharding & Multi-Tenancy

### 7.1 Org-Based Sharding

* Every vertex and edge document has `orgId`.
* Cluster shards on `orgId`.
* All graph queries **must** include `FILTER v.orgId == @orgId AND e.orgId == @orgId`.

Benefits:

* Hard tenant isolation by construction.
* Each org’s metadata is naturally partitioned.
* Precompute jobs can run **per org**, potentially on different nodes.

### 7.2 Multi-Org Behavior in the Engine

At query time:

1. The orchestrator knows `orgId` from the request / context.
2. It includes `orgId` in:

   * Intent IR (`scope.orgId`),
   * all graph queries,
   * cache keys.

Even if you later want “cross-org” views (e.g., comparing tenants), you’d do that in an **aggregator service** that:

* runs queries per org,
* aggregates results at the application layer.

You never need cross-org edges in the graph itself.

---

## 8. Caching Strategy with Views & Intents

Your existing 5-level cache can be retained; you just make **(orgId, view, intent, parameters)** first-class in keys.

### 8.1 What You Cache

1. **Base graph slices**

   * Per org: `graph:base:org=00Dxxx`.

2. **View-projected slices**

   * `graph:view=field_impact:org=00Dxxx`
   * `graph:view=automation:org=00Dxxx`

3. **Query results**

   * `query:intent=impact:view=field_impact:org=00Dxxx:field=Account.ERP_ID__c`

4. **User/context profiles**

   * Behavior preferences, explanation depth, risk tolerance, etc.

### 8.2 Example Cache Layout

* **L1 (in-process)**:

  * Hot, per-process query results:

    * last N `query:intent=impact:view=field_impact:org=00Dxxx:*`

* **L2/L3 (Redis / Haven middle tier)**:

  * View slices and frequently used graph chunks:

    * `graph:view=automation:org=00Dxxx`

* **L4 (Arango cluster)**:

  * Canonical source of truth:

    * vertex/edge docs
    * `ViewDefinitions`
    * maybe `IntentRecipes`

* **L5 (long-term/log)**:

  * Query logs, historical snapshots.

### 8.3 Volatility & Precompute

As today, you precompute based on volatility, now scoped as `(orgId, view)`:

* When **field metadata** changes in `00Dxxx`:

  * Update base graph (Field node & related edges).
  * Mark:

    * `graph:view=field_impact:org=00Dxxx`
    * `graph:view=compliance:org=00Dxxx`
  * as dirty; recompute or lazily refresh.

* When **permissions** change:

  * Update `GRANTS_*` edges.
  * Invalidate:

    * `graph:view=permissions:org=00Dxxx`
    * compliance view if relevant.

The crucial shift: one consistent base graph, different **view caches** sitting on top.

---

## 9. Migration Path from Separate Graphs to Unified Base Graph

1. **Define base node/edge types** and annotate existing graph schemas to match.
2. **Flatten** the multiple graphs into:

   * shared vertex collection(s),
   * shared edge collection(s) with `edgeType` and `orgId`.
3. For each existing graph:

   * Create a `ViewDefinition` that replicates its node/edge subset.
4. Migrate existing ingestion/precompute jobs:

   * so they write into the base graph instead of separate graphs.
5. Introduce **Intent IR + View selection**:

   * Start with a couple of `intent_type`s (`impact_analysis`, `permissions_exposure`) and their recipes.
6. Update the orchestrator:

   * so all three levels (Slash / Semi / Pure NLS) produce or use Intent IR and then call the graph engine.

---

## 10. Future Extensions

Once this is in place, you can:

* Add **new views** without changing the base graph (e.g., `notification_view`).
* Add **new intents** by:

  * defining a new `intent_type`,
  * writing a graph recipe against an existing view,
  * teaching the LLM how to map phrases into that `intent_type`.
* Introduce **AST/IR-aware edges** for Apex/Flow:

  * tighter code → metadata linking.
* Use profiles (user-level capability models) to:

  * condition how aggressively queries are run,
  * change explanation depth,
  * offer different view defaults per role.

---

# SVG Diagrams

Below are three SVGs you can drop into files (e.g. `architecture-overview.svg`, `sharded-graph.svg`, `cache-layers.svg`). You can edit labels later if you want.

---

## 1) Architecture Overview: User → Intent → View → Graph

Save as `metadata-architecture-overview.svg`:

```svg
<svg width="1100" height="420" xmlns="http://www.w3.org/2000/svg">

  <style>
    .box { fill: #f5f5f5; stroke: #333; stroke-width: 1.3; rx: 8; ry: 8; }
    .title { font-family: sans-serif; font-size: 13px; font-weight: bold; }
    .label { font-family: sans-serif; font-size: 11px; }
    .arrow { stroke: #333; stroke-width: 1.2; marker-end: url(#arrowhead); }
  </style>

  <defs>
    <marker id="arrowhead" markerWidth="10" markerHeight="7" 
            refX="9" refY="3.5" orient="auto">
      <polygon points="0 0, 10 3.5, 0 7" fill="#333" />
    </marker>
  </defs>

  <!-- User -->
  <rect x="20" y="150" width="120" height="80" class="box"/>
  <text x="80" y="175" text-anchor="middle" class="title">User / Admin</text>
  <text x="80" y="195" text-anchor="middle" class="label">Slash Cmd, UI, NLS</text>

  <!-- Orchestrator + LLM -->
  <rect x="180" y="120" width="200" height="140" class="box"/>
  <text x="280" y="145" text-anchor="middle" class="title">Orchestrator + LLM</text>
  <text x="190" y="165" class="label">• Parse NLS / commands</text>
  <text x="190" y="180" class="label">• Build Intent IR</text>
  <text x="190" y="195" class="label">• Select view & recipe</text>
  <text x="190" y="210" class="label">• Format response</text>

  <!-- Intent IR -->
  <rect x="420" y="40" width="200" height="120" class="box"/>
  <text x="520" y="65" text-anchor="middle" class="title">Intent IR</text>
  <text x="430" y="85" class="label">intent_type</text>
  <text x="430" y="100" class="label">focus_entities</text>
  <text x="430" y="115" class="label">scope (orgId, depth)</text>
  <text x="430" y="130" class="label">constraints / output_shape</text>

  <!-- View Manager -->
  <rect x="420" y="210" width="200" height="120" class="box"/>
  <text x="520" y="235" text-anchor="middle" class="title">View Manager</text>
  <text x="430" y="255" class="label">• Select logical view</text>
  <text x="430" y="270" class="label">• NodeTypes / EdgeTypes</text>
  <text x="430" y="285" class="label">• Derived edges</text>

  <!-- Graph Engine -->
  <rect x="660" y="120" width="220" height="140" class="box"/>
  <text x="770" y="145" text-anchor="middle" class="title">Graph Engine</text>
  <text x="670" y="165" class="label">• Apply view filters</text>
  <text x="670" y="180" class="label">• Run intent recipes</text>
  <text x="670" y="195" class="label">• Use cache</text>
  <text x="670" y="210" class="label">• Query cluster (orgId)</text>

  <!-- Base Graph Cluster -->
  <rect x="910" y="80" width="170" height="220" class="box"/>
  <text x="995" y="105" text-anchor="middle" class="title">Canonical Metadata</text>
  <text x="995" y="120" text-anchor="middle" class="title">Graph (Sharded)</text>
  <text x="920" y="140" class="label">• Vertices (with orgId)</text>
  <text x="920" y="155" class="label">• Edges (with orgId)</text>
  <text x="920" y="170" class="label">• Views as config</text>
  <text x="920" y="185" class="label">• Arango cluster</text>

  <!-- Arrows -->
  <line x1="140" y1="190" x2="180" y2="190" class="arrow" />
  <line x1="380" y1="190" x2="420" y2="100" class="arrow" />
  <line x1="380" y1="190" x2="420" y2="260" class="arrow" />
  <line x1="620" y1="100" x2="660" y2="150" class="arrow" />
  <line x1="620" y1="270" x2="660" y2="210" class="arrow" />
  <line x1="880" y1="190" x2="910" y2="190" class="arrow" />

</svg>
```

---

## 2) Sharded Canonical Graph by Org

Save as `metadata-graph-sharding.svg`:

```svg
<svg width="850" height="360" xmlns="http://www.w3.org/2000/svg">

  <style>
    .box { fill: #f5f5f5; stroke: #333; stroke-width: 1.3; rx: 8; ry: 8; }
    .title { font-family: sans-serif; font-size: 13px; font-weight: bold; }
    .label { font-family: sans-serif; font-size: 11px; }
    .arrow { stroke: #333; stroke-width: 1.2; marker-end: url(#arrowhead); }
  </style>

  <defs>
    <marker id="arrowhead" markerWidth="10" markerHeight="7" 
            refX="9" refY="3.5" orient="auto">
      <polygon points="0 0, 10 3.5, 0 7" fill="#333" />
    </marker>
  </defs>

  <!-- Graph Engine -->
  <rect x="20" y="130" width="190" height="110" class="box"/>
  <text x="115" y="155" text-anchor="middle" class="title">Graph Engine</text>
  <text x="30" y="175" class="label">• Always includes orgId in queries</text>
  <text x="30" y="190" class="label">• Uses view + intent recipes</text>

  <!-- Cluster Box -->
  <rect x="260" y="50" width="560" height="260" class="box"/>
  <text x="540" y="70" text-anchor="middle" class="title">Arango Cluster (Sharded by orgId)</text>

  <!-- Shard 1 -->
  <rect x="280" y="90" width="160" height="200" class="box"/>
  <text x="360" y="110" text-anchor="middle" class="title">Shard A</text>
  <text x="290" y="130" class="label">orgId = 00D_A</text>
  <text x="290" y="145" class="label">• Vertices(type, orgId)</text>
  <text x="290" y="160" class="label">• Edges(edgeType, orgId)</text>
  <text x="290" y="175" class="label">• field_impact, automation</text>
  <text x="290" y="190" class="label">  views run here</text>

  <!-- Shard 2 -->
  <rect x="470" y="90" width="160" height="200" class="box"/>
  <text x="550" y="110" text-anchor="middle" class="title">Shard B</text>
  <text x="480" y="130" class="label">orgId = 00D_B</text>
  <text x="480" y="145" class="label">• Vertices(type, orgId)</text>
  <text x="480" y="160" class="label">• Edges(edgeType, orgId)</text>
  <text x="480" y="175" class="label">• Same schema,</text>
  <text x="480" y="190" class="label">  different data</text>

  <!-- Shard 3 -->
  <rect x="660" y="90" width="140" height="200" class="box"/>
  <text x="730" y="110" text-anchor="middle" class="title">Shard C...</text>
  <text x="670" y="130" class="label">orgId = 00D_C</text>
  <text x="670" y="145" class="label">...</text>

  <!-- Arrow from Engine to Cluster -->
  <line x1="210" y1="185" x2="260" y2="180" class="arrow" />
  <text x="235" y="170" class="label">FILTER orgId = ?</text>

</svg>
```

---

## 3) Cache Layers with orgId + View + Intent

Save as `metadata-cache-layers.svg`:

```svg
<svg width="900" height="430" xmlns="http://www.w3.org/2000/svg">

  <style>
    .box { fill: #f5f5f5; stroke: #333; stroke-width: 1.3; rx: 8; ry: 8; }
    .title { font-family: sans-serif; font-size: 13px; font-weight: bold; }
    .label { font-family: sans-serif; font-size: 11px; }
    .arrow { stroke: #333; stroke-width: 1.2; marker-end: url(#arrowhead); }
  </style>

  <defs>
    <marker id="arrowhead" markerWidth="10" markerHeight="7" 
            refX="9" refY="3.5" orient="auto">
      <polygon points="0 0, 10 3.5, 0 7" fill="#333" />
    </marker>
  </defs>

  <!-- Graph Engine -->
  <rect x="30" y="180" width="190" height="100" class="box"/>
  <text x="125" y="205" text-anchor="middle" class="title">Graph Engine</text>
  <text x="40" y="225" class="label">• Keyed by</text>
  <text x="40" y="240" class="label">  (orgId, view, intent, params)</text>

  <!-- L1 Cache -->
  <rect x="260" y="40" width="190" height="80" class="box"/>
  <text x="355" y="60" text-anchor="middle" class="title">L1 – In-Process</text>
  <text x="270" y="80" class="label">Hot query results</text>
  <text x="270" y="95" class="label">e.g., query:intent=impact:view=field_impact</text>

  <!-- L2/L3 Cache -->
  <rect x="260" y="150" width="190" height="100" class="box"/>
  <text x="355" y="170" text-anchor="middle" class="title">L2/L3 – Shared Cache</text>
  <text x="270" y="190" class="label">View slices per org</text>
  <text x="270" y="205" class="label">e.g., graph:view=automation:org=00Dxxx</text>

  <!-- L4 Base Graph -->
  <rect x="260" y="290" width="190" height="100" class="box"/>
  <text x="355" y="310" text-anchor="middle" class="title">L4 – Base Graph</text>
  <text x="270" y="330" class="label">Canonical metadata</text>
  <text x="270" y="345" class="label">Arango cluster (sharded)</text>

  <!-- L5 -->
  <rect x="490" y="290" width="190" height="100" class="box"/>
  <text x="585" y="310" text-anchor="middle" class="title">L5 – Logs / History</text>
  <text x="500" y="330" class="label">Query logs, snapshots,</text>
  <text x="500" y="345" class="label">offline analysis</text>

  <!-- Arrows -->
  <line x1="220" y1="230" x2="260" y2="80" class="arrow" />
  <line x1="220" y1="230" x2="260" y2="200" class="arrow" />
  <line x1="220" y1="230" x2="260" y2="340" class="arrow" />
  <line x1="450" y1="340" x2="490" y2="340" class="arrow" />

</svg>
```

---

If you’d like, next round we can tighten this further:

* refine the **Intent IR schema** with your actual metadata types,
* define 5–7 canonical `intent_type`s and their recipes,
* or drill into how to map your existing compliance/perm/field graphs into this base graph + views model.
