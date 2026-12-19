/**
 * ModelStore compatibility tests for `inputModalities`: legacy records without
 * the field still load, new records get a normalized whitelist, and clones do
 * not expose internal arrays.
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { ModelStore, normalizeInputModalities } from '../src/host/store.js'

function makeStore(dataDir: string): ModelStore {
  return new ModelStore({ dataDir, defaultContextWindow: 8192, defaultMaxTokens: 1024, defaultMode: 'light' })
}

test('normalizeInputModalities keeps only the text/image whitelist', () => {
  assert.deepEqual(normalizeInputModalities(undefined), ['text'])
  assert.deepEqual(normalizeInputModalities(null), ['text'])
  assert.deepEqual(normalizeInputModalities([]), ['text'])
  assert.deepEqual(normalizeInputModalities(['text']), ['text'])
  assert.deepEqual(normalizeInputModalities(['text', 'image']), ['text', 'image'])
  assert.deepEqual(normalizeInputModalities(['image']), ['text', 'image'])
  assert.deepEqual(normalizeInputModalities(['text', 'audio', 'IMAGE', 7]), ['text'])
  assert.deepEqual(normalizeInputModalities('image'), ['text'])
})

test('legacy models without inputModalities load as text-only without rewriting models.json', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-lm-store-'))
  try {
    const legacy = {
      version: 1,
      models: [
        {
          id: 'legacy-model',
          name: 'Legacy Model',
          source: 'local',
          files: [{ role: 'model', path: path.join(dataDir, 'legacy.gguf'), sizeBytes: 2048 }],
          primaryFile: path.join(dataDir, 'legacy.gguf'),
          contextWindow: 4096,
          maxTokens: 512,
          mode: 'light',
          sizeBytes: 2048,
          managed: false,
          verified: true,
          installedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    }
    const file = path.join(dataDir, 'models.json')
    await writeFile(file, JSON.stringify(legacy, null, 2), 'utf8')
    const before = await readFile(file, 'utf8')

    const store = makeStore(dataDir)
    await store.load()
    const loaded = store.get('legacy-model')!
    assert.ok(loaded, 'legacy record must load')
    assert.deepEqual(loaded.inputModalities, ['text'])
    assert.equal(loaded.managed, false)
    assert.equal(await readFile(file, 'utf8'), before, 'loading must not force a migration write')

    // The synchronous load path used by the plugin apply() behaves the same.
    const syncStore = makeStore(dataDir)
    syncStore.loadSync()
    assert.deepEqual(syncStore.get('legacy-model')!.inputModalities, ['text'])

    // On the next save the hydrated default is persisted with the record.
    const updated = await store.update('legacy-model', { maxTokens: 768 })
    assert.deepEqual(updated?.inputModalities, ['text'])
    const saved = JSON.parse(await readFile(file, 'utf8'))
    assert.deepEqual(saved.models[0].inputModalities, ['text'])
    assert.equal(saved.models[0].maxTokens, 768)
  } finally {
    await rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('prepare/add/update normalize inputModalities and list/get return defensive copies', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-lm-store-'))
  try {
    const store = makeStore(dataDir)
    await store.load()
    const base = {
      name: 'Vision Model',
      source: 'local' as const,
      files: [
        { role: 'model' as const, path: '/tmp/vision.gguf', sizeBytes: 4096 },
        { role: 'mmproj' as const, path: '/tmp/mmproj-F16.gguf', sizeBytes: 1024 },
      ],
      primaryFile: '/tmp/vision.gguf',
      managed: false,
      verified: true,
    }

    const textOnly = store.prepare({ ...base, id: 'text-only' })
    assert.deepEqual(textOnly.inputModalities, ['text'])
    assert.equal(textOnly.sizeBytes, 5120, 'sizeBytes defaults to the sum of all files')

    const vision = store.prepare({ ...base, id: 'vision', inputModalities: ['text', 'image'] })
    assert.deepEqual(vision.inputModalities, ['text', 'image'])

    const coerced = store.prepare({ ...base, id: 'coerced', inputModalities: ['image', 'audio' as never] })
    assert.deepEqual(coerced.inputModalities, ['text', 'image'])

    await store.add(textOnly)
    await store.add(vision)

    // add() also normalizes raw models that bypassed prepare().
    const rawAdded = await store.add({
      ...base,
      id: 'raw-added',
      contextWindow: 8192,
      maxTokens: 1024,
      mode: 'light',
      sizeBytes: 5120,
      installedAt: new Date().toISOString(),
    })
    assert.deepEqual(rawAdded.inputModalities, ['text'])

    const listed = store.list()
    const target = listed.find(model => model.id === 'vision')!
    target.inputModalities!.push('image')
    target.files[0]!.sizeBytes = 1
    const reread = store.get('vision')!
    assert.deepEqual(reread.inputModalities, ['text', 'image'], 'mutating a listed model must not leak into the store')
    assert.equal(reread.files[0]!.sizeBytes, 4096)

    const upgraded = await store.update('text-only', { inputModalities: ['text', 'image'] })
    assert.deepEqual(upgraded?.inputModalities, ['text', 'image'])
    const removed = await store.remove('text-only')
    assert.deepEqual(removed?.inputModalities, ['text', 'image'])
    assert.equal(store.get('text-only'), undefined)
    assert.equal(store.list().length, 2)
  } finally {
    await rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('custom categories and model display metadata persist through rename, delete and reload', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-lm-store-'))
  try {
    const store = makeStore(dataDir)
    await store.load()
    assert.deepEqual(store.listCategories(), [])
    await store.add(store.prepare({
      id: 'qwen4',
      name: 'Qwen4 original',
      source: 'local',
      files: [{ role: 'model', path: '/tmp/qwen4.gguf', sizeBytes: 2048 }],
      primaryFile: '/tmp/qwen4.gguf',
      managed: false,
      verified: true,
    }))

    await store.addCategory('聊天')
    await store.addCategory('视觉')
    const updated = await store.update('qwen4', {
      name: '我的 Qwen4',
      category: '聊天',
      showInSelector: false,
      reasoningDefault: 'high',
    })
    assert.equal(updated?.name, '我的 Qwen4')
    assert.equal(updated?.category, '聊天')
    assert.equal(updated?.showInSelector, false)
    assert.equal(updated?.reasoningDefault, 'high')
    assert.deepEqual(store.listCategories(), ['聊天', '视觉'])

    await store.renameCategory('聊天', '日常')
    assert.deepEqual(store.listCategories(), ['日常', '视觉'])
    assert.equal(store.get('qwen4')?.category, '日常')

    const reloaded = makeStore(dataDir)
    await reloaded.load()
    assert.deepEqual(reloaded.listCategories(), ['日常', '视觉'])
    assert.equal(reloaded.get('qwen4')?.category, '日常')
    assert.equal(reloaded.get('qwen4')?.showInSelector, false)
    assert.equal(reloaded.get('qwen4')?.name, '我的 Qwen4')

    await reloaded.deleteCategory('日常')
    assert.deepEqual(reloaded.listCategories(), ['视觉'])
    assert.equal(reloaded.get('qwen4')?.category, undefined, 'deleting a category only unassigns its models')
    assert.ok(reloaded.get('qwen4'), 'the model survives category deletion')

    const syncStore = makeStore(dataDir)
    syncStore.loadSync()
    assert.deepEqual(syncStore.listCategories(), ['视觉'])
    assert.equal(syncStore.get('qwen4')?.name, '我的 Qwen4')
  } finally {
    await rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('standard chat mode is only allowed for 32K+ models and legacy small-context picks hydrate to light', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-lm-store-'))
  try {
    const store = makeStore(dataDir)
    await store.load()
    const base = {
      name: 'Mode Test',
      source: 'local' as const,
      files: [{ role: 'model' as const, path: '/tmp/mode-test.gguf', sizeBytes: 2048 }],
      primaryFile: '/tmp/mode-test.gguf',
      managed: false,
      verified: true,
    }
    const small = await store.add(store.prepare({ ...base, id: 'small', contextWindow: 8192, mode: 'standard' }))
    assert.equal(small.mode, 'light', 'a 24K standard prompt can never fit an 8K model')
    const large = await store.add(store.prepare({ ...base, id: 'large', contextWindow: 32768, mode: 'standard' }))
    assert.equal(large.mode, 'standard')

    // Simulate a legacy models.json whose small model was saved as standard.
    const file = path.join(dataDir, 'models.json')
    const persisted = JSON.parse(await readFile(file, 'utf8'))
    const row = persisted.models.find((model: { id: string }) => model.id === 'small')
    row.mode = 'standard'
    await writeFile(file, JSON.stringify(persisted), 'utf8')
    const reloaded = makeStore(dataDir)
    await reloaded.load()
    assert.equal(reloaded.get('small')?.mode, 'light')
    assert.equal(reloaded.get('large')?.mode, 'standard')
  } finally {
    await rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
  }
})
