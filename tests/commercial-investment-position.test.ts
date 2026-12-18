import { describe, expect, it } from 'vitest'
import { CashFlowDirection } from '../src/finance_engine/models'
import {
  availableFaceForPosition,
  govsecPositionKey,
  isPrematureSaleLeg,
  migrateInlineSaleToSellLegDraft,
  reconcileGovsecPositionBundles,
  scaleEarlySaleFaceAndAccrued
} from '../public/controller/commercial-investment-position.js'

describe('commercial investment position helpers (ADR 0059)', () => {
  it('migrates inline ADR 0058 sale fields to a sell leg', () => {
    const buy = {
      id: 'buy-1',
      instrumentType: 'investment',
      label: 'PMÁP 2027/I',
      config: {
        marketFamily: 'pmap',
        marketSeriesId: 'A270324I22',
        principal: 100_000,
        purchaseDate: '2026-01-15',
        saleDate: '2026-08-19',
        saleSettleDate: '2026-08-19',
        saleProceedsHuf: 101_500,
        saleBidPct: 101,
        salePriceModel: 'dirty-bid-plus-accrued',
        netProfitLossHuf: 4_500
      },
      generatedFlows: [
        {
          date: '2026-01-15',
          amount: 100_000,
          direction: CashFlowDirection.Outflow,
          description: 'Purchase'
        },
        {
          date: '2026-08-19',
          amount: 101_500,
          direction: CashFlowDirection.Inflow,
          description: 'Premature sale'
        }
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    }
    const draft = migrateInlineSaleToSellLegDraft(buy, () => 'sell-1')
    expect(draft).toBeTruthy()
    expect(draft.buyBundle.config.saleDate).toBeUndefined()
    expect(draft.buyBundle.generatedFlows.some((f) => /premature sale/i.test(f.description))).toBe(
      false
    )
    expect(isPrematureSaleLeg(draft.sellBundle.config)).toBe(true)
    expect(draft.sellBundle.config.saleFaceHuf).toBe(100_000)
    expect(draft.sellBundle.id).toBe('sell-1')
  })

  it('scales face and accrued for partial sold face', () => {
    expect(
      scaleEarlySaleFaceAndAccrued({ faceHuf: 100_000, accruedHuf: 1_000 }, 40_000, 100_000)
    ).toEqual({ faceHuf: 40_000, accruedHuf: 400, kamatjuttatasDatesIso: [] })
  })

  it('reconciles buy remaining face after a partial sell leg', () => {
    const buy = {
      id: 'buy-1',
      instrumentType: 'investment',
      label: 'Buy',
      config: {
        marketFamily: 'pmap',
        marketSeriesId: 'A1',
        principal: 100_000,
        purchaseDate: '2026-01-15',
        category: 'investment'
      },
      generatedFlows: [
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
    }
    const sell = {
      id: 'sell-1',
      instrumentType: 'investment',
      label: 'Sell',
      config: {
        legKind: 'premature-sale',
        marketFamily: 'pmap',
        marketSeriesId: 'A1',
        saleDate: '2026-08-19',
        saleFaceHuf: 40_000,
        saleProceedsHuf: 40_400,
        category: 'investment'
      },
      generatedFlows: []
    }
    reconcileGovsecPositionBundles([buy, sell], null)
    expect(buy.config.remainingFaceHuf).toBe(60_000)
    expect(buy.generatedFlows.find((f) => f.date === '2027-01-15')?.amount).toBe(
      Math.round(103_000 * 0.6)
    )
    expect(sell.generatedFlows).toHaveLength(1)
    expect(sell.generatedFlows[0].amount).toBe(40_400)
    expect(govsecPositionKey(buy.config)).toEqual({
      marketFamily: 'pmap',
      marketSeriesId: 'A1'
    })
    expect(
      availableFaceForPosition([buy, sell], govsecPositionKey(buy.config), '2026-08-19')
    ).toBe(60_000)
  })
})
