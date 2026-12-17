/**
 * End-to-end adapter tests against a real loopback HTTP mock of
 * llama-server's OpenAI-compatible `/v1/chat/completions` SSE endpoint.
 * Covers request auth/attribution, light/standard body shaping, incremental
 * text delivery, reasoning + tool-call translation, usage/finish ordering,
 * in-flight cancellation, HTTP/SSE/transport errors and EMPTY_RESPONSE.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'

import type { GenerateOptions, RequestMessage, StreamChunk } from '@deepseek-ai/dsh-llm'

import { LocalModelsAdapter } from '../src/host/adapter.js'
import type { RuntimeAccess } from '../src/host/runtime-contract.js'
import type { InstalledModel } from '../src/shared/contracts.js'

// ---------------------------------------------------------------------------
// Fixtures and mock-server helpers
// ---------------------------------------------------------------------------

function model(overrides: Partial<InstalledModel> & Pick<InstalledModel, 'id' | 'name'>): InstalledModel {
  return {
    source: 'curated',
    repoId: 'Qwen/Qwen3-1.7B-GGUF',
    quant: 'Q4_K_M',
    files: [{ role: 'model', path: `C:\\models\\${overrides.id}.gguf`, sizeBytes: 1024 }],
    primaryFile: `C:\\models\\${overrides.id}.gguf`,
    contextWindow: 8192,
    maxTokens: 1024,
    mode: 'light',
    sizeBytes: 1024,
    managed: true,
    verified: true,
    installedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

const LIGHT_MODEL = model({ id: 'qwen-light', name: 'Qwen Light' })
const STANDARD_MODEL = model({ id: 'qwen-standard', name: 'Qwen Standard', mode: 'standard', contextWindow: 16384, maxTokens: 2048 })

function modelSource(models: InstalledModel[]): { list(): InstalledModel[]; get(id: string): InstalledModel | undefined } {
  return {
    list: () => models.map(entry => ({ ...entry })),
    get: id => models.find(entry => entry.id === id),
  }
}

interface CapturedRequest {
  method: string
  url: string
  headers: IncomingMessage['headers']
  body: string
}

interface MockServer {
  url: string
  port: number
  requests: CapturedRequest[]
  close(): Promise<void>
}

async function startServer(handler: (request: CapturedRequest, res: ServerResponse) => void | Promise<void>): Promise<MockServer> {
  const requests: CapturedRequest[] = []
  const sockets = new Set<Socket>()
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const captured: CapturedRequest = {
        method: req.method ?? '',
        url: req.url ?? '',
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }
      requests.push(captured)
      Promise.resolve(handler(captured, res)).catch((error: unknown) => {
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
        if (!res.writableEnded) res.end(String(error))
      })
    })
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address !== null && typeof address !== 'string')
  let closing: Promise<void> | undefined
  return {
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    requests,
    close: () => {
      if (closing !== undefined) return closing
      closing = new Promise<void>((resolve) => {
        server.close(() => resolve())
        for (const socket of sockets) socket.destroy()
        server.closeAllConnections?.()
      })
      return closing
    },
  }
}

function runtimeFor(baseUrl: string, apiKey = 'test-api-key'): RuntimeAccess & { calls: Array<{ modelId: string; signal: AbortSignal | undefined }> } {
  const calls: Array<{ modelId: string; signal: AbortSignal | undefined }> = []
  return {
    calls,
    ensureModelLoaded: async (modelId, signal) => {
      calls.push({ modelId, signal })
      return { baseUrl, apiKey }
    },
  }
}

function makeAdapter(runtime: RuntimeAccess, models: InstalledModel[] = [LIGHT_MODEL, STANDARD_MODEL]): LocalModelsAdapter {
  return new LocalModelsAdapter({
    providerName: '本地模型',
    runtime,
    models: modelSource(models),
    lightSystemPrompt: '你是一个简洁的中文助手。',
  })
}

function sseHeaders(res: ServerResponse): void {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache',
    connection: 'close',
  })
}

function writeSse(res: ServerResponse, data: unknown): void {
  res.write(`data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`)
}

function chunk(delta: Record<string, unknown>, finishReason: string | null = null, usage?: unknown): unknown {
  return {
    id: 'chatcmpl-mock',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'qwen',
    choices: [{ index: 0, delta, finish_reason: finishReason }],
    ...(usage === undefined ? {} : { usage }),
  }
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function collect(
  iterable: AsyncIterable<StreamChunk>,
  onChunk?: (chunk: StreamChunk) => void,
  timeoutMs = 5000,
): Promise<StreamChunk[]> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`collect timed out after ${timeoutMs}ms`)), timeoutMs)
  })
  try {
    return await Promise.race([
      (async () => {
        const chunks: StreamChunk[] = []
        for await (const chunk of iterable) {
          onChunk?.(chunk)
          chunks.push(chunk)
        }
        return chunks
      })(),
      timeout,
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

function finishOf(chunks: StreamChunk[]): Extract<StreamChunk, { type: 'finish' }> {
  const finishes = chunks.filter((chunk): chunk is Extract<StreamChunk, { type: 'finish' }> => chunk.type === 'finish')
  assert.equal(finishes.length, 1, 'exactly one finish chunk')
  assert.equal(chunks.at(-1), finishes[0], 'finish is the last chunk')
  return finishes[0]!
}

/** Assert DSH protocol invariants for a produced chunk stream. */
function assertWellFormed(chunks: StreamChunk[]): void {
  const started = new Map<number, string>()
  const closed = new Set<number>()
  let usageCount = 0
  let finishCount = 0
  for (let i = 0; i < chunks.length; i += 1) {
    const entry = chunks[i]!
    switch (entry.type) {
      case 'block-start':
        assert.ok(!started.has(entry.index), `block ${entry.index} starts once`)
        started.set(entry.index, entry.blockType)
        break
      case 'text-delta':
      case 'reasoning-delta':
      case 'tool-call-delta':
        assert.ok(started.has(entry.index), `${entry.type} references a started block`)
        assert.ok(!closed.has(entry.index), `${entry.type} precedes block-end`)
        break
      case 'block-end':
        assert.ok(started.has(entry.index), 'block-end references a started block')
        assert.equal(closed.has(entry.index), false, 'block-end closes once')
        assert.equal(entry.block.type, started.get(entry.index), 'block-end type matches block-start')
        closed.add(entry.index)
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
        assert.fail(`unknown chunk type ${String((entry as { type?: unknown }).type)}`)
    }
  }
  assert.equal(started.size, closed.size, 'every started block is closed')
  assert.equal(finishCount, 1, 'exactly one terminal finish')
  assert.ok(usageCount <= 1, 'at most one usage chunk')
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

function user(text: string, kind?: string): RequestMessage {
  const content = [{ type: 'text', text }]
  return (kind === undefined
    ? { role: 'user', content }
    : { id: `u-${text}`, role: 'user', content, source: { kind } }) as unknown as RequestMessage
}

function system(text: string): RequestMessage {
  return { id: 's', role: 'system', content: [{ type: 'text', text }], source: { kind: 'system-prompt' } } as unknown as RequestMessage
}

function developer(blocks: Array<Record<string, unknown>>): RequestMessage {
  return { id: 'd', role: 'developer', content: blocks, source: { kind: 'tool-registry' } } as unknown as RequestMessage
}

function assistant(blocks: Array<Record<string, unknown>>): RequestMessage {
  return {
    id: 'a',
    role: 'assistant',
    content: blocks,
    source: { kind: 'model', provider: 'local-models', model: 'qwen' },
  } as unknown as RequestMessage
}

function toolResult(callId: string, text: string): RequestMessage {
  return {
    id: 't',
    role: 'tool',
    content: [{ type: 'text', text }],
    source: { kind: 'tool', callId },
    toolCallId: callId,
    isError: false,
  } as unknown as RequestMessage
}

function options(overrides: Partial<GenerateOptions> = {}): GenerateOptions {
  return { provider: 'local-models', model: LIGHT_MODEL.id, messages: [user('hi', 'user')], ...overrides }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('light mode sends authenticated, attributed OpenAI request and streams incremental text with usage + finish', async () => {
  const firstDelta = Promise.withResolvers<void>()
  let handshakeTimedOut = false
  const server = await startServer(async (_request, res) => {
    sseHeaders(res)
    // Frame 1 (role-only) and frame 2 (first text) go out immediately.
    writeSse(res, chunk({ role: 'assistant', content: '' }))
    writeSse(res, chunk({ content: '你好' }))
    // Frame 3 is withheld until the client has actually consumed the first text delta,
    // proving the adapter yields incrementally instead of buffering the whole body.
    const seen = await Promise.race([
      firstDelta.promise.then(() => true),
      delay(2000).then(() => false),
    ])
    if (!seen) handshakeTimedOut = true
    writeSse(res, chunk({ content: '，本地模型' }))
    writeSse(res, chunk({}, 'stop', { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 }))
    writeSse(res, '[DONE]')
    res.end()
  })
  try {
    const runtime = runtimeFor(server.url)
    const adapter = makeAdapter(runtime)
    const requestOptions = options({
      messages: [
        system('You are the hidden full DSH system prompt.'),
        user('你好', 'user'),
        user('<system-reminder>\nhidden runtime context\n</system-reminder>', 'time-context'),
        assistant([reasoningBlock('hidden thought'), textBlock('上一轮回答')]),
        user('继续聊', 'user'),
      ],
      maxTokens: 256,
      temperature: 0.1,
      stop: ['STOP'],
      tools: [{ name: 'never_sent_in_light', description: 'x', parameters: {} }],
    })
    const chunks = await collect(adapter.stream(requestOptions), (entry) => {
      if (entry.type === 'text-delta') firstDelta.resolve()
    })

    assert.equal(handshakeTimedOut, false, 'first text delta must be observed while the mock server is still streaming')
    assert.deepEqual(chunks, [
      { type: 'block-start', index: 0, blockType: 'text' },
      { type: 'text-delta', index: 0, text: '你好' },
      { type: 'text-delta', index: 0, text: '，本地模型' },
      { type: 'block-end', index: 0, block: { type: 'text', text: '你好，本地模型' } },
      { type: 'usage', usage: { inputTokens: 12, outputTokens: 4, totalTokens: 16 } },
      { type: 'finish', reason: { kind: 'stop' } },
    ])
    assertWellFormed(chunks)

    assert.equal(server.requests.length, 1)
    const captured = server.requests[0]!
    assert.equal(captured.method, 'POST')
    assert.equal(captured.url, '/v1/chat/completions')
    assert.equal(captured.headers.authorization, 'Bearer test-api-key')
    assert.match(String(captured.headers['user-agent']), /^deepseek-harness\/0\.3\.0-rc\.3 /)
    assert.match(String(captured.headers['content-type']), /^application\/json/)
    assert.match(String(captured.headers.accept), /^text\/event-stream/)

    const body = JSON.parse(captured.body) as Record<string, unknown>
    assert.deepEqual(body, {
      model: 'qwen-light',
      messages: [
        { role: 'system', content: '你是一个简洁的中文助手。' },
        { role: 'user', content: '你好' },
        { role: 'assistant', content: '上一轮回答' },
        { role: 'user', content: '继续聊' },
      ],
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: 256,
      temperature: 0.1,
      stop: ['STOP'],
    })
    assert.equal(captured.body.includes('system-reminder'), false)
    assert.equal(captured.body.includes('hidden full DSH'), false)
    assert.equal(captured.body.includes('hidden thought'), false)
    assert.equal('tools' in body, false)

    assert.equal(runtime.calls.length, 1)
    assert.equal(runtime.calls[0]!.modelId, 'qwen-light')
    assert.ok(runtime.calls[0]!.signal instanceof AbortSignal)
  } finally {
    await server.close()
  }
})

test('standard mode maps system/developer/tool history and tools, and streams reasoning, text and tool calls', async () => {
  const frames = [
    chunk({ role: 'assistant', reasoning_content: '先想' }),
    chunk({ reasoning_content: '一下' }),
    chunk({ content: '好的，' }),
    chunk({ content: '我来查。' }),
    chunk({
      tool_calls: [{ index: 0, id: 'call_weather_1', type: 'function', function: { name: 'get_weather', arguments: '' } }],
    }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: '{"city":' } }] }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: '"Tokyo"}' } }] }),
    chunk({}, 'tool_calls', {
      prompt_tokens: 100,
      completion_tokens: 25,
      total_tokens: 125,
      prompt_tokens_details: { cached_tokens: 20 },
      completion_tokens_details: { reasoning_tokens: 8 },
    }),
  ].map(frame => `data: ${JSON.stringify(frame)}\n\n`).join('') + 'data: [DONE]\n\n'

  const server = await startServer(async (_request, res) => {
    sseHeaders(res)
    // Split mid-payload across writes to exercise network chunk reassembly.
    const cut = Math.floor(frames.length / 3)
    res.write(frames.slice(0, cut))
    await delay(5)
    res.write(frames.slice(cut))
    res.end()
  })
  try {
    const runtime = runtimeFor(server.url)
    const adapter = makeAdapter(runtime)
    const requestOptions = options({
      model: 'qwen-standard',
      messages: [
        system('DSH system'),
        developer([
          textBlock('dev guidance'),
          { type: 'tool-addition', toolName: 'get_weather' },
        ]),
        user('东京天气怎么样', 'user'),
        assistant([
          reasoningBlock('previous thinking'),
          textBlock('我先查一下'),
          toolCallBlock('call_prev', 'get_weather', '{"city":"Osaka"}'),
        ]),
        toolResult('call_prev', '大阪：晴'),
        user('那东京呢', 'user'),
      ],
      tools: [
        {
          name: 'get_weather',
          description: 'Get weather',
          parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
          deferLoading: true,
        },
        { name: 'noop', description: 'No-op', parameters: { type: 'object', properties: {} } },
      ],
      maxTokens: 512,
      temperature: 0,
    })
    const chunks = await collect(adapter.stream(requestOptions))

    assert.deepEqual(chunks, [
      { type: 'block-start', index: 0, blockType: 'reasoning' },
      { type: 'reasoning-delta', index: 0, text: '先想' },
      { type: 'reasoning-delta', index: 0, text: '一下' },
      { type: 'block-end', index: 0, block: { type: 'reasoning', text: '先想一下' } },
      { type: 'block-start', index: 1, blockType: 'text' },
      { type: 'text-delta', index: 1, text: '好的，' },
      { type: 'text-delta', index: 1, text: '我来查。' },
      { type: 'block-end', index: 1, block: { type: 'text', text: '好的，我来查。' } },
      { type: 'block-start', index: 2, blockType: 'tool-call' },
      { type: 'tool-call-delta', index: 2, id: 'call_weather_1', name: 'get_weather', argumentsDelta: '' },
      { type: 'tool-call-delta', index: 2, id: 'call_weather_1', name: 'get_weather', argumentsDelta: '{"city":' },
      { type: 'tool-call-delta', index: 2, id: 'call_weather_1', name: 'get_weather', argumentsDelta: '"Tokyo"}' },
      {
        type: 'block-end',
        index: 2,
        block: { type: 'tool-call', id: 'call_weather_1', name: 'get_weather', arguments: '{"city":"Tokyo"}' },
      },
      {
        type: 'usage',
        usage: {
          inputTokens: 80,
          outputTokens: 25,
          totalTokens: 125,
          cacheReadTokens: 20,
          reasoningTokens: 8,
        },
      },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ])
    assertWellFormed(chunks)
    // Tool arguments stay a raw JSON string, never a parsed object.
    const toolEnd = chunks.find((entry): entry is Extract<StreamChunk, { type: 'block-end' }> =>
      entry.type === 'block-end' && entry.block.type === 'tool-call')
    assert.ok(toolEnd !== undefined && toolEnd.block.type === 'tool-call')
    assert.equal(typeof toolEnd.block.arguments, 'string')
    assert.equal(toolEnd.block.arguments, '{"city":"Tokyo"}')

    assert.equal(server.requests.length, 1)
    const captured = server.requests[0]!
    assert.equal(captured.headers.authorization, 'Bearer test-api-key')
    assert.match(String(captured.headers['user-agent']), /^deepseek-harness\//)
    const body = JSON.parse(captured.body) as Record<string, unknown>
    assert.deepEqual(body, {
      model: 'qwen-standard',
      messages: [
        { role: 'system', content: 'DSH system\n\ndev guidance' },
        { role: 'user', content: '东京天气怎么样' },
        {
          role: 'assistant',
          content: '我先查一下',
          tool_calls: [
            { id: 'call_prev', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Osaka"}' } },
          ],
        },
        { role: 'tool', tool_call_id: 'call_prev', content: '大阪：晴' },
        { role: 'user', content: '那东京呢' },
      ],
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: 512,
      temperature: 0,
      tools: [
        {
          type: 'function',
          function: {
            name: 'get_weather',
            description: 'Get weather',
            parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
          },
        },
        {
          type: 'function',
          function: {
            name: 'noop',
            description: 'No-op',
            parameters: { type: 'object', properties: {} },
          },
        },
      ],
    })
    assert.equal(captured.body.includes('previous thinking'), false)
    assert.equal(captured.body.includes('deferLoading'), false)
    assert.deepEqual(runtime.calls.map(call => call.modelId), ['qwen-standard'])
  } finally {
    await server.close()
  }
})

