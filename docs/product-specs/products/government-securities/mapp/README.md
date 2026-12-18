# Hungarian Government Security Plus / Magyar Állampapír Plusz (MÁP Plusz)

Hungarian retail government bond with a stepped fixed coupon. **Newer** offerings pay interest **annually**; **older** series pay **semi-annually**. Both cadences share `government-security.mapp.standard` via series-authored `couponFrequencyMonths` (12 or 6), including nyomdai MÁP Plusz under the same `mapp` family.

## Scope

This specification models MÁP Plusz from the ÁKK Ismertető / nyilvános ajánlattétel contract: effective published annual rates (not base+premium), ACT/ACT period-fraction accrued, irregular first-period `gp`, and intermediate **kamatjuttatás** (in-kind face) with HUF coupon only at maturity. Catalog status is **fully-spec-backed** on the commercial investment composer (ADR 0027 / 0038 / 0040 / ROADMAP §6j); commercially-usable composer bar was satisfied when the SPA host landed (omit-middle-rung catalog stamp, DKJ–FixMÁP precedent).

## Out of Scope

This iteration excludes:
- Series-level registry authorship (market-data ingest owns published series)
- Issuer early call
- Collateral-purpose transfer
- Tax or withholding treatment
- Fabricating year-partitioned coupon bands from kamatok min–max display rows alone (ADR 0053: ISSUE PDF **Éves kamat** ladder is the commercial coupon source of truth when transcribed; kamatok dual rows do not win over that ladder)

## Premature sale (ADR 0058)

Commercial composer may set an optional premature sell date. Settlement rolls to the next HU-VIBER business day when needed. Inside each post-kamatjuttatás **Kamatjuttatást Követő Vételi Időszak** (5 munkanap; Saturday-as-workday excluded), sale proceeds are **nettó 100%** (compounded face + accrued). Outside that window, dirty proceeds use published WebKincstár **bid** on the compounded face plus accrued.

## Worked Examples

The examples in this folder are executable acceptance criteria for the specification. If an example does not produce the expected outputs, the spec is not ready for implementation.

- `nominal-case` / `stepped-coupon-case` / `mid-period-after-coupon-case` — newer annual-pay shape aligned to 2031/M6 dates
- `semi-annual-legacy-case` — older semi-annual cadence (`couponFrequencyMonths: 6`)

Premature-sale nettó-100% vs outside-window dirty proceeds are locked by engine/adapter goldens (`tests/early-sale.test.ts`, `tests/commercial-investment-early-sale.test.ts`) rather than a YAML example in this folder — see ADR 0058 and the assumptions on `product.yaml`.
