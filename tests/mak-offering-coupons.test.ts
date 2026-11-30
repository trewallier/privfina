import { describe, expect, it } from 'vitest'
import {
  couponsFileFromMakFixCatalogCoupon,
  couponsFileFromMakPaymentTable,
  hasDefinedCouponRates,
  hasDefinedPaymentRates
} from '../tools/market-data/mak-offering-coupons.ts'
import { collectKtvFixCouponSeeds } from '../tools/market-data/ktv-fix-coupon-seed.ts'

describe('mak-offering-coupons', () => {
  it('returns null for all-null FLOAT rates', () => {
    expect(hasDefinedPaymentRates([null, null])).toBe(false)
    expect(
      couponsFileFromMakPaymentTable({
        family: 'ktv',
        seriesId: 'A361126B26',
        issueDate: '2026-01-14',
        paymentDates: ['2026-02-26', '2026-05-26'],
        paymentRates: [null, null]
      })
    ).toBeNull()
  })

  it('adds issue band before first payment and zip-sorts unsorted pairs', () => {
    const file = couponsFileFromMakPaymentTable({
      family: 'ktv',
      seriesId: 'A370923A26',
      issueDate: '2026-02-18',
      paymentDates: ['2028-09-23', '2026-09-23', '2027-09-23'],
      paymentRates: [6.25, 3.72, 6.25]
    })
    expect(file).toBeTruthy()
    expect(file?.rows[0]).toEqual(['2026-02-18', '2026-09-22', 3.72])
    expect(file?.rows[1]).toEqual(['2026-09-23', '2027-09-22', 3.72])
    expect(file?.rows[2]).toEqual(['2027-09-23', '2028-09-22', 6.25])
    expect(file?.rows[3]).toEqual(['2028-09-23', null, 6.25])
  })

  it('builds a single open-ended band from catalog FIX coupon', () => {
    const file = couponsFileFromMakFixCatalogCoupon({
      family: 'ktv',
      seriesId: 'A370923A26',
      issueDate: '2026-02-18',
      annualCouponPct: 6.25
    })
    expect(file?.rows).toEqual([['2026-02-18', null, 6.25]])
    expect(hasDefinedCouponRates(file)).toBe(true)
    expect(
      couponsFileFromMakFixCatalogCoupon({
        family: 'ktv',
        seriesId: 'A361126B26',
        annualCouponPct: 0
      })
    ).toBeNull()
  })
})

describe('collectKtvFixCouponSeeds', () => {
  it('seeds FIX catalog coupons and skips FLOAT / existing / offering upserts', () => {
    const seeds = collectKtvFixCouponSeeds({
      catalog: {
        data: [
          {
            longName: 'A370923A26',
            name: '2037/A',
            securityType: 'KTV',
            interestType: 'FIX',
            coupon: 6.25
          },
          {
            longName: 'A270422B20',
            name: '2027/B',
            securityType: 'KTV',
            interestType: 'FLOAT',
            coupon: null
          },
          {
            longName: 'A271027A16',
            name: '2027/A',
            securityType: 'KTV',
            interestType: 'FIX',
            coupon: 3
          },
          {
            longName: 'A281122C18',
            name: '2028/C',
            securityType: 'KTV',
            interestType: 'FIX',
            coupon: 5.5
          }
        ]
      },
      series: [
        { id: 'A370923A26', name: '2037/A', issue: '2026-02-18', mat: '2037-09-23', iType: 'FIX', status: 'active' },
        { id: 'A270422B20', name: '2027/B', issue: '2020-01-15', mat: '2027-04-22', iType: 'FLOAT', status: 'active' },
        { id: 'A271027A16', name: '2027/A', issue: '2016-01-13', mat: '2027-10-27', iType: 'FIX', status: 'active' },
        { id: 'A281122C18', name: '2028/C', issue: '2018-11-22', mat: '2028-11-22', iType: 'FIX', status: 'active' }
      ],
      existingCoupons: {
        A271027A16: {
          schemaVersion: 2,
          id: 'A271027A16',
          family: 'ktv',
          cols: ['from', 'to', 'rate'],
          rows: [['2016-01-13', null, 3]]
        }
      },
      offeringCouponUpserts: {
        A281122C18: {
          schemaVersion: 2,
          id: 'A281122C18',
          family: 'ktv',
          cols: ['from', 'to', 'rate'],
          rows: [['2018-11-22', null, 5.1]]
        }
      }
    })
    expect(Object.keys(seeds)).toEqual(['A370923A26'])
    expect(seeds.A370923A26.rows[0]).toEqual(['2026-02-18', null, 6.25])
  })

  it('skips allampapir FLOAT interestType even when coupon_val is present', () => {
    const seeds = collectKtvFixCouponSeeds({
      catalog: { data: [] },
      allampapirPricesByPaper: {
        MAP: {
          data: {
            data: [
              {
                longName: 'A270422B20',
                name: '2027/B',
                securityType: 'KTV',
                interestType: 'FLOAT',
                coupon_val: 5.5
              },
              {
                longName: 'A370923A26',
                name: '2037/A',
                securityType: 'KTV',
                interestType: 'FIX',
                coupon_val: 6.25
              }
            ]
          }
        }
      },
      series: [
        { id: 'A270422B20', name: '2027/B', issue: '2020-01-15', mat: '2027-04-22', iType: 'FLOAT', status: 'active' },
        { id: 'A370923A26', name: '2037/A', issue: '2026-02-18', mat: '2037-09-23', iType: 'FIX', status: 'active' }
      ],
      existingCoupons: {}
    })
    expect(Object.keys(seeds)).toEqual(['A370923A26'])
  })
})
