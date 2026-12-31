/**
 * Types for the engine inflation estimator (ADR 0061).
 *
 * Native forecast grain is monthly year-on-year CPI percent, matching published
 * KSH `series.yoy` and MNB Inflation Report headline tables.
 */

/** Published KSH month row: `[YYYY-MM, pct_change]` or `{ ym, pct }`. */
export type InflationPctRow = [string, number] | { ym: string; pct: number }

/** Published KSH calendar-year average: `[YYYY, pct_change]` or `{ year, pct }`. */
export type InflationYearPctRow = [string, number] | { year: string; pct: number }

/**
 * One calendar-year average from an MNB Inflation Report baseline table.
 * Callers inject these rows; the engine never scrapes PDFs.
 */
export interface MnbInflationOutlookYear {
  year: string
  inflationPct: number
}

/**
 * Optional MNB Inflation Report outlook injected by the caller.
 * Callers may inject rows directly, or map published `refs/mnb-inflation-report.json`
 * with `mnbOutlookFromPublishedInflationReport` (ADR 0062).
 */
export interface MnbInflationOutlook {
  /** Report identity, e.g. `2026-12`. Informational only. */
  publishedAt?: string
  annual: ReadonlyArray<MnbInflationOutlookYear>
  /** Optional inflation-target percent used after the last outlook year. */
  targetPct?: number
}

export type InflationEstimateGranularity = 'day' | 'week' | 'month'

export type InflationForecastAlgorithm =
  | 'locf'
  | 'damped-holt'
  | 'mean-reversion'
  | 'horizon-blend'

export type InflationEstimateTimeframe =
  | { kind: 'until'; untilDate: string }
  | { kind: 'span'; years?: number; months?: number }

export interface InflationEstimateInput {
  /** Injected published KSH YoY rows (`refs/inflation.json` `series.yoy`). */
  yoyRows: ReadonlyArray<InflationPctRow>
  /** Optional KSH derived annual averages; used as the long-run anchor when MNB outlook is absent. */
  annualAverageRows?: ReadonlyArray<InflationYearPctRow>
  /** Optional MNB Inflation Report annual outlook. */
  mnbOutlook?: MnbInflationOutlook | null
  granularity: InflationEstimateGranularity
  timeframe: InflationEstimateTimeframe
  /** Defaults to `horizon-blend`. */
  algorithm?: InflationForecastAlgorithm
  /**
   * Inclusive start of the estimated window (ISO day).
   * Defaults to the first day of the month after the last contiguous published YoY.
   */
  fromDate?: string
}

export interface InflationEstimatePoint {
  /** Period date: month start, ISO Monday, or calendar day. */
  date: string
  /** Calendar month whose YoY rate is held on this point. */
  ym: string
  /** Estimated year-on-year CPI percent. */
  yoyPct: number
  /** Months ahead of the last contiguous published YoY month (1 = first forecast month). */
  horizonMonths: number
}

export interface InflationEstimateResult {
  points: InflationEstimatePoint[]
  granularity: InflationEstimateGranularity
  algorithm: InflationForecastAlgorithm
  lastObservationYm: string | null
  fromDate: string | null
  untilDate: string | null
  /** True when caller-supplied MNB outlook rows survived normalization. Set for every algorithm, including locf and damped-holt, which do not use the long-run path. */
  mnbOutlookUsed: boolean
  /** Constant long-run percent when the anchor is not year-varying; otherwise null. */
  longRunAnchorPct: number | null
}
