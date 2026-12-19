/**
 * DSH LLM adapter for installed local models served by the managed
 * llama-server runtime. Messages and tools are mapped to the OpenAI-compatible
 * `/v1/chat/completions` protocol and translated back into DSH StreamChunks.
 *
 * Every failure and cancellation is normalized into exactly one terminal
 * `finish` chunk (after closing any open blocks and emitting captured usage),
 * so direct consumers and `LlmRuntime` both observe the same clean protocol.
 */
import { LlmAdapter } from '@deepseek-ai/dsh-llm';
import type { BuiltinLlmFailureCode, FinishReason, GenerateOptions, LlmFailure, LlmModelInfo, LlmProviderInfo, LlmResolvedModelInfo, StreamChunk, TokenUsage } from '@deepseek-ai/dsh-llm';
import type { InstalledModel } from '../shared/contracts.js';
import { type AttachmentStoreLike } from './history.js';
import type { RuntimeAccess } from './runtime-contract.js';
/** Installed-model lookup the adapter reads without filesystem or runtime I/O. */
export interface AdapterModelSource {
    list(): InstalledModel[];
    get(id: string): InstalledModel | undefined;
}
/** Dependencies handed to {@link LocalModelsAdapter} when the plugin mounts. */
export interface LocalModelsAdapterOptions {
    /** Provider group label shown in the native model selector. */
    providerName: string;
    /** Managed runtime: starts llama-server and resolves the authenticated endpoint. */
    runtime: RuntimeAccess;
    /** In-memory installed-model registry (`ModelStore` satisfies this). */
    models: AdapterModelSource;
    /** User-defined category order for consistent selector sorting; optional for tests. */
    categories?: () => readonly string[];
    /** Short persona used by light-mode conversations. */
    lightSystemPrompt: string;
    /**
     * Resolves DSH's attachment service on demand for vision-model image input.
     * Omitted, or returning undefined, makes an image-bearing vision request fail
     * with a clear `UNSUPPORTED_CONTENT` error instead of sending broken content.
     */
    resolveAttachments?: () => AttachmentStoreLike | undefined;
    /** Fetch implementation override for tests; defaults to the global fetch. */
    fetch?: typeof globalThis.fetch;
}
/**
 * Map llama-server/OpenAI usage counters into DSH's disjoint token counts.
 * `prompt_tokens` includes cached input, so cached tokens are split out of
 * `inputTokens`; reported totals are preserved rather than re-derived.
 */
export declare function mapOpenAiUsage(raw: unknown): TokenUsage | undefined;
/** Facts extracted from an OpenAI-compatible error payload. */
export interface ApiErrorMeta {
    message: string;
    code?: unknown;
    type?: unknown;
    status?: unknown;
}
/**
 * Extract a provider error from common shapes: `{error: "..."}`,
 * `{error: {message, type, code, status}}`, `{message, code, type}` and
 * `{detail: "..."}`. Returns `undefined` when the payload is not an error.
 */
export declare function extractApiError(payload: unknown): ApiErrorMeta | undefined;
/** Classified HTTP/API failure, before converting into an LlmFailure. */
export interface ClassifiedFailure {
    code: BuiltinLlmFailureCode;
    message: string;
    status?: number;
}
/**
 * Classify an HTTP status and error message into a stable DSH failure code.
 * Message-level signals (context overflow, content filter, unknown model) win
 * over a generic status such as 400, and provider `code`/`type` values are
 * honored before status defaults.
 */
export declare function classifyHttpFailure(statusInput: number | undefined, messageInput: string, meta?: Pick<ApiErrorMeta, 'code' | 'type' | 'status'>): ClassifiedFailure;
/** Convert a raw error value (e.g. an SSE error payload) into a DSH failure. */
export declare function failureFromApiError(raw: unknown): LlmFailure;
/**
 * Parse a `Retry-After` header into a positive millisecond delay. Accepts both
 * delta-seconds and an HTTP date; malformed or past values are ignored.
 */
