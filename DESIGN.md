# Design

## Vision

The engine models personal finance as a timeline of dated cash flows. Every higher-level concept, such as a salary, loan, subscription, investment, or home-savings contract, should eventually produce one or more cash flows. Analytics, forecasting, and valuation should operate on those generated cash flows rather than on special-case instrument logic.

## Core Concepts

### Cash Flow

A cash flow is the smallest accounting unit in the system. It carries:

- a calendar date
- an amount
- a direction: inflow or outflow
- a category for reporting and rule selection
- free-form description or notes

Time precision for v1 is day-level only: one calendar day is the minimum model step and chart resolution limit.

This object is intentionally small because it is the shared language between instruments, rule evaluation, and analytics.

### Initial Cash-Flow Primitives

The first implementation should support two foundational cash-flow definitions. These are intentionally minimal building blocks and are expected to be composed into more complex instruments later.

#### Recurring income or payout

Recurring cash flows represent repeated inflows or outflows generated from a schedule.

- configurable period using a cron-like schedule structure
- configurable start date
- configurable end date or number of occurrences
- configurable amount

#### One-time income or payout

One-time cash flows represent a single inflow or outflow event.

- configurable amount
- configurable date

These two primitives are the baseline set only. More complex cash-flow patterns should be built on top of them rather than replacing them.

### Instruments

An instrument is a source of one or more cash flows.

- `Salary`: recurring inflows, later extended with calendars and tax handling
- `Subscription`: recurring outflows with recurrence rules and optional inflation handling
- `Loan`: principal flows, scheduled repayments, and interest rules
- `Investment`: contributions, distributions, and valuation-related flows
- `HomeSavings`: recurring deposits, account fees, opening fee, and terminal Premium (ADR 0029; engine under ROADMAP §5e)

The current implementation includes the common `CashFlow` model plus instrument generators for salary, subscription, loan, investment, and home-savings subtypes under `src/finance_engine/instruments/` (browser SPA imports them via Vite / `@finance_engine`, ADR 0032). Product-specific contracts for cataloged loans, mortgage loans, government securities, and home-savings (OTP Home Savings / Lakástakarék) live under `docs/product-specs/` (ADR 0013–0016, schema v2 / ADR 0020 / ADR 0028). Product detail stays in YAML, not in this file.

### Product Specification Schema (v2)

- Active validation contract: `docs/product-specs/schema/v2/` with `specVersion: v2alpha1` (baseline) or `v2alpha2` (ADR 0038 government securities).
- Schema v1 is frozen; do not add new loan/mortgage commercial fields there.
- Product identity: free-form `variant` (label) plus required `productCode` (stable id such as `csok-plusz` or `dkj`).
- Families: `loan`, `mortgage-loan`, `government-security`, `home-savings`. Mortgage products keep `engine.instrumentType: loan` so they reuse loan amortization primitives. Home-savings products use `engine.instrumentType: home-savings` (ADR 0028 / 0029).
- Commercial constructs (optional on a product): `subsidy`, `fees`, `discounts`, `loanPurposes`, `eligibilityRules`, and `pricing`. Prefer these over new top-level one-off fields.
- Legacy government-security top-level fields (`issuanceModel`, `rateSettingRule`, …) remain valid in v2; full relocation into `pricing` alone is deferred.
- Commercial ÁKK retail path (DKJ / PMÁP / BMÁP) uses ADR 0038 effective-rate inputs + real maturities + published `couponSchedule` from `data/market/v2/` (`specVersion: v2alpha2`), not the generic inflation+spread sketch below.
- Engine code stays primitive-focused (ADR 0015); schema readiness does not by itself implement subsidized cash-flow math.

### Instrument Design

Baseline instrument behavior for salary, subscription, loan, and investment (implemented; see ROADMAP §1–§2). Home-savings instrument type is accepted in ADR 0029; engine/UI land under ROADMAP §5e. Product-specific commercial detail lives in YAML product specs once cataloged.

#### Salary (stateless, recurring inflow)

