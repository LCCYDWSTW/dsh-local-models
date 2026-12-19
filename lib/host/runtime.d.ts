import type { HardwareInfo, InstalledModel, RuntimeEndpoint, RuntimeInfo, RuntimeStateEntry } from '../shared/contracts.js';
import type { ResolvedConfig } from './config.js';
import type { HardwareProbe, Logger, RuntimeManager } from './runtime-contract.js';
import type { ModelStore } from './store.js';
/** Preset file generated below `store.runtimeDir`. */
export declare const RUNTIME_PRESET_FILE = "models.ini";
/** Append-only router log below `store.logsDir`. */
export declare const RUNTIME_LOG_FILE = "runtime.log";
/** Error raised by runtime operations with a stable machine code. */
export declare class RuntimeError extends Error {
    readonly code: string;
    constructor(message: string, code?: string, options?: ErrorOptions);
}
/** Create an `AbortError` that mirrors the platform DOMException shape. */
export declare function createAbortError(message?: string): Error;
/** The source labels {@link RuntimeInfo.source} can carry for a found runtime. */
export type RuntimeCandidateSource = Exclude<NonNullable<RuntimeInfo['source']>, 'none'>;
/** One executable candidate in detection priority order. */
export interface RuntimeCandidate {
    path: string;
    source: RuntimeCandidateSource;
}
/** Inputs to candidate discovery (pure filesystem inspection, no execution). */
export interface RuntimeCandidateSearch {
    /** Explicit `runtime.executable` from configuration. */
    configured?: string;
    /** `DSH_LLAMA_SERVER` environment override. */
    envExecutable?: string;
    /** DSH home (its `tools/llama-*` installs are searched). */
    dshHome: string;
    /** Managed runtime directory written by the runtime installer. */
    runtimeDir: string;
    /** PATH value searched last. */
    pathEnv?: string;
    /** Target platform, defaults to the running platform. */
    platform?: NodeJS.Platform;
    /** Base directory for relative configured paths. */
    cwd?: string;
}
/** Result of probing one candidate with `--version`. */
export interface RuntimeProbeResult extends RuntimeCandidate {
    ok: boolean;
    version?: string;
    build?: string;
    detail?: string;
}
/** One model entry returned by the router's `GET /models`. */
export interface RouterModelStatus {
    value?: string;
    failed?: boolean;
    exit_code?: number;
    args?: string[];
}
/** Router-reported model facts (only the fields this runtime consumes). */
export interface RouterModel {
    id: string;
    status?: RouterModelStatus;
    architecture?: {
        input_modalities?: string[];
        output_modalities?: string[];
    };
}
/** Parsed `--version` output. */
export interface RuntimeVersionInfo {
    version?: string;
    build?: string;
}
/** Options accepted by {@link LocalModelsRuntime}. */
export interface RuntimeManagerOptions {
    config: ResolvedConfig;
    store: ModelStore;
    logger?: Logger;
    /** Hardware probe used by `init`/`sampleHardware`; defaults to the cached probe. */
    hardware?: HardwareProbe;
    /** Injectable clock-free fetch for tests; defaults to global fetch. */
    fetchImpl?: typeof fetch;
    /** Override target platform for tests. */
    platform?: NodeJS.Platform;
    /** Environment used for detection and PATH lookup; defaults to `process.env`. */
    env?: NodeJS.ProcessEnv;
    /** Override router startup timeout; defaults to `runtime.startupTimeoutSeconds * 1000`. */
    routerStartTimeoutMs?: number;
    /** Override model load timeout; defaults to `runtime.startupTimeoutSeconds * 1000`. */
    loadTimeoutMs?: number;
    /** Override unload wait budget; defaults to 20 seconds. */
    unloadTimeoutMs?: number;
    /** Override status poll interval; defaults to 150 ms. */
    pollIntervalMs?: number;
}
/**
 * Normalize a path for an INI value: absolute, forward slashes, no control
 * characters. Values with newlines would otherwise inject preset sections.
 */
