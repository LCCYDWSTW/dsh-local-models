/**
 * Opt-in end-to-end integration test for local vision:
 * DSH message with an image block -> LocalModelsAdapter -> attachment reader ->
 * real llama-server router with a paired mmproj -> image recognition answer.
 *
 * It is skipped unless both `DSH_LOCAL_MODELS_TEST_VISION_GGUF` and
 * `DSH_LOCAL_MODELS_TEST_VISION_MMPROJ` point at real files. The default CI
 * run therefore stays offline and fast; a local run can enable the real test
 * with e.g. the SmolVLM-256M Q8_0 model and its Q8_0 projector.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { GenerateOptions, RequestMessage, StreamChunk } from '@deepseek-ai/dsh-llm'

import { LocalModelsAdapter } from '../src/host/adapter.js'
import { resolveConfig } from '../src/host/config.js'
import type { AttachmentStoreLike } from '../src/host/history.js'
import { LocalModelsRuntime } from '../src/host/runtime.js'
import { ModelStore } from '../src/host/store.js'

const MODEL_ID = 'smolvlm-vision-it'
const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'vision-red-42.png')

function envFile(name: string): string | undefined {
  const value = process.env[name]?.trim()
  if (value === undefined || value === '') return undefined
  try {
    const entry = statSync(value)
    if (!entry.isFile() || entry.size < 1024) return undefined
    return path.resolve(value)
  } catch {
    return undefined
  }
}

function imageMessage(text: string): RequestMessage {
  return {
    id: `vision-${text.slice(0, 12)}`,
    role: 'user',
    source: { kind: 'user' },
    content: [
      { type: 'text', text },
      {
        type: 'image',
        attachment: {
          attachmentId: 'sha256:vision-test-red-42',
          mediaType: 'image/png',
          bytes: readFileSync(FIXTURE).length,
          width: 512,
          height: 384,
          name: 'vision-red-42.png',
        },
      },
    ],
  } as unknown as RequestMessage
}

async function ask(
  adapter: LocalModelsAdapter,
  text: string,
  signal: AbortSignal,
): Promise<string> {
  const options: GenerateOptions = {
    provider: 'local-models',
    model: MODEL_ID,
    messages: [imageMessage(text)],
    maxTokens: 48,
    temperature: 0,
    signal,
  }
  let answer = ''
  let finish: Extract<StreamChunk, { type: 'finish' }> | undefined
  for await (const chunk of adapter.stream(options)) {
    if (chunk.type === 'text-delta') answer += chunk.text
    if (chunk.type === 'finish') finish = chunk
  }
  assert.ok(finish !== undefined, 'the stream ends with one finish chunk')
  if (finish.reason.kind === 'error') {
    assert.fail(`vision request failed: ${finish.reason.failure.code}: ${finish.reason.failure.message}`)
  }
  assert.equal(finish.reason.kind, 'stop', 'a vision answer should complete normally')
  return answer.trim()
}

test('managed llama-server vision: DSH adapter reads a real image through mmproj', { timeout: 240_000 }, async (t) => {
  const main = envFile('DSH_LOCAL_MODELS_TEST_VISION_GGUF')
  const mmproj = envFile('DSH_LOCAL_MODELS_TEST_VISION_MMPROJ')
  if (main === undefined || mmproj === undefined) {
    t.skip('set DSH_LOCAL_MODELS_TEST_VISION_GGUF and DSH_LOCAL_MODELS_TEST_VISION_MMPROJ to enable the real vision integration test')
    return
  }
  if (!existsSync(FIXTURE)) {
    t.skip(`vision fixture missing: ${FIXTURE}`)
    return
  }

  const root = mkdtempSync(path.join(tmpdir(), 'dsh-lm-vision-it-'))
  const dataDir = path.join(root, 'data')
  const store = new ModelStore({
    dataDir,
    defaultContextWindow: 4096,
    defaultMaxTokens: 64,
    defaultMode: 'light',
  })
  const config = resolveConfig({
    dataDir,
    contextWindow: 4096,
    maxTokens: 64,
    maxLoadedModels: 1,
    runtime: {
      executable: '',
      extraArgs: [],
      startupTimeoutSeconds: 120,
      memoryMarginMiB: 256,
    },
  })
  const runtime = new LocalModelsRuntime({ config, store, logger: { info: () => {}, warn: () => {} } })

  const imageBytes = readFileSync(FIXTURE)
  const reads: Array<{ target: { width: number; height: number; maxImageBytes: number; imageTargetBytes: number } }> = []
  const attachments: AttachmentStoreLike = {
    readImageRequest(ref, target) {
      assert.equal(ref.attachmentId, 'sha256:vision-test-red-42')
      assert.equal(ref.mediaType, 'image/png')
      reads.push({ target })
      return {
        data: imageBytes,
        mediaType: 'image/png',
        bytes: imageBytes.length,
        width: 512,
        height: 384,
      }
    },
  }

  try {
    await runtime.init()
    if (!runtime.info().available) {
      t.skip(`no llama-server runtime detected (${runtime.info().message ?? 'not found'})`)
      return
    }
    const mainSize = statSync(main).size
    const mmprojSize = statSync(mmproj).size
    await store.add(store.prepare({
      id: MODEL_ID,
      name: 'SmolVLM-256M vision test',
      source: 'local',
      files: [
        { role: 'model', path: main, sizeBytes: mainSize },
        { role: 'mmproj', path: mmproj, sizeBytes: mmprojSize },
      ],
      primaryFile: main,
      contextWindow: 4096,
      maxTokens: 64,
      mode: 'light',
      inputModalities: ['text', 'image'],
      sizeBytes: mainSize + mmprojSize,
      managed: false,
      verified: true,
    }))

    const adapter = new LocalModelsAdapter({
      providerName: '本地模型',
      runtime,
      models: store,
      lightSystemPrompt: 'You are a helpful vision assistant. Answer very briefly.',
      resolveAttachments: () => attachments,
    })

    const listed = await adapter.listModels('local-models')
    assert.deepEqual(listed.find(entry => entry.id === MODEL_ID)?.inputModalities, ['text', 'image'])
    const resolved = await adapter.resolveModel('local-models', MODEL_ID)
    assert.deepEqual(resolved.inputModalities, ['text', 'image'])

    const controller = new AbortController()
    const number = await ask(adapter, 'What number is written in the image? Reply with just the number.', controller.signal)
    assert.match(number, /\b42\b/, `expected the model to read 42 from the image, got: ${JSON.stringify(number)}`)

    const background = await ask(adapter, 'What is the main background color of the image? Reply with one word.', controller.signal)
    assert.match(background.toLowerCase(), /red/, `expected the model to see the red background, got: ${JSON.stringify(background)}`)

    assert.equal(reads.length, 2, 'each image-bearing request asks the attachment service once')
    assert.deepEqual(reads[0]?.target, { width: 512, height: 384, maxImageBytes: 4 * 1024 * 1024, imageTargetBytes: 3 * 1024 * 1024 })
    assert.equal(runtime.states()[MODEL_ID]?.state, 'loaded')

    await runtime.stopModel(MODEL_ID)
    assert.equal(runtime.states()[MODEL_ID]?.state, 'unloaded')
  } finally {
    await runtime.dispose().catch(() => undefined)
    rmSync(root, { recursive: true, force: true })
  }
})
