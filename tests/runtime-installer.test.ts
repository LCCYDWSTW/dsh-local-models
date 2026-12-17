/**
 * Unit tests for the official llama.cpp runtime installer.
 *
 * Everything here is offline: a local HTTP server serves tiny synthetic zip /
 * tar.gz archives, and the SHA-256 + size in the test manifest are computed
 * from those exact bytes. No test downloads from GitHub.
 *
 * Run with:  npx tsx --test tests/runtime-installer.test.ts
 */
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { gzipSync, strToU8, zipSync } from 'fflate'

import type { Logger } from '../src/host/runtime-contract.js'
import {
  RuntimeInstaller,
  RuntimeInstallError,
  RUNTIME_INSTALL_MARKER,
  isRuntimeInstallCancelled,
  normalizeArchivePath,
  type RuntimeInstallerStatus,
} from '../src/host/runtime-installer.js'
import {
  RUNTIME_DIR_NAME,
  RUNTIME_MANIFEST,
  RUNTIME_RELEASE_TAG,
  runtimeAssetsFor,
  runtimeExecutableName,
  runtimeInstallSupported,
  selectRuntimeAsset,
  validateRuntimeManifest,
  type RuntimeAsset,
  type RuntimeBackend,
  type RuntimeBackendPreference,
  type RuntimeCpuArch,
  type RuntimeManifest,
  type RuntimeOs,
} from '../src/host/runtime-manifest.js'

// ---------------------------------------------------------------------------
// Fixture builders
// ---------------------------------------------------------------------------

function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

function tempRoot(): string {
  return mkdtempSync(path.join(tmpdir(), 'dsh-lm-runtime-'))
}

function cleanup(root: string): void {
  rmSync(root, { recursive: true, force: true })
}

function testAsset(overrides: {
  url: string
  sha256: string
  size: number
  archive?: 'zip' | 'tar.gz'
  id?: string
  file?: string
  apiUrl?: string
  os?: string
  arch?: string
  backend?: RuntimeBackend
  executable?: string
  archiveRoot?: string
  label?: string
}): RuntimeAsset {
  const os = overrides.os ?? process.platform
  const archive = overrides.archive ?? 'zip'
  return {
    id: overrides.id ?? 'test-asset',
    file: overrides.file ?? (archive === 'zip' ? 'llama-test.zip' : 'llama-test.tar.gz'),
    url: overrides.url,
    apiAssetId: 1,
    apiUrl: overrides.apiUrl ?? overrides.url,
    sha256: overrides.sha256,
    size: overrides.size,
    os: os as RuntimeOs,
    arch: (overrides.arch ?? process.arch) as RuntimeCpuArch,
    backend: overrides.backend ?? 'cpu',
    archive,
    executable: overrides.executable ?? runtimeExecutableName(os),
    ...(overrides.archiveRoot === undefined ? {} : { archiveRoot: overrides.archiveRoot }),
    label: overrides.label ?? 'Test runtime',
  }
}

function makeManifest(assets: RuntimeAsset[], dirName = 'llama-test'): RuntimeManifest {
  return {
    schema: 1,
    tag: 'test',
    releaseName: 'test',
    repository: 'test/test',
    releaseUrl: 'https://example.invalid/test/releases/tag/test',
    publishedAt: new Date(0).toISOString(),
    dirName,
    assets,
  }
}

interface InstallerExtra {
  platform?: string
  arch?: string
  backend?: RuntimeBackendPreference
  chmod?: (file: string, mode: number) => Promise<void>
  symlink?: (target: string, linkPath: string) => Promise<void>
  log?: Logger
  onChange?: (status: RuntimeInstallerStatus) => void
}

function makeInstaller(runtimeDir: string, manifest: RuntimeManifest, extra: InstallerExtra = {}): RuntimeInstaller {
  return new RuntimeInstaller({
    runtimeDir,
    manifest,
    allowedHosts: ['127.0.0.1'],
    ...extra,
  })
}

function captureLog(): { log: Logger; messages: string[] } {
  const messages: string[] = []
  return {
    messages,
    log: {
      info: (message: string) => messages.push(`INFO ${message}`),
      warn: (message: string) => messages.push(`WARN ${message}`),
      error: (message: string) => messages.push(`ERROR ${message}`),
    },
  }
}

// --- tiny tar builder (ustar, correct checksums) ---------------------------

type TarType = '0' | '5' | '2' | '1'

interface TarSpec {
  name: string
  type?: TarType
  data?: Uint8Array | string
  linkname?: string
  mode?: number
}

function makeTar(entries: TarSpec[]): Uint8Array {
  const blocks: Buffer[] = []
  for (const entry of entries) {
    const data = typeof entry.data === 'string' ? Buffer.from(entry.data, 'utf8') : Buffer.from(entry.data ?? new Uint8Array(0))
    const type = entry.type ?? '0'
    const header = Buffer.alloc(512)
    const writeField = (value: string, offset: number): void => {
      Buffer.from(value, 'utf8').copy(header, offset, 0, Math.min(512 - offset, Buffer.byteLength(value)))
    }
    writeField(entry.name, 0)
    writeField(`${(entry.mode ?? (type === '5' ? 0o755 : 0o644)).toString(8).padStart(7, '0')}\0`, 100)
    writeField('0000000\0', 108)
    writeField('0000000\0', 116)
    writeField(`${data.byteLength.toString(8).padStart(11, '0')}\0`, 124)
    writeField('00000000000\0', 136)
    writeField('        ', 148)
    header[156] = type.charCodeAt(0)
    if (entry.linkname !== undefined) writeField(entry.linkname, 157)
    writeField('ustar\0', 257)
    writeField('00', 263)
    let sum = 0
    for (const byte of header) sum += byte
    writeField(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
    blocks.push(header)
    if (data.byteLength > 0) {
      blocks.push(data)
      const padding = (512 - (data.byteLength % 512)) % 512
      if (padding > 0) blocks.push(Buffer.alloc(padding))
    }
  }
  blocks.push(Buffer.alloc(1024))
  return Buffer.concat(blocks)
}

// --- local HTTP mock server -------------------------------------------------

interface TestServer {
  base: string
  hits: string[]
  close: () => Promise<void>
}

type Handler = (req: IncomingMessage, res: ServerResponse, pathname: string) => void | Promise<void>

async function serve(handler: Handler): Promise<TestServer> {
  const hits: string[] = []
  const sockets = new Set<Socket>()
  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    hits.push(pathname)
    Promise.resolve(handler(req, res, pathname)).catch(() => {
      try {
        res.destroy()
      } catch {
        // Ignore a socket that is already gone.
      }
    })
  })
  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('mock server did not bind a TCP port')
  return {
    base: `http://127.0.0.1:${address.port}`,
    hits,
    close: async () => {
      for (const socket of sockets) socket.destroy()
      await new Promise<void>(resolve => server.close(() => resolve()))
    },
  }
}