- Direction: inflow only.
- Default period mode: custom predefined rule.
- Supported period modes:
	- Custom predefined rule (default): monthly payout on the last working day on or before a configured target day of month (default target day: 10).
	- Cron-like rule (existing): monthly/weekly/annual expression as currently supported.
- Working-day rule for v1: Monday-Friday plus optional caller-supplied holiday lists; published MNB HU-VIBER settlement calendar (`refs/settlement-calendar.json`, ADR 0046) is available for engine `BusinessCalendar` consumers, but salary autofill from that ref is not wired yet.
- Tax handling: explicitly postponed to a future iteration (for example, rule-based tax changes over time).

#### Subscription (stateless, recurring outflow)

- Direction: outflow only.
- Behavior: equivalent scheduling capabilities to recurring inflow, but signed as outflow.
- v1 scope: no inflation indexation or tiered billing yet.

#### Loan (stateful, amortization-first)

- Optional disbursement accounting toggle:
	- If enabled, add an initial one-time inflow (loan principal disbursement).
	- If disabled, skip inflow disbursement accounting (for example, mortgage-like modeling where principal is not treated as spendable cash).
- v1 loan parameters:
	- principal amount
	- fixed annual interest rate
	- term duration (months or years)
	- repayment day of month (fixed)
	- optional grace period in months (default 0)
	- optional end-of-grace interest capitalization toggle (default off; meaningful only with grace > 0)
- Interest and repayment model for v1:
	- Concept: annuity-style amortization producing a fixed monthly payment that covers interest and principal. Optional grace may be interest-only, or may capitalize unpaid interest onto principal at grace end before amortization. Exact formulas, rounding, and edge-case rules are maintained in the product specification and engine implementation.
	- Source of truth / implementation references:
		- Product specs:
			- Fixed-rate loan: [docs/product-specs/products/loans/fixed-rate-loan/product.yaml](docs/product-specs/products/loans/fixed-rate-loan/product.yaml)
			- Fixed-rate mortgage: [docs/product-specs/products/loans/fixed-rate-mortgage/product.yaml](docs/product-specs/products/loans/fixed-rate-mortgage/product.yaml)
			- OTP 1x1 Home Loan (schema v2 catalog): [docs/product-specs/products/loans/otp-1x1/product.yaml](docs/product-specs/products/loans/otp-1x1/product.yaml)
			- OTP Green Home Loan (Zöld Lakáshitel) (schema v2 catalog): [docs/product-specs/products/loans/otp-zold/product.yaml](docs/product-specs/products/loans/otp-zold/product.yaml)
			- OTP Fixed-for-Term Home Loan (Végig Fix Lakáshitel) (schema v2 catalog): [docs/product-specs/products/loans/vegig-fix/product.yaml](docs/product-specs/products/loans/vegig-fix/product.yaml)
			- OTP Year-Saver CSOK Plus Home Loan (schema v2 catalog): [docs/product-specs/products/loans/csok-plusz/product.yaml](docs/product-specs/products/loans/csok-plusz/product.yaml)
			- Village CSOK / OTP Home-Creation Loan (Falusi CSOK) (schema v2 catalog): [docs/product-specs/products/loans/falusi-csok/product.yaml](docs/product-specs/products/loans/falusi-csok/product.yaml)
			- Home Start / OTP Year-Saver Home Start Loan (Otthon Start) (schema v2 catalog): [docs/product-specs/products/loans/otthon-start/product.yaml](docs/product-specs/products/loans/otthon-start/product.yaml)
			- OTP Rural Home Renovation Loan (Vidéki Otthonfelújítási) (schema v2 catalog): [docs/product-specs/products/loans/videki-otthonfelujitasi/product.yaml](docs/product-specs/products/loans/videki-otthonfelujitasi/product.yaml)
		- Engine implementation (loan primitives): [src/finance_engine/instruments/loan.ts](src/finance_engine/instruments/loan.ts)
		- Commercial mortgage primitives (ADR 0021): [src/finance_engine/instruments/loan_fees.ts](src/finance_engine/instruments/loan_fees.ts), [src/finance_engine/instruments/loan_subsidy.ts](src/finance_engine/instruments/loan_subsidy.ts), [src/finance_engine/instruments/thm.ts](src/finance_engine/instruments/thm.ts)
		- Mortgage-loan product-spec seam: [src/finance_engine/product_specs/mortgage_loan.ts](src/finance_engine/product_specs/mortgage_loan.ts)
		- Worked examples / living documentation and tests:
			- Fixed-rate loan example: [docs/product-specs/products/loans/fixed-rate-loan/examples/nominal-case.yaml](docs/product-specs/products/loans/fixed-rate-loan/examples/nominal-case.yaml) and [tests/fixed-rate-loan-example.test.ts](tests/fixed-rate-loan-example.test.ts)
			- Fixed-rate mortgage example: [docs/product-specs/products/loans/fixed-rate-mortgage/examples/nominal-case.yaml](docs/product-specs/products/loans/fixed-rate-mortgage/examples/nominal-case.yaml) and [tests/fixed-rate-mortgage-calculation-adapter.test.ts](tests/fixed-rate-mortgage-calculation-adapter.test.ts)
			- Published tariff notice (Hirdetmény) mortgage calc-aligned tests: [tests/hirdetmeny-mortgage-calc-aligned.test.ts](tests/hirdetmeny-mortgage-calc-aligned.test.ts) (engine-lane goldens for otp-1x1, otp-zold, vegig-fix, csok-plusz, falusi-csok, otthon-start, videki-otthonfelujitasi); per-product `tests/*-product.test.ts` suites retain §6 packaging fixture lock-in
