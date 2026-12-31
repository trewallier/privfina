import { formatMoneyAmount } from './controller/money-format.js'
import {
  computeAdaptiveXTicks,
  dropOverlappingXTicks,
  computeNiceYTicks,
  estimateTextWidth,
  filterSeriesToViewport,
  isViewportFull,
  seriesTimeDomain,
  yExtentForSeries
} from './controller/chart-viewport.js'

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function formatAxisAmount(value) {
  return formatMoneyAmount(value, { fractionDigits: 2 })
}

function formatAxisPercent(value) {
  if (value == null || value === '') {
    return '—'
  }
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return '—'
  }
  return `${number.toFixed(2)}%`
}

function formatDateLabel(isoDate, { compact = false } = {}) {
  const [year, month, day] = isoDate.split('-').map((value) => Number(value))
  const parsed = new Date(Date.UTC(year, month - 1, day))
  if (compact) {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: '2-digit',
      timeZone: 'UTC'
    }).format(parsed)
  }
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    timeZone: 'UTC'
  }).format(parsed)
}

function formatTimestampLabel(timestamp, { compact = false } = {}) {
  return formatDateLabel(new Date(timestamp).toISOString().slice(0, 10), { compact })
}

function downsampleSeriesForChart(series, maxPoints = 900) {
  if (series.length <= maxPoints || maxPoints < 2) {
    return series
  }

  const sampled = []
  const step = Math.ceil((series.length - 1) / (maxPoints - 1))
  for (let index = 0; index < series.length; index += step) {
    sampled.push(series[index])
  }

  const last = series[series.length - 1]
  if (sampled[sampled.length - 1] !== last) {
    sampled.push(last)
  }

  return sampled
}

/**
 * Re-insert pinned ISO days from `sourceSeries` into a sampled series so solid/dashed
 * joins at observation frontiers stay continuous after downsampling (ADR 0055).
 */
function pinDatesIntoSampledSeries(sampled, sourceSeries, datesToPin) {
  const pins = Array.isArray(datesToPin)
    ? datesToPin.map((date) => String(date || '')).filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    : []
  if (!pins.length || !Array.isArray(sampled) || !Array.isArray(sourceSeries)) {
    return sampled
  }
  const have = new Set(sampled.map((point) => String(point?.date || '')))
  const byDate = new Map()
  for (const point of sourceSeries) {
    const date = String(point?.date || '')
    if (date && !byDate.has(date)) {
      byDate.set(date, point)
    }
  }
  const extra = []
  for (const date of pins) {
    if (have.has(date)) {
      continue
    }
    const point = byDate.get(date)
    if (point) {
      extra.push(point)
      have.add(date)
    }
  }
  if (!extra.length) {
    return sampled
  }
  return [...sampled, ...extra].sort((a, b) => String(a.date).localeCompare(String(b.date)))
}

function readPointValue(point, valueKey = 'cumulativeTotal') {
  if (!point) {
    return null
  }
  const raw = point[valueKey]
  if (raw == null || !Number.isFinite(Number(raw))) {
    return null
  }
  return Number(raw)
}

function buildHoldPath(series, xScale, yScale, valueKey = 'cumulativeTotal') {
  if (!series.length) {
    return ''
  }

  let path = ''
  let drawing = false
  for (const point of series) {
    const value = readPointValue(point, valueKey)
    if (value == null) {
      drawing = false
      continue
    }
    const currentX = xScale(new Date(point.date).getTime())
    const currentY = yScale(value)
    if (!drawing) {
      path += `${path ? ' ' : ''}M ${currentX} ${currentY}`
      drawing = true
    } else {
      path += ` H ${currentX} V ${currentY}`
    }
  }

  return path
}

function buildLinearPath(series, xScale, yScale, valueKey = 'cumulativeTotal') {
  if (!series.length) {
    return ''
  }

  let path = ''
  let drawing = false
  for (const point of series) {
    const value = readPointValue(point, valueKey)
    if (value == null) {
      drawing = false
      continue
    }
    const currentX = xScale(new Date(point.date).getTime())
    const currentY = yScale(value)
    if (!drawing) {
      path += `${path ? ' ' : ''}M ${currentX} ${currentY}`
      drawing = true
    } else {
      path += ` L ${currentX} ${currentY}`
    }
  }

  return path
}