function notFound(res: ServerResponse): void {
  res.writeHead(404, { 'content-type': 'text/plain' })
  res.end('not found')
}

function sendBytes(res: ServerResponse, data: Uint8Array): Promise<void> {
  return new Promise(resolve => {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(data.byteLength) })
    res.end(Buffer.from(data.buffer, data.byteOffset, data.byteLength), () => resolve())
  })
}

async function waitFor(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('waitFor timed out')
    await delay(5)
  }
}

function installErrorCode(code: string): (error: unknown) => boolean {
  return (error: unknown) => error instanceof RuntimeInstallError && error.code === code
}

/** A zip that is large enough (incompressible pad) for slow-download tests. */
function paddedZip(executable: string): Uint8Array {
  return zipSync({
    [executable]: strToU8('llama-server-stub'),
    'pad.bin': randomBytes(24 * 1024),
  })
}

// ---------------------------------------------------------------------------
// Manifest tests
// ---------------------------------------------------------------------------

test('manifest pins b13146 assets and selects the documented platform/backend order', () => {
  assert.equal(RUNTIME_RELEASE_TAG, 'b13146')
  assert.equal(RUNTIME_DIR_NAME, 'llama-b13146')
  assert.deepEqual(validateRuntimeManifest(RUNTIME_MANIFEST), [])

  const winX64 = RUNTIME_MANIFEST.assets.find(asset => asset.id === 'win32-x64-vulkan')
  assert.ok(winX64, 'win32-x64-vulkan asset must exist')
  assert.equal(winX64.file, 'llama-b13146-bin-win-vulkan-x64.zip')
  assert.equal(winX64.size, 38788427)
  assert.equal(winX64.sha256, '58b409381586c749e74fca92e13223056a1723180e15600c27fc421a69b32257')
  assert.equal(winX64.url, 'https://github.com/ggml-org/llama.cpp/releases/download/b13146/llama-b13146-bin-win-vulkan-x64.zip')
  assert.equal(winX64.apiUrl, 'https://api.github.com/repos/ggml-org/llama.cpp/releases/assets/861233049')
  assert.equal(winX64.archive, 'zip')
  assert.equal(winX64.executable, 'llama-server.exe')
  assert.equal(winX64.archiveRoot, undefined)

  const winCpu = RUNTIME_MANIFEST.assets.find(asset => asset.id === 'win32-x64-cpu')
  assert.ok(winCpu)
  assert.equal(winCpu.size, 25679655)
  assert.equal(winCpu.sha256, '8664888616ebdfbccf2c0bc0f41506631c36eaff766e220deaf40a5d8a28cdc8')

  // Windows x64: Vulkan first, CPU fallback; explicit cpu only returns the CPU build.
  assert.deepEqual(runtimeAssetsFor('win32', 'x64', 'auto').map(asset => asset.id), ['win32-x64-vulkan', 'win32-x64-cpu'])
  assert.deepEqual(runtimeAssetsFor('win32', 'x64', 'cpu').map(asset => asset.id), ['win32-x64-cpu'])
  assert.deepEqual(runtimeAssetsFor('win32', 'x64', 'vulkan').map(asset => asset.id), ['win32-x64-vulkan'])
  assert.equal(selectRuntimeAsset('win32', 'x64')?.id, 'win32-x64-vulkan')

  // Linux x64: Vulkan first, CPU fallback.
  assert.deepEqual(runtimeAssetsFor('linux', 'x64', 'auto').map(asset => asset.id), ['linux-x64-vulkan', 'linux-x64-cpu'])

  // macOS: one CPU/Metal build per architecture.
  assert.deepEqual(runtimeAssetsFor('darwin', 'arm64', 'auto').map(asset => asset.id), ['darwin-arm64-cpu'])
  assert.deepEqual(runtimeAssetsFor('darwin', 'x64', 'auto').map(asset => asset.id), ['darwin-x64-cpu'])
  assert.equal(runtimeAssetsFor('darwin', 'arm64', 'vulkan').length, 0)

  // Every documented asset is a tar.gz with a `llama-b13146/` wrapper, except the flat Windows zips.
  for (const asset of RUNTIME_MANIFEST.assets) {
    if (asset.archive === 'tar.gz') assert.equal(asset.archiveRoot, RUNTIME_DIR_NAME, asset.id)
    else assert.equal(asset.archiveRoot, undefined, asset.id)
    assert.match(asset.sha256, /^[0-9a-f]{64}$/)
    assert.ok(asset.size > 10_000_000 && asset.size < 100_000_000, asset.id)
    assert.match(asset.url, /^https:\/\/github\.com\/ggml-org\/llama\.cpp\/releases\/download\/b13146\//)
    assert.match(asset.apiUrl, /^https:\/\/api\.github\.com\/repos\/ggml-org\/llama\.cpp\/releases\/assets\/\d+$/)
  }

  assert.equal(runtimeInstallSupported('win32', 'x64'), true)
  assert.equal(runtimeInstallSupported('linux', 'x64'), true)
  assert.equal(runtimeInstallSupported('darwin', 'arm64'), true)
  assert.equal(runtimeInstallSupported('darwin', 'x64'), true)
  assert.equal(runtimeInstallSupported('win32', 'arm64'), false)
  assert.equal(runtimeInstallSupported('freebsd', 'x64'), false)

  // The static validator catches malformed entries in the pinned table.
  const problems = validateRuntimeManifest({
    ...RUNTIME_MANIFEST,
    assets: RUNTIME_MANIFEST.assets.map(asset => (asset.id === 'win32-x64-vulkan' ? { ...asset, sha256: 'not-a-real-digest', size: -1 } : asset)),
  })
  assert.ok(problems.length > 0)
  assert.equal(validateRuntimeManifest({ ...RUNTIME_MANIFEST, assets: [] }).length > 0, true)
})

// ---------------------------------------------------------------------------
// Happy paths
// ---------------------------------------------------------------------------

test('installs a zip runtime with progress and reuses the verified installation', async () => {
  const root = tempRoot()
  const runtimeDir = path.join(root, 'runtime')
  const exe = runtimeExecutableName(process.platform)
  const zip = zipSync({
    [exe]: strToU8('llama-server-stub'),
    'lib/ggml-cpu.dll': strToU8('cpu-backend'),
    'LICENSE': strToU8('MIT'),
  })
  const server = await serve((_req, res, pathname) => {
    if (pathname === '/asset.zip') return sendBytes(res, zip)
    notFound(res)
  })
  try {
    const manifest = makeManifest([
      testAsset({ url: `${server.base}/asset.zip`, sha256: sha256Hex(zip), size: zip.byteLength, archive: 'zip', file: 'llama-test.zip' }),
    ])
    const snapshots: RuntimeInstallerStatus[] = []
    const installer = makeInstaller(runtimeDir, manifest, { onChange: status => snapshots.push(status) })
    assert.equal(installer.installSupported, true)
    assert.equal(installer.status().state, 'idle')
    assert.equal(installer.status().progress, 0)

    const result = await installer.install()
    assert.equal(result.reused, false)
    assert.equal(result.verified, true)
    assert.equal(result.version, 'test')
    assert.equal(result.backend, 'cpu')
    assert.equal(result.assetId, 'test-asset')
    assert.equal(result.installedPath, path.join(runtimeDir, 'llama-test'))
    assert.equal(result.executablePath, path.join(runtimeDir, 'llama-test', exe))
    assert.equal(result.downloadedBytes, zip.byteLength)
    assert.equal(readFileSync(result.executablePath, 'utf8'), 'llama-server-stub')
    assert.equal(readFileSync(path.join(runtimeDir, 'llama-test', 'lib', 'ggml-cpu.dll'), 'utf8'), 'cpu-backend')
    assert.equal(readFileSync(path.join(runtimeDir, 'llama-test', 'LICENSE'), 'utf8'), 'MIT')
    assert.ok(existsSync(path.join(runtimeDir, 'llama-test', RUNTIME_INSTALL_MARKER)), 'marker file must be written')

    const status = installer.status()
    assert.equal(status.state, 'ready')
    assert.equal(status.status, 'ready')
    assert.equal(status.phase, 'ready')
    assert.equal(status.ready, true)
    assert.equal(status.inProgress, false)
    assert.equal(status.progress, 1)
    assert.equal(status.error, undefined)
    assert.equal(status.installedPath, result.installedPath)
    assert.equal(status.executablePath, result.executablePath)
    assert.equal(status.version, 'test')
    assert.equal(status.backend, 'cpu')
    assert.equal(status.totalBytes, zip.byteLength)
    assert.equal(status.downloadedBytes, zip.byteLength)

    const phases = snapshots.map(snapshot => snapshot.phase)
    for (const expected of ['checking', 'downloading', 'verifying', 'extracting', 'finalizing', 'ready'] as const) {
      assert.ok(phases.includes(expected), `phase ${expected} should be reported (saw ${phases.join(', ')})`)
    }
    for (let index = 1; index < snapshots.length; index += 1) {
      assert.ok(snapshots[index]!.progress >= snapshots[index - 1]!.progress, 'progress must never go backwards')
    }
    const downloading = snapshots.filter(snapshot => snapshot.phase === 'downloading')
    assert.ok(downloading.length >= 1, 'download phase should be reported')
    assert.ok(downloading.some(snapshot => snapshot.totalBytes === zip.byteLength))
    assert.equal(downloading.at(-1)?.downloadedBytes, zip.byteLength)
    assert.ok(downloading.at(-1)!.progress >= 0.85, 'download should reach the end of its progress range')
    assert.equal(server.hits.filter(hit => hit === '/asset.zip').length, 1)

    // Second call reuses the verified installation and performs no HTTP request.
    const again = await installer.install()
    assert.equal(again.reused, true)
    assert.equal(again.executablePath, result.executablePath)
    assert.equal(again.verified, true)
    assert.equal(server.hits.filter(hit => hit === '/asset.zip').length, 1)

    const detected = installer.getInstalled()
    assert.ok(detected)
    assert.equal(detected.verified, true)
    assert.equal(detected.executablePath, result.executablePath)
    assert.deepEqual(await installer.detectInstalled(), detected)

    // A fresh instance notices the installation synchronously (no stale "idle").
    const fresh = makeInstaller(runtimeDir, manifest)
    assert.equal(fresh.status().state, 'ready')
    assert.equal(fresh.status().ready, true)
    assert.equal(fresh.status().executablePath, result.executablePath)
    await fresh.refresh()
    assert.equal(fresh.status().state, 'ready')

    // `.install-*` work directories are cleaned up after success.
    assert.deepEqual(readdirSync(runtimeDir).filter(name => name.startsWith('.install-')), [])
  } finally {
    await server.close()
    cleanup(root)
  }
})

test('deduplicates concurrent installs and streams progress from a slow server', async () => {
  const root = tempRoot()
  const runtimeDir = path.join(root, 'runtime')
  const exe = runtimeExecutableName(process.platform)
  const zip = paddedZip(exe)
  const server = await serve(async (_req, res, pathname) => {
    if (pathname !== '/slow.zip') {
      notFound(res)
      return
    }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(zip.byteLength) })
    for (let offset = 0; offset < zip.byteLength; offset += 1024) {
      res.write(Buffer.from(zip.subarray(offset, offset + 1024)))
      await delay(12)
    }
    res.end()
  })
  try {
    const manifest = makeManifest([
      testAsset({ url: `${server.base}/slow.zip`, sha256: sha256Hex(zip), size: zip.byteLength, archive: 'zip' }),
    ])
    const installer = makeInstaller(runtimeDir, manifest)
    const seen: RuntimeInstallerStatus[] = []
    const first = installer.install()
    const second = installer.install()
    assert.equal(first, second, 'concurrent install() calls must share one promise')
    const unsubscribe = installer.subscribe(status => seen.push(status))
    const [a, b] = await Promise.all([first, second])
    unsubscribe()
    assert.equal(a.executablePath, b.executablePath)
    assert.equal(a.reused, false)
    assert.equal(server.hits.filter(hit => hit === '/slow.zip').length, 1, 'only one download may run')
    const downloading = seen.filter(snapshot => snapshot.phase === 'downloading')
    assert.ok(downloading.length >= 4, `expected several progress updates, got ${downloading.length}`)
    assert.ok(downloading.some(snapshot => snapshot.progress > 0.05 && snapshot.progress < 0.85))
    assert.ok(downloading.every(snapshot => snapshot.inProgress === true && snapshot.state === 'installing'))
    for (let index = 1; index < downloading.length; index += 1) {
      assert.ok(downloading[index]!.progress >= downloading[index - 1]!.progress)
    }
    assert.equal(installer.status().state, 'ready')
  } finally {
    await server.close()
    cleanup(root)
  }
})

