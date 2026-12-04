/**
 * Daily leftover-slot refresh of transcribed ISSUE PDFs whose published
 * offering/coupons are still incomplete (coupon completeness). Shares the
 * existing ≤20 PDF/family/day cap — unknowns rank first.
 */

import { cashflowHasDefinedInterestRates } from './cashflow-coupons.ts'
import { hasDefinedCouponRates } from './mak-offering-coupons.ts'
import {
  hasClosedCouponBand,
  isKamatokShapedMappCoupons
} from './mapp-offering-coupons.ts'
import { listingRowFromArchiveDocument } from './normalize-offerings.ts'
import type { OfferingFamilyCode } from './offering-families.ts'
import type {
  CashflowFile,
  CouponsFile,
  FamilyCode,
  OfferingArchiveDocument,
  OfferingFile,
  SeriesRecord
} from './types.ts'
import type { NormalizedOfferingListingRow } from './normalize-offerings.ts'

const COUPON_BEARING_REFRESH_FAMILIES = new Set<FamilyCode>([
  'ktv',
  'pmap',
  'bmap',
  'fixmap',
  'mapp',
  'baba'
])

export function offeringHasPaymentDates(
  offering: OfferingFile | null | undefined
): boolean {
  return Array.isArray(offering?.paymentDates) && offering!.paymentDates!.length > 0
}

/**
 * True when published tip still needs a PDF re-parse for calendar and/or FIX rates.
 */
export function isSeriesIncompleteForOfferingRefresh(args: {
  family: FamilyCode
  series?: SeriesRecord | null
  offering: OfferingFile | null | undefined
  coupons: CouponsFile | null | undefined
  /** ADR 0049: official getCashflow rates count as defined coupon rates. */
  cashflow?: CashflowFile | null | undefined
}): boolean {
  const { family, series, offering, coupons, cashflow } = args
  if (!COUPON_BEARING_REFRESH_FAMILIES.has(family)) return false

  const missingCalendar = !offeringHasPaymentDates(offering)
  const hasOfficialRates =
    hasDefinedCouponRates(coupons) || cashflowHasDefinedInterestRates(cashflow)
  if (family === 'ktv') {
    const iType = String(series?.iType || '').toUpperCase()
    if (iType === 'FLOAT') {
      // ADR 0050: FLOAT calendars come from getCashflow (or a printed annual
      // table on first parse) — do not burn PDF slots re-reading wording-only
      // rábocsátás ISSUES that will stay empty.
      return false
    }
    // FIX (or unset): refresh when calendar missing OR no defined coupon rates.
    return missingCalendar || !hasOfficialRates
  }

  // ADR 0050: Babakötvény wording expansion removed; no getCashflow family yet.
  // Re-downloading transcribed ISSUES will not invent a table calendar.
  if (family === 'baba') {
    return false
  }

  // ADR 0053: MÁP Plusz needs PDF Éves kamat ladder even when paymentDates exist.
  // Kamatok dual open-ended same-from rows (or no closed band) are incomplete.
  if (family === 'mapp') {
    const needsLadder =
      isKamatokShapedMappCoupons(coupons) ||
      !hasDefinedCouponRates(coupons) ||
      !hasClosedCouponBand(coupons)
    return missingCalendar || needsLadder
  }

  // Retail coupon-bearing with PDF tables (PMÁP / BMÁP / FixMÁP):
  // refresh when rates exist (or offering stub) but calendar empty.
  if (missingCalendar && (hasDefinedCouponRates(coupons) || offering != null)) {
    return true
  }
  return missingCalendar
}

/**
 * Pick newest transcribed ISSUE archive doc per incomplete series; emit listing
 * rows for leftover-slot PDF refresh (re-download allowed despite sha256).
 */
export function collectOfferingPdfRefreshCandidates(args: {
  documents: OfferingArchiveDocument[] | null | undefined
  offeringsByFamily: Partial<Record<FamilyCode, Record<string, OfferingFile>>>
  couponsByFamily: Partial<Record<FamilyCode, Record<string, CouponsFile>>>
  seriesByFamily: Partial<Record<FamilyCode, SeriesRecord[]>>
  cashflowsByFamily?: Partial<Record<FamilyCode, Record<string, CashflowFile>>>
  /** UUIDs already queued as unknowns this run. */
  alreadyQueuedUuids?: ReadonlySet<string>
}): {
  rows: NormalizedOfferingListingRow[]
  refreshUuids: Set<string>
} {
  const already = args.alreadyQueuedUuids ?? new Set<string>()
  const bestBySeries = new Map<string, OfferingArchiveDocument>()

  for (const doc of args.documents ?? []) {
    if (doc.status !== 'transcribed') continue
    if ((doc.resourceType ?? '').toUpperCase() !== 'ISSUE') continue
    if (!doc.sha256) continue
    if (!COUPON_BEARING_REFRESH_FAMILIES.has(doc.family)) continue
    const uuid = doc.pathUuid.toLowerCase()
    if (already.has(uuid)) continue

    const seriesKey = `${doc.family}\0${doc.seriesId}`
    const seriesList = args.seriesByFamily[doc.family] ?? []
    const series = seriesList.find((s) => s.id === doc.seriesId) ?? null
    const offering = args.offeringsByFamily[doc.family]?.[doc.seriesId]
    const coupons = args.couponsByFamily[doc.family]?.[doc.seriesId]
    const cashflow = args.cashflowsByFamily?.[doc.family]?.[doc.seriesId]
    if (
      !isSeriesIncompleteForOfferingRefresh({
        family: doc.family,
        series,
        offering,
        coupons,
        cashflow
      })
    ) {
      continue
    }

    const prev = bestBySeries.get(seriesKey)
    if (!prev) {
      bestBySeries.set(seriesKey, doc)
      continue
    }
    const prevKey = `${prev.published ?? ''}\0${prev.modifiedOn ?? ''}`
    const nextKey = `${doc.published ?? ''}\0${doc.modifiedOn ?? ''}`
    if (nextKey > prevKey) bestBySeries.set(seriesKey, doc)
  }

  const rows: NormalizedOfferingListingRow[] = []
  const refreshUuids = new Set<string>()
  for (const doc of bestBySeries.values()) {
    const row = listingRowFromArchiveDocument(doc)
    rows.push(row)
    refreshUuids.add(doc.pathUuid.toLowerCase())
  }
  // Newest first within refresh set (rank also prefers non-archive; these are archive).
  rows.sort((a, b) => {
    const pub = (b.published ?? '').localeCompare(a.published ?? '')
    if (pub !== 0) return pub
    return (b.modifiedOn ?? '').localeCompare(a.modifiedOn ?? '')
  })
  return { rows, refreshUuids }
}

export function isOfferingRefreshFamily(family: string): family is OfferingFamilyCode {
  return COUPON_BEARING_REFRESH_FAMILIES.has(family as FamilyCode)
}
