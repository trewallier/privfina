import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ingestMarketData } from '../tools/market-data/ingest.ts'
import type { AkkEnvelope } from '../tools/market-data/types.ts'

const scriptsDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../tools/market-data/scripts'
)

describe('market-data bash git helpers', () => {
  it('ensure-clone.sh creates orphan and commit-push.sh commits with --no-push', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'privfina-sh-'))
    const clone = path.join(tmp, 'market-data')
    try {
      const ensure = spawnSync('bash', [path.join(scriptsDir, 'ensure-clone.sh')], {
        encoding: 'utf8',
        env: {
          ...process.env,
          MARKET_DATA_PATH: clone,
          MARKET_DATA_BRANCH: 'market-data',
          MARKET_BRANCH_EXISTS: 'false',
          GITHUB_REPOSITORY: 'example/privfina',
          GITHUB_TOKEN: 'test-token-not-for-push',
          MARKET_DATA_BOT_USER_ID: '998877',
          MARKET_DATA_GIT_NAME: 'privfina-market-data[bot]'
        }
      })
      expect(ensure.status, ensure.stderr).toBe(0)
      const identity = spawnSync('git', ['config', '--get', 'user.email'], {
        cwd: clone,
        encoding: 'utf8'
      })
      expect(identity.stdout.trim()).toBe(
        '998877+privfina-market-data[bot]@users.noreply.github.com'
      )
      expect(identity.stdout).not.toContain('github-actions')

      const v2 = path.join(clone, 'data/market/v2')
      await mkdir(v2, { recursive: true })
      await writeFile(
        path.join(v2, 'manifest.json'),
        `${JSON.stringify({ schemaVersion: 2, asOf: '2026-11-02', digests: {} })}\n`,
        'utf8'
      )

      const push = spawnSync('bash', [path.join(scriptsDir, 'commit-push.sh')], {
        encoding: 'utf8',
        env: {
          ...process.env,
          MARKET_DATA_PATH: clone,
          MARKET_DATA_BRANCH: 'market-data',
          MARKET_NO_PUSH: 'true'
        }
      })
      expect(push.status, push.stderr).toBe(0)
      expect(push.stdout).toContain('"committed":true')

      const header = spawnSync(
        'git',
        ['config', '--get', 'http.https://github.com/.extraheader'],
        { cwd: clone, encoding: 'utf8' }
      )
      expect(header.status).not.toBe(0)

      const bad = spawnSync('bash', [path.join(scriptsDir, 'ensure-clone.sh')], {
        encoding: 'utf8',
        env: {
          ...process.env,
          MARKET_DATA_PATH: clone,
          MARKET_BRANCH_EXISTS: 'true',
          GITHUB_REPOSITORY: 'example/privfina'
        }
      })
      // Path already has .git so exists=true path succeeds (identity config only).
      expect(bad.status, bad.stderr).toBe(0)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })

  it('ensure-clone.sh fails closed when exists=true but clone is missing', () => {
    const result = spawnSync('bash', [path.join(scriptsDir, 'ensure-clone.sh')], {
      encoding: 'utf8',
      env: {
        ...process.env,
        MARKET_DATA_PATH: path.join(os.tmpdir(), `missing-clone-${Date.now()}`),
        MARKET_BRANCH_EXISTS: 'true',
        GITHUB_REPOSITORY: 'example/privfina'
      }
    })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toMatch(/\.git is missing/i)
  })

  it('ensure-clone.sh falls back to MARKET_DATA_APP_ID when bot user id is unset', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'privfina-sh-appid-'))
    const clone = path.join(tmp, 'market-data')
    try {
      const ensure = spawnSync('bash', [path.join(scriptsDir, 'ensure-clone.sh')], {
        encoding: 'utf8',
        env: {
          ...process.env,
          MARKET_DATA_PATH: clone,
          MARKET_DATA_BRANCH: 'market-data',
          MARKET_BRANCH_EXISTS: 'false',
          GITHUB_REPOSITORY: 'example/privfina',
          GITHUB_TOKEN: 'test-token-not-for-push',
          MARKET_DATA_APP_ID: '12345',
          MARKET_DATA_GIT_NAME: 'privfina-market-data[bot]'
        }
      })
      expect(ensure.status, ensure.stderr).toBe(0)
      const identity = spawnSync('git', ['config', '--get', 'user.email'], {
        cwd: clone,
        encoding: 'utf8'
      })
      expect(identity.stdout.trim()).toBe(
        '12345+privfina-market-data[bot]@users.noreply.github.com'
      )
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
})

