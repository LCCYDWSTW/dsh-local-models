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
import type { ContentBlock, GenerateOptions, RequestMessage, ToolSchema } from '@deepseek-ai/dsh-llm'

import type { InstalledModel, ModelMode } from '../shared/contracts.js'

/** Function tool call in an assistant history message. `arguments` stays a raw JSON string. */
export interface OpenAiToolCall {
  id: string
  type: 'function'
  function: {
    name: string
    arguments: string
  }
}

/** Function tool definition offered to the model. */
export interface OpenAiToolSpec {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

/** One chat message in llama-server's OpenAI-compatible format. */
export interface OpenAiChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  tool_calls?: OpenAiToolCall[]
  tool_call_id?: string
}

/** Request body for `POST /v1/chat/completions` with streaming enabled. */
export interface OpenAiChatRequest {
  model: string
  messages: OpenAiChatMessage[]
  stream: true
  stream_options: { include_usage: true }
  max_tokens?: number
  temperature?: number
  stop?: string[]
  tools?: OpenAiToolSpec[]
}

/** Options controlling message translation. */
export interface MessageMapOptions {
  mode: ModelMode
  lightSystemPrompt: string
  /** Caller-supplied one-shot system text (`GenerateOptions.system`), when present. */
  system?: string
}

/**
 * DSH wraps injected runtime context in `<system-reminder>` blocks. The
 * authoritative filter is the message source kind; stripping the tag as well
 * keeps a copied reminder inside otherwise genuine user text out of light chat.
 */
const SYSTEM_REMINDER_RE = /<system-reminder\b[^>]*>[\s\S]*?(?:<\/system-reminder\s*>|$)/gi