function buildSeriesPath(series, xScale, yScale, valueKey, pathStyle = 'hold') {
  if (pathStyle === 'linear') {
    return buildLinearPath(series, xScale, yScale, valueKey)
  }
  return buildHoldPath(series, xScale, yScale, valueKey)
}

function buildHoldAreaPath(series, xScale, yScale, baselineY, xMin, xMax, valueKey = 'cumulativeTotal') {
  if (!series.length) {
    return ''
  }
  const line = buildHoldPath(series, xScale, yScale, valueKey)
  if (!line) {
    return ''
  }
  const last = series[series.length - 1]
  const lastX = xScale(Math.min(xMax, new Date(last.date).getTime()))
  const firstX = xScale(Math.max(xMin, new Date(series[0].date).getTime()))
  return `${line} L ${lastX} ${baselineY} L ${firstX} ${baselineY} Z`
}

function updateChartCrosshair(container, crosshair, layout) {
  if (!container || !container.querySelector) {
    return
  }
  const lineX = container.querySelector('.chart-crosshair-x')
  const lineY = container.querySelector('.chart-crosshair-y')
  const point = container.querySelector('.chart-crosshair-point')
  const tooltip = container.querySelector('.chart-tooltip')
  if (!lineX || !lineY || !point || !tooltip || !layout) {
    return
  }

  if (!crosshair || !crosshair.date) {
    lineX.setAttribute('visibility', 'hidden')
    lineY.setAttribute('visibility', 'hidden')
    point.setAttribute('visibility', 'hidden')
    tooltip.hidden = true
    tooltip.textContent = ''
    return
  }

  const valueKey = crosshair.valueKey || layout.valueKey || 'cumulativeTotal'
  const formatY = typeof layout.formatY === 'function' ? layout.formatY : formatAxisAmount
  const fromValues =
    crosshair.values &&
    crosshair.values[valueKey] != null &&
    Number.isFinite(Number(crosshair.values[valueKey]))
      ? Number(crosshair.values[valueKey])
      : null
  const yValue =
    fromValues != null
      ? fromValues
      : crosshair[valueKey] != null && Number.isFinite(Number(crosshair[valueKey]))
        ? Number(crosshair[valueKey])
        : Number(crosshair.cumulativeTotal)

  const cx =
    layout.maxTime === layout.minTime
      ? layout.leftPad + layout.plotWidth / 2
      : layout.leftPad +
        ((new Date(crosshair.date).getTime() - layout.minTime) /
          (layout.maxTime - layout.minTime)) *
          layout.plotWidth
  const cy =
    layout.yMax === layout.yMin || !Number.isFinite(yValue)
      ? layout.topPad + layout.plotHeight / 2
      : layout.topPad + ((layout.yMax - yValue) / (layout.yMax - layout.yMin)) * layout.plotHeight

  lineX.setAttribute('x1', String(cx))
  lineX.setAttribute('x2', String(cx))
  lineX.setAttribute('y1', String(layout.topPad))
  lineX.setAttribute('y2', String(layout.plotBottom))
  lineX.setAttribute('visibility', 'visible')

  lineY.setAttribute('x1', String(layout.leftPad))
  lineY.setAttribute('x2', String(layout.plotRight))
  lineY.setAttribute('y1', String(cy))
  lineY.setAttribute('y2', String(cy))
  lineY.setAttribute('visibility', 'visible')

  point.setAttribute('cx', String(cx))
  point.setAttribute('cy', String(cy))
  point.setAttribute('visibility', 'visible')

  // dayDelta stays on money formatting — it is a cash-flow day change, not a Y-axis unit.
  const delta =
    crosshair.dayDelta !== null && crosshair.dayDelta !== undefined
      ? ` · day ${formatAxisAmount(crosshair.dayDelta)}`
      : ''
  const tooltipText =
    typeof crosshair.tooltipText === 'string' && crosshair.tooltipText
      ? crosshair.tooltipText
      : `${formatDateLabel(crosshair.date)} · ${formatY(yValue)}${delta}`
  tooltip.hidden = false
  tooltip.style.left = `${Math.min(layout.width - 12, Math.max(12, cx))}px`
  tooltip.style.top = `${Math.max(8, cy - 36)}px`
  tooltip.textContent = tooltipText
}

