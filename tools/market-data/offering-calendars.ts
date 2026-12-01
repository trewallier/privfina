/**
 * Official offering payment calendars from getCashflow + tip scrub (ADR 0050).
 */
import type {
  CashflowFile,
  FamilyCode,
  OfferingFile,
  PaymentDatesSource
} from './types.ts'

const ISO = /^\d{4}-\d{2}-\d{2}$/

/**
 * Interest payment dates from a published cashflow file (isInterest rows).
 * Excludes issue-only principal legs. Sorted unique ISO dates.
 */
export function interestPaymentDatesFromCashflow(
  cashflow: CashflowFile | null | undefined
): string[] {
  if (!cashflow || !Array.isArray(cashflow.rows)) return []
  const cols = Array.isArray(cashflow.cols) ? cashflow.cols : []
  const dateIdx = cols.indexOf('date') >= 0 ? cols.indexOf('date') : 0
  const interestFlagIdx = cols.indexOf('isInterest')
  const interestIdx = cols.indexOf('interest') >= 0 ? cols.indexOf('interest') : 2
  const payedIdx = cols.indexOf('interestPayed') >= 0 ? cols.indexOf('interestPayed') : 3
  const out: string[] = []
  for (const row of cashflow.rows) {
    if (!Array.isArray(row)) continue
    const iso = String(row[dateIdx] || '').trim()
    if (!ISO.test(iso)) continue
    const flagged = interestFlagIdx >= 0 ? row[interestFlagIdx] === true : false
    const hasRate =
      row[interestIdx] != null && Number.isFinite(Number(row[interestIdx]))
    const hasPayed =
      row[payedIdx] != null && Number.isFinite(Number(row[payedIdx]))
    if (flagged || hasRate || hasPayed) {
      if (!out.includes(iso)) out.push(iso)
    }
  }
  return out.sort()
}

export function clearUnknownSourceOfferingCalendars(args: {
  offeringsByFamily: Partial<Record<FamilyCode, Record<string, OfferingFile>>>
}): {
  offeringsByFamily: Partial<Record<FamilyCode, Record<string, OfferingFile>>>
  cleared: number
} {
  let cleared = 0
  const out: Partial<Record<FamilyCode, Record<string, OfferingFile>>> = {}
  for (const [family, map] of Object.entries(args.offeringsByFamily)) {
    if (!map) continue
    const fam = family as FamilyCode
    out[fam] = {}
    for (const [id, offering] of Object.entries(map)) {
      const next: OfferingFile = { ...offering }
      const hasDates =
        Array.isArray(next.paymentDates) && next.paymentDates.length > 0
      const source = next.paymentDatesSource
      const known: PaymentDatesSource | undefined =
        source === 'pdf-table' || source === 'getCashflow' ? source : undefined
      if (hasDates && !known) {
        delete next.paymentDates
        delete next.paymentRates
        delete next.paymentDatesSource
        cleared += 1
      }
      out[fam]![id] = next
    }
  }
  return { offeringsByFamily: out, cleared }
}

/**
 * Upsert offering paymentDates from cashflow interest dates.
 * getCashflow wins over pdf-table (ADR 0050). Creates minimal stubs when absent.
 */
export function applyCashflowCalendarsToOfferings(args: {
  offeringsByFamily: Partial<Record<FamilyCode, Record<string, OfferingFile>>>
  cashflowsByFamily: Partial<Record<FamilyCode, Record<string, CashflowFile>>>
}): {
  offeringsByFamily: Partial<Record<FamilyCode, Record<string, OfferingFile>>>
  restored: number
} {
  let restored = 0
  const out: Partial<Record<FamilyCode, Record<string, OfferingFile>>> = {
    ...args.offeringsByFamily
  }
  for (const [family, map] of Object.entries(args.cashflowsByFamily)) {
    if (!map) continue
    const fam = family as FamilyCode
    if (!out[fam]) out[fam] = { ...(args.offeringsByFamily[fam] ?? {}) }
    else out[fam] = { ...out[fam] }
    for (const [id, cashflow] of Object.entries(map)) {
      const dates = interestPaymentDatesFromCashflow(cashflow)
      if (dates.length === 0) continue
      const prev = out[fam]![id]
      const next: OfferingFile = prev
        ? { ...prev }
        : {
            schemaVersion: cashflow.schemaVersion,
            id,
            source: {
              id: 'akk-nyilvanos-ajanlattetel',
              host: 'www.akk.hu',
              document: `ÁKK getCashflow calendar for ${id}`,
              disclaimer:
                'Informational calendar from ÁKK getCashflow; may be incomplete vs the authoritative PDF; not investment advice.'
            }
          }
      const prevDates = Array.isArray(next.paymentDates) ? next.paymentDates.join(',') : ''
      const nextDates = dates.join(',')
      const already =
        next.paymentDatesSource === 'getCashflow' && prevDates === nextDates
      next.paymentDates = [...dates]
      next.paymentDatesSource = 'getCashflow'
      // Drop PDF paymentRates — cashflow owns the calendar; rates live in coupons/cashflow.
      if (next.paymentRates) delete next.paymentRates
      out[fam]![id] = next
      if (!already) restored += 1
    }
  }
  return { offeringsByFamily: out, restored }
}
