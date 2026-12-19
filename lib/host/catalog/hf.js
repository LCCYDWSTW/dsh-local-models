import { displayModelName, guessParams } from './quant.js';
import { encodePathSegments } from './paths.js';
import { classifyProvenance } from './provenance.js';
export const HF_TEXT_PIPELINES = ['text-generation', 'text2text-generation', 'conversational'];
/** Visual GGUF pipelines accepted only with evidence that the repo ships GGUF files. */
export const HF_VISION_PIPELINES = ['image-text-to-text', 'visual-question-answering'];
export const HF_ALLOWED_PIPELINES = [...HF_TEXT_PIPELINES, ...HF_VISION_PIPELINES];
export function trimEndpoint(endpoint) {
    return endpoint.trim().replace(/\/+$/, '');
}
export function hfModelPath(repoId) {
    return repoId.split('/').map(segment => encodeURIComponent(segment)).join('/');
}
export function hfPageUrl(endpoint, repoId) {
    return `${trimEndpoint(endpoint)}/${hfModelPath(repoId)}`;
}
export function hfModelApiUrl(endpoint, repoId) {
    return `${trimEndpoint(endpoint)}/api/models/${hfModelPath(repoId)}`;
}
export function hfTreeUrl(endpoint, repoId, revision, limit = 100) {
    const params = new URLSearchParams({
        recursive: 'true',
        expand: 'true',
        limit: String(limit),
    });
    return `${hfModelApiUrl(endpoint, repoId)}/tree/${encodeURIComponent(revision)}?${params.toString()}`;
}
/** Public download URL; the hub answers with a short-lived CDN redirect. */
export function hfResolveUrl(endpoint, repoId, revision, filePath) {
    return `${trimEndpoint(endpoint)}/${hfModelPath(repoId)}/resolve/${encodeURIComponent(revision)}/${encodePathSegments(filePath)}`;
}
/**
 * Build the public search URL (no token; caller adds auth for the matching
 * origin). Only `filter=gguf` is sent upstream: Hugging Face ANDs multiple
 * `filter` values, so asking for both `text-generation` and a vision task
 * would exclude vision-only repositories. Task/pipeline filtering (text and
 * visual, no audio or pure image generation) happens in `mapHfSearchItem`.
 */