function sanitizeCssColor(value, fallback = '#2563eb') {
  const raw = String(value ?? '').trim()
  if (
    /^#[0-9a-fA-F]{3,8}$/.test(raw) ||
    /^rgba?\(\s*[\d.%\s,]+\s*\)$/.test(raw) ||
    /^var\(--[a-zA-Z0-9_-]+\)$/.test(raw)
  ) {
    return raw
  }
  return fallback
}

function readChartThemeColors(root = globalThis.document?.documentElement) {
  // Fallbacks mirror light `:root` `--chart-*` in public/index.html (unit/non-DOM).
  const fallbacks = {
    grid: '#dce4ee',
    axis: '#b0bdce',
    muted: '#5a6a7d',
    series: '#2563eb',
    seriesAlt: '#c2410c',
    seriesPosition: '#0f766e',
    seriesInflation: '#a16207',
    seriesBubor: '#9f1239',
    seriesFill: 'rgba(37, 99, 235, 0.12)',
    crosshair: '#94a3b8',
    zero: '#a8b4c4',
    zeroWarn: '#c0392b',
    pointStroke: '#ffffff'
  }
  if (!root || typeof globalThis.getComputedStyle !== 'function') {
    return fallbacks
  }
  try {
    const styles = globalThis.getComputedStyle(root)
    const read = (name, fallback) => {
      const value = styles.getPropertyValue(name).trim()
      return value || fallback
    }
    return {
      grid: read('--chart-grid', fallbacks.grid),
      axis: read('--chart-axis', fallbacks.axis),
      muted: read('--chart-muted', fallbacks.muted),
      series: read('--chart-series', fallbacks.series),
      seriesAlt: read('--chart-series-alt', fallbacks.seriesAlt),
      seriesPosition: read('--chart-series-position', fallbacks.seriesPosition),
      seriesInflation: read('--chart-series-inflation', fallbacks.seriesInflation),
      seriesBubor: read('--chart-series-bubor', fallbacks.seriesBubor),
      seriesFill: read('--chart-series-fill', fallbacks.seriesFill),
      crosshair: read('--chart-crosshair', fallbacks.crosshair),
      zero: read('--chart-zero', fallbacks.zero),
      zeroWarn: read('--chart-zero-warn', fallbacks.zeroWarn),
      pointStroke: read('--chart-point-stroke', fallbacks.pointStroke)
    }
  } catch {
    return fallbacks
  }
}

function chartLineColorPalette(theme) {
  return [
    theme.series,
    theme.seriesAlt,
    theme.seriesPosition,
    theme.seriesInflation,
    theme.seriesBubor
  ]
}

function resolveChartLines(options, theme) {
  const palette = chartLineColorPalette(theme)
  // Explicit `lines` (including []) wins so callers can hide every series.
  if (Array.isArray(options.lines)) {
    return options.lines.map((line, index) => ({
      key: line.key,
      label: line.label || line.key,
      color: line.color || palette[index] || theme.series,
      ...(line.dashAfterDate ? { dashAfterDate: String(line.dashAfterDate) } : {})
    }))
  }
  return [
    {
      key: options.valueKey || 'cumulativeTotal',
      label: options.title || 'Series',
      color: theme.series
    }
  ]
}

/** Projected overlay segment dash pattern (matches crosshair visual language). */
const SERIES_PROJECTED_DASHARRAY = '4 3'

/**
 * Split a series into observed (date <= frontier) and projected (date >= frontier)
 * windows so hold/linear paths join continuously at the frontier day.
 */
