import { describe, expect, it } from 'vitest'
import {
  collectOfferingPdfRefreshCandidates,
  isSeriesIncompleteForOfferingRefresh
} from '../tools/market-data/offering-pdf-refresh.ts'
import type { CouponsFile, OfferingArchiveDocument, OfferingFile, SeriesRecord } from '../tools/market-data/types.ts'

const SCHEMA = 2 as const

function coupons(id: string, rate: number | null): CouponsFile {
  return {
    schemaVersion: SCHEMA,
    id,
    family: 'ktv',
    cols: ['from', 'to', 'rate'],
    rows: rate == null ? [] : [['2020-01-01', null, rate]]
  }
}

describe('offering-pdf-refresh', () => {
  it('marks ktv FIX incomplete without rates or calendar', () => {
    expect(
      isSeriesIncompleteForOfferingRefresh({
        family: 'ktv',
        series: { id: 'A370923A26', name: '2037/A', iType: 'FIX', status: 'active', issue: null, mat: null },
        offering: { schemaVersion: SCHEMA, id: 'A370923A26', paymentDates: ['2027-09-23'], source: { id: 'x', host: 'h', document: 'd', disclaimer: 'd' } },
        coupons: null
      })
    ).toBe(true)
    expect(
      isSeriesIncompleteForOfferingRefresh({
        family: 'ktv',
        series: { id: 'A370923A26', name: '2037/A', iType: 'FIX', status: 'active', issue: null, mat: null },
        offering: { schemaVersion: SCHEMA, id: 'A370923A26', paymentDates: ['2027-09-23'], source: { id: 'x', host: 'h', document: 'd', disclaimer: 'd' } },
        coupons: coupons('A370923A26', 6.25)
      })
    ).toBe(false)
  })

  it('never PDF-refreshes FLOAT for missing calendar (ADR 0050 getCashflow path)', () => {
    expect(
      isSeriesIncompleteForOfferingRefresh({
        family: 'ktv',
        series: { id: 'A270422B20', name: '2027/B', iType: 'FLOAT', status: 'active', issue: null, mat: null },
        offering: { schemaVersion: SCHEMA, id: 'A270422B20', paymentDates: ['2027-04-22'], source: { id: 'x', host: 'h', document: 'd', disclaimer: 'd' } },
        coupons: null
      })
    ).toBe(false)
    expect(
      isSeriesIncompleteForOfferingRefresh({
        family: 'ktv',
        series: { id: 'A270422B20', name: '2027/B', iType: 'FLOAT', status: 'active', issue: null, mat: null },
        offering: { schemaVersion: SCHEMA, id: 'A270422B20', source: { id: 'x', host: 'h', document: 'd', disclaimer: 'd' } },
        coupons: null
      })
    ).toBe(false)
  })

  it('never PDF-refreshes Babakötvény for missing calendar (ADR 0050)', () => {
    expect(
      isSeriesIncompleteForOfferingRefresh({
        family: 'baba',
        series: { id: 'A450201S26', name: '2045/S', status: 'active', issue: null, mat: null },
        offering: { schemaVersion: SCHEMA, id: 'A450201S26', source: { id: 'x', host: 'h', document: 'd', disclaimer: 'd' } },
        coupons: coupons('A450201S26', 7.4)
      })
    ).toBe(false)
  })

  it('marks mapp incomplete for kamatok-shaped coupons even with paymentDates (ADR 0053)', () => {
    const offering: OfferingFile = {
      schemaVersion: SCHEMA,
      id: 'A311127M26',
      paymentDates: ['2027-11-27', '2028-11-27'],
      source: { id: 'x', host: 'h', document: 'd', disclaimer: 'd' }
    }
    const kamatokShaped: CouponsFile = {
      schemaVersion: SCHEMA,
      id: 'A311127M26',
      family: 'mapp',
      cols: ['from', 'to', 'rate'],
      rows: [
        ['2026-10-01', null, 5],
        ['2026-10-01', null, 6]
      ]
    }
    expect(
      isSeriesIncompleteForOfferingRefresh({
        family: 'mapp',
        series: { id: 'A311127M26', name: '2031/M6', status: 'active', issue: '2026-10-02', mat: '2031-11-27' },
        offering,
        coupons: kamatokShaped
      })
    ).toBe(true)

    const ladder: CouponsFile = {
      schemaVersion: SCHEMA,
      id: 'A311127M26',
      family: 'mapp',
      cols: ['from', 'to', 'rate'],
      rows: [
        ['2026-10-02', '2027-11-26', 5],
        ['2027-11-27', '2028-11-26', 5.25]
      ]
    }
    expect(
      isSeriesIncompleteForOfferingRefresh({
        family: 'mapp',
        series: { id: 'A311127M26', name: '2031/M6', status: 'active', issue: '2026-10-02', mat: '2031-11-27' },
        offering,
        coupons: ladder
      })
    ).toBe(false)
  })

  it('skips rate-only ktv FIX when prospective seed coupons already define rates', () => {
    const docs: OfferingArchiveDocument[] = [
      {
        pathId: null,
        pathUuid: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
        family: 'ktv',
        seriesId: 'A370923A26',
        isin: null,
        published: '2026-06-01 14:00:00',
        modifiedOn: '2026-06-01 11:00:00',
        resourceType: 'ISSUE',
        sha256: 'seed-skip',
        bytes: 1,
        status: 'transcribed',
        sourceHost: 'documents.akk.hu'
      }
    ]
    const { refreshUuids } = collectOfferingPdfRefreshCandidates({
      documents: docs,
      offeringsByFamily: {
        ktv: {
          A370923A26: {
            schemaVersion: SCHEMA,
            id: 'A370923A26',
            paymentDates: ['2027-09-23'],
            source: { id: 'x', host: 'h', document: 'd', disclaimer: 'd' }
          }
        }
      },
      // Same shape ingest uses: tip coupons + prospective seeds.
      couponsByFamily: {
        ktv: { A370923A26: coupons('A370923A26', 6.25) }
      },
      seriesByFamily: {
        ktv: [
          {
            id: 'A370923A26',
            name: '2037/A',
            iType: 'FIX',
            status: 'active',
            issue: '2026-02-18',
            mat: '2037-09-23'
          }
        ]
      }
    })
    expect(refreshUuids.size).toBe(0)
  })

  it('collects one newest transcribed ISSUE per incomplete series', () => {
    const docs: OfferingArchiveDocument[] = [
      {
        pathId: null,
        pathUuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        family: 'ktv',
        seriesId: 'A370923A26',
        isin: null,
        published: '2026-06-01 14:00:00',
        modifiedOn: '2026-06-01 11:00:00',
        resourceType: 'ISSUE',
        sha256: 'abc',
        bytes: 1,
        status: 'transcribed',
        sourceHost: 'documents.akk.hu'
      },
      {
        pathId: null,
        pathUuid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        family: 'ktv',
        seriesId: 'A370923A26',
        isin: null,
        published: '2026-11-23 14:00:00',
        modifiedOn: '2026-11-23 11:00:00',
        resourceType: 'ISSUE',
        sha256: 'def',
        bytes: 1,
        status: 'transcribed',
        sourceHost: 'documents.akk.hu'
      },
      {
        pathId: null,
        pathUuid: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
        family: 'bmap',
        seriesId: 'A280322O18',
        isin: null,
        published: '2018-01-25 14:00:00',
        modifiedOn: '2018-01-25 11:00:00',
        resourceType: 'ISSUE',
        sha256: 'ghi',
        bytes: 1,
        status: 'transcribed',
        sourceHost: 'documents.akk.hu'
      }
    ]
    const series: SeriesRecord = {
      id: 'A370923A26',
      name: '2037/A',
      iType: 'FIX',
      status: 'active',
      issue: '2026-02-18',
      mat: '2037-09-23'
    }
    const offeringComplete: OfferingFile = {
      schemaVersion: SCHEMA,
      id: 'A370923A26',
      paymentDates: ['2027-09-23'],
      source: { id: 'x', host: 'h', document: 'd', disclaimer: 'd' }
    }
    const offeringNoDates: OfferingFile = {
      schemaVersion: SCHEMA,
      id: 'A280322O18',
      saleWindow: { from: '2018-01-25', to: '2019-05-30' },
      source: { id: 'x', host: 'h', document: 'd', disclaimer: 'd' }
    }

    const { rows, refreshUuids } = collectOfferingPdfRefreshCandidates({
      documents: docs,
      offeringsByFamily: {
        ktv: { A370923A26: offeringComplete },
        bmap: { A280322O18: offeringNoDates }
      },
      couponsByFamily: {
        ktv: {},
        bmap: {
          A280322O18: {
            schemaVersion: SCHEMA,
            id: 'A280322O18',
            family: 'bmap',
            cols: ['from', 'to', 'rate'],
            rows: [['2018-01-25', null, 3.02]]
          }
        }
      },
      seriesByFamily: {
        ktv: [series],
        bmap: [{ id: 'A280322O18', name: '2028/O', iType: 'FLOAT', status: 'active', issue: null, mat: null }]
      }
    })

    // ktv FIX complete calendar but no coupons → refresh; bmap rates without calendar → refresh
    expect(refreshUuids.has('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')).toBe(true)
    expect(refreshUuids.has('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')).toBe(false)
    expect(refreshUuids.has('cccccccc-cccc-cccc-cccc-cccccccccccc')).toBe(true)
    expect(rows).toHaveLength(2)
  })
})
