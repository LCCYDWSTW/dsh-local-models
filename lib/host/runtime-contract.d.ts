/**
 * Boundary between the orchestration layer, the LLM adapter, and the managed
 * llama-server runtime. Kept in its own module so both can be implemented and
 * tested independently.
 */
import type { HardwareInfo, InstalledModelView, RuntimeEndpoint, RuntimeInfo, RuntimeStateEntry } from '../shared/contracts.js';
export type Logger = {
    info(message: string): void;
    warn(message: string): void;
    error?(message: string): void;
};
/** What the adapter needs from the runtime. */
export interface RuntimeAccess {
    /**
     * Ensure the router is running and the exact model is loaded. Resolves with
     * the authenticated loopback endpoint. Must honor cancellation while an
     * in-flight load is waiting; the load itself may continue.
     */
    ensureModelLoaded(modelId: string, signal?: AbortSignal): Promise<RuntimeEndpoint>;
}
/** Full contract implemented by src/host/runtime.ts. */
export interface RuntimeManager extends RuntimeAccess {
    init(): Promise<void>;
    /** Probe router health and model status; safe to call from a polling loop. */
    refresh(): Promise<void>;
    info(): RuntimeInfo;
    states(): Readonly<Record<string, RuntimeStateEntry>>;
    startModel(modelId: string): Promise<void>;
    stopModel(modelId: string): Promise<void>;
    unloadAll(): Promise<void>;
    detectRuntime(): Promise<RuntimeInfo>;
    /** Rebuild the generated model preset; restart the router when it is running. */
    reloadModels?(): Promise<void>;
    /** Install a pinned official runtime when supported; resolves after completion. */
    installRuntime?(): Promise<void>;
    dispose(): Promise<void>;
}
/** Optional hardware probe exposed by runtime.ts. */
export interface HardwareProbe {
    sample(): Promise<HardwareInfo>;
}
export type ModelRuntimeView = Pick<InstalledModelView, 'id' | 'runtimeStatus' | 'runtimeMessage'>;
