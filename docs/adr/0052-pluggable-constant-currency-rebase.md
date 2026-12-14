# 0052 — Pluggable constant-currency rebase (chart overlays)

Status: accepted

Date: 2026-12-04

Amended: 2026-12-14 (LOCF tip projection + dashed chart frontier)

Related: 0015, 0017, 0037, 0045, 0051, ROADMAP §5g Feature C

## Context

- ROADMAP §5g Feature A shipped named multi-series chart chrome; Feature B (ADR 0051) added position-value. Feature C adds **inflation** and **BUBOR** overlays that are not new cash-flow math — they rebase the existing **total-amount** series to a shared reference date **T**.
- Published KSH inflation (`refs/inflation.json`, ADR 0037) is `pct_change` only (no absolute CPI level). Published MNB BUBOR (`refs/bubor.json`, ADR 0045) is sparse tenor fixings in percent.
- Chart cash-flow windows often extend past the last published observation. Overlays must still be formable from **available data + LOCF past the newest published tip**, but the chart must show that the tail is projected (dashed stroke), not a new forecast series.
- Browser must not call official hosts. Formula ownership stays in TypeScript (`src/finance_engine/`, ADR 0017).

## Decision

- Introduce a **pluggable constant-currency rebase policy** for chart overlays (named extension point, e.g. `ConstantCurrencyRebasePolicy`), not frozen product math in ADR forever.
- **v1 shared formula** (engine; swappable):

  \[
  \mathrm{rebased}(d) = \mathrm{totalAmount}(d) \times \frac{I(T)}{I(d)}
  \]

  At \(d = T\), rebased equals nominal. When \(I(T)\) cannot be formed, the overlay is empty. Days before the first formable \(I(d)\) are omitted (leading coverage holes do not wipe later days). After the first emitted point, a missing \(I(d)\) ends that overlay (suffix truncation).

- **Inflation index (v1):** reconstruct a contiguous chain from published `series.mom` (`pct`): \(I_m = I_{m-1}\times(1+\mathrm{mom}_m/100)\), arbitrary positive base at the first available mom month. A calendar gap in published mom rows **ends** that contiguous chain and leaves a **coverage hole** (do not invent months inside the hole; later published months after the hole are not joined onto the earlier chain). **Tip LOCF** applies only when the contiguous chain tip is also the **newest published** mom overall: project further months needed for the chart window by carrying that tip mom % — \(I_m = I_{m-1}\times(1+\mathrm{mom}_{\mathrm{tip}}/100)\). Map chart day `d` to calendar month `YYYY-MM` (step within the month). No ingest/schema change to `inflation.json`.
- **BUBOR factor (v1):** for a user-selected published tenor, build accumulation with **LOCF** of the last fixing on or before each day, compounded **ACT/360** daily: \(A_{t+1}=A_t\times(1+r_{\mathrm{LOCF}}(t)/100\times 1/360)\). If the requested path start is before the first fixing, snap accumulation start to that first in-window fixing (still no inventing rates before it). Tenor picker lists **all** published `tenors`; default session tenor **`3M`**.
- **Observation frontier:** engine/adapter expose `lastObservationDate` per overlay — the last ISO day that still has a **published** observation (inflation: last calendar day of the contiguous mom-chain tip when that tip is the newest published mom; BUBOR: last fixing date on or before the accumulation window end). Points with `date > lastObservationDate` are still emitted when tip LOCF can form \(I(d)\); they are **projected**.
- **Chart presentation:** keep the same named series ids (`inflationRebased` / `buborRebased`, one eye toggle each). Render the projected tail with a **dashed** stroke (same color); do **not** register separate projected series. Solid through the frontier day; dashed after. Pin frontier days through chart downsampling so the solid/dashed join stays continuous. The dash is cosmetic confidence marking; frontier metadata is part of the rebase contract.
- Still forbidden: inventing rates **before** the first observation; inventing **inside** historical mom calendar gaps; contacting official hosts from the browser; absolute CPI levels in publish (out of scope).
- **Shared T:** one viz chrome date control for both overlays; session-only (not localStorage). Default `T` = first cumulative-series date.
- Engine APIs stay free of network I/O: the browser **injects** mom rows and BUBOR fixings from published JSON (`loadInflation` / existing `loadBubor`).
- Overlays rebase **total-amount only** (not position-value) in v1. Soft-fail missing refs without breaking total/position series.
- Total-amount and position-value series meanings are unchanged.

## Consequences

- Feature C needs engine helpers (mom-chain CPI + tip mom LOCF past newest published tip only, BUBOR LOCF ACT/360 accumulation, frontiers, `buildRebasedSeries`) plus SPA `loadInflation`, shared T + tenor chrome, two named chart series with existing CSS tokens (`seriesInflation` / `seriesBubor`), and `renderChart` solid/dashed path split at the frontier.
- Later policy changes (absolute CPI levels in publish, alternate day-count, rebase of position-value, non-LOCF forecasts) swap the policy implementation without rewriting chart chrome.
- NPV / arbitrary discount UI remains §5c (out of scope here).

## Out of scope

- Extending `inflation.json` with absolute CPI levels (ingest).
- Rebasing the position-value series.
- Persisting T / tenor / eye toggles / dash prefs.
- Separate projected series ids / legend entries.
- Forecasting models beyond tip LOCF (curves, seasonal CPI, etc.).
- Contacting official hosts from the browser.
- Changing total-amount semantics.
