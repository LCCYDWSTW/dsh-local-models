/**
 * Focused unit tests for the pure adapter building blocks: SSE parsing,
 * light/standard history shaping, stream-chunk translation, usage/error
 * classification, URL joining, metadata reads and pre-load cancellation.
 * No network listener is used here; tests/adapter.test.ts covers real HTTP.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { LlmError } from '@deepseek-ai/dsh-llm'
import type { FinishReason, GenerateOptions, RequestMessage, StreamChunk } from '@deepseek-ai/dsh-llm'

import {
  LocalModelsAdapter,
  OpenAiChunkTranslator,
  chatCompletionsUrl,
  classifyHttpFailure,
  classifyStreamFailure,
  extractApiError,
  failureFromApiError,
  mapOpenAiUsage,
  parseHttpFailure,
  parseRetryAfterMs,
} from '../src/host/adapter.js'
import {
  buildChatRequest,
  mapDshMessages,
  mapTools,
  stripSystemReminders,
  type AttachmentStoreLike,
  type ImageRequestTargetLike,
} from '../src/host/history.js'
import { SseParser, readSse } from '../src/host/sse.js'
import type { RuntimeAccess } from '../src/host/runtime-contract.js'
import type { InstalledModel } from '../src/shared/contracts.js'

// ---------------------------------------------------------------------------
// Fixtures and helpers
// ---------------------------------------------------------------------------

function model(overrides: Partial<InstalledModel> & Pick<InstalledModel, 'id' | 'name'>): InstalledModel {
  return {
    source: 'local',
    files: [],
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

const LIGHT_MODEL = model({ id: 'qwen-light', name: 'Qwen Light', description: '轻量对话模型' })
const STANDARD_MODEL = model({ id: 'qwen-standard', name: 'Qwen Standard', mode: 'standard', contextWindow: 16384, maxTokens: 2048 })

function modelSource(models: InstalledModel[]): { list(): InstalledModel[]; get(id: string): InstalledModel | undefined } {
  return {
    list: () => models.map(entry => ({ ...entry })),
    get: id => models.find(entry => entry.id === id),
  }
}

function userMessage(text: string, kind?: string): RequestMessage {
  const content = [{ type: 'text', text }]
  if (kind === undefined) {
    // Request-only user input (GenerateOptions.RequestUserInput) carries no source.
    return { role: 'user', content } as unknown as RequestMessage
  }
  return { id: `u-${text}`, role: 'user', content, source: { kind } } as unknown as RequestMessage
}

function assistantMessage(blocks: Array<Record<string, unknown>>): RequestMessage {
  return {
    id: 'a',
    role: 'assistant',
    content: blocks,
    source: { kind: 'model', provider: 'local-models', model: 'qwen' },
  } as unknown as RequestMessage
}

function systemMessage(text: string): RequestMessage {
  return {
    id: 's',
    role: 'system',
    content: [{ type: 'text', text }],
    source: { kind: 'system-prompt' },
  } as unknown as RequestMessage
}

function developerMessage(blocks: Array<Record<string, unknown>>): RequestMessage {
  return {
    id: 'd',
    role: 'developer',
    content: blocks,
    source: { kind: 'tool-registry' },
  } as unknown as RequestMessage
}

function toolMessage(callId: string, text: string): RequestMessage {
  return {
    id: 't',
    role: 'tool',
    content: [{ type: 'text', text }],
    source: { kind: 'tool', callId },
    toolCallId: callId,
    isError: false,
  } as unknown as RequestMessage
}

function textBlock(text: string): Record<string, unknown> {
  return { type: 'text', text }
}

function reasoningBlock(text: string): Record<string, unknown> {
  return { type: 'reasoning', text }
}

function toolCallBlock(id: string, name: string, args: string): Record<string, unknown> {
  return { type: 'tool-call', id, name, arguments: args }
}

function generateOptions(overrides: Partial<GenerateOptions> = {}): GenerateOptions {
  return {
    provider: 'local-models',
    model: LIGHT_MODEL.id,
    messages: [userMessage('hi')],
    ...overrides,
  }
}

function finishOf(chunks: StreamChunk[]): Extract<StreamChunk, { type: 'finish' }> {
  const finishes = chunks.filter((chunk): chunk is Extract<StreamChunk, { type: 'finish' }> => chunk.type === 'finish')
  assert.equal(finishes.length, 1, 'exactly one finish chunk')
  assert.equal(chunks.at(-1), finishes[0], 'finish is the last chunk')
  return finishes[0]!
}

function withTimeout<T>(promise: Promise<T>, ms = 3000, label = 'operation'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}

async function collectChunks(iterable: AsyncIterable<StreamChunk>): Promise<StreamChunk[]> {
  const chunks: StreamChunk[] = []
  for await (const chunk of iterable) chunks.push(chunk)
  return chunks
}

/** Assert the DSH protocol invariants every adapter output must satisfy. */
function assertWellFormed(chunks: StreamChunk[]): void {
  const started = new Map<number, string>()
  const closed = new Set<number>()
  let usageCount = 0
  let finishCount = 0
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i]!
    switch (chunk.type) {
      case 'block-start':
        assert.ok(!started.has(chunk.index), `block ${chunk.index} starts once`)
        started.set(chunk.index, chunk.blockType)
        break
      case 'text-delta':
      case 'reasoning-delta':
      case 'tool-call-delta':
        assert.ok(started.has(chunk.index), `delta ${chunk.type} references a started block`)
        assert.ok(!closed.has(chunk.index), `delta ${chunk.type} arrives before block-end`)
        break
      case 'block-end':
        assert.ok(started.has(chunk.index), 'block-end references a started block')
        assert.equal(closed.has(chunk.index), false, 'block-end closes once')
        assert.equal(chunk.block.type, started.get(chunk.index), 'block-end type matches block-start')
        closed.add(chunk.index)
        break
      case 'usage':
        usageCount += 1
        assert.equal(finishCount, 0, 'usage precedes finish')
        break
      case 'finish':
        finishCount += 1
        assert.equal(i, chunks.length - 1, 'finish is terminal')
        break
      default:
        assert.fail(`unknown chunk type ${String((chunk as { type?: unknown }).type)}`)
    }
  }
  assert.equal(started.size, closed.size, 'every started block is closed')
  assert.equal(finishCount, 1, 'exactly one terminal finish')
  assert.ok(usageCount <= 1, 'at most one usage chunk')
}

// ---------------------------------------------------------------------------
// SSE parsing
// ---------------------------------------------------------------------------

test('SseParser dispatches events across chunk boundaries, CRLF/CR line endings, comments and multi-line data', () => {
  const parser = new SseParser()
  assert.deepEqual(parser.push(': keep-alive\r\n\r\n'), [])

  // Split in the middle of a CRLF pair after the data field.
  assert.deepEqual(parser.push('data: one\r'), [])
  assert.deepEqual(parser.push('\n\r\n'), [{ data: 'one' }])

  // Comments and CR-only line endings.
  assert.deepEqual(parser.push(': ping\r'), [])
  assert.deepEqual(parser.push('\rdata: a\rdata: b\r\r'), [])
  // The final CR was held in case a following LF completed a CRLF pair.
  assert.deepEqual(parser.push('\n'), [{ data: 'a\nb' }])

  // Event name, multi-line data, leading space stripping and id lifetime.
  assert.deepEqual(parser.push('event: error\nid: 7\ndata: first\ndata:  second\n\n'), [
    { event: 'error', data: 'first\n second', id: '7' },
  ])
  assert.deepEqual(parser.push('data:no-space\n\n'), [{ data: 'no-space' }])

  // A final event without a trailing blank line is dispatched on end().
  assert.deepEqual(parser.push('data: tail'), [])
  assert.deepEqual(parser.push(' more'), [])
  assert.deepEqual(parser.end(), [{ data: 'tail more' }])
  assert.deepEqual(parser.end(), [])
})

