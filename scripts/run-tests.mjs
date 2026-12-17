#!/usr/bin/env node
/** Run every TypeScript or JavaScript test under tests/ on Windows and POSIX alike. */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = path.resolve(import.meta.dirname, '..')
const testsDir = path.join(root, 'tests')
if (!existsSync(testsDir)) {
  console.error('tests directory not found')
  process.exit(1)
}
const files = readdirSync(testsDir)
  .filter(name => /\.test\.(ts|mjs|js)$/.test(name))
  .sort()
  .map(name => path.join('tests', name))

if (files.length === 0) {
  console.error('no test files found')
  process.exit(1)
}

const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-concurrency=1', ...files], {
  cwd: root,
  stdio: 'inherit',
})
if (result.error !== undefined) {
  console.error(result.error)
  process.exit(1)
}
process.exit(result.status ?? 1)