test('aborts an in-flight stream promptly, closes upstream, and emits one aborted finish', async () => {
  let upstreamClosed = false
  let releaseHandler: (() => void) | undefined
  const handlerDone = new Promise<void>((resolve) => {
    releaseHandler = resolve
  })
  const server = await startServer(async (_request, res) => {
    sseHeaders(res)
    writeSse(res, chunk({ role: 'assistant', content: '开始输出' }))
    res.on('close', () => {
      upstreamClosed = true
      releaseHandler?.()
    })
    // Keep the response open until the client aborts (or the test cleans up).
    await handlerDone
    try {
      res.end()
    } catch {
      // Socket already closed by abort.
    }
  })
  try {
    const runtime = runtimeFor(server.url)
    const adapter = makeAdapter(runtime)
    const controller = new AbortController()
    let abortedOnce = false
    const chunks = await collect(
      adapter.stream(options({
        signal: controller.signal,
        messages: [user('长回答请开始', 'user')],
      })),
      (entry) => {
        if (entry.type === 'text-delta' && !abortedOnce) {
          abortedOnce = true
          controller.abort(new Error('用户停止生成'))
        }
      },
      3000,
    )

    assert.equal(abortedOnce, true, 'the first delta should have reached the consumer before abort')
    assert.deepEqual(chunks, [
      { type: 'block-start', index: 0, blockType: 'text' },
      { type: 'text-delta', index: 0, text: '开始输出' },
      { type: 'block-end', index: 0, block: { type: 'text', text: '开始输出' } },
      { type: 'finish', reason: { kind: 'aborted', failure: { message: '用户停止生成', code: 'ABORTED' } } },
    ])
    assertWellFormed(chunks)
    const finish = finishOf(chunks)
    assert.equal(finish.reason.kind, 'aborted')

    // The upstream HTTP connection must be torn down promptly rather than left hanging.
    const closed = await Promise.race([
      handlerDone.then(() => true),
      delay(2000).then(() => false),
    ])
    assert.equal(closed, true, 'upstream response should close after abort')
    assert.equal(upstreamClosed, true)
    assert.equal(runtime.calls.length, 1)
    assert.equal(runtime.calls[0]!.signal?.aborted, true)
  } finally {
    releaseHandler?.()
    await server.close()
  }
})

