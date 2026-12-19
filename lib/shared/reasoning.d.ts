/**
 * Thinking-effort helpers shared by the Host adapter and the settings UI.
 * Only models whose chat template actually implements reasoning offer the
 * selector; everything else keeps thinking disabled in its preset.
 *
 * Two verified families are handled:
 * - Qwen4: a four-tier DSH selector mapped to the template's low/high/xhigh
 *   values (plus none to disable).
 * - Qwen3.5: a two-state template switch. Its chat template accepts only a
 *   boolean `enable_thinking` (and reports supports_reasoning_effort=false),
 *   so DSH gets 关/开, represented by the off/high ids and sent as
 *   `chat_template_kwargs.enable_thinking`.
 */
import type { ReasoningLevel } from './contracts.js';
/** Ascending effort order expected by DSH's reasoning selector. */
export declare const REASONING_LEVELS: readonly ReasoningLevel[];
/** Short labels shown in the model settings and the native effort selector. */
export declare const REASONING_LEVEL_NAMES: Record<ReasoningLevel, string>;
/** Validate an unknown value as one of the four effort ids. */
export declare function normalizeReasoningLevel(value: unknown): ReasoningLevel | undefined;
/** Which verified thinking-control scheme a model family uses. */
export type ReasoningFamily = 'qwen4' | 'qwen35';
/** Detect the verified thinking-template family from a model's name/family. */
export declare function reasoningFamily(model: Pick<{
    name?: string;
    family?: string;
}, 'name' | 'family'>): ReasoningFamily | undefined;
/**
 * True for the local model families whose llama.cpp chat templates expose a
 * thinking switch. Qwen4 is verified at 4 levels; Qwen3.5 exposes a boolean
 * enable_thinking switch (2 states). Qwen3-VL's current template also reported
 * `supports_reasoning_effort=false`, but produced no reasoning when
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
/** True for a model whose thinking control is a binary on/off template switch. */
export declare function isToggleReasoningModel(model: Pick<{
    name?: string;
    family?: string;
}, 'name' | 'family'>): boolean;
/**
 * Human-readable effort name for the native DSH selector. Qwen3.5's two
 * states are 关/开; everybody else uses the four Qwen4 tier names.
 */
export declare function reasoningEffortName(model: Pick<{
    name?: string;
    family?: string;
}, 'name' | 'family'>, level: ReasoningLevel): string;
/**
 * Qwen4's template accepts low/high/xhigh (and none to disable) but rejects
 * `medium`. Map the four generic DSH tiers onto its three real thinking levels
 * so no selectable option ever returns HTTP 400.
 */
export declare const QWEN4_SERVER_EFFORT: Record<ReasoningLevel, string>;
/**
 * Fixed per-request thinking token budget for Qwen3.5's binary switch.
 *
 * Qwen3.5's template has no effort levels, and unlimited thinking consumed
 * the whole default 1024-token reply in testing (finish_reason=length with no
 * visible answer). Capping thought at 512 leaves room for a complete answer.
 */
export declare const QWEN35_THINKING_BUDGET = 512;
