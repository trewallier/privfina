/**
 * Map published market series + quote into commercial investment form fields.
 * Never returns amount fields (principal / faceValue) or purchase/settlement dates.
 */

import {
  deriveDkjRemainingDays,
  isActActDayCountConvention
} from '@finance_engine/instruments/day_count'
import {
  listKtvFloatPeriodTurnsIso
} from '@finance_engine/instruments/ktv'
import { resolveMakFloatAnnualRatePct } from '@finance_engine/instruments/mak_float_rate'
import {
  getCommercialInvestmentFamily,
  buildMarketMarketableRequiredFields
} from './commercial-investment-family-registry.js'
import { KTV_INDEX_RESET } from './ktv-product-spec.js'

const TERM_BUCKETS = [3, 6, 12]

function parseIsoDateUtc(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    return null
  }
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatIsoDateUtc(date) {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function addMonthsUtc(date, months) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate()))
}

export function deriveTermMonths(issue, mat) {
  const start = parseIsoDateUtc(issue)
  const end = parseIsoDateUtc(mat)
  if (!start || !end || end <= start) {
    return null
  }
  const days = Math.round((end.getTime() - start.getTime()) / 86400000)
  const months = days / 30.4375
  return TERM_BUCKETS.reduce((best, bucket) =>
    Math.abs(bucket - months) < Math.abs(best - months) ? bucket : best
  )
}

/** Calendar days settlement→maturity (ACT); finance_engine day-count. */
export function deriveRemainingDays(settlementDate, maturityDate) {
  return deriveDkjRemainingDays(settlementDate, maturityDate)
}

/**
 * Infer MÁP Plusz couponFrequencyMonths (6|12) from offering paymentDates spacing.
 * Prefers the median gap between consecutive sorted ISO dates; defaults to 12
 * (newer annual-pay) when spacing is ambiguous or sparse.
 * @param {{ paymentDates?: unknown }|null|undefined} offering
 * @returns {6|12}
 */
/**
 * Prefer offering dayCount when it is a valid accrued convention for the family.
 * BMÁP/DKJ Ismertető accrued is ACT/360 — offering Tényleges/tényleges (ACT/ACT)
 * is payable-coupon language only and must not drive the accrued field.
 * @param {string} family
 * @param {{ dayCount?: unknown }|null|undefined} offering
 * @param {{ dayCount?: unknown }|null|undefined} series
 * @returns {string|null}
 */
export function resolveCommercialDayCountAutofill(family, offering, series) {
  const offeringDc = offering?.dayCount != null ? String(offering.dayCount).trim() : ''
  const seriesDc = series?.dayCount != null ? String(series.dayCount).trim() : ''
  if (family === 'bmap' || family === 'dkj') {
    if (offeringDc && !isActActDayCountConvention(offeringDc)) return offeringDc
    if (seriesDc && !isActActDayCountConvention(seriesDc)) return seriesDc
    // Offering ACT/ACT (or missing): keep ACT/360 accrued convention.
    if (offeringDc || seriesDc) return 'ACT/360'
    return null
  }
  return offeringDc || seriesDc || null
}

export function inferMappCouponFrequencyMonths(offering) {
  const raw = Array.isArray(offering?.paymentDates) ? offering.paymentDates : []
  const dates = raw
    .map((entry) => String(entry || '').trim())
    .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry))
    .sort()
    .map((iso) => parseIsoDateUtc(iso))
    .filter(Boolean)
  if (dates.length < 2) {
    return 12
  }
  const gapsMonths = []
  for (let i = 1; i < dates.length; i += 1) {
    const prev = dates[i - 1]
    const next = dates[i]
    const days = (next.getTime() - prev.getTime()) / 86400000
    if (days > 0) {
      gapsMonths.push(days / 30.4375)
    }
  }
  if (!gapsMonths.length) {
    return 12
  }
  gapsMonths.sort((a, b) => a - b)
  const median = gapsMonths[Math.floor(gapsMonths.length / 2)]
  // Closer to 6 than to 12 → older semi-annual series.
  return Math.abs(median - 6) < Math.abs(median - 12) ? 6 : 12
}

/**
 * First coupon on the maturity month/day schedule at/after issue.
 * @param {string|null|undefined} issue
 * @param {string|null|undefined} mat
 * @param {number} frequencyMonths 12 = annual (PMÁP/newer MÁP Plusz), 6 = older semi-annual MÁP Plusz, 3 = quarterly (BMÁP/FixMÁP)
 */
