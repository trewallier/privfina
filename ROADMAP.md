# Roadmap

This roadmap is intentionally incremental and dependency-ordered. Completed baseline tracks were removed to keep project tracking focused on active work.

## Active Workstreams (implementation order)

### 1) Engine Foundation For Instruments
- [x] Introduce instrument-specific models (salary, subscription, loan, investment) built on top of one-time and recurring cash-flow primitives.
- [x] Add salary instrument schedule modes: default custom monthly working-day rule and optional cron-like mode.
- [x] Add subscription instrument as recurring outflow instrument wrapper with shared schedule primitives.
- [x] Add business-day conventions and holiday-aware date rolling.
- [x] Introduce stateful instrument simulation subsystem (loan amortization, balance-dependent rules).

### 2) Loan And Investment Instrument Generators
- [x] Add loan instrument v1 (fixed-rate monthly compounding annuity, disbursement accounting toggle, term in months/years).
- [x] Add read-only loan repayment preview that updates as form parameters change.
- [x] Add investment instrument v1 subtypes: regular bond, discount bond, inflation-linked bond with manual yearly inflation inputs.
- [x] Add custom bond subtype: recurring interest payout schedule plus one-time principal maturity repayment.
- [x] Improve investment composer UX with prominent subtype selector, subtype-driven field behavior, and inline info bubbles.
- [x] Refine discount bond contract: mandatory issue/due/transaction dates plus price and face value; keep yield/current_value as derived fields and reserve optional pre-maturity sale date/value for future scope.
- [x] Refine inflation-linked bond contract: mandatory issue/due/transaction dates, annual spread, and period inflation inputs; derive annual maturity schedule and accrual factors from financial date markers.
- [x] Investment field UX: form-local validation, required/optional/calculated markers, dedicated DKJ/PMAP hosts matching YAML, spec-sourced help (ADR 0016 presentation gap).
- [x] Split ÁKK / government-security offerings onto a commercial investment composer (product picker); keep generic bonds on simplified investment (ADR 0027). Catalog readiness stays in metadata/docs, not user-facing form copy.

### 3) Bundle Persistence And Compatibility
- [x] Implement pre-save bounded flow-bundle generation for instrument workflows and persist bundle lineage metadata.
- [x] Extend import/export schema and migrations for instrument bundles while preserving backward compatibility.
- [x] Add caching layer for evaluation results with clear invalidation semantics.

### 4) Responsive Workspace UX Overhaul (next epic)
Goal: keep today’s desktop look and two-workspace usefulness, while making phone use intuitive (browse vs add/edit separation, no sideways table scrolling). Architecture choice: ADR 0019. Requirements live in `docs/spec.md`; interaction guidance in `DESIGN.md`.

Constraints
- Same SPA, same visual language (tokens, card chrome, chart styling); not a second mobile product.
- No domain/persistence/calculation contract changes in this epic.
- Desktop must remain a first-class layout (side-by-side management + visualization), not a stretched phone UI.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] Establish responsive shell breakpoints and document wide vs narrow behavior without changing business logic.
- [x] Desktop polish pass: preserve side-by-side workspaces, composer hide/show, and current visual density while ensuring the shell can host adaptive list/compose modes.
- [x] Narrow browse mode: replace the wide overview table with a card-style configured-flow list (type/name, amount + direction, date summary, include toggle, edit/delete).
- [x] Narrow compose mode: open add/edit as a dedicated full-width form step (or equivalent overlay/panel) with clear Save / Cancel; return to browse after success.
- [x] Progressive add entry: type picker first (one-time, recurring, salary, subscription, loan, investment), then only the relevant form.
- [x] Mobile chart access: reach visualization (range controls + cumulative chart) without scrolling past long composer UI; keep chart usable with touch-friendly controls.
- [x] Touch and feedback basics: adequate tap targets, delete confirmation, brief saved/added feedback after compose succeeds.
- [x] Regression checklist: desktop two-workspace layout still looks intentional; existing create/edit/include/exclude/import/export/chart behaviors unchanged in meaning.

Follow-on list organization (post §4; schema bump allowed)
- [x] Flat collapsible folders for configured flows (desktop table + mobile cards), drag-and-drop / touch long-press membership and reorder, persisted `listStatus`, export/import schema v5.

Follow-on configured-list UX polish (post §4; UI-only; no domain/persistence changes)
Goal: folder-level chart include, duplicate with letter suffixes, position-aware folder drops, whole-Ft characteristic amounts (dual period/∑total for recurring-like rows), tighter list density while keeping ≥44px tap targets.
- [x] Folder visibility eye: session gate so chart includes a child only when folder is included and item is included (`excludedFolderIds`; not in export/`listStatus`).
- [x] Duplicate action for items and folders: insert below source; display-name letter suffix ` B`…`Z` then `AA`…; deep-copy folder children with new IDs.
- [x] Position-aware drop into folders: insert index from pointer Y vs visible children (not always append on folder chrome).
- [x] Card/table characteristic amounts: whole Ft; dual period + ∑total for recurring/salary/subscription; fee-inclusive generated-flow totals for loans/investments/home-savings.
- [x] Tighter list paddings/gaps on cards and folder chrome; keep 44×44 icon buttons and focus rings.

Follow-on interactive chart UX (post §4; UI-only; no domain/persistence changes)
Goal: make the cumulative chart easy to navigate on mobile and desktop — pan, zoom, always-readable axis labels — while keeping the same series pipeline and visual language.

Delivered as one intentional UI PR (readable chrome + pan/zoom viewport + presets/tooltip/a11y together): stacking was optional; the slices below are checklist detail, not separate merge units.
- [x] Readable axes and chart chrome: ResizeObserver-sized SVG, screen-space labels, nice Y ticks, adaptive X ticks, taller mobile chart height.
- [x] Pan and zoom viewport: wheel/pinch/drag, clamp, Fit Y, toolbar zoom/reset; viewport explores the already-loaded series; date pickers still choose which series is computed.
- [x] Flexibility and polish: crosshair tooltip, 1M/3M/YTD/Max presets, area fill, keyboard a11y; unit + e2e smoke.

Follow-on appearance theme (post §4; UI-only; no domain/persistence changes)
Goal: Light / Dark / System color theme with the same visual language (tokens + chart chrome), persisted as a device UI preference (not export/import).
- [x] Theme preference control near the page title (Light / Dark / System; System default); persist under a dedicated localStorage key; resolve System via `prefers-color-scheme`; restyle shell/forms/chart via CSS tokens.

Out of scope for this epic
- Native apps, redesign of investment subtype math/forms beyond layout/navigation, new analytics features from §5, bundler/WASM work.

### 5) Product Analytics And Account Model Evolution
- [ ] Add daily, weekly, and monthly liquidity projections.
- [ ] Add inflation-linked and bond-rate-linked interest rules.
- [x] Engine inflation estimator (TypeScript only; frontend later) — ADR 0061: future YoY CPI series from published KSH inflation, optional injected MNB Inflation Report annual outlook, month/week/day granularity, until-date or span, `locf` / `damped-holt` / `mean-reversion` / default `horizon-blend`. Chart overlay stays ADR 0055 tip mom LOCF.
- [x] MNB Inflation Report ingest (ADR 0062): publish `refs/mnb-inflation-report.json` from the quarterly hub, chapter-I XLSX outlook tables, and Hungarian report PDF text. Soft-fail keeps the previous file. Estimator helper maps the latest forecast years onto the ADR 0061 outlook shape.
- [ ] Inflation estimator UI (ADR 0063): global SPA algorithm selector below JSON backup; YoY chart under the cumulative total chart, using the same date range, with a separate legend for KSH history, dashed selected-model forecast, and published MNB forecast plus range. Browser loads published refs only.
- [x] Chart multi-series visualization (position-value + inflation/BUBOR constant-currency overlays) — see **§5g**.
- [x] Support grace periods and end-term interest capitalization.
- [x] Product-spec schema v2 for expandable loan/mortgage products (open `variant`, `productCode`, subsidy/fees/discounts/purposes/eligibility; ADR 0020).
- [x] Author OTP 1x1 Home Loan mortgage product spec on schema v2 with published tariff notice (Hirdetmény) 2026-04-20 representative example numbers locked in tests.
- [x] Author OTP Green Home Loan (Zöld Lakáshitel) mortgage product spec on schema v2 with Hirdetmény 2026-04-20 representative example numbers locked in tests.
- [x] Author OTP Fixed-for-Term Home Loan (Végig Fix Lakáshitel) mortgage product spec on schema v2 with Hirdetmény 2026-04-20 representative example numbers locked in tests.
- [x] Author OTP Year-Saver CSOK Plus Home Loan mortgage product spec on schema v2 with Hirdetmény 2026-04-20 representative example numbers locked in tests.
- [x] Author remaining Hirdetmény 2026-04-20 mortgage product specs (Village CSOK / Falusi CSOK, Home Start / Otthon Start, OTP Rural Home Renovation Loan / Vidéki Otthonfelújítási) on schema v2.
- [x] Engine primitives for structured fee/discount application, subsidy customer-rate resolution, and fee-inclusive THM (ADR 0021).
- [x] Generic mortgage-loan product-spec mapper and calc-aligned engine-lane tests for all seven Hirdetmény mortgage products (composer UI delivered in §5a/§5b).
- [x] ADR 0022: 83/2010 THM calculator for Hirdetmény verification.
- [x] ADR 0023: schedule-usable vs commercially-usable readiness; public-offering fidelity; customer-perspective subsidy only; dual-lane UI retired.

#### 5a) Loan products — schedule-usable (customer cash flows on UI)
Goal: all nine catalog loans can be composed so the chart reflects **customer** inflows/outflows. Soft hints for purpose / eligibility / discounts. No bank↔state subsidy legs. Post-subsidy rate steps informational only. Architecture: ADR 0023.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] Spec + catalog glossary: document `schedule-usable` and `commercially-usable`; retire dual-lane readiness language (ADR 0023 + this docs slice).
- [x] Simplified loan surface: fold `fixed-rate-mortgage` into the existing loan composer as a subtype/variant (shared simplified annuity math).
- [x] Commercial loan composer box + investment-style product picker for the seven Hirdetmény `mortgage-loan` codes.
- [x] Schedule-usable wiring per commercial product: form → customer-rate schedule → preview → persist bundle with `productId` / `productSpecVersion`; purpose/eligibility/discount as hints.
- [x] Promote catalog rows to `schedule-usable` when the above path works (Rural Home Renovation schedule-usable with commercially-usable still blocked until offering reconciliation + THM match).
- [x] Loan field chrome parity: simplified + commercial loan composers mark required/optional/calculated like investments; site-wide info-chip size locked (`--info-chip-size` / `INFO_CHIP_SIZE_PX`).

#### 5b) Loan products — commercially-usable (offering fidelity)
Goal: commercial UX (fees, discounts, purpose, THM) with **no dual-lane display**. Public-offering products are not ready until **all three ADR 0024 checks** are green (engine installment at stated rate; THM from offering numbers; THM from engine payments + fee package). Closing check 1 alone does not always close check 3 — fee-package fidelity remains an independent gate (csok-plusz). Simplified examples stay on annuity primitives.

Plan slices
- [x] Representative-example verification harness (ADR 0024): (1) engine installment from amount/term/rate; (2) law-based THM from offering numbers; (3) law-based THM from engine monthly payments — gaps stay visible (no packaging-rate camouflage). Engine outputs pinned while gapped; fee-package deltas asserted separately; check 2 green for six products; Rural Home Renovation packaging quarantined with stated-rate engine pin retained.
- [x] Close check-1 installment gaps at the stated rate (ADR 0025: shared ACT/360 equal-month day-count `r×(365/12)/360` + forint rounding via product YAML; no packaging-rate camouflage).
- [x] Close fee-package gaps by authoring missing land-registry lines in product YAML (`tulajdoni-lap-lekeres` 9 600, `terkepmasolat-lekeres` 5 000, `fedezetvaltozasi-koltseg` 10 600; otp-zold new-home packaging adds only collateral-change fee) so engine `totalCreditCostFees` matches published §6.
- [x] Close remaining check-3 gap (csok-plusz) once fee package matches; Rural Home Renovation reconcile separately.
- [x] Commercial composer: fee/discount toggles, purpose field, THM preview from engine (single number).
- [x] Promote six non-quarantined products to `commercially-usable` after all three checks pass + composer↔YAML / THM parity tests (Rural Home Renovation remains schedule-usable / packaging-quarantined; fully-spec-backed embedded product-spec modules deferred).

