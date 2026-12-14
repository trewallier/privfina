/**
 * Pluggable constant-currency rebase for chart overlays (ADR 0052 / ADR 0055 / ROADMAP §5g Feature C).
 */

import { daysInMonthUtc, formatIsoDate, parseIsoDate } from '../date_utils'

export interface MomPctRow {
  ym: string
  pct: number
}

export interface CpiIndexPoint {
  ym: string
  index: number
}

export interface BuborFixingRow {
  date: string
  pct: number
}

export interface BuborAccumulationPoint {
  date: string
  factor: number
}

export interface CumulativeTotalPoint {
  date: string
  cumulativeTotal: number
}

export interface RebasedPoint {
  date: string
  value: number
}

export type IndexOnDay = (isoDay: string) => number | null | undefined

export interface ConstantCurrencyRebasePolicy {
  rebasedValue(totalAmount: number, indexAtT: number, indexAtD: number): number
}

/** Contiguous published mom chain plus optional tip LOCF projection metadata. */
export interface MomChainWithProjection {
  /** Index points including tip-projected months after the published frontier. */
  chain: CpiIndexPoint[]
  /** Last contiguous published mom month (YYYY-MM), or null when empty. */
  lastObservationYm: string | null
  /** Last calendar day of `lastObservationYm`, or null when empty. */
  lastObservationDate: string | null
  /** Last published mom % used for tip LOCF (null when chain empty). */
  tipMomPct: number | null
}

const CPI_CHAIN_BASE = 100
const ACT_360_YEAR_DAYS = 360

function isIsoDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function isYearMonth(value: string): boolean {
  return /^\d{4}-\d{2}$/.test(value)
}

function yearMonthOfDay(isoDay: string): string | null {
  if (!isIsoDay(isoDay)) {
    return null
  }
  return isoDay.slice(0, 7)
}

function nextYearMonth(ym: string): string | null {
  if (!isYearMonth(ym)) {
    return null
  }
  const year = Number(ym.slice(0, 4))
  const month = Number(ym.slice(5, 7))
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return null
  }
  if (month === 12) {
    return `${year + 1}-01`
  }
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

/** Last calendar day of `YYYY-MM` as ISO day, or null when invalid. */
export function lastIsoDayOfYearMonth(ym: string): string | null {
  if (!isYearMonth(ym)) {
    return null
  }
  const year = Number(ym.slice(0, 4))
  const month = Number(ym.slice(5, 7))
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return null
  }
  const day = daysInMonthUtc(year, month - 1)
  return `${ym}-${String(day).padStart(2, '0')}`
}

function addUtcDays(isoDay: string, deltaDays: number): string {
  const date = parseIsoDate(isoDay)
  date.setUTCDate(date.getUTCDate() + deltaDays)
  return formatIsoDate(date)
}

function normalizeMomRows(
  momRows: ReadonlyArray<MomPctRow | [string, number]>
): MomPctRow[] {
  const normalized: MomPctRow[] = []
  for (const entry of momRows) {
    const ym = Array.isArray(entry) ? String(entry[0] || '') : String(entry.ym || '')
    const pct = Array.isArray(entry) ? Number(entry[1]) : Number(entry.pct)
    if (!isYearMonth(ym) || !Number.isFinite(pct)) {
      continue
    }
    normalized.push({ ym, pct })
  }
  normalized.sort((a, b) => a.ym.localeCompare(b.ym))
  return normalized
}

/**
 * Reconstruct a CPI chain from published mom pct rows.
 * Contiguous months only: a calendar gap ends the chain (later months omitted).
 */
export function buildMomChainIndex(
  momRows: ReadonlyArray<MomPctRow | [string, number]>,
  baseIndex: number = CPI_CHAIN_BASE
): CpiIndexPoint[] {
  const normalized = normalizeMomRows(momRows)
  const chain: CpiIndexPoint[] = []
  let previousYm: string | null = null
  let index = baseIndex
  for (const row of normalized) {
    if (previousYm != null) {
      const expected = nextYearMonth(previousYm)
      if (expected == null || row.ym !== expected) {
        break
      }
    }
    index = index * (1 + row.pct / 100)
    if (!Number.isFinite(index) || index <= 0) {
      break
    }
    chain.push({ ym: row.ym, index })
    previousYm = row.ym
  }
  return chain
}

/**
 * Build the contiguous published mom chain (via `buildMomChainIndex`), then
 * tip-project with the tip mom % through `throughYm` **only when** the contiguous
 * tip is also the newest published mom overall. Historical calendar gaps leave a
 * coverage hole (no invent inside the hole; orphan later published months after a
 * gap are not joined and do not unlock tip LOCF into the hole) — ADR 0055.
 */
