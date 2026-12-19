/**
 * Managed llama.cpp `llama-server` router runtime.
 *
 * One lazily started router process serves every installed model. The router
 * owns model loading: models are described by a generated INI preset, loaded
 * through `POST /models/load`, unloaded through `POST /models/unload?wait=1`,
 * and observed through `GET /models`. Each loaded model runs as a child
 * process, so tearing down the router terminates the whole tree and returns
 * VRAM deterministically.
 *
 * The runtime never exposes its loopback port through `RuntimeInfo` and never
 * logs or returns the random API key except through
 * `ensureModelLoaded()`'s authenticated {@link RuntimeEndpoint}.
 */
import { execFile, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, openSync, readdirSync, statSync } from 'node:fs'
import { appendFile, mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
import { promisify } from 'node:util'

import type {
  HardwareInfo,
  InstalledModel,
  RuntimeEndpoint,
  RuntimeInfo,
  RuntimeModelStatus,
  RuntimeStateEntry,
} from '../shared/contracts.js'
import type { ResolvedConfig } from './config.js'
import { isToggleReasoningModel, QWEN35_THINKING_BUDGET, supportsReasoning } from '../shared/reasoning.js'
import { createHardwareProbe, basicHardwareInfo } from './hardware.js'
import {
  sleep,
  spawnOptionsForTree,
  terminateProcessTree,
  waitForChildExit,
} from './process-tree.js'
import type { HardwareProbe, Logger, RuntimeManager } from './runtime-contract.js'
import type { ModelStore } from './store.js'

const execFileAsync = promisify(execFile)

/** Preset file generated below `store.runtimeDir`. */
export const RUNTIME_PRESET_FILE = 'models.ini'
/** Append-only router log below `store.logsDir`. */
export const RUNTIME_LOG_FILE = 'runtime.log'

/** Ids written into INI section headers; matches ids minted by `store.slugify`. */
const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

const ROUTER_HOST = '127.0.0.1'
const DEFAULT_POLL_INTERVAL_MS = 150
const DEFAULT_UNLOAD_TIMEOUT_MS = 20_000
const LOG_ROTATE_BYTES = 4 * 1024 * 1024
const LOG_DIAGNOSTIC_BYTES = 32 * 1024

/** Error raised by runtime operations with a stable machine code. */
export class RuntimeError extends Error {
  readonly code: string

  constructor(message: string, code = 'RUNTIME_ERROR', options?: ErrorOptions) {
    super(message, options)
    this.name = 'RuntimeError'
    this.code = code
  }
}

/** Create an `AbortError` that mirrors the platform DOMException shape. */
export function createAbortError(message = '操作已取消'): Error {
  const error = new Error(message)
  error.name = 'AbortError'
  ;(error as Error & { code?: string }).code = 'ABORT_ERR'
  return error
}

/** The source labels {@link RuntimeInfo.source} can carry for a found runtime. */
export type RuntimeCandidateSource = Exclude<NonNullable<RuntimeInfo['source']>, 'none'>

/** One executable candidate in detection priority order. */
export interface RuntimeCandidate {
  path: string
  source: RuntimeCandidateSource
}

/** Inputs to candidate discovery (pure filesystem inspection, no execution). */
export interface RuntimeCandidateSearch {
  /** Explicit `runtime.executable` from configuration. */
  configured?: string
  /** `DSH_LLAMA_SERVER` environment override. */
  envExecutable?: string
  /** DSH home (its `tools/llama-*` installs are searched). */
  dshHome: string
  /** Managed runtime directory written by the runtime installer. */
  runtimeDir: string
  /** PATH value searched last. */
  pathEnv?: string
  /** Target platform, defaults to the running platform. */
  platform?: NodeJS.Platform
  /** Base directory for relative configured paths. */
  cwd?: string
}

/** Result of probing one candidate with `--version`. */
export interface RuntimeProbeResult extends RuntimeCandidate {
  ok: boolean
  version?: string
  build?: string
  detail?: string
}

/** One model entry returned by the router's `GET /models`. */
export interface RouterModelStatus {
  value?: string
  failed?: boolean
  exit_code?: number
  args?: string[]
}

/** Router-reported model facts (only the fields this runtime consumes). */
export interface RouterModel {
  id: string
  status?: RouterModelStatus
  architecture?: {
    input_modalities?: string[]
    output_modalities?: string[]
  }
}

/** Parsed `--version` output. */
export interface RuntimeVersionInfo {
  version?: string
  build?: string
}

/** Options accepted by {@link LocalModelsRuntime}. */
export interface RuntimeManagerOptions {
  config: ResolvedConfig
  store: ModelStore
  logger?: Logger
  /** Hardware probe used by `init`/`sampleHardware`; defaults to the cached probe. */
  hardware?: HardwareProbe
  /** Injectable clock-free fetch for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch
  /** Override target platform for tests. */
  platform?: NodeJS.Platform
  /** Environment used for detection and PATH lookup; defaults to `process.env`. */
  env?: NodeJS.ProcessEnv
  /** Override router startup timeout; defaults to `runtime.startupTimeoutSeconds * 1000`. */
  routerStartTimeoutMs?: number
  /** Override model load timeout; defaults to `runtime.startupTimeoutSeconds * 1000`. */
  loadTimeoutMs?: number
  /** Override unload wait budget; defaults to 20 seconds. */
  unloadTimeoutMs?: number
  /** Override status poll interval; defaults to 150 ms. */
  pollIntervalMs?: number
}

/** Minimal FIFO async queue so router lifecycle operations never interleave. */
class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve()

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task)
    this.tail = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }
}

