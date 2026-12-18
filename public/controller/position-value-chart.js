/**
 * Visualization Workspace position-value series adapter (ADR 0051 / ROADMAP §5g Feature B).
 * Builds engine PositionValueItemInput rows and merges onto cumulative point rows.
 */

import {
  buildPositionValueSeries,
  mergePositionValueIntoCumulativeSeries
} from '@finance_engine/instruments/position_value'
import { hasPrematureSaleThrough } from '@finance_engine/browser'
import { expandRecurringFlowsCached } from '../flows.js'
import { sharedEvalResultCache } from '../eval-cache.js'
import { getCommercialLoanCommercialBlocks } from './commercial-loan-commercial-blocks.js'
import {
  createMarketDataLoader,
  findQuoteOnOrBefore
} from './market-data-loader.js'

/**
 * @param {Record<string, unknown>|null|undefined} config
 * @returns {import('@finance_engine/instruments/loan').LoanInstrumentInput | null}
 */
function loanInputFromBundleConfig(config) {
  if (!config || config.principal == null || !config.startDate) {
    return null
  }
  const principal = Number(config.principal)
  const annualRate = Number(config.annualRate)
  const termMonths = Number(config.termMonths)
  const repaymentDayOfMonth = Number(config.repaymentDayOfMonth)
  if (
    !Number.isFinite(principal) ||
    !Number.isFinite(annualRate) ||
    !Number.isFinite(termMonths) ||
    !Number.isFinite(repaymentDayOfMonth)
  ) {
    return null
  }
  return {
    principal,
    annualRate,
    termMonths,
    startDate: String(config.startDate),
    repaymentDayOfMonth,
    gracePeriodMonths: Number(config.gracePeriodMonths) || 0,
    capitalizeInterestAtGraceEnd: config.capitalizeInterestAtGraceEnd === true,
    interestDayCountConvention: config.interestDayCountConvention || '30/360',
    paymentRounding: config.paymentRounding || 'none',
    includeDisbursement: config.includeDisbursement !== false,
    category: config.category || 'loan',
    description: config.description
  }
}

/**
 * Evaluable on-event prepayment fee defs only (avoid other on-event fee types).
 * @param {string|null|undefined} productCode
 */
function prepaymentFeesForCommercialLoan(productCode) {
  if (!productCode) {
    return []
  }
  const blocks = getCommercialLoanCommercialBlocks(productCode)
  return (blocks.fees || []).filter((fee) => fee && fee.type === 'prepayment')
}

/**
 * Face/notional HUF for v1 clean bid mark (ADR 0051).
 * @param {Record<string, unknown>} config
 */
function resolveInvestmentFaceHuf(config) {
  if (String(config?.legKind || '') === 'premature-sale') {
    return null
  }
  const remaining = Number(config?.remainingFaceHuf)
  if (Number.isFinite(remaining) && remaining >= 0) {
    return remaining > 0 ? remaining : null
  }
  const face = Number(config?.principal)
  return Number.isFinite(face) && face > 0 ? face : null
}

function isInflowDirection(direction) {
  return direction === 'inflow' || direction === 'Inflow'
}

/**
 * True when a face/notional redemption inflow already appears on or before asOf
 * (ADR 0051: do not mark after terminal redemption is in cash flows).
 * @param {Array<{ date?: string, amount?: number, direction?: string }>|null|undefined} cashFlows
 * @param {string} asOfIso
 * @param {number} faceHuf
 */
export function hasTerminalRedemptionThrough(cashFlows, asOfIso, faceHuf) {
  if (!Array.isArray(cashFlows) || !asOfIso || faceHuf == null || !Number.isFinite(faceHuf)) {
    return false
  }
  for (const flow of cashFlows) {
    if (!flow?.date || String(flow.date) > String(asOfIso)) {
      continue
    }
    if (!isInflowDirection(flow.direction)) {
      continue
    }
    const amount = Number(flow.amount)
    if (Number.isFinite(amount) && Math.abs(amount - faceHuf) <= 0.01) {
      return true
    }
  }
  return false
}

