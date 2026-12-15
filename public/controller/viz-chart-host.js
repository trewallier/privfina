/**
 * Visualization Workspace cumulative chart host (§5g Feature A).
 * Owns pan/zoom interaction, named-series lines, and the eye-icon legend.
 */

import {
  readChartThemeColors,
  renderChart,
  updateChartCrosshair
} from '../render.js'
import { createChartInteraction } from './chart-viewport.js'
import {
  DEFAULT_VIZ_CHART_SERIES,
  defaultSeriesVisibility,
  filterSeriesDefsWithPresentData,
  filterVisibleLines
} from './chart-series.js'
import {
  bindChartSeriesLegend,
  renderChartSeriesLegend,
  toggleSeriesVisibility
} from './chart-series-legend.js'

/**
 * @param {{
 *   chart?: HTMLElement | null,
 *   toolbar?: HTMLElement | null,
 *   statusNode?: HTMLElement | null,
 *   legend?: HTMLElement | null,
 *   seriesDefs?: typeof DEFAULT_VIZ_CHART_SERIES
 * }} [options]
 */
export function createVizChartHost({
  chart = typeof document !== 'undefined' ? document.getElementById('chart') : null,
  toolbar = typeof document !== 'undefined' ? document.getElementById('chart-toolbar') : null,
  statusNode = typeof document !== 'undefined'
    ? document.getElementById('chart-view-status')
    : null,
  legend = typeof document !== 'undefined'
    ? document.getElementById('chart-series-legend')
    : null,
  seriesDefs = DEFAULT_VIZ_CHART_SERIES
} = {}) {
  let visibility = defaultSeriesVisibility(seriesDefs)
  /** Active legend/line defs after soft-fail data filtering (overlays without points hidden). */
  let activeSeriesDefs = seriesDefs
  /** @type {Record<string, string>} */
  let dashAfterByKey = {}
  let unbindLegend = () => {}

  const resolveLines = () =>
    filterVisibleLines(activeSeriesDefs, visibility, readChartThemeColors(), dashAfterByKey)

  const paintLegend = () => {
    renderChartSeriesLegend(legend, {
      seriesDefs: activeSeriesDefs,
      visibility,
      themeColors: readChartThemeColors()
    })
  }

  /** @type {ReturnType<typeof createChartInteraction> | null} */
  let interaction = null

  const syncLines = () => {
    if (!interaction) {
      return
    }
    interaction.setLines(resolveLines())
  }

  if (chart) {
    interaction = createChartInteraction({
      host: chart,
      toolbar,
      statusNode,
      render: (state) =>
        renderChart(state.series, chart, {
          startDate: state.startDate,
          endDate: state.endDate,
          viewport: state.viewport,
          domain: state.domain,
          fitY: state.fitY,
          width: state.width,
          height: state.height,
          showSamplingNote: false,
          lines: Array.isArray(state.lines) ? state.lines : resolveLines()
        }),
      updateCrosshair: (host, crosshair, layout) => {
        updateChartCrosshair(host, crosshair, layout)
      }
    })
  }

  unbindLegend = bindChartSeriesLegend(legend, (seriesId) => {
    visibility = toggleSeriesVisibility(visibility, seriesId)
    paintLegend()
    syncLines()
  })

  paintLegend()

  const setEmptyMessage = (message) => {
    if (!chart) {
      return
    }
    chart.innerHTML = '<div class="empty"></div>'
    const empty = chart.querySelector('.empty')
    if (empty) {
      empty.textContent = message
    }
    if (statusNode) {
      statusNode.textContent = ''
    }
  }

  return {
    /**
     * Replace the loaded cumulative series and visible named lines.
     * @param {object[]} series
     * @param {{
     *   startDate?: string,
     *   endDate?: string,
     *   resetViewport?: boolean,
     *   dashAfterByKey?: Record<string, string>
     * }} [meta]
     */
    setSeries(
      series,
      { startDate = '', endDate = '', resetViewport = false, dashAfterByKey: nextDash = null } = {}
    ) {
      dashAfterByKey =
        nextDash && typeof nextDash === 'object' && !Array.isArray(nextDash) ? { ...nextDash } : {}
      activeSeriesDefs = filterSeriesDefsWithPresentData(seriesDefs, series)
      paintLegend()
      const lines = resolveLines()
      if (interaction) {
        interaction.setSeries(series, { startDate, endDate, resetViewport, lines })
        return
      }
      if (chart) {
        renderChart(series, chart, { startDate, endDate, lines })
      }
    },

    /**
     * Clear the series for an invalid picker range and show a message.
     * @param {{ startDate?: string, endDate?: string, message?: string }} [options]
     */
    clearInvalidRange({
      startDate = '',
      endDate = '',
      message = 'Select a valid date range.'
    } = {}) {
      if (interaction) {
        interaction.setSeries([], { startDate, endDate, lines: resolveLines() })
      }
      setEmptyMessage(message)
    },

    /**
     * Show a chart error without changing the loaded series domain.
     * @param {string} message
     */
    showError(message) {
      setEmptyMessage(message)
    },

    /** Refresh legend swatches and line colors after a theme change. */
    refreshTheme() {
      paintLegend()
      syncLines()
    },

    /** Initial + visibility legend paint (idempotent). */
    renderLegend() {
      paintLegend()
    },

    destroy() {
      unbindLegend()
      unbindLegend = () => {}
      if (interaction) {
        interaction.destroy()
        interaction = null
      }
    }
  }
}
