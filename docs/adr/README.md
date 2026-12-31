# ADRs (Architecture Decision Records)

Purpose
- Record important architecture and scope decisions in-repo as Markdown files.

Conventions
- One decision per file. Files are numbered with a four-digit prefix (e.g. `0001-...md`).
- Keep ADRs short: status, context, decision, consequences, date, and supersedes (optional).
- **Immutability applies on `master`:** once an ADR is merged to `master`, do not edit its accepted decision text. When a *later* change of mind is needed, add a new ADR that references and supersedes the earlier one.
- **Same-PR refinement:** do **not** introduce an ADR in a PR and then add another ADR in that same PR that supersedes it. Edit the in-flight ADR (and rename the file if the title/slug should change) until the PR merges. The read-only rule does not apply to ADRs that exist only on the feature branch / open PR.

Location
- ADRs live in `docs/adr/`.

Recent decisions
- `0017-converge-on-single-browser-calculation-surface.md` — keep TS engine as formula owner; treat `public/instruments.js` as interim until bundler ADR (implemented by 0032 / ROADMAP §6a).
- `0018-trust-stored-instrument-flows-on-import.md` — import trusts stored `generatedFlows`; migrations only fill lineage metadata (schema v4).
- `0019-adaptive-responsive-workspace-ux.md` — one SPA/visual language; desktop keeps two workspaces; narrow viewports separate browse vs compose and prefer card lists (ROADMAP §4).
- `0020-product-spec-schema-v2-for-expandable-loan-products.md` — freeze schema v1; active product specs use `v2alpha1` with open `variant`, required `productCode`, mortgage family, and subsidy/fee/discount constructs.
- `0021-commercial-mortgage-calculation-primitives.md` — fee/discount application, subsidy customer-rate resolution, and fee-inclusive THM as reusable engine primitives. (Dual-lane *readiness/UI* posture for public offerings is superseded by ADR 0023 / 0025 / 0026; primitives remain in force.)
- `0022-thm-calculator-for-hirdetmeny-verification.md` — 83/2010 Annex THM primitive for verifying (or computing) published tariff notice (Hirdetmény) `thmPct` during product implementation.
- `0023-loan-product-readiness-and-offering-fidelity.md` — schedule-usable vs commercially-usable; public-offering fidelity (no dual-lane UI); customer-perspective subsidy; commercial loan composer architecture. Commercially-usable *definition* for public offerings refined by ADR 0026.
- `0024-representative-example-three-check-verification.md` — representative examples: (1) engine installment at stated rate, (2) THM from offering numbers, (3) THM from engine payments; no packaging-rate camouflage.
- `0025-loan-interest-day-count-act-conventions.md` — ACT/360, ACT/365, ACT/366, 30/360 equal-month formulas; OTP Hirdetmény uses ACT/360 `r×(365/12)/360` (closes ADR 0024 check 1).
- `0026-commercially-usable-requires-three-check-verification.md` — public-offering commercially-usable requires all three ADR 0024 checks (supersedes ADR 0023’s THM-match-only bar).
- `0027-government-security-readiness-and-commercial-composer.md` — split simplified vs commercial investment composers; government-security readiness ladder (no loan THM three-check).
- `0028-home-savings-product-family-and-schema.md` — add `home-savings` schema family + fee types; first product OTP Home Savings Premium Plus 10x30 (LTP loan deferred).
- `0029-home-savings-instrument-type.md` — runtime `InstrumentType: 'home-savings'` cash-flow contract; ÁSZF deposit rate required before interest fidelity.
- `0030-home-savings-readiness-and-commercial-composer.md` — commercial home-savings composer + readiness ladder (no loan THM three-check).
- `0031-ebkm-verification-for-home-savings.md` — EBKM verification bar for commercially-usable home-savings offerings.
- `0032-vite-browser-bundler-and-single-calculation-surface.md` — Vite as Pages SPA bundler (`dist-web`); browser imports `@finance_engine`; retire dual-surface formula copies.
- `0033-home-savings-ebkm-interest-accrual-through.md` — **rejected** (PR #95 / #94): hybrid OTP-maturity interest end for 4x10 residuals is packaging fit only; not adopted without an external citation.
- `0034-government-securities-published-market-data-via-actions.md` — ÁKK market data via GitHub Actions only; compact JSON on `market-data` branch; SPA later fetches Pages-hosted files (ROADMAP §6b).
- `0035-dual-source-akk-allampapir-market-data.md` — same workflow also fetches allampapir.hu (CSRF); combine ÁKK + treasury retail quotes; extended optional families (ROADMAP §6c).
- `0036-allampapir-retail-interest-kamatok.md` — same workflow also fetches Lakossági kamatok (`retailInterest`); publishes `refs/retail-interest.json` with period rates + `offered` (ROADMAP §6d).
- `0037-ksh-inflation-published-refs.md` — same workflow also fetches KSH STADAT ara0040 CSV; publishes append-only `refs/inflation.json` CPI total (ROADMAP §6e).
- `0038-government-securities-market-schema-v2-and-effective-rate-inputs.md` — `data/market/v2/` schemaVersion 2 (coupons/<id>, dayCount, offered, drop `prem`); commercial DKJ/PMÁP/BMÁP effective-rate + real maturity inputs (ROADMAP §6f).
- `0039-webkincstar-daily-price-pdf-market-data.md` — same workflow also fetches WebKincstár daily price PDFs; WebKincstár-prefer quote overlay; `refs/price-calendar.json` for priced / no-price / fetch_failed days (ROADMAP §6h).
- `0040-commercial-investment-composer-host-and-family-registry.md` — extract commercial investment composer host + family registry; §6j registers `composerProfile`s (prefer `coupon-bearing`), does not clone PMÁP (ROADMAP §6j platform refactor).
- `0041-akk-public-offering-capture.md` — same workflow discovers ÁKK `getPublicOfferings`, archives PDF UUIDs (≤20 downloads/family/run; tip+backfill listings), publishes `offerings/<id>.json` + series `saleWindow` + `refs/offering-archive.json` (ROADMAP §6k).
- `0042-webkincstar-remaining-price-reports.md` — same workflow also fetches MÁP Plusz / PEMÁK / Start / KKJ WebKincstár price PDFs into existing `ask`/`bid` columns + price calendar (ROADMAP §6n).
- `0043-playwright-ui-smoke.md` — Chromium Playwright UI smoke under `e2e/` separate from Vitest; no formula asserts; least-privilege `e2e` CI job (ROADMAP §6).
- `0044-mak-ktv-public-offering-ingest.md` — extend ADR 0041 offering capture to Magyar Államkötvény (MÁK); machine id `ktv` / ÁKK label `KTV`; auction PDF schedule parser; product/SPA deferred (ROADMAP §6j / §6k).
- `0045-mnb-bubor-published-refs.md` — same workflow also fetches MNB `bubor2.xls`; publishes append-only `refs/bubor.json` (full history on first tip; ROADMAP §6o).
- `0046-mnb-settlement-calendar-published-refs.md` — same workflow also fetches MNB elszámolásforgalmi XLSX calendars; publishes `refs/settlement-calendar.json` (`HU-VIBER` closed/open exceptions; year-replace on revision; ROADMAP §6p).
- `0047-mak-float-bubor-resolve-without-coupon-write.md` — FLOAT MÁK resolves 3M BUBOR via YAML `indexReset` + VIBER T−3 at runtime; never writes **derived** rates to `families/ktv/coupons/` (ROADMAP §6q). Partially superseded by ADR 0049 for official ÁKK `getCashflow` coupon writes.
- `0048-webkincstar-backfill-series-identity.md` — historical WebKincstár backfill may create marked `identitySource: 'webkincstar.allamkincstar.gov.hu'` series stubs; ÁKK still preferred; ISSUE offerings null-fill WK-origin only (ROADMAP §6m).
- `0049-akk-getcashflow-ingest-and-official-coupon-rates.md` — Actions-only ÁKK `getCashflow` ≤20/run queue; publish `cashflows/<id>.json` + official rate bands into coupons; BUBOR remains gap-fill only (ROADMAP §6r). Partially extended by ADR 0050 (cashflow may persist offering calendars).
- `0050-official-coupon-calendars-pdf-table-or-getcashflow.md` — published `paymentDates` only from PDF tables or getCashflow; wording expansion forbidden; cutover scrub + `paymentDatesSource` (ROADMAP §6s).
- `0051-pluggable-chart-item-valuation.md` — pluggable chart position-value policy; v1 CF ± loan remaining/fee ± WK bid mark; engine-first; injected quotes (ROADMAP §5g Feature B).
- `0052-pluggable-constant-currency-rebase.md` — pluggable chart inflation/BUBOR rebase of total-amount to shared T; mom-chain CPI + LOCF ACT/360 BUBOR; truncate on missing data (ROADMAP §5g Feature C). Truncation-past-tip rule partially superseded by ADR 0055.
- `0053-mapp-pdf-eves-kamat-coupon-ladder.md` — MÁPP ISSUE Kamatteljesítés **Éves kamat** → `families/mapp/coupons/` closed period bands; PDF ladder > retailInterest kamatok (ROADMAP accurate coupon-table rates).
- `0054-workflow-dependency-lockfiles.md` — adopt `.github/workflows/actions.lock` + `actions-lock` verify job; tag refs in YAML, commits in the lockfile (supersedes ADR 0007 Action pinning mechanism in part).
- `0055-constant-currency-tip-locf-dashed-projection.md` — tip mom LOCF past newest published observation + dashed projected chart tails on the same named series; historical mom gaps stay holes (supersedes ADR 0052 truncation-past-tip; ROADMAP §5g Feature C).
- `0056-module-size-budgets-and-hard-after-grace.md` — configurable ~1000-line soft ceiling for `public/**/*.js` + `tools/market-data/**/*.ts`; hard-after-grace allowlist CI (`npm run check:file-budgets`; ROADMAP §6t).
- `0057-mak-ktv-clean-plus-accrued-purchase.md` — MÁK/`ktv` commercial dirty buy = clean price % (`purchasePricePct`) + engine accrued; SPA autofill from quote `ask` only; siblings stay par-plus-accrued.
- `0058-commercial-investment-premature-sale.md` — commercial govsec optional premature `saleDate`; HU-VIBER settle roll; truncate post-settle flows; bid (or MÁPP net-par window) sale inflow; list net P/L. Executable whole-bundle truncation superseded by ADR 0059 (settle/price models retained).
- `0059-commercial-investment-partial-sale-and-position-holdings.md` — `secondaryMarket` family rules (`v2alpha4`); engine position/FIFO/partial face; sell legs + auto-offering folders; security position card chrome (ROADMAP §5i).
- `0060-workflow-security-hardening.md` — default-branch market-data tools, `market-data` environment, Pages deploy after CI + `validate-tree`, pinned runners, `ignore-scripts`, `actionlint`, SPA CSP (ROADMAP §6). App-token OIDC minting from this ADR is superseded by ADR 0064.
- `0064-market-data-app-private-key.md` — mint the market-data App token with `client-id` + private-key secret on this user-owned repository; keep the other ADR 0060 push constraints.
- `0061-engine-inflation-estimator.md` — TypeScript inflation estimator: future YoY series from KSH published CPI + optional injected MNB annual outlook; month/week/day; until/span; locf / damped Holt / mean reversion / horizon blend (ROADMAP §5). Chart overlay LOCF unchanged. Published Inflation Report outlook comes from ADR 0062.
- `0062-mnb-inflation-report-published-refs.md` — same workflow fetches the quarterly MNB Inflation Report hub, chapter-I XLSX, and Hungarian report PDF; publishes `refs/mnb-inflation-report.json` (outlook tables + report text, including monthly uncertainty and quarterly fan ranges). Engine maps the latest forecast years onto the ADR 0061 outlook shape.
- `0063-spa-inflation-estimator-ui.md` — global SPA inflation-algorithm selector and YoY chart from published KSH and MNB Inflation Report refs; browser never calls ksh.hu or mnb.hu.
- Bundle lineage persistence (ADR 0012 / 0013 consequences) is implemented in code; see `InstrumentBundle` in `src/finance_engine/models.ts`.
- Evaluation-result caching lives in `src/finance_engine/eval_cache.ts` (browser dual-surface `public/eval-cache.js` retired under ROADMAP §6a / ADR 0032).

When to write an ADR
- Add an ADR for architecture, persistence, hosting, schema majors, or calculation-strategy boundaries.
- Do **not** create an ADR merely to introduce a new product YAML; follow [`../dev-playbooks/product-lifecycle.md`](../dev-playbooks/product-lifecycle.md) and register the product in the catalog. Agent entry: [`../../AGENTS.md`](../../AGENTS.md).

How to create
- Use the `docs/adr/template.md` or the `create-adr.prompt.md` helper in `.github/prompts/`.