export function deriveFirstCouponDate(issue, mat, frequencyMonths) {
  const issueDate = parseIsoDateUtc(issue)
  const matDate = parseIsoDateUtc(mat)
  const step = Number(frequencyMonths)
  if (!issueDate || !matDate || !Number.isFinite(step) || step <= 0) {
    return null
  }

  let candidate = new Date(
    Date.UTC(issueDate.getUTCFullYear(), matDate.getUTCMonth(), matDate.getUTCDate())
  )
  let guard = 0
  while (candidate.getTime() < issueDate.getTime() && guard < 48) {
    candidate = addMonthsUtc(candidate, step)
    guard += 1
  }
  if (candidate.getTime() < issueDate.getTime()) {
    return null
  }
  return formatIsoDateUtc(candidate)
}

export function pickPurchasePricePct(quote) {
  if (!quote) {
    return null
  }
  if (quote.ask != null && Number.isFinite(Number(quote.ask))) {
    return Number(quote.ask)
  }
  if (quote.bid != null && Number.isFinite(Number(quote.bid))) {
    return Number(quote.bid)
  }
  return null
}

/**
 * Convert published coupons/<id>.json columnar rows into engine couponSchedule objects.
 * @param {{ cols?: string[], rows?: Array<Array<string|number|null>> }|null|undefined} coupons
 * @returns {Array<{ from: string, to: string|null, rate: number|null }>|null}
 */
export function couponsFileToCouponSchedule(coupons) {
  const rows = Array.isArray(coupons?.rows) ? coupons.rows : []
  if (!rows.length) {
    return null
  }
  const schedule = []
  for (const row of rows) {
    const from = String(row?.[0] || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) continue
    const rawTo = row?.[1]
    const to =
      rawTo == null || rawTo === ''
        ? null
        : /^\d{4}-\d{2}-\d{2}$/.test(String(rawTo))
          ? String(rawTo)
          : null
    const rawRate = row?.[2]
    const rate =
      rawRate == null || rawRate === ''
        ? null
        : Number.isFinite(Number(rawRate))
          ? Number(rawRate)
          : null
    schedule.push({ from, to, rate })
  }
  return schedule.length > 0 ? schedule : null
}

function addCalendarDaysIso(iso, deltaDays) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null
  const [y, m, d] = String(iso).split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  utc.setUTCDate(utc.getUTCDate() + deltaDays)
  return formatIsoDateUtc(utc)
}

/**
 * Most frequent defined rate in a coupons file / schedule (MÁK FIX ga when first
 * payable stub differs from flat anniversary rates).
 * @param {{ cols?: string[], rows?: Array<Array<string|number|null>> }|null|undefined} coupons
 * @returns {number|null}
 */
export function pickModalCouponRatePct(coupons) {
  const rows = Array.isArray(coupons?.rows) ? coupons.rows : []
  const counts = new Map()
  for (const row of rows) {
    const raw = row?.[2]
    if (raw == null || raw === '') continue
    const n = Number(raw)
    if (!Number.isFinite(n)) continue
    counts.set(n, (counts.get(n) || 0) + 1)
  }
  let best = null
  let bestN = 0
  for (const [rate, n] of counts) {
    // Tie-break toward the higher rate so irregular first stubs do not beat flat ga.
    if (n > bestN || (n === bestN && best != null && rate > best)) {
      best = rate
      bestN = n
    }
  }
  return best
}

/**
 * True when registry marks the family as inflation/index reset-linked.
 * Drives single-band open-end denial (same source as editor couponRateSemantics).
 * @param {string|null|undefined} family
 */
function isResetLinkedCouponFamily(family) {
  return getCommercialInvestmentFamily(family)?.couponRateSemantics === 'reset'
}

/**
 * Union offering paymentDates (+ issue) with coupon rate bands for the coupon periods table.
 * When paymentDates exist, calendar anchors are issue ∪ paymentDates only — retailInterest
 * coupon `from` values are rate-validity windows (often saleWindow.from), not accrual starts.
 * A single published rate band is open-ended for overlay onto the payment calendar only when
 * `definedRateRows.length === 1` and the family is not reset-linked (`couponRateSemantics !==
 * 'reset'`). This open-end path is independent of editor propagate mode (`fixed` vs
 * `stepped`). Multi-row equal rates still use closed covering windows. Stepped / multi-band /
 * reset-linked products keep closed-window covering; unknown periods stay null.
 * Do not invent anniversary dates when payments are missing.
 * @returns {{ schedule: Array<{ from: string, to: string|null, rate: number|null }>|null, missingPaymentCalendar: boolean }}
 */
