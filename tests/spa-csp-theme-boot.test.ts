import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('SPA CSP and theme boot (ADR 0060)', () => {
  const indexHtml = readFileSync(resolve(process.cwd(), 'public/index.html'), 'utf8')
  const themeBoot = readFileSync(resolve(process.cwd(), 'public/theme-boot.js'), 'utf8')

  it('publishes a meta CSP and loads theme boot as an external script', () => {
    expect(indexHtml).toContain('http-equiv="Content-Security-Policy"')
    expect(indexHtml).toContain("script-src 'self'")
    expect(indexHtml).toContain("style-src 'self' 'unsafe-inline'")
    expect(indexHtml).toContain('src="./theme-boot.js"')
    expect(indexHtml).not.toMatch(/<script>\s*\/\* Keep in sync with THEME_PREFERENCE_KEY/)
  })

  it('keeps the FOUC theme boot contract in theme-boot.js', () => {
    expect(themeBoot).toContain("privfina.theme_preference.v1")
    expect(themeBoot).toContain('prefers-color-scheme: dark')
    expect(themeBoot).toContain('document.documentElement.dataset.theme')
  })
})
