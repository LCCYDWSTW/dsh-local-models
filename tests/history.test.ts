/**
 * Focused tests for vision-model input support in history.ts: capability
 * advertisement, request-image target budgets, attachment-service resolution,
 * light/standard image_url content, placeholders for offloaded and non-user
 * images, text-only fallbacks and clear failures when attachments are absent.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'

import { LlmError } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, RequestMessage } from '@deepseek-ai/dsh-llm'

import {
  IMAGE_REQUEST_LIMITS,
  buildChatRequest,
  collectRetainedImageRefs,
  imageRequestTargetFor,
  mapDshMessages,
  modelInputModalities,
  prepareChatRequest,
  prepareImageUrls,
  reasoningRequestFields,
  supportsImageInput,
  type AttachmentStoreLike,
  type ImageAttachmentRefLike,
  type ImageRequestTargetLike,
  type RequestImageAttachmentLike,
} from '../src/host/history.js'
import type { InstalledModel } from '../src/shared/contracts.js'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const PNG_REF: ImageAttachmentRefLike = {
  attachmentId: 'sha256:aaaa1111aaaa1111',
  mediaType: 'image/png',
  bytes: 4,
  width: 3200,
  height: 1600,
  name: 'wide.png',
}
const OFFLOADED_REF: ImageAttachmentRefLike = {
  attachmentId: 'sha256:bbbb2222bbbb2222',
  mediaType: 'image/jpeg',
  bytes: 300,
  width: 640,
  height: 480,
}
const ASSISTANT_REF: ImageAttachmentRefLike = {
  attachmentId: 'sha256:cccc3333cccc3333',
  mediaType: 'image/png',
  bytes: 10,
  width: 100,
  height: 100,
}
const TOOL_REF: ImageAttachmentRefLike = {
  attachmentId: 'sha256:dddd4444dddd4444',
  mediaType: 'image/png',
  bytes: 10,
  width: 100,
  height: 100,
}
const INJECTED_REF: ImageAttachmentRefLike = {
  attachmentId: 'sha256:eeee5555eeee5555',
  mediaType: 'image/png',
  bytes: 10,
  width: 64,
  height: 64,
}
const REQUEST_REF: ImageAttachmentRefLike = {
  attachmentId: 'sha256:ffff6666ffff6666',
  mediaType: 'image/png',
  bytes: 10,
  width: 200,
  height: 100,
}
const SYSTEM_REF: ImageAttachmentRefLike = {
  attachmentId: 'sha256:9999aaaa9999aaaa',
  mediaType: 'image/png',
  bytes: 10,
  width: 50,
  height: 50,
}

const DATA_URL_A = 'data:image/jpeg;base64,AQIDBA=='
const DATA_URL_E = 'data:image/png;base64,ROdE'
const DATA_URL_F = 'data:image/png;base64,Rkla'

function model(
  overrides: Partial<InstalledModel> & Pick<InstalledModel, 'id' | 'name'>,
): InstalledModel {
  return {
    source: 'local',
    files: [{ role: 'model', path: `C:\\models\\${overrides.id}.gguf`, sizeBytes: 1024 }],
    primaryFile: `C:\\models\\${overrides.id}.gguf`,
    contextWindow: 8192,
    maxTokens: 1024,
    mode: 'light',
    sizeBytes: 1024,
    managed: false,
    verified: true,
    installedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

const MMProj_FILE = { role: 'mmproj' as const, path: 'C:\\models\\mmproj-vision.gguf', sizeBytes: 512 }

const VISION_LIGHT = model({
  id: 'qwen-vl-light',
  name: 'Qwen VL Light',
  inputModalities: ['text', 'image'],
  files: [
    { role: 'model', path: 'C:\\models\\qwen-vl-light.gguf', sizeBytes: 1024 },
    MMProj_FILE,
  ],
})
const VISION_STANDARD = model({
  id: 'qwen-vl-standard',
  name: 'Qwen VL Standard',
  inputModalities: ['text', 'image'],
  files: [
    { role: 'model', path: 'C:\\models\\qwen-vl-standard.gguf', sizeBytes: 1024 },
    MMProj_FILE,
  ],
  mode: 'standard',
})
const LEGACY_VISION = model({
  id: 'legacy-vl',
  name: 'Legacy VL',
  files: [
    { role: 'model', path: 'C:\\models\\legacy-vl.gguf', sizeBytes: 1024 },
    MMProj_FILE,
  ],
})
const TEXT_MODEL = model({ id: 'qwen-text', name: 'Qwen Text' })
const EXPLICIT_TEXT_WITH_PROJECTOR = model({
  id: 'text-with-mmmproj',
  name: 'Text Only',
  inputModalities: ['text'],
  files: [
    { role: 'model', path: 'C:\\models\\text.gguf', sizeBytes: 1024 },
    MMProj_FILE,
  ],
})

function textBlock(text: string): Record<string, unknown> {
  return { type: 'text', text }
}

function imageBlock(ref: ImageAttachmentRefLike, offloaded = false): Record<string, unknown> {
  return { type: 'image', attachment: ref, ...(offloaded ? { offloaded: true } : {}) }
}

function fileBlock(name: string): Record<string, unknown> {
  return { type: 'file', attachment: { attachmentId: 'sha256:file', name, bytes: 16 } }
}

function message(role: 'user' | 'system' | 'developer' | 'assistant' | 'tool', content: Array<Record<string, unknown>>, options: { kind?: string; toolCallId?: string } = {}): RequestMessage {
  const base: Record<string, unknown> = {
    id: `m-${role}-${Math.random().toString(36).slice(2, 8)}`,
    role,
    content,
  }
  if (role === 'user') {
    if (options.kind !== undefined) base.source = { kind: options.kind }
    else if (!('source' in options)) {
      // Callers pass kind: undefined explicitly for source-less request input.
    }
    if ('kind' in options && options.kind === undefined) {
      // request-only input: no source, no id
      delete base.id
      delete base.source
    }
  } else if (role === 'assistant') {
    base.source = { kind: 'model', provider: 'local-models', model: 'qwen' }
  } else if (role === 'tool') {
    base.toolCallId = options.toolCallId ?? 'call_1'
    base.source = { kind: 'tool', callId: base.toolCallId }
    base.isError = false
  } else if (role === 'system') {
    base.source = { kind: 'system-prompt' }
  } else {
    base.source = { kind: 'tool-registry' }
  }
  return base as unknown as RequestMessage
}

function requestInput(content: Array<Record<string, unknown>>): RequestMessage {
  return message('user', content, { kind: undefined })
}

function generateOptions(overrides: Partial<GenerateOptions> = {}): GenerateOptions {
  return {
    provider: 'local-models',
    model: VISION_LIGHT.id,
    messages: [],
    ...overrides,
  }
}

/** Assert the exact OpenAI-shaped user content array for an image-bearing message. */
function assertImageUrl(part: unknown, expectedUrl: string): void {
  assert.deepEqual(part, { type: 'image_url', image_url: { url: expectedUrl } })
}

