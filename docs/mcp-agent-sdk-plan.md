# MCP Agent SDK Integration Plan

This document outlines how Servient’s OrgAgent stack will adopt the Claude Agent SDK (structured outputs, tool orchestration, persistent session state) without touching the legacy workflow converter. The goal is to make MCP agents first-class citizens alongside human developers, so every scoped app benefits from persistent context, reproducible traces, and contract enforcement.

---

## Objectives

1. **Persistent Session Capsule** – Introduce a capsule per `orgId + appId + userId` that stores motif metadata, matched intents, recipe execution traces, tool calls, and structured LLM outputs.
2. **Structured MCP Contracts** – Ensure every MCP invocation (builder or inspector) runs through `LLMService` with the Claude structured-output headers and schema definitions, using the existing prompt template system.
3. **Inspection & Drift Control** – Extend validation hooks so Inspector agents can replay deterministic steps, verify registry compliance, and flag drift before merges.

---

## Current Architecture (Summary)

- **Scoped Router** – `ScopedNLSProcessor` matches motifs/intents/recipes and delegates to `MetadataAnalyticsFacade` (`src/services/metadata-analytics/ScopedNLSProcessor.js`).
- **Global Analytics** – `MetadataAnalyticsFacade` coordinates intent detection, recipe execution, and ReAct fallback, backed by `ConfigLoader` and `StepRunner`.
- **Structured Outputs** – `CLAUDE_STRUCTURED_OUTPUTS_GUIDE.md` and `LLMService` already define the beta header requirements, but capsule storage + tool metadata are not yet persistent.
- **Drift Control** – `docs/orgagent-drift-control-policy.md` plus `scripts/validate-orgagent-contract.mjs` ensure registry compliance but do not yet validate capsule traces.

---

## Proposed Enhancements

### 1. Capsule Schema + Storage

- **Schema**: Define `KjsonCapsule` with sections for `motif`, `intents`, `recipes`, `steps`, `llmCalls`, `toolCalls`, `structuredOutputs`, and `notes`.
- **Cache-first**: Store capsules in Redis Layer 2 (key `capsule:org:{orgId}:app:{appId}:user:{userId}`) with tags for org/app/user. Every write mirrors to Arango (`org_{orgId}_agent_capsules`). See `docs/mcp-capsule-storage.md`.
- **Access**: `ScopedNLSProcessor` loads/saves capsule each time; metadata analytics steps append deterministic traces.
- **Parallel Dev Instances**: `npm run dev:capsule` boots a dedicated server on port `4100` (override with `PORT`) and automatically scopes Redis keys via `CAPSULE_CACHE_PREFIX`. This lets Builder/Inspector agents test new capsule logic without touching the baseline dev server.

### 2. Runtime Hooks

- **ScopedNLSProcessor**: Inject capsule read/write, pass capsule reference through `context`.
- **MetadataAnalyticsFacade**: Accept `capsule` in context, log whether execution used static recipe or ReAct, append result summaries.
- **StepRunner**: On each step, record `{stepId, params, outputRef, duration}` into capsule.
- **LLMService**: When structured outputs used, record schema ID, beta header, response summary, and attach pointer in capsule.
- **Pre-Request Orchestrator**: Before running the matched recipe, execute declared prerequisites (cache warmups, validations) and log each run into `capsule.preRequests`. See `docs/MCP_PRE_REQUEST_DECOMPOSITION_PLAN.md`.
- **Feature Flag**: Prereq execution is gated by `ENABLE_PREREQUEST_DECOMPOSITION`. This now defaults to `true` for both `npm run dev` and `npm run start` (the scripts set it unless you explicitly override it), and `npm run dev:capsule` continues to force it on. Set the variable to `false` manually only when you need to triage legacy behavior.

### 3. Inspector Tooling

- **Validator Extension**: Update `scripts/validate-orgagent-contract.mjs` (or a sibling script) to replay capsules for static sections: ensure referenced recipes exist, step outputs are JSON, structured-output entries have schema IDs.
- **Reports**: Generate HTML/JSON summaries under `docs/contract-reports/` so inspectors can review capsules per manifest.
- **CLI**: Add `npm run capsule:inspect -- --capsule <id>` to dump state for quick checks.

### 4. MCP Agent SDK Alignment

- **Tool Registry**: Generate a manifest of available MCP tools (from StepRunner + recipe definitions) with metadata the Agent SDK expects (parameters, descriptions). Store under `docs/mcp-tools.json`.
- **State API**: Expose capsule snapshots via HTTP endpoints (`/api/analytics/session/:capsuleId`) so agents can call `state.get()` and `state.update()` when using the SDK.
- **Playground Examples**: Document sample interactions that show how an agent uses the capsule to persist reasoning between steps.

### 5. Documentation + Manifests

- Create `docs/mcp-agent-sdk-plan.md` (this document) describing scope.
- Add `docs/mcp-capsule-schema.md` once schema is finalized.
- Update `docs/change-manifest-template.md` to include capsule/SDK considerations (e.g., “Capsule schema updated”, “New tool exported”).

---

## Phased Implementation

1. **Design & Docs**
   - Finalize schema doc + update manifest template.
   - Add Agent SDK overview to onboarding docs.

2. **Infrastructure**
   - Implement `AgentCapsuleStore` + new Arango collection.
   - Update `ScopedNLSProcessor` + `MetadataAnalyticsFacade` to accept capsule context.

3. **Runtime Tracing**
   - Modify `StepRunner` + `LLMService` to append traces.
   - Add CLI + API endpoints to fetch capsules.

4. **Validation & Reporting**
   - Extend validator for capsule checks.
   - Generate contract reports (HTML/JSON) per manifest.

5. **MCP Tooling**
   - Export tool manifest and state endpoints.
   - Build sample Agent SDK scripts (builder + inspector flows).

---

## Open Questions

1. Capsule storage backend – use Arango only or hybrid (Redis for hot state, Arango for history)?
2. Access control – how to authenticate MCP agents when fetching capsules via API?
3. Retention – how long should we keep historical capsules, and do we need GC policies?

Please flag any concerns or requirements before we begin wiring capsules into the runtime.
