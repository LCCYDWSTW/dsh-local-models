/**
 * CatalogService — one place to search, inspect and plan downloads from the
 * bundled curated catalog, Hugging Face and ModelScope. All public read APIs
 * are used without requiring a token; if a token is configured it is only
 * attached to the matching first-party origin and recomputed on redirects.
 *
 * Results (search + detail) are cached in memory for a few minutes. The only
 * supported modification is `clearCache()`.
 */
import type {
  CatalogFile,
  CatalogModel,
  CatalogSource,
  QuantVariant,
  RepoDetail,
  SearchRequest,
  SearchResult,
} from '../shared/contracts.js'
import { CatalogError, withSourceLabel } from './catalog/errors.js'
import { getJson, HttpStatusError, parseNextLink, rewriteToEndpoint, authForEndpoint, sameOrigin } from './catalog/http.js'
import {
  buildHfSearchUrl,
  hfFilesFromTree,
  hfModelApiUrl,
  hfModelFromDetail,
  hfPageUrl,
  hfResolveUrl,
  hfTreeUrl,
  mapHfSearchItem,
} from './catalog/hf.js'
import type { HfModelRaw, HfTreeEntry } from './catalog/hf.js'
import {
  buildMsSearchUrl,
  mapMsSearchItem,
  msCommitsUrl,
  msDetailUrl,
  msFilesFromListing,
  msFilesUrl,
  msModelFromDetail,
  msPageUrl,
  msRepoFileUrl,
} from './catalog/ms.js'
import type { MsCommitsData, MsEnvelope, MsLegacyEnvelope, MsLegacyFile, MsSearchData, MsSearchItemRaw } from './catalog/ms.js'
import {
  CURATED_GENERATED_AT,
  curatedDetail,
  curatedVariants,
  findCuratedEntry,
  findCuratedVariant,
  orderedCuratedSources,
  searchCurated,
} from './catalog/curated.js'
import { groupQuantVariants, inputModalitiesForVariants } from './catalog/quant.js'
import { isCommitSha, isSafeRelativePath, isValidRepoId, normalizeRelativePath } from './catalog/paths.js'
import type {
  CatalogDownloadPlan,
  CatalogServiceOptions,
  CatalogTokens,
  RepoDownloadRequest,
  RepoFile,
  RepoSourceRef,
  ResolvedFileRequest,
  UpstreamSource,
} from './catalog/types.js'

export { CatalogError, isCatalogError } from './catalog/errors.js'
export { buildHfSearchUrl, hfFilesFromTree, mapHfSearchItem } from './catalog/hf.js'
export { buildMsSearchUrl, mapMsSearchItem, msFilesFromListing } from './catalog/ms.js'
export { curatedVariants, findCuratedEntry, findCuratedVariant, searchCurated } from './catalog/curated.js'
export { groupQuantVariants, parseGgufPath, extractQuantToken, isAuxiliaryGgufPath, pickRecommendedVariant, guessParams, formatParamCount, displayModelName, PREFERRED_QUANTS, isProjectorGgufPath, parseProjectorPath, chooseProjectorForVariant, PROJECTOR_QUANT_PREFERENCE, variantHasProjector, variantsHaveProjector, inputModalitiesForVariants } from './catalog/quant.js'
export { isSafeRelativePath, normalizeRelativePath } from './catalog/paths.js'
export { CURATED_GENERATED_AT }
export { VENDOR_RULES, classifyProvenance, inferVendorRule, officialVendorRuleForPublisher, publisherFromRepoId, resolveVendorHint } from './catalog/provenance.js'
export type { Provenance, ProvenanceInput, VendorRule } from './catalog/provenance.js'
export type { CatalogDownloadPlan, CatalogServiceOptions, CatalogTokens, RepoDownloadRequest, RepoFile, RepoSourceRef, ResolvedFileRequest, UpstreamSource } from './catalog/types.js'

export const CATALOG_DEFAULT_PAGE_SIZE = 12
export const CATALOG_MAX_PAGE_SIZE = 50
/** Hugging Face's model search is paged by fetching a prefix; cap the prefix. */
const HF_MAX_PREFIX = 200
/** ModelScope's own published limit: page_number × page_size ≤ 3000. */
const MS_MAX_RESULTS = 3000
const HF_TREE_MAX_PAGES = 20
/** Extra raw hits fetched beyond page*limit so filtered-out repos do not empty a page. */
const HF_SEARCH_BUFFER = 12

