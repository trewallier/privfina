/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'
import { createVizChartHost } from '../public/controller/viz-chart-host.js'
import {
  CHART_SERIES_BUBOR_ID,
  CHART_SERIES_INFLATION_ID,
  CHART_SERIES_POSITION_ID,
  CHART_SERIES_TOTAL_ID
} from '../public/controller/chart-series.js'

function createHostElements() {
  const chart = document.createElement('div')
  chart.id = 'chart'
  Object.defineProperty(chart, 'getBoundingClientRect', {
    value: () => ({ width: 640, height: 300, top: 0, left: 0, right: 640, bottom: 300 })
  })
  const toolbar = document.createElement('div')
  toolbar.innerHTML =
    '<button type="button" data-chart-action="fit-y" aria-pressed="true">Fit Y</button>'
  const statusNode = document.createElement('span')
  const legend = document.createElement('ul')
  return { chart, toolbar, statusNode, legend }
}

describe('viz chart host', () => {
  it('renders the legend and plots total and position lines from setSeries', () => {
    const elements = createHostElements()
    const host = createVizChartHost(elements)

    expect(
      elements.legend.querySelector(
        `.chart-series-visibility[data-series-id="${CHART_SERIES_TOTAL_ID}"]`
      )
    ).toBeTruthy()
    expect(
      elements.legend.querySelector(
        `.chart-series-visibility[data-series-id="${CHART_SERIES_POSITION_ID}"]`
      )
    ).toBeTruthy()

    host.setSeries(
      [
        { date: '2024-01-01', cumulativeTotal: 0, positionValue: 0 },
        { date: '2024-06-01', cumulativeTotal: 100, positionValue: 80 }
      ],
      { startDate: '2024-01-01', endDate: '2024-06-01' }
    )
    expect(elements.chart.innerHTML).toContain('data-series-key="cumulativeTotal"')
    expect(elements.chart.innerHTML).toContain('data-series-key="positionValue"')

    host.destroy()
  })

  it('draws dashed projected overlay segment when dashAfterByKey is set', () => {
    const elements = createHostElements()
    const host = createVizChartHost(elements)

    host.setSeries(
      [
        { date: '2024-01-01', cumulativeTotal: 0, positionValue: 0, inflationRebased: 0 },
        { date: '2024-02-01', cumulativeTotal: 50, positionValue: 40, inflationRebased: 48 },
        { date: '2024-06-01', cumulativeTotal: 100, positionValue: 80, inflationRebased: 90 }
      ],
      {
        startDate: '2024-01-01',
        endDate: '2024-06-01',
        dashAfterByKey: { inflationRebased: '2024-02-01' }
      }
    )

    expect(
      elements.legend.querySelector(
        `.chart-series-visibility[data-series-id="${CHART_SERIES_INFLATION_ID}"]`
      )
    ).toBeTruthy()
    expect(elements.chart.innerHTML).toContain('data-series-segment="observed"')
    expect(elements.chart.innerHTML).toContain('data-series-segment="projected"')
    expect(elements.chart.innerHTML).toContain('stroke-dasharray="4 3"')

    host.destroy()
  })

  it('hides inflation/BUBOR eye toggles when overlay paths are empty', () => {
    const elements = createHostElements()
    const host = createVizChartHost(elements)

    expect(
      elements.legend.querySelector(
        `.chart-series-visibility[data-series-id="${CHART_SERIES_INFLATION_ID}"]`
      )
    ).toBeTruthy()

    host.setSeries(
      [
        { date: '2024-01-01', cumulativeTotal: 0, positionValue: 0 },
        { date: '2024-06-01', cumulativeTotal: 100, positionValue: 80 }
      ],
      { startDate: '2024-01-01', endDate: '2024-06-01' }
    )

    expect(
      elements.legend.querySelector(
        `.chart-series-visibility[data-series-id="${CHART_SERIES_TOTAL_ID}"]`
      )
    ).toBeTruthy()
    expect(
      elements.legend.querySelector(
        `.chart-series-visibility[data-series-id="${CHART_SERIES_POSITION_ID}"]`
      )
    ).toBeTruthy()
    expect(
      elements.legend.querySelector(
        `.chart-series-visibility[data-series-id="${CHART_SERIES_INFLATION_ID}"]`
      )
    ).toBeNull()
    expect(
      elements.legend.querySelector(
        `.chart-series-visibility[data-series-id="${CHART_SERIES_BUBOR_ID}"]`
      )
    ).toBeNull()
    expect(elements.chart.innerHTML).not.toContain('data-series-key="inflationRebased"')
    expect(elements.chart.innerHTML).not.toContain('data-series-key="buborRebased"')

    host.destroy()
  })

  it('hides the total series when the eye toggle is clicked', () => {
    const elements = createHostElements()
    const host = createVizChartHost(elements)
    host.setSeries(
      [
        { date: '2024-01-01', cumulativeTotal: 0, positionValue: 0 },
        { date: '2024-06-01', cumulativeTotal: 100, positionValue: 80 }
      ],
      { startDate: '2024-01-01', endDate: '2024-06-01' }
    )

    const button = elements.legend.querySelector(
      `.chart-series-visibility[data-series-id="${CHART_SERIES_TOTAL_ID}"]`
    ) as HTMLButtonElement
    button.click()
    const updated = elements.legend.querySelector(
      `.chart-series-visibility[data-series-id="${CHART_SERIES_TOTAL_ID}"]`
    )
    expect(updated?.getAttribute('aria-pressed')).toBe('false')
    expect(elements.chart.innerHTML).not.toContain('data-series-key="cumulativeTotal"')
    expect(elements.chart.innerHTML).toContain('data-series-key="positionValue"')

    host.destroy()
  })

  it('clearInvalidRange shows the empty message', () => {
    const elements = createHostElements()
    const host = createVizChartHost(elements)
    host.clearInvalidRange({
      startDate: '2024-06-01',
      endDate: '2024-01-01',
      message: 'Select a valid date range.'
    })
    expect(elements.chart.textContent).toContain('Select a valid date range.')
    expect(elements.statusNode.textContent).toBe('')
    host.destroy()
  })

  it('refreshTheme repaints without throwing', () => {
    const elements = createHostElements()
    const host = createVizChartHost(elements)
    expect(() => host.refreshTheme()).not.toThrow()
    host.destroy()
  })
})
