# Session Startup Checklist

Use this checklist at the start of every session (Codex or Claude).

## Required
- Read `docs/SESSION_README.md`.
- Quick guide: `docs/SESSION_STARTUP_README.md`.
- Confirm branch + scope (`git status -sb`).
- Run session log entry:
  `npm run session:start -- --task "..." --agent "codex|claude"`.

## Before You Change Code
- Identify the target app/page + API contract.
- Confirm which docs define the current behavior.
- If unsure, ask before editing.

## Guardrails
- Avoid destructive git commands.
- Keep changes scoped to the current task.
- Update docs when behavior or contracts change.
