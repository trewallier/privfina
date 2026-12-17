/**
 * Shared coupon-bearing commercial investment profile (ADR 0040).
 * PMÁP / BMÁP / FixMÁP / MÁP Plusz / Babakötvény (and remaining §6j ÁKK coupon
 * families) derive DOM selectors, read/populate maps from these helpers —
 * register on this profile rather than growing host/`previews.js` productCode
 * forests.
 */

import { syncCouponScheduleEditorAfterMarket } from './commercial-investment-coupon-schedule-editor.js'

function couponBearingDomPrefix(productCode) {
  return String(productCode || '').trim()
}

function buildCouponBearingMarketFieldSelectors(prefix) {
  return {
    annualCouponRatePct: `#${prefix}-annual-coupon-rate-pct`,
    maturityDate: `#${prefix}-maturity-date`,
    issueDate: `#${prefix}-issue-date`,
    firstCouponDate: `#${prefix}-first-coupon-date`,
    couponSchedule: `#${prefix}-coupon-schedule`,
    couponFrequencyMonths: `#${prefix}-coupon-frequency-months`,
    dayCountConvention: `#${prefix}-day-count-convention`,
    /** FLOAT MÁK (ktv) period length; absent for FIX / other families. */
    periodMonths: `#${prefix}-period-months`,
    /** ÁKK alapcímlet for interestPayed scaling (ADR 0049); ktv-only in HTML. */
    face: `#${prefix}-face`,
    /** getCashflow interestPayed by payment ISO (ADR 0049); ktv-only in HTML. */
    akkCashflowInterestByPaymentIso: `#${prefix}-akk-cashflow-interest`,
    /** Clean price % of face (ADR 0057); ktv-only buy cash input. */
    purchasePricePct: `#${prefix}-purchase-price-pct`
  }
}

function buildCouponBearingInputIds(prefix) {
  return [
    `${prefix}-principal`,
    `${prefix}-purchase-price-pct`,
    `${prefix}-annual-coupon-rate-pct`,
    `${prefix}-maturity-date`,
    `${prefix}-purchase-date`,
    `${prefix}-issue-date`,
    `${prefix}-first-coupon-date`,
    // Engine-sync hiddens share FormData names across hosts — must disable with the wrap.
    `${prefix}-coupon-schedule`,
    `${prefix}-day-count-convention`,
    `${prefix}-coupon-frequency-months`,
    `${prefix}-period-months`,
    `${prefix}-face`,
    `${prefix}-akk-cashflow-interest`
  ]
}

function buildCouponBearingFieldLabelClass(prefix) {
  return `${prefix}-field-label`
}

function buildCouponBearingPurchaseOrSettlementSelector(prefix) {
  return `#${prefix}-purchase-date`
}

function readFormValue(form, selector) {
  return form?.querySelector(selector)?.value || ''
}

function readCouponBearingMarketFields(form, prefix) {
  return {
    principal: readFormValue(form, `#${prefix}-principal`),
    purchasePricePct: readFormValue(form, `#${prefix}-purchase-price-pct`),
    annualCouponRatePct: readFormValue(form, `#${prefix}-annual-coupon-rate-pct`),
    maturityDate: readFormValue(form, `#${prefix}-maturity-date`),
    purchaseDate: readFormValue(form, `#${prefix}-purchase-date`),
    issueDate: readFormValue(form, `#${prefix}-issue-date`),
    firstCouponDate: readFormValue(form, `#${prefix}-first-coupon-date`)
  }
}

/**
 * Unify coupon-bearing edit populate. BMÁP historically skipped
 * transactionDate / couponPeriod fallbacks — pass
 * `{ allowTransactionDateFallback: false, allowCouponPeriodFallback: false }`.
 * Defaults match PMÁP / FixMÁP (fallbacks on).
 */
