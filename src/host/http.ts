/** Minimal JSON HTTP helpers for the plugin's same-origin management routes. */
import type { IncomingMessage, ServerResponse } from 'node:http'

import type { ApiErrorBody } from '../shared/contracts.js'

export class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

/** Send a JSON response with non-cacheable API headers. */
export function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  if (res.writableEnded) return
  const payload = Buffer.from(JSON.stringify(body), 'utf8')
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(payload.byteLength),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  })
  res.end(payload)
}

/** Send one structured API error. */
export function sendError(res: ServerResponse, status: number, code: string, message: string): void {
  const body: ApiErrorBody = { ok: false, error: { code, message } }
  sendJson(res, status, body)
}

/**
 * Read and parse a bounded JSON request body. Returns undefined for an empty
 * body, which lets handlers supply their own defaults where appropriate.
 */
export async function readJsonBody(req: IncomingMessage, maxBytes = 64 * 1024): Promise<unknown> {
  const declared = Number(req.headers['content-length'])
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, 'BODY_TOO_LARGE', '请求内容过大')
  }
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk as Buffer
    total += buffer.byteLength
    if (total > maxBytes) {
      throw new HttpError(413, 'BODY_TOO_LARGE', '请求内容过大')
    }
    chunks.push(buffer)
  }
  if (total === 0) return undefined
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new HttpError(400, 'INVALID_JSON', '请求体不是有效的 JSON')
  }
}

/** Narrow a parsed body to a non-array plain object. */
export function asObject(value: unknown, label = '请求体'): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_REQUEST', `${label}必须是 JSON 对象`)
  }
  return value as Record<string, unknown>
}

/** Return a required non-empty string field. */
export function requiredString(body: Record<string, unknown>, field: string): string {
  const value = body[field]
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(400, 'INVALID_REQUEST', `缺少必填字段 ${field}`)
  }
  return value.trim()
}

/** Return an optional string field, treating blank strings as absent. */
export function optionalString(body: Record<string, unknown>, field: string): string | undefined {
  const value = body[field]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new HttpError(400, 'INVALID_REQUEST', `字段 ${field} 必须是字符串`)
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}

/** Return an optional positive integer field. */
export function optionalPositiveInt(body: Record<string, unknown>, field: string, max = 1_048_576): number | undefined {
  const value = body[field]
  if (value === undefined || value === null || value === '') return undefined
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > max) {
    throw new HttpError(400, 'INVALID_REQUEST', `字段 ${field} 必须是 1–${max} 的整数`)
  }
  return num
}

/** Convert an arbitrary thrown value into a user-facing error message. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message
  if (typeof error === 'string' && error.trim().length > 0) return error
  return '未知错误'
}

/** Extract a stable error code when a thrown module error carries one. */
export function errorCode(error: unknown, fallback = 'INTERNAL_ERROR'): string {
  if (error !== null && typeof error === 'object') {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(code)) return code
  }
  return fallback
}

