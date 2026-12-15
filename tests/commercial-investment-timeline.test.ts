import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  VISIBLE_WINDOW_DAYS,
  VISIBLE_WINDOW_MS,
  MS_PER_DAY,
  barIntersectsWindow,
  buildTimelineBars,
  clampViewportStart,
  computeTimeDomain,
  computeTimelineContentHeight,
  contrastingLabelFill,
  countFamilyGaps,
  filterVisibleBars,
  formatAxisDate,
  hasAnyDatedSeries,
  isoToUtcMs,
  layoutTimelineRows,
  utcMsToIso
} from '../public/controller/commercial-investment-timeline.js'

const here = dirname(fileURLToPath(import.meta.url))

describe('commercial investment timeline constants', () => {
  it('exposes a fixed 1-year visible window', () => {
    expect(VISIBLE_WINDOW_DAYS).toBe(365)
    expect(VISIBLE_WINDOW_MS).toBe(365 * MS_PER_DAY)
  })
})

describe('iso date helpers', () => {
  it('parses and formats UTC ISO dates', () => {
    expect(isoToUtcMs('2026-01-15')).toBe(Date.parse('2026-01-15T00:00:00.000Z'))
    expect(isoToUtcMs('bad')).toBeNull()
    expect(utcMsToIso(Date.parse('2026-06-01T00:00:00.000Z'))).toBe('2026-06-01')
  })
})

describe('barIntersectsWindow / filterVisibleBars', () => {
  const bar = {
    startMs: isoToUtcMs('2026-01-01')!,
    endMs: isoToUtcMs('2027-01-01')!
  }
  const windowStart = isoToUtcMs('2026-06-01')!
  const windowEnd = windowStart + VISIBLE_WINDOW_MS

  it('detects half-open intersection', () => {
    expect(barIntersectsWindow(bar, windowStart, windowEnd)).toBe(true)
    expect(
      barIntersectsWindow(
        { startMs: isoToUtcMs('2025-01-01')!, endMs: isoToUtcMs('2025-06-01')! },
        windowStart,
        windowEnd
      )
    ).toBe(false)
    expect(
      barIntersectsWindow(
        { startMs: isoToUtcMs('2028-01-01')!, endMs: isoToUtcMs('2029-01-01')! },
        windowStart,
        windowEnd
      )
    ).toBe(false)
  })

  it('filters to intersecting bars only', () => {
    const bars = [
      bar,
      {
        startMs: isoToUtcMs('2024-01-01')!,
        endMs: isoToUtcMs('2024-06-01')!
      },
      {
        startMs: isoToUtcMs('2026-07-01')!,
        endMs: isoToUtcMs('2028-07-01')!
      }
    ]
    const visible = filterVisibleBars(bars, windowStart)
    expect(visible).toHaveLength(2)
    expect(visible.map((entry) => entry.startMs)).toEqual([
      bars[0].startMs,
      bars[2].startMs
    ])
  })
})

describe('buildTimelineBars', () => {
  const seriesByFamily = {
    dkj: [
      { id: 'D261223', name: 'D261223', issue: '2026-06-01', mat: '2026-12-23' },
      { id: 'bad', name: 'bad', issue: null, mat: '2026-12-01' }
    ],
    pmap: [
      { id: '2030/I', name: '2030/I', issue: '2025-01-01', mat: '2030-01-01' },
      { id: 'N261115', name: 'N2611/15', issue: '2026-01-01', mat: '2026-11-15' }
    ],
    bmap: []
  }

  it('skips undated rows and uses short name', () => {
    const bars = buildTimelineBars(seriesByFamily, {
      hidePrintedFormed: false,
      mode: 'all'
    })
    expect(bars.map((bar) => bar.id)).toEqual(['D261223', '2030/I', 'N261115'])
    expect(bars[0].name).toBe('D261223')
    expect(bars[0].family).toBe('dkj')
  })

  it('respects hide printed formed', () => {
    const bars = buildTimelineBars(seriesByFamily, {
      hidePrintedFormed: true,
      mode: 'all'
    })
    expect(bars.map((bar) => bar.id)).toEqual(['D261223', '2030/I'])
  })

  it('filters to selected family when mode is selected', () => {
    const bars = buildTimelineBars(seriesByFamily, {
      hidePrintedFormed: false,
      mode: 'selected',
      selectedFamily: 'pmap'
    })
    expect(bars.every((bar) => bar.family === 'pmap')).toBe(true)
    expect(bars).toHaveLength(2)
  })
})

