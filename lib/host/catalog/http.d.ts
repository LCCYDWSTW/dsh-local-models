export declare const DEFAULT_USER_AGENT = "dsh-local-models/1.0 (+https://github.com/LCCYDWSTW/dsh-local-models)";
export interface HttpJsonOptions {
    headers?: Record<string, string>;
    /** Auth headers for a URL; called on every hop so CDN redirects get none. */
    authFor?: (url: string) => Record<string, string>;
    timeoutMs?: number;
    /** Extra attempts after a transient failure. Default 1. */
    retries?: number;
    retryDelayMs?: number;
    maxRedirects?: number;
}
export interface HttpJsonResult<T> {
    data: T;
    headers: Headers;
    url: string;
    status: number;
}
/** A non-retryable HTTP error response (4xx other than 429, unexpected status). */
export declare class HttpStatusError extends Error {
    readonly status: number;
    readonly codeHeader?: string;
    readonly body?: string;
    constructor(status: number, message: string, codeHeader?: string, body?: string);
}
export declare function sleep(ms: number): Promise<void>;
export declare function sameOrigin(a: string, b: string): boolean;
/** Only attach credentials when the hop still targets the configured endpoint origin. */
export declare function authForEndpoint(endpoint: string, token?: string): (url: string) => Record<string, string>;
/** GET JSON, following redirects manually and retrying transient failures. */
export declare function getJson<T>(fetchImpl: typeof fetch, url: string, options?: HttpJsonOptions): Promise<HttpJsonResult<T>>;
/** Parse the `rel="next"` URL out of an RFC 8288 Link header. */
export declare function parseNextLink(linkHeader: string | null): string | undefined;
/**
 * Rewrite a pagination URL returned by a hub so it targets the configured
 * endpoint (mirrors may return official-domain cursors). Path and query are
 * preserved.
 */
export declare function rewriteToEndpoint(nextUrl: string, endpoint: string): string;
