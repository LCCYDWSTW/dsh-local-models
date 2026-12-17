export class CatalogError extends Error {
    code;
    status;
    constructor(code, message, options = {}) {
        super(message, options.cause === undefined ? undefined : { cause: options.cause });
        this.name = 'CatalogError';
        this.code = code;
        this.status = options.status;
    }
}
export function isCatalogError(error) {
    return error instanceof CatalogError || (error instanceof Error && error.name === 'CatalogError' && typeof error.code === 'string');
}
export function errorMessage(error) {
    if (error instanceof Error && error.message)
        return error.message;
    return typeof error === 'string' ? error : '未知错误';
}
/** Prefix a catalog error message with the source label while preserving its code. */
export function withSourceLabel(error, label) {
    if (error instanceof CatalogError) {
        const message = error.message.startsWith(`${label}`) ? error.message : `${label}：${error.message}`;
        return new CatalogError(error.code, message, { status: error.status, cause: error });
    }
    return new CatalogError('upstream_unavailable', `${label}：${errorMessage(error)}`, { cause: error });
}
