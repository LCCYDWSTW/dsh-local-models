import type { ImportRequest, InstalledModel } from '../shared/contracts.js';
import type { ResolvedConfig } from './config.js';
import { type ModelStore } from './store.js';
export interface ImportOutcome {
    model: InstalledModel;
    usedContextWindow: number;
    nativeContextLength?: number;
}
/**
 * Validate and register a local `.gguf` path, optionally paired with a local
 * GGUF vision projector. External files are recorded by absolute path and are
 * never copied, moved or deleted.
 */
export declare function importLocalGguf(store: ModelStore, config: ResolvedConfig, request: ImportRequest): Promise<ImportOutcome>;
