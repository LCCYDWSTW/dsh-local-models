export class HttpError extends Error {
    status;
    code;
    constructor(status, code, message) {
        super(message);
        this.name = 'HttpError';
        this.status = status;
        this.code = code;
    }
}
/** Send a JSON response with non-cacheable API headers. */
export function sendJson(res, status, body, headers = {}) {
    if (res.writableEnded)
        return;
    const payload = Buffer.from(JSON.stringify(body), 'utf8');
    res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': String(payload.byteLength),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        ...headers,
    });
    res.end(payload);
}
/** Send one structured API error. */
export function sendError(res, status, code, message) {
    const body = { ok: false, error: { code, message } };
    sendJson(res, status, body);
}
/**
 * Read and parse a bounded JSON request body. Returns undefined for an empty
 * body, which lets handlers supply their own defaults where appropriate.
 */
export async function readJsonBody(req, maxBytes = 64 * 1024) {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > maxBytes) {
        throw new HttpError(413, 'BODY_TOO_LARGE', '请求内容过大');
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
        const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        total += buffer.byteLength;
        if (total > maxBytes) {
            throw new HttpError(413, 'BODY_TOO_LARGE', '请求内容过大');
        }
        chunks.push(buffer);
    }
    if (total === 0)
        return undefined;
    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    }
    catch {
        throw new HttpError(400, 'INVALID_JSON', '请求体不是有效的 JSON');
    }
}
/** Narrow a parsed body to a non-array plain object. */
export function asObject(value, label = '请求体') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new HttpError(400, 'INVALID_REQUEST', `${label}必须是 JSON 对象`);
    }
    return value;
}
/** Return a required non-empty string field. */
export function requiredString(body, field) {
    const value = body[field];
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new HttpError(400, 'INVALID_REQUEST', `缺少必填字段 ${field}`);
    }
    return value.trim();
}
/** Return an optional string field, treating blank strings as absent. */
export function optionalString(body, field) {
    const value = body[field];
    if (value === undefined || value === null)
        return undefined;
    if (typeof value !== 'string')
        throw new HttpError(400, 'INVALID_REQUEST', `字段 ${field} 必须是字符串`);
    const trimmed = value.trim();
    return trimmed.length === 0 ? undefined : trimmed;
}
/** Return an optional positive integer field. */
export function optionalPositiveInt(body, field, max = 1_048_576) {
    const value = body[field];
    if (value === undefined || value === null || value === '')
        return undefined;
    const num = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > max) {
        throw new HttpError(400, 'INVALID_REQUEST', `字段 ${field} 必须是 1–${max} 的整数`);
    }
    return num;
}
/** Convert an arbitrary thrown value into a user-facing error message. */
export function errorMessage(error) {
    if (error instanceof Error && error.message.trim().length > 0)
        return error.message;
    if (typeof error === 'string' && error.trim().length > 0)
        return error;
    return '未知错误';
}
/** Extract a stable error code when a thrown module error carries one. */
export function errorCode(error, fallback = 'INTERNAL_ERROR') {
    if (error !== null && typeof error === 'object') {
        const code = error.code;
        if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(code))
            return code;
    }
    return fallback;
}
