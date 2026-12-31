# 0060 — Workflow security hardening for default-branch ingest, Pages deploy, and SPA CSP

Status: accepted

Date: 2026-12-20

Related: 0007, 0034, 0038, 0043, 0054, ROADMAP §6, [`docs/dev-playbooks/ci-and-supply-chain.md`](../dev-playbooks/ci-and-supply-chain.md)

## Context

- ADR 0007 / 0054 already deny default workflow permissions, pin Actions via `actions.lock`, and split market-data ingest (read) from App-token push.
- Residual gaps: `workflow_dispatch` could run market-data from a non-default ref while repository secrets were in scope; the App token was minted before `npm ci`; Pages copied `market-data` without re-validating the tree and published in parallel with CI; runners floated on `ubuntu-latest`; `npm ci` executed dependency lifecycle scripts; workflow YAML had no syntax/expression lint gate; the SPA shipped an inline theme boot script and no Content-Security-Policy.
- After this ADR merged, `push` minting used Actions OIDC (`client-id` only). That path returned HTTP 401 on this user-owned repository, so ingest artifacts were produced and not uploaded to `market-data`.
- Alternatives considered:
  - Keep feature-branch `workflow_dispatch` for ingest smoke tests.
  - Keep deploy on every default-branch `push` (faster publish, races CI).
  - Hash-pin Actions in YAML in addition to the lockfile.
  - Add a second workflow security linter beside `actionlint`.
  - Mint the App token with Actions OIDC / workload federation.

## Decision

- Market-data `ingest` and `push` run only when `github.ref_name` is the repository default branch. Tool checkouts pin `ref` to that default branch. Feature-branch ingest changes are merged first or exercised with the local CLI.
- The market-data `push` job uses GitHub Environment `market-data` (deployment branches: default branch only; no required reviewers).
- The `push` job checks out tools, installs dependencies, then mints the App token with `actions/create-github-app-token` using `vars.MARKET_DATA_APP_CLIENT_ID` and `secrets.MARKET_DATA_APP_PRIVATE_KEY`. Fail closed if either value is empty. Leave `owner` / `repositories` unset so the token stays scoped to this repository. Do not request `id-token: write` on the market-data `push` job.
- If ingest uploaded `market-data-v2` and `push` failed, the next default-branch ingest recovers that unexpired artifact only when it came from `.github/workflows/market-data.yml` on the default branch for `schedule` or `workflow_dispatch`, its `generatedAt` is newer than the published tip, and `validate-tree` accepts the recovered tree. Then seed it as the ingest baseline and keep `changed=true` so `push` can upload it.
- Pages deploy triggers on successful **CI** `workflow_run` for a default-branch `push` only. The build job checks out `workflow_run.head_sha` and never a pull-request head. After a successful `market-data` checkout, run `validate-tree`; fail closed if the tip is present but invalid. Keep soft-fail when the branch is missing or resolve/checkout fails so the product SPA still ships.
- Pin GitHub-hosted runners to `ubuntu-26.04`. Set `timeout-minutes` on every job. CI installs with `npm ci --ignore-scripts` (explicit esbuild install only if the platform optional dependency is insufficient). Prefer lockfile-local binaries over `npx`.
- Add a least-privilege **`workflow-lint`** job that runs SHA256-pinned `actionlint` only. Cache the verified tarball keyed by `tools/ci/actionlint.manifest`; re-hash after restore and re-download once on mismatch. Do not add zizmor in this decision.
- Keep SheetJS on the official CDN tarball with lockfile integrity; assert that pin in `validate`. Document manual SheetJS and Poppler bump cadences. Ungroup Dependabot `github-actions` updates so each Action bump is reviewable on its own.
- Publish a meta Content-Security-Policy on the SPA and move the FOUC theme boot script to `public/theme-boot.js`. Keep `style-src 'unsafe-inline'` while `public/index.html` still carries a large inline stylesheet. GitHub Pages still cannot send `frame-ancestors`.
- Solo-maintainer posture: do not require approving reviews, CODEOWNERS reviews, or environment required-reviewers.

## Consequences

- Ingest workflow/tooling changes can no longer be smoke-tested by dispatching a feature branch.
- Pages waits for green `validate` and `e2e` on the default-branch CI run.
- `workflow_run` is a privileged trigger; deploy jobs must keep the default-branch `push` gate and the SHA checkout above.
- Maintainers must create the `market-data` environment, restrict it to the default branch, keep `MARKET_DATA_APP_CLIENT_ID` and `MARKET_DATA_APP_PRIVATE_KEY` available to the push job, and later require the `workflow-lint` check after its first green run.
- A failed push does not lose the ingest tree while the Actions artifact remains unexpired (workflow retention is 7 days). Re-run failed jobs on the old SHA still uses that run’s workflow file; recovery is a new default-branch ingest after this hotfix.
- CSP blocks unexpected script origins; theme boot and same-origin market JSON fetches remain allowed.
