# Servient Platform API Inventory

_Last scanned: 2025-10-07_

The Servient platform exposes a broad REST surface anchored in `src/api/routes.js` (mounted at `/api`). Supplemental routers handle dynamic login (`src/api/routes/dynamic-login.js`), administrative provisioning (`src/api/routes/admin.js`), and the prompt testing harness (`src/api/promptTestingRoutes.js`). Counts below were generated from the current source tree (custom script against `src/api/**`).

## Category Summary
| Category | Endpoint Count | Primary Prefixes | Notes |
|----------|----------------|------------------|-------|
| Authentication & Session | 4 | `/api/auth`, `/login` | Credential exchange, JWT validation, branded login page |
| MCP Gateway | 2 | `/api/mcp` | JSON-RPC bridge into the MCP orchestrator and pooled connections |
| Platform Cache & Data Fabric | 13 | `/api/platform-cache` | Status, ingestion, cache CRUD, polling control, and health diagnostics |
| AI & BI Automation | 41 | `/api/ai`, `/api/bi` | Document processors, prompt analytics, workflow optimisation, NL command set |
| Workflow & Flow Automation | 45 | `/api/workflows`, `/api/flows`, `/api/workflow` | Orchestration, discovery, conversion to Flow, deployment, tracing |
| Metadata & Label Intelligence | 29 | `/api/metadata`, `/api/metadata-ingestion`, `/api/label-mismatches` | Metadata discovery, dependency analysis, ingestion control, mismatch remediation |
| Records & Search | 11 | `/api/records`, `/api/search` | CRUD, bulk operations, analytics, semantic and web search tooling |
| Approvals & Governance | 6 | `/api/approvals` | Approval lifecycle, history, statistics |
| Config & Observability | 21 | `/api/config`, `/api/system`, `/api/org`, `/api/health`, `/api/batch`, `/api/queues`, `/api/debug`, `/api/websocket`, `/api/analytics` | Configuration APIs plus operational telemetry and cache inspection |
| Integration Connectors | 15 | `/api/github`, `/api/raml`, `/api/mulesoft` | GitHub sync, RAML lifecycle, MuleSoft discovery and recommendations |
| Admin & Org Provisioning | 28 | `/api/admin`, `/api/provision`, `/api/organizations`, `/api/customers`, `/api/subdomains` | Tenant onboarding, credential rotation, connection management |
| Prompt Testing Harness | 11 | `/api/prompt-testing` | Scenario management, execution history, XML fixtures |

_Total unique method/path combinations identified: 226._

## Highlights by Area

### Authentication & Session
- `POST /api/auth/login` and `GET /api/auth/logout` handle credential exchange before session middleware.
- `GET /api/auth/validate` returns JWT and org context metadata used by the front end.
- `GET /login` serves a dynamically branded login page per subdomain/org configuration.

### MCP Gateway
- `POST /api/mcp/request` funnels structured requests into the MCP orchestrator (tooling, LLM invocation, workflow primitives).
- `GET /api/mcp/test-connections` provides real-time visibility into the pooled MCP client connections.

### Platform Cache & Data Fabric
- Status and health: `GET /api/platform-cache/status`, `GET /api/platform-cache/health`.
- Data operations: `GET|POST /api/platform-cache/data`, `DELETE /api/platform-cache/invalidate`, `POST /api/platform-cache/flush`.
- Polling orchestration: register/deregister, stats, and manual triggers under `/api/platform-cache/polling/*`.
- Connectivity checks: `POST /api/platform-cache/test-connection` validates Redis/Arango reachability.

### AI & BI Automation
- Document pipeline: `/api/ai/documents/analyze|process|batch` with history at `/api/ai/documents/history`.
- Prompt experimentation: `/api/ai/prompts/test*`, registered prompt scenarios, compression analysis, and batch execution.
- Intelligence fabric: `/api/ai/intelligence/*` for context enrichment, caching, contract validation, and execution metrics.
- Workflow intelligence: `/api/ai/workflow/*` covers optimisation, cross-object analysis, coalescing, and recommendations.
- BI hooks: `/api/bi/insights`, `/api/bi/forecast`, `/api/bi/dashboard` expose analytics-ready outputs.

### Workflow & Flow Automation
- Operational control: `POST /api/workflows/execute`, `GET /api/workflows/status`, `GET /api/workflows/analytics`.
- Interactive apps: `/api/workflows/app/*` for conversational workflows including trace toggles and lifecycle management.
- Discovery & conversion: `/api/workflows/discover`, `/api/workflows/convert-to-flow`, `/api/workflows/convert-single`, `/api/workflows/deploy-flow`.
- Flow catalog: `/api/flows` with versioning, rollback, deployment readiness, and status patching.
- Cached insights: `GET /api/workflows/cached-data`, `POST /api/workflow/group-by-action-type` for summary analytics.

### Metadata & Label Intelligence
- Core describe APIs: `/api/metadata/describe`, `/api/metadata/objects`, `/api/metadata/dependencies`, `/api/metadata/compare`.
- Label mismatch remediation suite under `/api/metadata/label-mismatches/*` and legacy `/api/label-mismatches/analyze`.
- Extended coverage: flows, apex, summary, health, and permissions endpoints.
- Ingestion control: `/api/metadata-ingestion/*` exposes job status, customer/org listings, API usage, configuration, and manual triggers.

### Records & Search
- CRUD: `/api/records` (create), `PATCH|DELETE /api/records/:objectType/:recordId`, `POST /api/records/bulk`.
- Query & analytics: `GET /api/records/query`, `GET /api/records/analytics`.
- External discovery: `/api/search/web`, `/api/search/semantic`, `/api/search/extract`, `/api/search/monitor`, `/api/search/analytics`.

### Approvals & Governance
- Lifecycle coverage via `/api/approvals/request`, `/api/approvals/:approvalId/respond`, `/api/approvals/pending|history|stats`, and hard delete.

### Config & Observability
- Config management: `/api/config/flows`, `/api/config/settings`, `/api/config/history`, `/api/config/export`.
- Platform telemetry: `/api/system/health`, `/api/system/services`, `/api/system/report`, `/api/analytics/dashboard`.
- Org utilities: `/api/org/context`, `/api/org/stats`, `/api/debug/cache/keys/:orgId`, `/api/websocket/info`.
- Job visibility: `/api/batch/*`, `/api/queues/*`, and core health checks at `/api/health/*`.

### Integration Connectors
- GitHub integration: repositories, issues, commits, and analytics under `/api/github/*`.
- RAML lifecycle: generate, validate, refine, template retrieval, and session fetch under `/api/raml/*`.
- MuleSoft discovery: `/api/mulesoft/discover/*` plus integration recommendations.

### Admin & Org Provisioning
- Platform-level admin endpoints (`/api/admin/*`) for managing customers, orgs, users, permissions, and token hygiene.
- Provisioning APIs (`/api/provision/*`) back the automated onboarding pipeline, including validation and bulk flows.
- Direct multi-org maintenance via `/api/organizations/:org_key*`, `/api/customers/:name/organizations`, and `/api/subdomains/*` checks.

### Prompt Testing Harness
- Mounted under `/api/prompt-testing`: scenario CRUD, run-all-tests, statistics, and XML history endpoints remain available for legacy regression suites.

> Tip: re-run your endpoint scan (for example, `npm run scan:api`) whenever routes change so these counts stay accurate.
