import { mkdtemp, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ingestMarketData } from '../tools/market-data/ingest.ts'
import { loadMarketTree } from '../tools/market-data/io.ts'
import {
  applyWkOriginSeriesEnrichment,
  mergeOfferingsState
} from '../tools/market-data/merge-offerings.ts'
import type { SeriesRecord } from '../tools/market-data/types.ts'
import {
  diffOfferingsAgainstArchive,
  normalizeOfferingEnvelope,
  pathUuidFromOfferingPath
} from '../tools/market-data/normalize-offerings.ts'
import type { AkkEnvelope } from '../tools/market-data/types.ts'

const fixtures = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'market-data'
)

async function loadJson(rel: string): Promise<AkkEnvelope> {
  const text = await readFile(path.join(fixtures, rel), 'utf8')
  return JSON.parse(text) as AkkEnvelope
}

describe('offering listing normalize/diff (ADR 0041)', () => {
  it('extracts path UUID and sale windows from getPublicOfferings', async () => {
    const envelope = await loadJson('offerings/getPublicOfferings_pmap.json')
    const rows = normalizeOfferingEnvelope(envelope, 'pmap')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.seriesId).toBe('A360221I26')
    expect(rows[0]?.saleWindow).toEqual({ from: '2026-07-17', to: '2027-07-16' })
    expect(rows[0]?.pathUuid).toBe('5a3cb5cb-121f-4517-bd62-c06b078b8aa9')
    expect(pathUuidFromOfferingPath('public_offerings/5a3cb5cb-121f-4517-bd62-c06b078b8aa9.pdf')).toBe(
      '5a3cb5cb-121f-4517-bd62-c06b078b8aa9'
    )
  })

  it('marks unknown ISSUE UUIDs when archive is empty; skips TAP and known sha256', async () => {
    const envelope = await loadJson('offerings/getPublicOfferings_pmap.json')
    const rows = normalizeOfferingEnvelope(envelope, 'pmap')
    const emptyDiff = diffOfferingsAgainstArchive(rows, [])
    // Fixture has ISSUE + TAP_CLOSED — only ISSUE is PDF-eligible.
    expect(emptyDiff.unknownDocuments).toHaveLength(1)
    expect(emptyDiff.unknownDocuments[0]?.pathUuid).toBe(
      '5a3cb5cb-121f-4517-bd62-c06b078b8aa9'
    )
    expect(emptyDiff.unknownDocuments[0]?.resourceType).toBe('ISSUE')

    const withHash = diffOfferingsAgainstArchive(rows, [
      {
        pathId: rows[0]!.pathId,
        pathUuid: rows[0]!.pathUuid!,
        family: 'pmap',
        seriesId: rows[0]!.seriesId,
        isin: rows[0]!.isin,
        published: rows[0]!.published,
        modifiedOn: rows[0]!.modifiedOn,
        resourceType: rows[0]!.resourceType,
        sha256: 'a'.repeat(64),
        bytes: 100,
        status: 'downloaded',
        sourceHost: 'documents.akk.hu'
      }
    ])
    expect(withHash.unknownDocuments).toHaveLength(0)
  })

  it('reparseParseFailed requeues sticky parse_failed ISSUE rows only', async () => {
    const envelope = await loadJson('offerings/getPublicOfferings_pmap.json')
    const rows = normalizeOfferingEnvelope(envelope, 'pmap')
    const issue = rows.find((r) => r.resourceType === 'ISSUE')!
    const tap = rows.find((r) => r.resourceType === 'TAP_CLOSED')!
    const diff = diffOfferingsAgainstArchive(
      rows,
      [
        {
          pathId: issue.pathId,
          pathUuid: issue.pathUuid!,
          family: 'pmap',
          seriesId: issue.seriesId,
          isin: issue.isin,
          published: issue.published,
          modifiedOn: issue.modifiedOn,
          resourceType: issue.resourceType,
          sha256: 'c'.repeat(64),
          bytes: 10,
          status: 'parse_failed',
          sourceHost: 'documents.akk.hu'
        },
        {
          pathId: tap.pathId,
          pathUuid: tap.pathUuid!,
          family: 'pmap',
          seriesId: tap.seriesId,
          isin: tap.isin,
          published: tap.published,
          modifiedOn: tap.modifiedOn,
          resourceType: tap.resourceType,
          sha256: 'd'.repeat(64),
          bytes: 10,
          status: 'parse_failed',
          sourceHost: 'documents.akk.hu'
        }
      ],
      { reparseParseFailed: true }
    )
    expect(diff.unknownDocuments.map((r) => r.pathUuid)).toEqual([issue.pathUuid])
  })

  it('reparse skips series with transcribed sibling and enqueues archive-only ISSUE', async () => {
    const envelope = await loadJson('offerings/getPublicOfferings_pmap.json')
    const rows = normalizeOfferingEnvelope(envelope, 'pmap')
    const issue = rows.find((r) => r.resourceType === 'ISSUE')!
    const archiveOnlyUuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const diff = diffOfferingsAgainstArchive(
      rows,
      [
        {
          pathId: issue.pathId,
          pathUuid: issue.pathUuid!,
          family: 'pmap',
          seriesId: issue.seriesId,
          isin: issue.isin,
          published: issue.published,
          modifiedOn: issue.modifiedOn,
          resourceType: 'ISSUE',
          sha256: 'c'.repeat(64),
          bytes: 10,
          status: 'parse_failed',
          sourceHost: 'documents.akk.hu'
        },
        {
          pathId: null,
          pathUuid: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
          family: 'pmap',
          seriesId: issue.seriesId,
          isin: issue.isin,
          published: issue.published,
          modifiedOn: issue.modifiedOn,
          resourceType: 'ISSUE',
          sha256: 'e'.repeat(64),
          bytes: 10,
          status: 'transcribed',
          sourceHost: 'documents.akk.hu'
        },
        {
          pathId: null,
          pathUuid: archiveOnlyUuid,
          family: 'dkj',
          seriesId: 'D270120',
          isin: 'HU0000529999',
          published: '2026-10-01 14:00:00',
          modifiedOn: null,
          resourceType: 'ISSUE',
          sha256: 'f'.repeat(64),
          bytes: 10,
          status: 'parse_failed',
          sourceHost: 'documents.akk.hu'
        }
      ],
      { reparseParseFailed: true }
    )
    expect(diff.unknownDocuments.map((r) => r.pathUuid)).toEqual([archiveOnlyUuid])
    expect(diff.unknownDocuments[0]?.archive).toBe(true)
  })

  it('selectOfferingDownloads keeps one UUID per lacking series', async () => {
    const { selectOfferingDownloads } = await import(
      '../tools/market-data/normalize-offerings.ts'
    )
    const rows = [
      {
        family: 'dkj' as const,
        seriesId: 'D270120',
        name: 'D270120',
        isin: null,
        saleWindow: null,
        pathId: null,
        pathUuid: '11111111-1111-1111-1111-111111111111',
        path: null,
        published: '2026-10-01',
        modifiedOn: null,
        resourceType: 'ISSUE',
        archive: false,
        longName: null
      },
      {
        family: 'dkj' as const,
        seriesId: 'D270120',
        name: 'D270120',
        isin: null,
        saleWindow: null,
        pathId: null,
        pathUuid: '22222222-2222-2222-2222-222222222222',
        path: null,
        published: '2026-09-24',
        modifiedOn: null,
        resourceType: 'ISSUE',
        archive: false,
        longName: null
      },
      {
        family: 'dkj' as const,
        seriesId: 'D270818',
        name: 'D270818',
        isin: null,
        saleWindow: null,
        pathId: null,
        pathUuid: '33333333-3333-3333-3333-333333333333',
        path: null,
        published: '2026-10-05',
        modifiedOn: null,
        resourceType: 'ISSUE',
        archive: false,
        longName: null
      }
    ]
    const selected = selectOfferingDownloads(rows, { transcribedSeriesIds: new Set() })
    expect(selected.map((r) => r.pathUuid)).toEqual([
      '11111111-1111-1111-1111-111111111111',
      '33333333-3333-3333-3333-333333333333'
    ])
  })

  it('prefers non-archive tip for series saleWindow', async () => {
    const envelope = await loadJson('offerings/getPublicOfferings_pmap.json')
    const rows = normalizeOfferingEnvelope(envelope, 'pmap')
    const diff = diffOfferingsAgainstArchive(rows, [])
    const tip = diff.saleWindowsBySeries.get('pmap\0A360221I26')
    expect(tip?.window).toEqual({ from: '2026-07-17', to: '2027-07-16' })
  })
})