- Generated flows:
	- optional one-time disbursement inflow at start
	- optional interest-only outflows during grace (when capitalization is off)
	- fixed monthly amortizing repayment outflows over the post-grace term
- Commercial packaging (ADR 0021):
	- Upfront fee/discount application from product-spec `fees` / `discounts` produces a credit-cost package used for `totalCreditCostFees` and fee-inclusive THM.
	- State-subsidized products resolve the **customer** annual rate for schedule math; contractual interest rate (ügyleti) / state cash-flow splits remain deferred.
	- Offering verification (ADR 0024): engine installment, THM from offering numbers, and THM from engine payments + fee package must match §6 for commercially-usable promotion. Rural Home Renovation §6 installment×term packaging remains quarantined.
- Future extensions: early full repayment rules, state-interest subsidy cash-flow splits, multi-segment interest-period resets, post-subsidy rate steps, and associated on-event penalties.

#### Investment (stateful by product rules, finite maturity first)

Canonical note
- This section is the canonical source for investment subtype mathematical definitions, symbol notation, and accrual formulas.
- Other docs should reference this section instead of duplicating formulas.

- Base modeling pattern for v1:
	- one-time outflow on purchase date
	- maturity-driven inflow structure based on product subtype settings
- Form interaction guidance for v1:
	- the subtype selector should be visually emphasized so product mode is explicit before users fill fields
	- form labels and required/editable controls should update when subtype changes (for example, discount bond annual rate is derived and read-only)
	- subtype-specific fields should be hidden when irrelevant (for example, yearly inflation inputs only for inflation-linked bonds)
	- each investment input title should expose an inline info icon that opens a closable definition bubble
- Subtypes in scope for design:
	- Regular bond (compounding): one-time maturity inflow that pays principal plus interest computed with monthly compounding.
	- Discount bond:
		- mandatory inputs: issue date, due date, transaction date, purchase price, face value
		- generated flows: one-time purchase-date outflow (price) and one-time due-date inflow (face value)
		- derived read-only fields (not user inputs) using 360-day convention and days_remaining (due date - transaction date):
			- current_value(%) = 100 / (1 + (yield / 100) * days_remaining / 360)
			- yield(%) = ((100 - current_value) / current_value) * 360 / days_remaining * 100
		- future-ready extension: optional early-sale date and sale value before maturity
	- Inflation-linked bond:
		- mandatory inputs: issue date ($d_0$), due date, transaction date, additional annual interest spread, inflation assumption for each accrual period
		- generated flows: one-time purchase-date outflow and one-time due-date inflow for principal plus inflation-linked return
		- derived read-only fields (not user inputs):
			- annual maturity payment dates after issue date, aligned to the calendar month/day of final maturity
			- effective annual interest rate ($g_a$) = inflation rate for the accrual period + additional annual interest spread
			- $i$-th maturity date ($d_i$)
			- interest calculation business day ($d_s$)
			- first maturity date ($d_1$)
			- first technical accrual start date ($d_{t1}$)
		- accrual-factor formulas:
			- first period: $g_a \times (d_s - d_0) / (d_1 - d_{t1})$
			- later periods: $g_a \times (d_s - d_{i-1}) / (d_i - d_{i-1})$
	- Custom bond (configurable): supports alternate maturity/coupon schemes, including recurring interest payouts (for example quarterly on configured day-of-month) while principal is paid back as one-time maturity inflow.
