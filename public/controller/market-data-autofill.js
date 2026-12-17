/**
 * Map published market series + quote into commercial investment form fields.
 * Never returns amount fields (principal / faceValue) or purchase/settlement dates.
 *
 * Concern modules: market-data-dates / sale-window / coupon-autofill (ADR 0056).
 */

import {
  listKtvFloatPeriodTurnsIso
} from '@finance_engine/instruments/ktv'
import { resolveMakFloatAnnualRatePct } from '@finance_engine/instruments/mak_float_rate'
import {
  getCommercialInvestmentFamily,
  buildMarketMarketableRequiredFields
} from './commercial-investment-family-registry.js'
import { KTV_INDEX_RESET } from './ktv-product-spec.js'
import {
  deriveTermMonths,
  deriveRemainingDays
} from './market-data-dates.js'
import { pickFirstOfferingPaymentDate } from './market-data-sale-window.js'
import {
  resolveCommercialDayCountAutofill,
  inferMappCouponFrequencyMonths,
  deriveFirstCouponDate,
  pickPurchasePricePct,
  pickKtvPurchasePricePctFromAsk,
  couponsFileToCouponSchedule,
  pickModalCouponRatePct,
  isResetLinkedCouponFamily,
  mergeCouponScheduleWithOfferingPayments,
  pickCouponRatePct,
  pickCurrentFloatPeriodTurnIso,
  overlayKtvFloatRatesOntoCouponSchedule,
  paymentDatesFromCashflow,
  pickFirstCashflowInterestPaymentDate,
  akkCashflowInterestByPaymentIsoFromFile
} from './market-data-coupon-autofill.js'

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

    // ADR 0057: MÁK dirty buy uses clean ask only — never bid, never invent 100.
    if (family === 'ktv') {
      const askPct = pickKtvPurchasePricePctFromAsk(quote)
      if (askPct != null) {
        setField('purchasePricePct', askPct)
      } else {
        softHints.push(
          'Clean purchase price unavailable — enter clean percent manually (no published ask).'
        )
      }
    }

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


export {
  deriveTermMonths,
  deriveRemainingDays,
  budapestTodayIso
} from './market-data-dates.js'

export {
  parseSeriesNameYear,
  deriveLastAvailabilityDate,
  resolveSaleWindow,
  isDateInSaleWindow,
  pickFirstOfferingPaymentDate,
  isSeriesAvailableOn,
  formatPurchaseOutsideSaleWindowHint,
  formatQuoteForPurchaseHint,
  formatQuoteHistoryRangeHint,
  preferredPurchaseDateForSeries,
  formatOfferingAttributionDisclaimer,
  formatSeriesOptionLabel,
  formatSeriesAvailabilityLabel,
  formatSeriesMaturityStatusHint
} from './market-data-sale-window.js'

export {
  resolveCommercialDayCountAutofill,
  inferMappCouponFrequencyMonths,
  deriveFirstCouponDate,
  pickPurchasePricePct,
  pickKtvPurchasePricePctFromAsk,
  couponsFileToCouponSchedule,
  pickModalCouponRatePct,
  mergeCouponScheduleWithOfferingPayments,
  pickCouponRatePct,
  pickCurrentFloatPeriodTurnIso,
  overlayKtvFloatRatesOntoCouponSchedule,
  paymentDatesFromCashflow,
  pickFirstCashflowInterestPaymentDate,
  akkCashflowInterestByPaymentIsoFromFile
} from './market-data-coupon-autofill.js'