describe('mergeOfferingsState', () => {
  it('publishes offering stubs + archive + series saleWindow patches', async () => {
    const envelope = await loadJson('offerings/getPublicOfferings_pmap.json')
    const rows = normalizeOfferingEnvelope(envelope, 'pmap')
    const diff = diffOfferingsAgainstArchive(rows, [])
    const merged = mergeOfferingsState({}, null, {
      listingRows: rows,
      saleWindowsBySeries: diff.saleWindowsBySeries,
      archiveUpserts: [],
      generatedAt: '2026-11-18T18:00:00.000Z'
    })
    expect(merged.offeringsByFamily.pmap?.A360221I26?.saleWindow).toEqual({
      from: '2026-07-17',
      to: '2027-07-16'
    })
    expect(merged.offeringsByFamily.pmap?.A360221I26?.source.host).toBe('www.akk.hu')
    expect(merged.offeringArchive.documents.length).toBeGreaterThanOrEqual(2)
    expect(merged.seriesSaleWindows.some((p) => p.seriesId === 'A360221I26')).toBe(true)
    expect(
      merged.seriesIdentityEnrichments.some(
        (p) => p.seriesId === 'A360221I26' && p.isin != null
      )
    ).toBe(true)
  })

  it('null-fills WK-origin series from ISSUE enrichment; leaves ÁKK series untouched (ADR 0048)', () => {
    const wkStub: SeriesRecord = {
      id: 'A360221I26',
      isin: null,
      name: 'A360221I26',
      issue: null,
      mat: null,
      ccy: 'HUF',
      status: 'delisted',
      // Legacy invent default — ISSUE dayCount must still overwrite on WK-origin.
      dayCount: 'ACT/360',
      identitySource: 'webkincstar.allamkincstar.gov.hu'
    }
    const akkOwned: SeriesRecord = {
      id: 'A360221I26',
      isin: 'HU0000000001',
      name: '2036/I',
      issue: '2026-01-01',
      mat: '2036-02-21',
      ccy: 'HUF',
      status: 'active',
      dayCount: 'ACT/365F',
      identitySource: 'www.akk.hu'
    }
    const patch = {
      family: 'pmap' as const,
      seriesId: 'A360221I26',
      isin: 'HU0000403118',
      name: '2036/I',
      issue: '2026-07-17',
      mat: '2036-02-21',
      dayCount: 'ACT/365F' as const
    }
    const filled = applyWkOriginSeriesEnrichment([wkStub], [patch])
    expect(filled.changed).toBe(true)
    expect(filled.series[0]).toMatchObject({
      identitySource: 'webkincstar.allamkincstar.gov.hu',
      isin: 'HU0000403118',
      name: '2036/I',
      issue: '2026-07-17',
      mat: '2036-02-21',
      dayCount: 'ACT/365F'
    })

    const untouched = applyWkOriginSeriesEnrichment([akkOwned], [patch])
    expect(untouched.changed).toBe(false)
    expect(untouched.series[0].isin).toBe('HU0000000001')
    expect(untouched.series[0].dayCount).toBe('ACT/365F')
  })

  it('migrates TAP parse_failed archive rows to skipped_no_schedule', async () => {
    const envelope = await loadJson('offerings/getPublicOfferings_pmap.json')
    const rows = normalizeOfferingEnvelope(envelope, 'pmap')
    const tap = rows.find((r) => r.resourceType === 'TAP_CLOSED')!
    const previousArchive = {
      schemaVersion: 2 as const,
      generatedAt: '2026-11-18T12:00:00.000Z',
      source: {
        id: 'akk-public-offerings',
        host: 'www.akk.hu',
        disclaimer: 'test'
      },
      documents: [
        {
          pathId: tap.pathId,
          pathUuid: tap.pathUuid!,
          family: 'pmap' as const,
          seriesId: tap.seriesId,
          isin: tap.isin,
          published: tap.published,
          modifiedOn: tap.modifiedOn,
          resourceType: tap.resourceType,
          sha256: 'a'.repeat(64),
          bytes: 12,
          status: 'parse_failed' as const,
          sourceHost: 'documents.akk.hu'
        }
      ]
    }
    const diff = diffOfferingsAgainstArchive(rows, previousArchive.documents)
    const merged = mergeOfferingsState({}, previousArchive, {
      listingRows: rows,
      saleWindowsBySeries: diff.saleWindowsBySeries,
      archiveUpserts: [],
      generatedAt: '2026-11-18T18:00:00.000Z'
    })
    const doc = merged.offeringArchive.documents.find((d) => d.pathUuid === tap.pathUuid)
    expect(doc?.status).toBe('skipped_no_schedule')
    expect(doc?.sha256).toBe('a'.repeat(64))
  })

  it('migrates ISSUE parse_failed to skipped_already_transcribed when series has transcription', async () => {
    const envelope = await loadJson('offerings/getPublicOfferings_pmap.json')
    const rows = normalizeOfferingEnvelope(envelope, 'pmap')
    const issue = rows.find((r) => r.resourceType === 'ISSUE')!
    const failedUuid = 'ffffffff-ffff-ffff-ffff-ffffffffffff'
    const previousArchive = {
      schemaVersion: 2 as const,
      generatedAt: '2026-11-18T12:00:00.000Z',
      source: {
        id: 'akk-public-offerings',
        host: 'www.akk.hu',
        disclaimer: 'test'
      },
      documents: [
        {
          pathId: null,
          pathUuid: failedUuid,
          family: 'pmap' as const,
          seriesId: issue.seriesId,
          isin: issue.isin,
          published: issue.published,
          modifiedOn: issue.modifiedOn,
          resourceType: 'ISSUE',
          sha256: 'b'.repeat(64),
          bytes: 12,
          status: 'parse_failed' as const,
          sourceHost: 'documents.akk.hu'
        },
        {
          pathId: issue.pathId,
          pathUuid: issue.pathUuid!,
          family: 'pmap' as const,
          seriesId: issue.seriesId,
          isin: issue.isin,
          published: issue.published,
          modifiedOn: issue.modifiedOn,
          resourceType: 'ISSUE',
          sha256: 'c'.repeat(64),
          bytes: 20,
          status: 'transcribed' as const,
          sourceHost: 'documents.akk.hu'
        }
      ]
    }
    const diff = diffOfferingsAgainstArchive(rows, previousArchive.documents)
    const merged = mergeOfferingsState({}, previousArchive, {
      listingRows: rows,
      saleWindowsBySeries: diff.saleWindowsBySeries,
      archiveUpserts: [],
      generatedAt: '2026-11-18T18:00:00.000Z'
    })
    const doc = merged.offeringArchive.documents.find((d) => d.pathUuid === failedUuid)
    expect(doc?.status).toBe('skipped_already_transcribed')
    expect(doc?.sha256).toBe('b'.repeat(64))
    expect(merged.archiveSkippedAlreadyTranscribed).toBe(1)
  })
})

