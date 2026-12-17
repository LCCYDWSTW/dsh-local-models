/**
 * Compatibility bridge for DSH's compaction-basic plugin.
 *
 * `compaction-basic` defaults to 65,536 headroom tokens. A local model with an
 * 8K context therefore has a negative pressure budget, which makes switching
 * an existing conversation to a local model fail with
 * MODEL_SWITCH_COMPACTION_FAILED before the adapter ever sees the request.
 * We register exact per-model policies for this plugin's provider, leaving
 * every other provider's policy untouched.
 */
import type { InstalledModel } from '../shared/contracts.js';
import type { Logger } from './runtime-contract.js';
/** Minimal ConfigEditor surface used here; declared structurally to avoid a hard dependency. */
export interface CompactionEntryLike {
    options?: {
        id?: string;
        name?: string;
    };
    fiber?: {
        state?: unknown;
    };
}
export interface CompactionConfigEditor {
    entries(): CompactionEntryLike[];
    configuration(): Array<{
        entry: CompactionEntryLike;
        inherited: Record<string, unknown>;
        override: Record<string, unknown>;
        inserted: boolean;
    }>;
    edit(entry: CompactionEntryLike, change: (current: Record<string, unknown>, inherited: Record<string, unknown>) => Record<string, unknown>): Promise<void>;
}
/** One exact-target policy accepted by @deepseek-ai/dsh-compaction-basic. */
export interface LocalCompactionPolicy {
    provider: string;
    model: string;
    thresholdRatio: number;
    headroomTokens: number;
    retainRatio: number;
    maxTokens: number;
}
/** Build the per-model compaction policies for the local provider. */
export declare function desiredCompactionPolicies(provider: string, models: readonly InstalledModel[]): LocalCompactionPolicy[];
/**
 * Merge this provider's policies into an existing compaction config. Foreign
 * provider policies and all other compaction fields are preserved.
 */
export declare function mergeCompactionConfig(current: Record<string, unknown>, provider: string, policies: readonly LocalCompactionPolicy[]): {
    next: Record<string, unknown>;
    changed: boolean;
};
/**
 * Ensure compaction-basic has exact policies for every installed local model.
 * Returns true only when the profile was changed. Missing compaction-basic or
 * an unavailable editor is a no-op; errors are reported by the caller.
 */
export declare function syncCompactionPolicies(editor: CompactionConfigEditor | undefined, provider: string, models: readonly InstalledModel[], log?: Logger): Promise<boolean>;
/** Inspectable helper used by tests and diagnostics. */
export declare function compactionPolicySignature(provider: string, models: readonly InstalledModel[]): string;
