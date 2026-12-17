export declare const RUNTIME_REPOSITORY = "ggml-org/llama.cpp";
export declare const RUNTIME_RELEASE_TAG = "b13146";
export declare const RUNTIME_RELEASE_PUBLISHED_AT = "2026-12-10T16:20:36Z";
export declare const RUNTIME_RELEASE_URL = "https://github.com/ggml-org/llama.cpp/releases/tag/b13146";
export declare const RUNTIME_SCHEMA_VERSION = 1;
/** Directory (below `store.runtimeDir`) that holds the extracted runtime. */
export declare const RUNTIME_DIR_NAME = "llama-b13146";
export type RuntimeOs = 'win32' | 'linux' | 'darwin';
export type RuntimeCpuArch = 'x64' | 'arm64';
export type RuntimeBackend = 'vulkan' | 'cpu';
/** `auto` prefers Vulkan and falls back to the CPU build when available. */
export type RuntimeBackendPreference = RuntimeBackend | 'auto';
export type RuntimeArchiveFormat = 'zip' | 'tar.gz';
/** One downloadable, checksum-pinned llama.cpp release asset. */
export interface RuntimeAsset {
    /** Stable key, e.g. `win32-x64-vulkan`. */
    id: string;
    /** Release asset file name. */
    file: string;
    /** Direct GitHub release download URL (browser_download_url). */
    url: string;
    /** GitHub REST asset id; lets the installer retry through the asset API. */
    apiAssetId: number;
    /** `https://api.github.com/repos/<repo>/releases/assets/<id>`. */
    apiUrl: string;
    sha256: string;
    size: number;
    os: RuntimeOs;
    arch: RuntimeCpuArch;
    backend: RuntimeBackend;
    archive: RuntimeArchiveFormat;
    /** `llama-server` path relative to the install directory (POSIX slashes). */
    executable: string;
    /** Wrapper directory inside the archive that is stripped while extracting. */
    archiveRoot?: string;
    /** Short human-readable description for diagnostics. */
    label: string;
}
export interface RuntimeManifest {
    schema: number;
    tag: string;
    releaseName: string;
    repository: string;
    releaseUrl: string;
    publishedAt: string;
    /** Install target directory name below `store.runtimeDir`. */
    dirName: string;
    assets: RuntimeAsset[];
}
/** The pinned manifest shipped with this build of the plugin. */
export declare const RUNTIME_MANIFEST: RuntimeManifest;
/**
 * Hosts the installer may be redirected to while downloading a release asset.
 * GitHub first answers on github.com (or api.github.com for the asset API)
 * and then redirects to the signed object store on GitHub's CDN.
 */
export declare const RUNTIME_DOWNLOAD_HOSTS: readonly string[];
/** Hosts used for the release metadata check in the verification script. */
export declare const RUNTIME_METADATA_HOSTS: readonly string[];
/** Return the llama-server file name for a Node platform. */
export declare function runtimeExecutableName(platform?: string): string;
/**
 * Ordered candidate assets for a host. `auto` tries the Vulkan build first and
 * falls back to the CPU build if Vulkan is unavailable or its download fails;
 * `vulkan` and `cpu` restrict the list to that backend.
 */
export declare function runtimeAssetsFor(platform?: string, arch?: string, backend?: RuntimeBackendPreference, manifest?: RuntimeManifest): RuntimeAsset[];
/** First candidate asset for a host, or undefined when unsupported. */
export declare function selectRuntimeAsset(platform?: string, arch?: string, backend?: RuntimeBackendPreference, manifest?: RuntimeManifest): RuntimeAsset | undefined;
/** True when the pinned manifest carries an asset for this platform/arch. */
export declare function runtimeInstallSupported(platform?: string, arch?: string, manifest?: RuntimeManifest): boolean;
/** Look up one pinned asset by its stable id. */
export declare function runtimeAssetById(id: string, manifest?: RuntimeManifest): RuntimeAsset | undefined;
/** Absolute directory where the pinned runtime is installed. */
export declare function runtimeInstallDir(runtimeDir: string, manifest?: RuntimeManifest): string;
/** Platform/arch combinations the product promises to install without setup. */
export declare const RUNTIME_SUPPORTED_COMBINATIONS: ReadonlyArray<{
    os: RuntimeOs;
    arch: RuntimeCpuArch;
}>;
/**
 * Static self-check of a manifest (no network). Returns a list of problems;
 * an empty list means the manifest is structurally complete and consistent.
 * Used by scripts/verify-runtime-manifest.mjs and tests.
 */
export declare function validateRuntimeManifest(manifest?: RuntimeManifest): string[];
