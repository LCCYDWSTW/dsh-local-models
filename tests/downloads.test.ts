/**
 * DownloadManager tests against local mock servers only (no external network):
 * URL + repo downloads, Range resume, 200-restart, SHA-256/magic verification,
 * pause/resume/cancel/retry/dismiss, persistence across restart, fallback
 * across pinned sources, token stripping on redirect, duplicate prevention,
 * concurrency 1 and path-traversal rejection.
 */
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { CatalogService } from '../src/host/catalog.js'
import type { CatalogDownloadPlan } from '../src/host/catalog/types.js'
import { resolveConfig } from '../src/host/config.js'
import { DownloadError, DownloadManager } from '../src/host/downloads.js'
import { BUNDLE_PRESETS, STRATA_QWEN4_BUNDLE } from '../src/host/bundles.js'
import type { BundlePreset } from '../src/host/bundles.js'
import { ModelStore } from '../src/host/store.js'
import type { ResolvedConfig } from '../src/host/config.js'
import type { CatalogFile, DownloadTask } from '../src/shared/contracts.js'

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs = 8000, label = 'condition'): Promise<void> {
  const started = Date.now()
  for (;;) {
    if (await predicate()) return
    if (Date.now() - started > timeoutMs) throw new Error(`waitFor timed out: ${label}`)
    await sleep(10)
  }
}

function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex')
}

/** Deterministic GGUF-like bytes of exactly `totalBytes` (magic GGUF + version 3). */
function ggufBytes(totalBytes: number, seed = 7): Buffer {
  assert.ok(totalBytes > 16)
  const buf = Buffer.alloc(totalBytes)
  Buffer.from('GGUF', 'ascii').copy(buf, 0)
  buf.writeUInt32LE(3, 4)
  let x = seed >>> 0 || 1
  for (let i = 8; i < buf.length; i += 1) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    buf[i] = (x >>> 24) & 0xff
  }
  return buf
}

// ------------------------------------------------------------------ mock CDN

interface MockState {
  payloads: Map<string, Buffer>
  ranges: Array<{ name: string; range: string | null }>
  cdnAuths: Array<{ name: string; authorization: string | undefined }>
  originAuths: Array<{ path: string; authorization: string | undefined }>
  ignoreRange: boolean
  corrupt: boolean
  cutFirst: number
  throttleMs: number
  chunkSize: number
  active: number
  maxActive: number
  bytesServed: number
  requests: number
}

function newState(payloads: Record<string, Buffer>): MockState {
  return {
    payloads: new Map(Object.entries(payloads)),
    ranges: [],
    cdnAuths: [],
    originAuths: [],
    ignoreRange: false,
    corrupt: false,
    cutFirst: 0,
    throttleMs: 0,
    chunkSize: 16 * 1024,
    active: 0,
    maxActive: 0,
    bytesServed: 0,
    requests: 0,
  }
}

async function listen(server: http.Server): Promise<{ base: string; port: number }> {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return { base: `http://127.0.0.1:${port}`, port }
}

async function closeServer(server: http.Server): Promise<void> {
  server.closeAllConnections?.()
  await new Promise<void>(resolve => server.close(() => resolve()))
}

async function startCdn(state: MockState): Promise<{ base: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://cdn.local')
      if (!url.pathname.startsWith('/cdn/')) {
        res.writeHead(404, { 'Content-Type': 'text/plain' })
        res.end('not found')
        return
      }
      const name = decodeURIComponent(url.pathname.slice('/cdn/'.length))
      state.cdnAuths.push({ name, authorization: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined })
      const data = state.payloads.get(name)
      state.requests += 1
      if (data === undefined) {
        res.writeHead(404, { 'Content-Type': 'text/plain' })
        res.end('missing')
        return
      }
      state.active += 1
      state.maxActive = Math.max(state.maxActive, state.active)
      res.setMaxListeners(0)
      let closed = false
      const release = (): void => {
        if (!closed) {
          closed = true
          state.active -= 1
        }
      }
      // `finish` fires as soon as the response has been handed off; `close`
      // also covers aborted transfers. Counting only `close` can overlap with
      // the next request on fast hosts (e.g. Linux CI) even though the
      // single-worker queue is strictly serialized.
      res.once('finish', release)
      res.once('close', release)
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined
      state.ranges.push({ name, range: rangeHeader ?? null })
      const baseHeaders: Record<string, string> = {
        'Content-Type': 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        ETag: `"${sha256(data)}"`,
        'Cache-Control': 'no-store',
      }
      try {
        // Simulate a connection dropping mid-body on the first request.
        if (state.cutFirst > 0) {
          const cut = Math.min(state.cutFirst, data.length)
          state.cutFirst = 0
          res.writeHead(200, { ...baseHeaders, 'Content-Length': String(data.length) })
          for (let pos = 0; pos < cut; pos += 8192) {
            if (res.destroyed) return
            const step = Math.min(8192, cut - pos)
            res.write(data.subarray(pos, pos + step))
            state.bytesServed += step
            await sleep(4)
          }
          await sleep(70)
          res.destroy()
          return
        }
        let start = 0
        let status = 200
        const match = rangeHeader ? /^bytes=(\d+)-(\d*)$/.exec(rangeHeader) : null
        if (match && !state.ignoreRange) {
          start = Number(match[1])
          if (!Number.isSafeInteger(start) || start >= data.length) {
            res.writeHead(416, { 'Content-Range': `bytes */${data.length}` })
            res.end()
            return
          }
          status = 206
        }
        const body = Buffer.from(data)
        if (state.corrupt) {
          const index = Math.max(8, Math.floor(body.length / 2))
          body[index] = body[index]! ^ 0xff // same size, same magic, different SHA-256
        }
        const headers: Record<string, string> = { ...baseHeaders, 'Content-Length': String(data.length - start) }
        if (status === 206) headers['Content-Range'] = `bytes ${start}-${data.length - 1}/${data.length}`
        res.writeHead(status, headers)
        let pos = start
        while (pos < data.length) {
          if (res.destroyed) return
          const step = Math.min(state.chunkSize, data.length - pos)
          const ok = res.write(body.subarray(pos, pos + step))
          pos += step
          state.bytesServed += step
          // Do not pause after the final chunk: the client already has all
          // Content-Length bytes and may start the next queued task while the
          // handler is still sleeping, which would make maxActive record a
          // false overlap on fast hosts.
          if (pos < data.length) {
            if (state.throttleMs > 0) await sleep(state.throttleMs)
            else if (!ok) await new Promise<void>(resolve => { res.once('drain', resolve); res.once('close', resolve) })
          }
        }
        res.end()
      } catch {
        try { res.destroy() } catch { /* ignore */ }
      }
    })()
  })
  const { base } = await listen(server)
  return { base, close: () => closeServer(server) }
}

// --------------------------------------------------------------- mock origin

interface Fixture {
  repoId: string
  commit: string
  files: Array<{ relPath: string; payload: Buffer }>
  license?: string
}

async function startOrigin(fixture: Fixture, cdnBase: string, state: MockState): Promise<{ base: string; close: () => Promise<void> }> {
  const detailPath = `/api/models/${fixture.repoId}`
  const treePath = `${detailPath}/tree/${fixture.commit}`
  const resolvePrefix = `/${fixture.repoId}/resolve/${fixture.commit}/`
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://origin.local')
    const pathname = url.pathname
    if (pathname === detailPath) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        id: fixture.repoId,
        author: 'Test',
        gated: false,
        private: false,
        disabled: false,
        sha: fixture.commit,
        pipeline_tag: 'text-generation',
        tags: ['gguf', 'text-generation', `license:${fixture.license ?? 'mit'}`],
        cardData: { license: fixture.license ?? 'mit', short_description: 'Demo model for tests', base_model: ['Test/Base-7B'] },
        likes: 1,
        downloads: 2,
        lastModified: '2026-06-01T00:00:00Z',
        gguf: { total: 1000, totalFileSize: 2000 },
      }))
      return
    }
    if (pathname === treePath) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify([
        ...fixture.files.map(file => ({ type: 'file', path: file.relPath, size: file.payload.length, lfs: { oid: sha256(file.payload) } })),
        { type: 'file', path: 'README.md', size: 10 },
      ]))
      return
    }
    if (pathname.startsWith(resolvePrefix)) {
      state.originAuths.push({ path: pathname, authorization: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined })
      const relPath = decodeURIComponent(pathname.slice(resolvePrefix.length))
      const file = fixture.files.find(item => item.relPath === relPath)
      if (file === undefined) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'not found' }))
        return
      }
      // Short-lived "signed" redirect to a different origin (different port).
      res.writeHead(302, { Location: `${cdnBase}/cdn/${encodeURIComponent(relPath)}`, 'Content-Length': '0' })
      res.end()
      return
    }
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'not found' }))
  })
  const { base } = await listen(server)
  return { base, close: () => closeServer(server) }
}

