import { describe, expect, it } from 'vitest'
import {
  applyCashflowCalendarsToOfferings,
  clearUnknownSourceOfferingCalendars,
  interestPaymentDatesFromCashflow
} from '../tools/market-data/offering-calendars.ts'
import type { CashflowFile, OfferingFile } from '../tools/market-data/types.ts'

const SCHEMA = 2 as const

function cashflow2027b(): CashflowFile {
  return {
    schemaVersion: SCHEMA,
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
      ['2020-04-22', null, 0.16, 4, true, false],
      ['2020-07-22', null, 1.09, 28, true, false],
      ['2027-04-22', 10000, null, null, true, true]
    ]
  }
}

function offeringStub(id: string, extras: Partial<OfferingFile> = {}): OfferingFile {
  return {
    schemaVersion: SCHEMA,
    id,
    source: { id: 'x', host: 'h', document: 'd', disclaimer: 'd' },
    ...extras
  }
}

describe('offering calendars from cashflow (ADR 0050)', () => {
  it('extracts interest payment dates and skips issue-only principal', () => {
    expect(interestPaymentDatesFromCashflow(cashflow2027b())).toEqual([
      '2020-04-22',
      '2020-07-22',
      '2027-04-22'
    ])
  })

  it('clears unknown-source calendars and keeps stamped ones', () => {
    const { offeringsByFamily, cleared } = clearUnknownSourceOfferingCalendars({
      offeringsByFamily: {
        ktv: {
          A270422B20: offeringStub('A270422B20', {
            paymentDates: ['2020-01-22', '2020-04-22'],
            paymentRates: [null, null]
          }),
          A370923A26: offeringStub('A370923A26', {
            paymentDates: ['2026-09-23'],
            paymentDatesSource: 'pdf-table'
          })
        }
      }
    })
    expect(cleared).toBe(1)
    expect(offeringsByFamily.ktv?.A270422B20?.paymentDates).toBeUndefined()
    expect(offeringsByFamily.ktv?.A270422B20?.paymentRates).toBeUndefined()
    expect(offeringsByFamily.ktv?.A370923A26?.paymentDates).toEqual(['2026-09-23'])
    expect(offeringsByFamily.ktv?.A370923A26?.paymentDatesSource).toBe('pdf-table')
  })

  it('upserts getCashflow calendars over speculated tip dates', () => {
    const { offeringsByFamily, restored } = applyCashflowCalendarsToOfferings({
      offeringsByFamily: {
        ktv: {
          A270422B20: offeringStub('A270422B20', {
            paymentDates: ['2020-01-22', '2020-04-22'],
            dayCount: 'ACT/360'
          })
        }
      },
      cashflowsByFamily: { ktv: { A270422B20: cashflow2027b() } }
    })
    expect(restored).toBe(1)
    expect(offeringsByFamily.ktv?.A270422B20?.paymentDates?.[0]).toBe('2020-04-22')
    expect(offeringsByFamily.ktv?.A270422B20?.paymentDates).not.toContain('2020-01-22')
    expect(offeringsByFamily.ktv?.A270422B20?.paymentDatesSource).toBe('getCashflow')
    expect(offeringsByFamily.ktv?.A270422B20?.dayCount).toBe('ACT/360')
  })

  it('does not invent an offering stub when tip offering is absent', () => {
    const { offeringsByFamily, restored } = applyCashflowCalendarsToOfferings({
      offeringsByFamily: { ktv: {} },
      cashflowsByFamily: { ktv: { A270422B20: cashflow2027b() } }
    })
    expect(restored).toBe(0)
    expect(offeringsByFamily.ktv?.A270422B20).toBeUndefined()
  })
})
