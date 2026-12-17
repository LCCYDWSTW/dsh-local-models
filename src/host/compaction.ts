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
import type { InstalledModel } from '../shared/contracts.js'
import type { Logger } from './runtime-contract.js'

/** Minimal ConfigEditor surface used here; declared structurally to avoid a hard dependency. */
export interface CompactionEntryLike {
  options?: { id?: string; name?: string }
  fiber?: { state?: unknown }
}

export interface CompactionConfigEditor {
  entries(): CompactionEntryLike[]
  configuration(): Array<{
    entry: CompactionEntryLike
    inherited: Record<string, unknown>
    override: Record<string, unknown>
    inserted: boolean
  }>
  edit(
    entry: CompactionEntryLike,
    change: (current: Record<string, unknown>, inherited: Record<string, unknown>) => Record<string, unknown>,
  ): Promise<void>
}

/** One exact-target policy accepted by @deepseek-ai/dsh-compaction-basic. */
export interface LocalCompactionPolicy {
  provider: string
  model: string
  thresholdRatio: number
  headroomTokens: number
  retainRatio: number
  maxTokens: number
}

/** Whether one policy looks like a value written by this module. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Build the per-model compaction policies for the local provider. */
export function desiredCompactionPolicies(provider: string, models: readonly InstalledModel[]): LocalCompactionPolicy[] {
  const policies: LocalCompactionPolicy[] = []
  for (const model of models) {
    const window = Math.floor(model.contextWindow)
    const reserved = Math.floor(model.maxTokens)
    if (!Number.isFinite(window) || !Number.isFinite(reserved) || window <= 0 || reserved <= 0) continue
    // Keep room for prompt + reply + headroom and at least one compactable
    // chunk. A model whose own declared budgets cannot satisfy this is skipped;
    // the adapter still advertises it, but compaction cannot be made valid.
    if (window - reserved < 512) continue
    const headroomTokens = Math.max(64, Math.min(2048, Math.floor((window - reserved) * 0.2)))
    const maxTokens = Math.max(64, Math.min(reserved, 1024, Math.floor(window / 8)))
    policies.push({
      provider,
      model: model.id,
      thresholdRatio: 0.8,
      headroomTokens,
      retainRatio: 0.16,
      maxTokens,
    })
  }
  return policies
}

function findModelPolicies(config: Record<string, unknown>): unknown[] {
  return Array.isArray(config.modelPolicies) ? config.modelPolicies : []
}

function policyKey(value: unknown): string {
  if (!isRecord(value)) return ''
  return `${String(value.provider ?? '')}\u0000${String(value.model ?? '')}`
}

/**
 * Merge this provider's policies into an existing compaction config. Foreign
 * provider policies and all other compaction fields are preserved.
 */
export function mergeCompactionConfig(
  current: Record<string, unknown>,
  provider: string,
  policies: readonly LocalCompactionPolicy[],
): { next: Record<string, unknown>; changed: boolean } {
  const existing = findModelPolicies(current)
  const preserved = existing.filter(policy => isRecord(policy) && policy.provider !== provider)
  const nextPolicies = [...preserved, ...policies.map(policy => ({ ...policy }))]
  const existingForProvider = existing.filter(policy => isRecord(policy) && policy.provider === provider)
  const changed = JSON.stringify(existingForProvider) !== JSON.stringify(policies)
    || preserved.length + policies.length !== existing.length
  return { next: { ...current, modelPolicies: nextPolicies }, changed }
}

function findCompactionEntry(
  editor: CompactionConfigEditor,
): { entry: CompactionEntryLike; effective: Record<string, unknown> } | undefined {
  const config = editor.configuration()
  const row = config.find(item => item.entry.options?.id === 'compaction-basic'
    || item.entry.options?.name === '@deepseek-ai/dsh-compaction-basic')
  if (row === undefined) return undefined
  const effective = Object.keys(row.override).length > 0 ? row.override : row.inherited
  return { entry: row.entry, effective: isRecord(effective) ? effective : {} }
}

/**
 * Ensure compaction-basic has exact policies for every installed local model.
 * Returns true only when the profile was changed. Missing compaction-basic or
 * an unavailable editor is a no-op; errors are reported by the caller.
 */
export async function syncCompactionPolicies(
  editor: CompactionConfigEditor | undefined,
  provider: string,
  models: readonly InstalledModel[],
  log?: Logger,
): Promise<boolean> {
  if (editor === undefined) return false
  const policies = desiredCompactionPolicies(provider, models)
  // ConfigEditor queues its edit behind the HMR transaction lock. If another
  // recomposition replaced the Loader entry while we waited, retry with a
  // freshly-read entry instead of surfacing a transient stale-entry error.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const found = findCompactionEntry(editor)
    if (found === undefined) return false
    // ConfigEditor addresses top-level profile rows. In DSH Desktop, the
    // built-in agent presets often embed compaction-basic inside a preset's
    // plugin list, where the entry has no live fiber and cannot be edited via
    // ConfigEditor. Leave those profiles untouched; README documents the
    // new-conversation workaround for switching an old large conversation.
    if (found.entry.fiber === undefined) return false
    const { changed } = mergeCompactionConfig(found.effective, provider, policies)
    if (!changed) return false
    try {
      await editor.edit(found.entry, current => mergeCompactionConfig(current, provider, policies).next)
      log?.info?.(`local-models: updated compaction policies for ${policies.length} local model(s)`)
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (/no longer active/i.test(message)) return false
      const transient = /no longer available|changed during reload|no longer active/i.test(message)
      if (!transient || attempt === 3) throw error
      await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)))
    }
  }
  return false
}

/** Inspectable helper used by tests and diagnostics. */
export function compactionPolicySignature(
  provider: string,
  models: readonly InstalledModel[],
): string {
  return JSON.stringify(desiredCompactionPolicies(provider, models))
}
