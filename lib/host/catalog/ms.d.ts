/**
 * Pure ModelScope mapping helpers. The domestic site exposes a newer read
 * OpenAPI (`/openapi/v1/models`, snake_case, `{success, data}`) for search and
 * details, while file listings and downloads still use the legacy `/api/v1`
 * endpoints (PascalCase envelope, commit-pinned `repo/files` and `repo`).
 */
import type { CatalogModel } from '../../shared/contracts.js';
import type { RepoFile } from './types.js';
export declare const MS_TEXT_TASKS: readonly string[];
/** Visual GGUF tasks accepted only with evidence of GGUF files (`library:gguf` tag or a -GGUF repo id). */
export declare const MS_VISION_TASKS: readonly string[];
export declare const MS_ALLOWED_TASKS: readonly string[];
export interface MsSearchItemRaw {
    id?: string;
    display_name?: string;
    downloads?: number;
    likes?: number;
    license?: string;
    tasks?: string[];
    created_at?: string;
    last_modified?: string;
    file_size?: number;
    params?: number;
    tags?: string[];
    private?: boolean;
    gated?: boolean;
    owner?: string;
    readme?: string;
}
export interface MsEnvelope<T> {
    success?: boolean;
    data?: T;
    code?: string | number;
    message?: string;
}
export interface MsSearchData {
    models?: MsSearchItemRaw[];
    total_count?: number;
    page_number?: number;
    page_size?: number;
}
export interface MsLegacyEnvelope<T> {
    Code?: number;
    Data?: T;
    Success?: boolean;
    Message?: string;
}
export interface MsLegacyFile {
    Path?: string;
    Name?: string;
    Size?: number;
    Sha256?: string;
    Type?: string;
    IsLFS?: boolean;
    Revision?: string;
}
export interface MsCommitsData {
    Commit?: Array<{
        Id?: string;
        Message?: string;
        Title?: string;
    }>;
    TotalCount?: number;
}
export declare function msModelPath(repoId: string): string;
export declare function msPageUrl(endpoint: string, repoId: string): string;
/**
 * ModelScope only honours a single repeated `filter.task` value (later values
 * are ignored), so we filter by `filter.library=gguf` only and apply the
 * text/vision task allowlist in `mapMsSearchItem`. That keeps text and vision
 * GGUF repos in the same downloads-sorted result stream.
 */
export declare function buildMsSearchUrl(endpoint: string, options: {
    query?: string;
    vendor?: string;
    page: number;
    limit: number;
}): string;
export declare function msDetailUrl(endpoint: string, repoId: string): string;
/** Undocumented but live-verified commit resolver for the default branch. */
export declare function msCommitsUrl(endpoint: string, repoId: string, ref?: string): string;
/** Commit-pinned recursive listing (truncates at 3000 entries; caller guards). */
export declare function msFilesUrl(endpoint: string, repoId: string, revision: string): string;
/** Public file download URL; answers 200 or a 302 to a signed CDN object. */
export declare function msRepoFileUrl(endpoint: string, repoId: string, revision: string, filePath: string): string;
export declare function msLicenseOf(raw: {
    license?: string;
    tags?: string[];
}): string | undefined;
export declare function hasMsGgufEvidence(raw: {
    tags?: string[];
}, id: string): boolean;
/**
 * Normalize one ModelScope search hit. Public GGUF text and vision repos are
 * accepted; audio / pure image generation / other tasks are rejected. Visual
 * repos advertise `inputModalities: ['text', 'image']`; legacy hits without
 * any task keep the previous text-generation assumption.
 */
export declare function mapMsSearchItem(raw: MsSearchItemRaw, pageBase?: string): CatalogModel | undefined;
/** Map a ModelScope detail payload (no readme) to a CatalogModel. */
export declare function msModelFromDetail(raw: MsSearchItemRaw, pageBase?: string): CatalogModel | undefined;
/** Extract GGUF files from `Data.Files`; ModelScope supplies Sha256 for LFS and plain files. */
export declare function msFilesFromListing(files: readonly MsLegacyFile[]): RepoFile[];