function validEndpoint(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) {
    try {
      const url = new URL(value.trim())
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin
    } catch {
      /* fall through */
    }
  }
  return fallback
}

function envTokens(): CatalogTokens {
  const hf = process.env.HF_TOKEN?.trim()
  const ms = process.env.MODELSCOPE_API_TOKEN?.trim()
  return {
    ...(hf ? { huggingface: hf } : {}),
    ...(ms ? { modelscope: ms } : {}),
  }
}

function validToken(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function dedupeFiles(files: RepoFile[]): RepoFile[] {
  const map = new Map<string, RepoFile>()
  for (const file of files) map.set(file.path, file)
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path))
}

function cloneCatalogFile(file: CatalogFile): CatalogFile {
  return {
    path: file.path,
    sizeBytes: file.sizeBytes,
    ...(file.sha256 ? { sha256: file.sha256 } : {}),
    ...(file.role === 'mmproj' || file.role === 'model' ? { role: file.role } : {}),
  }
}

function clonePlan(plan: CatalogDownloadPlan): CatalogDownloadPlan {
  return {
    ...plan,
    files: plan.files.map(cloneCatalogFile),
    sources: plan.sources.map(source => ({ ...source })),
  }
}

function cloneDetail(detail: RepoDetail): RepoDetail {
  return {
    ...detail,
    model: { ...detail.model, ...(detail.model.tags ? { tags: [...detail.model.tags] } : {}) },
    variants: detail.variants.map(variant => ({
      ...variant,
      files: variant.files.map(cloneCatalogFile),
    })),
  }
}

function findVariant(variants: readonly QuantVariant[], quant: string): QuantVariant | undefined {
  const needle = quant.trim().toLowerCase()
  if (!needle) return undefined
  return variants.find(variant => variant.id.toLowerCase() === needle || variant.label.toLowerCase() === needle)
}

/**
 * Public catalog API.
 *
 * ```ts
 * const catalog = new CatalogService({ tokens: { huggingface: 'hf_…' } })
 * const page = await catalog.search({ source: 'huggingface', query: 'qwen', limit: 12 })
 * const detail = await catalog.detail({ source: 'huggingface', repoId: 'Qwen/Qwen3-8B-GGUF' })
 * const plan = await catalog.downloadPlan({ source: 'huggingface', repoId: 'Qwen/Qwen3-8B-GGUF', quant: 'Q4_K_M' })
 * const { url, headers } = catalog.resolveFileRequest(plan, plan.files[0])
 * ```
 */
export class CatalogService {
  private readonly fetchImpl: typeof fetch
  private readonly hfEndpoint: string
  private readonly msEndpoint: string
  private readonly tokens: CatalogTokens
  private readonly cacheTtlMs: number
  private readonly timeoutMs: number
  private readonly retries: number
  private readonly preferSource: UpstreamSource
  private readonly now: () => number
  private readonly cache = new Map<string, { expiresAt: number; value: unknown }>()

