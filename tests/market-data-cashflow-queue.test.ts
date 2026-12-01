import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  cashflowArchiveBacklogCount,
  collectAkkCashflowTipSeriesRefs,
  isAkkCatalogCashflowSeries,
  markCashflowFetchFailed,
  markCashflowFetched,
  rankCashflowFetchCandidates,
  selectCashflowFetches,
  syncCashflowArchiveFromTipSeries
} from '../tools/market-data/cashflow-queue.ts'
import { buildCashflowUrl } from '../tools/market-data/fetch-akk-cashflow.ts'
import { cashflowFileFromEnvelope } from '../tools/market-data/normalize-cashflow.ts'
import { emptyMarketTree, mergeSnapshot } from '../tools/market-data/merge.ts'
import { validateMarketTree } from '../tools/market-data/validate.ts'
import {
  MAX_CASHFLOW_FETCHES_PER_RUN,
  SCHEMA_VERSION,
  type AkkEnvelope,
  type CashflowArchiveFile,
  type NormalizedSnapshot
} from '../tools/market-data/types.ts'

const FIXTURE = path.join(
  process.cwd(),
  'tests/fixtures/market-data/cashflows/getCashflow_A270422B20.json'
)

describe('ÁKK getCashflow queue (ADR 0049)', () => {
  it('builds getCashflow URL with longName', () => {
    expect(buildCashflowUrl('A270422B20')).toContain('query=getCashflow')
    expect(buildCashflowUrl('A270422B20')).toContain('longName=A270422B20')
  })

  it('skips WK-origin invent stubs from cashflow tip enqueue (ADR 0049)', () => {
    expect(isAkkCatalogCashflowSeries({})).toBe(true)
    expect(isAkkCatalogCashflowSeries({ identitySource: 'www.akk.hu' })).toBe(true)
    expect(
      isAkkCatalogCashflowSeries({
        identitySource: 'webkincstar.allamkincstar.gov.hu'
      })
    ).toBe(false)

    const tipRefs = collectAkkCashflowTipSeriesRefs({
      ktv: [
        { id: 'A270422B20', identitySource: 'www.akk.hu' },
        { id: 'WKSTUB001', identitySource: 'webkincstar.allamkincstar.gov.hu' },
        { id: 'LEGACY001' }
      ],
      dkj: [
        { id: 'D260930' },
        { id: 'A270422B20', identitySource: 'www.akk.hu' } // dedupe across families
      ]
    })
    expect(tipRefs.map((r) => r.seriesId).sort()).toEqual([
      'A270422B20',
      'D260930',
      'LEGACY001'
    ])
    expect(tipRefs.some((r) => r.seriesId === 'WKSTUB001')).toBe(false)
  })

  it('syncs tip series as pending and ranks never-fetched first', () => {
    const { archive, enqueued } = syncCashflowArchiveFromTipSeries({
      archive: null,
      tipSeries: [
        { seriesId: 'A270422B20', family: 'ktv' },
        { seriesId: 'D260930', family: 'dkj' }
      ],
      generatedAt: '2026-11-30T12:00:00.000Z'
    })
    expect(enqueued).toBe(2)
    expect(archive.documents.every((d) => d.status === 'pending')).toBe(true)

    const withFail = markCashflowFetchFailed({
      archive,
      seriesId: 'D260930',
      family: 'dkj',
      error: 'HTTP 500',
      failedAt: '2026-11-30T12:00:00.000Z'
    })
    expect(withFail.documents.find((d) => d.seriesId === 'D260930')?.failedAt).toBe(
      '2026-11-30T12:00:00.000Z'
    )
    const ranked = rankCashflowFetchCandidates(withFail.documents)
    expect(ranked[0]?.seriesId).toBe('A270422B20')
    expect(ranked[1]?.seriesId).toBe('D260930')
    expect(selectCashflowFetches(withFail.documents, 1)).toHaveLength(1)
    expect(selectCashflowFetches(withFail.documents, 1)[0]?.seriesId).toBe('A270422B20')
    expect(MAX_CASHFLOW_FETCHES_PER_RUN).toBe(20)

    // Oldest failures drain before newer ones (failedAt ascending).
    let twoFails = markCashflowFetchFailed({
      archive,
      seriesId: 'D260930',
      family: 'dkj',
      error: 'old',
      failedAt: '2026-11-01T00:00:00.000Z'
    })
    twoFails = markCashflowFetchFailed({
      archive: twoFails,
      seriesId: 'A270422B20',
      family: 'ktv',
      error: 'new',
      failedAt: '2026-11-30T00:00:00.000Z'
    })
    const failedRank = rankCashflowFetchCandidates(twoFails.documents)
    expect(failedRank.map((d) => d.seriesId)).toEqual(['D260930', 'A270422B20'])
  })

  it('normalizes fixture envelope and merges into tree digests', async () => {
    const envelope = JSON.parse(await readFile(FIXTURE, 'utf8')) as AkkEnvelope
    const file = cashflowFileFromEnvelope({
      seriesId: 'A270422B20',
      family: 'ktv',
      envelope
    })
    expect(file.rows.length).toBe(4)
    expect(file.rows.find((r) => r[0] === '2027-01-22')?.[2]).toBe(5.5)
    expect(file.rows.find((r) => r[0] === '2027-01-22')?.[3]).toBe(141)

    const previous = emptyMarketTree()
    previous.families.ktv.series = {
      schemaVersion: SCHEMA_VERSION,
      family: 'ktv',
      series: [
        {
          id: 'A270422B20',
          isin: 'HU0000404157',
          name: '2027/B',
          issue: '2020-01-15',
          mat: '2027-04-22',
          ccy: 'HUF',
          face: 10000,
          iType: 'FLOAT',
          status: 'active',
          dayCount: 'ACT/360',
          periodMonths: 3,
          ref: 'BUBOR 3M'
        }
      ]
    }
    // Seed required families so validate passes after merge with quotes.
    const snapshot: NormalizedSnapshot = {
      asOf: '2026-11-30',
      byFamily: {
        dkj: {
          series: [
            {
              id: 'D260930',
              isin: null,
              name: 'D260930',
              issue: null,
              mat: '2026-09-30',
              ccy: 'HUF',
              status: 'active',
              dayCount: 'ACT/360'
            }
          ],
          quotes: [
            {
              id: 'D260930',
              row: ['2026-11-30', 99, 99.1, null, null, null]
            }
          ]
        },
        pmap: {
          series: [
            {
              id: 'P2900X',
              isin: null,
              name: 'P2900X',
              issue: null,
              mat: '2029-01-01',
              ccy: 'HUF',
              status: 'active',
              dayCount: 'ACT/360'
            }
          ],
          quotes: [{ id: 'P2900X', row: ['2026-11-30', 100, 100.1, null, null, null] }]
        },
        bmap: {
          series: [
            {
              id: 'B3000X',
              isin: null,
              name: 'B3000X',
              issue: null,
              mat: '2030-01-01',
              ccy: 'HUF',
              status: 'active',
              dayCount: 'ACT/360'
            }
          ],
          quotes: [{ id: 'B3000X', row: ['2026-11-30', 100, 100.1, null, null, null] }]
        },
        ktv: {
          series: previous.families.ktv.series.series,
          quotes: [
            {
              id: 'A270422B20',
              row: ['2026-11-30', 100, 100.2, null, null, 0.5]
            }
          ]
        },
        fixmap: { series: [], quotes: [] },
        mapp: { series: [], quotes: [] },
        baba: { series: [], quotes: [] },
        emap: { series: [], quotes: [] },
        omap: { series: [], quotes: [] },
        ktj: { series: [], quotes: [] },
        map2: { series: [], quotes: [] }
      }
    }

    const synced = syncCashflowArchiveFromTipSeries({
      archive: null,
      tipSeries: [{ seriesId: 'A270422B20', family: 'ktv' }],
      generatedAt: '2026-11-30T12:00:00.000Z'
    })
    const archive = markCashflowFetched({
      archive: synced.archive,
      seriesId: 'A270422B20',
      family: 'ktv',
      cashflow: file,
      fetchedAt: '2026-11-30T12:00:00.000Z'
    })

    const merged = mergeSnapshot(previous, snapshot, {
      generatedAt: '2026-11-30T12:00:00.000Z',
      cashflowUpsertsByFamily: { ktv: { A270422B20: file } },
      cashflowArchive: archive
    })
    expect(merged.changed).toBe(true)
    expect(merged.tree.families.ktv.cashflows.A270422B20?.rows).toHaveLength(4)
    expect(merged.tree.cashflowArchive?.documents[0]?.status).toBe('fetched')
    expect(cashflowArchiveBacklogCount(merged.tree.cashflowArchive)).toBe(0)
    expect(() => validateMarketTree(merged.tree)).not.toThrow()
  })

  it('does not enqueue duplicates on second sync', () => {
    const first = syncCashflowArchiveFromTipSeries({
      archive: null,
      tipSeries: [{ seriesId: 'A270422B20', family: 'ktv' }],
      generatedAt: '2026-11-30T12:00:00.000Z'
    })
    const second = syncCashflowArchiveFromTipSeries({
      archive: first.archive,
      tipSeries: [{ seriesId: 'A270422B20', family: 'ktv' }],
      generatedAt: '2026-11-30T13:00:00.000Z'
    })
    expect(second.enqueued).toBe(0)
    expect(second.archive.documents).toHaveLength(1)
  })
})
