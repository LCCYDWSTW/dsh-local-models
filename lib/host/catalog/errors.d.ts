/**
 * Typed, transport-safe errors for the catalog layer. Messages are written for
 * end users (Chinese) and never contain credentials or signed download URLs.
 */
export type CatalogErrorCode = 'invalid_request' | 'not_found' | 'gated' | 'access_denied' | 'too_large' | 'rate_limited' | 'timeout' | 'upstream_unavailable' | 'upstream_error' | 'parse_error';
export declare class CatalogError extends Error {
    readonly code: CatalogErrorCode;
    readonly status?: number;
    constructor(code: CatalogErrorCode, message: string, options?: {
        status?: number;
        cause?: unknown;
    });
}
export declare function isCatalogError(error: unknown): error is CatalogError;
export declare function errorMessage(error: unknown): string;
/** Prefix a catalog error message with the source label while preserving its code. */
export declare function withSourceLabel(error: unknown, label: string): CatalogError;
