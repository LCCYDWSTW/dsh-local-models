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
/** Render one content array for standard history, keeping deterministic placeholders for non-text blocks. */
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
/** Source kind recorded on a message, if any; request-only user inputs carry no source. */
function sourceKindOf(message) {
    const source = message.source;
    return typeof source?.kind === 'string' ? source.kind : undefined;
}
function appendPlain(out, role, text) {
    const previous = out[out.length - 1];
    if (previous !== undefined && previous.role === role) {
        previous.content = `${previous.content}\n\n${text}`;
        return;
    }
    out.push({ role, content: text });
}
function buildLightMessages(messages, systemPrompt) {
    const out = [];
    if (systemPrompt.trim().length > 0)
        out.push({ role: 'system', content: systemPrompt });
    for (const message of messages) {
        if (message.role === 'user') {
            const kind = sourceKindOf(message);
            // Only genuine user input and source-less request inputs reach light chat.
            // Everything else (time-context, latest-reminder, runtime-context,
            // agent-instructions, model-selection, session-reference, ...) is injected.
            if (kind !== undefined && kind !== 'user')
                continue;
            const text = stripSystemReminders(textBlocks(message.content)).trim();
            if (text.length > 0)
                appendPlain(out, 'user', text);
        }
        else if (message.role === 'assistant') {
            const text = textBlocks(message.content);
            if (text.trim().length > 0)
                appendPlain(out, 'assistant', text);
        }
        // system, developer and tool messages are intentionally dropped in light mode.
    }
    return out;
}
function buildStandardMessages(messages, systemPrompt) {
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
                // folded into the leading system message.
                const text = textBlocks(message.content);
                if (text.trim().length > 0)
                    systemParts.push(text);
                break;
            }
            case 'user': {
                const text = contentText(message.content);
                if (text.trim().length === 0)
                    break;
                const previous = out[out.length - 1];
                if (previous !== undefined && previous.role === 'user') {
                    previous.content = `${previous.content}\n\n${text}`;
                }
                else {
                    out.push({ role: 'user', content: text });
                }
                break;
            }
            case 'assistant': {
                let text = '';
                const toolCalls = [];
                for (const block of message.content) {
                    if (block.type === 'text') {
                        text += block.text;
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
 * @param options - selected mode, light persona, and optional one-shot system text.
 * @returns OpenAI-compatible messages ready for the request body.
 */
export function mapDshMessages(messages, options) {
    if (options.mode === 'light') {
        return buildLightMessages(messages, options.system ?? options.lightSystemPrompt);
    }
    return buildStandardMessages(messages, options.system);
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
 */
export function buildChatRequest(model, options, lightSystemPrompt) {
    const mode = model.mode === 'standard' ? 'standard' : 'light';
    const messages = mapDshMessages(options.messages, {
        mode,
        lightSystemPrompt,
        ...(options.system === undefined ? {} : { system: options.system }),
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
