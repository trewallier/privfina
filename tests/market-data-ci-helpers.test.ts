import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  formatCiIngestNoticeLine,
  formatCiIngestStepSummary,
  listingDiscoveryFullyExhausted,
  runCiIngest
} from '../tools/market-data/ci-ingest.ts'
import {
  emptyOfferingSourceProgress,
  type OfferingSourceProgress
} from '../tools/market-data/ci-ingest-summary.ts'
import { ingestMarketData } from '../tools/market-data/ingest.ts'
import type { AkkEnvelope } from '../tools/market-data/types.ts'
import { ValidateError, assertPublishedTree } from '../tools/market-data/validate.ts'

const fixturesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'market-data'
)

async function loadFixture(name: string): Promise<AkkEnvelope> {
  const text = await readFile(path.join(fixturesDir, name), 'utf8')
  return JSON.parse(text) as AkkEnvelope
}

function withProgress(
  partial: Partial<OfferingSourceProgress> & {
    transcribed?: OfferingSourceProgress['transcribed']
  }
): OfferingSourceProgress {
  return { ...emptyOfferingSourceProgress(), ...partial }
}

function baseSummaryInput(
  overrides: Partial<Parameters<typeof formatCiIngestStepSummary>[0]> = {}
): Parameters<typeof formatCiIngestStepSummary>[0] {
  return {
    changed: true,
    asOf: '2026-11-24',
    appendedRows: 0,
    skippedDuplicates: 0,
    rewrittenRows: 0,
    dualSource: true,
    retailInterestUpdated: false,
    retailInterestSoftFailed: false,
    inflationUpdated: false,
    inflationAppendedRows: 0,
    buborUpdated: false,
    buborAppendedRows: 0,
    settlementCalendarUpdated: false,
    settlementCalendarTouchedYears: 0,
    webkincstarUpdated: false,
    webkincstarHistoricalGateOpen: false,
    webkincstarHistoricalEnabled: false,
    webkincstarDatumsFetched: [],
    webkincstarOverlaySkipped: 0,
    webkincstarOverlaySkippedSeries: [],
    webkincstarSeriesInvented: 0,
    webkincstarSeriesInventedSeries: [],
    webkincstarFetchFailedDays: 0,
    webkincstarSoftFailed: false,
    priceCalendarAppendedDays: 0,
    offeringBackfillFrontier: null,
    offeringBackfillFrontierHolders: [],
    offeringGateFrontier: null,
    offeringGateFrontierHolders: [],
    offeringTip: emptyOfferingSourceProgress(),
    offeringBackfill: emptyOfferingSourceProgress(),
    offeringUnattributed: emptyOfferingSourceProgress(),
    offeringPdfsDownloaded: 0,
    offeringPdfsPending: 0,
    offeringPdfsParseFailed: 0,
    offeringPdfsSkippedNoSchedule: 0,
    offeringsUpdated: false,
    offeringsSoftFailed: false,
    cashflowsEnqueued: 0,
    cashflowsFetched: 0,
    cashflowsFailed: 0,
    cashflowsBacklog: 0,
    ...overrides
  }
}

