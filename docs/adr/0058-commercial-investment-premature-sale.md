# 0058 — Commercial investment premature sale cash flows

Status: accepted

Date: 2026-12-18

Context
- ADR 0051 chart position-value marks commercial investments with a synthetic capital-regained amount from published WebKincstár **bid**, but does **not** truncate coupons/principal or emit a real sale cash flow.
- Pedagogical simplified bonds reserve `saleDate` / `saleValue` without execution (ADR 0012). Government-security product YAML previously treated early investor secondary sale as out of scope, while MÁP Plusz offerings document a post-kamatjuttatás **Kamatjuttatást Követő Vételi Időszak** at **nettó 100%** (dirty = face + accrued).
- Users need to configure a premature sell date on the commercial investment composer so the configured-list flows and net P/L match a secondary-market exit.

Decision
- **Commercial government securities only** (DKJ, PMÁP, BMÁP, FixMÁP, MÁPP, MÁK/`ktv`) may set optional `saleDate` on the commercial composer. Babakötvény (non-transferable) and home-savings stay excluded; simplified pedagogical bonds keep reserved unused fields.
- Persist `saleDate` plus resolved `saleSettleDate` / sale proceeds metadata on the instrument bundle `config`. At save time, post-process family-generated lifecycle flows:
  1. `saleSettleDate = rollBusinessDay(saleDate, 'following', HU-VIBER)` (no-op when already a settlement business day).
  2. Keep flows with `date < saleSettleDate` only.
  3. Append one **inflow** on `saleSettleDate` for resolved sale proceeds.
- Eligible pick dates: strictly after purchase/settlement, strictly before maturity; require a published **bid** on the settle day unless the settle day falls in a MÁPP net-par window (bid optional there). Never invent quotes. Soft UX clamp/hint to WebKincstár `priced` days via the price calendar is deferred — shipped behavior is exact settle-day bid (or MÁPP window) only.
- Sale proceeds (no structured `%` fee tables in YAML — price rules are the “fees”):
  - **DKJ:** `face × bid / 100`.
  - **PMÁP / BMÁP / FixMÁP:** `face × bid / 100` + engine accrued as of settle (dirty; `offeringPriceModel: par-plus-accrued-interest`).
  - **MÁK/`ktv`:** clean `bid` + engine accrued (mirrors dirty buy / ADR 0057).
  - **MÁPP:** face = **compounded** principal after in-kind kamatjuttatás through settle. Inside each post-kamatjuttatás **5-munkanap** window (HU-VIBER business days; Saturday-as-workday excluded from the count): **nettó 100%** = compounded face + accrued. Outside: `compoundedFace × bid / 100` + accrued.
- Configured-list characteristic amount for a prematurely sold investment is **net P/L** (signed sum of the truncated generated flows). List meta surfaces the sell/settle date.
- Position-value marking stops once the sale inflow is present (not only when an inflow equals face).

Consequences
- Product YAML / READMEs must document executable early-sale rules (especially MÁPP windows) instead of “out of scope.”
- Engine primitives own settle roll, truncation, MÁPP window membership, and parameterized proceeds; family adapters supply accrued / compounded-face helpers — no `if (productCode === …)` in core generators.
- SPA save path needs published quotes + settlement calendar available (soft-fail with a clear error when sale is set but bid/calendar/proceeds cannot be resolved).
- ADR 0051 chart marks remain for holdings without an executed premature sale; executed sale is cash-flow truth.
