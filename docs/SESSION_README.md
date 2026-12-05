# Session Required Reading

These documents are the minimum context for every session. They define the
platform architecture, data model, and core design assumptions. Read these
before making structural or cross-cutting changes.

## Must Read
- `docs/SERVIENT_ARCHITECTURE_COMPLETE.md` - Platform overview and core layers.
- `docs/HAVEN_LAYER_ARCHITECTURE.md` - Haven layer model and caching topology.
- `docs/CACHE_ARCHITECTURE_HAVEN_ANALYSIS.md` - Cache hierarchy and performance.
- `docs/METADATA_ARCHITECTURE.md` - Metadata ingestion and normalization model.
- `docs/METADATA_GRAPH_SERVICE.md` - Graph service responsibilities and flows.
- `docs/GRAPH_DB_SCHEMA.md` - Graph schema, collections, and edge semantics.
- `docs/UNIFIED_REGISTRY_ARCHITECTURE.md` - Registry structure and lookup rules.
- `docs/SERVICE_GENERATION_GUIDE.md` - How services are created and wired.
- `docs/AI_METADATA_ANALYTICS_ARCHITECTURE.md` - Analytics pipeline and recipes.
- `docs/METADATA_CHANGE_ANALYSIS_ARCHITECTURE.md` - Change analysis data path.
- `docs/CHANGE_IMPACT_CAPABILITY_DESIGN.md` - Change impact capability contract.

## When Working on UI Contracts
- `docs/UI_EDGE_DATA_CONTRACTS.md` - UI edge payload schema and expectations.
- `docs/CAPABILITY_UI_FUNCTIONALITY_MAP.md` - Capability UI map and behavior.
- `docs/CAPABILITY_UI_SPA_DESIGN.md` - SPA layout and navigation model.
- `docs/CAPABILITY_UI_V1_IMPLEMENTATION_PLAN.md` - Implementation constraints.
- `docs/CAPABILITY_GRAPH_INTEGRATION_PLAN.md` - Graph integration and UI usage.
- `docs/UI_REFACTOR_PLAN.md` - Active UI refactor plan.
- `docs/UI_REFACTORING_PROPOSAL.md` - Design intent and tradeoffs.
- `docs/UI_UPDATE_SUMMARY.md` - Latest UI updates and deltas.
- `docs/TEAM_DESIGN_BRIEF.md` - Design brief and goals.
- `docs/NEW GRAPH UI.md` - Graph UI direction and constraints.
- `docs/TECHNICAL_DEBT_REFACTOR_PLAN.md` - Tech debt UI constraints.

## Update Policy
- Add new canonical docs under `docs/`.
- Keep this list short and current.
- Archive superseded docs to `docs/archive/YYYY-MM/`.
- Run `docs/SESSION_STARTUP_CHECKLIST.md` at the start of each session.