test('normalizes a non-2xx HTTP error into a failure finish with status and Retry-After', async () => {
  const server = await startServer(async (_request, res) => {
    res.writeHead(503, {
      'content-type': 'application/json; charset=utf-8',
      'retry-after': '1',
      connection: 'close',
    })
    res.end(JSON.stringify({ error: { message: 'model is overloaded, try again', type: 'server_error', code: 503 } }))
  })
  try {
    const runtime = runtimeFor(server.url)
    const adapter = makeAdapter(runtime)
    const chunks = await collect(adapter.stream(options({ messages: [user('hello', 'user')] })))
    assert.deepEqual(chunks, [
      {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: {
            message: 'model is overloaded, try again',
            code: 'SERVER',
            status: 503,
            providerRetryAfterMs: 1000,
          },
        },
      },
    ])
    assertWellFormed(chunks)
    assert.equal(server.requests.length, 1)
    assert.equal(server.requests[0]!.url, '/v1/chat/completions')
  } finally {
    await server.close()
  }
})

test('normalizes a context-overflow error embedded in the SSE stream and closes partial blocks', async () => {
  const server = await startServer(async (_request, res) => {
    sseHeaders(res)
    writeSse(res, chunk({ role: 'assistant', content: '部分输出' }))
    writeSse(res, {
      error: {
        message: 'the request exceeds the available context size, try increasing it',
        type: 'invalid_request_error',
        code: 400,
      },
    })
    res.end()
  })
  try {
    const runtime = runtimeFor(server.url)
    const adapter = makeAdapter(runtime)
    const chunks = await collect(adapter.stream(options({ messages: [user('hello', 'user')] })))
    assert.deepEqual(chunks, [
      { type: 'block-start', index: 0, blockType: 'text' },
      { type: 'text-delta', index: 0, text: '部分输出' },
      { type: 'block-end', index: 0, block: { type: 'text', text: '部分输出' } },
      {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: {
            message: 'the request exceeds the available context size, try increasing it',
            code: 'CONTEXT_WINDOW_EXCEEDED',
          },
        },
      },
    ])
    assertWellFormed(chunks)
    assert.equal(finishOf(chunks).reason.kind, 'error')
  } finally {
    await server.close()
  }
})