describe('ingestMarketData offerings listing', () => {
  it('writes offerings and archive from offline fixtures without PDF download', async () => {
    const catalog = await loadJson('catalog.json')
    const rates = await loadJson('network-rates.json')
    const pmap = await loadJson('offerings/getPublicOfferings_pmap.json')
    const baba = await loadJson('offerings/getPublicOfferings_baba.json')
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'market-offerings-'))
    const rawDir = path.join(tmp, 'raw')

    const report = await ingestMarketData({
      root: tmp,
      rawDir,
      catalog,
      networkRates: rates,
      skipAllampapir: true,
      skipRetailInterest: true,
      skipInflation: true,
      skipWebkincstar: true,
      offeringEnvelopesByFamily: { pmap, baba },
      generatedAt: '2026-11-18T18:00:00.000Z'
    })

    expect(report.offeringsUpdated).toBe(true)
    expect(report.offeringsSoftFailed).toBe(false)
    expect(report.offeringPdfsDownloaded).toBe(0)

    const tree = await loadMarketTree(tmp)
    expect(tree.offeringArchive?.documents.length).toBeGreaterThan(0)
    expect(tree.families.pmap.offerings.A360221I26?.saleWindow?.from).toBe('2026-07-17')
    expect(tree.families.baba.offerings.A450201S26?.saleWindow?.from).toBe('2026-02-02')
    expect(tree.manifest?.refs?.offeringArchive).toBe('refs/offering-archive.json')

    // Second identical run: digest-gated no-op for offerings content.
    const second = await ingestMarketData({
      root: tmp,
      previousRoot: tmp,
      rawDir,
      catalog,
      networkRates: rates,
      skipAllampapir: true,
      skipRetailInterest: true,
      skipInflation: true,
      skipWebkincstar: true,
      offeringEnvelopesByFamily: { pmap, baba },
      generatedAt: '2026-11-18T19:00:00.000Z'
    })
    expect(second.changed).toBe(false)
  })

  it('skipOfferings keeps previous archive and still publishes prices', async () => {
    const catalog = await loadJson('catalog.json')
    const rates = await loadJson('network-rates.json')
    const pmap = await loadJson('offerings/getPublicOfferings_pmap.json')
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'market-offerings-skip-'))
    const rawDir = path.join(tmp, 'raw')

    await ingestMarketData({
      root: tmp,
      rawDir,
      catalog,
      networkRates: rates,
      skipAllampapir: true,
      skipRetailInterest: true,
      skipInflation: true,
      skipWebkincstar: true,
      offeringEnvelopesByFamily: { pmap },
      generatedAt: '2026-11-18T18:00:00.000Z'
    })
    const before = await loadMarketTree(tmp)
    expect(before.offeringArchive?.documents.length).toBeGreaterThan(0)

    const report = await ingestMarketData({
      root: tmp,
      previousRoot: tmp,
      rawDir,
      catalog,
      networkRates: rates,
      skipAllampapir: true,
      skipRetailInterest: true,
      skipInflation: true,
      skipWebkincstar: true,
      skipOfferings: true,
      generatedAt: '2026-11-18T19:00:00.000Z'
    })
    expect(report.offeringsUpdated).toBe(false)
    const after = await loadMarketTree(tmp)
    expect(after.offeringArchive?.documents.length).toBe(
      before.offeringArchive?.documents.length
    )
  })
})

describe('ktv / MÁK offering ingest E2E (ADR 0044)', () => {
  function pdfResponse(body = '%PDF-1.4 fake-mak-offering'): Response {
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'application/pdf' }
    })
  }

  it('publishes FIX+FLOAT ktv offerings; FLOAT keeps dates and invents no coupons', async () => {
    const catalog = await loadJson('catalog.json')
    const rates = await loadJson('network-rates.json')
    const ktv = await loadJson('offerings/getPublicOfferings_ktv.json')
    const makText = await readFile(
      path.join(fixtures, 'offerings/pdf-text/ktv-mak-2037-a.txt'),
      'utf8'
    )
    const floatText = await readFile(
      path.join(fixtures, 'offerings/pdf-text/ktv-mak-2036-b-float.txt'),
      'utf8'
    )
    const fixUuid = '97f2a5b9-1ebf-4202-bc86-3f7e2f5f2e96'
    const floatUuid = '8eb21c40-060c-4c25-87b1-71207d22fa86'
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'market-offerings-ktv-'))
    const rawDir = path.join(tmp, 'raw')

    let pdfHits = 0
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input)
      if (url.includes('.pdf')) {
        pdfHits += 1
        return pdfResponse()
      }
      return new Response('nope', { status: 404 })
    }

    const report = await ingestMarketData({
      root: tmp,
      rawDir,
      catalog,
      networkRates: rates,
      skipAllampapir: true,
      skipRetailInterest: true,
      skipInflation: true,
      skipWebkincstar: true,
      offeringEnvelopesByFamily: { ktv },
      fetchImpl,
      offeringPdfTextByUuid: {
        [fixUuid]: makText,
        [floatUuid]: floatText
      },
      generatedAt: '2026-11-22T15:00:00.000Z'
    })

    expect(report.offeringsUpdated).toBe(true)
    expect(report.offeringsSoftFailed).toBe(false)
    expect(report.offeringPdfsDownloaded).toBe(2)
    expect(pdfHits).toBeGreaterThanOrEqual(2)

    const tree = await loadMarketTree(tmp)
    const offering = tree.families.ktv.offerings.A370923A26
    expect(offering?.paymentDates?.[0]).toBe('2026-09-23')
    expect(offering?.paymentDates?.at(-1)).toBe('2037-09-23')
    expect(offering?.paymentDates).toHaveLength(12)
    expect(offering?.saleWindow).toBeUndefined()
    expect(offering?.dayCount).toBeUndefined()
    expect(offering?.source?.host).toMatch(/akk\.hu/i)

    // ADR 0044 FIX: paymentRates land in coupons/<id>.json (issue + payment bands).
    const fixCoupons = tree.families.ktv.coupons.A370923A26
    expect(fixCoupons).toBeTruthy()
    expect(fixCoupons?.rows[0]?.[0]).toBe('2026-02-18')
    expect(fixCoupons?.rows[0]?.[2]).toBe(3.72)
    expect(fixCoupons?.rows[1]?.[0]).toBe('2026-09-23')
    expect(fixCoupons?.rows[1]?.[2]).toBe(3.72)
    expect(fixCoupons?.rows[2]?.[0]).toBe('2027-09-23')
    expect(fixCoupons?.rows[2]?.[2]).toBe(6.25)
    expect(fixCoupons?.rows.at(-1)?.[2]).toBe(6.25)

    const floatOffering = tree.families.ktv.offerings.A361126B26
    expect(floatOffering?.paymentDates?.[0]).toBe('2027-11-26')
    expect(floatOffering?.paymentDates?.at(-1)).toBe('2036-11-26')
    expect(floatOffering?.paymentDates).toHaveLength(10)
    expect(floatOffering?.saleWindow).toBeUndefined()
    expect(floatOffering?.dayCount).toBeUndefined()
    // Offering ingest never invents FLOAT coupon rates / coupon files (ADR 0044 / 0047).
    expect(tree.families.ktv.coupons.A361126B26).toBeUndefined()
    expect(Object.keys(tree.families.ktv.coupons)).toEqual(['A370923A26'])

    const floatDoc = tree.offeringArchive?.documents.find((d) => d.pathUuid === floatUuid)
    expect(floatDoc?.sha256).toBeTruthy()
    expect(floatDoc?.status).toBe('transcribed')
    expect(floatDoc?.family).toBe('ktv')

    const fixDoc = tree.offeringArchive?.documents.find((d) => d.pathUuid === fixUuid)
    expect(fixDoc?.status).toBe('transcribed')
    expect(fixDoc?.family).toBe('ktv')
  })
})

