# Change Manifest – 2026-01-07 contract-cleanup

## Motifs
- No motif changes.

- Restored all Execution Explorer intents (`/before-save`, `/after-save`, `/validations`, `/recursion`, `/compare`, `/field-conflicts`, `/downstream`) and the broader analysis intents (`analyze:duplicate-automation`, `analyze:scheduled-jobs`, etc.) so the apps continue to expose their full command set.

## Recipes
- Reinstated `apex-refactor` and `field-rationalize` plus their referencing intents, and taught the contract validator about “virtual” recipes (Execution Explorer filters, global analysis commands) so serviced flows without standalone JSON files remain compliant.
- No functional changes to active recipe DAGs.

## Routes
- None.

## Registry Entries
- None.

## Canonical IDs
- Existing command IDs retained; no new IDs introduced.

## Capsules / MCP SDK
- Validator now recognizes app-level `preRequests` definitions and virtual recipes when enforcing prereq contracts, keeping intent/app configs aligned without duplicating warmup definitions in every recipe.

## Notes
- Run `npm run check:contract` to verify zero contract warnings.
