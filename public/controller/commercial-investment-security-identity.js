/**
 * Offering-level commercial investment fields (product / series / label meta).
 * These sit above Buy/Sell leg sections and lock when a position has >1 buy (ADR 0059).
 */
import {
  buildCommercialInvestmentDefaultLabel,
  resolveCommercialFamilyShortName,
  shouldAutofillCommercialInvestmentLabel
} from './commercial-investment-label.js'

/**
 * @param {Document} document
 */
export function bindCommercialInvestmentSecurityIdentity(document) {
  const productInput = document.getElementById('commercial-investment-product')
  const seriesInput = document.getElementById('commercial-investment-series')
  const hidePrintedFormedInput = document.getElementById(
    'commercial-investment-hide-printed-formed'
  )
  const labelInput = document.getElementById('commercial-investment-label')
  const categoryInput = document.getElementById('commercial-investment-category')
  const descriptionInput = document.getElementById('commercial-investment-description')

  function setLocked(locked) {
    const next = Boolean(locked)
    for (const input of [
      productInput,
      seriesInput,
      hidePrintedFormedInput,
      labelInput,
      categoryInput,
      descriptionInput
    ]) {
      if (input) input.disabled = next
    }
  }

  /**
   * Restore label/category/description and seed commercialDefaultLabel when still default.
   */
  function restoreMetaFromBundle(bundle, product, family) {
    const config = bundle?.config || {}
    const restoredLabel =
      bundle?.label || product?.spec?.ui?.formTitle || product?.spec?.displayName || 'Investment'
    if (labelInput) {
      labelInput.value = restoredLabel
      const familyShort = resolveCommercialFamilyShortName(family?.productSpec || product?.spec)
      const seriesDefault = buildCommercialInvestmentDefaultLabel(
        familyShort,
        config.marketSeriesName || ''
      )
      if (seriesDefault && String(restoredLabel).trim() === seriesDefault) {
        labelInput.dataset.commercialDefaultLabel = seriesDefault
      } else {
        delete labelInput.dataset.commercialDefaultLabel
      }
    }
    if (categoryInput) categoryInput.value = config.category || 'investment'
    if (descriptionInput) descriptionInput.value = config.description || ''
  }

  /**
   * Resolve display label for submit (respects previousDefault autofill).
   */
  function resolveSubmitLabel({ formData, family, product, seriesName }) {
    const familyShort = resolveCommercialFamilyShortName(family?.productSpec || product?.spec)
    const defaultLabel = buildCommercialInvestmentDefaultLabel(familyShort, seriesName)
    const previousDefault = String(labelInput?.dataset.commercialDefaultLabel || '').trim()
    let label = String(formData.get('label') || labelInput?.value || '').trim()
    if (shouldAutofillCommercialInvestmentLabel(label, previousDefault) && defaultLabel) {
      label = defaultLabel
    }
    if (!label) {
      label =
        defaultLabel ||
        family?.productSpec?.ui?.formTitle ||
        product?.spec?.ui?.formTitle ||
        'Investment'
    }
    return label
  }

  return {
    productInput,
    seriesInput,
    labelInput,
    categoryInput,
    descriptionInput,
    setLocked,
    restoreMetaFromBundle,
    resolveSubmitLabel
  }
}