export function mergeCouponScheduleWithOfferingPayments({
  coupons = null,
  offering = null,
  issueDate = null,
  family = null
} = {}) {
  const fromCoupons = couponsFileToCouponSchedule(coupons) || []
  const definedRateRows = fromCoupons.filter((row) => row.rate != null)
  // One published rate row (typical closed FixMÁP / flat ga): retail `to` is sale-window
  // validity, not rate lifetime — open-end for overlay onto the payment calendar.
  // Reset-linked (PMÁP/BMÁP): a single known period must not paint future reset years.
  const allowSingleBandOpenEnd = !isResetLinkedCouponFamily(family)
  const singleFixedRate =
    allowSingleBandOpenEnd && definedRateRows.length === 1
      ? definedRateRows[0].rate
      : null
  const overlayBands =
    singleFixedRate != null
      ? [{ from: definedRateRows[0].from, to: null, rate: singleFixedRate }]
      : fromCoupons

  const rateByFrom = new Map()
  for (const row of overlayBands) {
    if (row.rate != null) rateByFrom.set(row.from, row.rate)
  }

  function rateForFrom(from) {
    if (rateByFrom.has(from)) return rateByFrom.get(from)
    if (singleFixedRate != null) {
      const band = overlayBands[0]
      if (band?.from && band.from <= from) return singleFixedRate
      return null
    }
    // Stepped / multi-band: covering only inside an explicit closed [from,to]
    // window — do not let an open-ended last band paint future payment dates.
    const covering = overlayBands.find((row) => {
      if (!row.from || row.from > from) return false
      if (row.to == null || row.to === '') return false
      if (String(row.to) < from) return false
      return row.rate != null
    })
    return covering?.rate ?? null
  }

  const paymentDates = (Array.isArray(offering?.paymentDates) ? offering.paymentDates : [])
    .map((entry) => String(entry || '').trim())
    .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry))
    .sort()
  const missingPaymentCalendar = paymentDates.length === 0

  const fromSet = new Set()
  if (missingPaymentCalendar) {
    // No offering calendar: coupon band starts remain the only anchors.
    for (const row of fromCoupons) {
      if (row.from) fromSet.add(row.from)
    }
  }
  for (const iso of paymentDates) {
    fromSet.add(iso)
  }
  // Issue alone is not a coupon calendar — only add it when bands or payments exist.
  const issue = String(issueDate || '').trim()
  if (
    fromSet.size > 0 &&
    /^\d{4}-\d{2}-\d{2}$/.test(issue)
  ) {
    fromSet.add(issue)
  }

  const froms = [...fromSet].sort()
  if (froms.length === 0) {
    return { schedule: null, missingPaymentCalendar }
  }

  const schedule = froms.map((from, index) => {
    const next = froms[index + 1]
    const existing = fromCoupons.find((row) => row.from === from)
    let to = existing?.to ?? null
    // Always clamp against the next merged From so inserted payment/issue
    // boundaries cannot leave overlapping [from, to] windows.
    if (next) {
      const capped = addCalendarDaysIso(next, -1)
      if (to == null || (capped && to >= next)) {
        to = capped
      }
    } else if (singleFixedRate != null && paymentDates.length > 0) {
      // Last open period on a fixed-rate overlay — do not keep sale-window `to`.
      to = null
    }
    return {
      from,
      to,
      rate: rateForFrom(from)
    }
  })
  return { schedule, missingPaymentCalendar }
}

/**
 * Pick effective annual coupon % from a coupons/<id>.json file for onIso.
 * Prefer a covering period with a defined rate; else latest prior defined rate.
 * @param {{ cols?: string[], rows?: Array<Array<string|number|null>> }|null|undefined} coupons
 * @param {string} onIso
 * @returns {number|null}
 */
export function pickCouponRatePct(coupons, onIso) {
  const rows = Array.isArray(coupons?.rows) ? coupons.rows : []
  if (!rows.length || !/^\d{4}-\d{2}-\d{2}$/.test(String(onIso || ''))) {
    return null
  }
  const day = String(onIso)
  const covering = rows.find((row) => {
    const from = row?.[0]
    const to = row?.[1]
    const rate = row?.[2]
    if (!from || from > day) return false
    if (to != null && to !== '' && String(to) < day) return false
    return rate != null && Number.isFinite(Number(rate))
  })
  if (covering) return Number(covering[2])
  const prior = rows
    .filter(
      (row) =>
        row?.[0] &&
        String(row[0]) <= day &&
        row[2] != null &&
        Number.isFinite(Number(row[2]))
    )
    .sort((a, b) => String(b[0]).localeCompare(String(a[0])))[0]
  return prior ? Number(prior[2]) : null
}

/**
 * Maturity year from paper display name: `2027/I` or DKJ `D261223` → 2026.
 * @param {string|null|undefined} name
 */
export function parseSeriesNameYear(name) {
  const text = String(name || '').trim()
  const yearMatch = text.match(/^(\d{4})\b/)
  if (yearMatch) {
    return Number(yearMatch[1])
  }
  const dkjMatch = text.match(/^D(\d{2})(\d{2})(\d{2})$/i)
  if (dkjMatch) {
    return 2000 + Number(dkjMatch[1])
  }
  return null
}

/**
 * Last-available date heuristic: year from name + issue month/day.
 * @param {{ name?: string, issue?: string|null }|null|undefined} series
 */
