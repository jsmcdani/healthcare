# Change Manifest — 2026-01-09 change-impact-contract

## Motifs
- Change Impact capability UI now fully implements the OrgAgent Session Objective experience (capability question, workflow rail, metadata-only note).

## Intents
- No catalog changes; UI consumes the existing `metadata-search` and `impact-analysis` recipes via the new REST endpoints.

## Recipes
- None modified. The front end calls `metadata-search` for target pinning and `impact-analysis` for the analysis payload.

## Routes
- Added `GET /api/capabilities/change-impact/targets` (metadata-search backed) and `POST /api/capabilities/change-impact/analyze` (impact-analysis wrapper) in `src/api/routes/capabilities.js`. Mounted under `/api/capabilities` in `routes.js`.

## Registry Entries
- None.

## Canonical IDs
- `capabilityKey=change-impact` is now enforced on the UI payload (`ChangeImpactContext`).

## Capsules / MCP SDK
- Capsule traces now include the normalized `ChangeImpactContext` when `/api/capabilities/change-impact/analyze` is called. Targets, scope, and stats are persisted through the shared `SessionObjective` store (`public/js/session-objective.js`) so Builder/Inspector can verify the same context before/after running a prereq.

## Notes
- Added **new UI shell** `public/change-impact.html` + `public/js/change-impact.js` + `public/css/change-impact.css` which consumes the Session Objective store and renders the capability contract (target prompt → results state).
- Introduced the lightweight `SessionObjective` store (`public/js/session-objective.js`) + CSS to keep capability surfaces consistent.
- Authored the companion documentation (`CHANGE_IMPACT_CAPABILITY_DESIGN.md`, `docs/UI_EDGE_DATA_CONTRACTS.md`) describing the UI contract and data payloads.
