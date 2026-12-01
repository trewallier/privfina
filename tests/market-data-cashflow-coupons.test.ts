import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  cashflowHasDefinedInterestRates,
  collectCashflowCouponUpserts,
  couponsFileFromAkkCashflow,
  mergeCouponUpsertsPreferring
} from '../tools/market-data/cashflow-coupons.ts'
import { cashflowFileFromEnvelope } from '../tools/market-data/normalize-cashflow.ts'
import { hasDefinedCouponRates } from '../tools/market-data/mak-offering-coupons.ts'
import { isSeriesIncompleteForOfferingRefresh } from '../tools/market-data/offering-pdf-refresh.ts'
import type { AkkEnvelope } from '../tools/market-data/types.ts'

const FIXTURE = path.join(
  process.cwd(),
  'tests/fixtures/market-data/cashflows/getCashflow_A270422B20.json'
)

describe('cashflow → coupons (ADR 0049)', () => {
  it('derives period rate bands from getCashflow interest rows', async () => {
    const envelope = JSON.parse(await readFile(FIXTURE, 'utf8')) as AkkEnvelope
    const cashflow = cashflowFileFromEnvelope({
      seriesId: 'A270422B20',
      family: 'ktv',
      envelope
    })
    expect(cashflowHasDefinedInterestRates(cashflow)).toBe(true)
    const coupons = couponsFileFromAkkCashflow(cashflow)
    expect(coupons).not.toBeNull()
    expect(hasDefinedCouponRates(coupons)).toBe(true)
    // Exclusive ends: to = payment − 1 (no shared day with the next From).
    const jan = coupons!.rows.find((r) => r[0] === '2026-10-22')
    expect(jan?.[1]).toBe('2027-01-21')
    expect(jan?.[2]).toBe(5.5)
    // Fixture order: issue → 2026-10-22 → 2027-01-22 → maturity.
    const octBand = coupons!.rows.find((r) => r[1] === '2026-10-21')
    expect(octBand?.[0]).toBe('2020-01-15')
    expect(octBand?.[2]).toBe(5.65)
  })

  it('period-turn purchase picks the rate of the period starting that day', async () => {
    const { pickCouponRatePct } = await import(
      '../public/controller/market-data-autofill.js'
    )
    const envelope = JSON.parse(await readFile(FIXTURE, 'utf8')) as AkkEnvelope
    const cashflow = cashflowFileFromEnvelope({
      seriesId: 'A270422B20',
      family: 'ktv',
      envelope
    })
    const coupons = couponsFileFromAkkCashflow(cashflow)
    // Locked FLOAT turn 2026-10-22 must resolve 5.5 (not prior 5.65).
    expect(pickCouponRatePct(coupons, '2026-10-22')).toBe(5.5)
    expect(pickCouponRatePct(coupons, '2026-11-02')).toBe(5.5)
    expect(pickCouponRatePct(coupons, '2026-10-21')).toBe(5.65)
  })

  it('cashflow coupon upserts win over offering/seed maps', () => {
    const fromCashflow = collectCashflowCouponUpserts({
      tipCashflowsByFamily: {
        ktv: {
          A270422B20: {
            schemaVersion: 2,
            id: 'A270422B20',
            family: 'ktv',
            source: {
              id: 'akk-getCashflow',
              host: 'www.akk.hu',
              query: 'getCashflow',
              disclaimer: 'x'
            },
            cols: ['date', 'principal', 'interest', 'interestPayed', 'isInterest', 'isPrincipal'],
            rows: [
              ['2020-01-15', -10000, null, null, false, true],
              ['2027-01-22', null, 5.5, 141, true, false]
            ]
          }
        }
      }
    })
    const offering = {
      ktv: {
        A270422B20: {
          schemaVersion: 2 as const,
          id: 'A270422B20',
          family: 'ktv' as const,
          cols: ['from', 'to', 'rate'] as const,
          rows: [['2020-01-15', null, 9.99] as [string, string | null, number | null]]
        }
      }
    }
    const merged = mergeCouponUpsertsPreferring(offering, fromCashflow)
    expect(merged?.ktv?.A270422B20?.rows.some((r) => r[2] === 5.5)).toBe(true)
    expect(merged?.ktv?.A270422B20?.rows.some((r) => r[2] === 9.99)).toBe(false)
  })

  it('skips FIX PDF refresh when cashflow already defines rates', () => {
    expect(
      isSeriesIncompleteForOfferingRefresh({
        family: 'ktv',
        series: {
          id: 'A370923A26',
          isin: null,
          name: '2037/A',
          issue: '2026-02-18',
          mat: '2037-09-23',
          ccy: 'HUF',
          status: 'active',
          iType: 'FIX',
          dayCount: 'ACT/365F'
        },
        offering: { schemaVersion: 2, id: 'A370923A26', source: { id: 'x', host: 'h', document: 'd', disclaimer: 'd' } },
        coupons: null,
        cashflow: {
          schemaVersion: 2,
          id: 'A370923A26',
          family: 'ktv',
          source: {
            id: 'akk-getCashflow',
            host: 'www.akk.hu',
            query: 'getCashflow',
            disclaimer: 'x'
          },
          cols: ['date', 'principal', 'interest', 'interestPayed', 'isInterest', 'isPrincipal'],
          rows: [
            ['2026-02-18', -10000, null, null, false, true],
            ['2026-09-23', null, 6.25, 372, true, false]
          ]
        }
      })
    ).toBe(true) // still missing offering paymentDates calendar
  })

  it('skips FLOAT PDF refresh (ADR 0050 calendars from getCashflow)', () => {
    expect(
      isSeriesIncompleteForOfferingRefresh({
        family: 'ktv',
        series: {
          id: 'A270422B20',
          isin: null,
          name: '2027/B',
          issue: '2020-01-15',
          mat: '2027-04-22',
          ccy: 'HUF',
          status: 'active',
          iType: 'FLOAT',
          dayCount: 'ACT/360'
        },
        offering: null,
        coupons: null,
        cashflow: {
          schemaVersion: 2,
          id: 'A270422B20',
          family: 'ktv',
          source: {
            id: 'akk-getCashflow',
            host: 'www.akk.hu',
            query: 'getCashflow',
            disclaimer: 'x'
          },
          cols: ['date', 'principal', 'interest', 'interestPayed', 'isInterest', 'isPrincipal'],
          rows: [
            ['2020-01-15', -10000, null, null, false, true],
            ['2027-01-22', null, 5.5, 141, true, false]
          ]
        }
      })
    ).toBe(false)
  })
})