export function deriveLastAvailabilityDate(series) {
  if (!series) {
    return null
  }
  const year = parseSeriesNameYear(series.name)
  const issue = parseIsoDateUtc(series.issue)
  if (year == null || !issue) {
    return null
  }
  const month = String(issue.getUTCMonth() + 1).padStart(2, '0')
  const day = String(issue.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Prefer offering.saleWindow when present, else series-adjacent saleWindow (ROADMAP §6l).
 * Picker labels use series-adjacent only (no N+1); selected-series path may pass a loaded offering.
 * @param {{ saleWindow?: { from?: string, to?: string|null } }|null|undefined} series
 * @param {{ saleWindow?: { from?: string, to?: string|null } }|null|undefined} offering
 */
export function resolveSaleWindow(series, offering = null) {
  const fromOffering = offering?.saleWindow
  if (fromOffering && typeof fromOffering.from === 'string' && fromOffering.from) {
    return fromOffering
  }
  const fromSeries = series?.saleWindow
  if (fromSeries && typeof fromSeries.from === 'string' && fromSeries.from) {
    return fromSeries
  }
  return null
}

/**
 * @param {string} isoDate
 * @param {{ from?: string, to?: string|null }|null|undefined} saleWindow
 * @returns {boolean|null} null when window/date unusable
 */
export function isDateInSaleWindow(isoDate, saleWindow) {
  const day = String(isoDate || '')
  const from = saleWindow?.from
  if (!from || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{4}-\d{2}-\d{2}$/.test(String(from))) {
    return null
  }
  if (day < String(from)) {
    return false
  }
  const to = saleWindow?.to
  if (to != null && to !== '') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(to))) {
      return null
    }
    if (day > String(to)) {
      return false
    }
  }
  return true
}

/**
 * First ISO payment date from an offering calendar (sorted ascending).
 * @param {{ paymentDates?: unknown }|null|undefined} offering
 */
export function pickFirstOfferingPaymentDate(offering) {
  const raw = Array.isArray(offering?.paymentDates) ? offering.paymentDates : []
  const dates = raw
    .map((entry) => String(entry || '').trim())
    .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry))
    .sort()
  return dates[0] || null
}

/**
 * @param {{ name?: string, issue?: string|null, offered?: boolean|null, saleWindow?: object }|null|undefined} series
 * @param {string} todayIso Europe/Budapest calendar day
 * @param {{ saleWindow?: object }|null|undefined} [offering]
 */
export function isSeriesAvailableOn(series, todayIso, offering = null) {
  // ROADMAP §6l: prefer saleWindow over kamatok offered / name-year heuristic.
  const window = resolveSaleWindow(series, offering)
  if (window) {
    const inWindow = isDateInSaleWindow(todayIso, window)
    if (inWindow != null) {
      return inWindow
    }
  }
  // Schema v2: prefer series.offered from kamatok join (ADR 0038 / §6i).
  if (series && typeof series.offered === 'boolean') {
    return series.offered === true
  }
  const last = deriveLastAvailabilityDate(series)
  if (!last || !/^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || ''))) {
    return false
  }
  return String(todayIso) <= last
}

/**
 * Short hint when purchase/settlement falls outside a known primary sale window.
 * Secondary-market bid quoting may continue after the window ends (ask often null).
 * @param {string} isoDate
 * @param {{ from?: string, to?: string|null }|null|undefined} saleWindow
 */
export function formatPurchaseOutsideSaleWindowHint(isoDate, saleWindow) {
  const inWindow = isDateInSaleWindow(isoDate, saleWindow)
  if (inWindow !== false || !saleWindow?.from) {
    return ''
  }
  const to = saleWindow.to != null && saleWindow.to !== '' ? String(saleWindow.to) : 'open'
  return (
    `Purchase date ${isoDate} is outside the published primary sale window ${saleWindow.from}–${to}` +
    ' (secondary-market bid quotes may still apply)'
  )
}

/**
 * Quote day applied to the current purchase/settlement (not "history length").
 * @param {string|null|undefined} quoteDay
 */
export function formatQuoteForPurchaseHint(quoteDay) {
  const day = String(quoteDay || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return ''
  return `Quote for purchase ${day}`
}

/**
 * Published quote history depth for the selected series.
 * @param {{ from?: string, to?: string, count?: number }|null|undefined} summary
 */
export function formatQuoteHistoryRangeHint(summary) {
  const from = String(summary?.from || '').trim()
  const to = String(summary?.to || '').trim()
  const count = Number(summary?.count)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !Number.isFinite(count) || count < 1) {
    return ''
  }
  if (count === 1 || from === to) {
    return `Quotes published ${from} (1 day)`
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) return ''
  return `Quotes ${from}–${to} (${count} days)`
}