test('readSse decodes split UTF-8 bytes and multiple source kinds', async () => {
  const encoder = new TextEncoder()
  const wire = encoder.encode('data: {"content":"你好，世界"}\n\ndata: [DONE]\n\n')
  const firstHigh = wire.findIndex(byte => byte >= 0x80)
  assert.ok(firstHigh > 0)
  const pieces = [
    wire.slice(0, firstHigh + 1),
    wire.slice(firstHigh + 1, firstHigh + 3),
    wire.slice(firstHigh + 3, firstHigh + 7),
    wire.slice(firstHigh + 7),
  ]
  assert.ok(pieces.every(piece => piece.byteLength > 0))
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(piece)
      controller.close()
    },
  })
  const fromStream: string[] = []
  for await (const event of readSse(stream)) fromStream.push(event.data)
  assert.deepEqual(fromStream, ['{"content":"你好，世界"}', '[DONE]'])

  async function* chunks(): AsyncGenerator<string | Uint8Array> {
    yield 'data: text-source\n\n'
    yield Buffer.from('data: bytes-source\n\n')
  }
  const fromIterable: string[] = []
  for await (const event of readSse(chunks())) fromIterable.push(event.data)
  assert.deepEqual(fromIterable, ['text-source', 'bytes-source'])
})

test('readSse cancels the body and throws an abort error when the signal aborts', async () => {
  let cancelled = false
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: first\n\n'))
    },
    cancel() {
      cancelled = true
    },
  })
  const controller = new AbortController()
  const iterator = readSse(stream, controller.signal)
  const first = await iterator.next()
  assert.equal(first.done, false)
  assert.equal(first.value?.data, 'first')
  controller.abort()
  await assert.rejects(() => iterator.next(), (error: unknown) => {
    assert.ok(error instanceof Error)
    assert.equal(error.name, 'AbortError')
    return true
  })
  assert.equal(cancelled, true)
})

// ---------------------------------------------------------------------------
// History / request shaping
// ---------------------------------------------------------------------------

test('light mode sends a concise persona plus genuine user/assistant text only', () => {
  const messages: RequestMessage[] = [
    systemMessage('You are the full DSH system prompt with tools and runtime details.'),
    developerMessage([textBlock('developer instructions should not reach light chat')]),
    userMessage('你好，请介绍一下你自己', 'user'),
    userMessage('<system-reminder>\nCurrent runtime context: cwd ...\n</system-reminder>', 'time-context'),
    userMessage('latest reminder text', 'latest-reminder'),
    assistantMessage([
      reasoningBlock('我先想一想'),
      textBlock('我是本地助手。'),
      toolCallBlock('call_1', 'read_file', '{"path":"secret.txt"}'),
    ]),
    toolMessage('call_1', 'tool output must not reach light chat'),
    userMessage('无来源输入'),
    userMessage('继续'),
    userMessage('   ', 'user'),
    userMessage('<system-reminder>hidden</system-reminder>实际内容', 'user'),
  ]

  const mapped = mapDshMessages(messages, { mode: 'light', lightSystemPrompt: '你是一个简洁的中文助手。' })
  assert.deepEqual(mapped, [
    { role: 'system', content: '你是一个简洁的中文助手。' },
    { role: 'user', content: '你好，请介绍一下你自己' },
    { role: 'assistant', content: '我是本地助手。' },
    { role: 'user', content: '无来源输入\n\n继续\n\n实际内容' },
  ])
  // Nothing tool-related, reminder-related or reasoning-related may leak into a light request.
  const serialized = JSON.stringify(mapped)
  assert.equal(serialized.includes('system-reminder'), false)
  assert.equal(serialized.includes('tool_calls'), false)
  assert.equal(serialized.includes('secret.txt'), false)
  assert.equal(serialized.includes('full DSH system prompt'), false)
  assert.equal(serialized.includes('我先想一想'), false)
})

test('light mode honors one-shot system text and skips non-text assistant content', () => {
  const messages: RequestMessage[] = [
    userMessage('Generate a short title for this conversation.'),
    assistantMessage([toolCallBlock('call_2', 'search', '{}')]),
    assistantMessage([textBlock('   ')]),
  ]
  assert.deepEqual(
    mapDshMessages(messages, { mode: 'light', lightSystemPrompt: 'persona', system: '你是标题生成器。' }),
    [
      { role: 'system', content: '你是标题生成器。' },
      { role: 'user', content: 'Generate a short title for this conversation.' },
    ],
  )
  // Empty persona means no system message at all.
  assert.deepEqual(
    mapDshMessages([userMessage('hi')], { mode: 'light', lightSystemPrompt: '   ' }),
    [{ role: 'user', content: 'hi' }],
  )
})

test('standard mode maps system/developer/user/assistant/tool history and tools', () => {
  const messages: RequestMessage[] = [
    systemMessage('DSH system instructions'),
    developerMessage([
      textBlock('developer note'),
      { type: 'tool-addition', toolName: 'read_file' },
    ]),
    userMessage('帮我读文件', 'user'),
    userMessage('补充：只看第一行', 'user'),
    assistantMessage([
      reasoningBlock('hidden chain of thought'),
      textBlock('好的'),
      toolCallBlock('call_1', 'read_file', '{"path":"a.txt"}'),
    ]),
    toolMessage('call_1', 'file text line 1'),
    userMessage('<system-reminder>now 12:00</system-reminder>', 'time-context'),
    assistantMessage([textBlock('完成了。')]),
  ]
  const tools = [
    {
      name: 'read_file',
      description: 'Read a file',
      parameters: { type: 'object', properties: { path: { type: 'string' } } },
      deferLoading: true as const,
    },
    { name: 'noop', description: '', parameters: {} },
  ]
  const options = generateOptions({
    model: STANDARD_MODEL.id,
    messages,
    tools,
    system: 'one-shot system',
  })
  const request = buildChatRequest(STANDARD_MODEL, options, 'unused light persona')

  assert.equal(request.model, 'qwen-standard')
  assert.equal(request.stream, true)
  assert.deepEqual(request.stream_options, { include_usage: true })
  assert.equal(request.max_tokens, 2048)
  assert.deepEqual(request.messages, [
    { role: 'system', content: 'one-shot system\n\nDSH system instructions\n\ndeveloper note' },
    { role: 'user', content: '帮我读文件\n\n补充：只看第一行' },
    {
      role: 'assistant',
      content: '好的',
      tool_calls: [
        { id: 'call_1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } },
      ],
    },
    { role: 'tool', tool_call_id: 'call_1', content: 'file text line 1' },
    { role: 'user', content: '<system-reminder>now 12:00</system-reminder>' },
    { role: 'assistant', content: '完成了。' },
  ])
  assert.equal(typeof request.messages[2]!.tool_calls![0]!.function.arguments, 'string')
  assert.deepEqual(request.tools, [
    {
      type: 'function',
      function: {
        name: 'read_file',
        description: 'Read a file',
        parameters: { type: 'object', properties: { path: { type: 'string' } } },
      },
    },
    { type: 'function', function: { name: 'noop', description: '', parameters: {} } },
  ])
  assert.equal('deferLoading' in request.tools![0]!.function, false)
})

test('standard mode keeps tool-only assistant turns, placeholders, and no-system history', () => {
  const messages: RequestMessage[] = [
    assistantMessage([toolCallBlock('call_9', 'noop', '{}')]),
    {
      id: 'img',
      role: 'user',
      content: [
        { type: 'image', attachment: { attachmentId: 'a1', mediaType: 'image/png', bytes: 10, width: 2, height: 2 } },
        textBlock('看这张图'),
      ],
      source: { kind: 'user' },
    } as unknown as RequestMessage,
  ]
  const mapped = mapDshMessages(messages, { mode: 'standard', lightSystemPrompt: 'persona' })
  assert.deepEqual(mapped, [
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'call_9', type: 'function', function: { name: 'noop', arguments: '{}' } }],
    },
    { role: 'user', content: '[image]看这张图' },
  ])
})

