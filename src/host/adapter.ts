/**
 * DSH LLM adapter for installed local models served by the managed
 * llama-server runtime. Messages and tools are mapped to the OpenAI-compatible
 * `/v1/chat/completions` protocol and translated back into DSH StreamChunks.
 *
 * Every failure and cancellation is normalized into exactly one terminal
 * `finish` chunk (after closing any open blocks and emitting captured usage),
 * so direct consumers and `LlmRuntime` both observe the same clean protocol.
 */
import {
  attributionHeaders,
  LLM_FAILURE_CODES,
  LlmAdapter,
  LlmError,
  ToolCallId,
} from '@deepseek-ai/dsh-llm'
import type {
  BuiltinLlmFailureCode,
  FinishReason,
  GenerateOptions,
  LlmFailure,
  LlmModelInfo,
  LlmProviderInfo,
  LlmReasoningEffortInfo,
  LlmResolvedModelInfo,
  StreamChunk,
  TokenUsage,
} from '@deepseek-ai/dsh-llm'

import type { InstalledModel } from '../shared/contracts.js'
import {
  normalizeReasoningLevel,
  REASONING_LEVEL_NAMES,
  reasoningLevelsFor,
  supportsReasoning,
} from '../shared/reasoning.js'
import { MIN_STANDARD_MODE_CONTEXT } from '../shared/model-mode.js'
import { modelInputModalities, prepareChatRequest, type AttachmentStoreLike } from './history.js'
import type { RuntimeAccess } from './runtime-contract.js'
import { abortError, readSse } from './sse.js'

/** Installed-model lookup the adapter reads without filesystem or runtime I/O. */
export interface AdapterModelSource {
  list(): InstalledModel[]
  get(id: string): InstalledModel | undefined
}

/** Dependencies handed to {@link LocalModelsAdapter} when the plugin mounts. */
export interface LocalModelsAdapterOptions {
  /** Provider group label shown in the native model selector. */
  providerName: string
  /** Managed runtime: starts llama-server and resolves the authenticated endpoint. */
  runtime: RuntimeAccess
  /** In-memory installed-model registry (`ModelStore` satisfies this). */
  models: AdapterModelSource
  /** User-defined category order for consistent selector sorting; optional for tests. */
  categories?: () => readonly string[]
  /** Short persona used by light-mode conversations. */
  lightSystemPrompt: string
  /**
   * Resolves DSH's attachment service on demand for vision-model image input.
   * Omitted, or returning undefined, makes an image-bearing vision request fail
   * with a clear `UNSUPPORTED_CONTENT` error instead of sending broken content.
   */
  resolveAttachments?: () => AttachmentStoreLike | undefined
  /** Fetch implementation override for tests; defaults to the global fetch. */
  fetch?: typeof globalThis.fetch
}

// ---------------------------------------------------------------------------
// Small value guards
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) return value
  }
  return undefined
}

function nonNegativeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : undefined
}

function validHttpStatus(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599
    ? value
    : undefined
}

function fallbackToolCallId(blockIndex: number): string {
  return `call-${blockIndex}`
}

// ---------------------------------------------------------------------------
// OpenAI-compatible usage and error classification
// ---------------------------------------------------------------------------

/**
 * Map llama-server/OpenAI usage counters into DSH's disjoint token counts.
 * `prompt_tokens` includes cached input, so cached tokens are split out of
 * `inputTokens`; reported totals are preserved rather than re-derived.
 */
export function mapOpenAiUsage(raw: unknown): TokenUsage | undefined {
  const usage = asRecord(raw)
  if (usage === undefined) return undefined
  const prompt = nonNegativeInt(usage.prompt_tokens)
  const completion = nonNegativeInt(usage.completion_tokens)
  if (prompt === undefined && completion === undefined) return undefined
  const promptDetails = asRecord(usage.prompt_tokens_details)
  const completionDetails = asRecord(usage.completion_tokens_details)
  const cached = nonNegativeInt(promptDetails?.cached_tokens)
  const reasoning = nonNegativeInt(completionDetails?.reasoning_tokens)
  const inputTokens = cached !== undefined ? Math.max(0, (prompt ?? 0) - cached) : (prompt ?? 0)
  const outputTokens = completion ?? 0
  const total = nonNegativeInt(usage.total_tokens)
  return {
    inputTokens,
    outputTokens,
    ...(total === undefined ? {} : { totalTokens: total }),
    ...(cached === undefined || cached === 0 ? {} : { cacheReadTokens: cached }),
    ...(reasoning === undefined || reasoning === 0 ? {} : { reasoningTokens: reasoning }),
  }
}