/**
 * Past / closed series: prefer latest published quote day over browser today
 * when the purchase field is empty or still on today (avoids a no-op clamp).
 * @param {{
 *   series?: object|null,
 *   offering?: object|null,
 *   todayIso?: string|null,
 *   latestQuoteDate?: string|null,
 *   currentPurchaseDate?: string|null
 * }} args
 * @returns {string}
 */
export function preferredPurchaseDateForSeries({
  series = null,
  offering = null,
  todayIso = null,
  latestQuoteDate = null,
  currentPurchaseDate = null
} = {}) {
  const today = String(todayIso || '').trim()
  const latest = String(latestQuoteDate || '').trim()
  const current = String(currentPurchaseDate || '').trim()
  const available = series ? isSeriesAvailableOn(series, today || latest || current, offering) : true
  if (
    !available &&
    /^\d{4}-\d{2}-\d{2}$/.test(latest) &&
    (!current || (today && current === today))
  ) {
    return latest
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(current)) return current
  if (/^\d{4}-\d{2}-\d{2}$/.test(today)) return today
  return latest || ''
}

/**
 * Offering-transcription disclaimer text (ROADMAP §6l).
 * @param {{ source?: { disclaimer?: string } }|null|undefined} offering
 */
export function formatOfferingAttributionDisclaimer(offering) {
  const text =
    offering &&
    offering.source &&
    typeof offering.source.disclaimer === 'string' &&
    offering.source.disclaimer.trim()
      ? offering.source.disclaimer.trim()
      : ''
  return text
}

/** Europe/Budapest calendar YYYY-MM-DD. */
export function budapestTodayIso(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Budapest',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date)
  const year = parts.find((part) => part.type === 'year')?.value
  const month = parts.find((part) => part.type === 'month')?.value
  const day = parts.find((part) => part.type === 'day')?.value
  if (!year || !month || !day) {
    return null
  }
  return `${year}-${month}-${day}`
}

/**
 * Series picker option text with available/past from saleWindow, else `offered`, else name-year heuristic.
 * Passes series only (no offering) so the picker stays free of N+1 offering fetches.
 * @param {{ name?: string, id?: string, issue?: string|null, offered?: boolean|null, saleWindow?: object }|null|undefined} series
 * @param {string} [todayIso] Europe/Budapest calendar day
 */
export function formatSeriesOptionLabel(series, todayIso = budapestTodayIso()) {
  const name = String(series?.name || series?.id || '').trim() || 'Series'
  const day = todayIso || budapestTodayIso()
  const available = day ? isSeriesAvailableOn(series, day) : false
  return `${name} (${available ? 'available' : 'past'})`
}

/**
 * Alias for formatSeriesOptionLabel (available/past in the option text).
 * @param {{ name?: string, id?: string, issue?: string|null, offered?: boolean|null }|null|undefined} series
 * @param {string} [todayIso]
 */
export function formatSeriesAvailabilityLabel(series, todayIso = budapestTodayIso()) {
  return formatSeriesOptionLabel(series, todayIso)
}

/**
 * Human-readable matured state for the market hint (extensible for future statuses).
 * @param {{ status?: string }|null|undefined} series
 */
export function formatSeriesMaturityStatusHint(series) {
  const status = String(series?.status || '').trim().toLowerCase()
  if (status === 'matured') {
    return 'Matured'
  }
  if (status === 'delisted') {
    return 'Delisted'
  }
  return 'Not matured'
}

/** Fields that must never be overwritten / marked auto by market autofill. */
export const MARKET_AUTOFILL_PROTECTED_FIELDS = Object.freeze([
  'principal',
  'faceValue',
  'purchaseDate',
  'settlementDate'
])

/**
 * Required marketable inputs (excludes protected amount / purchase/settlement date).
 * Derived from the commercial investment family registry (ADR 0040).
 */
export const MARKET_MARKETABLE_REQUIRED_FIELDS = buildMarketMarketableRequiredFields()

/**
 * Marketable field names that should be cleared before applying a new patch
 * so series switches cannot leave stale rates looking user-entered.
 *
 * @param {string} family
 * @param {Iterable<string>} sourcedNames
 * @returns {string[]}
 */
export function marketableFieldsMissingFromPatch(family, sourcedNames = []) {
  const sourced = sourcedNames instanceof Set ? sourcedNames : new Set(sourcedNames || [])
  const entry = getCommercialInvestmentFamily(family)
  const marketable =
    entry?.marketableRequiredFields || MARKET_MARKETABLE_REQUIRED_FIELDS[family] || []
  return marketable.filter((name) => !sourced.has(name))
}

/**
 * Latest period-turn ISO on or before purchase (FLOAT current-period start).
 * @param {string[]} turns
 * @param {string} purchaseIso
 */