export function buildMomChainIndexWithLocfProjection(
  momRows: ReadonlyArray<MomPctRow | [string, number]>,
  options: { throughYm?: string; baseIndex?: number } = {}
): MomChainWithProjection {
  const normalized = normalizeMomRows(momRows)
  const published = buildMomChainIndex(normalized, options.baseIndex ?? CPI_CHAIN_BASE)
  if (published.length === 0) {
    return {
      chain: [],
      lastObservationYm: null,
      lastObservationDate: null,
      tipMomPct: null
    }
  }

  const lastObservationYm = published[published.length - 1].ym
  const tipRow = normalized.find((row) => row.ym === lastObservationYm)
  const tipMomPct = tipRow != null && Number.isFinite(tipRow.pct) ? tipRow.pct : null
  if (tipMomPct == null) {
    return {
      chain: [...published],
      lastObservationYm,
      lastObservationDate: lastIsoDayOfYearMonth(lastObservationYm),
      tipMomPct: null
    }
  }

  const lastPublishedYm = normalized[normalized.length - 1]?.ym ?? null
  // Orphan published months after a calendar hole → leave the hole; do not tip-LOCF into it.
  const contiguousToNewestPublished =
    lastPublishedYm != null && lastPublishedYm === lastObservationYm

  const chain = [...published]
  const throughYm = options.throughYm
  if (
    contiguousToNewestPublished &&
    throughYm &&
    isYearMonth(throughYm) &&
    throughYm > lastObservationYm
  ) {
    let cursor = lastObservationYm
    let projectedIndex = chain[chain.length - 1].index
    while (cursor < throughYm) {
      const next = nextYearMonth(cursor)
      if (next == null) {
        break
      }
      projectedIndex = projectedIndex * (1 + tipMomPct / 100)
      if (!Number.isFinite(projectedIndex) || projectedIndex <= 0) {
        break
      }
      chain.push({ ym: next, index: projectedIndex })
      cursor = next
    }
  }

  return {
    chain,
    lastObservationYm,
    lastObservationDate: lastIsoDayOfYearMonth(lastObservationYm),
    tipMomPct
  }
}

/** Month-step CPI index for an ISO day, or null when the month is absent from the chain. */
export function cpiIndexOnDay(
  chain: ReadonlyArray<CpiIndexPoint>,
  isoDay: string
): number | null {
  const ym = yearMonthOfDay(isoDay)
  if (!ym || chain.length === 0) {
    return null
  }
  const hit = chain.find((point) => point.ym === ym)
  return hit && Number.isFinite(hit.index) ? hit.index : null
}

/**
 * Last published BUBOR fixing date on or before `toIso` (observation frontier).
 */
export function buborObservationFrontier(
  fixings: ReadonlyArray<BuborFixingRow | [string, number]>,
  toIso: string
): string | null {
  if (!isIsoDay(toIso)) {
    return null
  }
  let last: string | null = null
  for (const entry of fixings) {
    const date = Array.isArray(entry) ? String(entry[0] || '') : String(entry.date || '')
    if (!isIsoDay(date) || date > toIso) {
      continue
    }
    if (last == null || date > last) {
      last = date
    }
  }
  return last
}

/**
 * LOCF ACT/360 accumulation of a BUBOR tenor from fromIso through toIso (inclusive).
 * When `fromIso` is before the first fixing, snaps the path start to that first fixing
 * date (so mid-range coverage is available). Returns [] when no fixing falls on or
 * before `toIso`.
 */
export function buildBuborAccumulation(options: {
  fixings: ReadonlyArray<BuborFixingRow | [string, number]>
  fromIso: string
  toIso: string
}): BuborAccumulationPoint[] {
  let fromIso = String(options.fromIso || '')
  const toIso = String(options.toIso || '')
  if (!isIsoDay(fromIso) || !isIsoDay(toIso) || fromIso > toIso) {
    return []
  }

  const fixings: BuborFixingRow[] = []
  for (const entry of options.fixings) {
    const date = Array.isArray(entry) ? String(entry[0] || '') : String(entry.date || '')
    const pct = Array.isArray(entry) ? Number(entry[1]) : Number(entry.pct)
    if (!isIsoDay(date) || !Number.isFinite(pct)) {
      continue
    }
    fixings.push({ date, pct })
  }
  fixings.sort((a, b) => a.date.localeCompare(b.date))
  if (fixings.length === 0) {
    return []
  }

  let locf: number | null = null
  let fixingIndex = 0
  while (fixingIndex < fixings.length && fixings[fixingIndex].date <= fromIso) {
    locf = fixings[fixingIndex].pct
    fixingIndex += 1
  }
  if (locf == null || !Number.isFinite(locf)) {
    // Leading hole: snap start to the first fixing that still falls within the window.
    const firstInWindow = fixings.find((row) => row.date >= fromIso && row.date <= toIso)
    if (!firstInWindow) {
      return []
    }
    fromIso = firstInWindow.date
    locf = firstInWindow.pct
    fixingIndex = fixings.findIndex((row) => row.date === firstInWindow.date) + 1
  }

  const points: BuborAccumulationPoint[] = [{ date: fromIso, factor: 1 }]
  let factor = 1
  let cursor = fromIso
  while (cursor < toIso) {
    while (fixingIndex < fixings.length && fixings[fixingIndex].date <= cursor) {
      locf = fixings[fixingIndex].pct
      fixingIndex += 1
    }
    if (locf == null || !Number.isFinite(locf)) {
      break
    }
    factor = factor * (1 + locf / 100 / ACT_360_YEAR_DAYS)
    if (!Number.isFinite(factor) || factor <= 0) {
      break
    }
    cursor = addUtcDays(cursor, 1)
    points.push({ date: cursor, factor })
  }
  return points
}

