/**
 * Commercial investment premature-sale apply helpers (ADR 0058 / ROADMAP §5h).
 * Keeps family-specific accrued / face resolution out of core generators.
 */
import {
  applyPrematureSaleToCashFlows,
  businessCalendarFromYearBlocks,
  resolveSaleProceedsHuf,
  resolveSaleSettleDate
} from '@finance_engine/browser'
import { findQuoteRowBySettleDate } from './market-data-loader.js'
import { getCommercialInvestmentFamily } from './commercial-investment-family-registry.js'
import {
  PREMATURE_SALE_DESCRIPTION,
  PREMATURE_SALE_LEG_KIND,
  assertSaleFaceDenomination,
  scaleEarlySaleFaceAndAccrued
} from './commercial-investment-position.js'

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

function resolveFaceAndAccrued({ formData, settleIso, family }) {
  const map = family?.mapFormDataToSpecInputs
  if (typeof map !== 'function') {
    throw new Error('Commercial investment family cannot map form inputs for premature sale.')
  }
  if (typeof family.resolveEarlySaleFaceAndAccrued !== 'function') {
    throw new Error('Commercial investment family cannot resolve premature-sale face/accrued.')
  }
  return family.resolveEarlySaleFaceAndAccrued(map(formData), settleIso)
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
 * Resolve settle date + sale proceeds for composer preview / apply.
 * Soft-fails with null proceeds when bid/inputs are missing (preview path).
 */
export function resolveCommercialPrematureSalePreview({
  formData,
  productCode,
  saleDate,
  saleFaceHuf = null,
  availableFaceHuf = null,
  quotesFile = null,
  settlementCalendarFile = null
} = {}) {
  const family = getCommercialInvestmentFamily(productCode)
  if (!family?.supportsPrematureSale) {
    return {
      saleDate: null,
      saleSettleDate: null,
      saleProceedsHuf: null,
      saleBidPct: null,
      saleFaceHuf: null,
      hint: null
    }
  }

  const sale = String(saleDate || '').trim()
  if (!sale) {
    return {
      saleDate: null,
      saleSettleDate: null,
      saleProceedsHuf: null,
      saleBidPct: null,
      saleFaceHuf: null,
      hint: null
    }
  }

  let validated = null
  try {
    validated = assertPrematureSaleDateBounds({
      saleDate: sale,
      purchaseIso: purchaseOrSettlementIso(formData, family),
      maturityIso: maturityIso(formData)
    })
  } catch (error) {
    return {
      saleDate: sale,
      saleSettleDate: null,
      saleProceedsHuf: null,
      saleBidPct: null,
      saleFaceHuf: null,
      hint: error instanceof Error ? error.message : 'Invalid premature sell date.'
    }
  }

  const calendar = settlementCalendarFromFile(settlementCalendarFile)
  let settleIso
  try {
    settleIso = resolveSaleSettleDate(validated, calendar)
  } catch (error) {
    return {
      saleDate: validated,
      saleSettleDate: null,
      saleProceedsHuf: null,
      saleBidPct: null,
      saleFaceHuf: null,
      hint: error instanceof Error ? error.message : 'Could not resolve settlement date.'
    }
  }

  if (settleIso >= maturityIso(formData)) {
    return {
      saleDate: validated,
      saleSettleDate: settleIso,
      saleProceedsHuf: null,
      saleBidPct: null,
      saleFaceHuf: null,
      hint: 'Premature sell settlement must be before maturity.'
    }
  }

  try {
    const resolved = resolveFaceAndAccrued({
      formData,
      settleIso,
      family
    })
    const positionFace = Number(resolved.faceHuf)
    let soldFace =
      saleFaceHuf != null && Number.isFinite(Number(saleFaceHuf))
        ? Number(saleFaceHuf)
        : positionFace
    if (availableFaceHuf != null && Number.isFinite(Number(availableFaceHuf))) {
      const available = Number(availableFaceHuf)
      if (soldFace > available + 1e-9) {
        return {
          saleDate: validated,
          saleSettleDate: settleIso,
          saleProceedsHuf: null,
          saleBidPct: null,
          saleFaceHuf: soldFace,
          hint: `Sold face exceeds available holdings (${available} Ft) as of settle ${settleIso}.`
        }
      }
    }
    assertSaleFaceDenomination(soldFace, family.denomination?.unit || 1)
    const scaled = scaleEarlySaleFaceAndAccrued(resolved, soldFace, positionFace)
    const bidPct = resolveBidPctForSettle(quotesFile, settleIso)
    const priceModel = family.earlySalePriceModel || 'dirty-bid-plus-accrued'
    const proceeds = resolveSaleProceedsHuf({
      faceHuf: scaled.faceHuf,
      bidPct,
      accruedHuf: scaled.accruedHuf,
      priceModel,
      settleIso,
      kamatjuttatasDatesIso: scaled.kamatjuttatasDatesIso,
      settlementCalendar: calendar
    })
    if (proceeds == null) {
      return {
        saleDate: validated,
        saleSettleDate: settleIso,
        saleProceedsHuf: null,
        saleBidPct: bidPct,
        saleFaceHuf: soldFace,
        hint: `No published bid on settle day ${settleIso}. Pick a priced sell date or choose a series with quote history.`
      }
    }
    return {
      saleDate: validated,
      saleSettleDate: settleIso,
      saleProceedsHuf: proceeds,
      saleBidPct: bidPct,
      saleFaceHuf: soldFace,
      hint: null
    }
  } catch (error) {
    return {
      saleDate: validated,
      saleSettleDate: settleIso,
      saleProceedsHuf: null,
      saleBidPct: null,
      saleFaceHuf: null,
      hint: error instanceof Error ? error.message : 'Could not calculate sell price.'
    }
  }
}

/**
 * Clear ADR 0058 inline sale fields from a buy bundle (sale lives on a sell leg).
 */
export function clearInlineSaleFromBuyBundle(bundle) {
  if (!bundle) return bundle
  const config = { ...(bundle.config || {}) }
  delete config.saleDate
  delete config.saleSettleDate
  delete config.saleProceedsHuf
  delete config.saleBidPct
  delete config.salePriceModel
  delete config.netProfitLossHuf
  delete config.saleFaceHuf
  delete config.saleAllRemainingBound
  delete config.legKind
  bundle.config = config
  return bundle
}

/**
 * Build or update a premature-sale leg bundle (ADR 0059). Does not mutate the buy.
 */
export async function buildCommercialPrematureSaleLegBundle({
  buyBundle,
  formData,
  productCode,
  saleDate,
  saleFaceHuf,
  saleAllRemainingBound = false,
  availableFaceHuf = null,
  existingSellBundle = null,
  quotesFile = null,
  settlementCalendarFile = null,
  loadQuotes = null,
  createId = null
} = {}) {
  const family = getCommercialInvestmentFamily(productCode)
  if (!family?.supportsPrematureSale) {
    if (String(saleDate || '').trim()) {
      throw new Error('Premature sell is not available for this treasury product.')
    }
    return null
  }

  if (!String(saleDate || '').trim()) {
    return null
  }

  let quotes = quotesFile
  if (!quotes && typeof loadQuotes === 'function') {
    const seriesId = String(
      formData.get('marketSeriesId') || buyBundle.config?.marketSeriesId || ''
    ).trim()
    const marketFamily = family.marketFamily || productCode
    if (seriesId) {
      quotes = await loadQuotes(marketFamily, seriesId)
    }
  }

  const preview = resolveCommercialPrematureSalePreview({
    formData,
    productCode,
    saleDate,
    saleFaceHuf,
    availableFaceHuf,
    quotesFile: quotes,
    settlementCalendarFile
  })
  if (preview.hint || preview.saleProceedsHuf == null || !preview.saleSettleDate) {
    throw new Error(
      preview.hint ||
        `No published bid on settle day ${preview.saleSettleDate || saleDate}. Pick a priced sell date or choose a series with quote history.`
    )
  }

  const priceModel = family.earlySalePriceModel || 'dirty-bid-plus-accrued'
  const id =
    existingSellBundle?.id ||
    (typeof createId === 'function' ? createId() : `${buyBundle.id}-sale`)
  const nowIso = new Date().toISOString()
  const sellBundle = {
    id,
    instrumentType: 'investment',
    label: `${buyBundle.label || 'Investment'} sale`,
    config: {
      legKind: PREMATURE_SALE_LEG_KIND,
      marketFamily: buyBundle.config?.marketFamily || family.marketFamily || productCode,
      marketSeriesId: buyBundle.config?.marketSeriesId,
      marketSeriesName: buyBundle.config?.marketSeriesName,
      saleDate: preview.saleDate,
      saleFaceHuf: preview.saleFaceHuf,
      saleAllRemainingBound: Boolean(saleAllRemainingBound),
      saleSettleDate: preview.saleSettleDate,
      saleProceedsHuf: preview.saleProceedsHuf,
      saleBidPct: preview.saleBidPct,
      salePriceModel: priceModel,
      netProfitLossHuf: preview.saleProceedsHuf,
      category: buyBundle.config?.category || 'investment',
      maturityDate: buyBundle.config?.maturityDate || buyBundle.config?.dueDate,
      productCode
    },
    generatedFlows: [],
    createdAt: existingSellBundle?.createdAt || nowIso,
    updatedAt: nowIso,
    productId: buyBundle.productId,
    productSpecVersion: buyBundle.productSpecVersion
  }

  // Keep ADR 0058 helper available for tests that still assert whole-bundle truncation.
  const calendar = settlementCalendarFromFile(settlementCalendarFile)
  const applied = applyPrematureSaleToCashFlows(
    [
      {
        date: preview.saleSettleDate,
        amount: 0,
        direction: 'outflow',
        category: 'investment'
      }
    ],
    {
      saleDate: preview.saleDate,
      settlementCalendar: calendar,
      proceedsHuf: preview.saleProceedsHuf,
      category: sellBundle.config.category,
      description: PREMATURE_SALE_DESCRIPTION
    }
  )
  sellBundle.generatedFlows = applied.flows
    .filter((flow) => /premature sale/i.test(String(flow.description || '')) || flow.amount > 0)
    .map((flow, index) => ({
      ...flow,
      id: `${id}-flow-${index}`,
      sourceInstrumentId: id,
      sourceInstrumentType: 'investment'
    }))
  if (sellBundle.generatedFlows.length === 0) {
    sellBundle.generatedFlows = [
      {
        date: preview.saleSettleDate,
        amount: preview.saleProceedsHuf,
        direction: 'inflow',
        category: sellBundle.config.category,
        description: PREMATURE_SALE_DESCRIPTION,
        id: `${id}-flow-0`,
        sourceInstrumentId: id,
        sourceInstrumentType: 'investment'
      }
    ]
  }

  return sellBundle
}

/**
 * @deprecated Prefer buildCommercialPrematureSaleLegBundle + position reconcile (ADR 0059).
 * Kept for whole-bundle truncation tests / transitional callers.
 */
export async function applyCommercialPrematureSaleToBundle({
  bundle,
  formData,
  productCode,
  saleDate,
  saleFaceHuf = null,
  quotesFile = null,
  settlementCalendarFile = null,
  loadQuotes = null
} = {}) {
  const family = getCommercialInvestmentFamily(productCode)
  if (!family?.supportsPrematureSale) {
    if (String(saleDate || '').trim()) {
      throw new Error('Premature sell is not available for this treasury product.')
    }
    return clearInlineSaleFromBuyBundle(bundle)
  }

  if (!String(saleDate || '').trim()) {
    return clearInlineSaleFromBuyBundle(bundle)
  }

  let quotes = quotesFile
  if (!quotes && typeof loadQuotes === 'function') {
    const seriesId = String(formData.get('marketSeriesId') || bundle.config?.marketSeriesId || '').trim()
    const marketFamily = family.marketFamily || productCode
    if (seriesId) {
      quotes = await loadQuotes(marketFamily, seriesId)
    }
  }

  const preview = resolveCommercialPrematureSalePreview({
    formData,
    productCode,
    saleDate,
    saleFaceHuf,
    quotesFile: quotes,
    settlementCalendarFile
  })
  if (preview.hint || preview.saleProceedsHuf == null || !preview.saleSettleDate) {
    throw new Error(
      preview.hint ||
        `No published bid on settle day ${preview.saleSettleDate || saleDate}. Pick a priced sell date or choose a series with quote history.`
    )
  }

  const calendar = settlementCalendarFromFile(settlementCalendarFile)
  const priceModel = family.earlySalePriceModel || 'dirty-bid-plus-accrued'
  const lifecycle = Array.isArray(bundle.generatedFlows) ? bundle.generatedFlows : []
  const plainFlows = lifecycle.map((flow) => ({
    date: flow.date,
    amount: flow.amount,
    direction: flow.direction,
    category: flow.category,
    description: flow.description
  }))
  const applied = applyPrematureSaleToCashFlows(plainFlows, {
    saleDate: preview.saleDate,
    settlementCalendar: calendar,
    proceedsHuf: preview.saleProceedsHuf,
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
    saleDate: preview.saleDate,
    saleFaceHuf: preview.saleFaceHuf,
    saleSettleDate: applied.saleSettleDate,
    saleProceedsHuf: applied.saleProceedsHuf,
    saleBidPct: preview.saleBidPct,
    salePriceModel: priceModel,
    netProfitLossHuf: applied.netProfitLossHuf
  }
  return bundle
}

export { PREMATURE_SALE_DESCRIPTION, settlementCalendarFromFile, resolveBidPctForSettle }