function populateCouponBearingEditFields(
  form,
  prefix,
  migrated,
  formatMoneyAmount,
  options = {}
) {
  const allowTransactionDateFallback = options.allowTransactionDateFallback !== false
  const allowCouponPeriodFallback = options.allowCouponPeriodFallback !== false

  const principal = form.querySelector(`#${prefix}-principal`)
  const purchasePricePct = form.querySelector(`#${prefix}-purchase-price-pct`)
  const annualCouponRatePct = form.querySelector(`#${prefix}-annual-coupon-rate-pct`)
  const maturityDate = form.querySelector(`#${prefix}-maturity-date`)
  const purchaseDate = form.querySelector(`#${prefix}-purchase-date`)
  const issueDate = form.querySelector(`#${prefix}-issue-date`)
  const firstCouponDate = form.querySelector(`#${prefix}-first-coupon-date`)
  const couponSchedule = form.querySelector(`#${prefix}-coupon-schedule`)
  const couponFrequencyMonths = form.querySelector(`#${prefix}-coupon-frequency-months`)
  const dayCountConvention = form.querySelector(`#${prefix}-day-count-convention`)
  const periodMonths = form.querySelector(`#${prefix}-period-months`)
  const face = form.querySelector(`#${prefix}-face`)
  const akkCashflowInterest = form.querySelector(`#${prefix}-akk-cashflow-interest`)

  if (principal) {
    principal.value =
      migrated.principal !== undefined
        ? formatMoneyAmount(migrated.principal, { fractionDigits: 0 })
        : ''
  }
  if (purchasePricePct) {
    purchasePricePct.value =
      migrated.purchasePricePct !== undefined && migrated.purchasePricePct !== null
        ? String(migrated.purchasePricePct)
        : ''
  }
  if (annualCouponRatePct) {
    annualCouponRatePct.value =
      migrated.annualCouponRatePct !== undefined ? String(migrated.annualCouponRatePct) : ''
  }
  if (maturityDate) {
    maturityDate.value = migrated.maturityDate || ''
  }
  if (purchaseDate) {
    purchaseDate.value = allowTransactionDateFallback
      ? migrated.purchaseDate || migrated.transactionDate || ''
      : migrated.purchaseDate || ''
  }
  if (issueDate) {
    issueDate.value = migrated.issueDate || ''
  }
  if (firstCouponDate) {
    firstCouponDate.value = allowCouponPeriodFallback
      ? migrated.firstCouponDate || migrated.couponPeriod || ''
      : migrated.firstCouponDate || ''
  }
  if (couponSchedule) {
    couponSchedule.value = Array.isArray(migrated.couponSchedule)
      ? JSON.stringify(migrated.couponSchedule)
      : ''
  }
  if (couponFrequencyMonths) {
    couponFrequencyMonths.value =
      migrated.couponFrequencyMonths !== undefined && migrated.couponFrequencyMonths !== null
        ? String(migrated.couponFrequencyMonths)
        : ''
  }
  if (dayCountConvention) {
    dayCountConvention.value = migrated.dayCountConvention || ''
  }
  if (periodMonths) {
    periodMonths.value =
      migrated.periodMonths !== undefined && migrated.periodMonths !== null
        ? String(migrated.periodMonths)
        : ''
  }
  if (face) {
    face.value =
      migrated.face !== undefined && migrated.face !== null ? String(migrated.face) : ''
  }
  if (akkCashflowInterest) {
    akkCashflowInterest.value =
      migrated.akkCashflowInterestByPaymentIso &&
      typeof migrated.akkCashflowInterestByPaymentIso === 'object'
        ? JSON.stringify(migrated.akkCashflowInterestByPaymentIso)
        : ''
  }

  syncCouponScheduleEditorAfterMarket(prefix, form)
}

/** Identical across PMÁP / BMÁP / FixMÁP form modules — shared pure helper. */
function parseCouponScheduleField(raw) {
  const text = String(raw || '').trim()
  if (!text) return undefined
  try {
    const parsed = JSON.parse(text)
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : undefined
  } catch {
    return undefined
  }
}

export {
  couponBearingDomPrefix,
  buildCouponBearingMarketFieldSelectors,
  buildCouponBearingInputIds,
  buildCouponBearingFieldLabelClass,
  buildCouponBearingPurchaseOrSettlementSelector,
  readCouponBearingMarketFields,
  populateCouponBearingEditFields,
  parseCouponScheduleField
}