test('normalizes an SSE event: error frame into a single failure finish', async () => {
  const server = await startServer(async (_request, res) => {
    sseHeaders(res)
    res.write(': keep-alive\n\n')
    res.write('event: error\ndata: {"error":{"message":"worker crashed","type":"server_error"}}\n\n')
    res.end()
  })
  try {
    const adapter = makeAdapter(runtimeFor(server.url))
    const chunks = await collect(adapter.stream(options({ messages: [user('hello', 'user')] })))
    assert.deepEqual(chunks, [
      {
        type: 'finish',
        reason: { kind: 'error', failure: { message: 'worker crashed', code: 'SERVER' } },
      },
    ])
    assertWellFormed(chunks)
  } finally {
    await server.close()
  }
})

test('normalizes a refused loopback connection into a TRANSPORT failure finish', async () => {
  // Obtain a port, then close the listener so the adapter's fetch is refused.
  const dead = await startServer(() => undefined)
  const deadUrl = dead.url
  await dead.close()

  const runtime = runtimeFor(deadUrl)
  const adapter = makeAdapter(runtime)
  const chunks = await collect(adapter.stream(options({ messages: [user('hello', 'user')] })), undefined, 6000)
  assert.equal(chunks.length, 1)
  const finish = finishOf(chunks)
  assert.equal(finish.reason.kind, 'error')
  if (finish.reason.kind === 'error') {
    assert.equal(finish.reason.failure.code, 'TRANSPORT')
    assert.match(finish.reason.failure.message, /fetch failed|ECONNREFUSED|connect/i)
  }
  assertWellFormed(chunks)
  assert.equal(runtime.calls.length, 1)
})

test('reports EMPTY_RESPONSE for a completed stream that produced no content blocks', async () => {
  const server = await startServer(async (_request, res) => {
    sseHeaders(res)
    writeSse(res, chunk({ role: 'assistant', content: '' }))
    writeSse(res, chunk({}, 'stop', { prompt_tokens: 5, completion_tokens: 0, total_tokens: 5 }))
    writeSse(res, '[DONE]')
    res.end()
  })
  try {
    const adapter = makeAdapter(runtimeFor(server.url))
    const chunks = await collect(adapter.stream(options({ messages: [user('hello', 'user')] })))
    assert.deepEqual(chunks, [
      { type: 'usage', usage: { inputTokens: 5, outputTokens: 0, totalTokens: 5 } },
      {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: { message: 'local-models: the model returned an empty response', code: 'EMPTY_RESPONSE' },
        },
      },
    ])
    assertWellFormed(chunks)
    assert.equal(finishOf(chunks).reason.kind, 'error')
    assert.equal(server.requests.length, 1)
  } finally {
    await server.close()
  }
})