/** Facts extracted from an OpenAI-compatible error payload. */
export interface ApiErrorMeta {
  message: string
  code?: unknown
  type?: unknown
  status?: unknown
}

/**
 * Extract a provider error from common shapes: `{error: "..."}`,
 * `{error: {message, type, code, status}}`, `{message, code, type}` and
 * `{detail: "..."}`. Returns `undefined` when the payload is not an error.
 */
export function extractApiError(payload: unknown): ApiErrorMeta | undefined {
  const root = asRecord(payload)
  if (root === undefined) return undefined
  const error = root.error
  if (typeof error === 'string' && error.trim().length > 0) return { message: error }
  const errorRecord = asRecord(error)
  if (errorRecord !== undefined) {
    const message = firstString(errorRecord.message, errorRecord.detail, errorRecord.error) ?? ''
    return {
      message,
      ...(errorRecord.code === undefined ? {} : { code: errorRecord.code }),
      ...(errorRecord.type === undefined ? {} : { type: errorRecord.type }),
      ...(errorRecord.status === undefined ? {} : { status: errorRecord.status }),
    }
  }
  if (typeof root.message === 'string' && root.message.trim().length > 0) {
    return {
      message: root.message,
      ...(root.code === undefined ? {} : { code: root.code }),
      ...(root.type === undefined ? {} : { type: root.type }),
      ...(root.status === undefined ? {} : { status: root.status }),
    }
  }
  if (typeof root.detail === 'string' && root.detail.trim().length > 0) return { message: root.detail }
  return undefined
}

const CONTEXT_OVERFLOW_RE = /context[\s_-]*(?:window|length|size)[\s\S]{0,80}(?:exceed|overflow|limit)|(?:exceed|overflow)s?[\s\S]{0,80}context[\s_-]*(?:window|length|size)|context_length_exceeded|n_ctx|prompt is too long|too many tokens/i
const MODEL_NOT_FOUND_RE = /model[\s\S]{0,60}(?:not found|unknown|does not exist|not loaded|not available|not installed)|unknown model|model_not_found|no such model/i
const CONTENT_FILTER_RE = /content[\s_-]*filter|content policy|blocked by (?:safety|policy)/i
const QUOTA_RE = /\bquota\b|insufficient quota|out of credits|credit balance/i
const TIMEOUT_RE = /\btime(?:d)?\s*out\b|\btimeout\b|etimedout/i
const NETWORK_RE = /fetch failed|network|socket|connection (?:refused|reset|closed)|premature close|other side closed/i

/** Known OpenAI-compatible error type strings mapped to DSH failure codes. */
const ERROR_TYPE_CODES: Readonly<Record<string, BuiltinLlmFailureCode>> = {
  authentication_error: 'AUTH',
  invalid_api_key: 'AUTH',
  permission_error: 'AUTH',
  rate_limit_error: 'RATE_LIMIT',
  rate_limit_exceeded: 'RATE_LIMIT',
  insufficient_quota: 'QUOTA',
  quota_exceeded: 'QUOTA',
  invalid_request_error: 'INVALID_REQUEST',
  server_error: 'SERVER',
  api_error: 'SERVER',
  overloaded_error: 'SERVER',
  timeout_error: 'TIMEOUT',
  content_filter_error: 'CONTENT_REFUSED',
}

function mappedErrorType(raw: string | undefined): BuiltinLlmFailureCode | undefined {
  if (raw === undefined) return undefined
  if (Object.hasOwn(LLM_FAILURE_CODES, raw)) return raw as BuiltinLlmFailureCode
  const lower = raw.toLowerCase()
  if (lower === 'context_length_exceeded') return 'CONTEXT_WINDOW_EXCEEDED'
  return ERROR_TYPE_CODES[lower]
}

/** Classified HTTP/API failure, before converting into an LlmFailure. */
export interface ClassifiedFailure {
  code: BuiltinLlmFailureCode
  message: string
  status?: number
}

/**
 * Classify an HTTP status and error message into a stable DSH failure code.
 * Message-level signals (context overflow, content filter, unknown model) win
 * over a generic status such as 400, and provider `code`/`type` values are
 * honored before status defaults.
 */
