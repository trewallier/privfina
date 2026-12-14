# 0052 — Pluggable constant-currency rebase (chart overlays)

Status: accepted

Date: 2026-12-04

Related: 0015, 0017, 0037, 0045, 0051, ROADMAP §5g Feature C

## Context

- ROADMAP §5g Feature A shipped named multi-series chart chrome; Feature B (ADR 0051) added position-value. Feature C adds **inflation** and **BUBOR** overlays that are not new cash-flow math — they rebase the existing **total-amount** series to a shared reference date **T**.
- Published KSH inflation (`refs/inflation.json`, ADR 0037) is `pct_change` only (no absolute CPI level). Published MNB BUBOR (`refs/bubor.json`, ADR 0045) is sparse tenor fixings in percent.
- Missing observations must **end** overlay curves (no invent/extrapolate). Browser must not call official hosts. Formula ownership stays in TypeScript (`src/finance_engine/`, ADR 0017).

## Decision

- Introduce a **pluggable constant-currency rebase policy** for chart overlays (named extension point, e.g. `ConstantCurrencyRebasePolicy`), not frozen product math in ADR forever.
- **v1 shared formula** (engine; swappable):

  \[
  \mathrm{rebased}(d) = \mathrm{totalAmount}(d) \times \frac{I(T)}{I(d)}
  \]

  At \(d = T\), rebased equals nominal. When \(I(T)\) cannot be formed, the overlay is empty. Days before the first formable \(I(d)\) are omitted (leading coverage holes do not wipe later days). After the first emitted point, a missing \(I(d)\) ends that overlay at the last good day (suffix truncation; no invent/extrapolate).

- **Inflation index (v1):** reconstruct a chain from published `series.mom` (`pct`): \(I_m = I_{m-1}\times(1+\mathrm{mom}_m/100)\), arbitrary positive base at the first available mom month. Map chart day `d` to calendar month `YYYY-MM` (step within the month). Truncate when any mom needed for months of `T` or `d` is missing. No ingest/schema change to `inflation.json`.
- **BUBOR factor (v1):** for a user-selected published tenor, build accumulation with **LOCF** of the last fixing on or before each day, compounded **ACT/360** daily: \(A_{t+1}=A_t\times(1+r_{\mathrm{LOCF}}(t)/100\times 1/360)\). If the requested path start is before the first fixing, snap accumulation start to that first in-window fixing (still no inventing rates before it). Tenor picker lists **all** published `tenors`; default session tenor **`3M`**.
- **Shared T:** one viz chrome date control for both overlays; session-only (not localStorage). Default `T` = first cumulative-series date.
- Engine APIs stay free of network I/O: the browser **injects** mom rows and BUBOR fixings from published JSON (`loadInflation` / existing `loadBubor`).
- Overlays rebase **total-amount only** (not position-value) in v1. Soft-fail missing refs without breaking total/position series.
- Total-amount and position-value series meanings are unchanged.

## Consequences

- Feature C needs engine helpers (mom-chain CPI, BUBOR LOCF ACT/360 accumulation, `buildRebasedSeries`) plus SPA `loadInflation`, shared T + tenor chrome, and two named chart series with existing CSS tokens (`seriesInflation` / `seriesBubor`).
- Later policy changes (absolute CPI levels in publish, alternate day-count, rebase of position-value) swap the policy implementation without rewriting chart chrome.
- NPV / arbitrary discount UI remains §5c (out of scope here).

## Out of scope

- Extending `inflation.json` with absolute CPI levels (ingest).
- Rebasing the position-value series.
- Persisting T / tenor / eye toggles.
- Inventing missing mom months or BUBOR fixings; contacting official hosts from the browser.
- Changing total-amount semantics.
