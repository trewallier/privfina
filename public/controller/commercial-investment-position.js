/**
 * Commercial govsec offering-position helpers (ADR 0059).
 * Buy/sell legs stay separate instrument bundles; engine reconcile owns face math.
 */
import {
  availableFaceAsOf,
  reconcileGovsecPosition,
  remainingFaceForBuyAsOf,
  businessCalendarFromYearBlocks
} from '@finance_engine/browser'
import { isMultipleOfDenomination } from './money-format.js'

export const PREMATURE_SALE_LEG_KIND = 'premature-sale'
export const PREMATURE_SALE_DESCRIPTION = 'Premature sale'

/**
 * @param {Record<string, unknown>|null|undefined} config
 */
export function isPrematureSaleLeg(config) {
  return String(config?.legKind || '') === PREMATURE_SALE_LEG_KIND
}

/**
 * @param {Record<string, unknown>|null|undefined} config
 */
export function govsecPositionKey(config) {
  const marketFamily = String(config?.marketFamily || '').trim()
  const marketSeriesId = String(config?.marketSeriesId || '').trim()
  if (!marketFamily || !marketSeriesId) return null
  return { marketFamily, marketSeriesId }
}

/**
 * @param {{ marketFamily: string, marketSeriesId: string }} key
 */
export function govsecPositionSystemKey(key) {
  return `govsec:${key.marketFamily}:${key.marketSeriesId}`
}

/**
 * @param {object[]} bundles
 * @param {{ marketFamily: string, marketSeriesId: string }} key
 */
export function bundlesForGovsecPosition(bundles, key) {
  return (bundles || []).filter((bundle) => {
    if (bundle?.instrumentType !== 'investment') return false
    const cfg = bundle.config || {}
    return (
      String(cfg.marketFamily || '') === key.marketFamily &&
      String(cfg.marketSeriesId || '') === key.marketSeriesId
    )
  })
}

function purchaseIsoFromConfig(config) {
  return String(
    config?.purchaseDate || config?.settlementDate || config?.transactionDate || ''
  ).trim()
}

function originalFaceFromConfig(config) {
  const face = Number(config?.principal ?? config?.faceValue)
  return Number.isFinite(face) && face > 0 ? face : 0
}

/**
 * @param {object} bundle
 */
export function buyLotFromBundle(bundle) {
  const config = bundle.config || {}
  const flows = Array.isArray(bundle.generatedFlows) ? bundle.generatedFlows : []
  return {
    bundleId: bundle.id,
    purchaseIso: purchaseIsoFromConfig(config),
    originalFaceHuf: originalFaceFromConfig(config),
    lifecycleFlows: flows.map((flow) => ({
      date: flow.date,
      amount: flow.amount,
      direction: flow.direction,
      category: flow.category,
      description: flow.description
    })),
    category: config.category || 'investment'
  }
}

/**
 * @param {object} bundle
 */
export function saleLegFromBundle(bundle) {
  const config = bundle.config || {}
  return {
    bundleId: bundle.id,
    saleDate: String(config.saleDate || '').trim(),
    saleFaceHuf: Number(config.saleFaceHuf),
    saleAllRemainingBound: config.saleAllRemainingBound === true,
    proceedsHuf: Number(config.saleProceedsHuf) || 0,
    category: config.category || 'investment',
    description: PREMATURE_SALE_DESCRIPTION
  }
}

/**
 * Split ADR 0058 inline sale fields on a buy into a sibling sell-leg draft.
 * Returns null when no migration is needed.
 * @param {object} buyBundle
 * @param {() => string} createId
 */
export function migrateInlineSaleToSellLegDraft(buyBundle, createId) {
  const config = { ...(buyBundle.config || {}) }
  if (isPrematureSaleLeg(config)) return null
  const saleDate = String(config.saleDate || '').trim()
  if (!saleDate) return null

  const saleFaceHuf =
    Number(config.saleFaceHuf) > 0
      ? Number(config.saleFaceHuf)
      : originalFaceFromConfig(config)
  const sellId = typeof createId === 'function' ? createId() : `${buyBundle.id}-sale`
  const sellBundle = {
    id: sellId,
    instrumentType: 'investment',
    label: `${buyBundle.label || 'Investment'} sale`,
    config: {
      legKind: PREMATURE_SALE_LEG_KIND,
      marketFamily: config.marketFamily,
      marketSeriesId: config.marketSeriesId,
      marketSeriesName: config.marketSeriesName,
      saleDate,
      saleFaceHuf,
      saleSettleDate: config.saleSettleDate,
      saleProceedsHuf: config.saleProceedsHuf,
      saleBidPct: config.saleBidPct,
      salePriceModel: config.salePriceModel,
      netProfitLossHuf: config.saleProceedsHuf,
      category: config.category || 'investment',
      maturityDate: config.maturityDate || config.dueDate,
      productCode: config.productCode || config.subtype
    },
    generatedFlows: [],
    createdAt: buyBundle.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    productId: buyBundle.productId,
    productSpecVersion: buyBundle.productSpecVersion
  }

  delete config.saleDate
  delete config.saleSettleDate
  delete config.saleProceedsHuf
  delete config.saleBidPct
  delete config.salePriceModel
  delete config.netProfitLossHuf
  delete config.saleFaceHuf
  delete config.saleAllRemainingBound
  buyBundle.config = config

  // Strip premature-sale inflow from buy flows if present (lifecycle restore happens on reconcile).
  if (Array.isArray(buyBundle.generatedFlows)) {
    buyBundle.generatedFlows = buyBundle.generatedFlows.filter(
      (flow) => !/premature sale/i.test(String(flow.description || ''))
    )
  }

  return { buyBundle, sellBundle }
}

