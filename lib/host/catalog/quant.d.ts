/**
 * Pure helpers for understanding GGUF repository files: quantization labels,
 * split shards, auxiliary files, and human-friendly model names / parameter
 * counts. No I/O and no network here, so this module is cheap to unit test.
 */
import type { CatalogFile, ModelInputModality, QuantVariant } from '../../shared/contracts.js';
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
/** A vision projector (`mmproj` / `projector`) file that can pair with quant variants. */
export interface ProjectorFile {
    path: string;
    directory: string;
    /** Precision/quant token parsed from the projector name (or its directory), e.g. F16, Q8_0. */
    quant?: string;
    baseStem: string;
}
export type ProjectorSelectionReason = 'single' | 'same-directory' | 'subdirectory' | 'preference';
export interface ProjectorChoice {
    projector: ProjectorFile;
    reason: ProjectorSelectionReason;
    /** Total projector files in the repository (for notes and tests). */
    candidates: number;
}
/**
 * Projector preference when several mmproj files are eligible for one model
 * variant. An exact same-quant projector always wins first (a Q8_0 model gets
 * the Q8_0 projector, an F16 model the F16 projector). When no projector
 * matches the variant's quant, the order is: Q8_0, F16, BF16, then the other
 * known quants. Remaining ties: variant-name match, shallower path, path order.
 */
export declare const PROJECTOR_QUANT_PREFERENCE: readonly string[];
export declare const PREFERRED_QUANTS: readonly string[];
/** Extract the right-most quant token from a file base name or directory. */
export declare function extractQuantToken(text: string): string | undefined;
/** True for mmproj / projector GGUF files (the only files paired as vision projectors). */
export declare function isProjectorGgufPath(path: string): boolean;
/** Parse a projector path into directory + precision token; undefined for non-projectors. */
export declare function parseProjectorPath(path: string): ProjectorFile | undefined;
/** True for GGUF files that are not standalone chat models (projectors, MTP heads...). */
export declare function isAuxiliaryGgufPath(path: string): boolean;
/**
 * Parse a repository GGUF path into a quant group hint and optional shard
 * information. Returns undefined for non-GGUF, auxiliary, or unlabelled files.
 */
export declare function parseGgufPath(path: string): ParsedGgufFile | undefined;
/**
 * Pick the one projector to pair with a model variant.
 *
 * 1. A repository with a single projector always uses it.
 * 2. Otherwise prefer projectors in the variant's own directory.
 * 3. Then projectors nested below the variant directory.
 * 4. Otherwise ignore projectors that belong to another variant directory
 *    (falling back to all projectors if none live outside).
 * 5. Among remaining candidates: a projector whose quant token exactly equals
 *    the variant's quant first (Q8_0 → Q8_0, F16 → F16); otherwise
 *    Q8_0 → F16 → BF16 → other known quants (so a Q4_K_M model with only
 *    F16/Q8_0 projectors takes the Q8_0 projector). Then variant-name match,
 *    shallower path, path order.
 *
 * Exactly one projector is returned (never multiple), or undefined when the
 * repository has no projectors.
 */
export declare function chooseProjectorForVariant(projectors: readonly ProjectorFile[], context: {
    directory: string;
    quant: string;
    baseStem?: string;
    otherVariantDirectories?: readonly string[];
}): ProjectorChoice | undefined;
/**
 * Group repository files into selectable quantization variants.
 *
 * - Shards named `*-00001-of-0000N.gguf` are grouped as one variant; an
 *   incomplete or inconsistent shard set is dropped rather than offered as a
 *   half-downloadable model.
 * - MTP/dflash drafter files and unlabelled GGUF files are skipped.
 * - mmproj/projector files are not variants themselves. For each variant one
 *   projector is selected (see `chooseProjectorForVariant`), appended to
 *   `files` with `role: 'mmproj'`, and counted in `sizeBytes`.
 * - The recommended variant is the first in PREFERRED_QUANTS order; variants
 *   are returned in that preference order (unknown quants afterwards, by size).
 */
export declare function groupQuantVariants(files: readonly CatalogFile[]): QuantVariant[];
/** Return the recommended variant (or the first one when none is marked). */
export declare function pickRecommendedVariant(variants: readonly QuantVariant[]): QuantVariant | undefined;
/** True when a variant carries a paired `mmproj` vision projector. */
export declare function variantHasProjector(variant: QuantVariant): boolean;
export declare function variantsHaveProjector(variants: readonly QuantVariant[]): boolean;
/** Capabilities advertised by a set of variants: visual only when a projector is paired. */
export declare function inputModalitiesForVariants(variants: readonly QuantVariant[]): ModelInputModality[];
/** Strip a repository prefix and a trailing -GGUF suffix for display. */
export declare function displayModelName(value: string): string;
/** Guess a parameter count such as 8B / 0.5B / 30B-A3B from a name. */
export declare function guessParams(name: string): string | undefined;
/** Format a raw parameter count (e.g. 56376690560 → 56.4B). */
export declare function formatParamCount(count: unknown): string | undefined;
