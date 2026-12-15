/**
 * Sale-window / series availability helpers for commercial market autofill.
 */
import {
  parseIsoDateUtc,
  addCalendarDaysIso,
  budapestTodayIso
} from './market-data-dates.js'

export function parseSeriesNameYear(name) {
  const text = String(name || '').trim()
  const yearMatch = text.match(/^(\d{4})\b/)
  if (yearMatch) {
    return Number(yearMatch[1])
  }
  const dkjMatch = text.match(/^D(\d{2})(\d{2})(\d{2})$/i)
  if (dkjMatch) {
    return 2000 + Number(dkjMatch[1])
  }
  return null
}

/**
 * Last-available date heuristic: year from name + issue month/day.
 * @param {{ name?: string, issue?: string|null }|null|undefined} series
 */
export function deriveLastAvailabilityDate(series) {
  if (!series) {
    return null
  }
  const year = parseSeriesNameYear(series.name)
  const issue = parseIsoDateUtc(series.issue)
  if (year == null || !issue) {
    return null
  }
  const month = String(issue.getUTCMonth() + 1).padStart(2, '0')
  const day = String(issue.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Prefer offering.saleWindow when present, else series-adjacent saleWindow (ROADMAP §6l).
 * Picker labels use series-adjacent only (no N+1); selected-series path may pass a loaded offering.
 * @param {{ saleWindow?: { from?: string, to?: string|null } }|null|undefined} series
 * @param {{ saleWindow?: { from?: string, to?: string|null } }|null|undefined} offering
 */
export function resolveSaleWindow(series, offering = null) {
  const fromOffering = offering?.saleWindow
  if (fromOffering && typeof fromOffering.from === 'string' && fromOffering.from) {
    return fromOffering
  }
  const fromSeries = series?.saleWindow
  if (fromSeries && typeof fromSeries.from === 'string' && fromSeries.from) {
    return fromSeries
  }
  return null
}

/**
 * @param {string} isoDate
 * @param {{ from?: string, to?: string|null }|null|undefined} saleWindow
 * @returns {boolean|null} null when window/date unusable
 */
export function isDateInSaleWindow(isoDate, saleWindow) {
  const day = String(isoDate || '')
  const from = saleWindow?.from
  if (!from || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{4}-\d{2}-\d{2}$/.test(String(from))) {
    return null
  }
  if (day < String(from)) {
    return false
  }
  const to = saleWindow?.to
  if (to != null && to !== '') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(to))) {
      return null
    }
    if (day > String(to)) {
      return false
    }
  }
  return true
}

/**
 * First ISO payment date from an offering calendar (sorted ascending).
 * @param {{ paymentDates?: unknown }|null|undefined} offering
 */
export function pickFirstOfferingPaymentDate(offering) {
  const raw = Array.isArray(offering?.paymentDates) ? offering.paymentDates : []
  const dates = raw
    .map((entry) => String(entry || '').trim())
    .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry))
    .sort()
  return dates[0] || null
}

/**
 * @param {{ name?: string, issue?: string|null, offered?: boolean|null, saleWindow?: object }|null|undefined} series
 * @param {string} todayIso Europe/Budapest calendar day
 * @param {{ saleWindow?: object }|null|undefined} [offering]
 */
export function isSeriesAvailableOn(series, todayIso, offering = null) {
  // ROADMAP §6l: prefer saleWindow over kamatok offered / name-year heuristic.
  const window = resolveSaleWindow(series, offering)
  if (window) {
    const inWindow = isDateInSaleWindow(todayIso, window)
    if (inWindow != null) {
      return inWindow
    }
  }
  // Schema v2: prefer series.offered from kamatok join (ADR 0038 / §6i).
  if (series && typeof series.offered === 'boolean') {
    return series.offered === true
  }
  const last = deriveLastAvailabilityDate(series)
  if (!last || !/^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || ''))) {
    return false
  }
  return String(todayIso) <= last
}

/**
 * Short hint when purchase/settlement falls outside a known primary sale window.
 * Secondary-market bid quoting may continue after the window ends (ask often null).
 * @param {string} isoDate
 * @param {{ from?: string, to?: string|null }|null|undefined} saleWindow
 */
