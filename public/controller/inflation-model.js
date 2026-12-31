/**
 * Global SPA inflation-algorithm preference and estimate mapping (ADR 0063).
 * Forecast math stays in the TypeScript engine.
 */

import {
  estimateInflationSeries,
  inflationYearAveragesFromMonthly,
  mnbOutlookFromPublishedInflationReport
} from '@finance_engine/browser'

export const INFLATION_ALGORITHM_STORAGE_KEY = 'privfina.inflation_forecast_algorithm.v1'
export const INFLATION_ALGORITHM_CHANGE_EVENT = 'privfina:inflation-algorithm-change'
export const INFLATION_MODEL_CHANGE_EVENT = 'privfina:inflation-model-change'
export const INFLATION_FORECAST_ALGORITHMS = Object.freeze([
  'horizon-blend',
  'locf',
  'damped-holt',
  'mean-reversion'
])
export const DEFAULT_INFLATION_ALGORITHM = 'horizon-blend'

export function isInflationAlgorithm(value) {
  return INFLATION_FORECAST_ALGORITHMS.includes(value)
}

export function loadInflationAlgorithm(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(INFLATION_ALGORITHM_STORAGE_KEY)
    return isInflationAlgorithm(raw) ? raw : DEFAULT_INFLATION_ALGORITHM
  } catch {
    return DEFAULT_INFLATION_ALGORITHM
  }
}

export function saveInflationAlgorithm(algorithm, storage = globalThis.localStorage) {
  const next = isInflationAlgorithm(algorithm) ? algorithm : DEFAULT_INFLATION_ALGORITHM
  try {
    storage?.setItem?.(INFLATION_ALGORITHM_STORAGE_KEY, next)
  } catch {
    // Device storage is optional; the in-memory selection still applies.
  }
  return next
}

function latestReport(file) {
  if (!file || !Array.isArray(file.reports) || file.reports.length === 0) {
    return null
  }
  return (
    (file.latestIssueId
      ? file.reports.find((report) => report.id === file.latestIssueId)
      : null) ?? file.reports[file.reports.length - 1]
  )
}

function monthStart(ym) {
  return /^\d{4}-\d{2}$/.test(ym) ? `${ym}-01` : null
}

function addMonthsYm(ym, delta) {
  const year = Number(ym.slice(0, 4))
  const month = Number(ym.slice(5, 7))
  const index = year * 12 + (month - 1) + delta
  const nextYear = Math.floor(index / 12)
  const nextMonth = (index % 12) + 1
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`
}

/**
 * Build chart rows and the selected-model estimate from published refs.
 * @param {{ inflationFile: object|null, reportFile: object|null, algorithm: string }} input
 */
export function buildInflationChartModel(input) {
  const algorithm = isInflationAlgorithm(input.algorithm)
    ? input.algorithm
    : DEFAULT_INFLATION_ALGORITHM
  const yoyRows = Array.isArray(input.inflationFile?.series?.yoy?.rows)
    ? input.inflationFile.series.yoy.rows
    : []
  const annualAverageRows = Array.isArray(input.inflationFile?.annualAverage?.rows)
    ? input.inflationFile.annualAverage.rows
    : []
  const outlook = mnbOutlookFromPublishedInflationReport(input.reportFile)
  const report = latestReport(input.reportFile)
  const history = yoyRows
    .map((row) => {
      const ym = Array.isArray(row) ? String(row[0]) : String(row?.ym || '')
      const pct = Array.isArray(row) ? Number(row[1]) : Number(row?.pct)
      return monthStart(ym) && Number.isFinite(pct) ? { ym, pct } : null
    })
    .filter(Boolean)

  const lastYm = history.length ? history[history.length - 1].ym : null
  const mnbMonths = Array.isArray(report?.monthlyForecast) ? report.monthlyForecast : []
  const mnbQuarters = Array.isArray(report?.quarterlyForecast) ? report.quarterlyForecast : []
  const lastMnbYm = [
    ...mnbMonths.map((row) => row.ym),
    ...mnbQuarters.map((row) => String(row.date || '').slice(0, 7))
  ]
    .filter((ym) => /^\d{4}-\d{2}$/.test(ym))
    .sort()
    .at(-1)
  const untilYm = lastMnbYm || (lastYm ? addMonthsYm(lastYm, 24) : null)
  const untilDate = untilYm ? `${untilYm}-28` : null

  let estimate = null
  if (history.length && untilDate) {
    estimate = estimateInflationSeries({
      yoyRows: history.map((row) => [row.ym, row.pct]),
      annualAverageRows,
      mnbOutlook: outlook,
      granularity: 'month',
      timeframe: { kind: 'until', untilDate },
      algorithm
    })
  }

  const byDate = new Map()
  const touch = (date) => {
    if (!byDate.has(date)) {
      byDate.set(date, { date })
    }
    return byDate.get(date)
  }
  for (const row of history) {
    touch(monthStart(row.ym)).kshYoy = row.pct
  }
  if (estimate?.points) {
    for (const point of estimate.points) {
      touch(point.date).estimateYoy = point.yoyPct
    }
  }
  for (const row of mnbMonths) {
    const date = monthStart(String(row.ym || ''))
    if (!date || !Number.isFinite(Number(row.yoyPct))) continue
    const slot = touch(date)
    slot.mnbYoy = Number(row.yoyPct)
    if (Number.isFinite(Number(row.lowPct))) slot.mnbLow = Number(row.lowPct)
    if (Number.isFinite(Number(row.highPct))) slot.mnbHigh = Number(row.highPct)
  }
  for (const row of mnbQuarters) {
    const date = String(row.date || '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Number(row.yoyPct))) continue
    const slot = touch(date)
    if (slot.mnbYoy == null) slot.mnbYoy = Number(row.yoyPct)
    if (slot.mnbLow == null && Number.isFinite(Number(row.lowPct))) slot.mnbLow = Number(row.lowPct)
    if (slot.mnbHigh == null && Number.isFinite(Number(row.highPct))) {
      slot.mnbHigh = Number(row.highPct)
    }
  }

  const series = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
  interpolateSeriesKey(series, 'mnbYoy')
  interpolateSeriesKey(series, 'mnbLow')
  interpolateSeriesKey(series, 'mnbHigh')
  const yearRows = [
    ...history.map((row) => ({ ym: row.ym, yoyPct: row.pct })),
    ...(estimate?.points || []).map((point) => ({ ym: point.ym, yoyPct: point.yoyPct }))
  ]
  return {
    algorithm,
    series,
    estimate,
    yearAverages: inflationYearAveragesFromMonthly(yearRows),
    lastObservationYm: lastYm,
    mnbOutlookUsed: Boolean(estimate?.mnbOutlookUsed)
  }
}

/** Fill month gaps between published MNB points so the shared chart path stays continuous. */
function interpolateSeriesKey(series, key) {
  const anchors = series
    .map((row, index) => (Number.isFinite(row[key]) ? index : -1))
    .filter((index) => index >= 0)
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const left = anchors[i]
    const right = anchors[i + 1]
    const span = right - left
    if (span <= 1) continue
    const start = series[left][key]
    const end = series[right][key]
    for (let step = 1; step < span; step += 1) {
      series[left + step][key] = start + ((end - start) * step) / span
    }
  }
}

export function formatYearlyInflationRaw(yearAverages) {
  return (yearAverages || [])
    .filter((row) => row.monthCount > 0 && Number.isFinite(row.inflationPct))
    .map((row) => `${row.year}:${(row.inflationPct / 100).toFixed(4)}`)
    .join(', ')
}
