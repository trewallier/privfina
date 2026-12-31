/**
 * Discover and fetch quarterly MNB Inflation Report hub pages, chapter-I XLSX,
 * and Hungarian report PDFs (ADR 0061). Actions-only; raw bytes stay ephemeral.
 */

import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { formatFetchError, logFetchAttemptFailure } from './fetch-errors.ts'
import { MNB_INFLATION_REPORT_HUB_URL } from './types.ts'

export const MNB_INFLATION_REPORT_MAX_ISSUES = 4

export interface DiscoveredInflationReportIssue {
  id: string
  publishedOn: string
  issueUrl: string
}

export interface FetchedInflationReportIssue extends DiscoveredInflationReportIssue {
  chapter1XlsxUrl: string | null
  chapter1XlsxBytes: Uint8Array | null
  reportPdfUrl: string | null
  reportPdfBytes: Uint8Array | null
  fanChartPdfUrl: string | null
  fanChartPdfBytes: Uint8Array | null
}

export function sha256Bytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function absolutizeMnbUrl(href: string, base = 'https://www.mnb.hu'): string {
  const trimmed = href.trim()
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`
  }
  if (trimmed.startsWith('/')) {
    return `${base}${trimmed}`
  }
  return `${base}/${trimmed}`
}

/** Newest-first issue links from the Inflation Report hub HTML. */
export function discoverInflationReportIssues(hubHtml: string): DiscoveredInflationReportIssue[] {
  const re =
    /(?:(?:https?:)?\/\/www\.mnb\.hu)?\/kiadvanyok\/jelentesek\/inflacios-jelentes\/(\d{4}-\d{2}-\d{2})-inflacios-jelentes-[^"'<\s]+/gi
  const seen = new Set<string>()
  const issues: DiscoveredInflationReportIssue[] = []
  for (const match of hubHtml.matchAll(re)) {
    const publishedOn = match[1]
    const id = publishedOn.slice(0, 7)
    if (seen.has(id)) {
      continue
    }
    seen.add(id)
    const pathPart = match[0].replace(/^(?:https?:)?\/\/www\.mnb\.hu/, '')
    issues.push({
      id,
      publishedOn,
      issueUrl: absolutizeMnbUrl(pathPart.startsWith('/') ? pathPart : `/${pathPart}`)
    })
  }
  return issues
}

export function discoverIssueDownloads(issueHtml: string): {
  chapter1XlsxUrl: string | null
  reportPdfUrl: string | null
  fanChartPdfUrl: string | null
} {
  const hrefs = [...issueHtml.matchAll(/href="([^"]+)"/gi)].map((match) =>
    absolutizeMnbUrl(match[1])
  )
  const chapter1XlsxUrl =
    hrefs.find((href) => /\/letoltes\/1-fejezet[^/]*\.xlsx$/i.test(href)) ?? null
  const reportPdfUrl =
    hrefs.find((href) => /\/letoltes\/hun-ir[^/]*\.pdf$/i.test(href)) ??
    hrefs.find((href) => /\/letoltes\/[^/]*inflacios-jelentes[^/]*\.pdf$/i.test(href)) ??
    null
  const fanChartPdfUrl =
    hrefs.find((href) => /\/letoltes\/honlapra-fanchart-hu[^/]*\.pdf$/i.test(href)) ?? null
  return { chapter1XlsxUrl, reportPdfUrl, fanChartPdfUrl }
}

async function fetchBytes(
  url: string,
  fetchImpl: typeof fetch,
  retries: number,
  backoffMs: number
): Promise<Uint8Array> {
  let lastError: unknown
  for (let attempt = 1; attempt <= retries; attempt++) {
    let httpStatus: number | undefined
    try {
      const res = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: '*/*', 'Accept-Encoding': 'gzip, deflate' }
      })
      if (!res.ok) {
        httpStatus = res.status
        throw new Error(`HTTP ${res.status} ${res.statusText || ''}`.trim() + ` for ${url}`)
      }
      return new Uint8Array(await res.arrayBuffer())
    } catch (err) {
      lastError = err
      logFetchAttemptFailure('mnb-inflation-report', url, attempt, retries, err, httpStatus)
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, backoffMs * attempt))
      }
    }
  }
  throw new Error(formatFetchError(lastError, url).summary)
}

async function fetchText(
  url: string,
  fetchImpl: typeof fetch,
  retries: number,
  backoffMs: number
): Promise<string> {
  const bytes = await fetchBytes(url, fetchImpl, retries, backoffMs)
  return new TextDecoder('utf-8').decode(bytes)
}

export async function fetchMnbInflationReports(options: {
  rawDir: string
  fetchImpl?: typeof fetch
  hubUrl?: string
  hubHtml?: string
  issueHtmlById?: Record<string, string>
  chapter1ById?: Record<string, Uint8Array>
  reportPdfById?: Record<string, Uint8Array>
  fanChartPdfById?: Record<string, Uint8Array>
  maxIssues?: number
  retries?: number
  backoffMs?: number
  /** When false, do not download XLSX/PDF bytes (offline text fixtures). */
  downloadBinaries?: boolean
}): Promise<{ hubUrl: string; issues: FetchedInflationReportIssue[] }> {
  const fetchImpl = options.fetchImpl ?? fetch
  const retries = options.retries ?? 3
  const backoffMs = options.backoffMs ?? 500
  const hubUrl = options.hubUrl ?? MNB_INFLATION_REPORT_HUB_URL
  const maxIssues = options.maxIssues ?? MNB_INFLATION_REPORT_MAX_ISSUES
  await mkdir(options.rawDir, { recursive: true })

  const hubHtml = options.hubHtml ?? (await fetchText(hubUrl, fetchImpl, retries, backoffMs))
  await writeFile(path.join(options.rawDir, 'hub.html'), hubHtml, 'utf8')
  const discovered = discoverInflationReportIssues(hubHtml).slice(0, maxIssues)
  if (discovered.length === 0) {
    throw new Error('MNB Inflation Report hub listed no issues')
  }

  const issues: FetchedInflationReportIssue[] = []
  for (const issue of discovered) {
    const issueHtml =
      options.issueHtmlById?.[issue.id] ??
      (await fetchText(issue.issueUrl, fetchImpl, retries, backoffMs))
    await writeFile(path.join(options.rawDir, `${issue.id}.html`), issueHtml, 'utf8')
    const links = discoverIssueDownloads(issueHtml)

    const downloadBinaries = options.downloadBinaries !== false
    const chapter1XlsxBytes =
      options.chapter1ById?.[issue.id] ??
      (downloadBinaries && links.chapter1XlsxUrl
        ? await fetchBytes(links.chapter1XlsxUrl, fetchImpl, retries, backoffMs)
        : null)
    const reportPdfBytes =
      options.reportPdfById?.[issue.id] ??
      (downloadBinaries && links.reportPdfUrl
        ? await fetchBytes(links.reportPdfUrl, fetchImpl, retries, backoffMs)
        : null)
    const fanChartPdfBytes =
      options.fanChartPdfById?.[issue.id] ??
      (downloadBinaries && links.fanChartPdfUrl
        ? await fetchBytes(links.fanChartPdfUrl, fetchImpl, retries, backoffMs)
        : null)

    if (chapter1XlsxBytes) {
      await writeFile(path.join(options.rawDir, `${issue.id}-chapter1.xlsx`), chapter1XlsxBytes)
    }
    if (reportPdfBytes) {
      await writeFile(path.join(options.rawDir, `${issue.id}-report.pdf`), reportPdfBytes)
    }

    issues.push({
      ...issue,
      chapter1XlsxUrl: links.chapter1XlsxUrl,
      chapter1XlsxBytes,
      reportPdfUrl: links.reportPdfUrl,
      reportPdfBytes,
      fanChartPdfUrl: links.fanChartPdfUrl,
      fanChartPdfBytes
    })
  }

  return { hubUrl, issues }
}