export function buildHfSearchUrl(endpoint, options) {
    const params = new URLSearchParams();
    const query = options.query?.trim();
    if (query)
        params.set('search', query);
    if (options.vendor?.trim())
        params.set('author', options.vendor.trim());
    params.append('filter', 'gguf');
    params.set('sort', 'downloads');
    params.set('direction', '-1');
    params.set('limit', String(options.fetchLimit));
    for (const expand of ['cardData', 'gguf', 'downloadsAllTime', 'author', 'library_name', 'pipeline_tag', 'gated', 'lastModified', 'sha']) {
        params.append('expand', expand);
    }
    return `${trimEndpoint(endpoint)}/api/models?${params.toString()}`;
}
function nonEmptyString(value) {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}
function finiteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}
/** License id from cardData, falling back to `license:*` tags. */
export function hfLicenseOf(raw) {
    const direct = nonEmptyString(raw.cardData?.license);
    if (direct)
        return direct;
    const tag = (Array.isArray(raw.tags) ? raw.tags : []).find(item => typeof item === 'string' && item.toLowerCase().startsWith('license:'));
    if (tag)
        return tag.slice('license:'.length).trim() || undefined;
    return nonEmptyString(raw.cardData?.license_name);
}
export function hfLicenseUrlOf(raw, pageUrl) {
    const link = nonEmptyString(raw.cardData?.license_link);
    if (link && /^https?:\/\//i.test(link))
        return link;
    return pageUrl;
}
export function hfFamilyOf(raw) {
    const base = raw.cardData?.base_model;
    const first = Array.isArray(base) ? base[0] : base;
    if (typeof first === 'string' && first.trim()) {
        const trimmed = first.trim();
        return trimmed.includes('/') ? trimmed.slice(trimmed.lastIndexOf('/') + 1) : trimmed;
    }
    return undefined;
}
function isGated(raw) {
    return raw.gated === true || (typeof raw.gated === 'string' && raw.gated.trim() !== '' && raw.gated.trim().toLowerCase() !== 'false');
}
/** Visual pipelines are only accepted when the repo actually carries GGUF files. */
export function hasHfGgufEvidence(raw, id) {
    const tags = Array.isArray(raw.tags) ? raw.tags : [];
    if (tags.some(tag => typeof tag === 'string' && (tag.toLowerCase() === 'gguf' || tag.toLowerCase().startsWith('library:gguf'))))
        return true;
    if (typeof raw.library_name === 'string' && raw.library_name.trim().toLowerCase() === 'gguf')
        return true;
    if (raw.gguf !== undefined && raw.gguf !== null)
        return true;
    if (Array.isArray(raw.siblings) && raw.siblings.some(sibling => typeof sibling?.rfilename === 'string' && sibling.rfilename.toLowerCase().endsWith('.gguf')))
        return true;
    const repoId = id ?? raw.id ?? raw.modelId ?? '';
    return /(^|[-_.])gguf$/i.test(repoId);
}
/**
 * Normalize one search hit. Returns undefined for private/gated repositories,
 * audio / pure image-generation pipelines, visual repos without GGUF evidence,
 * and entries missing an id. Text pipelines keep the original permissive rules;
 * accepted visual pipelines advertise `inputModalities: ['text', 'image']`.
 */
export function mapHfSearchItem(raw, pageBase = 'https://huggingface.co') {
    if (raw === null || typeof raw !== 'object')
        return undefined;
    const id = nonEmptyString(raw.id) ?? nonEmptyString(raw.modelId);
    if (!id || !id.includes('/'))
        return undefined;
    if (raw.private === true || raw.disabled === true || isGated(raw))
        return undefined;
    const tags = Array.isArray(raw.tags) ? raw.tags.filter((tag) => typeof tag === 'string') : [];
    const pipeline = nonEmptyString(raw.pipeline_tag);
    let vision = false;
    if (pipeline !== undefined) {
        if (HF_TEXT_PIPELINES.includes(pipeline)) {
            vision = false;
        }
        else if (HF_VISION_PIPELINES.includes(pipeline)) {
            if (!hasHfGgufEvidence(raw, id))
                return undefined;
            vision = true;
        }
        else {
            return undefined;
        }
    }
    else {
        const tagVision = tags.some(tag => HF_VISION_PIPELINES.includes(tag));
        const tagText = tags.some(tag => HF_TEXT_PIPELINES.includes(tag));
        if (tagVision && hasHfGgufEvidence(raw, id)) {
            vision = true;
        }
        else if (!tagText) {
            return undefined;
        }
    }
    const pageUrl = `${trimEndpoint(pageBase)}/${hfModelPath(id)}`;
    const name = displayModelName(id);
    const provenance = classifyProvenance({ repoId: id, name, tags });
    // `gguf.total` is the parameter count, never a byte size. Only
    // `gguf.totalFileSize` is a size, and it covers the repository's GGUF files
    // (all quantizations), so it is an aggregate for cards, not one variant.
    const sizeCandidates = [finiteNumber(raw.gguf?.totalFileSize)].filter((value) => value !== undefined && value > 0);
    const model = {
        source: 'huggingface',
        repoId: id,
        name,
        vendor: nonEmptyString(raw.author) ?? id.slice(0, id.indexOf('/')),
        ...(provenance.publisher !== undefined ? { publisher: provenance.publisher } : {}),
        ...(provenance.modelVendor !== undefined ? { modelVendor: provenance.modelVendor } : {}),
        publisherKind: provenance.publisherKind,
        ...(hfFamilyOf(raw) ? { family: hfFamilyOf(raw) } : {}),
        ...(nonEmptyString(raw.cardData?.short_description) ? { description: nonEmptyString(raw.cardData?.short_description).slice(0, 400) } : {}),
        ...(finiteNumber(raw.downloads) !== undefined ? { downloads: finiteNumber(raw.downloads) } : {}),
        ...(finiteNumber(raw.likes) !== undefined ? { likes: finiteNumber(raw.likes) } : {}),
        ...(hfLicenseOf(raw) ? { license: hfLicenseOf(raw) } : {}),
        licenseUrl: hfLicenseUrlOf(raw, pageUrl),
        gated: false,
        ...(guessParams(name) ?? guessParams(id) ? { params: guessParams(name) ?? guessParams(id) } : {}),
        ...(sizeCandidates.length > 0 ? { sizeBytes: sizeCandidates[0], sizeScope: 'repo' } : {}),
        inputModalities: vision ? ['text', 'image'] : ['text'],
        ...(nonEmptyString(raw.lastModified) ? { updatedAt: nonEmptyString(raw.lastModified) } : {}),
        tags: tags.slice(0, 30),
        ...(typeof raw.sha === 'string' && /^[0-9a-f]{40}$/i.test(raw.sha) ? { revision: raw.sha } : {}),
        curated: false,
    };
    return model;
}
/** Extract pin-ready GGUF files from a tree listing (`expand=true`). */
export function hfFilesFromTree(entries) {
    const byPath = new Map();
    for (const entry of Array.isArray(entries) ? entries : []) {
        if (entry === null || typeof entry !== 'object')
            continue;
        if (entry.type !== 'file')
            continue;
        const filePath = nonEmptyString(entry.path);
        if (!filePath)
            continue;
        if (!filePath.toLowerCase().endsWith('.gguf'))
            continue;
        const size = finiteNumber(entry.size);
        if (size === undefined || size <= 0)
            continue;
        const oid = nonEmptyString(entry.lfs?.oid);
        const sha = oid && /^[0-9a-f]{64}$/i.test(oid) ? oid.toLowerCase() : undefined;
        const file = { path: filePath, sizeBytes: size, ...(sha ? { sha256: sha } : {}) };
        byPath.set(filePath, file);
    }
    return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}
/** Map the model endpoint payload to a CatalogModel (pipeline/gated checked by caller). */
export function hfModelFromDetail(raw, pageBase = 'https://huggingface.co') {
    return mapHfSearchItem({ ...raw, gated: false, private: false, disabled: false }, pageBase);
}
