/**
 * Wire and persistence contracts shared by the Host plugin and the Web client.
 * Keep this file dependency-free so both build targets can import it.
 */
/** A source that can be searched from the discovery view. */
export type CatalogSource = 'curated' | 'huggingface' | 'modelscope';
/** Where an installed model came from. */
export type ModelOrigin = CatalogSource | 'url' | 'local';
/**
 * How a repository publisher relates to the original model vendor.
 * `official` is reserved for the model vendor's own account; everything else
 * (community quantizers, labs, individual uploads, unrecognized vendors) is
 * `community`.
 */
export type PublisherKind = 'official' | 'community';
/**
 * `light` sends only a short persona and plain chat history. `standard`
 * forwards the host prompt and tool definitions for agent-style use.
 */
export type ModelMode = 'light' | 'standard';
/** Request modalities one model route accepts. Local models are always text-capable. */
export type ModelInputModality = 'text' | 'image';
/** Thinking effort levels exposed for local models that support reasoning. */
export type ReasoningLevel = 'off' | 'low' | 'medium' | 'high';
/** One installed file. Paths are absolute on the Host, never sent to a model. */
export interface InstalledFile {
    role: 'model' | 'mmproj';
    path: string;
    relativePath?: string;
    sizeBytes: number;
    sha256?: string;
}
/** One model known to the Host adapter. Persisted in models.json. */
export interface InstalledModel {
    id: string;
    name: string;
    description?: string;
    /** User-defined collection shown as a badge in the native model selector. */
    category?: string;
    /** False hides the model from the native model selector only; it stays installed. */
    showInSelector?: boolean;
    /** Default thinking effort when the caller does not choose one. */
    reasoningDefault?: ReasoningLevel;
    source: ModelOrigin;
    repoId?: string;
    revision?: string;
    quant?: string;
    vendor?: string;
    family?: string;
    params?: string;
    /** Advertised capabilities. `['text', 'image']` means a paired `mmproj` was loaded. */
    inputModalities?: ModelInputModality[];
    license?: string;
    licenseUrl?: string;
    pageUrl?: string;
    files: InstalledFile[];
    primaryFile: string;
    contextWindow: number;
    maxTokens: number;
    mode: ModelMode;
    sizeBytes: number;
    /** True when the model lives in our managed models directory. */
    managed: boolean;
    verified: boolean;
    installedAt: string;
}
/** Runtime state for one installed model. */
export type RuntimeModelStatus = 'unloaded' | 'loading' | 'loaded' | 'sleeping' | 'error' | 'missing';
/** Installed model plus the runtime facts computed for the management page. */
export interface InstalledModelView extends InstalledModel {
    runtimeStatus: RuntimeModelStatus;
    runtimeMessage?: string;
    /**
     * Repository provenance derived for display from `source`, `repoId` and
     * (for curated entries) `vendor`; not persisted to models.json. Local and
     * URL imports carry none.
     */
    publisher?: string;
    modelVendor?: string;
    publisherKind?: PublisherKind;
}
/** Current state of the managed llama-server runtime. */
export interface RuntimeInfo {
    available: boolean;
    ready: boolean;
    source?: 'configured' | 'dsh-tools' | 'path' | 'installed' | 'none';
    executablePath?: string;
    version?: string;
    build?: string;
    platform: string;
    arch: string;
    message?: string;
    installSupported?: boolean;
    installInProgress?: boolean;
    installProgress?: number;
    installError?: string;
}
/** Small hardware summary used for fit hints and the settings header. */
export interface HardwareInfo {
    platform: string;
    arch: string;
    totalMemoryBytes: number;
    freeMemoryBytes: number;
    cpu?: string;
    gpuName?: string;
    vramBytes?: number;
}
/** A model returned by a catalog search. */
export interface CatalogModel {
    source: CatalogSource;
    repoId: string;
    name: string;
    /**
     * Repository uploader (the UI's "发布者 / Publisher"). For online results
     * this is the account that owns the repository; for curated entries it is
     * the owner segment of `repoId`.
     */
    publisher?: string;
    /**
     * Original model vendor/brand when identifiable (e.g. `Qwen`, `DeepSeek`).
     * Distinct from {@link publisher}: a community upload of a Qwen model has
     * `modelVendor: 'Qwen'` but `publisherKind: 'community'`.
     */
    modelVendor?: string;
    /**
     * `official` only when the publisher is the original model vendor's
     * official account; otherwise `community`. Omitted on legacy payloads.
     */
    publisherKind?: PublisherKind;
    /**
     * Legacy field kept for wire compatibility. Curated entries historically
     * carried the model brand here while online hits carried the uploader; new
     * UI must use `publisher` / `modelVendor` instead.
     */
    vendor?: string;
    family?: string;
    description?: string;
    downloads?: number;
    likes?: number;
    license?: string;
    licenseUrl?: string;
    gated?: boolean;
    params?: string;
    /** Known capabilities from the search detail or upstream task; omitted when unknown. */
    inputModalities?: ModelInputModality[];
    sizeBytes?: number;
    /**
     * What `sizeBytes` measures: `model` is one model variant (curated entries
     * use the recommended quantization); `repo` is the whole-repository
     * aggregate reported by online search/detail (all quantizations and files),
     * which must never be used as the size of a single loadable variant.
     * Omitted is treated as `model` for older/curated payloads.
     */
    sizeScope?: 'model' | 'repo';
    updatedAt?: string;
    tags?: string[];
    revision?: string;
    curated?: boolean;
}
/** One page of discovery results. */
export interface SearchResult {
    source: CatalogSource;
    items: CatalogModel[];
    page: number;
    hasMore: boolean;
    note?: string;
}
/** A file inside a selectable quantization. */
export interface CatalogFile {
    path: string;
    sizeBytes: number;
    sha256?: string;
    /**
     * Download role. Omitted means `model`; `mmproj` marks a vision projector that
     * is installed with the same model and passed to llama-server.
     */
    role?: 'model' | 'mmproj';
}
/** One selectable download variant, e.g. Q4_K_M. */
export interface QuantVariant {
    id: string;
    label: string;
    files: CatalogFile[];
    sizeBytes: number;
    note?: string;
    recommended?: boolean;
}
/** Full detail for one candidate repository. */
export interface RepoDetail {
    model: CatalogModel;
    revision?: string;
    variants: QuantVariant[];
    pageUrl?: string;
    note?: string;
}
/** Search request body. */
export interface SearchRequest {
    source: CatalogSource;
    query?: string;
    /** Publisher filter (legacy wire name; matched against repository owner). */
    vendor?: string;
    page?: number;
    limit?: number;
}
/** Detail request body. */
export interface DetailRequest {
    source: CatalogSource;
    repoId: string;
    revision?: string;
}
/**
 * Start a download from a catalog entry or a direct GGUF URL. The Host
 * resolves repository files itself so the browser never supplies arbitrary
 * paths or made-up checksums.
 */
