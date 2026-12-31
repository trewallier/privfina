/**
 * Timeframe resolution and day / ISO-week / month resampling (ADR 0060).
 * Week and day points hold the calendar month’s YoY; CPI is not a daily series.
 */

import { formatIsoDate, parseIsoDate } from '../date_utils'
import {
  addYearMonths,
  firstIsoDayOfYearMonth,
  isIsoDay,
  nextYearMonth,
  yearMonthOfDay
} from './history'
import type { InflationEstimateGranularity, InflationEstimateTimeframe } from './types'

export const MAX_ESTIMATE_SPAN_MONTHS = 1200

export interface ResolvedEstimateWindow {
  fromDate: string
  untilDate: string
  firstForecastYm: string
  lastForecastYm: string
}

function addUtcDays(isoDay: string, deltaDays: number): string {
  const date = parseIsoDate(isoDay)
  date.setUTCDate(date.getUTCDate() + deltaDays)
  return formatIsoDate(date)
}

/** ISO weekday: Monday = 0 … Sunday = 6. */
function isoWeekdayMondayZero(isoDay: string): number {
  const weekday = parseIsoDate(isoDay).getUTCDay()
  return weekday === 0 ? 6 : weekday - 1
}

export function isoWeekMonday(isoDay: string): string {
  return addUtcDays(isoDay, -isoWeekdayMondayZero(isoDay))
}

export function isoWeekThursday(mondayIso: string): string {
  return addUtcDays(mondayIso, 3)
}

function lastIsoDayOfMonth(ym: string): string {
  const start = parseIsoDate(`${ym}-01`)
  start.setUTCMonth(start.getUTCMonth() + 1)
  start.setUTCDate(0)
  return formatIsoDate(start)
}

function spanMonths(timeframe: Extract<InflationEstimateTimeframe, { kind: 'span' }>): number {
  const years = timeframe.years == null ? 0 : Number(timeframe.years)
  const months = timeframe.months == null ? 0 : Number(timeframe.months)
  if (!Number.isFinite(years) || !Number.isFinite(months) || years < 0 || months < 0) {
    throw new Error('Inflation estimate span years/months must be non-negative finite numbers.')
  }
  if (!Number.isInteger(years) && timeframe.years != null) {
    throw new Error('Inflation estimate span years must be an integer.')
  }
  if (!Number.isInteger(months) && timeframe.months != null) {
    throw new Error('Inflation estimate span months must be an integer.')
  }
  const total = Math.round(years * 12 + months)
  if (total <= 0) {
    throw new Error('Inflation estimate span must cover at least one month.')
  }
  if (total > MAX_ESTIMATE_SPAN_MONTHS) {
    throw new Error(`Inflation estimate span exceeds ${MAX_ESTIMATE_SPAN_MONTHS} months.`)
  }
  return total
}

/**
 * Resolve the inclusive estimate window from the last contiguous published
 * YoY month and the requested until-date or span.
 */
export function resolveEstimateWindow(options: {
  lastObservationYm: string
  timeframe: InflationEstimateTimeframe
  fromDate?: string
}): ResolvedEstimateWindow {
  const defaultFromYm = nextYearMonth(options.lastObservationYm)
  const defaultFromDate = defaultFromYm ? firstIsoDayOfYearMonth(defaultFromYm) : null
  if (!defaultFromYm || !defaultFromDate) {
    throw new Error('Cannot resolve inflation estimate window without a last observation month.')
  }

  const fromDate = options.fromDate ?? defaultFromDate
  if (!isIsoDay(fromDate)) {
    throw new Error(`Invalid inflation estimate fromDate: ${fromDate}`)
  }
  parseIsoDate(fromDate)

  let untilDate: string
  if (options.timeframe.kind === 'until') {
    untilDate = options.timeframe.untilDate
    if (!isIsoDay(untilDate)) {
      throw new Error(`Invalid inflation estimate untilDate: ${untilDate}`)
    }
    parseIsoDate(untilDate)
  } else if (options.timeframe.kind === 'span') {
    const months = spanMonths(options.timeframe)
    const lastYm = addYearMonths(defaultFromYm, months - 1)
    if (!lastYm) {
      throw new Error('Cannot resolve inflation estimate span end month.')
    }
    untilDate = lastIsoDayOfMonth(lastYm)
  } else {
    throw new Error('Inflation estimate timeframe must be until or span.')
  }

  const fromYm = yearMonthOfDay(fromDate)
  const untilYm = yearMonthOfDay(untilDate)
  if (!fromYm || !untilYm) {
    throw new Error('Inflation estimate window dates must be ISO days.')
  }

  return {
    fromDate,
    untilDate,
    firstForecastYm: defaultFromYm,
    lastForecastYm: untilYm < defaultFromYm ? defaultFromYm : untilYm
  }
}

