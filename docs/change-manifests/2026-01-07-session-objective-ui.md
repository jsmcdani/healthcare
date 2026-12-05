# Change Manifest – 2026-01-07 session-objective-ui

## Motifs
- No new motifs added. Updated existing Change Impact, Risk & Fragility, and Execution Explorer motifs to display the Session Objective banner/workflow rail.

## Intents
- No intent IDs changed. UI now mirrors the existing intent context (change-impact, technical-debt, execution-explorer) through the persistent Session Objective state.

## Recipes
- No recipe definitions changed in this update. UI calls remain pointed at the previously registered recipes (execution-model, metadata-changes, technical-debt summaries).

## Routes
- No API routes added or modified.

## Registry Entries
- No new registry entries.

## Canonical IDs
- No new canonical IDs introduced.

## Capsules / MCP SDK
- Capsule schema changes: None.
- Structured output schemas added/updated: None.
- MCP tool exports or state endpoints: None.
- Pre-request contracts (intent/recipe prereqs, validator updates): None. This change adds a front-end Session Objective store (`public/js/session-objective.js`) so UI surfaces preserve Capability + Target + Scope without altering prereq contracts.

## Notes
- Implemented Session Objective overlay + target pinning across Change Impact, Technical Debt, and Execution Explorer UIs (`public/js/session-objective.js`, `/css/session-objective.css`, and corresponding page scripts). This ensures builder/inspector agents and saved analyses all reference the same Capability/Target/Scope context demanded by the OrgAgent Drift Control policy.