- Rate-change and data assumptions for custom bond v1:
	- the model supports scheduled interest-rate resets (for example quarterly) as a design target
	- external-data-driven resets are future-ready in design, but v1 implementation may hold configured rates fixed across the instrument lifecycle
- Early sale assumptions:
	- Commercial government securities support optional premature sale on the commercial composer (ADR 0058 / 0059): settle on the next HU-VIBER business day when needed; sold face may be a denomination-aligned partial of the offering position; FIFO across multiple buys; remaining face keeps scaled later flows; sale inflow at published bid (or MÁPP nettó-100% window); list groups buy/sell legs per offering.
	- Babakötvény (non-transferable) and home-savings early-sell product math remain out of scope; simplified pedagogical `saleDate`/`saleValue` fields stay reserved/unused.
- Future extensions (not in this iteration): tax/withholding on sale and market-data auto-refresh for inflation history/current values.
- Engine inflation estimator (ADR 0061): reusable TypeScript primitive that forecasts future YoY CPI from injected KSH published rows and an optional caller-injected MNB Inflation Report annual outlook. Native grain is monthly YoY; week and day series hold that month’s rate. Chart constant-currency overlays still use ADR 0055 tip mom LOCF and are a separate policy.

### Instrument Generation Policy (v1)

- Instrument composers must calculate full dated cash-flow outputs before the instrument is added to the configured list.
- For finite instruments (loan term, bond maturity), generate all lifecycle flows at creation/edit time.
- For recurring salary/subscription instruments in instrument mode, require a bounded horizon (end date or occurrence count) so pre-generation remains finite.
- Persist generated outputs as linked flow bundles so the chart can consume explicit dated flows directly.
- Keep NPV calculations out of this instrument iteration; focus is generation and cumulative visualization.
- Respect ADR 0009/0010/0011 constraints:
	- causal/stateful instruments remain chronologically simulated for correctness
	- generation remains range-aware where applicable and avoids out-of-range work
	- no additional NPV implementation changes are introduced by this scope

### Instrument Bundle Model

- `InstrumentBundle` (see `src/finance_engine/models.ts` and `public/instruments.js` normalize) stores:
	- instrument metadata and input parameters (`config`)
	- optional product-spec reference (`productId`, `productSpecVersion`) when the instrument is catalog-backed (ADR 0013)
	- generation assumptions (schedule mode, compounding conventions) inside `config`
	- generated dated flow list for the bounded horizon
	- lineage on each generated flow: stable `id`, `sourceInstrumentId`, `sourceInstrumentType`
- Save/edit regenerates `generatedFlows` and `updatedAt` while preserving bundle `id` and `createdAt`.
- Charting consumes lineage-stamped flows via `flattenInstrumentFlows` / `buildEffectiveFlows`.
- UI list behavior allows include/exclude and edit/delete at instrument level while preserving generated flow traceability.
- Export schema v6 includes lineage-aware instrument bundles plus `listStatus` (folder outline / collapse / item order / optional `systemKey` security groups / optional `parentFolderId` + `folderChildOrder` for nesting those cards under user folders); older exports migrate in without regenerating cash amounts (ADR 0018).

## Architecture

The codebase is organized around four layers.

### 1. Data Layer

Responsibilities:

- define immutable or near-immutable domain data
- validate inputs early
- keep models independent from reporting and storage

Current modules:

- `finance_engine.models`: core enums and cash-flow dataclasses

### 2. Rule Engine

