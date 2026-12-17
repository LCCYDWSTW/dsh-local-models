#!/usr/bin/env node
/**
 * Verify the pinned llama.cpp runtime manifest.
 *
 *   node scripts/verify-runtime-manifest.mjs
 *       Offline static self-check of src/host/runtime-manifest.ts.
 *
 *   node scripts/verify-runtime-manifest.mjs --live
 *       Also query the GitHub Releases API and prove that every pinned asset
 *       still exists with the exact asset id, size, sha256 digest and URLs.
 *       Uses Node fetch, then falls back to the authenticated `gh` CLI.
 *
 *   node scripts/verify-runtime-manifest.mjs --install [--backend=cpu]
 *       Actually run RuntimeInstaller into a temporary directory (this
 *       downloads the official archive, ~39 MB for the Windows Vulkan build).
 *       Add --run to execute `llama-server --version`, --dir=<path> to pick
 *       the target directory and --keep to keep the temporary directory.
 *
 * The script re-executes itself through the project's `tsx` devDependency so
 * plain `node scripts/...` works without a build step.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_PATH = fileURLToPath(import.meta.url)
const PROJECT_ROOT = path.resolve(path.dirname(SCRIPT_PATH), '..')
const args = process.argv.slice(2)
const flags = new Set(args.filter(arg => !arg.includes('=')))
const options = Object.fromEntries(
  args
    .filter(arg => arg.startsWith('--') && arg.includes('='))
    .map(arg => [arg.slice(2, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)]),
)

if (flags.has('--help') || flags.has('-h')) {
  console.log(
    [
      'Usage: node scripts/verify-runtime-manifest.mjs [options]',
      '',
      '  (no options)           Static self-check of the pinned manifest',
      '  --live                 Compare the manifest with the GitHub Releases API',
      '  --install              Download + verify + extract the runtime into a temp dir',
      '  --run                  With --install: execute `llama-server --version`',
      '  --backend=cpu|vulkan   With --install: force a backend (default: auto = Vulkan, CPU fallback)',
      '  --platform=<id>        With --install: override platform (win32 | linux | darwin)',
      '  --arch=<id>            With --install: override arch (x64 | arm64)',
      '  --dir=<path>           With --install: install into this directory instead of a temp dir',
      '  --keep                 With --install: keep the temporary directory',
      '  --force                With --install: reinstall even when already present',
    ].join('\n'),
  )
  process.exit(0)
}

/** Load the TypeScript modules, re-executing via tsx when needed. */
async function loadModules() {
  try {
    const manifest = await import('../src/host/runtime-manifest.ts')
    const installer = await import('../src/host/runtime-installer.ts')
    return { manifest, installer }
  } catch (error) {
    if (process.env.DSH_VERIFY_TSX_REEXEC === '1') throw error
    console.log('· TypeScript modules need the tsx loader; re-running with `node --import tsx` …')
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', SCRIPT_PATH, ...args],
      { cwd: PROJECT_ROOT, stdio: 'inherit', env: { ...process.env, DSH_VERIFY_TSX_REEXEC: '1' } },
    )
    if (result.error) {
      console.error(`Could not start tsx: ${result.error.message}`)
      process.exit(1)
    }
    process.exit(result.status ?? 1)
  }
}

const { manifest, installer } = await loadModules()
const { RUNTIME_MANIFEST, validateRuntimeManifest } = manifest
const { RuntimeInstaller } = installer

const USER_AGENT = `dsh-local-models-runtime-verifier/1.0 (+${RUNTIME_MANIFEST.releaseUrl})`
let failed = false

function fail(message) {
  failed = true
  console.error(`  ✗ ${message}`)
}

function ok(message) {
  console.log(`  ✓ ${message}`)
}