/** Trim a single-line diagnostic message. */
function oneLine(value: string, max = 240): string {
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

/**
 * Normalize a path for an INI value: absolute, forward slashes, no control
 * characters. Values with newlines would otherwise inject preset sections.
 */
export function toPresetPath(filePath: string): string {
  const absolute = path.resolve(filePath)
  if (/[\r\n\0]/.test(absolute)) {
    throw new RuntimeError('模型路径包含不能写入预设的控制字符', 'INVALID_MODEL_PATH')
  }
  return absolute.replace(/\\/g, '/')
}

/**
 * Generate the router preset (`models.ini`).
 *
 * `[*]` carries defaults shared by every model; each `[id]` section names the
 * absolute `.gguf` path (forward slashes), pins the model's context window and
 * disables thinking (`reasoning-budget = 0`). A declared `mmproj` file is
 * forwarded through the same-named CLI option so vision-capable models load
 * their projector.
 */
export function buildModelsPreset(models: readonly InstalledModel[]): string {
  const lines: string[] = [
    '# Generated by dsh-local-models. Changes are overwritten when models reload.',
    'version = 1',
    '',
    '[*]',
  ]
  const seen = new Set<string>()
  for (const model of models) {
    if (!MODEL_ID_PATTERN.test(model.id)) {
      throw new RuntimeError(`模型 id "${model.id}" 含有不能写入预设的字符`, 'INVALID_MODEL_ID')
    }
    if (seen.has(model.id)) {
      throw new RuntimeError(`模型 id "${model.id}" 在预设中重复`, 'DUPLICATE_MODEL_ID')
    }
    seen.add(model.id)
    const ctxSize = Math.max(1, Math.floor(Number.isFinite(model.contextWindow) ? model.contextWindow : 8192))
    const mmproj = model.files.find(file => file.role === 'mmproj')
    lines.push(
      '',
      `[${model.id}]`,
      `model = ${toPresetPath(model.primaryFile)}`,
      `ctx-size = ${ctxSize}`,
    )
    // Thinking-capable families are driven per request through the DSH
    // reasoning selector. Qwen4 levels are unrestricted (-1); Qwen3.5's
    // binary switch gets a 512-token thinking cap so its answer still fits
    // inside the default 1024-token reply. Everything else keeps immediate end.
    lines.push(supportsReasoning(model)
      ? (isToggleReasoningModel(model) ? `reasoning-budget = ${QWEN35_THINKING_BUDGET}` : 'reasoning-budget = -1')
      : 'reasoning-budget = 0')
    if (mmproj !== undefined) lines.push(`mmproj = ${toPresetPath(mmproj.path)}`)
    if (isQwen4Model(model)) {
      // Qwen4-35B-A3B keeps a ~20B Engram table in its trailing shard and a
      // large routed-expert set in every layer. Reading Engram lazily from SSD
      // and caching routed experts on the GPU lets the 8 GB VRAM + 16 GB RAM
      // class of laptops load it at all. These were verified on this runtime
      // (b13146) with UD-IQ2_XXS: ~4.1 GiB VRAM, ~33 s first load, and short
      // replies after the first prompt. Without them the 8 GB machine cannot
      // hold the model.
      lines.push(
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
      )
    }
  }
  lines.push('')
  return lines.join('\n')
}

/**
 * Qwen4 needs an Engram-aware lazy loader and a routed-expert offload policy
 * to fit on consumer hardware. The current runtime only has a low-memory
 * preset for this family; every other model keeps the default placement.
 */
export function isQwen4Model(model: Pick<InstalledModel, 'name' | 'family'>): boolean {
  return /qwen4/i.test(model.family ?? '') || /qwen4/i.test(model.name)
}

/**
 * Parse `llama-server --version` output.
 * Example: `version: 1.1.0-dev (build 12823, commit 3ab385146)`.
 */
export function parseVersionOutput(output: string): RuntimeVersionInfo {
  const info: RuntimeVersionInfo = {}
  const full = /version\s*:\s*([^\s()]+)[^\r\n]*?\(\s*build\s+([^,)\s]+)/i.exec(output)
  if (full !== null) {
    return { version: full[1], build: full[2] }
  }
  const version = /version\s*:\s*([^\s()]+)/i.exec(output)
  if (version !== null) info.version = version[1]
  const build = /\bbuild\s+([0-9][0-9A-Za-z._-]*)/i.exec(output)
  if (build !== null) info.build = build[1]
  return info
}

function isRegularFile(file: string): boolean {
  try {
    return statSync(file).isFile()
  } catch {
    return false
  }
}

function exeNamesFor(platform: NodeJS.Platform): string[] {
  return platform === 'win32' ? ['llama-server.exe'] : ['llama-server']
}

function fileIfExecutable(file: string, platform: NodeJS.Platform): string | undefined {
  if (isRegularFile(file)) return file
  if (platform === 'win32' && !/\.exe$/i.test(file) && isRegularFile(`${file}.exe`)) return `${file}.exe`
  return undefined
}

/** Expand one configured path: executable file, `.exe` suffix, or a directory containing it. */
function expandExecutableInput(raw: string, platform: NodeJS.Platform, cwd: string): string[] {
  const clean = raw.trim().replace(/^"(.*)"$/, '$1')
  if (clean.length === 0) return []
  const base = path.resolve(cwd, clean)
  const direct = fileIfExecutable(base, platform)
  if (direct !== undefined) return [direct]
  const found: string[] = []
  for (const name of exeNamesFor(platform)) {
    for (const rel of [name, path.join('bin', name)]) {
      const hit = fileIfExecutable(path.join(base, rel), platform)
      if (hit !== undefined && !found.includes(hit)) found.push(hit)
    }
  }
  return found
}

/** Numeric build hint from a directory/relative path (`llama-b12823` → 12823). */
function buildScore(text: string): number {
  let best = 0
  for (const match of text.matchAll(/(\d{2,})/g)) {
    const value = Number(match[1])
    if (Number.isFinite(value) && value > best) best = value
  }
  return best
}

/** Executables under `$DSH_HOME/tools/llama-*`, newest build first. */
function toolsCandidates(dshHome: string, platform: NodeJS.Platform): string[] {
  const toolsDir = path.join(dshHome, 'tools')
  let entries: import('node:fs').Dirent[]
  try {
    entries = readdirSync(toolsDir, { withFileTypes: true })
  } catch {
    return []
  }
  const dirs = entries
    .filter(entry => entry.isDirectory() && /^llama/i.test(entry.name))
    .map(entry => ({ name: entry.name, full: path.join(toolsDir, entry.name) }))
    .sort((left, right) => buildScore(right.name) - buildScore(left.name) || right.name.localeCompare(left.name))
  const found: string[] = []
  const names = exeNamesFor(platform)
  for (const dir of dirs) {
    for (const rel of [...names, ...names.map(name => path.join('bin', name))]) {
      const hit = fileIfExecutable(path.join(dir.full, rel), platform)
      if (hit !== undefined && !found.includes(hit)) found.push(hit)
    }
  }
  return found
}

/** Executables installed by the managed installer below `store.runtimeDir`, newest first. */
function installedCandidates(runtimeDir: string, platform: NodeJS.Platform): string[] {
  const names = exeNamesFor(platform).map(name => name.toLowerCase())
  const hits: Array<{ file: string; score: number; mtime: number }> = []
  const visited = new Set<string>()
  let entriesSeen = 0
  const visit = (dir: string, depth: number): void => {
    if (depth < 0 || entriesSeen > 2500) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (++entriesSeen > 2500) return
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (depth > 0) visit(full, depth - 1)
        continue
      }
      if (!entry.isFile() && !entry.isSymbolicLink()) continue
      const lower = entry.name.toLowerCase()
      if (platform === 'win32' ? !names.includes(lower) : !exeNamesFor(platform).includes(entry.name)) continue
      let mtime = 0
      try {
        mtime = statSync(full).mtimeMs
      } catch {
        continue
      }
      const relative = path.relative(runtimeDir, full)
      hits.push({ file: full, score: buildScore(relative), mtime })
    }
  }
  visit(runtimeDir, 4)
  hits.sort((left, right) => right.score - left.score || right.mtime - left.mtime || left.file.localeCompare(right.file))
  return hits.map(hit => hit.file)
}

/** `llama-server` entries on PATH, in PATH order. */
function pathCandidates(pathEnv: string, platform: NodeJS.Platform): string[] {
  const names = exeNamesFor(platform)
  const found: string[] = []
  for (const rawDir of pathEnv.split(path.delimiter)) {
    const dir = rawDir.trim().replace(/^"(.*)"$/, '$1')
    if (dir.length === 0) continue
    for (const name of names) {
      const hit = fileIfExecutable(path.join(dir, name), platform)
      if (hit !== undefined && !found.includes(hit)) found.push(hit)
    }
  }
  return found
}

/**
 * Resolve executable candidates in the required priority order without
 * executing anything:
 *   1. `runtime.executable`
 *   2. `DSH_LLAMA_SERVER`
 *   3. `$DSH_HOME/tools/llama-<build>/llama-server(.exe)` (also `bin/`)
 *   4. managed installs below `store.runtimeDir`
 *   5. `PATH`
 */
export function findRuntimeCandidates(search: RuntimeCandidateSearch): RuntimeCandidate[] {
  const platform = search.platform ?? process.platform
  const cwd = search.cwd ?? process.cwd()
  const candidates: RuntimeCandidate[] = []
  const seen = new Set<string>()
  const add = (file: string | undefined, source: RuntimeCandidateSource): void => {
    if (file === undefined) return
    const key = platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file)
    if (seen.has(key)) return
    seen.add(key)
    candidates.push({ path: path.resolve(file), source })
  }
  for (const file of expandExecutableInput(search.configured ?? '', platform, cwd)) add(file, 'configured')
  for (const file of expandExecutableInput(search.envExecutable ?? '', platform, cwd)) add(file, 'configured')
  for (const file of toolsCandidates(search.dshHome, platform)) add(file, 'dsh-tools')
  for (const file of installedCandidates(search.runtimeDir, platform)) add(file, 'installed')
  for (const file of pathCandidates(search.pathEnv ?? '', platform)) add(file, 'path')
  return candidates
}

