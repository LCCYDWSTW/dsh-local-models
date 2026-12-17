/**
 * Small, dependency-free hardware probe used for fit hints and the settings
 * header. Memory figures are live; the more expensive GPU lookup is cached.
 *
 * GPU detection is best-effort and must never fail `sample()`:
 *   1. `nvidia-smi` (all platforms where the NVIDIA driver installs it);
 *   2. Windows: `Win32_VideoController` via PowerShell when nvidia-smi is absent.
 * On other platforms without nvidia-smi the GPU fields stay undefined.
 */
import { execFile } from 'node:child_process'
import os from 'node:os'
import { promisify } from 'node:util'

import type { HardwareInfo } from '../shared/contracts.js'
import type { HardwareProbe } from './runtime-contract.js'

const execFileAsync = promisify(execFile)

/** How long a GPU answer is reused before nvidia-smi / CIM runs again. */
const GPU_CACHE_TTL_MS = 60_000

/** Parsed GPU facts. */
export interface GpuFacts {
  gpuName?: string
  vramBytes?: number
}

/** Options accepted by {@link HardwareProbeService}. */
export interface HardwareProbeOptions {
  /** GPU cache lifetime in milliseconds. */
  cacheTtlMs?: number
  /** Override the platform for tests. */
  platform?: NodeJS.Platform
  /** Override the exec implementation for tests. */
  exec?: (command: string, args: string[], timeoutMs: number) => Promise<string>
}

/** Convert a MiB amount to bytes. */
function mibToBytes(value: number): number {
  return Math.round(value * 1_048_576)
}

/**
 * Parse one `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits` row.
 * Only the first GPU is reported.
 */
export function parseNvidiaSmiOutput(text: string): GpuFacts | undefined {
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line.length === 0 || /^(name|not supported|n\/a)/i.test(line)) continue
    const parts = line.split(',').map(part => part.trim()).filter(part => part.length > 0)
    if (parts.length < 2) continue
    const last = parts[parts.length - 1]!
    const numeric = /^([\d.]+)\s*(MiB|MB|GiB|GB)?$/i.exec(last)
    if (numeric === null) continue
    const amount = Number(numeric[1])
    if (!Number.isFinite(amount) || amount <= 0) continue
    const unit = (numeric[2] ?? 'MiB').toLowerCase()
    const bytes = unit.startsWith('g') ? Math.round(amount * 1_073_741_824) : mibToBytes(amount)
    const name = parts.slice(0, -1).join(', ').trim()
    return { ...name.length > 0 ? { gpuName: name } : {}, vramBytes: bytes }
  }
  return undefined
}

/**
 * Parse `Win32_VideoController` JSON (one object or an array). Prefers a real
 * adapter with the largest reported memory; `AdapterRAM` is a uint32 and may
 * saturate around 4 GiB, which is only a hint here.
 */
export function parseWindowsVideoControllerJson(text: string): GpuFacts | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  const rows = (Array.isArray(parsed) ? parsed : [parsed]).filter(
    (row): row is Record<string, unknown> => row !== null && typeof row === 'object',
  )
  let best: GpuFacts | undefined
  let bestBytes = -1
  for (const row of rows) {
    const name = typeof row.Name === 'string' ? row.Name.trim() : ''
    if (name.length === 0) continue
    if (/microsoft basic|remote display|virtual/i.test(name)) continue
    const raw = typeof row.AdapterRAM === 'number' ? row.AdapterRAM : Number(row.AdapterRAM)
    const vramBytes = Number.isFinite(raw) && raw > 0 ? raw : undefined
    const candidate: GpuFacts = { gpuName: name, ...vramBytes === undefined ? {} : { vramBytes } }
    const score = vramBytes ?? 0
    if (score > bestBytes) {
      best = candidate
      bestBytes = score
    }
  }
  return best
}

