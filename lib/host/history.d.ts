import type { GenerateOptions, RequestMessage, ToolSchema } from '@deepseek-ai/dsh-llm';
import type { InstalledModel, ModelInputModality, ModelMode } from '../shared/contracts.js';
/** Function tool call in an assistant history message. `arguments` stays a raw JSON string. */
export interface OpenAiToolCall {
    id: string;
    type: 'function';
    function: {
        name: string;
        arguments: string;
    };
}
/** Function tool definition offered to the model. */
export interface OpenAiToolSpec {
    type: 'function';
    function: {
        name: string;
        description: string;
        parameters: Record<string, unknown>;
    };
}
/** One OpenAI-compatible content part; images travel as base64 data URLs. */
export type OpenAiContentPart = {
    type: 'text';
    text: string;
} | {
    type: 'image_url';
    image_url: {
        url: string;
    };
};
/** Message content: plain text unless retained images are sent as data URLs. */
export type OpenAiContent = string | OpenAiContentPart[];
/** One chat message in llama-server's OpenAI-compatible format. */
export interface OpenAiChatMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: OpenAiContent;
    tool_calls?: OpenAiToolCall[];
    tool_call_id?: string;
}
/** Request body for `POST /v1/chat/completions` with streaming enabled. */
export interface OpenAiChatRequest {
    model: string;
    messages: OpenAiChatMessage[];
    stream: true;
    stream_options: {
        include_usage: true;
    };
    max_tokens?: number;
    temperature?: number;
    /** llama.cpp OpenAI-compatible thinking control: "none" or a template level. */
    reasoning_effort?: string;
    /** Qwen3.5's Jinja chat template exposes only this boolean thinking switch. */
    chat_template_kwargs?: {
        enable_thinking?: boolean;
    };
    stop?: string[];
    tools?: OpenAiToolSpec[];
}
/**
 * Per-request thinking control for a reasoning-capable local model. DSH passes
 * the effort selected by its own reasoning selector; an omitted value falls
 * back to the model's saved default (off for legacy installs).
 */
export declare function reasoningRequestFields(model: Pick<InstalledModel, 'name' | 'family' | 'reasoningDefault'>, requested: unknown): Pick<OpenAiChatRequest, 'reasoning_effort' | 'chat_template_kwargs'>;
/** Options controlling message translation. */
export interface MessageMapOptions {
    mode: ModelMode;
    lightSystemPrompt: string;
    /** Caller-supplied one-shot system text (`GenerateOptions.system`), when present. */
    system?: string;
    /** Resolved `data:<mediaType>;base64,...` URL by durable attachment id. */
    imageUrls?: ReadonlyMap<string, string>;
}
/** Default pixel/byte budgets for one image sent to llama-server. */
export declare const IMAGE_REQUEST_LIMITS: Readonly<{
    /** Maximum width and height of one provider-request image, in pixels. */
    maxDimension: 1280;
    /** Maximum width * height of one provider-request image. */
    maxPixels: number;
    /** Hard encoded-byte limit for one request image (4 MiB). */
    maxImageBytes: number;
    /** Preferred encoded-byte target (3 MiB); only exceeding this may shrink resolution. */
    imageTargetBytes: number;
}>;
/** Structural view of DSH's normalized image reference (no dsh-attachment dependency). */
export interface ImageAttachmentRefLike {
    readonly attachmentId: string;
    readonly mediaType: string;
    readonly bytes?: number;
    readonly width: number;
    readonly height: number;
    readonly name?: string;
}
/** Dimensions and byte budgets passed to `attachments.readImageRequest`. */
export interface ImageRequestTargetLike {
    /** Maximum request width in pixels. */
    readonly width: number;
    /** Maximum request height in pixels. */
    readonly height: number;
    /** Hard encoded-byte limit before base64 expansion. */
    readonly maxImageBytes: number;
    /** Preferred encoded-byte target, no greater than `maxImageBytes`. */
    readonly imageTargetBytes: number;
}
/** Structural view of the request image version returned by `readImageRequest`. */
export interface RequestImageAttachmentLike {
    /** Encoded request bytes. */
    readonly data: Uint8Array;
    /** Media type of the encoded request bytes. */
    readonly mediaType: string;
    readonly bytes?: number;
    readonly width?: number;
    readonly height?: number;
}
/** Minimal slice of DSH's `ctx.attachments` service used by the vision path. */
export interface AttachmentStoreLike {
    readImageRequest(ref: ImageAttachmentRefLike, target: ImageRequestTargetLike, signal?: AbortSignal): Promise<RequestImageAttachmentLike> | RequestImageAttachmentLike;
}
/**
 * Whether an installed model accepts native image input. Explicit advertised
 * modalities win; older records without them fall back to a paired `mmproj`.
 */
