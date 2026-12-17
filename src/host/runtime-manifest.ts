/**
 * Pinned llama.cpp runtime manifest for on-demand installation.
 *
 * The plugin never trusts an unversioned "latest" build: every asset below is
 * a specific GitHub release asset of ggml-org/llama.cpp (tag b13146) with the
 * size and SHA-256 digest reported by the GitHub Releases API at pin time.
 * Downloads are verified against this file before anything is extracted, so
 * a mirror or CDN can never substitute different bytes.
 *
 * Refresh procedure:
 *   1. `gh api repos/ggml-org/llama.cpp/releases/tags/<tag>` and pick assets.
 *   2. Update RUNTIME_RELEASE_* and the asset specs in this file.
 *   3. Run `node scripts/verify-runtime-manifest.mjs --live` to prove that the
 *      manifest still matches the release (digest, size, URL, asset id).
 *
 * Keep this module free of Node-only imports other than `node:path` so the
 * manifest can be inspected from scripts and tests.
 */
import path from 'node:path'

export const RUNTIME_REPOSITORY = 'ggml-org/llama.cpp'
export const RUNTIME_RELEASE_TAG = 'b13146'
export const RUNTIME_RELEASE_PUBLISHED_AT = '2026-12-10T16:20:36Z'
export const RUNTIME_RELEASE_URL = `https://github.com/${RUNTIME_REPOSITORY}/releases/tag/${RUNTIME_RELEASE_TAG}`
export const RUNTIME_SCHEMA_VERSION = 1

/** Directory (below `store.runtimeDir`) that holds the extracted runtime. */
export const RUNTIME_DIR_NAME = `llama-${RUNTIME_RELEASE_TAG}`

export type RuntimeOs = 'win32' | 'linux' | 'darwin'
export type RuntimeCpuArch = 'x64' | 'arm64'
export type RuntimeBackend = 'vulkan' | 'cpu'
/** `auto` prefers Vulkan and falls back to the CPU build when available. */
export type RuntimeBackendPreference = RuntimeBackend | 'auto'
export type RuntimeArchiveFormat = 'zip' | 'tar.gz'

/** One downloadable, checksum-pinned llama.cpp release asset. */
export interface RuntimeAsset {
  /** Stable key, e.g. `win32-x64-vulkan`. */
  id: string
  /** Release asset file name. */
  file: string
  /** Direct GitHub release download URL (browser_download_url). */
  url: string
  /** GitHub REST asset id; lets the installer retry through the asset API. */
  apiAssetId: number
  /** `https://api.github.com/repos/<repo>/releases/assets/<id>`. */
  apiUrl: string
  sha256: string
  size: number
  os: RuntimeOs
  arch: RuntimeCpuArch
  backend: RuntimeBackend
  archive: RuntimeArchiveFormat
  /** `llama-server` path relative to the install directory (POSIX slashes). */
  executable: string
  /** Wrapper directory inside the archive that is stripped while extracting. */
  archiveRoot?: string
  /** Short human-readable description for diagnostics. */
  label: string
}

export interface RuntimeManifest {
  schema: number
  tag: string
  releaseName: string
  repository: string
  releaseUrl: string
  publishedAt: string
  /** Install target directory name below `store.runtimeDir`. */
  dirName: string
  assets: RuntimeAsset[]
}

type AssetSpec = Omit<RuntimeAsset, 'url' | 'apiAssetId' | 'apiUrl'> & { apiAssetId: number }

/**
 * Asset table captured from the GitHub Releases API.
 * Sizes are bytes, digests are the `sha256:` values with the prefix removed.
 */
