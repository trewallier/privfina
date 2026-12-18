/**
 * Commercial government-security position holdings (ADR 0059).
 *
 * Product YAML owns family sale rules (`secondaryMarket`); this module owns
 * lot / sale ledger math: available face, FIFO allocation across buys, and
 * scaling remaining lifecycle flows after partial sells.
 */

import type { BusinessDayHolidays } from '../date_utils'
import type { CashFlow } from '../models'
import { CashFlowDirection } from '../models'
import { createCashFlow, sortCashFlowsByDate } from './common'
import {
  resolveSaleSettleDate,
  signedCashFlowSum,
  type EarlySalePriceModel
} from './early_sale'

export interface GovsecPositionKey {
  marketFamily: string
  marketSeriesId: string
}

export interface GovsecBuyLot {
  bundleId: string
  purchaseIso: string
  originalFaceHuf: number
  /** Full lifecycle flows before any premature-sale scaling. */
  lifecycleFlows: ReadonlyArray<CashFlow>
  category?: string
}

export interface GovsecSaleLeg {
  bundleId: string
  saleDate: string
  saleFaceHuf: number
  /** When true, callers should rebind saleFaceHuf to availableFaceAsOf before reconcile. */
  saleAllRemainingBound?: boolean
  proceedsHuf: number
  category?: string
  description?: string
}

export interface FifoSaleAllocation {
  buyBundleId: string
  soldFaceHuf: number
  remainingFaceHuf: number
}

export interface BuyLotReconcileResult {
  bundleId: string
  originalFaceHuf: number
  remainingFaceHuf: number
  flows: CashFlow[]
  netProfitLossHuf: number
}

export interface SaleLegReconcileResult {
  bundleId: string
  saleSettleDate: string
  saleFaceHuf: number
  saleProceedsHuf: number
  flows: CashFlow[]
  allocations: FifoSaleAllocation[]
  netProfitLossHuf: number
}

export interface ReconcileGovsecPositionInput {
  buys: ReadonlyArray<GovsecBuyLot>
  sells: ReadonlyArray<GovsecSaleLeg>
  settlementCalendar?: BusinessDayHolidays
}

export interface ReconcileGovsecPositionResult {
  buys: BuyLotReconcileResult[]
  sells: SaleLegReconcileResult[]
}

function assertNonNegativeFace(value: number, label: string): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`${label} must be a non-negative finite number.`)
  }
  return n
}

function sortBuysFifo(buys: ReadonlyArray<GovsecBuyLot>): GovsecBuyLot[] {
  return [...buys].sort((a, b) => {
    const byDate = String(a.purchaseIso).localeCompare(String(b.purchaseIso))
    if (byDate !== 0) return byDate
    return String(a.bundleId).localeCompare(String(b.bundleId))
  })
}

function sortSellsChronological(sells: ReadonlyArray<GovsecSaleLeg>): GovsecSaleLeg[] {
  return [...sells].sort((a, b) => {
    const byDate = String(a.saleDate).localeCompare(String(b.saleDate))
    if (byDate !== 0) return byDate
    return String(a.bundleId).localeCompare(String(b.bundleId))
  })
}

/**
 * Face still held as of asOfIso (exclusive of sells that settle on or before asOf).
 * Buys contribute from their purchaseIso onward.
 */
export function availableFaceAsOf(
  buys: ReadonlyArray<GovsecBuyLot>,
  sells: ReadonlyArray<GovsecSaleLeg>,
  asOfIso: string,
  settlementCalendar: BusinessDayHolidays = []
): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(asOfIso || ''))) {
    throw new Error('asOfIso must be an ISO date (YYYY-MM-DD).')
  }
  let face = 0
  for (const buy of buys) {
    if (String(buy.purchaseIso) <= String(asOfIso)) {
      face += assertNonNegativeFace(buy.originalFaceHuf, 'originalFaceHuf')
    }
  }
  for (const sale of sells) {
    const settle = resolveSaleSettleDate(sale.saleDate, settlementCalendar)
    if (settle <= String(asOfIso)) {
      face -= assertNonNegativeFace(sale.saleFaceHuf, 'saleFaceHuf')
    }
  }
  return face
}

/**
 * Allocate a single sale face across buy lots FIFO using remaining faces.
 * Mutates remainingByBuyId in place.
 */
