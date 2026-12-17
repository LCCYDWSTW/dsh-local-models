/**
 * Small path / revision validators shared by the catalog and download layers.
 * Repository file paths are untrusted input: never join them to a local root
 * without validating them first.
 */
/** True for a positive-length relative path with no traversal or drive prefix. */
export declare function isSafeRelativePath(rel: string): boolean;
/** Normalize separators and reject unsafe relative paths. */
export declare function normalizeRelativePath(rel: string): string;
export declare function isCommitSha(value: unknown): value is string;
export declare function isSha256Hex(value: unknown): value is string;
/** Encode a repository-relative path segment by segment (slashes kept). */
export declare function encodePathSegments(rel: string): string;
/** ModelScope owner / repo names are slightly more permissive than HF. */
export declare function isValidRepoId(repoId: unknown): repoId is string;
