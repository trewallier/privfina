# Inflation estimator — forecast methods

Date: 2026-12-31  
Related: ADR 0061, ROADMAP §5, `src/finance_engine/inflation/`

This note records the method choice for the engine inflation estimator. It is not a product spec.

## Data actually available in this repo

- **KSH STADAT ara0040** published as `refs/inflation.json` (ADR 0037): monthly `yoy` / `mom` / `ytdFromDec` / `ytdYoy` and derived `annualAverage`. This is the realized CPI history the estimator consumes.
- **MNB Inflation Report** outlook is published as `refs/mnb-inflation-report.json` (ADR 0062) from the chapter-I XLSX and Hungarian report PDF. Until a live tip cutover, callers may still inject outlook rows.
- Existing **MNB** refs are BUBOR fixings (ADR 0045) and the HU-VIBER settlement calendar (ADR 0046). Neither is an inflation outlook. They are not used as CPI forecasts.

Until a live tip cutover publishes `refs/mnb-inflation-report.json`, the estimator runs KSH-only unless a caller injects outlook tuples.

## Best-practice findings

Inflation is hard to forecast. Faust & Wright (2013, *Handbook of Economic Forecasting*) find that simple benchmarks — random walk and a fixed AR(1) gap toward a long-run trend — are rarely beaten by richer models, and that judgmental / survey (or official) paths win once a long-run anchor is available. Central-bank suites (SNB ARIMA, OeNB VAR vs ARIMA, Central Bank of Ireland toolkit) give univariate models more weight at short horizons and structural or official paths more weight at the policy horizon. Damped Holt / exponential smoothing is a standard univariate alternative when a full ARIMA identification is not warranted.

Disaggregated CPI, Phillips curves, and VARs need component weights, activity, and wage series that this repo does not publish. They are out of scope.

## Algorithms chosen

| Method | Role | Horizon fit |
| --- | --- | --- |
| `locf` | Random-walk benchmark: last YoY carried forward | Days to ~3 months |
| `damped-holt` | Damped Holt trend on monthly YoY | Short to medium |
| `mean-reversion` | AR(1) gap toward long-run anchor (MNB year outlook if injected, else KSH annual / trailing YoY) | Medium to long |
| `horizon-blend` (default) | Holt for h≤3; blend through h=18; mean reversion after | Mixed windows |

Week and day outputs resample the monthly YoY path. CPI is a monthly statistic; inventing intra-month inflation would over-claim precision.

## Horizon split

- Short: persist recent YoY (LOCF or damped Holt). Matches nowcasting practice and ADR 0055’s short chart tail intuition without changing overlay math.
- Medium / long: mean-revert. Official MNB calendar-year averages, when injected, are the preferred anchor — the same role surveys play in Faust–Wright. Without them, KSH `annualAverage` is the realized long-run proxy. The AR(1) gap decays against the current month’s anchor; a year-boundary outlook step changes the anchor and does not add the old year’s gap onto the new average.
