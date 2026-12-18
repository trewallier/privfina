/**
 * Commercial investment premature-sale apply helpers (ADR 0058 / ROADMAP §5h).
 * Keeps family-specific accrued / face resolution out of core generators.
 */
import {
  applyPrematureSaleToCashFlows,
  businessCalendarFromYearBlocks,
  deriveBmapAccruedInterestAmount,
  deriveFixmapAccruedInterestAmount,
  deriveKtvAccruedInterestAmount,
  deriveMappAccruedInterestAmount,
  derivePmapAccruedInterestAmount,
  listMappIntermediateKamatjuttatasDatesIso,
  resolveMappCompoundedFaceAsOf,
  resolveSaleProceedsHuf,
  resolveSaleSettleDate
} from '@finance_engine/browser'
import { findQuoteRowBySettleDate } from './market-data-loader.js'
import { getCommercialInvestmentFamily } from './commercial-investment-family-registry.js'

const PREMATURE_SALE_DESCRIPTION = 'Premature sale'

function settlementCalendarFromFile(file) {
  if (!file || !Array.isArray(file.years) || file.years.length === 0) {
    return []
  }
  return businessCalendarFromYearBlocks(file.years)
}

function resolveBidPctForSettle(quotesFile, settleIso) {
  // ADR 0058: applicable price on the settle day — require an exact settle quote.
  const exact = findQuoteRowBySettleDate(quotesFile, settleIso)
  if (exact && exact.bid != null && Number.isFinite(Number(exact.bid))) {
    return Number(exact.bid)
  }
  return null
}

function resolveFaceAndAccrued({
  productCode,
  formData,
  settleIso,
  family
}) {
  const map = family?.mapFormDataToSpecInputs
  if (typeof map !== 'function') {
    throw new Error('Commercial investment family cannot map form inputs for premature sale.')
  }
  const specInputs = map(formData)

  if (productCode === 'dkj') {
    const face = Number(specInputs.faceValue ?? specInputs.principal)
    return { faceHuf: face, accruedHuf: 0, kamatjuttatasDatesIso: [] }
  }

  if (productCode === 'mapp') {
    const faceHuf = resolveMappCompoundedFaceAsOf(specInputs, settleIso)
    const accruedSpec = { ...specInputs, principal: faceHuf, purchaseDate: settleIso }
    const accruedHuf = deriveMappAccruedInterestAmount(accruedSpec)
    return {
      faceHuf,
      accruedHuf,
      kamatjuttatasDatesIso: listMappIntermediateKamatjuttatasDatesIso(specInputs)
    }
  }

  const faceHuf = Number(specInputs.principal)
  const asOfInputs = { ...specInputs, purchaseDate: settleIso }
  let accruedHuf = 0
  if (productCode === 'pmap') {
    accruedHuf = derivePmapAccruedInterestAmount(asOfInputs)
  } else if (productCode === 'bmap') {
    accruedHuf = deriveBmapAccruedInterestAmount(asOfInputs)
  } else if (productCode === 'fixmap') {
    accruedHuf = deriveFixmapAccruedInterestAmount(asOfInputs)
  } else if (productCode === 'ktv') {
    accruedHuf = deriveKtvAccruedInterestAmount(asOfInputs)
  }
  return { faceHuf, accruedHuf, kamatjuttatasDatesIso: [] }
}

function purchaseOrSettlementIso(formData, family) {
  if (family?.composerProfile === 'discount') {
    return String(formData.get('settlementDate') || formData.get('transactionDate') || '').trim()
  }
  return String(formData.get('purchaseDate') || formData.get('settlementDate') || '').trim()
}

function maturityIso(formData) {
  return String(formData.get('maturityDate') || formData.get('dueDate') || '').trim()
}

/**
 * Validate optional sale date against purchase/maturity bounds.
 * Empty saleDate is allowed (no premature sale).
 */
export function assertPrematureSaleDateBounds({ saleDate, purchaseIso, maturityIso: maturity }) {
  const sale = String(saleDate || '').trim()
  if (!sale) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sale)) {
    throw new Error('Premature sell date must be an ISO date (YYYY-MM-DD).')
  }
  if (!purchaseIso || sale <= purchaseIso) {
    throw new Error('Premature sell date must be after the purchase/settlement date.')
  }
  if (!maturity || sale >= maturity) {
    throw new Error('Premature sell date must be before maturity.')
  }
  return sale
}

