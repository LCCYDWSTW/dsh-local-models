import { displayModelName, formatParamCount, guessParams } from './quant.js';
import { encodePathSegments } from './paths.js';
export const MS_ALLOWED_TASKS = ['text-generation', 'text2text-generation', 'conversational'];
export function msModelPath(repoId) {
    return repoId.split('/').map(segment => encodeURIComponent(segment)).join('/');
}
export function msPageUrl(endpoint, repoId) {
    return `${endpoint.replace(/\/+$/, '')}/models/${msModelPath(repoId)}`;
}
export function buildMsSearchUrl(endpoint, options) {
    const params = new URLSearchParams();
    params.set('page_number', String(options.page));
    params.set('page_size', String(options.limit));
    params.set('sort', 'downloads');
    const query = options.query?.trim();
    if (query)
        params.set('search', query);
    if (options.vendor?.trim())
        params.set('owner', options.vendor.trim());
    params.append('filter.library', 'gguf');
    params.append('filter.task', 'text-generation');
    return `${endpoint.replace(/\/+$/, '')}/openapi/v1/models?${params.toString()}`;
}
export function msDetailUrl(endpoint, repoId) {
    return `${endpoint.replace(/\/+$/, '')}/openapi/v1/models/${msModelPath(repoId)}`;
}
/** Undocumented but live-verified commit resolver for the default branch. */
export function msCommitsUrl(endpoint, repoId, ref = 'master') {
    const params = new URLSearchParams({ Ref: ref, PageSize: '1' });
    return `${endpoint.replace(/\/+$/, '')}/api/v1/models/${msModelPath(repoId)}/commits?${params.toString()}`;
}
/** Commit-pinned recursive listing (truncates at 3000 entries; caller guards). */
export function msFilesUrl(endpoint, repoId, revision) {
    const params = new URLSearchParams({ Revision: revision, Recursive: 'true' });
    return `${endpoint.replace(/\/+$/, '')}/api/v1/models/${msModelPath(repoId)}/repo/files?${params.toString()}`;
}
/** Public file download URL; answers 200 or a 302 to a signed CDN object. */
export function msRepoFileUrl(endpoint, repoId, revision, filePath) {
    const params = new URLSearchParams({ Revision: revision, FilePath: filePath });
    return `${endpoint.replace(/\/+$/, '')}/api/v1/models/${msModelPath(repoId)}/repo?${params.toString()}`;
}
function nonEmptyString(value) {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}
function finiteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}
export function msLicenseOf(raw) {
    const direct = nonEmptyString(raw.license);
    if (direct)
        return direct;
    const tag = (Array.isArray(raw.tags) ? raw.tags : []).find(item => typeof item === 'string' && item.toLowerCase().startsWith('license:'));
    if (tag)
        return tag.slice('license:'.length).trim() || undefined;
    return undefined;
}
/** Normalize one ModelScope search hit (public text-generation GGUF only). */
export function mapMsSearchItem(raw, pageBase = 'https://www.modelscope.cn') {
    if (raw === null || typeof raw !== 'object')
        return undefined;
    const id = nonEmptyString(raw.id);
    if (!id || !id.includes('/'))
        return undefined;
    if (raw.private === true || raw.gated === true)
        return undefined;
    const tasks = Array.isArray(raw.tasks) ? raw.tasks.filter((task) => typeof task === 'string') : [];
    if (tasks.length > 0 && !tasks.some(task => MS_ALLOWED_TASKS.includes(task)))
        return undefined;
    const tags = Array.isArray(raw.tags) ? raw.tags.filter((tag) => typeof tag === 'string') : [];
    const name = displayModelName(nonEmptyString(raw.display_name) ?? id);
    const vendor = nonEmptyString(raw.owner) ?? id.slice(0, id.indexOf('/'));
    const params = formatParamCount(raw.params) ?? guessParams(name) ?? guessParams(id);
    const pageUrl = `${pageBase.replace(/\/+$/, '')}/models/${msModelPath(id)}`;
    return {
        source: 'modelscope',
        repoId: id,
        name,
        vendor,
        ...(finiteNumber(raw.downloads) !== undefined ? { downloads: finiteNumber(raw.downloads) } : {}),
        ...(finiteNumber(raw.likes) !== undefined ? { likes: finiteNumber(raw.likes) } : {}),
        ...(msLicenseOf(raw) ? { license: msLicenseOf(raw) } : {}),
        licenseUrl: pageUrl,
        gated: false,
        ...(params ? { params } : {}),
        ...(finiteNumber(raw.file_size) !== undefined ? { sizeBytes: finiteNumber(raw.file_size) } : {}),
        ...(nonEmptyString(raw.last_modified) ? { updatedAt: nonEmptyString(raw.last_modified) } : {}),
        tags: tags.slice(0, 30),
        curated: false,
    };
}
/** Map a ModelScope detail payload (no readme) to a CatalogModel. */
export function msModelFromDetail(raw, pageBase = 'https://www.modelscope.cn') {
    return mapMsSearchItem({ ...raw, private: false, gated: false, tasks: raw.tasks && raw.tasks.length > 0 ? raw.tasks : ['text-generation'] }, pageBase);
}
/** Extract GGUF files from `Data.Files`; ModelScope supplies Sha256 for LFS and plain files. */
export function msFilesFromListing(files) {
    const byPath = new Map();
    for (const file of Array.isArray(files) ? files : []) {
        if (file === null || typeof file !== 'object')
            continue;
        if (file.Type === 'tree' || file.Type === 'dir')
            continue;
        const filePath = nonEmptyString(file.Path);
        if (!filePath)
            continue;
        if (!filePath.toLowerCase().endsWith('.gguf'))
            continue;
        const size = finiteNumber(file.Size);
        if (size === undefined || size <= 0)
            continue;
        const shaRaw = nonEmptyString(file.Sha256);
        const sha = shaRaw && /^[0-9a-f]{64}$/i.test(shaRaw) ? shaRaw.toLowerCase() : undefined;
        byPath.set(filePath, { path: filePath, sizeBytes: size, ...(sha ? { sha256: sha } : {}) });
    }
    return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}