/** Base information available without spawning anything. */
export function basicHardwareInfo(): HardwareInfo {
  const cpu = os.cpus()[0]?.model?.trim()
  return {
    platform: process.platform,
    arch: process.arch,
    totalMemoryBytes: os.totalmem(),
    freeMemoryBytes: os.freemem(),
    ...cpu !== undefined && cpu.length > 0 ? { cpu } : {},
  }
}

/**
 * Run one command and capture stdout+stderr with a hard timeout.
 * Rejects on non-zero exit or timeout so callers can fall through.
 */
async function defaultExec(command: string, args: string[], timeoutMs: number): Promise<string> {
  const { stdout, stderr } = await execFileAsync(command, args, {
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 512 * 1024,
    encoding: 'utf8',
  })
  return `${stdout}\n${stderr}`
}

/** Probe `nvidia-smi` for the first GPU. */
async function probeNvidia(
  exec: (command: string, args: string[], timeoutMs: number) => Promise<string>,
): Promise<GpuFacts | undefined> {
  try {
    const out = await exec(
      'nvidia-smi',
      ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      3_000,
    )
    return parseNvidiaSmiOutput(out)
  } catch {
    return undefined
  }
}

/** Windows-only fallback through CIM when nvidia-smi is not on PATH. */
async function probeWindowsCim(
  exec: (command: string, args: string[], timeoutMs: number) => Promise<string>,
): Promise<GpuFacts | undefined> {
  const script = 'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress'
  try {
    const out = await exec(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      4_000,
    )
    return parseWindowsVideoControllerJson(out.trim())
  } catch {
    return undefined
  }
}

/**
 * Stateful hardware probe. Sample calls are cheap (OS memory + cached GPU);
 * concurrent GPU probes are coalesced, and failures degrade to memory-only.
 */
export class HardwareProbeService implements HardwareProbe {
  private readonly options: HardwareProbeOptions
  private gpuCache?: { at: number; facts: GpuFacts }
  private gpuInflight?: Promise<GpuFacts>

  constructor(options: HardwareProbeOptions = {}) {
    this.options = options
  }

  private async probeGpu(): Promise<GpuFacts> {
    const platform = this.options.platform ?? process.platform
    const exec = this.options.exec ?? defaultExec
    const nvidia = await probeNvidia(exec)
    if (nvidia !== undefined) return nvidia
    if (platform === 'win32') {
      const cim = await probeWindowsCim(exec)
      if (cim !== undefined) return cim
    }
    return {}
  }

  private gpu(): Promise<GpuFacts> {
    const ttl = this.options.cacheTtlMs ?? GPU_CACHE_TTL_MS
    const cached = this.gpuCache
    if (cached !== undefined && Date.now() - cached.at < ttl) return Promise.resolve({ ...cached.facts })
    this.gpuInflight ??= this.probeGpu()
      .then((facts) => {
        this.gpuCache = { at: Date.now(), facts: { ...facts } }
        return facts
      })
      .catch((): GpuFacts => ({}))
      .finally(() => {
        this.gpuInflight = undefined
      })
    return this.gpuInflight.then(facts => ({ ...facts }))
  }

  /** Live memory/CPU plus cached GPU facts. Never rejects. */
  async sample(): Promise<HardwareInfo> {
    const base = basicHardwareInfo()
    const platform = this.options.platform ?? process.platform
    let gpu: GpuFacts = {}
    try {
      gpu = await this.gpu()
    } catch {
      gpu = {}
    }
    return {
      ...base,
      platform,
      ...gpu.gpuName !== undefined && gpu.gpuName.length > 0 ? { gpuName: gpu.gpuName } : {},
      ...gpu.vramBytes !== undefined && gpu.vramBytes > 0 ? { vramBytes: gpu.vramBytes } : {},
    }
  }
}

/** Create a cached hardware probe (default implementation of {@link HardwareProbe}). */
export function createHardwareProbe(options: HardwareProbeOptions = {}): HardwareProbeService {
  return new HardwareProbeService(options)
}

/** One-shot convenience probe. */
export async function probeHardware(options: HardwareProbeOptions = {}): Promise<HardwareInfo> {
  return await new HardwareProbeService(options).sample()
}