describe('offering ingest budget (quiet day) + paymentDates E2E', () => {
  function pdfResponse(body = '%PDF-1.4 fake-offering'): Response {
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'application/pdf' }
    })
  }

  it('downloads+parses once via fetchImpl; archive-match second run hits zero PDFs', async () => {
    const catalog = await loadJson('catalog.json')
    const rates = await loadJson('network-rates.json')
    const pmap = await loadJson('offerings/getPublicOfferings_pmap.json')
    const baba = await loadJson('offerings/getPublicOfferings_baba.json')
    const pmapText = await readFile(
      path.join(fixtures, 'offerings/pdf-text/pmap-2036-i1.txt'),
      'utf8'
    )
    const babaText = await readFile(
      path.join(fixtures, 'offerings/pdf-text/baba-2045-s.txt'),
      'utf8'
    )
    const tipPmapUuid = '5a3cb5cb-121f-4517-bd62-c06b078b8aa9'
    const babaUuid = 'd1599c29-cd4a-417a-ae7a-932bfa987a70'
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'market-offerings-quiet-'))
    const rawDir = path.join(tmp, 'raw')
    const envelopes = { pmap, baba }

    let pdfHits = 0
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input)
      if (url.includes('.pdf')) {
        pdfHits += 1
        return pdfResponse()
      }
      return new Response('nope', { status: 404 })
    }

    const first = await ingestMarketData({
      root: tmp,
      rawDir,
      catalog,
      networkRates: rates,
      skipAllampapir: true,
      skipRetailInterest: true,
      skipInflation: true,
      skipWebkincstar: true,
      offeringEnvelopesByFamily: envelopes,
      // Offline ÁKK fixtures alone skip the PDF gate; fetchImpl enables it so
      // archive-match dedupe is actually exercised (ADR 0041 quiet-day budget).
      fetchImpl,
      offeringPdfTextByUuid: {
        [tipPmapUuid]: pmapText,
        [babaUuid]: babaText
      },
      generatedAt: '2026-11-18T18:00:00.000Z'
    })
    expect(first.offeringsUpdated).toBe(true)
    // ISSUE-only gate: PMÁP ISSUE + BABA ISSUE (TAP_CLOSED is metadata-only).
    expect(first.offeringPdfsDownloaded).toBe(2)
    expect(first.offeringPdfsParseFailed).toBe(0)
    expect(pdfHits).toBeGreaterThanOrEqual(2)

    const tree = await loadMarketTree(tmp)
    expect(tree.families.pmap.offerings.A360221I26?.paymentDates?.[0]).toBe('2027-02-21')
    expect(tree.families.pmap.offerings.A360221I26?.dayCount).toBe('ACT/ACT')
    expect(tree.families.pmap.offerings.A360221I26?.paymentDatesSource).toBe('pdf-table')
    // ADR 0050: baba wording-only calendars are not published.
    expect(tree.families.baba.offerings.A450201S26?.paymentDates).toBeUndefined()
    expect(tree.families.baba.offerings.A450201S26?.dayCount).toBe('ACT/ACT')
    expect(
      tree.offeringArchive?.documents.filter((d) => d.sha256 != null).length
    ).toBeGreaterThanOrEqual(2)
    expect(
      tree.offeringArchive?.documents.find(
        (d) => d.pathUuid === '9b403e1a-a2a2-4d78-a391-b62ad4fb9d3c'
      )?.status
    ).toBe('listed')

    const pdfHitsBeforeSecond = pdfHits
    const second = await ingestMarketData({
      root: tmp,
      previousRoot: tmp,
      rawDir,
      catalog,
      networkRates: rates,
      skipAllampapir: true,
      skipRetailInterest: true,
      skipInflation: true,
      skipWebkincstar: true,
      offeringEnvelopesByFamily: envelopes,
      fetchImpl,
      offeringPdfTextByUuid: {
        [tipPmapUuid]: pmapText,
        [babaUuid]: babaText
      },
      generatedAt: '2026-11-18T19:00:00.000Z'
    })
    expect(second.offeringPdfsDownloaded).toBe(0)
    expect(second.offeringPdfsPending).toBe(0)
    expect(pdfHits).toBe(pdfHitsBeforeSecond)
  })
})

describe('fetchAkkOfferingListings soft-fail isolation', () => {
  it('isolates per-family failures without aborting siblings', async () => {
    const { fetchAkkOfferingListings } = await import(
      '../tools/market-data/fetch-akk-offerings.ts'
    )
    const pmap = await loadJson('offerings/getPublicOfferings_pmap.json')
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'offerings-fetch-'))
    const result = await fetchAkkOfferingListings({
      rawDir: tmp,
      families: ['pmap', 'bmap'],
      envelopesByFamily: { pmap },
      retries: 1,
      backoffMs: 1,
      fetchImpl: async () => {
        throw new Error('bmap listing down')
      }
    })
    expect(result.byFamily.map((f) => f.family)).toEqual(['pmap'])
    expect(result.failures.map((f) => f.family)).toEqual(['bmap'])
  })
})

