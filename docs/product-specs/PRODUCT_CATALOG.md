# Product Catalog

This catalog tracks product specs across supported families. The active schema folder is `schema/v2/` (ADR 0020). Most products stamp `specVersion: v2alpha1`. Government securities stamp **`v2alpha2`** (DKJ) or **`v2alpha3`** (PMÁP / BMÁP / FixMÁP / MÁP Plusz / Babakötvény / MÁK) for the ADR 0038+ commercial input contract (effective `annualCouponRatePct` + required `maturityDate`; PMÁP/BMÁP/FixMÁP/MÁP Plusz/Babakötvény/MÁK drop optional `startDate` in v2alpha3; coupons under `data/market/v2/`). Schema v1 / `v1alpha1` is frozen.

## Migration Statuses

These statuses track the rollout of the spec-driven product model (ADR 0013–0016, ADR 0023, ADR 0027):

- **spec-only**: Product spec exists, but frontend and calculations are not yet driven from it.
- **inputs-driven**: Frontend inputs are driven from spec, but calculations are not fully aligned yet. (Live intermediate ladder step; no current catalog row uses it.)
- **calc-aligned**: Calculations are aligned to the product spec, but the product is not yet usable end-to-end on the UI.
- **schedule-usable**: Composer can create/edit/preview/persist a **customer-perspective** cash-flow schedule on the chart. For loans: purpose / eligibility / discount conditions are hints only; bank↔state subsidy legs and simulated post-subsidy rate resets are out of scope. For government securities: commercial (or simplified) composer path stamps `productId` / `productSpecVersion` where catalog-backed (ADR 0027). For home-savings: commercial home-savings composer stamps lineage and charts deposits / fees / Premium path (ADR 0030).
- **commercially-usable**:
  - **Loans (public offerings):** commercial UX (fees, discounts, purpose, THM) is wired **and** all three ADR 0024 checks are green. Dual-lane display is forbidden (ADR 0026).
  - **Government securities:** commercial investment composer UX (treasury product picker, labels/help from spec, calculated outputs) is wired and examples/adapters match published product numbers; dual-lane display is forbidden. Loan THM three-check does **not** apply (ADR 0027).
  - **Home-savings:** commercial home-savings composer UX (product picker, fees / Premium / loyalty hints, EBKM preview) is wired and engine EBKM matches published tariff notice (Hirdetmény) figures for locked examples (ADR 0031). Loan THM three-check does **not** apply.
- **fully-spec-backed**: Product spec, frontend inputs, calculations, and examples are aligned end-to-end. For public-offering loans this requires the commercially-usable bar (ADR 0023). For government securities this is the current DKJ/PMÁP/BMÁP/FixMÁP/MÁP Plusz/Babakötvény/MÁK bar (embedded form/adapter parity). Catalog rows may omit an intermediate `commercially-usable` stamp when that bar already passed on the commercial composer (DKJ/PMÁP/BMÁP precedent; FixMÁP / MÁP Plusz / Babakötvény / MÁK §6j). For home-savings this requires the commercially-usable EBKM bar (ADR 0030 / 0031) plus embedded frontend parity.

Statuses are transitional rollout markers reflecting current integration state, not completion guarantees.

### Product classes (calculation fidelity)

| Class | Product IDs | Math / numbers |
| --- | --- | --- |
| Simplified examples | `loan.fixed-rate.standard`, `loan.fixed-rate.mortgage`; generic bond subtypes (not catalog rows) | Loans: `30/360` equal-month (`r/12`). Bonds: instrument-mode presentation on simplified investment composer |
| Public offerings (loans) | Seven published tariff notice (Hirdetmény) `mortgage-loan.*` codes | `act/360` equal-month (`r×(365/12)/360`, ADR 0025); commercially-usable requires all three ADR 0024 checks |
| Public offerings (securities) | `government-security.{dkj,pmap,bmap,fixmap,mapp,baba,ktv}.standard` | ÁKK / Hungarian State Treasury; commercial investment composer (ADR 0027 / 0040) |
| Public offerings (home savings) | `home-savings.premium-plusz-10x30.standard` plus withdrawn Premium / Premium Plus 4x10 & 8x30 | OTP Home Savings (LTP); commercial home-savings composer (ADR 0028–0031); `saleWindow`-bounded startDate (ROADMAP §5f); USZ Melléklet scheme params per módozat; chart uses OTP maturity packaging; `ebkmPct` uses ÁSZF EBKM packaging (ADR 0031) |

