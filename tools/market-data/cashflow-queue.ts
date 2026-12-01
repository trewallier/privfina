/**
 * ÁKK getCashflow fetch queue (ADR 0049): sync tip series → pending, drain ≤20/run.
 */
import { digestCanonical } from './digests.ts'
import { CASHFLOW_SOURCE_META } from './normalize-cashflow.ts'
import {
  MAX_CASHFLOW_FETCHES_PER_RUN,
  SCHEMA_VERSION,
  SERIES_IDENTITY_SOURCE_WEBKINCSTAR,
  type CashflowArchiveDocument,
  type CashflowArchiveFile,
  type CashflowFile,
  type FamilyCode,
  type SeriesIdentitySource
} from './types.ts'

export interface CashflowQueueSeriesRef {
  seriesId: string
  family: FamilyCode
}

/**
 * ADR 0049 catalog-join scope: ÁKK-identity tip series only.
 * Legacy rows omit identitySource (treat as ÁKK). Skip ADR 0048 WK invent stubs.
 */
export function isAkkCatalogCashflowSeries(series: {
  identitySource?: SeriesIdentitySource | string | null
}): boolean {
  return series.identitySource !== SERIES_IDENTITY_SOURCE_WEBKINCSTAR
}

/**
 * Build unique tip refs for cashflow enqueue from tip series lists.
 * Filters out WK-origin invent stubs so they do not share the ≤20 budget.
 */
export function collectAkkCashflowTipSeriesRefs(
  seriesByFamily: Partial<
    Record<FamilyCode, ReadonlyArray<{ id: string; identitySource?: SeriesIdentitySource | string }>>
  >
): CashflowQueueSeriesRef[] {
  const tipRefs: CashflowQueueSeriesRef[] = []
  const seen = new Set<string>()
  for (const [family, seriesList] of Object.entries(seriesByFamily)) {
    if (!seriesList) continue
    const fam = family as FamilyCode
    for (const s of seriesList) {
      if (!s?.id || seen.has(s.id) || !isAkkCatalogCashflowSeries(s)) continue
      seen.add(s.id)
      tipRefs.push({ seriesId: s.id, family: fam })
    }
  }
  return tipRefs
}

/**
 * Enqueue tip catalog series missing from the archive as `pending`.
 * Returns how many new documents were added.
 */
export function syncCashflowArchiveFromTipSeries(args: {
  archive: CashflowArchiveFile | null
  tipSeries: CashflowQueueSeriesRef[]
  generatedAt: string
}): { archive: CashflowArchiveFile; enqueued: number } {
  const byId = new Map<string, CashflowArchiveDocument>()
  for (const doc of args.archive?.documents ?? []) {
    byId.set(doc.seriesId, { ...doc })
  }
  let enqueued = 0
  for (const ref of args.tipSeries) {
    if (byId.has(ref.seriesId)) continue
    byId.set(ref.seriesId, {
      seriesId: ref.seriesId,
      family: ref.family,
      status: 'pending',
      fetchedAt: null,
      failedAt: null,
      contentDigest: null,
      lastError: null
    })
    enqueued += 1
  }
  const documents = [...byId.values()].sort((a, b) =>
    a.seriesId.localeCompare(b.seriesId)
  )
  return {
    archive: {
      schemaVersion: SCHEMA_VERSION,
      generatedAt: args.generatedAt,
      source: { ...CASHFLOW_SOURCE_META },
      documents
    },
    enqueued
  }
}

/**
 * Rank drain candidates: never-fetched (`pending`) first (stable by seriesId),
 * then oldest `fetch_failed` by `failedAt` ascending (missing failedAt last),
 * seriesId as tie-break.
 */
export function rankCashflowFetchCandidates(
  documents: CashflowArchiveDocument[]
): CashflowArchiveDocument[] {
  const pending = documents
    .filter((d) => d.status === 'pending')
    .sort((a, b) => a.seriesId.localeCompare(b.seriesId))
  const failed = documents
    .filter((d) => d.status === 'fetch_failed')
    .sort((a, b) => {
      const aFail = a.failedAt || ''
      const bFail = b.failedAt || ''
      if (aFail && bFail && aFail !== bFail) return aFail.localeCompare(bFail)
      if (aFail && !bFail) return -1
      if (!aFail && bFail) return 1
      return a.seriesId.localeCompare(b.seriesId)
    })
  return [...pending, ...failed]
}

export function selectCashflowFetches(
  documents: CashflowArchiveDocument[],
  max: number = MAX_CASHFLOW_FETCHES_PER_RUN
): CashflowArchiveDocument[] {
  const ranked = rankCashflowFetchCandidates(documents)
  if (!(max > 0)) return []
  return ranked.slice(0, max)
}

export function markCashflowFetched(args: {
  archive: CashflowArchiveFile
  seriesId: string
  family: FamilyCode
  cashflow: CashflowFile
  fetchedAt: string
}): CashflowArchiveFile {
  const contentDigest = digestCanonical(args.cashflow)
  const documents = args.archive.documents.map((d) => {
    if (d.seriesId !== args.seriesId) return d
    return {
      seriesId: args.seriesId,
      family: args.family,
      status: 'fetched' as const,
      fetchedAt: args.fetchedAt,
      failedAt: null,
      contentDigest,
      lastError: null
    }
  })
  if (!documents.some((d) => d.seriesId === args.seriesId)) {
    documents.push({
      seriesId: args.seriesId,
      family: args.family,
      status: 'fetched',
      fetchedAt: args.fetchedAt,
      failedAt: null,
      contentDigest,
      lastError: null
    })
  }
  documents.sort((a, b) => a.seriesId.localeCompare(b.seriesId))
  return { ...args.archive, documents }
}

export function markCashflowFetchFailed(args: {
  archive: CashflowArchiveFile
  seriesId: string
  family: FamilyCode
  error: string
  failedAt?: string
}): CashflowArchiveFile {
  const failedAt = args.failedAt || new Date().toISOString()
  const documents = args.archive.documents.map((d) => {
    if (d.seriesId !== args.seriesId) return d
    return {
      ...d,
      family: args.family,
      status: 'fetch_failed' as const,
      failedAt,
      lastError: args.error.slice(0, 500)
    }
  })
  if (!documents.some((d) => d.seriesId === args.seriesId)) {
    documents.push({
      seriesId: args.seriesId,
      family: args.family,
      status: 'fetch_failed',
      fetchedAt: null,
      failedAt,
      contentDigest: null,
      lastError: args.error.slice(0, 500)
    })
  }
  documents.sort((a, b) => a.seriesId.localeCompare(b.seriesId))
  return { ...args.archive, documents }
}

export function cashflowArchiveBacklogCount(archive: CashflowArchiveFile | null): number {
  if (!archive) return 0
  return archive.documents.filter(
    (d) => d.status === 'pending' || d.status === 'fetch_failed'
  ).length
}