function decodeBase64(url: string): { mediaType: string; bytes: number[] } {
  const match = /^data:([^;]+);base64,(.*)$/.exec(url)
  assert.ok(match !== null, `expected a base64 data URL, got ${url.slice(0, 40)}`)
  return { mediaType: match[1]!, bytes: [...Buffer.from(match[2]!, 'base64')] }
}

// ---------------------------------------------------------------------------
// Capability advertisement
// ---------------------------------------------------------------------------

test('supportsImageInput and modelInputModalities honor explicit modalities with mmproj fallback', () => {
  assert.equal(supportsImageInput(VISION_LIGHT), true)
  assert.deepEqual(modelInputModalities(VISION_LIGHT), ['text', 'image'])
  assert.deepEqual(modelInputModalities(VISION_STANDARD), ['text', 'image'])

  // Older persisted models without inputModalities infer vision from the projector file.
  assert.equal(supportsImageInput(LEGACY_VISION), true)
  assert.deepEqual(modelInputModalities(LEGACY_VISION), ['text', 'image'])

  // Plain text models and explicit text-only declarations never advertise image.
  assert.equal(supportsImageInput(TEXT_MODEL), false)
  assert.deepEqual(modelInputModalities(TEXT_MODEL), ['text'])
  assert.equal(supportsImageInput(EXPLICIT_TEXT_WITH_PROJECTOR), false)
  assert.deepEqual(modelInputModalities(EXPLICIT_TEXT_WITH_PROJECTOR), ['text'])

  // Explicit ['text', 'image'] wins even without a projector file.
  const declared = model({ id: 'declared-vl', name: 'Declared VL', inputModalities: ['text', 'image'] })
  assert.equal(supportsImageInput(declared), true)
  assert.deepEqual(modelInputModalities(declared), ['text', 'image'])
})

// ---------------------------------------------------------------------------
// Request image targets
// ---------------------------------------------------------------------------

