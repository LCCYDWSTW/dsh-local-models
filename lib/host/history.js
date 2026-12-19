/**
 * Mapping from DSH's provider-neutral message and tool vocabulary into the
 * OpenAI-compatible chat body accepted by llama-server. Two conversation modes
 * share this module:
 *
 * - `light`: a short local persona plus plain user/assistant text. DSH-injected
 *   context (runtime snapshots, time/reminder/instruction messages, model-switch
 *   notices) and tool traffic are deliberately dropped so small chat models see
 *   a clean conversation. Genuine user images are still forwarded to vision
 *   models as `image_url` data URLs.
 * - `standard`: complete instructions, user and assistant history including
 *   tool calls, tool results, and the active tool schemas. All system and
 *   developer text is folded in order into one leading system message because
 *   most local GGUF chat templates accept only a leading system turn.
 *
 * Only retained images in user messages are read through the DSH attachment
 * service and sent as `image_url` data URLs. Offloaded images and images in
 * assistant/system/developer/tool history degrade to deterministic placeholder
 * text, so no request reaches llama-server with an unrepresentable image block.
 */
import { Buffer } from 'node:buffer';
import { LlmError } from '@deepseek-ai/dsh-llm';
import { normalizeReasoningLevel, QWEN4_SERVER_EFFORT, reasoningFamily, reasoningLevelsFor } from '../shared/reasoning.js';
/**
 * Per-request thinking control for a reasoning-capable local model. DSH passes
 * the effort selected by its own reasoning selector; an omitted value falls
 * back to the model's saved default (off for legacy installs).
 */
export function reasoningRequestFields(model, requested) {
    const family = reasoningFamily(model);
    if (family === undefined)
        return {};
    const levels = reasoningLevelsFor(model);
    const requestedLevel = normalizeReasoningLevel(requested);
    const storedLevel = normalizeReasoningLevel(model.reasoningDefault);
    const level = requestedLevel !== undefined && levels.includes(requestedLevel)
        ? requestedLevel
        : storedLevel !== undefined && levels.includes(storedLevel)
            ? storedLevel
            : 'off';
    if (family === 'qwen35') {
        // Qwen3.5's template accepts enable_thinking only; sending an explicit
        // false is required because the server-side template default is on.
        return { chat_template_kwargs: { enable_thinking: level !== 'off' } };
    }
    return { reasoning_effort: QWEN4_SERVER_EFFORT[level] };
}
// ---------------------------------------------------------------------------
// Model inputs and request-image preparation
// ---------------------------------------------------------------------------
/** Default pixel/byte budgets for one image sent to llama-server. */
export const IMAGE_REQUEST_LIMITS = Object.freeze({
    /** Maximum width and height of one provider-request image, in pixels. */
    maxDimension: 1280,
    /** Maximum width * height of one provider-request image. */
    maxPixels: 1280 * 1280,
    /** Hard encoded-byte limit for one request image (4 MiB). */
    maxImageBytes: 4 * 1024 * 1024,
    /** Preferred encoded-byte target (3 MiB); only exceeding this may shrink resolution. */
    imageTargetBytes: 3 * 1024 * 1024,
});
/**
 * Whether an installed model accepts native image input. Explicit advertised
 * modalities win; older records without them fall back to a paired `mmproj`.
 */
export function supportsImageInput(model) {
    return model.inputModalities?.includes('image') ?? model.files.some(file => file.role === 'mmproj');
}
/** Modalities advertised for one installed model through DSH's LLM catalog. */
export function modelInputModalities(model) {
    return supportsImageInput(model) ? ['text', 'image'] : ['text'];
}
/**
 * Proportional request-image target for one normalized attachment: longest
 * side at most 1280 px and total pixels at most 1280 * 1280, with a 4 MiB hard
 * byte limit and a 3 MiB preferred target.
 */