export declare function toPresetPath(filePath: string): string;
/**
 * Generate the router preset (`models.ini`).
 *
 * `[*]` carries defaults shared by every model; each `[id]` section names the
 * absolute `.gguf` path (forward slashes), pins the model's context window and
 * disables thinking (`reasoning-budget = 0`). A declared `mmproj` file is
 * forwarded through the same-named CLI option so vision-capable models load
 * their projector.
 */
export declare function buildModelsPreset(models: readonly InstalledModel[]): string;
/**
 * Qwen4 needs an Engram-aware lazy loader and a routed-expert offload policy
 * to fit on consumer hardware. The current runtime only has a low-memory
 * preset for this family; every other model keeps the default placement.
 */
export declare function isQwen4Model(model: Pick<InstalledModel, 'name' | 'family'>): boolean;
/**
 * Parse `llama-server --version` output.
 * Example: `version: 1.1.0-dev (build 12823, commit 3ab385146)`.
 */
export declare function parseVersionOutput(output: string): RuntimeVersionInfo;
/**
 * Resolve executable candidates in the required priority order without
 * executing anything:
 *   1. `runtime.executable`
 *   2. `DSH_LLAMA_SERVER`
 *   3. `$DSH_HOME/tools/llama-<build>/llama-server(.exe)` (also `bin/`)
 *   4. managed installs below `store.runtimeDir`
 *   5. `PATH`
 */
export declare function findRuntimeCandidates(search: RuntimeCandidateSearch): RuntimeCandidate[];
/** Run `--version` against one candidate and parse its version/build. */
export declare function probeRuntimeCandidate(candidate: RuntimeCandidate, timeoutMs?: number): Promise<RuntimeProbeResult>;
/** Extract the model array from a router `/models` or `/v1/models` JSON body. */
export declare function extractRouterModels(body: unknown): RouterModel[];
/**
 * Pick the most useful error lines out of a llama.cpp log slice. Used to turn
 * a router-reported `failed: true` (which only carries an exit code) into a
 * diagnosis the management page can show.
 */
export declare function extractLoadDiagnostic(logText: string, modelPath?: string): string[];
/** Find one free loopback port by binding an ephemeral listener. */
export declare function findFreeLoopbackPort(): Promise<number>;
/**
 * Default implementation of {@link RuntimeManager}.
 *
 * Typical wiring:
 * ```ts
 * const runtime = new LocalModelsRuntime({ config, store, logger })
 * await runtime.init()
 * const endpoint = await runtime.ensureModelLoaded(modelId, signal)
 * ```
 */
