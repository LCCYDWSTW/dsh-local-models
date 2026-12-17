/**
 * Pure helpers for understanding GGUF repository files: quantization labels,
 * split shards, auxiliary files, and human-friendly model names / parameter
 * counts. No I/O and no network here, so this module is cheap to unit test.
 */
import type { CatalogFile, QuantVariant } from '../../shared/contracts.js';
export interface ParsedGgufFile {
    /** Canonical quant label, e.g. Q4_K_M, IQ4_XS, UD-Q4_K_XL, Q8_0, BF16. */
    quant: string;
    /** Repository directory that contains the file ('' for repository root). */
    directory: string;
    /** 1-based shard index when the file name ends with -00001-of-00003. */
    shardIndex?: number;
    /** Total shards when the file name ends with -00001-of-00003. */
    shardTotal?: number;
    /** File name without .gguf and without the shard suffix. */
    baseStem: string;
}
export declare const PREFERRED_QUANTS: readonly string[];
/** Extract the right-most quant token from a file base name or directory. */
export declare function extractQuantToken(text: string): string | undefined;
/** True for GGUF files that are not standalone chat models (projectors, MTP heads...). */
export declare function isAuxiliaryGgufPath(path: string): boolean;
/**
 * Parse a repository GGUF path into a quant group hint and optional shard
 * information. Returns undefined for non-GGUF, auxiliary, or unlabelled files.
 */
export declare function parseGgufPath(path: string): ParsedGgufFile | undefined;
/**
 * Group repository files into selectable quantization variants.
 *
 * - Shards named `*-00001-of-0000N.gguf` are grouped as one variant; an
 *   incomplete or inconsistent shard set is dropped rather than offered as a
 *   half-downloadable model.
 * - mmproj projectors, MTP/dflash drafter files and unlabelled GGUF files are
 *   skipped.
 * - The recommended variant is the first in PREFERRED_QUANTS order; variants
 *   are returned in that preference order (unknown quants afterwards, by size).
 */
export declare function groupQuantVariants(files: readonly CatalogFile[]): QuantVariant[];
/** Return the recommended variant (or the first one when none is marked). */
export declare function pickRecommendedVariant(variants: readonly QuantVariant[]): QuantVariant | undefined;
/** Strip a repository prefix and a trailing -GGUF suffix for display. */
export declare function displayModelName(value: string): string;
/** Guess a parameter count such as 8B / 0.5B / 30B-A3B from a name. */
export declare function guessParams(name: string): string | undefined;
/** Format a raw parameter count (e.g. 56376690560 → 56.4B). */
export declare function formatParamCount(count: unknown): string | undefined;