export function imageRequestTargetFor(ref) {
    const rawWidth = ref.width;
    const rawHeight = ref.height;
    if (typeof rawWidth !== 'number' || !Number.isFinite(rawWidth) || rawWidth <= 0
        || typeof rawHeight !== 'number' || !Number.isFinite(rawHeight) || rawHeight <= 0) {
        throw new LlmError('local-models: image attachment reference has invalid dimensions', 'UNSUPPORTED_CONTENT');
    }
    const width = Math.max(1, Math.round(rawWidth));
    const height = Math.max(1, Math.round(rawHeight));
    const scale = Math.min(1, IMAGE_REQUEST_LIMITS.maxDimension / width, IMAGE_REQUEST_LIMITS.maxDimension / height, Math.sqrt(IMAGE_REQUEST_LIMITS.maxPixels / (width * height)));
    let targetWidth = Math.max(1, Math.floor(width * scale));
    let targetHeight = Math.max(1, Math.floor(height * scale));
    while (targetWidth * targetHeight > IMAGE_REQUEST_LIMITS.maxPixels && (targetWidth > 1 || targetHeight > 1)) {
        if (targetWidth >= targetHeight && targetWidth > 1)
            targetWidth -= 1;
        else
            targetHeight -= 1;
    }
    return {
        width: targetWidth,
        height: targetHeight,
        maxImageBytes: IMAGE_REQUEST_LIMITS.maxImageBytes,
        imageTargetBytes: IMAGE_REQUEST_LIMITS.imageTargetBytes,
    };
}
/** Source kind recorded on a message, if any; request-only user inputs carry no source. */
function sourceKindOf(message) {
    const source = message.source;
    return typeof source?.kind === 'string' ? source.kind : undefined;
}
/** User-role messages whose content (including images) takes part in a request. */
function isEligibleUserMessage(message, mode) {
    if (message.role !== 'user')
        return false;
    if (mode === 'standard')
        return true;
    const kind = sourceKindOf(message);
    return kind === undefined || kind === 'user';
}
/**
 * Distinct retained image references that will be sent as `image_url` parts:
 * only user messages eligible in the selected mode, never offloaded images and
 * never images carried by assistant/system/developer/tool history.
 */
export function collectRetainedImageRefs(messages, mode) {
    const seen = new Set();
    const refs = [];
    for (const message of messages) {
        if (!isEligibleUserMessage(message, mode))
            continue;
        for (const block of message.content) {
            if (block.type !== 'image' || block.offloaded === true)
                continue;
            const ref = block.attachment;
            if (ref === undefined || ref === null || typeof ref.attachmentId !== 'string' || ref.attachmentId.length === 0) {
                throw new LlmError('local-models: image attachment reference is missing attachmentId', 'UNSUPPORTED_CONTENT');
            }
            if (seen.has(ref.attachmentId))
                continue;
            seen.add(ref.attachmentId);
            refs.push(ref);
        }
    }
    return refs;
}
/**
 * Resolve every retained request image through DSH's attachment service and
 * produce `data:<mediaType>;base64,...` URLs keyed by durable attachment id.
 * Fails with a clear `UNSUPPORTED_CONTENT` LlmError when the service is not
 * mounted, lacks `readImageRequest`, or cannot provide usable image bytes.
 */
export async function prepareImageUrls(messages, mode, resolveAttachments, signal) {
    const urls = new Map();
    const refs = collectRetainedImageRefs(messages, mode);
    if (refs.length === 0)
        return urls;
    signal?.throwIfAborted();
    const store = resolveAttachments?.();
    if (store === undefined) {
        throw new LlmError('local-models: this vision model needs the DSH attachment service to read images, but the attachments service is not available in this composition', 'UNSUPPORTED_CONTENT');
    }
    if (typeof store.readImageRequest !== 'function') {
        throw new LlmError('local-models: the mounted attachment service does not support readImageRequest, so images cannot be sent to this vision model', 'UNSUPPORTED_CONTENT');
    }
    for (const ref of refs) {
        signal?.throwIfAborted();
        const target = imageRequestTargetFor(ref);
        let version;
        try {
            version = await store.readImageRequest(ref, target, signal);
        }
        catch (error) {
            if (signal?.aborted === true)
                throw error;
            if (error instanceof LlmError)
                throw error;
            const message = error instanceof Error ? error.message : String(error);
            throw new LlmError(`local-models: failed to read image attachment "${ref.attachmentId}" for the vision model request: ${message}`, 'UNSUPPORTED_CONTENT', { cause: error });
        }
        signal?.throwIfAborted();
        const data = version?.data;
        if (data === null || data === undefined
            || typeof data.byteLength !== 'number'
            || data.byteLength === 0) {
            throw new LlmError(`local-models: the attachment service returned no image data for "${ref.attachmentId}"`, 'UNSUPPORTED_CONTENT');
        }
        const mediaType = typeof version.mediaType === 'string' && version.mediaType.length > 0
            ? version.mediaType
            : ref.mediaType;
        if (typeof mediaType !== 'string' || mediaType.length === 0 || !mediaType.includes('/')) {
            throw new LlmError(`local-models: image attachment "${ref.attachmentId}" has no usable media type`, 'UNSUPPORTED_CONTENT');
        }
        try {
            const base64 = Buffer.from(data).toString('base64');
            urls.set(ref.attachmentId, `data:${mediaType};base64,${base64}`);
        }
        catch (error) {
            throw new LlmError(`local-models: failed to encode image attachment "${ref.attachmentId}" as base64`, 'UNSUPPORTED_CONTENT', { cause: error });
        }
    }
    return urls;
}
// ---------------------------------------------------------------------------
// Content shaping
// ---------------------------------------------------------------------------
/**
 * DSH wraps injected runtime context in `<system-reminder>` blocks. The
 * authoritative filter is the message source kind; stripping the tag as well
 * keeps a copied reminder inside otherwise genuine user text out of light chat.
 */
