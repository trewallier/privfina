/**
 * Default commercial investment labels: family short name + offering short name.
 * Family short = parenthetical from displayName / formTitle (e.g. PMÁP, MÁK, MÁP Plusz).
 * Offering short = published series `name` (e.g. 2027/I).
 */

const DEFAULT_PLACEHOLDER_LABELS = new Set(['', 'Investment', 'investment'])

/**
 * @param {string|null|undefined} displayNameOrTitle
 * @returns {string}
 */
export function familyShortNameFromDisplay(displayNameOrTitle) {
  const text = String(displayNameOrTitle || '').trim()
  if (!text) return ''
  const match = text.match(/\(([^)]+)\)\s*$/)
  if (match && match[1]) {
    return String(match[1]).trim()
  }
  return text
}

/**
 * @param {{ spec?: { ui?: { formTitle?: string }, displayName?: string }, displayName?: string }|null|undefined} productOrSpec
 * @returns {string}
 */
export function resolveCommercialFamilyShortName(productOrSpec) {
  const spec = productOrSpec?.spec || productOrSpec || {}
  return (
    familyShortNameFromDisplay(spec.ui?.formTitle) ||
    familyShortNameFromDisplay(spec.displayName) ||
    familyShortNameFromDisplay(productOrSpec?.displayName) ||
    ''
  )
}

/** ÁKK auction / longName ids (e.g. A270422B20) — not selector-visible short names. */
const AKK_AUCTION_ID = /^A\d{6}[A-Z0-9]*$/i

/**
 * True when `value` is only an opaque series id (not a display short name).
 * DKJ keeps `D270331` when that is what the selector shows (`name === id`).
 * @param {string} value
 * @param {string} [seriesId]
 */
function isOpaqueSeriesIdLabel(value, seriesId = '') {
  const text = String(value || '').trim()
  if (!text) return true
  if (AKK_AUCTION_ID.test(text)) return true
  const id = String(seriesId || '').trim()
  // Reject when the only available string is the series id itself and that id is opaque.
  if (id && text === id && AKK_AUCTION_ID.test(id)) return true
  return false
}

/**
 * Prefer the selector-visible series short name (e.g. `2027/B`), never ÁKK ids like `A270422B20`.
 * DKJ keeps `D270331`-style names when that is what the selector shows (`name === id`).
 * @param {{ name?: string, id?: string }|string|null|undefined} seriesOrName
 * @param {string|null|undefined} [seriesId]
 * @returns {string}
 */
export function seriesShortNameForLabel(seriesOrName, seriesId = '') {
  const fromObject = seriesOrName != null && typeof seriesOrName === 'object'
  const name = String(fromObject ? seriesOrName.name || '' : seriesOrName || '').trim()
  const id = String(fromObject ? seriesOrName.id || seriesId || '' : seriesId || '').trim()
  if (name && !isOpaqueSeriesIdLabel(name, id)) return name
  // Bare id argument / missing name: only accept non-opaque ids (e.g. DKJ D270331).
  if (id && !isOpaqueSeriesIdLabel(id, id)) return id
  return ''
}

/**
 * @param {string} familyShort
 * @param {string} seriesShort
 * @returns {string}
 */
export function buildCommercialInvestmentDefaultLabel(familyShort, seriesShort) {
  const family = String(familyShort || '').trim()
  const series = seriesShortNameForLabel(seriesShort)
  if (family && series) return `${family} ${series}`
  if (family) return family
  if (series) return series
  return ''
}

/**
 * True when the label field is empty or still the generic placeholder.
 * @param {string|null|undefined} currentLabel
 * @param {string|null|undefined} previousDefault
 * @returns {boolean}
 */
export function shouldAutofillCommercialInvestmentLabel(currentLabel, previousDefault = '') {
  const current = String(currentLabel || '').trim()
  if (DEFAULT_PLACEHOLDER_LABELS.has(current)) return true
  const prev = String(previousDefault || '').trim()
  if (prev && current === prev) return true
  return false
}