export function allocateSaleFaceFifo(
  orderedBuys: ReadonlyArray<GovsecBuyLot>,
  remainingByBuyId: Map<string, number>,
  soldFaceHuf: number
): FifoSaleAllocation[] {
  let left = assertNonNegativeFace(soldFaceHuf, 'saleFaceHuf')
  const allocations: FifoSaleAllocation[] = []
  for (const buy of orderedBuys) {
    if (left <= 0) break
    const remaining = remainingByBuyId.get(buy.bundleId) ?? 0
    if (remaining <= 0) continue
    const take = Math.min(remaining, left)
    const nextRemaining = remaining - take
    remainingByBuyId.set(buy.bundleId, nextRemaining)
    allocations.push({
      buyBundleId: buy.bundleId,
      soldFaceHuf: take,
      remainingFaceHuf: nextRemaining
    })
    left -= take
  }
  if (left > 1e-9) {
    throw new Error(
      `Sale face exceeds available holdings by ${left} HUF (FIFO allocation shortfall).`
    )
  }
  return allocations
}

export function allocateSalesFifo(
  buys: ReadonlyArray<GovsecBuyLot>,
  sells: ReadonlyArray<GovsecSaleLeg>,
  settlementCalendar: BusinessDayHolidays = []
): Map<string, FifoSaleAllocation[]> {
  const orderedBuys = sortBuysFifo(buys)
  const remainingByBuyId = new Map<string, number>()
  for (const buy of orderedBuys) {
    remainingByBuyId.set(
      buy.bundleId,
      assertNonNegativeFace(buy.originalFaceHuf, 'originalFaceHuf')
    )
  }

  const bySaleId = new Map<string, FifoSaleAllocation[]>()
  for (const sale of sortSellsChronological(sells)) {
    // Ensure sale cannot consume face from buys purchased on/after settle.
    const settle = resolveSaleSettleDate(sale.saleDate, settlementCalendar)
    const eligibleBuys = orderedBuys.filter((buy) => String(buy.purchaseIso) < settle)
    let available = 0
    for (const buy of eligibleBuys) {
      available += remainingByBuyId.get(buy.bundleId) ?? 0
    }
    const face = assertNonNegativeFace(sale.saleFaceHuf, 'saleFaceHuf')
    if (face > available + 1e-9) {
      throw new Error(
        `Sale face ${face} exceeds available face ${available} as of settle ${settle}.`
      )
    }
    bySaleId.set(sale.bundleId, allocateSaleFaceFifo(eligibleBuys, remainingByBuyId, face))
  }
  return bySaleId
}

function scaleAmount(amount: number, factor: number): number {
  if (!Number.isFinite(amount)) return amount
  if (factor === 0) return 0
  if (factor === 1) return amount
  return Math.round(amount * factor)
}

/**
 * Keep flows before settle at full size; scale later flows by remaining/original.
 * When remaining is 0, drop post-settle flows (full exit for that lot).
 * Does not append a sale inflow — sale inflows live on sell legs.
 */
export function scaleLifecycleFlowsAfterPartialSale(
  lifecycleFlows: ReadonlyArray<CashFlow>,
  input: {
    settleIso: string
    soldFaceHuf: number
    originalFaceHuf: number
  }
): CashFlow[] {
  const original = assertNonNegativeFace(input.originalFaceHuf, 'originalFaceHuf')
  const sold = assertNonNegativeFace(input.soldFaceHuf, 'soldFaceHuf')
  if (sold > original + 1e-9) {
    throw new Error('soldFaceHuf cannot exceed originalFaceHuf for a single lot.')
  }
  const remaining = original - sold
  const settleIso = String(input.settleIso || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(settleIso)) {
    throw new Error('settleIso must be an ISO date (YYYY-MM-DD).')
  }

  const kept: CashFlow[] = []
  for (const flow of lifecycleFlows || []) {
    if (!flow?.date) continue
    if (String(flow.date) < settleIso) {
      kept.push({ ...flow })
      continue
    }
    if (remaining <= 0) {
      continue
    }
    const factor = original === 0 ? 0 : remaining / original
    kept.push({
      ...flow,
      amount: scaleAmount(Number(flow.amount) || 0, factor)
    })
  }
  return sortCashFlowsByDate(kept)
}

/**
 * Apply all FIFO sales to each buy's lifecycle, and emit sale-leg proceeds flows.
 */
