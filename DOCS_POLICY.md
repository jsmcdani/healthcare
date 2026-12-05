# Documentation Policy

## Canonical Locations
- Root: `README.md`, `AGENTS.md` only.
- Active docs: `docs/` (current specs, runbooks, guides).
- Archive: `docs/archive/YYYY-MM/` (historical or superseded docs).
- Prompts: `src/prompts/` (do not move; runtime dependencies).
- Required reading: `docs/SESSION_README.md` (read every session).

## Archive Rules
- New work goes to `docs/`.
- Historical snapshots, session summaries, and superseded specs go to
  `docs/archive/YYYY-MM/` and keep their original filenames.
- Do not delete docs unless explicitly approved.

## Multi-Agent Hygiene
- One source of truth for docs: `docs/`.
- Add or update an entry in `docs/README.md` when new canonical docs are added.
- Keep `docs/SESSION_README.md` accurate to prevent drift.
