/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it, vi } from 'vitest'
import {
  bindChartSeriesLegend,
  renderChartSeriesLegend,
  toggleSeriesVisibility
} from '../public/controller/chart-series-legend.js'
import {
  CHART_SERIES_TOTAL_ID,
  DEFAULT_VIZ_CHART_SERIES
} from '../public/controller/chart-series.js'

describe('chart series legend', () => {
  it('toggles visibility entries', () => {
    const next = toggleSeriesVisibility({ [CHART_SERIES_TOTAL_ID]: true }, CHART_SERIES_TOTAL_ID)
    expect(next[CHART_SERIES_TOTAL_ID]).toBe(false)
    expect(toggleSeriesVisibility(next, CHART_SERIES_TOTAL_ID)[CHART_SERIES_TOTAL_ID]).toBe(true)
  })

  it('renders eye toggles for registered series', () => {
    const container = document.createElement('ul')
    renderChartSeriesLegend(container, {
      seriesDefs: DEFAULT_VIZ_CHART_SERIES,
      visibility: { [CHART_SERIES_TOTAL_ID]: true },
      themeColors: { series: '#2563eb' }
    })
    const button = container.querySelector(
      `.chart-series-visibility[data-series-id="${CHART_SERIES_TOTAL_ID}"]`
    )
    expect(button).toBeTruthy()
    expect(button?.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('.chart-series-legend-swatch')).toBeTruthy()
  })

  it('binds toggle clicks and reports series ids', () => {
    const container = document.createElement('ul')
    renderChartSeriesLegend(container, {
      seriesDefs: DEFAULT_VIZ_CHART_SERIES,
      visibility: { [CHART_SERIES_TOTAL_ID]: true },
      themeColors: { series: '#2563eb' }
    })
    const onToggle = vi.fn()
    const unbind = bindChartSeriesLegend(container, onToggle)
    const button = container.querySelector(
      `.chart-series-visibility[data-series-id="${CHART_SERIES_TOTAL_ID}"]`
    ) as HTMLButtonElement
    button.click()
    expect(onToggle).toHaveBeenCalledWith(CHART_SERIES_TOTAL_ID)
    unbind()
  })
})