**What `calc-aligned` requires in this repo** (engine bar; UI may still be below schedule-usable):

- Family-level product-spec mapper under `src/finance_engine/product_specs/` that loads schema-v2 YAML and drives reusable primitives (no per-product amortizer forks).
- Executable tests that assert engine-computed outputs from example inputs (not only YAML constant lock-in).
- Catalog row, [`formula-ownership-audit.md`](../formula-ownership-audit.md), and product README updated to `calc-aligned`.
- **Home-savings public offering:** engine terminal must match OTP product-page calculator at-maturity (Lejáratkor) terminals (`web-calculator-maturity-*.yaml`) within ≤4 Ft under the documented continuous-path packaging (first of month after lastDeposit+2 — OTP calculator alignment, not literal ÁSZF §22 (1)). Fee / Premium / contract must be exact. Interest day-count follows ÁSZF §10 ACT/360 with whole-forint year-cap rounding; do not stop accrual at last deposit. Withdrawn Plus 8x30 internal tariff `Kamat (Ft)` harness accepts ≤11 Ft abs under the locked witness startDate (see `premium-plusz-8x30/examples/tariff-kamat-20250930.json`).

**What `schedule-usable` requires** (ADR 0023 loans; ADR 0027 securities; ADR 0030 home-savings):

- Composer path for customer inflows/outflows (simplified or commercial loan/investment/home-savings surface as appropriate).
- Loans: soft hints only for purpose / eligibility / discounts.
- Securities: commercial investment picker for catalog treasury products (not the simplified bond subtype list).
- Home-savings: commercial home-savings picker for catalog LTP savings products (not investment or loan composers).
- No dual-lane packaging display.

**What `commercially-usable` requires**:

- **Loans** (ADR 0023 + ADR 0024 + ADR 0026): fees / discounts / purpose / THM on the commercial loan composer; for public offerings all three ADR 0024 checks green — schedule fidelity **and** fee-package fidelity; offering figures are the single displayed truth.
- **Government securities** (ADR 0027): commercial investment composer UX wired for the offering; examples/adapters match published numbers; dual-lane forbidden. Loan THM three-check does not apply.
- **Home-savings** (ADR 0030 + ADR 0031): commercial home-savings composer UX wired; engine EBKM ≡ published Hirdetmény EBKM for locked examples; dual-lane forbidden. Loan THM three-check does not apply.

Checklist for promotions: [`../dev-playbooks/product-lifecycle.md`](../dev-playbooks/product-lifecycle.md).

## Products

