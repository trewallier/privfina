/**
 * Derive ADR 0038 coupons/<id>.json bands from published ÁKK getCashflow rows
 * (ADR 0049). Official rates — not BUBOR inventions.
 */
import { hasDefinedCouponRates } from './mak-offering-coupons.ts'
import {
  COUPON_COLS,
  SCHEMA_VERSION,
  type CashflowFile,
  type CashflowRow,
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

function hasInterestRate(row: CashflowRow): boolean {
  return row[2] != null && Number.isFinite(Number(row[2]))
}

/**
 * True when a cashflow file has at least one non-null interest rate.
 */
export function cashflowHasDefinedInterestRates(
  file: CashflowFile | null | undefined
): boolean {
  if (!file || !Array.isArray(file.rows) || file.rows.length === 0) return false
  return file.rows.some(hasInterestRate)
}

/**
 * Build coupon bands from getCashflow rows.
 * Each interest row with a rate becomes
 * `[prevEventDate, paymentDate − 1, interest]` (exclusive end, same as offering
 * FIX bands — adjacent periods must not share an inclusive `to`/`from` day).
 * Previous event is the prior cashflow date (issue or last payment).
 * Period-turn purchase dates therefore pick the rate of the period *starting*
 * that day (ADR 0049 / locked FLOAT 2027/B witness).
 */
export function couponsFileFromAkkCashflow(
  cashflow: CashflowFile
): CouponsFile | null {
  if (!cashflowHasDefinedInterestRates(cashflow)) return null
  const rows = [...cashflow.rows].sort((a, b) => a[0].localeCompare(b[0]))
  const couponRows: CouponRow[] = []
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!
    if (!hasInterestRate(row)) continue
    const paymentDate = row[0]
    if (!isIsoDate(paymentDate)) continue
    const prev = i > 0 ? rows[i - 1]![0] : null
    const from = isIsoDate(prev) ? prev : paymentDate
    // Degenerate (no prior event): open-ended from the payment date.
    if (from === paymentDate) {
      couponRows.push([paymentDate, null, Number(row[2])])
      continue
    }
    const to = cashflowCouponBandEndExclusive(paymentDate)
    if (!to || to < from) {
      // Pathological same-day / bad calendar — skip rather than invent overlap.
      continue
    }
    couponRows.push([from, to, Number(row[2])])
  }
  if (couponRows.length === 0) return null
  return {
    schemaVersion: SCHEMA_VERSION,
    id: cashflow.id,
    family: cashflow.family,
    cols: [...COUPON_COLS],
    rows: couponRows
  }
}

/**
 * Collect coupon upserts from tip cashflows (previous + this-run upserts).
 * Cashflow-derived rates are authoritative over offering/seed for those ids.
 */
export function collectCashflowCouponUpserts(args: {
  tipCashflowsByFamily: Partial<Record<FamilyCode, Record<string, CashflowFile>>>
}): Partial<Record<FamilyCode, Record<string, CouponsFile>>> {
  const out: Partial<Record<FamilyCode, Record<string, CouponsFile>>> = {}
  for (const [family, map] of Object.entries(args.tipCashflowsByFamily)) {
    if (!map) continue
    for (const [id, file] of Object.entries(map)) {
      const coupons = couponsFileFromAkkCashflow(file)
      if (!coupons || !hasDefinedCouponRates(coupons)) continue
      const fam = family as FamilyCode
      if (!out[fam]) out[fam] = {}
      out[fam]![id] = coupons
    }
  }
  return out
}

/**
 * Merge coupon upsert maps so `winner` overwrites `base` per series id.
 */
export function mergeCouponUpsertsPreferring(
  base: Partial<Record<FamilyCode, Record<string, CouponsFile>>> | undefined,
  winner: Partial<Record<FamilyCode, Record<string, CouponsFile>>> | undefined
): Partial<Record<FamilyCode, Record<string, CouponsFile>>> | undefined {
  if (!winner || Object.keys(winner).length === 0) return base
  if (!base || Object.keys(base).length === 0) return winner
  const out: Partial<Record<FamilyCode, Record<string, CouponsFile>>> = { ...base }
  for (const [family, map] of Object.entries(winner)) {
    if (!map) continue
    const fam = family as FamilyCode
    out[fam] = { ...(out[fam] ?? {}), ...map }
  }
  return out
}

/** Exported for tests — day before helper. */
export function cashflowCouponBandEndExclusive(paymentIso: string): string | null {
  return addCalendarDaysIso(paymentIso, -1)
}