describe('formatCiIngestNoticeLine', () => {
  it('builds a sources-oriented overview notice line', () => {
    expect(
      formatCiIngestNoticeLine({
        changed: true,
        asOf: '2026-11-05',
        appendedRows: 12,
        inflationAppendedRows: 1,
        buborAppendedRows: 3,
        settlementCalendarTouchedYears: 1,
        webkincstarHistoricalGateOpen: false,
        webkincstarDatumsFetched: ['2026-11-04'],
        webkincstarOverlaySkipped: 3,
        webkincstarSeriesInvented: 0,
        webkincstarFetchFailedDays: 0,
        offeringPdfsDownloaded: 7,
        offeringPdfsPending: 5,
        offeringPdfsParseFailed: 0,
        offeringTip: { pdfQueue: 3 },
        offeringBackfill: { pdfQueue: 8 },
        offeringUnattributed: { pdfQueue: 0 },
        offeringListingDiscovery: {
          pmap: { endBound: '2026-06-30', exhausted: false },
          ktv: { endBound: '2026-01-01', exhausted: true }
        },
        cashflowsFetched: 4,
        cashflowsBacklog: 10,
        retailInterestSoftFailed: false,
        webkincstarSoftFailed: false,
        offeringsSoftFailed: false,
        offeringBackfillFrontier: '2026-08-01',
        offeringGateFrontier: '2026-10-01'
      })
    ).toBe(
      'changed=true as_of=2026-11-05 quotes=+12 inflation=+1 bubor=+3 settlement=1 wk_datums=1 wk_hist_gate=off wk_overlay_skip=3 wk_series_invented=0 wk_fetch_failed=0 cashflow=4/10 offerings_pdfs=7 offerings_queue=11 offerings_pending=5 parse_failed=0 discovery=walking frontier=2026-08-01 gate_frontier=2026-10-01 soft=none'
    )
  })

  it('marks discovery exhausted when all family cursors are done', () => {
    const line = formatCiIngestNoticeLine({
      changed: false,
      asOf: '2026-12-08',
      appendedRows: 0,
      inflationAppendedRows: 0,
      buborAppendedRows: 0,
      settlementCalendarTouchedYears: 0,
      webkincstarHistoricalGateOpen: true,
      webkincstarDatumsFetched: ['2026-12-07'],
      webkincstarOverlaySkipped: 0,
      webkincstarSeriesInvented: 0,
      webkincstarFetchFailedDays: 0,
      offeringPdfsDownloaded: 0,
      offeringPdfsPending: 0,
      offeringPdfsParseFailed: 0,
      offeringTip: { pdfQueue: 0 },
      offeringBackfill: { pdfQueue: 0 },
      offeringUnattributed: { pdfQueue: 0 },
      offeringListingDiscovery: {
        baba: { endBound: '2032-12-01', exhausted: true },
        bmap: { endBound: '2018-01-22', exhausted: true },
        dkj: { endBound: '2025-12-17', exhausted: true },
        fixmap: { endBound: '2024-03-27', exhausted: true },
        ktv: { endBound: '2011-02-23', exhausted: true },
        mapp: { endBound: '2024-06-27', exhausted: true },
        pmap: { endBound: '2022-03-03', exhausted: true }
      },
      cashflowsFetched: 0,
      cashflowsBacklog: 0,
      retailInterestSoftFailed: true,
      webkincstarSoftFailed: false,
      offeringsSoftFailed: false,
      mnbInflationReportSoftFailed: true,
      offeringBackfillFrontier: '2022-01-14',
      offeringGateFrontier: '2026-07-06'
    })
    expect(line).toContain('discovery=exhausted')
    expect(line).toContain('soft=retailInterest,mnbInflationReport')
  })
})

describe('listingDiscoveryFullyExhausted', () => {
  const completeExhausted = {
    baba: { endBound: '2032-12-01', exhausted: true },
    bmap: { endBound: '2018-01-22', exhausted: true },
    dkj: { endBound: '2025-12-17', exhausted: true },
    fixmap: { endBound: '2024-03-27', exhausted: true },
    ktv: { endBound: '2011-02-23', exhausted: true },
    mapp: { endBound: '2024-06-27', exhausted: true },
    pmap: { endBound: '2022-03-03', exhausted: true }
  } as const

  it('returns false for null, empty, or partial maps', () => {
    expect(listingDiscoveryFullyExhausted(null)).toBe(false)
    expect(listingDiscoveryFullyExhausted(undefined)).toBe(false)
    expect(listingDiscoveryFullyExhausted({})).toBe(false)
    expect(
      listingDiscoveryFullyExhausted({
        ktv: { endBound: '2011-02-23', exhausted: true },
        pmap: { endBound: '2022-03-03', exhausted: true }
      })
    ).toBe(false)
  })

  it('returns true only when every offering family is present and exhausted', () => {
    expect(listingDiscoveryFullyExhausted(completeExhausted)).toBe(true)
    expect(
      listingDiscoveryFullyExhausted({
        ...completeExhausted,
        pmap: { endBound: '2022-03-03', exhausted: false }
      })
    ).toBe(false)
  })
})