// ------------------------------------------------------------------- harness

interface Harness {
  dataDir: string
  store: ModelStore
  config: ResolvedConfig
  cleanup: () => Promise<void>
}

function makeStore(dataDir: string): ModelStore {
  return new ModelStore({ dataDir, defaultContextWindow: 8192, defaultMaxTokens: 1024, defaultMode: 'light' })
}

async function makeHarness(): Promise<Harness> {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-local-models-dl-'))
  const store = makeStore(dataDir)
  await store.load()
  return {
    dataDir,
    store,
    config: resolveConfig({ dataDir }),
    cleanup: async () => {
      await rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
    },
  }
}

function disabledCatalog(): CatalogService {
  return new CatalogService({
    fetch: (async () => { throw new Error('unexpected catalog network call') }) as typeof fetch,
    tokens: {},
  })
}

function expectDownloadError(code: string, fragment?: string) {
  return (error: unknown): boolean => {
    assert.ok(error instanceof DownloadError, `expected DownloadError, got ${String(error)}`)
    assert.equal(error.code, code)
    if (fragment !== undefined) assert.ok(error.message.includes(fragment), `message "${error.message}" should include "${fragment}"`)
    return true
  }
}

// --------------------------------------------------------------------- tests

test('URL download: verifies SHA-256 + GGUF magic, installs, records progress and dismisses', async () => {
  const payload = ggufBytes(160 * 1024);
  const digest = sha256(payload)
  const state = newState({ 'direct.gguf': payload })
  const cdn = await startCdn(state)
  const h = await makeHarness()
  let changed = 0
  const dm = new DownloadManager({
    store: h.store,
    catalog: disabledCatalog(),
    config: h.config,
    onModelsChanged: () => { changed += 1 },
  })
  try {
    await dm.init()
    const task = await dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/direct.gguf`, name: 'Direct Model', sha256: digest })
    assert.equal(task.status, 'queued')
    assert.equal(task.source, 'url')
    assert.equal(task.modelId, 'direct-model')
    assert.equal(task.filesTotal, 1)

    // Active duplicate (same URL + sha) is rejected with a readable error.
    await assert.rejects(
      dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/direct.gguf`, name: 'Other name', sha256: digest }),
      expectDownloadError('duplicate', '已在下载列表'),
    )

    await dm.waitForIdle(10_000)
    const done = dm.get(task.id)!
    assert.equal(done.status, 'completed')
    assert.equal(done.error, undefined)
    assert.equal(done.totalBytes, payload.length)
    assert.equal(done.downloadedBytes, payload.length)
    assert.equal(done.filesDone, 1)
    assert.equal(done.bytesPerSecond, undefined)
    assert.equal(done.etaSeconds, undefined)

    const stored = h.store.get('direct-model')
    assert.ok(stored, 'installed model should be in ModelStore')
    assert.equal(stored.source, 'url')
    assert.equal(stored.name, 'Direct Model')
    assert.equal(stored.managed, true)
    assert.equal(stored.verified, true)
    assert.equal(stored.sizeBytes, payload.length)
    assert.equal(stored.files.length, 1)
    assert.equal(stored.files[0]!.relativePath, 'model.gguf')
    assert.equal(stored.files[0]!.sha256, digest)
    assert.equal(stored.primaryFile, path.join(h.dataDir, 'models', 'direct-model', 'model.gguf'))
    assert.deepEqual(await readFile(stored.primaryFile), payload)
    assert.equal(changed, 1, 'onModelsChanged should fire once')
    assert.equal(existsSync(path.join(h.dataDir, 'partial', task.id)), false, 'partial dir should be cleaned')
    assert.equal(existsSync(path.join(h.dataDir, 'models', 'direct-model', 'model.gguf')), true)

    const persisted = JSON.parse(await readFile(path.join(h.dataDir, 'downloads', 'downloads.json'), 'utf8'))
    assert.equal(persisted.tasks.length, 1)
    assert.equal(persisted.tasks[0].id, task.id)
    assert.equal(persisted.tasks[0].status, 'completed')
    assert.equal('plan' in persisted.tasks[0], false, 'completed tasks drop their plan')
    assert.equal(state.bytesServed, payload.length)
    assert.equal(state.ranges[0]!.range, null)

    // Completed tasks reject pause/cancel/retry; dismiss removes only history.
    await assert.rejects(dm.action(task.id, 'pause'), expectDownloadError('invalid_state'))
    await assert.rejects(dm.action(task.id, 'cancel'), expectDownloadError('invalid_state'))
    await assert.rejects(dm.action(task.id, 'retry'), expectDownloadError('invalid_state'))
    const dismissed = await dm.action(task.id, 'dismiss')
    assert.match(dismissed.message ?? '', /移除/)
    assert.equal(dm.list().length, 0)
    assert.ok(h.store.get('direct-model'), 'dismiss must not delete installed files')
    assert.deepEqual(JSON.parse(await readFile(path.join(h.dataDir, 'downloads', 'downloads.json'), 'utf8')).tasks, [])

    // Malformed requests are rejected before any task is created.
    await assert.rejects(dm.enqueue({ kind: 'url', url: 'ftp://example.com/a.gguf' }), expectDownloadError('invalid_request'))
    await assert.rejects(dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/direct.gguf`, sha256: 'xyz' }), expectDownloadError('invalid_request'))
    await assert.rejects(dm.enqueue({ kind: 'url', url: 'http://user:pass@example.com/a.gguf' }), expectDownloadError('invalid_request'))
    assert.equal(dm.list().length, 0)
  } finally {
    await dm.dispose()
    await cdn.close()
    await h.cleanup()
  }
})

test('URL download: no SHA → unverified install; non-GGUF payload is rejected', async () => {
  const payload = ggufBytes(96 * 1024, 11)
  const junk = Buffer.alloc(4096, 0x41) // starts with "AAAA", not GGUF
  const state = newState({ 'nosha.gguf': payload, 'junk.bin': junk })
  const cdn = await startCdn(state)
  const h = await makeHarness()
  let changed = 0
  const dm = new DownloadManager({ store: h.store, catalog: disabledCatalog(), config: h.config, onModelsChanged: () => { changed += 1 } })
  try {
    await dm.init()
    const noSha = await dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/nosha.gguf`, name: 'No Sha Model' })
    await dm.waitForIdle(10_000)
    const done = dm.get(noSha.id)!
    assert.equal(done.status, 'completed')
    const installed = h.store.get('no-sha-model')!
    assert.ok(installed)
    assert.equal(installed.verified, false, 'without a pinned SHA-256 the install is unverified')
    assert.equal(installed.files[0]!.sha256, sha256(payload), 'computed hash is still recorded')
    assert.equal(installed.sizeBytes, payload.length)
    assert.equal(changed, 1)

    const bad = await dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/junk.bin`, name: 'Junk Model', sha256: sha256(junk) })
    await dm.waitForIdle(10_000)
    const failed = dm.get(bad.id)!
    assert.equal(failed.status, 'error')
    assert.match(failed.error ?? '', /GGUF/)
    assert.equal(h.store.get('junk-model'), undefined)
    assert.equal(existsSync(path.join(h.dataDir, 'models', 'junk-model')), false)
    assert.equal(existsSync(path.join(h.dataDir, 'partial', bad.id, '0.part')), false, 'invalid GGUF partial should be removed')
    assert.equal(changed, 1, 'failed install must not fire onModelsChanged')
  } finally {
    await dm.dispose()
    await cdn.close()
    await h.cleanup()
  }
})

test('pause/resume: keeps partial, reports speed/ETA, resumes with Range and installs', async () => {
  const payload = ggufBytes(640 * 1024, 23)
  const digest = sha256(payload)
  const state = newState({ 'slow.gguf': payload })
  state.chunkSize = 16 * 1024
  state.throttleMs = 20
  const cdn = await startCdn(state)
  const h = await makeHarness()
  const dm = new DownloadManager({ store: h.store, catalog: disabledCatalog(), config: h.config })
  try {
    await dm.init()
    const task = await dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/slow.gguf`, name: 'Slow Model', sha256: digest })
    let observed: DownloadTask | undefined
    await waitFor(() => {
      const current = dm.get(task.id)
      if (current !== undefined && current.status === 'downloading' && (current.bytesPerSecond ?? 0) > 0) {
        observed = { ...current }
        return true
      }
      return false
    }, 8000, 'speed/ETA sample while downloading')
    assert.ok(observed)
    assert.ok((observed.bytesPerSecond ?? 0) > 0, 'speed should be reported')
    assert.ok((observed.etaSeconds ?? 0) > 0, 'ETA should be reported')
    assert.ok(observed.downloadedBytes > 0 && observed.downloadedBytes < payload.length)

    const pausedResult = await dm.action(task.id, 'pause')
    assert.equal(pausedResult.task?.status, 'paused')
    const paused = dm.get(task.id)!
    assert.equal(paused.status, 'paused')
    assert.equal(paused.phase, '已暂停')
    assert.equal(paused.bytesPerSecond, undefined)
    assert.equal(paused.etaSeconds, undefined)
    const offset = paused.downloadedBytes
    assert.ok(offset > 0 && offset < payload.length, `offset=${offset}`)
    const partPath = path.join(h.dataDir, 'partial', task.id, '0.part')
    assert.equal((await stat(partPath)).size, offset, 'partial file should match reported progress')
    assert.equal(existsSync(path.join(h.dataDir, 'models', 'slow-model')), false)
    await sleep(120)
    assert.equal(dm.get(task.id)!.downloadedBytes, offset, 'paused task must not continue downloading')
    assert.equal(dm.get(task.id)!.status, 'paused')

    // Resume must start from the paused offset with Range (not from zero).
    const beforeResume = state.ranges.length
    const resumed = await dm.action(task.id, 'resume')
    assert.equal(resumed.task?.status, 'queued')
    await dm.waitForIdle(15_000)
    const done = dm.get(task.id)!
    assert.equal(done.status, 'completed', `unexpected: ${done.error ?? ''}`)
    assert.equal(done.downloadedBytes, payload.length)
    const after = state.ranges.slice(beforeResume)
    assert.ok(after.length >= 1)
    assert.equal(after[0]!.range, `bytes=${offset}-`, 'first request after resume should Range from the paused offset')
    assert.ok(state.bytesServed >= payload.length && state.bytesServed <= payload.length + 64 * 1024, `bytesServed=${state.bytesServed}`)

    const installed = h.store.get('slow-model')
    assert.ok(installed)
    assert.equal(installed.verified, true)
    assert.deepEqual(await readFile(installed.primaryFile), payload)
    assert.equal(existsSync(path.join(h.dataDir, 'partial', task.id)), false)
  } finally {
    await dm.dispose()
    await cdn.close()
    await h.cleanup()
  }
})

