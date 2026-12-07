# 0050 — Official coupon calendars (PDF table or getCashflow only)

Status: accepted

Date: 2026-12-01

Supersedes: ADR 0041 / 0044 **in part** — wording→anniversary expansion of offering PDF prose (“minden év …”) is **no longer** an allowed path to published `paymentDates`. Extends ADR 0049 — ÁKK `getCashflow` may **persist** coupon payment calendars onto `offerings/<id>.json` (not SPA-only overlay).

Related: 0034, 0038, 0041, 0044, 0047, 0049, ROADMAP §6s / §6k / §6r

## Context

- Tip `families/*/offerings/<id>.json` stored `paymentDates` from the offering PDF parser fallback chain. Two steps **synthesized** calendars from recurring wording rather than printed tables:
  - FLOAT MÁK rábocsátás: “kamatperiódus fordulónapja … minden év január 22., április 22. …” expanded every turn after issue (2027/B invents `2020-01-22` though getCashflow’s first interest pay is `2020-04-22`).
  - Babakötvény: “A kamat fizetése … minden év …” annual expansion.
- Official ÁKK security-page cashflow (`getCashflow`, ADR 0049) and true PDF **tables** / explicit date lists are authoritative. Runtime anniversary invent (SPA `deriveFirstCouponDate`, FLOAT maturity-back turns) remains gap-fill only and must never be written to tip offerings/coupons.
- Speculated tip calendars are sticky: listing merge preserves prior `paymentDates`, so a parser fix alone does not scrub live tip without an explicit cutover.

## Decision

- **Allowed published coupon calendars**
  1. PDF **table / explicit date-list** extractors: FixMÁP/PMÁP kamatfizetés lists, MÁK annual date±rate tables, MÁPP Kamatteljesítés tables.
  2. ÁKK xpose **`getCashflow`** interest (and principal repayment) event dates.
- **Forbidden as published sources:** wording→anniversary expansion of fordulónap / “minden év …” prose; BUBOR- or quote-inferred calendars.
- **Provenance:** optional additive `paymentDatesSource: 'pdf-table' | 'getCashflow'` on offering JSON (schemaVersion 2). Omit when calendar empty. Precedence when both exist: **getCashflow > pdf-table**.
- **Ingest:** table parse success stamps `pdf-table`. After cashflow publish, upsert `paymentDates` onto **existing** tip offerings from cashflow interest dates and stamp `getCashflow` (do **not** invent offering stubs when tip offering is absent — SPA still overlays cashflow). Engine/SPA anniversary invent stays runtime-only.
- **Cutover:** env / CLI `MARKET_INVALIDATE_WORDING_CALENDARS=1` / `--invalidate-wording-calendars` clears tip offering calendars that lack a known `paymentDatesSource`; same run restores from cashflow where drained; incomplete PDF refresh re-fills table-capable series under the existing ≤20/family cap. The Actions `workflow_dispatch` checkbox was retired after the first successful scrub; keep the CLI/env escape hatch for rare re-scrubs only.
- Families without getCashflow today (`baba` / `fixmap` / `mapp`) may have empty published calendars until a table parse or a later ADR extends cashflow — soft-hint, not wording invent.

## Consequences

- FLOAT rábocsátás / baba wording-only PDFs no longer populate tip `paymentDates`.
- 2027/B and peers take calendars from getCashflow once fetched; SPA continues to prefer cashflow dates when present.
- Incomplete offering refresh sees cleared calendars as incomplete and may re-download transcribed ISSUEs for table re-parse.
- Extending getCashflow to `baba` / FixMÁP / MÁP+ is a follow-on, not required to land this ADR.

## Cutover runbook

1. Merge the §6s gh-stack to `master`.
2. Run market-data ingest once with `MARKET_INVALIDATE_WORDING_CALENDARS=1` (or `--invalidate-wording-calendars`) — historically via `workflow_dispatch` checkbox; that Actions input is now retired.
3. Confirm Actions step summary: `wording calendars cleared` / `cashflow calendars restored` counters when non-zero (primary scrub/restore signal).
4. Verify tip calendars on a FLOAT series that **has** both tip offering + cashflow: no invented wording turns (e.g. no `2020-01-22`); `paymentDatesSource: 'getCashflow'`; first interest date matches cashflow. Closed 2027/B (`A270422B20`) historically has **no** tip offering — do not expect `offerings/A270422B20.json` to appear; instead confirm `families/ktv/cashflows/A270422B20.json` first `isInterest` is `2020-04-22` and SPA autofill uses that (no invented `2020-01-22`).
5. Spot-check FIX 2037/A still `pdf-table`; baba may lack calendars (expected).
6. Let cashflow ≤20/day and incomplete PDF refresh drain remaining gaps.
7. Do not set `MARKET_INVALIDATE_WORDING_CALENDARS` on routine schedules after the first successful scrub.

### Rare re-scrub after Actions dispatch retirement

Production ingest is Actions-only (`market-data.yml`). The dispatch checkbox no longer exists. For an exceptional re-scrub:

1. **Preferred:** temporary one-line env on the ingest step — set `MARKET_INVALIDATE_WORDING_CALENDARS: '1'` in `.github/workflows/market-data.yml` for a single `workflow_dispatch`, merge/revert (or amend on a short-lived branch), run Market data ingest, then remove the env again. Do not leave it on the schedule path.
2. **Local/tools:** `npm run market-data:ingest -- --root … --previous-root … --invalidate-wording-calendars` (or `ci-ingest` with the same flag / env) against a tools checkout + `market-data` baseline tip; push still goes through the App-token push job only when using Actions artifact flow — local dry-runs do not update the live tip unless an operator deliberately commits with the App.

## Out of scope

- Extending the getCashflow family list.
- Re-downloading every historical PDF on day one.
- Changing ADR 0034 quote budget or cashflow ≤20/run cap.
