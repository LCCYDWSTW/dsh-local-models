import type { ActionResult, DownloadAction, DownloadRequest, DownloadTask } from '../shared/contracts.js';
import type { CatalogService } from './catalog.js';
import type { ResolvedConfig } from './config.js';
import type { Logger } from './runtime-contract.js';
import { ModelStore } from './store.js';
export interface DownloadManagerOptions {
    store: ModelStore;
    catalog: CatalogService;
    config: ResolvedConfig;
    log?: Logger;
    onModelsChanged?: () => void | Promise<void>;
    /** fetch implementation (tests); defaults to global fetch. */
    fetch?: typeof fetch;
    /** Extra attempts per file on the last source (tests / tuning). */
    maxAttempts?: number;
    /** Time allowed to receive response headers. Default 15s. */
    connectTimeoutMs?: number;
    /** Time allowed with no body bytes before a read is considered stalled. Default 45s. */
    idleTimeoutMs?: number;
}
/** User-facing error from the download layer (has a stable `code`). */
export declare class DownloadError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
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
export declare class DownloadManager {
    private readonly store;
    private readonly catalog;
    private readonly config;
    private readonly log?;
    private readonly onModelsChanged?;
    private readonly fetchImpl;
    private readonly downloadsFile;
    private readonly maxAttempts;
    private readonly connectTimeoutMs;
    private readonly idleTimeoutMs;
    private readonly tasks;
    private readonly abortReasons;
    private readonly runs;
    private current;
    private writeChain;
    private initialized;
    private disposed;
    constructor(options: DownloadManagerOptions);
    /** Load persisted tasks (resume-safe), normalize states and start queued work. */
    init(): Promise<void>;
    private restoreEntry;
    private validateStoredPlan;
    private dedupeKeyFor;
    private refreshProgressFromPartials;
    private filesForEntry;
    private partPath;
    private cleanupPartial;
    private persist;
    private nextQueued;
    /** Start the next queued task if the single worker is free. */
    private pump;
    /** Wait until no task is running or queued (paused/error/completed are idle). */
    waitForIdle(timeoutMs?: number): Promise<void>;
    /** All tasks (active, paused, failed and completed history), insertion order. */
    list(): DownloadTask[];
    get(id: string): DownloadTask | undefined;
    /**
     * Add one download. Repo requests resolve a pinned plan through the
     * catalog first; URL requests are validated and downloaded directly.
     * Duplicate active/paused/failed tasks for the same repo+quant (or URL+sha)
     * are rejected with a readable error; completed history is ignored.
     */
    enqueue(request: DownloadRequest): Promise<DownloadTask>;
    /** Pause / resume / cancel / retry / dismiss one task. */
    action(id: string, action: DownloadAction): Promise<ActionResult>;
    /** Stop the worker, park active transfers as paused (persisted), keep queued tasks queued. */
    dispose(): Promise<void>;
    private sanitizeRepoPlan;
    private assertNoDuplicate;
    private reserveModelId;
    private setTaskStatus;
    private throwIfAborted;
    private runTask;
    private updateProgress;
    private applyFileProgress;
    /**
     * Download one file into its partial path, trying pinned sources in order.
     * Returns the index of the source that completed the file.
     */
    private downloadFileToPartial;
    /**
     * One HTTP attempt for one file: Range resume, manual redirect following
     * with per-hop auth, and streaming into the partial file.
     */
    private fetchAttempt;
    private verifyFiles;
    private installFiles;
}
