/**
 * Soft-fail stage: fetch/normalize quarterly MNB Inflation Reports (ADR 0062).
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fetchMnbInflationReports, sha256Bytes } from './fetch-mnb-inflation-report.ts'
import { pdfBytesToTextLayout } from './pdf-text.ts'
import { normalizeMnbInflationReportIssue } from './normalize-mnb-inflation-report.ts'
import {
  MNB_INFLATION_REPORT_DISCLAIMER,
  MNB_INFLATION_REPORT_HUB_URL,
  SCHEMA_VERSION,
  type MnbInflationReportFile,
  type MnbInflationReportIssue
} from './types.ts'

export interface MnbInflationReportStageInput {
  rawDir: string
  generatedAt: string
  offlineAkk: boolean
  skipMnbInflationReport?: boolean
  mnbInflationReportDir?: string
  fetchImpl?: typeof fetch
}

export interface MnbInflationReportStageResult {
  update: MnbInflationReportFile | undefined
  softFailed: boolean
}

function logSoftFail(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  console.error(
    `[market-data] MNB Inflation Report soft-fail; keeping previous refs and continuing: ${message}`
  )
}

async function reportTextFromPdf(bytes: Uint8Array | null): Promise<string | null> {
  if (!bytes || bytes.length === 0) {
    return null
  }
  return pdfBytesToTextLayout(bytes)
}

async function loadOfflineDir(dir: string): Promise<{
  hubHtml: string
  issueHtmlById: Record<string, string>
  chapter1ById: Record<string, Uint8Array>
  reportTextById: Record<string, string>
  fanChartTextById: Record<string, string>
}> {
  const hubHtml = await readFile(path.join(dir, 'hub.html'), 'utf8')
  const { discoverInflationReportIssues } = await import('./fetch-mnb-inflation-report.ts')
  const issues = discoverInflationReportIssues(hubHtml)
  const issueHtmlById: Record<string, string> = {}
  const chapter1ById: Record<string, Uint8Array> = {}
  const reportTextById: Record<string, string> = {}
  const fanChartTextById: Record<string, string> = {}
  for (const issue of issues) {
    issueHtmlById[issue.id] = await readFile(path.join(dir, `${issue.id}.html`), 'utf8')
    try {
      chapter1ById[issue.id] = new Uint8Array(
        await readFile(path.join(dir, `${issue.id}-chapter1.xlsx`))
      )
    } catch {
      // optional when fan-chart text is present
    }
    try {
      reportTextById[issue.id] = await readFile(path.join(dir, `${issue.id}-report.txt`), 'utf8')
    } catch {
      // live path extracts PDF; offline tests may omit
    }
    try {
      fanChartTextById[issue.id] = await readFile(path.join(dir, `${issue.id}-fanchart.txt`), 'utf8')
    } catch {
      // optional
    }
  }
  return { hubHtml, issueHtmlById, chapter1ById, reportTextById, fanChartTextById }
}

export async function resolveMnbInflationReportUpdate(
  input: MnbInflationReportStageInput
): Promise<MnbInflationReportStageResult> {
  if (input.skipMnbInflationReport) {
    return { update: undefined, softFailed: false }
  }
  if (input.offlineAkk && !input.mnbInflationReportDir) {
    return { update: undefined, softFailed: false }
  }

  try {
    let fetched
    let offlineText: Record<string, string> = {}
    let offlineFan: Record<string, string> = {}
    if (input.mnbInflationReportDir) {
      const offline = await loadOfflineDir(input.mnbInflationReportDir)
      offlineText = offline.reportTextById
      offlineFan = offline.fanChartTextById
      fetched = await fetchMnbInflationReports({
        rawDir: path.join(input.rawDir, 'mnb-inflation-report'),
        fetchImpl: input.fetchImpl,
        hubHtml: offline.hubHtml,
        issueHtmlById: offline.issueHtmlById,
        chapter1ById: offline.chapter1ById,
        downloadBinaries: false
      })
    } else {
      fetched = await fetchMnbInflationReports({
        rawDir: path.join(input.rawDir, 'mnb-inflation-report'),
        fetchImpl: input.fetchImpl
      })
    }

    const reports: MnbInflationReportIssue[] = []
    for (const issue of fetched.issues) {
      const textHu =
        offlineText[issue.id] ?? (await reportTextFromPdf(issue.reportPdfBytes)) ?? ''
      const fanChartText =
        offlineFan[issue.id] ?? (await reportTextFromPdf(issue.fanChartPdfBytes))
      reports.push(
        normalizeMnbInflationReportIssue({
          id: issue.id,
          publishedOn: issue.publishedOn,
          issueUrl: issue.issueUrl,
          chapter1XlsxBytes: issue.chapter1XlsxBytes,
          chapter1Xlsx: issue.chapter1XlsxBytes
            ? {
                url: issue.chapter1XlsxUrl ?? '',
                sha256: sha256Bytes(issue.chapter1XlsxBytes)
              }
            : null,
          reportTextHu: textHu,
          reportPdf: issue.reportPdfBytes
            ? { url: issue.reportPdfUrl ?? '', sha256: sha256Bytes(issue.reportPdfBytes) }
            : null,
          fanChartText,
          fanChartPdf: issue.fanChartPdfBytes
            ? { url: issue.fanChartPdfUrl ?? '', sha256: sha256Bytes(issue.fanChartPdfBytes) }
            : null
        })
      )
    }

    reports.sort((a, b) => a.id.localeCompare(b.id))
    const latest = reports.at(-1) ?? null
    return {
      update: {
        schemaVersion: SCHEMA_VERSION,
        source: { id: 'mnb-inflation-report', hubUrl: fetched.hubUrl || MNB_INFLATION_REPORT_HUB_URL },
        asOf: latest?.publishedOn ?? null,
        generatedAt: input.generatedAt,
        latestIssueId: latest?.id ?? null,
        disclaimer: MNB_INFLATION_REPORT_DISCLAIMER,
        reports
      },
      softFailed: false
    }
  } catch (err) {
    logSoftFail(err)
    return { update: undefined, softFailed: true }
  }
}
