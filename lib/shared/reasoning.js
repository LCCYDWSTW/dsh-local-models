/** Ascending effort order expected by DSH's reasoning selector. */
export const REASONING_LEVELS = ['off', 'low', 'medium', 'high'];
/** Short labels shown in the model settings and the native effort selector. */
export const REASONING_LEVEL_NAMES = {
    off: '关',
    low: '低',
    medium: '中',
    high: '高',
};
/** Validate an unknown value as one of the four effort ids. */
export function normalizeReasoningLevel(value) {
    return value === 'off' || value === 'low' || value === 'medium' || value === 'high'
        ? value
        : undefined;
}
/** Detect the verified thinking-template family from a model's name/family. */
export function reasoningFamily(model) {
    const text = `${model.family ?? ''} ${model.name ?? ''}`.toLowerCase();
    if (/qwen[\s._-]*3[\s._-]*5(?!\d)/.test(text))
        return 'qwen35';
    if (/qwen[\s._-]*4(?!\d)/.test(text))
        return 'qwen4';
    return undefined;
}
/**
 * True for the local model families whose llama.cpp chat templates expose a
 * thinking switch. Qwen4 is verified at 4 levels; Qwen3.5 exposes a boolean
 * enable_thinking switch (2 states). Qwen3-VL's current template also reported
 * `supports_reasoning_effort=false`, but produced no reasoning when
 * enable_thinking was toggled, so it does not advertise fake options.
 */
export function supportsReasoning(model) {
    return reasoningFamily(model) !== undefined;
}
/** DSH-facing levels for a model; empty when it has no reasoning selector. */
export function reasoningLevelsFor(model) {
    switch (reasoningFamily(model)) {
        case 'qwen4': return REASONING_LEVELS;
        case 'qwen35': return ['off', 'high'];
        default: return [];
    }
}
/** True for a model whose thinking control is a binary on/off template switch. */
export function isToggleReasoningModel(model) {
    return reasoningFamily(model) === 'qwen35';
}
/**
 * Human-readable effort name for the native DSH selector. Qwen3.5's two
 * states are 关/开; everybody else uses the four Qwen4 tier names.
 */
export function reasoningEffortName(model, level) {
    if (isToggleReasoningModel(model))
        return level === 'off' ? '关' : '开';
    return REASONING_LEVEL_NAMES[level];
}
/**
 * Qwen4's template accepts low/high/xhigh (and none to disable) but rejects
 * `medium`. Map the four generic DSH tiers onto its three real thinking levels
 * so no selectable option ever returns HTTP 400.
 */
export const QWEN4_SERVER_EFFORT = {
    off: 'none',
    low: 'low',
    medium: 'high',
    high: 'xhigh',
};
/**
 * Fixed per-request thinking token budget for Qwen3.5's binary switch.
 *
 * Qwen3.5's template has no effort levels, and unlimited thinking consumed
 * the whole default 1024-token reply in testing (finish_reason=length with no
 * visible answer). Capping thought at 512 leaves room for a complete answer.
 */
export const QWEN35_THINKING_BUDGET = 512;