test('mapTools and buildChatRequest handle empty tools, sampling limits and light-mode tool suppression', () => {
  assert.deepEqual(mapTools(undefined), [])
  assert.deepEqual(mapTools([]), [])
  assert.deepEqual(
    mapTools([{ name: '', description: 'invalid', parameters: {} }, { name: 'fallback', description: 'd', parameters: null as unknown as Record<string, unknown> }]),
    [{ type: 'function', function: { name: 'fallback', description: 'd', parameters: { type: 'object', properties: {} } } }],
  )

  const lightRequest = buildChatRequest(LIGHT_MODEL, generateOptions({
    messages: [userMessage('hi', 'user')],
    maxTokens: 256,
    temperature: 0.2,
    stop: ['END', ''],
    tools: [{ name: 'ignored_in_light', description: 'x', parameters: {} }],
  }), '轻聊系统提示')
  assert.deepEqual(lightRequest, {
    model: 'qwen-light',
    messages: [
      { role: 'system', content: '轻聊系统提示' },
      { role: 'user', content: 'hi' },
    ],
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: 256,
    temperature: 0.2,
    stop: ['END'],
  })
  assert.equal('tools' in lightRequest, false)

  // Model default maxTokens is the fallback when options omit maxTokens; invalid limits are dropped.
  const defaulted = buildChatRequest(STANDARD_MODEL, generateOptions({ model: STANDARD_MODEL.id, maxTokens: undefined }), 'x')
  assert.equal(defaulted.max_tokens, 2048)
  assert.equal('temperature' in defaulted, false)
  assert.equal('stop' in defaulted, false)
  assert.equal('tools' in defaulted, false)
})

test('stripSystemReminders removes closed and unterminated injected blocks', () => {
  assert.equal(stripSystemReminders('a<system-reminder>secret</system-reminder>b'), 'ab')
  assert.equal(stripSystemReminders('ok\n<system-reminder x="1">trailing reminder'), 'ok\n')
})

// ---------------------------------------------------------------------------
// OpenAI chunk translator
// ---------------------------------------------------------------------------

function payload(delta: Record<string, unknown> | undefined, finishReason: string | null = null, usage?: unknown): unknown {
  return {
    id: 'cmpl-1',
    object: 'chat.completion.chunk',
    choices: [{ index: 0, delta: delta ?? {}, finish_reason: finishReason }],
    ...(usage === undefined ? {} : { usage }),
  }
}

