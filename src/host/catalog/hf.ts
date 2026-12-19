/**
 * Pure Hugging Face mapping helpers: URL builders, raw response shapes,
 * search-result normalization and file-tree extraction. Network calls live in
 * CatalogService so these can be unit-tested against plain fixtures.
 */
import type { CatalogModel } from '../../shared/contracts.js'
import type { RepoFile } from './types.js'
import { displayModelName, guessParams } from './quant.js'
import { encodePathSegments } from './paths.js'
import { classifyProvenance } from './provenance.js'

export const HF_TEXT_PIPELINES: readonly string[] = ['text-generation', 'text2text-generation', 'conversational']
/** Visual GGUF pipelines accepted only with evidence that the repo ships GGUF files. */
export const HF_VISION_PIPELINES: readonly string[] = ['image-text-to-text', 'visual-question-answering']
export const HF_ALLOWED_PIPELINES: readonly string[] = [...HF_TEXT_PIPELINES, ...HF_VISION_PIPELINES]

export interface HfCardData {
  license?: unknown
  license_name?: unknown
  license_link?: unknown
  base_model?: unknown
  short_description?: unknown
  [key: string]: unknown
}

export interface HfModelRaw {
  id?: string
  modelId?: string
  author?: string
  likes?: number
  downloads?: number
  downloadsAllTime?: number
  private?: boolean
  gated?: boolean | string
  disabled?: boolean
  tags?: string[]
  pipeline_tag?: string
  library_name?: string
  createdAt?: string
  lastModified?: string
  sha?: string
  cardData?: HfCardData
  gguf?: {
    total?: number
    totalFileSize?: number
    architecture?: string
    context_length?: number
  }
  siblings?: Array<{ rfilename?: string; size?: number; lfs?: { sha256?: string } }>
}

export interface HfTreeEntry {
  type?: string
  path?: string
  size?: number
  oid?: string
  lfs?: { oid?: string; size?: number }
}

export function trimEndpoint(endpoint: string): string {
  return endpoint.trim().replace(/\/+$/, '')
}

export function hfModelPath(repoId: string): string {
  return repoId.split('/').map(segment => encodeURIComponent(segment)).join('/')
}

export function hfPageUrl(endpoint: string, repoId: string): string {
  return `${trimEndpoint(endpoint)}/${hfModelPath(repoId)}`
}

export function hfModelApiUrl(endpoint: string, repoId: string): string {
  return `${trimEndpoint(endpoint)}/api/models/${hfModelPath(repoId)}`
}

export function hfTreeUrl(endpoint: string, repoId: string, revision: string, limit = 100): string {
  const params = new URLSearchParams({
    recursive: 'true',
    expand: 'true',
    limit: String(limit),
  })
  return `${hfModelApiUrl(endpoint, repoId)}/tree/${encodeURIComponent(revision)}?${params.toString()}`
}

/** Public download URL; the hub answers with a short-lived CDN redirect. */
export function hfResolveUrl(endpoint: string, repoId: string, revision: string, filePath: string): string {
  return `${trimEndpoint(endpoint)}/${hfModelPath(repoId)}/resolve/${encodeURIComponent(revision)}/${encodePathSegments(filePath)}`
}

/**
 * Build the public search URL (no token; caller adds auth for the matching
 * origin). Only `filter=gguf` is sent upstream: Hugging Face ANDs multiple
 * `filter` values, so asking for both `text-generation` and a vision task
 * would exclude vision-only repositories. Task/pipeline filtering (text and
 * visual, no audio or pure image generation) happens in `mapHfSearchItem`.
 */
