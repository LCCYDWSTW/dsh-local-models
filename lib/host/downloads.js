/**
 * DownloadManager — durable, resumable GGUF downloads.
 *
 * - Model downloads run one at a time; preset asset bundles use one separate
 *   lane (so a model and a bundle may transfer together, at most 2 total).
 *   Tasks persist to downloads.json.
 * - A repo download follows a pinned CatalogDownloadPlan (files + SHA-256) and
 *   may fall back across pinned upstreams (e.g. HF → ModelScope for curated).
 * - A direct URL download accepts http(s), optional SHA-256, and verifies that
 *   the payload starts with the GGUF magic.
 * - Bytes go to partial/<taskId>/<index>.part and resume with HTTP Range; a
 *   200 response to a Range request restarts that file from zero, a 206 is
 *   accepted only with a matching Content-Range. Redirects are followed
 *   manually and Authorization is only attached on the plan's first-party
 *   origin.
 * - Success requires exact size + SHA-256 (when known) + GGUF magic, then
 *   files are moved into models/<modelId>/ and registered in ModelStore.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, mkdir, open, rename, rm, stat, truncate } from 'node:fs/promises';
import path from 'node:path';
import { isSafeRelativePath, normalizeRelativePath } from './catalog.js';
import { errorMessage } from './catalog/errors.js';
import { DEFAULT_USER_AGENT, sleep } from './catalog/http.js';
import { isCommitSha, isSha256Hex } from './catalog/paths.js';
import { BUNDLE_PRESETS } from './bundles.js';
import { ModelStore, readJson, slugify, writeJsonAtomic } from './store.js';
const DOWNLOADS_FILE = 'downloads.json';
const ALLOWED_STATUSES = ['queued', 'downloading', 'verifying', 'paused', 'error', 'completed'];
const ACTIVE_STATUSES = ['queued', 'downloading', 'verifying', 'paused'];
const PERSIST_INTERVAL_MS = 1000;
const PROGRESS_SAMPLE_MS = 500;
const MAX_REDIRECTS = 5;
/** User-facing error from the download layer (has a stable `code`). */
export class DownloadError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = 'DownloadError';
        this.code = code;
    }
}
class AbortedError extends Error {
    constructor() {
        super('aborted');
        this.name = 'AbortError';
    }
}
class TransientDownloadError extends Error {
    constructor(message) {
        super(message);
        this.name = 'TransientDownloadError';
    }
}
class SourceDownloadError extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.name = 'SourceDownloadError';
        this.status = status;
    }
}
function nowIso() {
    return new Date().toISOString();
}
function copyTask(task) {
    return { ...task };
}
function statusLabel(status) {
    switch (status) {
        case 'queued': return '排队中';
        case 'downloading': return '下载中';
        case 'verifying': return '校验中';
        case 'paused': return '已暂停';
        case 'error': return '失败';
        case 'completed': return '已完成';
    }
}
function parseContentRange(value) {
    if (!value)
        return undefined;
    const match = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(value.trim());
    if (!match)
        return undefined;
    const start = Number(match[1]);
    const end = Number(match[2]);
    const total = Number(match[3]);
    if (![start, end, total].every(Number.isSafeInteger))
        return undefined;
    return { start, end, total };
}
function isRedirectStatus(status) {
    return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}
