# Change Manifest — 2026-01-09 LLM config & capsule timeout

## Motifs
- No new surface area.

## Intents
- No new surface area.

## Recipes
- No new surface area; Execution Explorer recipes were only executed to validate the capsule flow.

## Routes
- No new HTTP endpoints added.

## Registry Entries
- No new registry entries.

## Canonical IDs
- No changes.

## Capsules / MCP SDK
- Capsule launcher now injects `LLM_TIMEOUT=150000` so MCP-driven executions (Execution Explorer, Change Impact, etc.) have enough headroom without touching the baseline dev server (`scripts/start-capsule-dev.js`).
- `LLMService` respects the shared config defaults for provider/model/temperature/token/timeout values, so capsule/dev/prod can dial timeouts via `config.llm` or env vars instead of hardcoding 90 s.
- Ran `/api/analytics/recipe/execution-model` against `PORT=4200` capsule instance (org `00Dcf000002TDjzEAG`, object `Account`) to confirm prereqs + LLM call now succeed end-to-end; captured the returned timeline/warnings/field-conflict data for inspector review.

## Notes
- Added an `llm` block to `config/index.js` so the orchestrator passes structured defaults into `LLMService`; the service now uses `getEffectiveConfig()` for timeouts/retries before applying task routing or per-request overrides.
- Capsule health + service validation (`npm run test:quick`) pass after the config changes.
- No data migrations or new docs beyond this manifest were required.