export function classifyHttpFailure(
  statusInput: number | undefined,
  messageInput: string,
  meta: Pick<ApiErrorMeta, 'code' | 'type' | 'status'> = {},
): ClassifiedFailure {
  const status = validHttpStatus(statusInput) ?? validHttpStatus(meta.status)
  const rawMessage = typeof messageInput === 'string' ? messageInput.trim() : ''
  const clean = rawMessage.replace(/\s+/g, ' ').trim().slice(0, 2000)
  const message = clean.length > 0
    ? clean
    : status !== undefined
      ? `local-models: llama-server returned HTTP ${status}`
      : 'local-models: the local model request failed'

  let code: BuiltinLlmFailureCode | undefined
  if (CONTEXT_OVERFLOW_RE.test(message)) code = 'CONTEXT_WINDOW_EXCEEDED'
  else if (CONTENT_FILTER_RE.test(message)) code = 'CONTENT_REFUSED'
  else if (MODEL_NOT_FOUND_RE.test(message)) code = 'UNKNOWN_MODEL'

  if (code === undefined) {
    const rawCode = typeof meta.code === 'string' ? meta.code : typeof meta.type === 'string' ? meta.type : undefined
    code = mappedErrorType(rawCode)
  }

  if (code === undefined && status !== undefined) {
    if (status === 401 || status === 403) code = 'AUTH'
    else if (status === 402) code = 'QUOTA'
    else if (status === 429) code = QUOTA_RE.test(message) ? 'QUOTA' : 'RATE_LIMIT'
    else if (status === 408 || status === 504) code = 'TIMEOUT'
    else if (status === 400 || status === 404 || status === 413 || status === 415 || status === 422) code = 'INVALID_REQUEST'
    else if (status >= 500 && status <= 599) code = 'SERVER'
    else code = `HTTP_${status}` as BuiltinLlmFailureCode
  }

  if (code === undefined) {
    if (TIMEOUT_RE.test(message)) code = 'TIMEOUT'
    else if (QUOTA_RE.test(message)) code = 'QUOTA'
    else if (NETWORK_RE.test(message)) code = 'TRANSPORT'
    else code = 'UNKNOWN'
  }

  return { code, message, ...(status === undefined ? {} : { status }) }
}

function makeFailure(classified: ClassifiedFailure, extra: { providerRetryAfterMs?: number } = {}): LlmFailure {
  return {
    message: classified.message,
    code: classified.code,
    ...(classified.status === undefined ? {} : { status: classified.status }),
    ...(extra.providerRetryAfterMs === undefined ? {} : { providerRetryAfterMs: extra.providerRetryAfterMs }),
  }
}

function classifyMeta(meta: ApiErrorMeta): LlmFailure {
  return makeFailure(classifyHttpFailure(validHttpStatus(meta.status), meta.message, meta))
}

/** Convert a raw error value (e.g. an SSE error payload) into a DSH failure. */
export function failureFromApiError(raw: unknown): LlmFailure {
  if (typeof raw === 'string') {
    const classified = classifyHttpFailure(undefined, raw)
    return makeFailure(classified)
  }
  const extracted = extractApiError({ error: raw })
  if (extracted !== undefined) return classifyMeta(extracted)
  const classified = classifyHttpFailure(undefined, '')
  return makeFailure(classified)
}

function failureFromSseErrorEvent(data: string): LlmFailure {
  const trimmed = data.trim()
  if (trimmed.length === 0) {
    return makeFailure({ code: 'UNKNOWN', message: 'local-models: llama-server reported an unspecified stream error' })
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return failureFromApiError(trimmed)
  }
  if (typeof parsed === 'string') return failureFromApiError(parsed)
  const meta = extractApiError(parsed)
  if (meta !== undefined) return classifyMeta(meta)
  return failureFromApiError(parsed)
}

/**
 * Parse a `Retry-After` header into a positive millisecond delay. Accepts both
 * delta-seconds and an HTTP date; malformed or past values are ignored.
 */
export function parseRetryAfterMs(value: string | null | undefined, now = Date.now()): number | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed.length === 0) return undefined
  const seconds = Number(trimmed)
  if (Number.isFinite(seconds)) return seconds > 0 ? Math.round(seconds * 1000) : undefined
  const at = Date.parse(trimmed)
  if (!Number.isFinite(at)) return undefined
  const delay = at - now
  return delay > 0 ? delay : undefined
}

