# 0053 — MÁP Plusz ISSUE PDF Éves kamat → coupons

Status: accepted

Date: 2026-12-04

Supersedes: none (extends [ADR 0044](0044-mak-ktv-public-offering-ingest.md) coupon upsert beyond `ktv`; aligns with [ADR 0049](0049-akk-getcashflow-ingest-and-official-coupon-rates.md) / [ADR 0050](0050-official-coupon-calendars-pdf-table-or-getcashflow.md) precedence)

Related: 0038, 0041, 0044, 0049, 0050, ROADMAP accurate coupon-table rates / §6k

## Context

- MÁP Plusz ISSUE PDFs print a Kamatteljesítési napok table with period start/end, payment date, **Éves kamat (p.a.)**, and tényleges kamat. That ladder is the authoritative stepped coupon schedule.
- Ingest previously extracted **payment dates only** from that table. Coupon files came from retailInterest kamatok min–max strings as dual open-ended same-`from` rows (e.g. 5% and 6% on the sale window), which SPA multi-band merge cannot overlay onto the payment calendar.
- MÁK FIX already upserts offering PDF `paymentRates` into `families/ktv/coupons/` (ADR 0044). MÁPP needs the same authority for stepped annual rates, with period-start band anchors (not payment-date-as-band-start pairing used for flat MÁK FIX).

## Decision

- Extend the offering PDF text parser so MÁPP Kamatteljesítés table rows emit parallel `paymentDates` + `paymentRates` (**Éves kamat** only — never tényleges) and period-start dates for coupon banding.
- When a MÁPP ISSUE parse yields defined annual rates, upsert `families/mapp/coupons/<id>.json` as closed bands `[periodFrom, paymentDate − 1, annualRate]` (one row per table period).
- Precedence for `mapp` coupons: **offering PDF ladder > retailInterest kamatok** (getCashflow is not a mapp family today; if it later is, ADR 0049 cashflow rates still win).
- Incomplete PDF leftover-slot refresh treats `mapp` as incomplete when coupons still look like kamatok dual open-ended same-`from` rows (or lack any closed band), even when `paymentDates` already exist — so tip ISSUES re-parse and rewrite ladders without a burst job.

## Consequences

- Commercial Coupon periods tables for MÁP Plusz fill Rate % from the ISSUE ladder after market-data republish.
- Kamatok min–max dual rows remain an ingest intermediate for `offered` / current period hints but no longer win over a transcribed PDF ladder **within a merge that also upserts the PDF ladder**. Across days, `applyRetailInterestJoin` may replace the coupons map when retailInterest content/`asOf` changes; the PDF ladder then returns only if the same run re-upserts or leftover-slot refresh re-parses (≤20/family). Operators should treat post-merge republish + drain as required after retailInterest churn — not same-day invent.
- Parser fixtures lock Éves kamat extraction; SPA autofill merge tests lock period-aligned overlay.
- Does not invent future PMÁP/BMÁP reset rates (separate SPA closed-window rule for reset-linked families).
