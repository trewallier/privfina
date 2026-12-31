/**
 * Univariate inflation forecast algorithms (ADR 0061).
 *
 * `locf` is the random-walk benchmark. `damped-holt` is a damped-trend
 * smoother. `mean-reversion` is a Faust–Wright style AR(1) gap toward a
 * long-run anchor. `horizon-blend` mixes Holt and mean reversion by horizon.
 */

import type { InflationForecastAlgorithm } from './types'
import type { NormalizedMonthPct } from './history'

export const DAMPED_HOLT_ALPHA = 0.4
export const DAMPED_HOLT_BETA = 0.15
export const DAMPED_HOLT_PHI = 0.9
export const MEAN_REVERSION_RHO_DEFAULT = 0.85
export const HORIZON_BLEND_SHORT_MONTHS = 3
export const HORIZON_BLEND_LONG_MONTHS = 18
export const MIN_HOLT_HISTORY = 3
export const RHO_ESTIMATE_MIN_HISTORY = 8

export interface LongRunAnchor {
  /** Anchor percent for a forecast month; null if no usable anchor. */
  pctForYm: (ym: string) => number | null
  /** Constant anchor when the path does not vary by year. */
  constantPct: number | null
  mnbOutlookUsed: boolean
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function lastValue(history: ReadonlyArray<NormalizedMonthPct>): number | null {
  if (history.length === 0) {
    return null
  }
  return history[history.length - 1].pct
}

/** Carry the last published YoY percent across every forecast month. */
export function forecastLocf(
  history: ReadonlyArray<NormalizedMonthPct>,
  forecastYms: ReadonlyArray<string>
): number[] {
  const tip = lastValue(history)
  if (tip == null) {
    return []
  }
  return forecastYms.map(() => tip)
}

interface HoltState {
  level: number
  trend: number
}

function fitDampedHolt(values: ReadonlyArray<number>): HoltState | null {
  if (values.length === 0) {
    return null
  }
  let level = values[0]
  let trend = values.length > 1 ? values[1] - values[0] : 0
  for (let i = 1; i < values.length; i += 1) {
    const prevLevel = level
    const prevTrend = trend
    level =
      DAMPED_HOLT_ALPHA * values[i] +
      (1 - DAMPED_HOLT_ALPHA) * (prevLevel + DAMPED_HOLT_PHI * prevTrend)
    trend =
      DAMPED_HOLT_BETA * (level - prevLevel) +
      (1 - DAMPED_HOLT_BETA) * DAMPED_HOLT_PHI * prevTrend
  }
  if (!Number.isFinite(level) || !Number.isFinite(trend)) {
    return null
  }
  return { level, trend }
}

function dampedHoltForecast(state: HoltState, horizon: number): number {
  let dampSum = 0
  let phiPow = DAMPED_HOLT_PHI
  for (let h = 1; h <= horizon; h += 1) {
    dampSum += phiPow
    phiPow *= DAMPED_HOLT_PHI
  }
  return state.level + dampSum * state.trend
}

/** Damped Holt on YoY; falls back to LOCF when history is too short. */
export function forecastDampedHolt(
  history: ReadonlyArray<NormalizedMonthPct>,
  forecastYms: ReadonlyArray<string>
): number[] {
  if (history.length < MIN_HOLT_HISTORY) {
    return forecastLocf(history, forecastYms)
  }
  const fitted = fitDampedHolt(history.map((row) => row.pct))
  if (fitted == null) {
    return forecastLocf(history, forecastYms)
  }
  return forecastYms.map((_, index) => dampedHoltForecast(fitted, index + 1))
}

function trailingHistoryMean(history: ReadonlyArray<NormalizedMonthPct>): number | null {
  if (history.length === 0) {
    return null
  }
  const window = history.slice(-24)
  const sum = window.reduce((acc, row) => acc + row.pct, 0)
  return sum / window.length
}

/**
 * Monthly AR(1) persistence of the YoY gap versus the historical mean.
 * Future MNB annual averages are not used here: scoring past months against a
 * later outlook clamps rho near 1 and hides the series’ own persistence.
 */
export function estimateMeanReversionRho(
  history: ReadonlyArray<NormalizedMonthPct>,
  fallbackRho: number = MEAN_REVERSION_RHO_DEFAULT
): number {
  if (history.length < RHO_ESTIMATE_MIN_HISTORY) {
    return fallbackRho
  }
  const anchor = trailingHistoryMean(history)
  if (anchor == null) {
    return fallbackRho
  }
  let num = 0
  let den = 0
  for (let i = 1; i < history.length; i += 1) {
    const prevGap = history[i - 1].pct - anchor
    const currGap = history[i].pct - anchor
    num += currGap * prevGap
    den += prevGap * prevGap
  }
  if (den <= 1e-12) {
    return fallbackRho
  }
  return clamp(num / den, 0, 0.98)
}

export function forecastMeanReversion(
  history: ReadonlyArray<NormalizedMonthPct>,
  forecastYms: ReadonlyArray<string>,
  anchor: LongRunAnchor
): number[] {
  const tip = lastValue(history)
  if (tip == null) {
    return []
  }
  const rho = estimateMeanReversionRho(history)
  const tipYm = history[history.length - 1].ym
  const tipAnchor = anchor.pctForYm(tipYm) ?? anchor.constantPct
  if (tipAnchor == null) {
    return forecastLocf(history, forecastYms)
  }
  // Remeasure the gap against each forecast month’s own anchor, then decay it.
  // Adding the previous year’s gap onto a new calendar-year average jumps when
  // the MNB outlook steps.
  let previous = tip
  return forecastYms.map((ym) => {
    const mu = anchor.pctForYm(ym) ?? tipAnchor
    const yoy = mu + rho * (previous - mu)
    previous = yoy
    return yoy
  })
}

function blendWeight(horizonMonths: number): number {
  if (horizonMonths <= HORIZON_BLEND_SHORT_MONTHS) {
    return 0
  }
  if (horizonMonths >= HORIZON_BLEND_LONG_MONTHS) {
    return 1
  }
  return (
    (horizonMonths - HORIZON_BLEND_SHORT_MONTHS) /
    (HORIZON_BLEND_LONG_MONTHS - HORIZON_BLEND_SHORT_MONTHS)
  )
}

export function forecastHorizonBlend(
  history: ReadonlyArray<NormalizedMonthPct>,
  forecastYms: ReadonlyArray<string>,
  anchor: LongRunAnchor
): number[] {
  const holt = forecastDampedHolt(history, forecastYms)
  const reverted = forecastMeanReversion(history, forecastYms, anchor)
  if (holt.length !== forecastYms.length || reverted.length !== forecastYms.length) {
    return holt.length > 0 ? holt : reverted
  }
  return forecastYms.map((_, index) => {
    const weight = blendWeight(index + 1)
    return (1 - weight) * holt[index] + weight * reverted[index]
  })
}

export function forecastMonthlyYoy(
  algorithm: InflationForecastAlgorithm,
  history: ReadonlyArray<NormalizedMonthPct>,
  forecastYms: ReadonlyArray<string>,
  anchor: LongRunAnchor
): number[] {
  switch (algorithm) {
    case 'locf':
      return forecastLocf(history, forecastYms)
    case 'damped-holt':
      return forecastDampedHolt(history, forecastYms)
    case 'mean-reversion':
      return forecastMeanReversion(history, forecastYms, anchor)
    case 'horizon-blend':
      return forecastHorizonBlend(history, forecastYms, anchor)
    default: {
      const exhaustive: never = algorithm
      throw new Error(`Unknown inflation forecast algorithm: ${String(exhaustive)}`)
    }
  }
}
