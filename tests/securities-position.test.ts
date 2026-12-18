import { describe, expect, it } from 'vitest'
import { CashFlowDirection } from '../src/finance_engine/models'
import {
  allocateSalesFifo,
  availableFaceAsOf,
  reconcileGovsecPosition,
  remainingFaceForBuyAsOf,
  scaleLifecycleFlowsAfterPartialSale
} from '../src/finance_engine/instruments/securities_position'
import { signedCashFlowSum } from '../src/finance_engine/instruments/early_sale'

const lifecycle = (face: number) => [
  {
    date: '2026-01-15',
    amount: face,
    direction: CashFlowDirection.Outflow,
    category: 'investment',
    description: 'Purchase'
  },
  {
    date: '2026-07-15',
    amount: Math.round(face * 0.03),
    direction: CashFlowDirection.Inflow,
    category: 'investment',
    description: 'Coupon'
  },
  {
    date: '2027-01-15',
    amount: face + Math.round(face * 0.03),
    direction: CashFlowDirection.Inflow,
    category: 'investment',
    description: 'Maturity'
  }
]

describe('availableFaceAsOf', () => {
  const buys = [
    {
      bundleId: 'b1',
      purchaseIso: '2026-01-15',
      originalFaceHuf: 100_000,
      lifecycleFlows: lifecycle(100_000)
    },
    {
      bundleId: 'b2',
      purchaseIso: '2026-06-01',
      originalFaceHuf: 50_000,
      lifecycleFlows: lifecycle(50_000)
    }
  ]

  it('sums purchases on or before asOf', () => {
    expect(availableFaceAsOf(buys, [], '2026-01-14')).toBe(0)
    expect(availableFaceAsOf(buys, [], '2026-01-15')).toBe(100_000)
    expect(availableFaceAsOf(buys, [], '2026-06-01')).toBe(150_000)
  })

  it('subtracts sells that settle on or before asOf', () => {
    const sells = [
      {
        bundleId: 's1',
        saleDate: '2026-08-19',
        saleFaceHuf: 40_000,
        proceedsHuf: 39_000
      }
    ]
    expect(availableFaceAsOf(buys, sells, '2026-08-18')).toBe(150_000)
    expect(availableFaceAsOf(buys, sells, '2026-08-19')).toBe(110_000)
  })
})

describe('scaleLifecycleFlowsAfterPartialSale', () => {
  it('keeps pre-settle flows and scales later by remaining fraction', () => {
    const flows = scaleLifecycleFlowsAfterPartialSale(lifecycle(100_000), {
      settleIso: '2026-08-19',
      soldFaceHuf: 40_000,
      originalFaceHuf: 100_000
    })
    expect(flows.map((f) => f.date)).toEqual(['2026-01-15', '2026-07-15', '2027-01-15'])
    expect(flows[0].amount).toBe(100_000)
    expect(flows[1].amount).toBe(3_000)
    expect(flows[2].amount).toBe(Math.round(103_000 * 0.6))
  })

  it('drops post-settle flows on full exit', () => {
    const flows = scaleLifecycleFlowsAfterPartialSale(lifecycle(100_000), {
      settleIso: '2026-08-19',
      soldFaceHuf: 100_000,
      originalFaceHuf: 100_000
    })
    expect(flows.map((f) => f.date)).toEqual(['2026-01-15', '2026-07-15'])
  })
})

