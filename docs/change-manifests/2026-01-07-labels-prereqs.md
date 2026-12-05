# Change Manifest – 2026-01-07 labels-prereqs

## Motifs
- No motif changes.

## Intents
- Labels app: `label:impact` and `label:field-detail` now declare the shared `warm:labels-fields` prerequisite so both flows wait for the cached mismatch inventory before executing.

## Recipes
- `label-mismatch`, `impact-analysis`, and `field-inventory` now declare `preRequests: ["warm:labels-fields"]` so contract validation sees the shared warmup on both the intent and recipe sides.

## Routes
- None.

## Registry Entries
- None.

## Canonical IDs
- Reused the existing prerequisite ID `warm:labels-fields`; no new IDs introduced.

## Capsules / MCP SDK
- Capsule traces for the Labels app now show `warm:labels-fields` executions whenever `/impact` or `/field` commands run, keeping Builder/Inspector audit logs consistent with `/summary`, `/worst`, and `/by-object`.

## Notes
- Run `npm run check:contract` to confirm the metadata analytics validator sees the updated intent wiring.