test('extracts a tar.gz with a wrapper folder, symlinks and POSIX executable mode', async () => {
  const root = tempRoot()
  const runtimeDir = path.join(root, 'runtime')
  const tar = makeTar([
    { name: 'llama-test/', type: '5', mode: 0o755 },
    { name: 'llama-test/llama-server', data: '#!/bin/sh\necho hi\n', mode: 0o755 },
    { name: 'llama-test/libfoo.so.1', data: 'library-bytes', mode: 0o644 },
    { name: 'llama-test/libfoo.so', type: '2', linkname: 'libfoo.so.1' },
    { name: 'llama-test/share/data.txt', data: 'nested', mode: 0o644 },
  ])
  const gz = gzipSync(tar)
  const server = await serve((_req, res, pathname) => {
    if (pathname === '/asset.tar.gz') return sendBytes(res, gz)
    notFound(res)
  })
  try {
    const manifest = makeManifest([
      testAsset({
        url: `${server.base}/asset.tar.gz`,
        sha256: sha256Hex(gz),
        size: gz.byteLength,
        archive: 'tar.gz',
        id: 'test-linux-cpu',
        file: 'llama-test.tar.gz',
        os: 'linux',
        arch: 'x64',
        backend: 'cpu',
        executable: 'llama-server',
        archiveRoot: 'llama-test',
      }),
    ])
    const symlinks: Array<[string, string]> = []
    const chmods: Array<[string, number]> = []
    const installer = makeInstaller(runtimeDir, manifest, {
      platform: 'linux',
      arch: 'x64',
      backend: 'cpu',
      symlink: async (target, linkPath) => {
        symlinks.push([target, linkPath])
      },
      chmod: async (file, mode) => {
        chmods.push([file, mode])
      },
    })
    const result = await installer.install()
    assert.equal(result.verified, true)
    assert.equal(result.backend, 'cpu')
    assert.equal(result.platform, 'linux')
    assert.equal(result.executablePath, path.join(runtimeDir, 'llama-test', 'llama-server'))
    assert.equal(readFileSync(result.executablePath, 'utf8'), '#!/bin/sh\necho hi\n')
    assert.equal(readFileSync(path.join(runtimeDir, 'llama-test', 'share', 'data.txt'), 'utf8'), 'nested')
    assert.equal(existsSync(path.join(runtimeDir, 'llama-test', 'llama-test')), false, 'wrapper folder must be stripped')

    assert.equal(symlinks.length, 1)
    assert.equal(symlinks[0]![0], 'libfoo.so.1')
    // chmod/symlink run against the staging tree; only the basename is stable.
    assert.equal(path.basename(symlinks[0]![1]), 'libfoo.so')
    assert.ok(symlinks[0]![1].includes(`${path.sep}stage${path.sep}`))
    assert.ok(chmods.some(([file, mode]) => path.basename(file) === 'llama-server' && mode === 0o755))
    assert.ok(chmods.some(([file, mode]) => path.basename(file) === 'libfoo.so.1' && mode === 0o644))
    assert.ok(chmods.some(([file, mode]) => file.endsWith(path.join('share', 'data.txt')) && mode === 0o644))

    const status = installer.status()
    assert.equal(status.state, 'ready')
    assert.equal(status.phase, 'ready')
    assert.equal(status.backend, 'cpu')
    assert.equal(status.version, 'test')
  } finally {
    await server.close()
    cleanup(root)
  }
})