describe('offering listing historical backfill (ADR 0041 §6m)', () => {
  it('builds tip URLs without end bound and backfill URLs with ptsEnd/auctionEnd', async () => {
    const {
      buildPublicOfferingsUrl,
      offeringListingEndBoundBeforeDate
    } = await import('../tools/market-data/fetch-akk-offerings.ts')
    expect(offeringListingEndBoundBeforeDate('2026-08-01')).toBe('2026-07-31')
    const tipTap = buildPublicOfferingsUrl('pmap')
    expect(tipTap).toContain('ptsStart=1900-01-01')
    expect(tipTap).not.toContain('ptsEnd=')
    const backfillTap = buildPublicOfferingsUrl('pmap', undefined, {
      endBoundIso: '2026-07-31'
    })
    expect(backfillTap).toContain('ptsEnd=2026-07-31')
    const tipAuction = buildPublicOfferingsUrl('dkj')
    expect(tipAuction).not.toContain('auctionEnd=')
    const backfillAuction = buildPublicOfferingsUrl('dkj', undefined, {
      endBoundIso: '2026-07-31'
    })
    expect(backfillAuction).toContain('auctionEnd=2026-07-31')
  })

  it('unions tip + backfill envelopes by path UUID (tip wins)', async () => {
    const { unionOfferingEnvelopeData } = await import(
      '../tools/market-data/fetch-akk-offerings.ts'
    )
    const tip = {
      meta: { status: 'OK' },
      data: [
        {
          name: 'TIP',
          path: 'public_offerings/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf',
          pathId: 'tip-id'
        },
        {
          name: 'SHARED-TIP',
          path: 'public_offerings/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.pdf',
          pathId: 'shared'
        }
      ]
    }
    const backfill = {
      meta: { status: 'OK' },
      data: [
        {
          name: 'SHARED-OLD',
          path: 'public_offerings/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.pdf',
          pathId: 'shared'
        },
        {
          name: 'OLD',
          path: 'public_offerings/cccccccc-cccc-4ccc-8ccc-cccccccccccc.pdf',
          pathId: 'old-id'
        }
      ]
    }
    const merged = unionOfferingEnvelopeData(tip, backfill)
    expect(merged.data).toHaveLength(3)
    expect((merged.data as Array<{ name: string }>).map((r) => r.name)).toEqual([
      'TIP',
      'SHARED-TIP',
      'OLD'
    ])
  })

  it('merges backfill fixture unknowns without dropping tip unknowns', async () => {
    const { fetchAkkOfferingListings } = await import(
      '../tools/market-data/fetch-akk-offerings.ts'
    )
    const { SCHEMA_VERSION } = await import('../tools/market-data/types.ts')
    const tip = await loadJson('offerings/getPublicOfferings_pmap.json')
    const tipRows = normalizeOfferingEnvelope(tip, 'pmap')
    const tipUuid = tipRows[0]?.pathUuid
    expect(tipUuid).toBeTruthy()
    const backfillUuid = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const backfill = {
      meta: { status: 'OK' },
      data: [
        {
          ...((tip.data as unknown[])[0] as Record<string, unknown>),
          name: '2030/I-BACKFILL',
          path: `public_offerings/${backfillUuid}.pdf`,
          pathId: backfillUuid,
          published: '2024-01-15 12:00:00',
          endPeriod: '2024-01-31',
          resourceType: 'ISSUE'
        }
      ]
    }
    // No listingDiscovery yet → bootstrap from tip page min endPeriod − 1.
    const archive = {
      schemaVersion: SCHEMA_VERSION,
      generatedAt: '2026-11-24T00:00:00.000Z',
      source: {
        id: 'akk-public-offerings' as const,
        host: 'www.akk.hu' as const,
        disclaimer: 'test'
      },
      documents: []
    }
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'offerings-backfill-'))
    const result = await fetchAkkOfferingListings({
      rawDir: tmp,
      families: ['pmap'],
      envelopesByFamily: { pmap: tip },
      backfillEnvelopesByFamily: { pmap: backfill },
      offeringArchive: archive
    })
    expect(result.byFamily).toHaveLength(1)
    expect(result.byFamily[0]?.backfillMerged).toBe(true)
    expect(result.byFamily[0]?.backfillStatus).toBe('merged')
    // Tip fixture min endPeriod is 2026-07-16 → bootstrap endBound 2026-07-15.
    expect(result.byFamily[0]?.listingEndBoundUsed).toBe('2026-07-15')
    expect(result.byFamily[0]?.listingDiscoveryNext).toEqual({
      endBound: '2024-01-30',
      exhausted: false
    })
    expect(result.byFamily[0]?.tipEnvelope).toBeDefined()
    expect(result.byFamily[0]?.backfillEnvelope).toBeDefined()
    const mergedRows = normalizeOfferingEnvelope(result.byFamily[0]!.envelope, 'pmap')
    const uuids = new Set(mergedRows.map((r) => r.pathUuid))
    expect(uuids.has(tipUuid!)).toBe(true)
    expect(uuids.has(backfillUuid)).toBe(true)
    const diff = diffOfferingsAgainstArchive(mergedRows, archive.documents)
    expect(diff.unknownDocuments.some((r) => r.pathUuid === tipUuid)).toBe(true)
    expect(diff.unknownDocuments.some((r) => r.pathUuid === backfillUuid)).toBe(true)

    const { offeringListingSourceByUuid } = await import(
      '../tools/market-data/normalize-offerings.ts'
    )
    const bySource = offeringListingSourceByUuid(
      result.byFamily[0]!.tipEnvelope,
      result.byFamily[0]!.backfillEnvelope
    )
    expect(bySource.get(tipUuid!)).toBe('tip')
    expect(bySource.get(backfillUuid)).toBe('backfill')
  })

  it('skips backfill GET when listing discovery cursor is exhausted', async () => {
    const { fetchAkkOfferingListings } = await import(
      '../tools/market-data/fetch-akk-offerings.ts'
    )
    const { SCHEMA_VERSION } = await import('../tools/market-data/types.ts')
    const tip = await loadJson('offerings/getPublicOfferings_pmap.json')
    const archive = {
      schemaVersion: SCHEMA_VERSION,
      generatedAt: '2026-11-24T00:00:00.000Z',
      source: {
        id: 'akk-public-offerings' as const,
        host: 'www.akk.hu' as const,
        disclaimer: 'test'
      },
      documents: [],
      listingDiscovery: {
        pmap: { endBound: '2020-01-01', exhausted: true }
      }
    }
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'offerings-exhausted-'))
    const result = await fetchAkkOfferingListings({
      rawDir: tmp,
      families: ['pmap'],
      envelopesByFamily: { pmap: tip },
      backfillEnvelopesByFamily: {
        pmap: { meta: { status: 'OK' }, data: [{ name: 'SHOULD-NOT-USE' }] }
      },
      offeringArchive: archive
    })
    expect(result.byFamily[0]?.backfillStatus).toBe('exhausted')
    expect(result.byFamily[0]?.backfillMerged).toBe(false)
    expect(result.byFamily[0]?.backfillEnvelope).toBeNull()
    expect(result.byFamily[0]?.listingDiscoveryNext).toEqual({
      endBound: '2020-01-01',
      exhausted: true
    })
  })

  it('advances past an all-known backfill page and marks empty pages exhausted', async () => {
    const {
      advanceListingDiscovery,
      bootstrapListingEndBoundFromTip
    } = await import('../tools/market-data/offering-listing-discovery.ts')
    const tip = await loadJson('offerings/getPublicOfferings_ktv.json')
    // Tip auctionDates 2026-11-19 / 2026-11-18 stay clustered near published —
    // bootstrap uses min filter date − 1 (not tip success frontier).
    expect(bootstrapListingEndBoundFromTip('ktv', tip)).toBe('2026-11-17')

    const advanced = advanceListingDiscovery({
      family: 'ktv',
      endBoundUsed: '2026-11-17',
      backfillEnvelope: {
        data: [
          { auctionDate: '2026-11-10' },
          { auctionDate: '2026-10-01' },
          { auctionDate: '2026-09-15' }
        ]
      }
    })
    expect(advanced.reason).toBe('advanced')
    expect(advanced.next).toEqual({ endBound: '2026-09-14', exhausted: false })

    const empty = advanceListingDiscovery({
      family: 'ktv',
      endBoundUsed: '2020-01-01',
      backfillEnvelope: { data: [] }
    })
    expect(empty.reason).toBe('exhausted_empty')
    expect(empty.next.exhausted).toBe(true)
  })

  it('rejects corrupt listingDiscovery maps', async () => {
    const { assertValidListingDiscoveryMap } = await import(
      '../tools/market-data/offering-listing-discovery.ts'
    )
    expect(() =>
      assertValidListingDiscoveryMap({
        notafamily: { endBound: '2026-01-01', exhausted: false }
      })
    ).toThrow(/unknown family key/)
    expect(() =>
      assertValidListingDiscoveryMap({
        pmap: { endBound: 'not-a-date', exhausted: false }
      })
    ).toThrow(/endBound must be YYYY-MM-DD/)
    expect(() =>
      assertValidListingDiscoveryMap({
        pmap: { endBound: '2026-01-01', exhausted: 'yes' }
      })
    ).toThrow(/exhausted must be boolean/)
    expect(() =>
      assertValidListingDiscoveryMap({
        pmap: { endBound: '2026-01-01', exhausted: true }
      })
    ).not.toThrow()
  })

  it('counts mid-run exhaustion via listingDiscoveryNext for Actions notice', async () => {
    const { fetchAkkOfferingListings } = await import(
      '../tools/market-data/fetch-akk-offerings.ts'
    )
    const tip = await loadJson('offerings/getPublicOfferings_ktv.json')
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'offerings-exhaust-count-'))
    // Empty backfill page → advance marks exhausted while status stays merged.
    const result = await fetchAkkOfferingListings({
      rawDir: tmp,
      families: ['ktv'],
      envelopesByFamily: { ktv: tip },
      backfillEnvelopesByFamily: { ktv: { meta: { status: 'OK' }, data: [] } },
      offeringArchive: null
    })
    expect(result.byFamily[0]?.backfillStatus).toBe('merged')
    expect(result.byFamily[0]?.listingDiscoveryNext?.exhausted).toBe(true)
  })

  it('persists listingDiscovery cursor updates through mergeOfferingsState', async () => {
    const { mergeOfferingsState } = await import('../tools/market-data/merge-offerings.ts')
    const { SCHEMA_VERSION } = await import('../tools/market-data/types.ts')
    const previous = {
      schemaVersion: SCHEMA_VERSION,
      generatedAt: '2026-11-24T00:00:00.000Z',
      source: {
        id: 'akk-public-offerings' as const,
        host: 'www.akk.hu' as const,
        disclaimer: 'test'
      },
      documents: [],
      listingDiscovery: {
        pmap: { endBound: '2026-07-15', exhausted: false }
      }
    }
    const merged = mergeOfferingsState({}, previous, {
      listingRows: [],
      saleWindowsBySeries: new Map(),
      archiveUpserts: [],
      listingDiscoveryUpdates: {
        pmap: { endBound: '2026-01-01', exhausted: false },
        ktv: { endBound: '2025-06-01', exhausted: true }
      },
      generatedAt: '2026-11-24T12:00:00.000Z'
    })
    expect(merged.offeringArchive.listingDiscovery).toEqual({
      pmap: { endBound: '2026-01-01', exhausted: false },
      ktv: { endBound: '2025-06-01', exhausted: true }
    })
    expect(merged.archiveChanged).toBe(true)
  })

  it('classifies overlapping tip∪backfill UUIDs as tip (tip wins)', async () => {
    const { offeringListingSourceByUuid } = await import(
      '../tools/market-data/normalize-offerings.ts'
    )
    const shared = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const tipOnly = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const tip: AkkEnvelope = {
      data: [
        {
          path: `public_offerings/${shared}.pdf`,
          pathId: '1',
          longName: 'Shared',
          resourceType: 'ISSUE',
          published: '2026-11-01'
        },
        {
          path: `public_offerings/${tipOnly}.pdf`,
          pathId: '2',
          longName: 'Tip only',
          resourceType: 'ISSUE',
          published: '2026-11-02'
        }
      ]
    }
    const backfill: AkkEnvelope = {
      data: [
        {
          path: `public_offerings/${shared}.pdf`,
          pathId: '1',
          longName: 'Shared older',
          resourceType: 'ISSUE',
          published: '2026-06-01'
        },
        {
          path: 'public_offerings/cccccccc-cccc-4ccc-8ccc-cccccccccccc.pdf',
          pathId: '3',
          longName: 'Backfill only',
          resourceType: 'ISSUE',
          published: '2026-05-01'
        }
      ]
    }
    const bySource = offeringListingSourceByUuid(tip, backfill)
    expect(bySource.get(shared)).toBe('tip')
    expect(bySource.get(tipOnly)).toBe('tip')
    expect(bySource.get('cccccccc-cccc-4ccc-8ccc-cccccccccccc')).toBe('backfill')
  })
})

