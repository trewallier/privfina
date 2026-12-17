/**
 * MÁK commercial calculation adapter (ADR 0032 / 0038 / 0044 / 0047).
 * Rate / accrued / coupon math from `@finance_engine/instruments/ktv`.
 * FIX: ACT/365F + Babakötvény-style first-period stub on ga.
 * FLOAT: when periodMonths is set, ACT/360 quarterly cash path + period-turn accrual.
 */
import {
  deriveKtvRateOutputs,
  deriveKtvAccruedInterestAmount,
  deriveKtvPurchaseAmount,
  generateKtvAnnualCouponFlows,
  generateKtvFloatCouponFlows,
  isKtvFloatSpecInputs,
  listKtvFloatPeriodTurnsIso
} from '@finance_engine/instruments/ktv'
import { createInvestmentMaturityPreview, normalizeInstrumentBundle } from '../instruments.js'
import { toFiniteNumber, toNonNegativeNumber } from './spec-input-validators.js'
import { KTV_PRODUCT_SPEC } from './ktv-product-spec.js'

function calculateKtvFromSpecInputs(specInputs, options) {
  void options
  const principal = toNonNegativeNumber(specInputs.principal, 'principal')
  const purchasePricePct = toNonNegativeNumber(specInputs.purchasePricePct, 'purchasePricePct')
  const rateOutputs = deriveKtvRateOutputs(specInputs)
  const accruedInterestAmount = deriveKtvAccruedInterestAmount(
    specInputs,
    rateOutputs.annualCouponRatePct
  )
  const purchaseAmount = deriveKtvPurchaseAmount(
    principal,
    purchasePricePct,
    accruedInterestAmount
  )
  return {
    ...rateOutputs,
    purchasePricePct,
    accruedInterestAmount,
    purchaseAmount: toFiniteNumber(purchaseAmount, 'purchaseAmount')
  }
}

/** @deprecated Kept for tests that still pass a preview factory; unused for rate math. */
function mapKtvSpecInputsToLegacyInvestmentInput(specInputs) {
  const principal = toNonNegativeNumber(specInputs.principal, 'principal')
  const issueDate = String(specInputs.issueDate || '').trim()
  const purchaseDate =
    typeof specInputs.purchaseDate === 'string' ? String(specInputs.purchaseDate).trim() : ''
  const maturityDate = String(specInputs.maturityDate || '').trim()
  const annualCouponRatePct = Number(specInputs.annualCouponRatePct)
  return {
    subtype: 'inflation-linked-bond',
    principal,
    issueDate,
    transactionDate: purchaseDate || issueDate,
    dueDate: maturityDate,
    spreadRate: annualCouponRatePct / 100,
    yearlyInflation: [],
    yearlyInflationRaw: ''
  }
}

function mapLegacyKtvPreviewToSpecOutputs(_legacyPreview, specInputs) {
  return calculateKtvFromSpecInputs(specInputs)
}

