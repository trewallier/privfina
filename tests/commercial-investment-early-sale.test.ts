import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CashFlowDirection } from '../src/finance_engine/models'
import {
  applyCommercialPrematureSaleToBundle,
  assertPrematureSaleDateBounds,
  commercialFamilySupportsPrematureSale,
  resolveCommercialPrematureSalePreview
} from '../public/controller/commercial-investment-early-sale.js'

const quotesFixture = JSON.parse(
  readFileSync(
    resolve(process.cwd(), 'tests/fixtures/market-data/published/families/dkj/quotes/D261223.json'),
    'utf8'
  )
)

describe('commercial investment early sale (ADR 0058)', () => {
  it('supports transferable families and rejects Babakötvény', () => {
    expect(commercialFamilySupportsPrematureSale('dkj')).toBe(true)
    expect(commercialFamilySupportsPrematureSale('mapp')).toBe(true)
    expect(commercialFamilySupportsPrematureSale('baba')).toBe(false)
  })

  it('validates sale date bounds', () => {
    expect(
      assertPrematureSaleDateBounds({
        saleDate: '2026-11-02',
        purchaseIso: '2026-10-01',
        maturityIso: '2026-12-23'
      })
    ).toBe('2026-11-02')
    expect(() =>
      assertPrematureSaleDateBounds({
        saleDate: '2026-10-01',
        purchaseIso: '2026-10-01',
        maturityIso: '2026-12-23'
      })
    ).toThrow(/after the purchase/)
    expect(() =>
      assertPrematureSaleDateBounds({
        saleDate: '2026-12-23',
        purchaseIso: '2026-10-01',
        maturityIso: '2026-12-23'
      })
    ).toThrow(/before maturity/)
  })

  it('truncates DKJ lifecycle flows and appends bid sale inflow', async () => {
    const formData = new FormData()
    formData.set('faceValue', '1000000')
    formData.set('purchasePricePct', '99')
    formData.set('settlementDate', '2026-10-01')
    formData.set('maturityDate', '2026-12-23')
    formData.set('termMonths', '3')
    formData.set('marketSeriesId', 'D261223')

    const bundle = {
      id: 'inv-1',
      instrumentType: 'investment',
      label: 'DKJ',
      config: {
        subtype: 'dkj',
        principal: 1_000_000,
        marketSeriesId: 'D261223',
        marketFamily: 'dkj',
        category: 'investment'
      },
      generatedFlows: [
        {
          id: 'inv-1-0',
          date: '2026-10-01',
          amount: 990_000,
          direction: CashFlowDirection.Outflow,
          category: 'investment',
          sourceInstrumentId: 'inv-1',
          sourceInstrumentType: 'investment'
        },
        {
          id: 'inv-1-1',
          date: '2026-12-23',
          amount: 1_000_000,
          direction: CashFlowDirection.Inflow,
          category: 'investment',
          sourceInstrumentId: 'inv-1',
          sourceInstrumentType: 'investment'
        }
      ]
    }

    // Fixture has 2026-11-02 row with bid — use that settle day.
    const saleDate = '2026-11-02'
    const row = quotesFixture.rows.find((r) => r[0] === saleDate)
    expect(row).toBeTruthy()
    const bid = Number(row[1])

    await applyCommercialPrematureSaleToBundle({
      bundle,
      formData,
      productCode: 'dkj',
      saleDate,
      quotesFile: quotesFixture,
      settlementCalendarFile: null
    })

    expect(bundle.config.saleSettleDate).toBe(saleDate)
    expect(bundle.generatedFlows).toHaveLength(2)
    expect(bundle.generatedFlows[1].date).toBe(saleDate)
    expect(bundle.generatedFlows[1].amount).toBeCloseTo((1_000_000 * bid) / 100, 5)
    expect(bundle.generatedFlows[1].description).toMatch(/Premature sale/i)
    expect(bundle.config.netProfitLossHuf).toBeCloseTo(
      -990_000 + (1_000_000 * bid) / 100,
      5
    )
  })

  it('rejects premature sale on Babakötvény when a date is set', async () => {
    await expect(
      applyCommercialPrematureSaleToBundle({
        bundle: { id: 'b', config: {}, generatedFlows: [] },
        formData: new FormData(),
        productCode: 'baba',
        saleDate: '2026-11-02'
      })
    ).rejects.toThrow(/not available/)
  })

  it('previews settle date and sell price when a quote exists', () => {
    const formData = new FormData()
    formData.set('faceValue', '1000000')
    formData.set('purchasePricePct', '99')
    formData.set('settlementDate', '2026-10-01')
    formData.set('maturityDate', '2026-12-23')
    formData.set('termMonths', '3')

    const saleDate = '2026-11-02'
    const row = quotesFixture.rows.find((r) => r[0] === saleDate)
    const bid = Number(row[1])
    const preview = resolveCommercialPrematureSalePreview({
      formData,
      productCode: 'dkj',
      saleDate,
      quotesFile: quotesFixture
    })
    expect(preview.saleSettleDate).toBe(saleDate)
    expect(preview.saleProceedsHuf).toBeCloseTo((1_000_000 * bid) / 100, 5)
    expect(preview.hint).toBeNull()
  })
})
