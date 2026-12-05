# MCP Agent SDK: Phase 2 Capsule Instrumentation Plan

OrgAgent now persists capsules through `AgentCapsuleStore` and seeds them inside `ScopedNLSProcessor`. Phase 2 wires those capsules through the runtime so every deterministic action (recipes, ReAct tool calls, LLM invocations) is captured and auditable by Builder/Inspector agents.

---

## Current Readiness Snapshot

- **Capsule storage / cache-first**: `src/services/metadata-analytics/runtime/AgentCapsuleStore.js` mirrors capsules to Redis Layer 2 and Arango (`org_{orgId}_agent_capsules`) with deterministic tags.
- **Capsule loading + intent trace**: `src/services/metadata-analytics/ScopedNLSProcessor.js` loads/saves capsules per `orgId + appId + userId`, records matched intents/recipes, and passes the capsule via `context`.
- **Docs + manifest guardrails**: `docs/mcp-agent-sdk-plan.md`, `docs/mcp-capsule-schema.md`, `docs/mcp-capsule-storage.md`, and the manifest template describe schema, cache tags, and review expectations.
- **Git hook scaffolding**: `scripts/install-hooks.js` + `scripts/pre-commit-check.js` enforce contract checks (no hard-coded routing, duplicate recipes, etc.), but they do **not** yet validate capsules.

---

## Design Changes Required

### 1. Capsule Propagation Through Analytics Stack

1. `MetadataAnalyticsFacade.buildStepContext` must attach `context.capsule` so downstream executors/steps can mutate the same object.
2. Every `processQuery` path (static recipes, ReAct fallback, chat) should:
   - Accept `context.capsule` from callers (e.g., `ScopedNLSProcessor`).
   - Append summary metadata (`executionMode`, `success/error`, `matchedIntent`) before returning.
   - Persist the capsule on both success and failure to keep an auditable trail.
3. `ReActExecutor.execute` and `RecipeExecutor.execute` need to read `context.capsule` and pass it into `StepRunner.run`.

### 2. StepRunner Instrumentation (`src/services/metadata-analytics/runtime/StepRunner.js`)

1. Accept `context.capsule` and append an entry to `capsule.steps` for every executed step:
   ```json
   {
     "timestamp": "...",
     "stepId": "haven/query",
     "handler": "haven.query",
     "paramsHash": "sha256:...",
     "durationMs": 210,
     "status": "success",
     "source": "live|cache|default"
   }
   ```
2. Redact large payloads by storing hashes (`paramsHash`, `resultRef`) instead of raw data; include `cacheHit: true` when state came from cache.
3. Forward the last step result reference back to `RecipeExecutor` so `capsule.recipes[].resultRef` can point to `steps[n].stepId`.

### 3. LLM + Structured Output Logging (`src/services/LLMService.js`)

1. Extend `invokeLLM`/`_executeLLMRequest` to accept optional `{ capsule, capsuleScope }` metadata (orgId/appId/userId/appId) propagated via `context.llmCapsule`.
2. After each Anthropic call, append:
   - `capsule.llmCalls`: schema ID, beta header used (`structured-outputs-2025-11-13`), model, prompt/response token counts, duration, status.
   - `capsule.structuredOutputs`: parsed payload (or refusal metadata) keyed by a deterministic `structuredOutputs:{schema}:{n}` reference.
3. For streaming or retries, update the latest `llmCalls` entry rather than creating duplicates; mark `status: 'error'` when Anthropic returns refusals/overload.

### 4. ReAct + Tool Trace Logging (`src/services/metadata-analytics/runtime/ReActExecutor.js`)

1. Pass the capsule into every `stepRunner.run` call and append `capsule.toolCalls` entries capturing `{stepId, paramsHash, observationSummary, durationMs, error?}`.
2. When ReAct uses the LLM controller, include `capsule.llmCalls` metadata (either by passing `capsule` to `processRequest({ action: 'llm/invoke' })` or by tagging responses after the call).
3. Append a `capsule.recipes` entry even for pure ReAct runs so inspectors can see that the execution came through `react:reasoning`.

