# Product Specification Schema v2

Active validation contract for product specs and worked examples (`specVersion: v2alpha1` baseline; `v2alpha2` for ADR 0038 government-security breaking inputs; `v2alpha3` for PMÁP/BMÁP drop of optional `startDate`; `v2alpha4` for ADR 0059 optional `secondaryMarket` on government securities).

## v2alpha4 — `secondaryMarket` (ADR 0059)

Optional product-level object holding the **family rules** for investor secondary sale:

- `transferable` (required boolean) — `false` for non-transferable instruments (Babakötvény).
- `prematureSale` (optional) — `priceModel` (`clean-bid` | `dirty-bid-plus-accrued` | `mapp-window-or-dirty-bid`), `settleCalendarId` (`HU-VIBER`), `partialFaceAllowed`.
- `netParWindow` (optional, MÁPP) — `businessDays` (integer) and `anchor: kamatjuttatas`.

`additionalProperties: false` everywhere. Do **not** author `lots[]`, `sales[]`, or offering-position balance in product YAML; those are engine interfaces and persistence (buy/sell legs). Worked examples stamp the same `specVersion` as their product.

See ADR 0020 for why v2 was introduced and what remains deferred (full consolidation of legacy government-security top-level pricing fields into `pricing` only). ADR 0028 extends v2 with `family: home-savings` and `engine.instrumentType: home-savings` (plus `account-opening` / `account-management` fee types) without a schema major.

Schema v1 under `../v1/` is frozen and must not gain new loan/mortgage/home-savings constructs.