test('IMAGE_REQUEST_LIMITS and imageRequestTargetFor bound dimensions and bytes', () => {
  assert.deepEqual(IMAGE_REQUEST_LIMITS, {
    maxDimension: 1280,
    maxPixels: 1280 * 1280,
    maxImageBytes: 4 * 1024 * 1024,
    imageTargetBytes: 3 * 1024 * 1024,
  })

  const targetOf = (width: number, height: number) => imageRequestTargetFor({ width, height })
  const bytes = { maxImageBytes: 4 * 1024 * 1024, imageTargetBytes: 3 * 1024 * 1024 }

  assert.deepEqual(targetOf(640, 480), { width: 640, height: 480, ...bytes })
  assert.deepEqual(targetOf(1280, 1280), { width: 1280, height: 1280, ...bytes })
  // Landscape 4:3: longest side hits 1280 first (1280x960 is under the pixel cap).
  assert.deepEqual(targetOf(4000, 3000), { width: 1280, height: 960, ...bytes })
  // Square: the total-pixel budget caps at 1280x1280.
  assert.deepEqual(targetOf(4000, 4000), { width: 1280, height: 1280, ...bytes })
  // Panorama: width-capped.
  assert.deepEqual(targetOf(8000, 1000), { width: 1280, height: 160, ...bytes })
  // Portrait: height-capped.
  assert.deepEqual(targetOf(100, 4000), { width: 32, height: 1280, ...bytes })

  for (const [width, height] of [[4000, 3000], [3000, 3000], [8000, 1000], [1920, 1080], [5000, 500]]) {
    const target = targetOf(width, height)
    assert.ok(target.width >= 1 && target.height >= 1, 'positive target dimensions')
    assert.ok(target.width <= 1280 && target.height <= 1280, 'longest side capped at 1280')
    assert.ok(target.width * target.height <= 1280 * 1280, 'pixel cap respected')
    assert.ok(target.imageTargetBytes <= target.maxImageBytes)
  }

  assert.throws(
    () => targetOf(0, 100),
    (error: unknown) => error instanceof LlmError && error.code === 'UNSUPPORTED_CONTENT' && /invalid dimensions/.test(error.message),
  )
  assert.throws(
    () => targetOf(100, Number.NaN),
    (error: unknown) => error instanceof LlmError && error.code === 'UNSUPPORTED_CONTENT',
  )
})

// ---------------------------------------------------------------------------
// Reference collection and attachment resolution
// ---------------------------------------------------------------------------

test('collectRetainedImageRefs keeps only eligible user images, deduped and never offloaded', () => {
  const messages: RequestMessage[] = [
    message('system', [textBlock('sys'), imageBlock(SYSTEM_REF)]),
    message('developer', [imageBlock(ASSISTANT_REF)]),
    message('user', [
      imageBlock(PNG_REF),
      imageBlock(PNG_REF),
      textBlock('中间文字'),
      imageBlock(OFFLOADED_REF, true),
    ], { kind: 'user' }),
    message('assistant', [imageBlock(ASSISTANT_REF)]),
    message('tool', [imageBlock(TOOL_REF)]),
    message('user', [textBlock('注入上下文'), imageBlock(INJECTED_REF)], { kind: 'time-context' }),
    requestInput([textBlock('纯输入'), imageBlock(REQUEST_REF)]),
  ]

  // Standard sends every user-role message, including injected context images.
  assert.deepEqual(
    collectRetainedImageRefs(messages, 'standard').map(ref => ref.attachmentId),
    [PNG_REF.attachmentId, INJECTED_REF.attachmentId, REQUEST_REF.attachmentId],
  )
  // Light drops injected user messages (and their images) entirely.
  assert.deepEqual(
    collectRetainedImageRefs(messages, 'light').map(ref => ref.attachmentId),
    [PNG_REF.attachmentId, REQUEST_REF.attachmentId],
  )

  // Offloaded, assistant, tool, system and developer images are never collected.
  assert.deepEqual(
    collectRetainedImageRefs([message('assistant', [imageBlock(ASSISTANT_REF)]), message('user', [imageBlock(OFFLOADED_REF, true)], { kind: 'user' })], 'standard'),
    [],
  )
})

