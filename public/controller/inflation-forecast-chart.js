/**
 * YoY inflation chart under the cumulative cash-flow chart (ADR 0063).
 * Reuses the shared chart renderer and the Visualization Workspace date range.
 * Data comes from published refs only.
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
import {
  bindChartSeriesLegend,
  renderChartSeriesLegend,
  toggleSeriesVisibility
} from './chart-series-legend.js'
import { THEME_CHANGE_EVENT } from '../theme.js'

const INFLATION_SERIES_DEFS = Object.freeze([
  { id: 'ksh', key: 'kshYoy', label: 'KSH published', colorThemeKey: 'seriesInflation' },
  {
    id: 'estimate',
    key: 'estimateYoy',
    label: 'Selected estimate',
    colorThemeKey: 'series',
    dashed: true
  },
  { id: 'mnb', key: 'mnbYoy', label: 'MNB forecast', colorThemeKey: 'seriesAlt' },
  { id: 'mnb-low', key: 'mnbLow', label: 'MNB range low', colorThemeKey: 'seriesBubor' },
  { id: 'mnb-high', key: 'mnbHigh', label: 'MNB range high', colorThemeKey: 'seriesPosition' }
])

function readWorkspaceRange(
  startInput = typeof document !== 'undefined' ? document.getElementById('range-start') : null,
  endInput = typeof document !== 'undefined' ? document.getElementById('range-end') : null
) {
  return {
    startDate: startInput?.value || '',
    endDate: endInput?.value || ''
  }
}

function seriesHasKey(series, key) {
  return series.some((row) => Number.isFinite(Number(row?.[key])))
}

function rangeDomain(startDate, endDate) {
  const xMin = Date.parse(`${startDate}T00:00:00Z`)
  const xMax = Date.parse(`${endDate}T00:00:00Z`)
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax < xMin) {
    return null
  }
  return { xMin, xMax }
}

function seriesOverlapsRange(series, startDate, endDate) {
  return series.some((row) => row.date >= startDate && row.date <= endDate) ||
    series.some((row) => row.date < startDate)
}

export function createInflationForecastChart({
  host = typeof document !== 'undefined'
    ? document.getElementById('inflation-forecast-chart')
    : null,
  legend = typeof document !== 'undefined'
    ? document.getElementById('inflation-forecast-legend')
    : null,
  statusNode = typeof document !== 'undefined'
    ? document.getElementById('inflation-forecast-status')
    : null,
  loader = createMarketDataLoader()
} = {}) {
  let model = null
  let visibility = Object.fromEntries(INFLATION_SERIES_DEFS.map((def) => [def.id, true]))

  const setStatus = (text) => {
    if (statusNode) {
      statusNode.textContent = text
    }
  }

  const showEmpty = (message) => {
    paintLegend(model?.series || [])
    if (!host) {
      return
    }
    host.innerHTML = '<div class="empty"></div>'
    const empty = host.querySelector('.empty')
    if (empty) {
      empty.textContent = message
    }
  }

  const activeDefs = (series) => {
    const rows = Array.isArray(series) ? series : []
    if (!rows.length) {
      return INFLATION_SERIES_DEFS
    }
    return INFLATION_SERIES_DEFS.filter((def) => seriesHasKey(rows, def.key))
  }

  const paintLegend = (series) => {
    const theme = readChartThemeColors()
    renderChartSeriesLegend(legend, {
      seriesDefs: activeDefs(series).map((def) => ({
        ...def,
        colorThemeKey: theme[def.colorThemeKey] ? def.colorThemeKey : 'series'
      })),
      visibility,
      themeColors: theme
    })
  }

  const paint = () => {
    if (!host) {
      return
    }
    if (!model || !model.series.length) {
      showEmpty('Published inflation refs are unavailable.')
      return
    }
    const { startDate, endDate } = readWorkspaceRange()
    const domain = rangeDomain(startDate, endDate)
    if (!domain) {
      showEmpty('Select a valid date range.')
      return
    }
    if (!seriesOverlapsRange(model.series, startDate, endDate)) {
      showEmpty('No inflation points in range.')
      return
    }
    const theme = readChartThemeColors()
    const width = Math.max(280, Math.floor(host.getBoundingClientRect?.().width || 640))
    const defs = activeDefs(model.series)
    paintLegend(model.series)
    const lines = defs
      .filter((def) => visibility[def.id] !== false)
      .map((def) => ({
        key: def.key,
        label: def.label,
        color: theme[def.colorThemeKey] || theme.series,
        ...(def.key === 'estimateYoy' && model.lastObservationYm
          ? { dashAfterDate: `${model.lastObservationYm}-01` }
          : {})
      }))
    renderChart(model.series, host, {
      width,
      height: 240,
      pathStyle: 'linear',
      showArea: false,
      showZeroAxis: true,
      includeZero: false,
      showSamplingNote: false,
      showTitle: false,
      startDate,
      endDate,
      domain,
      viewport: domain,
      ariaLabel: 'Inflation year-on-year chart',
      emptyMessage: 'No inflation points in range.',
      formatY: formatAxisPercent,
      themeColors: theme,
      lines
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
    bindChartSeriesLegend(legend, (seriesId) => {
      visibility = toggleSeriesVisibility(visibility, seriesId)
      paint()
    })
    document.addEventListener(INFLATION_ALGORITHM_CHANGE_EVENT, () => {
      void refresh()
    })
    document.addEventListener(THEME_CHANGE_EVENT, () => {
      paint()
    })
    const repaintForRange = () => {
      paint()
    }
    document.getElementById('range-start')?.addEventListener('change', repaintForRange)
    document.getElementById('range-end')?.addEventListener('change', repaintForRange)
    document.getElementById('range-start')?.addEventListener('input', repaintForRange)
    document.getElementById('range-end')?.addEventListener('input', repaintForRange)
    document.addEventListener('privfina:chart-range-change', repaintForRange)
    document.addEventListener('click', (event) => {
      if (event.target?.closest?.('[data-range-preset]')) {
        queueMicrotask(repaintForRange)
      }
    })
    if (typeof ResizeObserver === 'function' && host) {
      let lastWidth = 0
      const observer = new ResizeObserver(() => {
        const width = Math.floor(host.getBoundingClientRect?.().width || 0)
        if (width === lastWidth) {
          return
        }
        lastWidth = width
        paint()
      })
      observer.observe(host)
    }
  }

  return {
    refresh,
    paint,
    getModel: () => model
  }
}
