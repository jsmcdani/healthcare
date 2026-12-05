# OrgAgent Drift Control Policy

Checks, balances, and compliance gates for the Servient / OrgAgent platform working model. This file mirrors the human‑approved process so code reviewers and agents always have a canonical reference.

---

## 1. Purpose

OrgAgent relies on strict consistency for motifs, intents, recipes, routing, and registry‑driven composition. Any divergence (hard‑coded routes, orphan recipes, bypassed registry usage) creates architectural drift that is expensive to unwind. This policy defines the executable invariants and working agreements that keep drift out of the codebase.

---

## 2. Definitions

### Drift

Any divergence from the architecture contract, including (not exhaustive):

- Hard‑coded route dispatch that bypasses the route table
- Duplicate or scattered recipe implementations
- Recipes not registered in the canonical registry
- UI views or transformers referencing unregistered artifacts directly
- New “surface area” (routes, recipes, intents, motifs) introduced without registration and documentation

### Architecture Contract

The set of invariants that **must** remain true for the codebase to be compliant. These invariants are enforced by automated checks and review workflow.

---

## 3. Team Operating Model

### Roles

| Role | Responsibility |
| --- | --- |
| Human Lead (HL) | Final authority, resolves exceptions, approves merges |
| Agent A (OpenAI Codex) | Builder – implements features, refactors, fixes |
| Agent B (Claude / Cloud Code) | Inspector – validates compliance, runs drift audits, rejects non‑compliant output |

> **Rule:** No single agent may both create and certify the same change. Maker‑checker separation is mandatory.

### Safe Agent Concurrency

- Exactly **one** Codex session and **one** Claude session per working directory.
- Never run two same‑family agents in the same repo or directory at the same time.
- If parallel work is required, split by directory boundaries (feature branches with isolated working folders).

---

## 4. Architectural Compliance Invariants

### Routing

1. No route wiring outside the canonical route table(s).
2. Every new command or endpoint requires:
   - Route table entry
   - Registry entry (if applicable)
   - Test or verification step
3. Route handlers must be invoked via the router, not by manual dispatch.

### Registry

1. Registries (global or scoped) are the source of truth for recipes, intents, motifs, and UI transformer inputs.
2. Discoverability is mandatory – if an artifact exists, it must be reachable by registry enumeration.
3. No dangling entries – registry entries pointing at missing implementations are non‑compliant.

### Recipes

1. Exactly one canonical implementation per recipe ID.
2. Every recipe must declare:
   - Canonical ID (matching file name)
   - Registry entry (global or scoped app)
   - Intent/motif linkage where applicable
3. Duplicate implementations are forbidden unless a deliberate alias is documented.

### Motifs & Intents

1. Every new view declares motif + intent support.
2. UI cannot embed business logic that bypasses intent/recipe abstraction.
3. Transformers must be registry‑driven, never hard‑coded.

---

## 5. Formal Change Procedure

### Step 1 – Change Manifest

Every PR includes a short Markdown manifest answering:

1. What motifs were added or changed?
2. What intents were added or changed?
3. What recipes were added or changed?
4. What routes were added or changed?
5. What registry entries were added or changed?
6. What canonical IDs were introduced?

If none apply, explicitly state “No new surface area.”

### Step 2 – Build (Agent A: Codex)

- Implements changes, updates registries/route tables, adds tests.
- Keeps manifest accurate.
- Never introduce unregistered artifacts.

### Step 3 – Inspect (Agent B: Cloud Code)

- Runs compliance checks and produces an audit report:
  - Pass/Fail
  - Violations with file/line references
  - Required remediations
  - Risk summary
- Does not modify implementation in the same PR unless HL requests a remediation PR.

### Step 4 – Human Merge Gate

HL merges only if compliance checks pass, the manifest is present and accurate, and exceptions are documented.

---

## 6. Automated Gates

1. **Static Drift Scans:** Fail fast when:
   - Routes are wired outside authorized files.
   - Recipe files lack registry entries.
   - Registry entries reference missing files.
   - Duplicate recipe IDs exist.
   - Forbidden imports (direct recipe invocation bypassing registry).
2. **Runtime Self‑Audit:** Dev startup (and health endpoints) run:
   - Registry enumeration + validation
   - Orphan detection
   - Duplicate detection
   - Route completeness scan  
   Dev mode fails fast. Production mode logs warnings + telemetry.
3. **PR Guardrail:** Any PR introducing recipe, command, view component, intent, or motif artifacts must include matching registration/documentation or it fails review.

---

## 7. Exception Handling

- Only HL may grant exceptions.
- Exception record includes:
  - Reason
  - Scope
  - Expiration date or milestone
  - Tracking ticket
- No exceptions for hard‑coded routing or orphan recipes. Those are highest‑risk drift multipliers.

---

## 8. Emergency Drift Triage

1. **Inventory:** list hard‑coded routes, orphan recipes, duplicate recipes, registry gaps.
2. **Restore Registry Truth:** canonicalize IDs, move recipes to canonical locations, add aliasing only if temporarily required.
3. **Normalize Routing:** extract hard‑coded dispatch into route table(s), replace direct calls with router/registry invocations.
4. **Lockdown:** enable automated gates (fail fast) and prevent re‑introduction.

---

## 9. Success Metrics

- Orphan recipes trend to zero.
- Hard‑coded route count trends to zero.
- Manifests + registry updates are routine.
- Drift is detected pre‑merge, not weeks later.

---

## 10. Immediate Action Items

1. Add the automated contract check script (fail fast).
2. Add the change manifest requirement to the PR template.
3. Add runtime self-audit in dev mode.
4. Run a triage inventory on the current repo and unwind outstanding drift.

---

## 11. Git Hooks & Automation

- `scripts/validate-orgagent-contract.mjs` runs as part of `pre-commit` (via `.pre-commit-config.yaml`) and can also be invoked with `npm run check:contract`.
- The script enforces:
  - Recipe file sanity checks (ID + filename consistency, duplicates per scope).
  - Intent coverage analysis (warns when recipes are missing or unused).
  - App-level `preRequests` declarations (shared warmups defined at the app root are now treated as valid prereq definitions, so intents don’t have to duplicate cache contracts).
  - Virtual service adapters for agent-backed flows (Execution Explorer filters, global analysis commands, etc.) via a tight allowlist in `VIRTUAL_RECIPE_IDS`. If a command relies on code instead of a static recipe, add its ID there with a comment referencing the owning service.
  - Explicit allowlist for a handful of intentionally orphaned recipes (`ALLOWED_ORPHAN_RECIPE_IDS`) until their new intents land; document any additions in change manifests.
  - Manifest requirement for surface-area changes (create a new file under `docs/change-manifests/`).
- Set `ORGAGENT_STRICT_RECIPES=1` to turn warnings about missing/unused recipes into hard failures once the backlog is cleared.
- Temporary opt-out for known orphans: `ORGAGENT_ALLOW_ORPHAN_RECIPES=1` (use sparingly and document exceptions).