export declare function parseRetryAfterMs(value: string | null | undefined, now?: number): number | undefined;
/** Build the DSH failure for one non-2xx HTTP response body. */
export declare function parseHttpFailure(status: number, bodyText: string, retryAfterHeader?: string | null): LlmFailure;
/**
 * Normalize any thrown value into the terminal DSH finish reason. Exported so
 * unit tests can pin down timeout/transport/abort classification without I/O.
 */
export declare function classifyStreamFailure(error: unknown, signal?: AbortSignal): FinishReason;
/** Add an actionable Chinese hint when llama-server rejects an over-long prompt. */
export declare function withContextHelp(failure: LlmFailure, contextWindow: number): LlmFailure;
/** Join a runtime loopback endpoint with `/v1/chat/completions` without doubling `/v1`. */
export declare function chatCompletionsUrl(baseUrl: string): string;
/**
 * Stateful translator from OpenAI `chat.completion.chunk` SSE payloads to DSH
 * StreamChunks. Block indexes are assigned in first-seen order; tool-call
 * argument fragments are concatenated verbatim into the raw JSON string.
 */
export declare class OpenAiChunkTranslator {
    private nextIndex;
    private readonly blocks;
    private active;
    private readonly tools;
    private _usage;
    private _finishReason;
    /** Latest valid usage observed in any chunk. */
    get usage(): TokenUsage | undefined;
    /** Raw provider finish_reason, when one arrived. */
    get finishReason(): string | undefined;
    /** Number of content blocks started so far. */
    get blockCount(): number;
    /** Consume one parsed SSE JSON payload and return the chunks it completes. */
    pushPayload(payload: unknown): StreamChunk[];
    private pushDelta;
    private appendText;
    private closeActive;
    private appendToolCall;
    /**
     * Close every block that is still open. Idempotent: safe to call on the
     * normal path and again from a failure path.
     */
    closeChunks(): StreamChunk[];
    /**
     * Resolve the terminal finish reason. A clean completion with no content
     * blocks is `EMPTY_RESPONSE`, a stream cut before its terminal marker is
     * `STREAM_CLOSED`, and `length`/`content_filter` keep their own semantics.
     */
    finish(sawDone: boolean): FinishReason;
}
/** DSH LLM adapter backed by the managed llama-server runtime and ModelStore. */
export declare class LocalModelsAdapter extends LlmAdapter {
    private readonly providerName;
    private readonly runtime;
    private readonly models;
    private readonly categories;
    private readonly lightSystemPrompt;
    private readonly resolveAttachments;
    private readonly fetchImpl;
    constructor(options: LocalModelsAdapterOptions);
    /** Provider group label from plugin configuration; the id must equal the route. */
    providerInfo(provider: string): LlmProviderInfo;
    /**
     * Advertise every installed model, running or unloaded. Reads only the
     * in-memory store: no filesystem probes, no runtime status calls, no I/O.
     */
    listModels(provider: string): Promise<readonly LlmModelInfo[]>;
    /**
     * Describe one installed model's static limits. Must stay cheap because the
     * Host catalog resolves every listed model on each selector refresh; it
     * never loads weights, starts a process, or touches the network.
     */
    resolveModel(provider: string, model: string, _signal?: AbortSignal): Promise<LlmResolvedModelInfo>;
    /**
     * Stream one chat completion. Ensures the exact model is loaded, maps DSH
     * messages per the model's mode, calls llama-server's OpenAI-compatible
     * endpoint, and yields DSH StreamChunks ending in exactly one finish chunk.
     */
    stream(options: GenerateOptions): AsyncIterable<StreamChunk>;
}
/** Convenience factory for the Host plugin entry. */
export declare function createLocalModelsAdapter(options: LocalModelsAdapterOptions): LocalModelsAdapter;
