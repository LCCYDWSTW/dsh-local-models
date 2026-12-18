/**
 * Local GGUF import tests (no network): text-only legacy import, paired main
 * model + mmproj projector import, validation errors, duplicate handling and
 * the no-copy guarantee for external files.
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { resolveConfig, type ResolvedConfig } from '../src/host/config.js'
import { HttpError } from '../src/host/http.js'
import { importLocalGguf } from '../src/host/import.js'
import { ModelStore } from '../src/host/store.js'

function ggufFile(size: number, seed = 1): Buffer {
  assert.ok(size >= 8)
  const buf = Buffer.alloc(size)
  buf.write('GGUF', 0, 'ascii')
  buf.writeUInt32LE(3, 4)
  // A few harmless bytes so the files are not identical; header parsing stops
  // safely because tensor/metadata counts are zero.
  for (let i = 8; i < Math.min(size, 24); i += 1) buf[i] = (seed * 31 + i) & 0xff
  return buf
}

async function expectImportError(promise: Promise<unknown>, status: number, code: string, fragment?: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof HttpError, `expected HttpError, got ${String(error)}`)
    assert.equal(error.status, status)
    assert.equal(error.code, code)
    if (fragment !== undefined) assert.ok(error.message.includes(fragment), `message "${error.message}" should include "${fragment}"`)
    return true
  })
}

interface Fixture {
  root: string
  dir: string
  dataDir: string
  store: ModelStore
  config: ResolvedConfig
  mainPath: string
  mainBytes: Buffer
  mmprojPath: string
  mmprojBytes: Buffer
  secondModel: string
  thirdModel: string
  projectorNamed: string
  plainOther: string
  nonGguf: string
  tiny: string
  badHeader: string
  projectorDir: string
  missingMmproj: string
  cleanup: () => Promise<void>
}

async function makeFixture(): Promise<Fixture> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-lm-import-'))
  const dir = path.join(root, 'files')
  await mkdir(dir, { recursive: true })
  const mainPath = path.join(dir, 'Qwen2.5-VL-7B-Instruct-Q4_K_M.gguf')
  const mainBytes = ggufFile(96 * 1024, 3)
  const mmprojPath = path.join(dir, 'mmproj-F16.gguf')
  const mmprojBytes = ggufFile(32 * 1024, 5)
  const secondModel = path.join(dir, 'Demo-7B-Q4_K_M.gguf')
  const thirdModel = path.join(dir, 'Another-7B-Q4_K_M.gguf')
  const projectorNamed = path.join(dir, 'Qwen2.5-VL-7B-Instruct-mmproj-F16.gguf')
  const plainOther = path.join(dir, 'other.gguf')
  const nonGguf = path.join(dir, 'weights.bin')
  const tiny = path.join(dir, 'tiny-mmproj.gguf')
  const badHeader = path.join(dir, 'bad-mmproj.gguf')
  const projectorDir = path.join(dir, 'mmproj-dir.gguf')
  const missingMmproj = path.join(dir, 'mmproj-missing.gguf')

  await writeFile(mainPath, mainBytes)
  await writeFile(mmprojPath, mmprojBytes)
  await writeFile(secondModel, ggufFile(40 * 1024, 7))
  await writeFile(thirdModel, ggufFile(48 * 1024, 9))
  await writeFile(projectorNamed, ggufFile(24 * 1024, 11))
  await writeFile(plainOther, ggufFile(8 * 1024, 13))
  await writeFile(nonGguf, Buffer.alloc(2048, 0x41))
  await writeFile(tiny, ggufFile(512, 15))
  await writeFile(badHeader, Buffer.concat([Buffer.from('NOPE', 'ascii'), Buffer.alloc(2040, 0x42)]))
  await mkdir(projectorDir, { recursive: true })

  const dataDir = path.join(root, 'data')
  const store = new ModelStore({ dataDir, defaultContextWindow: 8192, defaultMaxTokens: 1024, defaultMode: 'light' })
  await store.load()
  const config = resolveConfig({ dataDir })
  return {
    root,
    dir,
    dataDir,
    store,
    config,
    mainPath,
    mainBytes,
    mmprojPath,
    mmprojBytes,
    secondModel,
    thirdModel,
    projectorNamed,
    plainOther,
    nonGguf,
    tiny,
    badHeader,
    projectorDir,
    missingMmproj,
    cleanup: async () => {
      await rm(root, { recursive: true, force: true }).catch(() => undefined)
    },
  }
}

test('imports a local model with its mmproj projector: records both files, copies nothing', async () => {
  const f = await makeFixture()
  try {
    const outcome = await importLocalGguf(f.store, f.config, { path: f.mainPath, mmprojPath: f.mmprojPath })
    const model = outcome.model
    assert.equal(model.source, 'local')
    assert.equal(model.managed, false)
    assert.equal(model.verified, true)
    assert.equal(model.primaryFile, f.mainPath)
    assert.equal(model.files.length, 2)
    assert.deepEqual(model.files, [
      { role: 'model', path: f.mainPath, sizeBytes: f.mainBytes.length },
      { role: 'mmproj', path: f.mmprojPath, sizeBytes: f.mmprojBytes.length },
    ])
    assert.deepEqual(model.inputModalities, ['text', 'image'])
    assert.equal(model.sizeBytes, f.mainBytes.length + f.mmprojBytes.length)
    assert.equal(outcome.usedContextWindow, 8192)
    assert.equal(outcome.model.id, 'qwen2-5-vl-7b-instruct-q4-k-m')

    // No copy/move: the original files are untouched and models/ stays empty.
    assert.deepEqual(await readFile(f.mainPath), f.mainBytes)
    assert.deepEqual(await readFile(f.mmprojPath), f.mmprojBytes)
    assert.deepEqual(await readdir(path.join(f.dataDir, 'models')), [])
    assert.deepEqual((await readdir(f.dataDir)).sort(), ['downloads', 'logs', 'models', 'partial', 'runtime', 'models.json'].sort())

    // Persisted record keeps roles, primaryFile, total size and modalities.
    const persisted = JSON.parse(await readFile(path.join(f.dataDir, 'models.json'), 'utf8'))
    assert.equal(persisted.models.length, 1)
    assert.deepEqual(persisted.models[0].files, model.files)
    assert.equal(persisted.models[0].primaryFile, f.mainPath)
    assert.deepEqual(persisted.models[0].inputModalities, ['text', 'image'])
    assert.equal(persisted.models[0].sizeBytes, f.mainBytes.length + f.mmprojBytes.length)

    // A fresh store reloads the exact same pairing.
    const store2 = new ModelStore({ dataDir: f.dataDir, defaultContextWindow: 8192, defaultMaxTokens: 1024, defaultMode: 'light' })
    await store2.load()
    const reloaded = store2.get(model.id)!
    assert.ok(reloaded)
    assert.deepEqual(reloaded.files, model.files)
    assert.deepEqual(reloaded.inputModalities, ['text', 'image'])
    assert.equal(reloaded.primaryFile, f.mainPath)
    assert.equal(reloaded.managed, false)
  } finally {
    await f.cleanup()
  }
})

test('without mmprojPath (or with a blank one) import stays text-only and unchanged', async () => {
  const f = await makeFixture()
  try {
    const plain = await importLocalGguf(f.store, f.config, { path: f.mainPath })
    assert.equal(plain.model.files.length, 1)
    assert.deepEqual(plain.model.files, [{ role: 'model', path: f.mainPath, sizeBytes: f.mainBytes.length }])
    assert.equal(plain.model.primaryFile, f.mainPath)
    assert.equal(plain.model.sizeBytes, f.mainBytes.length)
    assert.deepEqual(plain.model.inputModalities, ['text'])
    assert.equal(plain.model.managed, false)
    assert.equal(plain.model.verified, true)

    // A whitespace-only mmprojPath is treated as "not provided".
    const blank = await importLocalGguf(f.store, f.config, { path: f.secondModel, mmprojPath: '   ' })
    assert.equal(blank.model.files.length, 1)
    assert.deepEqual(blank.model.files[0], { role: 'model', path: f.secondModel, sizeBytes: (await readFile(f.secondModel)).length })
    assert.deepEqual(blank.model.inputModalities, ['text'])
    assert.equal(blank.model.primaryFile, f.secondModel)
    assert.equal(f.store.list().length, 2)
    assert.deepEqual(await readdir(path.join(f.dataDir, 'models')), [])
  } finally {
    await f.cleanup()
  }
})

test('rejects invalid mmprojPath values with precise 400 errors and records nothing', async () => {
  const f = await makeFixture()
  try {
    const cases: Array<{ label: string; mmprojPath: string; code: string; fragment?: string }> = [
      { label: 'relative path', mmprojPath: 'mmproj-F16.gguf', code: 'INVALID_PATH', fragment: '绝对路径' },
      { label: 'not a .gguf', mmprojPath: f.nonGguf, code: 'INVALID_PATH', fragment: '.gguf' },
      { label: 'missing file', mmprojPath: f.missingMmproj, code: 'MMPROJ_NOT_FOUND', fragment: '找不到视觉投影文件' },
      { label: 'directory', mmprojPath: f.projectorDir, code: 'INVALID_PATH', fragment: '不是文件' },
      { label: 'too small', mmprojPath: f.tiny, code: 'INVALID_MODEL', fragment: '过小' },
      { label: 'bad GGUF header', mmprojPath: f.badHeader, code: 'NOT_A_GGUF', fragment: '视觉投影' },
      { label: 'name not mmproj/projector', mmprojPath: f.plainOther, code: 'INVALID_PATH', fragment: 'mmproj 或 projector' },
      { label: 'same file as the main model', mmprojPath: f.mainPath, code: 'INVALID_REQUEST', fragment: '同一个文件' },
    ]
    for (const entry of cases) {
      await expectImportError(importLocalGguf(f.store, f.config, { path: f.mainPath, mmprojPath: entry.mmprojPath }), 400, entry.code, entry.fragment)
      assert.equal(f.store.list().length, 0, entry.label)
      assert.deepEqual(await readdir(path.join(f.dataDir, 'models')), [], entry.label)
    }
    assert.equal(existsSync(path.join(f.dataDir, 'models.json')), false, 'failed imports must not persist anything')
    assert.deepEqual(await readFile(f.mainPath), f.mainBytes, 'main file must be untouched by failed imports')
  } finally {
    await f.cleanup()
  }
})

test('rejects a projector as the main model, including when a mmprojPath is also supplied', async () => {
  const f = await makeFixture()
  try {
    await expectImportError(importLocalGguf(f.store, f.config, { path: f.projectorNamed }), 400, 'INVALID_PATH', '视觉投影')
    await expectImportError(importLocalGguf(f.store, f.config, { path: f.projectorNamed, mmprojPath: f.mmprojPath }), 400, 'INVALID_PATH', '视觉投影')
    await expectImportError(importLocalGguf(f.store, f.config, { path: f.mmprojPath, mmprojPath: f.secondModel }), 400, 'INVALID_PATH', '视觉投影')
    // Legacy main-path validation still works.
    await expectImportError(importLocalGguf(f.store, f.config, { path: 'relative.gguf' }), 400, 'INVALID_PATH', '绝对路径')
    await expectImportError(importLocalGguf(f.store, f.config, { path: path.join(f.dir, 'missing.gguf') }), 400, 'MODEL_NOT_FOUND', '找不到模型文件')
    await expectImportError(importLocalGguf(f.store, f.config, { path: f.nonGguf }), 400, 'INVALID_PATH', '.gguf')
    const fakeMain = path.join(f.dir, 'fake-main.gguf')
    await writeFile(fakeMain, Buffer.concat([Buffer.from('NOPE', 'ascii'), Buffer.alloc(2040, 0x43)]))
    await expectImportError(importLocalGguf(f.store, f.config, { path: fakeMain }), 400, 'NOT_A_GGUF', 'GGUF')
    assert.equal(f.store.list().length, 0)
  } finally {
    await f.cleanup()
  }
})

test('duplicate primary model stays ALREADY_IMPORTED (even if previously text-only); an already-paired mmproj conflicts', async () => {
  const f = await makeFixture()
  try {
    const textOnly = await importLocalGguf(f.store, f.config, { path: f.mainPath })
    assert.deepEqual(textOnly.model.inputModalities, ['text'])

    // Same primary model, now with a projector: reject and leave the old record untouched.
    await expectImportError(importLocalGguf(f.store, f.config, { path: f.mainPath, mmprojPath: f.mmprojPath }), 409, 'ALREADY_IMPORTED', '已经导入')
    const stored = f.store.get(textOnly.model.id)!
    assert.equal(stored.files.length, 1)
    assert.deepEqual(stored.files[0]!.role, 'model')
    assert.deepEqual(stored.inputModalities, ['text'])
    assert.equal(stored.sizeBytes, f.mainBytes.length)

    // Pair the projector with a second model, then refuse to reuse it for a third model.
    const paired = await importLocalGguf(f.store, f.config, { path: f.secondModel, mmprojPath: f.mmprojPath })
    assert.deepEqual(paired.model.inputModalities, ['text', 'image'])
    assert.equal(paired.model.files.length, 2)
    await expectImportError(importLocalGguf(f.store, f.config, { path: f.thirdModel, mmprojPath: f.mmprojPath }), 409, 'ALREADY_IMPORTED', '视觉投影文件已经与已导入模型')
    assert.equal(f.store.list().length, 2)
    assert.equal(f.store.list().some(model => model.primaryFile === f.thirdModel), false)

    // The same main model without a projector is still a duplicate.
    await expectImportError(importLocalGguf(f.store, f.config, { path: f.secondModel }), 409, 'ALREADY_IMPORTED')
    assert.equal(f.store.list().length, 2)
  } finally {
    await f.cleanup()
  }
})
