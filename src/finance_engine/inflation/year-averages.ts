/**
 * Calendar-year averages of a monthly YoY path (ADR 0063).
 * Used by the SPA when the user applies the global inflation model.
 */

export interface InflationYearAverage {
  year: string
  /** Mean YoY percent across the months present for that year. */
  inflationPct: number
  monthCount: number
}

export function inflationYearAveragesFromMonthly(
  rows: ReadonlyArray<{ ym: string; yoyPct: number }>
): InflationYearAverage[] {
  const buckets = new Map<string, { sum: number; count: number }>()
  for (const row of rows) {
    const year = String(row.ym || '').slice(0, 4)
    if (!/^\d{4}$/.test(year) || !Number.isFinite(row.yoyPct)) {
      continue
    }
    const bucket = buckets.get(year) ?? { sum: 0, count: 0 }
    bucket.sum += row.yoyPct
    bucket.count += 1
    buckets.set(year, bucket)
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, bucket]) => ({
      year,
      inflationPct: bucket.sum / bucket.count,
      monthCount: bucket.count
    }))
}
