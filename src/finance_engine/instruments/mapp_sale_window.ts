/**
 * MÁP Plusz Kamatjuttatást Követő Vételi Időszak (ADR 0058).
 *
 * After each intermediate kamatjuttatás, distributors quote nettó 100% for the
 * next 5 munkanap. HU-VIBER business days count; Saturday-as-workday (open
 * Saturdays) are excluded from the five-day count per offering text.
 */

import {
  formatIsoDate,
  isBusinessDayUtc,
  parseIsoDate,
  type BusinessDayHolidays
} from '../date_utils'
import { toBusinessCalendarSets } from '../date_utils'

const MAPP_NET_PAR_WINDOW_BUSINESS_DAYS = 5

function shiftByDays(date: Date, deltaDays: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + deltaDays))
}

function isSaturdayUtc(date: Date): boolean {
  return date.getUTCDay() === 6
}

/**
 * True when `iso` is a HU-VIBER business day that counts toward the MÁPP
 * five-day net-par window (Saturday-as-workday excluded).
 */
export function isMappNetParCountableBusinessDay(
  iso: string,
  holidays: BusinessDayHolidays = []
): boolean {
  const date = parseIsoDate(iso)
  if (isSaturdayUtc(date)) {
    return false
  }
  return isBusinessDayUtc(date, holidays)
}

/**
 * The five countable munkanap immediately after `kamatjuttatasIso`.
 * Returns ISO dates in ascending order (may span weekends/holidays).
 */
export function listMappNetParWindowDates(
  kamatjuttatasIso: string,
  holidays: BusinessDayHolidays = []
): string[] {
  parseIsoDate(kamatjuttatasIso)
  const calendar = toBusinessCalendarSets(holidays)
  const dates: string[] = []
  let cursor = parseIsoDate(kamatjuttatasIso)
  for (let step = 0; step < 366 && dates.length < MAPP_NET_PAR_WINDOW_BUSINESS_DAYS; step += 1) {
    cursor = shiftByDays(cursor, 1)
    const iso = formatIsoDate(cursor)
    if (isSaturdayUtc(cursor)) {
      continue
    }
    if (isBusinessDayUtc(cursor, calendar)) {
      dates.push(iso)
    }
  }
  return dates
}

/**
 * All settle dates that fall in any post-kamatjuttatás net-par window for the
 * given intermediate payment dates (exclude maturity kamatfizetés).
 */
export function buildMappNetParWindowSet(
  kamatjuttatasDatesIso: readonly string[],
  holidays: BusinessDayHolidays = []
): Set<string> {
  const set = new Set<string>()
  for (const paymentIso of kamatjuttatasDatesIso) {
    for (const day of listMappNetParWindowDates(paymentIso, holidays)) {
      set.add(day)
    }
  }
  return set
}

export function isInMappNetParWindow(
  settleIso: string,
  kamatjuttatasDatesIso: readonly string[],
  holidays: BusinessDayHolidays = []
): boolean {
  if (!settleIso || !/^\d{4}-\d{2}-\d{2}$/.test(settleIso)) {
    return false
  }
  return buildMappNetParWindowSet(kamatjuttatasDatesIso, holidays).has(settleIso)
}

export { MAPP_NET_PAR_WINDOW_BUSINESS_DAYS }