export function pickCurrentFloatPeriodTurnIso(turns, purchaseIso) {
  const on = String(purchaseIso || '').trim()
  if (!on || !Array.isArray(turns) || turns.length === 0) return null
  let best = null
  for (const turn of turns) {
    const iso = String(turn || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue
    if (iso <= on && (best == null || iso > best)) best = iso
  }
  return best
}

/**
 * Overlay BUBOR-resolved FLOAT rates onto coupon schedule rows that still have
 * **null** Rate % and whose From matches a period turn on/before purchase.
 * Published cashflow/coupon rates win (ADR 0049), including on future Froms —
 * only **unpublished** future turns stay null (no BUBOR invent ahead).
 * Never persists BUBOR-derived rates to families/ktv/coupons (ADR 0047).
 *
 * @param {Array<{ from: string, to: string|null, rate: number|null }>|null|undefined} schedule
 * @param {string[]} turns
 * @param {string} purchaseIso
 * @param {object} indexReset
 * @param {object} bubor
 * @param {object} settlementCalendar
 * @returns {Array<{ from: string, to: string|null, rate: number|null }>|null|undefined}
 */
export function overlayKtvFloatRatesOntoCouponSchedule(
  schedule,
  turns,
  purchaseIso,
  indexReset,
  bubor,
  settlementCalendar
) {
  if (!Array.isArray(schedule) || schedule.length === 0) return schedule
  const on = String(purchaseIso || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || !bubor || !settlementCalendar || !indexReset) {
    return schedule
  }
  const turnSet = new Set(
    (Array.isArray(turns) ? turns : [])
      .map((t) => String(t || '').trim())
      .filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t))
  )
  if (turnSet.size === 0) return schedule

  return schedule.map((row) => {
    const from = String(row?.from || '').trim()
    const existingRate = row?.rate
    if (!turnSet.has(from)) {
      return { from: row.from, to: row.to ?? null, rate: existingRate ?? null }
    }
    // ADR 0049: keep published cashflow/coupon rates first (incl. future Froms).
    if (existingRate != null && Number.isFinite(Number(existingRate))) {
      return { from: row.from, to: row.to ?? null, rate: Number(existingRate) }
    }
    // Future period turns stay null when unpublished — do not invent ahead of BUBOR.
    if (from > on) {
      return { from: row.from, to: row.to ?? null, rate: null }
    }
    const resolved = resolveMakFloatAnnualRatePct({
      periodTurnIso: from,
      indexReset,
      bubor,
      calendar: settlementCalendar
    })
    return {
      from: row.from,
      to: row.to ?? null,
      rate: resolved != null ? resolved : null
    }
  })
}

/**
 * Payment dates from ÁKK getCashflow rows (interest or principal events).
 * @param {object|null|undefined} cashflow
 * @returns {string[]}
 */
/**
 * Interest payment dates from ÁKK getCashflow (isInterest / interest / interestPayed).
 * Excludes issue-only principal legs — matches tip offering upsert (ADR 0050).
 * @param {object|null|undefined} cashflow
 * @returns {string[]}
 */