test('prepareImageUrls resolves each retained user image once with a bounded target and correct data URL', async () => {
  const calls: Array<{ ref: ImageAttachmentRefLike; target: ImageRequestTargetLike; signal: AbortSignal | undefined }> = []
  const store: AttachmentStoreLike = {
    async readImageRequest(ref, target, signal) {
      calls.push({ ref, target, signal })
      return { data: new Uint8Array([1, 2, 3, 4]), mediaType: 'image/jpeg', bytes: 4, width: target.width, height: target.height }
    },
  }
  const controller = new AbortController()
  const messages: RequestMessage[] = [
    message('user', [
      imageBlock(PNG_REF),
      imageBlock(PNG_REF),
      textBlock('看这张图'),
      imageBlock(OFFLOADED_REF, true),
    ], { kind: 'user' }),
    message('assistant', [imageBlock(ASSISTANT_REF)]),
    requestInput([imageBlock(REQUEST_REF)]),
  ]

  const urls = await prepareImageUrls(messages, 'light', () => store, controller.signal)
  assert.equal(calls.length, 2, 'one read per distinct retained user attachment')
  assert.equal(calls[0]!.ref.attachmentId, PNG_REF.attachmentId)
  assert.deepEqual(calls[0]!.target, {
    width: 1280,
    height: 640,
    maxImageBytes: 4 * 1024 * 1024,
    imageTargetBytes: 3 * 1024 * 1024,
  })
  assert.equal(calls[0]!.signal, controller.signal)
  assert.equal(calls[1]!.ref.attachmentId, REQUEST_REF.attachmentId)
  assert.deepEqual(calls[1]!.target, {
    width: 200,
    height: 100,
    maxImageBytes: 4 * 1024 * 1024,
    imageTargetBytes: 3 * 1024 * 1024,
  })

  assert.equal(urls.size, 2)
  // The request version's mediaType wins over the source ref's mediaType.
  assert.equal(urls.get(PNG_REF.attachmentId), 'data:image/jpeg;base64,AQIDBA==')
  assert.deepEqual(decodeBase64(urls.get(PNG_REF.attachmentId)!), { mediaType: 'image/jpeg', bytes: [1, 2, 3, 4] })
  assert.equal(urls.get(REQUEST_REF.attachmentId), 'data:image/jpeg;base64,AQIDBA==')
  assert.equal(urls.has(OFFLOADED_REF.attachmentId), false)
  assert.equal(urls.has(ASSISTANT_REF.attachmentId), false)
})

test('prepareImageUrls skips the attachment service when no eligible image is retained', async () => {
  let resolved = 0
  let reads = 0
  const resolveAttachments = () => {
    resolved += 1
    return {
      async readImageRequest(): Promise<RequestImageAttachmentLike> {
        reads += 1
        return { data: new Uint8Array([1]), mediaType: 'image/png' }
      },
    }
  }
  assert.equal((await prepareImageUrls([message('user', [textBlock('纯文本')], { kind: 'user' })], 'light', resolveAttachments)).size, 0)
  assert.equal((await prepareImageUrls([message('user', [imageBlock(OFFLOADED_REF, true)], { kind: 'user' })], 'light', resolveAttachments)).size, 0)
  assert.equal((await prepareImageUrls([message('assistant', [imageBlock(ASSISTANT_REF)])], 'standard', resolveAttachments)).size, 0)
  assert.equal((await prepareImageUrls([message('user', [imageBlock(INJECTED_REF)], { kind: 'time-context' })], 'light', resolveAttachments)).size, 0)
  assert.equal(resolved, 0)
  assert.equal(reads, 0)
})

