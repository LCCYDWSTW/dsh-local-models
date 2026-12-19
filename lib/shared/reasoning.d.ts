/**
 * Thinking-effort helpers shared by the Host adapter and the settings UI.
 * Only models whose chat template actually implements reasoning offer the
 * selector; everything else keeps thinking disabled in its preset. Qwen4 is
 * the verified family here: its template exposes low/high/xhigh (plus none).
 */
import type { ReasoningLevel } from './contracts.js';
/** Ascending effort order expected by DSH's reasoning selector. */
export declare const REASONING_LEVELS: readonly ReasoningLevel[];
/** Short labels shown in the model settings and the native effort selector. */
export declare const REASONING_LEVEL_NAMES: Record<ReasoningLevel, string>;
/** Validate an unknown value as one of the four effort ids. */
export declare function normalizeReasoningLevel(value: unknown): ReasoningLevel | undefined;
/**
 * True for the local model families whose llama.cpp chat templates expose a
 * thinking switch. Qwen4 is verified at 4 levels; Qwen3-VL's current template
 * reported `supports_reasoning_effort=false` and produced no reasoning when
 * enable_thinking was toggled, so it does not advertise fake options.
 */
export declare function supportsReasoning(model: Pick<{
    name?: string;
    family?: string;
}, 'name' | 'family'>): boolean;
/** DSH-facing levels for a model; empty when it has no reasoning selector. */
export declare function reasoningLevelsFor(model: Pick<{
    name?: string;
    family?: string;
}, 'name' | 'family'>): readonly ReasoningLevel[];
/**
 * Qwen4's template accepts low/high/xhigh (and none to disable) but rejects
 * `medium`. Map the four generic DSH tiers onto its three real thinking levels
 * so no selectable option ever returns HTTP 400.
 */
export declare const QWEN4_SERVER_EFFORT: Record<ReasoningLevel, string>;
