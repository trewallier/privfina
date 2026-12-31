# 0061 — Engine inflation estimator (KSH CPI + optional MNB outlook)

Status: accepted

Date: 2026-12-31

Related: 0017 (calculation surface), 0037 (KSH inflation refs), 0052 / 0055 (chart constant-currency overlays; tip LOCF), ROADMAP §5

## Context

- ROADMAP §5 still needs analytics that look past the last published CPI month. Chart overlays (ADR 0052 / 0055) reconstruct a CPI chain from published `series.mom` and, past the tip, carry the last mom % (LOCF). That projection is a chart policy, not a forecasting module.
- Published KSH refs (`refs/inflation.json`, ADR 0037) already give monthly YoY, MoM, YTD series, and derived `annualAverage`. ADR 0062 publishes the quarterly MNB Inflation Report outlook as `refs/mnb-inflation-report.json`. This estimator still accepts that outlook as injected rows.
- Existing MNB published refs are BUBOR fixings (`refs/bubor.json`, ADR 0045) and the HU-VIBER settlement calendar (`refs/settlement-calendar.json`, ADR 0046). Neither is an inflation outlook.
- Inflation-forecasting literature (Faust & Wright 2013; central-bank suites such as SNB / OeNB / CBI) treats a random-walk / AR(1) as the benchmark that richer models must beat, prefers univariate dynamics at short horizons, and mean-reverts toward a long-run anchor (survey, inflation target, or official outlook) at medium and long horizons. Judgmental / official paths often beat purely statistical models once that anchor is available.
- New calculation math belongs in TypeScript (`src/finance_engine/`, ADR 0017). Frontend wiring is out of scope for this slice. Browser must not call ksh.hu or mnb.hu.

## Decision

- Add a reusable **inflation estimator** primitive under `src/finance_engine/inflation/`. Callers inject published KSH rows (same tuple shape as `refs/inflation.json`). The engine performs no network I/O and invents no observations.
- Forecast **monthly year-on-year CPI %** as the native grain (matches KSH `series.yoy` and MNB Inflation Report headline tables). Then resample to **month**, **ISO week**, or **calendar day**. Week and day series hold the month’s YoY (CPI is not published daily); they are not interpolated intra-month.
- Timeframe is either **until** an inclusive end date or a **span** of whole years and/or months after the last contiguous published YoY month. The returned series is the estimated future path only (history stays in the published refs).
- Algorithms (named, selectable):
  - `locf` — random-walk benchmark: last published YoY carried forward. Preferred for a one- to three-month nowcast window.
  - `damped-holt` — Holt linear trend with damping on the YoY series. Short-to-medium univariate dynamics without a stats-library ARIMA fit.
  - `mean-reversion` — Faust–Wright style AR(1) gap toward a long-run anchor. The gap is measured against the current month’s anchor and carried forward; a new calendar year’s MNB average changes the anchor without adding the previous year’s gap onto the new average. Rho is estimated from historical YoY versus its trailing mean, not versus future outlook years.
  - `horizon-blend` (**default**) — short horizon (`h ≤ 3`) uses damped Holt; medium (`4…18`) linearly blends Holt with mean reversion; long (`h > 18`) is mean reversion. This matches the literature’s horizon split.
- Long-run anchor for mean reversion:
  - When the caller injects an MNB Inflation Report annual outlook (`[{ year, inflationPct }, …]` plus optional `targetPct`), each future month uses that calendar year’s published average (after the last outlook year, the last outlook year or `targetPct`).
  - When no MNB outlook is injected, the anchor is the latest KSH `annualAverage`, else the trailing mean of the contiguous YoY window (up to 24 months). Do **not** hard-code live MNB PDF numbers into the engine or git.
- MNB Inflation Report PDF ingest is ADR 0062. This estimator does not fetch those files. `mnbOutlookUsed` is false unless caller-supplied or mapped outlook rows are present. Existing BUBOR / settlement refs are not treated as inflation forecasts.
- Chart overlay policy (ADR 0055 tip mom LOCF) is unchanged. This estimator does not replace overlay projection.

## Consequences

- Engine exports `estimateInflationSeries` plus types from `instruments.ts`, `engine.ts`, and the browser-safe `browser.ts` surface.
- Tests lock granularity, timeframe, each algorithm, the default horizon blend, KSH-only vs injected-MNB anchors, and fail-closed empty / gapped history.
- ADR 0062 publishes MNB report outlook JSON; the estimator accepts that injected shape, including rows mapped from the published file.
- SPA consumers are ADR 0063. Inflation-linked product autofill and §5 liquidity projections remain later slices.

## Out of scope

- SPA / chart UI for estimated series (ADR 0063).
- Scraping or ingesting MNB Inflation Report PDFs (ADR 0062).
- Changing `refs/inflation.json` schema or ADR 0055 overlay math.
- Structural / Phillips-curve / VAR models (need activity and wage series not published in this repo).
- Product YAML changes: this is a reusable primitive, not a catalog product.