export declare function supportsImageInput(model: Pick<InstalledModel, 'inputModalities' | 'files'>): boolean;
/** Modalities advertised for one installed model through DSH's LLM catalog. */
export declare function modelInputModalities(model: Pick<InstalledModel, 'inputModalities' | 'files'>): readonly ModelInputModality[];
/**
 * Proportional request-image target for one normalized attachment: longest
 * side at most 1280 px and total pixels at most 1280 * 1280, with a 4 MiB hard
 * byte limit and a 3 MiB preferred target.
 */
export declare function imageRequestTargetFor(ref: Pick<ImageAttachmentRefLike, 'width' | 'height'>): ImageRequestTargetLike;
/**
 * Distinct retained image references that will be sent as `image_url` parts:
 * only user messages eligible in the selected mode, never offloaded images and
 * never images carried by assistant/system/developer/tool history.
 */
export declare function collectRetainedImageRefs(messages: readonly RequestMessage[], mode: ModelMode): ImageAttachmentRefLike[];
/**
 * Resolve every retained request image through DSH's attachment service and
 * produce `data:<mediaType>;base64,...` URLs keyed by durable attachment id.
 * Fails with a clear `UNSUPPORTED_CONTENT` LlmError when the service is not
 * mounted, lacks `readImageRequest`, or cannot provide usable image bytes.
 */
export declare function prepareImageUrls(messages: readonly RequestMessage[], mode: ModelMode, resolveAttachments: (() => AttachmentStoreLike | undefined) | undefined, signal?: AbortSignal): Promise<Map<string, string>>;
/** Remove DSH runtime-context reminder blocks from text. */
export declare function stripSystemReminders(text: string): string;
/**
 * Convert DSH request messages for one model mode.
 * @param messages - DSH request messages (durable messages and request-only user inputs).
 * @param options - selected mode, light persona, optional one-shot system text and resolved image URLs.
 * @returns OpenAI-compatible messages ready for the request body.
 */
export declare function mapDshMessages(messages: readonly RequestMessage[], options: MessageMapOptions): OpenAiChatMessage[];
/**
 * Map DSH tool schemas to OpenAI function tools. Deferred-loading hints have no
 * local equivalent and are omitted; the route does not advertise tool updates.
 */
export declare function mapTools(tools: readonly ToolSchema[] | undefined): OpenAiToolSpec[];
/**
 * Build the complete streaming chat-completions body for one installed model.
 * Light mode never sends tool definitions; standard mode sends active tools.
 * `imageUrls` supplies pre-resolved data URLs for retained user images; without
 * them every image degrades to placeholder text (the text-only/no-image path).
 */
export declare function buildChatRequest(model: InstalledModel, options: GenerateOptions, lightSystemPrompt: string, imageUrls?: ReadonlyMap<string, string>): OpenAiChatRequest;
/**
 * Async request builder used by the streaming adapter: for vision-capable
 * models it resolves retained user images through DSH's attachments service
 * and embeds them as `image_url` data URLs; text-only models and image-free
 * requests take the synchronous path unchanged.
 */
export declare function prepareChatRequest(model: InstalledModel, options: GenerateOptions, lightSystemPrompt: string, resolveAttachments?: () => AttachmentStoreLike | undefined, signal?: AbortSignal): Promise<OpenAiChatRequest>;
