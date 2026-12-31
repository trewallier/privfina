import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('SheetJS CDN pin (ADR 0060)', () => {
  it('keeps the official CDN tarball and lockfile integrity', () => {
    const result = spawnSync(process.execPath, [resolve(process.cwd(), 'scripts/check-xlsx-cdn-pin.mjs')], {
      encoding: 'utf8'
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('cdn.sheetjs.com')
    expect(result.stdout).toContain('sha512-')
  })
})
