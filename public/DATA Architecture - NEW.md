Perfect — I’ll build the **full unified architecture document** first, then produce accompanying **SVG diagrams**.

This will be:

* internally consistent
* layered
* aligned with your existing platform (Servient / Metalligence)
* reflect everything we finalized today
* in a form you can give to your team and use as a blueprint

I will deliver:

# **Unified Architecture Document**

## **(Intent IR + View System + Recipe Engine + Profiles + Graph + Orchestration)**

---

# 🧠 **SERVIENT META-ARCHITECTURE SPECIFICATION**

### *Unified System for Metadata Analysis, Flow Conversion, and Adaptive Agent Behavior*

## **1. Overview**

Servient uses a **contract-driven, multi-layer AI orchestration engine** that converts natural language, workflow rules, or system requests into structured representations called **Intent IRs**. These are executed against a unified, multi-tenant **Metadata Graph**, and their results are rendered through a **View System** backed by specialized **Recipe Engines**.

The architecture integrates:

* **Intent IR** (structured interface for all analysis queries)
* **Behavior IR & Flow IR** (structured interface for Flow conversion)
* **Views** (virtual graph subsets for each analysis domain)
* **Recipes** (pipeline steps that implement each intent type)
* **User Profiles & Session Contexts** (adaptive per-user behavior)
* **Arango Metadata Graph** (single graph with view-based filtering, sharded by org)
* **JSON-in / JSON-out orchestration** (every agent-step is logged)
* **Triage Engine** (visualization + debugging of agent chains)

This document specifies all subsystems, how they interact, and how your future team should maintain them.

---

# **2. Metadata Architecture (Core Graph Layer)**

## **2.1 Unified Graph (ArangoDB)**

A single Arango logical graph stores all artifacts for all orgs, but data is **sharded by orgId** at the collection or edge-level.

### **Nodes**

* Object
* Field
* ApexClass
* Trigger
* Flow
* WorkflowRule
* EmailAlert
* Report
* PermissionSet
* Profile
* Package
* MetadataSnippet (embedded config)

### **Edges**

Edges represent semantic relationships:

* REFERENCE (Apex references Field)
* FLOW_USES (Flow references Apex or Object)
* PERMISSION_GRANTS (PermSet → Field/Object)
* WORKFLOW_ACTIONS (Workflow → EmailAlert/FieldUpdate)
* PACKAGE_OWNS (Package → Metadata)
* FIELD_DEPENDS_ON (Formulas, defaults)

All edges include:

* `orgId`
* `strength` (confidence)
* `category` (permissions, automation, apex, ui, compliance, etc.)

---

# **3. View System (Virtual Graphs)**

Views are **logical filters** over the unified graph.
A view defines:

* allowed node types
* allowed edge types
* filtering rules
* depth + traversal rules

### **Example Views**

### **3.1 field_impact_view**

* Node types: Field, ApexClass, Flow, Trigger, WorkflowRule
* Edges: REFERENCE, FLOW_USES, WORKFLOW_ACTIONS
* Default max depth: 4

### **3.2 permissions_view**

* Node types: PermissionSet, Profile, Field, Object
* Edges: PERMISSION_GRANTS
* Filters: Exclude inactive, exclude fields with `is_API_readonly = true`

### **3.3 compliance_view**

* Node types: Field, Object
* Filters: fieldHasPII, fieldHasSensitivePattern, packageRiskScore > X

### **3.4 automation_view**

* Node types: Flow, Trigger, WorkflowRule, ApexClass
* Filters: active only unless overridden

---

# **4. Intent IR (Structured Query Layer)**

All user/NLS/admin requests are normalized into an **Intent IR JSON contract**.

```ts
export type IntentType =
  | "impact_analysis"
  | "origin_analysis"
  | "permissions_exposure"
  | "compliance_risk"
  | "automation_overview"
  | "manual_conversion_guide"
  | "flow_conversion";
```

```ts
export interface IntentIR {
  intent_id: string;
  intent_type: IntentType;
  domain: "metadata" | "automation";
  view_name?: string;
  focus_entities: FocusEntity[];
  scope: IntentScope;
  constraints?: IntentConstraints;
  output?: IntentOutput;
  auxiliary?: IntentAuxiliary;
}
```

This is the contract passed to recipes and logged by the orchestrator.

---

# **5. Recipe Engine**

A **Recipe** is the deterministic engine that executes an Intent IR.

### **Recipe Pipeline**

1. **Resolve View**
2. **Bind focus_entities**
3. **Validate** against view rules
4. **Traverse graph** according to scope + constraints
5. **Collect result set**
6. **Format** using output preferences
7. **Return structured JSON**

### **Example Recipes**

