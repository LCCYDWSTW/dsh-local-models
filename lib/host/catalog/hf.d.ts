/**
 * Pure Hugging Face mapping helpers: URL builders, raw response shapes,
 * search-result normalization and file-tree extraction. Network calls live in
 * CatalogService so these can be unit-tested against plain fixtures.
 */
import type { CatalogModel } from '../../shared/contracts.js';
import type { RepoFile } from './types.js';
export declare const HF_ALLOWED_PIPELINES: readonly string[];
export interface HfCardData {
    license?: unknown;
    license_name?: unknown;
    license_link?: unknown;
    base_model?: unknown;
    short_description?: unknown;
    [key: string]: unknown;
}
export interface HfModelRaw {
    id?: string;
    modelId?: string;
    author?: string;
    likes?: number;
    downloads?: number;
    downloadsAllTime?: number;
    private?: boolean;
    gated?: boolean | string;
    disabled?: boolean;
    tags?: string[];
    pipeline_tag?: string;
    createdAt?: string;
    lastModified?: string;
    sha?: string;
    cardData?: HfCardData;
    gguf?: {
        total?: number;
        totalFileSize?: number;
        architecture?: string;
        context_length?: number;
    };
    siblings?: Array<{
        rfilename?: string;
        size?: number;
        lfs?: {
            sha256?: string;
        };
    }>;
}
export interface HfTreeEntry {
    type?: string;
    path?: string;
    size?: number;
    oid?: string;
    lfs?: {
        oid?: string;
        size?: number;
    };
}
export declare function trimEndpoint(endpoint: string): string;
export declare function hfModelPath(repoId: string): string;
export declare function hfPageUrl(endpoint: string, repoId: string): string;
export declare function hfModelApiUrl(endpoint: string, repoId: string): string;
export declare function hfTreeUrl(endpoint: string, repoId: string, revision: string, limit?: number): string;
/** Public download URL; the hub answers with a short-lived CDN redirect. */
export declare function hfResolveUrl(endpoint: string, repoId: string, revision: string, filePath: string): string;
/** Build the public search URL (no token; caller adds auth for the matching origin). */
export declare function buildHfSearchUrl(endpoint: string, options: {
    query?: string;
    vendor?: string;
    fetchLimit: number;
}): string;
/** License id from cardData, falling back to `license:*` tags. */
export declare function hfLicenseOf(raw: HfModelRaw): string | undefined;
export declare function hfLicenseUrlOf(raw: HfModelRaw, pageUrl: string): string;
export declare function hfFamilyOf(raw: HfModelRaw): string | undefined;
/**
 * Normalize one search hit. Returns undefined for private/gated repositories,
 * non-text-generation pipelines, and entries missing an id.
 */
export declare function mapHfSearchItem(raw: HfModelRaw, pageBase?: string): CatalogModel | undefined;
/** Extract pin-ready GGUF files from a tree listing (`expand=true`). */
export declare function hfFilesFromTree(entries: readonly HfTreeEntry[]): RepoFile[];
/** Map the model endpoint payload to a CatalogModel (pipeline/gated checked by caller). */
export declare function hfModelFromDetail(raw: HfModelRaw, pageBase?: string): CatalogModel | undefined;