| Product ID | Family | Variant | Product Code | Spec Version | Migration Status | Spec Path | Example Path | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| loan.fixed-rate.standard | loan | fixed-rate | fixed-rate-standard | v2alpha1 | fully-spec-backed | docs/product-specs/products/loans/fixed-rate-loan/product.yaml | docs/product-specs/products/loans/fixed-rate-loan/examples/nominal-case.yaml | Simplified example; form + adapter end-to-end |
| loan.fixed-rate.mortgage | mortgage-loan | fixed-rate | fixed-rate-mortgage | v2alpha1 | schedule-usable | docs/product-specs/products/loans/fixed-rate-mortgage/product.yaml | docs/product-specs/products/loans/fixed-rate-mortgage/examples/nominal-case.yaml | Simplified example; variant on simplified loan composer |
| mortgage-loan.otp-1x1.standard | mortgage-loan | otp-1x1 | otp-1x1 | v2alpha1 | commercially-usable | docs/product-specs/products/loans/otp-1x1/product.yaml | docs/product-specs/products/loans/otp-1x1/examples/hirdetmeny-representative-used-home.yaml | Checks 1–3 OK; composer fee/discount/THM UX + parity |
| mortgage-loan.otp-zold.standard | mortgage-loan | otp-zold | otp-zold | v2alpha1 | commercially-usable | docs/product-specs/products/loans/otp-zold/product.yaml | docs/product-specs/products/loans/otp-zold/examples/hirdetmeny-representative-new-home.yaml | Checks 1–3 OK; composer fee/discount/THM UX + parity |
| mortgage-loan.vegig-fix.standard | mortgage-loan | vegig-fix | vegig-fix | v2alpha1 | commercially-usable | docs/product-specs/products/loans/vegig-fix/product.yaml | docs/product-specs/products/loans/vegig-fix/examples/hirdetmeny-representative-used-home.yaml | Checks 1–3 OK; composer fee/discount/THM UX + parity |
| mortgage-loan.csok-plusz.standard | mortgage-loan | csok-plusz | csok-plusz | v2alpha1 | commercially-usable | docs/product-specs/products/loans/csok-plusz/product.yaml | docs/product-specs/products/loans/csok-plusz/examples/hirdetmeny-representative-home-purchase.yaml | Checks 1–3 OK; composer fee/discount/THM UX + parity |
| mortgage-loan.falusi-csok.standard | mortgage-loan | falusi-csok | falusi-csok | v2alpha1 | commercially-usable | docs/product-specs/products/loans/falusi-csok/product.yaml | docs/product-specs/products/loans/falusi-csok/examples/hirdetmeny-representative-used-home.yaml | Checks 1–3 OK; composer fee/discount/THM UX + parity |
| mortgage-loan.otthon-start.standard | mortgage-loan | otthon-start | otthon-start | v2alpha1 | commercially-usable | docs/product-specs/products/loans/otthon-start/product.yaml | docs/product-specs/products/loans/otthon-start/examples/hirdetmeny-representative-home-purchase.yaml | Checks 1–3 OK; composer fee/discount/THM UX + parity |
| mortgage-loan.videki-otthonfelujitasi.standard | mortgage-loan | videki-otthonfelujitasi | videki-otthonfelujitasi | v2alpha1 | schedule-usable | docs/product-specs/products/loans/videki-otthonfelujitasi/product.yaml | docs/product-specs/products/loans/videki-otthonfelujitasi/examples/hirdetmeny-representative-renovation.yaml | §6 packaging quarantined; commercially-usable blocked |
| government-security.dkj.standard | government-security | dkj | dkj | v2alpha2 | fully-spec-backed | docs/product-specs/products/government-securities/dkj/product.yaml | docs/product-specs/products/government-securities/dkj/examples/nominal-case.yaml | ADR 0038 / §6f: effective-rate + required maturity; market autofill from `data/market/v2/`; remainingDays + ACT/360 annualization in finance_engine (ADR 0027) |
| government-security.pmap.standard | government-security | pmap | pmap | v2alpha3 | fully-spec-backed | docs/product-specs/products/government-securities/pmap/product.yaml | docs/product-specs/products/government-securities/pmap/examples/nominal-case.yaml | ADR 0038 / §6f + v2alpha3: effective `annualCouponRatePct`; required `maturityDate`; no `startDate` (issueDate anchors); v2 coupons; edit migrates legacy bundles (ADR 0027) |
| government-security.bmap.standard | government-security | bmap | bmap | v2alpha3 | fully-spec-backed | docs/product-specs/products/government-securities/bmap/product.yaml | docs/product-specs/products/government-securities/bmap/examples/nominal-case.yaml | ADR 0038 / §6f + v2alpha3: effective rate; required maturity; no `startDate`; accrued from prior coupon; primitives in `src/finance_engine/instruments/bmap.ts` (ADR 0032) |
| government-security.fixmap.standard | government-security | fixmap | fixmap | v2alpha3 | fully-spec-backed | docs/product-specs/products/government-securities/fixmap/product.yaml | docs/product-specs/products/government-securities/fixmap/examples/nominal-case.yaml | ROADMAP §6j: commercial FixMÁP host + embedded form/adapter YAML parity (ADR 0027). Commercially-usable bar satisfied on SPA (picker/host/autofill/examples); catalog status omitted the middle rung (DKJ/PMÁP/BMÁP precedent). |
| government-security.mapp.standard | government-security | mapp | mapp | v2alpha3 | fully-spec-backed | docs/product-specs/products/government-securities/mapp/product.yaml | docs/product-specs/products/government-securities/mapp/examples/nominal-case.yaml | ROADMAP §6j: commercial MÁP Plusz host + embedded form/adapter YAML parity (ADR 0027 / 0040). Commercially-usable bar satisfied on SPA; catalog status omitted the middle rung (DKJ–FixMÁP precedent). |
| government-security.baba.standard | government-security | baba | baba | v2alpha3 | fully-spec-backed | docs/product-specs/products/government-securities/baba/product.yaml | docs/product-specs/products/government-securities/baba/examples/nominal-case.yaml | ROADMAP §6j: commercial Babakötvény host + embedded form/adapter YAML parity (ADR 0027 / 0040). Commercially-usable bar satisfied on SPA; catalog status omitted the middle rung (DKJ–FixMÁP / MÁP Plusz precedent). |
| government-security.ktv.standard | government-security | ktv | ktv | v2alpha3 | fully-spec-backed | docs/product-specs/products/government-securities/ktv/product.yaml | docs/product-specs/products/government-securities/ktv/examples/nominal-case.yaml · float-2027b-case.yaml · float-2027b-dirty-purchase-case.yaml | ROADMAP §6j FIX host + §6q FLOAT BUBOR resolve + §6u dirty buy (ADR 0027 / 0040 / 0044 / 0047 / 0057). FIX ACT/365F + stub 6.25%×217/365 on ga; denominationUnit 10 000. Dirty purchase = clean nettó % × face + engine accrued (`purchasePricePct` from quote ask). FLOAT: resolve period ga + ACT/360 cash/accrual when `periodMonths` set; never write families/ktv/coupons/. Auction saleWindow may be null. |
| home-savings.premium-plusz-10x30.standard | home-savings | premium-plusz-10x30 | premium-plusz-10x30 | v2alpha1 | fully-spec-backed | docs/product-specs/products/home-savings/premium-plusz-10x30/product.yaml | docs/product-specs/products/home-savings/premium-plusz-10x30/examples/ | Current offering; saleWindow from 2026-08-03; ADR 0031 ÁSZF EBKM 8/8; embedded parity (ROADMAP §5e) |
| home-savings.premium-plusz-4x10.standard | home-savings | premium-plusz-4x10 | premium-plusz-4x10 | v2alpha1 | schedule-usable | docs/product-specs/products/home-savings/premium-plusz-4x10/product.yaml | docs/product-specs/products/home-savings/premium-plusz-4x10/examples/ | Withdrawn 2025-08-01…2026-08-02; EBKM 7/8 (0.01 residual on standard-100k without-Premium) — commercially-usable trails; ADR 0033 hybrid rejected (ROADMAP §5f) |
| home-savings.premium-plusz-8x30.standard | home-savings | premium-plusz-8x30 | premium-plusz-8x30 | v2alpha1 | fully-spec-backed | docs/product-specs/products/home-savings/premium-plusz-8x30/product.yaml | docs/product-specs/products/home-savings/premium-plusz-8x30/examples/ | Withdrawn 2025-08-01…2026-08-02; ADR 0031 EBKM 8/8 + embedded parity (ROADMAP §5f) |
| home-savings.premium-4x10.standard | home-savings | premium-4x10 | premium-4x10 | v2alpha1 | schedule-usable | docs/product-specs/products/home-savings/premium-4x10/product.yaml | docs/product-specs/products/home-savings/premium-4x10/examples/ | Withdrawn 2023-03-01…2025-07-31; EBKM 3/4 (0.01 residual on standard-20k without-Premium) — commercially-usable trails; ADR 0033 hybrid rejected (ROADMAP §5f) |
| home-savings.premium-8x30.standard | home-savings | premium-8x30 | premium-8x30 | v2alpha1 | fully-spec-backed | docs/product-specs/products/home-savings/premium-8x30/product.yaml | docs/product-specs/products/home-savings/premium-8x30/examples/ | Withdrawn 2023-03-01…2025-07-31; ADR 0031 EBKM 4/4 + embedded parity (ROADMAP §5f) |

## Planned catalog extensions

Published tariff notice (Hirdetmény) 2026-04-20 mortgages: six products are **commercially-usable** (checks 1–3 + commercial composer UX + composer parity). OTP Rural Home Renovation Loan remains **schedule-usable** / packaging-quarantined until §6 installment reconciles. Full embedded `*-product-spec.js` parity (**fully-spec-backed**) is a later lifecycle step. No new consumer loan codes in this epic.

Home savings (ROADMAP §5e/§5f): Premium Plus 10x30 and withdrawn Premium / Premium Plus **8x30** are **fully-spec-backed** (ADR 0031 EBKM green + embedded `home-savings-withdrawn-product-specs.js` parity). Withdrawn **4x10** módozatok remain **schedule-usable** with a pinned 0.01 without-Premium EBKM residual under shared ÁSZF packaging (ADR 0033 hybrid rejected); interest-path fine-tuning to close that 0.01 is deferred. Deposit-interest tolerances: ≤4 Ft vs OTP 10x30 web maturity; ≤11 Ft vs Plus 8x30 tariff `Kamat`. Do not invent never-sold módozatok. LTP home loan / bridging loan remains deferred. Pre-2023 Start/Fix/Otthon/BÓNUSZ families are out of scope for §5f.