Responsibilities:

- apply financial rules such as rate resets, inflation adjustments, grace periods, and business-day movement
- transform instrument definitions into dated obligations or entitlements

Status:

- not implemented yet

### 3. Cash-Flow Generator

Responsibilities:

- expand instruments plus rules into dated `CashFlow` objects within a provided query `range`
- provide both expansion and non-expanding evaluation paths (see `CashFlowDefinition` interface)
- keep generation deterministic and testable

Evaluation strategies:

- Closed-form (O(1)): use for fixed, regular schedules with constant amounts when possible (e.g., fixed monthly salary). Closed-form sums and annuity formulas enable O(1) aggregate and NPV computation for in-range queries.
- Lazy iteration (O(k) within range): generate or enumerate only occurrences overlapping the requested `range`; complexity scales with the number of in-range occurrences.
- Full simulation (O(n) where n = events in-range): required for stateful instruments (loans, balance-dependent rules) that require chronological processing to maintain internal state.

Status:

- implemented for one-time and recurring flow generation (monthly, weekly, annual)
- instrument expansion paths exist for salary, subscription, loan amortization, and investment subtypes
- browser SPA is built with Vite (`dist-web`) and imports TypeScript primitives from `src/finance_engine/` via `@finance_engine` (ADR 0032; ADR 0017 convergence complete for formulas)

Current modules:

- `finance_engine.engine`: one-time cash-flow creation, recurring schedule generation, and cumulative-series calculation helpers
- `finance_engine.eval_cache`: evaluation-result cache with fingerprint keys and explicit invalidation helpers
- `finance_engine.instruments.*`: salary, subscription, loan, investment, and shared simulation helpers

### 4. Analytics

Responsibilities:

- aggregate, summarize, forecast, and value cash flows
- provide liquidity views at daily, weekly, and monthly levels
- compute metrics such as net totals and NPV

Notes:

- Analytics should consume either expanded `CashFlow` lists or the results of `evaluate(range, mode)` calls. For performance-sensitive analytics (aggregate totals, NPV), prefer `evaluate(..., "aggregate")` or `evaluate(..., "npv")` when available.
- Current cumulative analytics assume a single netted account context: all included inflows and outflows are aggregated into one running balance.
- Multi-account separation is a future extension and is not part of the current architecture scope.

Current modules:

- `finance_engine.engine`: cumulative-series helper for date-range chart data and evaluation utilities

## Implementation Blueprint By Repository Structure

Module ownership for contributors. Open follow-ons (storage port §7, analytics, remaining §6) stay in [`ROADMAP.md`](ROADMAP.md).

### Engine and Domain (`src/finance_engine/`)

- `interfaces.ts`
	- instrument-facing inputs and typed preview outputs for loan repayment and investment maturity
- `models.ts`
	- `InstrumentBundle`, `GeneratedCashFlow`, and `InstrumentType` lineage/persistence contract
- `date_utils.ts` / `schedule.ts` / `recurring.ts`
	- working-day helpers, salary custom monthly rule adapters, cron-like alternate mode
- `instruments/` + `engine.ts`
	- bundle generators, loan annuity / day-count / fees / subsidy / THM, investment maturity helpers, BMAP primitives
	- product-spec mappers under `product_specs/`

### Browser App (`public/`)

- `index.html` / `app-controller.js` / `render.js` / `flows.js` / thin `instruments.js` adapters
	- composers, preview, persist/edit, chart-consumable flows; formula math from `@finance_engine` (Vite / ADR 0032)
- `storage.js`
	- interim `localStorage` helpers; replace behind the §7 storage port
- `storage.js`, `list-status.js`, and `import-export.js`
	- schema v5 export envelope with lineage-aware `instrumentBundles` and `listStatus`
	- migrate v1–v4 imports; trust stored generated flows (ADR 0018)
	- preserve backward compatibility with existing one-time/recurring-only exports

### Tests (`tests/`)

- `engine.test.ts`
	- salary custom-rule schedule generation
	- loan installment formula and amortization schedule correctness
	- investment subtype payout generation correctness
