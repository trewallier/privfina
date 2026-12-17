# 0057 — MÁK / ktv commercial buy = clean price % + accrued

Status: accepted

Date: 2026-12-17

Context
- Sibling retail offerings (PMÁP / BMÁP / FixMÁP / MÁPP / Babakötvény) price under sale as **face value plus accrued interest** (névérték + felhalmozott kamat; `offeringPriceModel: par-plus-accrued-interest`). The commercial composer correctly used `purchaseAmount = principal + accrued` for those hosts.
- MÁK ISSUE text does **not** use that rule. Locked offering fixture `ktv-mak-2037-a.txt` (and Green peer) states consideration (Ellenérték) is **auction clean price plus accrued interest** (felhalmozott kamattal növelt aukciós nettó árfolyam). WebKincstár MAK tables print dirty/gross price equals clean price plus accrued interest (bruttó árfolyam = nettó árfolyam + felhalmozott kamat); sell-side clean price (eladási nettó) lands in quote `ask`.
- The ktv host still stamped `par-plus-accrued-interest` and computed dirty cash as principal + engine accrued, so commercial buys systematically understated purchase whenever clean ≠ 100 (receipt witness: 2027/B on 2026-11-23, ask 100.93 → ~9 300 Ft gap). Accrued math was already faithful.
- ROADMAP §6n published asks for MAK-family tables but deferred SPA pricing models.

Decision
- **ktv only:** change `offeringPriceModel` to `clean-plus-accrued-interest`. Dirty purchase = `principal × purchasePricePct / 100 + deriveKtvAccruedInterestAmount(...)`.
- Add required commercial input `purchasePricePct` (clean price as % of face; same units as DKJ). Engine accrued stays the AI source — do **not** substitute quote `ai`.
- SPA autofill sets `purchasePricePct` from **`quote.ask` only** — sell-side clean price (eladási nettó). Do **not** fall back to `bid` (vételi). When ask is missing: soft-hint + Manual; never invent 100 from rules.
- Manual `purchasePricePct` covers auction-clearing overrides (ISSUE names auction clean price (aukciós nettó árfolyam); settle-dated composer source is published quotes).
- Leave pmap/bmap/fixmap/mapp/baba on par-plus-accrued. Do not change ADR 0051 chart marks (still clean **bid** exit).

Consequences
- Product YAML, examples, embedded `ktv-product-spec.js`, form/HTML, adapter, and market autofill must stay in sync (docs-first).
- Old saved ktv configs without `purchasePricePct` need user entry or market re-autofill on edit — do not silently default to 100 in calc.
- Sibling coupon hosts unchanged; DKJ remains discount `% of face` without accrued.
- Position-value / chart exit marks stay ADR 0051 clean bid (orthogonal to buy dirty).
