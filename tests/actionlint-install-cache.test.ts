import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('actionlint install cache (ADR 0060)', () => {
  it('reuses a hash-verified tarball and recovers from a corrupt cache', () => {
    const dest = mkdtempSync(join(tmpdir(), 'actionlint-cache-'))
    const script = resolve(process.cwd(), 'scripts/install-actionlint.sh')
    const env = { ...process.env, ACTIONLINT_DEST_DIR: dest }

    const first = spawnSync('bash', [script], { encoding: 'utf8', env })
    expect(first.status).toBe(0)
    expect(first.stderr).toContain('Downloading')
    const bin = first.stdout.trim()
    expect(bin.startsWith(dest)).toBe(true)

    const second = spawnSync('bash', [script], { encoding: 'utf8', env })
    expect(second.status).toBe(0)
    expect(second.stderr).not.toContain('Downloading')
    expect(second.stdout.trim()).toBe(bin)

    const archive = join(dest, 'actionlint_1.7.12_linux_amd64.tar.gz')
    writeFileSync(archive, 'corrupt')
    const recovered = spawnSync('bash', [script], { encoding: 'utf8', env })
    expect(recovered.status).toBe(0)
    expect(recovered.stderr).toContain('SHA256 mismatch')
    expect(recovered.stderr).toContain('Downloading')
    expect(readFileSync(archive).subarray(0, 2).toString('hex')).toBe('1f8b')
  })
})