/** Remove DSH runtime-context reminder blocks from text. */
export function stripSystemReminders(text: string): string {
  return text.replace(SYSTEM_REMINDER_RE, '')
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

/** Direct text blocks in content order (same semantics as DSH's extractTextContent). */
function textBlocks(content: readonly ContentBlock[]): string {
  let text = ''
  for (const block of content) {
    if (block.type === 'text') text += block.text
  }
  return text
}

/** Render one content array for standard history, keeping deterministic placeholders for non-text blocks. */
function contentText(content: readonly ContentBlock[]): string {
  let text = ''
  for (const block of content) {
    if (block.type === 'text') {
      text += block.text
    } else if (block.type === 'image') {
      text += block.offloaded === true ? '[image omitted]' : '[image]'
    } else if (block.type === 'file') {
      text += `[file: ${block.attachment.name}]`
    }
  }
  return text
}

/** Source kind recorded on a message, if any; request-only user inputs carry no source. */
function sourceKindOf(message: RequestMessage): string | undefined {
  const source = (message as { readonly source?: { readonly kind?: unknown } }).source
  return typeof source?.kind === 'string' ? source.kind : undefined
}

function appendPlain(out: OpenAiChatMessage[], role: 'user' | 'assistant', text: string): void {
  const previous = out[out.length - 1]
  if (previous !== undefined && previous.role === role) {
    previous.content = `${previous.content}\n\n${text}`
    return
  }
  out.push({ role, content: text })
}

function buildLightMessages(messages: readonly RequestMessage[], systemPrompt: string): OpenAiChatMessage[] {
  const out: OpenAiChatMessage[] = []
  if (systemPrompt.trim().length > 0) out.push({ role: 'system', content: systemPrompt })
  for (const message of messages) {
    if (message.role === 'user') {
      const kind = sourceKindOf(message)
      // Only genuine user input and source-less request inputs reach light chat.
      // Everything else (time-context, latest-reminder, runtime-context,
      // agent-instructions, model-selection, session-reference, ...) is injected.
      if (kind !== undefined && kind !== 'user') continue
      const text = stripSystemReminders(textBlocks(message.content)).trim()
      if (text.length > 0) appendPlain(out, 'user', text)
    } else if (message.role === 'assistant') {
      const text = textBlocks(message.content)
      if (text.trim().length > 0) appendPlain(out, 'assistant', text)
    }
    // system, developer and tool messages are intentionally dropped in light mode.
  }
  return out
}

function buildStandardMessages(messages: readonly RequestMessage[], systemPrompt: string | undefined): OpenAiChatMessage[] {
  const systemParts: string[] = []
  if (systemPrompt !== undefined && systemPrompt.trim().length > 0) systemParts.push(systemPrompt)
  const out: OpenAiChatMessage[] = []

  for (const message of messages) {
    switch (message.role) {
      case 'system':
      case 'developer': {
        // Developer tool-addition/tool-removal blocks are protocol metadata, not
        // prose; tool definitions travel in `tools`, and text instructions are
        // folded into the leading system message.
        const text = textBlocks(message.content)
        if (text.trim().length > 0) systemParts.push(text)
        break
      }
      case 'user': {
        const text = contentText(message.content)
        if (text.trim().length === 0) break
        const previous = out[out.length - 1]
        if (previous !== undefined && previous.role === 'user') {
          previous.content = `${previous.content}\n\n${text}`
        } else {
          out.push({ role: 'user', content: text })
        }
        break
      }
      case 'assistant': {
        let text = ''
        const toolCalls: OpenAiToolCall[] = []
        for (const block of message.content) {
          if (block.type === 'text') {
            text += block.text
          } else if (block.type === 'tool-call') {
            const args = typeof block.arguments === 'string'
              ? block.arguments
              : JSON.stringify(block.arguments ?? {})
            toolCalls.push({
              id: String(block.id),
              type: 'function',
              function: { name: block.name, arguments: args },
            })
          }
          // Reasoning blocks are not replayed into local chat history.
        }
        if (text.trim().length === 0 && toolCalls.length === 0) break
        out.push({
          role: 'assistant',
          // Most local chat templates tolerate an empty string better than null
          // when an assistant turn carries only tool calls.
          content: text,
          ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        })
        break
      }
      case 'tool': {
        const text = contentText(message.content)
        out.push({
          role: 'tool',
          tool_call_id: String(message.toolCallId),
          content: text,
        })
        break
      }
    }
  }

  if (systemParts.length === 0) return out
  return [{ role: 'system', content: systemParts.join('\n\n') }, ...out]
}

/**
 * Convert DSH request messages for one model mode.
 * @param messages - DSH request messages (durable messages and request-only user inputs).
 * @param options - selected mode, light persona, and optional one-shot system text.
 * @returns OpenAI-compatible messages ready for the request body.
 */
export function mapDshMessages(messages: readonly RequestMessage[], options: MessageMapOptions): OpenAiChatMessage[] {
  if (options.mode === 'light') {
    return buildLightMessages(messages, options.system ?? options.lightSystemPrompt)
  }
  return buildStandardMessages(messages, options.system)
}

/**
 * Map DSH tool schemas to OpenAI function tools. Deferred-loading hints have no
 * local equivalent and are omitted; the route does not advertise tool updates.
 */
export function mapTools(tools: readonly ToolSchema[] | undefined): OpenAiToolSpec[] {
  if (!Array.isArray(tools) || tools.length === 0) return []
  const mapped: OpenAiToolSpec[] = []
  for (const tool of tools) {
    if (typeof tool.name !== 'string' || tool.name.length === 0) continue
    const parameters = asRecord(tool.parameters)
    mapped.push({
      type: 'function',
      function: {
        name: tool.name,
        description: typeof tool.description === 'string' ? tool.description : '',
        parameters: parameters ?? { type: 'object', properties: {} },
      },
    })
  }
  return mapped
}

/**
 * Build the complete streaming chat-completions body for one installed model.
 * Light mode never sends tool definitions; standard mode sends active tools.
 */
export function buildChatRequest(
  model: InstalledModel,
  options: GenerateOptions,
  lightSystemPrompt: string,
): OpenAiChatRequest {
  const mode: ModelMode = model.mode === 'standard' ? 'standard' : 'light'
  const messages = mapDshMessages(options.messages, {
    mode,
    lightSystemPrompt,
    ...(options.system === undefined ? {} : { system: options.system }),
  })
  const request: OpenAiChatRequest = {
    model: model.id,
    messages,
    stream: true,
    stream_options: { include_usage: true },
  }
  const maxTokens = options.maxTokens ?? model.maxTokens
  if (typeof maxTokens === 'number' && Number.isFinite(maxTokens) && maxTokens > 0) {
    request.max_tokens = Math.floor(maxTokens)
  }
  if (typeof options.temperature === 'number' && Number.isFinite(options.temperature)) {
    request.temperature = options.temperature
  }
  if (Array.isArray(options.stop)) {
    const stop = options.stop.filter((value): value is string => typeof value === 'string' && value.length > 0)
    if (stop.length > 0) request.stop = stop
  }
  if (mode === 'standard') {
    const tools = mapTools(options.tools)
    if (tools.length > 0) request.tools = tools
  }
  return request
}
