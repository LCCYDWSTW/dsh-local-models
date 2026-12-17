/**
 * Mapping from DSH's provider-neutral message and tool vocabulary into the
 * OpenAI-compatible chat body accepted by llama-server. Two conversation modes
 * share this module:
 *
 * - `light`: a short local persona plus plain user/assistant text. DSH-injected
 *   context (runtime snapshots, time/reminder/instruction messages, model-switch
 *   notices) and tool traffic are deliberately dropped so small chat models see
 *   a clean conversation.
 * - `standard`: complete instructions, user and assistant history including
 *   tool calls, tool results, and the active tool schemas. All system and
 *   developer text is folded in order into one leading system message because
 *   most local GGUF chat templates accept only a leading system turn.
 */
import type { GenerateOptions, RequestMessage, ToolSchema } from '@deepseek-ai/dsh-llm';
import type { InstalledModel, ModelMode } from '../shared/contracts.js';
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
/** One chat message in llama-server's OpenAI-compatible format. */
export interface OpenAiChatMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string;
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
    stop?: string[];
    tools?: OpenAiToolSpec[];
}
/** Options controlling message translation. */
export interface MessageMapOptions {
    mode: ModelMode;
    lightSystemPrompt: string;
    /** Caller-supplied one-shot system text (`GenerateOptions.system`), when present. */
    system?: string;
}
/** Remove DSH runtime-context reminder blocks from text. */
export declare function stripSystemReminders(text: string): string;
/**
 * Convert DSH request messages for one model mode.
 * @param messages - DSH request messages (durable messages and request-only user inputs).
 * @param options - selected mode, light persona, and optional one-shot system text.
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
 */
export declare function buildChatRequest(model: InstalledModel, options: GenerateOptions, lightSystemPrompt: string): OpenAiChatRequest;
