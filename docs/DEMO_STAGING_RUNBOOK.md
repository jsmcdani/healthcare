# Demo Snapshot Staging Runbook

This is a demo snapshot pipeline (data + container) to staging. It is not CI/CD.
Use this when you need a show system with production-like data in staging.

## Quick Checklist (One-Screen)
1) WSL build production image (fresh copy, linux/amd64).
2) Warm DEV cache with `scripts/warm-cache.js`.
3) Export Redis + Arango snapshots; commit to Git LFS.
4) Pull + import snapshots on staging; restart app.
5) Rebuild edges/compute nodes if ingestion or schema changed.
6) Warm staging cache and run verification checks.

## PROD Quick Checklist (Exact Order)
1) Build container in WSL (linux/amd64) and push to Docker Hub.
2) Warm DEV cache (all layers) before any export.
3) Export Redis + Arango snapshots and commit via Git LFS.
4) Pull + import on PROD; restart app container.
5) Rebuild edges/compute only if ingestion/schema changed.
6) Warm PROD cache and verify health + UI pages.

## Scope
- Build production container in WSL (linux/amd64).
- Export ArangoDB + Redis snapshot from DEV.
- Rebuild graph edges/compute nodes if required.
- Warm multi-layer caches.
- Import snapshot to staging and verify.

## Guardrails
- Never hardcode `NODE_ENV`. It is set by docker-compose.
- Use a fresh WSL copy before build to avoid case issues.
- Do not skip cache warmup before Redis export.
- Do not skip edge rebuild if ingestion changed.

## Inputs
- Target orgId (use registry; do not hardcode in new scripts).
- Container tag (e.g., `vX.X.X`).

## Phase 0 - Preflight
1) Confirm case-sensitive paths are correct in Windows before WSL build.
2) Confirm `docker-compose.prod.yml` is the target for staging/prod-like runs.
3) Confirm `package-lock.json` is up to date.

## Phase 1 - Build Container in WSL
```bash
# Fresh copy to WSL
wsl bash -c "rm -rf ~/src/Servient && mkdir -p ~/src && cp -r /mnt/c/Users/jsmcd/MCP/Servient ~/src/"

# Verify case correctness (example for LLMService)
wsl bash -c "ls ~/src/Servient/src/services/ | grep -i llm"

# Build production image (linux/amd64)
wsl bash -c "cd ~/src/Servient && docker buildx build --no-cache --platform linux/amd64 --target production -t jsmcdani/servient-platform:vX.X.X --load ."

# Push from Windows (has Docker Hub creds)
docker push jsmcdani/servient-platform:vX.X.X
```

## Phase 2 - Warm Cache in DEV (Required)
```bash
# Warm all cache layers (L0-L3 plus analytics/AI endpoints)
node scripts/warm-cache.js <orgId>
```

Notes:
- `scripts/warm-cache.js` logs success/fail counts for each layer.
- If a new cache layer exists, add its endpoints to the script before export.

## Phase 3 - Export DEV Snapshots
```bash
# Redis dump
docker exec redis redis-cli -a servient123 BGSAVE
docker cp redis:/data/dump.rdb data-export/redis-dump.rdb

# ArangoDB dump
docker exec arangodb sh -c "arangodump --server.endpoint tcp://127.0.0.1:8529 --server.username root --server.password servient123 --server.database servient --output-directory /var/lib/arangodb3/export --overwrite true"
docker cp arangodb:/var/lib/arangodb3/export data-export/arango-dump
cd data-export && tar czf arango-dump.tar.gz arango-dump && rm -rf arango-dump
```

## Phase 4 - Commit Snapshot (Git + LFS)
```bash
git add data-export/redis-dump.rdb data-export/arango-dump.tar.gz
git commit -m "ADD: Demo snapshot data export"
git push
git lfs push
```

## Phase 5 - Import Snapshot to Staging
```bash
# On staging server
git pull
git lfs pull

# Import (Redis + Arango)
chmod +x data-export/import-data.sh
./data-export/import-data.sh

# Restart app container to load data
docker-compose restart servient-app
```

## Phase 6 - Rebuild Schema / Compute Nodes / Edges (If Needed)
Run only if collectors, edge logic, or schema changed since last push.

Option A - Full ingestion pipeline:
```bash
node run-complete-ingestion.mjs
```

Option B - Re-ingest with validation:
```bash
node run-full-reingestion.mjs
```

Option C - Build edges from existing data only:
```bash
node build-field-reference-edges.mjs
# or
node scripts/build-edges-from-existing.mjs <orgId>
```

## Phase 7 - Cache Warm on Staging
```bash
node scripts/warm-cache.js <orgId>
```

## Phase 8 - Verification (Required)
1) Health check: `curl -I http://localhost:3001/health`
2) Auth/iframe checks per `docs/archive/2026-01/DEPLOYMENT_CHECKLIST.md`
3) Key UI pages load with data:
   - `/change-impact.html`
   - `/technical-debt-dashboard.html`
   - `/workflow-dashboard.html`
4) Edge sanity (if rebuilt):
   - Unknown edges count = 0 (from `run-full-reingestion.mjs` validation)

## Rollback (Snapshot-Based)
- Restore prior image tag in `docker-compose.prod.yml`
- Re-import previous snapshot from `data-export/`
- Restart containers

## References
- `docs/archive/2026-01/CONTAINER_BUILD_PROCEDURE.md`
- `docs/archive/2026-01/PROD_DEPLOYMENT_PIPELINE.md`
- `docs/archive/2026-01/DEPLOYMENT_CHECKLIST.md`
- `data-export/README.md`
- `scripts/warm-cache.js`
