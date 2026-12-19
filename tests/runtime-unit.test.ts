import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import type { InstalledModel } from '../src/shared/contracts.js'
import {
  RuntimeError,
  buildModelsPreset,
  errorMessageOf,
  extractLoadDiagnostic,
  extractRouterModels,
  findRuntimeCandidates,
  isQwen4Model,
  parseVersionOutput,
} from '../src/host/runtime.js'
import {
  HardwareProbeService,
  basicHardwareInfo,
  parseNvidiaSmiOutput,
  parseWindowsVideoControllerJson,
} from '../src/host/hardware.js'
import {
  isProcessAlive,
  spawnOptionsForTree,
  terminateProcessTree,
  waitForChildExit,
} from '../src/host/process-tree.js'

function makeModel(overrides: Partial<InstalledModel> = {}): InstalledModel {
  const primaryFile = overrides.primaryFile ?? path.join(tmpdir(), 'dsh-lm-tests', 'qwen-test.gguf')
  return {
    id: 'qwen-test',
    name: 'Qwen Test',
    source: 'local',
    files: [{ role: 'model', path: primaryFile, sizeBytes: 1234 }],
    primaryFile,
    contextWindow: 4096,
    maxTokens: 256,
    mode: 'light',
    sizeBytes: 1234,
    managed: false,
    verified: true,
    installedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

test('buildModelsPreset writes version, shared defaults and one section per model', () => {
  const rawPath = path.join(tmpdir(), 'dsh lm', 'Qwen3 1.7B.gguf')
  const expectedPath = path.resolve(rawPath).replace(/\\/g, '/')
  const mmproj = path.join(tmpdir(), 'dsh lm', 'mmproj-F16.gguf')
  const model = makeModel({
    id: 'qwen3-test',
    primaryFile: rawPath,
    files: [
      { role: 'model', path: rawPath, sizeBytes: 10 },
      { role: 'mmproj', path: mmproj, sizeBytes: 5 },
    ],
    contextWindow: 2048,
  })
  const preset = buildModelsPreset([model])
  const lines = preset.split('\n')
  assert.equal(lines[0]?.startsWith('#'), true)
  assert.ok(lines.includes('version = 1'))
  assert.ok(lines.includes('[*]'))
  assert.ok(lines.includes('[qwen3-test]'))
  assert.ok(lines.includes(`model = ${expectedPath}`))
  assert.ok(lines.includes('ctx-size = 2048'))
  assert.ok(lines.includes('reasoning-budget = 0'))
  assert.ok(lines.includes(`mmproj = ${path.resolve(mmproj).replace(/\\/g, '/')}`))
  // [*] precedes the model section; version is first.
  assert.ok(preset.indexOf('[*]') < preset.indexOf('[qwen3-test]'))
  assert.ok(preset.indexOf('version = 1') < preset.indexOf('[*]'))
  if (process.platform === 'win32') {
    assert.equal(expectedPath.includes('\\'), false)
    assert.equal(expectedPath.includes('/'), true)
  }
})

test('Qwen4 presets carry the low-memory Engram and MoE offload policy', () => {
  const qwen4 = makeModel({
    id: 'qwen4-test',
    name: 'Qwen4-35B-A3B · UD-IQ2_XXS',
    family: 'Qwen4-35B-A3B',
  })
  const qwen3 = makeModel({ id: 'qwen3-test', name: 'Qwen3-Test', family: 'Qwen3-Test' })
  assert.equal(isQwen4Model(qwen4), true)
  assert.equal(isQwen4Model(qwen3), false)
  assert.equal(isQwen4Model(makeModel({ name: 'Qwen4-35B-A3B · UD-IQ2_XXS' })), true)

  const lines = buildModelsPreset([qwen4]).split('\n')
  for (const line of [
    'load-mode = mmap',
    'lazy-mode = on',
    'override-tensor = per_layer_token_embd=CPU',
    'n-gpu-layers = 99',
    'n-cpu-moe = 41',
    'moe-cache-mib = 2048',
    'fit = on',
    'fit-target = 512',
    'cache-type-k = q8_0',
    'cache-type-v = q8_0',
    'parallel = 1',
  ]) {
    assert.ok(lines.includes(line), `missing Qwen4 preset line: ${line}`)
  }
  assert.ok(lines.includes('reasoning-budget = -1'), 'Qwen4 thinking is controllable per request')
  const qwen3vl = makeModel({ id: 'qwen3vl-test', name: 'Qwen3-VL-8B', family: 'Qwen3-VL-8B' })
  assert.ok(buildModelsPreset([qwen3vl]).includes('reasoning-budget = 0'), 'no fake effort selector for unverified templates')
  assert.equal(buildModelsPreset([qwen3]).includes('lazy-mode = on'), false)
  assert.equal(buildModelsPreset([qwen3]).includes('reasoning-budget = 0'), true)
  const qwen35 = makeModel({ id: 'qwen35-test', name: 'Qwen3.5-4B', family: 'Qwen3.5-4B' })
  const qwen35Preset = buildModelsPreset([qwen35])
  assert.ok(qwen35Preset.includes('reasoning-budget = 512'), 'Qwen3.5 gets a capped thinking budget so the answer fits in 1024 tokens')
  assert.equal(qwen35Preset.includes('lazy-mode = on'), false, 'the Qwen4 low-memory policy does not leak to Qwen3.5')
})

test('buildModelsPreset rejects unsafe ids, duplicates and control characters', () => {
  assert.throws(
    () => buildModelsPreset([makeModel({ id: 'bad]id' })]),
    (error: unknown) => error instanceof RuntimeError && error.code === 'INVALID_MODEL_ID',
  )
  assert.throws(
    () => buildModelsPreset([makeModel({ id: 'newline\nid' })]),
    (error: unknown) => error instanceof RuntimeError && error.code === 'INVALID_MODEL_ID',
  )
  assert.throws(
    () => buildModelsPreset([makeModel({ id: 'dup' }), makeModel({ id: 'dup' })]),
    (error: unknown) => error instanceof RuntimeError && error.code === 'DUPLICATE_MODEL_ID',
  )
  assert.throws(
    () => buildModelsPreset([makeModel({ primaryFile: path.join(tmpdir(), 'bad\nmodel.gguf') })]),
    (error: unknown) => error instanceof RuntimeError && error.code === 'INVALID_MODEL_PATH',
  )
})

test('buildModelsPreset output is deterministic and context defaults sanely', () => {
  const first = makeModel({ id: 'a', contextWindow: 8192 })
  const second = makeModel({ id: 'b', contextWindow: 512.9 })
  const preset = buildModelsPreset([first, second])
  assert.equal(preset, buildModelsPreset([first, second]))
  assert.ok(preset.includes('[a]'))
  assert.ok(preset.includes('[b]'))
  assert.ok(preset.includes('ctx-size = 512'))
  assert.ok(preset.indexOf('[a]') < preset.indexOf('[b]'))
})

test('buildModelsPreset pairs a vision projector path (spaces + Chinese) and omits it for text-only models', () => {
  const dir = path.join(tmpdir(), '视觉 模型 dir')
  const modelPath = path.join(dir, 'SmolVLM-Q8_0.gguf')
  const mmprojPath = path.join(dir, 'mmproj-SmolVLM-f16.gguf')
  const vision = makeModel({
    id: 'vision-test',
    primaryFile: modelPath,
    files: [
      { role: 'model', path: modelPath, sizeBytes: 100 },
      { role: 'mmproj', path: mmprojPath, sizeBytes: 50 },
    ],
    contextWindow: 4096,
  })
  const textOnly = makeModel({ id: 'text-test', primaryFile: path.join(dir, 'text.gguf'), contextWindow: 8192 })
  const preset = buildModelsPreset([vision, textOnly])
  const visionSection = preset.slice(preset.indexOf('[vision-test]'), preset.indexOf('[text-test]'))
  const textSection = preset.slice(preset.indexOf('[text-test]'))
  assert.ok(visionSection.includes(`mmproj = ${path.resolve(mmprojPath).replace(/\\/g, '/')}`))
  assert.ok(visionSection.includes('ctx-size = 4096'))
  assert.equal(visionSection.includes('ctx-size = 8192'), false)
  assert.equal(textSection.includes('mmproj ='), false)
  assert.equal(textSection.includes('ctx-size = 8192'), true)
  // The projector must never be written as a top-level model entry of its own.
  assert.equal(preset.includes('[mmproj'), false)
})

test('parseVersionOutput handles llama.cpp --version text', () => {
  const observed = 'version: 1.1.0-dev (build 12823, commit 3ab385146)\nbuilt with Clang 22.1.8 for Windows x86_64\n'
  assert.deepEqual(parseVersionOutput(observed), { version: '1.1.0-dev', build: '12823' })
  assert.deepEqual(parseVersionOutput('version: 1.2.3\n'), { version: '1.2.3' })
  assert.deepEqual(parseVersionOutput('build 9001'), { build: '9001' })
  assert.deepEqual(parseVersionOutput(''), {})
  assert.deepEqual(parseVersionOutput('garbage output'), {})
})

test('findRuntimeCandidates follows configured → env → dsh tools → installed → PATH', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'dsh-lm-candidates-'))
  try {
    const platform = process.platform
    const exe = platform === 'win32' ? 'llama-server.exe' : 'llama-server'
    const mk = (relative: string): string => {
      const file = path.join(root, relative)
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, 'stub')
      return file
    }
    const configuredDir = path.join(root, 'configured')
    mk(path.join('configured', exe))
    const envExe = mk(path.join('env', exe))
    const dshHome = path.join(root, 'home')
    mk(path.join('home', 'tools', 'llama-b12000', exe))
    mk(path.join('home', 'tools', 'llama-b12823', 'bin', exe))
    const runtimeDir = path.join(root, 'data', 'runtime')
    mk(path.join('data', 'runtime', 'llama-b13000', exe))
    mk(path.join('data', 'runtime', 'llama-b13146', 'bin', exe))
    writeFileSync(path.join(runtimeDir, 'models.ini'), 'version = 1\n')
    const binDir = path.join(root, 'bin')
    mk(path.join('bin', exe))

    const found = findRuntimeCandidates({
      configured: configuredDir,
      envExecutable: envExe,
      dshHome,
      runtimeDir,
      pathEnv: binDir,
      platform,
      cwd: root,
    })
    const summary = found.map(candidate => `${candidate.source}:${path.relative(root, candidate.path).replace(/\\/g, '/')}`)
    assert.deepEqual(summary, [
      `configured:configured/${exe}`,
      `configured:env/${exe}`,
      `dsh-tools:home/tools/llama-b12823/bin/${exe}`,
      `dsh-tools:home/tools/llama-b12000/${exe}`,
      `installed:data/runtime/llama-b13146/bin/${exe}`,
      `installed:data/runtime/llama-b13000/${exe}`,
      `path:bin/${exe}`,
    ])

    // Installed runtime under store.runtimeDir is detected even with no other source.
    const installedOnly = findRuntimeCandidates({
      dshHome: path.join(root, 'empty-home'),
      runtimeDir,
      pathEnv: '',
      platform,
    })
    assert.ok(installedOnly.length >= 2)
    assert.equal(installedOnly.every(candidate => candidate.source === 'installed'), true)
    assert.ok(installedOnly[0]?.path.includes('llama-b13146'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('findRuntimeCandidates also accepts direct installed llamba-server under runtimeDir', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'dsh-lm-candidates-direct-'))
  try {
    const platform = process.platform
    const exe = platform === 'win32' ? 'llama-server.exe' : 'llama-server'
    const runtimeDir = path.join(root, 'runtime')
    mkdirSync(runtimeDir, { recursive: true })
    writeFileSync(path.join(runtimeDir, exe), 'stub')
    const found = findRuntimeCandidates({ dshHome: path.join(root, 'none'), runtimeDir, pathEnv: '', platform })
    assert.equal(found.length, 1)
    assert.equal(found[0]?.source, 'installed')
    assert.equal(found[0]?.path, path.join(runtimeDir, exe))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('extractRouterModels keeps valid entries and status fields', () => {
  const models = extractRouterModels({
    data: [
      { id: 'qwen3-test', status: { value: 'loading', args: ['--ctx-size', '2048'] }, architecture: { input_modalities: ['text'] } },
      { id: 'broken', status: { value: 'unloaded', failed: true, exit_code: 1 } },
      { id: '' },
      null,
      { id: 'loaded-one', status: { value: 'loaded' } },
    ],
  })
  assert.deepEqual(models.map(model => model.id), ['qwen3-test', 'broken', 'loaded-one'])
  assert.equal(models[1]?.status?.failed, true)
  assert.equal(models[1]?.status?.exit_code, 1)
  assert.deepEqual(extractRouterModels({}), [])
  assert.deepEqual(extractRouterModels(null), [])
})

test('extractLoadDiagnostic picks model load errors and ignores noise', () => {
  const log = [
    '0.00.000.100 I srv server_setup: security: no API key is set and CORS allows all origins',
    '0.03.211.148 I srv ensure_model: waiting until model name=qwen3-test is fully loaded...',
    '1.00.411.624 I srv load: --ctx-size',
    '[54536] 0.00.649.869 E gguf_init_from_reader: invalid magic characters: \'not \', expected \'GGUF\'',
    '[54536] 0.00.650.035 E llama_model_load: error loading model: llama_model_loader: failed to load model from C:/tmp/broken.gguf',
    '0.00.649.000 W load: control-looking token: 128247 \'</s>\' was not control-type; this is probably a bug in the model.',
    '[54536] 0.00.650.381 I srv operator(): operator(): cleaning up before exit...',
    '[54536] 0.00.651.812 E srv server_run_i: exiting due to model loading error',
  ].join('\n')
  const picked = extractLoadDiagnostic(log, 'C:/tmp/broken.gguf')
  assert.ok(picked.length >= 2)
  assert.equal(picked.some(line => line.includes('invalid magic characters')), true)
  assert.equal(picked.some(line => line.includes('failed to load model')), true)
  assert.equal(picked.some(line => line.includes('control-looking token')), false)
  assert.equal(picked.every(line => line.length <= 200), true)
  assert.deepEqual(extractLoadDiagnostic('', 'x'), [])
})

test('errorMessageOf reads nested router error bodies', () => {
  assert.equal(errorMessageOf({ status: 404, body: { error: { message: 'File Not Found', code: 404 } }, text: '' }), 'File Not Found')
  assert.equal(errorMessageOf({ status: 500, body: { message: 'boom' }, text: '' }), 'boom')
  assert.equal(errorMessageOf({ status: 500, body: undefined, text: 'plain failure' }), 'plain failure')
  assert.equal(errorMessageOf({ status: 502, body: undefined, text: '' }), 'HTTP 502')
})

test('hardware parsing handles nvidia-smi and Windows CIM output', () => {
  assert.deepEqual(parseNvidiaSmiOutput('NVIDIA GeForce RTX 4060 Laptop GPU, 8188\n'), {
    gpuName: 'NVIDIA GeForce RTX 4060 Laptop GPU',
    vramBytes: 8188 * 1_048_576,
  })
  assert.equal(parseNvidiaSmiOutput('not supported\n'), undefined)
  assert.equal(parseNvidiaSmiOutput(''), undefined)

  const json = JSON.stringify([
    { Name: 'Microsoft Basic Display Adapter', AdapterRAM: null },
    { Name: 'AMD Radeon RX 7600', AdapterRAM: 8_589_934_592 },
    { Name: 'Intel(R) UHD Graphics', AdapterRAM: 1_073_741_824 },
  ])
  assert.deepEqual(parseWindowsVideoControllerJson(json), {
    gpuName: 'AMD Radeon RX 7600',
    vramBytes: 8_589_934_592,
  })
  assert.deepEqual(parseWindowsVideoControllerJson(JSON.stringify({ Name: 'NVIDIA RTX', AdapterRAM: 2_147_483_648 })), {
    gpuName: 'NVIDIA RTX',
    vramBytes: 2_147_483_648,
  })
  assert.equal(parseWindowsVideoControllerJson('not json'), undefined)
})

test('HardwareProbeService samples memory and caches the gpu probe', async () => {
  const base = basicHardwareInfo()
  assert.equal(base.platform, process.platform)
  assert.equal(base.arch, process.arch)
  assert.ok(base.totalMemoryBytes > 0)
  assert.ok(base.freeMemoryBytes >= 0)

  let calls = 0
  const probe = new HardwareProbeService({
    cacheTtlMs: 60_000,
    exec: async (command) => {
      calls += 1
      if (command === 'nvidia-smi') return 'NVIDIA RTX Test, 8192\n'
      throw new Error(`unexpected command ${command}`)
    },
  })
  const first = await probe.sample()
  const second = await probe.sample()
  assert.equal(calls, 1)
  assert.equal(first.gpuName, 'NVIDIA RTX Test')
  assert.equal(first.vramBytes, 8192 * 1_048_576)
  assert.ok(first.totalMemoryBytes > 0)
  assert.equal(second.gpuName, 'NVIDIA RTX Test')
})

test('HardwareProbeService falls back to Windows CIM when nvidia-smi is absent', async () => {
  const commands: string[] = []
  const probe = new HardwareProbeService({
    platform: 'win32',
    cacheTtlMs: 60_000,
    exec: async (command) => {
      commands.push(command)
      if (command === 'nvidia-smi') throw new Error('ENOENT')
      if (command === 'powershell.exe') {
        return JSON.stringify({ Name: 'AMD Radeon RX 7600', AdapterRAM: 8_589_934_592 })
      }
      throw new Error(`unexpected command ${command}`)
    },
  })
  const info = await probe.sample()
  assert.equal(info.gpuName, 'AMD Radeon RX 7600')
  assert.equal(info.vramBytes, 8_589_934_592)
  assert.equal(info.platform, 'win32')
  assert.equal(commands[0], 'nvidia-smi')
  assert.equal(commands.includes('powershell.exe'), true)
})

test('HardwareProbeService never rejects when every probe fails', async () => {
  const probe = new HardwareProbeService({
    platform: 'linux',
    cacheTtlMs: 60_000,
    exec: async () => { throw new Error('no gpu tooling') },
  })
  const info = await probe.sample()
  assert.ok(info.totalMemoryBytes > 0)
  assert.equal(info.gpuName, undefined)
  assert.equal(info.vramBytes, undefined)
})

test('process-tree spawn options and termination stop a real child tree', async () => {
  assert.deepEqual(spawnOptionsForTree('win32'), { detached: false, windowsHide: true })
  assert.deepEqual(spawnOptionsForTree('linux'), { detached: true, windowsHide: true })
  assert.equal(isProcessAlive(process.pid), true)

  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: 'ignore',
    ...spawnOptionsForTree(process.platform),
  })
  try {
    await delay(250)
    assert.ok(typeof child.pid === 'number' && child.pid > 0)
    assert.equal(isProcessAlive(child.pid), true)
    await terminateProcessTree(child.pid, { platform: process.platform, graceMs: 400, waitMs: 4_000 })
    assert.equal(await waitForChildExit(child, 3_000), true)
    assert.equal(isProcessAlive(child.pid), false)
  } finally {
    if (typeof child.pid === 'number' && isProcessAlive(child.pid)) {
      try {
        process.kill(child.pid, 'SIGKILL')
      } catch {
        // Best-effort test cleanup.
      }
    }
  }
})

test('terminateProcessTree is a no-op for an already-gone PID', async () => {
  // Pick a PID that is certainly not a live process on this host.
  let candidate = 2_000_000_000
  while (candidate > 1_000_000 && isProcessAlive(candidate)) candidate -= 1
  await terminateProcessTree(candidate, { platform: process.platform, graceMs: 10, waitMs: 100 })
})
