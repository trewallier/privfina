import { describe, expect, it } from 'vitest'
import { CashFlowDirection } from '../src/finance_engine/models'
import {
  applyPrematureSaleToCashFlows,
  hasPrematureSaleThrough,
  resolveSaleProceedsHuf,
  resolveSaleSettleDate,
  signedCashFlowSum
} from '../src/finance_engine/instruments/early_sale'
import {
  isInMappNetParWindow,
  listMappNetParWindowDates
} from '../src/finance_engine/instruments/mapp_sale_window'
import {
  listMappIntermediateKamatjuttatasDatesIso,
  resolveMappCompoundedFaceAsOf
} from '../src/finance_engine/instruments/mapp'
import { businessCalendarFromYearBlocks } from '../src/finance_engine/date_utils'

const CAL_2027 = businessCalendarFromYearBlocks([
  {
    year: 2027,
    // Assume 2027-03-01 is closed so the first countable day after Sat 2027-02-27 is Tue 2027-03-02
    // (matches offering fixture 2031/M26 illustrative window shape when Mon is closed).
    closed: ['2027-03-01'],
    open: []
  }
])

describe('resolveSaleSettleDate', () => {
  it('leaves a weekday settle date unchanged', () => {
    expect(resolveSaleSettleDate('2026-08-19', CAL_2027)).toBe('2026-08-19')
  })

  it('rolls Saturday to the next business day', () => {
    // 2026-08-08 is open Saturday in fixture calendar years for 2026 — use plain weekend:
    expect(resolveSaleSettleDate('2027-02-27', [])).toBe('2027-03-01')
  })

  it('rolls closed weekday forward', () => {
    expect(resolveSaleSettleDate('2027-03-01', CAL_2027)).toBe('2027-03-02')
  })
})

describe('applyPrematureSaleToCashFlows', () => {
  const lifecycle = [
    {
      date: '2026-01-15',
      amount: 100_000,
      direction: CashFlowDirection.Outflow,
      category: 'investment'
    },
    {
      date: '2026-07-15',
      amount: 3_000,
      direction: CashFlowDirection.Inflow,
      category: 'investment'
    },
    {
      date: '2027-01-15',
      amount: 103_000,
      direction: CashFlowDirection.Inflow,
      category: 'investment'
    }
  ]

  it('keeps pre-settle flows, drops later, appends sale inflow', () => {
    const result = applyPrematureSaleToCashFlows(lifecycle, {
      saleDate: '2026-08-19',
      proceedsHuf: 101_500,
      description: 'Premature sale'
    })
    expect(result.saleSettleDate).toBe('2026-08-19')
    expect(result.flows.map((f) => f.date)).toEqual(['2026-01-15', '2026-07-15', '2026-08-19'])
    expect(result.flows[2].amount).toBe(101_500)
    expect(result.flows[2].direction).toBe(CashFlowDirection.Inflow)
    expect(result.netProfitLossHuf).toBe(signedCashFlowSum(result.flows))
    expect(result.netProfitLossHuf).toBe(-100_000 + 3_000 + 101_500)
  })

  it('rolls saleDate that falls on a weekend', () => {
    const result = applyPrematureSaleToCashFlows(lifecycle, {
      saleDate: '2026-08-15', // Saturday
      proceedsHuf: 100_000
    })
    expect(result.saleSettleDate).toBe('2026-08-17')
    expect(result.flows.some((f) => f.date === '2027-01-15')).toBe(false)
  })
})

