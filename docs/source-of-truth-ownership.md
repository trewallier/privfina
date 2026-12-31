# Source-of-Truth Ownership

**Purpose**: Clarify where each type of information belongs in the privfina repository, so contributors know where to document product logic, code, UI behavior, and constraints.

**See also:** [`AGENTS.md`](../AGENTS.md) (agent entry), [`docs/README.md`](README.md) (docs index), [`dev-playbooks/product-lifecycle.md`](dev-playbooks/product-lifecycle.md) (add/promote products), [`product-specs/PRODUCT_CATALOG.md`](product-specs/PRODUCT_CATALOG.md) (migration status glossary).

## Ownership Table

| Information Type | Owns | Does Not Own |
| --- | --- | --- |
| **Product definitions** | `docs/product-specs/` (structured specs + examples) | Engine code, UI forms (derived from specs) |
| **Govsec secondary-market family rules** | Product YAML `secondaryMarket` (`v2alpha4`, ADR 0059) + embedded `*-product-spec.js` mirrors | Lots, sales, running balance (engine/persistence); composer chrome for sale date/face |
| **Product inputs/outputs** | Product spec YAML/JSON (`product.yaml` in spec folder) | Ad hoc UI controls, hardcoded engine branches |
| **Validation rules** | Product spec (constraints, rules, cross-field logic) | Scattered UI checks and engine guards (migrate to spec) |
| **Worked examples** | Product spec examples folder | Code comments, separate test fixtures (examples are the test contract) |
| **Reusable calculation primitives** | Engine code (`src/finance_engine/`), including the inflation estimator (`inflation/`, ADR 0061) | Product-specific logic; variant branching; UI adapters; scraping official hosts |
| **Instrument bundle persistence contract** | `InstrumentBundle` / `GeneratedCashFlow` in `src/finance_engine/models.ts` (types) and `public/instruments.js` normalize (runtime) | Ad-hoc UI-only flow shapes without lineage |
| **Product-specific generators** | Engine code parameterized by spec | Hardcoded product branches; use specs to drive generators instead |
| **Rendering & interaction** | UI code (`public/app*.js`, `public/controller/`) | Product definitions (derive field labels, order, visibility from specs) |
| **UI field metadata** | Product spec (labels, help text, grouping, visibility rules) | Hardcoded in forms; maintain parity with specs |
| **Published government-security market data** | `data/market/v2/` on the `market-data` branch (schemaVersion 2: ADR 0038; ingest hosts: ADR 0034 / 0035 / 0036 / 0037 / 0039 / 0041 / 0042 / 0044 / 0045 / 0046 / 0048 / 0049 / 0050; tooling: `tools/market-data/`); series (+ optional `identitySource` — ADR 0048 WK-backfill stubs) + `coupons/<id>.json` + `cashflows/<id>.json` (ÁKK `getCashflow` incl. `interestPayed` — ADR 0049 / ROADMAP §6r; ≤20/run queue + `refs/cashflow-archive.json`) + quotes + `refs/inflation.json` + `refs/bubor.json` (MNB BUBOR fixings — ADR 0045 / ROADMAP §6o) + `refs/mnb-inflation-report.json` (quarterly MNB Inflation Report outlook tables + Hungarian report text — ADR 0061) + `refs/settlement-calendar.json` (MNB HU-VIBER closed/open exceptions — ADR 0046 / ROADMAP §6p) + `refs/price-calendar.json` (WebKincstár priced / no-price / fetch_failed for DKJ + MAK + MAPP / PEMÁK / Start / KKJ — ADR 0039 / 0042 / ROADMAP §6n) + `offerings/<id>.json` / series `saleWindow` + `refs/offering-archive.json` (ÁKK nyilvános ajánlattétel for commercial families **plus `ktv` / MÁK** — ADR 0041 / 0044 / ROADMAP §6k; SPA consumer §6l; `paymentDates` from PDF tables or getCashflow only — ADR 0050 / §6s); Pages artifact copy for SPA `fetch`; browser loader `public/controller/market-data-loader.js` (ROADMAP §6i: load price calendar for clamp hints + attribution; series `offered` for picker labels; §6l: load offerings for saleWindow / paymentDates / dayCount / offering attribution; §6p: soft-load settlement calendar; §6q / ADR 0047: soft-load BUBOR + resolve FLOAT MÁK `ga` in-session for **null** Rate % gaps; §6r / ADR 0049: soft-load cashflows — official cashflow rates may populate coupons; §6s / ADR 0050: prefer cashflow calendars over offering; **never** write BUBOR-derived rates into `families/ktv/coupons/`) | Raw ÁKK / allampapir.hu / KSH CSV / MNB XLS / MNB settlement XLSX / WebKincstár PDF / offering-document payloads in git; browser calls to ÁKK, allampapir.hu, ksh.hu, mnb.hu, WebKincstár, akk.hu, documents.akk.hu, or allamkincstar.hu (Államkincstár remains a human hub for MÁK docs — ADR 0044); bundling market JSON into the Vite graph; product YAML auto-authoring; schemaVersion 1 / `data/market/v1/` after cutover; `series.prem`; flat `refs/retail-interest.json` after v2 cutover; inventing FLOAT coupon files from BUBOR / quote `ai` / WebKincstár payable %; inventing tip series without ADR 0048 historical WK path |
| **Architectural rationale** | ADRs (`docs/adr/`) | Code comments; design docs should not duplicate ADR decisions |
| **Domain concepts & vision** | DESIGN.md, docs/vision.md, docs/spec.md | Product-specific details (use product specs for those) |
| **Acceptance criteria** | Product spec examples + `docs/spec.md` scenarios | Test code only; examples are the contract |