export function buildHfSearchUrl(
  endpoint: string,
  options: { query?: string; vendor?: string; fetchLimit: number },
): string {
  const params = new URLSearchParams()
  const query = options.query?.trim()
  if (query) params.set('search', query)
  if (options.vendor?.trim()) params.set('author', options.vendor.trim())
  params.append('filter', 'gguf')
  params.set('sort', 'downloads')
  params.set('direction', '-1')
  params.set('limit', String(options.fetchLimit))
  for (const expand of ['cardData', 'gguf', 'downloadsAllTime', 'author', 'library_name', 'pipeline_tag', 'gated', 'lastModified', 'sha']) {
    params.append('expand', expand)
  }
  return `${trimEndpoint(endpoint)}/api/models?${params.toString()}`
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/** License id from cardData, falling back to `license:*` tags. */
export function hfLicenseOf(raw: HfModelRaw): string | undefined {
  const direct = nonEmptyString(raw.cardData?.license)
  if (direct) return direct
  const tag = (Array.isArray(raw.tags) ? raw.tags : []).find(item => typeof item === 'string' && item.toLowerCase().startsWith('license:'))
  if (tag) return tag.slice('license:'.length).trim() || undefined
  return nonEmptyString(raw.cardData?.license_name)
}

export function hfLicenseUrlOf(raw: HfModelRaw, pageUrl: string): string {
  const link = nonEmptyString(raw.cardData?.license_link)
  if (link && /^https?:\/\//i.test(link)) return link
  return pageUrl
}

export function hfFamilyOf(raw: HfModelRaw): string | undefined {
  const base = raw.cardData?.base_model
  const first = Array.isArray(base) ? base[0] : base
  if (typeof first === 'string' && first.trim()) {
    const trimmed = first.trim()
    return trimmed.includes('/') ? trimmed.slice(trimmed.lastIndexOf('/') + 1) : trimmed
  }
  return undefined
}

function isGated(raw: HfModelRaw): boolean {
  return raw.gated === true || (typeof raw.gated === 'string' && raw.gated.trim() !== '' && raw.gated.trim().toLowerCase() !== 'false')
}

/** Visual pipelines are only accepted when the repo actually carries GGUF files. */
export function hasHfGgufEvidence(raw: HfModelRaw, id?: string): boolean {
  const tags = Array.isArray(raw.tags) ? raw.tags : []
  if (tags.some(tag => typeof tag === 'string' && (tag.toLowerCase() === 'gguf' || tag.toLowerCase().startsWith('library:gguf')))) return true
  if (typeof raw.library_name === 'string' && raw.library_name.trim().toLowerCase() === 'gguf') return true
  if (raw.gguf !== undefined && raw.gguf !== null) return true
  if (Array.isArray(raw.siblings) && raw.siblings.some(sibling => typeof sibling?.rfilename === 'string' && sibling.rfilename.toLowerCase().endsWith('.gguf'))) return true
  const repoId = id ?? raw.id ?? raw.modelId ?? ''
  return /(^|[-_.])gguf$/i.test(repoId)
}

/**
 * Normalize one search hit. Returns undefined for private/gated repositories,
 * audio / pure image-generation pipelines, visual repos without GGUF evidence,
 * and entries missing an id. Text pipelines keep the original permissive rules;
 * accepted visual pipelines advertise `inputModalities: ['text', 'image']`.
 */
export function mapHfSearchItem(raw: HfModelRaw, pageBase = 'https://huggingface.co'): CatalogModel | undefined {
  if (raw === null || typeof raw !== 'object') return undefined
  const id = nonEmptyString(raw.id) ?? nonEmptyString(raw.modelId)
  if (!id || !id.includes('/')) return undefined
  if (raw.private === true || raw.disabled === true || isGated(raw)) return undefined
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === 'string') : []
  const pipeline = nonEmptyString(raw.pipeline_tag)
  let vision = false
  if (pipeline !== undefined) {
    if (HF_TEXT_PIPELINES.includes(pipeline)) {
      vision = false
    } else if (HF_VISION_PIPELINES.includes(pipeline)) {
      if (!hasHfGgufEvidence(raw, id)) return undefined
      vision = true
    } else {
      return undefined
    }
  } else {
    const tagVision = tags.some(tag => HF_VISION_PIPELINES.includes(tag))
    const tagText = tags.some(tag => HF_TEXT_PIPELINES.includes(tag))
    if (tagVision && hasHfGgufEvidence(raw, id)) {
      vision = true
    } else if (!tagText) {
      return undefined
    }
  }
  const pageUrl = `${trimEndpoint(pageBase)}/${hfModelPath(id)}`
  const name = displayModelName(id)
  const provenance = classifyProvenance({ repoId: id, name, tags })
  // `gguf.total` is the parameter count, never a byte size. Only
  // `gguf.totalFileSize` is a size, and it covers the repository's GGUF files
  // (all quantizations), so it is an aggregate for cards, not one variant.
  const sizeCandidates = [finiteNumber(raw.gguf?.totalFileSize)].filter((value): value is number => value !== undefined && value > 0)
  const model: CatalogModel = {
    source: 'huggingface',
    repoId: id,
    name,
    vendor: nonEmptyString(raw.author) ?? id.slice(0, id.indexOf('/')),
    ...(provenance.publisher !== undefined ? { publisher: provenance.publisher } : {}),
    ...(provenance.modelVendor !== undefined ? { modelVendor: provenance.modelVendor } : {}),
    publisherKind: provenance.publisherKind,
    ...(hfFamilyOf(raw) ? { family: hfFamilyOf(raw) } : {}),
    ...(nonEmptyString(raw.cardData?.short_description) ? { description: nonEmptyString(raw.cardData?.short_description)!.slice(0, 400) } : {}),
    ...(finiteNumber(raw.downloads) !== undefined ? { downloads: finiteNumber(raw.downloads) } : {}),
    ...(finiteNumber(raw.likes) !== undefined ? { likes: finiteNumber(raw.likes) } : {}),
    ...(hfLicenseOf(raw) ? { license: hfLicenseOf(raw) } : {}),
    licenseUrl: hfLicenseUrlOf(raw, pageUrl),
    gated: false,
    ...(guessParams(name) ?? guessParams(id) ? { params: guessParams(name) ?? guessParams(id) } : {}),
    ...(sizeCandidates.length > 0 ? { sizeBytes: sizeCandidates[0], sizeScope: 'repo' as const } : {}),
    inputModalities: vision ? ['text', 'image'] : ['text'],
    ...(nonEmptyString(raw.lastModified) ? { updatedAt: nonEmptyString(raw.lastModified) } : {}),
    tags: tags.slice(0, 30),
    ...(typeof raw.sha === 'string' && /^[0-9a-f]{40}$/i.test(raw.sha) ? { revision: raw.sha } : {}),
    curated: false,
  }
  return model
}

/** Extract pin-ready GGUF files from a tree listing (`expand=true`). */
export function hfFilesFromTree(entries: readonly HfTreeEntry[]): RepoFile[] {
  const byPath = new Map<string, RepoFile>()
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry === null || typeof entry !== 'object') continue
    if (entry.type !== 'file') continue
    const filePath = nonEmptyString(entry.path)
    if (!filePath) continue
    if (!filePath.toLowerCase().endsWith('.gguf')) continue
    const size = finiteNumber(entry.size)
    if (size === undefined || size <= 0) continue
    const oid = nonEmptyString(entry.lfs?.oid)
    const sha = oid && /^[0-9a-f]{64}$/i.test(oid) ? oid.toLowerCase() : undefined
    const file: RepoFile = { path: filePath, sizeBytes: size, ...(sha ? { sha256: sha } : {}) }
    byPath.set(filePath, file)
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path))
}

/** Map the model endpoint payload to a CatalogModel (pipeline/gated checked by caller). */
export function hfModelFromDetail(raw: HfModelRaw, pageBase = 'https://huggingface.co'): CatalogModel | undefined {
  return mapHfSearchItem({ ...raw, gated: false, private: false, disabled: false }, pageBase)
}