/**
 * @param {object[]} positionBundles buy + sell legs for one offering
 * @param {object|null} settlementCalendarFile
 */
export function reconcileGovsecPositionBundles(
  positionBundles,
  settlementCalendarFile = null
) {
  const calendar =
    settlementCalendarFile && Array.isArray(settlementCalendarFile.years)
      ? businessCalendarFromYearBlocks(settlementCalendarFile.years)
      : []

  const buys = []
  const sells = []
  const byId = new Map()
  for (const bundle of positionBundles || []) {
    byId.set(bundle.id, bundle)
    if (isPrematureSaleLeg(bundle.config)) {
      sells.push(saleLegFromBundle(bundle))
    } else {
      buys.push(buyLotFromBundle(bundle))
    }
  }

  if (buys.length === 0) {
    return positionBundles
  }

  const result = reconcileGovsecPosition({ buys, sells, settlementCalendar: calendar })
  for (const buyResult of result.buys) {
    const bundle = byId.get(buyResult.bundleId)
    if (!bundle) continue
    bundle.generatedFlows = buyResult.flows.map((flow, index) => ({
      ...flow,
      id: `${bundle.id}-flow-${index}`,
      sourceInstrumentId: bundle.id,
      sourceInstrumentType: bundle.instrumentType || 'investment'
    }))
    bundle.config = {
      ...(bundle.config || {}),
      remainingFaceHuf: buyResult.remainingFaceHuf,
      netProfitLossHuf: buyResult.netProfitLossHuf
    }
    bundle.updatedAt = new Date().toISOString()
  }
  for (const saleResult of result.sells) {
    const bundle = byId.get(saleResult.bundleId)
    if (!bundle) continue
    bundle.generatedFlows = saleResult.flows.map((flow, index) => ({
      ...flow,
      id: `${bundle.id}-flow-${index}`,
      sourceInstrumentId: bundle.id,
      sourceInstrumentType: bundle.instrumentType || 'investment'
    }))
    bundle.config = {
      ...(bundle.config || {}),
      saleSettleDate: saleResult.saleSettleDate,
      saleProceedsHuf: saleResult.saleProceedsHuf,
      netProfitLossHuf: saleResult.netProfitLossHuf
    }
    bundle.updatedAt = new Date().toISOString()
  }
  return positionBundles
}

/**
 * @param {object[]} allBundles
 * @param {{ marketFamily: string, marketSeriesId: string }} key
 * @param {string} asOfIso
 * @param {object|null} settlementCalendarFile
 * @param {string|null} excludeSaleBundleId
 */
export function availableFaceForPosition(
  allBundles,
  key,
  asOfIso,
  settlementCalendarFile = null,
  excludeSaleBundleId = null
) {
  const calendar =
    settlementCalendarFile && Array.isArray(settlementCalendarFile.years)
      ? businessCalendarFromYearBlocks(settlementCalendarFile.years)
      : []
  const position = bundlesForGovsecPosition(allBundles, key)
  const buys = []
  const sells = []
  for (const bundle of position) {
    if (isPrematureSaleLeg(bundle.config)) {
      if (excludeSaleBundleId && bundle.id === excludeSaleBundleId) continue
      sells.push(saleLegFromBundle(bundle))
    } else {
      buys.push(buyLotFromBundle(bundle))
    }
  }
  return availableFaceAsOf(buys, sells, asOfIso, calendar)
}

/**
 * Scale full-position face/accrued to a sold face fraction.
 * @param {{ faceHuf: number, accruedHuf?: number, kamatjuttatasDatesIso?: string[] }} resolved
 * @param {number} soldFaceHuf
 * @param {number} positionFaceHuf
 */
export function scaleEarlySaleFaceAndAccrued(resolved, soldFaceHuf, positionFaceHuf) {
  const fullFace = Number(resolved?.faceHuf)
  const sold = Number(soldFaceHuf)
  const positionFace = Number(positionFaceHuf)
  if (!Number.isFinite(fullFace) || fullFace <= 0) {
    return { ...resolved, faceHuf: sold }
  }
  // Prefer sold/position when selling a portion of holdings whose resolver used full principal.
  const basis =
    Number.isFinite(positionFace) && positionFace > 0 ? positionFace : fullFace
  if (!Number.isFinite(sold) || sold <= 0) {
    return { ...resolved, faceHuf: sold }
  }
  // Full exit: keep resolver accrued precision (no rounding drift).
  if (Math.abs(sold - basis) < 1e-9) {
    return {
      faceHuf: sold,
      accruedHuf: Number(resolved.accruedHuf || 0),
      kamatjuttatasDatesIso: resolved.kamatjuttatasDatesIso || []
    }
  }
  const factor = Math.min(1, Math.max(0, sold / basis))
  return {
    faceHuf: sold,
    accruedHuf: Math.round(Number(resolved.accruedHuf || 0) * factor),
    kamatjuttatasDatesIso: resolved.kamatjuttatasDatesIso || []
  }
}

/**
 * @param {number} saleFaceHuf
 * @param {number|string} denominationUnit
 */
export function assertSaleFaceDenomination(saleFaceHuf, denominationUnit) {
  const unit = Number(denominationUnit)
  const step = Number.isFinite(unit) && unit > 0 ? unit : 1
  if (!isMultipleOfDenomination(saleFaceHuf, step, { minimum: step })) {
    throw new Error(
      `Sold face must be a multiple of the denomination unit (${step} Ft).`
    )
  }
}

export {
  availableFaceAsOf,
  remainingFaceForBuyAsOf
}
