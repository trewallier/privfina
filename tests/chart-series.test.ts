import { describe, expect, it } from 'vitest'
import { renderChart, readChartThemeColors, updateChartCrosshair } from '../public/render.js'
import {
  CHART_SERIES_BUBOR_ID,
  CHART_SERIES_INFLATION_ID,
  CHART_SERIES_POSITION_ID,
  CHART_SERIES_TOTAL_ID,
  DEFAULT_VIZ_CHART_SERIES,
  buildCrosshairTooltip,
  defaultSeriesVisibility,
  filterSeriesDefsWithPresentData,
  filterVisibleLines
} from '../public/controller/chart-series.js'

describe('chart series helpers', () => {
  it('defaults total, position, inflation, and BUBOR visibility to visible', () => {
    expect(defaultSeriesVisibility()).toEqual({
      [CHART_SERIES_TOTAL_ID]: true,
      [CHART_SERIES_POSITION_ID]: true,
      [CHART_SERIES_INFLATION_ID]: true,
      [CHART_SERIES_BUBOR_ID]: true
    })
    expect(DEFAULT_VIZ_CHART_SERIES.map((def) => def.id)).toEqual([
      CHART_SERIES_TOTAL_ID,
      CHART_SERIES_POSITION_ID,
      CHART_SERIES_INFLATION_ID,
      CHART_SERIES_BUBOR_ID
    ])
  })

  it('hides overlay defs that have no finite values while keeping total/position', () => {
    const filtered = filterSeriesDefsWithPresentData(DEFAULT_VIZ_CHART_SERIES, [
      { date: '2026-01-15', cumulativeTotal: 10, positionValue: 8 }
    ])
    expect(filtered.map((def) => def.id)).toEqual([
      CHART_SERIES_TOTAL_ID,
      CHART_SERIES_POSITION_ID
    ])

    const withInflation = filterSeriesDefsWithPresentData(DEFAULT_VIZ_CHART_SERIES, [
      {
        date: '2026-01-15',
        cumulativeTotal: 10,
        positionValue: 8,
        inflationRebased: 9.5
      }
    ])
    expect(withInflation.map((def) => def.id)).toEqual([
      CHART_SERIES_TOTAL_ID,
      CHART_SERIES_POSITION_ID,
      CHART_SERIES_INFLATION_ID
    ])
  })

  it('filters lines by visibility and resolves theme colors', () => {
    const theme = readChartThemeColors()
    const visible = filterVisibleLines(
      DEFAULT_VIZ_CHART_SERIES,
      {
        totalAmount: true,
        positionValue: false,
        inflationRebased: false,
        buborRebased: false
      },
      theme
    )
    expect(visible).toHaveLength(1)
    expect(visible[0]).toMatchObject({
      key: 'cumulativeTotal',
      label: 'Total amount',
      color: theme.series
    })

    const both = filterVisibleLines(
      DEFAULT_VIZ_CHART_SERIES,
      {
        totalAmount: true,
        positionValue: true,
        inflationRebased: false,
        buborRebased: false
      },
      theme
    )
    expect(both).toHaveLength(2)
    expect(both[1].color).toBe(theme.seriesPosition)
  })

  it('builds multi-series crosshair tooltip with total day-delta only', () => {
    const point = { date: '2024-06-01', cumulativeTotal: 1500, positionValue: 900 }
    const previous = { date: '2024-05-01', cumulativeTotal: 1000, positionValue: 800 }
    const crosshair = buildCrosshairTooltip(point, previous, [
      { key: 'cumulativeTotal', label: 'Total amount' },
      { key: 'positionValue', label: 'Position value' }
    ])

    expect(crosshair).toMatchObject({
      date: '2024-06-01',
      dayDelta: 500,
      values: { cumulativeTotal: 1500, positionValue: 900 },
      valueKey: 'cumulativeTotal'
    })
    expect(crosshair?.tooltipText).toContain('Total amount')
    expect(crosshair?.tooltipText).toContain('Position value')
    expect(crosshair?.tooltipText).toContain('day')
  })

  it('omits day-delta when total-amount is not among visible defs', () => {
    const crosshair = buildCrosshairTooltip(
      { date: '2024-06-01', cumulativeTotal: 1500, positionValue: 900 },
      { date: '2024-05-01', cumulativeTotal: 1000, positionValue: 800 },
      [{ key: 'positionValue', label: 'Position value' }]
    )
    expect(crosshair?.dayDelta).toBeNull()
    expect(crosshair?.tooltipText).not.toContain('day')
    expect(crosshair?.valueKey).toBe('positionValue')
  })
})

