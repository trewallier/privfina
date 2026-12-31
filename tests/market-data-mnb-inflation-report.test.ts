import { readFileSync } from 'node:fs'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import {
  discoverInflationReportIssues,
  discoverIssueDownloads
} from '../tools/market-data/fetch-mnb-inflation-report.ts'
import { mergeMnbInflationReportFile } from '../tools/market-data/merge-mnb-inflation-report.ts'
import { emptyMarketTree, mergeSnapshot } from '../tools/market-data/merge.ts'
import { normalizeAkkSnapshots } from '../tools/market-data/normalize.ts'
import type { AkkEnvelope } from '../tools/market-data/types.ts'
import {
  normalizeMnbInflationReportIssue,
  parseBaselineAnnual,
  parseFanChartAnnualText,
  parseMonthlyForecast,
  parseQuarterlyForecast
} from '../tools/market-data/normalize-mnb-inflation-report.ts'
import { resolveMnbInflationReportUpdate } from '../tools/market-data/ingest-mnb-inflation-report-stage.ts'
import {
  MNB_INFLATION_REPORT_DISCLAIMER,
  SCHEMA_VERSION,
  type MnbInflationReportFile
} from '../tools/market-data/types.ts'
import { mnbOutlookFromPublishedInflationReport } from '../src/finance_engine/inflation.ts'
import { estimateInflationSeries } from '../src/finance_engine/engine.ts'

function baselineRows(): unknown[][] {
  return [
    ['', '', 2025, 2026, 2027, 2028],
    ['', '', 'Tény', 'Előrejelzés', '', ''],
    ['', 'Infláció', 4.4, 1.7, 3.6, 2.7],
    ['', 'Maginfláció', 4.6, 2.1, 3.5, 2.9],
    ['', 'GDP', 0.7, 1.6, 2.5, 2.7]
  ]
}

function chapterWorkbookBytes(): Uint8Array {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(baselineRows()), 'alappálya-baseline')
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['2026-11-01', 2.2, 2.2, ''],
      ['2026-12-01', 2.0, 1.7, 0.5],
      ['2027-01-01', 2.5, 2.0, 1.0]
    ]),
    'c1-2'
  )
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['2026-07-01', 5.6, '', '', '', '', '', '', '', 1.4, 2, 4, 3],
      ['2026-10-01', 0.1, 0.2, 0.3, 0.4, 0, 0.4, 0.3, 0.2, 2.0, 2, 4, 3],
      ['2027-01-01', 0.1, 0.2, 0.3, 0.4, 0, 0.4, 0.3, 0.2, 2.9, 2, 4, 2.5]
    ]),
    'c1-3'
  )
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
}

