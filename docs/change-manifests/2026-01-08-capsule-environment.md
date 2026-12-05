# Change Manifest – 2026-01-08 capsule-environment

## Motifs
- No new surface area.

## Intents
- No new surface area.

## Recipes
- No new surface area.

## Routes
- No new surface area.

## Registry Entries
- No new surface area.

## Canonical IDs
- No new surface area.

## Capsules / MCP SDK
- Capsule schema changes: Documented operational procedures for capsule dev instances; no schema edits.
- Structured output schemas added/updated: None.
- MCP tool exports or state endpoints: None.
- Pre-request contracts (intent/recipe prereqs, validator updates): None.

## Notes
- Added `docs/MCP_CAPSULE_ENVIRONMENT.md` covering capsule dev startup (`npm run dev:capsule`, env overrides) and Redis/Arango coordination so Builder/Inspector instances stop colliding with the baseline dev server.
- Updated `docs/MCP_CAPSULE_MINI_PLAN.md` (Environment Readiness section) to link to the new guide.
