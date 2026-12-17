import assert from 'node:assert/strict'
import test from 'node:test'

import {
  compactionPolicySignature,
  desiredCompactionPolicies,
  mergeCompactionConfig,
  syncCompactionPolicies,
  type CompactionConfigEditor,
} from '../src/host/compaction.ts'
import type { InstalledModel } from '../src/shared/contracts.ts'

function model(id: string, contextWindow: number, maxTokens: number): InstalledModel {
  return {
    id,
    name: id,
    description: '',
    source: 'local',
    files: [],
    primaryFile: `/models/${id}.gguf`,
    contextWindow,
    maxTokens,
    mode: 'light',
    managed: false,
    verified: true,
    installedAt: '2026-01-01T00:00:00.000Z',
    sizeBytes: 1024,
  }
}

test('desiredCompactionPolicies gives every realistic 8K local model a valid pressure budget', () => {
  const policies = desiredCompactionPolicies('local-models', [
    model('qwen3-1-7b', 8192, 1024),
    model('tiny', 2048, 512),
  ])
  assert.equal(policies.length, 2)
  for (const policy of policies) {
    assert.equal(policy.provider, 'local-models')
    assert.equal(policy.thresholdRatio, 0.8)
    assert.equal(policy.retainRatio, 0.16)
    const window = policy.model === 'tiny' ? 2048 : 8192
    const reserved = policy.model === 'tiny' ? 512 : 1024
    const messageBudget = window - reserved
    const pressureBudget = messageBudget - policy.headroomTokens
    const threshold = Math.min(Math.floor(window * policy.thresholdRatio), pressureBudget)
    const retain = Math.floor(messageBudget * policy.retainRatio)
    assert.ok(pressureBudget > 0, `${policy.model}: pressure budget must be positive`)
    assert.ok(retain < threshold, `${policy.model}: retention must be below threshold`)
    assert.ok(policy.headroomTokens <= 2048)
    assert.ok(policy.maxTokens <= reserved)
    assert.ok(policy.maxTokens <= Math.floor(window / 8))
  }
  assert.equal(policies[0]?.headroomTokens, 1433)
  assert.equal(policies[0]?.maxTokens, 1024)
  assert.equal(policies[1]?.headroomTokens, 307)
  assert.equal(policies[1]?.maxTokens, 256)
})

test('desiredCompactionPolicies skips models whose window cannot hold output plus meaningful headroom', () => {
  assert.deepEqual(desiredCompactionPolicies('local-models', [model('too-small', 600, 512)]), [])
  assert.deepEqual(desiredCompactionPolicies('local-models', [model('zero', 0, 0)]), [])
  assert.deepEqual(desiredCompactionPolicies('local-models', [model('bad', 8192, 8192)]), [])
})

test('mergeCompactionConfig keeps foreign policies and unrelated compaction fields', () => {
  const current = {
    headroomTokens: 65536,
    thresholdRatio: 0.8,
    summarizationProvider: 'deepseek',
    summarizationModel: 'deepseek-chat',
    modelPolicies: [
      { provider: 'cloud', model: 'big', headroomTokens: 8192 },
      { provider: 'local-models', model: 'stale', headroomTokens: 10 },
      { provider: 'cloud', model: 'small', retainTokens: 100 },
    ],
  }
  const policies = desiredCompactionPolicies('local-models', [model('qwen3-1-7b', 8192, 1024)])
  const { next, changed } = mergeCompactionConfig(current, 'local-models', policies)
  assert.equal(changed, true)
  assert.equal(next.headroomTokens, 65536)
  assert.equal(next.summarizationModel, 'deepseek-chat')
  const merged = next.modelPolicies as Array<Record<string, unknown>>
  assert.deepEqual(merged.filter(p => p.provider === 'cloud'), [
    { provider: 'cloud', model: 'big', headroomTokens: 8192 },
    { provider: 'cloud', model: 'small', retainTokens: 100 },
  ])
  assert.deepEqual(merged.filter(p => p.provider === 'local-models'), policies)
})

test('mergeCompactionConfig is idempotent and removes policies for models that are gone', () => {
  const policies = desiredCompactionPolicies('local-models', [model('a', 8192, 1024)])
  const first = mergeCompactionConfig({ headroomTokens: 65536 }, 'local-models', policies)
  assert.equal(first.changed, true)
  const again = mergeCompactionConfig(first.next, 'local-models', policies)
  assert.equal(again.changed, false)
  assert.deepEqual(again.next.modelPolicies, first.next.modelPolicies)

  const removed = mergeCompactionConfig(first.next, 'local-models', [])
  assert.equal(removed.changed, true)
  assert.deepEqual(removed.next.modelPolicies, [])
})

