/**
 * YoY inflation chart under the cumulative cash-flow chart (ADR 0062).
 * Reuses the shared chart renderer. Data comes from published refs only.
 */

import {
  formatAxisPercent,
  readChartThemeColors,
  renderChart
} from '../render.js'
import { createMarketDataLoader } from './market-data-loader.js'
import {
  INFLATION_ALGORITHM_CHANGE_EVENT,
  INFLATION_MODEL_CHANGE_EVENT,
  buildInflationChartModel,
  loadInflationAlgorithm
} from './inflation-model.js'
import { THEME_CHANGE_EVENT } from '../theme.js'

export function createInflationForecastChart({
  host = typeof document !== 'undefined'
    ? document.getElementById('inflation-forecast-chart')
    : null,
  statusNode = typeof document !== 'undefined'
    ? document.getElementById('inflation-forecast-status')
    : null,
  loader = createMarketDataLoader()
} = {}) {
  let model = null

  const setStatus = (text) => {
    if (statusNode) {
      statusNode.textContent = text
    }
  }

  const paint = () => {
    if (!host) {
      return
    }
    if (!model || !model.series.length) {
      host.innerHTML = '<div class="empty"></div>'
      const empty = host.querySelector('.empty')
      if (empty) {
        empty.textContent = 'Published inflation refs are unavailable.'
      }
      return
    }
    const theme = readChartThemeColors()
    const width = Math.max(280, Math.floor(host.getBoundingClientRect?.().width || 640))
    renderChart(model.series, host, {
      width,
      height: 240,
      pathStyle: 'linear',
      showArea: false,
      showZeroAxis: true,
      includeZero: false,
      showSamplingNote: false,
      showTitle: false,
      ariaLabel: 'Inflation year-on-year chart',
      emptyMessage: 'No inflation points in range.',
      formatY: formatAxisPercent,
      themeColors: theme,
      lines: [
        { key: 'kshYoy', label: 'KSH published', color: theme.seriesInflation || theme.series },
        {
          key: 'estimateYoy',
          label: 'Selected estimate',
          color: theme.series,
          dashAfterDate: model.lastObservationYm ? `${model.lastObservationYm}-01` : ''
        },
        { key: 'mnbYoy', label: 'MNB forecast', color: theme.seriesAlt },
        { key: 'mnbLow', label: 'MNB range low', color: theme.seriesBubor || theme.seriesAlt },
        { key: 'mnbHigh', label: 'MNB range high', color: theme.seriesPosition || theme.seriesAlt }
      ]
    })
  }

  const refresh = async () => {
    const algorithm = loadInflationAlgorithm()
    try {
      const [inflationFile, reportFile] = await Promise.all([
        loader.loadInflation(),
        loader.loadMnbInflationReport()
      ])
      model = buildInflationChartModel({ inflationFile, reportFile, algorithm })
      const estimateCount = model.estimate?.points?.length || 0
      setStatus(
        estimateCount
          ? `Model ${algorithm}. Estimate months: ${estimateCount}.`
          : `Model ${algorithm}. Published inflation refs are unavailable.`
      )
    } catch {
      model = null
      setStatus(`Model ${algorithm}. Published inflation refs are unavailable.`)
    }
    paint()
    if (typeof document !== 'undefined') {
      document.dispatchEvent(new CustomEvent(INFLATION_MODEL_CHANGE_EVENT))
    }
    return model
  }

  if (typeof document !== 'undefined') {
    document.addEventListener(INFLATION_ALGORITHM_CHANGE_EVENT, () => {
      void refresh()
    })
    document.addEventListener(THEME_CHANGE_EVENT, () => {
      paint()
    })
  }

  return {
    refresh,
    getModel: () => model
  }
}
