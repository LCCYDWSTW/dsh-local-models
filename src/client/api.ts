/**
 * Same-origin management API client for the settings page. Every route answers
 * `{ ok: true, data }` or `{ ok: false, error: { code, message } }`; this module
 * turns transport and envelope failures into one `LmApiError` shape the page can
 * render, and keeps aborted searches distinguishable from real failures.
 */
import { API_PREFIX } from '../shared/constants'
import type {
  ActionResult,
  CategoryActionRequest,
  DetailRequest,
  DownloadAction,
  DownloadRequest,
  ImportRequest,
  ImportResult,
  LocalModelsState,
  ModelActionRequest,
  ModelUpdateRequest,
  RepoDetail,
  SearchRequest,
  SearchResult,
  StartDownloadResult,
} from '../shared/contracts'
import { classifyApiResponse, isAbortError } from './pure'
import type { Translate } from './locales'

/** Which layer produced the failure. */
export type LmApiErrorKind = 'network' | 'bad_response' | 'api'

/** One failed management API call. `message` may be empty when the Host sent no text. */
export class LmApiError extends Error {
  readonly kind: LmApiErrorKind
  readonly code: string
  readonly status: number | undefined

  constructor(message: string, options: { kind: LmApiErrorKind; code: string; status?: number }) {
    super(message)
    this.name = 'LmApiError'
    this.kind = options.kind
    this.code = options.code
    this.status = options.status
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  signal?: AbortSignal
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET'
  let response: Response
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    })
  } catch (error) {
    if (isAbortError(error)) throw error
    throw new LmApiError('', { kind: 'network', code: 'network' })
  }

  let text = ''
  try {
    text = await response.text()
  } catch (error) {
    if (isAbortError(error)) throw error
    throw new LmApiError('', { kind: 'bad_response', code: 'bad_response' })
  }

  let body: unknown
  if (text.length > 0) {
    try {
      body = JSON.parse(text)
    } catch {
      body = undefined
    }
  }
  const outcome = classifyApiResponse(response.ok, response.status, body)
  if (outcome.kind === 'ok') return outcome.data as T
  if (outcome.kind === 'bad_response') {
    // A 200 that is not our envelope is the SPA fallback page, not a result.
    throw new LmApiError('', { kind: 'bad_response', code: 'bad_response' })
  }
  throw new LmApiError(outcome.message, {
    kind: 'api',
    code: outcome.code,
    status: outcome.status,
  })
}

/** Typed wrappers for every route the settings page calls. */
export const api = {
  getState(signal?: AbortSignal): Promise<LocalModelsState> {
    return request<LocalModelsState>('/state', { signal })
  },
  search(body: SearchRequest, signal?: AbortSignal): Promise<SearchResult> {
    return request<SearchResult>('/search', { method: 'POST', body, signal })
  },
  detail(body: DetailRequest, signal?: AbortSignal): Promise<RepoDetail> {
    return request<RepoDetail>('/detail', { method: 'POST', body, signal })
  },
  startDownload(body: DownloadRequest): Promise<StartDownloadResult> {
    return request<StartDownloadResult>('/downloads', { method: 'POST', body })
  },
  downloadAction(id: string, action: DownloadAction): Promise<ActionResult> {
    return request<ActionResult>('/downloads/action', { method: 'POST', body: { id, action } })
  },
  modelAction(body: ModelActionRequest): Promise<ActionResult> {
    return request<ActionResult>('/models/action', { method: 'POST', body })
  },
  updateModel(body: ModelUpdateRequest): Promise<ActionResult> {
    return request<ActionResult>('/models/update', { method: 'POST', body })
  },
  categoryAction(body: CategoryActionRequest): Promise<ActionResult> {
    return request<ActionResult>('/categories/action', { method: 'POST', body })
  },
  importModel(body: ImportRequest): Promise<ImportResult> {
    return request<ImportResult>('/import', { method: 'POST', body })
  },
  runtime(action: 'install' | 'detect'): Promise<unknown> {
    return request<unknown>('/runtime', { method: 'POST', body: { action } })
  },
}

/**
 * Localized, user-facing text for a failed call. Host diagnostics pass through
 * as-is; transport problems use the dictionary so they read naturally in both
 * languages.
 */
export function errorMessage(t: Translate, error: unknown): string {
  if (error instanceof LmApiError) {
    if (error.kind === 'network') return t('error.network')
    if (error.kind === 'bad_response') return t('error.badResponse')
    if (error.message.length > 0) return error.message
    return t('error.http', { status: error.status ?? 0 })
  }
  if (error instanceof Error && error.message.length > 0) return error.message
  return t('error.unknown')
}