/** Build the DSH failure for one non-2xx HTTP response body. */
export function parseHttpFailure(status: number, bodyText: string, retryAfterHeader?: string | null): LlmFailure {
  const trimmed = bodyText.trim()
  let meta: ApiErrorMeta | undefined
  if (trimmed.length > 0) {
    try {
      meta = extractApiError(JSON.parse(trimmed))
    } catch {
      meta = undefined
    }
  }
  const rawMessage = meta !== undefined && meta.message.trim().length > 0 ? meta.message : trimmed
  const classified = classifyHttpFailure(status, rawMessage, meta ?? {})
  const retryAfterMs = parseRetryAfterMs(retryAfterHeader)
  return makeFailure(
    { ...classified, status: classified.status ?? status },
    retryAfterMs === undefined ? {} : { providerRetryAfterMs: retryAfterMs },
  )
}

function errorMessageOf(error: unknown): string {
  if (error instanceof Error) {
    const base = error.message.trim()
    const cause: unknown = (error as { cause?: unknown }).cause
    const causeMessage = cause instanceof Error && cause.message.trim().length > 0 ? cause.message.trim() : undefined
    if (base.length > 0) return causeMessage !== undefined && !base.includes(causeMessage) ? `${base}: ${causeMessage}` : base
    if (causeMessage !== undefined) return causeMessage
  }
  if (typeof error === 'string' && error.trim().length > 0) return error.trim()
  return 'local-models: the local model request failed'
}

function errorName(error: unknown): string | undefined {
  if (error === null || typeof error !== 'object') return undefined
  return typeof (error as { name?: unknown }).name === 'string' ? (error as { name: string }).name : undefined
}

function isAbortError(error: unknown): boolean {
  const name = errorName(error)
  if (name === 'AbortError') return true
  return error !== null && typeof error === 'object' && (error as { code?: unknown }).code === 'ABORT_ERR'
}

function networkErrorCode(error: unknown, depth = 0): string | undefined {
  if (error === null || typeof error !== 'object' || depth > 4) return undefined
  const code = (error as { code?: unknown }).code
  if (typeof code === 'string' && code.length > 0) return code
  const cause: unknown = (error as { cause?: unknown }).cause
  return cause === undefined ? undefined : networkErrorCode(cause, depth + 1)
}

function abortFailureMessage(signal: AbortSignal | undefined, error: unknown): string {
  const reason: unknown = signal?.reason
  if (reason instanceof Error && reason.message.trim().length > 0) return reason.message.trim()
  if (typeof reason === 'string' && reason.trim().length > 0) return reason.trim()
  const message = errorMessageOf(error)
  return message === 'local-models: the local model request failed' ? 'local-models: request aborted' : message
}

/**
 * Normalize any thrown value into the terminal DSH finish reason. Exported so
 * unit tests can pin down timeout/transport/abort classification without I/O.
 */
export function classifyStreamFailure(error: unknown, signal?: AbortSignal): FinishReason {
  if (signal?.aborted === true || isAbortError(error)) {
    return { kind: 'aborted', failure: { message: abortFailureMessage(signal, error), code: 'ABORTED' } }
  }
  if (error instanceof LlmError) {
    return error.failure.code === 'ABORTED'
      ? { kind: 'aborted', failure: error.failure }
      : { kind: 'error', failure: error.failure }
  }
  const message = errorMessageOf(error)
  const name = errorName(error)
  if (name === 'TimeoutError' || name === 'HeadersTimeoutError' || name === 'BodyTimeoutError' || TIMEOUT_RE.test(message)) {
    return { kind: 'error', failure: { message, code: 'TIMEOUT' } }
  }
  const code = networkErrorCode(error)
  if (code !== undefined) {
    if (code === 'ETIMEDOUT' || code.includes('TIMEOUT')) return { kind: 'error', failure: { message, code: 'TIMEOUT' } }
    if (/^(?:ECONN|EAI_|UND_ERR|ERR_SOCKET|EPIPE|ENOTFOUND|EHOSTUNREACH|ENETUNREACH)/.test(code)) {
      return { kind: 'error', failure: { message, code: 'TRANSPORT' } }
    }
  }
  if (NETWORK_RE.test(message)) return { kind: 'error', failure: { message, code: 'TRANSPORT' } }
  return { kind: 'error', failure: { message, code: 'UNKNOWN' } }
}

