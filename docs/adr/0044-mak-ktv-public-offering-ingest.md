# 0044 — Magyar Államkötvény (MÁK) / KTV public-offering ingest

Status: accepted

Date: 2026-11-22

Supersedes: ADR 0041 in part — in-scope offering **family list** (six → seven families). Per-family PDF cap and busy-day budget further amended by ADR 0041 §6m follow-on (10 → 20; ≤70 → ≤140). Discovery / archive / soft-fail otherwise remain as in 0041. **Calendar path:** FLOAT quarterly fordulónap wording expansion is withdrawn by [ADR 0050](0050-official-coupon-calendars-pdf-table-or-getcashflow.md) (tables + getCashflow only).

Related: 0034, 0035, 0038, 0039, 0041, 0042, 0049, 0050, ROADMAP §6j / §6k / §6s

## Context

- Official product name is **Magyar Államkötvény (MÁK)**. Államkincstár product path uses `…/MAK`; ÁKK portal titles use MÁK.
- Machine identifiers differ: ÁKK `getPublicOfferings` label and allampapir `securityType` are **`KTV`**; published market folder is already **`families/ktv/`** (quotes/series). WebKincstár report `_20633_arfolyam_mak` is a multi-family price umbrella, not the product id.
- Államkincstár (`allamkincstar.gov.hu`) product / “nyilvános ajánlattételek, ismertetők” pages are a **human hub** that points to ÁKK documents — they do not host offering PDFs. Downloadable nyilvános ajánlattétel PDFs remain on `documents.akk.hu/public_offerings/<uuid>.pdf` (allampapir `/dokumentumok/` fallback), same as ADR 0041.
- ADR 0041 in-scope offering families were `dkj|pmap|bmap|fixmap|mapp|baba` only. Live probe: `label=KTV` returns ISSUE (and SWITCH) auction rows; listing `startPeriod`/`endPeriod` are null (no listing saleWindow — same as DKJ auctions today).
- MAK ISSUE PDFs print an explicit annual **date + rate** table (“A kamatfizetés évente a következő napokon és mértékkel történik”), including irregular first-period cash coupons. Existing FixMÁP/MÁPP/Babakötvény parsers do not cover that layout. Series may be FIX or FLOAT (`interestType`); Green (Zöld) MÁK shares the KTV label.
- Product YAML / commercial SPA for `ktv` remain ROADMAP §6j follow-on — **out of scope** for this ingest stack.

## Decision

- **Machine id stays `ktv`.** UI / docs display name is **Hungarian Government Bond (MÁK)** / Magyar Államkötvény. Do not invent a parallel `mak` family folder.
- Extend ADR 0041 offering capture to include **`ktv`** with ÁKK label **`KTV`** and fetch mode **`auction`** (`auctionStart` + `auctionType=ISSUE`, same posture as DKJ). Soft-fail isolation and ≤8 MiB body cap unchanged; quiet-day tip listing GETs become seven families. Per-family PDF cap follows ADR 0041 §6m (20).
- Do **not** synthesize `saleWindow` from `auctionDate` / settle date. Listing saleWindow stays null when `startPeriod`/`endPeriod` absent (DKJ precedent). PDF transcription still fills `paymentDates` / `dayCount` when recoverable.
- Extend the pure offering PDF text parser for MAK auction schedules (date list ± per-date rates). Prefer payment dates for the §6l contract. **FIX follow-on (implemented):** parallel `paymentRates` are transcribed into `families/ktv/coupons/<id>.json` when the series row exists (nullable-rate ADR 0038 shape; irregular first stub kept). **FLOAT follow-on (implemented):** rábocsátás layouts that name quarterly `fordulónap` / `Kamatfizetési napok` month-day sets expand `paymentDates` through maturity with all-null rates — still **never** invent FLOAT coupon files (ADR 0047). Day-count: use explicit Kamatszámítás when present; otherwise leave `dayCount` null (series default ACT/360 remains for quotes).
- FLOAT / Green series stay in `ktv` market data; do not invent coupon rates when the listing/`interestType` has none. Ismertető CMS scrape and allamkincstar HTML scraping stay out of scope (hub only).
- Vitest uses pre-extracted `pdftotext`-equivalent text fixtures — never commit raw PDFs.

## Consequences

- Daily ingest discovers KTV offerings into `families/ktv/offerings/<id>.json` + archive rows once this stack merges and `workflow_dispatch` refreshes `market-data`.
- Parser fixtures lock 2037/A-style (and Green 2051/G-style) annual date tables **and** 2036/B-style FLOAT quarterly turn expansion so §6m can reuse the same text API.
- FIX offering rates can populate `families/ktv/coupons/` for SPA coupon-period display; FLOAT calendars stay on `offerings.paymentDates` only. **Latest transcribed FIX offering upsert wins** over any prior retailInterest (or earlier offering) coupon file for that series id — retailInterest has no KTV place today, so this is the authoritative FIX rate source.
- **Coupon completeness follow-on:** when tip still has no defined FIX coupon rates, ingest may seed a single open-ended `coupons/<id>.json` band from ÁKK catalog / allampapir annual `coupon` (already fetched; no extra PDF GETs). Offering `paymentRates` transcription remains authoritative and replaces that seed when a PDF refresh lands.
- **Incomplete PDF refresh:** already-transcribed ISSUE UUIDs may re-enter the daily PDF queue into **leftover** slots under the existing ≤20/family/day cap when the published offering is still incomplete (missing `paymentDates`, or ktv FIX missing defined coupon rates). Unknowns always rank first; at most one refresh UUID per series per run. This is not `reparseParseFailed` and must not burst-redownload the archive.
- SPA / product composer for MÁK still waits on a later §6j stack; catalog picker must not list `ktv` until that stack lands.
- Quiet-day tip listing GETs: **7** (was 6). With §6m frontiers: up to **14** listing GETs. Busy-day worst-case PDF GETs: **≤140** (20 × 7; ADR 0041 §6m). Body cap 8 MiB unchanged.

## Out of scope

- Product YAML, engine primitives, commercial investment registry / UI.
- RetailInterest / kamatok coupon join for KTV (still has no KTV place); inventing FLOAT cash-flow rates into coupons. ÁKK catalog / allampapir annual `coupon` seed for FIX (when tip lacks defined rates) is in scope per Consequences above — distinct from kamatok join.
- Renaming published folder `ktv` → `mak`; ÖMÁK (`omak`) offerings; scraping allamkincstar.gov.hu for PDFs.
