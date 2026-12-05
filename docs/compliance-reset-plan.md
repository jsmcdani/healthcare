# Compliance Reset Plan (2026-01-09)

## Objectives
- Rebuild enforceable compliance guardrails (architecture contract, automated checks, git hooks) without touching the UI shell.
- Keep all work isolated on `feature/compliance-reset` so the baseline development branch remains stable.

## Task List
1. **Baseline Verification**
   - [ ] Run `npm install` inside the new worktree directory (`Servient-compliance`).
   - [ ] Execute `npm run test:quick` to capture current warnings/errors for reference.
2. **Architecture Contract Docs**
   - [ ] Restore or recreate `ARCHITECTURE_COMPLIANCE.md` from the drift-control policy and recent notes.
   - [ ] Update/add the change manifest template so every PR answers the architecture surface questions.
3. **Automated Compliance Checks**
   - [ ] Rebuild `scripts/pre-commit-check.js` (syntax, architecture scan, recipe validation, debug code scan).
   - [ ] Rebuild `scripts/install-hooks.js` to wire the pre-commit hook.
   - [ ] Add `npm run check:compliance` (and ensure it invokes the script for both local + CI).
4. **CI / Pipeline Guard**
   - [ ] Re-introduce `.github/workflows/ci-validation.yml` (syntax + compliance) and update deployment workflow references.
5. **Local Validation & Documentation**
   - [ ] Run `npm run check:compliance`.
   - [ ] Run `npm run test:quick`.
   - [ ] Capture the validation evidence in `SESSION_SUMMARY_<date>.md` for the Inspector/Human Lead.
