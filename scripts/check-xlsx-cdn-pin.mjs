#!/usr/bin/env node
// Assert SheetJS stays on the official CDN tarball with a lockfile integrity hash (ADR 0060).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))

const declared = pkg.devDependencies?.xlsx
const expectedPrefix = 'https://cdn.sheetjs.com/xlsx-'
if (typeof declared !== 'string' || !declared.startsWith(expectedPrefix) || !declared.endsWith('.tgz')) {
  console.error(`xlsx devDependency must be a cdn.sheetjs.com tarball URL, got: ${declared}`)
  process.exit(1)
}

const locked = lock.packages?.['node_modules/xlsx']
if (!locked || locked.resolved !== declared) {
  console.error(`package-lock.json xlsx resolved URL must match package.json (${declared}), got: ${locked?.resolved}`)
  process.exit(1)
}
if (typeof locked.integrity !== 'string' || !locked.integrity.startsWith('sha512-')) {
  console.error('package-lock.json xlsx entry must include a sha512 integrity hash')
  process.exit(1)
}

console.log(JSON.stringify({ ok: true, xlsx: declared, integrity: locked.integrity }))