describe('install-poppler.sh', () => {
  const installScript = path.join(scriptsDir, 'install-poppler.sh')
  const productionManifest = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../tools/market-data/poppler.manifest'
  )

  function sha256(filePath: string): string {
    const result = spawnSync('sha256sum', [filePath], { encoding: 'utf8' })
    expect(result.status, result.stderr).toBe(0)
    return result.stdout.trim().split(/\s+/)[0]!
  }

  it('production manifest uses HTTPS URLs and 64-char sha256 digests', async () => {
    const { readFile } = await import('node:fs/promises')
    const text = await readFile(productionManifest, 'utf8')
    const rows = text
      .split('\n')
      .map((line) => line.trimEnd())
      .filter((line) => line && !line.startsWith('#'))
    expect(rows.length).toBeGreaterThanOrEqual(1)
    for (const row of rows) {
      const parts = row.split('\t')
      expect(parts, row).toHaveLength(5)
      const [, , , hash, url] = parts
      expect(hash).toMatch(/^[0-9a-f]{64}$/)
      expect(url).toMatch(/^https:\/\//)
    }
  })

  it('verify-only succeeds for good cache and re-downloads a corrupt cached file once', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'privfina-poppler-'))
    const sourceDir = path.join(tmp, 'source')
    const debDir = path.join(tmp, 'debs')
    const manifestPath = path.join(tmp, 'fixture.manifest')
    try {
      await mkdir(sourceDir, { recursive: true })
      await mkdir(debDir, { recursive: true })
      const fileName = 'fixture.deb'
      const sourceFile = path.join(sourceDir, fileName)
      await writeFile(sourceFile, 'good-poppler-fixture\n', 'utf8')
      const hash = sha256(sourceFile)
      const sourceUrl = `file://${sourceFile}`
      await writeFile(
        manifestPath,
        [
          '# test fixture',
          ['fixture-pkg', '1.0', fileName, hash, sourceUrl].join('\t'),
          ''
        ].join('\n'),
        'utf8'
      )

      const good = spawnSync('bash', [installScript], {
        encoding: 'utf8',
        env: {
          ...process.env,
          POPPLER_MANIFEST: manifestPath,
          POPPLER_DEB_DIR: debDir,
          POPPLER_SKIP_INSTALL: '1',
          POPPLER_ALLOW_FILE_URLS: '1'
        }
      })
      expect(good.status, good.stderr).toBe(0)
      expect(good.stdout).toContain('"skipInstall":true')
      expect(sha256(path.join(debDir, fileName))).toBe(hash)

      await writeFile(path.join(debDir, fileName), 'poisoned-cache\n', 'utf8')
      const recovered = spawnSync('bash', [installScript], {
        encoding: 'utf8',
        env: {
          ...process.env,
          POPPLER_MANIFEST: manifestPath,
          POPPLER_DEB_DIR: debDir,
          POPPLER_SKIP_INSTALL: '1',
          POPPLER_ALLOW_FILE_URLS: '1'
        }
      })
      expect(recovered.status, recovered.stderr).toBe(0)
      expect(recovered.stderr).toMatch(/re-download/i)
      expect(sha256(path.join(debDir, fileName))).toBe(hash)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })

  it('verify-only fails closed when re-download still mismatches', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'privfina-poppler-bad-'))
    const sourceDir = path.join(tmp, 'source')
    const debDir = path.join(tmp, 'debs')
    const manifestPath = path.join(tmp, 'fixture.manifest')
    try {
      await mkdir(sourceDir, { recursive: true })
      await mkdir(debDir, { recursive: true })
      const fileName = 'fixture.deb'
      const sourceFile = path.join(sourceDir, fileName)
      await writeFile(sourceFile, 'source-body\n', 'utf8')
      // Manifest claims a hash that neither cache nor source can satisfy.
      const wrongHash = '0'.repeat(64)
      await writeFile(
        manifestPath,
        ['fixture-pkg', '1.0', fileName, wrongHash, `file://${sourceFile}`].join('\t') +
          '\n',
        'utf8'
      )
      await writeFile(path.join(debDir, fileName), 'stale-cache\n', 'utf8')

      const result = spawnSync('bash', [installScript], {
        encoding: 'utf8',
        env: {
          ...process.env,
          POPPLER_MANIFEST: manifestPath,
          POPPLER_DEB_DIR: debDir,
          POPPLER_SKIP_INSTALL: '1',
          POPPLER_ALLOW_FILE_URLS: '1'
        }
      })
      expect(result.status).not.toBe(0)
      expect(result.stderr).toMatch(/still mismatched|SHA256/i)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
})

