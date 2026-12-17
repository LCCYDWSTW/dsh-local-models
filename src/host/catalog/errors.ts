/**
 * Typed, transport-safe errors for the catalog layer. Messages are written for
 * end users (Chinese) and never contain credentials or signed download URLs.
 */
export type CatalogErrorCode =
  | 'invalid_request'
  | 'not_found'
  | 'gated'
  | 'access_denied'
  | 'too_large'
  | 'rate_limited'
  | 'timeout'
  | 'upstream_unavailable'
  | 'upstream_error'
  | 'parse_error'

export class CatalogError extends Error {
  readonly code: CatalogErrorCode
  readonly status?: number

  constructor(code: CatalogErrorCode, message: string, options: { status?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'CatalogError'
    this.code = code
    this.status = options.status
  }
}

export function isCatalogError(error: unknown): error is CatalogError {
  return error instanceof CatalogError || (error instanceof Error && error.name === 'CatalogError' && typeof (error as { code?: unknown }).code === 'string')
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return typeof error === 'string' ? error : '未知错误'
}

/** Prefix a catalog error message with the source label while preserving its code. */
export function withSourceLabel(error: unknown, label: string): CatalogError {
  if (error instanceof CatalogError) {
    const message = error.message.startsWith(`${label}`) ? error.message : `${label}：${error.message}`
    return new CatalogError(error.code, message, { status: error.status, cause: error })
  }
  return new CatalogError('upstream_unavailable', `${label}：${errorMessage(error)}`, { cause: error })
}