describe('resolveSaleProceedsHuf', () => {
  it('computes clean bid for DKJ-style', () => {
    expect(
      resolveSaleProceedsHuf({
        faceHuf: 100_000,
        bidPct: 98.5,
        priceModel: 'clean-bid'
      })
    ).toBe(98_500)
  })

  it('adds accrued for dirty bid', () => {
    expect(
      resolveSaleProceedsHuf({
        faceHuf: 100_000,
        bidPct: 99,
        accruedHuf: 250,
        priceModel: 'dirty-bid-plus-accrued'
      })
    ).toBe(99_250)
  })

  it('returns null when bid missing outside MÁPP window', () => {
    expect(
      resolveSaleProceedsHuf({
        faceHuf: 100_000,
        bidPct: null,
        accruedHuf: 100,
        priceModel: 'mapp-window-or-dirty-bid',
        settleIso: '2027-06-15',
        kamatjuttatasDatesIso: ['2027-02-27'],
        settlementCalendar: CAL_2027
      })
    ).toBeNull()
  })

  it('uses nettó 100% (face + accrued) inside MÁPP window without bid', () => {
    const window = listMappNetParWindowDates('2027-02-27', CAL_2027)
    expect(window[0]).toBe('2027-03-02')
    expect(
      resolveSaleProceedsHuf({
        faceHuf: 105_000,
        bidPct: null,
        accruedHuf: 400,
        priceModel: 'mapp-window-or-dirty-bid',
        settleIso: window[0],
        kamatjuttatasDatesIso: ['2027-02-27'],
        settlementCalendar: CAL_2027
      })
    ).toBe(105_400)
  })
})

describe('MÁPP net-par window', () => {
  it('lists five countable business days after kamatjuttatás', () => {
    const days = listMappNetParWindowDates('2027-02-27', CAL_2027)
    expect(days).toHaveLength(5)
    expect(days[0]).toBe('2027-03-02')
    // Span includes weekend: last day should be 2027-03-08 when Mon 03-01 closed
    expect(days[4]).toBe('2027-03-08')
    expect(isInMappNetParWindow('2027-03-05', ['2027-02-27'], CAL_2027)).toBe(true)
    expect(isInMappNetParWindow('2027-03-09', ['2027-02-27'], CAL_2027)).toBe(false)
  })

  it('excludes Saturday-as-workday from the five-day count', () => {
    const withOpenSaturday = businessCalendarFromYearBlocks([
      { year: 2027, closed: [], open: ['2027-03-06'] } // Saturday open
    ])
    // After Fri 2027-03-05: Sat open should NOT count; next Mon 03-08 counts
    const days = listMappNetParWindowDates('2027-03-05', withOpenSaturday)
    expect(days).not.toContain('2027-03-06')
    expect(days[0]).toBe('2027-03-08')
  })
})

describe('resolveMappCompoundedFaceAsOf', () => {
  const spec = {
    principal: 100_000,
    annualCouponRatePct: 6,
    purchaseDate: '2026-02-27',
    issueDate: '2026-02-27',
    maturityDate: '2031-02-27',
    firstCouponDate: '2027-02-27',
    couponFrequencyMonths: 12 as const
  }

  it('compounds after intermediate kamatjuttatás', () => {
    const before = resolveMappCompoundedFaceAsOf(spec, '2027-02-26')
    expect(before).toBe(100_000)
    const after = resolveMappCompoundedFaceAsOf(spec, '2027-02-27')
    // first-period gp > regular for irregular first; just assert growth
    expect(after).toBeGreaterThan(100_000)
    const intermediate = listMappIntermediateKamatjuttatasDatesIso(spec)
    expect(intermediate[0]).toBe('2027-02-27')
    expect(intermediate).not.toContain('2031-02-27')
  })

  it('keeps pre-purchase kamatjuttatás dates for mid-window purchase net-par checks', () => {
    const midWindowPurchase = {
      ...spec,
      purchaseDate: '2027-03-04'
    }
    const intermediate = listMappIntermediateKamatjuttatasDatesIso(midWindowPurchase)
    expect(intermediate).toContain('2027-02-27')
    expect(isInMappNetParWindow('2027-03-05', intermediate, CAL_2027)).toBe(true)
  })
})

describe('hasPrematureSaleThrough', () => {
  it('detects sale settle date and description marker', () => {
    expect(hasPrematureSaleThrough([], '2026-08-19', '2026-08-19')).toBe(true)
    expect(
      hasPrematureSaleThrough(
        [{ date: '2026-08-19', direction: 'inflow', description: 'Premature sale' }],
        '2026-08-19'
      )
    ).toBe(true)
    expect(
      hasPrematureSaleThrough(
        [{ date: '2026-08-19', direction: 'inflow', description: 'coupon' }],
        '2026-08-18'
      )
    ).toBe(false)
  })
})
