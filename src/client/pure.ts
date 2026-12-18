/**
 * Dependency-free helpers for the local-models settings page.
 *
 * Kept free of runtime imports so the Node test runner can import this module
 * directly with type stripping, and so the browser bundle never drags in the
 * Host side of the plugin.
 */
import type {
  CatalogModel,
  DownloadStatus,
  DownloadTask,
  InstalledModel,
  ModelInputModality,
  QuantVariant,
  RuntimeInfo,
} from '../shared/contracts'

/** How often the page asks the Host for a fresh state snapshot. */
export const POLL_MS = 1200
/** Debounce before a typed query is sent. */
export const SEARCH_DEBOUNCE_MS = 320
/** Settings page tabs, in display order. */
export const TABS = ['catalog', 'installed', 'add'] as const
export type TabId = (typeof TABS)[number]
/** Catalog sources, in display order. */
export const SOURCES = ['curated', 'huggingface', 'modelscope'] as const
export type SourceId = (typeof SOURCES)[number]

/** Whether a thrown value is an aborted fetch rather than a real failure. */
export function isAbortError(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false
  const candidate = error as { name?: unknown; code?: unknown }
  return candidate.name === 'AbortError' || candidate.code === 'ABORT_ERR'
}

/**
 * Format a byte count for compact, human-readable labels.
 * @param value - bytes, or an absent number.
 * @returns e.g. `4.7 GB`, `512 MB`, `1.5 KB`, `0 B`, or an em dash when absent.
 */
export function formatBytes(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return '—'
  if (value === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let amount = value
  let unit = 0
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024
    unit += 1
  }
  const digits = unit === 0 ? 0 : 1
  const text = amount.toFixed(digits).replace(/\.0$/, '')
  return `${text} ${units[unit]}`
}

/** Compact counts such as `12.3k` or `1.2m`. */
export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return ''
  const rounded = Math.round(value)
  if (rounded < 1000) return String(rounded)
  const units = ['k', 'm', 'b']
  let amount = rounded
  let unit = -1
  while (amount >= 1000 && unit < units.length - 1) {
    amount /= 1000
    unit += 1
  }
  return `${amount.toFixed(1).replace(/\.0$/, '')}${units[unit]}`
}

