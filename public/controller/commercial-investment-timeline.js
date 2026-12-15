/**
 * Commercial investment offering timeline (ROADMAP §6i follow-on).
 * Display-only issue→maturity bars at the top of the commercial investment form.
 * Prefetches published series via the shared market-data loader (ADR 0040 host).
 */
import { MARKET_FAMILIES } from './market-data-loader.js'
import { filterSeriesForPrintedFormedPreference } from './market-data-composer.js'
import { budapestTodayIso } from './market-data-dates.js'
import { THEME_CHANGE_EVENT } from '../theme.js'

/** Fixed visible timeframe (days). Subject to change later — keep as named constant. */
export const VISIBLE_WINDOW_DAYS = 365

export const MS_PER_DAY = 24 * 60 * 60 * 1000

export const VISIBLE_WINDOW_MS = VISIBLE_WINDOW_DAYS * MS_PER_DAY

/** Vertical layout constants (px). */
export const TIMELINE_ROW_HEIGHT = 22
export const TIMELINE_ROW_GAP = 4
export const TIMELINE_FAMILY_GAP = 8
export const TIMELINE_AXIS_HEIGHT = 28
export const TIMELINE_PAD_X = 8
export const TIMELINE_PAD_Y = 8
export const TIMELINE_GUTTER_WIDTH = 44

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * @param {unknown} iso
 * @returns {number|null} UTC midnight ms, or null
 */
export function isoToUtcMs(iso) {
  const text = String(iso || '').trim()
  if (!ISO_DATE_RE.test(text)) {
    return null
  }
  const ms = Date.parse(`${text}T00:00:00.000Z`)
  return Number.isFinite(ms) ? ms : null
}

/**
 * @param {number} ms
 * @returns {string}
 */
export function utcMsToIso(ms) {
  if (!Number.isFinite(ms)) {
    return ''
  }
  return new Date(ms).toISOString().slice(0, 10)
}

/**
 * Half-open intersection: bar overlaps [windowStartMs, windowEndMs).
 * @param {{ startMs: number, endMs: number }} bar
 * @param {number} windowStartMs
 * @param {number} windowEndMs
 */
export function barIntersectsWindow(bar, windowStartMs, windowEndMs) {
  if (!bar || !Number.isFinite(bar.startMs) || !Number.isFinite(bar.endMs)) {
    return false
  }
  if (!Number.isFinite(windowStartMs) || !Number.isFinite(windowEndMs)) {
    return false
  }
  if (bar.endMs <= bar.startMs) {
    return false
  }
  return bar.startMs < windowEndMs && bar.endMs > windowStartMs
}

/**
 * @param {ReadonlyArray<{ startMs: number, endMs: number }>} bars
 * @param {number} windowStartMs
 * @param {number} [windowMs]
 */
export function filterVisibleBars(bars, windowStartMs, windowMs = VISIBLE_WINDOW_MS) {
  const list = Array.isArray(bars) ? bars : []
  const windowEndMs = windowStartMs + windowMs
  return list.filter((bar) => barIntersectsWindow(bar, windowStartMs, windowEndMs))
}

/**
 * @param {ReadonlyArray<{ startMs: number, endMs: number }>} bars
 * @returns {{ minMs: number, maxMs: number }|null}
 */
export function computeTimeDomain(bars) {
  const list = Array.isArray(bars) ? bars : []
  let minMs = Infinity
  let maxMs = -Infinity
  for (const bar of list) {
    if (!bar || !Number.isFinite(bar.startMs) || !Number.isFinite(bar.endMs)) continue
    if (bar.endMs <= bar.startMs) continue
    if (bar.startMs < minMs) minMs = bar.startMs
    if (bar.endMs > maxMs) maxMs = bar.endMs
  }
  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs) || maxMs <= minMs) {
    return null
  }
  return { minMs, maxMs }
}

/**
 * Clamp viewport start so [start, start+window) stays inside domain when possible.
 * @param {number} startMs
 * @param {{ minMs: number, maxMs: number }|null} domain
 * @param {number} [windowMs]
 */
