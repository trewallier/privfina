# 0064 — Market-data App token via private key on this user-owned repository

Status: accepted

Date: 2026-12-31

Related: 0007, 0034, 0060, ROADMAP §6, [`docs/dev-playbooks/ci-and-supply-chain.md`](../dev-playbooks/ci-and-supply-chain.md)

## Context

- ADR 0060 moved market-data `push` App-token minting to GitHub Actions OIDC (`client-id` only, `id-token: write`) and forbade storing the App private key as an Actions secret.
- That workload-federation path requires a private GitHub App owned by an organization that also owns the workflow repository.
- `trewallier/privfina` is user-owned. After ADR 0060 merged, the first default-branch ingest succeeded, then `push` failed at mint with HTTP 401 `Federated credential authentication failed`. The last successful `push` before that merge used `client-id` plus `secrets.MARKET_DATA_APP_PRIVATE_KEY`.
- Alternatives considered:
  - Keep OIDC and wait for an organization-owned App.
  - Grant `GITHUB_TOKEN` contents write on `push`.

## Decision

- Mint the market-data App installation token with `actions/create-github-app-token` using `vars.MARKET_DATA_APP_CLIENT_ID` and `secrets.MARKET_DATA_APP_PRIVATE_KEY`. Fail closed if either value is empty.
- Keep the other ADR 0060 `push` constraints: default-branch gate, `market-data` environment, checkout and `npm ci --ignore-scripts` before minting, `contents: read` on `GITHUB_TOKEN`, and no `GITHUB_TOKEN` write for the `market-data` branch.
- Do not request `id-token: write` on the market-data `push` job while this repository has no organization.

## Consequences

- Upload can succeed again with the App credentials that already worked on this repository.
- The private key remains an Actions secret scoped to the `market-data` environment when that environment is configured; otherwise the repository secret is used.
- Other ADR 0060 hardening (default-branch ingest, Pages `workflow_run` deploy, pinned runners, `workflow-lint`, SPA CSP) stays in force.

Supersedes
- ADR 0060 App-token minting via Actions OIDC / `client-id` only / no private-key secret. Other ADR 0060 decisions remain accepted.