export function paymentDatesFromCashflow(cashflow) {
  if (!cashflow || !Array.isArray(cashflow.rows)) return []
  const cols = Array.isArray(cashflow.cols) ? cashflow.cols : []
  const dateIdx = cols.indexOf('date') >= 0 ? cols.indexOf('date') : 0
  const interestFlagIdx = cols.indexOf('isInterest')
  const interestIdx = cols.indexOf('interest') >= 0 ? cols.indexOf('interest') : 2
  const payedIdx = cols.indexOf('interestPayed') >= 0 ? cols.indexOf('interestPayed') : 3
  const out = []
  for (const row of cashflow.rows) {
    if (!Array.isArray(row)) continue
    const iso = String(row[dateIdx] || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue
    const flagged = interestFlagIdx >= 0 ? row[interestFlagIdx] === true : false
    const hasRate =
      row[interestIdx] != null && Number.isFinite(Number(row[interestIdx]))
    const hasPayed =
      row[payedIdx] != null && Number.isFinite(Number(row[payedIdx]))
    if ((flagged || hasRate || hasPayed) && !out.includes(iso)) out.push(iso)
  }
  return out.sort()
}

/**
 * First ÁKK getCashflow interest payment date.
 * Prefer over offering-only anniversary turns (ADR 0050).
 * @param {object|null|undefined} cashflow
 * @returns {string|null}
 */
export function pickFirstCashflowInterestPaymentDate(cashflow) {
  const dates = paymentDatesFromCashflow(cashflow)
  return dates[0] || null
}

/**
 * Map getCashflow interestPayed by payment date for engine scaling (ADR 0049).
 * @param {object|null|undefined} cashflow
 * @returns {Record<string, { interestPayed: number, interest: number|null }>|null}
 */
export function akkCashflowInterestByPaymentIsoFromFile(cashflow) {
  if (!cashflow || !Array.isArray(cashflow.rows)) return null
  const cols = Array.isArray(cashflow.cols) ? cashflow.cols : []
  const dateIdx = cols.indexOf('date') >= 0 ? cols.indexOf('date') : 0
  const interestIdx = cols.indexOf('interest') >= 0 ? cols.indexOf('interest') : 2
  const payedIdx = cols.indexOf('interestPayed') >= 0 ? cols.indexOf('interestPayed') : 3
  const out = {}
  for (const row of cashflow.rows) {
    if (!Array.isArray(row)) continue
    const iso = String(row[dateIdx] || '').trim()
    const payed = row[payedIdx]
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue
    if (payed == null || !Number.isFinite(Number(payed))) continue
    const interest = row[interestIdx]
    out[iso] = {
      interestPayed: Number(payed),
      interest: interest == null || !Number.isFinite(Number(interest)) ? null : Number(interest)
    }
  }
  return Object.keys(out).length > 0 ? out : null
}

/**
 * Build a patch of form field values from market data.
 * Always overwrites sourced (auto) fields when values are available.
 * Never returns amount or purchase/settlement date fields.
 * For PMÁP/BMÁP, includes `couponSchedule` (array) from coupons/<id>.json when present.
 * FLOAT ktv may set annualCouponRatePct from BUBOR resolve (ADR 0047); softHints when missing.
 * FLOAT also overlays resolved rates onto couponSchedule period-turn Froms on/before purchase
 * (future periods stay null; never writes families/ktv/coupons).
 *
 * @returns {{ fields: Record<string, string|number|Array>, sourced: string[], softHints: string[] }}
 */
export function buildMarketAutofillPatch({
  family,
  series,
  quote,
  coupons = null,
  offering = null,
  cashflow = null,
  current = {},
  bubor = null,
  settlementCalendar = null,
  indexReset = null
} = {}) {
  const fields = {}
  const sourced = []
  const softHints = []
  const protectedNames = new Set(MARKET_AUTOFILL_PROTECTED_FIELDS)

  function setField(name, value) {
    if (value == null || value === '') {
      return
    }
    if (protectedNames.has(name)) {
      return
    }
    fields[name] = value
    sourced.push(name)
  }

  if (family === 'dkj') {
    if (series?.mat) {
      setField('maturityDate', series.mat)
    }
    const termMonths = deriveTermMonths(series?.issue, series?.mat)
    if (termMonths != null) {
      setField('termMonths', termMonths)
    }
    const price = pickPurchasePricePct(quote)
    if (price != null) {
      setField('purchasePricePct', price)
    }
    const settlement = current.settlementDate
    const maturity = fields.maturityDate ?? current.maturityDate
    const remaining = deriveRemainingDays(settlement, maturity)
    if (remaining != null) {
      setField('remainingDays', remaining)
    }
    const dayCount = resolveCommercialDayCountAutofill(family, offering, series)
    if (dayCount) {
      setField('dayCountConvention', dayCount)
    }
  } else if (
    family === 'pmap' ||
    family === 'bmap' ||
    family === 'fixmap' ||
    family === 'mapp' ||
    family === 'baba' ||
    family === 'ktv'
  ) {
    // ADR 0038: effective rate + full schedule from coupons/<id>.json — not quote ay/by.
    // ADR 0049: FLOAT prefers published cashflow-derived coupons; BUBOR fills null gaps only.
    const onIso = String(current.purchaseDate || series?.issue || '').trim()
    const isKtvFloat =
      family === 'ktv' && String(series?.iType || '').toUpperCase() === 'FLOAT'

    // Prefer published coupon rates when present. FIX ktv uses modal ga
    // (stub vs covering); FLOAT uses purchase-date covering band (ADR 0049).
    {
      const couponRate = isKtvFloat
        ? pickCouponRatePct(coupons, onIso)
        : family === 'ktv'
          ? pickModalCouponRatePct(coupons) ?? pickCouponRatePct(coupons, onIso)
          : pickCouponRatePct(coupons, onIso)
      if (couponRate != null) {
        setField('annualCouponRatePct', couponRate)
      }
    }

    const cashflowDates = paymentDatesFromCashflow(cashflow)
    // ADR 0050 / §6s: getCashflow calendar wins over offering paymentDates
    // (offering PDFs may still carry cleared/empty calendars after wording scrub).
    const offeringWithCashflowDates =
      cashflowDates.length > 0
        ? {
            ...(offering || {}),
            paymentDates: cashflowDates
          }
        : offering

    const merged = mergeCouponScheduleWithOfferingPayments({
      coupons,
      offering: offeringWithCashflowDates,
      issueDate: series?.issue,
      family
    })
    if (merged.schedule) {
      setField('couponSchedule', merged.schedule)
    }
    if (
      merged.missingPaymentCalendar &&
      couponsFileToCouponSchedule(coupons) &&
      cashflowDates.length === 0
    ) {
      softHints.push(
        'Full coupon calendar unavailable — offering payment dates missing.'
      )
    }
    if (
      isResetLinkedCouponFamily(family) &&
      Array.isArray(merged.schedule) &&
      merged.schedule.some((row) => row.rate == null)
    ) {
      softHints.push(
        'Later period rates publish after inflation / index reset.'
      )
    }
    const interestByPayment = akkCashflowInterestByPaymentIsoFromFile(cashflow)
    if (interestByPayment) {
      setField('akkCashflowInterestByPaymentIso', interestByPayment)
    }
    if (series?.face != null && Number.isFinite(Number(series.face))) {
      setField('face', Number(series.face))
    }
    if (series?.mat) {
      setField('maturityDate', series.mat)
    }
    if (series?.issue) {
      setField('issueDate', series.issue)
    }
    // ROADMAP §6l / §6r / §6s: prefer cashflow payment calendar when present, else
    // offering, over anniversary invent.
    // BMÁP / FixMÁP quarterly (3); PMÁP/Babakötvény annual (12); MÁP Plusz series-authored
    // (12 newer annual default; 6 older semi-annual inferred from paymentDates).
    // FLOAT ktv uses indexReset.periodMonths (3).
    let frequencyMonths = 12
    if (family === 'bmap' || family === 'fixmap' || isKtvFloat) {
      frequencyMonths = isKtvFloat
        ? Number((indexReset || KTV_INDEX_RESET).periodMonths) || 3
        : 3
    } else if (family === 'mapp') {
      frequencyMonths = inferMappCouponFrequencyMonths(offeringWithCashflowDates)
      setField('couponFrequencyMonths', frequencyMonths)
    }
    const firstCoupon =
      pickFirstCashflowInterestPaymentDate(cashflow) ||
      pickFirstOfferingPaymentDate(offeringWithCashflowDates) ||
      deriveFirstCouponDate(series?.issue, series?.mat, frequencyMonths)
    if (firstCoupon) {
      setField('firstCouponDate', firstCoupon)
    }

    if (isKtvFloat) {
      const reset = indexReset || KTV_INDEX_RESET
      setField('dayCountConvention', reset.dayCountConvention || 'ACT/360')
      setField('periodMonths', reset.periodMonths || 3)
      const issueIso = series?.issue || fields.issueDate
      const matIso = series?.mat || fields.maturityDate
      if (!issueIso || !matIso) {
        softHints.push(
          'FLOAT period rate unavailable — enter annual coupon rate manually (series issue/maturity missing).'
        )
      } else {
        const paymentDates = Array.isArray(offeringWithCashflowDates?.paymentDates)
          ? offeringWithCashflowDates.paymentDates
          : undefined
        const turns = listKtvFloatPeriodTurnsIso({
          issueDate: issueIso,
          maturityDate: matIso,
          paymentDates,
          periodMonths: reset.periodMonths,
          firstCouponDate: firstCoupon
        })
        // Prefer published coupon rate; BUBOR only when still unset (ADR 0049).
        if (fields.annualCouponRatePct == null) {
          const periodTurnIso = pickCurrentFloatPeriodTurnIso(turns, onIso)
          if (periodTurnIso == null) {
            softHints.push(
              'FLOAT period rate unavailable — enter annual coupon rate manually (no period turn on/before purchase date).'
            )
          } else if (!bubor) {
            softHints.push(
              'FLOAT period rate unavailable — enter annual coupon rate manually (BUBOR refs missing).'
            )
          } else if (!settlementCalendar) {
            softHints.push(
              'FLOAT period rate unavailable — enter annual coupon rate manually (settlement calendar missing).'
            )
          } else {
            const resolved = resolveMakFloatAnnualRatePct({
              periodTurnIso,
              indexReset: reset,
              bubor,
              calendar: settlementCalendar
            })
            if (resolved != null) {
              setField('annualCouponRatePct', resolved)
            } else {
              softHints.push(
                'FLOAT period rate unavailable — enter annual coupon rate manually (no BUBOR fixing on observation date).'
              )
            }
          }
        }
        // Paint Rate % on null period-turn Froms only (form only; published rates win).
        if (fields.couponSchedule && bubor && settlementCalendar) {
          const overlaid = overlayKtvFloatRatesOntoCouponSchedule(
            fields.couponSchedule,
            turns,
            onIso,
            reset,
            bubor,
            settlementCalendar
          )
          if (overlaid) {
            fields.couponSchedule = overlaid
          }
        }
      }
    } else {
      const dayCount = resolveCommercialDayCountAutofill(family, offering, series)
      if (dayCount) {
        setField('dayCountConvention', dayCount)
      }
    }
  }

  return { fields, sourced, softHints }
}