export function clampViewportStart(startMs, domain, windowMs = VISIBLE_WINDOW_MS) {
  if (!domain || !Number.isFinite(domain.minMs) || !Number.isFinite(domain.maxMs)) {
    return Number.isFinite(startMs) ? startMs : Date.now()
  }
  const span = domain.maxMs - domain.minMs
  if (span <= windowMs) {
    return domain.minMs
  }
  const maxStart = domain.maxMs - windowMs
  const raw = Number.isFinite(startMs) ? startMs : domain.minMs
  return Math.min(maxStart, Math.max(domain.minMs, raw))
}

/**
 * Build bar models from series-by-family maps.
 * @param {Record<string, ReadonlyArray<object>>|Map<string, ReadonlyArray<object>>|null|undefined} seriesByFamily
 * @param {{
 *   hidePrintedFormed?: boolean,
 *   mode?: 'all'|'selected',
 *   selectedFamily?: string|null,
 *   familyOrder?: ReadonlyArray<string>
 * }} [options]
 */
export function buildTimelineBars(seriesByFamily, {
  hidePrintedFormed = true,
  mode = 'all',
  selectedFamily = null,
  familyOrder = MARKET_FAMILIES
} = {}) {
  const order = Array.isArray(familyOrder) && familyOrder.length ? familyOrder : [...MARKET_FAMILIES]
  const getList = (family) => {
    if (!seriesByFamily) return []
    if (seriesByFamily instanceof Map) {
      return seriesByFamily.get(family) || []
    }
    return seriesByFamily[family] || []
  }

  const families =
    mode === 'selected' && selectedFamily
      ? order.filter((family) => family === selectedFamily)
      : [...order]

  /** @type {Array<{
   *   id: string,
   *   family: string,
   *   name: string,
   *   startMs: number,
   *   endMs: number,
   *   issue: string,
   *   mat: string
   * }>} */
  const bars = []

  for (const family of families) {
    const filtered = filterSeriesForPrintedFormedPreference(getList(family), {
      hidePrintedFormed
    })
    for (const series of filtered) {
      if (!series || typeof series !== 'object') continue
      const issue = String(series.issue || '').trim()
      const mat = String(series.mat || '').trim()
      const startMs = isoToUtcMs(issue)
      const endMs = isoToUtcMs(mat)
      if (startMs == null || endMs == null || endMs <= startMs) continue
      const id = String(series.id || '').trim()
      if (!id) continue
      const name = String(series.name || '').trim() || id
      bars.push({ id, family, name, startMs, endMs, issue, mat })
    }
  }

  return bars
}

/**
 * Assign vertical row indices with family grouping + gaps.
 * @param {ReadonlyArray<{ family: string }>} bars
 * @param {ReadonlyArray<string>} [familyOrder]
 * @returns {Array<{ bar: object, rowIndex: number, y: number }>}
 */
export function layoutTimelineRows(bars, familyOrder = MARKET_FAMILIES) {
  const order = Array.isArray(familyOrder) && familyOrder.length ? familyOrder : [...MARKET_FAMILIES]
  const orderIndex = new Map(order.map((family, index) => [family, index]))
  const sorted = [...(Array.isArray(bars) ? bars : [])].sort((a, b) => {
    const fa = orderIndex.has(a.family) ? orderIndex.get(a.family) : 999
    const fb = orderIndex.has(b.family) ? orderIndex.get(b.family) : 999
    if (fa !== fb) return fa - fb
    const nameCmp = String(a.name || '').localeCompare(String(b.name || ''))
    if (nameCmp !== 0) return nameCmp
    return String(a.id || '').localeCompare(String(b.id || ''))
  })

  /** @type {Array<{ bar: object, rowIndex: number, y: number }>} */
  const rows = []
  let rowIndex = 0
  let previousFamily = null
  let y = TIMELINE_PAD_Y

  for (const bar of sorted) {
    if (previousFamily != null && bar.family !== previousFamily) {
      y += TIMELINE_FAMILY_GAP
    }
    rows.push({ bar, rowIndex, y })
    rowIndex += 1
    y += TIMELINE_ROW_HEIGHT + TIMELINE_ROW_GAP
    previousFamily = bar.family
  }

  return rows
}

/**
 * @param {number} rowCount
 * @param {number} [familyGapCount]
 */