test('locates llama-server in a bin/ subdirectory and rejects archives without it', async () => {
  const root = tempRoot()
  const exe = runtimeExecutableName(process.platform)
  const nestedZip = zipSync({ [`bin/${exe}`]: strToU8('nested-stub'), 'bin/lib.dll': strToU8('x') })
  const emptyZip = zipSync({ 'README.md': strToU8('no binary here') })
  let payload: Uint8Array = nestedZip
  const server = await serve((_req, res, pathname) => {
    if (pathname === '/asset.zip') return sendBytes(res, payload)
    notFound(res)
  })
  try {
    const nestedDir = path.join(root, 'runtime-nested')
    const nestedManifest = makeManifest([
      testAsset({ url: `${server.base}/asset.zip`, sha256: sha256Hex(nestedZip), size: nestedZip.byteLength }),
    ])
    const nested = makeInstaller(nestedDir, nestedManifest)
    const result = await nested.install()
    assert.equal(result.executablePath, path.join(nestedDir, 'llama-test', 'bin', exe))
    assert.equal(readFileSync(result.executablePath, 'utf8'), 'nested-stub')

    payload = emptyZip
    const missingDir = path.join(root, 'runtime-missing')
    const missingManifest = makeManifest([
      testAsset({ url: `${server.base}/asset.zip`, sha256: sha256Hex(emptyZip), size: emptyZip.byteLength }),
    ])
    const missing = makeInstaller(missingDir, missingManifest)
    await assert.rejects(() => missing.install(), installErrorCode('RUNTIME_EXECUTABLE_MISSING'))
    const status = missing.status()
    assert.equal(status.state, 'error')
    assert.equal(status.ready, false)
    assert.equal(status.inProgress, false)
    assert.match(status.error ?? '', /找不到/)
    assert.equal(existsSync(path.join(missingDir, 'llama-test')), false)
    assert.deepEqual(readdirSync(missingDir).filter(name => name.startsWith('.install-')), [])
  } finally {
    await server.close()
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// Integrity: tampering, size mismatch, traversal
// ---------------------------------------------------------------------------

test('rejects a checksum mismatch and never damages an existing installation', async () => {
  const root = tempRoot()
  const runtimeDir = path.join(root, 'runtime')
  const exe = runtimeExecutableName(process.platform)
  // Stored (level 0) so a same-length tampered archive can be built for the digest check.
  const zip = zipSync({ [exe]: strToU8('genuine-stub') }, { level: 0 })
  let served: Uint8Array = zip
  const server = await serve((_req, res, pathname) => {
    if (pathname === '/asset.zip') return sendBytes(res, served)
    notFound(res)
  })
  try {
    const goodManifest = makeManifest([
      testAsset({ url: `${server.base}/asset.zip`, sha256: sha256Hex(zip), size: zip.byteLength }),
    ])
    const good = makeInstaller(runtimeDir, goodManifest)
    const installed = await good.install()
    const originalBytes = readFileSync(installed.executablePath)
    const originalMarker = readFileSync(path.join(installed.installedPath, RUNTIME_INSTALL_MARKER), 'utf8')

    // Same size, different bytes => checksum must reject the archive.
    const tampered = zipSync({ [exe]: strToU8('tampered-xxx') }, { level: 0 })
    assert.equal(tampered.byteLength, zip.byteLength, 'tampered archive should keep the same length to exercise the digest check')
    served = tampered
    const badShaManifest = makeManifest([
      testAsset({ url: `${server.base}/asset.zip`, sha256: 'f'.repeat(64), size: tampered.byteLength }),
    ])
    const reinstaller = makeInstaller(runtimeDir, badShaManifest)
    await assert.rejects(() => reinstaller.install({ force: true }), installErrorCode('RUNTIME_CHECKSUM_MISMATCH'))
    const failed = reinstaller.status()
    assert.equal(failed.state, 'error')
    assert.equal(failed.inProgress, false)
    assert.match(failed.error ?? '', /SHA-256/)
    assert.equal(failed.ready, true, 'the previous working install must still be reported as ready')
    assert.equal(failed.installedPath, installed.installedPath)
    assert.equal(failed.executablePath, installed.executablePath)
    assert.deepEqual(readFileSync(installed.executablePath), originalBytes, 'old executable must be untouched')
    assert.equal(readFileSync(path.join(installed.installedPath, RUNTIME_INSTALL_MARKER), 'utf8'), originalMarker)
    assert.deepEqual(readdirSync(runtimeDir).filter(name => name.startsWith('.install-') || name.startsWith('.old-')), [])

    // Fresh directory: a checksum failure leaves nothing installed and reports error state.
    const freshDir = path.join(root, 'runtime-fresh')
    const fresh = makeInstaller(freshDir, badShaManifest)
    await assert.rejects(() => fresh.install(), installErrorCode('RUNTIME_CHECKSUM_MISMATCH'))
    const freshStatus = fresh.status()
    assert.equal(freshStatus.state, 'error')
    assert.equal(freshStatus.ready, false)
    assert.equal(freshStatus.installedPath, undefined)
    assert.equal(freshStatus.executablePath, undefined)
    assert.match(freshStatus.error ?? '', /SHA-256/)
    assert.equal(existsSync(path.join(freshDir, 'llama-test')), false)
    assert.deepEqual(readdirSync(freshDir).filter(name => name.startsWith('.install-') || name.startsWith('.old-')), [])
  } finally {
    await server.close()
    cleanup(root)
  }
})

test('rejects downloads whose size does not match the manifest', async () => {
  const root = tempRoot()
  const runtimeDir = path.join(root, 'runtime')
  const exe = runtimeExecutableName(process.platform)
  const zip = zipSync({ [exe]: strToU8('stub') })
  const server = await serve((_req, res, pathname) => {
    if (pathname === '/asset.zip') return sendBytes(res, zip)
    notFound(res)
  })
  try {
    const manifest = makeManifest([
      testAsset({ url: `${server.base}/asset.zip`, sha256: sha256Hex(zip), size: zip.byteLength + 17 }),
    ])
    const installer = makeInstaller(runtimeDir, manifest)
    await assert.rejects(() => installer.install(), installErrorCode('RUNTIME_SIZE_MISMATCH'))
    const status = installer.status()
    assert.equal(status.state, 'error')
    assert.equal(status.ready, false)
    assert.match(status.error ?? '', /大小不符|不完整/)
    assert.equal(existsSync(path.join(runtimeDir, 'llama-test')), false)
    assert.deepEqual(readdirSync(runtimeDir).filter(name => name.startsWith('.install-')), [])
  } finally {
    await server.close()
    cleanup(root)
  }
})

test('rejects zip entries that escape the extraction directory', async () => {
  const root = tempRoot()
  const runtimeDir = path.join(root, 'runtime')
  const exe = runtimeExecutableName(process.platform)
  const evilNames = ['../evil.txt', '/abs-evil.txt', '..\\evil.txt', 'nested/../../evil.txt']
  let currentZip: Uint8Array = new Uint8Array(0)
  const server = await serve((_req, res, pathname) => {
    if (pathname === '/asset.zip') return sendBytes(res, currentZip)
    notFound(res)
  })
  try {
    for (const evil of evilNames) {
      currentZip = zipSync({ [exe]: strToU8('stub'), [evil]: strToU8('pwned') })
      const manifest = makeManifest([
        testAsset({ url: `${server.base}/asset.zip`, sha256: sha256Hex(currentZip), size: currentZip.byteLength }),
      ])
      const installer = makeInstaller(runtimeDir, manifest)
      await assert.rejects(() => installer.install(), installErrorCode('RUNTIME_ARCHIVE_UNSAFE'), `zip entry ${JSON.stringify(evil)} must be rejected`)
      const status = installer.status()
      assert.equal(status.state, 'error')
      assert.equal(status.ready, false)
      assert.match(status.error ?? '', /拒绝|越出/)
      assert.equal(existsSync(path.join(root, 'evil.txt')), false, 'traversal must not create files above the runtime dir')
      assert.equal(existsSync(path.join(root, 'abs-evil.txt')), false)
      assert.equal(existsSync(path.join(runtimeDir, 'llama-test')), false)
      assert.equal(existsSync(path.join(runtimeDir, 'evil.txt')), false)
      assert.equal(existsSync(path.join(runtimeDir, 'nested')), false)
      assert.deepEqual(readdirSync(runtimeDir).filter(name => name.startsWith('.install-')), [])
    }

    // The path normaliser itself is strict but accepts ordinary nested paths.
    assert.equal(normalizeArchivePath('./a//b/./c.txt'), 'a/b/c.txt')
    assert.equal(normalizeArchivePath('a\\b\\c.txt'), 'a/b/c.txt')
    assert.equal(normalizeArchivePath('./'), '')
    for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:\\Windows\\x', '..\\x', 'a/\0/b']) {
      assert.throws(() => normalizeArchivePath(bad), (error: unknown) => error instanceof RuntimeInstallError && error.code === 'RUNTIME_ARCHIVE_UNSAFE', `should reject ${JSON.stringify(bad)}`)
    }
  } finally {
    await server.close()
    cleanup(root)
  }
})

test('rejects tar.gz entries and symlinks that escape the install directory', async () => {
  const root = tempRoot()
  const runtimeDir = path.join(root, 'runtime')
  const cases: Array<{ label: string; entries: TarSpec[] }> = [
    {
      label: 'parent directory entry',
      entries: [
        { name: 'llama-test/llama-server', data: 'stub', mode: 0o755 },
        { name: '../evil.txt', data: 'pwned' },
      ],
    },
    {
      label: 'absolute path entry',
      entries: [
        { name: 'llama-test/llama-server', data: 'stub', mode: 0o755 },
        { name: '/abs-evil.txt', data: 'pwned' },
      ],
    },
    {
      label: 'traversal through the wrapper root',
      entries: [
        { name: 'llama-test/llama-server', data: 'stub', mode: 0o755 },
        { name: 'llama-test/../evil.txt', data: 'pwned' },
      ],
    },
    {
      label: 'symlink escaping the install root',
      entries: [
        { name: 'llama-test/llama-server', data: 'stub', mode: 0o755 },
        { name: 'llama-test/link', type: '2', linkname: '../../evil.txt' },
      ],
    },
    {
      label: 'absolute symlink target',
      entries: [
        { name: 'llama-test/llama-server', data: 'stub', mode: 0o755 },
        { name: 'llama-test/link', type: '2', linkname: '/etc/passwd' },
      ],
    },
  ]
  let currentGz: Uint8Array = new Uint8Array(0)
  const server = await serve((_req, res, pathname) => {
    if (pathname === '/asset.tar.gz') return sendBytes(res, currentGz)
    notFound(res)
  })
  try {
    for (const testCase of cases) {
      currentGz = gzipSync(makeTar(testCase.entries))
      const manifest = makeManifest([
        testAsset({
          url: `${server.base}/asset.tar.gz`,
          sha256: sha256Hex(currentGz),
          size: currentGz.byteLength,
          archive: 'tar.gz',
          os: 'linux',
          arch: 'x64',
          backend: 'cpu',
          executable: 'llama-server',
          archiveRoot: 'llama-test',
          file: 'llama-test.tar.gz',
        }),
      ])
      const symlinkCalls: Array<[string, string]> = []
      const installer = makeInstaller(runtimeDir, manifest, {
        platform: 'linux',
        arch: 'x64',
        backend: 'cpu',
        symlink: async (target, linkPath) => {
          symlinkCalls.push([target, linkPath])
        },
        chmod: async () => undefined,
      })
      await assert.rejects(() => installer.install(), installErrorCode('RUNTIME_ARCHIVE_UNSAFE'), testCase.label)
      assert.equal(symlinkCalls.length, 0, `${testCase.label}: no symlink may be created for a rejected archive`)
      const status = installer.status()
      assert.equal(status.state, 'error', testCase.label)
      assert.equal(status.ready, false, testCase.label)
      assert.match(status.error ?? '', /拒绝|越出/, testCase.label)
      for (const escaped of [path.join(root, 'evil.txt'), path.join(root, 'abs-evil.txt'), path.join(runtimeDir, 'evil.txt'), path.join(runtimeDir, 'llama-test')]) {
        assert.equal(existsSync(escaped), false, `${testCase.label}: ${escaped} must not exist`)
      }
    }
  } finally {
    await server.close()
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// Download robustness: redirects, fallbacks, cancellation, unsupported hosts
// ---------------------------------------------------------------------------

test('follows allow-listed redirects and blocks redirects to other hosts', async () => {
  const root = tempRoot()
  const exe = runtimeExecutableName(process.platform)
  const zip = zipSync({ [exe]: strToU8('stub') })
  const server = await serve((_req, res, pathname) => {
    if (pathname === '/redirect-ok') {
      res.writeHead(302, { location: '/asset.zip' })
      res.end()
      return
    }
    if (pathname === '/redirect-evil') {
      res.writeHead(302, { location: 'https://evil.example/asset.zip' })
      res.end()
      return
    }
    if (pathname === '/redirect-file') {
      res.writeHead(302, { location: 'file:///etc/passwd' })
      res.end()
      return
    }
    if (pathname === '/loop') {
      res.writeHead(302, { location: '/loop' })
      res.end()
      return
    }
    if (pathname === '/asset.zip') return sendBytes(res, zip)
    notFound(res)
  })
  try {
    const makeFor = (runtimeDir: string, route: string, apiUrl?: string): RuntimeInstaller => makeInstaller(runtimeDir, makeManifest([
      testAsset({ url: `${server.base}${route}`, apiUrl: apiUrl === undefined ? `${server.base}${route}` : `${server.base}${apiUrl}`, sha256: sha256Hex(zip), size: zip.byteLength }),
    ]))

    const evilDir = path.join(root, 'runtime-evil')
    await assert.rejects(() => makeFor(evilDir, '/redirect-evil').install(), installErrorCode('RUNTIME_DOWNLOAD_BLOCKED'))
    assert.equal(existsSync(path.join(root, 'evil.example')), false)
    assert.equal(existsSync(path.join(evilDir, 'llama-test')), false)

    const fileDir = path.join(root, 'runtime-file')
    await assert.rejects(() => makeFor(fileDir, '/redirect-file').install(), installErrorCode('RUNTIME_DOWNLOAD_BLOCKED'))

    const loopDir = path.join(root, 'runtime-loop')
    const before = server.hits.filter(hit => hit === '/loop').length
    await assert.rejects(() => makeFor(loopDir, '/loop').install(), installErrorCode('RUNTIME_DOWNLOAD_BLOCKED'))
    assert.equal(server.hits.filter(hit => hit === '/loop').length - before, 6, 'initial request + five redirects then stop')

    const okDir = path.join(root, 'runtime-ok')
    const ok = makeFor(okDir, '/redirect-ok')
    const result = await ok.install()
    assert.equal(result.reused, false)
    assert.equal(readFileSync(result.executablePath, 'utf8'), 'stub')
    assert.equal(ok.status().state, 'ready')
    assert.ok(server.hits.includes('/redirect-ok') && server.hits.includes('/asset.zip'))
  } finally {
    await server.close()
    cleanup(root)
  }
})

test('falls back to the GitHub asset API URL when the primary release URL fails', async () => {
  const root = tempRoot()
  const exe = runtimeExecutableName(process.platform)
  const zip = zipSync({ [exe]: strToU8('api-fallback-stub') })
  const server = await serve((_req, res, pathname) => {
    if (pathname === '/asset.zip') return sendBytes(res, zip)
    notFound(res)
  })
  try {
    const manifest = makeManifest([
      testAsset({
        url: `${server.base}/primary-404.zip`,
        apiUrl: `${server.base}/asset.zip`,
        sha256: sha256Hex(zip),
        size: zip.byteLength,
      }),
    ])
    const runtimeDir = path.join(root, 'runtime')
    const { log, messages } = captureLog()
    const installer = makeInstaller(runtimeDir, manifest, { log })
    const result = await installer.install()
    assert.equal(result.reused, false)
    assert.equal(readFileSync(result.executablePath, 'utf8'), 'api-fallback-stub')
    assert.deepEqual(server.hits, ['/primary-404.zip', '/asset.zip'])
    assert.ok(messages.some(message => message.includes('trying fallback source')))
    assert.equal(installer.status().state, 'ready')

    // Both URLs failing produces a readable error that mentions the fallback attempt.
    const bothDir = path.join(root, 'runtime-both')
    const bothManifest = makeManifest([
      testAsset({
        url: `${server.base}/missing-primary.zip`,
        apiUrl: `${server.base}/missing-api.zip`,
        sha256: sha256Hex(zip),
        size: zip.byteLength,
      }),
    ])
    const both = makeInstaller(bothDir, bothManifest)
    await assert.rejects(() => both.install(), installErrorCode('RUNTIME_DOWNLOAD_HTTP'))
    const failed = both.status()
    assert.equal(failed.state, 'error')
    assert.equal(failed.ready, false)
    assert.equal(failed.inProgress, false)
    assert.match(failed.error ?? '', /HTTP 404/)
    assert.match(failed.error ?? '', /备用下载地址/)
    assert.equal(existsSync(path.join(bothDir, 'llama-test')), false)
  } finally {
    await server.close()
    cleanup(root)
  }
})

test('auto backend falls back from Vulkan to the CPU asset when the Vulkan download fails', async () => {
  const root = tempRoot()
  const runtimeDir = path.join(root, 'runtime')
  const exe = runtimeExecutableName(process.platform)
  const vulkanZip = zipSync({ [exe]: strToU8('vulkan-stub') })
  const cpuZip = zipSync({ [exe]: strToU8('cpu-stub') })
  const server = await serve((_req, res, pathname) => {
    if (pathname === '/cpu.zip') return sendBytes(res, cpuZip)
    notFound(res)
  })
  try {
    const manifest = makeManifest([
      testAsset({
        id: 'test-vulkan', backend: 'vulkan', file: 'llama-test-vulkan.zip',
        url: `${server.base}/vulkan.zip`, sha256: sha256Hex(vulkanZip), size: vulkanZip.byteLength,
      }),
      testAsset({
        id: 'test-cpu', backend: 'cpu', file: 'llama-test-cpu.zip',
        url: `${server.base}/cpu.zip`, sha256: sha256Hex(cpuZip), size: cpuZip.byteLength,
      }),
    ])
    const { log, messages } = captureLog()
    const installer = makeInstaller(runtimeDir, manifest, { log, backend: 'auto' })
    assert.deepEqual(installer.candidates().map(asset => asset.id), ['test-vulkan', 'test-cpu'])
    const result = await installer.install()
    assert.equal(result.backend, 'cpu')
    assert.equal(result.assetId, 'test-cpu')
    assert.equal(result.executablePath, path.join(runtimeDir, 'llama-test', exe))
    assert.equal(readFileSync(result.executablePath, 'utf8'), 'cpu-stub')
    const status = installer.status()
    assert.equal(status.state, 'ready')
    assert.equal(status.backend, 'cpu')
    assert.equal(status.assetId, 'test-cpu')
    assert.equal(status.error, undefined)
    assert.ok(server.hits.includes('/vulkan.zip') && server.hits.includes('/cpu.zip'))
    assert.ok(messages.some(message => message.includes('test-vulkan') && message.includes('trying fallback')))
  } finally {
    await server.close()
    cleanup(root)
  }
})

test('cancels an in-progress download, cleans up and leaves an existing install intact', async () => {
  const root = tempRoot()
  const runtimeDir = path.join(root, 'runtime')
  const exe = runtimeExecutableName(process.platform)
  const zip = paddedZip(exe)
  let slow = true
  const server = await serve(async (req, res, pathname) => {
    if (pathname !== '/asset.zip') {
      notFound(res)
      return
    }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(zip.byteLength) })
    if (!slow) {
      res.end(Buffer.from(zip))
      return
    }
    res.write(Buffer.from(zip.subarray(0, 1024)))
    await new Promise<void>(resolve => res.on('close', () => resolve()))
    void req
  })
  try {
    const manifest = makeManifest([
      testAsset({ url: `${server.base}/asset.zip`, sha256: sha256Hex(zip), size: zip.byteLength }),
    ])
    const installer = makeInstaller(runtimeDir, manifest)

    // 1) First install: start, observe download progress, cancel.
    const pending = installer.install()
    await waitFor(() => installer.status().phase === 'downloading' && (installer.status().downloadedBytes ?? 0) >= 1024)
    assert.equal(installer.status().state, 'installing')
    assert.equal(installer.status().inProgress, true)
    await installer.cancel()
    await assert.rejects(pending, (error: unknown) => isRuntimeInstallCancelled(error) && error instanceof RuntimeInstallError && error.code === 'RUNTIME_INSTALL_CANCELLED')
    const cancelled = installer.status()
    assert.equal(cancelled.state, 'idle')
    assert.equal(cancelled.inProgress, false)
    assert.equal(cancelled.ready, false)
    assert.equal(cancelled.error, undefined, 'cancellation is not an error state')
    assert.equal(cancelled.phase, 'cancelled')
    assert.equal(cancelled.progress, 0)
    assert.equal(existsSync(path.join(runtimeDir, 'llama-test')), false)
    assert.deepEqual(readdirSync(runtimeDir).filter(name => name.startsWith('.install-') || name.startsWith('.old-')), [])
    await installer.cancel() // cancelling when idle is a no-op

    // 2) A retry after cancellation succeeds on the same installer.
    slow = false
    const result = await installer.install()
    assert.equal(result.reused, false)
    assert.equal(readFileSync(result.executablePath, 'utf8'), 'llama-server-stub')
    assert.equal(installer.status().state, 'ready')

    // 3) A cancelled forced reinstall keeps the previous installation working.
    slow = true
    const pendingReinstall = installer.install({ force: true })
    await waitFor(() => installer.status().phase === 'downloading' && (installer.status().downloadedBytes ?? 0) >= 1024)
    await installer.cancel()
    await assert.rejects(pendingReinstall, isRuntimeInstallCancelled)
    const restored = installer.status()
    assert.equal(restored.state, 'ready')
    assert.equal(restored.phase, 'ready')
    assert.equal(restored.ready, true)
    assert.equal(restored.inProgress, false)
    assert.equal(restored.error, undefined)
    assert.equal(restored.executablePath, result.executablePath)
    assert.equal(readFileSync(result.executablePath, 'utf8'), 'llama-server-stub', 'old executable must survive a cancelled reinstall')
    assert.deepEqual(readdirSync(runtimeDir).filter(name => name.startsWith('.install-') || name.startsWith('.old-')), [])
  } finally {
    await server.close()
    cleanup(root)
  }
})

test('reports unsupported platforms without touching disk and accepts a store-backed runtimeDir', async () => {
  const root = tempRoot()
  const runtimeDir = path.join(root, 'runtime')
  const installer = new RuntimeInstaller({ runtimeDir, platform: 'freebsd', arch: 'x64', manifest: makeManifest([]), allowedHosts: ['127.0.0.1'] })
  assert.equal(installer.installSupported, false)
  assert.deepEqual(installer.candidates(), [])
  await assert.rejects(() => installer.install(), installErrorCode('RUNTIME_INSTALL_UNSUPPORTED'))
  const status = installer.status()
  assert.equal(status.state, 'error')
  assert.equal(status.phase, 'error')
  assert.equal(status.ready, false)
  assert.equal(status.inProgress, false)
  assert.match(status.error ?? '', /暂不支持/)
  assert.equal(existsSync(runtimeDir), false)
  assert.equal(installer.getInstalled(), undefined)

  // The constructor accepts the store object (store.runtimeDir) as well as a raw directory.
  const viaStore = new RuntimeInstaller({
    store: { runtimeDir },
    platform: 'freebsd',
    arch: 'x64',
    manifest: makeManifest([]),
  })
  assert.equal(viaStore.runtimeDir, path.resolve(runtimeDir))
  assert.equal(viaStore.installSupported, false)
  assert.throws(() => new RuntimeInstaller({}), /requires store\.runtimeDir or runtimeDir/)

  cleanup(root)
})
