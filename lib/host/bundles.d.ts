/**
 * Preset asset bundles — files downloaded beside the model store, not installed
 * into models/ and not offered to the LLM provider.
 *
 * The bundle reuses the durable DownloadManager (resume, verify, pause/cancel),
 * but keep its own target directory under the data dir. Only presets listed
 * here can be adopted from an existing folder; plans restored from disk are
 * validated independently in downloads.ts.
 */
/** One file of a preset bundle, relative to the bundle's target directory. */
export interface BundleFilePlan {
    path: string;
    url: string;
    sizeBytes: number;
    sha256: string;
}
export interface BundlePreset {
    /** Stable identifier used for adoption and dedupe. */
    id: string;
    /** Fixed task id so a restart can find the same adopted task. */
    taskId: string;
    /** Non-installed identifier; never appears in ModelStore. */
    modelId: string;
    name: string;
    /** Relative to the data directory; validated against reserved folders. */
    targetDir: string;
    /** Origin label shown in the task list. */
    source: 'huggingface' | 'modelscope';
    quant: string;
    vendor: string;
    description: string;
    files: BundleFilePlan[];
}
/**
 * The community 8 GB route from wiseaser/qwen4-35b-on-8gb-vram-80toks:
 * Unsloth UD-IQ4_XS shards + MTP Q8_0 draft head + F16 vision projector, plus
 * the Strata Windows CUDA 13 engine and installer. The benchmark itself ran
 * Strata 0.1.74 on 8 GB VRAM + 32 GB RAM; these are the upstream inputs and
 * the newer engine (0.1.84) from the same Strata release train.
 */
export declare const STRATA_QWEN4_BUNDLE: BundlePreset;
export declare const BUNDLE_PRESETS: readonly BundlePreset[];
