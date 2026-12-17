/**
 * End-to-end integration test for the managed llama-server runtime.
 *
 * It never assumes a fixed machine path: it uses a test GGUF named by
 * `DSH_LOCAL_MODELS_TEST_GGUF` (or `DSH_TEST_GGUF`). When no runtime is
 * detected or no test GGUF exists, the test is skipped, not failed.
 *
 * The test model `Qwen3-1.7B-Q4_K_M.gguf` is small enough for a quick load;
 * the whole suite can take ~45 seconds because it exercises real load/unload
 * cycles, concurrency, cancellation, and failure diagnosis.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { resolveConfig } from '../src/host/config.js'
import { LocalModelsRuntime, RuntimeError } from '../src/host/runtime.js'
import { ModelStore } from '../src/host/store.js'

/** Locate a GGUF for the integration run without making it a hard requirement. */
function findTestGguf(): string | undefined {
  const env = process.env.DSH_LOCAL_MODELS_TEST_GGUF ?? process.env.DSH_TEST_GGUF
  const candidates = env === undefined || env.trim() === '' ? [] : [env.trim()]
  for (const candidate of candidates) {
    try {
      const entry = statSync(candidate)
      if (entry.isFile() && entry.size > 1_048_576) return path.resolve(candidate)
    } catch {
      // Try the next optional location.
    }
  }
  return undefined
}