#### 5c) Deferred (explicitly out of scope for 5a/5b)
- [ ] Bank↔state subsidy settlement cash-flow splits (future government-cost views).
- [ ] Multi-segment interest-period resets and post-subsidy rate steps as simulated schedule changes (informational UI copy only until then).
- [ ] Add scenario analysis for income and expense changes.
- [ ] Add discount-rate configuration and NPV analytics (distinct from §5g chart constant-currency overlays; may share primitives later; §5g does not close this item).
- [ ] Add multi-account modeling and account-scoped cumulative summaries (future extension; current model is single-account).

#### 5d) Government securities — commercial investment composer + readiness (ADR 0027)
Goal: mirror the simplified vs commercial loan split for investments. Catalog `government-security` products (ÁKK / Hungarian State Treasury) compose on a dedicated commercial investment surface; generic bonds stay on simplified investment. Track readiness with the shared catalog ladder; do not apply loan THM three-check.

Plan slices
- [x] ADR 0027: composer split + government-security readiness meanings (`schedule-usable` / `commercially-usable` / `fully-spec-backed`).
- [x] Commercial investment box + treasury product picker (DKJ, PMÁP, BMÁP); move dedicated hosts off simplified investment.
- [x] Edit routing: catalog-backed investment bundles open commercial composer; generic subtypes open simplified.
- [x] Catalog / lifecycle / spec / ownership docs document securities readiness beside loans for future ÁKK additions.

#### 5e) Home savings — OTP Home Savings / Lakástakarék (ADR 0028–0031)
Goal: catalog OTP Home Savings (LTP / lakástakarékpénztár) contracts (first product **OTP Home Savings Premium Plus 10x30**) on a dedicated commercial home-savings surface. Customer-perspective deposits, account fees, opening fee, and OTP Premium; EBKM verification for commercially-usable (not loan THM). Architecture: ADR 0028 (family/schema), 0029 (instrument), 0030 (composer/readiness), 0031 (EBKM).

Constraints
- Do **not** overload `government-security`, simplified investment subtypes, or loan composers.
- No `if (productCode === …)` in core generators (ADR 0015); math in `src/finance_engine/` first (ADR 0017).
- Deposit rate **0.10%**, savings ‰ **3.846**, and contract bounds come from the deposit interest rate sheet annex (USZ Melléklet) 2026-08-03 (product YAML); do not invent alternate rates.
- LTP home loan (lakáskölcsön) / bridging loan (áthidaló kölcsön) is out of scope for this epic (deferred below).

Plan slices (implement in order; each slice should stay PR-sized)
- [x] Accept ADRs 0028–0031 (family/schema, instrument type, commercial composer + readiness, EBKM verification bar).
- [x] Schema v2: add `home-savings` family + `engine.instrumentType: home-savings` + account fee types; validation fixtures cover the new product folder.
- [x] Author `product.yaml` + published tariff notice (Hirdetmény) worked examples; register catalog row **`spec-only`** (`home-savings.premium-plusz-10x30.standard`).
- [x] Update lifecycle playbook / catalog glossary / ownership / `docs/spec.md` for home-savings readiness + EBKM bar.
- [x] Engine primitives + family mapper → promote to **`calc-aligned`** (deposits / fees / Premium / contract via 3.846‰; OTP product-page calculator at-maturity via General Terms and Conditions (ÁSZF) §10 ACT/360 + OTP-aligned first-of-month lastDeposit+2 packaging; ≤4 Ft residuals pinned, not claimed as proven rounding).
- [x] Commercial home-savings composer + product picker + type-picker entry → **`schedule-usable`**.
- [x] Fees / Premium / loyalty hints + EBKM preview + ADR 0031 verification harness → **`commercially-usable`** (ÁSZF EBKM packaging: allocation-period account fees + interest to lastDepositMonth+3 day-1; 8/8 Hirdetmény goldens).
- [x] Embedded frontend spec/adapter parity → **`fully-spec-backed`**.

