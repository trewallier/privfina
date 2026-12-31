# 0062 — MNB Inflation Report published refs

Status: accepted

Date: 2026-12-31

Related: 0003, 0007, 0034, 0037, 0039, 0045, 0046, 0060, 0061, ROADMAP §5 / §6

## Context

- ADR 0061 added an engine inflation estimator that can mean-revert toward an MNB Inflation Report annual outlook, but the ingest job did not publish those reports. Callers had to inject outlook rows by hand.
- MNB publishes the quarterly *Inflációs jelentés* / Inflation Report on a hub page. Each issue page links a Hungarian report PDF, chapter “Ábrák és adatsorok” XLSX workbooks, and a baseline / fan-chart PDF. Chapter I includes the baseline summary table (`alappálya-baseline`), the inflation-forecast detail table (`t1-1`), the near-term monthly YoY path (`c1-2`), and the fan-chart quarterly path (`c1-3`).
- A model-database XLSM is also linked. It is a macro workbook of transformed national-account series, not the headline inflation outlook, and stays out of this slice.
- Existing MNB refs (BUBOR, settlement calendar) are not inflation outlooks. KSH `refs/inflation.json` remains the realized CPI history.
- Browser must not call mnb.hu. Raw PDFs / XLSX stay ephemeral. Poppler `pdftotext` is already on the ingest job (ADR 0039). SheetJS is already the spreadsheet dependency (ADR 0045).

## Decision

- In the same `market-data.yml` ingest job, discover the Inflation Report hub, then for up to the **four newest** listed issues fetch the issue page, chapter-I XLSX, and Hungarian report PDF.
- Publish compact JSON at `data/market/v2/refs/mnb-inflation-report.json`:
  - source id `mnb-inflation-report`
  - `reports[]` keyed by `YYYY-MM` issue id, newest last
  - each report: publication date, issue URL, source file URLs + sha256, extracted Hungarian report text, inflation target when the fan-chart sheet publishes it, annual baseline inflation / core / GDP rows (`actual` vs `forecast`), near-term monthly YoY **forecast** months only (not the KSH history printed on the same sheet), including the published lower bound and uncertainty-band width as `lowPct` / `highPct`, and quarterly fan-chart baseline YoY where the forecast range is present, including the outer 90% fan bounds as `lowPct` / `highPct` reconstructed from the published fan columns
  - `latestIssueId` points at the newest successfully normalized report
- Prefer chapter-I XLSX for numbers. Fan-chart PDF text is a fallback for the headline annual inflation / GDP table when the baseline sheet cannot be parsed. Do not invent missing years.
- Merge: append a new issue id; identical content skip; a changed transcription of the **same** issue replaces that issue (MNB can revise files in place). Digest excludes `generatedAt`.
- Soft-fail hub / issue / parse errors: keep the previous published file and continue quote ingest (same posture as offerings / WebKincstár). A successful normalize with zero reports is also a soft-fail when a previous file exists.
- Engine helper `mnbOutlookFromPublishedInflationReport` maps the latest report’s **forecast** annual inflation rows (and target) onto the ADR 0061 injected outlook shape. Frontend wiring stays out of scope.
- Do not commit raw PDFs, XLSX, or the model-database XLSM. Do not treat BUBOR as an inflation forecast. Do not overwrite KSH `refs/inflation.json` with MNB reprints of history.

## Consequences

- The estimator can use a published MNB outlook without scraping. Live tip publish remains a post-merge `workflow_dispatch` cutover, same as other refs.
- Report text is informational republish, may lag the official PDF, and is not investment advice.
- SPA loader for this ref is ADR 0062.

## Out of scope

- English report PDF (Hungarian is the authoritative issue text).
- Model-database XLSM.
- Chart / composer UI (ADR 0062).
- Changing KSH inflation ingest or ADR 0055 overlay math.
