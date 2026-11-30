/**
 * Seed families/ktv/coupons/<id>.json from ÁKK catalog / allampapir FIX coupon
 * when no defined coupon rates exist yet (coupon completeness). Offering PDF
 * paymentRates upserts still win when present (ADR 0044).
 */

import { toSeriesId } from './ids.ts'
import {
  couponsFileFromMakFixCatalogCoupon,
  hasDefinedCouponRates
} from './mak-offering-coupons.ts'
import type {
  AkkEnvelope,
  AkkRow,
  CouponsFile,
  FamilyCode,
  SeriesRecord
} from './types.ts'

function asString(value: unknown): string | null {
  if (value == null) return null
  const s = String(value).trim()
  return s === '' ? null : s
}

function parseCouponPct(value: unknown): number | null {
  if (value == null || value === '') return null
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null
  }
  const text = String(value).trim().replace(/%/g, '').trim()
  // allampapir: "6,25" / "6.25" / "6"
  const normalized = text.replace(',', '.')
  const n = Number(normalized)
  return Number.isFinite(n) && n > 0 ? n : null
}

function isKtvFixInterestType(value: unknown): boolean {
  const t = String(value || '')
    .trim()
    .toUpperCase()
  return t === 'FIX' || t === 'FIXED'
}

function isKtvFloatInterestType(value: unknown): boolean {
  const t = String(value || '')
    .trim()
    .toUpperCase()
  return t === 'FLOAT' || t === 'FLOATING'
}

function labelFromAkkRow(row: AkkRow): string | null {
  return asString(row.longName) ?? asString(row.name)
}

/**
 * Collect ktv FIX coupon seeds from ÁKK catalog (+ optional allampapir KTV rows).
 * Skips FLOAT, zero/null coupons, series without a tip/series row, and series
 * that already have defined coupon rates (or an offering upsert this run).
 */
export function collectKtvFixCouponSeeds(args: {
  catalog: AkkEnvelope | null | undefined
  /** Optional allampapir get_prices envelopes keyed by paper (MAP etc.). */
  allampapirPricesByPaper?: Record<string, unknown> | null
  series: SeriesRecord[]
  existingCoupons: Record<string, CouponsFile>
  /** Offering paymentRates upserts this run — skip those ids (offering wins). */
  offeringCouponUpserts?: Record<string, CouponsFile>
}): Record<string, CouponsFile> {
  const seriesById = new Map(args.series.map((s) => [s.id, s]))
  const rateById = new Map<string, number>()

  for (const row of args.catalog?.data ?? []) {
    const st = asString(row.securityType)?.toUpperCase()
    if (st !== 'KTV') continue
    if (isKtvFloatInterestType(row.interestType)) continue
    if (!isKtvFixInterestType(row.interestType) && row.interestType != null) continue
    const label = labelFromAkkRow(row)
    if (!label) continue
    const id = toSeriesId(label)
    const rate = parseCouponPct(row.coupon)
    if (rate == null) continue
    // Prefer FIX-typed rows; allow missing interestType when coupon is present.
    if (row.interestType != null && !isKtvFixInterestType(row.interestType)) continue
    rateById.set(id, rate)
  }

  // allampapir MAP/KTV rows: coupon_val when present.
  const prices = args.allampapirPricesByPaper
  if (prices && typeof prices === 'object') {
    for (const envelope of Object.values(prices)) {
      const data = (envelope as { data?: { data?: unknown[] } })?.data?.data
      if (!Array.isArray(data)) continue
      for (const raw of data) {
        if (!raw || typeof raw !== 'object') continue
        const row = raw as Record<string, unknown>
        const st = asString(row.securityType)?.toUpperCase()
        if (st !== 'KTV') continue
        if (isKtvFloatInterestType(row.interestType)) continue
        const label = asString(row.longName) ?? asString(row.name)
        if (!label) continue
        const id = toSeriesId(label)
        if (rateById.has(id)) continue
        const rate = parseCouponPct(row.coupon_val ?? row.coupon)
        if (rate == null) continue
        rateById.set(id, rate)
      }
    }
  }

  const out: Record<string, CouponsFile> = {}
  const offering = args.offeringCouponUpserts ?? {}
  for (const [id, rate] of rateById) {
    const series = seriesById.get(id)
    if (!series) continue
    if (String(series.iType || '').toUpperCase() === 'FLOAT') continue
    // Require FIX when series declares a type; allow seed when iType unset but catalog said FIX/coupon.
    if (series.iType != null && String(series.iType).toUpperCase() !== 'FIX') continue
    if (offering[id] && hasDefinedCouponRates(offering[id])) continue
    if (hasDefinedCouponRates(args.existingCoupons[id])) continue
    const file = couponsFileFromMakFixCatalogCoupon({
      family: 'ktv' as FamilyCode,
      seriesId: id,
      issueDate: series.issue,
      annualCouponPct: rate
    })
    if (file) out[id] = file
  }
  return out
}
