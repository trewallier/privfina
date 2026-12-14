# 0055 — Constant-currency tip LOCF + dashed projected chart tails

Status: accepted

Date: 2026-12-14

Supersedes: the “missing observations must **end** overlay curves (no invent/extrapolate)” truncation rule of [ADR 0052](0052-pluggable-constant-currency-rebase.md) for chart windows that extend past the newest published observation. ADR 0052’s shared rebase formula \(\mathrm{total}(d)\times I(T)/I(d)\), pluggable policy surface, shared **T**, BUBOR LOCF ACT/360 accumulation *within* published fixings, engine-first ownership, soft-fail missing refs, and “overlays rebase total-amount only / meanings unchanged” remain in force.

Related: 0017, 0037, 0045, 0051, 0052, ROADMAP §5g Feature C

## Context

- ADR 0052 shipped Feature C overlays that **suffix-truncate** when CPI mom / BUBOR observations needed for a day are missing. Chart cash-flow windows often run years past the last published tip, so BUBOR LOCF already continued through the window while inflation truncated — an asymmetry users noticed.
- ADR 0052 is merged on `master` and must not have its accepted decision text rewritten. This ADR records the later change of mind.

## Decision

- **Tip LOCF past newest published observation:** when the contiguous published mom chain tip is also the newest published mom overall, extend the CPI index into the chart window by carrying that tip mom % (rate LOCF). BUBOR keeps LOCF ACT/360 through the chart window from published fixings. Historical mom calendar gaps still leave a **coverage hole** (no invent inside the hole; orphan later published months after a gap are not joined and do not unlock tip LOCF into the hole).
- **Observation frontier:** each overlay exposes `lastObservationDate` (inflation: last calendar day of the contiguous tip month when that tip is newest published; BUBOR: last fixing on or before the accumulation window end). Points after the frontier are **projected**.
- **Chart presentation:** keep the same named series ids (`inflationRebased` / `buborRebased`, one eye toggle each). Render the projected tail with a dashed stroke on the same series (not separate projected series). Pin frontier days through chart downsampling so the solid/dashed join stays continuous.
- Still forbidden: inventing rates before the first observation; inventing inside historical mom gaps; contacting official hosts from the browser; absolute CPI levels in publish; separate projected series ids.

## Consequences

- Engine helpers add tip mom LOCF (gated on contiguous tip ≡ newest published), frontiers, and adapter/`renderChart` dashed path split; docs/spec/ROADMAP §5g cite this ADR for projection+dash behavior while ADR 0052 remains the rebase-policy foundation.
- Do not edit ADR 0052’s accepted decision text on `master`; cite this ADR for the superseded truncation rule.

## Out of scope

- Absolute CPI levels in `inflation.json`.
- Rebasing position-value.
- Persisting T / tenor / eye / dash prefs.
- Forecasting models beyond tip LOCF.