function splitSeriesAtDashFrontier(series, dashAfterDate) {
  if (!dashAfterDate || !Array.isArray(series) || !series.length) {
    return { observed: series, projected: [] }
  }
  const frontier = String(dashAfterDate)
  const observed = []
  const projected = []
  for (const point of series) {
    const date = String(point?.date || '')
    if (!date) {
      continue
    }
    if (date <= frontier) {
      observed.push(point)
    }
    if (date >= frontier) {
      projected.push(point)
    }
  }
  return { observed, projected }
}

function renderChart(series, container, options = {}) {
  const startDate = options.startDate
  const endDate = options.endDate
  const theme = options.themeColors || readChartThemeColors()
  const lines = resolveChartLines(options, theme)
  const valueKeys = lines.map((line) => line.key)
  const primaryKey = valueKeys[0] || 'cumulativeTotal'
  const pathStyle = options.pathStyle === 'linear' ? 'linear' : 'hold'
  const showArea = options.showArea !== undefined ? Boolean(options.showArea) : pathStyle === 'hold'
  const showZeroAxis = options.showZeroAxis !== false
  const includeZero = options.includeZero !== false
  const formatY = typeof options.formatY === 'function' ? options.formatY : formatAxisAmount
  const title = options.title || 'Cumulative total amount'
  const showTitle = options.showTitle !== false
  const ariaLabelPrefix = options.ariaLabel || 'Cumulative cash-flow chart'

  if (!series.length) {
    const rangeMessage = startDate && endDate ? `${startDate} to ${endDate}` : 'the selected date range'
    const message =
      options.emptyMessage ||
      `No cash flows in ${rangeMessage}. Cumulative total remains ${formatAxisAmount(0)}.`
    // Constant HTML shell only; put dynamic text via textContent (CodeQL js/xss-through-dom).
    container.innerHTML = '<div class="empty"></div>'
    container.querySelector('.empty').textContent = message
    return null
  }

  const domain = options.domain || seriesTimeDomain(series)
  const viewport = options.viewport
    ? options.viewport
    : domain
      ? { ...domain }
      : { xMin: 0, xMax: 1 }
  // Filter to the visible window first, then downsample so zoomed views stay dense.
  const visibleRaw = filterSeriesToViewport(series, viewport)
  const frontierDates = lines
    .map((line) => (line.dashAfterDate ? String(line.dashAfterDate) : ''))
    .filter(Boolean)
  const sampledVisible = pinDatesIntoSampledSeries(
    downsampleSeriesForChart(visibleRaw),
    visibleRaw,
    frontierDates
  )
  const fitY = options.fitY !== false
  const width = Math.max(280, Math.floor(options.width || 880))
  const height = Math.max(200, Math.floor(options.height || 300))
  const rightPad = 20
  const topPad = 28
  const bottomPad = 40
  const plotRight = width - rightPad

  const { minTotal, maxTotal } = yExtentForSeries(series, fitY, viewport, {
    valueKeys,
    includeZero
  })
  const yTickValues = computeNiceYTicks(minTotal, maxTotal, 5, { includeZero })
  const yLabelWidths = yTickValues.map((value) => estimateTextWidth(formatY(value), 11))
  const leftPad = Math.max(72, Math.min(128, Math.max(...yLabelWidths, 0) + 16))
  const plotWidth = Math.max(40, plotRight - leftPad)
  const plotBottom = height - bottomPad
  const plotHeight = Math.max(40, plotBottom - topPad)

  const minTime = viewport.xMin
  const maxTime = viewport.xMax
  const yMin = Math.min(minTotal, ...yTickValues)
  const yMax = Math.max(maxTotal, ...yTickValues)

  const xScale = (value) => {
    if (maxTime === minTime) {
      return leftPad + plotWidth / 2
    }
    return leftPad + ((value - minTime) / (maxTime - minTime)) * plotWidth
  }

  const yScale = (value) => {
    if (yMax === yMin) {
      return topPad + plotHeight / 2
    }
    return topPad + ((yMax - value) / (yMax - yMin)) * plotHeight
  }

  const plotSeries = []
  if (sampledVisible.length) {
    const first = sampledVisible[0]
    const firstEdge = { ...first }
    firstEdge.date = new Date(Math.max(minTime, new Date(first.date).getTime()))
      .toISOString()
      .slice(0, 10)
    plotSeries.push(firstEdge)
    for (let index = 1; index < sampledVisible.length; index += 1) {
      plotSeries.push(sampledVisible[index])
    }
    const last = sampledVisible[sampledVisible.length - 1]
    const lastTime = new Date(last.date).getTime()
    if (lastTime < maxTime) {
      plotSeries.push({
        ...last,
        date: new Date(maxTime).toISOString().slice(0, 10)
      })
    }
  }

  const zeroY = yScale(0)
  const areaPath =
    showArea && lines.length === 1
      ? buildHoldAreaPath(plotSeries, xScale, yScale, zeroY, minTime, maxTime, primaryKey)
      : ''
  const lineMarkup = lines
    .map((line) => {
      const stroke = sanitizeCssColor(line.color, theme.series)
      const keyAttr = escapeHtml(line.key)
      const dashAfterDate = line.dashAfterDate ? String(line.dashAfterDate) : ''
      if (!dashAfterDate) {
        const path = buildSeriesPath(plotSeries, xScale, yScale, line.key, pathStyle)
        if (!path) {
          return ''
        }
        return `<path class="series-line" data-series-key="${keyAttr}" d="${path}" fill="none" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round" />`
      }
      const { observed, projected } = splitSeriesAtDashFrontier(plotSeries, dashAfterDate)
      const solidPath = buildSeriesPath(observed, xScale, yScale, line.key, pathStyle)
      const dashedPath = buildSeriesPath(projected, xScale, yScale, line.key, pathStyle)
      const parts = []
      if (solidPath) {
        parts.push(
          `<path class="series-line" data-series-key="${keyAttr}" data-series-segment="observed" d="${solidPath}" fill="none" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round" />`
        )
      }
      if (dashedPath) {
        parts.push(
          `<path class="series-line series-line-projected" data-series-key="${keyAttr}" data-series-segment="projected" d="${dashedPath}" fill="none" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round" stroke-dasharray="${SERIES_PROJECTED_DASHARRAY}" />`
        )
      }
      return parts.join('')
    })
    .join('')

  const yTickMarkup = yTickValues
    .map((value) => {
      const y = yScale(value)
      return `
      <line class="grid-line" x1="${leftPad}" y1="${y}" x2="${plotRight}" y2="${y}" stroke="${theme.grid}" stroke-width="1" />
      <text class="y-tick-label" x="${leftPad - 10}" y="${y + 4}" text-anchor="end" fill="${theme.muted}" font-size="11">${escapeHtml(formatY(value))}</text>
    `
    })
    .join('')

  const spanDays = (maxTime - minTime) / 86400000
  const compactX = width < 520 && spanDays < 120
  const rawXTicks = computeAdaptiveXTicks(minTime, maxTime, plotWidth)
  const labelForTick = (time, index, count, compact) =>
    formatTimestampLabel(time, { compact: compact && index !== 0 && index !== count - 1 })
  const xTickTimes = dropOverlappingXTicks(rawXTicks, {
    xAt: xScale,
    labelWidthAt: (time, index, count) =>
      estimateTextWidth(labelForTick(time, index, count, compactX), 12)
  })
  const xTickMarkup = xTickTimes
    .map((time, index) => {
      const x = xScale(time)
      const anchor = index === 0 ? 'start' : index === xTickTimes.length - 1 ? 'end' : 'middle'
      const label = labelForTick(time, index, xTickTimes.length, compactX)
      return `<text class="x-tick-label" x="${x}" y="${height - 12}" text-anchor="${anchor}" fill="${theme.muted}" font-size="12">${label}</text>`
    })
    .join('')

  const hasZeroCrossing = minTotal < 0 && maxTotal > 0
  const zeroAxisColor = hasZeroCrossing ? theme.zeroWarn : theme.zero
  const zeroAxisMarkup = showZeroAxis
    ? `<line class="zero-axis" x1="${leftPad}" y1="${zeroY}" x2="${plotRight}" y2="${zeroY}" stroke="${zeroAxisColor}" stroke-width="1.5" />`
    : ''
  const areaMarkup =
    showArea && areaPath
      ? `<path class="series-area" d="${areaPath}" fill="${theme.seriesFill}" stroke="none" />`
      : ''
  const showSamplingInSvg =
    options.showSamplingNote !== false &&
    sampledVisible.length < visibleRaw.length &&
    isViewportFull(viewport, domain)
  const samplingNote = showSamplingInSvg
    ? `<text class="chart-sampling-note" x="${plotRight}" y="18" text-anchor="end" fill="${theme.muted}" font-size="11">Showing ${sampledVisible.length.toLocaleString()} of ${visibleRaw.length.toLocaleString()} points</text>`
    : ''

  const ariaRange = `${formatTimestampLabel(minTime)} to ${formatTimestampLabel(maxTime)}`
  const clipId = `chart-plot-clip-${width}x${height}-${primaryKey}`
  container.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="presentation" aria-hidden="true">
      <defs>
        <clipPath id="${clipId}">
          <rect x="${leftPad}" y="${topPad}" width="${plotWidth}" height="${plotHeight}" />
        </clipPath>
      </defs>
      ${
        showTitle
          ? `<text class="chart-title" x="${leftPad}" y="18" fill="${theme.muted}" font-size="12">${escapeHtml(title)}</text>`
          : ''
      }
      ${samplingNote}
      ${yTickMarkup}
      <line x1="${leftPad}" y1="${topPad}" x2="${leftPad}" y2="${plotBottom}" stroke="${theme.axis}" stroke-width="1" />
      <line x1="${leftPad}" y1="${plotBottom}" x2="${plotRight}" y2="${plotBottom}" stroke="${theme.axis}" stroke-width="1" />
      <g data-chart-plot="true" clip-path="url(#${clipId})">
        <rect class="chart-plot-hit" x="${leftPad}" y="${topPad}" width="${plotWidth}" height="${plotHeight}" fill="transparent" />
        ${areaMarkup}
        ${zeroAxisMarkup}
        ${lineMarkup}
        <line class="chart-crosshair-x" x1="${leftPad}" y1="${topPad}" x2="${leftPad}" y2="${plotBottom}" stroke="${theme.crosshair}" stroke-width="1" stroke-dasharray="4 3" visibility="hidden" />
        <line class="chart-crosshair-y" x1="${leftPad}" y1="${topPad}" x2="${plotRight}" y2="${topPad}" stroke="${theme.crosshair}" stroke-width="1" stroke-dasharray="4 3" visibility="hidden" />
        <circle class="chart-crosshair-point" cx="${leftPad}" cy="${topPad}" r="4.5" fill="${theme.series}" stroke="${theme.pointStroke}" stroke-width="2" visibility="hidden" />
      </g>
      ${xTickMarkup}
    </svg>
    <div class="chart-tooltip" hidden></div>
  `
  if (container.setAttribute) {
    container.setAttribute('aria-label', `${ariaLabelPrefix}, visible range ${ariaRange}`)
  }

  const layout = {
    leftPad,
    plotRight,
    topPad,
    plotBottom,
    plotWidth,
    plotHeight,
    width,
    height,
    minTime,
    maxTime,
    yMin,
    yMax,
    valueKey: primaryKey,
    formatY
  }

  if (options.crosshair) {
    updateChartCrosshair(container, options.crosshair, layout)
  }

  return layout
}

export {
  renderChart,
  readChartThemeColors,
  updateChartCrosshair,
  downsampleSeriesForChart,
  formatAxisAmount,
  formatAxisPercent,
  formatDateLabel,
  buildHoldPath,
  buildLinearPath,
  buildHoldAreaPath
}