const ASSET_SPECS: AssetSpec[] = [
  {
    id: 'win32-x64-vulkan',
    file: 'llama-b13146-bin-win-vulkan-x64.zip',
    apiAssetId: 861233049,
    sha256: '58b409381586c749e74fca92e13223056a1723180e15600c27fc421a69b32257',
    size: 38788427,
    os: 'win32',
    arch: 'x64',
    backend: 'vulkan',
    archive: 'zip',
    executable: 'llama-server.exe',
    label: 'Windows x64 · Vulkan',
  },
  {
    id: 'win32-x64-cpu',
    file: 'llama-b13146-bin-win-cpu-x64.zip',
    apiAssetId: 861227494,
    sha256: '8664888616ebdfbccf2c0bc0f41506631c36eaff766e220deaf40a5d8a28cdc8',
    size: 25679655,
    os: 'win32',
    arch: 'x64',
    backend: 'cpu',
    archive: 'zip',
    executable: 'llama-server.exe',
    label: 'Windows x64 · CPU',
  },
  {
    id: 'linux-x64-vulkan',
    file: 'llama-b13146-bin-ubuntu-vulkan-x64.tar.gz',
    apiAssetId: 861226856,
    sha256: 'fddf8052d740f6c072e2deff3a9e8d8194a7f6a51ef57330d97eb7f51c3db331',
    size: 36732957,
    os: 'linux',
    arch: 'x64',
    backend: 'vulkan',
    archive: 'tar.gz',
    executable: 'llama-server',
    archiveRoot: RUNTIME_DIR_NAME,
    label: 'Linux x64 · Vulkan',
  },
  {
    id: 'linux-x64-cpu',
    file: 'llama-b13146-bin-ubuntu-x64.tar.gz',
    apiAssetId: 861227053,
    sha256: '804a500dba2cd0096970128fa826a8ba9b60c614ec190407d6ca520183aa9dda',
    size: 23896132,
    os: 'linux',
    arch: 'x64',
    backend: 'cpu',
    archive: 'tar.gz',
    executable: 'llama-server',
    archiveRoot: RUNTIME_DIR_NAME,
    label: 'Linux x64 · CPU',
  },
  {
    id: 'darwin-arm64-cpu',
    file: 'llama-b13146-bin-macos-arm64.tar.gz',
    apiAssetId: 861221324,
    sha256: 'e00958feecabd205a904fe6a3bab7083ec39bd47ee2915cb926d810cda1f8c32',
    size: 17276688,
    os: 'darwin',
    arch: 'arm64',
    backend: 'cpu',
    archive: 'tar.gz',
    executable: 'llama-server',
    archiveRoot: RUNTIME_DIR_NAME,
    label: 'macOS arm64 · Metal',
  },
  {
    id: 'darwin-x64-cpu',
    file: 'llama-b13146-bin-macos-x64.tar.gz',
    apiAssetId: 861221467,
    sha256: 'd55d0dcdec3bc1ae737c3f37cfd5c715173a4d2b69cc09ae111c39359f376fe1',
    size: 12859943,
    os: 'darwin',
    arch: 'x64',
    backend: 'cpu',
    archive: 'tar.gz',
    executable: 'llama-server',
    archiveRoot: RUNTIME_DIR_NAME,
    label: 'macOS x64 · Metal',
  },
]

function releaseAssetUrl(file: string): string {
  return `https://github.com/${RUNTIME_REPOSITORY}/releases/download/${RUNTIME_RELEASE_TAG}/${file}`
}

function assetApiUrl(id: number): string {
  return `https://api.github.com/repos/${RUNTIME_REPOSITORY}/releases/assets/${id}`
}

/** The pinned manifest shipped with this build of the plugin. */
export const RUNTIME_MANIFEST: RuntimeManifest = {
  schema: RUNTIME_SCHEMA_VERSION,
  tag: RUNTIME_RELEASE_TAG,
  releaseName: RUNTIME_RELEASE_TAG,
  repository: RUNTIME_REPOSITORY,
  releaseUrl: RUNTIME_RELEASE_URL,
  publishedAt: RUNTIME_RELEASE_PUBLISHED_AT,
  dirName: RUNTIME_DIR_NAME,
  assets: ASSET_SPECS.map(spec => ({
    ...spec,
    url: releaseAssetUrl(spec.file),
    apiUrl: assetApiUrl(spec.apiAssetId),
  })),
}