describe('ktv / MÁK offering family registration (ADR 0044)', () => {
  it('maps ÁKK label KTV (and MAK gloss) to family ktv with auction URL', async () => {
    const {
      OFFERING_FAMILIES,
      OFFERING_LABEL_BY_FAMILY,
      isOfferingFamily,
      offeringFamilyFromLabel
    } = await import('../tools/market-data/offering-families.ts')
    const { buildPublicOfferingsUrl } = await import('../tools/market-data/fetch-akk-offerings.ts')

    expect(isOfferingFamily('ktv')).toBe(true)
    expect(OFFERING_FAMILIES).toContain('ktv')
    expect(OFFERING_LABEL_BY_FAMILY.ktv).toEqual({ label: 'KTV', mode: 'auction' })
    expect(offeringFamilyFromLabel('KTV')).toBe('ktv')
    expect(offeringFamilyFromLabel('MÁK')).toBe('ktv')
    expect(offeringFamilyFromLabel('MAK')).toBe('ktv')

    const url = buildPublicOfferingsUrl('ktv')
    expect(url).toContain('label=KTV')
    expect(url).toContain('auctionStart=')
    expect(url).toContain('auctionType=ISSUE')
    expect(url).not.toContain('ptsStart=')
  })

  it('normalizes KTV auction listings without inventing saleWindow', async () => {
    const envelope = await loadJson('offerings/getPublicOfferings_ktv.json')
    const rows = normalizeOfferingEnvelope(envelope, 'ktv')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.family).toBe('ktv')
    expect(rows[0]?.seriesId).toBe('A370923A26')
    expect(rows[0]?.saleWindow).toBeNull()
    expect(rows[0]?.pathUuid).toBe('97f2a5b9-1ebf-4202-bc86-3f7e2f5f2e96')
    expect(rows[0]?.resourceType).toBe('ISSUE')
    expect(rows[1]?.seriesId).toBe('A361126B26')
    expect(rows[1]?.saleWindow).toBeNull()

    const diff = diffOfferingsAgainstArchive(rows, [])
    expect(diff.unknownDocuments).toHaveLength(2)
    expect(diff.saleWindowsBySeries.size).toBe(0)
  })
})