describe('formatCiIngestStepSummary', () => {
  it('shows sources table including KSH, MNB, and getCashflow', () => {
    const md = formatCiIngestStepSummary(
      baseSummaryInput({
        appendedRows: 5,
        rewrittenRows: 1,
        skippedDuplicates: 2,
        dualSource: true,
        retailInterestUpdated: true,
        inflationUpdated: true,
        inflationAppendedRows: 2,
        buborUpdated: true,
        buborAppendedRows: 8,
        settlementCalendarUpdated: true,
        settlementCalendarTouchedYears: 1,
        webkincstarUpdated: true,
        webkincstarHistoricalGateOpen: true,
        webkincstarHistoricalEnabled: true,
        webkincstarDatumsFetched: ['2026-11-23'],
        priceCalendarAppendedDays: 3,
        offeringsUpdated: true,
        cashflowsEnqueued: 2,
        cashflowsFetched: 5,
        cashflowsFailed: 1,
        cashflowsBacklog: 9,
        offeringTip: withProgress({ familiesOk: 7 }),
        offeringListingDiscovery: {
          baba: { endBound: '2032-12-01', exhausted: true },
          bmap: { endBound: '2018-01-22', exhausted: true },
          dkj: { endBound: '2025-12-17', exhausted: true },
          fixmap: { endBound: '2024-03-27', exhausted: true },
          ktv: { endBound: '2011-02-23', exhausted: true },
          mapp: { endBound: '2024-06-27', exhausted: true },
          pmap: { endBound: '2022-03-03', exhausted: true }
        }
      })
    )
    expect(md).toContain('#### Sources (this run)')
    expect(md).toContain('| Quotes (ÁKK ± allampapir) | ok |')
    expect(md).toContain('appended 5 · rewritten 1 · skipped dup 2 (dual-source)')
    expect(md).toContain('| retailInterest | updated |')
    expect(md).toContain('| KSH inflation | updated | appended 2 |')
    expect(md).toContain('| MNB BUBOR | updated | appended 8 |')
    expect(md).toContain('| MNB settlement | updated | touched 1 years |')
    expect(md).toContain('| WebKincstár | updated |')
    expect(md).toContain('| Offerings | updated |')
    expect(md).toContain('discovery all exhausted')
    expect(md).toContain('| getCashflow | soft-fail |')
    expect(md).toContain('enqueued 2 · fetched 5 · failed 1 · backlog 9')
    expect(md).toContain('#### Soft-fails')
    expect(md).toContain('| getCashflow | true (1 series) |')
  })

  it('does not open WK detail solely because historical datums ran', () => {
    const md = formatCiIngestStepSummary(
      baseSummaryInput({
        webkincstarUpdated: true,
        webkincstarHistoricalGateOpen: true,
        webkincstarHistoricalEnabled: true,
        webkincstarDatumsFetched: ['2026-11-23', '2026-11-22'],
        priceCalendarAppendedDays: 2
      })
    )
    expect(md).toContain('| WebKincstár | updated |')
    expect(md).toContain('datums 2026-11-23, 2026-11-22')
    expect(md).not.toContain('#### WebKincstár')
    expect(md).not.toContain('ÁKK resolved (hist)')
  })

  it('keeps a short discovery token in Sources while walking (cursors under frontiers)', () => {
    const md = formatCiIngestStepSummary(
      baseSummaryInput({
        offeringsUpdated: true,
        offeringTip: withProgress({ familiesOk: 7 }),
        offeringBackfill: withProgress({
          familiesOk: 1,
          rows: { issue: 5, tap: 0, other: 0 },
          pdfQueue: 1
        }),
        offeringListingDiscovery: {
          pmap: { endBound: '2026-06-30', exhausted: false },
          ktv: { endBound: '2026-01-01', exhausted: true }
        }
      })
    )
    expect(md).toMatch(/\| Offerings \| updated \|[^|\n]*discovery walking/)
    expect(md).not.toMatch(/\| Offerings \| updated \|[^|\n]*pmap=2026-06-30/)
    expect(md).toContain('listing discovery cursors |')
    expect(md).toContain('pmap=2026-06-30')
  })

  it('collapses backfill when listing discovery is fully exhausted', () => {
    const md = formatCiIngestStepSummary(
      baseSummaryInput({
        webkincstarHistoricalGateOpen: true,
        webkincstarHistoricalEnabled: true,
        webkincstarDatumsFetched: ['2026-11-23'],
        offeringBackfillFrontier: '2022-04-21',
        offeringBackfillFrontierHolders: [
          {
            family: 'pmap',
            seriesId: 'P260421',
            resourceType: 'ISSUE',
            published: '2022-04-21',
            status: 'transcribed'
          }
        ],
        offeringGateFrontier: '2026-07-06',
        offeringGateFrontierHolders: [
          {
            family: 'baba',
            seriesId: 'B260706',
            resourceType: 'ISSUE',
            published: '2026-07-06',
            status: 'transcribed'
          }
        ],
        offeringTip: withProgress({
          familiesOk: 7,
          rows: { issue: 10, tap: 2, other: 0 },
          issueKnownHashed: 9,
          pdfQueue: 1,
          pdfsDownloaded: 1,
          transcribed: [
            {
              family: 'dkj',
              seriesId: 'D261125',
              resourceType: 'ISSUE',
              listingSource: 'tip'
            }
          ]
        }),
        offeringBackfill: withProgress({
          familiesExhausted: 7,
          rows: { issue: 0, tap: 0, other: 0 }
        }),
        offeringListingDiscovery: {
          baba: { endBound: '2032-12-01', exhausted: true },
          bmap: { endBound: '2018-01-22', exhausted: true },
          dkj: { endBound: '2025-12-17', exhausted: true },
          fixmap: { endBound: '2024-03-27', exhausted: true },
          ktv: { endBound: '2011-02-23', exhausted: true },
          mapp: { endBound: '2024-06-27', exhausted: true },
          pmap: { endBound: '2022-03-03', exhausted: true }
        },
        offeringPdfsDownloaded: 1,
        offeringPdfsPending: 0,
        wordingCalendarsCleared: 0,
        cashflowCalendarsRestored: 0
      })
    )
    expect(md).toContain('#### Offerings — tip')
    expect(md).not.toContain('#### Offerings — backfill')
    expect(md).toContain('Listing discovery: all exhausted')
    expect(md).toContain('PDF transcribed (tip) by family:')
    expect(md).toContain('- **dkj:** D261125 (ISSUE)')
    expect(md).not.toContain('PDF parse_failed (tip) by family:')
    expect(md).not.toContain('*(none)*')
    expect(md).not.toContain('wording calendars cleared')
    expect(md).not.toContain('cashflow calendars restored')
    expect(md).toContain('deepest tip-success frontier holders | pmap/P260421/ISSUE')
    expect(md).toContain('shallowest tip-success frontier holders | baba/B260706/ISSUE')
    expect(md).toContain('listing discovery | all exhausted')
  })

  it('keeps backfill block and ADR 0050 rows while discovery is walking', () => {
    const md = formatCiIngestStepSummary(
      baseSummaryInput({
        webkincstarHistoricalGateOpen: true,
        webkincstarHistoricalEnabled: true,
        webkincstarDatumsFetched: ['2026-11-23'],
        webkincstarOverlaySkipped: 3,
        webkincstarOverlaySkippedSeries: [
          { family: 'dkj', id: 'D261028', name: 'D261028' },
          { family: 'ktv', id: '2026_H', name: '2026/H' },
          { family: 'mapp', id: 'N2026_41', name: 'N2026/41' }
        ],
        offeringBackfillFrontier: '2022-04-21',
        offeringBackfillFrontierHolders: [
          {
            family: 'pmap',
            seriesId: 'P260421',
            resourceType: 'ISSUE',
            published: '2022-04-21',
            status: 'transcribed'
          }
        ],
        offeringGateFrontier: '2026-07-06',
        offeringGateFrontierHolders: [
          {
            family: 'baba',
            seriesId: 'B260706',
            resourceType: 'ISSUE',
            published: '2026-07-06',
            status: 'transcribed'
          }
        ],
        offeringTip: withProgress({
          familiesOk: 7,
          rows: { issue: 10, tap: 2, other: 0 },
          issueKnownHashed: 9,
          pdfQueue: 1,
          pdfsDownloaded: 1,
          transcribed: [
            {
              family: 'dkj',
              seriesId: 'D261125',
              resourceType: 'ISSUE',
              listingSource: 'tip'
            }
          ]
        }),
        offeringBackfill: withProgress({
          familiesOk: 6,
          familiesNoCursor: 1,
          familiesExhausted: 0,
          rows: { issue: 20, tap: 0, other: 0 },
          issueKnownHashed: 12,
          pdfQueue: 2,
          pdfsPending: 1,
          pdfsParseFailed: 1,
          pdfsSkippedNoSchedule: 1,
          parseFailed: [
            {
              family: 'ktv',
              seriesId: '2026_A',
              resourceType: 'ISSUE',
              listingSource: 'backfill'
            }
          ],
          skipped: [
            {
              family: 'mapp',
              seriesId: 'N2026_01',
              resourceType: 'ISSUE',
              listingSource: 'backfill'
            }
          ],
          pending: [
            {
              family: 'pmap',
              seriesId: 'P250101',
              resourceType: 'ISSUE',
              listingSource: 'backfill'
            }
          ]
        }),
        offeringListingDiscovery: {
          pmap: { endBound: '2026-06-30', exhausted: false },
          ktv: { endBound: '2026-01-01', exhausted: true }
        },
        offeringPdfsDownloaded: 2,
        offeringPdfsPending: 1,
        offeringPdfsParseFailed: 1,
        offeringPdfsSkippedNoSchedule: 1,
        wordingCalendarsCleared: 12,
        cashflowCalendarsRestored: 4
      })
    )
    expect(md).toContain('#### Offerings — tip')
    expect(md).toContain('#### Offerings — backfill')
    expect(md).toContain('Overlay soft-skipped series (by family):')
    expect(md).toContain('- **dkj:** D261028')
    expect(md).toContain('- **ktv:** 2026_H (2026/H)')
    expect(md).toContain('listing rows | ISSUE=10, TAP_*=2, other=0')
    expect(md).toContain('PDF queue | 1')
    expect(md).toContain('backfill no cursor | 1')
    expect(md).toContain('PDF transcribed (tip) by family:')
    expect(md).toContain('- **dkj:** D261125 (ISSUE)')
    expect(md).toContain('PDF parse_failed (backfill) by family:')
    expect(md).toContain('- **ktv:** 2026_A (ISSUE)')
    expect(md).toContain('PDF skipped_no_schedule (backfill) by family:')
    expect(md).toContain('- **mapp:** N2026_01 (ISSUE)')
    expect(md).toContain('PDF pending (backfill) by family:')
    expect(md).toContain('- **pmap:** P250101 (ISSUE)')
    expect(md).toContain('listing discovery cursors |')
    expect(md).toContain('pmap=2026-06-30')
    expect(md).toContain('ktv=exhausted@2026-01-01')
    expect(md).toContain('wording calendars cleared (ADR 0050) | 12')
    expect(md).toContain('cashflow calendars restored (ADR 0050) | 4')
    expect(md).toContain('Totals: pdfs tip=1 bf=0 unk=0 | queue tip=1 bf=2 unk=0 | pending tip=0 bf=1 unk=0')
  })

  it('shows unattributed block for archive-only reparse outcomes', () => {
    const md = formatCiIngestStepSummary(
      baseSummaryInput({
        offeringUnattributed: withProgress({
          pdfQueue: 1,
          pdfsDownloaded: 1,
          transcribed: [
            {
              family: 'dkj',
              seriesId: 'D250101',
              resourceType: 'ISSUE',
              listingSource: 'unknown'
            }
          ]
        }),
        offeringPdfsDownloaded: 1
      })
    )
    expect(md).toContain('#### Offerings — unattributed (archive reparse)')
    expect(md).toContain('- **dkj:** D250101 (ISSUE)')
    expect(md).toContain('unk=1')
  })

  it('omits empty outcome lists and quiet-queue prose on quiet tip days', () => {
    const md = formatCiIngestStepSummary(
      baseSummaryInput({
        webkincstarHistoricalGateOpen: true,
        webkincstarHistoricalEnabled: true,
        webkincstarDatumsFetched: ['2026-11-23'],
        offeringBackfillFrontier: '2022-01-14',
        offeringGateFrontier: '2026-07-06',
        offeringTip: withProgress({
          familiesOk: 7,
          rows: { issue: 40, tap: 5, other: 0 },
          issueKnownHashed: 40,
          pdfQueue: 0
        }),
        offeringBackfill: withProgress({
          familiesExhausted: 7
        }),
        offeringListingDiscovery: {
          baba: { endBound: '2032-12-01', exhausted: true },
          bmap: { endBound: '2018-01-22', exhausted: true },
          dkj: { endBound: '2025-12-17', exhausted: true },
          fixmap: { endBound: '2024-03-27', exhausted: true },
          ktv: { endBound: '2011-02-23', exhausted: true },
          mapp: { endBound: '2024-06-27', exhausted: true },
          pmap: { endBound: '2022-03-03', exhausted: true }
        }
      })
    )
    expect(md).not.toContain('No new tip ISSUE PDFs queued')
    expect(md).not.toContain('No new backfill ISSUE PDFs queued')
    expect(md).not.toContain('*(none)*')
    expect(md).not.toContain('#### Offerings — backfill')
    expect(md).toContain('Totals: pdfs tip=0 bf=0 unk=0 | queue tip=0 bf=0 unk=0 | pending tip=0 bf=0 unk=0')
  })

  it('escapes backslashes and pipes in series labels for markdown cells', () => {
    const md = formatCiIngestStepSummary(
      baseSummaryInput({
        webkincstarOverlaySkipped: 1,
        webkincstarOverlaySkippedSeries: [
          { family: 'dkj', id: 'A|B\\C', name: 'A|B\\C' }
        ]
      })
    )
    expect(md).toContain('- **dkj:** A\\|B\\\\C')
  })

  it('shows Soft-fails section only when a soft-fail is true', () => {
    const quiet = formatCiIngestStepSummary(baseSummaryInput())
    expect(quiet).not.toContain('#### Soft-fails')
    const soft = formatCiIngestStepSummary(
      baseSummaryInput({ retailInterestSoftFailed: true })
    )
    expect(soft).toContain('#### Soft-fails')
    expect(soft).toContain('| retailInterest | true |')
  })
})