describe('MNB Inflation Report discovery and normalize (ADR 0062)', () => {
  it('discovers hub issues newest-first and issue download links', () => {
    const hub = `
      <a href="//www.mnb.hu/kiadvanyok/jelentesek/inflacios-jelentes/2026-12-17-inflacios-jelentes-2026-december">dec</a>
      <a href="//www.mnb.hu/kiadvanyok/jelentesek/inflacios-jelentes/2026-09-22-inflacios-jelentes-2026-szeptember">sep</a>
    `
    const issues = discoverInflationReportIssues(hub)
    expect(issues.map((issue) => issue.id)).toEqual(['2026-12', '2026-09'])
    const downloads = discoverIssueDownloads(`
      <a href="/letoltes/hun-ir-digitalis-35.pdf">report</a>
      <a href="/letoltes/1-fejezet-1-chapter-6.xlsx">ch1</a>
      <a href="/letoltes/honlapra-fanchart-hu-35.pdf">fan</a>
      <a href="/letoltes/modell-adatbazis-2026-12-values.xlsm">model</a>
    `)
    expect(downloads.reportPdfUrl).toContain('hun-ir-digitalis-35.pdf')
    expect(downloads.chapter1XlsxUrl).toContain('1-fejezet-1-chapter-6.xlsx')
    expect(downloads.fanChartPdfUrl).toContain('honlapra-fanchart-hu-35.pdf')
  })

  it('parses baseline, monthly forecast months, and quarterly fan path', () => {
    expect(parseBaselineAnnual(baselineRows()).map((row) => [row.year, row.kind, row.inflationPct])).toEqual([
      ['2025', 'actual', 4.4],
      ['2026', 'forecast', 1.7],
      ['2027', 'forecast', 3.6],
      ['2028', 'forecast', 2.7]
    ])
    expect(parseBaselineAnnual(baselineRows()).map((row) => row.coreInflationPct)).toEqual([
      4.6, 2.1, 3.5, 2.9
    ])
    expect(
      parseMonthlyForecast([
        ['2026-11-01', 2.2, 2.2, ''],
        ['2026-12-01', 2.0, 1.7, 0.5]
      ])
    ).toEqual([{ ym: '2026-12', yoyPct: 2, lowPct: 1.7, highPct: 2.2 }])
    const fan = parseQuarterlyForecast([
      ['2026-07-01', 5.6, '', '', '', '', '', '', '', 1.4, 2, 4, 3],
      ['2026-10-01', 0.1, 0.2, 0.3, 0.4, 0, 0.4, 0.3, 0.2, 2.0, 2, 4, 2.5]
    ])
    expect(fan.quarters).toEqual([
      { date: '2026-10-01', yoyPct: 2, lowPct: 0.1, highPct: 1.9 }
    ])
    expect(fan.inflationTargetPct).toBe(2.5)
  })

  it('parses core inflation when Maginfláció precedes Infláció', () => {
    const rows: unknown[][] = [
      ['', '', 2025, 2026, 2027, 2028],
      ['', '', 'Tény', 'Előrejelzés', '', ''],
      ['', 'Maginfláció', 4.6, 3.9, 3.9, 3.1],
      ['', 'Infláció', 4.4, 1.8, 3.1, 2.6],
      ['', 'GDP', 0.7, 1.6, 2.5, 2.7]
    ]
    expect(
      parseBaselineAnnual(rows).map((row) => [
        row.year,
        row.inflationPct,
        row.coreInflationPct,
        row.gdpPct
      ])
    ).toEqual([
      ['2025', 4.4, 4.6, 0.7],
      ['2026', 1.8, 3.9, 1.6],
      ['2027', 3.1, 3.9, 2.5],
      ['2028', 2.6, 3.1, 2.7]
    ])
  })

  it('falls back to fan-chart PDF text when the baseline sheet is absent', () => {
    const rows = parseFanChartAnnualText(`
      2026 2027 2028 2029
      Infláció (%) 1,7 3,6 2,7 2,5
      Gazdasági növekedés (%) 1,6 2,5 2,7 2,3
    `)
    expect(rows.map((row) => row.inflationPct)).toEqual([1.7, 3.6, 2.7, 2.5])
  })

  it('normalizes one issue from chapter XLSX plus report text', () => {
    const issue = normalizeMnbInflationReportIssue({
      id: '2026-12',
      publishedOn: '2026-12-17',
      issueUrl: 'https://www.mnb.hu/example',
      chapter1XlsxBytes: chapterWorkbookBytes(),
      reportTextHu: 'Inflációs jelentés 2026 december. Az inflációs cél 2,5 százalék.'
    })
    expect(issue.annual.find((row) => row.year === '2027')?.inflationPct).toBe(3.6)
    expect(issue.monthlyForecast.map((row) => row.ym)).toEqual(['2026-12', '2027-01'])
    expect(issue.inflationTargetPct).toBe(2.5)
    expect(issue.textHu).toContain('Inflációs jelentés')
  })
})

describe('MNB Inflation Report merge and estimator mapping', () => {
  const issue = normalizeMnbInflationReportIssue({
    id: '2026-12',
    publishedOn: '2026-12-17',
    issueUrl: 'https://www.mnb.hu/example',
    chapter1XlsxBytes: chapterWorkbookBytes(),
    reportTextHu: 'Jelentés szöveg'
  })
  const file: MnbInflationReportFile = {
    schemaVersion: SCHEMA_VERSION,
    source: { id: 'mnb-inflation-report', hubUrl: 'https://www.mnb.hu/hub' },
    asOf: '2026-12-17',
    generatedAt: '2026-12-31T00:00:00.000Z',
    latestIssueId: '2026-12',
    disclaimer: MNB_INFLATION_REPORT_DISCLAIMER,
    reports: [issue]
  }

  it('appends a new issue and replaces a revised transcription of the same issue', () => {
    const first = mergeMnbInflationReportFile(null, file)
    expect(first.appendedIssues).toBe(1)
    const revised = {
      ...file,
      generatedAt: '2026-12-31T01:00:00.000Z',
      reports: [{ ...issue, textHu: 'Javított szöveg' }]
    }
    const second = mergeMnbInflationReportFile(first.file, revised)
    expect(second.replacedIssues).toBe(1)
    expect(second.file.reports[0].textHu).toBe('Javított szöveg')
    const same = mergeMnbInflationReportFile(second.file, {
      ...revised,
      generatedAt: '2026-12-31T02:00:00.000Z'
    })
    expect(same.skippedDuplicates).toBe(1)
    expect(same.contentChanged).toBe(false)
  })

  it('maps latest forecast years onto the estimator outlook and changes the long-run path', () => {
    const outlook = mnbOutlookFromPublishedInflationReport(file)
    expect(outlook?.annual.map((row) => row.year)).toEqual(['2026', '2027', '2028'])
    expect(outlook?.targetPct).toBe(2.5)
    const yoyRows: Array<[string, number]> = []
    for (let i = 0; i < 18; i += 1) {
      const month = (i % 12) + 1
      const year = 2025 + Math.floor(i / 12)
      yoyRows.push([`${year}-${String(month).padStart(2, '0')}`, 5])
    }
    const withMnb = estimateInflationSeries({
      yoyRows,
      granularity: 'month',
      timeframe: { kind: 'span', years: 2 },
      algorithm: 'mean-reversion',
      mnbOutlook: outlook
    })
    const without = estimateInflationSeries({
      yoyRows,
      annualAverageRows: [['2026', 4]],
      granularity: 'month',
      timeframe: { kind: 'span', years: 2 },
      algorithm: 'mean-reversion'
    })
    expect(withMnb.mnbOutlookUsed).toBe(true)
    expect(without.mnbOutlookUsed).toBe(false)
    expect(withMnb.points.at(-1)?.yoyPct).not.toBe(without.points.at(-1)?.yoyPct)
    const dec = withMnb.points.find((point) => point.ym === '2026-12')
    const jan = withMnb.points.find((point) => point.ym === '2027-01')
    expect(dec).toBeDefined()
    expect(jan).toBeDefined()
    expect(dec!.yoyPct).toBeLessThan(3.6)
    expect(jan!.yoyPct).toBeGreaterThan(dec!.yoyPct)
    expect(jan!.yoyPct).toBeLessThan(3.6)
    expect(jan!.yoyPct - dec!.yoyPct).toBeLessThan(0.3)
  })
})