export function listForecastYearMonths(firstYm: string, lastYm: string): string[] {
  const months: string[] = []
  let cursor: string | null = firstYm
  while (cursor && cursor <= lastYm) {
    months.push(cursor)
    cursor = nextYearMonth(cursor)
  }
  return months
}

export interface MonthlyYoyForecast {
  ym: string
  yoyPct: number
  horizonMonths: number
}

function monthlyByYm(
  monthly: ReadonlyArray<MonthlyYoyForecast>
): Map<string, MonthlyYoyForecast> {
  return new Map(monthly.map((row) => [row.ym, row]))
}

export function resampleInflationForecast(options: {
  monthly: ReadonlyArray<MonthlyYoyForecast>
  granularity: InflationEstimateGranularity
  fromDate: string
  untilDate: string
}): Array<{ date: string; ym: string; yoyPct: number; horizonMonths: number }> {
  if (options.fromDate > options.untilDate) {
    return []
  }
  const byYm = monthlyByYm(options.monthly)
  const points: Array<{ date: string; ym: string; yoyPct: number; horizonMonths: number }> = []

  if (options.granularity === 'month') {
    for (const row of options.monthly) {
      const date = firstIsoDayOfYearMonth(row.ym)
      if (!date) {
        continue
      }
      const monthEnd = lastIsoDayOfMonth(row.ym)
      if (monthEnd < options.fromDate || date > options.untilDate) {
        continue
      }
      points.push({ date, ym: row.ym, yoyPct: row.yoyPct, horizonMonths: row.horizonMonths })
    }
    return points
  }

  if (options.granularity === 'day') {
    let cursor = options.fromDate
    while (cursor <= options.untilDate) {
      const ym = yearMonthOfDay(cursor)
      const hit = ym ? byYm.get(ym) : undefined
      if (hit) {
        points.push({
          date: cursor,
          ym: hit.ym,
          yoyPct: hit.yoyPct,
          horizonMonths: hit.horizonMonths
        })
      }
      cursor = addUtcDays(cursor, 1)
    }
    return points
  }

  if (options.granularity === 'week') {
    let monday = isoWeekMonday(options.fromDate)
    const lastMonday = isoWeekMonday(options.untilDate)
    while (monday <= lastMonday) {
      const weekEnd = addUtcDays(monday, 6)
      const intersects = weekEnd >= options.fromDate && monday <= options.untilDate
      if (intersects) {
        const thursday = isoWeekThursday(monday)
        const thursdayYm = yearMonthOfDay(thursday)
        const windowYm = yearMonthOfDay(monday < options.fromDate ? options.fromDate : monday)
        const hit =
          (thursdayYm ? byYm.get(thursdayYm) : undefined) ??
          (windowYm ? byYm.get(windowYm) : undefined)
        if (hit) {
          points.push({
            date: monday,
            ym: hit.ym,
            yoyPct: hit.yoyPct,
            horizonMonths: hit.horizonMonths
          })
        }
      }
      monday = addUtcDays(monday, 7)
    }
    return points
  }

  throw new Error(`Unknown inflation estimate granularity: ${String(options.granularity)}`)
}