/** Transfer rate label, or an empty string when unknown. */
export function formatSpeed(bytesPerSecond: number | null | undefined): string {
  if (bytesPerSecond === null || bytesPerSecond === undefined || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return ''
  return `${formatBytes(bytesPerSecond)}/s`
}

/** Remaining-time label as `m:ss` or `h:mm:ss`; empty when unknown. */
export function formatEta(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return ''
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const ss = String(secs).padStart(2, '0')
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`
  return `${minutes}:${ss}`
}

/** Clamped 0–100 integer progress; 0 when the total is unknown. */
export function progressPercent(done: number | null | undefined, total: number | null | undefined): number {
  if (done === null || done === undefined || !Number.isFinite(done) || done <= 0) return 0
  if (total === null || total === undefined || !Number.isFinite(total) || total <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((done / total) * 100)))
}

/**
 * Normalize a Host progress value that may be a 0–1 fraction or a 0–100
 * percentage into an integer percentage.
 */
export function normalizePercent(value: number | null | undefined): number {
  if (value === null || value === undefined || !Number.isFinite(value)) return 0
  const pct = value <= 1 ? value * 100 : value
  return Math.min(100, Math.max(0, Math.round(pct)))
}

/** Compact context-window label, e.g. `8K`, `128K`, `1.5K`. */
export function formatContext(tokens: number | null | undefined): string {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens) || tokens <= 0) return '—'
  if (tokens < 1024) return String(Math.round(tokens))
  const k = tokens / 1024
  const text = k >= 10 ? String(Math.round(k)) : k.toFixed(1).replace(/\.0$/, '')
  return `${text}K`
}

/** `YYYY-MM-DD` for a valid ISO timestamp; empty string otherwise. */
export function formatDate(value: string | null | undefined): string {
  if (typeof value !== 'string' || value.length < 10) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toISOString().slice(0, 10)
}

/** Whether a string is an http(s) URL. */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/** Whether a string is a 64-character hexadecimal SHA-256 digest. */
export function isSha256(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value.trim())
}

/**
 * Canonical public page for a repository on its source site. Used for the
 * "open model page" link when a gated repository cannot be expanded into
 * quantizations here. Returns undefined for sources without a public page.
 */
export function catalogPageUrl(source: string, repoId: string): string | undefined {
  const id = repoId.trim().replace(/^\/+|\/+$/g, '')
  if (id.length === 0) return undefined
  const encoded = id.split('/').map(segment => encodeURIComponent(segment)).join('/')
  if (source === 'huggingface') return `https://huggingface.co/${encoded}`
  if (source === 'modelscope') return `https://modelscope.cn/models/${encoded}`
  return undefined
}

/**
 * Recognize the Host's gated-repository refusal. The catalog throws a
 * `CatalogError('gated', …)`; the current API wrapper may surface it as a
 * generic 500 with the message intact, so match both the code and the known
 * wording rather than relying on one error-code convention.
 */
export function isGatedError(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false
  const candidate = error as { code?: unknown; message?: unknown }
  if (typeof candidate.code === 'string' && /gated|restricted|access_denied/i.test(candidate.code)) return true
  const message = typeof candidate.message === 'string' ? candidate.message : ''
  return /gated|受限|私有|需要授权|无权访问/i.test(message)
}

/**
 * Extract the error facts from a Host JSON error body. The Host answers
 * `{ ok: false, error: { code, message } }`; tolerate a bare `{ error }` or
 * `{ message }` body as well so a reverse proxy cannot hide the reason.
 */
export function parseApiError(status: number, body: unknown): { code: string; message: string } {
  const fallbackCode = status > 0 ? `http_${status}` : 'request_failed'
  if (body !== null && typeof body === 'object') {
    const record = body as { error?: unknown; message?: unknown; code?: unknown }
    const nested = record.error
    if (nested !== null && typeof nested === 'object') {
      const inner = nested as { code?: unknown; message?: unknown }
      const code = typeof inner.code === 'string' && inner.code.length > 0 ? inner.code : fallbackCode
      const message = typeof inner.message === 'string' ? inner.message : ''
      return { code, message: message.trim() }
    }
    if (typeof nested === 'string' && nested.trim().length > 0) {
      return { code: fallbackCode, message: nested.trim() }
    }
    if (typeof record.message === 'string' && record.message.trim().length > 0) {
      return { code: fallbackCode, message: record.message.trim() }
    }
  }
  return { code: fallbackCode, message: '' }
}

/** How the API client should treat one HTTP answer. */
export type ApiResponseClassification =
  | { kind: 'ok'; data: unknown }
  | { kind: 'bad_response'; code: 'bad_response'; message: '' }
  | { kind: 'api'; code: string; message: string; status: number }

/**
 * Decide whether an HTTP answer is the management API envelope, a readable
 * error, or a foreign page (for example the SPA fallback returned with 200).
 */
export function classifyApiResponse(httpOk: boolean, status: number, body: unknown): ApiResponseClassification {
  const envelope = body as { ok?: unknown; data?: unknown } | null | undefined
  if (httpOk && envelope !== null && typeof envelope === 'object' && envelope.ok === true) {
    return { kind: 'ok', data: envelope.data }
  }
  if (httpOk && (envelope === null || typeof envelope !== 'object' || typeof envelope.ok !== 'boolean')) {
    return { kind: 'bad_response', code: 'bad_response', message: '' }
  }
  const parsed = parseApiError(status, body)
  return { kind: 'api', code: parsed.code, message: parsed.message, status }
}

/** Unique vendor labels in first-seen order. */
export function uniqueVendors(items: ReadonlyArray<{ vendor?: string }>): string[] {
  const seen = new Set<string>()
  const vendors: string[] = []
  for (const item of items) {
    const vendor = typeof item.vendor === 'string' ? item.vendor.trim() : ''
    if (vendor.length === 0) continue
    const key = vendor.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    vendors.push(vendor)
  }
  return vendors
}

/**
 * Client-side vendor filter applied on top of the server answer. The server
 * already filters by `vendor`; this keeps a mixed or stale page honest when a
 * chip is toggled.
 */
export function filterByVendor<T extends { vendor?: string }>(items: readonly T[], vendor: string | null | undefined): T[] {
  const wanted = typeof vendor === 'string' ? vendor.trim().toLowerCase() : ''
  if (wanted.length === 0) return [...items]
  return items.filter(item => (item.vendor ?? '').trim().toLowerCase() === wanted)
}

/** File name part of a POSIX or Windows path. */
export function basename(value: string): string {
  const trimmed = value.replace(/[\\/]+$/, '')
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return index < 0 ? trimmed : trimmed.slice(index + 1)
}

/** Statuses a download row is still actively working through. */
export function isDownloadActive(status: DownloadStatus): boolean {
  return status === 'queued' || status === 'downloading' || status === 'verifying' || status === 'paused'
}

/** Statuses that still deserve a row in the downloads section. */
export function isDownloadOpen(status: DownloadStatus): boolean {
  return status !== 'completed'
}

/** Progress percentage for a download task. */
export function downloadPercent(task: Pick<DownloadTask, 'downloadedBytes' | 'totalBytes' | 'status'>): number {
  if (task.status === 'completed' || task.status === 'verifying') return 100
  return progressPercent(task.downloadedBytes, task.totalBytes)
}

/** Compact semantic state of the runtime chip. */
export type RuntimeTone = 'running' | 'ready' | 'installing' | 'error' | 'missing'

/** Derive the runtime chip state from the Host snapshot. */
export function runtimeTone(runtime: Pick<RuntimeInfo, 'available' | 'ready' | 'installInProgress' | 'installError'>): RuntimeTone {
  if (runtime.installInProgress === true) return 'installing'
  if (runtime.available) return runtime.ready ? 'running' : 'ready'
  if (typeof runtime.installError === 'string' && runtime.installError.length > 0) return 'error'
  return 'missing'
}

/**
 * Whether the page should offer a one-click runtime install right now. The
 * Host sets `installSupported: true` only when an installer is available; an
 * absent flag means unknown/unsupported and shows the manual instructions.
 */
export function canInstallRuntime(runtime: Pick<RuntimeInfo, 'available' | 'installInProgress' | 'installSupported'>): boolean {
  return !runtime.available && runtime.installInProgress !== true && runtime.installSupported === true
}

/** Semantic tone for a download status chip. */
export type StatusTone = 'neutral' | 'info' | 'success' | 'warn' | 'error'
export function downloadStatusTone(status: DownloadStatus): StatusTone {
  switch (status) {
    case 'completed': return 'success'
    case 'error': return 'error'
    case 'paused': return 'warn'
    case 'queued':
    case 'verifying':
    case 'downloading':
      return 'info'
  }
}

/** Semantic tone for an installed model's runtime chip. */
export function modelStatusTone(status: string): StatusTone {
  switch (status) {
    case 'loaded': return 'success'
    case 'loading':
    case 'sleeping':
      return 'info'
    case 'error':
    case 'missing':
      return 'error'
    default:
      return 'neutral'
  }
}

// ── Vision (image input / mmproj) helpers ────────────────────────────────

/** Whether a modality list advertises image input. */
export function supportsImage(modalities: readonly ModelInputModality[] | null | undefined): boolean {
  return Array.isArray(modalities) && modalities.includes('image')
}

/**
 * Whether an installed model accepts images. The explicit capability list is
 * authoritative; older `models.json` entries without it still count as vision
 * when a paired projector file (`role: 'mmproj'`) is present.
 */
export function isVisionInstalled(model: Pick<InstalledModel, 'inputModalities' | 'files'>): boolean {
  if (supportsImage(model.inputModalities)) return true
  return Array.isArray(model.files) && model.files.some(file => file?.role === 'mmproj')
}

/** Catalog results only carry the explicit modality list; absence means unknown/text. */
export function isVisionCatalog(model: Pick<CatalogModel, 'inputModalities'>): boolean {
  return supportsImage(model.inputModalities)
}

/** Whether a quantization carries a paired vision projector file. */
export function variantHasMmproj(variant: Pick<QuantVariant, 'files'>): boolean {
  return Array.isArray(variant.files) && variant.files.some(file => file?.role === 'mmproj')
}

/** Strip surrounding whitespace and one pair of quotes from a pasted path. */
export function cleanPathInput(value: string): string {
  return value.trim().replace(/^["']|["']$/g, '')
}

/** Whether a local path names a `.gguf` file (quotes and outer spaces ignored). */
export function isGgufPath(value: string): boolean {
  return /\.gguf$/i.test(cleanPathInput(value))
}
