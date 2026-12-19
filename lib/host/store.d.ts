import type { InstalledModel, ModelInputModality, ModelMode } from '../shared/contracts.js';
import type { ResolvedConfig } from './config.js';
/**
 * Normalize advertised input modalities. Local models are always text-capable,
 * so the only valid shapes are `['text']` and `['text', 'image']`; missing,
 * empty or unknown values fall back to text-only instead of failing a load.
 */
export declare function normalizeInputModalities(value: unknown): ModelInputModality[];
export interface ModelStoreOptions {
    dataDir: string;
    defaultContextWindow: number;
    defaultMaxTokens: number;
    defaultMode: ModelMode;
}
/** Return a filesystem-safe slug for a model id. */
export declare function slugify(value: string, fallback?: string): string;
/** Pick an unused model id with a short deterministic suffix. */
export declare function uniqueId(base: string, taken: Iterable<string>): string;
export declare function ensureDir(dir: string): Promise<void>;
/** Write a JSON file atomically in the same directory. */
export declare function writeJsonAtomic(file: string, value: unknown): Promise<void>;
/** Read JSON, returning a fallback for a missing or unreadable file. */
export declare function readJson<T>(file: string, fallback: T): Promise<T>;
/** Persistent registry of installed local models. */
export declare class ModelStore {
    readonly dataDir: string;
    readonly modelsDir: string;
    readonly downloadsDir: string;
    readonly partialDir: string;
    readonly logsDir: string;
    readonly runtimeDir: string;
    readonly modelsFile: string;
    private readonly defaults;
    private models;
    private categories;
    private writeChain;
    constructor(options: ModelStoreOptions);
    static fromConfig(config: ResolvedConfig, options?: {
        dataDir?: string;
    }): ModelStore;
    load(): Promise<void>;
    /**
     * Synchronous variant used by the plugin's synchronous apply() hook. The
     * registry is tiny; all heavy work (downloads, model loading) stays async.
     */
    loadSync(): void;
    list(): InstalledModel[];
    /** User-defined categories in their display order. */
    listCategories(): string[];
    /** Append one already-validated category name. */
    addCategory(name: string): Promise<void>;
    /** Rename a category and move every model assigned to it. */
    renameCategory(from: string, to: string): Promise<boolean>;
    /** Remove a category; its models stay installed and become uncategorized. */
    deleteCategory(name: string): Promise<boolean>;
    get(id: string): InstalledModel | undefined;
    has(id: string): boolean;
    suggestId(base: string): string;
    /** Fill missing metadata in one imported or installed model. */
    prepare(model: Omit<InstalledModel, 'contextWindow' | 'maxTokens' | 'mode' | 'installedAt' | 'sizeBytes'> & Partial<Pick<InstalledModel, 'contextWindow' | 'maxTokens' | 'mode' | 'installedAt' | 'sizeBytes'>>): InstalledModel;
    add(model: InstalledModel): Promise<InstalledModel>;
    update(id: string, patch: Partial<InstalledModel>): Promise<InstalledModel | undefined>;
    remove(id: string): Promise<InstalledModel | undefined>;
    /** Serialize persistence without clobbering concurrent updates. */
    persist(): Promise<void>;
    /** Remove a managed model directory after checking it stays under modelsDir. */
    removeManagedFiles(model: InstalledModel): Promise<void>;
}
