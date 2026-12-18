/**
 * Offering-level commercial investment fields (product / series / label meta).
 * These sit above Buy/Sell leg sections and lock when a position has >1 buy (ADR 0059).
 */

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

  return {
    productInput,
    seriesInput,
    labelInput,
    categoryInput,
    descriptionInput,
    setLocked
  }
}
