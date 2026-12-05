# MCP Capsule Schema

A **capsule** is the durable session artifact for Claude Agent SDK interactions. It stores the entire reasoning trace for a `orgId + appId + userId` tuple—motif metadata, matched intents, deterministic recipe steps, MCP tool invocations, and structured LLM outputs. Capsules power cache-first Builder workflows, Inspector audits, and any post-run drift analysis.

---

## Capsule Overview

```json
{
  "capsuleId": "cap_01J1234567890",
  "orgId": "00Dcf000002TDjzEAG",
  "appId": "flow-optimizer",
  "userId": "user_123",
  "createdAt": "2026-01-05T14:32:11.123Z",
  "updatedAt": "2026-01-05T14:45:03.456Z",
  "motif": { ... },
  "intents": [ ... ],
  "recipes": [ ... ],
  "steps": [ ... ],
  "llmCalls": [ ... ],
  "toolCalls": [ ... ],
  "structuredOutputs": [ ... ],
  "notes": [ ... ]
}
```

### Required Metadata

| Field | Description |
| --- | --- |
| `capsuleId` | Deterministic identifier (e.g., `cap_${timestamp}_${random}`) |
| `orgId` | Salesforce org scope |
| `appId` | Scoped app (flow-optimizer, technical-debt, etc.) |
| `userId` | Platform user or pseudo-user (e.g., `agent:codex`) |
| `createdAt` / `updatedAt` | ISO timestamps |

---

## Sections

### `motif`

Mirror of `motif.json` for the active app so MCP tools always have capabilities/limitations/welcome copy in scope.

```json
"motif": {
  "name": "Flow Optimizer",
  "version": "1.0.0",
  "capabilities": ["Analyze flows", "..."],
  "limitations": ["Record-triggered only"],
  "suggestedQueries": ["/summary", "/coalesce"]
}
```

### `intents`

Append-only log of matched intents within this capsule. Each entry captures the original query, intent id, confidence, tier, matched recipe, and extracted entities.

```json
"intents": [
  {
    "timestamp": "2026-01-05T14:33:00.000Z",
    "query": "/summary",
    "intentId": "flow:summary",
    "tier": "1",
    "confidence": 0.98,
    "recipe": "flow-summary",
    "entities": {}
  }
]
```

### `recipes`

For each recipe execution, record the inputs, execution mode, runtime, and result summary.

```json
"recipes": [
  {
    "timestamp": "2026-01-05T14:33:01.000Z",
    "recipeId": "flow-summary",
    "executionMode": "static",
    "inputs": { "orgId": "...", "appId": "...", "filters": {} },
    "durationMs": 845,
    "resultRef": "steps:step_123"
  }
]
```

### `steps`

Log deterministic StepRunner steps (one entry per step).

```json
"steps": [
  {
    "stepId": "haven/query",
    "timestamp": "2026-01-05T14:33:01.123Z",
    "params": { "aql": "...", "bindVars": {} },
    "resolvedParams": { ... },
    "outputRef": "data://recipes/flow-summary/steps/1",
    "durationMs": 210,
    "status": "success"
  }
]
```

### `llmCalls`

Captures every MCP LLM invocation (structured outputs or otherwise).

```json
"llmCalls": [
  {
    "timestamp": "2026-01-05T14:35:10.000Z",
    "provider": "anthropic",
    "model": "claude-3-5-sonnet-20241022",
    "structuredOutputs": true,
    "schemaId": "FlowPlanSchema",
    "betaHeader": "structured-outputs-2025-11-13",
    "promptTokens": 512,
    "responseTokens": 266,
    "resultRef": "structuredOutputs:flow-plan:001",
    "notes": "ReAct fallback for unmatched query"
  }
]
```

### `toolCalls`

For non-LLM tools (custom MCP endpoints, HTTP fetches, etc.).

```json
"toolCalls": [
  {
    "timestamp": "2026-01-05T14:36:00.000Z",
    "toolId": "graph.slice",
    "params": { "nodeId": "Account" },
    "resultSummary": "Returned 15 edges"
  }
]
```

### `structuredOutputs`

Actual payloads generated via structured outputs. Store the parsed JSON, schema metadata, and any validation notes.

```json
"structuredOutputs": [
  {
    "id": "flow-plan:001",
    "schemaId": "FlowPlanSchema",
    "data": { ... },
    "validated": true
  }
]
```

### `notes`

Free-form entries for Builder/Inspector agents (e.g., TODOs, risk callouts).

- **New: `preRequests`**

Prerequisite executions recorded before the primary recipe runs. Each entry references the deterministic steps/tool calls already logged elsewhere:

```json
"preRequests": [
  {
    "id": "warm:flowSnapshot",
    "description": "Load latest Flow snapshot into cache",
    "status": "success",
    "startedAt": "2026-01-05T14:30:00.000Z",
    "completedAt": "2026-01-05T14:30:08.000Z",
    "inputs": { "orgId": "00D...", "artifact": "flow_snapshot" },
    "resultRef": "steps:haven.query:001",
    "error": null
  }
]
```

`status` values: `pending`, `running`, `success`, `skipped`, `failed`. `resultRef` must point to a `steps`, `toolCalls`, or `structuredOutputs` entry so Inspectors can replay what happened. When a prereq fails, capture `error` with a concise reason and keep the main recipe from executing.

---

## Storage & Access

- **Collection**: `org_{orgId}_agent_capsules` (ArangoDB document collection).
- **Key**: `${capsuleId}`.
- **Index**: `appId`, `userId`, `updatedAt` for quick lookups.
- **Retention**: configurable TTL; inspectors can mark capsules as “pinned” to avoid GC.

### API Endpoints (planned)

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/analytics/session/:capsuleId` | Fetch capsule |
| `POST` | `/api/analytics/session` | Create/update capsule (Builder) |
| `POST` | `/api/analytics/session/:capsuleId/notes` | Append note |

---

## Validation Rules

1. All intents must reference registered recipes (checked by existing validator + capsule replay).
2. Step entries must link to valid step IDs from `steps.json`.
3. Structured outputs must include `schemaId`, `betaHeader`, and `validated: true`.
4. Capsules without writes for 30 days may be pruned unless marked `pinned`.

---

## Next Steps

1. Implement `AgentCapsuleStore` module (read/write helpers).
2. Update `ScopedNLSProcessor` and `MetadataAnalyticsFacade` to pass capsule context.
3. Extend validator scripts to inspect capsules for registry compliance.