### 5. MetadataAnalyticsFacade Result Summaries (`src/services/metadata-analytics/MetadataAnalyticsFacade.js`)

1. Standardize capsule summary helper:
   - `capsule.resultSummary = { executionMode, intentId, recipeId, success, durationMs, error? }`.
   - Append ReAct fallback details (iterations, toolCalls) and static recipe stats (cache hits, steps executed).
2. Ensure summaries survive serialization and are written before calling `AgentCapsuleStore.saveCapsule`.

### 6. Validator + Git Hook Extensions

1. Extend `scripts/validate-orgagent-contract.mjs` to:
   - Fail when `capsule` touching changes lack a manifest entry under **Capsules / MCP SDK**.
   - Scan sample capsules (fixture JSON) for dangling recipe IDs or missing schema metadata.
2. Update `scripts/pre-commit-check.js` to run the capsule validator and to assert that new APIs touching capsules import the store (`AgentCapsuleStore`) instead of ad hoc persistence.

### 7. Capsule Inspection Endpoints

1. REST layer (`src/api/routes.js` + metadata analytics router) should expose:
   - `GET /api/analytics/session/:capsuleId` (Redis first, Arango fallback, optional `source=arango` query flag).
   - `POST /api/analytics/session/:capsuleId/notes` to append builder/inspector notes.
2. CLI helper `npm run capsule:inspect -- --capsule <id>` can simply hit the route or call a new script under `scripts/capsules/inspect.js`.
3. These endpoints rely on the same cache-first pattern (Redis JSON + tags) and should reuse `AgentCapsuleStore`.

---

## Implementation Plan

| Phase | Focus | Key Tasks | Exit Criteria |
| --- | --- | --- | --- |
| 0. Hooks & fixtures | Finalize developer workflow | Run `node scripts/install-hooks.js`, add fixture capsules under `docs/change-manifests/samples/` for validator tests | Pre-commit hook blocks drift, fixture capsules documented |
| 1. Capsule plumbing | Wire capsule through analytics stack | Update `MetadataAnalyticsFacade`, `RecipeExecutor`, `ReActExecutor` to accept+propagate capsule; add helper to persist on every exit path | Static + ReAct runs share the same capsule instance end-to-end |
| 2. Step/LLM instrumentation | Capture deterministic traces | Instrument `StepRunner` + `LLMService` as described; write lightweight unit tests under `test/metadata-analytics/capsules.test.js` validating the schema | Capsule JSON shows `steps`, `llmCalls`, `structuredOutputs`, `toolCalls` with correct metadata |
| 3. Inspector tooling | Validation + CLI | Extend `scripts/validate-orgagent-contract.mjs` with capsule checks, add CLI/HTTP endpoints, document usage in `docs/mcp-capsule-storage.md` | `npm run capsule:inspect` works; validator enforces manifest updates |
| 4. Reporting | Surfacing results | Generate HTML/JSON capsule audit reports (drop under `docs/contract-reports/`) and link them from manifests for human review | Inspector can trace full execution from manifest without reproducing runs |

---

## Validation + Observability

- **Unit coverage**: add targeted Jest suites that mock `AgentCapsuleStore` and assert instrumentation writes.
- **Redis/Arango smoke tests**: reuse existing orchestration harness to ensure cache tags (`capsule`, `capsule:org:*`, etc.) are populated.
- **Metrics**: log capsule saves via `Logger('AgentCapsuleStore')` so we can monitor rate/latency once the runtime is wired.
- **Manual QA**: use `scripts/validate-orgagent-contract.mjs --capsule <path>` to replay capsules and confirm registry compliance before merging.

---

## Open Questions

1. **Capsule GC policy**: docs call for TTL-based pruning, but the runtime still needs a job to delete old Arango documents or mark them `pinned`.
2. **Auth for capsule APIs**: ensure the REST endpoints reuse the same org-level auth guard as metadata analytics APIs so inspectors cannot fetch other orgs.
3. **LLM prompt retention**: capsules should not store full prompts; we plan to hash prompts and keep only metadata (model, schemaId, token counts). Confirm if hashed prompts satisfy audit requirements.