const SYSTEM_REMINDER_RE = /<system-reminder\b[^>]*>[\s\S]*?(?:<\/system-reminder\s*>|$)/gi;
/** Remove DSH runtime-context reminder blocks from text. */
export function stripSystemReminders(text) {
    return text.replace(SYSTEM_REMINDER_RE, '');
}
function asRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value
        : undefined;
}
/** Direct text blocks in content order (same semantics as DSH's extractTextContent). */
function textBlocks(content) {
    let text = '';
    for (const block of content) {
        if (block.type === 'text')
            text += block.text;
    }
    return text;
}
/**
 * Render one content array as plain text, keeping deterministic placeholders
 * for blocks the local route does not send (images and files). Used for
 * system/developer/assistant/tool history and for text-only/no-image requests.
 */
function contentText(content) {
    let text = '';
    for (const block of content) {
        if (block.type === 'text') {
            text += block.text;
        }
        else if (block.type === 'image') {
            text += block.offloaded === true ? '[image omitted]' : '[image]';
        }
        else if (block.type === 'file') {
            text += `[file: ${block.attachment.name}]`;
        }
    }
    return text;
}
function isImageUrlPart(part) {
    return part.type === 'image_url';
}
/** Merge adjacent text parts and drop empty text parts. */
function normalizeParts(parts) {
    const merged = [];
    for (const part of parts) {
        if (part.type === 'text') {
            if (part.text.length === 0)
                continue;
            const previous = merged[merged.length - 1];
            if (previous !== undefined && previous.type === 'text') {
                merged[merged.length - 1] = { type: 'text', text: previous.text + part.text };
                continue;
            }
        }
        merged.push(part);
    }
    return merged;
}
/** Collapse a parts list to a plain string when it carries no image; otherwise return normalized parts. */
function collapseParts(parts) {
    const normalized = normalizeParts(parts);
    if (!normalized.some(isImageUrlPart)) {
        return normalized.map(part => part.type === 'text' ? part.text : '').join('');
    }
    return normalized;
}
function originParts(content) {
    return typeof content === 'string' ? [{ type: 'text', text: content }] : [...content];
}
/** Join two message contents with a paragraph break, preserving image parts. */
function mergeContents(previous, next) {
    if (typeof previous === 'string' && typeof next === 'string')
        return `${previous}\n\n${next}`;
    return collapseParts([...originParts(previous), { type: 'text', text: '\n\n' }, ...originParts(next)]);
}
function contentIsEmpty(content) {
    if (typeof content === 'string')
        return content.trim().length === 0;
    return !content.some(part => part.type === 'image_url' || part.text.trim().length > 0);
}
function trimContentEdges(content) {
    if (typeof content === 'string')
        return content.trim();
    const parts = originParts(content);
    while (parts.length > 0) {
        const first = parts[0];
        if (first.type !== 'text')
            break;
        const text = first.text.trimStart();
        if (text.length === 0)
            parts.shift();
        else {
            parts[0] = { type: 'text', text };
            break;
        }
    }
    while (parts.length > 0) {
        const last = parts[parts.length - 1];
        if (last.type !== 'text')
            break;
        const text = last.text.trimEnd();
        if (text.length === 0)
            parts.pop();
        else {
            parts[parts.length - 1] = { type: 'text', text };
            break;
        }
    }
    return collapseParts(parts);
}
/**
 * Build content for one eligible user message. Retained images become
 * `image_url` parts when their URL was resolved; offloaded images stay
 * placeholder text. Returns a plain string whenever no image travels.
 */