test('prepareImageUrls fails clearly when attachments are unavailable, unsupported, failing or malformed', async () => {
  const messages = [message('user', [imageBlock(PNG_REF)], { kind: 'user' })]
  const expectUnsupported = (promise: Promise<unknown>, pattern: RegExp, code = 'UNSUPPORTED_CONTENT') =>
    assert.rejects(promise, (error: unknown) => {
      assert.ok(error instanceof LlmError)
      assert.equal(error.code, code)
      assert.match(error.message, pattern)
      return true
    })

  await expectUnsupported(
    prepareImageUrls(messages, 'light', undefined),
    /attachments service is not available/,
  )
  await expectUnsupported(
    prepareImageUrls(messages, 'light', () => undefined),
    /attachments service is not available/,
  )
  await expectUnsupported(
    prepareImageUrls(messages, 'light', () => ({} as AttachmentStoreLike)),
    /does not support readImageRequest/,
  )

  await expectUnsupported(
    prepareImageUrls(messages, 'light', () => ({
      async readImageRequest() {
        throw new Error('image bytes unreadable on disk')
      },
    })),
    /failed to read image attachment "sha256:aaaa1111aaaa1111".*image bytes unreadable on disk/,
  )

  // An LlmError raised by the attachment service keeps its own code/message.
  await expectUnsupported(
    prepareImageUrls(messages, 'light', () => ({
      async readImageRequest() {
        throw new LlmError('attachment gone', 'NO_CREDENTIAL')
      },
    })),
    /attachment gone/,
    'NO_CREDENTIAL',
  )

  await expectUnsupported(
    prepareImageUrls(messages, 'light', () => ({
      async readImageRequest() {
        return { data: new Uint8Array(0), mediaType: 'image/png' }
      },
    })),
    /returned no image data/,
  )

  const noMediaRef: ImageAttachmentRefLike = { ...PNG_REF, attachmentId: 'sha256:nomedia', mediaType: '' }
  await expectUnsupported(
    prepareImageUrls([message('user', [imageBlock(noMediaRef)], { kind: 'user' })], 'light', () => ({
      async readImageRequest() {
        return { data: new Uint8Array([9]), mediaType: '' }
      },
    })),
    /no usable media type/,
  )

  const badDimsRef: ImageAttachmentRefLike = { ...PNG_REF, attachmentId: 'sha256:baddims', width: 0 }
  await expectUnsupported(
    prepareImageUrls([message('user', [imageBlock(badDimsRef)], { kind: 'user' })], 'light', () => ({
      async readImageRequest() {
        throw new Error('must not be called with invalid target')
      },
    })),
    /invalid dimensions/,
  )

  // Abort before any read: the abort reason propagates unwrapped.
  const aborted = new AbortController()
  aborted.abort(new Error('cancelled before image read'))
  await assert.rejects(
    prepareImageUrls(messages, 'light', () => ({
      async readImageRequest() {
        throw new Error('must not read after abort')
      },
    }), aborted.signal),
    (error: unknown) => error instanceof Error && /cancelled before image read/.test(error.message),
  )
})

// ---------------------------------------------------------------------------
// Message mapping with images
// ---------------------------------------------------------------------------

test('standard mode sends user images as image_url and degrades every other role to placeholders', () => {
  const imageUrls = new Map<string, string>([
    [PNG_REF.attachmentId, DATA_URL_A],
    [ASSISTANT_REF.attachmentId, DATA_URL_F],
    [TOOL_REF.attachmentId, DATA_URL_F],
    [SYSTEM_REF.attachmentId, DATA_URL_F],
    [REQUEST_REF.attachmentId, DATA_URL_F],
  ])
  const messages: RequestMessage[] = [
    message('system', [textBlock('系统说明'), imageBlock(SYSTEM_REF)]),
    message('developer', [imageBlock(ASSISTANT_REF), textBlock('开发说明')]),
    message('user', [
      textBlock('看图：'),
      imageBlock(PNG_REF),
      imageBlock(OFFLOADED_REF, true),
      fileBlock('notes.txt'),
    ], { kind: 'user' }),
    message('assistant', [textBlock('已看到'), imageBlock(ASSISTANT_REF)]),
    message('tool', [textBlock('工具结果'), imageBlock(TOOL_REF)], { toolCallId: 'call_1' }),
  ]
  const request = buildChatRequest(VISION_STANDARD, generateOptions({ model: VISION_STANDARD.id, messages }), 'light persona', imageUrls)

  assert.deepEqual(request.messages, [
    // Images in system/developer text degrade to placeholders; system folds into one leading message.
    { role: 'system', content: '系统说明[image]\n\n[image]开发说明' },
    {
      role: 'user',
      content: [
        { type: 'text', text: '看图：' },
        { type: 'image_url', image_url: { url: DATA_URL_A } },
        { type: 'text', text: '[image omitted][file: notes.txt]' },
      ],
    },
    // Assistant and tool history never carry image_url, even when a URL exists in the map.
    { role: 'assistant', content: '已看到[image]' },
    { role: 'tool', tool_call_id: 'call_1', content: '工具结果[image]' },
  ])
  const serialized = JSON.stringify(request)
  assert.equal(serialized.includes(DATA_URL_F), false, 'only the user image URL may be sent')
  assert.equal(serialized.includes('image_url'), true)
  assert.equal(serialized.includes('offloaded'), false)
})