describe('FIFO multi-lot sales', () => {
  const buys = [
    {
      bundleId: 'b1',
      purchaseIso: '2026-01-15',
      originalFaceHuf: 100_000,
      lifecycleFlows: lifecycle(100_000)
    },
    {
      bundleId: 'b2',
      purchaseIso: '2026-06-01',
      originalFaceHuf: 100_000,
      lifecycleFlows: lifecycle(100_000)
    }
  ]

  it('allocates a sale spanning two buys FIFO', () => {
    const sells = [
      {
        bundleId: 's1',
        saleDate: '2026-08-19',
        saleFaceHuf: 150_000,
        proceedsHuf: 148_000
      }
    ]
    const bySale = allocateSalesFifo(buys, sells)
    expect(bySale.get('s1')).toEqual([
      { buyBundleId: 'b1', soldFaceHuf: 100_000, remainingFaceHuf: 0 },
      { buyBundleId: 'b2', soldFaceHuf: 50_000, remainingFaceHuf: 50_000 }
    ])
  })

  it('rejects oversell beyond available face', () => {
    expect(() =>
      allocateSalesFifo(buys, [
        {
          bundleId: 's1',
          saleDate: '2026-08-19',
          saleFaceHuf: 250_000,
          proceedsHuf: 1
        }
      ])
    ).toThrow(/exceeds available face/)
  })

  it('reconciles buy remainders and sale proceeds flows', () => {
    const result = reconcileGovsecPosition({
      buys,
      sells: [
        {
          bundleId: 's1',
          saleDate: '2026-08-19',
          saleFaceHuf: 150_000,
          proceedsHuf: 148_000
        }
      ]
    })
    const b1 = result.buys.find((b) => b.bundleId === 'b1')!
    const b2 = result.buys.find((b) => b.bundleId === 'b2')!
    expect(b1.remainingFaceHuf).toBe(0)
    expect(b1.flows.some((f) => f.date === '2027-01-15')).toBe(false)
    expect(b2.remainingFaceHuf).toBe(50_000)
    expect(b2.flows.find((f) => f.date === '2027-01-15')?.amount).toBe(
      Math.round(103_000 * 0.5)
    )
    expect(result.sells[0].flows).toHaveLength(1)
    expect(result.sells[0].flows[0].amount).toBe(148_000)
    expect(result.sells[0].saleSettleDate).toBe('2026-08-19')
  })

  it('reconcile is idempotent when lifecycleFlows stay full-face', () => {
    const sells = [
      {
        bundleId: 's1',
        saleDate: '2026-08-19',
        saleFaceHuf: 40_000,
        proceedsHuf: 40_400
      }
    ]
    const first = reconcileGovsecPosition({ buys: [buys[0]], sells })
    const second = reconcileGovsecPosition({
      buys: [
        {
          ...buys[0],
          // Callers must pass the original full lifecycle, not first.flows.
          lifecycleFlows: buys[0].lifecycleFlows
        }
      ],
      sells
    })
    expect(second.buys[0].remainingFaceHuf).toBe(first.buys[0].remainingFaceHuf)
    expect(second.buys[0].flows.map((f) => f.amount)).toEqual(
      first.buys[0].flows.map((f) => f.amount)
    )
  })

  it('supports full exit via saleFace = principal (ADR 0058 golden)', () => {
    const oneBuy = [buys[0]]
    const result = reconcileGovsecPosition({
      buys: oneBuy,
      sells: [
        {
          bundleId: 's-full',
          saleDate: '2026-08-19',
          saleFaceHuf: 100_000,
          proceedsHuf: 101_500
        }
      ]
    })
    expect(result.buys[0].remainingFaceHuf).toBe(0)
    expect(result.buys[0].flows.map((f) => f.date)).toEqual(['2026-01-15', '2026-07-15'])
    expect(signedCashFlowSum([...result.buys[0].flows, ...result.sells[0].flows])).toBe(
      -100_000 + 3_000 + 101_500
    )
  })

  it('computes remaining face for a buy as of a date', () => {
    const sells = [
      {
        bundleId: 's1',
        saleDate: '2026-08-19',
        saleFaceHuf: 150_000,
        proceedsHuf: 148_000
      }
    ]
    expect(remainingFaceForBuyAsOf(buys[0], sells, buys, '2026-08-19')).toBe(0)
    expect(remainingFaceForBuyAsOf(buys[1], sells, buys, '2026-08-19')).toBe(50_000)
    expect(remainingFaceForBuyAsOf(buys[0], sells, buys, '2026-08-18')).toBe(100_000)
  })
})
