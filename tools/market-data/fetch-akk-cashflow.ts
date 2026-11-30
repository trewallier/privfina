/**
 * Actions-only ÁKK getCashflow GETs (ADR 0049). Capped by the cashflow queue.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { AKK_XPOSE3_BASE } from './fetch-akk.ts'
import { formatFetchError, logFetchAttemptFailure } from './fetch-errors.ts'
import type { AkkEnvelope } from './types.ts'

export function buildCashflowUrl(longName: string, base = AKK_XPOSE3_BASE): string {
  const q = new URLSearchParams()
  q.set('query', 'getCashflow')
  q.set('longName', longName)
  return `${base}?${q.toString()}`
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export interface FetchAkkCashflowOptions {
  longName: string
  rawDir?: string
  fetchImpl?: typeof fetch
  retries?: number
  backoffMs?: number
}

/**
 * Fetch one getCashflow envelope for `longName`. Soft callers catch errors.
 */
export async function fetchAkkCashflow(
  options: FetchAkkCashflowOptions
): Promise<{ envelope: AkkEnvelope; url: string }> {
  const fetchImpl = options.fetchImpl ?? fetch
  const retries = options.retries ?? 3
  const backoffMs = options.backoffMs ?? 1000
  const url = buildCashflowUrl(options.longName)
  const label = `ÁKK getCashflow ${options.longName}`

  let lastError: unknown
  for (let attempt = 1; attempt <= retries; attempt++) {
    const started = Date.now()
    let httpStatus: number | undefined
    try {
      const res = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate'
        }
      })
      if (!res.ok) {
        httpStatus = res.status
        throw new Error(`HTTP ${res.status} ${res.statusText || ''}`.trim() + ` for ${url}`)
      }
      const body = (await res.json()) as AkkEnvelope
      const status = body.meta?.status
      if (status && status !== 'OK') {
        httpStatus = res.status
        throw new Error(
          `ÁKK meta.status=${status} message=${body.meta?.message ?? ''} url=${url}`
        )
      }
      if (!Array.isArray(body.data)) {
        httpStatus = res.status
        throw new Error(`ÁKK response missing data[] for ${url}`)
      }
      if (options.rawDir) {
        await mkdir(options.rawDir, { recursive: true })
        const safe = options.longName.replace(/[^\w.-]+/g, '_')
        await writeFile(
          path.join(options.rawDir, `getCashflow_${safe}.json`),
          `${JSON.stringify(body)}\n`,
          'utf8'
        )
      }
      return { envelope: body, url }
    } catch (err) {
      lastError = err
      logFetchAttemptFailure({
        label,
        attempt,
        retries,
        elapsedMs: Date.now() - started,
        err,
        httpStatus,
        url
      })
      if (attempt < retries) {
        await sleep(backoffMs * attempt)
      }
    }
  }
  throw new Error(
    `Failed to fetch ${label} after ${retries} attempts: ${formatFetchError(lastError)}`
  )
}