export function computeTimelineContentHeight(rowCount, familyGapCount = 0) {
  const rows = Math.max(0, Number(rowCount) || 0)
  const gaps = Math.max(0, Number(familyGapCount) || 0)
  if (rows === 0) {
    return TIMELINE_PAD_Y * 2 + TIMELINE_AXIS_HEIGHT
  }
  const barsHeight =
    rows * TIMELINE_ROW_HEIGHT + Math.max(0, rows - 1) * TIMELINE_ROW_GAP + gaps * TIMELINE_FAMILY_GAP
  return TIMELINE_PAD_Y * 2 + barsHeight + TIMELINE_AXIS_HEIGHT
}

/**
 * Count family boundaries in a laid-out row list (for height).
 * @param {ReadonlyArray<{ bar: { family: string } }>} rows
 */
export function countFamilyGaps(rows) {
  const list = Array.isArray(rows) ? rows : []
  let gaps = 0
  let previous = null
  for (const row of list) {
    const family = row?.bar?.family
    if (previous != null && family !== previous) {
      gaps += 1
    }
    previous = family
  }
  return gaps
}

function readFamilyColor(family) {
  if (typeof document === 'undefined' || !document.documentElement) {
    return '#2563eb'
  }
  const styles = getComputedStyle(document.documentElement)
  const token = styles.getPropertyValue(`--ci-family-${family}`).trim()
  return token || styles.getPropertyValue('--chart-series').trim() || '#2563eb'
}

/**
 * Readable label fill for a solid bar color (light text on dark fills, dark on light).
 * @param {string} color
 * @returns {string}
 */
export function contrastingLabelFill(color) {
  const text = String(color || '').trim()
  const hexMatch = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (!hexMatch) {
    return '#ffffff'
  }
  let hex = hexMatch[1]
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((ch) => ch + ch)
      .join('')
  }
  const r = Number.parseInt(hex.slice(0, 2), 16) / 255
  const g = Number.parseInt(hex.slice(2, 4), 16) / 255
  const b = Number.parseInt(hex.slice(4, 6), 16) / 255
  const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
  return luminance > 0.45 ? '#0f1724' : '#ffffff'
}

/**
 * Axis tick label. Include year on the first tick and whenever the year changes.
 * @param {string} iso
 * @param {{ includeYear?: boolean }} [options]
 */
export function formatAxisDate(iso, { includeYear = false } = {}) {
  const text = String(iso || '').trim()
  if (!ISO_DATE_RE.test(text)) return text
  const [year, month, day] = text.split('-')
  return includeYear ? `${year}-${month}-${day}` : `${month}-${day}`
}

/**
 * True when the cache has at least one dated series (ignores mode/printed-formed filters).
 * Used so soft-hide does not trap the Selected product only toggle.
 * @param {Map<string, ReadonlyArray<object>>|Record<string, ReadonlyArray<object>>|null|undefined} seriesByFamily
 * @param {ReadonlyArray<string>} [familyOrder]
 */
export function hasAnyDatedSeries(seriesByFamily, familyOrder = MARKET_FAMILIES) {
  return (
    buildTimelineBars(seriesByFamily, {
      hidePrintedFormed: false,
      mode: 'all',
      familyOrder
    }).length > 0
  )
}

/**
 * @param {{
 *   wrap?: HTMLElement|null,
 *   host?: HTMLElement|null,
 *   selectedOnlyInput?: HTMLInputElement|null,
 *   loader?: { loadFamily: (family: string) => Promise<{ series?: object[] }> }|null,
 *   getSelectedFamily?: () => string,
 *   getHidePrintedFormed?: () => boolean,
 *   familyOrder?: ReadonlyArray<string>
 * }} [options]
 */