test('translator streams text blocks, usage before finish, and a clean stop', () => {
  const translator = new OpenAiChunkTranslator()
  const chunks: StreamChunk[] = []
  chunks.push(...translator.pushPayload(payload({ role: 'assistant', content: '' })))
  chunks.push(...translator.pushPayload(payload({ content: '你' })))
  chunks.push(...translator.pushPayload(payload({ content: '好' })))
  chunks.push(...translator.pushPayload(payload({}, 'stop', { prompt_tokens: 20, completion_tokens: 3, total_tokens: 23 })))
  assert.equal(translator.usage?.totalTokens, 23)
  chunks.push(...translator.closeChunks())
  chunks.push({ type: 'usage', usage: translator.usage! })
  const reason: FinishReason = translator.finish(true)
  chunks.push({ type: 'finish', reason })

  assert.deepEqual(chunks, [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text: '你' },
    { type: 'text-delta', index: 0, text: '好' },
    { type: 'block-end', index: 0, block: { type: 'text', text: '你好' } },
    { type: 'usage', usage: { inputTokens: 20, outputTokens: 3, totalTokens: 23 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  assertWellFormed(chunks)
  assert.deepEqual(translateUsage(chunks), { inputTokens: 20, outputTokens: 3, totalTokens: 23 })
})

function translateUsage(chunks: StreamChunk[]): unknown {
  const usages = chunks.filter((chunk): chunk is Extract<StreamChunk, { type: 'usage' }> => chunk.type === 'usage')
  assert.equal(usages.length, 1)
  return usages[0]!.usage
}

test('translator maps reasoning_content and reasoning deltas before visible text', () => {
  const translator = new OpenAiChunkTranslator()
  const chunks: StreamChunk[] = []
  chunks.push(...translator.pushPayload(payload({ reasoning_content: '想' })))
  chunks.push(...translator.pushPayload(payload({ reasoning: '一想' })))
  chunks.push(...translator.pushPayload(payload({ content: '答' })))
  chunks.push(...translator.pushPayload(payload({ content: '案' })))
  chunks.push(...translator.closeChunks())
  chunks.push({ type: 'finish', reason: translator.finish(true) })

  assert.deepEqual(chunks, [
    { type: 'block-start', index: 0, blockType: 'reasoning' },
    { type: 'reasoning-delta', index: 0, text: '想' },
    { type: 'reasoning-delta', index: 0, text: '一想' },
    { type: 'block-end', index: 0, block: { type: 'reasoning', text: '想一想' } },
    { type: 'block-start', index: 1, blockType: 'text' },
    { type: 'text-delta', index: 1, text: '答' },
    { type: 'text-delta', index: 1, text: '案' },
    { type: 'block-end', index: 1, block: { type: 'text', text: '答案' } },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  assertWellFormed(chunks)
})

test('translator reassembles streamed tool calls with raw JSON arguments', () => {
  const translator = new OpenAiChunkTranslator()
  const chunks: StreamChunk[] = []
  chunks.push(...translator.pushPayload(payload({
    role: 'assistant',
    content: null,
    tool_calls: [{ index: 0, id: 'call_abc', type: 'function', function: { name: 'get_weather', arguments: '' } }],
  })))
  chunks.push(...translator.pushPayload(payload({
    tool_calls: [{ index: 0, function: { arguments: '{"city":' } }],
  })))
  chunks.push(...translator.pushPayload(payload({
    tool_calls: [{ index: 0, function: { arguments: '"Paris"}' } }],
  })))
  chunks.push(...translator.pushPayload(payload({}, 'tool_calls', { prompt_tokens: 30, completion_tokens: 9, total_tokens: 39 })))
  chunks.push(...translator.closeChunks())
  chunks.push({ type: 'finish', reason: translator.finish(true) })

  assert.equal(chunks[0]?.type, 'block-start')
  assert.deepEqual(chunks[0], { type: 'block-start', index: 0, blockType: 'tool-call' })
  const deltas = chunks.filter((chunk): chunk is Extract<StreamChunk, { type: 'tool-call-delta' }> => chunk.type === 'tool-call-delta')
  assert.equal(deltas.length, 3)
  assert.ok(deltas.every(delta => delta.index === 0 && String(delta.id) === 'call_abc'))
  assert.equal(deltas[0]?.name, 'get_weather')
  assert.equal(deltas.map(delta => delta.argumentsDelta).join(''), '{"city":"Paris"}')
  const ends = chunks.filter((chunk): chunk is Extract<StreamChunk, { type: 'block-end' }> => chunk.type === 'block-end')
  assert.equal(ends.length, 1)
  const block = ends[0]!.block
  assert.equal(block.type, 'tool-call')
  if (block.type === 'tool-call') {
    assert.equal(block.id, 'call_abc')
    assert.equal(block.name, 'get_weather')
    assert.equal(block.arguments, '{"city":"Paris"}')
    assert.equal(typeof block.arguments, 'string')
  }
  const finish = finishOf(chunks)
  assert.deepEqual(finish.reason, { kind: 'tool-calls' })
  assertWellFormed(chunks)
})

test('translator handles parallel tool calls, missing ids/indexes, and tool-only turns', () => {
  const translator = new OpenAiChunkTranslator()
  const chunks: StreamChunk[] = []
  chunks.push(...translator.pushPayload(payload({
    tool_calls: [
      { function: { name: 'first', arguments: '{}' } },
      { index: 1, function: { name: 'second', arguments: '{"n":2}' } },
      { index: 2, id: 'late-id', function: { name: 'third', arguments: '' } },
    ],
  })))
  chunks.push(...translator.pushPayload(payload({
    tool_calls: [{ index: 2, function: { arguments: '{"ok":true}' } }],
  })))
  chunks.push(...translator.pushPayload(payload({}, 'tool_calls')))
  chunks.push(...translator.closeChunks())
  // closeChunks is idempotent.
  assert.deepEqual(translator.closeChunks(), [])
  chunks.push({ type: 'finish', reason: translator.finish(true) })

  const blocks = chunks
    .filter((chunk): chunk is Extract<StreamChunk, { type: 'block-end' }> => chunk.type === 'block-end')
    .map(chunk => chunk.block)
  assert.equal(blocks.length, 3)
  assert.deepEqual(blocks.map(block => block.type === 'tool-call' ? { id: block.id, name: block.name, arguments: block.arguments } : null), [
    { id: 'call-0', name: 'first', arguments: '{}' },
    { id: 'call-1', name: 'second', arguments: '{"n":2}' },
    { id: 'late-id', name: 'third', arguments: '{"ok":true}' },
  ])
  assert.deepEqual(finishOf(chunks).reason, { kind: 'tool-calls' })
  assertWellFormed(chunks)
})

test('translator keeps text and tool blocks well formed when a tool call follows text', () => {
  const translator = new OpenAiChunkTranslator()
  const chunks: StreamChunk[] = []
  chunks.push(...translator.pushPayload(payload({ content: '先查一下' })))
  chunks.push(...translator.pushPayload(payload({
    tool_calls: [{ index: 0, id: 'call_1', function: { name: 'lookup', arguments: '{"q":"x"}' } }],
  })))
  chunks.push(...translator.pushPayload(payload({}, 'tool_calls')))
  chunks.push(...translator.closeChunks())
  chunks.push({ type: 'finish', reason: translator.finish(true) })
  assert.deepEqual(chunks, [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text: '先查一下' },
    { type: 'block-end', index: 0, block: { type: 'text', text: '先查一下' } },
    { type: 'block-start', index: 1, blockType: 'tool-call' },
    {
      type: 'tool-call-delta',
      index: 1,
      id: 'call_1',
      name: 'lookup',
      argumentsDelta: '{"q":"x"}',
    },
    {
      type: 'block-end',
      index: 1,
      block: { type: 'tool-call', id: 'call_1', name: 'lookup', arguments: '{"q":"x"}' },
    },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ])
  assertWellFormed(chunks)
})

test('translator resolves empty, truncated, length and content-filter finishes', () => {
  const empty = new OpenAiChunkTranslator()
  empty.pushPayload(payload({ role: 'assistant' }, 'stop'))
  assert.deepEqual(empty.finish(true), {
    kind: 'error',
    failure: { message: 'local-models: the model returned an empty response', code: 'EMPTY_RESPONSE' },
  })
  assert.equal(empty.finish(false).kind, 'error')

  const nothing = new OpenAiChunkTranslator()
  const nothingReason = nothing.finish(false)
  assert.equal(nothingReason.kind, 'error')
  if (nothingReason.kind === 'error') assert.equal(nothingReason.failure.code, 'EMPTY_RESPONSE')

  const truncated = new OpenAiChunkTranslator()
  truncated.pushPayload(payload({ content: '半句话' }))
  assert.deepEqual(truncated.finish(false), {
    kind: 'error',
    failure: { message: 'local-models: the model stream ended before completion', code: 'STREAM_CLOSED' },
  })
  // A server that sent [DONE] without finish_reason is treated as a clean stop.
  assert.deepEqual(truncated.finish(true), { kind: 'stop' })

  const limited = new OpenAiChunkTranslator()
  limited.pushPayload(payload({ content: 'partial' }, 'length'))
  assert.deepEqual(limited.finish(true), { kind: 'max-tokens' })

  const filtered = new OpenAiChunkTranslator()
  filtered.pushPayload(payload({ content: 'blocked text' }, 'content_filter'))
  const filteredReason = filtered.finish(true)
  assert.equal(filteredReason.kind, 'error')
  if (filteredReason.kind === 'error') assert.equal(filteredReason.failure.code, 'CONTENT_REFUSED')

  const toolClaimed = new OpenAiChunkTranslator()
  toolClaimed.pushPayload(payload({ content: 'just text' }, 'tool_calls'))
  assert.deepEqual(toolClaimed.finish(true), { kind: 'stop' })
})

test('mapOpenAiUsage reports disjoint cache/reasoning counts and omits zero detail fields', () => {
  assert.deepEqual(mapOpenAiUsage(undefined), undefined)
  assert.deepEqual(mapOpenAiUsage({ foo: 1 }), undefined)
  assert.deepEqual(mapOpenAiUsage({ prompt_tokens: 5, completion_tokens: 0 }), {
    inputTokens: 5,
    outputTokens: 0,
  })
  assert.deepEqual(mapOpenAiUsage({
    prompt_tokens: 100,
    completion_tokens: 20,
    total_tokens: 120,
    prompt_tokens_details: { cached_tokens: 30 },
    completion_tokens_details: { reasoning_tokens: 5 },
  }), {
    inputTokens: 70,
    outputTokens: 20,
    totalTokens: 120,
    cacheReadTokens: 30,
    reasoningTokens: 5,
  })
  assert.deepEqual(mapOpenAiUsage({
    prompt_tokens: 10,
    completion_tokens: 4,
    prompt_tokens_details: { cached_tokens: 0 },
    completion_tokens_details: { reasoning_tokens: 0 },
  }), { inputTokens: 10, outputTokens: 4 })
})

// ---------------------------------------------------------------------------
// Error / failure classification
// ---------------------------------------------------------------------------

test('extractApiError reads common OpenAI-compatible error shapes', () => {
  assert.deepEqual(extractApiError({ error: 'boom' }), { message: 'boom' })
  assert.deepEqual(
    extractApiError({ error: { message: 'bad request', type: 'invalid_request_error', code: 'context_length_exceeded', status: 400 } }),
    { message: 'bad request', code: 'context_length_exceeded', type: 'invalid_request_error', status: 400 },
  )
  assert.deepEqual(extractApiError({ message: 'rate limited', code: 'RATE_LIMIT' }), {
    message: 'rate limited',
    code: 'RATE_LIMIT',
  })
  assert.deepEqual(extractApiError({ detail: 'not found' }), { message: 'not found' })
  assert.equal(extractApiError({ choices: [] }), undefined)
  assert.equal(extractApiError(null), undefined)
})

test('classifyHttpFailure maps status, message and provider code signals', () => {
  const codeOf = (status: number | undefined, message: string, meta: { code?: unknown; type?: unknown; status?: unknown } = {}) =>
    classifyHttpFailure(status, message, meta).code

  assert.equal(codeOf(401, 'unauthorized'), 'AUTH')
  assert.equal(codeOf(403, 'forbidden'), 'AUTH')
  assert.equal(codeOf(429, 'too many requests'), 'RATE_LIMIT')
  assert.equal(codeOf(429, 'insufficient quota'), 'QUOTA')
  assert.equal(codeOf(500, 'internal error'), 'SERVER')
  assert.equal(codeOf(503, 'busy'), 'SERVER')
  assert.equal(codeOf(408, 'request timeout'), 'TIMEOUT')
  assert.equal(codeOf(504, 'gateway timeout'), 'TIMEOUT')
  assert.equal(codeOf(400, 'bad json'), 'INVALID_REQUEST')
  assert.equal(codeOf(404, 'route not found'), 'INVALID_REQUEST')
  assert.equal(codeOf(418, 'teapot'), 'HTTP_418')

  // Message-level signals win over a generic status.
  assert.equal(codeOf(400, 'the request exceeds the available context size, try increasing it'), 'CONTEXT_WINDOW_EXCEEDED')
  assert.equal(codeOf(500, 'prompt is too long for this model'), 'CONTEXT_WINDOW_EXCEEDED')
  assert.equal(codeOf(400, 'model "nope" not found'), 'UNKNOWN_MODEL')
  assert.equal(codeOf(400, 'content_filter triggered'), 'CONTENT_REFUSED')

  // Provider codes/types are honored when the message itself is generic.
  assert.equal(codeOf(400, 'request failed', { code: 'context_length_exceeded' }), 'CONTEXT_WINDOW_EXCEEDED')
  assert.equal(codeOf(400, 'request failed', { code: 'RATE_LIMIT' }), 'RATE_LIMIT')
  assert.equal(codeOf(400, 'request failed', { type: 'authentication_error' }), 'AUTH')
  assert.equal(codeOf(400, 'request failed', { type: 'invalid_request_error' }), 'INVALID_REQUEST')

  // No status: classify from the message.
  assert.equal(codeOf(undefined, 'request timed out'), 'TIMEOUT')
  assert.equal(codeOf(undefined, 'socket hang up'), 'TRANSPORT')
  assert.equal(codeOf(undefined, 'something strange'), 'UNKNOWN')

  const classified = classifyHttpFailure(429, 'slow down', {})
  assert.equal(classified.status, 429)
  assert.equal(classified.message, 'slow down')
  assert.ok(classifyHttpFailure(500, '').message.includes('HTTP 500'))
})

test('parseHttpFailure parses JSON and plain bodies and honors Retry-After', () => {
  const json = parseHttpFailure(
    429,
    JSON.stringify({ error: { message: 'too many requests', type: 'rate_limit_error' } }),
    '2',
  )
  assert.deepEqual(json, {
    message: 'too many requests',
    code: 'RATE_LIMIT',
    status: 429,
    providerRetryAfterMs: 2000,
  })

  const plain = parseHttpFailure(400, '<html>Bad Request</html>')
  assert.equal(plain.code, 'INVALID_REQUEST')
  assert.equal(plain.message, '<html>Bad Request</html>')
  assert.equal(plain.status, 400)
  assert.equal('providerRetryAfterMs' in plain, false)

  const overflow = parseHttpFailure(400, '{"error":{"message":"context window exceeded"}}')
  assert.equal(overflow.code, 'CONTEXT_WINDOW_EXCEEDED')

  const empty = parseHttpFailure(503, '')
  assert.equal(empty.code, 'SERVER')
  assert.ok(empty.message.includes('HTTP 503'))

  assert.equal(parseRetryAfterMs('3'), 3000)
  assert.equal(parseRetryAfterMs('0'), undefined)
  assert.equal(parseRetryAfterMs('-1'), undefined)
  assert.equal(parseRetryAfterMs('not-a-date'), undefined)
  const now = Date.parse('2026-12-18T00:00:00.000Z')
  assert.equal(parseRetryAfterMs('Thu, 17 Dec 2026 23:59:00 GMT', now), undefined)
  assert.equal(parseRetryAfterMs('Fri, 18 Dec 2026 00:00:05 GMT', now), 5000)
})

test('failureFromApiError converts SSE error payloads into DSH failures', () => {
  assert.deepEqual(failureFromApiError('context length exceeded'), {
    message: 'context length exceeded',
    code: 'CONTEXT_WINDOW_EXCEEDED',
  })
  assert.deepEqual(failureFromApiError({ message: 'bad', type: 'server_error' }), {
    message: 'bad',
    code: 'SERVER',
  })
  assert.equal(failureFromApiError({}).code, 'UNKNOWN')
})

test('classifyStreamFailure normalizes abort, timeout, transport and LlmError causes', () => {
  const abort = new AbortController()
  abort.abort(new Error('user pressed stop'))
  assert.deepEqual(classifyStreamFailure(new Error('anything'), abort.signal), {
    kind: 'aborted',
    failure: { message: 'user pressed stop', code: 'ABORTED' },
  })

  const abortReasonless = new AbortController()
  abortReasonless.abort()
  const stated = classifyStreamFailure(new Error('generic failure'), abortReasonless.signal)
  assert.equal(stated.kind, 'aborted')
  if (stated.kind === 'aborted') assert.equal(stated.failure.code, 'ABORTED')

  const llm = new LlmError('too big', 'CONTEXT_WINDOW_EXCEEDED', { status: 400 })
  assert.deepEqual(classifyStreamFailure(llm), {
    kind: 'error',
    failure: { message: 'too big', code: 'CONTEXT_WINDOW_EXCEEDED', status: 400 },
  })
  assert.deepEqual(classifyStreamFailure(new LlmError('stopped', 'ABORTED')).kind, 'aborted')

  const refused = Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), { code: 'ECONNREFUSED' }),
  })
  assert.deepEqual(classifyStreamFailure(refused), {
    kind: 'error',
    failure: { message: 'fetch failed: connect ECONNREFUSED 127.0.0.1:1', code: 'TRANSPORT' },
  })

  const timedOut = Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' })
  assert.deepEqual(classifyStreamFailure(timedOut), {
    kind: 'error',
    failure: { message: 'connect ETIMEDOUT', code: 'TIMEOUT' },
  })

  const namedTimeout = Object.assign(new Error('deadline reached'), { name: 'TimeoutError' })
  assert.deepEqual(classifyStreamFailure(namedTimeout), {
    kind: 'error',
    failure: { message: 'deadline reached', code: 'TIMEOUT' },
  })

  const unknown = classifyStreamFailure(new Error('unexpected state'))
  assert.equal(unknown.kind, 'error')
  if (unknown.kind === 'error') assert.equal(unknown.failure.code, 'UNKNOWN')
})

