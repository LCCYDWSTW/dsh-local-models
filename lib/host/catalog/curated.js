import { CURATED_ENTRIES, CURATED_GENERATED_AT } from '../curated-data.js';
import { groupQuantVariants, inputModalitiesForVariants, pickRecommendedVariant, variantsHaveProjector } from './quant.js';
import { classifyProvenance, publisherFromRepoId } from './provenance.js';
export { CURATED_ENTRIES, CURATED_GENERATED_AT };
const variantCache = new Map();
export function curatedVariants(entry) {
    const cacheKey = `${entry.id}:${entry.revision}:${entry.files.length}`;
    const cached = variantCache.get(cacheKey);
    if (cached !== undefined)
        return cached;
    const variants = groupQuantVariants(entry.files);
    variantCache.set(cacheKey, variants);
    return variants;
}
function cloneVariant(variant) {
    return {
        ...variant,
        files: variant.files.map(file => ({ ...file })),
    };
}
export function curatedModel(entry) {
    const variants = curatedVariants(entry);
    const recommended = pickRecommendedVariant(variants);
    const provenance = classifyProvenance({ repoId: entry.repoId, name: entry.name, vendorHint: entry.vendor, tags: entry.tags });
    return {
        source: 'curated',
        repoId: entry.repoId,
        name: entry.name,
        vendor: entry.vendor,
        ...(provenance.publisher !== undefined ? { publisher: provenance.publisher } : {}),
        ...(provenance.modelVendor !== undefined ? { modelVendor: provenance.modelVendor } : {}),
        publisherKind: provenance.publisherKind,
        family: entry.family,
        ...(entry.description ? { description: entry.description } : {}),
        ...(entry.downloads !== undefined ? { downloads: entry.downloads } : {}),
        ...(entry.likes !== undefined ? { likes: entry.likes } : {}),
        license: entry.license,
        licenseUrl: entry.licenseUrl ?? entry.pageUrl,
        gated: false,
        ...(entry.params ? { params: entry.params } : {}),
        ...(recommended ? { sizeBytes: recommended.sizeBytes, sizeScope: 'model' } : {}),
        inputModalities: inputModalitiesForVariants(variants),
        ...(entry.updatedAt ? { updatedAt: entry.updatedAt } : {}),
        tags: ['gguf', 'curated', ...(entry.tags ?? [])].slice(0, 30),
        revision: entry.revision,
        curated: true,
    };
}
export function findCuratedEntry(repoIdOrId) {
    const needle = repoIdOrId.trim().toLowerCase();
    return CURATED_ENTRIES.find(entry => entry.repoId.toLowerCase() === needle || entry.id.toLowerCase() === needle);
}
export function findCuratedVariant(entry, quant) {
    const needle = quant.trim().toLowerCase();
    return curatedVariants(entry).find(variant => variant.id.toLowerCase() === needle || variant.label.toLowerCase() === needle);
}
/**
 * Search the bundled catalog. No network access. `vendor` is the legacy wire
 * name for the UI's publisher filter: it matches the repository owner
 * (`publisher`, e.g. `Qwen`, `unsloth`, `ggml-org`, `bartowski`) exactly,
 * case-insensitively. `query` tokens still search the brand (`entry.vendor`),
 * name / repo / family / description / tags / recommended quant label.
 */
export function searchCurated(request) {
    const tokens = (request.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const publisherFilter = (request.vendor ?? '').trim().toLowerCase();
    const matched = CURATED_ENTRIES.filter(entry => {
        if (publisherFilter) {
            const owner = publisherFromRepoId(entry.repoId)?.toLowerCase();
            if (owner !== publisherFilter)
                return false;
        }
        if (tokens.length === 0)
            return true;
        const recommended = pickRecommendedVariant(curatedVariants(entry));
        const haystack = [
            entry.id,
            entry.repoId,
            entry.name,
            entry.vendor,
            entry.family,
            entry.params ?? '',
            entry.description ?? '',
            (entry.tags ?? []).join(' '),
            recommended?.id ?? '',
            recommended?.label ?? '',
        ]
            .join(' ')
            .toLowerCase();
        return tokens.every(token => haystack.includes(token));
    }).sort((a, b) => (b.downloads ?? 0) - (a.downloads ?? 0));
    const start = (request.page - 1) * request.limit;
    const items = matched.slice(start, start + request.limit).map(curatedModel);
    return {
        source: 'curated',
        items,
        page: request.page,
        hasMore: start + request.limit < matched.length,
        note: `离线精选目录（构建于 ${CURATED_GENERATED_AT}），已锁定仓库提交、文件大小与 SHA-256；推荐量化在所有可用量化中按体积与质量折中选出。`,
    };
}
export function curatedDetail(entry) {
    const variants = curatedVariants(entry).map(cloneVariant);
    const recommended = pickRecommendedVariant(variants);
    const visual = variantsHaveProjector(variants);
    return {
        model: curatedModel(entry),
        revision: entry.revision,
        variants,
        pageUrl: entry.pageUrl,
        note: recommended
            ? `离线精选（构建于 ${CURATED_GENERATED_AT}）；推荐 ${recommended.label}。下载时锁定提交并校验大小与 SHA-256。${visual ? '含视觉投影文件，将与主模型一并下载校验。' : ''}`
            : `离线精选（构建于 ${CURATED_GENERATED_AT}），暂未解析出可用的量化版本。`,
    };
}
/** Order curated upstreams so the preferred one is tried first. */
export function orderedCuratedSources(entry, prefer) {
    const sources = [...entry.sources];
    if (prefer) {
        sources.sort((a, b) => (a.source === prefer ? -1 : 0) - (b.source === prefer ? -1 : 0));
    }
    return sources;
}
