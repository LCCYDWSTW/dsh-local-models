import type { ChildProcess } from 'node:child_process';
/** Spawn options that make a child the root of its own killable tree. */
export interface TreeSpawnOptions {
    detached: boolean;
    windowsHide: boolean;
}
/** Options for {@link terminateProcessTree}. */
export interface TerminateTreeOptions {
    /** Target platform; defaults to the running process platform. */
    platform?: NodeJS.Platform;
    /** POSIX grace period between SIGTERM and SIGKILL. */
    graceMs?: number;
    /** Maximum time to wait for the process to disappear after the last signal. */
    waitMs?: number;
    /** POSIX only: signal the process group instead of a single PID (default true). */
    processGroup?: boolean;
}
/** Sleep without keeping the event loop alive longer than needed. */
declare function delay(ms: number): Promise<void>;
/** Spawn options used by the runtime so a POSIX child leads its own process group. */
export declare function spawnOptionsForTree(platform?: NodeJS.Platform): TreeSpawnOptions;
/** Whether a PID still exists (signal 0 probe). */
export declare function isProcessAlive(pid: number): boolean;
/** Poll until `pid` disappears or the timeout elapses. */
export declare function waitForProcessExit(pid: number, timeoutMs: number, intervalMs?: number): Promise<boolean>;
/**
 * Wait for a spawned child's `exit` event, bounded by `timeoutMs`.
 * @returns true when the child has exited (or was already reaped).
 */
export declare function waitForChildExit(child: Pick<ChildProcess, 'exitCode' | 'signalCode' | 'once'>, timeoutMs: number): Promise<boolean>;
/**
 * Terminate a process and all of its descendants.
 *
 * Safe to call when the process already exited. Throws when the process tree
 * is still alive after the wait budget so callers can log/surface the leak.
 */
export declare function terminateProcessTree(pid: number, options?: TerminateTreeOptions): Promise<void>;
/** Delay helper re-exported for runtime polling loops. */
export declare const sleep: typeof delay;
export {};
