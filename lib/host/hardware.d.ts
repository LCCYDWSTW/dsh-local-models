import type { HardwareInfo } from '../shared/contracts.js';
import type { HardwareProbe } from './runtime-contract.js';
/** Parsed GPU facts. */
export interface GpuFacts {
    gpuName?: string;
    vramBytes?: number;
}
/** Options accepted by {@link HardwareProbeService}. */
export interface HardwareProbeOptions {
    /** GPU cache lifetime in milliseconds. */
    cacheTtlMs?: number;
    /** Override the platform for tests. */
    platform?: NodeJS.Platform;
    /** Override the exec implementation for tests. */
    exec?: (command: string, args: string[], timeoutMs: number) => Promise<string>;
}
/**
 * Parse one `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits` row.
 * Only the first GPU is reported.
 */
export declare function parseNvidiaSmiOutput(text: string): GpuFacts | undefined;
/**
 * Parse `Win32_VideoController` JSON (one object or an array). Prefers a real
 * adapter with the largest reported memory; `AdapterRAM` is a uint32 and may
 * saturate around 4 GiB, which is only a hint here.
 */
export declare function parseWindowsVideoControllerJson(text: string): GpuFacts | undefined;
/** Base information available without spawning anything. */
export declare function basicHardwareInfo(): HardwareInfo;
/**
 * Stateful hardware probe. Sample calls are cheap (OS memory + cached GPU);
 * concurrent GPU probes are coalesced, and failures degrade to memory-only.
 */
export declare class HardwareProbeService implements HardwareProbe {
    private readonly options;
    private gpuCache?;
    private gpuInflight?;
    constructor(options?: HardwareProbeOptions);
    private probeGpu;
    private gpu;
    /** Live memory/CPU plus cached GPU facts. Never rejects. */
    sample(): Promise<HardwareInfo>;
}
/** Create a cached hardware probe (default implementation of {@link HardwareProbe}). */
export declare function createHardwareProbe(options?: HardwareProbeOptions): HardwareProbeService;
/** One-shot convenience probe. */
export declare function probeHardware(options?: HardwareProbeOptions): Promise<HardwareInfo>;
