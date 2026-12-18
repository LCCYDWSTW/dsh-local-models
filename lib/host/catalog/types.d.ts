/**
 * Internal types for the catalog and the plan handed from CatalogService to
 * DownloadManager. Persisted only in the data directory (never sent to a model).
 */
import type { CatalogFile, CatalogModel, CatalogSource, QuantVariant } from '../../shared/contracts.js';
import type { Logger } from '../runtime-contract.js';
export type UpstreamSource = 'huggingface' | 'modelscope';
/** A repository file with the information needed to verify a download. */
export interface RepoFile {
    path: string;
    sizeBytes: number;
    sha256?: string;
}
/** A pinned upstream revision that can serve a plan's files. */
export interface RepoSourceRef {
    source: UpstreamSource;
    repoId: string;
    revision: string;
}
/** One repository resolved to files, variants and a commit. */
export interface ResolvedRepo {
    model: CatalogModel;
    revision: string;
    variants: QuantVariant[];
    pageUrl?: string;
    note?: string;
    files: RepoFile[];
    sources: RepoSourceRef[];
}
/** Request body for CatalogService.downloadPlan (a repo, never a raw URL). */
export interface RepoDownloadRequest {
    source: CatalogSource;
    repoId: string;
    quant: string;
    revision?: string;
}
/**
 * Everything DownloadManager needs to fetch, verify and install one chosen
 * quantization. Every source in `sources` must provide byte-identical files
 * (same path, size and SHA-256); sources are tried in order.
 */
export interface CatalogDownloadPlan {
    kind: 'repo';
    /** Source the user asked for. `curated` means a bundled catalog entry. */
    source: CatalogSource;
    repoId: string;
    /** Informational revision of the first (preferred) source. */
    revision: string;
    name: string;
    vendor?: string;
    family?: string;
    params?: string;
    description?: string;
    license?: string;
    licenseUrl?: string;
    pageUrl?: string;
    contextWindow?: number;
    /** Variant id accepted by detail/downloadPlan (e.g. Q4_K_M). */
    quant: string;
    quantLabel: string;
    /**
     * Pinned files to download in order. `role:'mmproj'` entries are paired
     * vision projectors; `role` omitted (or `'model'`) means model shards.
     * `sizeBytes` below includes projectors.
     */
    files: CatalogFile[];
    sizeBytes: number;
    sources: RepoSourceRef[];
    note?: string;
}
export interface CatalogTokens {
    huggingface?: string;
    modelscope?: string;
}
export interface CatalogServiceOptions {
    fetch?: typeof fetch;
    /** Hugging Face endpoint (origin). Defaults to HF_ENDPOINT or huggingface.co. */
    hfEndpoint?: string;
    /** ModelScope endpoint (origin). Defaults to MODELSCOPE_ENDPOINT or www.modelscope.cn. */
    msEndpoint?: string;
    /** Optional tokens; only ever attached to the matching first-party origin. */
    tokens?: CatalogTokens;
    /** In-memory cache TTL for search/detail results. Default 5 minutes. */
    cacheTtlMs?: number;
    /** Per-request upstream timeout. Default 20 seconds. */
    timeoutMs?: number;
    /** Extra retries for idempotent GETs. Default 1. */
    retries?: number;
    /** Preferred upstream for curated models that exist on both hubs. */
    preferSource?: UpstreamSource;
    now?: () => number;
    logger?: Logger;
}
/** A single request to fetch a repository file from its first-party origin. */
export interface ResolvedFileRequest {
    url: string;
    /** Auth headers valid ONLY for this origin; never forward on cross-origin redirects. */
    headers: Record<string, string>;
    source: UpstreamSource;
    repoId: string;
    revision: string;
}