- `app.test.ts`
	- instrument form preview updates
	- disbursement toggle behavior
	- pre-generated flow bundle persistence and chart refresh behavior
- `index.test.ts`
	- backward compatibility for existing flows
	- schema migration behavior for import/export with instrument bundles

### Documentation (`docs/`, root docs)

- `docs/spec.md`
	- add acceptance criteria for each instrument and bundle-generation workflow
- `ROADMAP.md`
	- split instrument epic into small, testable tasks by subtype
- `docs/adr/`
	- record the instrument pre-generation/bundle decision and its constraints

## Interaction Model (v1)

The first UI should provide simple controls to manage an arbitrary number of cash-flow definitions.

### Workspace layout

- The page should separate interaction into two primary workspaces:
	- a management workspace for creating, editing, importing/exporting, and listing cash-flow definitions
	- a visualization workspace focused on range controls and cumulative chart output
- The split should remain responsive: side-by-side on wider screens and stacked on smaller screens.
- Adaptive UX direction (ADR 0019 / ROADMAP §4): keep one SPA and the current desktop visual language; on narrow viewports, separate browse (list + chart access) from compose (add/edit), and prefer a card-style configured list over a wide multi-column table.

### Cash-flow management controls

- Add cash flow: users can create one-time or recurring cash flows from the main page.
- View cash flows: users can see all configured cash flows in a list or table.
- Edit cash flow: users can update any existing cash-flow definition.
- Delete cash flow: users can remove any existing cash-flow definition.

There is no hard limit on the number of cash flows a user can create, other than practical browser performance and storage limits.

### Form behavior

- One-time form fields: direction, amount, date, category, optional description.
- Recurring form fields: direction, amount, schedule (cron-like period), start date, end date or occurrence count, category, optional description.
- Validation: required fields must be present, amount must be numeric, and date-related constraints must be checked (for example, end date after start date).
- Supported recurring schedules are monthly (`m h day * *`), weekly (`m h * * weekday`), and annual (`m h day month *`).
- Form presentation should be collapsible in a Swagger-like composer style so only currently relevant form boxes are expanded.
- Users should be able to hide the full composer area when not actively adding or editing, keeping focus on configured flows and chart analysis.
- Planned narrow-viewport compose: progressive type selection, then a dedicated add/edit step with explicit Save / Cancel, without changing field contracts above.

Current implementation includes one-time and recurring add forms on the main webpage.

### List behavior

- Default sort (when `listStatus` has no explicit order yet) is by next effective date, then creation order.
- Users can organize configured flows into **flat user folders** (user folders cannot contain other user folders). Govsec **security position cards** (`listStatus.folders[].systemKey`) may nest under a user folder via `parentFolderId` + `folderChildOrder` (reorder among siblings; unnest back to root). Each user folder has a name and collapsed/expanded state. Folder include and duplicate controls stay available while collapsed; rename/delete appear when expanded. Child items and nested security cards render beneath the folder when expanded.
- Item order, folder membership, nested security order, and folder collapsed state live in persisted `listStatus` (browser storage + export/import), not on cash-flow domain records.
- Items can be dragged into/out of folders and reordered (mouse drag-and-drop or touch long-press) with a visible dragging affordance. Dropping onto folder chrome inserts at the pointer Y among visible children (not always append). Nested securities accept sibling reorder drops. Touch drag claims the gesture after a short stillness window, locks page scroll for the drag, and renders the ghost inside a viewport-clipped layer so the page cannot grow a horizontal scrollbar.
- Include/exclude toggles exist per item and per folder. Folder include is an independent session gate: a nested item contributes to the chart only when the item and **every ancestor folder** on `parentFolderId` are included (same session semantics as item eyes; not part of export/`listStatus`). Nested rows and nested security cards dim while an ancestor folder is excluded so the effective chart gate is visible without flipping child eyes; nested include `aria-label` / `title` copy also names the folder gate in that state.
- Duplicate actions exist per item and per user folder. Copies insert immediately below the source with a display-name letter suffix (` B`…`Z`, then `AA`…). Folder duplicate deep-copies membership children with new ids; nested `systemKey` security cards are **not** duplicated with the folder (membership stays on the original security folders; Duplicate is omitted on security cards for now).
- Characteristic amounts on the configured list use whole-forint display. Recurring/salary/subscription rows show the period amount and, when the schedule is bounded, a quieter ∑ lifetime total beneath. Complex instruments (loan, investment, home-savings) show one fee-inclusive total of generated cash flows.
- Current implementation also exposes edit and delete actions per row for one-time, recurring, and instrument definitions.
- Narrow-viewport list: card rows summarizing type/name, characteristic amount(s), date range or equivalent, plus include/duplicate/edit/delete actions (no horizontal table scroll as the primary mobile pattern); the same `listStatus` outline drives both the desktop table and mobile cards.
- Changes should update persisted browser state immediately.