test('standard mode keeps plain strings for text-only and offloaded-only user messages', () => {
  const imageUrls = new Map<string, string>([[PNG_REF.attachmentId, DATA_URL_A]])
  const messages: RequestMessage[] = [
    message('user', [textBlock('只有文字')], { kind: 'user' }),
    message('user', [textBlock('旧图：'), imageBlock(OFFLOADED_REF, true)], { kind: 'user' }),
  ]
  const mapped = mapDshMessages(messages, { mode: 'standard', lightSystemPrompt: 'ignored', imageUrls })
  assert.deepEqual(mapped, [
    // Consecutive user messages merge as strings when neither carries image_url.
    { role: 'user', content: '只有文字\n\n旧图：[image omitted]' },
  ])

  // Even a vision model with an on-map image for assistant history stays text-only.
  const assistantOnly = mapDshMessages([message('assistant', [imageBlock(ASSISTANT_REF)])], {
    mode: 'standard',
    lightSystemPrompt: 'ignored',
    imageUrls: new Map([[ASSISTANT_REF.attachmentId, DATA_URL_F]]),
  })
  assert.deepEqual(assistantOnly, [{ role: 'assistant', content: '[image]' }])
})

test('light mode forwards genuine user images but drops injected reminders; assistant images stay placeholders', () => {
  const imageUrls = new Map<string, string>([
    [PNG_REF.attachmentId, DATA_URL_A],
    [REQUEST_REF.attachmentId, DATA_URL_E],
    [INJECTED_REF.attachmentId, DATA_URL_F],
    [ASSISTANT_REF.attachmentId, DATA_URL_F],
  ])
  const messages: RequestMessage[] = [
    message('system', [textBlock('hidden full DSH prompt'), imageBlock(SYSTEM_REF)]),
    message('developer', [textBlock('dev prompt'), imageBlock(ASSISTANT_REF)]),
    message('user', [textBlock('真实用户图：'), imageBlock(PNG_REF)], { kind: 'user' }),
    message('user', [
      textBlock('<system-reminder>time-context with image</system-reminder>'),
      imageBlock(INJECTED_REF),
    ], { kind: 'time-context' }),
    requestInput([textBlock('补充：'), imageBlock(REQUEST_REF)]),
    message('assistant', [textBlock('回答'), imageBlock(ASSISTANT_REF)]),
    message('tool', [textBlock('tool output must not reach light chat')]),
  ]
  const request = buildChatRequest(VISION_LIGHT, generateOptions({
    model: VISION_LIGHT.id,
    messages,
    tools: [{ name: 'ignored_in_light', description: 'x', parameters: {} }],
  }), '轻聊系统提示', imageUrls)

  assert.deepEqual(request.messages, [
    { role: 'system', content: '轻聊系统提示' },
    {
      role: 'user',
      content: [
        { type: 'text', text: '真实用户图：' },
        { type: 'image_url', image_url: { url: DATA_URL_A } },
        { type: 'text', text: '\n\n补充：' },
        { type: 'image_url', image_url: { url: DATA_URL_E } },
      ],
    },
    // Assistant images degrade to placeholder text, never image_url.
    { role: 'assistant', content: '回答[image]' },
  ])
  assert.equal('tools' in request, false)
  const serialized = JSON.stringify(request)
  assert.equal(serialized.includes(DATA_URL_F), false, 'injected/assistant URLs must never be sent')
  assert.equal(serialized.includes('system-reminder'), false)
  assert.equal(serialized.includes('hidden full DSH prompt'), false)
  assert.equal(serialized.includes('tool output'), false)
})

test('light mode keeps a string when the only user image is offloaded or unavailable', () => {
  const imageUrls = new Map<string, string>([[PNG_REF.attachmentId, DATA_URL_A]])
  const offloadedOnly = mapDshMessages([
    message('user', [textBlock('看'), imageBlock(OFFLOADED_REF, true)], { kind: 'user' }),
  ], { mode: 'light', lightSystemPrompt: 'persona', imageUrls })
  assert.deepEqual(offloadedOnly, [
    { role: 'system', content: 'persona' },
    { role: 'user', content: '看[image omitted]' },
  ])

  // Image-only genuine user message without a resolved URL becomes placeholder text.
  const unresolved = mapDshMessages([
    message('user', [imageBlock(PNG_REF)], { kind: 'user' }),
  ], { mode: 'light', lightSystemPrompt: 'persona' })
  assert.deepEqual(unresolved, [
    { role: 'system', content: 'persona' },
    { role: 'user', content: '[image]' },
  ])
})

// ---------------------------------------------------------------------------
// Async request preparation
// ---------------------------------------------------------------------------

