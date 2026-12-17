import type { Logger } from './runtime-contract.js';
import { type RuntimeAsset, type RuntimeBackend, type RuntimeBackendPreference, type RuntimeManifest } from './runtime-manifest.js';
import type { ModelStore } from './store.js';
export type RuntimeInstallState = 'idle' | 'installing' | 'error' | 'ready';
/**
 * Fine-grained phase of the installer. `progress` is an overall 0..1 value:
 * download spans 0.02..0.85, verification 0.87, extraction 0.90, finalisation
 * 0.97 and a ready install is 1.
 */
export type RuntimeInstallPhase = 'idle' | 'checking' | 'downloading' | 'verifying' | 'extracting' | 'finalizing' | 'ready' | 'error' | 'cancelled';
/**
 * Snapshot returned by `RuntimeInstaller.status()`.
 *
 * `state` / `inProgress` / `progress` / `phase` / `error` line up with the
 * `RuntimeInstallerFacade` consumed by the management API. `status` is kept as
 * an alias of `state`; `ready`, `installedPath` and `executablePath` let the
 * runtime manager point at a freshly installed binary without re-scanning.
 */
export interface RuntimeInstallerStatus {
    state: RuntimeInstallState;
    /** Alias of `state` for callers that prefer the `status` naming. */
    status: RuntimeInstallState;
    phase: RuntimeInstallPhase;
    /** Overall progress 0..1. */
    progress: number;
    inProgress: boolean;
    /** True when a usable llama-server is present on disk. */
    ready: boolean;
    error?: string;
    /** Absolute install directory (e.g. `<runtimeDir>/llama-b13146`). */
    installedPath?: string;
    /** Absolute llama-server executable inside `installedPath`. */
    executablePath?: string;
    /** llama.cpp release tag of the pinned manifest, e.g. `b13146`. */
    version: string;
    /** Backend of the selected / installed asset (`vulkan` or `cpu`). */
    backend?: RuntimeBackend;
    assetId?: string;
    platform: string;
    arch: string;
    downloadedBytes?: number;
    totalBytes?: number;
    updatedAt: string;
}
/** Result of the last (or reused) successful installation. */
export interface InstalledRuntime {
    installedPath: string;
    executablePath: string;
    version: string;
    platform: string;
    arch: string;
    backend?: RuntimeBackend;
    assetId?: string;
    sha256?: string;
    /** True when a marker written by this installer proves the asset digest. */
    verified: boolean;
    marker?: RuntimeInstallMarker;
}
export interface RuntimeInstallResult extends InstalledRuntime {
    /** True when an existing valid installation was reused without downloading. */
    reused: boolean;
    downloadedBytes: number;
}
/** `.dsh-runtime.json` written next to the extracted binaries. */
export interface RuntimeInstallMarker {
    schema: number;
    tag: string;
    releaseUrl: string;
    assetId: string;
    file: string;
    sha256: string;
    size: number;
    backend: RuntimeBackend;
    platform: string;
    arch: string;
    /** llama-server path relative to the install directory (POSIX slashes). */
    executable: string;
    installedAt: string;
}
export interface RuntimeInstallerOptions {
    /** Store whose `runtimeDir` receives the runtime. */
    store?: Pick<ModelStore, 'runtimeDir'>;
    /** Explicit runtime directory (overrides `store.runtimeDir`; handy for tests/scripts). */
    runtimeDir?: string;
    platform?: string;
    arch?: string;
    /** `auto` (default) = Vulkan first with CPU fallback; or force `vulkan` / `cpu`. */
    backend?: RuntimeBackendPreference;
    /** Override the pinned manifest (tests and future mirrors). */
    manifest?: RuntimeManifest;
    /** Host allow-list for downloads and redirects. Defaults to GitHub release hosts. */
    allowedHosts?: readonly string[];
    userAgent?: string;
    log?: Logger;
    /** Injectable for tests; defaults to global fetch. */
    fetch?: (input: string | URL, init?: RequestInit) => Promise<Response>;
    /** Injectable for tests; defaults to fs.promises.chmod. */
    chmod?: (file: string, mode: number) => Promise<void>;
    /** Injectable for tests; defaults to fs.promises.symlink. */
    symlink?: (target: string, linkPath: string) => Promise<void>;
    /** Called after every status change (progress updates included). */
    onChange?: (status: RuntimeInstallerStatus) => void;
}
export interface RuntimeInstallOptions {
    /** Re-download and replace an existing installation (default false). */
    force?: boolean;
}
export type RuntimeInstallerListener = (status: RuntimeInstallerStatus) => void;
export type RuntimeInstallErrorCode = 'RUNTIME_INSTALL_UNSUPPORTED' | 'RUNTIME_INSTALL_CANCELLED' | 'RUNTIME_INSTALL_FAILED' | 'RUNTIME_DOWNLOAD_FAILED' | 'RUNTIME_DOWNLOAD_HTTP' | 'RUNTIME_DOWNLOAD_BLOCKED' | 'RUNTIME_SIZE_MISMATCH' | 'RUNTIME_CHECKSUM_MISMATCH' | 'RUNTIME_ARCHIVE_UNSAFE' | 'RUNTIME_ARCHIVE_INVALID' | 'RUNTIME_EXECUTABLE_MISSING';
/** Typed failure raised by `RuntimeInstaller.install()`. */
export declare class RuntimeInstallError extends Error {
    readonly code: RuntimeInstallErrorCode;
    readonly cancelled: boolean;
    constructor(code: RuntimeInstallErrorCode, message: string, options?: {
        cause?: unknown;
        cancelled?: boolean;
    });
}
/** True for the rejection caused by `cancel()` (not a user-visible error). */
export declare function isRuntimeInstallCancelled(error: unknown): boolean;
/** Marker file placed in the install directory after a verified extraction. */
export declare const RUNTIME_INSTALL_MARKER = ".dsh-runtime.json";
/**
 * Normalise an archive entry path and reject anything that could escape the
 * extraction directory. Backslashes are treated as separators so Windows-style
 * traversal in a tar or zip is rejected on every host.
 */