function statOrNull(file) {
    return stat(file).then(value => value).catch(() => null);
}
async function readMagic(file) {
    const handle = await open(file, 'r');
    try {
        const buffer = Buffer.alloc(4);
        const { bytesRead } = await handle.read(buffer, 0, 4, 0);
        return bytesRead === 4 ? buffer.toString('ascii') : '';
    }
    finally {
        await handle.close().catch(() => undefined);
    }
}
async function hashFile(file, signal) {
    const hash = createHash('sha256');
    const stream = createReadStream(file, { highWaterMark: 1024 * 1024 });
    try {
        for await (const chunk of stream) {
            if (signal?.aborted)
                throw new AbortedError();
            hash.update(chunk);
        }
    }
    catch (error) {
        stream.destroy();
        if (signal?.aborted)
            throw new AbortedError();
        throw error;
    }
    return hash.digest('hex');
}
function deriveUrlName(url) {
    try {
        const parsed = new URL(url);
        const segments = parsed.pathname.split('/').filter(Boolean);
        let base = segments.length > 0 ? segments[segments.length - 1] : '';
        try {
            base = decodeURIComponent(base);
        }
        catch {
            /* keep raw */
        }
        base = base.replace(/\.gguf$/i, '').replace(/[\u0000-\u001f<>:"|?*]+/g, ' ').trim().slice(0, 80);
        return base || '远程模型';
    }
    catch {
        return '远程模型';
    }
}
function isApiCatalogSource(value) {
    return value === 'curated' || value === 'huggingface' || value === 'modelscope';
}
function isModelOrigin(value) {
    return value === 'curated' || value === 'huggingface' || value === 'modelscope' || value === 'url' || value === 'local';
}
/**
 * Download queue + installer.
 *
 * ```ts
 * const manager = new DownloadManager({ store, catalog, config, log, onModelsChanged })
 * await manager.init()
 * const task = await manager.enqueue({ kind: 'repo', source: 'curated', repoId: 'Qwen/Qwen3-8B-GGUF', quant: 'Q4_K_M' })
 * await manager.action(task.id, 'pause' | 'resume' | 'cancel' | 'retry' | 'dismiss')
 * ```
 */
export class DownloadManager {
    store;
    catalog;
    config;
    log;
    onModelsChanged;
    fetchImpl;
    downloadsFile;
    maxAttempts;
    connectTimeoutMs;
    idleTimeoutMs;
    bundles;
    tasks = new Map();
    abortReasons = new Map();
    runs = new Map();
    current = null;
    currentBundle = null;
    writeChain = Promise.resolve();
    initialized = false;
    disposed = false;
    constructor(options) {
        if (!options || !options.store || !options.catalog || !options.config) {
            throw new Error('DownloadManager requires { store, catalog, config }');
        }
        this.store = options.store;
        this.catalog = options.catalog;
        this.config = options.config;
        this.log = options.log;
        this.onModelsChanged = options.onModelsChanged;
        this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
        this.downloadsFile = path.join(this.store.downloadsDir, DOWNLOADS_FILE);
        this.maxAttempts = Math.max(1, Math.floor(options.maxAttempts ?? 3));
        this.connectTimeoutMs = Math.max(100, options.connectTimeoutMs ?? 15_000);
        this.idleTimeoutMs = Math.max(100, options.idleTimeoutMs ?? 45_000);
        this.bundles = options.bundles ?? BUNDLE_PRESETS;
    }
    // ------------------------------------------------------------------ setup
    /** Load persisted tasks (resume-safe), normalize states and start queued work. */
    async init() {
        if (this.initialized)
            return;
        await mkdir(this.store.dataDir, { recursive: true });
        await mkdir(this.store.downloadsDir, { recursive: true });
        await mkdir(this.store.partialDir, { recursive: true });
        const persisted = await readJson(this.downloadsFile, { tasks: [] });
        const rawTasks = Array.isArray(persisted.tasks) ? persisted.tasks : [];
        for (const raw of rawTasks) {
            const entry = this.restoreEntry(raw);
            if (entry !== undefined && !this.tasks.has(entry.task.id)) {
                this.tasks.set(entry.task.id, entry);
                this.log?.info?.(`[downloads] 恢复任务 ${entry.task.name}（${statusLabel(entry.task.status)}）`);
            }
        }
        await this.adoptPresentBundles();
        for (const entry of this.tasks.values())
            await this.refreshProgressFromPartials(entry);
        this.initialized = true;
        await this.persist();
        this.pump();
    }
    restoreEntry(raw) {
        if (raw === null || typeof raw !== 'object')
            return undefined;
        const value = raw;
        const id = typeof value.id === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(value.id) ? value.id : undefined;
        const modelId = typeof value.modelId === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value.modelId) ? value.modelId : undefined;
        if (id === undefined || modelId === undefined)
            return undefined;
        if (typeof value.name !== 'string' || typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string')
            return undefined;
        const status = value.status;
        if (!ALLOWED_STATUSES.includes(status))
            return undefined;
        const source = isModelOrigin(value.source) ? value.source : 'url';
        const filesTotal = typeof value.filesTotal === 'number' && value.filesTotal >= 1 ? Math.floor(value.filesTotal) : 1;
        const filesDone = typeof value.filesDone === 'number' && value.filesDone >= 0 ? Math.min(filesTotal, Math.floor(value.filesDone)) : 0;
        const totalBytes = typeof value.totalBytes === 'number' && Number.isFinite(value.totalBytes) && value.totalBytes >= 0 ? value.totalBytes : 0;
        const downloadedBytes = typeof value.downloadedBytes === 'number' && Number.isFinite(value.downloadedBytes) && value.downloadedBytes >= 0 ? value.downloadedBytes : 0;
        let plan;
        const rawPlan = value.plan;
        if (status !== 'completed') {
            plan = this.validateStoredPlan(rawPlan);
            if (plan === undefined)
                return undefined;
        }
        else if (rawPlan !== undefined) {
            plan = this.validateStoredPlan(rawPlan);
        }
        // A process restart interrupts active transfers: park them as paused.
        let nextStatus = status;
        let phase = typeof value.phase === 'string' ? value.phase : undefined;
        if (status === 'downloading' || status === 'verifying') {
            nextStatus = 'paused';
            phase = '已暂停（应用重启）';
        }
        if (nextStatus === 'paused' && phase === undefined)
            phase = '已暂停';
        const task = {
            id,
            modelId,
            name: value.name,
            source,
            ...(typeof value.repoId === 'string' ? { repoId: value.repoId } : {}),
            ...(typeof value.revision === 'string' ? { revision: value.revision } : {}),
            ...(typeof value.quant === 'string' ? { quant: value.quant } : {}),
            totalBytes,
            downloadedBytes,
            status: nextStatus,
            ...(phase !== undefined ? { phase } : {}),
            ...(typeof value.error === 'string' ? { error: value.error } : {}),
            createdAt: value.createdAt,
            updatedAt: value.updatedAt,
            filesTotal,
            filesDone,
            ...(typeof value.vendor === 'string' ? { vendor: value.vendor } : {}),
            ...(typeof value.family === 'string' ? { family: value.family } : {}),
            ...(typeof value.params === 'string' ? { params: value.params } : {}),
            ...(typeof value.description === 'string' ? { description: value.description } : {}),
            ...(typeof value.license === 'string' ? { license: value.license } : {}),
            ...(typeof value.licenseUrl === 'string' ? { licenseUrl: value.licenseUrl } : {}),
        };
        const usedSourceIndex = typeof value.usedSourceIndex === 'number' && Number.isInteger(value.usedSourceIndex) && value.usedSourceIndex >= 0 ? value.usedSourceIndex : undefined;
        return { task, dedupeKey: this.dedupeKeyFor(plan), plan, ...(usedSourceIndex !== undefined ? { usedSourceIndex } : {}) };
    }
    validateStoredPlan(raw) {
        if (raw === null || typeof raw !== 'object')
            return undefined;
        const value = raw;
        if (value.kind === 'bundle') {
            if (typeof value.bundleId !== 'string' || !/^[a-z0-9][a-z0-9-]{1,60}$/.test(value.bundleId))
                return undefined;
            if (typeof value.targetDir !== 'string' || !isSafeRelativePath(value.targetDir))
                return undefined;
            let targetDir;
            try {
                targetDir = this.bundleRoot(value.targetDir);
            }
            catch {
                return undefined;
            }
            if (!Array.isArray(value.files) || value.files.length === 0 || value.files.length > 64)
                return undefined;
            const files = [];
            const seen = new Set();
            for (const rawFile of value.files) {
                if (rawFile === null || typeof rawFile !== 'object')
                    return undefined;
                const file = rawFile;
                if (typeof file.path !== 'string' || !isSafeRelativePath(file.path))
                    return undefined;
                const rel = normalizeRelativePath(file.path);
                const key = rel.toLowerCase();
                if (seen.has(key))
                    return undefined;
                seen.add(key);
                if (!Number.isFinite(file.sizeBytes) || file.sizeBytes <= 0)
                    return undefined;
                if (typeof file.sha256 !== 'string' || !isSha256Hex(file.sha256))
                    return undefined;
                if (typeof file.url !== 'string' || !file.url.trim())
                    return undefined;
                let parsed;
                try {
                    parsed = new URL(file.url);
                }
                catch {
                    return undefined;
                }
                if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
                    return undefined;
                if (parsed.username || parsed.password)
                    return undefined;
                // The target must stay inside the bundle directory, even after normalization.
                const resolved = path.resolve(targetDir, rel);
                const check = path.relative(targetDir, resolved);
                if (check === '' || check.startsWith('..') || path.isAbsolute(check))
                    return undefined;
                files.push({ path: rel, url: file.url.trim(), sizeBytes: file.sizeBytes, sha256: file.sha256.toLowerCase() });
            }
            return { kind: 'bundle', bundleId: value.bundleId, targetDir: normalizeRelativePath(value.targetDir), files };
        }
        if (value.kind === 'url') {
            const url = typeof value.url === 'string' ? value.url.trim() : '';
            try {
                const parsed = new URL(url);
                if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
                    return undefined;
                if (parsed.username || parsed.password)
                    return undefined;
            }
            catch {
                return undefined;
            }
            if (typeof value.fileName !== 'string' || !isSafeRelativePath(value.fileName))
                return undefined;
            if (typeof value.name !== 'string' || !value.name.trim())
                return undefined;
            const sha = typeof value.sha256 === 'string' && isSha256Hex(value.sha256) ? value.sha256.toLowerCase() : undefined;
            const expectedSize = typeof value.expectedSize === 'number' && Number.isFinite(value.expectedSize) && value.expectedSize > 0 ? value.expectedSize : undefined;
            return { kind: 'url', url, fileName: value.fileName, name: value.name, ...(sha ? { sha256: sha } : {}), ...(expectedSize ? { expectedSize } : {}) };
        }
        if (value.kind === 'repo') {
            const plan = value.plan;
            if (plan === null || typeof plan !== 'object')
                return undefined;
            if (!isApiCatalogSource(plan.source) || plan.kind !== 'repo')
                return undefined;
            if (typeof plan.repoId !== 'string' || !plan.repoId.includes('/') || typeof plan.name !== 'string' || !plan.name)
                return undefined;
            if (typeof plan.quant !== 'string' || !plan.quant || typeof plan.quantLabel !== 'string')
                return undefined;
            if (!Array.isArray(plan.files) || plan.files.length === 0 || !Array.isArray(plan.sources) || plan.sources.length === 0)
                return undefined;
            const files = [];
            const seen = new Set();
            let total = 0;
            for (const file of plan.files) {
                if (file === null || typeof file !== 'object' || typeof file.path !== 'string' || !isSafeRelativePath(file.path))
                    return undefined;
                if (!Number.isFinite(file.sizeBytes) || file.sizeBytes <= 0)
                    return undefined;
                const rawRole = file.role;
                if (rawRole !== undefined && rawRole !== 'model' && rawRole !== 'mmproj')
                    return undefined;
                const rel = normalizeRelativePath(file.path);
                if (seen.has(rel))
                    return undefined;
                seen.add(rel);
                total += file.sizeBytes;
                files.push({
                    path: rel,
                    sizeBytes: file.sizeBytes,
                    ...(rawRole === 'model' || rawRole === 'mmproj' ? { role: rawRole } : {}),
                    ...(typeof file.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(file.sha256) ? { sha256: file.sha256.toLowerCase() } : {}),
                });
            }
            if (!files.some(file => (file.role ?? 'model') === 'model'))
                return undefined;
            const sources = [];
            for (const source of plan.sources) {
                if (source === null || typeof source !== 'object')
                    return undefined;
                if (source.source !== 'huggingface' && source.source !== 'modelscope')
                    return undefined;
                if (typeof source.repoId !== 'string' || !source.repoId.includes('/') || !isCommitSha(source.revision))
                    return undefined;
                sources.push({ source: source.source, repoId: source.repoId, revision: source.revision.toLowerCase() });
            }
            const normalized = {
                kind: 'repo',
                source: plan.source,
                repoId: plan.repoId,
                revision: typeof plan.revision === 'string' && isCommitSha(plan.revision) ? plan.revision.toLowerCase() : sources[0].revision,
                name: plan.name,
                ...(typeof plan.vendor === 'string' ? { vendor: plan.vendor } : {}),
                ...(typeof plan.family === 'string' ? { family: plan.family } : {}),
                ...(typeof plan.params === 'string' ? { params: plan.params } : {}),
                ...(typeof plan.description === 'string' ? { description: plan.description } : {}),
                ...(typeof plan.license === 'string' ? { license: plan.license } : {}),
                ...(typeof plan.licenseUrl === 'string' ? { licenseUrl: plan.licenseUrl } : {}),
                ...(typeof plan.pageUrl === 'string' ? { pageUrl: plan.pageUrl } : {}),
                ...(typeof plan.contextWindow === 'number' && Number.isFinite(plan.contextWindow) ? { contextWindow: plan.contextWindow } : {}),
                quant: plan.quant,
                quantLabel: plan.quantLabel,
                files,
                sizeBytes: total,
                sources,
                ...(typeof plan.note === 'string' ? { note: plan.note } : {}),
            };
            return { kind: 'repo', plan: normalized };
        }
        return undefined;
    }
    dedupeKeyFor(plan) {
        if (plan?.kind === 'repo')
            return `repo:${plan.plan.source}:${plan.plan.repoId.toLowerCase()}:${plan.plan.quant.toLowerCase()}`;
        if (plan?.kind === 'url')
            return `url:${plan.url}:${plan.sha256 ?? ''}`;
        if (plan?.kind === 'bundle')
            return `bundle:${plan.bundleId}`;
        return `task:${randomUUID()}`;
    }
    async refreshProgressFromPartials(entry) {
        const task = entry.task;
        if (task.status === 'completed') {
            task.totalBytes = task.totalBytes > 0 ? task.totalBytes : entry.plan?.kind === 'repo' ? entry.plan.plan.sizeBytes : task.totalBytes;
            task.downloadedBytes = task.totalBytes;
            task.filesDone = task.filesTotal;
            return;
        }
        const files = this.filesForEntry(entry);
        if (entry.plan?.kind === 'url' && task.totalBytes === 0 && entry.plan.expectedSize)
            task.totalBytes = entry.plan.expectedSize;
        let done = 0;
        let downloaded = 0;
        for (let i = 0; i < files.length; i += 1) {
            const expected = files[i].sizeBytes;
            const st = await statOrNull(this.downloadPathFor(entry, i));
            if (st === null)
                continue;
            if (expected > 0 && st.size >= expected) {
                done += 1;
                downloaded += expected;
            }
            else if (st.size > 0) {
                downloaded += expected > 0 ? Math.min(st.size, expected) : st.size;
                // Sequential repo/url transfers only ever have the first incomplete
                // file on disk. Bundles may resume non-adjacent files (legacy partials),
                // so keep counting every file's on-disk bytes.
                if (entry.plan?.kind !== 'bundle')
                    break;
            }
        }
        if (task.totalBytes > 0)
            task.downloadedBytes = Math.min(task.totalBytes, downloaded);
        else
            task.downloadedBytes = downloaded;
        task.filesDone = Math.min(task.filesTotal, done);
    }
    filesForEntry(entry) {
        const plan = entry.plan;
        if (plan === undefined)
            return [];
        if (plan.kind === 'bundle') {
            return plan.files.map(file => ({
                path: normalizeRelativePath(file.path),
                sizeBytes: file.sizeBytes,
                sha256: file.sha256.toLowerCase(),
                role: 'model',
            }));
        }
        if (plan.kind === 'repo') {
            return plan.plan.files.map(file => ({
                path: normalizeRelativePath(file.path),
                sizeBytes: file.sizeBytes,
                role: file.role === 'mmproj' ? 'mmproj' : 'model',
                ...(file.sha256 ? { sha256: file.sha256.toLowerCase() } : {}),
            }));
        }
        const expected = plan.expectedSize && plan.expectedSize > 0 ? plan.expectedSize : entry.task.totalBytes > 0 ? entry.task.totalBytes : 0;
        return [{ path: plan.fileName, sizeBytes: expected, role: 'model', ...(plan.sha256 ? { sha256: plan.sha256 } : {}) }];
    }
    partPath(taskId, index) {
        return path.join(this.store.partialDir, taskId, `${index}.part`);
    }
    async cleanupPartial(taskId) {
        if (!/^[A-Za-z0-9_-]{8,80}$/.test(taskId))
            return;
        await rm(path.join(this.store.partialDir, taskId), { recursive: true, force: true }).catch(() => undefined);
    }
    /**
     * Absolute directory for a bundle target. Targets are relative to the data
     * directory and may not overlap the model store, transfers or metadata.
     */
    bundleRoot(targetDir) {
        const dataRoot = path.resolve(this.store.dataDir);
        const root = path.resolve(dataRoot, targetDir);
        const rel = path.relative(dataRoot, root);
        if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel) || !isSafeRelativePath(targetDir)) {
            throw new DownloadError('invalid_plan', '附加下载的目标目录不在数据目录内，已拒绝。');
        }
        const top = rel.split(path.sep)[0].toLowerCase();
        if (['models', 'partial', 'downloads', 'logs', 'runtime'].includes(top)) {
            throw new DownloadError('invalid_plan', '附加下载不能写入模型、临时文件或元数据目录。');
        }
        return root;
    }
    bundleFilePath(plan, relative) {
        const root = this.bundleRoot(plan.targetDir);
        const rel = normalizeRelativePath(relative);
        const dest = path.resolve(root, rel);
        const check = path.relative(root, dest);
        if (check === '' || check.startsWith('..') || path.isAbsolute(check)) {
            throw new DownloadError('invalid_plan', '附加下载的文件路径越界，已拒绝。');
        }
        return dest;
    }
    /** Active on-disk path for a file: bundle targets live in place, models in partial/. */
    downloadPathFor(entry, index) {
        const plan = entry.plan;
        if (plan?.kind === 'bundle') {
            const file = plan.files[index];
            if (file === undefined)
                throw new DownloadError('invalid_plan', '附加下载计划缺少对应的文件。');
            return this.bundleFilePath(plan, file.path);
        }
        return this.partPath(entry.task.id, index);
    }
    /**
     * Adopt a pre-existing preset folder (for example the Qwen4 Strata kit that
     * was first fetched beside the plugin) as one normal download task. Each
     * preset is adopted at most once; dismissing the completed task or cancelling
     * it does not recreate it on the next start.
     */
    async adoptPresentBundles() {
        const markerFile = path.join(this.store.downloadsDir, 'bundles.json');
        const raw = await readJson(markerFile, { adopted: [] });
        const adopted = new Set((Array.isArray(raw.adopted) ? raw.adopted : []).filter((id) => typeof id === 'string'));
        let changed = false;
        for (const preset of this.bundles) {
            if (adopted.has(preset.id))
                continue;
            let root;
            try {
                root = this.bundleRoot(preset.targetDir);
            }
            catch {
                continue;
            }
            if (!existsSync(root))
                continue;
            if (!this.tasks.has(preset.taskId) && ![...this.tasks.values()].some(entry => entry.plan?.kind === 'bundle' && entry.plan.bundleId === preset.id)) {
                const plan = {
                    kind: 'bundle',
                    bundleId: preset.id,
                    targetDir: normalizeRelativePath(preset.targetDir),
                    files: preset.files.map(file => ({ ...file, path: normalizeRelativePath(file.path), sha256: file.sha256.toLowerCase() })),
                };
                const files = preset.files;
                const totalBytes = files.reduce((sum, file) => sum + file.sizeBytes, 0);
                const timestamp = nowIso();
                const task = {
                    id: preset.taskId,
                    modelId: preset.modelId,
                    name: preset.name,
                    source: preset.source,
                    quant: preset.quant,
                    vendor: preset.vendor,
                    description: preset.description,
                    totalBytes,
                    downloadedBytes: 0,
                    status: 'queued',
                    phase: '准备下载…',
                    createdAt: timestamp,
                    updatedAt: timestamp,
                    filesTotal: files.length,
                    filesDone: 0,
                };
                this.tasks.set(task.id, { task, dedupeKey: this.dedupeKeyFor(plan), plan });
                this.log?.info?.(`[downloads] 已接入附加下载任务：${task.name}（${files.length} 个文件）`);
            }
            adopted.add(preset.id);
            changed = true;
        }
        if (changed)
            await writeJsonAtomic(markerFile, { version: 1, adopted: [...adopted] });
    }
    /**
     * Cancel removes only unfinished bundle files; complete files are kept (the
     * user may already have extracted/installed the engine or reused the kit).
     */
    async cleanupBundlePartials(plan) {
        if (plan?.kind !== 'bundle')
            return;
        for (const file of plan.files) {
            try {
                const dest = this.bundleFilePath(plan, file.path);
                const st = await statOrNull(dest);
                if (st !== null && st.size < file.sizeBytes)
                    await rm(dest, { force: true }).catch(() => undefined);
            }
            catch {
                /* never let cleanup hide the task result */
            }
        }
    }
    // ------------------------------------------------------------- persistence
    persist() {
        this.writeChain = this.writeChain
            .catch(() => undefined)
            .then(async () => {
            const tasks = [];
            for (const entry of this.tasks.values()) {
                const task = copyTask(entry.task);
                let plan = entry.plan;
                if (task.status === 'completed') {
                    plan = undefined;
                }
                else if (plan?.kind === 'url') {
                    const expected = task.totalBytes > 0 ? task.totalBytes : plan.expectedSize;
                    plan = { ...plan, ...(expected && expected > 0 ? { expectedSize: expected } : {}) };
                }
                tasks.push({
                    ...task,
                    ...(plan !== undefined ? { plan } : {}),
                    ...(entry.usedSourceIndex !== undefined ? { usedSourceIndex: entry.usedSourceIndex } : {}),
                });
            }
            const payload = { version: 1, tasks };
            await writeJsonAtomic(this.downloadsFile, payload);
        });
        return this.writeChain;
    }
    // --------------------------------------------------------------- scheduling
    nextQueued(lane) {
        for (const entry of this.tasks.values()) {
            if (entry.task.status !== 'queued')
                continue;
            const isBundle = entry.plan?.kind === 'bundle';
            if (lane === 'bundle' ? isBundle : !isBundle)
                return entry;
        }
        return undefined;
    }
    /** Start queued work in each free lane: one model download and one bundle. */
    pump() {
        if (this.disposed)
            return;
        if (this.current === null) {
            const next = this.nextQueued('model');
            if (next !== undefined)
                this.startTask(next, 'model');
        }
        if (this.currentBundle === null) {
            const next = this.nextQueued('bundle');
            if (next !== undefined)
                this.startTask(next, 'bundle');
        }
    }
    startTask(next, lane) {
        const id = next.task.id;
        const run = this.runTask(next)
            .catch(error => {
            this.log?.error?.(`[downloads] 任务 ${id} 未捕获错误：${errorMessage(error)}`);
        })
            .finally(() => {
            this.runs.delete(id);
            if (lane === 'bundle') {
                if (this.currentBundle === run)
                    this.currentBundle = null;
            }
            else if (this.current === run) {
                this.current = null;
            }
            if (!this.disposed)
                this.pump();
        });
        this.runs.set(id, run);
        if (lane === 'bundle')
            this.currentBundle = run;
        else
            this.current = run;
    }
    /** Wait until no task is running or queued (paused/error/completed are idle). */
    async waitForIdle(timeoutMs = 30_000) {
        const started = Date.now();
        for (;;) {
            if (this.current === null && this.currentBundle === null && this.nextQueued('model') === undefined && this.nextQueued('bundle') === undefined)
                return;
            if (Date.now() - started > timeoutMs)
                throw new Error('等待下载任务空闲超时');
            await sleep(10);
        }
    }
    // ------------------------------------------------------------------- public
    /** All tasks (active, paused, failed and completed history), insertion order. */
    list() {
        return [...this.tasks.values()].map(entry => copyTask(entry.task));
    }
    get(id) {
        const entry = this.tasks.get(id);
        return entry === undefined ? undefined : copyTask(entry.task);
    }
    /**
     * Add one download. Repo requests resolve a pinned plan through the
     * catalog first; URL requests are validated and downloaded directly.
     * Duplicate active/paused/failed tasks for the same repo+quant (or URL+sha)
     * are rejected with a readable error; completed history is ignored.
     */
    async enqueue(request) {
        if (this.disposed)
            throw new DownloadError('disposed', '下载管理器已关闭，无法添加下载。');
        await this.init();
        if (request === null || typeof request !== 'object')
            throw new DownloadError('invalid_request', '下载请求无效。');
        if (request.kind === 'repo') {
            if (!isApiCatalogSource(request.source))
                throw new DownloadError('invalid_request', '不支持的模型源。');
            if (typeof request.repoId !== 'string' || !request.repoId.trim())
                throw new DownloadError('invalid_request', '缺少模型仓库 ID。');
            if (typeof request.quant !== 'string' || !request.quant.trim())
                throw new DownloadError('invalid_request', '缺少量化版本。');
            const plan = await this.catalog.downloadPlan({
                source: request.source,
                repoId: request.repoId.trim(),
                quant: request.quant.trim(),
                ...(request.revision ? { revision: request.revision } : {}),
            });
            const sanitized = this.sanitizeRepoPlan(plan);
            const dedupeKey = this.dedupeKeyFor({ kind: 'repo', plan: sanitized });
            this.assertNoDuplicate(dedupeKey, `${sanitized.name} · ${sanitized.quant}`);
            const modelId = this.reserveModelId(slugify(`${sanitized.name} ${sanitized.quant}`));
            const timestamp = nowIso();
            const task = {
                id: randomUUID(),
                modelId,
                name: sanitized.name,
                source: sanitized.source,
                repoId: sanitized.repoId,
                revision: sanitized.revision,
                quant: sanitized.quant,
                totalBytes: sanitized.sizeBytes,
                downloadedBytes: 0,
                status: 'queued',
                phase: '排队中',
                createdAt: timestamp,
                updatedAt: timestamp,
                filesTotal: sanitized.files.length,
                filesDone: 0,
                ...(sanitized.vendor ? { vendor: sanitized.vendor } : {}),
                ...(sanitized.family ? { family: sanitized.family } : {}),
                ...(sanitized.params ? { params: sanitized.params } : {}),
                ...(sanitized.description ? { description: sanitized.description } : {}),
                ...(sanitized.license ? { license: sanitized.license } : {}),
                ...(sanitized.licenseUrl ? { licenseUrl: sanitized.licenseUrl } : {}),
            };
            this.tasks.set(task.id, { task, dedupeKey, plan: { kind: 'repo', plan: sanitized } });
            await this.persist();
            const snapshot = copyTask(task);
            this.pump();
            this.log?.info?.(`[downloads] 加入队列：${task.name} · ${sanitized.quant}（${task.id}）`);
            return snapshot;
        }
        if (request.kind === 'url') {
            const rawUrl = typeof request.url === 'string' ? request.url.trim() : '';
            let parsed;
            try {
                parsed = new URL(rawUrl);
            }
            catch {
                throw new DownloadError('invalid_request', '下载链接格式无效，需要 http(s) 地址。');
            }
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
                throw new DownloadError('invalid_request', '仅支持 http(s) 下载链接。');
            if (parsed.username || parsed.password)
                throw new DownloadError('invalid_request', '下载链接不应包含用户名或密码。');
            let sha;
            if (request.sha256 !== undefined && String(request.sha256).trim() !== '') {
                const candidate = String(request.sha256).trim().toLowerCase();
                if (!isSha256Hex(candidate))
                    throw new DownloadError('invalid_request', 'SHA-256 需为 64 位十六进制字符串。');
                sha = candidate;
            }
            const suppliedName = typeof request.name === 'string' ? request.name.trim() : '';
            const name = (suppliedName || deriveUrlName(parsed.toString())).replace(/\.gguf$/i, '').slice(0, 120) || '远程模型';
            const dedupeKey = this.dedupeKeyFor({ kind: 'url', url: parsed.toString(), fileName: 'model.gguf', name, ...(sha ? { sha256: sha } : {}) });
            this.assertNoDuplicate(dedupeKey, name);
            const modelId = this.reserveModelId(slugify(name));
            const timestamp = nowIso();
            const task = {
                id: randomUUID(),
                modelId,
                name,
                source: 'url',
                totalBytes: 0,
                downloadedBytes: 0,
                status: 'queued',
                phase: '排队中',
                createdAt: timestamp,
                updatedAt: timestamp,
                filesTotal: 1,
                filesDone: 0,
                ...(sha ? { license: undefined } : {}),
            };
            const stored = { kind: 'url', url: parsed.toString(), fileName: 'model.gguf', name, ...(sha ? { sha256: sha } : {}) };
            this.tasks.set(task.id, { task, dedupeKey, plan: stored });
            await this.persist();
            const snapshot = copyTask(task);
            this.pump();
            this.log?.info?.(`[downloads] 加入直链下载：${name}（${task.id}）`);
            return snapshot;
        }
        throw new DownloadError('invalid_request', '不支持的下载类型（仅支持 repo / url）。');
    }
    /** Pause / resume / cancel / retry / dismiss one task. */
    async action(id, action) {
        if (this.disposed)
            throw new DownloadError('disposed', '下载管理器已关闭。');
        await this.init();
        if (typeof id !== 'string' || !id.trim())
            throw new DownloadError('invalid_request', '缺少下载任务 ID。');
        const entry = this.tasks.get(id);
        if (entry === undefined)
            throw new DownloadError('not_found', '下载任务不存在或已被移除。');
        const task = entry.task;
        const label = statusLabel(task.status);
        switch (action) {
            case 'pause': {
                if (!ACTIVE_STATUSES.includes(task.status))
                    throw new DownloadError('invalid_state', `当前状态为“${label}”，无法暂停。`);
                this.abortReasons.set(id, 'pause');
                task.status = 'paused';
                task.phase = '已暂停';
                task.bytesPerSecond = undefined;
                task.etaSeconds = undefined;
                task.updatedAt = nowIso();
                entry.controller?.abort();
                const running = this.runs.get(id);
                if (running !== undefined) {
                    await running.catch(() => undefined);
                }
                else {
                    this.abortReasons.delete(id);
                }
                if (this.tasks.get(id) === entry) {
                    entry.task.status = 'paused';
                    entry.task.phase = '已暂停';
                    entry.task.bytesPerSecond = undefined;
                    entry.task.etaSeconds = undefined;
                }
                await this.persist();
                return { message: '已暂停下载', task: copyTask(entry.task) };
            }
            case 'resume': {
                if (task.status !== 'paused')
                    throw new DownloadError('invalid_state', `只有已暂停的任务可以继续（当前：${label}）。`);
                task.status = 'queued';
                task.phase = '排队中';
                task.error = undefined;
                task.bytesPerSecond = undefined;
                task.etaSeconds = undefined;
                task.updatedAt = nowIso();
                this.abortReasons.delete(id);
                await this.persist();
                const snapshot = copyTask(task);
                this.pump();
                return { message: '已继续下载', task: snapshot };
            }
            case 'retry': {
                if (task.status !== 'error')
                    throw new DownloadError('invalid_state', `只有失败的任务可以重试（当前：${label}）。`);
                task.status = 'queued';
                task.phase = '排队中';
                task.error = undefined;
                task.bytesPerSecond = undefined;
                task.etaSeconds = undefined;
                task.updatedAt = nowIso();
                await this.persist();
                const snapshot = copyTask(task);
                this.pump();
                return { message: '正在重试下载', task: snapshot };
            }
            case 'cancel': {
                if (task.status === 'completed')
                    throw new DownloadError('invalid_state', '已完成的下载不能取消；如需移除记录，请使用 dismiss。');
                const cancelledPlan = entry.plan;
                this.abortReasons.set(id, 'cancel');
                entry.controller?.abort();
                this.tasks.delete(id);
                const running = this.runs.get(id);
                if (running !== undefined)
                    await running.catch(() => undefined);
                await this.cleanupPartial(id);
                await this.cleanupBundlePartials(cancelledPlan);
                this.abortReasons.delete(id);
                await this.persist();
                return { message: '已取消下载并清理临时文件' };
            }
            case 'dismiss': {
                if (task.status !== 'completed' && task.status !== 'error') {
                    throw new DownloadError('invalid_state', '只有已完成或失败的任务可以移除记录；进行中的任务请先取消。');
                }
                this.tasks.delete(id);
                await this.cleanupPartial(id);
                await this.persist();
                return { message: '已移除下载记录' };
            }
            default:
                throw new DownloadError('invalid_request', '不支持的下载操作（仅支持 pause / resume / cancel / retry / dismiss）。');
        }
    }
    /** Stop the worker, park active transfers as paused (persisted), keep queued tasks queued. */
    async dispose() {
        if (this.disposed) {
            await Promise.allSettled([...this.runs.values()]);
            return;
        }
        this.disposed = true;
        for (const entry of this.tasks.values()) {
            if (entry.task.status === 'downloading' || entry.task.status === 'verifying') {
                this.abortReasons.set(entry.task.id, 'dispose');
                entry.controller?.abort();
            }
        }
        await Promise.allSettled([...this.runs.values()]);
        await this.persist().catch(() => undefined);
    }
    // -------------------------------------------------------------- enqueue prep
    sanitizeRepoPlan(plan) {
        if (plan === null || typeof plan !== 'object' || plan.kind !== 'repo') {
            throw new DownloadError('invalid_plan', '无法解析该模型的下载计划，请稍后重试。');
        }
        if (!Array.isArray(plan.files) || plan.files.length === 0)
            throw new DownloadError('invalid_plan', '该量化版本没有可下载的 GGUF 文件。');
        if (!Array.isArray(plan.sources) || plan.sources.length === 0)
            throw new DownloadError('invalid_plan', '该模型缺少有效的下载来源。');
        if (typeof plan.name !== 'string' || !plan.name.trim())
            throw new DownloadError('invalid_plan', '下载计划缺少模型名称。');
        const files = [];
        const seen = new Set();
        let total = 0;
        for (const file of plan.files) {
            if (file === null || typeof file !== 'object' || typeof file.path !== 'string' || !isSafeRelativePath(file.path)) {
                throw new DownloadError('invalid_plan', '下载计划包含不安全的文件路径，已拒绝。');
            }
            const rawRole = file.role;
            if (rawRole !== undefined && rawRole !== 'model' && rawRole !== 'mmproj') {
                throw new DownloadError('invalid_plan', '下载计划包含无效的文件角色，已拒绝。');
            }
            if (!Number.isFinite(file.sizeBytes) || file.sizeBytes <= 0)
                throw new DownloadError('invalid_plan', '下载计划包含无效的文件大小，已拒绝。');
            const rel = normalizeRelativePath(file.path);
            if (seen.has(rel.toLowerCase()))
                throw new DownloadError('invalid_plan', '下载计划包含重复的文件路径，已拒绝。');
            seen.add(rel.toLowerCase());
            total += file.sizeBytes;
            files.push({
                path: rel,
                sizeBytes: file.sizeBytes,
                ...(rawRole === 'model' || rawRole === 'mmproj' ? { role: rawRole } : {}),
                ...(file.sha256 && isSha256Hex(file.sha256) ? { sha256: file.sha256.toLowerCase() } : {}),
            });
        }
        if (!files.some(file => (file.role ?? 'model') === 'model')) {
            throw new DownloadError('invalid_plan', '下载计划缺少主模型文件，已拒绝。');
        }
        const sources = [];
        for (const source of plan.sources) {
            if (source === null || typeof source !== 'object')
                throw new DownloadError('invalid_plan', '下载计划的来源信息无效。');
            if (source.source !== 'huggingface' && source.source !== 'modelscope')
                throw new DownloadError('invalid_plan', '下载计划包含不支持的来源。');
            if (typeof source.repoId !== 'string' || !source.repoId.includes('/') || !isCommitSha(source.revision)) {
                throw new DownloadError('invalid_plan', '下载计划必须锁定到具体的仓库提交哈希。');
            }
            sources.push({ source: source.source, repoId: source.repoId, revision: source.revision.toLowerCase() });
        }
        return {
            kind: 'repo',
            source: plan.source,
            repoId: plan.repoId,
            revision: isCommitSha(plan.revision) ? plan.revision.toLowerCase() : sources[0].revision,
            name: plan.name.trim(),
            ...(plan.vendor ? { vendor: plan.vendor } : {}),
            ...(plan.family ? { family: plan.family } : {}),
            ...(plan.params ? { params: plan.params } : {}),
            ...(plan.description ? { description: plan.description } : {}),
            ...(plan.license ? { license: plan.license } : {}),
            ...(plan.licenseUrl ? { licenseUrl: plan.licenseUrl } : {}),
            ...(plan.pageUrl ? { pageUrl: plan.pageUrl } : {}),
            ...(typeof plan.contextWindow === 'number' && Number.isFinite(plan.contextWindow) ? { contextWindow: plan.contextWindow } : {}),
            quant: plan.quant,
            quantLabel: plan.quantLabel,
            files,
            sizeBytes: total,
            sources,
            ...(plan.note ? { note: plan.note } : {}),
        };
    }
    assertNoDuplicate(dedupeKey, label) {
        for (const existing of this.tasks.values()) {
            if (existing.dedupeKey === dedupeKey && existing.task.status !== 'completed') {
                throw new DownloadError('duplicate', `“${label}”已在下载列表中（${statusLabel(existing.task.status)}）；请先在下载任务中继续、重试或取消该任务。`);
            }
        }
    }
    reserveModelId(base) {
        const taken = new Set([...this.tasks.values()].map(entry => entry.task.modelId));
        let attempt = 0;
        for (;;) {
            const candidate = attempt === 0 ? this.store.suggestId(base) : this.store.suggestId(`${base}-${attempt + 1}`);
            if (!taken.has(candidate))
                return candidate;
            attempt += 1;
            if (attempt > 100)
                return `${base}-${Date.now().toString(36)}`;
        }
    }
    // ------------------------------------------------------------- task worker
    setTaskStatus(entry, status, phase) {
        entry.task.status = status;
        entry.task.phase = phase;
        entry.task.updatedAt = nowIso();
    }
    throwIfAborted(signal) {
        if (signal.aborted)
            throw new AbortedError();
    }
    async runTask(entry) {
        const task = entry.task;
        if (task.status !== 'queued')
            return;
        const plan = entry.plan;
        if (plan === undefined) {
            task.status = 'error';
            task.phase = '下载失败';
            task.error = '下载任务缺少计划数据，无法继续；请取消后重新下载。';
            task.updatedAt = nowIso();
            await this.persist().catch(() => undefined);
            return;
        }
        const controller = new AbortController();
        entry.controller = controller;
        const signal = controller.signal;
        let ctx;
        try {
            this.setTaskStatus(entry, 'downloading', '准备下载…');
            task.error = undefined;
            task.bytesPerSecond = undefined;
            task.etaSeconds = undefined;
            await this.persist();
            const files = this.filesForEntry(entry);
            if (files.length === 0)
                throw new DownloadError('invalid_plan', '下载计划没有文件，无法继续。');
            const expectedTotal = plan.kind === 'repo' ? plan.plan.sizeBytes : task.totalBytes > 0 ? task.totalBytes : 0;
            ctx = {
                entry,
                plan,
                controller,
                signal,
                files,
                expectedTotal,
                lastSampleAt: 0,
                lastSampleBytes: 0,
                lastPersistAt: 0,
                speed: 0,
                usedSourceIndex: entry.usedSourceIndex ?? 0,
            };
            task.filesTotal = files.length;
            task.filesDone = 0;
            task.downloadedBytes = 0;
            task.updatedAt = nowIso();
            for (let i = 0; i < files.length; i += 1) {
                this.throwIfAborted(signal);
                if (!this.tasks.has(task.id))
                    throw new AbortedError();
                task.phase = files.length > 1 ? `下载 ${i + 1}/${files.length}：${path.basename(files[i].path)}` : `下载中：${path.basename(files[i].path)}`;
                task.updatedAt = nowIso();
                this.updateProgress(ctx, i, 0);
                const usedSource = await this.downloadFileToPartial(ctx, i);
                ctx.usedSourceIndex = usedSource;
                entry.usedSourceIndex = usedSource;
                this.applyFileProgress(ctx, i, files[i].sizeBytes);
                await this.persist().catch(() => undefined);
            }
            this.throwIfAborted(signal);
            if (!this.tasks.has(task.id))
                throw new AbortedError();
            const { hashes, verified } = await this.verifyFiles(ctx);
            this.throwIfAborted(signal);
            if (!this.tasks.has(task.id))
                throw new AbortedError();
            // Asset bundles are downloaded and verified in place beside the model
            // store. They are not registered as an InstalledModel and never toggle
            // the local-models provider.
            if (plan.kind === 'bundle') {
                task.status = 'completed';
                task.phase = '已完成';
                task.error = undefined;
                task.totalBytes = files.reduce((sum, file) => sum + file.sizeBytes, 0);
                task.downloadedBytes = task.totalBytes;
                task.filesDone = task.filesTotal;
                task.bytesPerSecond = undefined;
                task.etaSeconds = undefined;
                task.updatedAt = nowIso();
                entry.plan = undefined;
                await this.persist().catch(() => undefined);
                await this.cleanupPartial(task.id);
                this.log?.info?.(`[downloads] 附加套件已下载并校验完成：${task.name}（${plan.bundleId}）`);
                return;
            }
            task.phase = '正在安装…';
            task.updatedAt = nowIso();
            await this.persist().catch(() => undefined);
            const installed = await this.installFiles(ctx, hashes, verified);
            const actualRevision = plan.kind === 'repo' ? (plan.plan.sources[ctx.usedSourceIndex]?.revision ?? plan.plan.revision) : undefined;
            if (actualRevision)
                task.revision = actualRevision;
            if (plan.kind === 'repo') {
                task.repoId = plan.plan.repoId;
                task.quant = plan.plan.quant;
            }
            task.status = 'completed';
            task.phase = '已完成';
            task.error = undefined;
            task.totalBytes = task.totalBytes > 0 ? task.totalBytes : installed.sizeBytes;
            task.downloadedBytes = task.totalBytes;
            task.filesDone = task.filesTotal;
            task.bytesPerSecond = undefined;
            task.etaSeconds = undefined;
            task.updatedAt = nowIso();
            entry.plan = undefined;
            await this.persist().catch(() => undefined);
            await this.cleanupPartial(task.id);
            try {
                await this.onModelsChanged?.();
            }
            catch (error) {
                this.log?.warn?.(`[downloads] onModelsChanged 回调失败：${errorMessage(error)}`);
            }
            this.log?.info?.(`[downloads] 已完成并安装：${installed.name}（${installed.id}）`);
        }
        catch (error) {
            const reason = this.abortReasons.get(task.id);
            const aborted = signal.aborted || error instanceof AbortedError || (error instanceof Error && error.name === 'AbortError');
            if (reason === 'cancel' || !this.tasks.has(task.id)) {
                // Cancelled/dismissed while running: never resurrect the task.
                await this.cleanupPartial(task.id);
                return;
            }
            if (reason === 'pause' || reason === 'dispose' || aborted) {
                if (this.tasks.has(task.id)) {
                    task.status = 'paused';
                    task.phase = reason === 'dispose' ? '已暂停（应用退出）' : '已暂停';
                    task.error = undefined;
                    task.bytesPerSecond = undefined;
                    task.etaSeconds = undefined;
                    task.updatedAt = nowIso();
                    await this.persist().catch(() => undefined);
                    this.log?.info?.(`[downloads] 已暂停：${task.name}`);
                }
                return;
            }
            const message = error instanceof DownloadError ? error.message : `下载失败：${errorMessage(error)}`;
            task.status = 'error';
            task.phase = '下载失败';
            task.error = message;
            task.bytesPerSecond = undefined;
            task.etaSeconds = undefined;
            task.updatedAt = nowIso();
            await this.persist().catch(() => undefined);
            this.log?.warn?.(`[downloads] ${task.name}：${message}`);
        }
        finally {
            entry.controller = undefined;
            this.abortReasons.delete(task.id);
        }
    }
    updateProgress(ctx, fileIndex, bytesInCurrent) {
        const task = ctx.entry.task;
        let base = 0;
        for (let j = 0; j < fileIndex && j < ctx.files.length; j += 1)
            base += ctx.files[j].sizeBytes;
        const bytes = base + Math.max(0, bytesInCurrent);
        const total = ctx.expectedTotal > 0 ? ctx.expectedTotal : Math.max(task.totalBytes, bytes);
        if (total > 0)
            task.totalBytes = total;
        task.downloadedBytes = Math.max(0, bytes);
        task.filesDone = Math.min(task.filesTotal, fileIndex);
        const now = Date.now();
        if (ctx.lastSampleAt === 0) {
            ctx.lastSampleAt = now;
            ctx.lastSampleBytes = bytes;
            ctx.lastPersistAt = now;
        }
        const dt = now - ctx.lastSampleAt;
        if (dt >= PROGRESS_SAMPLE_MS) {
            const instant = Math.max(0, ((bytes - ctx.lastSampleBytes) * 1000) / dt);
            ctx.speed = ctx.speed > 0 ? ctx.speed * 0.6 + instant * 0.4 : instant;
            ctx.lastSampleAt = now;
            ctx.lastSampleBytes = bytes;
            task.bytesPerSecond = Math.round(ctx.speed);
            const remaining = total - bytes;
            task.etaSeconds = ctx.speed > 0 && remaining > 0 ? Math.ceil(remaining / ctx.speed) : remaining <= 0 && total > 0 ? 0 : undefined;
        }
        task.updatedAt = new Date(now).toISOString();
        if (now - ctx.lastPersistAt >= PERSIST_INTERVAL_MS) {
            ctx.lastPersistAt = now;
            void this.persist().catch(() => undefined);
        }
    }
    applyFileProgress(ctx, fileIndex, size) {
        if (fileIndex < ctx.files.length)
            ctx.files[fileIndex].sizeBytes = size;
        this.updateProgress(ctx, fileIndex + 1, 0);
    }
    /**
     * Download one file into its partial path, trying pinned sources in order.
     * Returns the index of the source that completed the file.
     */
    async downloadFileToPartial(ctx, fileIndex) {
        const { entry, plan, signal } = ctx;
        const task = entry.task;
        const file = ctx.files[fileIndex];
        const partial = this.downloadPathFor(entry, fileIndex);
        await mkdir(path.dirname(partial), { recursive: true });
        const sourceCount = plan.kind === 'repo' ? plan.plan.sources.length : 1;
        let lastError;
        let lastTransient = false;
        for (let sourceIndex = 0; sourceIndex < sourceCount; sourceIndex += 1) {
            const attempts = sourceIndex === sourceCount - 1 ? this.maxAttempts : 1;
            for (let attempt = 1; attempt <= attempts; attempt += 1) {
                this.throwIfAborted(signal);
                try {
                    await this.fetchAttempt(ctx, fileIndex, sourceIndex, partial);
                    entry.usedSourceIndex = sourceIndex;
                    return sourceIndex;
                }
                catch (error) {
                    if (signal.aborted || error instanceof AbortedError)
                        throw new AbortedError();
                    if (error instanceof DownloadError)
                        throw error;
                    lastError = error instanceof Error ? error : new Error(String(error));
                    lastTransient = error instanceof TransientDownloadError || !(error instanceof SourceDownloadError);
                    const code = error.code;
                    if (typeof code === 'string' && ['ENOSPC', 'EACCES', 'EPERM', 'EROFS'].includes(code)) {
                        throw new DownloadError('storage', `写入模型文件失败（${code}）：请检查磁盘空间与数据目录权限。`);
                    }
                    if (lastTransient && attempt < attempts) {
                        await sleep(Math.min(1000, 150 * attempt));
                        continue;
                    }
                    if (sourceIndex + 1 < sourceCount) {
                        this.log?.warn?.(`[downloads] ${task.name} 来源 ${sourceIndex + 1} 失败（${lastError.message}），尝试备用源。`);
                        break;
                    }
                    if (lastTransient) {
                        throw new DownloadError('network', `网络连接中断或源站无响应（重试 ${attempt - 1} 次后仍失败）。已保留已下载进度，可稍后重试继续。`);
                    }
                    throw new DownloadError('download_failed', `下载失败：${lastError.message}`);
                }
            }
        }
        throw new DownloadError('download_failed', `所有下载来源均失败：${lastError?.message ?? '未知错误'}`);
    }
    /**
     * One HTTP attempt for one file: Range resume, manual redirect following
     * with per-hop auth, and streaming into the partial file.
     */
    async fetchAttempt(ctx, fileIndex, sourceIndex, partial) {
        const { entry, plan, signal } = ctx;
        const task = entry.task;
        const file = ctx.files[fileIndex];
        let originUrl;
        let authHeaders = {};
        if (plan.kind === 'repo') {
            const request = this.catalog.resolveFileRequest(plan.plan, { path: file.path, sizeBytes: file.sizeBytes, role: file.role, ...(file.sha256 ? { sha256: file.sha256 } : {}) }, sourceIndex);
            originUrl = request.url;
            authHeaders = request.headers;
        }
        else if (plan.kind === 'bundle') {
            originUrl = plan.files[fileIndex].url;
        }
        else {
            originUrl = plan.url;
        }
        let expected = file.sizeBytes > 0 ? file.sizeBytes : 0;
        let offset = (await statOrNull(partial))?.size ?? 0;
        if (expected > 0 && offset > expected) {
            await rm(partial, { force: true }).catch(() => undefined);
            offset = 0;
        }
        this.updateProgress(ctx, fileIndex, offset);
        if (expected > 0 && offset === expected)
            return;
        const controller = new AbortController();
        const onOuterAbort = () => controller.abort();
        signal.addEventListener('abort', onOuterAbort, { once: true });
        if (signal.aborted)
            controller.abort();
        let idleTimer;
        const arm = (ms) => {
            if (idleTimer !== undefined)
                clearTimeout(idleTimer);
            idleTimer = setTimeout(() => controller.abort(), ms);
        };
        let currentUrl = originUrl;
        let redirects = 0;
        try {
            for (;;) {
                this.throwIfAborted(signal);
                arm(this.connectTimeoutMs);
                let sameOrigin = false;
                try {
                    sameOrigin = new URL(currentUrl).origin === new URL(originUrl).origin;
                }
                catch {
                    sameOrigin = false;
                }
                const headers = {
                    'User-Agent': DEFAULT_USER_AGENT,
                    Accept: 'application/octet-stream',
                    'Accept-Encoding': 'identity',
                    ...(sameOrigin ? authHeaders : {}),
                    ...(offset > 0 ? { Range: `bytes=${offset}-` } : {}),
                };
                let response;
                try {
                    response = await this.fetchImpl(currentUrl, { method: 'GET', headers, redirect: 'manual', signal: controller.signal });
                }
                catch (error) {
                    if (signal.aborted)
                        throw new AbortedError();
                    if (controller.signal.aborted)
                        throw new TransientDownloadError('连接源站超时');
                    throw new TransientDownloadError(`网络请求失败：${errorMessage(error)}`);
                }
                if (isRedirectStatus(response.status)) {
                    const location = response.headers.get('location');
                    await response.body?.cancel().catch(() => undefined);
                    redirects += 1;
                    if (!location || redirects > MAX_REDIRECTS)
                        throw new SourceDownloadError(response.status, '下载地址重定向异常（缺少 Location 或次数过多）。');
                    try {
                        currentUrl = new URL(location, currentUrl).toString();
                    }
                    catch {
                        throw new SourceDownloadError(response.status, '模型源返回了无效的重定向地址。');
                    }
                    continue;
                }
                if (response.status === 416) {
                    await response.body?.cancel().catch(() => undefined);
                    if (expected > 0 && offset >= expected) {
                        this.applyFileProgress(ctx, fileIndex, expected);
                        return;
                    }
                    await rm(partial, { force: true }).catch(() => undefined);
                    offset = 0;
                    continue;
                }
                if (response.status === 429 || response.status >= 500) {
                    await response.body?.cancel().catch(() => undefined);
                    throw new TransientDownloadError(`模型源暂时不可用（HTTP ${response.status}）`);
                }
                if (response.status !== 200 && response.status !== 206) {
                    await response.body?.cancel().catch(() => undefined);
                    throw new SourceDownloadError(response.status, `模型源返回 HTTP ${response.status}`);
                }
                const lengthHeader = response.headers.get('content-length');
                const contentLength = lengthHeader !== null && /^\d+$/.test(lengthHeader.trim()) ? Number(lengthHeader.trim()) : undefined;
                if (response.status === 200) {
                    if (offset > 0) {
                        // Server ignored Range: restart this file from zero without losing the task.
                        offset = 0;
                        await truncate(partial, 0).catch(async () => {
                            await rm(partial, { force: true }).catch(() => undefined);
                        });
                        this.updateProgress(ctx, fileIndex, 0);
                    }
                    if (contentLength !== undefined) {
                        if (expected > 0 && contentLength !== expected) {
                            await response.body?.cancel().catch(() => undefined);
                            throw new SourceDownloadError(response.status, `文件大小与锁定元数据不一致（期望 ${expected} 字节，源站返回 ${contentLength} 字节）。`);
                        }
                        if (expected === 0) {
                            expected = contentLength;
                            file.sizeBytes = expected;
                            task.totalBytes = expected;
                            ctx.expectedTotal = expected;
                        }
                    }
                }
                else {
                    const range = parseContentRange(response.headers.get('content-range'));
                    if (range === undefined) {
                        await response.body?.cancel().catch(() => undefined);
                        throw new SourceDownloadError(206, '源站返回的 206 响应缺少有效的 Content-Range。');
                    }
                    if (range.start !== offset || range.end < range.start || range.end >= range.total) {
                        await response.body?.cancel().catch(() => undefined);
                        // The partial file does not match what the server offers: start over.
                        if (range.start !== offset) {
                            await rm(partial, { force: true }).catch(() => undefined);
                            offset = 0;
                            this.updateProgress(ctx, fileIndex, 0);
                            continue;
                        }
                        throw new SourceDownloadError(206, '源站返回的 Content-Range 与请求范围不匹配。');
                    }
                    if (expected > 0 && range.total !== expected) {
                        await response.body?.cancel().catch(() => undefined);
                        throw new SourceDownloadError(206, `文件大小与锁定元数据不一致（期望 ${expected} 字节，源站返回 ${range.total} 字节）。`);
                    }
                    if (expected === 0) {
                        expected = range.total;
                        file.sizeBytes = expected;
                        task.totalBytes = expected;
                        ctx.expectedTotal = expected;
                    }
                }
                if (!response.body)
                    throw new TransientDownloadError('源站响应没有正文。');
                arm(this.idleTimeoutMs);
                let handle;
                try {
                    handle = await open(partial, offset === 0 ? 'w' : 'r+', 0o600);
                }
                catch (error) {
                    await response.body.cancel().catch(() => undefined);
                    const code = error.code;
                    throw new DownloadError('storage', `无法写入临时文件（${code ?? '未知错误'}）：请检查数据目录权限与磁盘空间。`);
                }
                let position = offset;
                const reader = response.body.getReader();
                let completedNormally = false;
                try {
                    for (;;) {
                        const { done, value } = await reader.read();
                        if (signal.aborted)
                            throw new AbortedError();
                        if (done) {
                            completedNormally = true;
                            break;
                        }
                        if (value !== undefined && value.byteLength > 0) {
                            arm(this.idleTimeoutMs);
                            await handle.write(value, 0, value.byteLength, position);
                            position += value.byteLength;
                            if (position > expected && expected > 0) {
                                throw new SourceDownloadError(undefined, `下载数据超出预期大小（${position} > ${expected} 字节）。`);
                            }
                            this.updateProgress(ctx, fileIndex, position);
                        }
                    }
                }
                catch (error) {
                    if (signal.aborted || error instanceof AbortedError)
                        throw new AbortedError();
                    if (error instanceof TransientDownloadError || error instanceof SourceDownloadError || error instanceof DownloadError)
                        throw error;
                    if (controller.signal.aborted)
                        throw new TransientDownloadError('下载连接空闲超时');
                    const code = error.code;
                    if (typeof code === 'string' && ['ENOSPC', 'EACCES', 'EPERM', 'EROFS'].includes(code))
                        throw error;
                    throw new TransientDownloadError(`读取下载数据失败：${errorMessage(error)}`);
                }
                finally {
                    try {
                        reader.releaseLock();
                    }
                    catch {
                        /* ignore */
                    }
                    await handle.close().catch(() => undefined);
                }
                if (!completedNormally)
                    throw new TransientDownloadError('下载流意外结束。');
                if (expected === 0) {
                    // No Content-Length/Content-Range was given: the bytes written are the size.
                    expected = position;
                    file.sizeBytes = expected;
                    task.totalBytes = expected;
                    ctx.expectedTotal = expected;
                }
                if (position < expected)
                    throw new TransientDownloadError(`连接提前结束（已收到 ${position}/${expected} 字节）。`);
                if (position > expected)
                    throw new SourceDownloadError(undefined, `下载数据超出预期大小（${position} > ${expected} 字节）。`);
                this.applyFileProgress(ctx, fileIndex, expected);
                return;
            }
        }
        finally {
            if (idleTimer !== undefined)
                clearTimeout(idleTimer);
            signal.removeEventListener('abort', onOuterAbort);
        }
    }
    // -------------------------------------------------------------- verification
    async verifyFiles(ctx) {
        const { entry, signal } = ctx;
        const task = entry.task;
        this.setTaskStatus(entry, 'verifying', '校验文件大小与 SHA-256…');
        task.bytesPerSecond = undefined;
        task.etaSeconds = undefined;
        await this.persist().catch(() => undefined);
        const hashes = [];
        let allHaveSha = true;
        let checkedModelMagic = false;
        for (let i = 0; i < ctx.files.length; i += 1) {
            this.throwIfAborted(signal);
            if (!this.tasks.has(task.id))
                throw new AbortedError();
            const file = ctx.files[i];
            const partial = this.downloadPathFor(entry, i);
            task.phase = ctx.files.length > 1 ? `校验 ${i + 1}/${ctx.files.length}：${path.basename(file.path)}` : `校验：${path.basename(file.path)}`;
            task.updatedAt = nowIso();
            const st = await statOrNull(partial);
            if (st === null)
                throw new DownloadError('verification_failed', '校验失败：临时文件缺失，请重试下载。');
            const expectedSize = file.sizeBytes > 0 ? file.sizeBytes : ctx.plan.kind === 'url' ? task.totalBytes : 0;
            if (expectedSize > 0 && st.size !== expectedSize) {
                await rm(partial, { force: true }).catch(() => undefined);
                throw new DownloadError('verification_failed', `文件大小校验失败（期望 ${expectedSize} 字节，实际 ${st.size} 字节）；已移除损坏文件，可重试重新下载。`);
            }
            // Every projector and the first primary model file must carry the GGUF
            // magic; later shards of a split model keep the legacy check-once rule.
            // Bundles carry tar.gz installers and raw MTP/engine assets as well as
            // GGUF files; their SHA-256 pins are the integrity gate, not GGUF magic.
            const needsMagicCheck = ctx.plan.kind !== 'bundle' && (file.role === 'mmproj' || (!checkedModelMagic && file.role === 'model'));
            if (needsMagicCheck) {
                const magic = await readMagic(partial);
                if (magic !== 'GGUF') {
                    await rm(partial, { force: true }).catch(() => undefined);
                    throw new DownloadError('verification_failed', file.role === 'mmproj'
                        ? '下载的视觉投影文件（mmproj）不是有效的 GGUF（文件头不是 GGUF）；已移除，可重试或检查来源。'
                        : '下载的文件不是有效的 GGUF 模型（文件头不是 GGUF）；已移除，可重试或检查链接。');
                }
            }
            if (file.role === 'model')
                checkedModelMagic = true;
            let hash;
            try {
                hash = await hashFile(partial, signal);
            }
            catch (error) {
                if (signal.aborted || error instanceof AbortedError)
                    throw new AbortedError();
                const code = error.code;
                throw new DownloadError('verification_failed', `读取文件以校验 SHA-256 失败（${code ?? errorMessage(error)}）；请重试。`);
            }
            hashes.push(hash);
            if (file.sha256 !== undefined) {
                if (hash.toLowerCase() !== file.sha256.toLowerCase()) {
                    await rm(partial, { force: true }).catch(() => undefined);
                    throw new DownloadError('verification_failed', `SHA-256 校验失败：文件内容与锁定元数据不一致（期望 ${file.sha256.slice(0, 12)}…，实际 ${hash.slice(0, 12)}…）。已移除损坏文件，可重试重新下载。`);
                }
            }
            else {
                allHaveSha = false;
            }
            task.filesDone = i + 1;
            task.updatedAt = nowIso();
            await this.persist().catch(() => undefined);
        }
        return { hashes, verified: allHaveSha };
    }
    // ----------------------------------------------------------------- install
    async installFiles(ctx, hashes, verified) {
        const { entry, plan } = ctx;
        const task = entry.task;
        const modelId = task.modelId;
        if (!/^[a-z0-9][a-z0-9-]*$/.test(modelId))
            throw new DownloadError('install_failed', '模型 ID 不合法，无法安装。');
        const modelsRoot = path.resolve(this.store.modelsDir);
        const finalDir = path.resolve(modelsRoot, modelId);
        if (path.dirname(finalDir) !== modelsRoot)
            throw new DownloadError('install_failed', '目标模型目录越界，已拒绝安装。');
        await mkdir(modelsRoot, { recursive: true });
        if (existsSync(finalDir))
            throw new DownloadError('install_failed', `目标模型目录已存在（${modelId}）；为避免覆盖，请重试或更换模型 ID。`);
        try {
            await mkdir(finalDir, { recursive: false });
        }
        catch (error) {
            const code = error.code;
            if (code === 'EEXIST')
                throw new DownloadError('install_failed', `目标模型目录已存在（${modelId}）；为避免覆盖，请重试或先移除旧模型。`);
            throw new DownloadError('install_failed', `无法创建模型目录（${code ?? errorMessage(error)}）。`);
        }
        try {
            const installedFiles = [];
            let totalSize = 0;
            for (let i = 0; i < ctx.files.length; i += 1) {
                const file = ctx.files[i];
                const role = file.role === 'mmproj' ? 'mmproj' : 'model';
                const relative = normalizeRelativePath(file.path);
                const source = this.partPath(task.id, i);
                const destination = path.resolve(finalDir, relative);
                const relCheck = path.relative(finalDir, destination);
                if (relCheck === '' || relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
                    throw new DownloadError('install_failed', '文件路径越界，已拒绝安装。');
                }
                await mkdir(path.dirname(destination), { recursive: true });
                try {
                    await rename(source, destination);
                }
                catch (error) {
                    if (error.code === 'EXDEV') {
                        await copyFile(source, destination);
                        await rm(source, { force: true });
                    }
                    else {
                        throw error;
                    }
                }
                const st = await stat(destination);
                totalSize += st.size;
                const hash = hashes[i];
                installedFiles.push({
                    role,
                    path: destination,
                    relativePath: relative,
                    sizeBytes: st.size,
                    ...(hash ? { sha256: hash } : {}),
                });
            }
            if (installedFiles.length === 0)
                throw new DownloadError('install_failed', '没有可安装的模型文件。');
            // The loadable primary model is the first `role:'model'` entry, never a
            // projector that happened to be listed first.
            const primary = installedFiles.find(file => file.role === 'model');
            if (primary === undefined)
                throw new DownloadError('install_failed', '下载计划缺少主模型文件，无法安装。');
            const inputModalities = installedFiles.some(file => file.role === 'mmproj')
                ? ['text', 'image']
                : ['text'];
            const meta = plan.kind === 'repo' ? plan.plan : undefined;
            const actualRevision = meta ? meta.sources[ctx.usedSourceIndex]?.revision ?? meta.revision : undefined;
            const source = meta ? meta.source : 'url';
            const now = nowIso();
            const installed = this.store.prepare({
                id: modelId,
                name: meta?.name ?? task.name,
                ...(meta?.description ? { description: meta.description } : {}),
                source,
                ...(meta?.repoId ? { repoId: meta.repoId } : {}),
                ...(actualRevision ? { revision: actualRevision } : {}),
                ...(meta?.quant ? { quant: meta.quant } : {}),
                ...(meta?.vendor ? { vendor: meta.vendor } : {}),
                ...(meta?.family ? { family: meta.family } : {}),
                ...(meta?.params ? { params: meta.params } : {}),
                ...(meta?.license ? { license: meta.license } : {}),
                ...(meta?.licenseUrl ? { licenseUrl: meta.licenseUrl } : {}),
                ...(meta?.pageUrl ? { pageUrl: meta.pageUrl } : {}),
                files: installedFiles,
                primaryFile: primary.path,
                inputModalities,
                contextWindow: meta?.contextWindow ?? this.config.contextWindow,
                maxTokens: this.config.maxTokens,
                mode: this.config.defaultMode,
                installedAt: now,
                sizeBytes: totalSize,
                managed: true,
                verified,
            });
            const added = await this.store.add(installed);
            return added;
        }
        catch (error) {
            await rm(finalDir, { recursive: true, force: true }).catch(() => undefined);
            if (error instanceof DownloadError)
                throw error;
            throw new DownloadError('install_failed', `安装模型文件失败：${errorMessage(error)}`);
        }
    }
}