/**
 * Hosts the installer may be redirected to while downloading a release asset.
 * GitHub first answers on github.com (or api.github.com for the asset API)
 * and then redirects to the signed object store on GitHub's CDN.
 */
export const RUNTIME_DOWNLOAD_HOSTS: readonly string[] = [
  'github.com',
  'api.github.com',
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
]

/** Hosts used for the release metadata check in the verification script. */
export const RUNTIME_METADATA_HOSTS: readonly string[] = ['api.github.com']

/** Return the llama-server file name for a Node platform. */
export function runtimeExecutableName(platform: string = process.platform): string {
  return platform === 'win32' ? 'llama-server.exe' : 'llama-server'
}

/**
 * Ordered candidate assets for a host. `auto` tries the Vulkan build first and
 * falls back to the CPU build if Vulkan is unavailable or its download fails;
 * `vulkan` and `cpu` restrict the list to that backend.
 */
export function runtimeAssetsFor(
  platform: string = process.platform,
  arch: string = process.arch,
  backend: RuntimeBackendPreference = 'auto',
  manifest: RuntimeManifest = RUNTIME_MANIFEST,
): RuntimeAsset[] {
  const matching = manifest.assets.filter(asset => asset.os === platform && asset.arch === arch)
  const order: RuntimeBackend[] = backend === 'auto' ? ['vulkan', 'cpu'] : [backend]
  const result: RuntimeAsset[] = []
  for (const wanted of order) {
    for (const asset of matching) {
      if (asset.backend === wanted && !result.includes(asset)) result.push(asset)
    }
  }
  return result
}

/** First candidate asset for a host, or undefined when unsupported. */
export function selectRuntimeAsset(
  platform: string = process.platform,
  arch: string = process.arch,
  backend: RuntimeBackendPreference = 'auto',
  manifest: RuntimeManifest = RUNTIME_MANIFEST,
): RuntimeAsset | undefined {
  return runtimeAssetsFor(platform, arch, backend, manifest)[0]
}

/** True when the pinned manifest carries an asset for this platform/arch. */
export function runtimeInstallSupported(
  platform: string = process.platform,
  arch: string = process.arch,
  manifest: RuntimeManifest = RUNTIME_MANIFEST,
): boolean {
  return runtimeAssetsFor(platform, arch, 'auto', manifest).length > 0
}

/** Look up one pinned asset by its stable id. */
export function runtimeAssetById(id: string, manifest: RuntimeManifest = RUNTIME_MANIFEST): RuntimeAsset | undefined {
  return manifest.assets.find(asset => asset.id === id)
}

/** Absolute directory where the pinned runtime is installed. */
export function runtimeInstallDir(runtimeDir: string, manifest: RuntimeManifest = RUNTIME_MANIFEST): string {
  return path.join(path.resolve(runtimeDir), manifest.dirName)
}

/** Platform/arch combinations the product promises to install without setup. */
export const RUNTIME_SUPPORTED_COMBINATIONS: ReadonlyArray<{ os: RuntimeOs; arch: RuntimeCpuArch }> = [
  { os: 'win32', arch: 'x64' },
  { os: 'linux', arch: 'x64' },
  { os: 'darwin', arch: 'arm64' },
  { os: 'darwin', arch: 'x64' },
]

/**
 * Static self-check of a manifest (no network). Returns a list of problems;
 * an empty list means the manifest is structurally complete and consistent.
 * Used by scripts/verify-runtime-manifest.mjs and tests.
 */