describe('MNB Inflation Report offline stage', () => {
  it('normalizes a fixture directory without contacting mnb.hu', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'mnb-ir-'))
    const rawDir = await mkdtemp(path.join(os.tmpdir(), 'mnb-ir-raw-'))
    try {
      await writeFile(
        path.join(dir, 'hub.html'),
        '<a href="//www.mnb.hu/kiadvanyok/jelentesek/inflacios-jelentes/2026-12-17-inflacios-jelentes-2026-december">dec</a>'
      )
      await writeFile(
        path.join(dir, '2026-12.html'),
        '<a href="/letoltes/1-fejezet-1-chapter-6.xlsx">ch1</a><a href="/letoltes/hun-ir-digitalis-35.pdf">pdf</a>'
      )
      await writeFile(path.join(dir, '2026-12-chapter1.xlsx'), chapterWorkbookBytes())
      await writeFile(path.join(dir, '2026-12-report.txt'), 'December report text')
      const result = await resolveMnbInflationReportUpdate({
        rawDir,
        generatedAt: '2026-12-31T00:00:00.000Z',
        offlineAkk: true,
        mnbInflationReportDir: dir
      })
      expect(result.softFailed).toBe(false)
      expect(result.update?.latestIssueId).toBe('2026-12')
      expect(result.update?.reports[0].textHu).toBe('December report text')
      expect(result.update?.reports[0].annual.some((row) => row.kind === 'forecast')).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
      await rm(rawDir, { recursive: true, force: true })
    }
  })

  it('soft-fails a broken offline directory and keeps the previous published file', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'mnb-ir-bad-'))
    const rawDir = await mkdtemp(path.join(os.tmpdir(), 'mnb-ir-raw-'))
    try {
      const failed = await resolveMnbInflationReportUpdate({
        rawDir,
        generatedAt: '2026-12-31T00:00:00.000Z',
        offlineAkk: true,
        mnbInflationReportDir: dir
      })
      expect(failed.softFailed).toBe(true)
      expect(failed.update).toBeUndefined()

      const fixturesRoot = path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        'fixtures/market-data'
      )
      const catalog = JSON.parse(
        readFileSync(path.join(fixturesRoot, 'catalog.json'), 'utf8')
      ) as AkkEnvelope
      const rates = JSON.parse(
        readFileSync(path.join(fixturesRoot, 'network-rates.json'), 'utf8')
      ) as AkkEnvelope
      const snapshot = normalizeAkkSnapshots(catalog, rates, { requireFamilies: false })
      const seeded = mergeSnapshot(emptyMarketTree(), snapshot, {
        generatedAt: '2026-12-31T00:00:00.000Z',
        mnbInflationReport: {
          schemaVersion: SCHEMA_VERSION,
          source: { id: 'mnb-inflation-report', hubUrl: 'https://www.mnb.hu/hub' },
          asOf: '2026-12-17',
          generatedAt: '2026-12-31T00:00:00.000Z',
          latestIssueId: '2026-12',
          disclaimer: MNB_INFLATION_REPORT_DISCLAIMER,
          reports: [
            normalizeMnbInflationReportIssue({
              id: '2026-12',
              publishedOn: '2026-12-17',
              issueUrl: 'https://www.mnb.hu/example',
              chapter1XlsxBytes: chapterWorkbookBytes(),
              reportTextHu: 'Jelentés szöveg'
            })
          ]
        }
      })
      expect(seeded.tree.mnbInflationReport?.latestIssueId).toBe('2026-12')

      const kept = mergeSnapshot(seeded.tree, snapshot, {
        generatedAt: '2027-01-01T00:00:00.000Z'
      })
      expect(kept.tree.mnbInflationReport?.latestIssueId).toBe('2026-12')
      expect(kept.tree.mnbInflationReport?.reports[0].textHu).toBe('Jelentés szöveg')
    } finally {
      await rm(dir, { recursive: true, force: true })
      await rm(rawDir, { recursive: true, force: true })
    }
  })
})
