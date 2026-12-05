# Change Manifest – 2026-01-06 execution-explorer-prereqs

## Motifs
- No motif changes; Execution Explorer continues to advertise the same capabilities.

## Intents
- Execution Explorer: `exec:model`, `exec:timeline`, `exec:risks`, `exec:before-save`, `exec:after-save`, `exec:validations`, `exec:recursion`, `exec:field-conflicts`, `exec:downstream`, and `exec:compare` now declare shared prereq IDs so capsule traces show which caches were hydrated before rendering results. Compare uses duplicated warmups for both `object1` and `object2` so cache keys stay scoped per object.
- Flow Optimizer: `/summary`, `/coalesce`, `/optimize`, `/tech-debt`, and `/recordtype` intents now reference the shared warmups so Builder/Inspector can see when FlowOptimizer/RecordType scans ran ahead of the recipe.
- Permissions: `/summary`, `/profiles`, `/exposure`, `/audit`, `/pii`, `/sharing`, `/inactive-users`, `/user-cleanup`, `/security-fix`, and `/compare` now invoke shared security + sensitive-field scans so permission capsules log the snapshots.

## Recipes
- No recipe DAG edits. Under-the-hood cache warmups are now defined at the app level instead of duplicating per recipe.

## Routes
- None.

## Registry Entries
- Added step registry entries `compute/downstreamSummary` and `compute/compareExecutionModels` so Execution Explorer recipes resolve their new StepRunner handlers.

## Canonical IDs
- Introduced prereq IDs `warm:exec-triggers`, `warm:exec-flows`, `warm:exec-validations`, `warm:exec-workflows`, `warm:exec-apex-classes` scoped to the Execution Explorer app.
- Execution comparison warms both sides via derived prereq IDs `warm:exec-{triggers|flows|validations|workflows|apex-classes}:object1` and `:object2` so capsules clearly show which target they primed.
- Step registry now exposes canonical IDs `compute/downstreamSummary` and `compute/compareExecutionModels` for the new Execution Explorer compute stages.
- Introduced Flow Optimizer prereq IDs `warm:flow-summary`, `warm:flow-coalesce`, `warm:flow-recordtypes`, `warm:flow-undocumented`.
- Introduced Permissions prereq IDs `warm:perm-security`, `warm:perm-sensitive`.

## Capsules / MCP SDK
- Capsule prereq logging now records Execution Explorer warmups via the shared prereq IDs listed above.
- Flow Optimizer capsules now capture the new warmups (`warm:flow-*`) so inspectors can trace the FlowOptimizer/RecordType scans that ran before `/summary`, `/coalesce`, `/optimize`, etc.
- Permissions capsules now record the security audit + sensitive field scans before any `/summary`, `/audit`, `/pii`, etc., making it easy to prove what data fed the recommendations.
- `PreRequestOrchestrator` can resolve `$orgId`, `$objectName`, etc., when running cache warmups and writes populated payloads directly into Redis so the subsequent recipe uses cache hits.
- `ScopedNLSProcessor` now passes `appConfig` through to MetadataAnalytics so the prereq orchestrator sees the app-level catalog.
- Baseline `npm run dev` / `npm run start` flows now set `ENABLE_PREREQUEST_DECOMPOSITION=true` by default (still overridable) so prereq orchestration runs outside the capsule profile.

## Notes
- Run `npm run check:compliance` to validate metadata analytics configs after pulling these changes.