describe('recover unpublished market-data artifacts', () => {
  const recoverScript = path.join(scriptsDir, 'recover-unpublished-artifact.sh')
  const applyScript = path.join(scriptsDir, 'apply-recovered-artifact.sh')
  const repoRoot = path.join(scriptsDir, '../../..')
  const fixturesDir = path.join(repoRoot, 'tests/fixtures/market-data')
  const tsxBin = path.join(repoRoot, 'node_modules/.bin/tsx')

  async function writeZip(zipPath: string, generatedAt: string) {
    const stage = await mkdtemp(path.join(os.tmpdir(), 'privfina-art-stage-'))
    const catalog = JSON.parse(
      await readFile(path.join(fixturesDir, 'catalog.json'), 'utf8')
    ) as AkkEnvelope
    const networkRates = JSON.parse(
      await readFile(path.join(fixturesDir, 'network-rates.json'), 'utf8')
    ) as AkkEnvelope
    await ingestMarketData({
      root: stage,
      rawDir: path.join(stage, 'raw'),
      catalog,
      networkRates,
      generatedAt
    })
    const packed = spawnSync('zip', ['-q', '-r', zipPath, '.'], {
      cwd: path.join(stage, 'data/market/v2'),
      encoding: 'utf8'
    })
    await rm(stage, { recursive: true, force: true })
    expect(packed.status, packed.stderr).toBe(0)
  }

  function allowedRun(id: number, event: 'schedule' | 'workflow_dispatch' = 'workflow_dispatch') {
    return {
      id,
      path: '.github/workflows/market-data.yml',
      event,
      head_branch: 'master',
      repository: { full_name: 'example/privfina' }
    }
  }

  it('recovers a newer unpublished artifact and skips an older published one', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'privfina-recover-'))
    try {
      const zipDir = path.join(tmp, 'zips')
      await mkdir(zipDir, { recursive: true })
      await writeZip(path.join(zipDir, '11.zip'), '2026-12-31T18:42:25.320Z')
      await writeZip(path.join(zipDir, '22.zip'), '2026-12-31T21:28:16.261Z')
      const baseline = path.join(tmp, 'baseline-manifest.json')
      await writeFile(
        baseline,
        JSON.stringify({ schemaVersion: 2, generatedAt: '2026-12-31T18:42:25.320Z' })
      )
      const listPath = path.join(tmp, 'artifacts.json')
      await writeFile(
        listPath,
        JSON.stringify({
          artifacts: [
            {
              id: 11,
              expired: false,
              created_at: '2026-12-31T18:43:10Z',
              workflow_run: { id: 100, head_branch: 'master' }
            },
            {
              id: 22,
              expired: false,
              created_at: '2026-12-31T21:29:40Z',
              workflow_run: { id: 200, head_branch: 'master' }
            }
          ]
        })
      )
      const runsPath = path.join(tmp, 'runs.json')
      await writeFile(
        runsPath,
        JSON.stringify({
          '100': allowedRun(100, 'schedule'),
          '200': allowedRun(200)
        })
      )
      const recovered = path.join(tmp, 'recovered')
      const output = path.join(tmp, 'github-output.txt')
      const result = spawnSync('bash', [recoverScript], {
        cwd: repoRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_REPOSITORY: 'example/privfina',
          GITHUB_RUN_ID: '300',
          GITHUB_OUTPUT: output,
          MARKET_ARTIFACTS_JSON: listPath,
          MARKET_ARTIFACT_ZIP_DIR: zipDir,
          MARKET_WORKFLOW_RUNS_JSON: runsPath,
          MARKET_DEFAULT_BRANCH: 'master',
          MARKET_VALIDATE_BIN: tsxBin,
          MARKET_BASELINE_MANIFEST: baseline,
          MARKET_RECOVERED_ROOT: recovered
        }
      })
      expect(result.status, result.stderr).toBe(0)
      const outputs = await readFile(output, 'utf8')
      expect(outputs).toMatch(/found=true/)
      expect(outputs).toMatch(/artifact_id=22/)
      const manifest = JSON.parse(await readFile(path.join(recovered, 'manifest.json'), 'utf8')) as {
        generatedAt: string
      }
      expect(manifest.generatedAt).toBe('2026-12-31T21:28:16.261Z')
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })

  it('ignores a newer market-data-v2 artifact from a non-market-data workflow', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'privfina-recover-skip-'))
    try {
      const zipDir = path.join(tmp, 'zips')
      await mkdir(zipDir, { recursive: true })
      await writeZip(path.join(zipDir, '33.zip'), '2026-12-31T22:00:00.000Z')
      const baseline = path.join(tmp, 'baseline-manifest.json')
      await writeFile(
        baseline,
        JSON.stringify({ schemaVersion: 2, generatedAt: '2026-12-31T18:42:25.320Z' })
      )
      const listPath = path.join(tmp, 'artifacts.json')
      await writeFile(
        listPath,
        JSON.stringify({
          artifacts: [
            {
              id: 33,
              expired: false,
              created_at: '2026-12-31T22:00:10Z',
              workflow_run: { id: 400, head_branch: 'master' }
            }
          ]
        })
      )
      const runsPath = path.join(tmp, 'runs.json')
      await writeFile(
        runsPath,
        JSON.stringify({
          '400': {
            id: 400,
            path: '.github/workflows/ci.yml',
            event: 'pull_request',
            head_branch: 'cursor/example',
            repository: { full_name: 'example/privfina' }
          }
        })
      )
      const recovered = path.join(tmp, 'recovered')
      const output = path.join(tmp, 'github-output.txt')
      const result = spawnSync('bash', [recoverScript], {
        cwd: repoRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_REPOSITORY: 'example/privfina',
          GITHUB_RUN_ID: '500',
          GITHUB_OUTPUT: output,
          MARKET_ARTIFACTS_JSON: listPath,
          MARKET_ARTIFACT_ZIP_DIR: zipDir,
          MARKET_WORKFLOW_RUNS_JSON: runsPath,
          MARKET_DEFAULT_BRANCH: 'master',
          MARKET_VALIDATE_BIN: tsxBin,
          MARKET_BASELINE_MANIFEST: baseline,
          MARKET_RECOVERED_ROOT: recovered
        }
      })
      expect(result.status, result.stderr).toBe(0)
      const outputs = await readFile(output, 'utf8')
      expect(outputs).toMatch(/found=false/)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })

  it('keeps the publish gate open when ingest is unchanged after recovery', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'privfina-publish-'))
    try {
      const recovered = path.join(tmp, 'recovered')
      await mkdir(recovered, { recursive: true })
      await writeFile(
        path.join(recovered, 'manifest.json'),
        JSON.stringify({ generatedAt: '2026-12-31T21:28:16.261Z' })
      )
      const outRoot = path.join(tmp, 'out')
      const output = path.join(tmp, 'github-output.txt')
      const result = spawnSync('bash', [applyScript], {
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_OUTPUT: output,
          MARKET_RECOVER_MODE: 'publish',
          MARKET_RECOVERED: 'true',
          MARKET_INGEST_CHANGED: 'false',
          MARKET_RECOVERED_ROOT: recovered,
          MARKET_OUT_ROOT: outRoot
        }
      })
      expect(result.status, result.stderr).toBe(0)
      const outputs = await import('node:fs/promises').then((fs) => fs.readFile(output, 'utf8'))
      expect(outputs).toMatch(/changed=true/)
      const published = JSON.parse(
        await import('node:fs/promises').then((fs) =>
          fs.readFile(path.join(outRoot, 'data/market/v2/manifest.json'), 'utf8')
        )
      )
      expect(published.generatedAt).toBe('2026-12-31T21:28:16.261Z')
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
})

