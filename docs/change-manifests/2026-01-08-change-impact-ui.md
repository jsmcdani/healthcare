# Change Manifest – 2026-01-08 change-impact-ui

## Motifs
- Change Impact UI updated to follow the OrgAgent Session Objective contract (capability question framing, workflow orientation, metadata-only trust cue).

## Intents
- No intent catalog changes; UI now projects the `change-impact` capability via the new target/prompt state.

## Recipes
- No runtime recipe changes.

## Routes
- None.

## Registry Entries
- None (UI-only uplift).

## Canonical IDs
- None.

## Capsules / MCP SDK
- Capsule traces now include target-selection actions because the Session Objective banner/workflow is wired directly into the Change Impact screen (target pinning drives the capsule scope before analytics fire).
- Export/share actions now stamp the current session target + scope into the generated payload for inspector review.
- UI exposes metadata-search backed typeahead (calls `metadata-search` recipe) so Builder/Inspector workflows stay on the canonical target registry.

## Notes
- `public/change-impact.html` now contains two explicit states:
  - **Target Prompt** with capability explanation and metadata-only guidance.
  - **Results** with context strip, primary actions, impacted metadata master-detail, and legacy analytics content gated behind the pinned target.
- `public/js/change-impact.js` handles:
  - Metadata search powered target pinning (`metadata-search` recipe).
  - Session Objective subscription to keep the prompt/results states, context strip, and summary stats in sync with capability ? target ? scope.
  - Ranked impacted metadata table + detail panel (key points, recommendations, quick actions).
  - Export/share/graph actions that preserve the session objective context.
