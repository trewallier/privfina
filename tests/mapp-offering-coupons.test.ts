import { describe, expect, it } from 'vitest'
import {
  couponsFileFromMappPaymentTable,
  hasClosedCouponBand,
  isKamatokShapedMappCoupons
} from '../tools/market-data/mapp-offering-coupons.ts'

describe('mapp-offering-coupons (ADR 0053)', () => {
  it('builds closed period bands from Éves kamat + period starts', () => {
    const file = couponsFileFromMappPaymentTable({
      family: 'mapp',
      seriesId: 'A310227M26',
      issueDate: '2026-01-06',
      paymentDates: [
        '2027-02-27',
        '2028-02-27',
        '2029-02-27',
        '2030-02-27',
        '2031-02-27'
      ],
      paymentRates: [6.5, 6.75, 7, 7.25, 7.5],
      paymentPeriodStarts: [
        '2026-01-06',
        '2027-02-27',
        '2028-02-27',
        '2029-02-27',
        '2030-02-27'
      ]
    })
    expect(file?.rows).toEqual([
      ['2026-01-06', '2027-02-26', 6.5],
      ['2027-02-27', '2028-02-26', 6.75],
      ['2028-02-27', '2029-02-26', 7],
      ['2029-02-27', '2030-02-26', 7.25],
      ['2030-02-27', '2031-02-26', 7.5]
    ])
  })

  it('returns null for non-mapp family or all-null rates', () => {
    expect(
      couponsFileFromMappPaymentTable({
        family: 'ktv',
        seriesId: 'x',
        paymentDates: ['2027-01-01'],
        paymentRates: [5]
      })
    ).toBeNull()
    expect(
      couponsFileFromMappPaymentTable({
        family: 'mapp',
        seriesId: 'x',
        paymentDates: ['2027-01-01'],
        paymentRates: [null]
      })
    ).toBeNull()
  })

  it('detects kamatok-shaped dual open-ended same-from rows', () => {
    expect(
      isKamatokShapedMappCoupons({
        schemaVersion: 2,
        id: 'A311127M26',
        family: 'mapp',
        cols: ['from', 'to', 'rate'],
        rows: [
          ['2026-10-01', null, 5],
          ['2026-10-01', null, 6]
        ]
      })
    ).toBe(true)
    expect(
      isKamatokShapedMappCoupons({
        schemaVersion: 2,
        id: 'A311127M26',
        family: 'mapp',
        cols: ['from', 'to', 'rate'],
        rows: [['2026-10-02', '2027-11-26', 5]]
      })
    ).toBe(false)
    expect(
      hasClosedCouponBand({
        schemaVersion: 2,
        id: 'A311127M26',
        family: 'mapp',
        cols: ['from', 'to', 'rate'],
        rows: [['2026-10-02', '2027-11-26', 5]]
      })
    ).toBe(true)
  })
})