## Visualization: Cumulative Cash-Flow Diagram

The page should include a cumulative cash-flow diagram built from generated dated cash flows.

### Chart definition

- X axis: configurable date range controlled by start-date and end-date pickers.
- Y axis: cumulative sum of cash flows in chronological order within the selected date range.
- Inflows contribute positive values; outflows contribute negative values.

### Data preparation rules

- Use range-limited expansion for charting: call `expand(range)` or `evaluate(range, "expand")` to obtain explicit `CashFlow` instances overlapping the chart range.
- For aggregate charts or large ranges, prefer `evaluate(range, "aggregate")` or `evaluate(range, "npv")` to avoid unnecessary expansion.
- Merge expanded or enumerated recurring instances with one-time flows, then sort by date ascending before cumulative calculation.
- Compute running total as: previous total + signed flow amount.

### Interaction behavior

- Updating either date picker should re-render the chart immediately.
- Editing, adding, or deleting a cash flow should refresh the chart using current filters.
- Toggling flow or folder inclusion in the configured-flow list should re-render the chart immediately using only definitions that pass both the item and folder include gates.
- If no flows exist in range, render an empty-state chart with zero baseline.

### Data domain vs viewport (interactive chart)

- **Computed range**: start/end date pickers (and range presets that set those pickers) define which dated flows are computed into the cumulative series.
- **Viewport domain**: pan/zoom clamps to the already-loaded series’ first/last timestamps (not empty picker head/tail beyond those points).
- **Viewport**: pan/zoom explore a visible window inside that series without rewriting the date pickers on every gesture. Include/exclude and CRUD rerenders preserve the viewport when series endpoints are unchanged; changing the date pickers (or series first/last timestamps) resets to the full series domain.
- Axis chrome (Y/X tick labels) stays in screen space at a fixed readable font size; only the clipped plot group follows the viewport. Long series are filtered to the visible window first, then downsampled.
- Gestures: horizontal drag to pan; wheel/trackpad zoom toward pointer (desktop); pinch zoom (mobile, Pointer Events); mostly-vertical touch drags defer to page scroll; double-click/double-tap or Reset restores the full series domain; Fit Y (default on) auto-scales vertical range to visible points.
- Crosshair/tooltip snaps to the nearest day and shows date + cumulative amount (DOM update without full SVG rebuild). With multiple named series (ROADMAP §5g), the tooltip lists values for currently visible series only; day-delta remains total-amount only.
- Named series visibility: eye-icon legend toggles (session UX) filter which colored lines are drawn; they do not change cash-flow generation or include/exclude of configured flows.
- Position-value series (ROADMAP §5g Feature B / ADR 0051): optional second curve from a **pluggable** per-item valuation policy (v1: cash-flow total through day `d`, minus loan remaining ± evaluable prepayment fee, plus commercial investment capital regained from published WebKincstár `bid` when available). Policy lives in the engine; the browser injects marks from published quotes. Total-amount series meaning is unchanged.
- Constant-currency overlays (ROADMAP §5g Feature C / ADR 0052 + ADR 0055): optional inflation and BUBOR curves that rebase **total-amount** to a shared reference date **T** via \(\mathrm{total}(d)\times I(T)/I(d)\) (ADR 0052). ADR 0055 adds tip **mom LOCF** only past the newest published mom into the chart window (historical mom gaps leave a coverage hole — no invent inside the hole) and draws the projected tail **dashed** on the same named series. BUBOR uses LOCF ACT/360 accumulation of a selected published tenor. Policy lives in the engine; the browser injects published refs. Total-amount and position-value meanings are unchanged.
- Inflation estimator (ADR 0061): `estimateInflationSeries` produces a future YoY path for analytics. Default `horizon-blend` uses damped Holt near the tip and mean-reverts toward an MNB annual outlook when injected, otherwise toward KSH `annualAverage` / trailing YoY. Distinct from the chart overlay LOCF tail.
- MNB Inflation Report refs (ADR 0062): published `refs/mnb-inflation-report.json` holds quarterly outlook tables and Hungarian report text. `mnbOutlookFromPublishedInflationReport` maps the latest forecast annual inflation rows onto the estimator outlook input.
- Keyboard when the chart is focused (`role="application"`): `+`/`-` zoom, arrow keys pan, `0` resets the viewport.