test('prepareChatRequest resolves vision images for light and standard requests through the attachments callback', async () => {
  const calls: Array<{ ref: ImageAttachmentRefLike; target: ImageRequestTargetLike; signal: AbortSignal | undefined }> = []
  const store: AttachmentStoreLike = {
    async readImageRequest(ref, target, signal) {
      calls.push({ ref, target, signal })
      return { data: new Uint8Array([1, 2, 3, 4]), mediaType: 'image/jpeg', bytes: 4 }
    },
  }
  const resizeCalls: Array<{ ref: ImageAttachmentRefLike; target: ImageRequestTargetLike; signal: AbortSignal | undefined }> = []
  const resizeStore: AttachmentStoreLike = {
    async readImageRequest(ref, target, signal) {
      resizeCalls.push({ ref, target, signal })
      return { data: new Uint8Array([1, 2, 3, 4]), mediaType: 'image/jpeg', bytes: 4 }
    },
  }

  const controller = new AbortController()
  const messages: RequestMessage[] = [
    message('user', [textBlock('描述这张图'), imageBlock(PNG_REF)], { kind: 'user' }),
  ]
  const light = await prepareChatRequest(
    VISION_LIGHT,
    generateOptions({ messages }),
    '轻聊提示',
    () => store,
    controller.signal,
  )
  assert.equal(light.model, VISION_LIGHT.id)
  assert.deepEqual(light.messages, [
    { role: 'system', content: '轻聊提示' },
    {
      role: 'user',
      content: [
        { type: 'text', text: '描述这张图' },
        { type: 'image_url', image_url: { url: DATA_URL_A } },
      ],
    },
  ])
  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.ref.attachmentId, PNG_REF.attachmentId)
  assert.equal(calls[0]!.signal, controller.signal)
  assert.deepEqual(calls[0]!.target, {
    width: 1280,
    height: 640,
    maxImageBytes: 4 * 1024 * 1024,
    imageTargetBytes: 3 * 1024 * 1024,
  })

  // Standard mode goes through the same resolver and includes tools alongside the image.
  const standardMessages: RequestMessage[] = [
    message('user', [textBlock('看图'), imageBlock(PNG_REF)], { kind: 'user' }),
  ]
  const standard = await prepareChatRequest(
    VISION_STANDARD,
    generateOptions({
      model: VISION_STANDARD.id,
      messages: standardMessages,
      tools: [{ name: 'describe', description: 'Describe', parameters: { type: 'object', properties: {} } }],
    }),
    'unused',
    () => resizeStore,
  )
  assert.equal(standard.messages[0]!.role, 'user')
  assert.deepEqual((standard.messages[0]!.content as unknown[])[1], { type: 'image_url', image_url: { url: DATA_URL_A } })
  assert.equal(resizeCalls.length, 1)
  assert.equal(standard.tools?.length, 1)

  const request = JSON.parse(JSON.stringify(light)) as { messages: Array<{ content: unknown }> }
  assert.match(JSON.stringify(request), /data:image\/jpeg;base64,AQIDBA==/)
})

test('prepareChatRequest leaves text-only models and image-free requests on the synchronous path', async () => {
  let resolverCalls = 0
  let reads = 0
  const resolveAttachments = () => {
    resolverCalls += 1
    return {
      async readImageRequest(): Promise<RequestImageAttachmentLike> {
        reads += 1
        return { data: new Uint8Array([1]), mediaType: 'image/png' }
      },
    }
  }

  // Text-only model with an image: no attachment I/O; image becomes placeholder text.
  const textOnly = await prepareChatRequest(
    TEXT_MODEL,
    generateOptions({ model: TEXT_MODEL.id, messages: [message('user', [textBlock('看图'), imageBlock(PNG_REF)], { kind: 'user' })] }),
    'persona',
    resolveAttachments,
  )
  assert.deepEqual(textOnly.messages, [
    { role: 'system', content: 'persona' },
    { role: 'user', content: '看图[image]' },
  ])

  // Vision model without any image also skips attachments.
  const noImages = await prepareChatRequest(VISION_STANDARD, generateOptions({
    model: VISION_STANDARD.id,
    messages: [message('user', [textBlock('纯文字')], { kind: 'user' })],
  }), 'unused', resolveAttachments)
  assert.deepEqual(noImages.messages, [{ role: 'user', content: '纯文字' }])

  // Offloaded image on a vision model is already represented as placeholder text.
  const offloaded = await prepareChatRequest(VISION_LIGHT, generateOptions({
    model: VISION_LIGHT.id,
    messages: [message('user', [imageBlock(OFFLOADED_REF, true)], { kind: 'user' })],
  }), 'persona', resolveAttachments)
  assert.deepEqual(offloaded.messages, [
    { role: 'system', content: 'persona' },
    { role: 'user', content: '[image omitted]' },
  ])

  assert.equal(resolverCalls, 0)
  assert.equal(reads, 0)
})

