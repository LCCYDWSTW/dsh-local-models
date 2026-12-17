/**
 * Minimal JSON HTTP client for public model hubs. Redirects are followed
 * manually so that credentials can be recomputed per hop (first-party only)
 * and never leak to a CDN or an arbitrary host. GETs are idempotent and get a
 * small retry budget for transient network errors / 429 / 5xx.
 */
import { CatalogError } from './errors.js';
export const DEFAULT_USER_AGENT = 'dsh-local-models/1.0 (+https://github.com/LCCYDWSTW/dsh-local-models)';
/** A non-retryable HTTP error response (4xx other than 429, unexpected status). */
export class HttpStatusError extends Error {
    status;
    codeHeader;
    body;
    constructor(status, message, codeHeader, body) {
        super(message);
        this.name = 'HttpStatusError';
        this.status = status;
        this.codeHeader = codeHeader;
        this.body = body;
    }
}
export function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
export function sameOrigin(a, b) {
    try {
        return new URL(a).origin === new URL(b).origin;
    }
    catch {
        return false;
    }
}
/** Only attach credentials when the hop still targets the configured endpoint origin. */
export function authForEndpoint(endpoint, token) {
    const trimmed = typeof token === 'string' ? token.trim() : '';
    if (!trimmed)
        return () => ({});
    return (url) => {
        if (!sameOrigin(url, endpoint))
            return {};
        return { Authorization: `Bearer ${trimmed}` };
    };
}
function isRedirect(status) {
    return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}
function retryAfterMs(value, fallback) {
    if (!value)
        return fallback;
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0)
        return Math.min(3000, Math.max(fallback, seconds * 1000));
    const date = Date.parse(value);
    if (Number.isFinite(date))
        return Math.min(3000, Math.max(fallback, date - Date.now()));
    return fallback;
}
/** GET JSON, following redirects manually and retrying transient failures. */
export async function getJson(fetchImpl, url, options = {}) {
    const timeoutMs = options.timeoutMs ?? 20_000;
    const retries = Math.max(0, Math.floor(options.retries ?? 1));
    const baseDelay = options.retryDelayMs ?? 220;
    const maxRedirects = Math.max(0, Math.floor(options.maxRedirects ?? 4));
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
        let waitMs = baseDelay * (attempt + 1);
        try {
            let currentUrl = url;
            let response;
            for (let hop = 0; hop <= maxRedirects; hop += 1) {
                const headers = {
                    Accept: 'application/json',
                    'Accept-Encoding': 'gzip, deflate',
                    'User-Agent': DEFAULT_USER_AGENT,
                    ...(options.headers ?? {}),
                    ...(options.authFor?.(currentUrl) ?? {}),
                };
                response = await fetchImpl(currentUrl, {
                    method: 'GET',
                    headers,
                    redirect: 'manual',
                    signal: AbortSignal.timeout(timeoutMs),
                });
                if (isRedirect(response.status)) {
                    const location = response.headers.get('location');
                    await response.body?.cancel().catch(() => undefined);
                    if (!location) {
                        throw new HttpStatusError(response.status, `重定向响应缺少 Location（HTTP ${response.status}）`);
                    }
                    let next;
                    try {
                        next = new URL(location, currentUrl).toString();
                    }
                    catch {
                        throw new HttpStatusError(response.status, '模型源返回了无效的重定向地址。');
                    }
                    currentUrl = next;
                    continue;
                }
                break;
            }
            if (response === undefined)
                throw new CatalogError('upstream_unavailable', '模型源没有返回响应。');
            if (response.status === 429 || response.status >= 500) {
                const retryHeader = response.headers.get('retry-after');
                waitMs = retryAfterMs(retryHeader, waitMs);
                await response.body?.cancel().catch(() => undefined);
                lastError = response.status === 429
                    ? new CatalogError('rate_limited', '模型源请求过于频繁（HTTP 429），请稍后再试。')
                    : new CatalogError('upstream_error', `模型源暂时不可用（HTTP ${response.status}），请稍后重试。`);
                if (attempt < retries) {
                    await sleep(waitMs);
                    continue;
                }
                throw lastError;
            }
            if (!response.ok) {
                const body = (await response.text().catch(() => '')).slice(0, 2000);
                throw new HttpStatusError(response.status, `HTTP ${response.status}`, response.headers.get('x-error-code') ?? undefined, body);
            }
            const text = await response.text();
            let data;
            try {
                data = JSON.parse(text);
            }
            catch {
                throw new CatalogError('parse_error', '模型源返回了无法解析的数据（JSON 解析失败）。');
            }
            return { data, headers: response.headers, url: currentUrl, status: response.status };
        }
        catch (error) {
            if (error instanceof HttpStatusError)
                throw error;
            if (error instanceof CatalogError) {
                if (error.code === 'parse_error' || error.code === 'rate_limited' || error.code === 'upstream_error')
                    throw error;
            }
            const isTimeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
            lastError = isTimeout
                ? new CatalogError('timeout', '请求模型源超时，请检查网络或代理后重试。')
                : new CatalogError('upstream_unavailable', '无法连接模型源，请检查网络或代理后重试。');
            if (attempt < retries) {
                await sleep(waitMs);
                continue;
            }
            throw lastError;
        }
    }
    throw lastError ?? new CatalogError('upstream_unavailable', '无法连接模型源。');
}
/** Parse the `rel="next"` URL out of an RFC 8288 Link header. */
export function parseNextLink(linkHeader) {
    if (!linkHeader)
        return undefined;
    const match = /<([^>]+)>\s*;\s*rel="?next"?/i.exec(linkHeader);
    return match?.[1];
}
/**
 * Rewrite a pagination URL returned by a hub so it targets the configured
 * endpoint (mirrors may return official-domain cursors). Path and query are
 * preserved.
 */
export function rewriteToEndpoint(nextUrl, endpoint) {
    try {
        const next = new URL(nextUrl);
        const base = new URL(endpoint);
        next.protocol = base.protocol;
        next.host = base.host;
        return next.toString();
    }
    catch {
        return nextUrl;
    }
}
