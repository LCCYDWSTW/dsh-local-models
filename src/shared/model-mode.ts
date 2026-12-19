/**
 * Mode/context guard shared by the Host and settings UI.
 *
 * "standard" forwards DSH's complete prompt and tool definitions. In practice
 * that is roughly 24K tokens before any conversation (measured with a real
 * local Qwen3-VL request), so a 4K/8K-context model cannot serve a single
 * standard-mode turn. Offering the toggle on such a model guarantees a
 * CONTEXT_WINDOW_EXCEEDED failure, so both the API and the UI refuse it and
 * legacy selections fall back to light mode.
 */
export const MIN_STANDARD_MODE_CONTEXT = 32768

/** True when a model has enough context for the standard prompt + tools. */
export function canUseStandardMode(contextWindow: number): boolean {
  return Number.isFinite(contextWindow) && Math.floor(contextWindow) >= MIN_STANDARD_MODE_CONTEXT
}