test('prepareChatRequest rejects clearly when a vision request cannot obtain attachment data', async () => {
  const options = generateOptions({
    messages: [message('user', [imageBlock(PNG_REF)], { kind: 'user' })],
  })
  await assert.rejects(
    prepareChatRequest(VISION_LIGHT, options, 'persona', undefined),
    (error: unknown) => error instanceof LlmError && error.code === 'UNSUPPORTED_CONTENT'
      && /attachments service is not available/.test(error.message),
  )
  await assert.rejects(
    prepareChatRequest(VISION_LIGHT, options, 'persona', () => ({
      async readImageRequest() {
        throw new Error('cache directory missing')
      },
    })),
    (error: unknown) => error instanceof LlmError && error.code === 'UNSUPPORTED_CONTENT'
      && /failed to read image attachment.*cache directory missing/.test(error.message),
  )

  // An aborted read is rethrown unchanged so the adapter reports an aborted finish.
  const controller = new AbortController()
  const pending = prepareChatRequest(VISION_LIGHT, options, 'persona', () => ({
    readImageRequest(_ref, _target, signal) {
      return new Promise((_, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason ?? new Error('aborted')), { once: true })
      })
    },
  }), controller.signal)
  controller.abort(new Error('user cancelled image read'))
  await assert.rejects(pending, (error: unknown) => error instanceof Error && /user cancelled image read/.test(error.message))
})

test('reasoningRequestFields maps the four DSH Qwen4 tiers to template-safe server levels', () => {
  const qwen4 = { name: 'Qwen4-35B-A3B', family: 'Qwen4-35B-A3B' }
  const qwen3vl = { name: 'Qwen3-VL-8B', family: 'Qwen3-VL-8B' }
  const plain = { name: 'Ministral-14B', family: 'Ministral-14B' }
  assert.deepEqual(reasoningRequestFields(qwen4, 'high'), { reasoning_effort: 'xhigh' })
  assert.deepEqual(reasoningRequestFields(qwen4, undefined), { reasoning_effort: 'none' }, 'legacy default is no thinking')
  assert.deepEqual(reasoningRequestFields(qwen4, 'off'), { reasoning_effort: 'none' })
  assert.deepEqual(reasoningRequestFields(qwen4, 'low'), { reasoning_effort: 'low' })
  assert.deepEqual(reasoningRequestFields(qwen4, 'medium'), { reasoning_effort: 'high' }, 'medium is rejected by Qwen4; map to high')
  assert.deepEqual(reasoningRequestFields(qwen4, 'bogus'), { reasoning_effort: 'none' })
  assert.deepEqual(reasoningRequestFields(qwen3vl, 'high'), {}, 'Qwen3-VL template has no reasoning_effort support')
  assert.deepEqual(reasoningRequestFields(plain, 'high'), {})
})

test('reasoningRequestFields uses the Qwen3.5 binary chat_template_kwargs.enable_thinking switch', () => {
  const qwen35 = { name: 'Qwen3.5-4B', family: 'Qwen3.5-4B' }
  assert.deepEqual(reasoningRequestFields(qwen35, 'high'), { chat_template_kwargs: { enable_thinking: true } })
  assert.deepEqual(reasoningRequestFields(qwen35, 'off'), { chat_template_kwargs: { enable_thinking: false } })
  assert.deepEqual(
    reasoningRequestFields(qwen35, undefined),
    { chat_template_kwargs: { enable_thinking: false } },
    'legacy default stays off; the template/server default would otherwise think',
  )
  assert.deepEqual(
    reasoningRequestFields({ ...qwen35, reasoningDefault: 'high' }, undefined),
    { chat_template_kwargs: { enable_thinking: true } },
    'a saved default of 开 enables thinking when DSH sends no effort',
  )
  assert.deepEqual(
    reasoningRequestFields(qwen35, 'low'),
    { chat_template_kwargs: { enable_thinking: false } },
    'a tier Qwen3.5 does not offer falls back to off instead of inventing a level',
  )
  assert.deepEqual(reasoningRequestFields({ name: 'Qwen3-VL-8B', family: 'Qwen3-VL-8B' }, 'high'), {})
})