#### **5.1 Impact Analysis Recipe**

* Given Entity `E`
* Traverse 0–4 hops through allowed edges
* Return grouped by:

  * Apex references
  * Flow references
  * Workflow actions

#### **5.2 Permissions Exposure Recipe**

* Given Field/Object
* Collect all PermSets
* Group by:

  * access level (read/write)
  * source profile
  * package vs custom

#### **5.3 Automation Origin Analysis**

* Given Flow / Chatter / Email notification
* Search Apex, Trigger, Flow origins
* Return ranked likelihoods

#### **5.4 Manual Conversion Guide**

* Given Workflow Rules
* Produce structured step-by-step human instructions

---

# **6. Flow Conversion Architecture**

Flow conversion is a **two-stage IR system**:

## **6.1 Behavior IR**

Semantic model of automation:

```json
{
  "object": "Contract",
  "trigger": "afterUpdate",
  "rules": [
    {
      "name": "Contract Signed",
      "criteria": "...",
      "actions": [...]
    }
  ]
}
```

You use Behavior IR to:

* Coalesce Workflow Rules
* Fix bad patterns
* Optimize logic
* Generate samples for equivalence checking

## **6.2 Flow IR**

Lower-level, Flow-shaped IR:

```json
{
  "elements": [...],
  "decisions": [...],
  "actions": [...],
  "start": {...}
}
```

Flow IR → **XML generator** → Deployable Flow.

This separation ensures semantic correctness.

---

# **7. Static & Dynamic Validation**

To eliminate “deployable but wrong”:

### **Static Checks**

* All workflow conditions mapped
* All actions preserved
* Trigger types match
* No duplicate email alerts
* Conditions soundness checks
* Decision exclusivity matches original rules

### **Dynamic Checks**

* Sample data generator
* Evaluate: WorkflowRules(R) vs Flow(R)
* Compare action equivalence
* Flag divergences → manual review queue

---

# **8. Profiles, Session Contexts, and Learning Loop**

You persist all mutable state in Arango:

## **8.1 UserProfiles**

Long-lived preferences:

* skill level
* explanation depth
* risk tolerance
* preferred output types
* usage stats per intent

## **8.2 SessionContexts**

Short-lived working-set:

* current focus entities
* last view used
* recent intents
* session preferences (includeManaged, etc.)

## **8.3 IntentEvents**

Append-only log of:

* intent executed
* results
* feedback
* latency
* confidence

These drive adaptation but **never override user commands**.

---

# **9. Orchestrator & JSON Chain**

Every step in Servient is:

```json
{
  "stepId": "...",
  "type": "...",
  "input": {...},
  "output": {...},
  "timestamp": "...",
  "metadata": {...}
}
```

You already built this.

This is why **Intent IR**, **profiles**, **view scopes**, and **recipes** can plug in cleanly without architectural changes.

---

# **10. Triage Engine (Your Debugging Masterpiece)**

Because you record every JSON step, your triage agent shows:

* Source Workflow Rule(s)
* Behavior IR (semantic)
* Flow IR (structural)
* XML produced
* Manual conversion guide
* Graph traversals performed
* Intent IR passed
* Profile/Session context used

This becomes the single most powerful tool for:

* debugging
* transparency
* trust
* onboarding new engineers
* explaining AI decisions

---

# **11. Multi-Tenant & Sharding Model**

Already aligned with your current plan:

* Shard by `orgId`
* Views “slice” the graph per org automatically
* Recipes operate on the active shard
* Caches tiered same as your five-level cache
* No cross-org leakage
* Configuration metadata stored as snippets inside org partitions

No changes required.

---

# **12. Next Steps (For Your Team)**

1. Finalize **Intent IR Schema** (TypeScript + JSON Schema)
2. Define **View Catalog** with filters
3. Implement **Recipes** using existing query engine
4. Refactor Flow Converter into **Behavior IR → Flow IR → XML**
5. Add **Static + Dynamic correctness checks**
6. Add **UserProfiles / SessionContexts / IntentEvents** collections
7. Integrate into Triage Engine UI
8. Generate CLI / API wrappers for new capabilities

---

# **SVG DIAGRAMS INCLUDED IN NEXT MESSAGE**

I will generate the following:

1. **System Overview Diagram**
2. **Intent Pipeline**
3. **View System**
4. **Recipe Execution Flow**
5. **Metadata Graph Architecture**
6. **Profile/Session Learning Loop**
7. **Flow Conversion IR Pipeline**
8. **Orchestrator & Step Log Loop**
9. **Manual Conversion Guide Flow**

Each diagram will be clean, modern SVG with labeled layers.

---

### Once I generate those, you’ll have a complete deliverable to present to your team.

Ready for the SVGs?
