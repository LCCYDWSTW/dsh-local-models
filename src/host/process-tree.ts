/**
 * Process-tree helpers for the managed llama-server router.
 *
 * The router spawns one child `llama-server` process per loaded model. Killing
 * only the router PID would leak those children (and their VRAM), so teardown
 * always terminates the whole tree: `taskkill /T /F` on Windows and the
 * dedicated process group (SIGTERM, then SIGKILL) on POSIX.
 */
import { execFile } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** Spawn options that make a child the root of its own killable tree. */
export interface TreeSpawnOptions {
  detached: boolean
  windowsHide: boolean
}

/** Options for {@link terminateProcessTree}. */
export interface TerminateTreeOptions {
  /** Target platform; defaults to the running process platform. */
  platform?: NodeJS.Platform
  /** POSIX grace period between SIGTERM and SIGKILL. */
  graceMs?: number
  /** Maximum time to wait for the process to disappear after the last signal. */
  waitMs?: number
  /** POSIX only: signal the process group instead of a single PID (default true). */
  processGroup?: boolean
}

/** Sleep without keeping the event loop alive longer than needed. */
function delay(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, ms)
  })
}

/** Spawn options used by the runtime so a POSIX child leads its own process group. */
export function spawnOptionsForTree(platform: NodeJS.Platform = process.platform): TreeSpawnOptions {
  return {
    // POSIX: a new process group lets us signal the router and every model child.
    // Windows: taskkill /T walks the parent/child relation, so no detached flag.
    detached: platform !== 'win32',
    windowsHide: true,
  }
}

/** Whether a PID still exists (signal 0 probe). */
export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM means the process exists but belongs to another user/session.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Poll until `pid` disappears or the timeout elapses. */
export async function waitForProcessExit(pid: number, timeoutMs: number, intervalMs = 60): Promise<boolean> {
  const deadline = Date.now() + Math.max(0, timeoutMs)
  for (;;) {
    if (!isProcessAlive(pid)) return true
    if (Date.now() >= deadline) return !isProcessAlive(pid)
    await delay(intervalMs)
  }
}

/**
 * Wait for a spawned child's `exit` event, bounded by `timeoutMs`.
 * @returns true when the child has exited (or was already reaped).
 */
export function waitForChildExit(
  child: Pick<ChildProcess, 'exitCode' | 'signalCode' | 'once'>,
  timeoutMs: number,
): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true)
  return new Promise(resolve => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolve(child.exitCode !== null || child.signalCode !== null)
    }, Math.max(0, timeoutMs))
    timer.unref?.()
    child.once('exit', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(true)
    })
  })
}

/**
 * Terminate a process and all of its descendants.
 *
 * Safe to call when the process already exited. Throws when the process tree
 * is still alive after the wait budget so callers can log/surface the leak.
 */
export async function terminateProcessTree(pid: number, options: TerminateTreeOptions = {}): Promise<void> {
  if (!Number.isInteger(pid) || pid <= 0) return
  const platform = options.platform ?? process.platform
  const waitMs = Math.max(100, options.waitMs ?? 5_000)
  if (!isProcessAlive(pid)) return

  if (platform === 'win32') {
    // `/T` includes every child (router instances), `/F` forces termination.
    try {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        timeout: waitMs,
        encoding: 'utf8',
        maxBuffer: 256 * 1024,
      })
    } catch {
      // The process may have exited concurrently; fall back to a direct kill.
      if (isProcessAlive(pid)) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          // Already gone or not killable; the wait below reports the outcome.
        }
      }
    }
    if (!(await waitForProcessExit(pid, waitMs))) {
      throw new Error(`无法终止进程树（PID ${pid} 在 ${waitMs} ms 内仍未退出）`)
    }
    return
  }

  const graceMs = Math.max(0, options.graceMs ?? 1_500)
  const useGroup = options.processGroup !== false
  const signalTree = (signal: NodeJS.Signals): void => {
    if (useGroup) {
      try {
        process.kill(-pid, signal)
        return
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
          // Fall through to a direct PID signal below.
        }
      }
    }
    try {
      process.kill(pid, signal)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
    }
  }

  try {
    signalTree('SIGTERM')
  } catch {
    // Best effort; the SIGKILL pass and wait below are authoritative.
  }
  if (await waitForProcessExit(pid, graceMs)) return
  try {
    signalTree('SIGKILL')
  } catch {
    // Best effort.
  }
  if (!(await waitForProcessExit(pid, waitMs))) {
    throw new Error(`无法终止进程组（PID ${pid} 在 ${waitMs} ms 内仍未退出）`)
  }
}

/** Delay helper re-exported for runtime polling loops. */
export const sleep = delay