Schedule-usable review follow-ups (before / with commercially-usable; from PR #83+)
- [x] Collapse browser home-savings product-spec mapper (`home-savings-calculation-adapter.js`) onto shared primitives — avoid a third formula surface beyond ADR 0017 TS↔`instruments.js`; keep locked-example engine↔browser parity green.
- [x] Assert hand-authored `HOME_SAVINGS_PRODUCTS` metadata against product YAML (rates, fees, promo bands, migrationStatus).
- [x] Extract commercial home-savings composer host from `app-controller.js` (god-controller; securities host extract tracked under §6j platform refactor / ADR 0040).
- [x] Lock OTP product-page calculator fee / Premium / contract / at-maturity as authoritative; implement OTP-aligned allocation maturity payout dating (`resolveHomeSavingsMaturityPayoutDate`); pin ≤4 Ft engine residuals with packaging caveat.
- [x] Composer UX declutter: short picker labels (no sale-window dates), “Unavailable since …” (or hidden) under picker, fixed módozat term, Budapest-local start-date default + saleWindow min/max, housing-purpose / opening-fee / total-account-fees info chips (early sell still out of scope).
- [x] Home-savings field chrome parity with commercial loan: required / optional / calculated markers on all composer inputs and calculated outputs (`home-savings-field-help.js` + `applyFieldChrome`).

Deferred (explicitly out of scope for §5e)
- [ ] OTP Home Savings LTP home loan / bridging loan (fee-schedule THM representative examples for Premium Plus 10x30). Prefer reuse of `mortgage-loan` + ADR 0024 patterns in a later epic; new ADR only if that reuse fails.

#### 5f) Home savings — withdrawn Premium / Premium Plus módozatok (historical start dates)
Goal: model **actually sold, then withdrawn** OTP Premium-family savings módozatok so existing contracts can be calculated. Do **not** invent never-sold schemes. Reuse ADR 0028–0031; no new family.

**Sale windows (Europe/Budapest, inclusive):**
| Módozat | From | To |
| --- | --- | --- |
| PRÉMIUM 4x10 | 2023-03-01 | 2025-07-31 |
| PRÉMIUM 8x30 | 2023-03-01 | 2025-07-31 |
| PRÉMIUM PLUSZ 4x10 | 2025-08-01 | 2026-08-02 |
| PRÉMIUM PLUSZ 8x30 | 2025-08-01 | 2026-08-02 |
| PRÉMIUM PLUSZ 10x30 (current) | 2026-08-03 | open |

Constraints
- `startDate` must lie in each product’s `saleWindow` (engine + UI). Withdrawn ⇒ window end is past ⇒ start must be in the past.
- No `if (productCode === …)` in core generators (ADR 0015); scheme params + Premium bands + opening-fee modes live in YAML.
- Account fee default for Plus 4x10/8x30 = **350** Ft/hó (Hirdetmény 2025-09-30 EBKM); earlier 150 Ft/hó cohort is optional examples later.
- Out of scope: pre-2023 Start / Fix / Otthon / BÓNUSZ; Erste / Fundamenta; LTP loan / áthidaló.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ROADMAP §5f + catalog / `docs/spec.md` / naming / ownership: document withdrawn módozatok + sale-window rule; forbid unpublished schemes.
- [x] Schema/YAML: `saleWindow` on home-savings products; author `premium-4x10`, `premium-8x30`, `premium-plusz-4x10`, `premium-plusz-8x30`; add `saleWindow` to 10x30 (`from: 2026-08-03`, `to: null`).
- [x] Engine: `assertStartDateInSaleWindow` + parameterized Premium bands / `promo-fixed-<Ft>` opening fees from YAML → **calc-aligned** examples inside each window.
- [x] Commercial composer: picker lists withdrawn products with historical hint; date min/max = sale window; default start = last day of window (never today; first deposit ÁSZF-exempt from tárgyhó-12) → **schedule-usable**.
- [x] EBKM vs archived Hirdetmény goldens (ADR 0031) → **commercially-usable** per product (can trail): Premium 8x30 4/4 and Premium Plus 8x30 8/8 green; Premium 4x10 (3/4) and Premium Plus 4x10 (7/8) keep a pinned 0.01 without-Premium residual under shared ÁSZF packaging (no productCode fork) and stay schedule-usable (ADR 0033 hybrid rejected).
- [x] Lock accepted deposit-interest model (ACT/360 calendar + whole-Ft year-cap/`Math.round`) and harness tolerances: OTP 10x30 web maturity **≤4 Ft**; internal Plus 8x30 tariff `Kamat` **≤11 Ft** @ witness `startDate` 2025-09-04 (`tariff-kamat-20250930.json`). Probe write-up: `docs/dev-notes/ebkm-4x10-interest-invariance-probe.md`.
- [x] Embedded frontend spec parity → **fully-spec-backed** for Premium / Premium Plus 8x30 (`home-savings-withdrawn-product-specs.js`); 4x10 embed stays schedule-usable identity/engine/saleWindow/fees until the EBKM residual closes.

Deferred interest / EBKM fine-tuning (explicitly out of scope until a later §5f slice)
- [ ] Close remaining 4x10 without-Premium 0.01 EBKM residuals without ADR 0033 hybrid / day shopping (interest path already within tariff tolerance — packaging / K-assembly investigation).
- [ ] Optional: exact 1 Ft match to internal 8x30 tariff `Kamat` (fillér caps, alternate day-count, etc.); do not retune production rounding without a new ADR/slice.

#### 5g) Chart multi-series visualization
Goal: extend the Visualization Workspace cumulative chart beyond the single **total amount** (signed cash-flow running total) series. Users show/hide additional colored curves via eye-icon toggles. Exact item-valuation and balance-rebase formulas are **v1 policies behind named extension points** (alterable later) — this epic locks the visualization capability, not permanent product math. Deliver each feature below as a later **gh-stack**, not one mega-PR.

Constraints
- Keep today’s **total amount** series meaning unchanged (single-account signed cumulative of included flows).
- Valuation / rebase policies are pluggable (e.g. item value-at-day and constant-currency rebase); document v1 policies in docs/spec when a stack starts; do not hard-code permanent ADR formula law in this epic’s framing.
- No `if (productCode === …)` in core generators (ADR 0015); prefer math in `src/finance_engine/` first (ADR 0017); chart stays adapter/visualization.
- Consume published market data only: WebKincstár quotes (§6i / §6n), KSH inflation (§6e / `refs/inflation.json`), MNB BUBOR (§6o / `refs/bubor.json`). Browser never calls official hosts.
- Past the newest published observation, overlays may continue via **LOCF tip projection** (ADR 0055; supersedes ADR 0052 truncation-past-tip); the chart must dash that projected tail on the same named series (no invent before first observation; historical mom gaps leave a coverage hole — tip LOCF does not fill them).
- Builds on post-§4 interactive chart chrome (pan/zoom/tooltip/presets already delivered).
- Distinct from §5c discount-rate / NPV analytics and from §5 liquidity projections — those items stay open.

**v1 policies (alterable; for roadmap clarity only)**
- **Total amount:** existing cumulative series.
- **Position / net-worth-style series:** per included item at day *d*, start from that item’s cash-flow total through *d*; if an exit is modeled, subtract known exit cost, add investment capital regained (v1: WebKincstár sell/`bid` when a quote exists; missing quote → no capital-regained mark), subtract loan remaining capital (and early-payout fee when product data supplies an evaluable on-event fee); if exit conditions are unknown (e.g. home-savings early exit still out of scope), contribution equals cash-flow total through *d* (same as the sum curve). Portfolio curve = sum of per-item values.
- **Inflation curve:** constant-currency rebase of the **total amount** series to a user-selected reference date **T** using published KSH CPI.
- **BUBOR curve:** same rebase idea with one selected BUBOR tenor; tenor picker lists **all** published tenors from `refs/bubor.json`. Shared **T** with inflation.
- **UI:** distinct colors; eye-icon show/hide; toggles are chart chrome (session UX unless a later slice chooses persistence).

Plan features (implement as separate stacks; nested bullets are checklist detail)

- [x] **Feature A — Multi-series chart chrome:** host named colored series with eye-icon visibility toggles without changing series math yet.
  - [x] Named series model on top of existing `renderChart` multi-line support (today mostly used by the DKJ quote host).
  - [x] Eye-icon legend/toolbar; distinct CSS tokens/colors; a11y (toggle state, keyboard).
  - [x] Keep pan/zoom/tooltip/presets working with multiple visible series (tooltip shows visible series at crosshair).
  - [x] Wire **total amount** as the first named series (behavior parity with today when others are off).
  - [x] Spec AC + e2e smoke for toggle show/hide.

- [x] **Feature B — Position-value series (pluggable item valuation):** second chart series from per-item valuation; policy swappable.
  - [x] Docs-first: short ADR or DESIGN/spec note that valuation policy is pluggable; v1 policy above; no productCode forks in generators (ADR 0051).
  - [x] Engine/UI seam: per-item value-at-day over included bundles/flows; fallback path = cash-flow total only.
  - [x] Investment mark path: WebKincstár sell/`bid` when quotes exist; missing quote → no capital-regained mark (v1).
  - [x] Loan path: remaining capital from amortization; early-payout/exit fee only when product/YAML supplies an evaluable on-event fee (bounded as-of exit-cost helper; not a full prepayment product epic).
  - [x] Home-savings / unknown-exit: cash-flow-total fallback.
  - [x] Chart: add position-value series + color + eye toggle.
  - [x] Tests with fixtures (marked govsec day, unmarked day → no capital regained, loan with/without fee metadata, savings fallback).

- [x] **Feature C — Constant-currency overlays (inflation + BUBOR):** rebase the total-amount series to shared reference date **T** (ADR 0052); LOCF tip projection past last published observation with dashed chart tail (ADR 0055).
  - [x] Docs-first: rebase policy pluggable (ADR 0052); tip LOCF + observation frontier + dashed projected tails (ADR 0055).
  - [x] Shared reference-date input in viz chrome (one control for inflation and BUBOR).
  - [x] SPA load `refs/inflation.json` (ADR 0037 published data; `loadInflation` soft-null).
  - [x] Inflation series + eye toggle + color.
  - [x] BUBOR series + eye toggle + color + tenor picker over all published tenors.
  - [x] Tip mom LOCF (inflation) + fixing LOCF (BUBOR) through the chart window; dashed projected segment after `lastObservationDate` on the same series (no separate projected series).
  - [x] Soft-fail when market refs missing (offline / unpublished tip): empty overlay paths and hide those eye toggles without breaking total/position curves.
  - [x] Spec AC + tests for rebase + tip LOCF / frontiers + tenor switch (adapter covers mid-range BUBOR leading-gap skip, historical mom-gap coverage hole without tip-fill, and tenor-dependent rebase).

Out of scope for §5g
- Closing §5c NPV product / arbitrary discount-rate configuration UI.
- Daily/weekly/monthly liquidity projections (still open under §5).
- Full loan early-repayment product simulation / partial prepayment journeys beyond as-of exit cost for the chart series.
- Home-savings early-sell product math.
- Inventing missing WK prices, CPI, or BUBOR fixings.
- Multi-account model (§5c).
- Changing the meaning of the existing total-amount series.

#### 5h) Commercial investment premature sell (ADR 0058)
Goal: let users configure an optional premature sell date on commercial government securities so cash flows and list net P/L match a secondary-market exit (including MÁPP’s post-kamatjuttatás nettó-100% window).

Constraints
- Commercial govsec only (DKJ / PMÁP / BMÁP / FixMÁP / MÁPP / MÁK); exclude Babakötvény and home-savings; do not execute simplified pedagogical `saleDate`/`saleValue`.
- Specs + ADR first; math in `src/finance_engine/` (no product-code branches in core generators).
- Never invent WebKincstár bids; settle via HU-VIBER following roll.

Plan slices
- [x] Product YAML / ROADMAP / spec / DESIGN + ADR 0058 (MÁPP 5-munkanap net-par window rules).
- [x] Engine: settle roll, flow truncation, parameterized proceeds, MÁPP window + compounded face; unit tests.
- [x] Commercial composer sale-date UI + save-time apply; configured-list sell date + net P/L; position-value stop after sale inflow.

Out of scope for §5h
- Tax/withholding on sale; issuer early call; collateral-purpose transfer; Babakötvény buyback; home-savings early-sell product math.

#### 5i) Partial sells + offering-position holdings (ADR 0059)
Goal: denomination-aligned partial face sells with remainder to maturity; multi-buy offering positions with FIFO sells up to account balance; auto-grouped buy/sell list items; separated sell UI (face in / price out + sell-all); default labels `{family short} {series name}`.

Constraints
- Product YAML `secondaryMarket` = family rules only (no lots/sales/balance in YAML). Engine owns holdings math; SPA owns buy/sell legs + `listStatus` auto-folders.
- Commercial govsec only; Babakötvény `transferable: false`; no pedagogical simplified-bond execution.
- Specs + ADR first; math in `src/finance_engine/` (no product-code branches in core generators). ADR 0056 file budgets.

Plan slices
- [x] Default commercial labels from family short + series short; stamp `marketSeriesName`.
- [x] ADR 0059 + product schema `secondaryMarket` (`v2alpha4`) + YAML/registry parity + ROADMAP/spec/DESIGN.
- [x] Engine: position holdings, partial lifecycle scale, FIFO multi-lot reconcile; unit tests.
- [x] SPA: sell legs (`legKind: premature-sale`), face sold + sell-all bind, migrate ADR 0058 whole-sale; chart/list remaining face.
- [x] Auto-offering folders (export schema v6), multi-buy lock, collapsible buy/sell edit focus.
- [x] Security position cards: present `systemKey` auto-groups as one card with buy/sell lines (edit/remove per leg); card hide/edit/delete; no Duplicate; legs not independently draggable (ADR 0059 presentation).

Out of scope for §5i
- Tax/withholding; issuer calls; non-FIFO lot methods; inventing bids; putting lots/balance in product YAML; security Duplicate / position-instance identity.

### 6) Platform, Data Integrations, And Operations
- [x] v1: external data fetch adapter — browser loads GitHub-hosted published market JSON via §6b SPA loader (ADR 0034); not live ÁKK

- [ ] Add import and export helpers for CSV or spreadsheet workflows.
- [ ] Define Node package management and update strategy (ADR required)
- [x] Add GitHub Actions CI/CD workflows for build, test, and deploy
- [x] Harden PR CI vs Pages deploy (read-only `ci.yml`, official Pages Actions deploy, Actions pinned via workflow dependency lockfile) per ADR 0007 / 0054 — playbook: [`docs/dev-playbooks/ci-and-supply-chain.md`](docs/dev-playbooks/ci-and-supply-chain.md)
- [x] Adopt GitHub Actions [workflow dependency lockfiles](https://docs.github.com/en/actions/how-tos/secure-your-work/lock-workflow-dependencies) (`.github/workflows/actions.lock` + `actions-lock` verify job) per ADR 0054
- [x] Define supply-chain security policy: Dependabot (npm + Actions), CodeQL, lockfile + `npm ci`, `SECURITY.md` / private reporting; signing deferred with Node package ADR
- [x] Harden market-data workflow runtime installs: pin `ubuntu-26.04`, SHA256-verify + cache Poppler debs, App token `client-id` (clear `app-id` warning), lockfile-local `tsx` — playbook §E
- [ ] Document update strategy and release process (patch/minor/major cadence)
- [x] Maintainer: flip Pages source to GitHub Actions, enable branch protection requiring `validate` (+ CodeQL `Analyze`), secret scanning / push protection, then delete obsolete `gh-pages` branch (checklist in CI playbook)
- [x] Playwright Chromium UI smoke on PR CI (ADR 0043) — stacked slices:
  - [x] ADR + ROADMAP/spec/playbook framing (smoke vs Vitest; planned `e2e` job)
  - [x] Harness under `e2e/` + boot smoke (`npm run test:e2e`)
  - [x] Remaining smoke specs (one-time, edit/delete, narrow shell, import/export, commercial-loan open)
  - [x] Least-privilege `e2e` CI job alongside `validate`
  - [x] Cache Playwright Chromium under `~/.cache/ms-playwright` + CI build-once / preview-only webServer (workers stay 1)
- [x] Maintainer: require the `e2e` status check on the default branch after the first green run (ADR 0043 / CI playbook; same pattern as CodeQL `Analyze`)
- [x] Workflow security hardening (ADR 0060): default-branch market-data gate + pinned tool checkout; App token after `npm ci`; `market-data` environment on push; Pages deploy after successful default-branch CI; `validate-tree` before materialize; pin `ubuntu-26.04`; job timeouts; `npm ci --ignore-scripts`; lockfile-local Playwright/Vite/`tsx`; `workflow-lint` (`actionlint`); ungroup Dependabot Actions; SheetJS CDN integrity assert; SPA meta CSP + `theme-boot.js`
- [x] Restore market-data App token minting with `client-id` + `MARKET_DATA_APP_PRIVATE_KEY` on this user-owned repository (ADR 0060 / ROADMAP §6); keep default-branch, environment, and post-`npm ci` minting; republish an unexpired ingest artifact left by a failed push
- [x] Maintainer: require branches to be up to date on the default branch (CI playbook)
- [ ] Maintainer: create `market-data` environment (default branch only); keep `MARKET_DATA_APP_CLIENT_ID` and `MARKET_DATA_APP_PRIVATE_KEY` available to the push job; require `workflow-lint` after the first green run; confirm Actions default token is read-only and Actions cannot create/approve PRs (CI playbook)

#### 6t) Module size budgets + SPA/tools modularity (ADR 0056)
Goal: keep `public/**/*.js` and `tools/market-data/**/*.ts` extendable under a configurable ~1000-line soft ceiling; CI reports a health score and **hard-fails regressions** via an allowlist (hard-after-grace) while debt is split out.

Constraints
- Soft ceiling source of truth: [`tools/file-budgets.json`](tools/file-budgets.json) (`maxLines`).
- Checker: [`scripts/check-file-budgets.mjs`](scripts/check-file-budgets.mjs) / `npm run check:file-budgets` on CI `validate`.
- Do not re-grow `app-controller.js` / `ingest.ts` — extend via composer hosts, family registry (ADR 0040), or ingest stage modules.
- Vite `root: public/` and `@finance_engine` calc ownership unchanged (ADR 0032 / 0017). Not a React rewrite; not full ESLint.

Slices
- [x] ADR 0056 + file-budget config/checker + `validate` step + playbook / AGENTS / ROADMAP framing (allowlist today’s over-budget files).
- [x] Split `public/render.js` → `render-list.js` + `render-chart.js` (+ thin barrel); lower/remove allowlist.
- [x] Split `public/controller/market-data-autofill.js` by concern (dates / sale-window / coupons / patch).
- [x] Extract `commercial-investment-market-panel.js` from commercial investment composer host.
- [x] Extract remaining hosts from `app-controller.js` (commercial loan, simplified investment, simple-flow composers, optional list-workspace) until under budget.
- [x] Extract `tools/market-data/ingest.ts` stage modules; keep `ingestMarketData` orchestrator + CLI contract; clear allowlist.

Out of scope for §6t
- Test-file / `src/finance_engine/` / `public/index.html` budgets (may follow later).
- ESLint complexity rules.

#### 6a) Vite bundler — single browser calculation surface (ADR 0017 → 0032)
Goal: ship one calculation surface so the GitHub Pages SPA imports TypeScript from `src/finance_engine/` via Vite and dual-surface formula copies under `public/` can be deleted (`instruments.js`, `loan-fees.js`, `thm.js`, `eval-cache.js`, BMAP helper mirrors). Static Pages hosting unchanged (ADR 0003). WASM remains §8.

Constraints
- Vite only (no Webpack/Turbopack for this epic).
- Vite `root: 'public'`, `build.outDir: '../dist-web'`; Pages publishes `dist-web` after cutover.
- Keep `tsc` → `dist/` as library/`build:lib`; do not treat `dist/` as the SPA deploy root.
- Browser import graph must not pull Node product-spec loaders (`fs` / `path` YAML readers under `product_specs/`).
- Embedded `*-product-spec.js` / UI metadata stay as-is; build-time YAML embed is out of scope for §6a.
- After each merged slice, CI must still deploy a loadable SPA.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0032: Vite as Pages bundler + browser-safe engine graph; ownership / ADR index; fix ADR 0017’s stale ROADMAP §5 pointer to §6a (do not rewrite 0017 Decision text).
- [x] Scaffold Vite (`vite.config`, scripts `dev` / `build` / `build:lib` / `preview`, `@finance_engine` alias, Pages `base: '/privfina/'`) without changing runtime math; prove `dist-web/` builds while deploy still publishes `./public`.
- [x] CI / Pages cutover: `deploy.yml` runs Vite build and sets `publish_dir: ./dist-web` (keep dual JS math temporarily).
- [x] Browser-safe engine entry + retire thin mirrors: wire `loan-fees` / `thm` / `eval-cache` / BMAP rate helpers to TS; delete JS formula copies; share Vitest alias.
- [x] Retire `public/instruments.js` calculation surface: generators/day-count call engine; keep UI-only normalize helpers; update adapters/tests.
- [x] Recurrence alignment + docs closure: delegate `recurrence.js` date/schedule overlap to engine; mark dual-surface retired in formula-ownership / ownership / DESIGN/spec as needed; check off §6a.

Out of scope for §6a
- WASM / Rust/Go rewrite (§8); storage port (§7); React rewrite; full YAML-in-browser product loading; blocking on §5e commercially-usable.

#### 6b) Government securities published-data pipeline (ADR 0034)
Goal: accumulate the **minimum public market data** the static SPA needs to list Hungarian government securities (current and past) and auto-fill pricing, by querying official ÁKK sources on a schedule from GitHub Actions and persisting compact published JSON on GitHub. Official ÁKK endpoints are contacted **only by Actions**, once per day; afterward the SPA (and any later tooling) reuses GitHub-hosted files without calling those sources again. The SPA loads published JSON at **runtime via `fetch`** (same-origin Pages URL)—**not** bundled into the JS build. Complements §6 “external data fetch adapter” (browser consumes published JSON, not ÁKK).

Constraints
- v1 families only: `dkj` | `pmap` | `bmap` (SPA `productCode` folders).
- Daily budget: **2** ÁKK GETs (`getSecurityWithOutstanding` + combined `getNetworkRates`); do not loop per offering.
- Persist only `data/market/v1/` on the `market-data` branch; never commit raw API payloads.
- Append-first `(id, settleDate)`; empty/unchanged settles → success, no commit.
- Least-privilege workflow per ADR 0007; data-branch pushes skip full app `validate`.

Published layout (on `market-data`, later copied to Pages as `/privfina/data/market/…`):

```text
data/market/v1/
  manifest.json
  families/{dkj,pmap,bmap}/series.json
  families/{dkj,pmap,bmap}/latest.json
  families/{dkj,pmap,bmap}/quotes/<id>.json
```

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0034: Actions-only ÁKK contact, `market-data` branch, schemaVersion 1 layout, append-first merge, out-of-scope browser→ÁKK.
- [x] `tools/market-data/` CLI: fetch (2 GETs) → normalize → merge/ingest under `data/market/v1/` (canonical ids, accumulating series, same-day conflict fail); Vitest fixtures (no live captures in git).
- [x] `.github/workflows/market-data.yml`: `ingest` (read) + `push` (GitHub App token); fail-closed branch resolve; `validate-tree` before commit; pinned `tsx` + bash git helpers.
- [x] Defer `refs/dkj-base.json` for v1 — BMÁP DKJ-base stays manual until a later slice names a source (`refs/inflation.json` delivered in §6e / ADR 0037).
- [x] Pages deploy materializes tip of `market-data` into the site artifact under `data/market/` (same-origin SPA `fetch`; soft-fail if branch missing).
- [x] Contract fixture + SPA runtime loader (`manifest` → `series` → `latest` → optional `quotes/<id>`); session cache; manual-entry degrade when files missing.
- [x] Commercial investment composer: series picker + optional settle-date control; auto-fill from published mapping; never clobber amount / purchase date. *(superseded by commercial investment UX restructure below — settle-date / never-clobber purchase date)*
- [x] Acceptance (code / preview): online path populates non-amount fields; offline path stays usable; no official ÁKK calls from the browser; edit path does not autofill without an explicit series pick. *(superseded by UX restructure — purchase/settlement drives lookup; Manual reset when series has no quote history)*
- [ ] Maintainer after merge: confirm live Pages serves `/privfina/data/market/v1/manifest.json` (deploy materialization).
- [x] Commercial investment market UX follow-up: series change refreshes DKJ remaining days + BMÁP/PMÁP first-coupon / temporary `0 + askYield` rates; picker lists past + available (name-year + issue M/D heuristic until Államkincstár sale windows); `auto` / `unavailable` field chrome; uniform control heights; desktop native date-picker affordance; drop autofill field-list hint. *(settle-date / Update-from-latest pieces superseded by UX restructure below)*
- [x] Commercial investment UX restructure: fixed field rows (amount+purchase/settlement, rates or DKJ price+term, issue/start/coupon or DKJ remaining+maturity); remove quote settle date + Update-from-latest; autofill on series or purchase/settlement change with always-overwrite sourced fields + clear unsourced marketable fields; nearest-date clamp (purchase/settlement never `auto`); Manual reset only when series has no quote history; stale-apply token around quote fetch; `auto` fields read-only; `denominationUnit` snap-on-blur + submit validation + create-only default.

Out of scope for §6b
- Live CORS fetches from the browser to ÁKK or tertiary retail sites.
- Storing raw API/xlsx payloads in git.
- Full matured outstanding dump in hot `series.json`.
- Auto-authoring product-spec YAML from market data.
- Bundling market JSON into the SPA JavaScript build.
- Time-partitioning quote files (revisit only if measured size warrants).
- Authoring `refs/dkj-base.json` (still deferred; temporary quote-yield fill is UI-only for BMÁP/PMÁP until consumers wire inflation refs).

#### 6c) Dual-source ÁKK + allampapir.hu ingest (ADR 0035)
Goal: enrich published `data/market/v1/` with Magyar Államkincstár retail network prices from allampapir.hu in the **same** scheduled Actions run as ÁKK, merge overlapping DKJ/PMÁP/BMÁP quotes (treasury-prefer for bid/ask), and publish every available paper family for later SPA use — still one digest-gated commit to `market-data`.

Constraints
- Actions-only contact for both ÁKK and allampapir.hu; browser must not call either host.
- CSRF bootstrap + `get_papers_with_prices` + `get_prices` per key in `data.papers` (no fixed allowlist); soft-ok empty/404 papers.
- schemaVersion 1 quote columns unchanged (`d,bid,ask,by,ay,ai`); required families `dkj|pmap|bmap`; optional `fixmap|ktv|mapp|baba|emap|omap`.
- Combine before merge; ÁKK catalog wins identity fields; allampapir wins conflicting same-day quote numerics.
- Persist only compact published JSON; never commit raw payloads or papermeta HTML.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0035: dual-source fetch, CSRF, extended families, treasury-prefer combine, single merged push.
- [x] `tools/market-data/`: fetch-allampapir + normalize + combine; extend FamilyCode / REQUIRED_FAMILIES; Vitest fixtures.
- [x] Wire `ingest` / `ci-ingest` / workflow raw dir; one artifact → one `market-data` commit (job split unchanged).
- [x] Docs: ownership, spec, CI playbook, market-data README.

Out of scope for §6c
- SPA composer/loader for new optional families.
- Publishing EHM yields, green flags, or papermeta.
- Browser CORS to allampapir.hu.
- Auto-authoring product-spec YAML from market data.
- Lakossági kamatok / retailInterest period rates and `underIssue` (see §6d).

#### 6d) allampapir retail interest — Lakossági kamatok (ADR 0036)
Goal: publish Magyar Államkincstár **period interest declarations** and **currently offered** flags from allampapir.hu `/kamatok` (`retailInterest` JSON) into `data/market/v1/refs/retail-interest.json` in the **same** scheduled Actions run as ÁKK + network prices, so SPA availability / rate display can stop relying on name-year heuristics and missing `prem`.

Constraints
- Actions-only contact; browser must not call allampapir.hu.
- CSRF + `POST /api/retailInterest/get_all_data` (JSON primary). Do **not** use XLSX as production source (`underIssue` missing; no spreadsheet parser in-repo).
- schemaVersion 1 additive refs path; full replace on digest change; never overload PMÁP/BMÁP `series.prem` with period coupons.
- Persist only compact published JSON; never commit raw API / xlsx payloads.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0036 + ROADMAP / ownership / spec / CI playbook / market-data README.
- [x] `tools/market-data/`: fetch-retail-interest + normalize + merge into tree + validate digests; Vitest fixtures.
- [x] Wire `ingest` / `ci-ingest` / workflow; Pages materialization already sparse-copies `data/market/v1` (includes `refs/`).
- [x] SPA loader + available/past labels from `offered`; period kamat shown informationally (PMÁP/BMÁP never mapped into interest premium); FixMÁP commercial hosts land under §6j (not this slice).

Out of scope for §6d
- Replacing dual-source **price** ingest (ADR 0035).
- Auto-authoring product YAML; `refs/inflation.json` / `refs/dkj-base.json`.
- Browser CORS; XLSX as primary source.

#### 6e) KSH inflation refs — STADAT ara0040 (ADR 0037)
Goal: publish Hungarian CPI **Összesen** from KSH STADAT table 1.2.1.2 into `data/market/v1/refs/inflation.json` in the **same** scheduled Actions run as ÁKK + allampapir, append-only with hard fail on historical revisions, so later slices can drive PMÁP inflation inputs and CI sanity checks.

Constraints
- Actions-only contact to `ksh.hu`; prefer **CSV** URL (`ara0040.csv`) over HTML parsing; no XLSX dependency.
- schemaVersion 1 additive refs; `unit: pct_change` (index − 100); series `yoy` | `mom` | `ytdFromDec` | `ytdYoy` + derived `annualAverage`.
- Append-first `(series, ym)`; identical skip; different pct → fail ingest. Digest excludes `generatedAt`.
- Daily cron; write only when digests change. Ingest-only this slice (no SPA / PMÁP autofill / rate sanity CI).

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0037 + ROADMAP / ownership / spec / CI playbook / market-data README.
- [x] `tools/market-data/`: fetch-ksh-inflation + normalize + immutable merge + validate digests; Vitest fixtures.
- [x] Wire `ingest` / `ci-ingest` / CLI / daily `market-data.yml` schedule; Pages materialization already sparse-copies `refs/`.

Out of scope for §6e
- SPA loader or composer inflation display; replacing temporary PMÁP `0 + askYield` autofill.
- CI assert PMÁP effective ≈ premium + KSH annual average.
- Category / nyugdíjas columns; `refs/dkj-base.json`; browser CORS to ksh.hu.

#### 6f) Government securities schema v2 — effective rates, coupons, real maturity (ADR 0038)
Goal: align published market JSON and DKJ/PMÁP/BMÁP product inputs with ingested reality — effective period rates, real maturities, optional future coupon rates, series-level day-count — and cut the SPA over to `data/market/v2/`.

Constraints
- Docs/ADR and product YAML update **before** engine/UI behavior changes.
- Publish under `data/market/v2/` schemaVersion 2; after cutover reject schemaVersion 1 (soft-fail if tree missing).
- No `if (productCode === …)` in core generators (ADR 0015); math in `src/finance_engine/` first (ADR 0017).
- Do not invent coupon cash flows for periods with undefined rates; do not invent BMÁP/PMÁP maturity (+6y/+10y).
- Optional-family composers stay out of this slice (§6j).

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0038 + ROADMAP / ownership / spec / CI playbook / market-data README + government-securities extension matrix stub.
- [x] Product YAML + examples: effective `annualCouponRatePct`, required `maturityDate`, optional `couponSchedule` / `dayCountConvention`; slim outputs; DKJ `remainingDays` derived; **specVersion v2alpha2** for the breaking input contract.
- [x] `tools/market-data/` v2: drop `prem`; `coupons/<id>.json` with nullable / multi-band rates; `dayCount` / `offered`; canonical id join; `ktj` / `map2` routing stubs; fixtures + validate.
- [x] Engine + adapters: shared day-count/accrued (prior-coupon accrual start); schedule null/gap skip; DKJ remaining-days + ACT/360 annualization in `finance_engine`; retire invented term years; Vitest.
- [x] SPA loader/autofill/forms hard-cut to v2; drop `0 + askYield` premium mapping; Pages materialization of `data/market/v2/`; schema-owned plain-language field help; bundle edit migration (base+premium → effective rate).
- [x] Cutover hardening: v1→v2 baseline lift on first ingest; prune-on-publish (`rm -rf` v2 before artifact extract + orphan prune in `writeMarketTree`); empty retailInterest soft-fail.
- [ ] **Close §6f only after live cutover:** `workflow_dispatch` market-data → tip has `data/market/v2/manifest.json` → Pages serves `/privfina/data/market/v2/manifest.json`. Until then: **code complete; cutover pending**.

Out of scope for §6f
- `refs/dkj-base.json`; commercial inflation+premium composition as composer inputs.
- Auto-authoring product YAML; browser CORS to market hosts.
- Commercial composers for FixMÁP and other optional families (§6j).

#### 6g) _(relocated to §6j)_
Optional-family commercial composers (FixMÁP and peers) moved after the §6i SPA consumer epic — see **§6j**.

#### 6h) WebKincstár daily price PDF into market-data ingest
Goal: extend the existing scheduled market-data workflow so each run also collects Magyar Államkincstár (WebKincstár) **daily price tables**, parses **all listed prices** into published `market-data`, and records days with **no prices** so calendar gaps (weekends / holidays) can be distinguished from missing ingest. Discovery / fetch contract: [`docs/dev-notes/commercial-investment-market-data-availability-assessment.md`](docs/dev-notes/commercial-investment-market-data-availability-assessment.md).

Constraints
- Actions-only contact; browser must not call WebKincstár.
- Prefer parsed published JSON on `market-data` over committing raw PDFs.
- Design PDF→row parsing so a later historical backfill (§6m) can reuse it; **do not** implement backfill in this epic.
- ADR when the published shape / merge rules need a boundary decision.
- **Attribution / legal:** credit Magyar Államkincstár (WebKincstár) as the price-table source where the published tree or product docs expose that data; document that republished figures are **informational**, may lag or differ from the live treasury table, and are **not** official investment advice or a substitute for the issuer/distributor publications.

Plan slices (implement in order; each slice should stay PR-sized). Detail: [`docs/dev-notes/roadmap-6h-webkincstar-price-ingest-plan.md`](docs/dev-notes/roadmap-6h-webkincstar-price-ingest-plan.md); architecture: ADR 0039.
- [x] ADR 0039 + docs: Actions-only POST, DKJ+MAK reports, WebKincstár-prefer quotes, `refs/price-calendar.json`, soft-fail, `pdftotext`, attribution / accuracy notes (no runtime change).
- [x] Fetch + pure text parser + Vitest `pdftotext` fixtures (priced + no-price); not yet wired into live ingest / workflow.
- [x] Overlay into combine→merge; calendar merge + digests; CLI flags; soft-fail + same-day rewrite; fixture-driven ingest tests.
- [x] `market-data.yml` Poppler on ingest job; acceptance close (priced + no-price + attribution; parser reusable for §6m; SPA unchanged).

Out of scope for §6h
- Historical backfill of older settles (§6m).
- SPA composer changes beyond consuming whatever the published tree already supports (see §6i).

#### 6i) SPA uses WebKincstár-enriched market data
Goal: commercial investment composer (DKJ / PMÁP / BMÁP) consumes the published tree §6h adds — richer quotes plus `refs/price-calendar.json` — so purchase/settlement lookup and chrome reflect priced vs no-price days, and WebKincstár source attribution is visible. Also close the gap where kamatok `series.offered` is published but not shown on the series picker.

Constraints
- Browser only `fetch`es same-origin `data/market/v2/`; never WebKincstár / ÁKK / allampapir.
- Do not change quote columns or invent per-row provenance (ADR 0039).
- Soft-fail if calendar / manifest refs missing (manual path unchanged).
- No new ADR unless the published shape changes; extend `docs/spec.md` + ownership + this checklist. ADR 0039 remains the published contract.
- Deliver as a **gh-stack** of PR-sized layers; open a temporary tip→`master` head PR for full-stack CI (do not merge the head PR).

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ROADMAP renumber (§6i inserted; optional-family / offering / backfill letters shifted) + spec / ownership ACs for calendar loader, clamp hints, attribution, `offered` labels.
- [x] SPA loader: `loadPriceCalendar` + calendar-aware `resolveQuoteForPurchaseDate` + fixtures/tests.
- [x] Commercial composer UX: available/past picker labels via `series.offered`, attribution disclaimer, clamp / no_price / fetch_failed hints.
- [x] Close §6i: check off ROADMAP/spec; soft-fail regression; temporary tip→`master` CI head PR (close, do not merge).

Out of scope for §6i
- Optional-family commercial hosts (§6j).
- Offering / sale-window capture (§6k).
- SPA consumption of offering sale windows / coupon calendars (§6l).
- Historical backfill UX (§6m).
- Inflation as commercial composer inputs; `refs/dkj-base.json`.

##### §6i follow-on — discount quote history chart (UI-only)
Late add-on after §6i close; does not reopen the §6i ingest/calendar slices.
- [x] Discount (DKJ) buy/sell % history chart under the commercial discount host: two linear lines (Buy % = `ask` / eladási, Sell % = `bid` / vételi) from the selected series’ published quote file; reuses viz-pane `renderChart` primitives (multi-line / `%` / linear path + hover tooltip); Manual entry / no history / non-discount product hides the chart; no pan/zoom toolbar on the embedded host.

##### §6i follow-on — hide printed formed (nyomdai) series (UI-only)
Data-driven picker filter; no ingest/schema change. English term: **printed formed** (Államkincstár EN); see [`docs/dev-playbooks/english-product-naming.md`](docs/dev-playbooks/english-product-naming.md).
- [x] Commercial Market series picker: **Hide printed formed series** under Treasury product when the loaded family includes any printed formed names (`Nyyyy/nn`, `Kyyyy/nn`); default checked → dematerialized (account-form) options only; uncheck to include printed formed; edit restore of a printed formed `marketSeriesId` unchecks the filter (session-only).

##### §6i follow-on — commercial offering timeline (UI-only)
Display-only issue→maturity Gantt at the top of the commercial investment form; no ingest/schema change; no bar→series selection coupling (ADR 0040 host boundary).
- [x] Composer-top offering timeline: horizontal bars for published series (`issue`→`mat`, short `name`), grouped and colored by market family; default shows all `MARKET_FAMILIES`; **Selected product only** toggle limits to the current treasury `productCode`; fixed 1-year viewport with horizontal pan; bars cull by intersection; host height fits visible rows; respects Hide printed formed; soft-fail when market JSON missing; Visualization Workspace unchanged.

#### 6j) Additional government securities on commercial composer (subsequent)
Goal: add catalog product specs and commercial investment hosts for families already (or newly) published on the market-data branch, reusing ADR 0038 v2 series/coupon shapes.

Candidates (inclusion matrix lives in `docs/product-specs/products/government-securities/README.md`):
- `fixmap` (FixMÁP), `mapp` (MÁP Plusz), `baba`, `emap` / possible `pemap` split, `omap` (1MÁP), `ktv`, plus newly routable `ktj` and `map2` (2MÁP).

Constraints
- Product YAML + examples before engine/UI; no core generator `productCode` forks.
- Reuse v2 coupons/`dayCount`/`offered`; do not revive `series.prem` or base+premium required inputs unless a product truly publishes a split.
- Deliver as a **gh-stack** of PR-sized layers; open a temporary tip→`master` head PR for full-stack CI (do not merge the head PR).

#### FixMÁP first (`fixmap`) — this stack
Vertical slice: YAML → calc-aligned → schedule-usable → commercially-usable (+ fully-spec-backed embed) on the commercial investment picker. Market ingest already publishes `families/fixmap/`; SPA must extend `MARKET_FAMILIES` and add a dedicated host.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ROADMAP / spec / ownership / gov-sec README: FixMÁP-first delivery + temporary CI head; PEMÁP stays on `emap` (no `pemap` folder until product rules diverge).
- [x] Author `fixmap/product.yaml` + examples; catalog `government-security.fixmap.standard` at **`spec-only`**.
- [x] Engine family mapper + coupon-schedule primitives (reuse PMÁP/BMÁP day-count / schedule path) → **`calc-aligned`**.
- [x] SPA: `MARKET_FAMILIES` + `fixmap` host / adapter / picker / autofill → **`schedule-usable`**.
- [x] Composer chrome + embedded parity → **`commercially-usable`** / **`fully-spec-backed`**; check off FixMÁP; temporary tip→`master` CI head PR (close, do not merge). Note: commercially-usable bar was met on the SPA layer; catalog stamped **`fully-spec-backed`** without an intermediate `commercially-usable` row (same as DKJ/PMÁP/BMÁP).

#### Platform refactor before remaining §6j families (ADR 0040)
Goal: stop growing family-shaped `if/else` trees in `app-controller.js` before the next §6j product host. Extract a commercial investment composer host + family registry; share a `coupon-bearing` profile for PMÁP / BMÁP / FixMÁP so follow-on families register instead of cloning PMÁP. No second browser calculation surface (ADR 0017 / 0032). Deliver as a **gh-stack**; temporary tip→`master` CI head PR (do not merge).

Plan slices
- [x] ADR 0040 + ownership / spec ACs for host + registry boundary; §6j remaining families must register (prefer `coupon-bearing`), not clone PMÁP/FixMÁP form modules.
- [x] Extract `commercial-investment-composer-host.js` (behavior-preserving move of DKJ/PMÁP/BMÁP/FixMÁP orchestration out of `app-controller.js`).
- [x] Introduce `commercial-investment-family-registry.js`; host dispatches via lookup (no host-level productCode forests).
- [x] Shared coupon-bearing helpers for PMÁP/BMÁP/FixMÁP; remap FixMÁP onto the shared profile without product-behavior change.
- [x] Registry owns live preview adapters, marketable required fields, picker `migrationStatus`, and `hostWrapId` wrap visibility; host chrome uses `fieldLabelClass` (no hardcoded family label-class list).

#### Remaining families (follow-on stacks under §6j)
Constraints (after ADR 0040 platform refactor)
- Register each family on the commercial investment **family registry** with an existing `composerProfile` (prefer `coupon-bearing`). Do **not** clone PMÁP/FixMÁP form/host modules or add `app-controller` / host / `previews.js` `productCode` forests.
- FixMÁP is already on shared `commercial-investment-coupon-profile.js` helpers (`composerProfile: 'coupon-bearing'`). Follow-on ÁKK coupon families must reuse those helpers — no PMÁP/FixMÁP form clone.
- New family registration must include `calculateFromSpecInputs`, `marketableRequiredFields`, `migrationStatus`, and `hostWrapId` (picker + autofill + preview derive from the registry).

#### MÁP Plusz next (`mapp`) — this stack
Vertical slice: YAML → calc-aligned → schedule-usable → commercially-usable (+ fully-spec-backed embed) on the commercial investment picker. Market ingest already publishes `families/mapp/` (incl. multi-band kamatok coupon rows). Coupon cadence is **series-authored** (`couponFrequencyMonths` 12 = newer annual-pay; 6 = older semi-annual) with Ismertető ACT/ACT accrued, irregular first-period `gp`, and kamatjuttatás (in-kind) until maturity cash. Register on shared `coupon-bearing` profile (ADR 0040); do not clone FixMÁP/PMÁP form modules. Temporary tip→`master` CI head PR (close, do not merge).

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ROADMAP / spec / ownership / gov-sec README: MÁP Plusz-next delivery + temporary CI head; dual annual/semi-annual cadence + Ismertető notes.
- [x] Author `mapp/product.yaml` + examples; catalog `government-security.mapp.standard` at **`spec-only`**.
- [x] Engine family mapper + frequency-parameterized coupon primitives (Ismertető accrued / `gp`; kamatjuttatás) → **`calc-aligned`**.
- [x] SPA: `MARKET_FAMILIES` + registry `coupon-bearing` entry + thin adapter / host wrap / autofill (frequency from offering spacing) → **`schedule-usable`**.
- [x] Composer chrome + embedded parity → **`commercially-usable`** / **`fully-spec-backed`**; check off MÁP Plusz; temporary tip→`master` CI head PR (close, do not merge). Note: commercially-usable bar was met on the SPA layer; catalog stamped **`fully-spec-backed`** without an intermediate `commercially-usable` row (DKJ–FixMÁP precedent).

#### Babakötvény next (`baba`) — this stack
Vertical slice: YAML → calc-aligned → schedule-usable → commercially-usable (+ fully-spec-backed embed) on the commercial investment picker. Market ingest already publishes optional `families/baba/`. Locked example series **2045/S** (ISIN HU0000407549; ÁKK nyilvános ajánlattétel + Ismertető): CPI base (floored at 0%) + **3.00%** premium → commercial **effective** `ga` (first period **7.40%**); **ACT/ACT** (Tényleges/tényleges) accrued with irregular first coupon (**364** days → **7.38%** first cash coupon); annual **HUF** coupons every 1 February; Start-értékpapírszámla / birth-cohort eligibility as YAML soft hints. Register on shared `coupon-bearing` profile (ADR 0040); dedicated engine primitives (reuse MÁP Plusz–style ACT/ACT helpers, **no** kamatjuttatás) — do not thin-wrap PMÁP/FixMÁP ACT/360. Temporary tip→`master` CI head PR (close, do not merge).

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ROADMAP / spec / ownership / gov-sec README: Babakötvény-next delivery + temporary CI head; 2045/S Ismertető notes (ACT/ACT, irregular first coupon, Start-számla).
- [x] Author `baba/product.yaml` + examples; catalog `government-security.baba.standard` at **`spec-only`**.
- [x] Engine family mapper + ACT/ACT coupon primitives (Ismertető accrued / first-period fraction; annual cash coupons) → **`calc-aligned`**.
- [x] SPA: `MARKET_FAMILIES` + registry `coupon-bearing` entry + thin adapter / host wrap / autofill → **`schedule-usable`**.
- [x] Composer chrome + embedded parity → **`commercially-usable`** / **`fully-spec-backed`**; check off Babakötvény; temporary tip→`master` CI head PR (close, do not merge). Note: commercially-usable bar was met on the SPA layer; catalog stamped **`fully-spec-backed`** without an intermediate `commercially-usable` row (DKJ–FixMÁP / MÁP Plusz precedent).

#### Magyar Államkötvény (MÁK) / `ktv` — offering ingest first (ADR 0044)
Goal: publish ÁKK nyilvános ajánlattétel transcriptions into `families/ktv/offerings/` before any §6j product/SPA stack. Machine id stays **`ktv`** (ÁKK/allampapir label `KTV`); display name is **Hungarian Government Bond (MÁK)**. Államkincstár pages are a hub only — PDFs come from ÁKK (ADR 0041 path).

Plan slices (ingest-only; completed)
- [x] ADR 0044 + ROADMAP / ownership / gov-sec README / naming glossary: MÁK ↔ `ktv` / `KTV` mapping; hub vs ÁKK document hosts; FIX/FLOAT/Green notes; ADR 0041 family/budget supersession note.
- [x] Register `ktv` offering family (`label: KTV`, `mode: auction`) — this is the real ingest wiring onto `OFFERING_FAMILIES`; listing soft-fail isolation; no invented saleWindow from auctionDate.
- [x] MAK auction PDF text parser (annual date ± rate tables) + Vitest fixtures (no raw PDFs); FLOAT fixture locks null rates (no invented coupons); `pdftotext -layout` interleaved Green tables.
- [x] Fixture E2E for `families/ktv/offerings/<id>.json` + archive (**code complete**; live tip / Pages cutover pending `workflow_dispatch` — same posture as §6k / §6f).

#### MÁK next (`ktv`) — this stack
Vertical slice: YAML → calc-aligned → schedule-usable → commercially-usable (+ fully-spec-backed embed) on the commercial investment picker. Market ingest already publishes optional `families/ktv/` (quotes/series + offerings via ADR 0044). Locked example series **2037/A** (ISIN HU0000407564; ÁKK nyilvános ajánlattétel): FIX annual cash coupons; published effective `ga` **6.25%**; irregular first-period **payable stub** **3.72%** = `6.25% × 217nap / 365nap` (2026-02-18 → 2026-09-23); maturity **2037-09-23**; product day-count **ACT/365F** (Actual/365) for this witness — accrue on `ga`, not the stub. ADR 0044 ingest `ACT/360` when offering `dayCount` is null is a **quote/ingest fallback only**, not MÁK product math. Green (Zöld) series stay under `ktv`. **FLOAT** BUBOR resolve + ACT/360 cash path is tracked under **§6q / ADR 0047** (not deferred as null-only). Auction listings leave `saleWindow` null — do not invent from `auctionDate` (DKJ precedent). Register on shared `coupon-bearing` profile (ADR 0040); **Babakötvény-style** first-period stub + ACT/365F path for FIX — do **not** thin-wrap FixMÁP/PMÁP ACT/360 covering bands. Temporary tip→`master` CI head PR (close, do not merge).

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ROADMAP / spec / ownership / gov-sec README: MÁK-next delivery + temporary CI head; 2037/A FIX notes (ACT/365F / Actual/365; stub `6.25%×217/365=3.72%`; FLOAT deferred then to §6q).
- [x] Author `ktv/product.yaml` + examples; catalog `government-security.ktv.standard` at **`spec-only`**.
- [x] Engine family mapper + annual coupon primitives (ACT/365F + Babakötvény-style first-period stub on `ga`; not FixMÁP ACT/360 covering-band wrap) → **`calc-aligned`**.
- [x] SPA: `MARKET_FAMILIES` + registry `coupon-bearing` entry + thin adapter / host wrap / autofill → **`schedule-usable`**.
- [x] Composer chrome + embedded parity → **`commercially-usable`** / **`fully-spec-backed`**; check off MÁK; temporary tip→`master` CI head PR (close, do not merge). Note: commercially-usable bar was met on the SPA layer; catalog stamped **`fully-spec-backed`** without an intermediate `commercially-usable` row (DKJ–FixMÁP / baba precedent).

#### Coupon periods table UX (coupon-bearing hosts)
Goal: let users see and edit every coupon period rate on PMÁP / BMÁP / FixMÁP / MÁP Plusz / Babakötvény / MÁK (`ktv`). UI-only on the shared `coupon-bearing` profile (ADR 0040); no engine schema change.

Plan slices
- [x] Layout: Principal | Purchase; Issue | Maturity; Coupon periods table (From | Rate % | remove) — no visible Annual Coupon Rate or First Coupon Date.
- [x] `firstCouponDate` ← second sorted From (else day after sole `to`, else preserved autofill payment on a single open band); derive `to` as day before next From (last null); sync `annualCouponRatePct` from covering/common table rate for FormData/engine.
- [x] Fix-rate series (all defined rates equal): Rate edit copies to all rows; stepped series: independent Rate cells.
- [x] Shared editor module + narrow stacked periods (no sideways scroll); tests for layout, fix/stepped behavior, serialize.
- [x] Density polish: always single-row From | Rate % | icon-remove (incl. mobile); column headers only; compact gaps; Add/Remove always visibly colored (fix white-on-white on iOS).

#### Full coupon calendar visibility (+ MÁK parser gap)
Goal: Coupon periods table shows **every** offering payment date (null Rate % when unknown), not only retailInterest known-rate bands. Close MÁK ingest gaps so FIX rates and FLOAT calendars land in published data for that merge.

Plan slices
- [x] SPA: merge offering `paymentDates` (+ issue) with coupons into `couponSchedule`; soft-hint when coupons exist but payment calendar missing; no invented anniversary dates. When payments exist, From anchors are issue ∪ paymentDates only (retail coupon `from` is rate validity, not accrual start); single-band fixed rates open-end for overlay (FixMÁP; only when exactly one defined rate row — multi-row equal rates stay closed-window).
- [x] MÁK FIX: persist offering `paymentRates` → `families/ktv/coupons/<id>.json` when series exists; modal ga for autofill when stub ≠ flat rate.
- [x] MÁK FLOAT: expand rábocsátás quarterly `fordulónap` / `Kamatfizetési napok` month-day lists into `paymentDates` (all-null rates; never invent coupon files).
- [x] Residual (non-MÁK / tip): FixMÁP two-column kamatfizetés layout locked in parser fixtures; incomplete transcribed offerings (missing `paymentDates` / ktv FIX rates) drain via daily leftover-slot PDF refresh (shared ≤20/family cap); ÁKK FIX coupon seed covers Rate % without PDF burst; FLOAT Rate % overlay is SPA-only (ADR 0047). Closed series with no archive ISSUE remain on listing-discovery / §6m historical tracks — soft-hint until an ISSUE appears; do not invent anniversary calendars.

#### Accurate coupon-table rates (PMÁP reset + MÁP+ PDF ladder)
Goal: Coupon periods Rate % matches published reality — PMÁP/BMÁP do not paint the current period across future resets; MÁP Plusz fills from ISSUE PDF Éves kamat (not kamatok min–max dual rows).

Plan slices
- [x] SPA: single-band open-end only when `couponRateSemantics !== 'reset'`; `pmap`/`bmap` closed-window overlay + null unknown periods + soft-hint; registry `couponRateSemantics` (`fixed` / `stepped` / `reset`) drives editor propagate + hints.
- [x] Ingest: MÁPP Kamatteljesítés Éves kamat → `families/mapp/coupons/<id>.json` (PDF ladder > retailInterest); incomplete refresh when coupons still kamatok-shaped (ADR 0053).

#### Later remaining families
- [ ] Per-family: YAML + catalog `spec-only` → calc-aligned → schedule-usable → commercially-usable (+ fully-spec-backed embed) on commercial investment picker (`emap`, `omap`, `ktj`, `map2`). Prefer recording `commercially-usable` explicitly when SPA already clears that bar, unless following the DKJ–FixMÁP omit-middle-rung precedent with a catalog note.
- [x] Decide PEMÁP vs EMÁP family split: **keep unified under `emap`** until product rules diverge (no `pemap` folder in the FixMÁP stack).
- [ ] SPA series picker + autofill per remaining family via registry registration; parity tests.

Out of scope for §6j until named
- Live auction DKJ-base derivation; non-ÁKK retail products outside published families; renaming published folder `ktv` → `mak`.
- FLOAT MÁK BUBOR resolve is tracked under **§6q** (not deferred here).

#### 6k) Daily public-offering capture (ÁKK; Államkincstár hub)
Goal: extend the daily Actions ingest to detect **new nyilvános ajánlattétel (public offering)** documents via **ÁKK** `getPublicOfferings` (+ PDF hosts), and transcribe their content into published market data over time (sale windows, coupon calendars, and other offering details — e.g. BMÁP coupon days). **`allamkincstar.gov.hu` is a human hub only** (ADR 0041 / 0044) — not scraped; documents remain on `documents.akk.hu` (allampapir fallback). Architecture: ADR 0041 (+ ADR 0044 for `ktv` / MÁK).

Constraints
- Actions-only contact; browser must not scrape ÁKK / documents / allampapir / allamkincstar hubs.
- Accumulate offerings going forward; design transcription so a later backfill (§6m) can reuse parsers.
- Product YAML auto-authoring remains out of scope unless a later ADR says otherwise.
- ADR when architecture / published offering schema is chosen — must satisfy the **SPA consumer contract** locked in §6l (saleWindow, payment dates, offering dayCount, attribution).
- **Attribution / legal:** attribute each transcribed offering to its public host (ÁKK / Államkincstár as applicable); keep provenance to the source document; document that transcriptions may be incomplete or outdated vs the authoritative PDF, and are **not** a substitute for the official nyilvános ajánlattétel.

Plan slices (implement as stacked PRs on `master`; detail in ADR 0041)
- [x] Spec / ADR as needed: offering discovery + published offering records on `market-data` + attribution / accuracy notes (shape must feed §6l). *(ADR 0041 + listing/archive stack layer)*
- [x] Daily detect new offerings → transcribe into the published tree (with source attribution).
- [x] Acceptance (code): ingest publishes offerings with saleWindow / paymentDates / dayCount / attribution when documents are available; parsers reusable for §6m; source credit and accuracy disclaimer present. **Live cutover pending** — confirm via `workflow_dispatch` market-data that tip has `refs/offering-archive.json` + `families/*/offerings/*.json` (same posture as §6f: code complete; cutover pending).

Out of scope for §6k
- Backfilling older offerings (§6m).
- SPA composer / loader wiring for offerings (see §6l).
- Replacing retailInterest or WebKincstár price ingest (§6d / §6h).

#### 6l) SPA uses offering-enriched market data
Goal: commercial investment composer (DKJ / PMÁP / BMÁP) consumes the published offering records §6k adds — **sale windows**, **coupon payment calendars**, **offering day-count**, and **source attribution** — so series availability / autofill stop relying on `offered`-only snapshots and `deriveFirstCouponDate` heuristics. Soft-fail when offering files are missing (Manual path unchanged) so this epic can land before or beside live §6k ingest.

**SPA consumer contract** (minimum published fields §6k must satisfy; exact JSON path is the §6k ADR’s call):

| Field | Role |
| --- | --- |
| `saleWindow` `{ from, to }` (`to` nullable while open) | Prefer over `series.offered` / name-year heuristic for available/past and purchase-in-window hints |
| Coupon **payment dates** through maturity | Prefer over SPA `deriveFirstCouponDate(issue, mat, 12\|3)` for PMÁP/BMÁP |
| `dayCount` from the offering when present | Prefer for accrued when it is a valid accrued convention for the family; **BMÁP/DKJ:** ignore offering `ACT/ACT` (Tényleges/tényleges payable-coupon label) and keep ACT/360 |
| Attribution (`source` host + document provenance + accuracy / non-advice note) | Show beside WebKincstár price-calendar disclaimer |

Preferred hot-path layout (soft-fail if absent): per-series `families/{dkj,pmap,bmap}/offerings/<id>.json` (schemaVersion 2) and/or series-adjacent `saleWindow` for picker labels without N+1 fetches. Do not invent sale history from quote rows.

Constraints
- Browser only `fetch`es same-origin `data/market/v2/`; never akk.hu / allamkincstar.hu / ÁKK / allampapir.
- Soft-fail if offering files / fields missing (manual path unchanged).
- No new ADR unless the published offering shape needs a boundary decision beyond §6k; extend `docs/spec.md` + ownership + this checklist. §6k owns the ingest ADR.
- Deliver as a **gh-stack** of PR-sized layers; open a temporary tip→`master` head PR for full-stack CI (do not merge the head PR).

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ROADMAP renumber (§6l inserted; historical backfill → §6m) + spec / ownership ACs for offering loader, sale-window labels, coupon-date / dayCount autofill, offering attribution.
- [x] SPA loader: `loadOffering` (or equivalent) + fixtures/tests; soft-fail → null when missing.
- [x] Commercial composer UX: sale-window picker labels/hints, prefer offering payment dates + dayCount in autofill, offering attribution disclaimer.
- [x] Shared day-count helpers accept offering-transcribed `ACT/ACT` (Tényleges/tényleges) so add/save does not throw; PMÁP/FixMÁP accrued uses Ismertető period fractions (FixMÁP `ga/n`); BMÁP accrued stays ACT/360; autofill does not blindly apply offering ACT/ACT to BMÁP/DKJ.
- [x] Close §6l: check off ROADMAP/spec; soft-fail regression; temporary tip→`master` CI head PR (close, do not merge).

Out of scope for §6l
- Optional-family commercial hosts (§6j).
- Offering discovery / transcription ingest (§6k).
- Historical backfill UX (§6m).
- Inventing per-row quote provenance; post-sale secondary bid invention; product YAML auto-authoring.
- Inflation as commercial composer inputs; `refs/dkj-base.json`.

#### 6m) Historical market-data backfill
Goal: deepen WebKincstár price history on `market-data` by walking backward from the tip, reusing daily ingest parsers from §6h / §6k / §6n.

Constraints
- Prefer official sources already used by daily ingest (WebKincstár report API + existing parsers).
- Carry forward the same **source attribution** and **accuracy / non-advice** notes as the daily paths (§6h / §6k / §6n); do not imply backfilled history is more authoritative than the original publications.
- Tip path unchanged: Budapest yesterday + ≤3 prior weekday hole-fill (ADR 0039).
- Rolling history: each scheduled run also fetches the **6 calendar days** immediately before **each report’s contiguous durable frontier** (per-report tip cluster; deep islands do not stall shallower reports); scrape floor **`1990-01-01`** (refine later).
- **Gate:** scheduled historical stays **off** until **every** offering family’s archive contiguous tip success frontier (`transcribed` / `skipped_*`) is at least **90** calendar days before snapshot `asOf` (`OFFERING_WK_HISTORICAL_GATE_DAYS`) — readiness uses the **shallowest** frontier (`max` published), not the deepest. Tip lookback always runs. With ADR 0048 invent on, the gate mainly paces offering PDF identity / enrich rather than forever blocking unmatched hist names.
- **Identity (ADR 0048):** historical WK datums (scheduled §6m window when gate open, or explicit CLI `--from` / `webkincstarDatums`) **resolve ÁKK first** (bulk catalog index + `getSecurityWithOutstanding&longName=`/`name=`) and upsert under ÁKK-canonical `toSeriesId(longName ?? name)` with `identitySource: 'www.akk.hu'`; invent marked WK-host stubs **only on ÁKK miss**. **Tip lookback never invents** (even when the gate is open). Tip cutover rename-merges prior WK-origin stubs to canonical ids without quote loss. ISSUE offerings null-fill remaining WK-origin fields (ISSUE `dayCount` may overwrite a differing WK-origin value).
- One-shot CLI remains an operator escape hatch (`--from` **required**; default `--reports` = all daily reports; `--to` defaults to Budapest yesterday; bypasses the offering gate).

Plan slices
- [x] WebKincstár date-loop CLI (`market-data backfill-webkincstar --from --to`) reusing `fetchWebkincstarSnapshots` / parsers; default `--reports` = all `WEBKINCSTAR_REPORTS`; optional `--weekdays-only` / `--skip-durable`; ingest accepts `webkincstarDatums` + `webkincstarReports`.
- [x] Scheduled rolling historical window in daily ingest (tip lookback ∪ per-report 6-day frontiers; floor `1990-01-01`).
- [x] Offering-archive depth gate for scheduled WK historical (`OFFERING_WK_HISTORICAL_GATE_DAYS` = 90; default-off on shallow tip).
- [x] ADR 0048 + `SeriesRecord.identitySource` schema / validate (docs-first).
- [x] Historical WK invents marked series stubs on hist datums only; tip lookback soft-skips (gate open or closed); ÁKK promote; calendar seals when invent clears unmatched.
- [x] ÁKK resolve-before-invent (`longName`/`name` + bulk catalog index) + tip WK-origin cutover rename-merge to canonical ids (ADR 0048 amend).
- [x] ISSUE offering null-fill for WK-origin series only.
- [ ] Live tip cutover / Pages redeploy so SPA quote history deepens as the calendar walks back (includes draining remapped WK invent stubs via `workflow_dispatch`).
- [x] Offering PDF historical archive loop: tip `top=50` + backfill listing from persisted per-family discovery cursor (`ptsEnd` / `auctionEnd` = cursor `endBound`; bootstrap tip min filter date − 1; advance past each page; exhaust on empty/floor; independent of tip success frontier); PDF cap 20/family; `pending_download` / sha-null `download_failed` retry every run.
- [ ] Optional follow-ons: refine scrape floor once archive bounds are confirmed.

Out of scope for this slice
- Changing primary Értéknap / next-morning rules; inventing asks for closed coupon series; SPA deep-history UI beyond quote-range hints (§6l UX).

#### 6n) WebKincstár remaining price reports — sell / `ask` coverage
Goal: extend the daily WebKincstár collect (ADR 0039) so optional government-security families that publish regular Kincstári árfolyamjegyzés tables also land **eladási → `ask`** (and vételi → `bid`) in existing `data/market/v2/` quote columns, with calendar rows per report. Ingest-only; no pricing models or SPA autofill. Architecture: ADR 0042.

Constraints
- Actions-only; browser must not call WebKincstár.
- Keep `QUOTE_COLS = [d, bid, ask, by, ay, ai]`; WebKincstár-prefer overlay and soft-fail unchanged.
- Do **not** invent `ask` for closed coupon series or for 1MÁP (`omap`) when the KKJ table is vételi-only.
- Belföldi közület / Önkormányzati MÁK reports stay out of scope unless a later slice names them.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0042 + ROADMAP / ownership / market-data README / CI playbook / availability assessment: remaining reports (`_207461_arfolyam_mapp`, `_20638_arfolyam_pemak`, `_20642_arfolyam_start`, `_20632_arfolyam_kkj`) → `mapp` / `emap` / `baba` / `omap`.
- [x] `pdftotext` fixtures + parsers/family routing + Vitest (priced + no_price; KKJ bid-only).
- [x] Expand `WEBKINCSTAR_REPORTS`; calendar merge; offline `textByReport` never POSTs missing keys; fixture ingest proves `ask` when the PDF prints eladási.
- [x] Acceptance: check off §6n; live `workflow_dispatch` cutover note (tip calendar lists six reports).

Out of scope for §6n
- Historical backfill (§6m); SPA composer changes; synthesizing 100+accrued asks; early-sell/`bid` product math (premature-sale cash flows live under §5h / ADR 0058).

#### 6o) MNB BUBOR refs — bubor2.xls (ADR 0045)
Goal: publish official BUBOR fixings from MNB `bubor2.xls` into `data/market/v2/refs/bubor.json` in the **same** scheduled Actions run as KSH inflation, with **full history on first tip** and append-only merges thereafter (hard fail on historical revisions), so later slices can drive FLOAT / index consumers without inventing coupon rates (ADR 0044).

Constraints
- Actions-only; browser must not call `mnb.hu`.
- Mirror ADR 0037 posture (hard-fail fetch/normalize/revision); do not soft-fail like retailInterest / WebKincstár.
- Collect all meaningful tenors (`ON` … `12M`); sparse history — omit empty/`'-'` cells; never invent zeros.
- Raw XLS never committed; SheetJS CE via official CDN tarball (`xlsx@0.20.3`) is the justified spreadsheet dep (no CSV/JSON alternative; not npm `0.18.5`).

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0045 + ROADMAP / ownership / market-data README / CI playbook / spec AC / ADR index.
- [x] `tools/market-data/`: fetch-mnb-bubor + normalize (SheetJS) + immutable merge + validate digests; Vitest fixtures.
- [x] Wire ingest/cli/`market-data.yml` comments; first empty tip → full workbook history.
- [ ] **Close §6o only after live cutover:** `workflow_dispatch` market-data → tip has `data/market/v2/refs/bubor.json` with full history. Until then: **code complete; cutover pending**.

Out of scope for §6o
- Deriving rates from quote `ai` / WebKincstár payable %; FIX ktv coupons from ÁKK `coupon`. FLOAT MÁK resolve / SPA autofill is §6q (consumes these refs; never writes ktv coupons).

#### 6p) MNB settlement calendar refs — elszámolásforgalmi naptár (ADR 0046)
Goal: publish the official Hungarian **bank / settlement** calendar from MNB yearly elszámolásforgalmi XLSX grids into `data/market/v2/refs/settlement-calendar.json` in the **same** scheduled Actions run as BUBOR / inflation, with **year-replace-on-revision** merges (mid-year corrections allowed), so later slices can roll FLOAT resets and coupon dates on VIBER business days without inventing a holiday list.

Constraints
- Actions-only; browser must not call `mnb.hu`.
- Authority is MNB settlement days — not OpenHolidays / Nager.Date / NGM labor decrees / third-party munkanap APIs / WebKincstár `price-calendar`.
- Publish Mon–Fri exception shape: `closed[]` (weekday `M`) + `open[]` (weekend `E`); engine calendar API must honor `open`.
- Raw XLSX never committed to the `market-data` tip (Vitest fixtures under `tests/fixtures/` may pin samples, same posture as §6o BUBOR `.xls`); SheetJS CE via official CDN tarball (`xlsx@0.20.3`) remains the spreadsheet dep.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0046 + ROADMAP / ownership / market-data README / CI playbook / spec AC / ADR index.
- [x] `tools/market-data/`: hub discover + fetch + normalize + year-replace merge + validate digests; Vitest fixtures (incl. 2026 base vs 2026-11-16 Dec 12 flip).
- [x] Engine `BusinessCalendar` (`closed`/`open`) + salary string-list backward compatibility; SPA soft-load `loadSettlementCalendar` (no composer UX).
- [x] Wire ingest/cli/`market-data.yml` comments.
- [ ] **Close §6p only after live cutover:** `workflow_dispatch` market-data → tip has `data/market/v2/refs/settlement-calendar.json`. Until then: **code complete; cutover pending**.

Out of scope for §6p
- Offering `paymentDates` adjustment; salary autofill from published days; separate labor-calendar ref. FLOAT MÁK T−3 observation wiring is §6q.

#### 6q) FLOAT MÁK — BUBOR resolve without ktv coupon writes (ADR 0047)
Goal: make FLOAT MÁK (`ktv`) truthful to ÁKK ISSUE rules — period annual rate = **3M BUBOR** on the **3rd HU-VIBER business day before period turn**, round **0.01%**, floor **0.01%**, day-count **ACT/360** — by resolving at engine/SPA time from published `refs/bubor.json` + `refs/settlement-calendar.json` + product YAML `indexReset` rules. **Never** write derived rates into `families/ktv/coupons/` (ADR 0044 / 0045 / 0047). FIX 2037/A path unchanged. Temporary tip→`master` CI head PR (close, do not merge).

Constraints
- Specs hold rules only; rates resolve from published refs — no inventing, no quote-`ai` / WebKincstár payable % back-solve.
- Browser never calls mnb.hu / akk.hu; SPA soft-loads BUBOR + settlement calendar.
- Period turns: prefer offering `paymentDates`; else maturity-anniversary every `periodMonths` (3M FLOAT pattern).
- Missing fixing/calendar/metadata → null rate / soft hint.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0047 + ROADMAP / ownership / spec / gov-sec README: FLOAT resolve-without-coupon-write boundary.
- [x] ÁKK KTV catalog join → series `iType` / `ref` / period metadata; Vitest locks no BUBOR→coupons writes.
- [x] `ktv/product.yaml` + schema `indexReset` + FLOAT example (2027/B ga from published BUBOR fixing).
- [x] Engine: `nthBusinessDayBefore` + BUBOR lookup + FLOAT cash path (ACT/360); goldens vs probe witnesses.
- [x] SPA: `loadBubor` + FLOAT form autofill from rules; soft-null when missing.
- [x] Embed parity + catalog / formula-audit; temporary tip→`master` CI head PR (close, do not merge).

Out of scope for §6q
- Writing FLOAT or FIX rates into `families/ktv/coupons/`; FIX coupon ingest from ÁKK `coupon`; labor-law calendars; browser CORS to official hosts.

#### 6r) ÁKK getCashflow ingest — official rates + interestPayed (ADR 0049)
Goal: ingest ÁKK xpose3 `getCashflow` for ÁKK-identity tip catalog series (`DKJ` / `PMÁP` / `BMÁP` / `KTV`; exclude ADR 0048 WK-origin invent stubs), publish `families/*/cashflows/<id>.json` (including `interestPayed`), and upsert official period rates into `coupons/<id>.json`. Retire heuristics where cashflow is present: BUBOR overlay only fills **null** Rate % rows; FIX catalog seed / incomplete-PDF refresh skip series with cashflow-defined rates; prefer cashflow payment dates over anniversary invent. Partially supersedes ADR 0047’s “never write FLOAT rates” for **official ÁKK cashflow only** (BUBOR-derived still never written). Deliver as a **gh-stack**. Temporary tip→`master` CI head PR only if needed (close, do not merge). Authoritative queue semantics: ADR 0049.

Constraints
- Actions-only; browser never calls akk.hu.
- Separate capped queue: **≤20** `getCashflow` GETs per run (`refs/cashflow-archive.json`); do not expand ADR 0034’s two-GET quote budget.
- Each run syncs ÁKK-identity tip series into the queue (`pending` when missing); drain never-fetched first, then oldest `fetch_failed` by archive `failedAt`. Pre-existing tip backlog drains across subsequent daily runs. `fetched` is terminal in v1 (no periodic refresh).
- Precedence when cashflow defines rates: getCashflow > offering PDF `paymentRates` > retailInterest / FIX catalog seed > BUBOR T−3 gap-fill (runtime only).
- Out of scope: `getAuctionSecurity`, `getOutstanding`, `getMarketMakers`.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0049 + ROADMAP / ownership / spec / probe note: getCashflow boundary + partial supersession of ADR 0047.
- [x] Market-data: cashflow archive queue ≤20, fetch `getCashflow`, publish `cashflows/<id>.json`, fixtures + validate (no coupon upsert yet).
- [x] Market-data: derive coupon upserts from cashflow; precedence over FIX seed / offering PDF; skip redundant seed/refresh.
- [x] Engine: prefer published coupon rates; scale `interestPayed` by `principal/face`; BUBOR gap-fill only; goldens vs 2027/B.
- [x] SPA: load cashflows (soft-miss); autofill prefers coupons; FLOAT BUBOR overlay only on null Rate %; prefer cashflow/offering dates over anniversary invent; tests + docs.

Out of scope for §6r
- Auction / outstanding / market-maker ingest; writing BUBOR-derived rates into coupons; browser CORS to official hosts.

#### 6s) Official coupon calendars — PDF table or getCashflow only (ADR 0050)
Goal: stop publishing offering `paymentDates` from wording→anniversary expansion (FLOAT MÁK “minden év …” fordulónap lists; Babakötvény annual prose). Allowed tip calendars: PDF **tables** / explicit date lists, or ÁKK **getCashflow** interest dates. Stamp `paymentDatesSource`; scrub unknown-source tip calendars via one-shot CLI/env `MARKET_INVALIDATE_WORDING_CALENDARS` / `--invalidate-wording-calendars` (Actions dispatch input retired after cutover); persist cashflow calendars onto offerings. Deliver as a **gh-stack**. Authoritative decision: ADR 0050.

Constraints
- Actions-only; browser never calls akk.hu / documents.akk.hu.
- Do not expand getCashflow families in this epic (`baba` / `fixmap` / `mapp` may stay calendar-empty until a table parse or a later ADR).
- Incomplete PDF refresh + cashflow ≤20/day remain the drain path after scrub; no day-one re-download of every historical PDF.
- Runtime anniversary invent stays SPA/engine gap-fill only — never tip write.

Plan slices (implement in order; each slice should stay PR-sized)
- [x] ADR 0050 + ROADMAP / ownership / spec / README / ADR 0041·0044·0049 cross-links.
- [x] Market-data: remove wording expanders from offering PDF parse; `paymentDatesSource`; rewrite parser fixtures/tests.
- [x] Market-data: upsert offering calendars from getCashflow; ADR 0050 wording scrub via CLI/env (Actions dispatch input retired after cutover) + counters; workflow wiring.
- [x] SPA/docs: prefer cashflow over offering calendars; product notes; cutover runbook verify (2027/B).

Out of scope for §6s
- Extending getCashflow to baba/FixMÁP/MÁP+; changing ADR 0034 quote budget; writing BUBOR-derived calendars.

#### 6u) MÁK commercial dirty buy — clean price + accrued (ADR 0057)
Goal: price MÁK/`ktv` commercial purchases as **clean price % of face + engine accrued** — ISSUE consideration (Ellenérték); WebKincstár dirty/gross price (bruttó árfolyam) — not par + accrued. SPA autofills `purchasePricePct` from quote **`ask` only**. Architecture: ADR 0057.

Constraints
- **ktv only** — leave PMÁP/BMÁP/FixMÁP/MÁPP/Babakötvény on `par-plus-accrued-interest`.
- Dirty cash = `principal × purchasePricePct / 100 + deriveKtvAccruedInterestAmount`; do not substitute quote `ai` for the accrual engine.
- Autofill `purchasePricePct` from `quote.ask` — sell-side clean price (eladási nettó) — only; never bid fallback; never invent 100 when ask is missing (soft-hint + Manual).
- ADR 0051 chart exit marks stay clean **bid** (orthogonal).

Plan slices
- [x] ADR 0057 + product YAML / examples (incl. 2027/B dirty witness) + ROADMAP / spec / catalog.
- [x] Engine helper + ktv adapter/form/registry + ask-only autofill + Vitest locks.

Out of scope for §6u
- Parsing auction clearing into offering JSON; sibling par-plus hosts; dirty chart marks; inventing asks for bid-only days.

### 7) Client Storage Hardening And Multi-Backend Architecture
Goal: keep private data device-local and GitHub Pages–compatible, relieve `localStorage` pressure before analytics/CSV/scenario growth (§5–§6), and introduce one persistence port that can host `localStorage`, IndexedDB, and (later) encrypted cloud without controller rewrites. Builds on ADR 0004 (unsynced browser storage + export/import), ADR 0012 / 0018 (instrument bundle persistence); new ADR required for the storage port. Consistency debt today: `public/storage.js` swallows load errors and does not surface `QuotaExceededError` (address in the port slices below).

Constraints
- Remain a static SPA on GitHub Pages; no backend database in this epic.
- Private user data stays device-local and unsynced (ADR 0004 product posture unchanged).
- Prefer keeping ADR 0012 “persist full generated flows” semantics unless a follow-on ADR explicitly changes that contract.
- Export/import JSON remains the durability and portability path; browser storage remains a cache.

Plan slices (implement in order; each slice should stay PR-sized)
- [ ] ADR: storage port + capability model (async repository for one-time flows, recurring defs, instrument bundles, schema version; capabilities: quota reporting, atomic multi-collection write, sync vs async).
- [ ] Extract persistence behind the port: move `public/storage.js` / controller save-load call sites to the port; ship a `localStorage` adapter as the default with equivalent behavior.
- [ ] Atomic multi-key writes + failure surfacing: single commit path for import/bootstrap; surface `QuotaExceededError` with user-visible recovery (export prompt), not silent failure.
- [ ] Payload / quota headroom: measure and document size drivers (especially persisted `generatedFlows`); add budget checks or compaction policy so moderate portfolios stay under typical ~5MB `localStorage` limits before IndexedDB.
- [ ] IndexedDB adapter (second path): selectable/fallback backend with larger quota and non-blocking I/O; prove the port with two working backends.
- [ ] In-browser backend migration: one-shot migrate `localStorage` → IndexedDB (and reverse/export safety); preserve schemaVersion + export/import envelope unchanged.
- [ ] Architecture hooks for upcoming epics (document extension points only; no cloud implementation): encrypted blob envelope shape stub, sync cursor / revision field placeholders on collections, conflict-resolution seam for §8 multi-device work; require §5 scenarios / multi-account and §6 CSV imports to write through the same port.
- [ ] Regression / acceptance: existing create/edit/import/export/chart behaviors unchanged in meaning; dual-backend smoke tests; update `DESIGN.md` and `docs/spec.md` so the storage port is the documented persistence surface (IndexedDB or localStorage as adapters).

Out of scope for this epic
- WASM compute, live cloud provider, auth, and multi-device sync runtime (see §8).

### 8) Performance And Future Hosting Evolution
- [ ] v2: WASM spike: compile a small compute kernel and call it from JS
- [ ] v2: replace hottest compute paths with WASM
- [ ] v3: optional cloud sync/backing store via §7 storage port (future; not now)
- [ ] Cloud sync integration (provider TBD) with encrypted data format, using §7 envelope/revision hooks
- [ ] Migration path from browser storage/export-import to cloud-backed storage through §7 backend migration hooks
- [ ] Multi-device sync and conflict resolution via §7 conflict-resolution seam

## Maintenance Rules

- Update this file whenever a roadmap item is completed or reprioritized.
- Prefer extending existing modules before adding new abstractions.
- Keep new work aligned with the architecture described in `DESIGN.md`.