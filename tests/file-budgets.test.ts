import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const scriptPath = path.resolve(process.cwd(), 'scripts/check-file-budgets.mjs')

function runBudgetCheck(config: unknown) {
  const dir = mkdtempSync(path.join(tmpdir(), 'file-budgets-'))
  const configPath = path.join(dir, 'file-budgets.json')
  writeFileSync(configPath, JSON.stringify(config, null, 2))
  const result = spawnSync(process.execPath, [scriptPath], {
    encoding: 'utf8',
    env: { ...process.env, FILE_BUDGETS_CONFIG: configPath },
    cwd: process.cwd()
  })
  rmSync(dir, { recursive: true, force: true })
  return result
}

describe('check-file-budgets allowlist pins', () => {
  it('rejects non-finite allowlist pins instead of reporting NaN health', () => {
    const result = runBudgetCheck({
      maxLines: 1000,
      include: ['scripts/check-file-budgets.mjs'],
      exclude: [],
      allowlist: {
        'scripts/check-file-budgets.mjs': 'oops'
      }
    })
    expect(result.status).not.toBe(0)
    expect(`${result.stdout}${result.stderr}`).toMatch(/Invalid allowlist pin/)
    expect(`${result.stdout}${result.stderr}`).not.toMatch(/Health score:\s*NaN/)
  })

  it('rejects allowlist pins below maxLines', () => {
    const result = runBudgetCheck({
      maxLines: 1000,
      include: ['scripts/check-file-budgets.mjs'],
      exclude: [],
      allowlist: {
        'scripts/check-file-budgets.mjs': 500
      }
    })
    expect(result.status).not.toBe(0)
    expect(`${result.stdout}${result.stderr}`).toMatch(/must be ≥ maxLines 1000/)
  })
})
