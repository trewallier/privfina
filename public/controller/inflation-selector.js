/**
 * Global inflation-algorithm selector below the JSON backup controls (ADR 0063).
 */

import {
  INFLATION_ALGORITHM_CHANGE_EVENT,
  INFLATION_FORECAST_ALGORITHMS,
  INFLATION_MODEL_CHANGE_EVENT,
  loadInflationAlgorithm,
  saveInflationAlgorithm
} from './inflation-model.js'

const LABELS = Object.freeze({
  'horizon-blend': 'Horizon blend',
  locf: 'Last observation carried forward',
  'damped-holt': 'Damped Holt',
  'mean-reversion': 'Mean reversion'
})

export function bindInflationAlgorithmSelector({
  select = typeof document !== 'undefined'
    ? document.getElementById('inflation-algorithm-select')
    : null,
  suggestion = typeof document !== 'undefined'
    ? document.getElementById('investment-global-inflation-suggestion')
    : null,
  applyButton = typeof document !== 'undefined'
    ? document.getElementById('investment-apply-global-inflation')
    : null,
  yearlyInput = typeof document !== 'undefined'
    ? document.getElementById('investment-yearly-inflation')
    : null,
  getYearAverages = () => []
} = {}) {
  if (select) {
    select.innerHTML = ''
    for (const algorithm of INFLATION_FORECAST_ALGORITHMS) {
      const option = document.createElement('option')
      option.value = algorithm
      option.textContent = LABELS[algorithm] || algorithm
      select.appendChild(option)
    }
    select.value = loadInflationAlgorithm()
    select.addEventListener('change', () => {
      const algorithm = saveInflationAlgorithm(select.value)
      select.value = algorithm
      document.dispatchEvent(
        new CustomEvent(INFLATION_ALGORITHM_CHANGE_EVENT, { detail: { algorithm } })
      )
    })
  }

  const renderSuggestion = () => {
    if (!suggestion) {
      return
    }
    const averages = getYearAverages() || []
    suggestion.textContent = averages.length
      ? `Global model years: ${averages
          .map((row) => `${row.year} ${row.inflationPct.toFixed(2)}%`)
          .join(', ')}`
      : 'Global model years appear when published inflation refs load.'
  }

  if (applyButton && yearlyInput) {
    applyButton.addEventListener('click', () => {
      const averages = getYearAverages() || []
      if (!averages.length) {
        return
      }
      yearlyInput.value = averages
        .map((row) => `${row.year}:${(row.inflationPct / 100).toFixed(4)}`)
        .join(', ')
      yearlyInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  if (typeof document !== 'undefined') {
    document.addEventListener(INFLATION_ALGORITHM_CHANGE_EVENT, renderSuggestion)
    document.addEventListener(INFLATION_MODEL_CHANGE_EVENT, renderSuggestion)
  }
  renderSuggestion()
  return { renderSuggestion }
}