/** Run `--version` against one candidate and parse its version/build. */
export async function probeRuntimeCandidate(
  candidate: RuntimeCandidate,
  timeoutMs = 5_000,
): Promise<RuntimeProbeResult> {
  try {
    const { stdout, stderr } = await execFileAsync(candidate.path, ['--version'], {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 256 * 1024,
      encoding: 'utf8',
    })
    const output = `${stdout ?? ''}\n${stderr ?? ''}`
    const parsed = parseVersionOutput(output)
    const ok = parsed.version !== undefined || parsed.build !== undefined
    return {
      ...candidate,
      ok,
      ...parsed,
      ...(ok ? {} : { detail: oneLine(output) || '--version 未返回版本信息' }),
    }
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; message?: string; killed?: boolean }
    const output = `${failure.stdout ?? ''}\n${failure.stderr ?? ''}`
    const parsed = parseVersionOutput(output)
    const ok = parsed.version !== undefined && parsed.build !== undefined
    return {
      ...candidate,
      ok,
      ...parsed,
      ...(ok
        ? {}
        : {
            detail: failure.killed === true
              ? `--version 超时（${timeoutMs} ms）`
              : oneLine(oneLine(output) || failure.message || String(error)),
          }),
    }
  }
}

/** Extract the model array from a router `/models` or `/v1/models` JSON body. */
export function extractRouterModels(body: unknown): RouterModel[] {
  if (body === null || typeof body !== 'object') return []
  const data = (body as { data?: unknown }).data
  if (!Array.isArray(data)) return []
  const models: RouterModel[] = []
  for (const item of data) {
    if (item === null || typeof item !== 'object') continue
    const entry = item as { id?: unknown; status?: unknown; architecture?: unknown }
    if (typeof entry.id !== 'string' || entry.id.length === 0) continue
    const status = entry.status !== null && typeof entry.status === 'object'
      ? entry.status as RouterModelStatus
      : undefined
    models.push({
      id: entry.id,
      ...status === undefined ? {} : { status },
      ...entry.architecture !== null && typeof entry.architecture === 'object'
        ? { architecture: entry.architecture as RouterModel['architecture'] }
        : {},
    })
  }
  return models
}

/** Strip log prefixes from one llama.cpp log line. */
function cleanLogLine(line: string): string {
  return line
    .replace(/^\[\d+\]\s*/, '')
    .replace(/^\d+(?:\.\d+){2,}\s+[A-Z]\s+\S+\s+/, '')
    .trim()
    .slice(0, 200)
}

const LOG_NOISE = /(control-looking token|resolve_fused_ops|flash attention|no api key is set|init_listene|server_setup: security|common_params_print_info|llama_server: initializing|verbosity =|n_threads =)/i

/**
 * Pick the most useful error lines out of a llama.cpp log slice. Used to turn
 * a router-reported `failed: true` (which only carries an exit code) into a
 * diagnosis the management page can show.
 */
export function extractLoadDiagnostic(logText: string, modelPath?: string): string[] {
  if (logText.length === 0) return []
  const lines = logText.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0)
  const errors = lines.filter(line =>
    /(error|failed|invalid|out of memory|unable to|cannot|unsupported|not supported|exited with status|not found|no such file)/i.test(line)
    && !LOG_NOISE.test(line),
  )
  let picked = errors.slice(-4)
  if (picked.length === 0 && modelPath !== undefined) {
    const needle = (path.basename(modelPath) || modelPath).toLowerCase()
    picked = lines.filter(line => line.toLowerCase().includes(needle)).slice(-2)
  }
  return picked.map(cleanLogLine).filter(line => line.length > 0).slice(-4)
}

/** Find one free loopback port by binding an ephemeral listener. */
export async function findFreeLoopbackPort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, ROUTER_HOST, () => {
      const address = server.address()
      const port = address !== null && typeof address === 'object' ? address.port : undefined
      server.close((error) => {
        if (error !== undefined) reject(error)
        else if (port !== undefined && Number.isInteger(port)) resolve(port)
        else reject(new Error('无法获取回环端口'))
      })
    })
  })
}

