/**
 * Pure ModelScope mapping helpers. The domestic site exposes a newer read
 * OpenAPI (`/openapi/v1/models`, snake_case, `{success, data}`) for search and
 * details, while file listings and downloads still use the legacy `/api/v1`
 * endpoints (PascalCase envelope, commit-pinned `repo/files` and `repo`).
 */
import type { CatalogModel } from '../../shared/contracts.js'
import type { RepoFile } from './types.js'
import { displayModelName, formatParamCount, guessParams } from './quant.js'
import { encodePathSegments } from './paths.js'
import { classifyProvenance } from './provenance.js'

export const MS_TEXT_TASKS: readonly string[] = ['text-generation', 'text2text-generation', 'conversational']
/** Visual GGUF tasks accepted only with evidence of GGUF files (`library:gguf` tag or a -GGUF repo id). */
export const MS_VISION_TASKS: readonly string[] = ['image-text-to-text', 'visual-question-answering']
export const MS_ALLOWED_TASKS: readonly string[] = [...MS_TEXT_TASKS, ...MS_VISION_TASKS]

export interface MsSearchItemRaw {
  id?: string
  display_name?: string
  downloads?: number
  likes?: number
  license?: string
  tasks?: string[]
  created_at?: string
  last_modified?: string
  file_size?: number
  params?: number
  tags?: string[]
  private?: boolean
  gated?: boolean
  owner?: string
  readme?: string
}

export interface MsEnvelope<T> {
  success?: boolean
  data?: T
  code?: string | number
  message?: string
}

export interface MsSearchData {
  models?: MsSearchItemRaw[]
  total_count?: number
  page_number?: number
  page_size?: number
}

export interface MsLegacyEnvelope<T> {
  Code?: number
  Data?: T
  Success?: boolean
  Message?: string
}

export interface MsLegacyFile {
  Path?: string
  Name?: string
  Size?: number
  Sha256?: string
  Type?: string
  IsLFS?: boolean
  Revision?: string
}

export interface MsCommitsData {
  Commit?: Array<{ Id?: string; Message?: string; Title?: string }>
  TotalCount?: number
}

export function msModelPath(repoId: string): string {
  return repoId.split('/').map(segment => encodeURIComponent(segment)).join('/')
}

export function msPageUrl(endpoint: string, repoId: string): string {
  return `${endpoint.replace(/\/+$/, '')}/models/${msModelPath(repoId)}`
}

/**
 * ModelScope only honours a single repeated `filter.task` value (later values
 * are ignored), so we filter by `filter.library=gguf` only and apply the
 * text/vision task allowlist in `mapMsSearchItem`. That keeps text and vision
 * GGUF repos in the same downloads-sorted result stream.
 */
export function buildMsSearchUrl(
  endpoint: string,
  options: { query?: string; vendor?: string; page: number; limit: number },
): string {
  const params = new URLSearchParams()
  params.set('page_number', String(options.page))
  params.set('page_size', String(options.limit))
  params.set('sort', 'downloads')
  const query = options.query?.trim()
  if (query) params.set('search', query)
  if (options.vendor?.trim()) params.set('owner', options.vendor.trim())
  params.append('filter.library', 'gguf')
  return `${endpoint.replace(/\/+$/, '')}/openapi/v1/models?${params.toString()}`
}

export function msDetailUrl(endpoint: string, repoId: string): string {
  return `${endpoint.replace(/\/+$/, '')}/openapi/v1/models/${msModelPath(repoId)}`
}

/** Undocumented but live-verified commit resolver for the default branch. */
export function msCommitsUrl(endpoint: string, repoId: string, ref = 'master'): string {
  const params = new URLSearchParams({ Ref: ref, PageSize: '1' })
  return `${endpoint.replace(/\/+$/, '')}/api/v1/models/${msModelPath(repoId)}/commits?${params.toString()}`
}

/** Commit-pinned recursive listing (truncates at 3000 entries; caller guards). */
export function msFilesUrl(endpoint: string, repoId: string, revision: string): string {
  const params = new URLSearchParams({ Revision: revision, Recursive: 'true' })
  return `${endpoint.replace(/\/+$/, '')}/api/v1/models/${msModelPath(repoId)}/repo/files?${params.toString()}`
}