  constructor(options: CatalogServiceOptions = {}) {
    const defaults: CatalogServiceOptions = {}
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis)
    this.hfEndpoint = validEndpoint(
      options.hfEndpoint ?? process.env.HF_ENDPOINT,
      validEndpoint(defaults.hfEndpoint, 'https://huggingface.co'),
    )
    this.msEndpoint = validEndpoint(
      options.msEndpoint ?? process.env.MODELSCOPE_ENDPOINT,
      validEndpoint(defaults.msEndpoint, 'https://www.modelscope.cn'),
    )
    const tokens = options.tokens ?? envTokens()
    this.tokens = {
      ...(validToken(tokens.huggingface) ? { huggingface: validToken(tokens.huggingface) } : {}),
      ...(validToken(tokens.modelscope) ? { modelscope: validToken(tokens.modelscope) } : {}),
    }
    this.cacheTtlMs = Math.max(0, options.cacheTtlMs ?? 5 * 60 * 1000)
    this.timeoutMs = Math.max(1000, options.timeoutMs ?? 20_000)
    this.retries = Math.max(0, Math.floor(options.retries ?? 1))
    const envPrefer = process.env.DSH_LOCAL_MODELS_PREFER_SOURCE
    this.preferSource = options.preferSource ?? (envPrefer === 'modelscope' ? 'modelscope' : 'huggingface')
    this.now = options.now ?? Date.now
  }

  /** Clear all cached search/detail results. */
  clearCache(): void {
    this.cache.clear()
  }

  /** Current cache entry count (diagnostics / tests). */
  cacheSize(): number {
    return this.cache.size
  }

  private cacheGet<T>(key: string): T | undefined {
    const hit = this.cache.get(key)
    if (hit === undefined) return undefined
    if (hit.expiresAt <= this.now()) {
      this.cache.delete(key)
      return undefined
    }
    return structuredClone(hit.value) as T
  }

  private cacheSet(key: string, value: unknown): void {
    if (this.cacheTtlMs <= 0) return
    if (this.cache.size >= 200) {
      const oldest = this.cache.keys().next().value
      if (oldest !== undefined) this.cache.delete(oldest)
    }
    this.cache.set(key, { expiresAt: this.now() + this.cacheTtlMs, value: structuredClone(value) })
  }

  private authFor(source: UpstreamSource): (url: string) => Record<string, string> {
    if (source === 'huggingface') return authForEndpoint(this.hfEndpoint, this.tokens.huggingface)
    return authForEndpoint(this.msEndpoint, this.tokens.modelscope)
  }

  private endpointFor(source: UpstreamSource): string {
    return source === 'huggingface' ? this.hfEndpoint : this.msEndpoint
  }

  /** Map transport / HTTP errors into readable, user-facing catalog errors. */
  private toCatalogError(error: unknown, label: string): CatalogError {
    if (error instanceof HttpStatusError) {
      const status = error.status
      if (status === 404) {
        return new CatalogError('not_found', `${label}：未找到该仓库（可能不存在、已删除或未公开）。`, { status })
      }
      if (status === 401 || status === 403) {
        const code = (error.codeHeader ?? '').toLowerCase()
        if (code === 'gatedrepo' || code === 'gated' || /gated|restricted|access to model/i.test(error.body ?? '')) {
          return new CatalogError('gated', `${label}：该仓库为受限（gated）或需要授权；请前往源站阅读许可并手动下载，插件不代为授权。`, { status })
        }
        return new CatalogError('access_denied', `${label}：无法访问该仓库（可能不存在、为私有仓库或需要登录）；首版仅支持公开仓库。`, { status })
      }
      if (status === 429) return new CatalogError('rate_limited', `${label}：请求过于频繁，请稍后再试。`, { status })
      return new CatalogError('upstream_error', `${label}：源站返回 HTTP ${status}，请稍后重试。`, { status })
    }
    if (error instanceof CatalogError) return withSourceLabel(error, label)
    return withSourceLabel(new CatalogError('upstream_unavailable', '请求失败，请检查网络后重试。', { cause: error }), label)
  }

  private async fetchHfJson<T>(url: string): Promise<{ data: T; headers: Headers; url: string }> {
    try {
      const res = await getJson<T>(this.fetchImpl, url, {
        timeoutMs: this.timeoutMs,
        retries: this.retries,
        authFor: this.authFor('huggingface'),
      })
      return { data: res.data, headers: res.headers, url: res.url }
    } catch (error) {
      throw this.toCatalogError(error, 'Hugging Face')
    }
  }

  private async fetchMsJson<T>(url: string): Promise<{ data: T; headers: Headers; url: string }> {
    try {
      const res = await getJson<T>(this.fetchImpl, url, {
        timeoutMs: this.timeoutMs,
        retries: this.retries,
        authFor: this.authFor('modelscope'),
      })
      return { data: res.data, headers: res.headers, url: res.url }
    } catch (error) {
      throw this.toCatalogError(error, 'ModelScope')
    }
  }

  // ---------------------------------------------------------------- search

  /**
   * Search one source. `curated` never touches the network. Live sources are
   * sorted by downloads and filtered to public text-generation GGUF repos;
   * quantization variants are resolved in `detail()` / `downloadPlan()`.
   */
  async search(request: SearchRequest): Promise<SearchResult> {
    if (request === null || typeof request !== 'object') throw new CatalogError('invalid_request', '搜索请求无效。')
    const source = request.source
    if (source !== 'curated' && source !== 'huggingface' && source !== 'modelscope') {
      throw new CatalogError('invalid_request', '不支持的模型源（仅支持 curated / huggingface / modelscope）。')
    }
    const page = request.page ?? 1
    const limit = request.limit ?? CATALOG_DEFAULT_PAGE_SIZE
    if (!Number.isInteger(page) || page < 1 || page > 1000) throw new CatalogError('invalid_request', '页码无效（需为 1–1000 的整数）。')
    if (!Number.isInteger(limit) || limit < 1 || limit > CATALOG_MAX_PAGE_SIZE) {
      throw new CatalogError('invalid_request', `每页数量无效（需为 1–${CATALOG_MAX_PAGE_SIZE} 的整数）。`)
    }
    const rawQuery = request.query
    const rawVendor = request.vendor
    if (rawQuery !== undefined && typeof rawQuery !== 'string') throw new CatalogError('invalid_request', '搜索关键词无效。')
    if (rawVendor !== undefined && typeof rawVendor !== 'string') throw new CatalogError('invalid_request', '厂商筛选无效。')
    const query = (rawQuery ?? '').trim()
    const vendor = (rawVendor ?? '').trim()
    if (query.length > 120) throw new CatalogError('invalid_request', '搜索关键词过长（最多 120 个字符）。')
    if (vendor.length > 80) throw new CatalogError('invalid_request', '厂商筛选过长。')

    if (source === 'curated') return searchCurated({ query, vendor, page, limit })
    if (source === 'huggingface') return this.searchHuggingFace({ query, vendor, page, limit })
    return this.searchModelScope({ query, vendor, page, limit })
  }

  private async searchHuggingFace(input: { query: string; vendor: string; page: number; limit: number }): Promise<SearchResult> {
    const { query, vendor, page, limit } = input
    const cacheKey = `hf:search:${page}:${limit}:${query}:${vendor}`
    const cached = this.cacheGet<SearchResult>(cacheKey)
    if (cached !== undefined) return cached
    if (page * limit > HF_MAX_PREFIX) {
      throw new CatalogError('invalid_request', `Hugging Face 实时搜索最多查看前 ${HF_MAX_PREFIX} 条结果，请使用更精确的关键词或厂商筛选。`)
    }
    // Fetch a small buffer beyond the requested page so that results removed
    // by the client-side filters (gated, audio, image-only) do not shift or
    // empty later pages; slice AFTER filtering.
    const fetchLimit = Math.min(page * limit + HF_SEARCH_BUFFER, HF_MAX_PREFIX)
    const url = buildHfSearchUrl(this.hfEndpoint, { query, vendor, fetchLimit })
    const { data: raw } = await this.fetchHfJson<unknown>(url)
    if (!Array.isArray(raw)) throw new CatalogError('parse_error', 'Hugging Face：搜索结果格式异常（期望数组）。')
    const mapped = raw
      .map(item => mapHfSearchItem(item as HfModelRaw, this.hfEndpoint))
      .filter((item): item is CatalogModel => item !== undefined)
    const start = (page - 1) * limit
    const result: SearchResult = {
      source: 'huggingface',
      items: mapped.slice(start, start + limit),
      page,
      hasMore: raw.length >= fetchLimit,
      note: '实时搜索 Hugging Face（按下载量排序）；已过滤 gated/私有仓库、音频与纯图像生成模型，支持文字对话与带 mmproj 的视觉 GGUF 仓库。量化版本、视觉投影与 SHA-256 请在详情中选择。',
    }
    this.cacheSet(cacheKey, result)
    return result
  }

  private async searchModelScope(input: { query: string; vendor: string; page: number; limit: number }): Promise<SearchResult> {
    const { query, vendor, page, limit } = input
    if (page * limit > MS_MAX_RESULTS) {
      throw new CatalogError('invalid_request', `ModelScope 搜索最多翻到前 ${MS_MAX_RESULTS} 条结果，请缩小关键词或使用厂商筛选。`)
    }
    const cacheKey = `ms:search:${page}:${limit}:${query}:${vendor}`
    const cached = this.cacheGet<SearchResult>(cacheKey)
    if (cached !== undefined) return cached
    const url = buildMsSearchUrl(this.msEndpoint, { query, vendor, page, limit })
    const { data: envelope } = await this.fetchMsJson<MsEnvelope<MsSearchData>>(url)
    if (envelope?.success === false) {
      throw new CatalogError('upstream_error', `ModelScope：搜索失败${envelope.message ? `（${envelope.message}）` : ''}，请稍后重试。`)
    }
    const data = envelope?.data
    if (!data || !Array.isArray(data.models)) throw new CatalogError('parse_error', 'ModelScope：搜索结果格式异常（缺少 models 数组）。')
    const mapped = data.models
      .map(item => mapMsSearchItem(item, this.msEndpoint))
      .filter((item): item is CatalogModel => item !== undefined)
    const totalRaw = data.total_count
    const total = typeof totalRaw === 'number' && Number.isFinite(totalRaw) ? totalRaw : undefined
    const capped = total !== undefined ? Math.min(total, MS_MAX_RESULTS) : MS_MAX_RESULTS
    const hasMore = page * limit < capped
    const result: SearchResult = {
      source: 'modelscope',
      items: mapped,
      page,
      hasMore,
      note: total !== undefined && total > MS_MAX_RESULTS
        ? `实时搜索 ModelScope（按下载量排序，仅公开仓库）；已过滤 gated/私有、音频等不支持的任务，支持文字与视觉 GGUF 仓库。共 ${total} 条匹配，受接口限制仅能翻到前 ${MS_MAX_RESULTS} 条。量化版本与 SHA-256 请在详情中选择。`
        : '实时搜索 ModelScope（按下载量排序，仅公开仓库）；已过滤 gated/私有、音频等不支持的任务，支持文字与视觉 GGUF 仓库。量化版本与 SHA-256 请在详情中选择。',
    }
    this.cacheSet(cacheKey, result)
    return result
  }

  // ---------------------------------------------------------------- detail

  /**
   * Resolve one repository into pin-ready files and selectable quant variants.
   * Throws CatalogError (gated / not_found / too_large / parse_error …).
   */
  async detail(request: { source: CatalogSource; repoId: string; revision?: string }): Promise<RepoDetail> {
    if (request === null || typeof request !== 'object') throw new CatalogError('invalid_request', '详情请求无效。')
    const source = request.source
    if (source !== 'curated' && source !== 'huggingface' && source !== 'modelscope') {
      throw new CatalogError('invalid_request', '不支持的模型源（仅支持 curated / huggingface / modelscope）。')
    }
    if (typeof request.repoId !== 'string' || !request.repoId.trim()) throw new CatalogError('invalid_request', '缺少模型仓库 ID（应为 owner/name）。')
    if (request.revision !== undefined && typeof request.revision !== 'string') throw new CatalogError('invalid_request', '版本参数无效。')
    const repoId = request.repoId.trim()
    if (source === 'curated') {
      const entry = findCuratedEntry(repoId)
      if (entry === undefined) throw new CatalogError('not_found', `内置精选目录中未找到“${repoId}”；请从精选列表进入，或切换到 Hugging Face / ModelScope 搜索。`)
      return curatedDetail(entry)
    }
    if (!isValidRepoId(repoId)) throw new CatalogError('invalid_request', '仓库 ID 格式无效（应为 owner/name，例如 Qwen/Qwen3-8B-GGUF）。')
    const revision = (request.revision ?? '').trim() || undefined
    if (source === 'huggingface') return this.hfDetail(repoId, revision)
    return this.msDetail(repoId, revision)
  }

  private async hfDetail(repoId: string, revision?: string): Promise<RepoDetail> {
    const cacheKey = `hf:detail:${repoId.toLowerCase()}:${revision ?? ''}`
    const cached = this.cacheGet<RepoDetail>(cacheKey)
    if (cached !== undefined) return cached
    const pageUrl = hfPageUrl(this.hfEndpoint, repoId)
    const { data: raw } = await this.fetchHfJson<HfModelRaw>(hfModelApiUrl(this.hfEndpoint, repoId))
    if (raw === null || typeof raw !== 'object') throw new CatalogError('parse_error', 'Hugging Face：模型详情格式异常。')
    const gatedValue = raw.gated
    const gated = gatedValue === true || (typeof gatedValue === 'string' && gatedValue.trim() !== '' && gatedValue.trim().toLowerCase() !== 'false')
    if (gated || raw.private === true) {
      throw new CatalogError('gated', `Hugging Face：该仓库为受限（gated）或私有模型，暂不支持自动下载；请前往 ${pageUrl} 阅读许可并手动下载。`)
    }
    if (raw.disabled === true) throw new CatalogError('not_found', `Hugging Face：该仓库已停用，无法下载（${pageUrl}）。`)
    if (!isCommitSha(raw.sha)) throw new CatalogError('parse_error', 'Hugging Face：模型详情缺少有效的提交哈希（sha），无法锁定版本。')
    const rev = revision !== undefined && isCommitSha(revision) ? revision.toLowerCase() : raw.sha.toLowerCase()

    // The tree endpoint is paginated (default 50, we ask for 100 per page) and
    // carries lfs.oid = SHA-256 for LFS files, which is what we pin.
    const entries: HfTreeEntry[] = []
    let next: string | undefined = hfTreeUrl(this.hfEndpoint, repoId, rev, 100)
    let pages = 0
    while (next !== undefined && pages < HF_TREE_MAX_PAGES) {
      const { data, headers } = await this.fetchHfJson<unknown>(next)
      if (!Array.isArray(data)) throw new CatalogError('parse_error', 'Hugging Face：文件树格式异常（期望数组）。')
      entries.push(...(data as HfTreeEntry[]))
      const link = parseNextLink(headers.get('link'))
      next = link !== undefined ? rewriteToEndpoint(link, this.hfEndpoint) : undefined
      pages += 1
    }
    if (next !== undefined) {
      throw new CatalogError('too_large', 'Hugging Face：该仓库文件树过大（超过 2000 个条目），请改用“直接链接”下载具体 GGUF 文件。')
    }
    const files = dedupeFiles(hfFilesFromTree(entries))
    const model = hfModelFromDetail(raw, this.hfEndpoint)
    if (model === undefined) {
      throw new CatalogError('invalid_request', '该 Hugging Face 仓库不是受支持的文本或视觉对话模型（支持 text-generation / text2text-generation / conversational，以及带 GGUF 的 image-text-to-text / visual-question-answering 仓库）。')
    }
    const variants = groupQuantVariants(files)
    const pinnedModel: CatalogModel = {
      ...model,
      revision: rev,
      source: 'huggingface',
      curated: false,
      inputModalities: inputModalitiesForVariants(variants),
    }
    const detail: RepoDetail = {
      model: pinnedModel,
      revision: rev,
      variants,
      pageUrl,
      note: variants.length > 0
        ? `已锁定 Hugging Face 提交 ${rev.slice(0, 10)}…；分片文件按整组下载并校验 SHA-256；mmproj 视觉投影会配对到对应量化变体（含在大小内），MTP/dflash 等辅助文件不在此列出。`
        : '该仓库中没有解析出可用的 GGUF 量化文件（需要带有量化标签的 .gguf 文件及大小信息）。',
    }
    this.cacheSet(cacheKey, detail)
    return detail
  }

  private async msDetail(repoId: string, revision?: string): Promise<RepoDetail> {
    const cacheKey = `ms:detail:${repoId.toLowerCase()}:${revision ?? ''}`
    const cached = this.cacheGet<RepoDetail>(cacheKey)
    if (cached !== undefined) return cached
    if (revision !== undefined && revision !== 'master' && !isCommitSha(revision)) {
      throw new CatalogError('invalid_request', 'ModelScope 仅支持 master 或 40 位提交哈希作为版本。')
    }
    const pageUrl = msPageUrl(this.msEndpoint, repoId)
    let detailRaw: MsSearchItemRaw
    try {
      const { data: envelope } = await this.fetchMsJson<MsEnvelope<MsSearchItemRaw>>(msDetailUrl(this.msEndpoint, repoId))
      if (envelope?.success === false || envelope?.data === undefined || envelope.data === null) {
        const code = envelope?.code !== undefined ? String(envelope.code) : ''
        if (code === '10010200001') {
          throw new CatalogError('access_denied', 'ModelScope：无权访问该仓库（可能为私有或受限模型）；首版仅支持公开仓库。')
        }
        throw new CatalogError('not_found', `ModelScope：未找到该仓库${envelope?.message ? `（${envelope.message}）` : ''}。`)
      }
      detailRaw = envelope.data
    } catch (error) {
      if (error instanceof CatalogError) throw error
      const mapped = this.toCatalogError(error, 'ModelScope')
      if (mapped.code === 'not_found') {
        throw new CatalogError('not_found', 'ModelScope：未找到该仓库，或该仓库为私有/受限仓库（首版仅支持公开仓库）。', { status: mapped.status })
      }
      throw mapped
    }
    if (detailRaw.private === true || detailRaw.gated === true) {
      throw new CatalogError('gated', `ModelScope：该仓库为受限（gated）或私有模型，暂不支持自动下载；请前往 ${pageUrl} 手动下载。`)
    }

    let rev: string
    if (revision !== undefined && isCommitSha(revision)) {
      rev = revision.toLowerCase()
    } else {
      try {
        const { data: commits } = await this.fetchMsJson<MsLegacyEnvelope<MsCommitsData>>(msCommitsUrl(this.msEndpoint, repoId, 'master'))
        const id = commits?.Data?.Commit?.[0]?.Id
        if (commits?.Code !== 200 || !isCommitSha(id)) {
          throw new CatalogError('parse_error', 'ModelScope：无法解析仓库提交（commits 接口可能已变更），请稍后重试或切换到 Hugging Face 源。')
        }
        rev = id.toLowerCase()
      } catch (error) {
        if (error instanceof CatalogError) throw error
        throw this.toCatalogError(error, 'ModelScope')
      }
    }

    let rawFiles: MsLegacyFile[]
    try {
      const { data: listing } = await this.fetchMsJson<MsLegacyEnvelope<{ Files?: MsLegacyFile[] }>>(msFilesUrl(this.msEndpoint, repoId, rev))
      if (listing?.Code !== 200 || !listing.Data || !Array.isArray(listing.Data.Files)) {
        throw new CatalogError('parse_error', 'ModelScope：文件列表格式异常或接口已变更，请稍后重试或切换到 Hugging Face 源。')
      }
      rawFiles = listing.Data.Files
    } catch (error) {
      if (error instanceof CatalogError) throw error
      throw this.toCatalogError(error, 'ModelScope')
    }
    // Measured upstream behaviour: repo/files silently truncates at 3000
    // entries and ignores pagination parameters; refuse instead of guessing.
    if (rawFiles.length >= MS_MAX_RESULTS) {
      throw new CatalogError('too_large', `ModelScope：该仓库文件数达到接口上限（${MS_MAX_RESULTS}），自动解析可能不完整，暂不支持下载；请改用 Hugging Face 源或前往源站手动下载。`)
    }

    const files = dedupeFiles(msFilesFromListing(rawFiles))
    const model = msModelFromDetail(detailRaw, this.msEndpoint)
    if (model === undefined) {
      throw new CatalogError('invalid_request', '该 ModelScope 仓库不是受支持的文本或视觉对话模型（支持 text-generation 等文本任务，以及带 GGUF 的 image-text-to-text / visual-question-answering 视觉任务）。')
    }
    const variants = groupQuantVariants(files)
    const pinnedModel: CatalogModel = {
      ...model,
      revision: rev,
      source: 'modelscope',
      curated: false,
      inputModalities: inputModalitiesForVariants(variants),
    }
    const detail: RepoDetail = {
      model: pinnedModel,
      revision: rev,
      variants,
      pageUrl,
      note: variants.length > 0
        ? `已锁定 ModelScope 提交 ${rev.slice(0, 10)}…；文件列表中的 SHA-256 由源提供，下载时逐个校验，分片按整组处理；mmproj 视觉投影会配对到对应量化变体（含在大小内）。`
        : '该仓库中没有解析出可用的 GGUF 量化文件（需要带有量化标签的 .gguf 文件及大小信息）。',
    }
    this.cacheSet(cacheKey, detail)
    return detail
  }

  // ------------------------------------------------------------ download plan

  /**
   * Resolve a chosen quantization into a fully pinned download plan. The
   * browser never supplies paths or checksums: only source/repo/quant/revision.
   */
  async downloadPlan(request: RepoDownloadRequest): Promise<CatalogDownloadPlan> {
    if (request === null || typeof request !== 'object') throw new CatalogError('invalid_request', '下载请求无效。')
    const source = request.source
    if (source !== 'curated' && source !== 'huggingface' && source !== 'modelscope') {
      throw new CatalogError('invalid_request', '不支持的模型源（仅支持 curated / huggingface / modelscope）。')
    }
    if (typeof request.repoId !== 'string' || !request.repoId.trim()) throw new CatalogError('invalid_request', '缺少模型仓库 ID。')
    if (typeof request.quant !== 'string' || !request.quant.trim()) throw new CatalogError('invalid_request', '缺少量化版本（quant）。')
    if (request.revision !== undefined && typeof request.revision !== 'string') throw new CatalogError('invalid_request', '版本参数无效。')
    const repoId = request.repoId.trim()
    const quant = request.quant.trim()

    if (source === 'curated') {
      const entry = findCuratedEntry(repoId)
      if (entry === undefined) throw new CatalogError('not_found', `内置精选目录中未找到“${repoId}”。`)
      const variant = findCuratedVariant(entry, quant)
      if (variant === undefined) {
        const available = curatedVariants(entry).map(item => item.id).join('、') || '无'
        throw new CatalogError('not_found', `该模型没有量化版本“${quant}”。可选：${available}`)
      }
      const ordered = orderedCuratedSources(entry, this.preferSource)
      const sources: RepoSourceRef[] = ordered.map(item => ({ source: item.source, repoId: item.repoId, revision: item.revision }))
      if (sources.length === 0) throw new CatalogError('parse_error', '内置精选条目缺少下载来源，请重新运行 build:curated 生成数据。')
      const files = variant.files.map(cloneCatalogFile)
      const sizeBytes = files.reduce((sum, file) => sum + file.sizeBytes, 0)
      const plan: CatalogDownloadPlan = {
        kind: 'repo',
        source: 'curated',
        repoId: entry.repoId,
        revision: sources[0]!.revision,
        name: entry.name,
        vendor: entry.vendor,
        family: entry.family,
        ...(entry.params ? { params: entry.params } : {}),
        ...(entry.description ? { description: entry.description } : {}),
        license: entry.license,
        licenseUrl: entry.licenseUrl ?? entry.pageUrl,
        pageUrl: entry.pageUrl,
        quant: variant.id,
        quantLabel: variant.label,
        files,
        sizeBytes,
        sources,
        note: `精选模型（构建于 ${CURATED_GENERATED_AT}）；已锁定提交与 SHA-256${sources.length > 1 ? `，主来源失败时自动切换备用源（${sources.map(item => item.source).join(' → ')}）` : ''}。`,
      }
      return clonePlan(plan)
    }

    const detail = await this.detail({ source, repoId, ...(request.revision ? { revision: request.revision } : {}) })
    const variant = findVariant(detail.variants, quant)
    if (variant === undefined) {
      const available = detail.variants.map(item => item.id).join('、') || '无'
      throw new CatalogError('not_found', `该模型没有量化版本“${quant}”。可选：${available}`)
    }
    if (!isCommitSha(detail.revision)) throw new CatalogError('parse_error', '模型详情缺少已锁定的提交哈希，无法生成下载计划。')
    const origin: UpstreamSource = source
    const ref: RepoSourceRef = { source: origin, repoId: detail.model.repoId, revision: detail.revision.toLowerCase() }
    const files = variant.files.map(cloneCatalogFile)
    const sizeBytes = files.reduce((sum, file) => sum + file.sizeBytes, 0)
    const plan: CatalogDownloadPlan = {
      kind: 'repo',
      source,
      repoId: detail.model.repoId,
      revision: ref.revision,
      name: detail.model.name,
      ...(detail.model.vendor ? { vendor: detail.model.vendor } : {}),
      ...(detail.model.family ? { family: detail.model.family } : {}),
      ...(detail.model.params ? { params: detail.model.params } : {}),
      ...(detail.model.description ? { description: detail.model.description } : {}),
      ...(detail.model.license ? { license: detail.model.license } : {}),
      ...(detail.model.licenseUrl ? { licenseUrl: detail.model.licenseUrl } : {}),
      ...(detail.pageUrl ? { pageUrl: detail.pageUrl } : {}),
      quant: variant.id,
      quantLabel: variant.label,
      files,
      sizeBytes,
      sources: [ref],
      ...(variant.note ? { note: variant.note } : {}),
    }
    return clonePlan(plan)
  }

  /**
   * Build the first-party URL + auth headers for one file of a plan. The
   * returned Authorization header applies ONLY to `url`'s origin; callers must
   * drop it when following a redirect to another host (see DownloadManager).
   */
  resolveFileRequest(plan: CatalogDownloadPlan, file: CatalogFile, sourceIndex = 0): ResolvedFileRequest {
    if (plan === null || typeof plan !== 'object' || !Array.isArray(plan.sources) || plan.sources.length === 0) {
      throw new CatalogError('invalid_request', '下载计划无效。')
    }
    const ref = plan.sources[sourceIndex]
    if (ref === undefined) throw new CatalogError('invalid_request', '下载来源索引无效。')
    if (file === null || typeof file !== 'object' || typeof file.path !== 'string' || !isSafeRelativePath(file.path)) {
      throw new CatalogError('invalid_request', '文件路径不安全，已拒绝生成下载地址。')
    }
    const filePath = normalizeRelativePath(file.path)
    if (ref.source === 'huggingface') {
      const token = this.tokens.huggingface
      return {
        url: hfResolveUrl(this.hfEndpoint, ref.repoId, ref.revision, filePath),
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        source: 'huggingface',
        repoId: ref.repoId,
        revision: ref.revision,
      }
    }
    const token = this.tokens.modelscope
    return {
      url: msRepoFileUrl(this.msEndpoint, ref.repoId, ref.revision, filePath),
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      source: 'modelscope',
      repoId: ref.repoId,
      revision: ref.revision,
    }
  }

  /**
   * Whether `url` is still on the same origin as the plan's resolved source
   * endpoint. Exposed for DownloadManager's per-hop header check.
   */
  isFirstPartyUrl(source: UpstreamSource, url: string): boolean {
    return sameOrigin(url, this.endpointFor(source))
  }
}