/** Add an actionable Chinese hint when llama-server rejects an over-long prompt. */
export function withContextHelp(failure: LlmFailure, contextWindow: number): LlmFailure {
  if (failure.code !== 'CONTEXT_WINDOW_EXCEEDED') return failure
  return {
    ...failure,
    message: `${failure.message}（本地模型上下文只有 ${contextWindow} tokens，本次请求的对话历史或完整提示超过了它。请新建对话、缩短内容；标准模式需要至少 ${MIN_STANDARD_MODE_CONTEXT / 1024}K 上下文，当前请用轻聊。）`,
  }
}

/** Join a runtime loopback endpoint with `/v1/chat/completions` without doubling `/v1`. */
export function chatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  if (trimmed.length === 0) throw new LlmError('local-models: the runtime returned an empty endpoint URL', 'TRANSPORT')
  return /\/v1$/i.test(trimmed) ? `${trimmed}/chat/completions` : `${trimmed}/v1/chat/completions`
}

/** Read at most `limit` characters from a response body for diagnostics. */
async function readBoundedText(response: Response, limit = 8192): Promise<string> {
  if (response.body === null) return ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  try {
    while (text.length < limit) {
      const { done, value } = await reader.read()
      if (done) break
      if (value !== undefined) text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
  } catch {
    // Diagnostic text is best effort; the original status stays authoritative.
  } finally {
    try {
      await reader.cancel()
    } catch {
      // Already closed or errored.
    }
  }
  return text.length > limit ? text.slice(0, limit) : text
}

// ---------------------------------------------------------------------------
// OpenAI stream chunk -> DSH StreamChunk translation
// ---------------------------------------------------------------------------

interface TextBlockState {
  readonly kind: 'text' | 'reasoning'
  readonly index: number
  text: string
  closed: boolean
}

interface ToolBlockState {
  readonly kind: 'tool-call'
  readonly index: number
  readonly key: number
  id: string
  name: string
  arguments: string
  closed: boolean
}

type ContentBlockState = TextBlockState | ToolBlockState

/**
 * Stateful translator from OpenAI `chat.completion.chunk` SSE payloads to DSH
 * StreamChunks. Block indexes are assigned in first-seen order; tool-call
 * argument fragments are concatenated verbatim into the raw JSON string.
 */
export class OpenAiChunkTranslator {
  private nextIndex = 0
  private readonly blocks: ContentBlockState[] = []
  private active: TextBlockState | undefined
  private readonly tools = new Map<number, ToolBlockState>()
  private _usage: TokenUsage | undefined
  private _finishReason: string | undefined

  /** Latest valid usage observed in any chunk. */
  get usage(): TokenUsage | undefined {
    return this._usage
  }

  /** Raw provider finish_reason, when one arrived. */
  get finishReason(): string | undefined {
    return this._finishReason
  }

  /** Number of content blocks started so far. */
  get blockCount(): number {
    return this.blocks.length
  }

  /** Consume one parsed SSE JSON payload and return the chunks it completes. */
  pushPayload(payload: unknown): StreamChunk[] {
    const root = asRecord(payload)
    if (root === undefined) throw new LlmError('local-models: malformed chat completion chunk', 'MALFORMED_RESPONSE')
    if (root.error !== undefined) throw LlmError.fromFailure(failureFromApiError(root.error))
    const usage = mapOpenAiUsage(root.usage)
    if (usage !== undefined) this._usage = usage

    const out: StreamChunk[] = []
    const choices = root.choices
    if (!Array.isArray(choices)) return out
    for (const rawChoice of choices) {
      const choice = asRecord(rawChoice)
      if (choice === undefined) continue
      // n=1 is always requested; ignore any extra choice a server might add.
      if (typeof choice.index === 'number' && choice.index !== 0) continue
      const delta = asRecord(choice.delta)
      if (delta !== undefined) this.pushDelta(delta, out)
      if (typeof choice.finish_reason === 'string' && choice.finish_reason.length > 0) {
        this._finishReason = choice.finish_reason
      }
    }
    return out
  }

  private pushDelta(delta: Record<string, unknown>, out: StreamChunk[]): void {
    const reasoning = [delta.reasoning_content, delta.reasoning]
      .find((value): value is string => typeof value === 'string' && value.length > 0)
    if (reasoning !== undefined) this.appendText('reasoning', reasoning, out)

    const content = delta.content
    if (typeof content === 'string') {
      if (content.length > 0) this.appendText('text', content, out)
    } else if (Array.isArray(content)) {
      for (const part of content) {
        const record = asRecord(part)
        if (record !== undefined && record.type === 'text' && typeof record.text === 'string' && record.text.length > 0) {
          this.appendText('text', record.text, out)
        }
      }
    }

    const toolCalls = delta.tool_calls
    if (Array.isArray(toolCalls)) {
      for (let position = 0; position < toolCalls.length; position += 1) {
        const raw = asRecord(toolCalls[position])
        if (raw === undefined) continue
        const rawIndex = raw.index
        const key = typeof rawIndex === 'number' && Number.isInteger(rawIndex) && rawIndex >= 0 ? rawIndex : position
        this.appendToolCall(key, raw, out)
      }
    }
  }

  private appendText(kind: 'text' | 'reasoning', text: string, out: StreamChunk[]): void {
    if (this.active !== undefined && this.active.kind !== kind) this.closeActive(out)
    if (this.active === undefined) {
      const block: TextBlockState = { kind, index: this.nextIndex, text: '', closed: false }
      this.nextIndex += 1
      this.blocks.push(block)
      this.active = block
      out.push({ type: 'block-start', index: block.index, blockType: kind })
    }
    this.active.text += text
    out.push(kind === 'text'
      ? { type: 'text-delta', index: this.active.index, text }
      : { type: 'reasoning-delta', index: this.active.index, text })
  }

  private closeActive(out: StreamChunk[]): void {
    const block = this.active
    if (block === undefined) return
    this.active = undefined
    if (block.closed) return
    block.closed = true
    const content = block.kind === 'text'
      ? { type: 'text' as const, text: block.text }
      : { type: 'reasoning' as const, text: block.text }
    out.push({ type: 'block-end', index: block.index, block: content })
  }

  private appendToolCall(key: number, chunk: Record<string, unknown>, out: StreamChunk[]): void {
    const rawFunction = asRecord(chunk.function)
    const id = typeof chunk.id === 'string' ? chunk.id : ''
    const name = rawFunction !== undefined && typeof rawFunction.name === 'string' ? rawFunction.name : ''
    const argumentsDelta = rawFunction !== undefined && typeof rawFunction.arguments === 'string'
      ? rawFunction.arguments
      : ''
    if (id.length === 0 && name.length === 0 && argumentsDelta.length === 0) return

    let block = this.tools.get(key)
    if (block === undefined) {
      this.closeActive(out)
      block = {
        kind: 'tool-call',
        index: this.nextIndex,
        key,
        id,
        name,
        arguments: argumentsDelta,
        closed: false,
      }
      this.nextIndex += 1
      this.blocks.push(block)
      this.tools.set(key, block)
      out.push({ type: 'block-start', index: block.index, blockType: 'tool-call' })
    } else {
      if (id.length > 0) block.id = id
      if (name.length > 0) block.name = name
      block.arguments += argumentsDelta
    }

    const currentId = block.id.length > 0 ? block.id : fallbackToolCallId(block.index)
    out.push({
      type: 'tool-call-delta',
      index: block.index,
      id: ToolCallId(currentId),
      ...(block.name.length > 0 ? { name: block.name } : {}),
      argumentsDelta,
    })
  }

  /**
   * Close every block that is still open. Idempotent: safe to call on the
   * normal path and again from a failure path.
   */
  closeChunks(): StreamChunk[] {
    const out: StreamChunk[] = []
    this.closeActive(out)
    for (const block of this.blocks) {
      if (block.kind !== 'tool-call' || block.closed) continue
      block.closed = true
      out.push({
        type: 'block-end',
        index: block.index,
        block: {
          type: 'tool-call',
          id: ToolCallId(block.id.length > 0 ? block.id : fallbackToolCallId(block.index)),
          name: block.name,
          arguments: block.arguments,
        },
      })
    }
    return out
  }

  /**
   * Resolve the terminal finish reason. A clean completion with no content
   * blocks is `EMPTY_RESPONSE`, a stream cut before its terminal marker is
   * `STREAM_CLOSED`, and `length`/`content_filter` keep their own semantics.
   */
  finish(sawDone: boolean): FinishReason {
    const raw = this._finishReason?.toLowerCase()
    const blockCount = this.blocks.length
    const empty = (): FinishReason => ({
      kind: 'error',
      failure: { message: 'local-models: the model returned an empty response', code: 'EMPTY_RESPONSE' },
    })
    if (raw === undefined && !sawDone) {
      if (blockCount === 0) return empty()
      return {
        kind: 'error',
        failure: { message: 'local-models: the model stream ended before completion', code: 'STREAM_CLOSED' },
      }
    }
    if (raw === 'length' || raw === 'max_tokens' || raw === 'max_output_tokens') return { kind: 'max-tokens' }
    if (raw === 'content_filter') {
      return {
        kind: 'error',
        failure: { message: 'local-models: the model response was blocked by content filtering', code: 'CONTENT_REFUSED' },
      }
    }
    if (raw === 'tool_calls' || raw === 'function_call' || raw === 'tool_use') {
      if (this.tools.size > 0) return { kind: 'tool-calls' }
      return blockCount === 0 ? empty() : { kind: 'stop' }
    }
    return blockCount === 0 ? empty() : { kind: 'stop' }
  }
}

// ---------------------------------------------------------------------------
// The adapter
// ---------------------------------------------------------------------------

/** DSH LLM adapter backed by the managed llama-server runtime and ModelStore. */
export class LocalModelsAdapter extends LlmAdapter {
  private readonly providerName: string
  private readonly runtime: RuntimeAccess
  private readonly models: AdapterModelSource
  private readonly categories: (() => readonly string[]) | undefined
  private readonly lightSystemPrompt: string
  private readonly resolveAttachments: (() => AttachmentStoreLike | undefined) | undefined
  private readonly fetchImpl: typeof globalThis.fetch

  constructor(options: LocalModelsAdapterOptions) {
    super()
    this.providerName = options.providerName?.trim() || '本地模型'
    this.runtime = options.runtime
    this.models = options.models
    this.categories = options.categories
    this.lightSystemPrompt = options.lightSystemPrompt ?? ''
    this.resolveAttachments = options.resolveAttachments
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
  }

  /** Provider group label from plugin configuration; the id must equal the route. */
  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: this.providerName }
  }

  /**
   * Advertise every installed model, running or unloaded. Reads only the
   * in-memory store: no filesystem probes, no runtime status calls, no I/O.
   */
  override async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    const order = this.categories?.() ?? []
    const rank = (category: string | undefined): number => {
      if (category === undefined || category.trim().length === 0) return order.length + 1
      const index = order.indexOf(category)
      return index < 0 ? order.length : index
    }
    return this.models.list()
      .filter(model => model.showInSelector !== false)
      .map((model, index) => ({ model, index }))
      .sort((left, right) => rank(left.model.category) - rank(right.model.category) || left.index - right.index)
      .map(({ model }): LlmModelInfo => {
        const description = model.description?.trim()
        const category = model.category?.trim()
        return {
          provider,
          id: model.id,
          name: model.name,
          ...(description === undefined || description.length === 0 ? {} : { description }),
          ...(category === undefined || category.length === 0 ? {} : { badge: { text: category, tone: 'neutral' as const } }),
          inputModalities: modelInputModalities(model),
        }
      })
  }

  /**
   * Describe one installed model's static limits. Must stay cheap because the
   * Host catalog resolves every listed model on each selector refresh; it
   * never loads weights, starts a process, or touches the network.
   */
  override async resolveModel(provider: string, model: string, _signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    const entry = this.models.get(model)
    if (entry === undefined) throw new LlmError(`local-models: model "${model}" is not installed`, 'UNKNOWN_MODEL')
    const description = entry.description?.trim()
    const levels = reasoningLevelsFor(entry)
    const storedDefault = normalizeReasoningLevel(entry.reasoningDefault)
    const defaultLevel = storedDefault !== undefined && levels.includes(storedDefault) ? storedDefault : 'off'
    return {
      provider,
      id: model,
      name: entry.name,
      ...(description === undefined || description.length === 0 ? {} : { description }),
      inputModalities: modelInputModalities(entry),
      context: { contextWindow: entry.contextWindow },
      defaultMaxTokens: entry.maxTokens,
      ...(levels.length > 0
        ? {
          reasoning: {
            efforts: levels.map((level): LlmReasoningEffortInfo => ({
              id: level as LlmReasoningEffortInfo['id'],
              name: REASONING_LEVEL_NAMES[level],
            })),
            defaultEffort: defaultLevel as LlmReasoningEffortInfo['id'],
          },
        }
        : {}),
    }
  }

  /**
   * Stream one chat completion. Ensures the exact model is loaded, maps DSH
   * messages per the model's mode, calls llama-server's OpenAI-compatible
   * endpoint, and yields DSH StreamChunks ending in exactly one finish chunk.
   */
  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const controller = new AbortController()
    const signal = options.signal === undefined
      ? controller.signal
      : AbortSignal.any([options.signal, controller.signal])
    const translator = new OpenAiChunkTranslator()
    try {
      const model = this.models.get(options.model)
      if (model === undefined) throw new LlmError(`local-models: model "${options.model}" is not installed`, 'UNKNOWN_MODEL')
      const endpoint = await this.runtime.ensureModelLoaded(options.model, signal)
      if (signal.aborted) throw abortError(signal)
      const url = chatCompletionsUrl(endpoint.baseUrl)
      const body = await prepareChatRequest(model, options, this.lightSystemPrompt, this.resolveAttachments, signal)
      const headers: Record<string, string> = {
        ...attributionHeaders(),
        'content-type': 'application/json',
        accept: 'text/event-stream',
        authorization: `Bearer ${endpoint.apiKey}`,
      }

      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      })

      if (!response.ok) {
        const errorText = await readBoundedText(response)
        throw LlmError.fromFailure(withContextHelp(parseHttpFailure(response.status, errorText, response.headers.get('retry-after')), model.contextWindow))
      }

      const contentType = response.headers.get('content-type') ?? ''
      if (/^application\/json\b/i.test(contentType)) {
        const text = await readBoundedText(response, 64 * 1024)
        let parsed: unknown
        try {
          parsed = JSON.parse(text)
        } catch {
          throw new LlmError('local-models: llama-server returned an unreadable response', 'MALFORMED_RESPONSE')
        }
        const meta = extractApiError(parsed)
        if (meta !== undefined) throw LlmError.fromFailure(classifyMeta(meta))
        throw new LlmError('local-models: llama-server returned JSON instead of an SSE stream', 'MALFORMED_RESPONSE')
      }
      if (response.body === null) throw new LlmError('local-models: llama-server returned an empty response body', 'EMPTY_RESPONSE')

      let sawDone = false
      let streamFailure: LlmFailure | undefined
      for await (const event of readSse(response.body, signal)) {
        if (event.event === 'error') {
          streamFailure = withContextHelp(failureFromSseErrorEvent(event.data), model.contextWindow)
          break
        }
        const trimmed = event.data.trim()
        if (trimmed.length === 0) continue
        if (trimmed === '[DONE]') {
          sawDone = true
          break
        }
        let payload: unknown
        try {
          payload = JSON.parse(event.data)
        } catch {
          throw new LlmError('local-models: llama-server sent a malformed SSE event', 'MALFORMED_RESPONSE')
        }
        const record = asRecord(payload)
        if (record !== undefined && record.error !== undefined) {
          streamFailure = failureFromApiError(record.error)
          break
        }
        for (const chunk of translator.pushPayload(payload)) yield chunk
      }
      if (streamFailure !== undefined) throw LlmError.fromFailure(streamFailure)
      if (signal.aborted) throw abortError(signal)

      for (const chunk of translator.closeChunks()) yield chunk
      if (translator.usage !== undefined) yield { type: 'usage', usage: translator.usage }
      yield { type: 'finish', reason: translator.finish(sawDone) }
    } catch (error: unknown) {
      // Close every started block before the terminal finish so the chunk
      // stream stays well formed even on abort, HTTP errors and mid-stream
      // protocol failures. closeChunks() is idempotent.
      for (const chunk of translator.closeChunks()) yield chunk
      if (translator.usage !== undefined) yield { type: 'usage', usage: translator.usage }
      yield { type: 'finish', reason: classifyStreamFailure(error, options.signal) }
    } finally {
      controller.abort()
    }
  }
}

/** Convenience factory for the Host plugin entry. */
export function createLocalModelsAdapter(options: LocalModelsAdapterOptions): LocalModelsAdapter {
  return new LocalModelsAdapter(options)
}