/** Public file download URL; answers 200 or a 302 to a signed CDN object. */
export function msRepoFileUrl(endpoint: string, repoId: string, revision: string, filePath: string): string {
  const params = new URLSearchParams({ Revision: revision, FilePath: filePath })
  return `${endpoint.replace(/\/+$/, '')}/api/v1/models/${msModelPath(repoId)}/repo?${params.toString()}`
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

export function msLicenseOf(raw: { license?: string; tags?: string[] }): string | undefined {
  const direct = nonEmptyString(raw.license)
  if (direct) return direct
  const tag = (Array.isArray(raw.tags) ? raw.tags : []).find(item => typeof item === 'string' && item.toLowerCase().startsWith('license:'))
  if (tag) return tag.slice('license:'.length).trim() || undefined
  return undefined
}

function msTasksOf(raw: { tasks?: string[]; tags?: string[] }): string[] {
  if (Array.isArray(raw.tasks)) {
    const tasks = raw.tasks.filter((task): task is string => typeof task === 'string' && task.length > 0)
    if (tasks.length > 0) return tasks
  }
  const tags = Array.isArray(raw.tags) ? raw.tags : []
  return tags
    .filter((tag): tag is string => typeof tag === 'string' && tag.toLowerCase().startsWith('task:'))
    .map(tag => tag.slice('task:'.length))
}

export function hasMsGgufEvidence(raw: { tags?: string[] }, id: string): boolean {
  const tags = Array.isArray(raw.tags) ? raw.tags : []
  if (tags.some(tag => typeof tag === 'string' && (tag.toLowerCase() === 'gguf' || tag.toLowerCase().endsWith(':gguf')))) return true
  return /(^|[-_.])gguf$/i.test(id)
}

/**
 * Normalize one ModelScope search hit. Public GGUF text and vision repos are
 * accepted; audio / pure image generation / other tasks are rejected. Visual
 * repos advertise `inputModalities: ['text', 'image']`; legacy hits without
 * any task keep the previous text-generation assumption.
 */
export function mapMsSearchItem(raw: MsSearchItemRaw, pageBase = 'https://www.modelscope.cn'): CatalogModel | undefined {
  if (raw === null || typeof raw !== 'object') return undefined
  const id = nonEmptyString(raw.id)
  if (!id || !id.includes('/')) return undefined
  if (raw.private === true || raw.gated === true) return undefined
  const tasks = msTasksOf(raw)
  let vision = false
  if (tasks.length > 0) {
    const hasTextTask = tasks.some(task => MS_TEXT_TASKS.includes(task))
    const hasVisionTask = tasks.some(task => MS_VISION_TASKS.includes(task))
    if (hasVisionTask) {
      if (!hasMsGgufEvidence(raw, id)) return undefined
      vision = true
    } else if (!hasTextTask) {
      return undefined
    }
  }
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === 'string') : []
  const name = displayModelName(nonEmptyString(raw.display_name) ?? id)
  const vendor = nonEmptyString(raw.owner) ?? id.slice(0, id.indexOf('/'))
  const provenance = classifyProvenance({ repoId: id, name, tags })
  const params = formatParamCount(raw.params) ?? guessParams(name) ?? guessParams(id)
  const pageUrl = `${pageBase.replace(/\/+$/, '')}/models/${msModelPath(id)}`
  return {
    source: 'modelscope',
    repoId: id,
    name,
    vendor,
    ...(provenance.publisher !== undefined ? { publisher: provenance.publisher } : {}),
    ...(provenance.modelVendor !== undefined ? { modelVendor: provenance.modelVendor } : {}),
    publisherKind: provenance.publisherKind,
    ...(finiteNumber(raw.downloads) !== undefined ? { downloads: finiteNumber(raw.downloads) } : {}),
    ...(finiteNumber(raw.likes) !== undefined ? { likes: finiteNumber(raw.likes) } : {}),
    ...(msLicenseOf(raw) ? { license: msLicenseOf(raw) } : {}),
    licenseUrl: pageUrl,
    gated: false,
    ...(params ? { params } : {}),
    ...(finiteNumber(raw.file_size) !== undefined ? { sizeBytes: finiteNumber(raw.file_size), sizeScope: 'repo' as const } : {}),
    inputModalities: vision ? ['text', 'image'] : ['text'],
    ...(nonEmptyString(raw.last_modified) ? { updatedAt: nonEmptyString(raw.last_modified) } : {}),
    tags: tags.slice(0, 30),
    curated: false,
  }
}

/** Map a ModelScope detail payload (no readme) to a CatalogModel. */
export function msModelFromDetail(raw: MsSearchItemRaw, pageBase = 'https://www.modelscope.cn'): CatalogModel | undefined {
  const tasks = msTasksOf(raw)
  return mapMsSearchItem({ ...raw, private: false, gated: false, tasks: tasks.length > 0 ? tasks : ['text-generation'] }, pageBase)
}

/** Extract GGUF files from `Data.Files`; ModelScope supplies Sha256 for LFS and plain files. */
export function msFilesFromListing(files: readonly MsLegacyFile[]): RepoFile[] {
  const byPath = new Map<string, RepoFile>()
  for (const file of Array.isArray(files) ? files : []) {
    if (file === null || typeof file !== 'object') continue
    if (file.Type === 'tree' || file.Type === 'dir') continue
    const filePath = nonEmptyString(file.Path)
    if (!filePath) continue
    if (!filePath.toLowerCase().endsWith('.gguf')) continue
    const size = finiteNumber(file.Size)
    if (size === undefined || size <= 0) continue
    const shaRaw = nonEmptyString(file.Sha256)
    const sha = shaRaw && /^[0-9a-f]{64}$/i.test(shaRaw) ? shaRaw.toLowerCase() : undefined
    byPath.set(filePath, { path: filePath, sizeBytes: size, ...(sha ? { sha256: sha } : {}) })
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path))
}
