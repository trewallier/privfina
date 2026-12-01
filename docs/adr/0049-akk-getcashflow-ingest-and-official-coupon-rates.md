# 0049 — ÁKK getCashflow ingest (official rates + interestPayed)

Status: accepted

Date: 2026-11-30

Supersedes: ADR 0047 **in part** — official ÁKK `getCashflow` period rates **may** be written into `families/*/coupons/<id>.json`. BUBOR-derived (or quote-`ai` / WebKincstár-inferred) rates still **must never** be written. ADR 0047’s runtime BUBOR T−3 resolve remains the gap-fill for periods without a published cashflow rate.

Related: 0034, 0038, 0041, 0044, 0045, 0046, 0047, ROADMAP §6r

## Context

- ÁKK security pages call xpose3 `getCashflow&longName=<id>` on load. For FLOAT MÁK (e.g. 2027/B / `A270422B20`) the response includes every historical and currently fixed period **annual** rate (`interest`) plus HUF paid per face (`interestPayed`), principal legs, and payment dates — the same table shown on the Cashflow tab.
- Prior FLOAT research (`docs/dev-notes/ktv-float-coupon-sources-probe.md`) concluded no ingestible official FLOAT coupon feed after checking catalog / networkRates / offerings / retailInterest / WebKincstár / MNB BUBOR, and **missed `getCashflow`**. ADR 0047 therefore resolved period `ga` only from BUBOR + HU-VIBER at runtime and forbade writing any FLOAT rates into `families/ktv/coupons/`.
- Cross-check: BUBOR T−3 resolve reproduces ÁKK cashflow `interest` for all fixed 2027/B periods, but cashflow is the direct official schedule (including `interestPayed`) and works for closed series with no tip offering PDF.
- ADR 0034 keeps a tight **two-GET** catalog + networkRates budget; offering PDFs already use a separate ≤20/family/day queue (ADR 0041). Cashflow needs its own capped queue so tip series drain across runs without bursting ÁKK.

## Decision

- **Actions-only** ingest calls ÁKK `GET …/xpose3-dwh/data?query=getCashflow&longName=<seriesId>` (no browser → akk.hu).
- **Scope:** tip series from `AKK_SECURITY_TYPES` (`DKJ`, `PMÁP`, `BMÁP`, `KTV`) present in the **ÁKK catalog join** — one shared queue. Exclude ADR 0048 WebKincstár-origin invent stubs (`identitySource: webkincstar.allamkincstar.gov.hu`) so they do not consume the ≤20 budget until promoted to ÁKK identity.
- Persist queue state in `refs/cashflow-archive.json`. Each run syncs tip catalog series into the archive as `pending` when missing; drains **≤20** `pending` / `fetch_failed` GETs per run. Rank never-fetched discoveries first (stable by `seriesId`), then oldest failures by archive `failedAt` ascending (`seriesId` tie-break). Pre-existing tip backlog drains across subsequent daily runs.
- **v1 refresh:** `fetched` is terminal — no periodic re-fetch / digest refresh of already-fetched cashflows in this ADR. Content changes after first success wait for a later ADR/slice that defines stale policy.
- Publish `data/market/v2/families/{family}/cashflows/<id>.json` (schemaVersion 2) with cols `date`, `principal`, `interest`, `interestPayed`, `isInterest`, `isPrincipal` (compact row tuples). Source attribution `www.akk.hu` / `getCashflow`.
- When cashflow rows define non-null `interest`, **upsert** derived rate bands into `families/{family}/coupons/<id>.json` (`from` / `to` / `rate`). These are official ÁKK rates — not inventions. Precedence when cashflow defines rates: **getCashflow > offering PDF paymentRates > retailInterest / FIX catalog seed**. BUBOR T−3 remains runtime gap-fill for null / unfixed future periods and **must never** be persisted into coupons.
- Engine / SPA prefer published coupon rates (and may scale `interestPayed × principal/face` for HUF legs). Overlay BUBOR only onto **null** Rate % rows. When cashflow is present, SPA coupon-period Froms and `firstCouponDate` follow **getCashflow** dates (first `isInterest` pay), not offering `paymentDates` — offering PDFs may list anniversary turns ÁKK never paid (2027/B `2020-01-22`). Else use offering payment dates; do not invent anniversary calendars when either source exists.
- Out of scope for this ADR: `getAuctionSecurity`, `getOutstanding`, `getMarketMakers`.

## Consequences

- FLOAT MÁK historical / current fixed rates land in published coupons without inventing from BUBOR; digests grow only from official ÁKK cashflow.
- ADR 0047 gap-fill path stays for future unfixed turns and for series not yet drained by the ≤20 queue.
- FIX catalog seed and incomplete-PDF refresh skip series that already have cashflow-defined coupon rates.
- Ingest report exposes cashflow enqueue / fetch / fail / backlog counters. Soft-fail per series (`fetch_failed`, with `failedAt`) retries next run; does not block quote publish.
- Live tip cutover remains `workflow_dispatch` after merge (same posture as other market-data slices).

## Out of scope

- Auction / outstanding / market-maker ingest.
- Browser CORS to ÁKK.
- Writing BUBOR-derived rates into coupons.
- Changing ADR 0034’s two-GET quote budget (cashflow GETs are a separate capped queue).