/** Race an already-started operation against an abort signal. */
async function raceAbort<T>(operation: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return await operation
  if (signal.aborted) throw createAbortError()
  return await new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(createAbortError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
    operation.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

/**
 * Default implementation of {@link RuntimeManager}.
 *
 * Typical wiring:
 * ```ts
 * const runtime = new LocalModelsRuntime({ config, store, logger })
 * await runtime.init()
 * const endpoint = await runtime.ensureModelLoaded(modelId, signal)
 * ```
 */
export class LocalModelsRuntime implements RuntimeManager {
  /** Hardware probe exposed for the management page (`init` caches one sample). */
  readonly hardware: HardwareProbe
  /** Generated preset path shown in diagnostics. */
  readonly presetFile: string
  /** Router log file (stdout/stderr of the router and its model children). */
  readonly logFile: string

  private readonly config: ResolvedConfig
  private readonly store: ModelStore
  private readonly logger?: Logger
  private readonly fetchImpl: typeof fetch
  private readonly platform: NodeJS.Platform
  private readonly env: NodeJS.ProcessEnv
  private readonly routerStartTimeoutMs: number
  private readonly loadTimeoutMs: number
  private readonly unloadTimeoutMs: number
  private readonly pollIntervalMs: number

  private readonly lifecycleChain = new SerialQueue()
  private readonly loadChain = new SerialQueue()

  private initialized = false
  private initPromise?: Promise<void>
  private disposed = false
  private disposePromise?: Promise<void>

  private detected?: {
    executablePath?: string
    version?: string
    build?: string
    source: RuntimeInfo['source']
  }
  private detectionMessage?: string

  private router?: ChildProcess
  private startingRouter?: ChildProcess
  private routerHealthy = false
  private routerBaseUrl?: string
  private routerApiKey?: string
  private routerExitMessage?: string
  private routerStatusMessage?: string
  private routerLaunchError?: Error
  /** Incremented whenever a new router process is spawned; detects restarts during a load. */
  private routerGeneration = 0
  /** Set once the manager itself is tearing the router down; exit is expected, not a crash. */
  private intentionalShutdown = false

  private readonly modelStates = new Map<string, RuntimeStateEntry>()
  private readonly loads = new Map<string, Promise<void>>()
  private hardwareCache?: HardwareInfo

  constructor(options: RuntimeManagerOptions) {
    this.config = options.config
    this.store = options.store
    this.logger = options.logger
    this.hardware = options.hardware ?? createHardwareProbe()
    this.fetchImpl = options.fetchImpl ?? fetch
    this.platform = options.platform ?? process.platform
    this.env = options.env ?? process.env
    this.routerStartTimeoutMs = Math.max(1_000, options.routerStartTimeoutMs ?? this.config.runtime.startupTimeoutSeconds * 1000)
    this.loadTimeoutMs = Math.max(1_000, options.loadTimeoutMs ?? this.config.runtime.startupTimeoutSeconds * 1000)
    this.unloadTimeoutMs = Math.max(1_000, options.unloadTimeoutMs ?? DEFAULT_UNLOAD_TIMEOUT_MS)
    this.pollIntervalMs = Math.max(20, options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS)
    this.presetFile = path.join(this.store.runtimeDir, RUNTIME_PRESET_FILE)
    this.logFile = path.join(this.store.logsDir, RUNTIME_LOG_FILE)
  }

  // ---------------------------------------------------------------------------
  // Logging helpers (never include the API key or request headers)
  // ---------------------------------------------------------------------------

  private redact(text: string): string {
    if (this.routerApiKey === undefined || this.routerApiKey.length === 0) return text
    return text.split(this.routerApiKey).join('[redacted]')
  }

  private logInfo(message: string): void {
    try {
      this.logger?.info(`local-models runtime: ${message}`)
    } catch {
      // Logging must never break runtime lifecycle.
    }
  }

  private logWarn(message: string): void {
    try {
      this.logger?.warn(`local-models runtime: ${message}`)
    } catch {
      // Ignore logger failures.
    }
  }

  // ---------------------------------------------------------------------------
  // Init / detection / info / states
  // ---------------------------------------------------------------------------

  /** Load the store, detect the runtime, sample hardware, and seed model states. */
  init(): Promise<void> {
    this.initPromise ??= this.doInit().finally(() => {
      this.initPromise = undefined
    })
    return this.initPromise
  }

  private async doInit(): Promise<void> {
    await this.store.load()
    await mkdir(this.store.runtimeDir, { recursive: true })
    await mkdir(this.store.logsDir, { recursive: true })
    await Promise.all([
      this.detectRuntime(),
      this.sampleHardware().catch(() => undefined),
    ])
    this.syncModelList()
    if (!this.initialized) {
      this.initialized = true
      this.logInfo(`初始化完成：runtime=${this.detected?.executablePath ?? '未找到'} hardware=${this.hardwareCache?.gpuName ?? '未知 GPU'}`)
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return
    await this.init()
  }

  /**
   * Re-run runtime detection in the required priority order. Each candidate is
   * probed with `--version`; the first runnable one wins. A running router is
   * left alone (its executable may still serve requests even if files moved).
   */
  async detectRuntime(): Promise<RuntimeInfo> {
    const candidates = findRuntimeCandidates({
      configured: this.config.runtime.executable,
      envExecutable: this.env.DSH_LLAMA_SERVER,
      dshHome: this.config.dshHome,
      runtimeDir: this.store.runtimeDir,
      pathEnv: this.env.PATH ?? this.env.Path ?? '',
      platform: this.platform,
    })
    let firstFailure: RuntimeProbeResult | undefined
    for (const candidate of candidates) {
      const probe = await probeRuntimeCandidate(candidate)
      if (probe.ok) {
        if (firstFailure !== undefined) {
          this.logWarn(`跳过不可用的 llama-server 候选 ${firstFailure.path}：${firstFailure.detail ?? '无法运行'}；改用 ${probe.path}（${probe.source}）`)
        }
        this.detected = {
          executablePath: probe.path,
          source: probe.source,
          ...probe.version === undefined ? {} : { version: probe.version },
          ...probe.build === undefined ? {} : { build: probe.build },
        }
        this.detectionMessage = undefined
        this.logInfo(`检测到 llama-server：${probe.path}（${probe.source}，version=${probe.version ?? '?'} build=${probe.build ?? '?'}）`)
        return this.info()
      }
      firstFailure ??= probe
    }
    this.detected = { source: 'none' }
    this.detectionMessage = candidates.length === 0
      ? '未找到可用的 llama-server：请安装托管运行时，或配置 runtime.executable / DSH_LLAMA_SERVER。'
      : `找到 ${candidates.length} 个 llama-server 候选但都无法运行：${firstFailure?.path ?? ''}（${firstFailure?.detail ?? '未知错误'}）`
    this.logWarn(this.detectionMessage)
    return this.info()
  }

  /** Synchronous view of the runtime and router state (never contains the API key). */
  info(): RuntimeInfo {
    const executablePath = this.detected?.executablePath
    const source = this.detected?.source ?? 'none'
    const base: RuntimeInfo = {
      available: executablePath !== undefined,
      ready: this.isRouterAlive() && this.routerHealthy,
      source,
      platform: this.platform,
      arch: process.arch,
    }
    if (executablePath !== undefined) base.executablePath = executablePath
    if (this.detected?.version !== undefined) base.version = this.detected.version
    if (this.detected?.build !== undefined) base.build = this.detected.build
    const message = this.runtimeMessage()
    if (message !== undefined) base.message = message
    return base
  }

  private runtimeMessage(): string | undefined {
    if (this.disposed) return '运行时已释放'
    if (this.detected?.executablePath === undefined) {
      return this.detectionMessage ?? '未找到可用的 llama-server'
    }
    if (this.startingRouter !== undefined) return '正在启动 llama-server…'
    if (this.router === undefined) return this.routerExitMessage
    if (!this.isRouterAlive()) return this.routerExitMessage ?? 'llama-server 未运行'
    if (!this.routerHealthy) return this.routerStatusMessage ?? 'llama-server 尚未就绪'
    return undefined
  }

  /** Snapshot of every installed model's runtime state. */
  states(): Readonly<Record<string, RuntimeStateEntry>> {
    this.syncModelList()
    const snapshot: Record<string, RuntimeStateEntry> = {}
    for (const [id, entry] of this.modelStates) {
      snapshot[id] = entry.message === undefined ? { state: entry.state } : { state: entry.state, message: entry.message }
    }
    return snapshot
  }

  /** Seed and prune the state map from the store. Files missing mark `missing`. */
  private syncModelList(): void {
    const models = this.store.list()
    const seen = new Set<string>()
    for (const model of models) {
      seen.add(model.id)
      const existing = this.modelStates.get(model.id)
      const missing = !existsSync(model.primaryFile)
      if (existing === undefined) {
        this.modelStates.set(model.id, missing
          ? { state: 'missing', message: `模型文件不存在：${model.primaryFile}` }
          : { state: 'unloaded' })
        continue
      }
      if (existing.state === 'unloaded' || existing.state === 'missing') {
        this.modelStates.set(model.id, missing
          ? { state: 'missing', message: `模型文件不存在：${model.primaryFile}` }
          : { state: 'unloaded' })
      } else if (existing.state === 'error' && missing) {
        this.modelStates.set(model.id, { state: 'missing', message: `模型文件不存在：${model.primaryFile}` })
      }
    }
    for (const id of [...this.modelStates.keys()]) {
      if (!seen.has(id)) this.modelStates.delete(id)
    }
  }

  private setStateUnloaded(modelId: string): void {
    const model = this.store.get(modelId)
    if (model === undefined) {
      this.modelStates.set(modelId, { state: 'unloaded' })
      return
    }
    this.modelStates.set(modelId, existsSync(model.primaryFile)
      ? { state: 'unloaded' }
      : { state: 'missing', message: `模型文件不存在：${model.primaryFile}` })
  }

  /** Drop all derived states to idle (file check decides `missing`). */
  private resetModelStatesToIdle(): void {
    for (const model of this.store.list()) this.setStateUnloaded(model.id)
    for (const id of [...this.modelStates.keys()]) {
      if (this.store.get(id) === undefined) this.modelStates.delete(id)
    }
  }

  // ---------------------------------------------------------------------------
  // Hardware
  // ---------------------------------------------------------------------------

  /** Refresh and cache one hardware sample. Never rejects. */
  async sampleHardware(): Promise<HardwareInfo> {
    try {
      this.hardwareCache = await this.hardware.sample()
    } catch {
      this.hardwareCache = basicHardwareInfo()
    }
    return this.hardwareCache
  }

  /** Last sampled hardware info, or a live memory-only fallback. */
  hardwareInfo(): HardwareInfo {
    return this.hardwareCache ?? basicHardwareInfo()
  }

  // ---------------------------------------------------------------------------
  // Preset and log helpers
  // ---------------------------------------------------------------------------

  /** Atomically regenerate `models.ini` from the current store contents. */
  private async writePreset(): Promise<void> {
    await mkdir(this.store.runtimeDir, { recursive: true })
    const content = buildModelsPreset(this.store.list())
    const temp = `${this.presetFile}.${process.pid}.${Date.now().toString(36)}.tmp`
    await writeFile(temp, content, 'utf8')
    await rename(temp, this.presetFile)
  }

  /** Rotate an oversized log before a new router start; failures are non-fatal. */
  private async prepareLog(): Promise<void> {
    try {
      const entry = await stat(this.logFile)
      if (entry.size > LOG_ROTATE_BYTES) {
        await rename(this.logFile, `${this.logFile}.1`).catch(() => undefined)
      }
    } catch {
      // No existing log.
    }
  }

  private async logFileSize(): Promise<number> {
    try {
      return (await stat(this.logFile)).size
    } catch {
      return 0
    }
  }

  /** Read the bytes appended since `fromOffset`, falling back to a bounded tail. */
  private async readRecentLog(fromOffset?: number): Promise<string> {
    try {
      const entry = await stat(this.logFile)
      const size = entry.size
      const start = fromOffset !== undefined && fromOffset <= size && size - fromOffset <= LOG_DIAGNOSTIC_BYTES
        ? fromOffset
        : Math.max(0, size - LOG_DIAGNOSTIC_BYTES)
      const length = size - start
      if (length <= 0) return ''
      const handle = await open(this.logFile, 'r')
      try {
        const buffer = Buffer.alloc(length)
        const { bytesRead } = await handle.read(buffer, 0, length, start)
        return buffer.subarray(0, bytesRead).toString('utf8')
      } finally {
        await handle.close()
      }
    } catch {
      return ''
    }
  }

  private formatFailure(model: InstalledModel, exitCode: number | undefined, logText: string): string {
    const diagnostic = extractLoadDiagnostic(logText, model.primaryFile)
    const code = exitCode !== undefined ? `（退出码 ${exitCode}）` : ''
    const detail = diagnostic.length > 0 ? `：${diagnostic.join('；')}` : ''
    return oneLine(this.redact(`模型 "${model.id}" 加载失败${code}${detail}`), 720)
  }

  // ---------------------------------------------------------------------------
  // Router process lifecycle
  // ---------------------------------------------------------------------------

  private isRouterAlive(): boolean {
    const child = this.router
    return child !== undefined && child.exitCode === null && child.signalCode === null && child.pid !== undefined
  }

  /**
   * Stop the router and its entire child tree. Caller must hold the lifecycle
   * chain. Detaches `this.router` first so the exit listener treats it as
   * intentional.
   */
  private async killRouterInternal(reason: string): Promise<void> {
    const child = this.router
    this.router = undefined
    this.routerHealthy = false
    this.routerBaseUrl = undefined
    this.routerApiKey = undefined
    this.routerStatusMessage = undefined
    this.routerLaunchError = undefined
    if (child === undefined) return
    const pid = child.pid
    if (pid !== undefined) {
      try {
        await terminateProcessTree(pid, { platform: this.platform })
      } catch (error) {
        this.logWarn(`终止 llama-server 进程树失败：${describeError(error)}`)
      }
      await waitForChildExit(child, 3_000).catch(() => false)
    }
    this.logInfo(`llama-server 已停止（${reason}）`)
  }

  /** Queue router termination on the lifecycle chain. */
  private killRouter(reason: string): Promise<void> {
    return this.lifecycleChain.run(() => this.killRouterInternal(reason))
  }

  /** Treat an unexpected router exit as an error for every active model. */
  private handleRouterExit(child: ChildProcess, code: number | null, signal: NodeJS.Signals | null): void {
    if (this.router !== child || this.intentionalShutdown) return
    this.router = undefined
    this.routerHealthy = false
    this.routerBaseUrl = undefined
    this.routerApiKey = undefined
    this.routerStatusMessage = undefined
    const detail = `退出码 ${code ?? '无'}${signal === null ? '' : `，信号 ${signal}`}`
    this.routerExitMessage = `llama-server 意外退出（${detail}）`
    this.logWarn(`${this.routerExitMessage}；日志：${this.logFile}`)
    for (const [id, entry] of this.modelStates) {
      if (entry.state === 'loading' || entry.state === 'loaded' || entry.state === 'sleeping') {
        this.modelStates.set(id, { state: 'error', message: this.routerExitMessage })
      }
    }
  }

  /**
   * Start the router (if needed), write the preset, wait for `/health` plus an
   * authenticated `/models`, and seed states. Caller must hold the lifecycle
   * chain.
   */
  private async startRouterInternal(): Promise<void> {
    if (this.detected?.executablePath === undefined) {
      await this.detectRuntime()
      if (this.detected?.executablePath === undefined) {
        throw new RuntimeError(this.detectionMessage ?? '未找到可用的 llama-server', 'RUNTIME_NOT_FOUND')
      }
    }
    const executable = this.detected.executablePath
    await this.writePreset()
    await mkdir(this.store.logsDir, { recursive: true })
    await mkdir(this.store.runtimeDir, { recursive: true })
    const port = await findFreeLoopbackPort()
    const apiKey = randomBytes(24).toString('base64url')
    const args = [
      '--models-preset', this.presetFile,
      '--host', ROUTER_HOST,
      '--port', String(port),
      '--models-max', String(this.config.maxLoadedModels),
      '--models-memory-margin', String(this.config.runtime.memoryMarginMiB),
      '--no-webui',
      '--api-key', apiKey,
      ...this.config.runtime.extraArgs,
    ]
    await this.prepareLog()
    await appendFile(
      this.logFile,
      `\n===== [${new Date().toISOString()}] start llama-server port=${port} models-max=${this.config.maxLoadedModels} memory-margin=${this.config.runtime.memoryMarginMiB} exe=${executable} =====\n`,
      'utf8',
    )
    const fd = openSync(this.logFile, 'a')
    let child: ChildProcess
    try {
      child = spawn(executable, args, {
        cwd: this.store.runtimeDir,
        env: { ...process.env },
        stdio: ['ignore', fd, fd],
        ...spawnOptionsForTree(this.platform),
      })
    } catch (error) {
      closeSync(fd)
      const message = `无法启动 llama-server：${oneLine(describeError(error))}`
      this.routerExitMessage = message
      throw new RuntimeError(message, 'RUNTIME_START_FAILED', { cause: error })
    }
    closeSync(fd)

    this.router = child
    this.startingRouter = child
    this.routerGeneration += 1
    this.routerHealthy = false
    this.routerBaseUrl = `http://${ROUTER_HOST}:${port}`
    this.routerApiKey = apiKey
    this.routerExitMessage = undefined
    this.routerStatusMessage = '正在启动 llama-server…'
    this.routerLaunchError = undefined

    child.once('error', (error: Error) => {
      if (this.router !== child) return
      this.routerLaunchError = error
      this.routerStatusMessage = `启动 llama-server 失败：${oneLine(describeError(error))}`
    })
    child.once('exit', (code, signal) => {
      this.handleRouterExit(child, code, signal)
    })

    const timeoutMs = this.routerStartTimeoutMs
    const deadline = Date.now() + timeoutMs
    let lastError = '等待健康检查'
    try {
      for (;;) {
        if (this.disposed) {
          await this.killRouterInternal('运行时已释放')
          throw new RuntimeError('运行时已释放', 'RUNTIME_DISPOSED')
        }
        if (this.routerLaunchError !== undefined || this.router !== child || !this.isRouterAlive()) {
          const detail = this.routerLaunchError !== undefined
            ? describeError(this.routerLaunchError)
            : (this.routerExitMessage ?? lastError)
          await this.killRouterInternal('启动失败清理')
          const message = `llama-server 启动失败：${oneLine(this.redact(detail))}（日志：${this.logFile}）`
          throw new RuntimeError(message, 'RUNTIME_START_FAILED')
        }
        let healthOk = false
        try {
          const health = await this.requestJson('GET', '/health', { auth: false, timeoutMs: 1_500 })
          const status = health.body !== null && typeof health.body === 'object'
            ? (health.body as { status?: unknown }).status
            : undefined
          healthOk = health.ok && status === 'ok'
          if (!healthOk) lastError = `健康检查返回 HTTP ${health.status}`
        } catch (error) {
          lastError = this.redact(describeError(error))
        }
        if (healthOk) {
          try {
            const models = await this.requestJson('GET', '/models', { timeoutMs: 2_500 })
            if (models.ok) {
              if (this.router !== child) continue
              this.routerHealthy = true
              this.routerStatusMessage = undefined
              this.routerExitMessage = undefined
              // A fresh router starts with every model unloaded. Clear stale
              // errors from an earlier router before folding its status list.
              this.resetModelStatesToIdle()
              await this.applyRouterModels(extractRouterModels(models.body))
              const versionTag = this.detected.version === undefined
                ? 'llama-server'
                : `${this.detected.version}${this.detected.build === undefined ? '' : ` build ${this.detected.build}`}`
              this.logInfo(`router 就绪：${this.routerBaseUrl}（${versionTag}）`)
              return
            }
            lastError = `模型列表返回 HTTP ${models.status}：${oneLine(this.redact(errorMessageOf(models)))}`
          } catch (error) {
            lastError = this.redact(describeError(error))
          }
        }
        if (Date.now() >= deadline) break
        await sleep(this.pollIntervalMs)
      }
      await this.killRouterInternal('启动超时清理')
      const message = `llama-server 启动超时（${Math.round(timeoutMs / 1000)} 秒）：${oneLine(this.redact(lastError))}（日志：${this.logFile}）`
      throw new RuntimeError(message, 'RUNTIME_START_TIMEOUT')
    } finally {
      if (this.startingRouter === child) this.startingRouter = undefined
    }
  }

  /** Start the router on the lifecycle chain when it is not already healthy. */
  private ensureRouter(): Promise<void> {
    return this.lifecycleChain.run(async () => {
      if (this.disposed) throw new RuntimeError('运行时已释放', 'RUNTIME_DISPOSED')
      if (this.isRouterAlive() && this.routerHealthy) return
      if (this.isRouterAlive() && this.startingRouter === this.router) return
      // A previous unexpected exit leaves a message; a fresh start clears it.
      if (!this.isRouterAlive()) this.routerExitMessage = undefined
      await this.startRouterInternal()
    })
  }

  // ---------------------------------------------------------------------------
  // Router HTTP helpers
  // ---------------------------------------------------------------------------

  private async requestJson(
    method: 'GET' | 'POST',
    pathname: string,
    options: { body?: unknown; auth?: boolean; timeoutMs?: number } = {},
  ): Promise<{ ok: boolean; status: number; body: unknown; text: string }> {
    const base = this.routerBaseUrl
    if (base === undefined) {
      throw new RuntimeError('llama-server 未运行', 'RUNTIME_NOT_RUNNING')
    }
    const headers: Record<string, string> = { accept: 'application/json' }
    if (options.auth !== false) headers.authorization = `Bearer ${this.routerApiKey ?? ''}`
    if (options.body !== undefined) headers['content-type'] = 'application/json'
    const init: RequestInit = { method, headers }
    if (options.body !== undefined) init.body = JSON.stringify(options.body)
    if (options.timeoutMs !== undefined) init.signal = AbortSignal.timeout(Math.max(1, Math.round(options.timeoutMs)))
    let response: Response
    try {
      response = await this.fetchImpl(`${base}${pathname}`, init)
    } catch (error) {
      throw new RuntimeError(
        `请求 llama-server ${pathname} 失败：${oneLine(this.redact(describeError(error)))}`,
        'RUNTIME_UNREACHABLE',
        { cause: error },
      )
    }
    const text = await response.text().catch(() => '')
    let body: unknown
    try {
      body = text.length > 0 ? JSON.parse(text) as unknown : undefined
    } catch {
      body = undefined
    }
    return { ok: response.ok, status: response.status, body, text }
  }

  private async fetchRouterModels(): Promise<RouterModel[]> {
    const response = await this.requestJson('GET', '/models', { timeoutMs: 3_000 })
    if (!response.ok) {
      throw new RuntimeError(
        `查询 llama-server 模型列表失败（HTTP ${response.status}）：${oneLine(this.redact(errorMessageOf(response)))}`,
        'RUNTIME_HTTP_ERROR',
      )
    }
    return extractRouterModels(response.body)
  }

  /** Map a `/models` snapshot onto installed-model states. */
  private async applyRouterModels(models: RouterModel[]): Promise<void> {
    const byId = new Map(models.map(model => [model.id, model]))
    const logText = await this.readRecentLog()
    for (const model of this.store.list()) {
      const entry = byId.get(model.id)
      const previous = this.modelStates.get(model.id)
      const fileMissing = !existsSync(model.primaryFile)
      if (entry === undefined) {
        if (previous === undefined || previous.state === 'unloaded' || previous.state === 'missing') {
          this.modelStates.set(model.id, fileMissing
            ? { state: 'missing', message: `模型文件不存在：${model.primaryFile}` }
            : { state: 'unloaded' })
        } else if (previous.state === 'loading' && this.loads.has(model.id)) {
          // A load initiated by this manager is in flight; keep `loading`.
        } else if (previous.state === 'loading') {
          this.modelStates.set(model.id, { state: 'error', message: previous.message ?? '模型未出现在 llama-server 列表中' })
        }
        continue
      }
      const status = entry.status
      const value = status?.value
      if (value === 'loaded') {
        this.modelStates.set(model.id, { state: 'loaded' })
      } else if (value === 'loading' || value === 'downloading') {
        this.modelStates.set(model.id, { state: 'loading' })
      } else if (value === 'sleeping') {
        this.modelStates.set(model.id, { state: 'sleeping' })
      } else if (status?.failed === true) {
        this.modelStates.set(model.id, {
          state: 'error',
          message: this.formatFailure(model, status.exit_code, logText),
        })
      } else if (previous?.state === 'loading' && this.loads.has(model.id)) {
        // Keep loading until the waiting operation settles.
      } else if (previous?.state === 'error' && !fileMissing) {
        // Keep a locally diagnosed failure (e.g. timeout) until retried/stopped.
      } else if (fileMissing) {
        this.modelStates.set(model.id, { state: 'missing', message: `模型文件不存在：${model.primaryFile}` })
      } else {
        this.modelStates.set(model.id, { state: 'unloaded' })
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Public polling
  // ---------------------------------------------------------------------------

  /** Probe router health/model status; safe to call from a polling loop. */
  async refresh(): Promise<void> {
    if (this.disposed) return
    this.syncModelList()
    if (this.startingRouter !== undefined) return
    if (!this.isRouterAlive()) return
    try {
      const response = await this.requestJson('GET', '/models', { timeoutMs: 2_500 })
      if (!this.isRouterAlive()) return
      if (!response.ok) {
        this.routerHealthy = false
        this.routerStatusMessage = `查询 llama-server 状态失败（HTTP ${response.status}）`
        return
      }
      this.routerHealthy = true
      this.routerStatusMessage = undefined
      this.routerExitMessage = undefined
      await this.applyRouterModels(extractRouterModels(response.body))
    } catch (error) {
      if (this.isRouterAlive()) {
        this.routerHealthy = false
        this.routerStatusMessage = `无法连接 llama-server：${oneLine(this.redact(describeError(error)))}`
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Model loading
  // ---------------------------------------------------------------------------

  private getOrStartLoad(modelId: string): Promise<void> {
    const existing = this.loads.get(modelId)
    if (existing !== undefined) return existing
    const operation = this.loadChain.run(() => this.performLoad(modelId))
    this.loads.set(modelId, operation)
    const clear = (): void => {
      if (this.loads.get(modelId) === operation) this.loads.delete(modelId)
    }
    operation.then(clear, clear)
    // Callers may all abort while the shared load continues; never leak an
    // unhandled rejection from the deduplicated operation.
    operation.catch(() => undefined)
    return operation
  }

  private async performLoad(modelId: string): Promise<void> {
    await this.ensureInitialized()
    if (this.disposed) throw new RuntimeError('运行时已释放', 'RUNTIME_DISPOSED')
    const model = this.store.get(modelId)
    if (model === undefined) {
      throw new RuntimeError(`未安装模型 "${modelId}"`, 'UNKNOWN_MODEL')
    }
    if (!existsSync(model.primaryFile)) {
      const message = `模型文件不存在：${model.primaryFile}`
      this.modelStates.set(modelId, { state: 'missing', message })
      throw new RuntimeError(message, 'MODEL_FILE_MISSING')
    }
    const mmproj = model.files.find(file => file.role === 'mmproj')
    if (mmproj !== undefined && !existsSync(mmproj.path)) {
      const message = `视觉投影文件不存在：${mmproj.path}`
      this.modelStates.set(modelId, { state: 'error', message })
      throw new RuntimeError(message, 'MODEL_FILE_MISSING')
    }

    // Fast path: the router is already running and reports the model loaded
    // (or already loading from an earlier attempt).
    let alreadyLoading = false
    if (this.isRouterAlive() && this.routerHealthy) {
      const initial = await this.fetchRouterModels().catch(() => undefined)
      const entry = initial?.find(item => item.id === modelId)
      if (entry?.status?.value === 'loaded') {
        this.modelStates.set(modelId, { state: 'loaded' })
        return
      }
      alreadyLoading = entry?.status?.value === 'loading'
    }

    this.modelStates.set(modelId, { state: 'loading' })
    await this.ensureRouter()
    this.modelStates.set(modelId, { state: 'loading' })

    if (this.disposed) throw new RuntimeError('运行时已释放', 'RUNTIME_DISPOSED')

    // A model installed after the router started is not in its preset yet.
    let routerModels = await this.fetchRouterModels()
    if (!routerModels.some(item => item.id === modelId)) {
      this.logInfo(`模型 "${modelId}" 不在当前预设中，重新加载 router 预设`)
      await this.reloadModels()
      routerModels = await this.fetchRouterModels()
      if (!routerModels.some(item => item.id === modelId)) {
        const message = `llama-server 预设中缺少模型 "${modelId}"`
        this.modelStates.set(modelId, { state: 'error', message })
        throw new RuntimeError(message, 'MODEL_NOT_IN_PRESET')
      }
    }
    const current = routerModels.find(item => item.id === modelId)
    if (current?.status?.value === 'loaded') {
      this.modelStates.set(modelId, { state: 'loaded' })
      return
    }
    if (current?.status?.value === 'loading') alreadyLoading = true
    const generation = this.routerGeneration

    const logStart = await this.logFileSize()
    const deadline = Date.now() + this.loadTimeoutMs
    let postError: string | undefined
    if (!alreadyLoading) {
      try {
        const response = await this.requestJson('POST', '/models/load', {
          body: { model: modelId },
          timeoutMs: Math.max(1_000, Math.min(this.loadTimeoutMs, 60_000)),
        })
        if (!response.ok) {
          const detail = oneLine(this.redact(errorMessageOf(response)))
          const code = response.status === 404 ? 'MODEL_NOT_FOUND' : 'MODEL_LOAD_REJECTED'
          const message = `模型 "${modelId}" 加载请求被拒绝（HTTP ${response.status}）：${detail}`
          this.modelStates.set(modelId, { state: 'error', message })
          throw new RuntimeError(message, code)
        }
      } catch (error) {
        if (error instanceof RuntimeError && (error.code === 'MODEL_NOT_FOUND' || error.code === 'MODEL_LOAD_REJECTED')) {
          throw error
        }
        // Some builds keep the request open until the model is loaded; a
        // timeout/transport error is not fatal while the router is alive.
        postError = oneLine(this.redact(describeError(error)))
        this.logWarn(`加载 "${modelId}" 的请求未及时返回，继续查询 router 状态：${postError}`)
      }
    }

    for (;;) {
      if (this.disposed) throw new RuntimeError('运行时已释放', 'RUNTIME_DISPOSED')
      if (this.routerGeneration !== generation) {
        const message = `模型 "${modelId}" 加载失败：加载期间 llama-server 已重启`
        this.modelStates.set(modelId, { state: 'error', message })
        throw new RuntimeError(message, 'MODEL_LOAD_FAILED')
      }
      if (!this.isRouterAlive()) {
        const reason = this.routerExitMessage ?? 'llama-server 已退出'
        const message = `模型 "${modelId}" 加载失败：${this.redact(reason)}`
        this.modelStates.set(modelId, { state: 'error', message })
        throw new RuntimeError(message, 'MODEL_LOAD_FAILED')
      }
      let list: RouterModel[] | undefined
      try {
        list = await this.fetchRouterModels()
      } catch {
        list = undefined
      }
      const entry = list?.find(item => item.id === modelId)
      const status = entry?.status
      if (status?.value === 'loaded') {
        this.modelStates.set(modelId, { state: 'loaded' })
        return
      }
      if (status?.failed === true) {
        const logText = await this.readRecentLog(logStart)
        const message = this.formatFailure(model, status.exit_code, logText)
        this.modelStates.set(modelId, { state: 'error', message })
        throw new RuntimeError(message, 'MODEL_LOAD_FAILED')
      }
      if (Date.now() >= deadline) {
        const seconds = Math.round(this.loadTimeoutMs / 1000)
        const logText = await this.readRecentLog(logStart)
        const diagnostic = extractLoadDiagnostic(logText, model.primaryFile)
        const detail = diagnostic.length > 0
          ? `：${this.redact(diagnostic.join('；'))}`
          : (postError !== undefined ? `：${postError}` : '')
        const message = oneLine(this.redact(`模型 "${modelId}" 加载超时（${seconds} 秒）${detail}`), 720)
        this.modelStates.set(modelId, { state: 'error', message })
        throw new RuntimeError(message, 'MODEL_LOAD_TIMEOUT')
      }
      await sleep(this.pollIntervalMs)
    }
  }

  /** Ensure the router is running and the exact model is loaded. */
  async ensureModelLoaded(modelId: string, signal?: AbortSignal): Promise<RuntimeEndpoint> {
    if (signal?.aborted === true) throw createAbortError()
    await this.ensureInitialized()
    if (this.disposed) throw new RuntimeError('运行时已释放', 'RUNTIME_DISPOSED')
    const operation = this.getOrStartLoad(modelId)
    await raceAbort(operation, signal)
    if (this.disposed) throw new RuntimeError('运行时已释放', 'RUNTIME_DISPOSED')
    if (this.routerBaseUrl === undefined || this.routerApiKey === undefined) {
      throw new RuntimeError('llama-server 未就绪', 'RUNTIME_NOT_RUNNING')
    }
    return { baseUrl: this.routerBaseUrl, apiKey: this.routerApiKey }
  }

  /** Load one installed model (joins an in-flight load for the same id). */
  async startModel(modelId: string): Promise<void> {
    await this.ensureInitialized()
    if (this.disposed) throw new RuntimeError('运行时已释放', 'RUNTIME_DISPOSED')
    await this.getOrStartLoad(modelId)
  }

  // ---------------------------------------------------------------------------
  // Stopping / unloading
  // ---------------------------------------------------------------------------

  /** Unload one model through the router and wait until it reports unloaded. */
  async stopModel(modelId: string): Promise<void> {
    await this.ensureInitialized()
    if (this.disposed) throw new RuntimeError('运行时已释放', 'RUNTIME_DISPOSED')
    this.syncModelList()
    if (this.store.get(modelId) === undefined && !this.modelStates.has(modelId)) {
      throw new RuntimeError(`未安装模型 "${modelId}"`, 'UNKNOWN_MODEL')
    }
    if (!this.isRouterAlive()) {
      this.setStateUnloaded(modelId)
      return
    }
    // If this model is currently loading, let the load settle first so the
    // router accepts the unload (failure is fine; it is about to be cleared).
    const pendingLoad = this.loads.get(modelId)
    if (pendingLoad !== undefined) {
      try {
        await pendingLoad
      } catch {
        // The load failed; continue to clear/unload.
      }
    }
    try {
      const before = await this.fetchRouterModels().catch(() => undefined)
      const entry = before?.find(item => item.id === modelId)
      if (before !== undefined && (entry === undefined || entry.status?.value === 'unloaded')) {
        this.setStateUnloaded(modelId)
        return
      }
      let response = await this.requestJson('POST', '/models/unload?wait=1', {
        body: { model: modelId },
        timeoutMs: 5_000,
      })
      if (!response.ok && response.status !== 404) {
        // A concurrent load may still be in flight; wait briefly and retry once.
        await sleep(this.pollIntervalMs)
        response = await this.requestJson('POST', '/models/unload?wait=1', {
          body: { model: modelId },
          timeoutMs: 5_000,
        })
      }
      if (!response.ok && response.status !== 404) {
        const message = `卸载模型 "${modelId}" 被拒绝（HTTP ${response.status}）：${oneLine(this.redact(errorMessageOf(response)))}`
        throw new RuntimeError(message, 'MODEL_UNLOAD_REJECTED')
      }
      const deadline = Date.now() + this.unloadTimeoutMs
      for (;;) {
        if (!this.isRouterAlive()) {
          this.setStateUnloaded(modelId)
          return
        }
        let list: RouterModel[] | undefined
        try {
          list = await this.fetchRouterModels()
        } catch {
          list = undefined
        }
        const current = list?.find(item => item.id === modelId)
        const value = current?.status?.value
        if (list !== undefined && (current === undefined || value === 'unloaded')) {
          this.setStateUnloaded(modelId)
          return
        }
        if (Date.now() >= deadline) break
        await sleep(this.pollIntervalMs)
      }
      const message = `卸载模型 "${modelId}" 超时（${Math.round(this.unloadTimeoutMs / 1000)} 秒）`
      this.modelStates.set(modelId, { state: 'error', message })
      throw new RuntimeError(message, 'MODEL_UNLOAD_TIMEOUT')
    } catch (error) {
      if (error instanceof RuntimeError && error.code === 'MODEL_UNLOAD_TIMEOUT') throw error
      if (!this.isRouterAlive()) {
        this.setStateUnloaded(modelId)
        return
      }
      if (error instanceof RuntimeError) throw error
      throw new RuntimeError(
        `卸载模型 "${modelId}" 失败：${oneLine(this.redact(describeError(error)))}`,
        'MODEL_UNLOAD_FAILED',
        { cause: error },
      )
    }
  }

  /** Unload every loaded model; falls back to terminating the router on timeout. */
  async unloadAll(): Promise<void> {
    await this.ensureInitialized()
    if (this.disposed) return
    this.syncModelList()
    if (!this.isRouterAlive()) {
      for (const model of this.store.list()) this.setStateUnloaded(model.id)
      return
    }
    let models: RouterModel[] = []
    try {
      models = await this.fetchRouterModels()
    } catch {
      models = []
    }
    const activeValues = new Set(['loaded', 'loading', 'sleeping'])
    const active = models.filter(model => activeValues.has(model.status?.value ?? ''))
    for (const model of active) {
      try {
        await this.requestJson('POST', '/models/unload?wait=1', {
          body: { model: model.id },
          timeoutMs: 5_000,
        })
      } catch (error) {
        this.logWarn(`请求卸载 "${model.id}" 失败：${oneLine(this.redact(describeError(error)))}`)
      }
    }
    const deadline = Date.now() + this.unloadTimeoutMs
    let timedOut = false
    for (;;) {
      if (!this.isRouterAlive()) break
      let list: RouterModel[] | undefined
      try {
        list = await this.fetchRouterModels()
      } catch {
        list = undefined
      }
      if (list !== undefined) {
        const still = list.filter(model => activeValues.has(model.status?.value ?? ''))
        if (still.length === 0) break
      }
      if (Date.now() >= deadline) {
        timedOut = true
        break
      }
      await sleep(this.pollIntervalMs)
    }
    if (timedOut) {
      this.logWarn('unloadAll 等待超时，终止 llama-server 以归还显存')
      await this.killRouter('unloadAll 超时')
    }
    for (const model of this.store.list()) this.setStateUnloaded(model.id)
  }

  // ---------------------------------------------------------------------------
  // Preset reload / dispose
  // ---------------------------------------------------------------------------

  /**
   * Rebuild `models.ini`; when the router is running, restart it so the new
   * preset takes effect. Loaded models become unloaded after the restart.
   */
  reloadModels(): Promise<void> {
    return this.lifecycleChain.run(async () => {
      if (this.disposed) throw new RuntimeError('运行时已释放', 'RUNTIME_DISPOSED')
      await this.ensureInitialized()
      const wasRunning = this.isRouterAlive()
      if (wasRunning) {
        await this.killRouterInternal('重新加载模型预设')
        this.routerExitMessage = undefined
      }
      await this.writePreset()
      for (const model of this.store.list()) this.setStateUnloaded(model.id)
      if (wasRunning) {
        try {
          await this.startRouterInternal()
        } catch (error) {
          this.logWarn(`重新启动 router 失败：${oneLine(describeError(error))}`)
          throw error
        }
      }
    })
  }

  /** Terminate the router and every model child, remove the generated preset. */
  dispose(): Promise<void> {
    if (this.disposePromise !== undefined) return this.disposePromise
    this.disposed = true
    this.disposePromise = this.finishDispose()
    return this.disposePromise
  }

  private async finishDispose(): Promise<void> {
    // Intentional teardown: mark the exit expected and detach the process
    // before killing it, so the exit listener neither warns nor marks the
    // model states as crashed while we clean up.
    this.intentionalShutdown = true
    const child = this.router
    this.router = undefined
    this.routerHealthy = false
    this.routerBaseUrl = undefined
    this.routerApiKey = undefined
    this.routerStatusMessage = undefined
    // Kill immediately rather than queueing behind a slow router start.
    if (child !== undefined && child.pid !== undefined) {
      try {
        await terminateProcessTree(child.pid, { platform: this.platform })
      } catch (error) {
        this.logWarn(`dispose 终止 llama-server 进程树失败：${describeError(error)}`)
      }
      await waitForChildExit(child, 3_000).catch(() => false)
    }
    try {
      await this.lifecycleChain.run(async () => {
        this.router = undefined
        this.startingRouter = undefined
        this.routerHealthy = false
        this.routerBaseUrl = undefined
        this.routerApiKey = undefined
        this.routerStatusMessage = undefined
        this.syncModelList()
        for (const model of this.store.list()) this.setStateUnloaded(model.id)
        try {
          await rm(this.presetFile, { force: true })
        } catch {
          // The preset is regenerated on the next start; ignore cleanup errors.
        }
      })
    } catch (error) {
      this.logWarn(`dispose 清理失败：${describeError(error)}`)
    }
    const pending = [...this.loads.values()]
    if (pending.length > 0) {
      await Promise.race([Promise.allSettled(pending), sleep(1_500)])
    }
    this.loads.clear()
    this.logInfo('托管运行时已释放')
  }
}

/** Default error-message extraction from a router response body. */
export function errorMessageOf(response: { status: number; body: unknown; text: string }): string {
  const body = response.body
  if (body !== null && typeof body === 'object') {
    const error = (body as { error?: unknown }).error
    if (typeof error === 'string' && error.trim().length > 0) return error.trim()
    if (error !== null && typeof error === 'object') {
      const message = (error as { message?: unknown }).message
      if (typeof message === 'string' && message.trim().length > 0) return message.trim()
    }
    const message = (body as { message?: unknown }).message
    if (typeof message === 'string' && message.trim().length > 0) return message.trim()
  }
  const text = response.text.trim()
  if (text.length > 0) return text.slice(0, 240)
  return `HTTP ${response.status}`
}

/** Construct the default runtime manager (see {@link RuntimeManagerOptions}). */
export function createRuntimeManager(options: RuntimeManagerOptions): LocalModelsRuntime {
  return new LocalModelsRuntime(options)
}

export type { RuntimeManager } from './runtime-contract.js'
export { createHardwareProbe, HardwareProbeService, probeHardware } from './hardware.js'
export type { HardwareProbe, Logger, RuntimeAccess } from './runtime-contract.js'
export default LocalModelsRuntime