export function validateRuntimeManifest(manifest: RuntimeManifest = RUNTIME_MANIFEST): string[] {
  const problems: string[] = []
  if (manifest.schema !== RUNTIME_SCHEMA_VERSION) problems.push(`schema must be ${RUNTIME_SCHEMA_VERSION}, got ${String(manifest.schema)}`)
  if (manifest.tag === '') problems.push('tag must not be empty')
  if (manifest.repository === '') problems.push('repository must not be empty')
  if (manifest.dirName !== `llama-${manifest.tag}`) problems.push(`dirName must be "llama-${manifest.tag}"`)
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(manifest.dirName)) problems.push('dirName is not a safe directory name')
  if (!Array.isArray(manifest.assets) || manifest.assets.length === 0) {
    problems.push('assets must not be empty')
    return problems
  }
  const ids = new Set<string>()
  const files = new Set<string>()
  const expectedBase = `https://github.com/${manifest.repository}/releases/download/${manifest.tag}/`
  for (const [index, asset] of manifest.assets.entries()) {
    const where = `assets[${index}] (${asset.id || 'no id'})`
    if (!/^[a-z0-9-]+$/.test(asset.id)) problems.push(`${where}: id must be a lowercase slug`)
    if (ids.has(asset.id)) problems.push(`${where}: duplicate id`)
    ids.add(asset.id)
    if (!/^llama-b[0-9]+-bin-[a-z0-9.-]+\.(zip|tar\.gz)$/.test(asset.file)) problems.push(`${where}: unexpected file name ${asset.file}`)
    if (files.has(asset.file)) problems.push(`${where}: duplicate file ${asset.file}`)
    files.add(asset.file)
    if (asset.url !== `${expectedBase}${asset.file}`) problems.push(`${where}: url does not point at the pinned tag and file`)
    if (!Number.isSafeInteger(asset.apiAssetId) || asset.apiAssetId <= 0) problems.push(`${where}: apiAssetId must be a positive integer`)
    if (asset.apiUrl !== `https://api.github.com/repos/${manifest.repository}/releases/assets/${asset.apiAssetId}`) {
      problems.push(`${where}: apiUrl does not match apiAssetId`)
    }
    if (!/^[0-9a-f]{64}$/.test(asset.sha256)) problems.push(`${where}: sha256 must be 64 lowercase hex characters`)
    if (!Number.isSafeInteger(asset.size) || asset.size <= 0) problems.push(`${where}: size must be a positive integer`)
    if (asset.os !== 'win32' && asset.os !== 'linux' && asset.os !== 'darwin') problems.push(`${where}: unsupported os`)
    if (asset.arch !== 'x64' && asset.arch !== 'arm64') problems.push(`${where}: unsupported arch`)
    if (asset.backend !== 'vulkan' && asset.backend !== 'cpu') problems.push(`${where}: unsupported backend`)
    const expectedArchive = asset.file.endsWith('.zip') ? 'zip' : 'tar.gz'
    if (asset.archive !== expectedArchive) problems.push(`${where}: archive field does not match the file extension`)
    if (asset.executable !== runtimeExecutableName(asset.os)) problems.push(`${where}: executable should be ${runtimeExecutableName(asset.os)}`)
    if (asset.executable.includes('..') || asset.executable.startsWith('/')) problems.push(`${where}: executable path is not safe`)
    if (asset.archiveRoot !== undefined && (asset.archiveRoot.includes('..') || asset.archiveRoot.startsWith('/') || asset.archiveRoot.endsWith('/'))) {
      problems.push(`${where}: archiveRoot is not a safe wrapper directory name`)
    }
    if (asset.label.trim() === '') problems.push(`${where}: label must not be empty`)
  }
  for (const combo of RUNTIME_SUPPORTED_COMBINATIONS) {
    const candidates = runtimeAssetsFor(combo.os, combo.arch, 'auto', manifest)
    if (candidates.length === 0) problems.push(`no asset for supported combination ${combo.os}/${combo.arch}`)
    if ((combo.os === 'win32' || combo.os === 'linux') && combo.arch === 'x64' && candidates[0]?.backend !== 'vulkan') {
      problems.push(`default asset for ${combo.os}/${combo.arch} should be Vulkan`)
    }
  }
  if (!manifest.assets.some(asset => asset.os === 'win32' && asset.arch === 'x64' && asset.backend === 'cpu')) {
    problems.push('missing Windows x64 CPU fallback asset')
  }
  if (!manifest.assets.some(asset => asset.os === 'linux' && asset.arch === 'x64' && asset.backend === 'cpu')) {
    problems.push('missing Linux x64 CPU fallback asset')
  }
  return problems
}
