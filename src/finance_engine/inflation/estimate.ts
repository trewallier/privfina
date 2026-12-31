/**
 * Future inflation series estimator (ADR 0060).
 *
 * Consumes injected published KSH YoY rows and an optional caller-injected
 * MNB Inflation Report annual outlook. No network I/O; no invented history.
 */

import { forecastMonthlyYoy, type LongRunAnchor } from './algorithms'
import {
  contiguousTipMonths,
  latestAnnualAveragePct,
  mnbAnchorPctForYearMonth,
  normalizeMnbOutlook,
  normalizeMonthPctRows,
  trailingMeanPct
} from './history'
import type {
  InflationEstimateInput,
  InflationEstimateResult,
  InflationForecastAlgorithm
} from './types'
import {
  listForecastYearMonths,
  resampleInflationForecast,
  resolveEstimateWindow
} from './window'

const ALGORITHMS: ReadonlySet<InflationForecastAlgorithm> = new Set([
  'locf',
  'damped-holt',
  'mean-reversion',
  'horizon-blend'
])

const TRAILING_ANCHOR_MONTHS = 24

function emptyResult(
  input: InflationEstimateInput,
  algorithm: InflationForecastAlgorithm
): InflationEstimateResult {
  return {
    points: [],
    granularity: input.granularity,
    algorithm,
    lastObservationYm: null,
    fromDate: null,
    untilDate: null,
    mnbOutlookUsed: false,
    longRunAnchorPct: null
  }
}

function buildLongRunAnchor(
  history: ReturnType<typeof contiguousTipMonths>,
  input: InflationEstimateInput
): LongRunAnchor {
  const outlook = normalizeMnbOutlook(input.mnbOutlook)
  if (outlook.byYear.size > 0) {
    return {
      mnbOutlookUsed: true,
      constantPct: null,
      pctForYm: (ym) => mnbAnchorPctForYearMonth(ym, outlook)
    }
  }

  const annual = latestAnnualAveragePct(input.annualAverageRows)
  const trailing = trailingMeanPct(history, TRAILING_ANCHOR_MONTHS)
  const constantPct = annual ?? trailing
  return {
    mnbOutlookUsed: false,
    constantPct,
    pctForYm: () => constantPct
  }
}

/**
 * Estimate a future CPI year-on-year series.
 *
 * Returns an empty series when YoY history is missing. Throws on invalid
 * dates, unknown algorithms, or a non-positive span.
 */
export function estimateInflationSeries(input: InflationEstimateInput): InflationEstimateResult {
  const algorithm = input.algorithm ?? 'horizon-blend'
  if (!ALGORITHMS.has(algorithm)) {
    throw new Error(`Unknown inflation forecast algorithm: ${String(algorithm)}`)
  }
  if (
    input.granularity !== 'day' &&
    input.granularity !== 'week' &&
    input.granularity !== 'month'
  ) {
    throw new Error(`Unknown inflation estimate granularity: ${String(input.granularity)}`)
  }

  const history = contiguousTipMonths(normalizeMonthPctRows(input.yoyRows))
  if (history.length === 0) {
    return emptyResult(input, algorithm)
  }

  const lastObservationYm = history[history.length - 1].ym
  const window = resolveEstimateWindow({
    lastObservationYm,
    timeframe: input.timeframe,
    fromDate: input.fromDate
  })

  if (window.fromDate > window.untilDate) {
    return {
      ...emptyResult(input, algorithm),
      lastObservationYm,
      fromDate: window.fromDate,
      untilDate: window.untilDate
    }
  }

  const forecastYms = listForecastYearMonths(window.firstForecastYm, window.lastForecastYm)
  const anchor = buildLongRunAnchor(history, input)
  const forecastPcts = forecastMonthlyYoy(algorithm, history, forecastYms, anchor)
  const monthly = forecastYms.map((ym, index) => ({
    ym,
    yoyPct: forecastPcts[index],
    horizonMonths: index + 1
  }))

  return {
    points: resampleInflationForecast({
      monthly,
      granularity: input.granularity,
      fromDate: window.fromDate,
      untilDate: window.untilDate
    }),
    granularity: input.granularity,
    algorithm,
    lastObservationYm,
    fromDate: window.fromDate,
    untilDate: window.untilDate,
    mnbOutlookUsed: anchor.mnbOutlookUsed,
    longRunAnchorPct: anchor.constantPct
  }
}