function userContent(content, imageUrls, options) {
    const parts = [];
    for (const block of content) {
        if (block.type === 'text') {
            const text = options.stripReminders ? stripSystemReminders(block.text) : block.text;
            if (text.length > 0)
                parts.push({ type: 'text', text });
        }
        else if (block.type === 'image') {
            if (block.offloaded === true) {
                parts.push({ type: 'text', text: '[image omitted]' });
                continue;
            }
            const ref = block.attachment;
            const url = ref === undefined || ref === null ? undefined : imageUrls?.get(ref.attachmentId);
            if (url !== undefined) {
                parts.push({ type: 'image_url', image_url: { url } });
            }
            else {
                parts.push({ type: 'text', text: '[image]' });
            }
        }
        else if (block.type === 'file') {
            if (!options.stripReminders)
                parts.push({ type: 'text', text: `[file: ${block.attachment.name}]` });
        }
    }
    const collapsed = collapseParts(parts);
    return options.stripReminders ? trimContentEdges(collapsed) : collapsed;
}
function appendPlain(out, role, text) {
    const previous = out[out.length - 1];
    if (previous !== undefined && previous.role === role) {
        previous.content = mergeContents(previous.content, text);
        return;
    }
    out.push({ role, content: text });
}
function appendContent(out, role, content) {
    const previous = out[out.length - 1];
    if (previous !== undefined && previous.role === role) {
        previous.content = mergeContents(previous.content, content);
        return;
    }
    out.push({ role, content });
}
function buildLightMessages(messages, systemPrompt, imageUrls) {
    const out = [];
    if (systemPrompt.trim().length > 0)
        out.push({ role: 'system', content: systemPrompt });
    for (const message of messages) {
        if (message.role === 'user') {
            // Only genuine user input and source-less request inputs reach light chat.
            // Everything else (time-context, latest-reminder, runtime-context,
            // agent-instructions, model-selection, session-reference, ...) is injected.
            if (!isEligibleUserMessage(message, 'light'))
                continue;
            const content = userContent(message.content, imageUrls, { stripReminders: true });
            if (!contentIsEmpty(content))
                appendContent(out, 'user', content);
        }
        else if (message.role === 'assistant') {
            // Images in assistant history are never sent natively; they degrade to placeholders.
            const text = contentText(message.content);
            if (text.trim().length > 0)
                appendPlain(out, 'assistant', text);
        }
        // system, developer and tool messages are intentionally dropped in light mode.
    }
    return out;
}
function buildStandardMessages(messages, systemPrompt, imageUrls) {
    const systemParts = [];
    if (systemPrompt !== undefined && systemPrompt.trim().length > 0)
        systemParts.push(systemPrompt);
    const out = [];
    for (const message of messages) {
        switch (message.role) {
            case 'system':
            case 'developer': {
                // Developer tool-addition/tool-removal blocks are protocol metadata, not
                // prose; tool definitions travel in `tools`, and text instructions are
                // folded into the leading system message. Images degrade to placeholders.
                const text = contentText(message.content);
                if (text.trim().length > 0)
                    systemParts.push(text);
                break;
            }
            case 'user': {
                const content = userContent(message.content, imageUrls, { stripReminders: false });
                if (contentIsEmpty(content))
                    break;
                appendContent(out, 'user', content);
                break;
            }
            case 'assistant': {
                // Assistant images (and reasoning) are not replayed; images become placeholders.
                let text = '';
                const toolCalls = [];
                for (const block of message.content) {
                    if (block.type === 'text') {
                        text += block.text;
                    }
                    else if (block.type === 'image') {
                        text += block.offloaded === true ? '[image omitted]' : '[image]';
                    }
                    else if (block.type === 'file') {
                        text += `[file: ${block.attachment.name}]`;
                    }
                    else if (block.type === 'tool-call') {
                        const args = typeof block.arguments === 'string'
                            ? block.arguments
                            : JSON.stringify(block.arguments ?? {});
                        toolCalls.push({
                            id: String(block.id),
                            type: 'function',
                            function: { name: block.name, arguments: args },
                        });
                    }
                    // Reasoning blocks are not replayed into local chat history.
                }
                if (text.trim().length === 0 && toolCalls.length === 0)
                    break;
                out.push({
                    role: 'assistant',
                    // Most local chat templates tolerate an empty string better than null
                    // when an assistant turn carries only tool calls.
                    content: text,
                    ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
                });
                break;
            }
            case 'tool': {
                // Tool-result images are degraded to placeholder text in the tool string;
                // llama.cpp chat templates reliably accept string tool content only.
                const text = contentText(message.content);
                out.push({
                    role: 'tool',
                    tool_call_id: String(message.toolCallId),
                    content: text,
                });
                break;
            }
        }
    }
    if (systemParts.length === 0)
        return out;
    return [{ role: 'system', content: systemParts.join('\n\n') }, ...out];
}
/**
 * Convert DSH request messages for one model mode.
 * @param messages - DSH request messages (durable messages and request-only user inputs).
 * @param options - selected mode, light persona, optional one-shot system text and resolved image URLs.
 * @returns OpenAI-compatible messages ready for the request body.
 */