/**
 * ADR 0058: thin re-export of engine `hasPrematureSaleThrough` for chart callers.
 */
export function hasPrematureSaleExitThrough(cashFlows, asOfIso, saleSettleDate = null) {
  return hasPrematureSaleThrough(cashFlows || [], asOfIso, saleSettleDate)
}

/**
 * @param {{
 *   quotesFile?: { cols?: string[], rows?: unknown[][] }|null,
 *   faceHuf?: number|null,
 *   maturityIso?: string|null,
 *   cashFlows?: Array<{ date?: string, amount?: number, direction?: string }>|null
 * }} options
 * @returns {(asOfIso: string) => number | null}
 */
export function createInvestmentMarkInjector({
  quotesFile = null,
  faceHuf = null,
  maturityIso = null,
  cashFlows = null,
  saleSettleDate = null
} = {}) {
  return (asOfIso) => {
    if (!asOfIso || faceHuf == null || !Number.isFinite(faceHuf)) {
      return null
    }
    if (maturityIso && String(asOfIso) >= String(maturityIso)) {
      return null
    }
    if (hasPrematureSaleExitThrough(cashFlows, asOfIso, saleSettleDate)) {
      return null
    }
    if (hasTerminalRedemptionThrough(cashFlows, asOfIso, faceHuf)) {
      return null
    }
    const hit = findQuoteOnOrBefore(quotesFile, asOfIso)
    const bid = hit?.quote?.bid
    if (bid == null || !Number.isFinite(Number(bid))) {
      return null
    }
    return (faceHuf * Number(bid)) / 100
  }
}

/**
 * @param {{
 *   oneTimeFlows?: object[],
 *   recurringFlows?: object[],
 *   instrumentBundles?: object[],
 *   rangeEnd?: string,
 *   quoteFilesByBundleId?: Map<string, object|null>|Record<string, object|null>
 * }} args
 */
export function buildPositionValueItems({
  oneTimeFlows = [],
  recurringFlows = [],
  instrumentBundles = [],
  rangeEnd = '',
  quoteFilesByBundleId = new Map()
} = {}) {
  /** @type {import('@finance_engine/instruments/position_value').PositionValueItemInput[]} */
  const items = []

  for (const flow of oneTimeFlows) {
    if (!flow?.id || !flow.date) {
      continue
    }
    items.push({
      id: flow.id,
      kind: 'cashflow-only',
      cashFlows: [flow]
    })
  }

  for (const definition of recurringFlows) {
    if (!definition?.id) {
      continue
    }
    const start = String(definition.startDate || '').trim()
    const end = String(rangeEnd || definition.endDate || start).trim()
    let cashFlows = []
    if (start && end && start <= end) {
      try {
        cashFlows = expandRecurringFlowsCached(
          definition,
          start,
          end,
          sharedEvalResultCache
        )
      } catch {
        cashFlows = []
      }
    }
    items.push({
      id: definition.id,
      kind: 'cashflow-only',
      cashFlows
    })
  }

  for (const bundle of instrumentBundles) {
    if (!bundle?.id) {
      continue
    }
    const cashFlows = Array.isArray(bundle.generatedFlows) ? bundle.generatedFlows : []
    const config = bundle.config && typeof bundle.config === 'object' ? bundle.config : {}

    if (bundle.instrumentType === 'loan') {
      const loan = loanInputFromBundleConfig(config)
      items.push({
        id: bundle.id,
        kind: 'loan',
        cashFlows,
        ...(loan ? { loan } : {}),
        loanFees: prepaymentFeesForCommercialLoan(config.commercialProductCode)
      })
      continue
    }

    if (bundle.instrumentType === 'investment') {
      const seriesId = String(config.marketSeriesId || '').trim()
      const family = String(config.marketFamily || '').trim()
      if (seriesId && family) {
        const quoteFiles =
          quoteFilesByBundleId instanceof Map
            ? quoteFilesByBundleId.get(bundle.id)
            : quoteFilesByBundleId?.[bundle.id]
        const faceHuf = resolveInvestmentFaceHuf(config)
        const maturityIso = String(config.dueDate || config.maturityDate || '').trim() || null
        const remainingFace = resolveInvestmentFaceHuf(config)
        // Stop marks when remaining face is 0; do not treat partial sells as full exit via saleSettleDate on buys.
        const saleSettleDate =
          remainingFace == null
            ? String(config.saleSettleDate || config.saleDate || '').trim() || null
            : null
        items.push({
          id: bundle.id,
          kind: 'commercial-investment',
          cashFlows,
          getInvestmentMarkHuf: createInvestmentMarkInjector({
            quotesFile: quoteFiles || null,
            faceHuf: remainingFace ?? faceHuf,
            maturityIso,
            cashFlows,
            saleSettleDate
          })
        })
        continue
      }
    }

    items.push({
      id: bundle.id,
      kind: 'cashflow-only',
      cashFlows
    })
  }

  return items
}

