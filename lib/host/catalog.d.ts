/**
 * CatalogService — one place to search, inspect and plan downloads from the
 * bundled curated catalog, Hugging Face and ModelScope. All public read APIs
 * are used without requiring a token; if a token is configured it is only
 * attached to the matching first-party origin and recomputed on redirects.
 *
 * Results (search + detail) are cached in memory for a few minutes. The only
 * supported modification is `clearCache()`.
 */
import type { CatalogFile, CatalogSource, RepoDetail, SearchRequest, SearchResult } from '../shared/contracts.js';
import { CURATED_GENERATED_AT } from './catalog/curated.js';
import type { CatalogDownloadPlan, CatalogServiceOptions, RepoDownloadRequest, ResolvedFileRequest, UpstreamSource } from './catalog/types.js';
export { CatalogError, isCatalogError } from './catalog/errors.js';
export { buildHfSearchUrl, hfFilesFromTree, mapHfSearchItem } from './catalog/hf.js';
export { buildMsSearchUrl, mapMsSearchItem, msFilesFromListing } from './catalog/ms.js';
export { curatedVariants, findCuratedEntry, findCuratedVariant, searchCurated } from './catalog/curated.js';
export { groupQuantVariants, parseGgufPath, extractQuantToken, isAuxiliaryGgufPath, pickRecommendedVariant, guessParams, formatParamCount, displayModelName, PREFERRED_QUANTS, isProjectorGgufPath, parseProjectorPath, chooseProjectorForVariant, PROJECTOR_QUANT_PREFERENCE, variantHasProjector, variantsHaveProjector, inputModalitiesForVariants } from './catalog/quant.js';
export { isSafeRelativePath, normalizeRelativePath } from './catalog/paths.js';
export { CURATED_GENERATED_AT };
export { VENDOR_RULES, classifyProvenance, inferVendorRule, officialVendorRuleForPublisher, publisherFromRepoId, resolveVendorHint } from './catalog/provenance.js';
export type { Provenance, ProvenanceInput, VendorRule } from './catalog/provenance.js';
export type { CatalogDownloadPlan, CatalogServiceOptions, CatalogTokens, RepoDownloadRequest, RepoFile, RepoSourceRef, ResolvedFileRequest, UpstreamSource } from './catalog/types.js';
export declare const CATALOG_DEFAULT_PAGE_SIZE = 12;
export declare const CATALOG_MAX_PAGE_SIZE = 50;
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
export declare class CatalogService {
    private readonly fetchImpl;
    private readonly hfEndpoint;
    private readonly msEndpoint;
    private readonly tokens;
    private readonly cacheTtlMs;
    private readonly timeoutMs;
    private readonly retries;
    private readonly preferSource;
    private readonly now;
    private readonly cache;
    constructor(options?: CatalogServiceOptions);
    /** Clear all cached search/detail results. */
    clearCache(): void;
    /** Current cache entry count (diagnostics / tests). */
    cacheSize(): number;
    private cacheGet;
    private cacheSet;
    private authFor;
    private endpointFor;
    /** Map transport / HTTP errors into readable, user-facing catalog errors. */
    private toCatalogError;
    private fetchHfJson;
    private fetchMsJson;
    /**
     * Search one source. `curated` never touches the network. Live sources are
     * sorted by downloads and filtered to public text-generation GGUF repos;
     * quantization variants are resolved in `detail()` / `downloadPlan()`.
     */
    search(request: SearchRequest): Promise<SearchResult>;
    private searchHuggingFace;
    private searchModelScope;
    /**
     * Resolve one repository into pin-ready files and selectable quant variants.
     * Throws CatalogError (gated / not_found / too_large / parse_error …).
     */
    detail(request: {
        source: CatalogSource;
        repoId: string;
        revision?: string;
    }): Promise<RepoDetail>;
    private hfDetail;
    private msDetail;
    /**
     * Resolve a chosen quantization into a fully pinned download plan. The
     * browser never supplies paths or checksums: only source/repo/quant/revision.
     */
    downloadPlan(request: RepoDownloadRequest): Promise<CatalogDownloadPlan>;
    /**
     * Build the first-party URL + auth headers for one file of a plan. The
     * returned Authorization header applies ONLY to `url`'s origin; callers must
     * drop it when following a redirect to another host (see DownloadManager).
     */
    resolveFileRequest(plan: CatalogDownloadPlan, file: CatalogFile, sourceIndex?: number): ResolvedFileRequest;
    /**
     * Whether `url` is still on the same origin as the plan's resolved source
     * endpoint. Exposed for DownloadManager's per-hop header check.
     */
    isFirstPartyUrl(source: UpstreamSource, url: string): boolean;
}