export function buborFactorOnDay(
  accum: ReadonlyArray<BuborAccumulationPoint>,
  isoDay: string
): number | null {
  if (!isIsoDay(isoDay) || accum.length === 0) {
    return null
  }
  const hit = accum.find((point) => point.date === isoDay)
  return hit && Number.isFinite(hit.factor) ? hit.factor : null
}

export function createDefaultConstantCurrencyRebasePolicy(): ConstantCurrencyRebasePolicy {
  return {
    rebasedValue(totalAmount, indexAtT, indexAtD) {
      if (!Number.isFinite(totalAmount) || !Number.isFinite(indexAtT) || !Number.isFinite(indexAtD)) {
        return Number.NaN
      }
      if (indexAtD === 0) {
        return Number.NaN
      }
      return totalAmount * (indexAtT / indexAtD)
    }
  }
}

/**
 * Rebase cumulative total-amount points to referenceDate.
 * Requires I(T). Skips leading days where I(d) is missing; after the first emitted
 * point, the next missing I(d) ends the overlay (suffix truncation when even LOCF
 * cannot form I(d) — ADR 0052 / ADR 0055).
 */
export function buildRebasedSeries(options: {
  cumulativeSeries: ReadonlyArray<CumulativeTotalPoint>
  referenceDate: string
  getIndexOnDay: IndexOnDay
  policy?: ConstantCurrencyRebasePolicy
}): RebasedPoint[] {
  const policy = options.policy || createDefaultConstantCurrencyRebasePolicy()
  const referenceDate = String(options.referenceDate || '')
  if (!isIsoDay(referenceDate)) {
    return []
  }
  const indexAtT = options.getIndexOnDay(referenceDate)
  if (indexAtT == null || !Number.isFinite(Number(indexAtT)) || Number(indexAtT) === 0) {
    return []
  }

  const out: RebasedPoint[] = []
  let started = false
  for (const point of options.cumulativeSeries) {
    if (!point?.date || !isIsoDay(point.date)) {
      continue
    }
    const indexAtD = options.getIndexOnDay(point.date)
    if (indexAtD == null || !Number.isFinite(Number(indexAtD)) || Number(indexAtD) === 0) {
      if (started) {
        break
      }
      continue
    }
    const value = policy.rebasedValue(Number(point.cumulativeTotal), Number(indexAtT), Number(indexAtD))
    if (!Number.isFinite(value)) {
      if (started) {
        break
      }
      continue
    }
    out.push({ date: point.date, value })
    started = true
  }
  return out
}

/**
 * Merge rebase overlays onto cumulative point rows.
 * Overlay keys are attached only for dates present in each overlay series
 * (leading holes skipped; suffix ends when I(d) cannot be formed even with tip LOCF).
 */
export function mergeRebasedOverlaysIntoCumulativeSeries(
  cumulativeSeries: ReadonlyArray<CumulativeTotalPoint & Record<string, unknown>>,
  overlays: {
    inflationRebased?: ReadonlyArray<RebasedPoint>
    buborRebased?: ReadonlyArray<RebasedPoint>
  }
): Array<CumulativeTotalPoint & Record<string, unknown>> {
  const inflationByDate = new Map(
    (overlays.inflationRebased || []).map((point) => [point.date, point.value])
  )
  const buborByDate = new Map(
    (overlays.buborRebased || []).map((point) => [point.date, point.value])
  )

  return cumulativeSeries.map((point) => {
    const next: CumulativeTotalPoint & Record<string, unknown> = {
      ...point,
      date: point.date,
      cumulativeTotal: point.cumulativeTotal
    }
    if (inflationByDate.has(point.date)) {
      next.inflationRebased = inflationByDate.get(point.date)
    } else {
      delete next.inflationRebased
    }
    if (buborByDate.has(point.date)) {
      next.buborRebased = buborByDate.get(point.date)
    } else {
      delete next.buborRebased
    }
    return next
  })
}
