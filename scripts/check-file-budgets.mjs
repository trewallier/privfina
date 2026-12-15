#!/usr/bin/env node
/**
 * File-budget health check (ADR 0056).
 *
 * Soft ceiling: tools/file-budgets.json → maxLines (default 1000).
 * Hard-after-grace: fail on regressions only — non-allowlisted files over
 * maxLines, allowlisted files over their pinned ceiling, stale allowlist
 * entries, or allowlisted files that have fallen under maxLines (must remove).
 */
import { readFileSync, appendFileSync, globSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const defaultConfigPath = path.join(repoRoot, 'tools', 'file-budgets.json')

function resolveConfigPath() {
  const override = process.env.FILE_BUDGETS_CONFIG
  return override ? path.resolve(override) : defaultConfigPath
}

function loadConfig(configPath = resolveConfigPath()) {
  const raw = JSON.parse(readFileSync(configPath, 'utf8'))
  const maxLines = Number(raw.maxLines)
  if (!Number.isFinite(maxLines) || maxLines < 1) {
    throw new Error(`Invalid maxLines in ${configPath}`)
  }
  return {
    maxLines,
    include: Array.isArray(raw.include) ? raw.include : [],
    exclude: Array.isArray(raw.exclude) ? raw.exclude : [],
    allowlist: normalizeAllowlist(
      raw.allowlist && typeof raw.allowlist === 'object' ? raw.allowlist : {},
      maxLines
    )
  }
}

function toPosix(p) {
  return p.split(path.sep).join('/')
}

/** Pins must be finite numbers ≥ maxLines (otherwise health score / caps become NaN). */
function normalizeAllowlist(rawAllowlist, maxLines) {
  const out = {}
  for (const [rawPath, rawPin] of Object.entries(rawAllowlist)) {
    const rel = toPosix(rawPath)
    const pin = Number(rawPin)
    if (!Number.isFinite(pin)) {
      throw new Error(
        `Invalid allowlist pin for ${rel}: ${JSON.stringify(rawPin)} (must be a finite number ≥ maxLines ${maxLines})`
      )
    }
    if (pin < maxLines) {
      throw new Error(
        `Invalid allowlist pin for ${rel}: ${pin} (must be ≥ maxLines ${maxLines})`
      )
    }
    out[rel] = pin
  }
  return out
}

function collectFiles(include, exclude) {
  const found = new Set()
  for (const pattern of include) {
    const matches = globSync(pattern, {
      cwd: repoRoot,
      exclude
    })
    for (const m of matches) {
      const rel = toPosix(m)
      const abs = path.join(repoRoot, rel)
      if (!statSync(abs).isFile()) {
        throw new Error(`file-budgets include matched non-file: ${rel}`)
      }
      found.add(rel)
    }
  }
  return [...found].sort()
}

/** Physical line count matching `wc -l` (number of newline bytes). */
function countLines(relPath) {
  const buf = readFileSync(path.join(repoRoot, relPath))
  let n = 0
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0x0a) n++
  }
  return n
}

function main() {
  const config = loadConfig()
  const files = collectFiles(config.include, config.exclude)
  const allowlist = config.allowlist

  const failures = []
  const rows = []
  let totalExcess = 0
  let underBudget = 0
  let allowlistedDebtFiles = 0
  let allowlistedDebt = 0

  for (const rel of files) {
    const lines = countLines(rel)
    const pinned = allowlist[rel]
    const hasAllow = pinned !== undefined
    const effectiveCap = hasAllow ? pinned : config.maxLines
    const excess = Math.max(0, lines - effectiveCap)
    totalExcess += excess

    let status = 'ok'
    if (hasAllow) {
      allowlistedDebtFiles++
      if (lines <= config.maxLines) {
        status = 'clear-allowlist'
        failures.push(
          `${rel}: ${lines} lines ≤ maxLines ${config.maxLines} — remove from allowlist`
        )
      } else if (lines > pinned) {
        status = 'regression'
        failures.push(
          `${rel}: ${lines} lines exceeds allowlist ceiling ${pinned} (maxLines ${config.maxLines})`
        )
      } else {
        status = 'allowlisted'
        allowlistedDebt += lines - config.maxLines
      }
    } else if (lines > config.maxLines) {
      status = 'over-budget'
      failures.push(
        `${rel}: ${lines} lines exceeds maxLines ${config.maxLines} (not allowlisted)`
      )
    } else {
      underBudget++
    }

    rows.push({ rel, lines, effectiveCap, status })
  }

  for (const rel of Object.keys(allowlist).sort()) {
    if (!files.includes(rel)) {
      failures.push(`${rel}: allowlist entry missing on disk (stale)`)
    }
  }

  const fileCount = Math.max(files.length, 1)
  const healthScore = Math.round(100 * (1 - totalExcess / (fileCount * config.maxLines)))

  const sortedOffenders = [...rows]
    .filter((r) => r.lines > config.maxLines || r.status !== 'ok')
    .sort((a, b) => b.lines - a.lines)

  const summaryLines = [
    `## File budgets (ADR 0056)`,
    '',
    `- **Health score:** ${healthScore}/100`,
    `- **maxLines:** ${config.maxLines}`,
    `- **Files scanned:** ${files.length}`,
    `- **Under budget:** ${underBudget}`,
    `- **Allowlisted debt files:** ${allowlistedDebtFiles}`,
    `- **Allowlisted excess lines (vs maxLines):** ${allowlistedDebt}`,
    `- **Regression excess (vs effective cap):** ${totalExcess}`,
    ''
  ]

  if (sortedOffenders.length) {
    summaryLines.push('| Lines | Cap | Status | File |', '| ---: | ---: | --- | --- |')
    for (const r of sortedOffenders) {
      summaryLines.push(`| ${r.lines} | ${r.effectiveCap} | ${r.status} | \`${r.rel}\` |`)
    }
    summaryLines.push('')
  }

  if (failures.length) {
    summaryLines.push('### Failures', '')
    for (const f of failures) {
      summaryLines.push(`- ${f}`)
    }
    summaryLines.push('')
  } else {
    summaryLines.push('_No budget regressions._', '')
  }

  const report = summaryLines.join('\n')
  console.log(report)

  const stepSummary = process.env.GITHUB_STEP_SUMMARY
  if (stepSummary) {
    appendFileSync(stepSummary, `${report}\n`)
  }

  if (failures.length) {
    console.error(`\nfile-budgets: ${failures.length} failure(s)`)
    process.exit(1)
  }

  console.log('file-budgets: ok')
}

try {
  main()
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
}
