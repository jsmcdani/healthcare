# Session Startup (Quick Guide)

Use this flow at the start of every session.

## Fast Start (Interactive)
```
node scripts/start-session.js
```

## Fast Start (Flags)
```
node scripts/start-session.js --task "Tech debt fixes" --agent "codex"
```

## NPM Shortcut
```
npm run dev:session
```

## What It Does
- Logs a session entry to `docs/session-log.jsonl`.
- Starts the dev server (unless you pass `--no-dev`).

## Troubleshooting
- Missing log error on commit: run `npm run session:start -- --task "..." --agent "codex|claude"`.
- Skip session check (emergency): `npm run check:compliance -- --skip-session-check`.
