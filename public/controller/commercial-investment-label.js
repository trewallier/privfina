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
  // Prefer selector-visible names; never use ÁKK bond ids like A270422B20 as the label.
  if (name && !/^A\d{6}/.test(name)) return name
  if (id && !/^A\d{6}/.test(id)) return id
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