export function mapDshMessages(messages, options) {
    if (options.mode === 'light') {
        return buildLightMessages(messages, options.system ?? options.lightSystemPrompt, options.imageUrls);
    }
    return buildStandardMessages(messages, options.system, options.imageUrls);
}
/**
 * Map DSH tool schemas to OpenAI function tools. Deferred-loading hints have no
 * local equivalent and are omitted; the route does not advertise tool updates.
 */
export function mapTools(tools) {
    if (!Array.isArray(tools) || tools.length === 0)
        return [];
    const mapped = [];
    for (const tool of tools) {
        if (typeof tool.name !== 'string' || tool.name.length === 0)
            continue;
        const parameters = asRecord(tool.parameters);
        mapped.push({
            type: 'function',
            function: {
                name: tool.name,
                description: typeof tool.description === 'string' ? tool.description : '',
                parameters: parameters ?? { type: 'object', properties: {} },
            },
        });
    }
    return mapped;
}
/**
 * Build the complete streaming chat-completions body for one installed model.
 * Light mode never sends tool definitions; standard mode sends active tools.
 * `imageUrls` supplies pre-resolved data URLs for retained user images; without
 * them every image degrades to placeholder text (the text-only/no-image path).
 */
export function buildChatRequest(model, options, lightSystemPrompt, imageUrls) {
    const mode = model.mode === 'standard' ? 'standard' : 'light';
    const messages = mapDshMessages(options.messages, {
        mode,
        lightSystemPrompt,
        ...(options.system === undefined ? {} : { system: options.system }),
        ...(imageUrls === undefined ? {} : { imageUrls }),
    });
    const request = {
        model: model.id,
        messages,
        stream: true,
        stream_options: { include_usage: true },
    };
    const maxTokens = options.maxTokens ?? model.maxTokens;
    if (typeof maxTokens === 'number' && Number.isFinite(maxTokens) && maxTokens > 0) {
        request.max_tokens = Math.floor(maxTokens);
    }
    if (typeof options.temperature === 'number' && Number.isFinite(options.temperature)) {
        request.temperature = options.temperature;
    }
    Object.assign(request, reasoningRequestFields(model, options.reasoningEffort));
    if (Array.isArray(options.stop)) {
        const stop = options.stop.filter((value) => typeof value === 'string' && value.length > 0);
        if (stop.length > 0)
            request.stop = stop;
    }
    if (mode === 'standard') {
        const tools = mapTools(options.tools);
        if (tools.length > 0)
            request.tools = tools;
    }
    return request;
}
/**
 * Async request builder used by the streaming adapter: for vision-capable
 * models it resolves retained user images through DSH's attachments service
 * and embeds them as `image_url` data URLs; text-only models and image-free
 * requests take the synchronous path unchanged.
 */
export async function prepareChatRequest(model, options, lightSystemPrompt, resolveAttachments, signal) {
    if (!supportsImageInput(model))
        return buildChatRequest(model, options, lightSystemPrompt);
    const mode = model.mode === 'standard' ? 'standard' : 'light';
    const imageUrls = await prepareImageUrls(options.messages, mode, resolveAttachments, signal);
    return buildChatRequest(model, options, lightSystemPrompt, imageUrls);
}
