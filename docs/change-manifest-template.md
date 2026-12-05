# Change Manifest Workflow

Every non‑trivial PR **must** include a manifest describing architectural surface area that changed. Create a new Markdown file under `docs/change-manifests/` named with the date plus a short slug, for example:

```
docs/change-manifests/2026-01-05-flow-optimizer-tab.md
```

Each manifest must answer:

1. Motifs added/changed
2. Intents added/changed
3. Recipes added/changed
4. Routes added/changed
5. Registry entries added/changed
6. Canonical IDs introduced

If nothing applies, write “No new surface area.”

## Template

```markdown
# Change Manifest – YYYY-MM-DD short-slug

## Motifs
- …

## Intents
- …

## Recipes
- …

## Routes
- …

## Registry Entries
- …

## Canonical IDs
- …

## Capsules / MCP SDK
- Capsule schema changes:
- Structured output schemas added/updated:
- MCP tool exports or state endpoints:
- Pre-request contracts (intent/recipe prereqs, validator updates):

## Notes
- Optional context, tests, or follow-up items.
```

Stage the new manifest file with the rest of your changes. The contract validation hook fails if a surface-area change does not include a manifest.
