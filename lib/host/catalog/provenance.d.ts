/**
 * Pure publisher / original-vendor recognition for catalog results.
 *
 * `publisher` is always the repository owner (the uploader account).
 * `modelVendor` is the original model brand when we can identify it with a
 * known rule; `publisherKind` is `official` only when the repository owner is
 * one of that vendor's own accounts. Everything else — community quantizers,
 * labs, individuals, and anything we cannot identify — is `community`.
 * No network / filesystem access here; the registry is data, not truth about
 * every model in the world, so unknown brands are left undefined.
 */
import type { PublisherKind } from '../../shared/contracts.js';
export interface VendorRule {
    id: string;
    /** Canonical display name shown as the model brand (e.g. `Qwen`). */
    vendor: string;
    /** Account handles (lowercase) that count as this vendor's official publisher. */
    officialHandles: readonly string[];
    /** Brand/family pattern tested against lowercased name + repoId + tags. */
    pattern: RegExp;
    /** Additional names/aliases (lowercase) accepted as a curated vendor hint. */
    aliases: readonly string[];
}
/**
 * Order matters for pattern inference: more specific family names first.
 * DeepSeek precedes Qwen so `DeepSeek-R1-Distill-Qwen-7B` (a DeepSeek model
 * distilled from Qwen) resolves to DeepSeek, while `Qwen3-8B` stays Qwen.
 * Official publisher handles are looked up separately and always win.
 */
export declare const VENDOR_RULES: readonly VendorRule[];
export interface ProvenanceInput {
    repoId: string;
    name?: string;
    /** Curated catalog vendor value (brand hint), e.g. `Qwen`, `Hugging Face`. */
    vendorHint?: string;
    /** Optional tags; used to infer a brand when name/repoId are inconclusive. */
    tags?: readonly string[];
}
export interface Provenance {
    /** Repository owner exactly as written in repoId (`owner/name`). */
    publisher?: string;
    /** Original model vendor/brand, only when known or explicitly hinted. */
    modelVendor?: string;
    publisherKind: PublisherKind;
}
/**
 * Owner segment of `owner/name`, preserving original case. Returns undefined
 * for anything that is not a two-segment, whitespace-free repository id.
 */
export declare function publisherFromRepoId(repoId: string): string | undefined;
/** Resolve a curated vendor/brand hint through canonical names and aliases. */
export declare function resolveVendorHint(hint: string | undefined): VendorRule | undefined;
/** Rule whose official account handles include this publisher, if any. */
export declare function officialVendorRuleForPublisher(publisher: string | undefined): VendorRule | undefined;
/** First vendor rule whose family pattern matches the given text. */
export declare function inferVendorRule(text: string): VendorRule | undefined;
/**
 * Classify one repository into publisher / original vendor / kind.
 *
 * - With `vendorHint` (curated): brand comes from the hint (canonical rule or
 *   the supplied label for unknown brands); `official` only when the repo
 *   owner is an official handle of that hinted brand.
 * - Without a hint (online): an official publisher account identifies its own
 *   vendor; otherwise pattern inference picks the original brand (community).
 *   No match → no `modelVendor`; never fabricate a vendor.
 */
export declare function classifyProvenance(input: ProvenanceInput): Provenance;