export type DownloadRequest = {
    kind: 'repo';
    source: CatalogSource;
    repoId: string;
    quant: string;
    revision?: string;
} | {
    kind: 'url';
    url: string;
    name?: string;
    sha256?: string;
};
/** Lifecycle of a download task. */
export type DownloadStatus = 'queued' | 'downloading' | 'verifying' | 'paused' | 'error' | 'completed';
/** One in-memory + persisted download job. */
export interface DownloadTask {
    id: string;
    modelId: string;
    name: string;
    source: ModelOrigin;
    repoId?: string;
    revision?: string;
    quant?: string;
    totalBytes: number;
    downloadedBytes: number;
    status: DownloadStatus;
    phase?: string;
    error?: string;
    createdAt: string;
    updatedAt: string;
    bytesPerSecond?: number;
    etaSeconds?: number;
    filesTotal: number;
    filesDone: number;
    vendor?: string;
    family?: string;
    params?: string;
    description?: string;
    license?: string;
    licenseUrl?: string;
}
/** Actions accepted for a download task. */
export type DownloadAction = 'pause' | 'resume' | 'cancel' | 'retry' | 'dismiss';
/** Request for one download-task action. */
export interface DownloadActionRequest {
    id: string;
    action: DownloadAction;
}
/** Actions accepted for an installed model. */
export type ModelAction = 'start' | 'stop' | 'delete' | 'setMode';
/** Request for an installed-model action. */
export interface ModelActionRequest {
    id: string;
    action: ModelAction;
    mode?: ModelMode;
}
/** Edit the display metadata of one installed model. Omitted fields stay unchanged. */
export interface ModelUpdateRequest {
    id: string;
    name?: string;
    /** Empty string or null moves the model back to the uncategorized group. */
    category?: string | null;
    showInSelector?: boolean;
    reasoningDefault?: ReasoningLevel;
}
/** Add, rename or remove one user-defined category. */
export type CategoryActionRequest = {
    action: 'create';
    name: string;
} | {
    action: 'rename';
    from: string;
    to: string;
} | {
    action: 'delete';
    name: string;
};
/** Import an existing `.gguf` file without copying its bytes. */
export interface ImportRequest {
    path: string;
    /** Optional absolute path to a GGUF `mmproj` vision projector paired with `path`. */
    mmprojPath?: string;
    name?: string;
    contextWindow?: number;
    maxTokens?: number;
    mode?: ModelMode;
}
/** Request for a runtime management action. */
export interface RuntimeActionRequest {
    action: 'detect' | 'install';
}
/** Snapshot consumed by the settings page. */
export interface LocalModelsState {
    version: string;
    provider: string;
    providerName: string;
    dataDir: string;
    runtime: RuntimeInfo;
    hardware: HardwareInfo;
    /** User-defined categories in display order. */
    categories: string[];
    models: InstalledModelView[];
    downloads: DownloadTask[];
}
/** Standard JSON error body for every management API route. */
export interface ApiErrorBody {
    ok: false;
    error: {
        code: string;
        message: string;
    };
}
/** Standard success body for every management API route. */
export interface ApiOk<T = Record<string, unknown>> {
    ok: true;
    data: T;
}
/** Download start response. */
export interface StartDownloadResult {
    task: DownloadTask;
}
/** Import response. */
export interface ImportResult {
    model: InstalledModelView;
}
/** Action response. */
export interface ActionResult {
    message?: string;
    model?: InstalledModelView;
    task?: DownloadTask;
}
/** Endpoint handed to the adapter after ensuring one model is loaded. */
export interface RuntimeEndpoint {
    baseUrl: string;
    apiKey: string;
}
/** Runtime state map entry. */
export interface RuntimeStateEntry {
    state: RuntimeModelStatus;
    message?: string;
}
/** Normalized error for transport-safe API responses. */
export interface ApiError extends Error {
    code?: string;
    status?: number;
}
