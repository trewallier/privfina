/**
 * Normalize injected KSH inflation rows and keep the contiguous YoY tip
 * used as forecast origin (ADR 0060). Historical gaps are not filled.
 */

import type {
  InflationPctRow,
  InflationYearPctRow,
  MnbInflationOutlook
} from './types'

export interface NormalizedMonthPct {
  ym: string
  pct: number
}

const YM_RE = /^\d{4}-\d{2}$/
const YEAR_RE = /^\d{4}$/
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/

export function isYearMonth(value: string): boolean {
  if (!YM_RE.test(value)) {
    return false
  }
  const month = Number(value.slice(5, 7))
  return month >= 1 && month <= 12
}

export function isIsoDay(value: string): boolean {
  return ISO_DAY_RE.test(value)
}

export function isYear(value: string): boolean {
  return YEAR_RE.test(value)
}

export function yearMonthOfDay(isoDay: string): string | null {
  if (!isIsoDay(isoDay)) {
    return null
  }
  return isoDay.slice(0, 7)
}

export function firstIsoDayOfYearMonth(ym: string): string | null {
  return isYearMonth(ym) ? `${ym}-01` : null
}

export function nextYearMonth(ym: string): string | null {
  if (!isYearMonth(ym)) {
    return null
  }
  const year = Number(ym.slice(0, 4))
  const month = Number(ym.slice(5, 7))
  if (month === 12) {
    return `${year + 1}-01`
  }
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

export function previousYearMonth(ym: string): string | null {
  if (!isYearMonth(ym)) {
    return null
  }
  const year = Number(ym.slice(0, 4))
  const month = Number(ym.slice(5, 7))
  if (month === 1) {
    return `${year - 1}-12`
  }
  return `${year}-${String(month - 1).padStart(2, '0')}`
}

export function addYearMonths(ym: string, deltaMonths: number): string | null {
  if (!isYearMonth(ym) || !Number.isInteger(deltaMonths)) {
    return null
  }
  const year = Number(ym.slice(0, 4))
  const monthIndex = Number(ym.slice(5, 7)) - 1 + deltaMonths
  const nextYear = year + Math.floor(monthIndex / 12)
  const nextMonth = ((monthIndex % 12) + 12) % 12
  return `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}`
}

export function monthsBetweenInclusive(fromYm: string, toYm: string): number {
  if (!isYearMonth(fromYm) || !isYearMonth(toYm) || fromYm > toYm) {
    return 0
  }
  const fromYear = Number(fromYm.slice(0, 4))
  const fromMonth = Number(fromYm.slice(5, 7))
  const toYear = Number(toYm.slice(0, 4))
  const toMonth = Number(toYm.slice(5, 7))
  return (toYear - fromYear) * 12 + (toMonth - fromMonth) + 1
}

export function normalizeMonthPctRows(
  rows: ReadonlyArray<InflationPctRow> | undefined
): NormalizedMonthPct[] {
  if (!rows) {
    return []
  }
  const byYm = new Map<string, number>()
  for (const entry of rows) {
    const ym = Array.isArray(entry) ? String(entry[0] || '') : String(entry.ym || '')
    const pct = Array.isArray(entry) ? Number(entry[1]) : Number(entry.pct)
    if (!isYearMonth(ym) || !Number.isFinite(pct)) {
      continue
    }
    byYm.set(ym, pct)
  }
  return [...byYm.entries()]
    .map(([ym, pct]) => ({ ym, pct }))
    .sort((a, b) => a.ym.localeCompare(b.ym))
}

/**
 * Contiguous published run that ends at the newest published month.
 * If a calendar gap exists, only the tip segment after the last gap is kept.
 */
export function contiguousTipMonths(
  rows: ReadonlyArray<NormalizedMonthPct>
): NormalizedMonthPct[] {
  if (rows.length === 0) {
    return []
  }
  const tip: NormalizedMonthPct[] = [rows[rows.length - 1]]
  for (let i = rows.length - 2; i >= 0; i -= 1) {
    const expected = previousYearMonth(tip[0].ym)
    if (expected == null || rows[i].ym !== expected) {
      break
    }
    tip.unshift(rows[i])
  }
  return tip
}

export function latestAnnualAveragePct(
  rows: ReadonlyArray<InflationYearPctRow> | undefined
): number | null {
  if (!rows || rows.length === 0) {
    return null
  }
  let latestYear = ''
  let latestPct: number | null = null
  for (const entry of rows) {
    const year = Array.isArray(entry) ? String(entry[0] || '') : String(entry.year || '')
    const pct = Array.isArray(entry) ? Number(entry[1]) : Number(entry.pct)
    if (!isYear(year) || !Number.isFinite(pct)) {
      continue
    }
    if (latestYear === '' || year > latestYear) {
      latestYear = year
      latestPct = pct
    }
  }
  return latestPct
}

export function trailingMeanPct(
  rows: ReadonlyArray<NormalizedMonthPct>,
  windowMonths: number
): number | null {
  if (rows.length === 0 || windowMonths <= 0) {
    return null
  }
  const slice = rows.slice(-windowMonths)
  const sum = slice.reduce((acc, row) => acc + row.pct, 0)
  return sum / slice.length
}

export function normalizeMnbOutlook(
  outlook: MnbInflationOutlook | null | undefined
): { byYear: Map<string, number>; lastYear: string | null; targetPct: number | null } {
  const byYear = new Map<string, number>()
  if (!outlook || !Array.isArray(outlook.annual)) {
    return { byYear, lastYear: null, targetPct: null }
  }
  for (const row of outlook.annual) {
    const year = String(row?.year || '')
    const pct = Number(row?.inflationPct)
    if (!isYear(year) || !Number.isFinite(pct)) {
      continue
    }
    byYear.set(year, pct)
  }
  const years = [...byYear.keys()].sort()
  const lastYear = years.length > 0 ? years[years.length - 1] : null
  const targetPct =
    outlook.targetPct != null && Number.isFinite(Number(outlook.targetPct))
      ? Number(outlook.targetPct)
      : null
  return { byYear, lastYear, targetPct }
}

export function mnbAnchorPctForYearMonth(
  ym: string,
  outlook: { byYear: Map<string, number>; lastYear: string | null; targetPct: number | null }
): number | null {
  if (!isYearMonth(ym) || outlook.byYear.size === 0) {
    return null
  }
  const year = ym.slice(0, 4)
  const exact = outlook.byYear.get(year)
  if (exact != null) {
    return exact
  }
  if (outlook.lastYear != null && year > outlook.lastYear) {
    if (outlook.targetPct != null) {
      return outlook.targetPct
    }
    return outlook.byYear.get(outlook.lastYear) ?? null
  }
  // Year before / between missing outlook years: use nearest published outlook year.
  const years = [...outlook.byYear.keys()].sort()
  let nearest = years[0]
  let best = Math.abs(Number(nearest) - Number(year))
  for (const candidate of years) {
    const dist = Math.abs(Number(candidate) - Number(year))
    if (dist < best) {
      nearest = candidate
      best = dist
    }
  }
  return outlook.byYear.get(nearest) ?? null
}
