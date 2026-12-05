# Claude Code PROD Runbook

This runbook defines how Claude Code operates for PROD work and how we use GitHub
to coordinate between DEV and PROD environments.

## Purpose
- Keep PROD changes traceable and reviewable via GitHub.
- Ensure DEV and PROD stay in sync through explicit handoffs.
- Avoid untracked manual steps during deployments.

## Required Workflow
1) **Work in repo**: all changes flow through GitHub.
2) **Document intent**: use clear commit subjects and PR context.
3) **Handoff via GitHub**: use commits/PRs to share state and decisions.
4) **No out-of-band edits**: avoid manual edits not represented in Git.

## PROD Coordination Rules
- **Single source of truth** is the repository.
- **Every PROD change** must be traceable to a commit.
- **Every deployment step** must be listed in the runbook.
- **Snapshots and data exports** must be committed via Git LFS.

## Handoff Pattern (DEV -> PROD)
1) DEV creates a commit (or PR) with:
   - Change description
   - Validation steps run
   - Deployment notes
2) PROD pulls the commit and executes runbook steps.
3) PROD reports status back through GitHub (comment or follow-up commit).

## Required Artifacts for PROD
- Container tag (WSL build, linux/amd64).
- Data snapshots:
  - `data-export/arango-dump.tar.gz`
  - `data-export/redis-dump.rdb`
- Updated runbooks if steps changed.

## References
- Demo snapshot process: `docs/DEMO_STAGING_RUNBOOK.md`
- Container build rules: `docs/archive/2026-01/CONTAINER_BUILD_PROCEDURE.md`
