/**
 * dsh-local-models Host plugin.
 *
 * Wires the model registry, catalog, downloader, managed llama-server runtime,
 * and DSH LLM adapter together, then serves the settings page's same-origin
 * management API through DSH's own authenticated web server.
 */
import type { Context } from '@deepseek-ai/cordis';
import type { RuntimeInfo } from '../shared/contracts.js';
import { type Config as LocalModelsConfig } from './config.js';
import type { RuntimeManager } from './runtime-contract.js';
/** Plugin name shown in loader diagnostics. */
export declare const name = "local-models";
/** The LLM registry must be present before the adapter can register. */
export declare const inject: string[];
/** Validated configuration schema for the bundle row. */
export declare const Config: import("@deepseek-ai/schemastery").default<LocalModelsConfig>;
/**
 * Compose and start the plugin. Runtime/settings state lives outside the
 * package under the resolved data directory, so upgrading the plugin keeps
 * models and downloads intact.
 */
export declare function apply(rawCtx: Context, rawConfig: LocalModelsConfig): Promise<void>;
export { ConfigSchema, resolveConfig } from './config.js';
export { ModelStore } from './store.js';
export { LocalModelsAdapter } from './adapter.js';
export { CatalogService } from './catalog.js';
export { DownloadManager } from './downloads.js';
export { RuntimeInstaller } from './runtime-installer.js';
export { createRuntimeManager } from './runtime.js';
export type { RuntimeInfo, RuntimeManager };
declare const _default: {
    name: string;
    inject: string[];
    Config: import("@deepseek-ai/schemastery").default<LocalModelsConfig>;
    apply: typeof apply;
};
export default _default;