export function commercialFamilySupportsPrematureSale(productCode) {
  const family = getCommercialInvestmentFamily(productCode)
  return Boolean(family?.supportsPrematureSale)
}

/**
 * Apply premature sale to a freshly built commercial investment bundle.
 * Mutates bundle.generatedFlows + config sale metadata; returns the bundle.
 */
export async function applyCommercialPrematureSaleToBundle({
  bundle,
  formData,
  productCode,
  saleDate,
  quotesFile = null,
  settlementCalendarFile = null,
  loadQuotes = null
} = {}) {
  const family = getCommercialInvestmentFamily(productCode)
  if (!family?.supportsPrematureSale) {
    if (String(saleDate || '').trim()) {
      throw new Error('Premature sell is not available for this treasury product.')
    }
    return bundle
  }

  const sale = assertPrematureSaleDateBounds({
    saleDate,
    purchaseIso: purchaseOrSettlementIso(formData, family),
    maturityIso: maturityIso(formData)
  })
  if (!sale) {
    const config = { ...(bundle.config || {}) }
    delete config.saleDate
    delete config.saleSettleDate
    delete config.saleProceedsHuf
    delete config.saleBidPct
    delete config.salePriceModel
    bundle.config = config
    return bundle
  }

  const calendar = settlementCalendarFromFile(settlementCalendarFile)
  const settleIso = resolveSaleSettleDate(sale, calendar)
  if (settleIso >= maturityIso(formData)) {
    throw new Error('Premature sell settlement must be before maturity.')
  }

  let quotes = quotesFile
  if (!quotes && typeof loadQuotes === 'function') {
    const seriesId = String(formData.get('marketSeriesId') || bundle.config?.marketSeriesId || '').trim()
    const marketFamily = family.marketFamily || productCode
    if (seriesId) {
      quotes = await loadQuotes(marketFamily, seriesId)
    }
  }

  const { faceHuf, accruedHuf, kamatjuttatasDatesIso } = resolveFaceAndAccrued({
    productCode,
    formData,
    settleIso,
    family
  })
  const bidPct = resolveBidPctForSettle(quotes, settleIso)
  const priceModel = family.earlySalePriceModel || 'dirty-bid-plus-accrued'
  const proceeds = resolveSaleProceedsHuf({
    faceHuf,
    bidPct,
    accruedHuf,
    priceModel,
    settleIso,
    kamatjuttatasDatesIso,
    settlementCalendar: calendar
  })
  if (proceeds == null) {
    throw new Error(
      `No published bid on settle day ${settleIso}. Pick a priced sell date or choose a series with quote history.`
    )
  }

  const lifecycle = Array.isArray(bundle.generatedFlows) ? bundle.generatedFlows : []
  const plainFlows = lifecycle.map((flow) => ({
    date: flow.date,
    amount: flow.amount,
    direction: flow.direction,
    category: flow.category,
    description: flow.description
  }))
  const applied = applyPrematureSaleToCashFlows(plainFlows, {
    saleDate: sale,
    settlementCalendar: calendar,
    proceedsHuf: proceeds,
    category: bundle.config?.category || 'investment',
    description: PREMATURE_SALE_DESCRIPTION
  })

  const id = bundle.id
  const instrumentType = bundle.instrumentType || 'investment'
  bundle.generatedFlows = applied.flows.map((flow, index) => ({
    ...flow,
    id: `${id}-flow-${index}`,
    sourceInstrumentId: id,
    sourceInstrumentType: instrumentType
  }))
  bundle.config = {
    ...(bundle.config || {}),
    saleDate: sale,
    saleSettleDate: applied.saleSettleDate,
    saleProceedsHuf: applied.saleProceedsHuf,
    saleBidPct: bidPct,
    salePriceModel: priceModel,
    netProfitLossHuf: applied.netProfitLossHuf
  }
  if (bundle.preview && typeof bundle.preview === 'object') {
    bundle.preview = {
      ...bundle.preview,
      saleSettleDate: applied.saleSettleDate,
      saleProceedsHuf: applied.saleProceedsHuf,
      gainAmount: applied.netProfitLossHuf
    }
  }
  return bundle
}

export { PREMATURE_SALE_DESCRIPTION, settlementCalendarFromFile, resolveBidPctForSettle }