describe('parseOfferingPdfText', () => {
  it('extracts PMÁP explicit payment dates and ACT/ACT day-count', async () => {
    const { parseOfferingPdfText } = await import('../tools/market-data/parse-offering-pdf.ts')
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/pmap-2036-i1.txt'),
      'utf8'
    )
    const parsed = parseOfferingPdfText(text)
    expect(parsed.dayCount).toBe('ACT/ACT')
    expect(parsed.paymentDates[0]).toBe('2027-02-21')
    expect(parsed.paymentDates.at(-1)).toBe('2036-02-21')
    expect(parsed.paymentDates).toHaveLength(10)
  })

  it('Babakötvény wording-only calendar yields empty paymentDates (ADR 0050)', async () => {
    const { parseOfferingPdfText } = await import('../tools/market-data/parse-offering-pdf.ts')
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/baba-2045-s.txt'),
      'utf8'
    )
    const parsed = parseOfferingPdfText(text)
    expect(parsed.dayCount).toBe('ACT/ACT')
    expect(parsed.paymentDates).toEqual([])
    expect(parsed.paymentDatesSource).toBeUndefined()
  })

  it('parses FixMAP split kamatfizetés date list', async () => {
    const { parseOfferingPdfText } = await import('../tools/market-data/parse-offering-pdf.ts')
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/fixmap-2029-q26.txt'),
      'utf8'
    )
    const parsed = parseOfferingPdfText(text)
    expect(parsed.dayCount).toBe('ACT/ACT')
    expect(parsed.maturity).toBe('2029-07-24')
    expect(parsed.paymentDates[0]).toBe('2026-10-24')
    expect(parsed.paymentDates.at(-1)).toBe('2029-07-24')
    expect(parsed.paymentDates).toHaveLength(12)
  })

  it('parses FixMÁP two-column kamatfizetés layout (live pdftotext -layout)', async () => {
    const { parseOfferingPdfText } = await import('../tools/market-data/parse-offering-pdf.ts')
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/fixmap-2029-q26-twocol.txt'),
      'utf8'
    )
    const parsed = parseOfferingPdfText(text)
    expect(parsed.dayCount).toBe('ACT/ACT')
    expect(parsed.maturity).toBe('2029-07-24')
    expect(parsed.paymentDates[0]).toBe('2026-10-24')
    expect(parsed.paymentDates.at(-1)).toBe('2029-07-24')
    expect(parsed.paymentDates).toHaveLength(12)
  })

  it('parses MÁPP Kamatteljesítés table payment dates and Éves kamat (ADR 0053)', async () => {
    const { parseOfferingPdfText } = await import('../tools/market-data/parse-offering-pdf.ts')
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/mapp-2031-m26.txt'),
      'utf8'
    )
    const parsed = parseOfferingPdfText(text)
    expect(parsed.dayCount).toBe('ACT/ACT')
    expect(parsed.maturity).toBe('2031-02-27')
    expect(parsed.paymentDates).toEqual([
      '2027-02-27',
      '2028-02-27',
      '2029-02-27',
      '2030-02-27',
      '2031-02-27'
    ])
    expect(parsed.paymentRates).toEqual([6.5, 6.75, 7, 7.25, 7.5])
    expect(parsed.paymentPeriodStarts).toEqual([
      '2026-01-06',
      '2027-02-27',
      '2028-02-27',
      '2029-02-27',
      '2030-02-27'
    ])
  })

  it('parses MÁPP Éves kamat whole-number percent forms (ADR 0053)', async () => {
    const { parseOfferingPdfText } = await import('../tools/market-data/parse-offering-pdf.ts')
    const text = `
Kamatteljesítési napok, éves kamat és a tényleges kamat mértéke:
2026.01.06 - 2027.02.27 2027.02.27 7% 7%
2027.02.27 - 2028.02.27 2028.02.27 7,25% 7,25%
Kamatszámítás algoritmusa: Tényleges/tényleges
Lejárat napja: 2028. február 27.
`
    const parsed = parseOfferingPdfText(text)
    expect(parsed.paymentDates).toEqual(['2027-02-27', '2028-02-27'])
    expect(parsed.paymentRates).toEqual([7, 7.25])
  })

  it('accepts DKJ zero-coupon ISSUE with empty paymentDates + ACT/360', async () => {
    const { parseOfferingPdfText } = await import('../tools/market-data/parse-offering-pdf.ts')
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/dkj-d270623.txt'),
      'utf8'
    )
    const parsed = parseOfferingPdfText(text)
    expect(parsed.dayCount).toBe('ACT/360')
    expect(parsed.maturity).toBe('2027-06-23')
    expect(parsed.paymentDates).toEqual([])
  })

  it('classifies Babakötvény KÖZLEMÉNY amendments as skip_no_schedule', async () => {
    const { classifyOfferingPdfText, parseOfferingPdfText } = await import(
      '../tools/market-data/parse-offering-pdf.ts'
    )
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/baba-kozlemeny-modositas.txt'),
      'utf8'
    )
    expect(classifyOfferingPdfText(text)).toBe('skip_no_schedule')
    expect(() => parseOfferingPdfText(text)).toThrow(/No paymentDates or dayCount/)
  })

  it('classifies real Baba and DKJ offering text as parse', async () => {
    const { classifyOfferingPdfText } = await import('../tools/market-data/parse-offering-pdf.ts')
    const baba = await readFile(path.join(fixtures, 'offerings/pdf-text/baba-2045-s.txt'), 'utf8')
    const dkj = await readFile(path.join(fixtures, 'offerings/pdf-text/dkj-d270623.txt'), 'utf8')
    expect(classifyOfferingPdfText(baba)).toBe('parse')
    expect(classifyOfferingPdfText(dkj)).toBe('parse')
  })

  it('parses MÁK/KTV annual date±rate kamatfizetés table (2037/A)', async () => {
    const { classifyOfferingPdfText, parseOfferingPdfText } = await import(
      '../tools/market-data/parse-offering-pdf.ts'
    )
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/ktv-mak-2037-a.txt'),
      'utf8'
    )
    expect(classifyOfferingPdfText(text)).toBe('parse')
    const parsed = parseOfferingPdfText(text)
    expect(parsed.maturity).toBe('2037-09-23')
    expect(parsed.dayCount).toBeNull()
    expect(parsed.paymentDates[0]).toBe('2026-09-23')
    expect(parsed.paymentDates.at(-1)).toBe('2037-09-23')
    expect(parsed.paymentDates).toHaveLength(12)
    expect(parsed.paymentRates).toHaveLength(12)
    // pdftotext -layout keeps first-period cash coupon rate on the same row as the date.
    expect(parsed.paymentRates?.[0]).toBe(3.72)
    expect(parsed.paymentRates?.[1]).toBe(6.25)
    expect(parsed.paymentRates?.[2]).toBe(6.25)
  })

  it('parses Green MÁK/KTV long annual table with layout-interleaved dates (2051/G)', async () => {
    const { parseOfferingPdfText } = await import('../tools/market-data/parse-offering-pdf.ts')
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/ktv-mak-2051-g-green.txt'),
      'utf8'
    )
    // Fixture is real `pdftotext -layout` (dates beside label between következő / napokon).
    expect(text).toMatch(/következő[\s\S]{0,80}?2022\.\s*április[\s\S]{0,120}?napokon\s+és\s+mértékkel/i)
    const parsed = parseOfferingPdfText(text)
    expect(parsed.maturity).toBe('2051-04-28')
    expect(parsed.paymentDates[0]).toBe('2022-04-28')
    expect(parsed.paymentDates.at(-1)).toBe('2051-04-28')
    expect(parsed.paymentDates).toHaveLength(30)
    expect(parsed.paymentRates).toEqual(Array(30).fill(4))
  })

  it('FLOAT MÁK table yields paymentDates with null rates (never invent coupons)', async () => {
    const { classifyOfferingPdfText, parseOfferingPdfText } = await import(
      '../tools/market-data/parse-offering-pdf.ts'
    )
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/ktv-mak-2036-b-float.txt'),
      'utf8'
    )
    expect(classifyOfferingPdfText(text)).toBe('parse')
    const parsed = parseOfferingPdfText(text)
    expect(parsed.maturity).toBe('2036-11-26')
    expect(parsed.dayCount).toBeNull()
    expect(parsed.paymentDates[0]).toBe('2027-11-26')
    expect(parsed.paymentDates.at(-1)).toBe('2036-11-26')
    expect(parsed.paymentDates).toHaveLength(10)
    expect(parsed.paymentRates).toEqual(Array(10).fill(null))
  })

  it('FLOAT MÁK rábocsátás wording-only fordulónap yields empty paymentDates (ADR 0050)', async () => {
    const { classifyOfferingPdfText, parseOfferingPdfText } = await import(
      '../tools/market-data/parse-offering-pdf.ts'
    )
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/ktv-mak-2036-b-float-rabocsatas.txt'),
      'utf8'
    )
    expect(classifyOfferingPdfText(text)).toBe('parse')
    const parsed = parseOfferingPdfText(text)
    expect(parsed.maturity).toBe('2036-11-26')
    expect(parsed.dayCount).toBe('ACT/360')
    expect(parsed.paymentDates).toEqual([])
    expect(parsed.paymentDatesSource).toBeUndefined()
  })

  it('stamps paymentDatesSource pdf-table when a date table is parsed', async () => {
    const { parseOfferingPdfText } = await import('../tools/market-data/parse-offering-pdf.ts')
    const text = await readFile(
      path.join(fixtures, 'offerings/pdf-text/pmap-2036-i1.txt'),
      'utf8'
    )
    const parsed = parseOfferingPdfText(text)
    expect(parsed.paymentDates.length).toBeGreaterThan(0)
    expect(parsed.paymentDatesSource).toBe('pdf-table')
  })
})

