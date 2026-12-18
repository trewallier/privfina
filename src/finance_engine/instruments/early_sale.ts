/**
 * Commercial investment premature-sale cash-flow post-processing (ADR 0058).
 *
 * Family generators still emit full lifecycle flows; this module settles the
 * sale date on HU-VIBER, truncates later flows, and appends one sale inflow.
 */

import {
  rollBusinessDay,
  type BusinessDayHolidays
} from '../date_utils'
import type { CashFlow } from '../models'
import { CashFlowDirection } from '../models'
import { createCashFlow, sortCashFlowsByDate } from './common'
import { isInMappNetParWindow } from './mapp_sale_window'

export type EarlySalePriceModel =
  | 'clean-bid'
  | 'dirty-bid-plus-accrued'
  | 'mapp-window-or-dirty-bid'

export interface EarlySaleProceedsInput {
  faceHuf: number
  bidPct: number | null | undefined
  accruedHuf?: number | null
  priceModel: EarlySalePriceModel
  /** When priceModel is mapp-window-or-dirty-bid. */
  settleIso?: string
  kamatjuttatasDatesIso?: readonly string[]
  settlementCalendar?: BusinessDayHolidays
}

export interface ApplyPrematureSaleInput {
  saleDate: string
  settlementCalendar?: BusinessDayHolidays
  proceedsHuf: number
  category?: string
  description?: string
}

export interface ApplyPrematureSaleResult {
  saleSettleDate: string
  saleProceedsHuf: number
  flows: CashFlow[]
  netProfitLossHuf: number
}

/** Signed sum: inflows positive, outflows negative. */
export function signedCashFlowSum(flows: ReadonlyArray<CashFlow>): number {
  let total = 0
  for (const flow of flows) {
    const amount = Number(flow.amount) || 0
    total += flow.direction === CashFlowDirection.Inflow ? amount : -amount
  }
  return total
}

/**
 * Resolve settle ISO: following HU-VIBER business day (no-op when already open).
 */
export function resolveSaleSettleDate(
  saleDateIso: string,
  settlementCalendar: BusinessDayHolidays = []
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(saleDateIso || ''))) {
    throw new Error('saleDate must be an ISO date (YYYY-MM-DD).')
  }
  return rollBusinessDay(saleDateIso, 'following', settlementCalendar)
}

/**
 * Keep flows strictly before settle; append one sale inflow on settle.
 */
export function applyPrematureSaleToCashFlows(
  lifecycleFlows: ReadonlyArray<CashFlow>,
  input: ApplyPrematureSaleInput
): ApplyPrematureSaleResult {
  const saleSettleDate = resolveSaleSettleDate(input.saleDate, input.settlementCalendar)
  const proceeds = Number(input.proceedsHuf)
  if (!Number.isFinite(proceeds) || proceeds < 0) {
    throw new Error('sale proceeds must be a non-negative finite number.')
  }

  const kept = (Array.isArray(lifecycleFlows) ? lifecycleFlows : []).filter(
    (flow) => flow?.date && String(flow.date) < saleSettleDate
  )
  const saleFlow = createCashFlow(
    saleSettleDate,
    proceeds,
    CashFlowDirection.Inflow,
    input.category || 'investment',
    input.description || 'Premature sale'
  )
  const flows = sortCashFlowsByDate([...kept, saleFlow])
  return {
    saleSettleDate,
    saleProceedsHuf: proceeds,
    flows,
    netProfitLossHuf: signedCashFlowSum(flows)
  }
}

/**
 * Resolve dirty/clean sale proceeds from bid + accrued + optional MÁPP window.
 * Returns null when a required bid is missing (caller must not invent).
 */
export function resolveSaleProceedsHuf(input: EarlySaleProceedsInput): number | null {
  const face = Number(input.faceHuf)
  if (!Number.isFinite(face) || face < 0) {
    throw new Error('faceHuf must be a non-negative finite number.')
  }
  const accrued = Number(input.accruedHuf ?? 0)
  if (!Number.isFinite(accrued) || accrued < 0) {
    throw new Error('accruedHuf must be a non-negative finite number.')
  }

  if (input.priceModel === 'mapp-window-or-dirty-bid') {
    const inWindow =
      input.settleIso &&
      Array.isArray(input.kamatjuttatasDatesIso) &&
      isInMappNetParWindow(
        input.settleIso,
        input.kamatjuttatasDatesIso,
        input.settlementCalendar ?? []
      )
    if (inWindow) {
      return face + accrued
    }
  }

  const bid = input.bidPct
  if (bid == null || !Number.isFinite(Number(bid))) {
    return null
  }
  const clean = (face * Number(bid)) / 100

  if (input.priceModel === 'clean-bid') {
    return clean
  }

  // dirty-bid-plus-accrued and mapp outside window
  return clean + accrued
}

/**
 * Scale resolver face/accrued to a sold-face fraction (ADR 0059).
 * Full exit (sold ≈ basis) keeps accrued precision; partial uses sold/basis.
 */
export function scaleFaceAndAccruedForSoldFace(
  resolved: {
    faceHuf: number
    accruedHuf?: number
    kamatjuttatasDatesIso?: readonly string[]
  },
  soldFaceHuf: number,
  positionFaceHuf?: number
): {
  faceHuf: number
  accruedHuf: number
  kamatjuttatasDatesIso: string[]
} {
  const fullFace = Number(resolved?.faceHuf)
  const sold = Number(soldFaceHuf)
  const positionFace = Number(positionFaceHuf)
  const dates = Array.isArray(resolved?.kamatjuttatasDatesIso)
    ? [...resolved.kamatjuttatasDatesIso]
    : []
  if (!Number.isFinite(fullFace) || fullFace <= 0) {
    return { faceHuf: sold, accruedHuf: Number(resolved?.accruedHuf || 0), kamatjuttatasDatesIso: dates }
  }
  const basis =
    Number.isFinite(positionFace) && positionFace > 0 ? positionFace : fullFace
  if (!Number.isFinite(sold) || sold <= 0) {
    return { faceHuf: sold, accruedHuf: 0, kamatjuttatasDatesIso: dates }
  }
  if (Math.abs(sold - basis) < 1e-9) {
    return {
      faceHuf: sold,
      accruedHuf: Number(resolved.accruedHuf || 0),
      kamatjuttatasDatesIso: dates
    }
  }
  const factor = Math.min(1, Math.max(0, sold / basis))
  return {
    faceHuf: sold,
    accruedHuf: Math.round(Number(resolved.accruedHuf || 0) * factor),
    kamatjuttatasDatesIso: dates
  }
}

/**
 * True when an investment bundle already has a premature-sale (or other)
 * terminal exit inflow on or before asOf — used to stop ADR 0051 bid marks
 * even when sale proceeds ≠ face.
 */
export function hasPrematureSaleThrough(
  cashFlows: ReadonlyArray<{ date?: string; direction?: string; description?: string }>,
  asOfIso: string,
  saleSettleDate?: string | null
): boolean {
  if (!asOfIso) return false
  if (saleSettleDate && String(saleSettleDate) <= String(asOfIso)) {
    return true
  }
  for (const flow of cashFlows || []) {
    if (!flow?.date || String(flow.date) > String(asOfIso)) continue
    const direction = String(flow.direction || '')
    if (direction !== 'inflow' && direction !== 'Inflow') continue
    const description = String(flow.description || '')
    if (/premature sale/i.test(description)) {
      return true
    }
  }
  return false
}
