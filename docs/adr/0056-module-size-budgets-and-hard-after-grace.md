# 0056 — Module size budgets and hard-after-grace CI

Status: accepted

Date: 2026-12-15

Related: 0007, 0032, 0040, 0054, ROADMAP §6t, [`docs/dev-playbooks/ci-and-supply-chain.md`](../dev-playbooks/ci-and-supply-chain.md)

## Context

- SPA and market-data tooling accumulated multi-thousand-line modules (`public/app-controller.js`, `public/render.js`, commercial investment host, `tools/market-data/ingest.ts`). Further product and ingest features tended to land in those files.
- Full ESLint/Prettier as a CI gate remains an explicit non-goal until a repo lint config exists (CI playbook). Contributors still need a **subjective, configurable** signal for module size health and a regression gate so debt does not grow while splits land.
- Alternatives considered:
  - ESLint `max-lines` only — heavier than needed; no lint config yet.
  - Soft report forever — does not stop new over-budget files.
  - Hard fail at 1000 immediately — blocks ongoing work until every split merges.

## Decision

- Adopt a **soft ceiling** of **1000 lines per file** (configurable) for in-scope paths: `public/**/*.js` and `tools/market-data/**/*.ts`. Source of truth: [`tools/file-budgets.json`](../../tools/file-budgets.json) (`maxLines`).
- Enforce via [`scripts/check-file-budgets.mjs`](../../scripts/check-file-budgets.mjs) (`npm run check:file-budgets`) on the CI **`validate`** job:
  - Always publish a health score and offender table (stdout + `$GITHUB_STEP_SUMMARY`).
  - **Hard-after-grace:** fail only on regressions — non-allowlisted files over `maxLines`, allowlisted files over their **pinned ceiling**, stale allowlist paths, or allowlisted files that have fallen ≤ `maxLines` (must remove the entry).
  - Allowlist pins must be **finite numbers ≥ `maxLines`**; invalid pins fail the check (no silent `NaN` health score).
- Extension rule: new product UI registers on an existing composer host / family registry (ADR 0040); new market-data sources land as stage modules under `tools/market-data/`, not by growing `app-controller.js` or `ingest.ts` past budget.
- Keep Vite `root: public/` and calculation ownership in `@finance_engine` (ADR 0032 / 0017). This ADR does not authorize a framework rewrite.

## Consequences

- PRs that grow allowlisted debt or introduce a new over-budget file fail `validate` until the allowlist is updated intentionally (prefer splitting instead).
- Split PRs must lower or remove allowlist ceilings as files fall under `maxLines`.
- Health score is informational (`100 * (1 - regressionExcess / (fileCount * maxLines))`); pass/fail is the regression rule above.
- Not a substitute for ESLint complexity rules; may coexist later without replacing this budget gate.
