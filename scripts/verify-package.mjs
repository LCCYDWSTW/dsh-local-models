#!/usr/bin/env node
/**
 * Release preflight. Run after `npm run build`: checks the bundle manifest,
 * display resources, built artifacts, and a few privacy/supply-chain red lines
 * that must hold before the package is published.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = path.resolve(import.meta.dirname, '..')
const failures = []
const warnings = []

function fail(message) {
  failures.push(message)
}

function warn(message) {
  warnings.push(message)
}

function readJson(relative) {
  try {
    return JSON.parse(readFileSync(path.join(root, relative), 'utf8'))
  } catch (error) {
    fail(`${relative}: cannot read JSON (${error instanceof Error ? error.message : String(error)})`)
    return undefined
  }
}

const pkg = readJson('package.json')
if (pkg !== undefined) {
  if (pkg.name !== 'dsh-local-models') fail('package.json: unexpected name')
  if (typeof pkg.version !== 'string' || !/^\d+\.\d+\.\d+/.test(pkg.version)) fail('package.json: invalid version')
  if (pkg.type !== 'module') fail('package.json: type must be module')
  if (pkg.engines?.dsh === undefined) fail('package.json: missing top-level engines.dsh')
  if (pkg.dsh?.bundle?.patch !== './cordis.patch.yml') fail('package.json: missing dsh.bundle.patch')
  if (pkg.dsh?.client?.platform !== 'web') fail('package.json: dsh.client.platform must be web')
  if (pkg.dsh?.engines?.dsh !== undefined) fail('package.json: engines.dsh must be top-level, not under dsh.engines')
  const requiredExports = {
    '.': null,
    './client': null,
    './locale/*.json': null,
    './icon': null,
    './cordis.patch.yml': null,
  }
  for (const key of Object.keys(requiredExports)) {
    if (pkg.exports?.[key] === undefined) fail(`package.json: missing export ${key}`)
  }
  for (const field of ['main', 'types']) {
    const target = pkg[field]?.replace(/^\.\//, '')
    if (target !== undefined && !existsSync(path.join(root, target))) fail(`package.json: ${field} points at missing ${target}`)
  }
  for (const file of ['lib/client.js', 'cordis.patch.yml', 'icon.svg', 'locale/en.json', 'locale/zh.json', 'README.md', 'README.zh.md', 'LICENSE', 'NOTICE', 'SECURITY.md']) {
    if (!existsSync(path.join(root, file))) fail(`missing release file: ${file}`)
  }
}

const patch = existsSync(path.join(root, 'cordis.patch.yml')) ? readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8') : ''
if (!/id:\s*local-models/.test(patch)) fail('cordis.patch.yml: expected row id local-models')
if (!/name:\s*dsh-local-models/.test(patch)) fail('cordis.patch.yml: expected plugin name dsh-local-models')

for (const locale of ['en', 'zh']) {
  const json = readJson(`locale/${locale}.json`)
  if (json === undefined) continue
  if (typeof json.meta?.title !== 'string' || json.meta.title.trim().length === 0) fail(`locale/${locale}.json: missing meta.title`)
  if (typeof json.meta?.description !== 'string' || json.meta.description.trim().length < 80) fail(`locale/${locale}.json: meta.description too short`)
  if (json.meta?.detail !== undefined && !existsSync(path.join(root, json.meta.detail))) fail(`locale/${locale}.json: meta.detail target missing`)
}

const iconPath = path.join(root, 'icon.svg')
if (existsSync(iconPath)) {
  const bytes = statSync(iconPath).size
  if (bytes > 256 * 1024) fail('icon.svg: exceeds 256 KiB')
  const svg = readFileSync(iconPath, 'utf8')
  if (!/<svg[^>]+xmlns=["']http:\/\/www\.w3\.org\/2000\/svg["']/.test(svg)) fail('icon.svg: missing SVG namespace')
  if (/<script|<foreignObject|<style\b|on[a-z]+\s*=/i.test(svg)) fail('icon.svg: active or embedded content is not allowed')
  if (/<image\b/.test(svg)) warn('icon.svg: embedded raster image found; prefer pure vector geometry')
}

const clientPath = path.join(root, 'lib/client.js')
if (existsSync(clientPath)) {
  const client = readFileSync(clientPath, 'utf8')
  // tsdown/rolldown compacts the wrapper; accept its emitted whitespace and
  // quote styles while still requiring the DSH module-loader shape.
  if (!/^window\.__ModuleLoader__\.load\(\{\s*id:\s*["'`]dsh-local-models["'`]\s*,\s*factory:/.test(client)) {
    fail('lib/client.js: missing DSH module-loader banner')
  }
  if (!/\breturn module\.exports;?\s*\}\s*\}\);\s*(?:\/\/# sourceMappingURL=\S+\s*)?$/.test(client)) {
    fail('lib/client.js: missing module-loader footer')
  }
  if (!/\bapply\b/.test(client) || !/\binject\b/.test(client)) fail('lib/client.js: missing apply/inject exports')
  for (const forbidden of ["require('@deepseek-ai/dsh-client-ui-primitives')", 'require("@deepseek-ai/dsh-client-ui-primitives")']) {
    if (client.includes(forbidden)) fail('lib/client.js: must not import DSH client primitives as modules')
  }
}

const hostEntry = path.join(root, 'lib/host/index.js')
if (!existsSync(hostEntry)) fail('lib/host/index.js: missing built Host entry')

const sourceFiles = []
function walk(dir) {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full)
    else if (/\.(ts|tsx|js|mjs|json|md|yml)$/.test(entry.name)) sourceFiles.push(full)
  }
}
walk(path.join(root, 'src'))
walk(path.join(root, 'scripts'))
for (const file of ['README.md', 'README.zh.md', 'cordis.patch.yml']) {
  if (existsSync(path.join(root, file))) sourceFiles.push(path.join(root, file))
}
const sensitive = [
  /C:\\Users\\LCC/i,
  /E:\\DSH工作区\\/i,
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /sk-[A-Za-z0-9_-]{24,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
]
for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8')
  for (const pattern of sensitive) {
    if (pattern.test(text)) fail(`sensitive material or local path matched in ${path.relative(root, file)}: ${pattern}`)
  }
}
const nonignored = []
try {
  const gitignore = existsSync(path.join(root, '.gitignore')) ? readFileSync(path.join(root, '.gitignore'), 'utf8') : ''
  if (!/node_modules\//.test(gitignore)) warn('.gitignore: node_modules is not ignored')
  // `lib/` is intentionally tracked so GitHub source installs work without a
  // build step; release tarballs are produced from the same artifacts.
  if (!existsSync(path.join(root, 'lib/host/index.js'))) warn('lib/: built artifacts are missing')
} catch { /* optional */ }

for (const message of warnings) console.warn(`warn: ${message}`)
if (failures.length > 0) {
  for (const message of failures) console.error(`FAIL: ${message}`)
  console.error(`\n${failures.length} preflight check(s) failed.`)
  process.exit(1)
}
if (nonignored.length > 0) console.warn(`warn: unexpected files: ${nonignored.join(', ')}`)
console.log(`package preflight passed (${sourceFiles.length} text files scanned, ${warnings.length} warning(s)).`)