/**
 * Soft-load published quote files for commercial holdings with market identity.
 * @param {object[]} instrumentBundles
 * @param {ReturnType<typeof createMarketDataLoader>} [loader]
 * @returns {Promise<Map<string, object|null>>}
 */
export async function loadCommercialInvestmentQuoteFiles(
  instrumentBundles = [],
  loader = createMarketDataLoader()
) {
  /** @type {Map<string, object|null>} */
  const byId = new Map()
  const jobs = []
  for (const bundle of instrumentBundles) {
    if (!bundle?.id || bundle.instrumentType !== 'investment') {
      continue
    }
    const config = bundle.config || {}
    const seriesId = String(config.marketSeriesId || '').trim()
    const family = String(config.marketFamily || '').trim()
    if (!seriesId || !family) {
      continue
    }
    jobs.push(
      Promise.resolve(loader.loadQuotes(family, seriesId))
        .then((quotes) => {
          byId.set(bundle.id, quotes || null)
        })
        .catch(() => {
          byId.set(bundle.id, null)
        })
    )
  }
  await Promise.all(jobs)
  return byId
}

/**
 * Merge position-value onto an existing cumulative total-amount series.
 * @param {{
 *   cumulativeSeries: Array<{ date: string, cumulativeTotal: number }>,
 *   oneTimeFlows?: object[],
 *   recurringFlows?: object[],
 *   instrumentBundles?: object[],
 *   rangeEnd?: string,
 *   quoteFilesByBundleId?: Map<string, object|null>|Record<string, object|null>
 * }} args
 */
export function mergePositionValueSeries({
  cumulativeSeries,
  oneTimeFlows = [],
  recurringFlows = [],
  instrumentBundles = [],
  rangeEnd = '',
  quoteFilesByBundleId = new Map()
}) {
  const dates = (cumulativeSeries || []).map((point) => point.date)
  const items = buildPositionValueItems({
    oneTimeFlows,
    recurringFlows,
    instrumentBundles,
    rangeEnd,
    quoteFilesByBundleId
  })
  const positionSeries = buildPositionValueSeries(items, dates)
  return mergePositionValueIntoCumulativeSeries(cumulativeSeries, positionSeries)
}

/**
 * Async enrichment used by the viz refresh path.
 * Soft-fails missing market files → CF-only marks (series still plots).
 */
export async function enrichCumulativeSeriesWithPositionValue({
  cumulativeSeries,
  oneTimeFlows = [],
  recurringFlows = [],
  instrumentBundles = [],
  rangeEnd = '',
  marketDataLoader = createMarketDataLoader()
} = {}) {
  const quoteFilesByBundleId = await loadCommercialInvestmentQuoteFiles(
    instrumentBundles,
    marketDataLoader
  )
  return mergePositionValueSeries({
    cumulativeSeries,
    oneTimeFlows,
    recurringFlows,
    instrumentBundles,
    rangeEnd,
    quoteFilesByBundleId
  })
}