test('managed llama-server runtime: load, chat, unload, cancel, diagnose, dispose', { timeout: 240_000 }, async (t) => {
  const gguf = findTestGguf()
  if (gguf === undefined) {
    t.skip('no test GGUF found (set DSH_LOCAL_MODELS_TEST_GGUF to enable the integration test)')
    return
  }

  const root = mkdtempSync(path.join(tmpdir(), 'dsh-lm-runtime-it-'))
  const dataDir = path.join(root, 'data')
  const store = new ModelStore({
    dataDir,
    defaultContextWindow: 8192,
    defaultMaxTokens: 256,
    defaultMode: 'light',
  })
  const config = resolveConfig({
    dataDir,
    runtime: {
      executable: '',
      extraArgs: [],
      startupTimeoutSeconds: 90,
      memoryMarginMiB: 256,
    },
  })

  let loadPosts = 0
  let unloadPosts = 0
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url.endsWith('/models/load')) loadPosts += 1
    if (url.includes('/models/unload')) unloadPosts += 1
    return await fetch(input as Parameters<typeof fetch>[0], init)
  }) as typeof fetch

  const logLines: string[] = []
  const runtime = new LocalModelsRuntime({
    config,
    store,
    fetchImpl,
    logger: {
      info: (message: string) => { logLines.push(message) },
      warn: (message: string) => { logLines.push(message) },
    },
  })

  try {
    await runtime.init()
    const initial = runtime.info()
    if (!initial.available) {
      t.skip(`no llama-server runtime detected (${initial.message ?? 'not found'})`)
      return
    }
    assert.equal(initial.ready, false)
    assert.ok(initial.executablePath !== undefined)
    assert.match(initial.executablePath, /llama-server(\.exe)?$/i)
    assert.ok(initial.version !== undefined || initial.build !== undefined)
    assert.equal(initial.platform, process.platform)

    const hardware = await runtime.sampleHardware()
    assert.ok(hardware.totalMemoryBytes > 0)
    assert.equal(hardware.platform, process.platform)
    assert.ok(hardware.cpu !== undefined || hardware.gpuName !== undefined || hardware.vramBytes === undefined)

    const sizeBytes = statSync(gguf).size
    await store.add(store.prepare({
      id: 'qwen-test',
      name: 'Qwen3 1.7B Test',
      source: 'local',
      files: [{ role: 'model', path: gguf, sizeBytes }],
      primaryFile: gguf,
      managed: false,
      verified: true,
    }))
    assert.equal(runtime.states()['qwen-test']?.state, 'unloaded')

    // --- start / load ---------------------------------------------------------
    await runtime.startModel('qwen-test')
    assert.equal(runtime.states()['qwen-test']?.state, 'loaded')
    assert.equal(runtime.info().ready, true)
    assert.equal(loadPosts, 1)

    const endpoint = await runtime.ensureModelLoaded('qwen-test')
    assert.match(endpoint.baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.ok(endpoint.apiKey.length >= 16)
    assert.equal(runtime.states()['qwen-test']?.state, 'loaded')
    assert.equal(loadPosts, 1, 'ensure on an already loaded model must not POST load again')
    // The key is only handed to the adapter endpoint, never to info() or logs.
    assert.equal(JSON.stringify(runtime.info()).includes(endpoint.apiKey), false)
    assert.equal(logLines.join('\n').includes(endpoint.apiKey), false)
    assert.equal(JSON.stringify(runtime.states()).includes(endpoint.apiKey), false)

    // Router requires auth on /models but /health is public.
    const noAuth = await fetch(`${endpoint.baseUrl}/models`)
    assert.equal(noAuth.status, 401)
    const health = await fetch(`${endpoint.baseUrl}/health`)
    assert.equal(health.status, 200)

    // --- real generation ------------------------------------------------------
    const chat = await fetch(`${endpoint.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${endpoint.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'qwen-test',
        messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
        max_tokens: 8,
        temperature: 0,
        stream: false,
      }),
    })
    assert.equal(chat.status, 200)
    const completion = await chat.json() as { choices?: Array<{ message?: { content?: unknown } }> }
    assert.ok(Array.isArray(completion.choices) && completion.choices.length > 0)
    assert.equal(typeof completion.choices[0]?.message?.content, 'string')

    // --- stop / unload --------------------------------------------------------
    await runtime.stopModel('qwen-test')
    assert.equal(runtime.states()['qwen-test']?.state, 'unloaded')
    assert.ok(unloadPosts >= 1)
    assert.equal(runtime.info().ready, true, 'router stays alive after unloading one model')

    // --- concurrent ensure deduplicates the in-flight load --------------------
    const loadBeforeConcurrent = loadPosts
    const [first, second] = await Promise.all([
      runtime.ensureModelLoaded('qwen-test'),
      runtime.ensureModelLoaded('qwen-test'),
    ])
    assert.deepEqual(first, second)
    assert.equal(loadPosts - loadBeforeConcurrent, 1)
    assert.equal(runtime.states()['qwen-test']?.state, 'loaded')

    // --- abort while waiting: rejects promptly, shared load continues --------
    await runtime.stopModel('qwen-test')
    const controller = new AbortController()
    const aborted = runtime.ensureModelLoaded('qwen-test', controller.signal)
    setTimeout(() => { controller.abort() }, 120)
    await assert.rejects(aborted, (error: unknown) => error instanceof Error && error.name === 'AbortError')
    const afterAbort = await runtime.ensureModelLoaded('qwen-test')
    assert.ok(afterAbort.baseUrl.startsWith('http://127.0.0.1:'))
    assert.equal(runtime.states()['qwen-test']?.state, 'loaded')
    assert.equal(runtime.states()['qwen-test']?.message, undefined)

    // --- unloadAll and preset reload ------------------------------------------
    await runtime.unloadAll()
    assert.equal(runtime.states()['qwen-test']?.state, 'unloaded')
    assert.equal(runtime.info().ready, true)

    await runtime.reloadModels()
    assert.equal(runtime.info().ready, true)
    assert.equal(runtime.states()['qwen-test']?.state, 'unloaded')
    assert.equal(existsSync(runtime.presetFile), true)

    // --- failure diagnosis: corrupt GGUF --------------------------------------
    const brokenPath = path.join(root, 'broken.gguf')
    writeFileSync(brokenPath, 'not a gguf file')
    await store.add(store.prepare({
      id: 'broken-test',
      name: 'Broken Test',
      source: 'local',
      files: [{ role: 'model', path: brokenPath, sizeBytes: statSync(brokenPath).size }],
      primaryFile: brokenPath,
      managed: false,
      verified: false,
    }))
    let brokenError: unknown
    try {
      await runtime.startModel('broken-test')
    } catch (error) {
      brokenError = error
    }
    assert.ok(brokenError instanceof RuntimeError, `expected RuntimeError, got ${String(brokenError)}`)
    assert.equal(brokenError.code, 'MODEL_LOAD_FAILED')
    const brokenState = runtime.states()['broken-test']
    assert.equal(brokenState?.state, 'error')
    assert.match(brokenState?.message ?? '', /broken-test/)
    assert.match(brokenState?.message ?? '', /退出码|加载失败/)
    assert.match(brokenState?.message ?? '', /invalid magic|failed to load|error|GGUF/i)
    assert.equal(runtime.info().ready, true, 'router survives a failed model load')

    // Stopping a failed model clears the error state.
    await runtime.stopModel('broken-test')
    assert.equal(runtime.states()['broken-test']?.state, 'unloaded')

    // --- failure diagnosis: missing file (no router request) ------------------
    const missingPath = path.join(root, 'missing-model.gguf')
    await store.add(store.prepare({
      id: 'missing-test',
      name: 'Missing Test',
      source: 'local',
      files: [{ role: 'model', path: missingPath, sizeBytes: 0 }],
      primaryFile: missingPath,
      managed: false,
      verified: false,
    }))
    assert.equal(runtime.states()['missing-test']?.state, 'missing')
    const loadBeforeMissing = loadPosts
    await assert.rejects(
      runtime.startModel('missing-test'),
      (error: unknown) => error instanceof RuntimeError && error.code === 'MODEL_FILE_MISSING',
    )
    assert.equal(runtime.states()['missing-test']?.state, 'missing')
    assert.equal(loadPosts, loadBeforeMissing)

    // --- dispose frees the router, its children, and generated state ----------
    const finalEndpoint = await runtime.ensureModelLoaded('qwen-test')
    assert.equal(runtime.states()['qwen-test']?.state, 'loaded')
    await runtime.dispose()
    await runtime.dispose() // idempotent
    assert.equal(runtime.info().ready, false)
    assert.equal(runtime.states()['qwen-test']?.state, 'unloaded')
    assert.equal(existsSync(runtime.presetFile), false)
    await assert.rejects(
      fetch(`${finalEndpoint.baseUrl}/health`, { signal: AbortSignal.timeout(2_000) }),
    )
    assert.equal(logLines.join('\n').includes(finalEndpoint.apiKey), false)
    // Intentional teardown is not a crash: no unexpected-exit warning may be
    // logged during dispose.
    assert.equal(logLines.some(line => line.includes('意外退出')), false)
  } finally {
    await runtime.dispose().catch(() => undefined)
    rmSync(root, { recursive: true, force: true })
  }
})