describe('extract published market-data artifact', () => {
  const extractScript = path.join(scriptsDir, 'extract-published-artifact.sh')
  const repoRoot = path.join(scriptsDir, '../../..')
  const fixturesDir = path.join(repoRoot, 'tests/fixtures/market-data')

  async function writeNamedZip(zipPath: string, generatedAt: string) {
    const stage = await mkdtemp(path.join(os.tmpdir(), 'privfina-extract-stage-'))
    const catalog = JSON.parse(await readFile(path.join(fixturesDir, 'catalog.json'), 'utf8')) as AkkEnvelope
    const networkRates = JSON.parse(
      await readFile(path.join(fixturesDir, 'network-rates.json'), 'utf8')
    ) as AkkEnvelope
    await ingestMarketData({
      root: stage,
      rawDir: path.join(stage, 'raw'),
      catalog,
      networkRates,
      generatedAt
    })
    const packed = spawnSync('zip', ['-q', '-r', zipPath, '.'], {
      cwd: path.join(stage, 'data/market/v2'),
      encoding: 'utf8'
    })
    await rm(stage, { recursive: true, force: true })
    expect(packed.status, packed.stderr).toBe(0)
  }

  it('extracts a skip-decompress zip named artifact into the v2 tree', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'privfina-extract-'))
    try {
      const zipDir = path.join(tmp, 'download')
      await mkdir(zipDir, { recursive: true })
      await writeNamedZip(path.join(zipDir, 'artifact'), '2026-12-31T22:51:25.000Z')
      const extractRoot = path.join(tmp, 'v2')
      const result = spawnSync('bash', [extractScript], {
        encoding: 'utf8',
        env: {
          ...process.env,
          MARKET_ARTIFACT_ZIP_DIR: zipDir,
          MARKET_EXTRACT_ROOT: extractRoot
        }
      })
      expect(result.status, result.stderr).toBe(0)
      const manifest = JSON.parse(await readFile(path.join(extractRoot, 'manifest.json'), 'utf8')) as {
        generatedAt: string
      }
      expect(manifest.generatedAt).toBe('2026-12-31T22:51:25.000Z')
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })

  it('fails closed when the download directory has no artifact file', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'privfina-extract-empty-'))
    try {
      const zipDir = path.join(tmp, 'download')
      await mkdir(zipDir, { recursive: true })
      const result = spawnSync('bash', [extractScript], {
        encoding: 'utf8',
        env: {
          ...process.env,
          MARKET_ARTIFACT_ZIP_DIR: zipDir,
          MARKET_EXTRACT_ROOT: path.join(tmp, 'v2')
        }
      })
      expect(result.status).not.toBe(0)
      expect(result.stderr).toMatch(/exactly one downloaded artifact file/)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
})