export declare function normalizeArchivePath(raw: string): string;
export declare class RuntimeInstaller {
    /** Absolute directory that receives `<dirName>/` (usually `<dataDir>/runtime`). */
    readonly runtimeDir: string;
    readonly platform: string;
    readonly arch: string;
    readonly backend: RuntimeBackendPreference;
    readonly manifest: RuntimeManifest;
    private readonly allowedHosts;
    private readonly userAgent;
    private readonly log?;
    private readonly fetchImpl;
    private readonly chmodImpl;
    private readonly symlinkImpl;
    private readonly listeners;
    private state;
    private inflight;
    private abortController;
    constructor(options: RuntimeInstallerOptions);
    /** True when the pinned manifest has an asset for this platform/arch. */
    get installSupported(): boolean;
    /** Ordered assets this installer would try (`auto` = Vulkan then CPU fallback). */
    candidates(): RuntimeAsset[];
    /** Current immutable-by-copy status snapshot; safe to expose through the API. */
    status(): RuntimeInstallerStatus;
    /** Subscribe to status changes (progress updates included). */
    subscribe(listener: RuntimeInstallerListener): () => void;
    /**
     * Install the pinned runtime. Concurrent calls share one in-flight attempt;
     * a valid existing installation is reused unless `{ force: true }` is given.
     */
    install(options?: RuntimeInstallOptions): Promise<RuntimeInstallResult>;
    /**
     * Abort an in-flight install and wait until its work directory has been
     * removed. Resolves even when no install is running. A pre-existing install
     * is left untouched and the state returns to `ready`.
     */
    cancel(): Promise<void>;
    /** Re-check the disk and refresh ready/idle state without downloading. */
    refresh(): Promise<RuntimeInstallerStatus>;
    /** Read-only probe: is a usable llama-server currently installed by us? */
    getInstalled(): InstalledRuntime | undefined;
    /** Async alias of `getInstalled()` for callers that always await. */
    detectInstalled(): Promise<InstalledRuntime | undefined>;
    /** Cancel any in-flight work and drop listeners. */
    dispose(): Promise<void>;
    private setState;
    private emit;
    private setReadyFromInstalled;
    private fail;
    private cancelState;
    private runInstall;
    private assertPinnedAsset;
    private installAsset;
    /** Best-effort cleanup of work/backup folders left behind by a crashed process. */
    private pruneStaleWorkDirs;
    private assertAllowedUrl;
    /**
     * Try the pinned release URL first and the GitHub asset API second. Both
     * go through the same allow-list and redirect validation. Digest checks
     * happen later and never fall back: a checksum mismatch fails the install.
     */
    private downloadAsset;
    /** Stream one URL (following vetted redirects) into `destination`. */
    private downloadFrom;
    private verifyArchive;
    private extractArchive;
    private materializeArchive;
    /** Atomically swap the staged tree into `installDir`, restoring the old tree on failure. */
    private swapInstall;
    private probeInstalledSync;
}
