/**
 * Eye-icon series visibility legend for the Visualization Workspace chart (§5g Feature A).
 */

import { renderActionIcon } from '../render.js'

/**
 * Toggle one series id in a session visibility map.
 * @param {Record<string, boolean>} visibility
 * @param {string} seriesId
 * @returns {Record<string, boolean>}
 */
export function toggleSeriesVisibility(visibility, seriesId) {
  const current = visibility || {}
  return {
    ...current,
    [seriesId]: current[seriesId] === false
  }
}

/**
 * Render named-series legend items (swatch + label + eye toggle).
 * @param {HTMLElement | null | undefined} container
 * @param {{
 *   seriesDefs: Array<{ id: string, label: string, colorThemeKey?: string, dashed?: boolean }>,
 *   visibility: Record<string, boolean>,
 *   themeColors: Record<string, string>
 * }} options
 */
export function renderChartSeriesLegend(container, { seriesDefs, visibility, themeColors }) {
  if (!container) {
    return
  }
  const theme = themeColors || {}
  container.replaceChildren()
  for (const def of seriesDefs || []) {
    const visible = visibility?.[def.id] !== false
    const item = document.createElement('li')
    item.className = `chart-series-legend-item${visible ? '' : ' is-hidden'}`
    item.dataset.seriesId = def.id

    const swatch = document.createElement('span')
    swatch.className = `chart-series-legend-swatch${def.dashed ? ' is-dashed' : ''}`
    const swatchColor = theme[def.colorThemeKey || 'series'] || theme.series || ''
    swatch.style.background = def.dashed
      ? `repeating-linear-gradient(90deg, ${swatchColor} 0 6px, transparent 6px 10px)`
      : swatchColor
    swatch.setAttribute('aria-hidden', 'true')

    const label = document.createElement('span')
    label.className = 'chart-series-legend-label'
    label.textContent = def.label

    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = `icon-button chart-series-visibility${visible ? ' is-active' : ''}`
    toggle.dataset.seriesId = def.id
    toggle.setAttribute('aria-pressed', visible ? 'true' : 'false')
    toggle.setAttribute(
      'aria-label',
      visible ? `Hide ${def.label} series` : `Show ${def.label} series`
    )
    toggle.title = visible ? `Hide ${def.label}` : `Show ${def.label}`
    toggle.innerHTML = renderActionIcon('include', visible)

    item.append(swatch, label, toggle)
    container.append(item)
  }
}

/**
 * Bind eye-toggle clicks on a legend container.
 * @param {HTMLElement | null | undefined} container
 * @param {(seriesId: string) => void} onToggle
 * @returns {() => void} unbind
 */
export function bindChartSeriesLegend(container, onToggle) {
  if (!container || typeof onToggle !== 'function') {
    return () => {}
  }
  const onClick = (event) => {
    const button = event.target?.closest?.('[data-series-id].chart-series-visibility')
    if (!button) {
      return
    }
    const seriesId = button.dataset.seriesId
    if (!seriesId) {
      return
    }
    onToggle(seriesId)
  }
  container.addEventListener('click', onClick)
  return () => container.removeEventListener('click', onClick)
}
