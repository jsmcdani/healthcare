# Change Manifest – 2026-01-06 mcp-prereq-resume

## Motifs
- No new motifs.

## Intents
- No new intents.

## Recipes
- No new recipes.

## Routes
- No route changes.

## Registry Entries
- No registry changes.

## Canonical IDs
- None introduced.

## Capsules / MCP SDK
- Capsule schema changes: none (reuse existing `preRequests` schema).
- Structured output schemas added/updated: none.
- MCP tool exports or state endpoints: none.
- Pre-request contracts (intent/recipe prereqs, validator updates):
  - Added ENSURE `ENABLE_PREREQUEST_DECOMPOSITION` gate so prereqs stay disabled in the legacy dev server but run automatically inside `npm run dev:capsule`.
  - `scripts/start-capsule-dev.js` now enables the flag, matching the docs in `docs/mcp-agent-sdk-plan.md`.
  - `scripts/pre-commit-check.js` invokes `npm run check:contract` when metadata analytics configs/runtime change to keep the prereq contracts enforced.
  - Wired the Technical Debt summary intent/recipe to explicit prereq warmups (`warm:td-*`) so capsule traces show field/coupling/apex/flow hydration before the LLM scoring runs.

## Notes
- No new surface area beyond the flag/validator wiring described above.