describe('fetchOfferingPdfsForListings (dedupe + max 10)', () => {
  function pdfResponse(body = '%PDF-1.4 fake'): Response {
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'application/pdf' }
    })
  }

  it('skips UUIDs that already have sha256 and ignores TAP unknowns', async () => {
    const { fetchOfferingPdfsForListings } = await import(
      '../tools/market-data/fetch-offering-pdf.ts'
    )
    const envelope = await loadJson('offerings/getPublicOfferings_pmap.json')
    const rows = normalizeOfferingEnvelope(envelope, 'pmap')
    const known = rows[0]!
    let fetches = 0
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'offerings-pdf-'))
    const result = await fetchOfferingPdfsForListings(rows, new Map([
      [
        known.pathUuid!,
        {
          pathId: known.pathId,
          pathUuid: known.pathUuid!,
          family: 'pmap',
          seriesId: known.seriesId,
          isin: known.isin,
          published: known.published,
          modifiedOn: known.modifiedOn,
          resourceType: known.resourceType,
          sha256: 'b'.repeat(64),
          bytes: 12,
          status: 'downloaded',
          sourceHost: 'documents.akk.hu'
        }
      ]
    ]), {
      rawDir: tmp,
      retries: 1,
      backoffMs: 1,
      fetchImpl: async () => {
        fetches += 1
        return pdfResponse()
      }
    })
    // Remaining fixture row is TAP_CLOSED — not downloaded.
    expect(result.downloadedCount).toBe(0)
    expect(fetches).toBe(0)
  })

  it('downloads at most 20 unknowns per family (default cap) and leaves the rest pending', async () => {
    const { fetchOfferingPdfsForListings } = await import(
      '../tools/market-data/fetch-offering-pdf.ts'
    )
    const { MAX_OFFERING_PDF_DOWNLOADS_PER_FAMILY } = await import(
      '../tools/market-data/offering-families.ts'
    )
    expect(MAX_OFFERING_PDF_DOWNLOADS_PER_FAMILY).toBe(20)
    const rows = Array.from({ length: 21 }, (_, i) => ({
      family: 'pmap' as const,
      seriesId: `S${i}`,
      name: `S${i}`,
      isin: null,
      saleWindow: { from: '2026-01-01', to: '2026-12-31' },
      pathId: `id-${i}`,
      pathUuid: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      path: `public_offerings/00000000-0000-4000-8000-${String(i).padStart(12, '0')}.pdf`,
      published: `2026-01-${String((i % 28) + 1).padStart(2, '0')} 12:00:00`,
      modifiedOn: null,
      resourceType: 'ISSUE',
      archive: false,
      longName: `S${i}`
    }))
    let fetches = 0
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'offerings-pdf-cap-'))
    const result = await fetchOfferingPdfsForListings(rows, new Map(), {
      rawDir: tmp,
      retries: 1,
      backoffMs: 1,
      fetchImpl: async () => {
        fetches += 1
        return pdfResponse()
      }
    })
    expect(result.downloadedCount).toBe(20)
    expect(result.pendingCount).toBe(1)
    expect(fetches).toBe(20)
    expect(result.archiveUpserts.filter((d) => d.status === 'pending_download')).toHaveLength(1)
  })

  it('second pass downloads zero when sha256 already recorded', async () => {
    const { fetchOfferingPdfsForListings } = await import(
      '../tools/market-data/fetch-offering-pdf.ts'
    )
    const envelope = await loadJson('offerings/getPublicOfferings_baba.json')
    const rows = normalizeOfferingEnvelope(envelope, 'baba')
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'offerings-pdf-2-'))
    const first = await fetchOfferingPdfsForListings(rows, new Map(), {
      rawDir: tmp,
      retries: 1,
      backoffMs: 1,
      fetchImpl: async () => pdfResponse('%PDF-1.4 once')
    })
    expect(first.downloadedCount).toBe(1)
    const known = new Map(
      first.archiveUpserts
        .filter((d) => d.sha256)
        .map((d) => [d.pathUuid, d] as const)
    )
    let fetches = 0
    const second = await fetchOfferingPdfsForListings(rows, known, {
      rawDir: tmp,
      retries: 1,
      backoffMs: 1,
      fetchImpl: async () => {
        fetches += 1
        return pdfResponse()
      }
    })
    expect(second.downloadedCount).toBe(0)
    expect(fetches).toBe(0)
  })

  it('rejects oversized PDF bodies via Content-Length and streaming cap', async () => {
    const { downloadOfferingPdf, readResponseBodyWithCap } = await import(
      '../tools/market-data/fetch-offering-pdf.ts'
    )
    const { MAX_OFFERING_PDF_BYTES } = await import(
      '../tools/market-data/offering-families.ts'
    )

    await expect(
      readResponseBodyWithCap(
        new Response('x', {
          status: 200,
          headers: { 'content-length': String(MAX_OFFERING_PDF_BYTES + 1) }
        }),
        MAX_OFFERING_PDF_BYTES,
        'https://example.test/big.pdf'
      )
    ).rejects.toThrow(/Content-Length/)

    const oversize = new Uint8Array(64)
    oversize.set([0x25, 0x50, 0x44, 0x46]) // %PDF
    await expect(
      downloadOfferingPdf('00000000-0000-4000-8000-000000000099', {
        retries: 1,
        backoffMs: 1,
        maxBytes: 16,
        fetchImpl: async () =>
          new Response(oversize, {
            status: 200,
            headers: { 'Content-Type': 'application/pdf' }
          })
      })
    ).rejects.toThrow(/exceeds 16 bytes|ÁKK and allampapir/)
  })
})