## Practical Contributor Rules

### When Adding a Product or Feature

1. **If defining a new product (loan variant, bond type, home-savings product scheme / módozat, etc.)**:
   - Create a product spec in `docs/product-specs/products/<family>/<variant>/product.yaml` (families include `loan`, `mortgage-loan`, `government-security`, `home-savings`).
   - Include at least one worked example showing typical inputs and outputs.
   - Register it in `docs/product-specs/PRODUCT_CATALOG.md`.
   - Do NOT add product-specific branches to engine code. Parameterize generators instead.
   - Do NOT hardcode field definitions in UI forms. Derive them from the spec.
   - Home-savings deposit interest / contract-amount ‰ belong in product YAML (deposit interest rate sheet annex / USZ Melléklet) — never invented in code (ADR 0029).

2. **If modifying product logic**:
   - Update the product spec first (inputs, rules, examples).
   - Verify that engine code correctly implements the spec.
   - Update worked examples if behavior changes.
   - Do NOT modify DESIGN.md product descriptions after they have been formalized into specs (they become stale).

3. **If adding a reusable calculation function**:
   - Add it to `src/finance_engine/` (not product-specific).
   - Document its contract (inputs, outputs, assumptions).
   - Add tests in `tests/`.
   - Reference it in product specs that use it (but do not hardcode product logic in the function).

4. **If creating UI for a product**:
   - Extract field metadata from the product spec (labels, help text, constraints, visibility rules).
   - Render forms using that metadata, not hardcoded UI code.
   - Keep temporary adapter logic separate and marked as migration scaffolding.

5. **If changing architecture or boundaries**:
   - Create an ADR in `docs/adr/` documenting context, decision, rationale, and consequences.
   - Link the ADR from the relevant PRs and specification updates.

### Avoid Duplication

- **Do not** define the same product rule in multiple places (spec, code, UI, design doc).
- **Prefer linking** over copying. E.g., "See `docs/product-specs/products/loans/fixed-rate-loan/product.yaml` for field definitions."
- **If code and spec disagree**, treat it as a bug to fix explicitly, not as acceptable variance.
- **When migrating** a product from code/design to specs, update specs and examples first, then refactor code, then delete old design-doc content.

## Current Transition State

Catalog statuses in [`PRODUCT_CATALOG.md`](product-specs/PRODUCT_CATALOG.md) are authoritative. Snapshot after ROADMAP §5a/§5b:

