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
  HardwareInfo,
  InstalledModel,
  ModelInputModality,
  PublisherKind,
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

/**
 * The repository publisher (the UI's “发布者 / Publisher”) for a catalog
 * result. New payloads carry `publisher`; legacy payloads carried the uploader
 * in `vendor` (curated legacy `vendor` was the model brand, so it can only be
 * used as a publisher when no new field exists).
 */
export function publisherOf(model: { publisher?: string; vendor?: string }): string {
  const explicit = typeof model.publisher === 'string' ? model.publisher.trim() : ''
  if (explicit.length > 0) return explicit
  return typeof model.vendor === 'string' ? model.vendor.trim() : ''
}

/** Original model vendor brand; never inferred from the legacy `vendor` field. */
export function modelVendorOf(model: { modelVendor?: string }): string {
  return typeof model.modelVendor === 'string' ? model.modelVendor.trim() : ''
}

/** Only an explicit `publisherKind` yields an official/community marker. */
export function publisherKindOf(model: { publisherKind?: PublisherKind }): PublisherKind | undefined {
  return model.publisherKind === 'official' || model.publisherKind === 'community'
    ? model.publisherKind
    : undefined
}

/** Normalize a vendor/publisher name for duplicate comparison (`google` = `Google`). */
export function normalizeOriginName(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

/** Whether two origin names refer to the same brand after normalization. */
export function sameOriginName(left: string, right: string): boolean {
  const a = normalizeOriginName(left)
  return a.length > 0 && a === normalizeOriginName(right)
}

/**
 * Whether the “原厂 / Vendor” chip adds information beside the publisher chip.
 * A `modelVendor` is never guessed, and a publisher that already names the
 * same normalized brand (e.g. `google` vs `Google`, `Qwen` vs `Qwen`) would
 * only duplicate the publisher badge, so it is suppressed.
 */
export function showModelVendor(model: { publisher?: string; vendor?: string; modelVendor?: string }): boolean {
  const vendor = modelVendorOf(model)
  if (vendor.length === 0) return false
  const publisher = publisherOf(model)
  if (publisher.length > 0 && sameOriginName(publisher, vendor)) return false
  return true
}

/** Unique publisher labels in first-seen order (`publisher`, falling back to legacy `vendor`). */
export function uniquePublishers(
  items: ReadonlyArray<{ publisher?: string; vendor?: string }>,
): string[] {
  const seen = new Set<string>()
  const publishers: string[] = []
  for (const item of items) {
    const publisher = publisherOf(item)
    if (publisher.length === 0) continue
    const key = publisher.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    publishers.push(publisher)
  }
  return publishers
}

/**
 * Client-side publisher filter applied on top of the server answer. The server
 * already filters by the wire `vendor` field (publisher semantics); this keeps
 * a mixed or stale page honest when the compact publisher select changes.
 */
export function filterByPublisher<T extends { publisher?: string; vendor?: string }>(
  items: readonly T[],
  publisher: string | null | undefined,
): T[] {
  const wanted = typeof publisher === 'string' ? publisher.trim().toLowerCase() : ''
  if (wanted.length === 0) return [...items]
  return items.filter(item => publisherOf(item).toLowerCase() === wanted)
}

/** @deprecated Use {@link uniquePublishers}; kept as an alias with publisher-first semantics. */
export const uniqueVendors = uniquePublishers
/** @deprecated Use {@link filterByPublisher}; kept as an alias with publisher-first semantics. */
export const filterByVendor = filterByPublisher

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

// ── Minimum-memory fit estimate ──────────────────────────────────────────

/** Cache/compute headroom as a share of the model file size. */
export const FIT_OVERHEAD_RATIO = 0.15
/** Floor for the headroom, so tiny model files still reserve a usable cache. */
export const FIT_MIN_OVERHEAD_BYTES = 768 * 1024 * 1024

/**
 * Conservative minimum memory estimate from the model's on-disk size:
 * weights + max(15% of weights, 768 MiB) headroom for KV cache / compute.
 * This is a hint only — it is not measured runtime usage and never gates an
 * action.
 */
export function estimateMinMemoryBytes(sizeBytes: number | null | undefined): number | undefined {
  if (sizeBytes === null || sizeBytes === undefined || !Number.isFinite(sizeBytes) || sizeBytes <= 0) return undefined
  return Math.ceil(sizeBytes + Math.max(sizeBytes * FIT_OVERHEAD_RATIO, FIT_MIN_OVERHEAD_BYTES))
}

/** The machine memory pool a fit hint should compare against. */
export interface MachineMemoryTarget {
  target: 'vram' | 'ram'
  availableBytes: number
}

/**
 * Prefer a known positive dedicated VRAM size; otherwise fall back to total
 * RAM. A missing/zero `vramBytes` must not be reported as VRAM (integrated GPU
 * machines use the memory (RAM) wording instead).
 */
export function machineMemoryTarget(
  hardware: Pick<HardwareInfo, 'vramBytes' | 'totalMemoryBytes'> | null | undefined,
): MachineMemoryTarget | undefined {
  if (hardware === null || hardware === undefined) return undefined
  const vram = hardware.vramBytes
  if (typeof vram === 'number' && Number.isFinite(vram) && vram > 0) {
    return { target: 'vram', availableBytes: vram }
  }
  const ram = hardware.totalMemoryBytes
  if (typeof ram === 'number' && Number.isFinite(ram) && ram > 0) {
    return { target: 'ram', availableBytes: ram }
  }
  return undefined
}

/** Fit of one model size against this machine's memory target. */
export interface MachineMemoryFit extends MachineMemoryTarget {
  needBytes: number
  tooLarge: boolean
}

/**
 * Estimate whether a file of `sizeBytes` fits this machine. Returns undefined
 * when the size or the machine facts are unknown; `tooLarge` is a strict
 * `needBytes > availableBytes` comparison and is advisory only.
 */
export function machineMemoryFit(
  sizeBytes: number | null | undefined,
  hardware: Pick<HardwareInfo, 'vramBytes' | 'totalMemoryBytes'> | null | undefined,
): MachineMemoryFit | undefined {
  const needBytes = estimateMinMemoryBytes(sizeBytes)
  const machine = machineMemoryTarget(hardware)
  if (needBytes === undefined || machine === undefined) return undefined
  return { ...machine, needBytes, tooLarge: needBytes > machine.availableBytes }
}

/**
 * Whether a catalog `sizeBytes` is a whole-repository aggregate rather than
 * one usable variant. Online search/detail payloads report the repository
 * total across every quantization, so it must not feed the per-model fit
 * hint. Older online payloads without `sizeScope` are assumed aggregate too.
 */
export function isRepoAggregateSize(
  model: Pick<CatalogModel, 'source' | 'sizeScope'> | null | undefined,
): boolean {
  if (model === null || model === undefined) return false
  if (model.sizeScope === 'repo') return true
  if (model.sizeScope === 'model') return false
  return model.source === 'huggingface' || model.source === 'modelscope'
}

/**
 * Ultra-sparse MoE with an Engram/n-gram table (Qwen4-35B-A3B and variants).
 * Its experts and embedding table can be offloaded to host RAM / SSD by
 * engines that support tiered offload, so a full-model VRAM estimate is not
 * a lower bound for it. Used only to label/soften the advisory hint.
 */
export function isOffloadMoEModel(
  model: Pick<CatalogModel, 'name' | 'repoId'> & { family?: string } | null | undefined,
): boolean {
  if (model === null || model === undefined) return false
  const text = `${model.name ?? ''} ${model.repoId ?? ''} ${model.family ?? ''}`.toLowerCase()
  return /qwen4/.test(text) && /(a3b|35b|engram)/.test(text)
}