test('chatCompletionsUrl joins base URLs without duplicating /v1', () => {
  assert.equal(chatCompletionsUrl('http://127.0.0.1:8080'), 'http://127.0.0.1:8080/v1/chat/completions')
  assert.equal(chatCompletionsUrl('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080/v1/chat/completions')
  assert.equal(chatCompletionsUrl('http://127.0.0.1:8080/v1'), 'http://127.0.0.1:8080/v1/chat/completions')
  assert.equal(chatCompletionsUrl('http://127.0.0.1:8080/v1/'), 'http://127.0.0.1:8080/v1/chat/completions')
  assert.throws(() => chatCompletionsUrl('   '), (error: unknown) => error instanceof LlmError && error.code === 'TRANSPORT')
})

// ---------------------------------------------------------------------------
// Adapter metadata reads and pre-load cancellation (no HTTP)
// ---------------------------------------------------------------------------

test('LocalModelsAdapter metadata reads installed models with zero runtime or network I/O', async () => {
  let runtimeCalls = 0
  let fetchCalls = 0
  const runtime: RuntimeAccess = {
    ensureModelLoaded: async () => {
      runtimeCalls += 1
      throw new Error('must not load during metadata reads')
    },
  }
  const adapter = new LocalModelsAdapter({
    providerName: '我的本地模型',
    runtime,
    models: modelSource([LIGHT_MODEL, STANDARD_MODEL]),
    lightSystemPrompt: 'short',
    fetch: (async () => {
      fetchCalls += 1
      throw new Error('must not fetch during metadata reads')
    }) as unknown as typeof globalThis.fetch,
  })

  assert.deepEqual(adapter.providerInfo('local-models'), { id: 'local-models', name: '我的本地模型' })
  assert.deepEqual(adapter.providerInfo('custom-route'), { id: 'custom-route', name: '我的本地模型' })

  assert.deepEqual(await adapter.listModels('local-models'), [
    { provider: 'local-models', id: 'qwen-light', name: 'Qwen Light', description: '轻量对话模型', inputModalities: ['text'] },
    { provider: 'local-models', id: 'qwen-standard', name: 'Qwen Standard', inputModalities: ['text'] },
  ])
  // The provider field always echoes the argument route.
  assert.deepEqual(
    (await adapter.listModels('other-route')).map(entry => entry.provider),
    ['other-route', 'other-route'],
  )

  assert.deepEqual(await adapter.resolveModel('local-models', 'qwen-light'), {
    provider: 'local-models',
    id: 'qwen-light',
    name: 'Qwen Light',
    description: '轻量对话模型',
    inputModalities: ['text'],
    context: { contextWindow: 8192 },
    defaultMaxTokens: 1024,
  })
  assert.deepEqual(await adapter.resolveModel('local-models', 'qwen-standard'), {
    provider: 'local-models',
    id: 'qwen-standard',
    name: 'Qwen Standard',
    inputModalities: ['text'],
    context: { contextWindow: 16384 },
    defaultMaxTokens: 2048,
  })
  await assert.rejects(
    async () => adapter.resolveModel('local-models', 'missing-model'),
    (error: unknown) => error instanceof LlmError && error.code === 'UNKNOWN_MODEL',
  )
  assert.equal(runtimeCalls, 0)
  assert.equal(fetchCalls, 0)
})

test('LocalModelsAdapter hides selector-opt-out models, orders categories, labels badges and exposes thinking efforts', async () => {
  const hidden = model({ id: 'hidden-model', name: 'Hidden Model', category: '聊天', showInSelector: false })
  const uncategorized = model({ id: 'plain-model', name: 'Plain Model', family: 'Qwen3-8B' })
  const visionModel = model({
    id: 'vision-model',
    name: 'Qwen3-VL-8B',
    family: 'Qwen3-VL-8B',
    category: '视觉',
  })
  const chatModel = model({ id: 'chat-model', name: 'Qwen4-35B-A3B', family: 'Qwen4-35B-A3B', category: '聊天' })
  const adapter = new LocalModelsAdapter({
    providerName: '本地模型',
    runtime: { ensureModelLoaded: async () => { throw new Error('metadata reads must not load models') } },
    models: modelSource([hidden, uncategorized, visionModel, chatModel]),
    categories: () => ['聊天', '视觉'],
    lightSystemPrompt: 'short',
  })

  const listed = await adapter.listModels('local-models')
  assert.deepEqual(
    listed.map(entry => [entry.id, entry.badge?.text]),
    [
      ['chat-model', '聊天'],
      ['vision-model', '视觉'],
      ['plain-model', undefined],
    ],
    'hidden models are omitted; categories follow the saved order; uncategorized models come last',
  )

  const qwen4 = await adapter.resolveModel('local-models', 'chat-model')
  assert.deepEqual(qwen4.reasoning, {
    efforts: [
      { id: 'off', name: '关' },
      { id: 'low', name: '低' },
      { id: 'medium', name: '中' },
      { id: 'high', name: '高' },
    ],
    defaultEffort: 'off',
  })
  const qwen3vl = await adapter.resolveModel('local-models', 'vision-model')
  assert.equal(qwen3vl.reasoning, undefined, 'Qwen3-VL has no verified effort switch, so no fake options appear')
  const plain = await adapter.resolveModel('local-models', 'plain-model')
  assert.equal(plain.reasoning, undefined, 'non-reasoning families keep fake-free options')
})

test('Qwen3.5 models expose the binary enable_thinking switch as 关/开 efforts', async () => {
  const qwen35 = model({ id: 'qwen35-test', name: 'Qwen3.5-4B', family: 'Qwen3.5-4B' })
  const qwen35Abliterated = model({
    id: 'qwen35-abliterated-test',
    name: 'Huihui-Qwen3.5-9B-abliterated',
    family: 'Qwen3.5-9B-abliterated',
    reasoningDefault: 'high',
  })
  const adapter = new LocalModelsAdapter({
    providerName: '本地模型',
    runtime: { ensureModelLoaded: async () => { throw new Error('metadata reads must not load models') } },
    models: modelSource([qwen35, qwen35Abliterated]),
    lightSystemPrompt: 'short',
  })

  const qwen35Default = await adapter.resolveModel('local-models', 'qwen35-test')
  assert.deepEqual(qwen35Default.reasoning, {
    efforts: [{ id: 'off', name: '关' }, { id: 'high', name: '开' }],
    defaultEffort: 'off',
  }, 'Qwen3.5 gets exactly the two template states it accepts, defaulting to no thinking')

  const qwen35On = await adapter.resolveModel('local-models', 'qwen35-abliterated-test')
  assert.deepEqual(qwen35On.reasoning, {
    efforts: [{ id: 'off', name: '关' }, { id: 'high', name: '开' }],
    defaultEffort: 'high',
  }, 'a saved Qwen3.5 default of 开 is exposed as the initial effort')
})

test('LocalModelsAdapter converts a runtime/load failure into one error finish without calling HTTP', async () => {
  let fetchCalls = 0
  const adapter = new LocalModelsAdapter({
    providerName: '本地模型',
    runtime: {
      ensureModelLoaded: async () => {
        throw new Error('failed to load model: out of memory')
      },
    },
    models: modelSource([LIGHT_MODEL]),
    lightSystemPrompt: 'short',
    fetch: (async () => {
      fetchCalls += 1
      throw new Error('must not fetch when load fails')
    }) as unknown as typeof globalThis.fetch,
  })
  const chunks = await withTimeout(collectChunks(adapter.stream(generateOptions())))
  assert.equal(chunks.length, 1)
  const finish = finishOf(chunks)
  assert.equal(finish.reason.kind, 'error')
  if (finish.reason.kind === 'error') {
    assert.equal(finish.reason.failure.code, 'UNKNOWN')
    assert.match(finish.reason.failure.message, /out of memory/)
  }
  assert.equal(fetchCalls, 0)
})

test('LocalModelsAdapter aborts while ensureModelLoaded is still waiting', async () => {
  const started = Promise.withResolvers<void>()
  let observedSignal: AbortSignal | undefined
  let fetchCalls = 0
  const adapter = new LocalModelsAdapter({
    providerName: '本地模型',
    runtime: {
      ensureModelLoaded: (_modelId, signal) => {
        observedSignal = signal
        started.resolve()
        return new Promise((_, reject) => {
          if (signal === undefined) {
            reject(new Error('missing signal'))
            return
          }
          if (signal.aborted) {
            reject(signal.reason ?? new Error('aborted'))
            return
          }
          signal.addEventListener('abort', () => reject(signal.reason ?? new Error('aborted')), { once: true })
        })
      },
    },
    models: modelSource([LIGHT_MODEL]),
    lightSystemPrompt: 'short',
    fetch: (async () => {
      fetchCalls += 1
      throw new Error('must not fetch after abort')
    }) as unknown as typeof globalThis.fetch,
  })
  const controller = new AbortController()
  const consuming = collectChunks(adapter.stream(generateOptions({ signal: controller.signal })))
  await withTimeout(started.promise)
  controller.abort(new Error('user cancelled the request'))
  const chunks = await withTimeout(consuming)
  const finish = finishOf(chunks)
  assert.equal(finish.reason.kind, 'aborted')
  if (finish.reason.kind === 'aborted') {
    assert.equal(finish.reason.failure.code, 'ABORTED')
    assert.match(finish.reason.failure.message, /cancelled/)
  }
  assert.equal(observedSignal?.aborted, true)
  assert.equal(fetchCalls, 0)
  assertWellFormed(chunks)
})

test('LocalModelsAdapter rejects a missing installed model with an error finish', async () => {
  let runtimeCalls = 0
  const adapter = new LocalModelsAdapter({
    providerName: '本地模型',
    runtime: {
      ensureModelLoaded: async () => {
        runtimeCalls += 1
        throw new Error('must not run')
      },
    },
    models: modelSource([LIGHT_MODEL]),
    lightSystemPrompt: 'short',
  })
  const chunks = await collectChunks(adapter.stream(generateOptions({ model: 'ghost-model' })))
  assert.equal(chunks.length, 1)
  const finish = finishOf(chunks)
  assert.equal(finish.reason.kind, 'error')
  if (finish.reason.kind === 'error') assert.equal(finish.reason.failure.code, 'UNKNOWN_MODEL')
  assert.equal(runtimeCalls, 0)
})

// ---------------------------------------------------------------------------
// Vision-model adapter path
// ---------------------------------------------------------------------------

const VISION_IMAGE_REF = {
  attachmentId: 'sha256:img1',
  mediaType: 'image/png',
  bytes: 4,
  width: 3200,
  height: 1600,
}
const VISION_PROJECTOR_FILES = [
  { role: 'model' as const, path: 'C:\\models\\vision.gguf', sizeBytes: 1024 },
  { role: 'mmproj' as const, path: 'C:\\models\\mmproj.gguf', sizeBytes: 512 },
]

function visionModel(overrides: Partial<InstalledModel> & Pick<InstalledModel, 'id' | 'name'>): InstalledModel {
  return model({
    mode: 'light',
    files: VISION_PROJECTOR_FILES,
    inputModalities: ['text', 'image'],
    ...overrides,
  })
}

function imageBlock(ref: Record<string, unknown>, offloaded = false): Record<string, unknown> {
  return { type: 'image', attachment: ref, ...(offloaded ? { offloaded: true } : {}) }
}

function userBlocks(content: Array<Record<string, unknown>>, kind?: string): RequestMessage {
  const base: Record<string, unknown> = { id: 'u-blocks', role: 'user', content }
  if (kind !== undefined) base.source = { kind }
  return base as unknown as RequestMessage
}

function completionSse(content: string): string {
  return [
    `data: ${JSON.stringify({ id: 'cmpl-v', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }] })}\n\n`,
    `data: ${JSON.stringify({ id: 'cmpl-v', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } })}\n\n`,
    'data: [DONE]\n\n',
  ].join('')
}

interface RecordedFetchCall {
  url: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

function recordingFetch(responseText: string): { fetch: typeof globalThis.fetch; calls: RecordedFetchCall[] } {
  const calls: RecordedFetchCall[] = []
  const fetchImpl = async (input: unknown, init?: { headers?: unknown; body?: unknown }): Promise<Response> => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : String((input as { url?: unknown }).url ?? input)
    const headers: Record<string, string> = {}
    new Headers(init?.headers as HeadersInit | undefined).forEach((value, key) => { headers[key] = value })
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    calls.push({ url, headers, body })
    return new Response(responseText, {
      status: 200,
      headers: { 'content-type': 'text/event-stream; charset=utf-8' },
    })
  }
  // Browser-like DOM types may not exist in the test compiler config; runtime is Node 24.
  return { fetch: fetchImpl as unknown as typeof globalThis.fetch, calls }
}

test('LocalModelsAdapter advertises text+image modalities for vision models and text-only for the rest', async () => {
  const explicit = visionModel({ id: 'vl-explicit', name: 'VL Explicit' })
  const legacy = model({
    id: 'vl-legacy',
    name: 'VL Legacy',
    files: VISION_PROJECTOR_FILES,
  })
  const explicitTextWithProjector = model({
    id: 'text-with-projector',
    name: 'Text With Projector',
    inputModalities: ['text'],
    files: VISION_PROJECTOR_FILES,
  })
  let runtimeCalls = 0
  let fetchCalls = 0
  const adapter = new LocalModelsAdapter({
    providerName: '本地模型',
    runtime: {
      ensureModelLoaded: async () => {
        runtimeCalls += 1
        throw new Error('metadata must not load models')
      },
    },
    models: modelSource([explicit, legacy, LIGHT_MODEL, explicitTextWithProjector]),
    lightSystemPrompt: 'short',
    fetch: (async () => {
      fetchCalls += 1
      throw new Error('metadata must not fetch')
    }) as unknown as typeof globalThis.fetch,
  })

  const listed = await adapter.listModels('local-models')
  assert.deepEqual(
    listed.map(entry => [entry.id, entry.inputModalities]),
    [
      ['vl-explicit', ['text', 'image']],
      ['vl-legacy', ['text', 'image']],
      [LIGHT_MODEL.id, ['text']],
      ['text-with-projector', ['text']],
    ],
  )
  for (const [id, expected] of [
    ['vl-explicit', ['text', 'image']],
    ['vl-legacy', ['text', 'image']],
    [LIGHT_MODEL.id, ['text']],
    ['text-with-projector', ['text']],
  ] as const) {
    const resolved = await adapter.resolveModel('local-models', id)
    assert.deepEqual(resolved.inputModalities, expected)
  }
  await assert.rejects(
    async () => adapter.resolveModel('local-models', 'missing'),
    (error: unknown) => error instanceof LlmError && error.code === 'UNKNOWN_MODEL',
  )
  assert.equal(runtimeCalls, 0)
  assert.equal(fetchCalls, 0)
})

test('LocalModelsAdapter reads a vision user image through attachments and sends an image_url data URL', async () => {
  const vision = visionModel({ id: 'vl-light', name: 'VL Light' })
  const reads: Array<{ ref: unknown; target: ImageRequestTargetLike; signal: AbortSignal | undefined }> = []
  const store: AttachmentStoreLike = {
    async readImageRequest(ref, target, signal) {
      reads.push({ ref: { ...ref }, target: { ...target }, signal })
      return { data: new Uint8Array([1, 2, 3, 4]), mediaType: 'image/jpeg', bytes: 4, width: target.width, height: target.height }
    },
  }
  const { fetch, calls } = recordingFetch(completionSse('看到图了'))
  let ensured: { id: string; signal: AbortSignal | undefined } | undefined
  const adapter = new LocalModelsAdapter({
    providerName: '本地模型',
    runtime: {
      ensureModelLoaded: async (modelId, signal) => {
        ensured = { id: modelId, signal }
        return { baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'vision-key' }
      },
    },
    models: modelSource([vision]),
    lightSystemPrompt: '轻聊提示',
    resolveAttachments: () => store,
    fetch,
  })
  const controller = new AbortController()
  const chunks = await collectChunks(adapter.stream(generateOptions({
    model: 'vl-light',
    messages: [userBlocks([textBlock('看图：'), imageBlock(VISION_IMAGE_REF)], 'user')],
    signal: controller.signal,
  })))

  assert.equal(ensured?.id, 'vl-light')
  assert.ok(ensured?.signal instanceof AbortSignal)
  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.url, 'http://127.0.0.1:9/v1/chat/completions')
  assert.equal(calls[0]!.headers.authorization, 'Bearer vision-key')
  assert.match(calls[0]!.headers['user-agent'], /^deepseek-harness\//)
  assert.match(calls[0]!.headers['content-type'], /^application\/json/)
  assert.deepEqual(calls[0]!.body, {
    model: 'vl-light',
    messages: [
      { role: 'system', content: '轻聊提示' },
      {
        role: 'user',
        content: [
          { type: 'text', text: '看图：' },
          { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AQIDBA==' } },
        ],
      },
    ],
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: 1024,
  })
  assert.equal('tools' in calls[0]!.body, false)
  assert.equal(calls[0]!.headers.authorization, 'Bearer vision-key')

  assert.equal(reads.length, 1)
  assert.deepEqual(reads[0]!.ref, VISION_IMAGE_REF)
  assert.deepEqual(reads[0]!.target, {
    width: 1280,
    height: 640,
    maxImageBytes: 4 * 1024 * 1024,
    imageTargetBytes: 3 * 1024 * 1024,
  })
  assert.equal(reads[0]!.signal, ensured?.signal, 'the request signal reaches readImageRequest')
  // The adapter's scoped signal is aborted in its finally after the stream settles.
  assert.equal(reads[0]!.signal?.aborted, true)

  assert.deepEqual(chunks, [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text: '看到图了' },
    { type: 'block-end', index: 0, block: { type: 'text', text: '看到图了' } },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  assertWellFormed(chunks)
})

test('LocalModelsAdapter reports a clear failure finish for vision images when attachments are unavailable', async () => {
  const vision = visionModel({ id: 'vl-missing', name: 'VL Missing' })
  let fetchCalls = 0
  const options = generateOptions({
    model: 'vl-missing',
    messages: [userBlocks([textBlock('描述'), imageBlock(VISION_IMAGE_REF)], 'user')],
  })
  for (const resolveAttachments of [undefined, () => undefined]) {
    const adapter = new LocalModelsAdapter({
      providerName: '本地模型',
      runtime: {
        ensureModelLoaded: async () => ({ baseUrl: 'http://127.0.0.1:9', apiKey: 'k' }),
      },
      models: modelSource([vision]),
      lightSystemPrompt: 'short',
      ...(resolveAttachments === undefined ? {} : { resolveAttachments }),
      fetch: (async () => {
        fetchCalls += 1
        throw new Error('must not fetch when attachments are unavailable')
      }) as unknown as typeof globalThis.fetch,
    })
    const chunks = await collectChunks(adapter.stream(options))
    assert.equal(chunks.length, 1)
    const finish = finishOf(chunks)
    assert.equal(finish.reason.kind, 'error')
    if (finish.reason.kind === 'error') {
      assert.equal(finish.reason.failure.code, 'UNSUPPORTED_CONTENT')
      assert.match(finish.reason.failure.message, /attachments service is not available/)
      assert.match(finish.reason.failure.message, /vision model/)
    }
    assertWellFormed(chunks)
  }
  assert.equal(fetchCalls, 0)
})

test('LocalModelsAdapter turns an attachment read failure into a clear error finish without fetching', async () => {
  const vision = visionModel({ id: 'vl-broken', name: 'VL Broken' })
  let fetchCalls = 0
  const adapter = new LocalModelsAdapter({
    providerName: '本地模型',
    runtime: {
      ensureModelLoaded: async () => ({ baseUrl: 'http://127.0.0.1:9', apiKey: 'k' }),
    },
    models: modelSource([vision]),
    lightSystemPrompt: 'short',
    resolveAttachments: () => ({
      async readImageRequest() {
        throw new Error('image file vanished from cache')
      },
    }),
    fetch: (async () => {
      fetchCalls += 1
      throw new Error('must not fetch when the image read fails')
    }) as unknown as typeof globalThis.fetch,
  })
  const chunks = await collectChunks(adapter.stream(generateOptions({
    model: 'vl-broken',
    messages: [userBlocks([imageBlock(VISION_IMAGE_REF)], 'user')],
  })))
  assert.equal(chunks.length, 1)
  const finish = finishOf(chunks)
  assert.equal(finish.reason.kind, 'error')
  if (finish.reason.kind === 'error') {
    assert.equal(finish.reason.failure.code, 'UNSUPPORTED_CONTENT')
    assert.match(finish.reason.failure.message, /failed to read image attachment "sha256:img1".*image file vanished from cache/)
  }
  assert.equal(fetchCalls, 0)
  assertWellFormed(chunks)
})

test('LocalModelsAdapter aborts a pending vision image read and reports an aborted finish', async () => {
  const vision = visionModel({ id: 'vl-abort', name: 'VL Abort' })
  const started = Promise.withResolvers<void>()
  const controller = new AbortController()
  let fetchCalls = 0
  const adapter = new LocalModelsAdapter({
    providerName: '本地模型',
    runtime: {
      ensureModelLoaded: async () => ({ baseUrl: 'http://127.0.0.1:9', apiKey: 'k' }),
    },
    models: modelSource([vision]),
    lightSystemPrompt: 'short',
    resolveAttachments: () => ({
      readImageRequest(_ref, _target, signal) {
        started.resolve()
        return new Promise((_, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason ?? new Error('aborted')), { once: true })
        })
      },
    }),
    fetch: (async () => {
      fetchCalls += 1
      throw new Error('must not fetch after the image read is aborted')
    }) as unknown as typeof globalThis.fetch,
  })
  const consuming = collectChunks(adapter.stream(generateOptions({
    model: 'vl-abort',
    messages: [userBlocks([imageBlock(VISION_IMAGE_REF)], 'user')],
    signal: controller.signal,
  })))
  await withTimeout(started.promise)
  controller.abort(new Error('user cancelled the image read'))
  const chunks = await withTimeout(consuming)
  assert.equal(chunks.length, 1)
  const finish = finishOf(chunks)
  assert.equal(finish.reason.kind, 'aborted')
  if (finish.reason.kind === 'aborted') {
    assert.equal(finish.reason.failure.code, 'ABORTED')
    assert.match(finish.reason.failure.message, /user cancelled the image read/)
  }
  assert.equal(fetchCalls, 0)
  assertWellFormed(chunks)
})