- **fully-spec-backed**: fixed-rate loan; DKJ, PMÁP, BMÁP, FixMÁP, MÁP Plusz, Babakötvény, MÁK/`ktv` on the **commercial investment** composer (embedded form/adapter parity; dual TS/JS formula copies retire under ADR 0032 / ROADMAP §6a; FixMÁP + MÁP Plusz + Babakötvény + MÁK ROADMAP §6j; MÁP Plusz series-authored annual or semi-annual frequency; Babakötvény ACT/ACT + irregular first cash coupon per 2045/S Ismertető; MÁK FIX 2037/A ACT/365F + stub `6.25%×217/365=3.72%` on `ga`). OTP Home Savings Premium Plus 10x30 (`home-savings`) — commercial composer + ADR 0031 ÁSZF EBKM 8/8 + embedded `home-savings-product-spec.js` YAML parity (ADR 0028–0031); withdrawn Premium / Premium Plus 8x30 — ADR 0031 EBKM green + `home-savings-withdrawn-product-specs.js` parity (ROADMAP §5f).
- **schedule-usable** (home-savings withdrawn): Premium 4x10 and Premium Plus 4x10 with `saleWindow`-bounded historical startDate; EBKM 0.01 without-Premium residual trails commercially-usable (ADR 0033 hybrid rejected; ROADMAP §5f).
- **commercially-usable**: six published tariff notice (Hirdetmény) mortgage-loan products (checks 1–3 green + commercial loan composer UX; embedded `*-product-spec.js` modules still deferred → not yet fully-spec-backed).
- **schedule-usable**: fixed-rate mortgage (simplified loan composer); OTP Rural Home Renovation Loan (packaging-quarantined; commercially-usable blocked until §6 reconciles).
- **Bundle lineage**: generated flows persist `id` + source-instrument lineage; catalog-backed bundles also persist `productId` / `productSpecVersion` (home-savings also stamps `productCode` / opening-fee mode for edit round-trips).
- **Still transitional**: salary, subscription, and generic bond subtypes remain instrument-mode (code + DESIGN) without product-spec folders; generic bonds use a declarative presentation module (`public/controller/generic-bond-presentation.js`) on the **simplified investment** composer. Catalog government securities (DKJ/PMÁP/BMÁP/FixMÁP/MÁP Plusz/Babakötvény/MÁK) live on the **commercial investment** composer via a dedicated **composer host** + **family registry** (`commercial-investment-composer-host.js` / `commercial-investment-family-registry.js`, ADR 0040) with per-family adapters + mirrored help (`investment-field-help.js`) aligned to YAML (ADR 0027). The registry owns preview adapters, marketable required fields, picker `migrationStatus`, and `hostWrapId`; coupon-bearing ÁKK products share a `composerProfile` — do not clone PMÁP/FixMÁP form modules for §6j follow-ons (Babakötvény registers on `coupon-bearing` with dedicated ACT/ACT cash-coupon primitives; MÁK/`ktv` registers on `coupon-bearing` with Babakötvény-style ACT/365F first-period stub math (not a FixMÁP ACT/360 covering-band wrap). Commercial loan UI metadata/fee blocks remain hand-mirrored from YAML (migration scaffolding until fully-spec-backed); home-savings metadata derives from embedded `home-savings-product-spec.js`.
- **Single browser calculation surface**: Vite SPA (`dist-web`, ADR 0032 / ROADMAP §6a) imports `@finance_engine`; `public/instruments.js` / fee / THM / eval-cache entries are thin re-exports or UI normalize wrappers (no second formula engine). Home-savings `home-savings-calculation-adapter.js` is mapping-only. Node product-spec YAML loaders stay off the browser graph.
- **Roadmap §3–§4 complete**; §6a Vite bundler complete; §5e home-savings fully-spec-backed (LTP loan deferred); §5f withdrawn 8x30 fully-spec-backed; 4x10 remains schedule-usable with pinned EBKM residual. Open follow-ons: remaining §5 analytics / §5c deferred subsidy splits, remaining §6 platform items, §7 storage port—see [`ROADMAP.md`](../ROADMAP.md).
- **Target state**: All products have explicit specs; code implements reusable primitives; UI derives metadata from specs; one browser calculation surface via Vite (`dist-web`, ADR 0032).

**Practical implications during transition**:
- Prefer extending product specs and shared adapter bridges over adding product branches in the engine.
- Embedded frontend product-spec modules and hand-mirrored commercial metadata must stay parity-tested against YAML until build-time loading exists.
- When you encounter legacy product logic (hardcoded in engine, UI, or design doc), use this table to decide: which artifact type should own this information in the target state? Move it there and update the source.

## References

- **ADR 0013**: Product Specification Layer—defines what product specs own.
- **ADR 0014**: Specification-by-Example—specifies the worked example contract.
- **ADR 0015**: Data-Driven Product Variants—establishes engine primitives vs. product variants ownership.
- **ADR 0016**: Product Specification Validation and UI Schema—defines validation and UI metadata ownership.
- **ADR 0020**: Product Spec Schema v2—freezes v1; active contract is `v2alpha1` with expandable loan/mortgage identity and commercial constructs.
- **ADR 0021**: Commercial mortgage calculation primitives (fees, subsidy customer-rate, monthly THM helper). Dual-lane *readiness/UI* posture for public offerings is superseded by ADR 0023 / 0025 / 0026.
- **ADR 0023 / 0024 / 0026**: Loan readiness levels; commercially-usable for public offerings requires all three ADR 0024 checks.
- **ADR 0027**: Government-security readiness + commercial investment composer (simplified vs treasury split; no loan THM three-check).
- **ADR 0040**: Commercial investment composer host + family registry (SPA orchestration boundary; §6j registers profiles, does not clone PMÁP).
- **docs/spec.md**: Living functional specification; describes v1 scenarios and assumptions.
- **DESIGN.md**: Architectural rationale and domain concepts; does not enumerate all product details (those live in specs).
- **docs/product-specs/README.md**: Folder conventions and usage.
- **docs/product-specs/PRODUCT_CATALOG.md**: Registry of all defined products and their spec locations.
- **docs/dev-playbooks/product-lifecycle.md**: Checklists for adding and promoting products.