describe('runCiIngest', () => {
  it('writes GITHUB_OUTPUT changed flags and merges against a separate baseline', async () => {
    const catalog = await loadFixture('catalog.json')
    const rates = await loadFixture('network-rates.json')
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'privfina-ci-ingest-'))
    const outFile = path.join(tmp, 'github-output.txt')
    const summaryFile = path.join(tmp, 'step-summary.md')
    await writeFile(outFile, '', 'utf8')
    await writeFile(summaryFile, '', 'utf8')
    const previousOut = process.env.GITHUB_OUTPUT
    const previousSummary = process.env.GITHUB_STEP_SUMMARY
    process.env.GITHUB_OUTPUT = outFile
    process.env.GITHUB_STEP_SUMMARY = summaryFile
    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    try {
      const baseline = path.join(tmp, 'baseline')
      const outRoot = path.join(tmp, 'out')
      await mkdir(baseline, { recursive: true })

      const first = await runCiIngest({
        outRoot,
        baselineRoot: baseline,
        rawDir: path.join(tmp, 'raw'),
        catalog,
        networkRates: rates,
        skipWebkincstar: true,
        skipOfferings: true,
        generatedAt: '2026-11-02T18:00:00+01:00'
      })
      expect(first.changed).toBe(true)
      expect(first.asOf).toBe('2026-11-02')
      expect(first.webkincstarHistoricalEnabled).toBe(false)
      const output1 = await readFile(outFile, 'utf8')
      expect(output1).toContain('changed=true')
      expect(output1).toContain('as_of=2026-11-02')
      expect(output1).toContain('webkincstar_historical_enabled=false')
      expect(output1).toContain('webkincstar_historical_gate_open=false')
      expect(output1).toContain('webkincstar_overlay_skipped=0')
      expect(output1).toContain('offering_backfill_frontier=')
      expect(output1).toContain('offering_gate_frontier=')
      expect(output1).toContain('offering_pdfs_skipped_no_schedule=')
      expect(output1).toContain('quote_appended_rows=')
      expect(output1).toContain('inflation_appended_rows=')
      expect(output1).toContain('bubor_appended_rows=')
      expect(output1).toContain('cashflows_backlog=')
      expect(output1).toContain('listing_discovery_exhausted=')
      expect(output1).not.toContain('offering_pdfs_tip=')
      expect(output1).not.toContain('offering_queue_bf=')
      const summary1 = await readFile(summaryFile, 'utf8')
      expect(summary1).toContain('#### Sources (this run)')
      expect(summary1).toContain('| KSH inflation |')
      expect(summary1).toContain('| MNB BUBOR |')
      expect(summary1).toContain('| MNB settlement |')
      expect(summary1).toContain('| getCashflow |')
      expect(summary1).toContain('deepest tip-success frontier (archive depth, min)')
      expect(summary1).toContain('shallowest tip-success frontier (gate readiness, max)')
      expect(stdoutSpy.mock.calls.some((c) => String(c[0]).startsWith('::notice::'))).toBe(
        true
      )
      expect(
        stdoutSpy.mock.calls.some(
          (c) =>
            String(c[0]).includes('quotes=+') &&
            String(c[0]).includes('discovery=') &&
            String(c[0]).includes('cashflow=')
        )
      ).toBe(true)

      await writeFile(outFile, '', 'utf8')
      await writeFile(summaryFile, '', 'utf8')
      stdoutSpy.mockClear()
      const second = await runCiIngest({
        outRoot: path.join(tmp, 'out2'),
        baselineRoot: outRoot,
        rawDir: path.join(tmp, 'raw2'),
        catalog,
        networkRates: rates,
        skipWebkincstar: true,
        skipOfferings: true,
        generatedAt: '2026-11-02T19:00:00+01:00'
      })
      expect(second.changed).toBe(false)
      const output2 = await readFile(outFile, 'utf8')
      expect(output2).toContain('changed=false')
      expect(output2).toContain('webkincstar_soft_failed=false')
    } finally {
      stdoutSpy.mockRestore()
      if (previousOut === undefined) delete process.env.GITHUB_OUTPUT
      else process.env.GITHUB_OUTPUT = previousOut
      if (previousSummary === undefined) delete process.env.GITHUB_STEP_SUMMARY
      else process.env.GITHUB_STEP_SUMMARY = previousSummary
      await rm(tmp, { recursive: true, force: true })
    }
  })
})

describe('assertPublishedTree', () => {
  it('accepts a freshly published tree and rejects tampered digests', async () => {
    const catalog = await loadFixture('catalog.json')
    const rates = await loadFixture('network-rates.json')
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'privfina-validate-'))
    try {
      await ingestMarketData({
        root: tmp,
        rawDir: path.join(tmp, 'raw'),
        catalog,
        networkRates: rates,
        generatedAt: '2026-11-02T18:00:00+01:00'
      })
      const tree = await assertPublishedTree(tmp)
      expect(tree.manifest?.asOf).toBe('2026-11-02')

      const manifestPath = path.join(tmp, 'data/market/v2/manifest.json')
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
        digests: Record<string, string>
      }
      manifest.digests['families/dkj/latest.json'] = 'deadbeef'
      await writeFile(manifestPath, `${JSON.stringify(manifest)}\n`, 'utf8')
      await expect(assertPublishedTree(tmp)).rejects.toBeInstanceOf(ValidateError)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
})