test('cancel: aborts an active transfer, removes the task and deletes partial files', async () => {
  const payload = ggufBytes(640 * 1024, 31)
  const state = newState({ 'slow.gguf': payload })
  state.chunkSize = 16 * 1024
  state.throttleMs = 20
  const cdn = await startCdn(state)
  const h = await makeHarness()
  const dm = new DownloadManager({ store: h.store, catalog: disabledCatalog(), config: h.config })
  try {
    await dm.init()
    const task = await dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/slow.gguf`, name: 'Cancel Me' })
    await waitFor(() => {
      const current = dm.get(task.id)
      return current !== undefined && current.status === 'downloading' && current.downloadedBytes > 0
    }, 8000, 'download to start')
    assert.ok(existsSync(path.join(h.dataDir, 'partial', task.id, '0.part')))
    await assert.rejects(dm.action(task.id, 'dismiss'), expectDownloadError('invalid_state'))

    const result = await dm.action(task.id, 'cancel')
    assert.match(result.message ?? '', /取消/)
    assert.equal(dm.get(task.id), undefined)
    assert.equal(dm.list().length, 0)
    assert.equal(existsSync(path.join(h.dataDir, 'partial', task.id)), false, 'cancel should remove partial files')
    assert.equal(h.store.list().length, 0)
    assert.equal(existsSync(path.join(h.dataDir, 'models', 'cancel-me')), false)
    await assert.rejects(dm.action(task.id, 'resume'), expectDownloadError('not_found'))
    await sleep(150)
    assert.equal(h.store.list().length, 0, 'cancelled transfer must not install later')
    assert.deepEqual(JSON.parse(await readFile(path.join(h.dataDir, 'downloads', 'downloads.json'), 'utf8')).tasks, [])
  } finally {
    await dm.dispose()
    await cdn.close()
    await h.cleanup()
  }
})

test('interrupted transfer auto-resumes with Range; a 200 answer to Range restarts that file safely', async () => {
  const payload = ggufBytes(300 * 1024, 41)
  const digest = sha256(payload)
  const state = newState({ 'first.gguf': payload, 'second.gguf': payload })
  state.cutFirst = 80_000
  const cdn = await startCdn(state)
  const h = await makeHarness()
  const dm = new DownloadManager({ store: h.store, catalog: disabledCatalog(), config: h.config, maxAttempts: 3 })
  try {
    await dm.init()
    const task = await dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/first.gguf`, name: 'Cut Once', sha256: digest })
    await dm.waitForIdle(15_000)
    const done = dm.get(task.id)!
    assert.equal(done.status, 'completed', `unexpected: ${done.error ?? ''}`)
    assert.equal(state.ranges.length, 2, 'cut once, then one resumed request')
    assert.equal(state.ranges[0]!.range, null)
    const resumedRange = /^bytes=(\d+)-$/.exec(state.ranges[1]!.range ?? '')
    assert.ok(resumedRange, `expected Range on retry, got ${String(state.ranges[1]!.range)}`)
    const firstOffset = Number(resumedRange[1])
    assert.ok(firstOffset > 0 && firstOffset <= 80_000, `offset=${firstOffset}`)
    assert.ok(state.bytesServed >= payload.length && state.bytesServed <= payload.length + 80_000)
    const installed = h.store.get('cut-once')!
    assert.equal(installed.verified, true)
    assert.deepEqual(await readFile(installed.primaryFile), payload)

    // Second round: the server ignores Range and answers 200 with the full body.
    state.ranges.length = 0
    state.bytesServed = 0
    state.ignoreRange = true
    state.cutFirst = 60_000
    const second = await dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/second.gguf`, name: 'Ignore Range', sha256: digest })
    await dm.waitForIdle(15_000)
    const secondDone = dm.get(second.id)!
    assert.equal(secondDone.status, 'completed', `unexpected: ${secondDone.error ?? ''}`)
    assert.equal(state.ranges.length, 2)
    assert.equal(state.ranges[0]!.range, null)
    assert.match(state.ranges[1]!.range ?? '', /^bytes=[1-9]\d*-$/, 'client asked to resume')
    assert.ok(state.bytesServed >= payload.length + 40_000, `expected a full restart from zero, bytesServed=${state.bytesServed}`)
    const secondInstalled = h.store.get('ignore-range')!
    assert.equal(secondInstalled.verified, true)
    assert.deepEqual(await readFile(secondInstalled.primaryFile), payload)
    assert.equal(secondInstalled.sizeBytes, payload.length, 'partial must be truncated, not appended twice')
  } finally {
    await dm.dispose()
    await cdn.close()
    await h.cleanup()
  }
})

test('repo download (HF mock): pinned plan, multi-file install, token sent to origin but not CDN', async () => {
  const COMMIT = 'c'.repeat(40)
  const p1 = ggufBytes(120 * 1024, 51)
  const p2 = ggufBytes(80 * 1024, 52)
  const files = [
    { relPath: 'Q4_K_M/Demo-7B-Q4_K_M-00001-of-00002.gguf', payload: p1 },
    { relPath: 'Q4_K_M/Demo-7B-Q4_K_M-00002-of-00002.gguf', payload: p2 },
  ]
  const state = newState(Object.fromEntries(files.map(file => [file.relPath, file.payload])))
  const cdn = await startCdn(state)
  const origin = await startOrigin({ repoId: 'Test/Demo-7B-GGUF', commit: COMMIT, files }, cdn.base, state)
  const catalog = new CatalogService({ hfEndpoint: origin.base, tokens: { huggingface: 'hf_test_token' }, retries: 0 })
  const h = await makeHarness()
  const dm = new DownloadManager({ store: h.store, catalog, config: h.config })
  try {
    await dm.init()
    const task = await dm.enqueue({ kind: 'repo', source: 'huggingface', repoId: 'Test/Demo-7B-GGUF', quant: 'Q4_K_M' })
    assert.equal(task.status, 'queued')
    assert.equal(task.source, 'huggingface')
    assert.equal(task.repoId, 'Test/Demo-7B-GGUF')
    assert.equal(task.revision, COMMIT)
    assert.equal(task.quant, 'Q4_K_M')
    assert.equal(task.name, 'Demo-7B')
    assert.equal(task.modelId, 'demo-7b-q4-k-m')
    assert.equal(task.totalBytes, p1.length + p2.length)
    assert.equal(task.filesTotal, 2)
    await dm.waitForIdle(15_000)
    const done = dm.get(task.id)!
    assert.equal(done.status, 'completed', `unexpected: ${done.error ?? ''}`)
    assert.equal(done.filesDone, 2)
    assert.equal(done.downloadedBytes, p1.length + p2.length)

    const installed = h.store.get('demo-7b-q4-k-m')!
    assert.ok(installed)
    assert.equal(installed.source, 'huggingface')
    assert.equal(installed.repoId, 'Test/Demo-7B-GGUF')
    assert.equal(installed.revision, COMMIT)
    assert.equal(installed.quant, 'Q4_K_M')
    assert.equal(installed.license, 'mit')
    assert.equal(installed.vendor, 'Test')
    assert.equal(installed.description, 'Demo model for tests')
    assert.equal(installed.pageUrl, `${origin.base}/Test/Demo-7B-GGUF`)
    assert.equal(installed.managed, true)
    assert.equal(installed.verified, true)
    assert.equal(installed.files.length, 2)
    assert.deepEqual(installed.files.map(file => file.relativePath), [
      'Q4_K_M/Demo-7B-Q4_K_M-00001-of-00002.gguf',
      'Q4_K_M/Demo-7B-Q4_K_M-00002-of-00002.gguf',
    ])
    assert.equal(installed.primaryFile, installed.files[0]!.path)
    assert.deepEqual(await readFile(installed.files[0]!.path), p1)
    assert.deepEqual(await readFile(installed.files[1]!.path), p2)
    assert.equal(installed.files[0]!.sha256, sha256(p1))
    assert.equal(installed.files[1]!.sha256, sha256(p2))
    assert.equal(installed.sizeBytes, p1.length + p2.length)

    // Credentials reached the first-party origin only; CDN redirects got none.
    assert.equal(state.originAuths.length, 2)
    assert.ok(state.originAuths.every(entry => entry.authorization === 'Bearer hf_test_token'))
    assert.ok(state.originAuths.every(entry => entry.path.includes(`/resolve/${COMMIT}/`)))
    assert.equal(state.cdnAuths.length, 2, 'two shards fetched from the CDN')
    assert.ok(state.cdnAuths.every(entry => entry.authorization === undefined), 'Authorization must be stripped on redirect')
    assert.ok(state.ranges.every(entry => entry.range === null), 'fresh download should not send Range')
    assert.equal(state.bytesServed, p1.length + p2.length)
    assert.equal(existsSync(path.join(h.dataDir, 'partial', task.id)), false)
  } finally {
    await dm.dispose()
    await origin.close()
    await cdn.close()
    await h.cleanup()
  }
})

test('repo download: SHA-256 mismatch fails, removes the corrupt partial, retry after repair succeeds', async () => {
  const COMMIT = 'e'.repeat(40)
  const payload = ggufBytes(150 * 1024, 61)
  const files = [{ relPath: 'Q4_K_M/Demo-7B-Q4_K_M.gguf', payload }]
  const state = newState({ [files[0]!.relPath]: payload })
  state.corrupt = true
  const cdn = await startCdn(state)
  const origin = await startOrigin({ repoId: 'Test/Demo-7B-GGUF', commit: COMMIT, files }, cdn.base, state)
  const catalog = new CatalogService({ hfEndpoint: origin.base, tokens: {}, retries: 0 })
  const h = await makeHarness()
  let changed = 0
  const dm = new DownloadManager({ store: h.store, catalog, config: h.config, onModelsChanged: () => { changed += 1 } })
  try {
    await dm.init()
    const task = await dm.enqueue({ kind: 'repo', source: 'huggingface', repoId: 'Test/Demo-7B-GGUF', quant: 'Q4_K_M' })
    await dm.waitForIdle(10_000)
    const failed = dm.get(task.id)!
    assert.equal(failed.status, 'error')
    assert.match(failed.error ?? '', /SHA-256 校验失败/)
    assert.equal(h.store.get(task.modelId), undefined)
    assert.equal(existsSync(path.join(h.dataDir, 'models', task.modelId)), false)
    assert.equal(existsSync(path.join(h.dataDir, 'partial', task.id, '0.part')), false, 'corrupt partial must be removed')
    assert.equal(changed, 0)
    // The task stays persisted as failed with its plan for retry.
    const persisted = JSON.parse(await readFile(path.join(h.dataDir, 'downloads', 'downloads.json'), 'utf8'))
    assert.equal(persisted.tasks[0].status, 'error')
    assert.equal(persisted.tasks[0].plan.kind, 'repo')

    state.corrupt = false
    const retried = await dm.action(task.id, 'retry')
    assert.equal(retried.task?.status, 'queued')
    await dm.waitForIdle(10_000)
    const done = dm.get(task.id)!
    assert.equal(done.status, 'completed', `unexpected: ${done.error ?? ''}`)
    const installed = h.store.get(task.modelId)!
    assert.ok(installed)
    assert.equal(installed.verified, true)
    assert.equal(installed.files[0]!.sha256, sha256(payload))
    assert.deepEqual(await readFile(installed.primaryFile), payload)
    assert.equal(changed, 1)
    assert.equal(state.ranges.length, 2, 'both attempts start from zero after the corrupt file was removed')
    assert.ok(state.ranges.every(entry => entry.range === null))
    await assert.rejects(dm.action(task.id, 'retry'), expectDownloadError('invalid_state'))
  } finally {
    await dm.dispose()
    await origin.close()
    await cdn.close()
    await h.cleanup()
  }
})

test('curated-style plan: unreachable primary source falls back to secondary; actual revision is recorded', async () => {
  const HF_COMMIT = 'a'.repeat(40)
  const MS_COMMIT = 'b'.repeat(40)
  const p1 = ggufBytes(70 * 1024, 71)
  const p2 = ggufBytes(40 * 1024, 72)
  const files: CatalogFile[] = [
    { path: 'Q4_K_M/Demo-7B-Q4_K_M-00001-of-00002.gguf', sizeBytes: p1.length, sha256: sha256(p1) },
    { path: 'Q4_K_M/Demo-7B-Q4_K_M-00002-of-00002.gguf', sizeBytes: p2.length, sha256: sha256(p2) },
  ]
  const state = newState(Object.fromEntries(files.map((file, i) => [file.path, i === 0 ? p1 : p2])))
  const cdn = await startCdn(state)
  const plan: CatalogDownloadPlan = {
    kind: 'repo',
    source: 'curated',
    repoId: 'Test/Demo-7B-GGUF',
    revision: HF_COMMIT,
    name: 'Demo-7B',
    vendor: 'Test',
    family: 'Demo',
    params: '7B',
    description: 'Curated demo',
    license: 'mit',
    licenseUrl: 'https://huggingface.co/Test/Demo-7B-GGUF',
    pageUrl: 'https://huggingface.co/Test/Demo-7B-GGUF',
    quant: 'Q4_K_M',
    quantLabel: 'Q4_K_M',
    files,
    sizeBytes: p1.length + p2.length,
    sources: [
      { source: 'huggingface', repoId: 'Test/Demo-7B-GGUF', revision: HF_COMMIT },
      { source: 'modelscope', repoId: 'Test/Demo-7B-GGUF', revision: MS_COMMIT },
    ],
  }
  const resolvedCalls: Array<{ sourceIndex: number; path: string }> = []
  const stubCatalog = {
    async downloadPlan() { return plan },
    resolveFileRequest(_plan: CatalogDownloadPlan, file: CatalogFile, sourceIndex = 0) {
      resolvedCalls.push({ sourceIndex, path: file.path })
      if (sourceIndex === 0) {
        return {
          url: 'http://127.0.0.1:1/unreachable',
          headers: { Authorization: 'Bearer must-not-leak' },
          source: 'huggingface' as const,
          repoId: 'Test/Demo-7B-GGUF',
          revision: HF_COMMIT,
        }
      }
      return {
        url: `${cdn.base}/cdn/${encodeURIComponent(file.path)}`,
        headers: {},
        source: 'modelscope' as const,
        repoId: 'Test/Demo-7B-GGUF',
        revision: MS_COMMIT,
      }
    },
  } as unknown as CatalogService
  const h = await makeHarness()
  const dm = new DownloadManager({ store: h.store, catalog: stubCatalog, config: h.config, connectTimeoutMs: 1200, maxAttempts: 2 })
  try {
    await dm.init()
    const task = await dm.enqueue({ kind: 'repo', source: 'curated', repoId: 'Test/Demo-7B-GGUF', quant: 'Q4_K_M' })
    assert.equal(task.source, 'curated')
    assert.equal(task.revision, HF_COMMIT)
    await dm.waitForIdle(15_000)
    const done = dm.get(task.id)!
    assert.equal(done.status, 'completed', `unexpected: ${done.error ?? ''}`)
    assert.equal(done.revision, MS_COMMIT, 'task should record the source revision actually used')
    assert.equal(resolvedCalls[0]!.sourceIndex, 0, 'primary source is tried first')
    assert.equal(resolvedCalls.filter(call => call.sourceIndex === 1).length, 2, 'both files come from the fallback source')

    const installed = h.store.get(task.modelId)!
    assert.ok(installed)
    assert.equal(installed.source, 'curated')
    assert.equal(installed.repoId, 'Test/Demo-7B-GGUF')
    assert.equal(installed.revision, MS_COMMIT)
    assert.equal(installed.license, 'mit')
    assert.equal(installed.pageUrl, 'https://huggingface.co/Test/Demo-7B-GGUF')
    assert.equal(installed.verified, true)
    assert.equal(installed.files.length, 2)
    assert.deepEqual(await readFile(installed.files[0]!.path), p1)
    assert.deepEqual(await readFile(installed.files[1]!.path), p2)
    assert.ok(state.cdnAuths.every(entry => entry.authorization === undefined))
    assert.equal(state.bytesServed, p1.length + p2.length)
    assert.equal(existsSync(path.join(h.dataDir, 'partial', task.id)), false)
  } finally {
    await dm.dispose()
    await cdn.close()
    await h.cleanup()
  }
})

test('queue: active duplicates are rejected, completed history allows re-download, concurrency stays 1', async () => {
  const payload = ggufBytes(120 * 1024, 81)
  const state = newState({ 'queue-a.gguf': payload, 'queue-b.gguf': payload })
  state.chunkSize = 16 * 1024
  state.throttleMs = 25
  const cdn = await startCdn(state)
  const h = await makeHarness()
  const dm = new DownloadManager({ store: h.store, catalog: disabledCatalog(), config: h.config })
  try {
    await dm.init()
    const a = await dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/queue-a.gguf`, name: 'Queue A' })
    await assert.rejects(
      dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/queue-a.gguf`, name: 'Queue A again' }),
      expectDownloadError('duplicate'),
    )
    const b = await dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/queue-b.gguf`, name: 'Queue B' })
    assert.equal(b.status, 'queued', 'second task must wait behind the single worker')
    assert.equal(dm.get(a.id)!.status, 'downloading')
    await dm.waitForIdle(15_000)
    assert.equal(dm.get(a.id)!.status, 'completed')
    assert.equal(dm.get(b.id)!.status, 'completed')
    assert.equal(state.maxActive, 1, 'only one transfer may be active at a time')
    assert.deepEqual(state.ranges.map(entry => entry.name), ['queue-a.gguf', 'queue-b.gguf'], 'FIFO order')
    assert.ok(h.store.get('queue-a'))
    assert.ok(h.store.get('queue-b'))
    assert.equal(h.store.get('queue-a')!.verified, false)

    // Re-downloading the same URL after completion is a new task with a new id.
    const again = await dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/queue-a.gguf`, name: 'Queue A' })
    assert.notEqual(again.id, a.id)
    assert.notEqual(again.modelId, a.modelId)
    await dm.waitForIdle(15_000)
    assert.equal(dm.get(again.id)!.status, 'completed')
    assert.ok(h.store.get(again.modelId))
    assert.equal(h.store.list().length, 3)
  } finally {
    await dm.dispose()
    await cdn.close()
    await h.cleanup()
  }
})

test('restart: downloading → paused, queued auto-starts, resume continues with Range', async () => {
  const payload = ggufBytes(420 * 1024, 91)
  const digest = sha256(payload)
  const state = newState({ 'restart.gguf': payload })
  state.chunkSize = 16 * 1024
  state.throttleMs = 15
  const cdn = await startCdn(state)
  const h = await makeHarness()
  const dm1 = new DownloadManager({ store: h.store, catalog: disabledCatalog(), config: h.config })
  try {
    await dm1.init()
    const task = await dm1.enqueue({ kind: 'url', url: `${cdn.base}/cdn/restart.gguf`, name: 'Restart Me', sha256: digest })
    await waitFor(() => {
      const current = dm1.get(task.id)
      return current !== undefined && current.status === 'downloading' && current.downloadedBytes >= 80_000
    }, 8000, 'first progress before dispose')
    await dm1.dispose()
    const parked = dm1.get(task.id)!
    assert.equal(parked.status, 'paused')
    assert.ok(parked.downloadedBytes > 0 && parked.downloadedBytes < payload.length)
    assert.equal(parked.phase, '已暂停（应用退出）')
    const partialSize = (await stat(path.join(h.dataDir, 'partial', task.id, '0.part'))).size
    assert.equal(parked.downloadedBytes, partialSize)

    // Simulate a hard crash: flip the persisted state back to "downloading",
    // and add a queued task that should start on the next init().
    const file = path.join(h.dataDir, 'downloads', 'downloads.json')
    const persisted = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(persisted.tasks.length, 1)
    assert.equal(persisted.tasks[0].plan.kind, 'url')
    assert.ok(persisted.tasks[0].plan.expectedSize > 0)
    persisted.tasks[0].status = 'downloading'
    persisted.tasks[0].phase = '下载中'
    const queuedClone = JSON.parse(JSON.stringify(persisted.tasks[0]))
    queuedClone.id = 'queued-task-0001'
    queuedClone.modelId = 'queued-auto-model'
    queuedClone.name = 'Queued Auto'
    queuedClone.status = 'queued'
    queuedClone.phase = '排队中'
    queuedClone.downloadedBytes = 0
    queuedClone.filesDone = 0
    delete queuedClone.usedSourceIndex
    queuedClone.plan.name = 'Queued Auto'
    persisted.tasks.push(queuedClone)
    await writeFile(file, JSON.stringify(persisted, null, 2), 'utf8')

    const store2 = makeStore(h.dataDir)
    await store2.load()
    const dm2 = new DownloadManager({ store: store2, catalog: disabledCatalog(), config: h.config })
    try {
      await dm2.init()
      const restored = dm2.get(task.id)!
      assert.equal(restored.status, 'paused', 'persisted downloading must be normalized to paused')
      assert.equal(restored.phase, '已暂停（应用重启）')
      assert.equal(restored.downloadedBytes, partialSize, 'progress is recovered from partial files')

      await dm2.waitForIdle(15_000)
      const auto = dm2.get('queued-task-0001')!
      assert.equal(auto.status, 'completed', `queued task should auto-start: ${auto.error ?? ''}`)
      assert.ok(store2.get('queued-auto-model'))
      assert.equal(dm2.get(task.id)!.status, 'paused', 'paused task must not auto-resume on restart')
      assert.equal(dm2.list().length, 2)

      const beforeResume = state.ranges.length
      const resumed = await dm2.action(task.id, 'resume')
      assert.equal(resumed.task?.status, 'queued')
      await dm2.waitForIdle(15_000)
      const done = dm2.get(task.id)!
      assert.equal(done.status, 'completed', `unexpected: ${done.error ?? ''}`)
      assert.equal(done.downloadedBytes, payload.length)
      const newRanges = state.ranges.slice(beforeResume)
      assert.ok(newRanges[0]!.range === `bytes=${partialSize}-`, `expected resume Range at ${partialSize}, got ${String(newRanges[0]!.range)}`)
      const installed = store2.get('restart-me')!
      assert.ok(installed)
      assert.equal(installed.verified, true)
      assert.deepEqual(await readFile(installed.primaryFile), payload)
      assert.equal(existsSync(path.join(h.dataDir, 'partial', task.id)), false)
      assert.equal(store2.list().length, 2)
    } finally {
      await dm2.dispose()
    }
  } finally {
    await dm1.dispose().catch(() => undefined)
    await cdn.close()
    await h.cleanup()
  }
})

test('enqueue rejects a plan with traversal paths and never writes outside the data directory', async () => {
  const badPlan: CatalogDownloadPlan = {
    kind: 'repo',
    source: 'huggingface',
    repoId: 'Evil/Model-GGUF',
    revision: 'a'.repeat(40),
    name: 'Evil',
    quant: 'Q4_K_M',
    quantLabel: 'Q4_K_M',
    files: [{ path: '../evil.gguf', sizeBytes: 16, sha256: 'a'.repeat(64) }],
    sizeBytes: 16,
    sources: [{ source: 'huggingface', repoId: 'Evil/Model-GGUF', revision: 'a'.repeat(40) }],
  }
  const stubCatalog = {
    async downloadPlan() { return badPlan },
    resolveFileRequest() { throw new Error('must not be called') },
  } as unknown as CatalogService
  const h = await makeHarness()
  const dm = new DownloadManager({ store: h.store, catalog: stubCatalog, config: h.config })
  try {
    await dm.init()
    await assert.rejects(
      dm.enqueue({ kind: 'repo', source: 'huggingface', repoId: 'Evil/Model-GGUF', quant: 'Q4_K_M' }),
      expectDownloadError('invalid_plan', '不安全'),
    )
    assert.equal(dm.list().length, 0)
    assert.deepEqual(await readdir(path.join(h.dataDir, 'models')), [])
    assert.equal(existsSync(path.join(h.dataDir, '..', 'evil.gguf')), false)
    // Traversal in the URL filename/name is neutralized by using a fixed internal file name.
    assert.equal(dm.list().length, 0)
  } finally {
    await dm.dispose()
    await h.cleanup()
  }
})

// ------------------------------------------------------- mmproj / vision pair

/** Repo plan with roles as the catalog layer would emit them. */
function repoPlan(options: { files: CatalogFile[]; [key: string]: unknown }): CatalogDownloadPlan {
  return {
    kind: 'repo',
    source: 'huggingface',
    repoId: 'Test/Demo-VL-GGUF',
    revision: 'd'.repeat(40),
    name: 'Demo-VL',
    quant: 'Q4_K_M',
    quantLabel: 'Q4_K_M',
    sources: [{ source: 'huggingface', repoId: 'Test/Demo-VL-GGUF', revision: 'd'.repeat(40) }],
    sizeBytes: options.files.reduce((sum, file) => sum + file.sizeBytes, 0),
    ...options,
  } as CatalogDownloadPlan
}

/** Minimal CatalogService stand-in: returns one fixed plan and resolves files to the mock CDN. */
function planCatalog(plan: CatalogDownloadPlan, cdnBase: string): { catalog: CatalogService; requests: CatalogFile[] } {
  const requests: CatalogFile[] = []
  const catalog = {
    async downloadPlan() {
      return plan
    },
    resolveFileRequest(_plan: CatalogDownloadPlan, file: CatalogFile, _sourceIndex = 0) {
      requests.push({ ...file })
      return {
        url: `${cdnBase}/cdn/${encodeURIComponent(file.path)}`,
        headers: {},
        source: 'huggingface',
        repoId: plan.repoId,
        revision: plan.revision,
      }
    },
  } as unknown as CatalogService
  return { catalog, requests }
}

test('repo download with mmproj: installs model + projector with roles, primaryFile, total size and image modality', async () => {
  const COMMIT = 'd'.repeat(40)
  const s1 = ggufBytes(64 * 1024, 101)
  const s2 = ggufBytes(32 * 1024, 102)
  const proj = ggufBytes(40 * 1024, 103)
  const modelPath1 = 'Q4_K_M/Demo-VL-Q4_K_M-00001-of-00002.gguf'
  const modelPath2 = 'Q4_K_M/Demo-VL-Q4_K_M-00002-of-00002.gguf'
  const mmprojPath = 'mmproj-F16.gguf'
  const state = newState({ [modelPath1]: s1, [modelPath2]: s2, [mmprojPath]: proj })
  const cdn = await startCdn(state)
  const plan = repoPlan({
    files: [
      { path: modelPath1, sizeBytes: s1.length, sha256: sha256(s1), role: 'model' },
      { path: modelPath2, sizeBytes: s2.length, sha256: sha256(s2) },
      { path: mmprojPath, sizeBytes: proj.length, sha256: sha256(proj), role: 'mmproj' },
    ],
  })
  const { catalog, requests } = planCatalog(plan, cdn.base)
  const h = await makeHarness()
  const dm = new DownloadManager({ store: h.store, catalog, config: h.config })
  try {
    await dm.init()
    const task = await dm.enqueue({ kind: 'repo', source: 'huggingface', repoId: 'Test/Demo-VL-GGUF', quant: 'Q4_K_M' })
    const total = s1.length + s2.length + proj.length
    assert.equal(task.filesTotal, 3, 'projector counts as one file')
    assert.equal(task.totalBytes, total, 'task total includes the projector')
    await dm.waitForIdle(15_000)
    const done = dm.get(task.id)!
    assert.equal(done.status, 'completed', `unexpected: ${done.error ?? ''}`)
    assert.equal(done.filesDone, 3)
    assert.equal(done.downloadedBytes, total)
    assert.equal(done.totalBytes, total)

    const installed = h.store.get(task.modelId)!
    assert.ok(installed)
    assert.equal(installed.files.length, 3)
    assert.deepEqual(installed.files.map(file => file.role), ['model', 'model', 'mmproj'])
    assert.deepEqual(installed.files.map(file => file.relativePath), [modelPath1, modelPath2, mmprojPath])
    assert.equal(installed.primaryFile, installed.files[0]!.path)
    assert.equal(installed.primaryFile.endsWith(path.join('Q4_K_M', 'Demo-VL-Q4_K_M-00001-of-00002.gguf')), true)
    assert.equal(installed.sizeBytes, total)
    assert.deepEqual(installed.inputModalities, ['text', 'image'])
    assert.equal(installed.verified, true)
    assert.equal(installed.managed, true)
    assert.equal(installed.revision, COMMIT)
    assert.equal(installed.files[0]!.sha256, sha256(s1))
    assert.equal(installed.files[1]!.sha256, sha256(s2))
    assert.equal(installed.files[2]!.sha256, sha256(proj), 'projector SHA-256 is verified and recorded')
    assert.deepEqual(await readFile(installed.files[2]!.path), proj)
    assert.deepEqual(await readFile(installed.primaryFile), s1)
    assert.deepEqual(requests.map(file => file.role ?? 'model'), ['model', 'model', 'mmproj'], 'role reaches resolveFileRequest')
    assert.equal(existsSync(path.join(h.dataDir, 'partial', task.id)), false)

    // The pair survives a store reload.
    const store2 = makeStore(h.dataDir)
    await store2.load()
    const reloaded = store2.get(task.modelId)!
    assert.deepEqual(reloaded.files.map(file => file.role), ['model', 'model', 'mmproj'])
    assert.deepEqual(reloaded.inputModalities, ['text', 'image'])
    assert.equal(reloaded.primaryFile, installed.primaryFile)
  } finally {
    await dm.dispose()
    await cdn.close()
    await h.cleanup()
  }
})

test('mmproj listed before the model: primaryFile still targets the model; URL downloads stay text-only', async () => {
  const proj = ggufBytes(24 * 1024, 111)
  const model = ggufBytes(48 * 1024, 112)
  const direct = ggufBytes(20 * 1024, 113)
  const state = newState({ 'mmproj-F16.gguf': proj, 'Vision-7B-Q4_K_M.gguf': model, 'direct.gguf': direct })
  const cdn = await startCdn(state)
  const plan = repoPlan({
    name: 'Vision First',
    quant: 'Q4_K_M',
    sources: [{ source: 'huggingface', repoId: 'Test/Demo-VL-GGUF', revision: 'd'.repeat(40) }],
    files: [
      { path: 'mmproj-F16.gguf', sizeBytes: proj.length, sha256: sha256(proj), role: 'mmproj' },
      { path: 'Vision-7B-Q4_K_M.gguf', sizeBytes: model.length, sha256: sha256(model), role: 'model' },
    ],
  })
  const { catalog } = planCatalog(plan, cdn.base)
  const h = await makeHarness()
  const dm = new DownloadManager({ store: h.store, catalog, config: h.config })
  try {
    await dm.init()
    const task = await dm.enqueue({ kind: 'repo', source: 'huggingface', repoId: 'Test/Demo-VL-GGUF', quant: 'Q4_K_M' })
    await dm.waitForIdle(15_000)
    assert.equal(dm.get(task.id)!.status, 'completed', dm.get(task.id)!.error ?? '')
    const installed = h.store.get(task.modelId)!
    assert.deepEqual(installed.files.map(file => file.role), ['mmproj', 'model'])
    assert.equal(installed.primaryFile, installed.files[1]!.path, 'primaryFile must be the first role=model file, not index 0')
    assert.equal(path.basename(installed.primaryFile), 'Vision-7B-Q4_K_M.gguf')
    assert.equal(installed.sizeBytes, proj.length + model.length)
    assert.deepEqual(installed.inputModalities, ['text', 'image'])
    assert.equal(installed.verified, true)

    // Single URL download: pure text, role model, text-only modality.
    const urlTask = await dm.enqueue({ kind: 'url', url: `${cdn.base}/cdn/direct.gguf`, name: 'Direct GGUF', sha256: sha256(direct) })
    await dm.waitForIdle(15_000)
    assert.equal(dm.get(urlTask.id)!.status, 'completed', dm.get(urlTask.id)!.error ?? '')
    const urlModel = h.store.get(urlTask.modelId)!
    assert.equal(urlModel.files.length, 1)
    assert.equal(urlModel.files[0]!.role, 'model')
    assert.equal(urlModel.primaryFile, urlModel.files[0]!.path)
    assert.deepEqual(urlModel.inputModalities, ['text'])
    assert.equal(urlModel.verified, true)
    assert.equal(urlModel.sizeBytes, direct.length)
    assert.deepEqual(await readFile(urlModel.primaryFile), direct)
  } finally {
    await dm.dispose()
    await cdn.close()
    await h.cleanup()
  }
})

test('restart + resume keep mmproj roles in the stored plan and finish the paired install', async () => {
  const model = ggufBytes(320 * 1024, 121)
  const proj = ggufBytes(64 * 1024, 122)
  const modelPath = 'Q4_K_M/Demo-VL-Q4_K_M.gguf'
  const mmprojPath = 'mmproj-F16.gguf'
  const state = newState({ [modelPath]: model, [mmprojPath]: proj })
  state.chunkSize = 16 * 1024
  state.throttleMs = 12
  const cdn = await startCdn(state)
  const plan = repoPlan({
    files: [
      { path: modelPath, sizeBytes: model.length, sha256: sha256(model), role: 'model' },
      { path: mmprojPath, sizeBytes: proj.length, sha256: sha256(proj), role: 'mmproj' },
    ],
  })
  const { catalog } = planCatalog(plan, cdn.base)
  const h = await makeHarness()
  const downloadsFile = path.join(h.dataDir, 'downloads', 'downloads.json')
  const dm1 = new DownloadManager({ store: h.store, catalog, config: h.config })
  try {
    await dm1.init()
    const task = await dm1.enqueue({ kind: 'repo', source: 'huggingface', repoId: 'Test/Demo-VL-GGUF', quant: 'Q4_K_M' })
    await waitFor(() => {
      const current = dm1.get(task.id)
      if (current !== undefined && (current.status === 'error' || current.status === 'completed')) {
        throw new Error(`task ended before a mid-download snapshot: ${current.status} ${current.error ?? ''}`)
      }
      return current !== undefined && current.status === 'downloading' && current.downloadedBytes >= 96_000
    }, 8000, 'mid-download progress')
    await dm1.dispose()
    assert.equal(dm1.get(task.id)!.status, 'paused')
    const parked = JSON.parse(await readFile(downloadsFile, 'utf8'))
    assert.equal(parked.tasks[0].plan.kind, 'repo')
    assert.deepEqual(parked.tasks[0].plan.plan.files.map((file: CatalogFile) => file.role), ['model', 'mmproj'])
    assert.equal(parked.tasks[0].plan.plan.sizeBytes, model.length + proj.length)

    const store2 = makeStore(h.dataDir)
    await store2.load()
    const dm2 = new DownloadManager({ store: store2, catalog, config: h.config })
    try {
      await dm2.init()
      // validateStoredPlan must keep the projector role across the reload.
      const afterInit = JSON.parse(await readFile(downloadsFile, 'utf8'))
      assert.deepEqual(afterInit.tasks[0].plan.plan.files.map((file: CatalogFile) => file.role), ['model', 'mmproj'])
      assert.equal(dm2.get(task.id)!.status, 'paused')
      const beforeResume = state.ranges.length
      await dm2.action(task.id, 'resume')
      await dm2.waitForIdle(15_000)
      const done = dm2.get(task.id)!
      assert.equal(done.status, 'completed', `unexpected: ${done.error ?? ''}`)
      assert.equal(done.filesDone, 2)
      assert.equal(done.downloadedBytes, model.length + proj.length)
      const resumedRequests = state.ranges.slice(beforeResume)
      assert.ok(resumedRequests.some(entry => entry.range !== null), 'resume should continue the interrupted model shard with Range')
      const installed = store2.get(task.modelId)!
      assert.ok(installed)
      assert.deepEqual(installed.files.map(file => file.role), ['model', 'mmproj'])
      assert.equal(installed.primaryFile, installed.files[0]!.path)
      assert.equal(installed.sizeBytes, model.length + proj.length)
      assert.deepEqual(installed.inputModalities, ['text', 'image'])
      assert.equal(installed.verified, true)
      assert.deepEqual(await readFile(installed.files[1]!.path), proj)
      assert.deepEqual(await readFile(installed.primaryFile), model)
    } finally {
      await dm2.dispose()
    }
  } finally {
    await dm1.dispose().catch(() => undefined)
    await cdn.close()
    await h.cleanup()
  }
})

test('mmproj SHA-256 mismatch fails without installing; repairing the source and retrying installs the pair', async () => {
  const model = ggufBytes(40 * 1024, 131)
  const proj = ggufBytes(24 * 1024, 132)
  const badProj = Buffer.from(proj)
  badProj[badProj.length - 1] = badProj[badProj.length - 1]! ^ 0xff // same size, wrong digest
  const modelPath = 'Q4_K_M/Demo-VL-Q4_K_M.gguf'
  const mmprojPath = 'mmproj-F16.gguf'
  const state = newState({ [modelPath]: model, [mmprojPath]: badProj })
  const cdn = await startCdn(state)
  const plan = repoPlan({
    files: [
      { path: modelPath, sizeBytes: model.length, sha256: sha256(model), role: 'model' },
      { path: mmprojPath, sizeBytes: proj.length, sha256: sha256(proj), role: 'mmproj' },
    ],
  })
  const { catalog } = planCatalog(plan, cdn.base)
  const h = await makeHarness()
  const dm = new DownloadManager({ store: h.store, catalog, config: h.config })
  try {
    await dm.init()
    const task = await dm.enqueue({ kind: 'repo', source: 'huggingface', repoId: 'Test/Demo-VL-GGUF', quant: 'Q4_K_M' })
    await dm.waitForIdle(15_000)
    const failed = dm.get(task.id)!
    assert.equal(failed.status, 'error')
    assert.match(failed.error ?? '', /SHA-256 校验失败/)
    assert.equal(h.store.get(task.modelId), undefined, 'no model may be registered when the projector fails verification')
    assert.deepEqual(await readdir(path.join(h.dataDir, 'models')), [])
    assert.equal(existsSync(path.join(h.dataDir, 'partial', task.id, '1.part')), false, 'corrupt projector partial is removed')
    assert.equal(existsSync(path.join(h.dataDir, 'partial', task.id, '0.part')), true, 'valid model partial is kept for retry')
    const persisted = JSON.parse(await readFile(path.join(h.dataDir, 'downloads', 'downloads.json'), 'utf8'))
    assert.deepEqual(persisted.tasks[0].plan.plan.files.map((file: CatalogFile) => file.role), ['model', 'mmproj'])

    // Repair the served projector (the pinned manifest digest never changed).
    state.payloads.set(mmprojPath, proj)
    await dm.action(task.id, 'retry')
    await dm.waitForIdle(15_000)
    const done = dm.get(task.id)!
    assert.equal(done.status, 'completed', `unexpected: ${done.error ?? ''}`)
    const installed = h.store.get(task.modelId)!
    assert.deepEqual(installed.files.map(file => file.role), ['model', 'mmproj'])
    assert.equal(installed.primaryFile, installed.files[0]!.path)
    assert.equal(installed.files[1]!.sha256, sha256(proj))
    assert.deepEqual(installed.inputModalities, ['text', 'image'])
    assert.equal(installed.verified, true)
  } finally {
    await dm.dispose()
    await cdn.close()
    await h.cleanup()
  }
})

test('enqueue rejects invalid roles, traversal through an mmproj path and plans without a model file', async () => {
  const sha = 'b'.repeat(64)
  const h = await makeHarness()
  try {
    const invalidRolePlan = repoPlan({
      files: [
        { path: 'model.gguf', sizeBytes: 100, sha256: sha, role: 'model' },
        { path: 'mmproj-F16.gguf', sizeBytes: 100, sha256: sha, role: 'vision' as never },
      ],
    })
    const traversalPlan = repoPlan({
      files: [
        { path: 'model.gguf', sizeBytes: 100, sha256: sha, role: 'model' },
        { path: '../evil-mmproj.gguf', sizeBytes: 100, sha256: sha, role: 'mmproj' },
      ],
    })
    const projectorOnlyPlan = repoPlan({
      files: [{ path: 'mmproj-F16.gguf', sizeBytes: 100, sha256: sha, role: 'mmproj' }],
    })
    const cases: Array<{ label: string; plan: CatalogDownloadPlan; code: string; fragment: string }> = [
      { label: 'invalid role', plan: invalidRolePlan, code: 'invalid_plan', fragment: '角色' },
      { label: 'traversal mmproj path', plan: traversalPlan, code: 'invalid_plan', fragment: '不安全' },
      { label: 'no model file', plan: projectorOnlyPlan, code: 'invalid_plan', fragment: '缺少主模型' },
    ]
    for (const entry of cases) {
      const dm = new DownloadManager({ store: h.store, catalog: planCatalog(entry.plan, 'http://127.0.0.1:9').catalog, config: h.config })
      try {
        await dm.init()
        await assert.rejects(
          dm.enqueue({ kind: 'repo', source: 'huggingface', repoId: 'Test/Demo-VL-GGUF', quant: 'Q4_K_M' }),
          expectDownloadError(entry.code, entry.fragment),
          entry.label,
        )
        assert.equal(dm.list().length, 0, entry.label)
      } finally {
        await dm.dispose()
      }
    }
    assert.deepEqual(await readdir(path.join(h.dataDir, 'models')), [])
    assert.equal(existsSync(path.join(h.dataDir, 'evil-mmproj.gguf')), false)
    assert.equal(existsSync(path.join(h.dataDir, '..', 'evil-mmproj.gguf')), false)

    // A persisted plan whose file role was tampered with is dropped on restore.
    const badStored = {
      version: 1,
      tasks: [{
        id: 'bad-role-task-0001',
        modelId: 'bad-role-model',
        name: 'Bad Role',
        source: 'huggingface',
        totalBytes: 100,
        downloadedBytes: 0,
        status: 'paused',
        phase: '已暂停',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        filesTotal: 1,
        filesDone: 0,
        plan: {
          kind: 'repo',
          plan: {
            kind: 'repo',
            source: 'huggingface',
            repoId: 'Test/Bad-GGUF',
            revision: 'a'.repeat(40),
            name: 'Bad Role',
            quant: 'Q4_K_M',
            quantLabel: 'Q4_K_M',
            files: [{ path: 'model.gguf', sizeBytes: 100, sha256: 'a'.repeat(64), role: 'vision' }],
            sizeBytes: 100,
            sources: [{ source: 'huggingface', repoId: 'Test/Bad-GGUF', revision: 'a'.repeat(40) }],
          },
        },
      }],
    }
    await writeFile(path.join(h.dataDir, 'downloads', 'downloads.json'), JSON.stringify(badStored, null, 2), 'utf8')
    const dm2 = new DownloadManager({ store: h.store, catalog: disabledCatalog(), config: h.config })
    try {
      await dm2.init()
      assert.equal(dm2.list().length, 0, 'persisted plan with an invalid role must be rejected on restore')
    } finally {
      await dm2.dispose()
    }
  } finally {
    await h.cleanup()
  }
})

test('asset bundle: adopts an existing folder once, resumes and verifies in place, never installs a model', async () => {
  const engine = Buffer.alloc(48 * 1024, 0x45) // not a GGUF: bundles must not require GGUF magic
  const model = ggufBytes(96 * 1024, 19)
  const state = newState({ 'bundle-engine.bin': engine, 'bundle-model.gguf': model })
  const cdn = await startCdn(state)
  const h = await makeHarness()
  const preset: BundlePreset = {
    id: 'test-kit',
    taskId: 'bundle-test-kit',
    modelId: 'test-bundle-model',
    name: 'Test 8GB Kit',
    targetDir: 'test-kit-assets',
    source: 'huggingface',
    quant: 'UD-IQ4_XS',
    vendor: 'Test 8GB',
    description: 'Test bundle',
    files: [
      { path: 'engine/engine.bin', url: `${cdn.base}/cdn/bundle-engine.bin`, sizeBytes: engine.length, sha256: sha256(engine) },
      { path: 'models/model.gguf', url: `${cdn.base}/cdn/bundle-model.gguf`, sizeBytes: model.length, sha256: sha256(model) },
    ],
  }
  const targetDir = path.join(h.dataDir, 'test-kit-assets')
  await mkdir(path.join(targetDir, 'engine'), { recursive: true })
  await mkdir(path.join(targetDir, 'models'), { recursive: true })
  await writeFile(path.join(targetDir, 'engine', 'engine.bin'), engine)
  const half = Math.floor(model.length / 2)
  await writeFile(path.join(targetDir, 'models', 'model.gguf'), model.subarray(0, half))
  let changed = 0
  const dm = new DownloadManager({
    store: h.store,
    catalog: disabledCatalog(),
    config: h.config,
    bundles: [preset],
    onModelsChanged: () => { changed += 1 },
  })
  try {
    await dm.init()
    const adopted = dm.get('bundle-test-kit')
    assert.ok(adopted, 'existing folder should be adopted as a download task')
    assert.equal(dm.list().length, 1)
    assert.equal(adopted.name, 'Test 8GB Kit')
    assert.equal(adopted.filesTotal, 2)
    assert.equal(adopted.source, 'huggingface')
    await dm.waitForIdle(10_000)
    const done = dm.get('bundle-test-kit')!
    assert.equal(done.status, 'completed')
    assert.equal(done.filesDone, 2)
    assert.equal(done.totalBytes, engine.length + model.length)
    assert.equal(done.downloadedBytes, engine.length + model.length)
    assert.deepEqual(await readFile(path.join(targetDir, 'engine', 'engine.bin')), engine)
    assert.deepEqual(await readFile(path.join(targetDir, 'models', 'model.gguf')), model)
    assert.ok(state.ranges.some(entry => entry.name === 'bundle-model.gguf' && entry.range === `bytes=${half}-`), 'partial bundle file should resume with Range')
    assert.equal(h.store.list().some(item => item.id === 'test-bundle-model'), false, 'bundle must not be installed as a model')
    assert.equal(existsSync(path.join(h.dataDir, 'models', 'test-bundle-model')), false)
    assert.equal(changed, 0, 'bundle completion must not toggle models')
    const persisted = JSON.parse(await readFile(path.join(h.dataDir, 'downloads', 'downloads.json'), 'utf8'))
    const saved = persisted.tasks.find((task: { id: string }) => task.id === 'bundle-test-kit')
    assert.equal(saved.status, 'completed')
    assert.equal('plan' in saved, false)
    const marker = JSON.parse(await readFile(path.join(h.dataDir, 'downloads', 'bundles.json'), 'utf8'))
    assert.deepEqual(marker.adopted, ['test-kit'])

    // Dismiss keeps the downloaded bundle files; a restart does not re-adopt it.
    await dm.action('bundle-test-kit', 'dismiss')
    await dm.dispose()
    assert.deepEqual(await readFile(path.join(targetDir, 'models', 'model.gguf')), model)
    const dm2 = new DownloadManager({ store: h.store, catalog: disabledCatalog(), config: h.config, bundles: [preset] })
    try {
      await dm2.init()
      assert.equal(dm2.list().length, 0, 'dismissed bundle must not be adopted again')
    } finally {
      await dm2.dispose()
    }
  } finally {
    await dm.dispose()
    await cdn.close()
    await h.cleanup()
  }
})

test('Strata Qwen4 bundle preset: six pinned files, safe relative paths and upstream checksums', () => {
  const bundle = STRATA_QWEN4_BUNDLE
  assert.equal(BUNDLE_PRESETS.includes(bundle), true)
  assert.equal(bundle.targetDir, 'qwen4-8gb-strata')
  assert.equal(bundle.files.length, 6)
  assert.equal(bundle.files.reduce((sum, file) => sum + file.sizeBytes, 0), 35_580_272_742)
  const paths = new Set(bundle.files.map(file => file.path))
  assert.equal(paths.size, bundle.files.length)
  for (const file of bundle.files) {
    assert.match(file.path, /^[A-Za-z0-9._/-]+$/)
    assert.equal(file.path.includes('..'), false)
    assert.match(file.sha256, /^[0-9a-f]{64}$/)
    assert.equal(new URL(file.url).protocol, 'https:')
    assert.ok(file.sizeBytes > 0)
  }
  assert.ok(paths.has('engine/strata-engine-0.1.84-windows-x86_64-cuda-cuda13.tar.gz'))
  assert.ok(paths.has('engine/Strata-0.2.34-windows-x64-setup.exe'))
  assert.ok(paths.has('models/MTP/mtp-Qwen4-35B-A3B-Q8_0.gguf'))
  assert.ok(paths.has('models/mmproj-F16.gguf'))
  assert.ok(paths.has('models/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf'))
  assert.ok(paths.has('models/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf'))
})
