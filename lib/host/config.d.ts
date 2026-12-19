import z from '@deepseek-ai/schemastery';
import type { ModelMode } from '../shared/contracts.js';
export interface RuntimeSettings {
    executable: string;
    extraArgs: string[];
    startupTimeoutSeconds: number;
    memoryMarginMiB: number;
}
/** Public configuration accepted by the plugin row. */
export interface Config {
    provider: string;
    providerName: string;
    dataDir: string;
    /** Hugging Face origin for search/detail/download. Empty uses HF_ENDPOINT or huggingface.co. */
    hfEndpoint: string;
    contextWindow: number;
    maxTokens: number;
    defaultMode: ModelMode;
    maxLoadedModels: number;
    lightSystemPrompt: string;
    runtime: RuntimeSettings;
}
/** Config after environment-dependent paths have been resolved. */
export interface ResolvedConfig extends Config {
    resolvedDataDir: string;
    dshHome: string;
}
export declare const DEFAULT_RUNTIME: RuntimeSettings;
export declare const ConfigSchema: z<Config>;
export declare function dshHome(): string;
export declare function resolveConfig(config: Partial<Config> | undefined): ResolvedConfig;
