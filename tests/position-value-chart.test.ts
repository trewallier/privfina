import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  buildPositionValueItems,
  createInvestmentMarkInjector,
  hasPrematureSaleExitThrough,
  hasTerminalRedemptionThrough,
  mergePositionValueSeries
} from '../public/controller/position-value-chart.js'
import { findQuoteOnOrBefore } from '../public/controller/market-data-loader.js'
import { CashFlowDirection } from '../src/finance_engine/models'

const quotesFixture = JSON.parse(
  readFileSync(
    resolve(process.cwd(), 'tests/fixtures/market-data/published/families/dkj/quotes/D261223.json'),
    'utf8'
  )
)

describe('position-value chart adapter', () => {
  it('marks commercial investments with bid×face/100 on or before as-of', () => {
    const mark = createInvestmentMarkInjector({
      quotesFile: quotesFixture,
      faceHuf: 1_000_000,
      maturityIso: '2026-12-23'
    })
    expect(mark('2026-11-01')).toBeCloseTo(991_000, 5)
    expect(findQuoteOnOrBefore(quotesFixture, '2026-11-01')?.date).toBe('2026-10-31')
    expect(mark('2026-12-23')).toBeNull()
    expect(mark('2026-10-30')).toBeNull()
  })

  it('skips marks after a premature sale settle even when proceeds ≠ face', () => {
    const cashFlows = [
      {
        date: '2026-10-01',
        amount: 990_000,
        direction: CashFlowDirection.Outflow
      },
      {
        date: '2026-11-10',
        amount: 995_000,
        direction: CashFlowDirection.Inflow,
        description: 'Premature sale'
      }
    ]
    expect(hasPrematureSaleExitThrough(cashFlows, '2026-11-10')).toBe(true)
    const mark = createInvestmentMarkInjector({
      quotesFile: quotesFixture,
      faceHuf: 1_000_000,
      maturityIso: '2026-12-23',
      cashFlows,
      saleSettleDate: '2026-11-10'
    })
    expect(mark('2026-11-02')).toBeCloseTo(991_502, 0)
    expect(mark('2026-11-10')).toBeNull()
  })

  it('skips marks after a terminal face redemption inflow even without maturityIso', () => {
    const cashFlows = [
      {
        date: '2026-10-01',
        amount: 990_000,
        direction: CashFlowDirection.Outflow
      },
      {
        date: '2026-11-15',
        amount: 1_000_000,
        direction: CashFlowDirection.Inflow
      }
    ]
    expect(hasTerminalRedemptionThrough(cashFlows, '2026-11-15', 1_000_000)).toBe(true)
    expect(hasTerminalRedemptionThrough(cashFlows, '2026-11-14', 1_000_000)).toBe(false)

    const mark = createInvestmentMarkInjector({
      quotesFile: quotesFixture,
      faceHuf: 1_000_000,
      maturityIso: null,
      cashFlows
    })
    expect(mark('2026-11-02')).toBeCloseTo(991_502, 0)
    expect(mark('2026-11-15')).toBeNull()
  })

  it('merges position series with loan remaining and optional prepayment fee', () => {
    const loanBundle = {
      id: 'loan-1',
      instrumentType: 'loan',
      config: {
        principal: 1_200_000,
        annualRate: 12,
        termMonths: 12,
        startDate: '2024-01-15',
        repaymentDayOfMonth: 28,
        includeDisbursement: true,
        commercialProductCode: 'otp-zold'
      },
      generatedFlows: [
        {
          id: 'loan-1-0',
          date: '2024-01-15',
          amount: 1_200_000,
          direction: CashFlowDirection.Inflow
        }
      ]
    }

    const cumulative = [
      { date: '2024-01-15', cumulativeTotal: 1_200_000 },
      { date: '2024-01-20', cumulativeTotal: 1_200_000 }
    ]

    const merged = mergePositionValueSeries({
      cumulativeSeries: cumulative,
      instrumentBundles: [loanBundle],
      rangeEnd: '2024-01-20'
    })

    // Cash inflow 1.2M − remaining 1.2M − 1% fee (12k < 30k cap) → −12_000
    expect(merged[0].cumulativeTotal).toBe(1_200_000)
    expect(merged[0].positionValue).toBe(-12_000)
    expect(merged[1].positionValue).toBe(-12_000)
  })

  it('keeps unmarked commercial holdings on cash-flow total only', () => {
    const bundle = {
      id: 'inv-1',
      instrumentType: 'investment',
      config: {
        principal: 1_000_000,
        marketSeriesId: 'D261223',
        marketFamily: 'dkj',
        maturityDate: '2026-12-23',
        dueDate: '2026-12-23'
      },
      generatedFlows: [
        {
          id: 'inv-1-0',
          date: '2026-10-31',
          amount: 990_000,
          direction: CashFlowDirection.Outflow
        }
      ]
    }

    const items = buildPositionValueItems({
      instrumentBundles: [bundle],
      quoteFilesByBundleId: new Map([['inv-1', null]])
    })
    expect(items[0].kind).toBe('commercial-investment')
    expect(items[0].getInvestmentMarkHuf?.('2026-10-31')).toBeNull()

    const markedItems = buildPositionValueItems({
      instrumentBundles: [bundle],
      quoteFilesByBundleId: new Map([['inv-1', quotesFixture]])
    })
    expect(markedItems[0].getInvestmentMarkHuf?.('2026-10-31')).toBeCloseTo(991_000, 5)

    const merged = mergePositionValueSeries({
      cumulativeSeries: [{ date: '2026-10-31', cumulativeTotal: -990_000 }],
      instrumentBundles: [bundle],
      quoteFilesByBundleId: new Map([['inv-1', quotesFixture]])
    })
    expect(merged[0].positionValue).toBeCloseTo(-990_000 + 991_000, 5)
  })

  it('treats home-savings / one-time as cashflow-only', () => {
    const items = buildPositionValueItems({
      oneTimeFlows: [
        {
          id: 'ot-1',
          date: '2026-01-01',
          amount: 100,
          direction: CashFlowDirection.Inflow
        }
      ],
      instrumentBundles: [
        {
          id: 'hs-1',
          instrumentType: 'home-savings',
          generatedFlows: [
            {
              id: 'hs-1-0',
              date: '2026-01-01',
              amount: 50,
              direction: CashFlowDirection.Outflow
            }
          ]
        }
      ]
    })
    expect(items.every((item) => item.kind === 'cashflow-only')).toBe(true)
  })
})
