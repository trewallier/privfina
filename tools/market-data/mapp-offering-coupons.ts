/**
 * Transcribe MÁP Plusz / mapp ISSUE Kamatteljesítés Éves kamat into
 * families/mapp/coupons/<id>.json (ADR 0053).
 */

import { hasDefinedPaymentRates } from './mak-offering-coupons.ts'
import {
  COUPON_COLS,
  SCHEMA_VERSION,
  type CouponRow,
  type CouponsFile,
  type FamilyCode
} from './types.ts'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE_RE.test(value)
}

function addCalendarDaysIso(iso: string, deltaDays: number): string | null {
  if (!isIsoDate(iso)) return null
  const [y, m, d] = iso.split('-').map(Number)
  const utc = new Date(Date.UTC(y!, m! - 1, d!))
  utc.setUTCDate(utc.getUTCDate() + deltaDays)
  const yy = utc.getUTCFullYear()
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(utc.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/**
 * True when coupons look like retailInterest kamatok min–max dual rows:
 * ≥2 open-ended bands sharing the same `from` (sale-window validity), not a
 * period-aligned ISSUE ladder (ADR 0053 incomplete-refresh gate).
 */
export function isKamatokShapedMappCoupons(
  file: CouponsFile | null | undefined
): boolean {
  const rows = Array.isArray(file?.rows) ? file!.rows : []
  if (rows.length < 2) return false
  const firstFrom = String(rows[0]?.[0] || '')
  if (!isIsoDate(firstFrom)) return false
  return rows.every((row) => {
    const from = String(row?.[0] || '')
    const to = row?.[1]
    const rate = row?.[2]
    return (
      from === firstFrom &&
      (to == null || to === '') &&
      rate != null &&
      Number.isFinite(Number(rate))
    )
  })
}

/**
 * True when at least one coupon band has a closed `to` (period-aligned ladder).
 */
export function hasClosedCouponBand(file: CouponsFile | null | undefined): boolean {
  const rows = Array.isArray(file?.rows) ? file!.rows : []
  return rows.some((row) => isIsoDate(row?.[1]))
}

/**
 * Build ADR 0038 coupons from a MÁPP Kamatteljesítés table.
 * Each row: `[periodFrom, paymentDate − 1, Éves kamat]` (ADR 0053).
 * Period starts come from the PDF when present; otherwise issue (first) /
 * previous payment (later) as fallbacks.
 */
export function couponsFileFromMappPaymentTable(args: {
  family: FamilyCode
  seriesId: string
  issueDate?: string | null
  paymentDates: string[]
  paymentRates: Array<number | null>
  paymentPeriodStarts?: string[] | null
}): CouponsFile | null {
  const { family, seriesId } = args
  if (family !== 'mapp') return null
  if (!hasDefinedPaymentRates(args.paymentRates)) return null

  const rawDates = Array.isArray(args.paymentDates) ? args.paymentDates : []
  const rawRates = Array.isArray(args.paymentRates) ? args.paymentRates : []
  const rawStarts = Array.isArray(args.paymentPeriodStarts)
    ? args.paymentPeriodStarts
    : []
  const issue = isIsoDate(args.issueDate) ? args.issueDate : null

  const paired = rawDates
    .map((d, i) => {
      const paymentDate = String(d || '').trim()
      if (!isIsoDate(paymentDate)) return null
      const raw = rawRates[i]
      const rate =
        raw == null || raw === ('' as unknown)
          ? null
          : Number.isFinite(Number(raw))
            ? Number(raw)
            : null
      const startRaw = String(rawStarts[i] || '').trim()
      let periodFrom = isIsoDate(startRaw) ? startRaw : null
      if (!periodFrom) {
        if (i === 0 && issue) periodFrom = issue
        else if (i > 0) {
          const prevPay = String(rawDates[i - 1] || '').trim()
          periodFrom = isIsoDate(prevPay) ? prevPay : null
        }
      }
      if (!periodFrom) return null
      return { periodFrom, paymentDate, rate }
    })
    .filter(
      (row): row is { periodFrom: string; paymentDate: string; rate: number | null } =>
        row != null && row.rate != null
    )
    .sort((a, b) => a.periodFrom.localeCompare(b.periodFrom))

  if (paired.length === 0) return null

  const rows: CouponRow[] = []
  for (const row of paired) {
    const to = addCalendarDaysIso(row.paymentDate, -1)
    if (!to || to < row.periodFrom) continue
    rows.push([row.periodFrom, to, row.rate])
  }
  if (rows.length === 0) return null

  return {
    schemaVersion: SCHEMA_VERSION,
    id: seriesId,
    family,
    cols: COUPON_COLS,
    rows
  }
}