function formatBytes(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MiB`
}

function printManifest() {
  console.log(`\nPinned runtime: llama.cpp ${RUNTIME_MANIFEST.tag}`)
  console.log(`  repository : ${RUNTIME_MANIFEST.repository}`)
  console.log(`  release    : ${RUNTIME_MANIFEST.releaseUrl}`)
  console.log(`  published  : ${RUNTIME_MANIFEST.publishedAt}`)
  console.log(`  target dir : <store.runtimeDir>/${RUNTIME_MANIFEST.dirName}`)
  console.log('')
  for (const asset of RUNTIME_MANIFEST.assets) {
    console.log(`  ${asset.id.padEnd(20)} ${asset.archive.padEnd(6)} ${formatBytes(asset.size).padStart(10)}  ${asset.sha256}`)
    console.log(`  ${''.padEnd(20)} ${asset.label} · ${asset.url}`)
  }
  console.log('')
}

function staticCheck() {
  console.log('1. Static manifest check')
  const problems = validateRuntimeManifest(RUNTIME_MANIFEST)
  if (problems.length === 0) {
    ok(`manifest is internally consistent (${RUNTIME_MANIFEST.assets.length} pinned assets)`)
    const combos = [
      ['win32', 'x64', 'auto'],
      ['win32', 'x64', 'cpu'],
      ['linux', 'x64', 'auto'],
      ['darwin', 'arm64', 'auto'],
      ['darwin', 'x64', 'auto'],
    ]
    for (const [os, arch, backend] of combos) {
      const ids = manifest.runtimeAssetsFor(os, arch, backend).map(asset => asset.id)
      if (ids.length === 0) fail(`no candidates for ${os}/${arch}/${backend}`)
      else ok(`${os}/${arch}/${backend} -> ${ids.join(', ')}`)
    }
  } else {
    for (const problem of problems) fail(problem)
  }
}

async function fetchReleaseWithFetch() {
  const url = `https://api.github.com/repos/${RUNTIME_MANIFEST.repository}/releases/tags/${RUNTIME_MANIFEST.tag}`
  const headers = {
    'user-agent': USER_AGENT,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
  }
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN
  if (token) headers.authorization = `Bearer ${token}`
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`GitHub API returned HTTP ${response.status}`)
  return response.json()
}

function fetchReleaseWithGh() {
  const result = spawnSync(
    'gh',
    ['api', `repos/${RUNTIME_MANIFEST.repository}/releases/tags/${RUNTIME_MANIFEST.tag}`],
    { encoding: 'utf8', timeout: 60_000 },
  )
  if (result.error || result.status !== 0) {
    throw new Error(`gh api failed: ${result.error?.message ?? (result.stderr || '').trim()}`)
  }
  return JSON.parse(result.stdout)
}

async function liveCheck() {
  console.log('\n2. Live manifest check against the GitHub Releases API')
  let release
  try {
    release = await fetchReleaseWithFetch()
    ok('fetched release metadata with Node fetch')
  } catch (fetchError) {
    console.log(`  · fetch failed (${fetchError.message}); trying authenticated gh CLI …`)
    try {
      release = fetchReleaseWithGh()
      ok('fetched release metadata with gh api')
    } catch (ghError) {
      fail(`could not fetch release metadata: ${ghError.message}`)
      return
    }
  }
  if (release.tag_name !== RUNTIME_MANIFEST.tag) {
    fail(`release tag mismatch: expected ${RUNTIME_MANIFEST.tag}, got ${release.tag_name}`)
  } else {
    ok(`release tag matches: ${release.tag_name}`)
  }
  if (typeof release.published_at === 'string' && release.published_at !== RUNTIME_MANIFEST.publishedAt) {
    fail(`published_at mismatch: manifest ${RUNTIME_MANIFEST.publishedAt}, live ${release.published_at}`)
  } else if (typeof release.published_at === 'string') {
    ok(`published_at matches: ${release.published_at}`)
  }
  const liveAssets = new Map((release.assets ?? []).map(asset => [asset.name, asset]))
  for (const pinned of RUNTIME_MANIFEST.assets) {
    const live = liveAssets.get(pinned.file)
    if (live === undefined) {
      fail(`${pinned.id}: release asset ${pinned.file} is missing on GitHub`)
      continue
    }
    let assetProblems = 0
    const mismatch = message => {
      assetProblems += 1
      fail(message)
    }
    if (live.size !== pinned.size) mismatch(`${pinned.id}: size changed (pinned ${pinned.size}, live ${live.size})`)
    if (live.digest !== `sha256:${pinned.sha256}`) mismatch(`${pinned.id}: digest changed (pinned sha256:${pinned.sha256}, live ${live.digest})`)
    if (live.id !== pinned.apiAssetId) mismatch(`${pinned.id}: asset id changed (pinned ${pinned.apiAssetId}, live ${live.id})`)
    if (live.browser_download_url !== pinned.url) mismatch(`${pinned.id}: browser_download_url changed (${live.browser_download_url})`)
    if (live.url !== pinned.apiUrl) mismatch(`${pinned.id}: asset api url changed (${live.url})`)
    if (assetProblems === 0) ok(`${pinned.id}: ${pinned.file} — ${formatBytes(live.size)}, sha256:${String(live.digest).slice(7, 19)}…, asset ${live.id}`)
  }
  const pinnedNames = new Set(RUNTIME_MANIFEST.assets.map(asset => asset.file))
  const unpinned = [...liveAssets.keys()].filter(name => name.startsWith(`llama-${RUNTIME_MANIFEST.tag}-bin-`) && !pinnedNames.has(name))
  if (unpinned.length > 0) console.log(`  · note: ${unpinned.length} other release assets exist but are not pinned by this manifest`)
}

