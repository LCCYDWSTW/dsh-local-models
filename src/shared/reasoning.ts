/**
 * Thinking-effort helpers shared by the Host adapter and the settings UI.
 * Only models whose chat template actually implements reasoning offer the
 * selector; everything else keeps thinking disabled in its preset. Qwen4 is
 * the verified family here: its template exposes low/high/xhigh (plus none).
 */
import type { ReasoningLevel } from './contracts.js'

/** Ascending effort order expected by DSH's reasoning selector. */
export const REASONING_LEVELS: readonly ReasoningLevel[] = ['off', 'low', 'medium', 'high']

/** Short labels shown in the model settings and the native effort selector. */
export const REASONING_LEVEL_NAMES: Record<ReasoningLevel, string> = {
  off: '关',
  low: '低',
  medium: '中',
  high: '高',
}

/** Validate an unknown value as one of the four effort ids. */
export function normalizeReasoningLevel(value: unknown): ReasoningLevel | undefined {
  return value === 'off' || value === 'low' || value === 'medium' || value === 'high'
    ? value
    : undefined
}

/**
 * True for the local model families whose llama.cpp chat templates expose a
 * thinking switch. Qwen4 is verified at 4 levels; Qwen3-VL's current template
 * reported `supports_reasoning_effort=false` and produced no reasoning when
 * enable_thinking was toggled, so it does not advertise fake options.
 */
export function supportsReasoning(model: Pick<{ name?: string; family?: string }, 'name' | 'family'>): boolean {
  const text = `${model.family ?? ''} ${model.name ?? ''}`.toLowerCase()
  return /qwen4/.test(text)
}

/** DSH-facing levels for a model; empty when it has no reasoning selector. */
export function reasoningLevelsFor(model: Pick<{ name?: string; family?: string }, 'name' | 'family'>): readonly ReasoningLevel[] {
  return supportsReasoning(model) ? REASONING_LEVELS : []
}

/**
 * Qwen4's template accepts low/high/xhigh (and none to disable) but rejects
 * `medium`. Map the four generic DSH tiers onto its three real thinking levels
 * so no selectable option ever returns HTTP 400.
 */
export const QWEN4_SERVER_EFFORT: Record<ReasoningLevel, string> = {
  off: 'none',
  low: 'low',
  medium: 'high',
  high: 'xhigh',
}
