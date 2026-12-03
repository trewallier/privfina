/**
 * Pluggable chart item valuation / position-value series (ADR 0051 / ROADMAP §5g Feature B).
 */

import type { LoanInstrumentInput } from '../interfaces'
import type { CashFlow } from '../models'
import { CashFlowDirection } from '../models'
import { remainingPrincipalAsOf } from './loan'
import type { ProductFeeDefinition } from './loan_fees'
import {
  evaluatePrepaymentExitFee,
  findEvaluablePrepaymentFee
} from './loan_fees'

export type PositionValueItemKind = 'loan' | 'commercial-investment' | 'cashflow-only'

export interface PositionValueItemInput {
  /** Stable id for tests / debugging (flow id or bundle id). */
  id: string
  kind: PositionValueItemKind
  cashFlows: ReadonlyArray<CashFlow>
  /** Required when kind === 'loan'. */
  loan?: LoanInstrumentInput
  /** Optional product fee list for evaluable on-event prepayment. */
  loanFees?: readonly ProductFeeDefinition[]
  /**
   * Browser-injected capital regained (HUF) for as-of day.
   * Return null/undefined when no mark (missing bid / unknown exit).
   */
  getInvestmentMarkHuf?: (asOfIso: string) => number | null | undefined
}

export interface ItemValuationPolicy {
  contributionAt(item: PositionValueItemInput, asOfIso: string): number
}

export interface PositionValuePoint {
  date: string
  positionValue: number
}

function signedCashFlowAmount(cashFlow: CashFlow): number {
  return cashFlow.direction === CashFlowDirection.Inflow ? cashFlow.amount : -cashFlow.amount
}

/** Signed cash-flow total of an item through `asOfIso` (inclusive). */
export function cashFlowTotalThrough(
  cashFlows: ReadonlyArray<CashFlow>,
  asOfIso: string
): number {
  let total = 0
  for (const flow of cashFlows) {
    if (flow.date > asOfIso) {
      continue
    }
    total += signedCashFlowAmount(flow)
  }
  return total
}

export function createDefaultItemValuationPolicy(): ItemValuationPolicy {
  return {
    contributionAt(item, asOfIso) {
      const cashTotal = cashFlowTotalThrough(item.cashFlows, asOfIso)

      if (item.kind === 'loan') {
        if (!item.loan) {
          return cashTotal
        }
        const remaining = remainingPrincipalAsOf(item.loan, asOfIso)
        if (remaining <= 0) {
          return cashTotal
        }
        const feeDef = findEvaluablePrepaymentFee(item.loanFees)
        const fee = evaluatePrepaymentExitFee({ remainingPrincipal: remaining, fee: feeDef })
        return cashTotal - remaining - fee
      }

      if (item.kind === 'commercial-investment') {
        const mark =
          typeof item.getInvestmentMarkHuf === 'function'
            ? item.getInvestmentMarkHuf(asOfIso)
            : null
        if (mark == null || !Number.isFinite(Number(mark))) {
          return cashTotal
        }
        return cashTotal + Number(mark)
      }

      return cashTotal
    }
  }
}

/**
 * Build a position-value series aligned to the given chart dates (typically total-amount dates).
 */
export function buildPositionValueSeries(
  items: readonly PositionValueItemInput[],
  dates: readonly string[],
  policy: ItemValuationPolicy = createDefaultItemValuationPolicy()
): PositionValuePoint[] {
  const uniqueDates = [...new Set(dates.filter(Boolean))].sort((a, b) => a.localeCompare(b))
  return uniqueDates.map((date) => {
    let positionValue = 0
    for (const item of items) {
      positionValue += policy.contributionAt(item, date)
    }
    return { date, positionValue }
  })
}

/**
 * Merge position-value onto cumulative total-amount point rows (same dates).
 */
export function mergePositionValueIntoCumulativeSeries(
  cumulativeSeries: ReadonlyArray<{ date: string; cumulativeTotal: number }>,
  positionSeries: ReadonlyArray<PositionValuePoint>
): Array<{ date: string; cumulativeTotal: number; positionValue: number }> {
  const byDate = new Map(positionSeries.map((point) => [point.date, point.positionValue]))
  return cumulativeSeries.map((point) => ({
    date: point.date,
    cumulativeTotal: point.cumulativeTotal,
    positionValue: byDate.has(point.date) ? (byDate.get(point.date) as number) : point.cumulativeTotal
  }))
}