function addCalendarDaysIso(iso, deltaDays) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null
  const [y, m, d] = String(iso).split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  utc.setUTCDate(utc.getUTCDate() + deltaDays)
  const yy = utc.getUTCFullYear()
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(utc.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/**
 * Prefer published couponSchedule rates per period-end turn (ADR 0049 cashflow
 * coupons). Schedule From anchors are period **starts**; exclusive `to` ends
 * the day before the payment turn (offering / cashflow convention). Gap-fill
 * remaining future turns with the current resolved ga — future BUBOR fixings
 * are unknown (ADR 0047 preview caveat).
 */
function buildFloatPeriodRateMap(specInputs, annualCouponRatePct) {
  const turns = listKtvFloatPeriodTurnsIso(specInputs)
  const rateMap = {}
  const purchaseIso = String(specInputs.purchaseDate || '').trim()
  const issueIso = String(specInputs.issueDate || '').trim()
  const schedule = Array.isArray(specInputs.couponSchedule) ? specInputs.couponSchedule : []
  for (let i = 0; i < turns.length; i += 1) {
    const turn = turns[i]
    // Skip purchase-day turn (period start / prior-period payment) — only future ends.
    if (purchaseIso && turn <= purchaseIso) continue
    const periodStart = i === 0 ? issueIso : turns[i - 1]
    let fromSchedule = null
    for (const row of schedule) {
      const from = String(row?.from || row?.startDate || '').trim()
      const to = row?.to == null || row?.to === '' ? null : String(row.to).trim()
      const rate = row?.rate ?? row?.annualCouponRatePct
      if (!from || rate == null || !Number.isFinite(Number(rate))) continue
      // Prefer From === period start (SPA/cashflow exclusive-band geometry).
      if (periodStart && from === periodStart) {
        fromSchedule = Number(rate)
        break
      }
      // Inclusive cover: from < payment <= to (or open-ended to).
      if (from < turn && (to == null || turn <= to)) {
        fromSchedule = Number(rate)
        break
      }
      // Exclusive end: payment is the calendar day after `to`.
      if (from < turn && to != null && addCalendarDaysIso(to, 1) === turn) {
        fromSchedule = Number(rate)
        break
      }
    }
    rateMap[turn] = fromSchedule != null ? fromSchedule : annualCouponRatePct
  }
  return rateMap
}

function generateKtvInstrumentBundleFromSpecInputs(specInputs, extras = {}) {
  const calculated = calculateKtvFromSpecInputs(specInputs)
  const useFloat = isKtvFloatSpecInputs(specInputs)
  const rawFlows = useFloat
    ? generateKtvFloatCouponFlows(
        specInputs,
        calculated.purchaseAmount,
        buildFloatPeriodRateMap(specInputs, calculated.annualCouponRatePct)
      )
    : generateKtvAnnualCouponFlows(
        specInputs,
        calculated.purchaseAmount,
        calculated.annualCouponRatePct
      )
  const flows = rawFlows.map((flow) => ({
    date: flow.date,
    amount: flow.amount,
    direction: flow.direction === 'outflow' ? 'outflow' : 'inflow',
    category: flow.category || 'investment',
    description: flow.description || 'MÁK'
  }))
  const issueDateIso = String(specInputs.issueDate || '').trim()
  const purchaseDateIso =
    typeof specInputs.purchaseDate === 'string' ? String(specInputs.purchaseDate).trim() : ''
  const maturityDateIso = String(specInputs.maturityDate || '').trim()

  return normalizeInstrumentBundle({
    id: extras.id || `ktv-${Date.now()}`,
    instrumentType: 'investment',
    label: extras.label || KTV_PRODUCT_SPEC.ui.formTitle,
    productId: KTV_PRODUCT_SPEC.id,
    productSpecVersion: KTV_PRODUCT_SPEC.specVersion,
    config: {
      productId: KTV_PRODUCT_SPEC.id,
      productSpecVersion: KTV_PRODUCT_SPEC.specVersion,
      subtype: 'ktv',
      principal: toNonNegativeNumber(specInputs.principal, 'principal'),
      purchasePricePct: calculated.purchasePricePct,
      annualCouponRatePct: calculated.annualCouponRatePct,
      purchaseDate: purchaseDateIso || undefined,
      issueDate: issueDateIso || undefined,
      maturityDate: maturityDateIso,
      firstCouponDate:
        typeof specInputs.firstCouponDate === 'string'
          ? String(specInputs.firstCouponDate).trim() || undefined
          : undefined,
      dayCountConvention:
        specInputs.dayCountConvention || (useFloat ? 'ACT/360' : 'ACT/365F'),
      couponSchedule: Array.isArray(specInputs.couponSchedule)
        ? specInputs.couponSchedule
        : undefined,
      periodMonths: useFloat ? Number(specInputs.periodMonths) : undefined,
      purchaseAmount: calculated.purchaseAmount,
      accruedInterestAmount: calculated.accruedInterestAmount,
      category: extras.category || 'investment',
      description: extras.description
    },
    preview: {
      purchaseAmount: calculated.purchaseAmount,
      maturityAmount: toNonNegativeNumber(specInputs.principal, 'principal'),
      gainAmount:
        toNonNegativeNumber(specInputs.principal, 'principal') - calculated.purchaseAmount,
      subtype: 'ktv',
      annualCouponRatePct: calculated.annualCouponRatePct,
      accruedInterestAmount: calculated.accruedInterestAmount
    },
    generatedFlows: flows,
    createdAt: extras.createdAt,
    updatedAt: new Date().toISOString()
  })
}

export {
  mapKtvSpecInputsToLegacyInvestmentInput,
  mapLegacyKtvPreviewToSpecOutputs,
  calculateKtvFromSpecInputs,
  generateKtvInstrumentBundleFromSpecInputs,
  createInvestmentMaturityPreview
}