async function installCheck() {
  console.log('\n3. Real download + verify + extract')
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const backend = options.backend ?? 'auto'
  const explicitDir = options.dir !== undefined
  const runtimeDir = explicitDir ? path.resolve(options.dir) : mkdtempSync(path.join(tmpdir(), 'dsh-lm-runtime-verify-'))
  console.log(`  target: ${runtimeDir} (platform ${platform}/${arch}, backend ${backend})`)
  const log = {
    info: message => console.log(`  · ${message}`),
    warn: message => console.log(`  ! ${message}`),
    error: message => console.error(`  ! ${message}`),
  }
  const instance = new RuntimeInstaller({ runtimeDir, platform, arch, backend, log })
  let lastPhase = ''
  let lastPercent = -1
  instance.subscribe(status => {
    if (status.phase !== lastPhase) {
      lastPhase = status.phase
      const size = status.totalBytes === undefined ? '' : ` (${status.downloadedBytes ?? 0}/${status.totalBytes} bytes)`
      console.log(`  [${status.phase}] progress=${status.progress.toFixed(3)}${size}`)
    } else if (status.phase === 'downloading' && status.totalBytes) {
      const percent = Math.floor(((status.downloadedBytes ?? 0) / status.totalBytes) * 100)
      if (percent >= lastPercent + 10) {
        lastPercent = percent
        console.log(`  [downloading] ${percent}%`)
      }
    }
  })
  const startedAt = Date.now()
  try {
    const result = explicitDir && flags.has('--force') ? await instance.install({ force: true }) : await instance.install()
    console.log(`  ✓ installed in ${((Date.now() - startedAt) / 1000).toFixed(1)} s`)
    console.log(`    reusable        : ${result.reused}`)
    console.log(`    installedPath   : ${result.installedPath}`)
    console.log(`    executablePath  : ${result.executablePath}`)
    console.log(`    asset / backend : ${result.assetId ?? '?'} / ${result.backend ?? '?'}`)
    console.log(`    sha256 verified : ${result.verified} (${result.sha256 ?? 'n/a'})`)
    console.log(`    downloadedBytes : ${result.downloadedBytes}`)
    if (flags.has('--run')) {
      console.log('  · running `llama-server --version` …')
      const run = spawnSync(result.executablePath, ['--version'], { encoding: 'utf8', timeout: 60_000 })
      if (run.error) {
        fail(`could not execute llama-server: ${run.error.message}`)
      } else {
        const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`.trim()
        console.log(output.split(/\r?\n/).slice(0, 8).map(line => `    | ${line}`).join('\n'))
        if (run.status === 0) ok('llama-server --version exited with code 0')
        else fail(`llama-server --version exited with code ${run.status}`)
      }
    }
  } catch (error) {
    fail(`install failed: ${error?.code ?? ''} ${error?.message ?? error}`)
  } finally {
    if (!explicitDir && !flags.has('--keep')) {
      try {
        rmSync(runtimeDir, { recursive: true, force: true })
        console.log('  · removed temporary install directory (pass --keep to keep it)')
      } catch (error) {
        console.warn(`  ! could not remove ${runtimeDir}: ${error.message}`)
      }
    } else {
      console.log(`  · install directory kept at ${runtimeDir}`)
    }
  }
}

printManifest()
staticCheck()
if (flags.has('--live')) await liveCheck()
if (flags.has('--install')) await installCheck()

console.log('')
if (failed) {
  console.error('RESULT: FAILED — see the problems above.')
  process.exit(1)
}
console.log(`RESULT: OK — ${RUNTIME_MANIFEST.assets.length} pinned llama.cpp ${RUNTIME_MANIFEST.tag} assets verified${flags.has('--live') ? ' against GitHub' : ''}${flags.has('--install') ? '; runtime installed' : ''}.`)