export declare class LocalModelsRuntime implements RuntimeManager {
    /** Hardware probe exposed for the management page (`init` caches one sample). */
    readonly hardware: HardwareProbe;
    /** Generated preset path shown in diagnostics. */
    readonly presetFile: string;
    /** Router log file (stdout/stderr of the router and its model children). */
    readonly logFile: string;
    private readonly config;
    private readonly store;
    private readonly logger?;
    private readonly fetchImpl;
    private readonly platform;
    private readonly env;
    private readonly routerStartTimeoutMs;
    private readonly loadTimeoutMs;
    private readonly unloadTimeoutMs;
    private readonly pollIntervalMs;
    private readonly lifecycleChain;
    private readonly loadChain;
    private initialized;
    private initPromise?;
    private disposed;
    private disposePromise?;
    private detected?;
    private detectionMessage?;
    private router?;
    private startingRouter?;
    private routerHealthy;
    private routerBaseUrl?;
    private routerApiKey?;
    private routerExitMessage?;
    private routerStatusMessage?;
    private routerLaunchError?;
    /** Incremented whenever a new router process is spawned; detects restarts during a load. */
    private routerGeneration;
    /** Set once the manager itself is tearing the router down; exit is expected, not a crash. */
    private intentionalShutdown;
    private readonly modelStates;
    private readonly loads;
    private hardwareCache?;
    constructor(options: RuntimeManagerOptions);
    private redact;
    private logInfo;
    private logWarn;
    /** Load the store, detect the runtime, sample hardware, and seed model states. */
    init(): Promise<void>;
    private doInit;
    private ensureInitialized;
    /**
     * Re-run runtime detection in the required priority order. Each candidate is
     * probed with `--version`; the first runnable one wins. A running router is
     * left alone (its executable may still serve requests even if files moved).
     */
    detectRuntime(): Promise<RuntimeInfo>;
    /** Synchronous view of the runtime and router state (never contains the API key). */
    info(): RuntimeInfo;
    private runtimeMessage;
    /** Snapshot of every installed model's runtime state. */
    states(): Readonly<Record<string, RuntimeStateEntry>>;
    /** Seed and prune the state map from the store. Files missing mark `missing`. */
    private syncModelList;
    private setStateUnloaded;
    /** Drop all derived states to idle (file check decides `missing`). */
    private resetModelStatesToIdle;
    /** Refresh and cache one hardware sample. Never rejects. */
    sampleHardware(): Promise<HardwareInfo>;
    /** Last sampled hardware info, or a live memory-only fallback. */
    hardwareInfo(): HardwareInfo;
    /** Atomically regenerate `models.ini` from the current store contents. */
    private writePreset;
    /** Rotate an oversized log before a new router start; failures are non-fatal. */
    private prepareLog;
    private logFileSize;
    /** Read the bytes appended since `fromOffset`, falling back to a bounded tail. */
    private readRecentLog;
    private formatFailure;
    private isRouterAlive;
    /**
     * Stop the router and its entire child tree. Caller must hold the lifecycle
     * chain. Detaches `this.router` first so the exit listener treats it as
     * intentional.
     */
    private killRouterInternal;
    /** Queue router termination on the lifecycle chain. */
    private killRouter;
    /** Treat an unexpected router exit as an error for every active model. */
    private handleRouterExit;
    /**
     * Start the router (if needed), write the preset, wait for `/health` plus an
     * authenticated `/models`, and seed states. Caller must hold the lifecycle
     * chain.
     */
    private startRouterInternal;
    /** Start the router on the lifecycle chain when it is not already healthy. */
    private ensureRouter;
    private requestJson;
    private fetchRouterModels;
    /** Map a `/models` snapshot onto installed-model states. */
    private applyRouterModels;
    /** Probe router health/model status; safe to call from a polling loop. */
    refresh(): Promise<void>;
    private getOrStartLoad;
    private performLoad;
    /** Ensure the router is running and the exact model is loaded. */
    ensureModelLoaded(modelId: string, signal?: AbortSignal): Promise<RuntimeEndpoint>;
    /** Load one installed model (joins an in-flight load for the same id). */
    startModel(modelId: string): Promise<void>;
    /** Unload one model through the router and wait until it reports unloaded. */
    stopModel(modelId: string): Promise<void>;
    /** Unload every loaded model; falls back to terminating the router on timeout. */
    unloadAll(): Promise<void>;
    /**
     * Rebuild `models.ini`; when the router is running, restart it so the new
     * preset takes effect. Loaded models become unloaded after the restart.
     */
    reloadModels(): Promise<void>;
    /** Terminate the router and every model child, remove the generated preset. */
    dispose(): Promise<void>;
    private finishDispose;
}
/** Default error-message extraction from a router response body. */
export declare function errorMessageOf(response: {
    status: number;
    body: unknown;
    text: string;
}): string;
/** Construct the default runtime manager (see {@link RuntimeManagerOptions}). */
export declare function createRuntimeManager(options: RuntimeManagerOptions): LocalModelsRuntime;
export type { RuntimeManager } from './runtime-contract.js';
export { createHardwareProbe, HardwareProbeService, probeHardware } from './hardware.js';
export type { HardwareProbe, Logger, RuntimeAccess } from './runtime-contract.js';
export default LocalModelsRuntime;
