/**
 * Same-origin management API served through the DSH web server. The Web
 * server enforces authentication and request-source checks before this
 * handler runs; this module validates JSON and dispatches to Host services.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ActionResult, DetailRequest, DownloadAction, DownloadRequest, DownloadTask, HardwareInfo, ImportRequest, InstalledModelView, RepoDetail, SearchRequest, SearchResult } from '../shared/contracts.js';
import type { ResolvedConfig } from './config.js';
import type { ImportOutcome } from './import.js';
import type { Logger, RuntimeManager } from './runtime-contract.js';
import type { ModelStore } from './store.js';
/** Catalog operations the API needs; implemented by src/host/catalog.ts. */
export interface CatalogFacade {
    search(request: SearchRequest): Promise<SearchResult>;
    detail(request: DetailRequest): Promise<RepoDetail>;
}
/** Download operations the API needs; implemented by src/host/downloads.ts. */
export interface DownloadsFacade {
    list(): DownloadTask[];
    enqueue(request: DownloadRequest): Promise<DownloadTask>;
    action(id: string, action: DownloadAction): Promise<ActionResult>;
}
/** Optional official-runtime installer status. */
export interface RuntimeInstallStatus {
    state?: string;
    inProgress?: boolean;
    progress?: number;
    phase?: string;
    error?: string;
}
/** Runtime installer facade, adapted in index.ts to the concrete installer. */
export interface RuntimeInstallerFacade {
    status(): RuntimeInstallStatus;
    install(): Promise<void>;
    cancel?(): Promise<void>;
    /** False on platforms without a pinned build; defaults to supported for API mocks. */
    installSupported?: boolean;
}
export interface ApiDependencies {
    config: ResolvedConfig;
    store: ModelStore;
    runtime: RuntimeManager;
    catalog: CatalogFacade;
    downloads: DownloadsFacade;
    log: Logger;
    hardware(): Promise<HardwareInfo>;
    importModel(request: ImportRequest): Promise<ImportOutcome>;
    notifyModelsChanged(): Promise<void>;
    /** Called after the settings page polls state; used for deferred host maintenance. */
    onStateRead?(): void;
    installer?: RuntimeInstallerFacade;
}
/** Adapt a persisted model to the view sent to the settings page. */
export declare function modelView(model: ReturnType<ModelStore['list']>[number], runtime: RuntimeManager): InstalledModelView;
/** Build the management API handler. */
export declare function createApiHandler(deps: ApiDependencies): (req: IncomingMessage, res: ServerResponse, peer?: unknown) => Promise<void>;
