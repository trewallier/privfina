/**
 * Coupon schedule / FLOAT overlay helpers for commercial market autofill.
 */
import {
  isActActDayCountConvention
} from '@finance_engine/instruments/day_count'
import { resolveMakFloatAnnualRatePct } from '@finance_engine/instruments/mak_float_rate'
import { getCommercialInvestmentFamily } from './commercial-investment-family-registry.js'
import {
  parseIsoDateUtc,
  formatIsoDateUtc,
  addMonthsUtc,
  addCalendarDaysIso
} from './market-data-dates.js'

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
 * MÁK / ktv buy clean % from quote ask only (sell-side clean / eladási nettó).
 * Never bid (buy-side / vételi) — that would underprice a commercial buy
 * (ADR 0057).
 * @param {{ ask?: number|null }|null|undefined} quote
 * @returns {number|null}
 */
export function pickKtvPurchasePricePctFromAsk(quote) {
  if (!quote) {
    return null
  }
  if (quote.ask != null && Number.isFinite(Number(quote.ask))) {
    return Number(quote.ask)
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
export function isResetLinkedCouponFamily(family) {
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