export function createCommercialInvestmentTimelineController({
  wrap = typeof document !== 'undefined'
    ? document.getElementById('commercial-investment-timeline-wrap')
    : null,
  host = typeof document !== 'undefined'
    ? document.getElementById('commercial-investment-timeline')
    : null,
  selectedOnlyInput = typeof document !== 'undefined'
    ? document.getElementById('commercial-investment-timeline-selected-only')
    : null,
  loader = null,
  getSelectedFamily = () => 'dkj',
  getHidePrintedFormed = () => true,
  familyOrder = MARKET_FAMILIES
} = {}) {
  /** @type {Map<string, object[]>} */
  const seriesByFamily = new Map()
  let mode = selectedOnlyInput?.checked ? 'selected' : 'all'
  let viewportStartMs = isoToUtcMs(budapestTodayIso()) ?? Date.now()
  let measuredWidth = 0
  let resizeObserver = null
  let rafId = 0
  let prefetchToken = 0
  let pointerBound = false
  let dragging = false
  let dragPointerId = null
  let dragOriginX = 0
  let dragOriginStartMs = 0

  const setVisible = (visible) => {
    if (wrap) {
      wrap.hidden = !visible
    }
  }

  const currentBars = () =>
    buildTimelineBars(seriesByFamily, {
      hidePrintedFormed: Boolean(getHidePrintedFormed()),
      mode,
      selectedFamily: getSelectedFamily(),
      familyOrder
    })

  const paintEmptyPlot = (message) => {
    if (!host) return
    const width = Math.max(280, measuredWidth || measure())
    const height = TIMELINE_PAD_Y * 2 + TIMELINE_AXIS_HEIGHT + 24
    host.style.height = `${height}px`
    host.innerHTML = `<svg class="ci-timeline-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">
  <rect class="ci-timeline-bg" x="0" y="0" width="${width}" height="${height}"></rect>
  <text class="ci-timeline-empty" x="${width / 2}" y="${height / 2}" text-anchor="middle" dominant-baseline="middle">${escapeXml(message)}</text>
</svg>`
  }

  const paint = () => {
    if (!host) {
      return
    }

    const catalogHasBars = hasAnyDatedSeries(seriesByFamily, familyOrder)
    if (!catalogHasBars) {
      host.innerHTML = ''
      host.style.height = ''
      setVisible(false)
      return
    }

    // Keep toolbar visible when emptiness is filter/mode-induced (Selected product only trap).
    setVisible(true)
    const bars = currentBars()
    const domain = computeTimeDomain(bars)
    if (!domain || bars.length === 0) {
      paintEmptyPlot('No offerings in this view')
      return
    }

    viewportStartMs = clampViewportStart(viewportStartMs, domain)
    const visible = filterVisibleBars(bars, viewportStartMs)
    const rows = layoutTimelineRows(visible, familyOrder)
    if (rows.length === 0) {
      paintEmptyPlot('No offerings in the visible year')
      return
    }
    const familyGaps = countFamilyGaps(rows)
    const contentHeight = computeTimelineContentHeight(rows.length, familyGaps)
    const width = Math.max(280, measuredWidth || measure())
    const plotLeft = TIMELINE_PAD_X + TIMELINE_GUTTER_WIDTH
    const plotRight = width - TIMELINE_PAD_X
    const plotWidth = Math.max(40, plotRight - plotLeft)
    const axisY = contentHeight - TIMELINE_AXIS_HEIGHT + 4

    const xForMs = (ms) =>
      plotLeft + ((ms - viewportStartMs) / VISIBLE_WINDOW_MS) * plotWidth

    const familyLabels = []
    let lastFamily = null
    for (const row of rows) {
      if (row.bar.family !== lastFamily) {
        familyLabels.push({
          family: row.bar.family,
          y: row.y + TIMELINE_ROW_HEIGHT / 2
        })
        lastFamily = row.bar.family
      }
    }

    const barRects = rows
      .map(({ bar, y }) => {
        const x0 = Math.max(plotLeft, xForMs(bar.startMs))
        const x1 = Math.min(plotRight, xForMs(bar.endMs))
        const w = Math.max(2, x1 - x0)
        const color = readFamilyColor(bar.family)
        const labelFill = contrastingLabelFill(color)
        const title = `${bar.name} · ${bar.issue} → ${bar.mat}`
        const label =
          w >= 36
            ? `<text class="ci-timeline-bar-label" x="${x0 + 4}" y="${y + TIMELINE_ROW_HEIGHT / 2}" dominant-baseline="middle" fill="${labelFill}">${escapeXml(bar.name)}</text>`
            : ''
        return `<g class="ci-timeline-bar" data-family="${escapeXml(bar.family)}" data-series-id="${escapeXml(bar.id)}">
  <title>${escapeXml(title)}</title>
  <rect x="${x0.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${TIMELINE_ROW_HEIGHT}" rx="3" ry="3" fill="${color}"></rect>
  ${label}
</g>`
      })
      .join('')

    const gutter = familyLabels
      .map(
        (entry) =>
          `<text class="ci-timeline-family-label" x="${TIMELINE_PAD_X}" y="${entry.y}" dominant-baseline="middle">${escapeXml(String(entry.family).toUpperCase())}</text>`
      )
      .join('')

    const tickCount = 5
    const ticks = []
    let previousYear = null
    for (let i = 0; i < tickCount; i += 1) {
      const t = viewportStartMs + (VISIBLE_WINDOW_MS * i) / (tickCount - 1)
      const x = xForMs(t)
      const iso = utcMsToIso(t)
      const year = iso.slice(0, 4)
      const includeYear = i === 0 || year !== previousYear
      previousYear = year
      ticks.push(
        `<line class="ci-timeline-grid" x1="${x.toFixed(1)}" y1="${TIMELINE_PAD_Y}" x2="${x.toFixed(1)}" y2="${axisY - 6}"></line>`,
        `<text class="ci-timeline-axis-label" x="${x.toFixed(1)}" y="${axisY + 12}" text-anchor="middle">${escapeXml(formatAxisDate(iso, { includeYear }))}</text>`
      )
    }

    host.style.height = `${contentHeight}px`
    host.innerHTML = `<svg class="ci-timeline-svg" width="${width}" height="${contentHeight}" viewBox="0 0 ${width} ${contentHeight}" aria-hidden="true">
  <rect class="ci-timeline-bg" x="0" y="0" width="${width}" height="${contentHeight}"></rect>
  ${ticks.join('\n  ')}
  ${gutter}
  ${barRects}
</svg>`
  }

  const measure = () => {
    if (!host || typeof host.getBoundingClientRect !== 'function') {
      measuredWidth = 640
      return measuredWidth
    }
    measuredWidth = Math.max(280, Math.floor(host.getBoundingClientRect().width || 640))
    return measuredWidth
  }

  const schedulePaint = () => {
    if (typeof requestAnimationFrame !== 'function') {
      measure()
      paint()
      return
    }
    if (rafId) return
    rafId = requestAnimationFrame(() => {
      rafId = 0
      measure()
      paint()
    })
  }

  const syncModeFromToggle = () => {
    mode = selectedOnlyInput?.checked ? 'selected' : 'all'
  }

  const refresh = () => {
    syncModeFromToggle()
    schedulePaint()
  }

  const setSeriesForFamily = (family, seriesList) => {
    if (!family) return
    seriesByFamily.set(String(family), Array.isArray(seriesList) ? seriesList : [])
  }

  const prefetchAllFamilies = async () => {
    if (!loader || typeof loader.loadFamily !== 'function') {
      schedulePaint()
      return
    }
    const token = ++prefetchToken
    const results = await Promise.all(
      [...familyOrder].map(async (family) => {
        try {
          const loaded = await loader.loadFamily(family)
          return { family, series: loaded?.series || [] }
        } catch {
          return { family, series: [] }
        }
      })
    )
    if (token !== prefetchToken) {
      return
    }
    for (const entry of results) {
      setSeriesForFamily(entry.family, entry.series)
    }
    const todayMs = isoToUtcMs(budapestTodayIso())
    if (todayMs != null) {
      viewportStartMs = todayMs
    }
    schedulePaint()
  }

  const onPointerDown = (event) => {
    if (!host || event.button != null && event.button !== 0) return
    dragging = true
    dragPointerId = event.pointerId
    dragOriginX = event.clientX
    dragOriginStartMs = viewportStartMs
    try {
      host.setPointerCapture?.(event.pointerId)
    } catch {
      // Ignore capture failures in tests / older hosts.
    }
  }

  const onPointerMove = (event) => {
    if (!dragging || (dragPointerId != null && event.pointerId !== dragPointerId)) {
      return
    }
    const width = Math.max(280, measuredWidth || measure())
    const plotWidth = Math.max(40, width - TIMELINE_PAD_X * 2 - TIMELINE_GUTTER_WIDTH)
    const dx = event.clientX - dragOriginX
    const deltaMs = (-dx / plotWidth) * VISIBLE_WINDOW_MS
    const domain = computeTimeDomain(currentBars())
    viewportStartMs = clampViewportStart(dragOriginStartMs + deltaMs, domain)
    paint()
  }

  const endDrag = (event) => {
    if (!dragging) return
    if (dragPointerId != null && event?.pointerId != null && event.pointerId !== dragPointerId) {
      return
    }
    dragging = false
    dragPointerId = null
    try {
      if (event?.pointerId != null) {
        host?.releasePointerCapture?.(event.pointerId)
      }
    } catch {
      // ignore
    }
  }

  const panByFraction = (fraction) => {
    const domain = computeTimeDomain(currentBars())
    viewportStartMs = clampViewportStart(
      viewportStartMs + fraction * VISIBLE_WINDOW_MS,
      domain
    )
    paint()
  }

  const onWheel = (event) => {
    if (!host) return
    const absX = Math.abs(event.deltaX)
    const absY = Math.abs(event.deltaY)
    // Prefer horizontal; allow Shift+vertical as horizontal pan.
    let deltaPx = 0
    if (absX > absY) {
      deltaPx = event.deltaX
    } else if (event.shiftKey) {
      deltaPx = event.deltaY
    } else {
      return
    }
    event.preventDefault()
    const width = Math.max(280, measuredWidth || measure())
    const plotWidth = Math.max(40, width - TIMELINE_PAD_X * 2 - TIMELINE_GUTTER_WIDTH)
    panByFraction(deltaPx / plotWidth)
  }

  const onKeyDown = (event) => {
    if (!host) return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      panByFraction(-0.15)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      panByFraction(0.15)
    } else if (event.key === 'Home') {
      event.preventDefault()
      const domain = computeTimeDomain(currentBars())
      if (domain) {
        viewportStartMs = domain.minMs
        paint()
      }
    } else if (event.key === 'End') {
      event.preventDefault()
      const domain = computeTimeDomain(currentBars())
      if (domain) {
        viewportStartMs = clampViewportStart(domain.maxMs - VISIBLE_WINDOW_MS, domain)
        paint()
      }
    }
  }

  const bindPointer = () => {
    if (!host || pointerBound) return
    if (!host.hasAttribute('tabindex')) {
      host.setAttribute('tabindex', '0')
    }
    if (!host.getAttribute('role')) {
      host.setAttribute('role', 'group')
    }
    if (!host.getAttribute('aria-label')) {
      host.setAttribute('aria-label', 'Commercial investment offering timeline')
    }
    host.addEventListener('pointerdown', onPointerDown)
    host.addEventListener('pointermove', onPointerMove)
    host.addEventListener('pointerup', endDrag)
    host.addEventListener('pointercancel', endDrag)
    host.addEventListener('wheel', onWheel, { passive: false })
    host.addEventListener('keydown', onKeyDown)
    pointerBound = true
  }

  const unbindPointer = () => {
    if (!host || !pointerBound) return
    host.removeEventListener('pointerdown', onPointerDown)
    host.removeEventListener('pointermove', onPointerMove)
    host.removeEventListener('pointerup', endDrag)
    host.removeEventListener('pointercancel', endDrag)
    host.removeEventListener('wheel', onWheel)
    host.removeEventListener('keydown', onKeyDown)
    pointerBound = false
  }

  if (selectedOnlyInput) {
    selectedOnlyInput.addEventListener('change', () => {
      refresh()
    })
  }

  if (host && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      schedulePaint()
    })
    resizeObserver.observe(host)
  }

  if (typeof document !== 'undefined') {
    document.addEventListener(THEME_CHANGE_EVENT, schedulePaint)
  }

  bindPointer()
  setVisible(false)

  return {
    prefetchAllFamilies,
    refresh,
    setSeriesForFamily,
    setViewportStartMs(ms) {
      viewportStartMs = Number(ms)
      schedulePaint()
    },
    getViewportStartMs: () => viewportStartMs,
    getMode: () => mode,
    /** @internal */
    _getBars: () => currentBars(),
    /** @internal */
    _paint: paint,
    destroy() {
      prefetchToken += 1
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
      if (resizeObserver) {
        resizeObserver.disconnect()
        resizeObserver = null
      }
      unbindPointer()
      if (typeof document !== 'undefined') {
        document.removeEventListener(THEME_CHANGE_EVENT, schedulePaint)
      }
      seriesByFamily.clear()
      if (host) {
        host.innerHTML = ''
        host.style.height = ''
      }
      setVisible(false)
    }
  }
}

function escapeXml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
