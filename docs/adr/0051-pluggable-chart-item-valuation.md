# 0051 — Pluggable chart item valuation (position-value series)

Status: accepted

Date: 2026-12-03

Related: 0015, 0017, 0039, 0042, ROADMAP §5g Feature B

## Context

- ROADMAP §5g Feature A shipped named multi-series chart chrome (eye toggles, shared point rows). Feature B adds a **position-value** series that is not the signed cash-flow running total.
- Product intent (alterable later): per included item at day `d`, start from that item’s cash-flow total through `d`; when an exit is modeled, subtract known exit cost, add investment capital regained, subtract loan remaining capital; unknown-exit items (e.g. home-savings early sell still out of scope) stay on cash-flow total only.
- WebKincstár sell/`bid` marks and loan prepayment fees must not invent missing market or fee data. Browser must not call official market hosts (published JSON only).
- Formula ownership stays in TypeScript (`src/finance_engine/`, ADR 0017). Core generators must not grow `if (productCode === …)` branches (ADR 0015).

## Decision

- Introduce a **pluggable item-valuation policy** for chart position series (named extension point, e.g. `ItemValuationPolicy`), not frozen product math in ADR forever.
- **v1 default policy** (implemented in the engine; swappable):
  1. Contribution starts as signed cash-flow total of the item’s flows with `date ≤ d`.
  2. **Loan** (while remaining principal &gt; 0): subtract `remainingPrincipalAsOf(d)`; if product fee metadata supplies an evaluable `prepayment` / `on-event` fee (`value` + `unit`), also subtract that fee on **remaining** (honor `maxAmount`); else fee = 0.
  3. **Commercial investment** with persisted market identity + quotes: if a quote exists with settle `d' ≤ d` and finite **`bid`**, add capital regained = face/notional × `bid` / 100 (v1: clean % of face; do not use ask; do not invent bids; do not use absolute-nearest lookup that can pick a future day). Missing bid → no capital-regained mark. Do not mark after maturity / after terminal redemption already appears in cash flows.
  4. **Generic investment / home-savings / salary / subscription / one-time / recurring / no series link:** contribution = cash-flow total only.
  5. Portfolio `positionValue(d)` = sum of item contributions over included items.
- Engine APIs stay free of network I/O: the browser **injects** investment mark HUF (or null) from published quote files.
- Chart adapter (`public/` viz host) registers the position-value series beside total amount; include/exclude of configured flows still gates which items enter valuation.
- Total-amount series meaning is unchanged.

## Consequences

- Feature B needs engine helpers (`remainingPrincipalAsOf`, evaluable on-event prepayment fee, `buildPositionValueSeries`) plus SPA persistence of commercial `marketSeriesId` / `marketFamily` and an as-of≤ bid quote picker.
- Later policy changes (exact-day-only marks, dirty price + `ai`, alternate exit bases) swap the policy implementation without rewriting chart chrome.
- Full loan early-repayment product journeys and home-savings early-sell math remain out of scope (ROADMAP §5g).

## Out of scope

- Inflation / BUBOR constant-currency overlays (Feature C).
- Inventing missing WK prices; using ask as the sell mark.
- Changing export schema solely for opaque instrument `config` market identity fields (stamp on existing free-form config).