describe('computeTimeDomain / clampViewportStart', () => {
  it('computes domain and clamps a 1y window', () => {
    const bars = buildTimelineBars(
      {
        dkj: [{ id: 'a', name: 'a', issue: '2020-01-01', mat: '2030-01-01' }]
      },
      { hidePrintedFormed: false }
    )
    const domain = computeTimeDomain(bars)
    expect(domain?.minMs).toBe(isoToUtcMs('2020-01-01'))
    expect(domain?.maxMs).toBe(isoToUtcMs('2030-01-01'))

    const early = clampViewportStart(isoToUtcMs('2010-01-01')!, domain)
    expect(early).toBe(domain!.minMs)

    const late = clampViewportStart(isoToUtcMs('2029-12-01')!, domain)
    expect(late).toBe(domain!.maxMs - VISIBLE_WINDOW_MS)
  })

  it('returns domain min when span is shorter than the window', () => {
    const bars = [
      {
        startMs: isoToUtcMs('2026-01-01')!,
        endMs: isoToUtcMs('2026-06-01')!
      }
    ]
    const domain = computeTimeDomain(bars)
    expect(clampViewportStart(isoToUtcMs('2026-03-01')!, domain)).toBe(domain!.minMs)
  })
})

describe('formatAxisDate / contrastingLabelFill / hasAnyDatedSeries', () => {
  it('includes year when requested', () => {
    expect(formatAxisDate('2026-12-15')).toBe('12-15')
    expect(formatAxisDate('2026-12-15', { includeYear: true })).toBe('2026-12-15')
  })

  it('picks dark label fill on light family colors', () => {
    expect(contrastingLabelFill('#fbbf24')).toBe('#0f1724')
    expect(contrastingLabelFill('#2563eb')).toBe('#ffffff')
  })

  it('detects dated catalog series independent of selected-only mode', () => {
    const seriesByFamily = {
      dkj: [{ id: 'D261223', name: 'D261223', issue: '2026-06-01', mat: '2026-12-23' }],
      pmap: []
    }
    expect(hasAnyDatedSeries(seriesByFamily)).toBe(true)
    expect(
      buildTimelineBars(seriesByFamily, {
        mode: 'selected',
        selectedFamily: 'pmap',
        hidePrintedFormed: false
      })
    ).toHaveLength(0)
  })
})

describe('layoutTimelineRows / height', () => {
  it('groups by family order and inserts family gaps', () => {
    const bars = [
      {
        id: 'p1',
        family: 'pmap',
        name: 'B',
        startMs: 1,
        endMs: 2,
        issue: '2026-01-01',
        mat: '2027-01-01'
      },
      {
        id: 'd1',
        family: 'dkj',
        name: 'A',
        startMs: 1,
        endMs: 2,
        issue: '2026-01-01',
        mat: '2027-01-01'
      },
      {
        id: 'd2',
        family: 'dkj',
        name: 'C',
        startMs: 1,
        endMs: 2,
        issue: '2026-01-01',
        mat: '2027-01-01'
      }
    ]
    const rows = layoutTimelineRows(bars, ['dkj', 'pmap'])
    expect(rows.map((row) => row.bar.id)).toEqual(['d1', 'd2', 'p1'])
    expect(countFamilyGaps(rows)).toBe(1)
    const height = computeTimelineContentHeight(rows.length, 1)
    expect(height).toBeGreaterThan(computeTimelineContentHeight(rows.length, 0))
  })
})

describe('commercial investment timeline UI contract', () => {
  it('mounts timeline markup and host wiring', () => {
    const indexHtml = readFileSync(join(here, '../public/index.html'), 'utf8')
    const hostSource = readFileSync(
      join(here, '../public/controller/commercial-investment-composer-host.js'),
      'utf8'
    )
    const timelineSource = readFileSync(
      join(here, '../public/controller/commercial-investment-timeline.js'),
      'utf8'
    )

    expect(indexHtml).toContain('id="commercial-investment-timeline-wrap"')
    expect(indexHtml).toContain('id="commercial-investment-timeline"')
    expect(indexHtml).toContain('id="commercial-investment-timeline-selected-only"')
    expect(indexHtml).toContain('--ci-family-dkj')
    expect(indexHtml).toContain('role="group"')
    expect(indexHtml).not.toMatch(
      /id="commercial-investment-timeline"[\s\S]{0,200}role="img"/
    )
    expect(indexHtml.indexOf('commercial-investment-timeline-wrap')).toBeLessThan(
      indexHtml.indexOf('id="commercial-investment-product"')
    )

    expect(hostSource).toContain("from './commercial-investment-timeline.js'")
    expect(hostSource).toContain('createCommercialInvestmentTimelineController')
    expect(hostSource).toContain('prefetchAllFamilies')
    expect(hostSource).toContain('setSeriesForFamily')
    expect(hostSource).toContain('offeringTimeline.refresh()')

    expect(timelineSource).toContain('VISIBLE_WINDOW_DAYS = 365')
    expect(timelineSource).toContain('hasAnyDatedSeries')
    expect(hostSource).toContain('marketPanel.getLoader()')
  })
})