Performance note: charting over long ranges should prefer aggregate or lazy evaluation strategies where possible; the engine must avoid generating flows outside the requested range.

## Platform & Hosting

- The app is a browser-first web application intended for static deployment on GitHub Pages.
- Initial hosting is GitHub Pages static hosting only: HTML/CSS/JS assets served from the repo with no backend runtime, no server-side database, and no backend processes.
- Data persistence for v1 is local browser storage only; treat it as a cache, not guaranteed durable storage.
- Provide an export/import JSON mechanism early to mitigate browser storage loss.
- Compute should be split between the UI/controller layer and a calculation engine layer.
- Start with JavaScript/TypeScript for calculations and keep the engine isolated so hot paths can later migrate to WebAssembly.
- External public data fetches use browser APIs such as `fetch` and must respect browser security and CORS constraints; a JS adapter layer should normalize data for the calculation engine.

## Persistence

- **Location:** User data is stored in browser-local storage for v1.
- **Format:** Export/import JSON is the portability mechanism; browser storage is treated as a cache.
- **Persistence guarantee:** Browser storage is not guaranteed durable; users should export data to files to mitigate loss.
- **User responsibility:** Browser backup, export/import practice, and careful handling of cached state.
- **Future:** Cloud sync is a long-term roadmap item (see `docs/adr/0004-use-unsynced-browser-storage-for-v1-with-export-import.md` and `ROADMAP.md`).
- **Why this approach:** It enables GitHub Pages static hosting without backend persistence while giving users a manual backup path.

## Extensibility Principles

### Add new instruments by generating cash flows

New instruments should expose logic that generates standard `CashFlow` objects. This avoids duplicating analytics logic for each instrument type.

### Keep rules composable

Complex behavior should be introduced as small rule components rather than embedded conditionals spread across reporting code.

### Separate computation from presentation

Functions that calculate summaries should return structured results first. Formatting or CLI output should remain a thin layer on top.

### Prefer explicit dates and categories

Rules and reports depend heavily on dates and classifications. Keep them typed and validated close to the model boundary.

## Initial Decisions

- Use browser-native APIs and JavaScript/TypeScript first; add dependencies only when they unlock meaningful capability.
- Start with monthly aggregation before daily forecasting or valuation.
- Support simple month-based recurrence before business-day or holiday rules.
- Keep the repository documentation as the durable source of project context.

## Decision Logging & Iterative Workflow

- **Architecture Decision Records (ADRs):** Important architecture and scope decisions are recorded in `docs/adr/`. Each ADR captures one decision. Immutability applies once an ADR is on `master`; later changes of mind get a superseding ADR. Within an open PR, refine the in-flight ADR instead of superseding it in the same PR (see [`docs/adr/README.md`](docs/adr/README.md)).
- **Spec → Plan → Implement → Verify:**
	- Update `docs/spec.md` with scenarios, assumptions, and acceptance criteria for a planned change.
	- Create a small roadmap item in `ROADMAP.md` and a focused PR that links to the spec section.
	- Implement with tests that map to the spec's acceptance criteria.
	- After verification, mark the roadmap item completed and update the spec with any learned adjustments.

Keeping decisions and acceptance criteria close to code reduces review friction and preserves institutional knowledge.