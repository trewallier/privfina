/**
 * Pure helpers for commercial investment ↔ published market-data UI (ROADMAP §6b).
 */

/**
 * Resolve which series id the picker should show after a rebuild.
 *
 * - `requestedId === undefined`: keep `currentValue` when still available
 * - `requestedId === ''` or `null`: force Manual entry
 * - otherwise: use `requestedId` when available, else Manual entry
 *
 * @param {string|null|undefined} requestedId
 * @param {string} currentValue
 * @param {Iterable<string>} availableIds
 */
export function resolveSeriesSelectValue(requestedId, currentValue, availableIds) {
  const available = availableIds instanceof Set ? availableIds : new Set(availableIds || [])
  const previous =
    requestedId === undefined ? String(currentValue || '') : String(requestedId || '')
  return available.has(previous) ? previous : ''
}

/**
 * Printed formed (nyomdai) display names: Nyyyy/nn (MÁPP) or Kyyyy/nn (1MÁP).
 * Not dematerialized account-form `…/Mn`. Glossary: english-product-naming.md.
 */
const PRINTED_FORMED_SERIES_NAME_RE = /^[NK]\d{4}\/\d+$/i
/** LongName-style id when display name is missing (N261115 / K240123). */
const PRINTED_FORMED_SERIES_ID_RE = /^[NK]\d{6}$/i

/**
 * True when a series display name is printed formed (nyomdai), not dematerialized.
 * @param {unknown} name
 */
export function isPrintedFormedSeriesName(name) {
  return PRINTED_FORMED_SERIES_NAME_RE.test(String(name || '').trim())
}

/**
 * True when a published series row is printed formed (nyomdai).
 * Prefers display `name`; falls back to id only when name is missing.
 * @param {{ name?: unknown, id?: unknown }|null|undefined} series
 */
export function isPrintedFormedSeries(series) {
  if (!series || typeof series !== 'object') return false
  const name = String(series.name || '').trim()
  if (name) return isPrintedFormedSeriesName(name)
  return PRINTED_FORMED_SERIES_ID_RE.test(String(series.id || '').trim())
}

/**
 * True when the loaded family list includes at least one printed formed series.
 * @param {Iterable<{ name?: unknown, id?: unknown }>|null|undefined} seriesList
 */
export function familyHasPrintedFormedSeries(seriesList) {
  if (!seriesList) return false
  for (const series of seriesList) {
    if (isPrintedFormedSeries(series)) return true
  }
  return false
}

/**
 * When `hidePrintedFormed` is true, drop printed formed rows; otherwise pass through.
 * @param {ReadonlyArray<{ name?: unknown, id?: unknown }>|null|undefined} seriesList
 * @param {{ hidePrintedFormed?: boolean }} [options]
 */
export function filterSeriesForPrintedFormedPreference(seriesList, { hidePrintedFormed = true } = {}) {
  const list = Array.isArray(seriesList) ? seriesList : []
  if (!hidePrintedFormed) return [...list]
  return list.filter((series) => !isPrintedFormedSeries(series))
}

/** Browser-local calendar YYYY-MM-DD (commercial PMÁP/BMÁP purchase-date default). */
export function browserTodayIso(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * @param {{ value?: string }|null|undefined} input
 * @param {string} [todayIso]
 */
export function ensureDefaultPurchaseDateValue(input, todayIso = browserTodayIso()) {
  if (!input) {
    return false
  }
  if (!String(input.value || '').trim()) {
    input.value = todayIso
    return true
  }
  return false
}