export function formatPurchaseOutsideSaleWindowHint(isoDate, saleWindow) {
  const inWindow = isDateInSaleWindow(isoDate, saleWindow)
  if (inWindow !== false || !saleWindow?.from) {
    return ''
  }
  const to = saleWindow.to != null && saleWindow.to !== '' ? String(saleWindow.to) : 'open'
  return (
    `Purchase date ${isoDate} is outside the published primary sale window ${saleWindow.from}–${to}` +
    ' (secondary-market bid quotes may still apply)'
  )
}

/**
 * Quote day applied to the current purchase/settlement (not "history length").
 * @param {string|null|undefined} quoteDay
 */
export function formatQuoteForPurchaseHint(quoteDay) {
  const day = String(quoteDay || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return ''
  return `Quote for purchase ${day}`
}

/**
 * Published quote history depth for the selected series.
 * @param {{ from?: string, to?: string, count?: number }|null|undefined} summary
 */
export function formatQuoteHistoryRangeHint(summary) {
  const from = String(summary?.from || '').trim()
  const to = String(summary?.to || '').trim()
  const count = Number(summary?.count)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !Number.isFinite(count) || count < 1) {
    return ''
  }
  if (count === 1 || from === to) {
    return `Quotes published ${from} (1 day)`
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) return ''
  return `Quotes ${from}–${to} (${count} days)`
}

/**
 * Past / closed series: prefer latest published quote day over browser today
 * when the purchase field is empty or still on today (avoids a no-op clamp).
 * @param {{
 *   series?: object|null,
 *   offering?: object|null,
 *   todayIso?: string|null,
 *   latestQuoteDate?: string|null,
 *   currentPurchaseDate?: string|null
 * }} args
 * @returns {string}
 */
export function preferredPurchaseDateForSeries({
  series = null,
  offering = null,
  todayIso = null,
  latestQuoteDate = null,
  currentPurchaseDate = null
} = {}) {
  const today = String(todayIso || '').trim()
  const latest = String(latestQuoteDate || '').trim()
  const current = String(currentPurchaseDate || '').trim()
  const available = series ? isSeriesAvailableOn(series, today || latest || current, offering) : true
  if (
    !available &&
    /^\d{4}-\d{2}-\d{2}$/.test(latest) &&
    (!current || (today && current === today))
  ) {
    return latest
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(current)) return current
  if (/^\d{4}-\d{2}-\d{2}$/.test(today)) return today
  return latest || ''
}

/**
 * Offering-transcription disclaimer text (ROADMAP §6l).
 * @param {{ source?: { disclaimer?: string } }|null|undefined} offering
 */
export function formatOfferingAttributionDisclaimer(offering) {
  const text =
    offering &&
    offering.source &&
    typeof offering.source.disclaimer === 'string' &&
    offering.source.disclaimer.trim()
      ? offering.source.disclaimer.trim()
      : ''
  return text
}

export function formatSeriesOptionLabel(series, todayIso = budapestTodayIso()) {
  const name = String(series?.name || series?.id || '').trim() || 'Series'
  const day = todayIso || budapestTodayIso()
  const available = day ? isSeriesAvailableOn(series, day) : false
  return `${name} (${available ? 'available' : 'past'})`
}

/**
 * Alias for formatSeriesOptionLabel (available/past in the option text).
 * @param {{ name?: string, id?: string, issue?: string|null, offered?: boolean|null }|null|undefined} series
 * @param {string} [todayIso]
 */
export function formatSeriesAvailabilityLabel(series, todayIso = budapestTodayIso()) {
  return formatSeriesOptionLabel(series, todayIso)
}

/**
 * Human-readable matured state for the market hint (extensible for future statuses).
 * @param {{ status?: string }|null|undefined} series
 */
export function formatSeriesMaturityStatusHint(series) {
  const status = String(series?.status || '').trim().toLowerCase()
  if (status === 'matured') {
    return 'Matured'
  }
  if (status === 'delisted') {
    return 'Delisted'
  }
  return 'Not matured'
}
