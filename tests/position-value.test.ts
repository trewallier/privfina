import { describe, expect, it } from 'vitest'
import { CashFlowDirection } from '../src/finance_engine/models'
import {
  buildPositionValueSeries,
  cashFlowTotalThrough,
  createDefaultItemValuationPolicy,
  evaluatePrepaymentExitFee,
  findEvaluablePrepaymentFee,
  generateLoanInstrumentCashFlows,
  mergePositionValueIntoCumulativeSeries,
  remainingPrincipalAsOf
} from '../src/finance_engine/engine'
import type { LoanInstrumentInput } from '../src/finance_engine/interfaces'
import type { ProductFeeDefinition } from '../src/finance_engine/instruments/loan_fees'

const baseLoan: LoanInstrumentInput = {
  principal: 1_200_000,
  annualRate: 12,
  termMonths: 12,
  startDate: '2024-01-15',
  repaymentDayOfMonth: 15,
  includeDisbursement: true
}

describe('remainingPrincipalAsOf', () => {
  it('is 0 before start; full principal after start before the first repayment day', () => {
    const loan: LoanInstrumentInput = {
      ...baseLoan,
      repaymentDayOfMonth: 28
    }
    expect(remainingPrincipalAsOf(loan, '2024-01-14')).toBe(0)
    expect(remainingPrincipalAsOf(loan, '2024-01-15')).toBe(1_200_000)
    expect(remainingPrincipalAsOf(loan, '2024-01-27')).toBe(1_200_000)
    expect(remainingPrincipalAsOf(loan, '2024-01-28')).toBeLessThan(1_200_000)
  })

  it('declines after amortizing payments and is ~0 after the final installment', () => {
    const flows = generateLoanInstrumentCashFlows(baseLoan)
    const firstPayment = flows.find((flow) => flow.direction === CashFlowDirection.Outflow)
    expect(firstPayment).toBeTruthy()
    const afterFirst = remainingPrincipalAsOf(baseLoan, firstPayment!.date)
    expect(afterFirst).toBeLessThan(1_200_000)
    expect(afterFirst).toBeGreaterThan(0)

    const lastPayment = [...flows].reverse().find((flow) => flow.direction === CashFlowDirection.Outflow)
    expect(remainingPrincipalAsOf(baseLoan, lastPayment!.date)).toBeCloseTo(0, 5)
  })
})

describe('evaluatePrepaymentExitFee', () => {
  it('applies percent of remaining with maxAmount cap', () => {
    const fee: ProductFeeDefinition = {
      name: 'elotorlesztesi-dij',
      type: 'prepayment',
      timing: 'on-event',
      unit: 'percent',
      value: 1.5,
      maxAmount: 10_000
    }
    expect(
      evaluatePrepaymentExitFee({ remainingPrincipal: 1_000_000, fee })
    ).toBe(10_000)
    expect(evaluatePrepaymentExitFee({ remainingPrincipal: 100_000, fee })).toBe(1_500)
  })

  it('returns 0 when fee is not evaluable', () => {
    expect(
      evaluatePrepaymentExitFee({
        remainingPrincipal: 100_000,
        fee: { name: 'x', type: 'prepayment', timing: 'on-event' }
      })
    ).toBe(0)
  })

  it('ignores non-prepayment on-event fees (e.g. contract-modification)', () => {
    const contractMod: ProductFeeDefinition = {
      name: 'szerzodesmodositasi-dij',
      type: 'contract-modification',
      timing: 'on-event',
      unit: 'amount',
      value: 51850
    }
    expect(
      evaluatePrepaymentExitFee({ remainingPrincipal: 1_000_000, fee: contractMod })
    ).toBe(0)
    expect(
      findEvaluablePrepaymentFee([
        contractMod,
        {
          name: 'elotorlesztesi-dij',
          type: 'prepayment',
          timing: 'on-event',
          unit: 'percent',
          value: 1
        }
      ])?.name
    ).toBe('elotorlesztesi-dij')
  })
})

describe('default item valuation policy', () => {
  const policy = createDefaultItemValuationPolicy()

  it('falls back to cash-flow total for cashflow-only / home-savings style items', () => {
    const item = {
      id: 'ot-1',
      kind: 'cashflow-only' as const,
      cashFlows: [
        {
          date: '2024-02-01',
          amount: 500,
          direction: CashFlowDirection.Outflow,
          category: 'general'
        }
      ]
    }
    expect(policy.contributionAt(item, '2024-01-31')).toBe(0)
    expect(policy.contributionAt(item, '2024-02-01')).toBe(-500)
    expect(cashFlowTotalThrough(item.cashFlows, '2024-02-01')).toBe(-500)
  })

  it('subtracts remaining principal and evaluable prepayment fee for loans', () => {
    const loanFlows = generateLoanInstrumentCashFlows(baseLoan)
    const fee: ProductFeeDefinition = {
      name: 'elotorlesztesi-dij',
      type: 'prepayment',
      timing: 'on-event',
      unit: 'percent',
      value: 1
    }
    const asOf = '2024-01-15'
    const remaining = remainingPrincipalAsOf(baseLoan, asOf)
    const feeAmount = evaluatePrepaymentExitFee({ remainingPrincipal: remaining, fee })
    const cashTotal = cashFlowTotalThrough(loanFlows, asOf)
    const contribution = policy.contributionAt(
      {
        id: 'loan-1',
        kind: 'loan',
        cashFlows: loanFlows,
        loan: baseLoan,
        loanFees: [fee]
      },
      asOf
    )
    expect(contribution).toBe(cashTotal - remaining - feeAmount)
  })

  it('adds injected investment mark when present and skips when missing', () => {
    const cashFlows = [
      {
        date: '2024-03-01',
        amount: 100_000,
        direction: CashFlowDirection.Outflow,
        category: 'investment'
      }
    ]
    const marked = policy.contributionAt(
      {
        id: 'inv-1',
        kind: 'commercial-investment',
        cashFlows,
        getInvestmentMarkHuf: (asOf) => (asOf >= '2024-03-01' ? 98_500 : null)
      },
      '2024-03-01'
    )
    expect(marked).toBe(-100_000 + 98_500)

    const unmarked = policy.contributionAt(
      {
        id: 'inv-1',
        kind: 'commercial-investment',
        cashFlows,
        getInvestmentMarkHuf: () => null
      },
      '2024-03-01'
    )
    expect(unmarked).toBe(-100_000)
  })

  it('sums portfolio contributions across items on shared dates', () => {
    const series = buildPositionValueSeries(
      [
        {
          id: 'a',
          kind: 'cashflow-only',
          cashFlows: [
            {
              date: '2024-01-01',
              amount: 10,
              direction: CashFlowDirection.Inflow,
              category: 'general'
            }
          ]
        },
        {
          id: 'b',
          kind: 'commercial-investment',
          cashFlows: [
            {
              date: '2024-01-01',
              amount: 50,
              direction: CashFlowDirection.Outflow,
              category: 'investment'
            }
          ],
          getInvestmentMarkHuf: () => 40
        }
      ],
      ['2024-01-01']
    )
    expect(series).toEqual([{ date: '2024-01-01', positionValue: 10 - 50 + 40 }])
  })

  it('merges position values onto cumulative rows', () => {
    const merged = mergePositionValueIntoCumulativeSeries(
      [{ date: '2024-01-01', cumulativeTotal: -40 }],
      [{ date: '2024-01-01', positionValue: -10 }]
    )
    expect(merged[0]).toEqual({
      date: '2024-01-01',
      cumulativeTotal: -40,
      positionValue: -10
    })
  })
})