export function reconcileGovsecPosition(
  input: ReconcileGovsecPositionInput
): ReconcileGovsecPositionResult {
  const buys = Array.isArray(input.buys) ? input.buys : []
  const sells = Array.isArray(input.sells) ? input.sells : []
  const calendar = input.settlementCalendar ?? []

  const allocationsBySale = allocateSalesFifo(buys, sells, calendar)
  const soldTotalByBuy = new Map<string, number>()
  const settleEventsByBuy = new Map<string, Array<{ settleIso: string; soldFaceHuf: number }>>()

  for (const sale of sortSellsChronological(sells)) {
    const settleIso = resolveSaleSettleDate(sale.saleDate, calendar)
    const allocations = allocationsBySale.get(sale.bundleId) || []
    for (const alloc of allocations) {
      soldTotalByBuy.set(
        alloc.buyBundleId,
        (soldTotalByBuy.get(alloc.buyBundleId) || 0) + alloc.soldFaceHuf
      )
      const events = settleEventsByBuy.get(alloc.buyBundleId) || []
      events.push({ settleIso, soldFaceHuf: alloc.soldFaceHuf })
      settleEventsByBuy.set(alloc.buyBundleId, events)
    }
  }

  const buyResults: BuyLotReconcileResult[] = buys.map((buy) => {
    const original = assertNonNegativeFace(buy.originalFaceHuf, 'originalFaceHuf')
    const events = [...(settleEventsByBuy.get(buy.bundleId) || [])].sort((a, b) =>
      a.settleIso.localeCompare(b.settleIso)
    )
    let flows: CashFlow[] = (buy.lifecycleFlows ?? []).map((flow: CashFlow) => ({ ...flow }))
    let remaining = original
    for (const event of events) {
      const sold = Math.min(event.soldFaceHuf, remaining)
      flows = scaleLifecycleFlowsAfterPartialSale(flows, {
        settleIso: event.settleIso,
        soldFaceHuf: sold,
        originalFaceHuf: remaining
      })
      // After first scale, "original" for next sale on this lot is prior remaining.
      remaining -= sold
    }
    return {
      bundleId: buy.bundleId,
      originalFaceHuf: original,
      remainingFaceHuf: remaining,
      flows,
      netProfitLossHuf: signedCashFlowSum(flows)
    }
  })

  const saleResults: SaleLegReconcileResult[] = sells.map((sale) => {
    const saleSettleDate = resolveSaleSettleDate(sale.saleDate, calendar)
    const proceeds = assertNonNegativeFace(sale.proceedsHuf, 'proceedsHuf')
    const saleFlow = createCashFlow(
      saleSettleDate,
      proceeds,
      CashFlowDirection.Inflow,
      sale.category || 'investment',
      sale.description || 'Premature sale'
    )
    const flows = [saleFlow]
    return {
      bundleId: sale.bundleId,
      saleSettleDate,
      saleFaceHuf: assertNonNegativeFace(sale.saleFaceHuf, 'saleFaceHuf'),
      saleProceedsHuf: proceeds,
      flows,
      allocations: allocationsBySale.get(sale.bundleId) || [],
      netProfitLossHuf: signedCashFlowSum(flows)
    }
  })

  return { buys: buyResults, sells: saleResults }
}

/**
 * Remaining face for a buy after all sales that settle on or before asOfIso.
 */
export function remainingFaceForBuyAsOf(
  buy: GovsecBuyLot,
  sells: ReadonlyArray<GovsecSaleLeg>,
  buys: ReadonlyArray<GovsecBuyLot>,
  asOfIso: string,
  settlementCalendar: BusinessDayHolidays = []
): number {
  const allocationsBySale = allocateSalesFifo(buys, sells, settlementCalendar)
  let remaining = assertNonNegativeFace(buy.originalFaceHuf, 'originalFaceHuf')
  for (const sale of sortSellsChronological(sells)) {
    const settle = resolveSaleSettleDate(sale.saleDate, settlementCalendar)
    if (settle > String(asOfIso)) continue
    for (const alloc of allocationsBySale.get(sale.bundleId) || []) {
      if (alloc.buyBundleId === buy.bundleId) {
        remaining -= alloc.soldFaceHuf
      }
    }
  }
  return Math.max(0, remaining)
}

export type { EarlySalePriceModel }
