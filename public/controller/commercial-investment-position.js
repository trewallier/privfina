/**
 * Commercial govsec offering-position helpers (ADR 0059).
 * Buy/sell legs stay separate instrument bundles; engine reconcile owns face math.
 */
import {
  availableFaceAsOf,
  reconcileGovsecPosition,
  remainingFaceForBuyAsOf,
  businessCalendarFromYearBlocks,
  resolveSaleSettleDate,
  scaleFaceAndAccruedForSoldFace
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

function plainFlow(flow) {
  return {
    date: flow.date,
    amount: flow.amount,
    direction: flow.direction,
    category: flow.category,
    description: flow.description
  }
}

function calendarFromFile(settlementCalendarFile) {
  return settlementCalendarFile && Array.isArray(settlementCalendarFile.years)
    ? businessCalendarFromYearBlocks(settlementCalendarFile.years)
    : []
}

/**
 * Persist the unsold full lifecycle used as reconcile input (ADR 0059).
 * Call whenever a buy is freshly generated — never overwrite with scaled flows.
 * @param {object} bundle
 */
export function stampBuyLifecycleSource(bundle) {
  if (!bundle || isPrematureSaleLeg(bundle.config)) return bundle
  const flows = Array.isArray(bundle.generatedFlows) ? bundle.generatedFlows : []
  bundle.config = {
    ...(bundle.config || {}),
    lifecycleSourceFlows: flows.map(plainFlow)
  }
  return bundle
}

/**
 * @param {object} bundle
 */
export function buyLotFromBundle(bundle) {
  const config = bundle.config || {}
  const source =
    Array.isArray(config.lifecycleSourceFlows) && config.lifecycleSourceFlows.length > 0
      ? config.lifecycleSourceFlows
      : Array.isArray(bundle.generatedFlows)
        ? bundle.generatedFlows
        : []
  return {
    bundleId: bundle.id,
    purchaseIso: purchaseIsoFromConfig(config),
    originalFaceHuf: originalFaceFromConfig(config),
    lifecycleFlows: source.map(plainFlow),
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
 * Moves the premature-sale inflow onto the sell leg; stamps buy lifecycle source.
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
  const saleProceedsHuf = Number(config.saleProceedsHuf) || 0
  const saleSettleDate = String(config.saleSettleDate || saleDate).trim()
  const sellId = typeof createId === 'function' ? createId() : `${buyBundle.id}-sale`

  const buyFlows = Array.isArray(buyBundle.generatedFlows) ? [...buyBundle.generatedFlows] : []
  const saleInflows = buyFlows.filter((flow) =>
    /premature sale/i.test(String(flow.description || ''))
  )
  const remainingBuyFlows = buyFlows.filter(
    (flow) => !/premature sale/i.test(String(flow.description || ''))
  )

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
      saleSettleDate,
      saleProceedsHuf,
      saleBidPct: config.saleBidPct,
      salePriceModel: config.salePriceModel,
      netProfitLossHuf: saleProceedsHuf,
      category: config.category || 'investment',
      maturityDate: config.maturityDate || config.dueDate,
      productCode: config.productCode || config.subtype
    },
    generatedFlows:
      saleInflows.length > 0
        ? saleInflows.map((flow, index) => ({
            ...plainFlow(flow),
            id: `${sellId}-flow-${index}`,
            sourceInstrumentId: sellId,
            sourceInstrumentType: 'investment'
          }))
        : saleProceedsHuf > 0
          ? [
              {
                date: saleSettleDate,
                amount: saleProceedsHuf,
                direction: 'inflow',
                category: config.category || 'investment',
                description: PREMATURE_SALE_DESCRIPTION,
                id: `${sellId}-flow-0`,
                sourceInstrumentId: sellId,
                sourceInstrumentType: 'investment'
              }
            ]
          : [],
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
  buyBundle.generatedFlows = remainingBuyFlows
  stampBuyLifecycleSource(buyBundle)

  return { buyBundle, sellBundle }
}

/**
 * Rebind saleAllRemainingBound faces to available face as of each sale settle date.
 * @param {object[]} buys engine buy lots
 * @param {object[]} sells engine sale legs
 * @param {unknown[]} calendar
 */
function rebindSaleAllRemainingFaces(buys, sells, calendar) {
  const ordered = [...sells].sort((a, b) => {
    const settleA = resolveSaleSettleDate(a.saleDate, calendar)
    const settleB = resolveSaleSettleDate(b.saleDate, calendar)
    if (settleA !== settleB) return settleA.localeCompare(settleB)
    return String(a.bundleId).localeCompare(String(b.bundleId))
  })
  const rebound = []
  for (const sale of ordered) {
    if (!sale.saleAllRemainingBound) {
      rebound.push(sale)
      continue
    }
    const settleIso = resolveSaleSettleDate(sale.saleDate, calendar)
    const face = availableFaceAsOf(buys, rebound, settleIso, calendar)
    const priorFace = Number(sale.saleFaceHuf) || 0
    // Without live quotes at reconcile time, scale stored proceeds with rebound face
    // so face-in / price-out stay aligned (full bid/accrued reprice stays on composer save).
    const factor = priorFace > 0 ? face / priorFace : 1
    const proceedsHuf = (Number(sale.proceedsHuf) || 0) * factor
    rebound.push({ ...sale, saleFaceHuf: face, proceedsHuf })
  }
  return rebound
}

/**
 * @param {object[]} positionBundles buy + sell legs for one offering
 * @param {object|null} settlementCalendarFile
 */
export function reconcileGovsecPositionBundles(
  positionBundles,
  settlementCalendarFile = null
) {
  const calendar = calendarFromFile(settlementCalendarFile)

  const buys = []
  const sells = []
  const byId = new Map()
  for (const bundle of positionBundles || []) {
    byId.set(bundle.id, bundle)
    if (isPrematureSaleLeg(bundle.config)) {
      sells.push(saleLegFromBundle(bundle))
    } else {
      if (
        !Array.isArray(bundle.config?.lifecycleSourceFlows) ||
        bundle.config.lifecycleSourceFlows.length === 0
      ) {
        stampBuyLifecycleSource(bundle)
      }
      buys.push(buyLotFromBundle(bundle))
    }
  }

  if (buys.length === 0) {
    return positionBundles
  }

  const reboundSells = rebindSaleAllRemainingFaces(buys, sells, calendar)
  const result = reconcileGovsecPosition({
    buys,
    sells: reboundSells,
    settlementCalendar: calendar
  })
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
    const rebound = reboundSells.find((sale) => sale.bundleId === saleResult.bundleId)
    bundle.generatedFlows = saleResult.flows.map((flow, index) => ({
      ...flow,
      id: `${bundle.id}-flow-${index}`,
      sourceInstrumentId: bundle.id,
      sourceInstrumentType: bundle.instrumentType || 'investment'
    }))
    bundle.config = {
      ...(bundle.config || {}),
      saleFaceHuf: rebound?.saleFaceHuf ?? bundle.config?.saleFaceHuf,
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
 * @param {string} asOfIso sale or settle ISO — prefer settle (ADR 0059)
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
  const calendar = calendarFromFile(settlementCalendarFile)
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
 * Scale full-position face/accrued to a sold face fraction (engine helper).
 * @param {{ faceHuf: number, accruedHuf?: number, kamatjuttatasDatesIso?: string[] }} resolved
 * @param {number} soldFaceHuf
 * @param {number} positionFaceHuf
 */
export function scaleEarlySaleFaceAndAccrued(resolved, soldFaceHuf, positionFaceHuf) {
  return scaleFaceAndAccruedForSoldFace(resolved, soldFaceHuf, positionFaceHuf)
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

/**
 * Resolve HU-VIBER settle ISO for a sale date (SPA convenience).
 * @param {string} saleDateIso
 * @param {object|null} settlementCalendarFile
 */
export function settleIsoForSaleDate(saleDateIso, settlementCalendarFile = null) {
  return resolveSaleSettleDate(saleDateIso, calendarFromFile(settlementCalendarFile))
}

/**
 * Migrate ADR 0058 inline sales across a bag of bundles, then reconcile each offering.
 * @param {object[]} bundles
 * @param {() => string} createId
 * @param {object|null} settlementCalendarFile
 */
export function migrateAndReconcileInlineSales(
  bundles,
  createId,
  settlementCalendarFile = null
) {
  const next = []
  let changed = false
  for (const bundle of bundles || []) {
    const draft = migrateInlineSaleToSellLegDraft(bundle, createId)
    if (draft) {
      next.push(draft.buyBundle, draft.sellBundle)
      changed = true
    } else {
      next.push(bundle)
    }
  }
  if (!changed) {
    return { bundles: next, changed: false }
  }

  const seenKeys = new Set()
  for (const bundle of next) {
    const key = govsecPositionKey(bundle.config)
    if (!key) continue
    const systemKey = govsecPositionSystemKey(key)
    if (seenKeys.has(systemKey)) continue
    seenKeys.add(systemKey)
    const position = bundlesForGovsecPosition(next, key)
    reconcileGovsecPositionBundles(position, settlementCalendarFile)
  }
  return { bundles: next, changed: true }
}

export {
  availableFaceAsOf,
  remainingFaceForBuyAsOf,
  resolveSaleSettleDate,
  scaleFaceAndAccruedForSoldFace
}
