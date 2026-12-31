# 0063 — SPA inflation estimator UI

Status: accepted

Date: 2026-12-31

Related: 0017, 0037, 0052, 0055, 0060, 0061, 0062, ROADMAP §5

## Context

- ADR 0061 added the TypeScript inflation estimator. ADR 0062 publishes the MNB Inflation Report outlook, including forecast ranges. The SPA did not yet load those refs or expose the estimator.
- Chart overlays (ADR 0052 / 0055) rebase cash-flow totals. They are not a YoY inflation chart.
- The browser must not call ksh.hu or mnb.hu. Published JSON is fetched same-origin from the Pages `data/market/v2/` tree.

## Decision

- Add one global inflation-algorithm selector below the JSON backup controls. Options are `locf`, `damped-holt`, `mean-reversion`, and `horizon-blend`. Default is `horizon-blend`. The choice is a device-local preference, not part of the export envelope.
- Every SPA surface that reads the inflation estimate uses that selected algorithm. Changing the selector refreshes those surfaces.
- Add a YoY inflation chart below the cumulative total-amount chart. Reuse the existing chart renderer and the same start and end dates as that chart. Series:
  - published KSH YoY, solid
  - selected-model estimate, dashed
  - latest published MNB forecast baseline, solid, different colour
  - published MNB range bounds, different colour
- Give the YoY chart its own legend that labels KSH, the dashed estimate, the MNB forecast, and the range bounds. Keep x-axis date labels from overlapping when the selected window is short.
- Estimate math stays in `src/finance_engine/`. The SPA maps published KSH YoY and `mnbOutlookFromPublishedInflationReport` into `estimateInflationSeries`.
- Inflation-linked yearly-rate inputs stay manual. The form shows the global model’s calendar-year averages and fills the inputs only when the user applies them.
- Missing or invalid published refs soft-fail. The cumulative cash-flow chart and ADR 0055 overlay policy stay unchanged.

## Consequences

- SPA loader gains `loadMnbInflationReport`.
- Tests cover range publication, chart series mapping, selector persistence, and an e2e selector/chart smoke.
- Live `market-data` tip publish of range fields remains a post-merge ingest cutover. Until then the chart can plot MNB baseline rows that lack ranges.

## Out of scope

- Changing inflation-linked cash-flow math without an explicit user apply.
- Replacing ADR 0055 overlay LOCF with the estimator.
- Live browser fetches of official inflation hosts.