describe('renderChart multi-line plumbing', () => {
  it('draws only visibility-filtered lines and extents Y to those keys', () => {
    const container = { innerHTML: '', querySelector: () => null, setAttribute: () => {} }
    const theme = readChartThemeColors()
    const series = [
      { date: '2024-01-01', cumulativeTotal: 100, positionValue: 50 },
      { date: '2024-02-01', cumulativeTotal: 200, positionValue: 5000 }
    ]

    renderChart(series, container, {
      width: 640,
      height: 280,
      lines: filterVisibleLines(
        DEFAULT_VIZ_CHART_SERIES,
        {
          totalAmount: true,
          positionValue: false,
          inflationRebased: false,
          buborRebased: false
        },
        theme
      )
    })

    expect(container.innerHTML).toContain('data-series-key="cumulativeTotal"')
    expect(container.innerHTML).not.toContain('data-series-key="positionValue"')
    expect(container.innerHTML).toContain('class="series-area"')
  })

  it('draws no series lines when lines is an explicit empty array', () => {
    const container = { innerHTML: '', querySelector: () => null, setAttribute: () => {} }
    renderChart(
      [
        { date: '2024-01-01', cumulativeTotal: 100 },
        { date: '2024-02-01', cumulativeTotal: 200 }
      ],
      container,
      { width: 640, height: 280, lines: [] }
    )
    expect(container.innerHTML).not.toContain('class="series-line"')
    expect(container.innerHTML).not.toContain('class="series-area"')
    expect(container.innerHTML).toContain('class="grid-line"')
  })

  it('draws multiple series lines without area fill', () => {
    const container = { innerHTML: '', querySelector: () => null, setAttribute: () => {} }
    const theme = readChartThemeColors()
    renderChart(
      [
        { date: '2024-01-01', cumulativeTotal: 100, positionValue: 50 },
        { date: '2024-02-01', cumulativeTotal: 200, positionValue: 80 }
      ],
      container,
      {
        width: 640,
        height: 280,
        lines: [
          { key: 'cumulativeTotal', label: 'Total amount', color: theme.series },
          { key: 'positionValue', label: 'Position value', color: theme.seriesPosition }
        ]
      }
    )

    expect(container.innerHTML).toContain('data-series-key="cumulativeTotal"')
    expect(container.innerHTML).toContain('data-series-key="positionValue"')
    expect(container.innerHTML).not.toContain('class="series-area"')
  })

  it('keeps the dash frontier day after downsampling a long series', () => {
    const container = { innerHTML: '', querySelector: () => null, setAttribute: () => {} }
    const theme = readChartThemeColors()
    const frontier = '2024-06-15'
    const series = []
    for (let day = 1; day <= 1000; day += 1) {
      const date = new Date(Date.UTC(2024, 0, day)).toISOString().slice(0, 10)
      series.push({
        date,
        cumulativeTotal: day,
        inflationRebased: day
      })
    }
    expect(series.some((point) => point.date === frontier)).toBe(true)

    renderChart(series, container, {
      width: 640,
      height: 280,
      lines: [
        {
          key: 'inflationRebased',
          label: 'Inflation-adjusted',
          color: theme.seriesInflation,
          dashAfterDate: frontier
        }
      ]
    })

    expect(container.innerHTML).toContain('data-series-segment="observed"')
    expect(container.innerHTML).toContain('data-series-segment="projected"')
    // Both segments must include the frontier vertex for a continuous join.
    const observedPath = container.innerHTML.match(
      /data-series-segment="observed"[^>]*\sd="([^"]+)"/
    )?.[1]
    const projectedPath = container.innerHTML.match(
      /data-series-segment="projected"[^>]*\sd="([^"]+)"/
    )?.[1]
    expect(observedPath).toBeTruthy()
    expect(projectedPath).toBeTruthy()
    expect(observedPath?.length).toBeGreaterThan(10)
    expect(projectedPath?.length).toBeGreaterThan(10)
  })

  it('splits a series into solid observed and dashed projected segments at dashAfterDate', () => {
    const container = { innerHTML: '', querySelector: () => null, setAttribute: () => {} }
    const theme = readChartThemeColors()
    renderChart(
      [
        { date: '2024-01-01', cumulativeTotal: 100, inflationRebased: 100 },
        { date: '2024-02-01', cumulativeTotal: 110, inflationRebased: 108 },
        { date: '2024-03-01', cumulativeTotal: 120, inflationRebased: 115 },
        { date: '2024-04-01', cumulativeTotal: 130, inflationRebased: 122 }
      ],
      container,
      {
        width: 640,
        height: 280,
        lines: [
          {
            key: 'inflationRebased',
            label: 'Inflation-adjusted',
            color: theme.seriesInflation,
            dashAfterDate: '2024-02-01'
          }
        ]
      }
    )

    expect(container.innerHTML).toContain('data-series-segment="observed"')
    expect(container.innerHTML).toContain('data-series-segment="projected"')
    expect(container.innerHTML).toContain('series-line-projected')
    expect(container.innerHTML).toMatch(
      /data-series-segment="projected"[^>]*stroke-dasharray="4 3"/
    )
    const observedPath = container.innerHTML.match(
      /<path class="series-line"[^>]*data-series-segment="observed"[^>]*>/
    )?.[0]
    expect(observedPath).toBeTruthy()
    expect(observedPath).not.toContain('stroke-dasharray')
  })

  it('uses crosshair tooltipText and values for multi-series tooltips', () => {
    const tooltip = { hidden: true, textContent: '', style: { left: '', top: '' } }
    const lineX = { setAttribute() {} }
    const lineY = { setAttribute() {} }
    const pointEl = { setAttribute() {} }
    const container = {
      querySelector(selector: string) {
        if (selector === '.chart-crosshair-x') return lineX
        if (selector === '.chart-crosshair-y') return lineY
        if (selector === '.chart-crosshair-point') return pointEl
        if (selector === '.chart-tooltip') return tooltip
        return null
      }
    }
    const layout = {
      leftPad: 80,
      plotRight: 620,
      topPad: 28,
      plotBottom: 260,
      plotWidth: 540,
      plotHeight: 232,
      width: 640,
      height: 300,
      minTime: Date.parse('2024-01-01T00:00:00Z'),
      maxTime: Date.parse('2024-12-01T00:00:00Z'),
      yMin: 0,
      yMax: 2000,
      valueKey: 'cumulativeTotal'
    }
    const crosshair = buildCrosshairTooltip(
      { date: '2024-06-01', cumulativeTotal: 1000, positionValue: 400 },
      { date: '2024-05-01', cumulativeTotal: 500, positionValue: 300 },
      [
        { key: 'cumulativeTotal', label: 'Total amount' },
        { key: 'positionValue', label: 'Position value' }
      ]
    )

    updateChartCrosshair(container, crosshair, layout)
    expect(tooltip.hidden).toBe(false)
    expect(tooltip.textContent).toBe(crosshair?.tooltipText)
  })
})