test('syncCompactionPolicies is a no-op when editor/row is unavailable or policies are current', async () => {
  assert.equal(await syncCompactionPolicies(undefined, 'local-models', [model('a', 8192, 1024)]), false)

  let edits = 0
  const editor: CompactionConfigEditor = {
    entries: () => [{ options: { id: 'other' } }],
    configuration: () => [{ entry: { options: { id: 'other' } }, inherited: {}, override: {}, inserted: false }],
    edit: async () => { edits += 1 },
  }
  assert.equal(await syncCompactionPolicies(editor, 'local-models', [model('a', 8192, 1024)]), false)
  assert.equal(edits, 0)
})

test('syncCompactionPolicies writes only when the provider policy set differs and preserves foreign policy', async () => {
  const models = [model('qwen3-1-7b', 8192, 1024), model('gemma3-1b', 32768, 1024)]
  let stored: Record<string, unknown> = {
    headroomTokens: 65536,
    modelPolicies: [{ provider: 'cloud', model: 'big', headroomTokens: 8192 }],
  }
  let edits = 0
  const entry = { options: { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' }, fiber: {} }
  const editor: CompactionConfigEditor = {
    entries: () => [entry],
    configuration: () => [{ entry, inherited: stored, override: {}, inserted: false }],
    edit: async (_entry, change) => {
      edits += 1
      stored = change(stored, {})
    },
  }
  const changed = await syncCompactionPolicies(editor, 'local-models', models)
  assert.equal(changed, true)
  assert.equal(edits, 1)
  const merged = stored.modelPolicies as Array<Record<string, unknown>>
  assert.equal(merged.length, 3)
  assert.deepEqual(merged[0], { provider: 'cloud', model: 'big', headroomTokens: 8192 })
  assert.equal(merged[1]?.model, 'qwen3-1-7b')
  assert.equal(merged[2]?.model, 'gemma3-1b')
  assert.equal(stored.headroomTokens, 65536)

  // Now simulate a reload: configuration() reports the newly written override.
  stored = stored
  const reader: CompactionConfigEditor = {
    entries: () => [entry],
    configuration: () => [{ entry, inherited: {}, override: stored, inserted: false }],
    edit: async (_entry, change) => {
      edits += 1
      stored = change(stored, {})
    },
  }
  assert.equal(await syncCompactionPolicies(reader, 'local-models', models), false)
  assert.equal(edits, 1)

  // Removing one model rewrites only our provider's entries.
  assert.equal(await syncCompactionPolicies(reader, 'local-models', models.slice(0, 1)), true)
  assert.equal(edits, 2)
  assert.equal((stored.modelPolicies as unknown[]).length, 2)
  assert.equal(compactionPolicySignature('local-models', models), JSON.stringify(desiredCompactionPolicies('local-models', models)))
})

test('syncCompactionPolicies targets a compaction row found by module name', async () => {
  const entry = { options: { name: '@deepseek-ai/dsh-compaction-basic' }, fiber: {} }
  let called = 0
  const editor: CompactionConfigEditor = {
    entries: () => [entry],
    configuration: () => [{
      entry,
      inherited: { headroomTokens: 65536 },
      override: {},
      inserted: false,
    }],
    edit: async (_e, change) => {
      called += 1
      const next = change({ headroomTokens: 65536 }, {})
      assert.ok(Array.isArray(next.modelPolicies))
    },
  }
  assert.equal(await syncCompactionPolicies(editor, 'local-models', [model('a', 8192, 1024)]), true)
  assert.equal(called, 1)
})

test('syncCompactionPolicies leaves preset-embedded compaction rows without a live fiber untouched', async () => {
  const entry = { options: { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' } }
  let edits = 0
  const editor: CompactionConfigEditor = {
    entries: () => [entry],
    configuration: () => [{ entry, inherited: { headroomTokens: 65536 }, override: {}, inserted: false }],
    edit: async () => { edits += 1 },
  }
  assert.equal(await syncCompactionPolicies(editor, 'local-models', [model('a', 8192, 1024)]), false)
  assert.equal(edits, 0)
})
