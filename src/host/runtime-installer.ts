/**
 * On-demand installer for the pinned official llama.cpp runtime.
 *
 * Design goals, in order:
 *   1. Never trust the network: download URLs come from the pinned manifest,
 *      redirects are restricted to GitHub-owned hosts, and the archive's
 *      SHA-256 and byte length must match the manifest before anything is
 *      extracted.
 *   2. Never let a bad archive write outside its target: every zip/tar entry
 *      path is normalised and rejected on `..`, absolute paths, drive letters
 *      or escaping symlinks/hardlinks.
 *   3. Never break a working installation: downloads, verification and
 *      extraction happen in a private work directory and the finished tree is
 *      swapped into place only after everything succeeded. Failures and
 *      cancellations only remove the work directory.
 *   4. Be a good API citizen: `status()` is a plain snapshot that can be merged
 *      into `RuntimeInfo` (state/inProgress/progress/phase/error/ready/
 *      installedPath), `install()` is de-duplicated, `cancel()` is awaitable.
 *
 * Typical use (see src/host/index.ts):
 *   const installer = new RuntimeInstaller({ store, log })
 *   await installer.install()                 // idempotent, reuses a valid install
 *   installer.status()                        // { state, phase, progress, ... }
 *   await installer.cancel()                  // abort an in-flight install
 */
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, statSync } from 'node:fs'
import {
  chmod as fsChmod,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink as fsSymlink,
  writeFile,
  type FileHandle,
} from 'node:fs/promises'
import path from 'node:path'

import { gunzipSync, unzipSync } from 'fflate'

import { PLUGIN_VERSION } from '../shared/constants.js'
import type { Logger } from './runtime-contract.js'
import {
  RUNTIME_DOWNLOAD_HOSTS,
  RUNTIME_MANIFEST,
  runtimeAssetById,
  runtimeAssetsFor,
  runtimeExecutableName,
  runtimeInstallDir,
  type RuntimeAsset,
  type RuntimeBackend,
  type RuntimeBackendPreference,
  type RuntimeManifest,
} from './runtime-manifest.js'
import type { ModelStore } from './store.js'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type RuntimeInstallState = 'idle' | 'installing' | 'error' | 'ready'

/**
 * Fine-grained phase of the installer. `progress` is an overall 0..1 value:
 * download spans 0.02..0.85, verification 0.87, extraction 0.90, finalisation
 * 0.97 and a ready install is 1.
 */
export type RuntimeInstallPhase =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'finalizing'
  | 'ready'
  | 'error'
  | 'cancelled'

/**
 * Snapshot returned by `RuntimeInstaller.status()`.
 *
 * `state` / `inProgress` / `progress` / `phase` / `error` line up with the
 * `RuntimeInstallerFacade` consumed by the management API. `status` is kept as
 * an alias of `state`; `ready`, `installedPath` and `executablePath` let the
 * runtime manager point at a freshly installed binary without re-scanning.
 */
export interface RuntimeInstallerStatus {
  state: RuntimeInstallState
  /** Alias of `state` for callers that prefer the `status` naming. */
  status: RuntimeInstallState
  phase: RuntimeInstallPhase
  /** Overall progress 0..1. */
  progress: number
  inProgress: boolean
  /** True when a usable llama-server is present on disk. */
  ready: boolean
  error?: string
  /** Absolute install directory (e.g. `<runtimeDir>/llama-b13146`). */
  installedPath?: string
  /** Absolute llama-server executable inside `installedPath`. */
  executablePath?: string
  /** llama.cpp release tag of the pinned manifest, e.g. `b13146`. */
  version: string
  /** Backend of the selected / installed asset (`vulkan` or `cpu`). */
  backend?: RuntimeBackend
  assetId?: string
  platform: string
  arch: string
  downloadedBytes?: number
  totalBytes?: number
  updatedAt: string
}

/** Result of the last (or reused) successful installation. */
export interface InstalledRuntime {
  installedPath: string
  executablePath: string
  version: string
  platform: string
  arch: string
  backend?: RuntimeBackend
  assetId?: string
  sha256?: string
  /** True when a marker written by this installer proves the asset digest. */
  verified: boolean
  marker?: RuntimeInstallMarker
}

export interface RuntimeInstallResult extends InstalledRuntime {
  /** True when an existing valid installation was reused without downloading. */
  reused: boolean
  downloadedBytes: number
}

/** `.dsh-runtime.json` written next to the extracted binaries. */
export interface RuntimeInstallMarker {
  schema: number
  tag: string
  releaseUrl: string
  assetId: string
  file: string
  sha256: string
  size: number
  backend: RuntimeBackend
  platform: string
  arch: string
  /** llama-server path relative to the install directory (POSIX slashes). */
  executable: string
  installedAt: string
}

export interface RuntimeInstallerOptions {
  /** Store whose `runtimeDir` receives the runtime. */
  store?: Pick<ModelStore, 'runtimeDir'>
  /** Explicit runtime directory (overrides `store.runtimeDir`; handy for tests/scripts). */
  runtimeDir?: string
  platform?: string
  arch?: string
  /** `auto` (default) = Vulkan first with CPU fallback; or force `vulkan` / `cpu`. */
  backend?: RuntimeBackendPreference
  /** Override the pinned manifest (tests and future mirrors). */
  manifest?: RuntimeManifest
  /** Host allow-list for downloads and redirects. Defaults to GitHub release hosts. */
  allowedHosts?: readonly string[]
  userAgent?: string
  log?: Logger
  /** Injectable for tests; defaults to global fetch. */
  fetch?: (input: string | URL, init?: RequestInit) => Promise<Response>
  /** Injectable for tests; defaults to fs.promises.chmod. */
  chmod?: (file: string, mode: number) => Promise<void>
  /** Injectable for tests; defaults to fs.promises.symlink. */
  symlink?: (target: string, linkPath: string) => Promise<void>
  /** Called after every status change (progress updates included). */
  onChange?: (status: RuntimeInstallerStatus) => void
}

export interface RuntimeInstallOptions {
  /** Re-download and replace an existing installation (default false). */
  force?: boolean
}

export type RuntimeInstallerListener = (status: RuntimeInstallerStatus) => void

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type RuntimeInstallErrorCode =
  | 'RUNTIME_INSTALL_UNSUPPORTED'
  | 'RUNTIME_INSTALL_CANCELLED'
  | 'RUNTIME_INSTALL_FAILED'
  | 'RUNTIME_DOWNLOAD_FAILED'
  | 'RUNTIME_DOWNLOAD_HTTP'
  | 'RUNTIME_DOWNLOAD_BLOCKED'
  | 'RUNTIME_SIZE_MISMATCH'
  | 'RUNTIME_CHECKSUM_MISMATCH'
  | 'RUNTIME_ARCHIVE_UNSAFE'
  | 'RUNTIME_ARCHIVE_INVALID'
  | 'RUNTIME_EXECUTABLE_MISSING'

/** Typed failure raised by `RuntimeInstaller.install()`. */
export class RuntimeInstallError extends Error {
  readonly code: RuntimeInstallErrorCode
  readonly cancelled: boolean

  constructor(code: RuntimeInstallErrorCode, message: string, options: { cause?: unknown; cancelled?: boolean } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'RuntimeInstallError'
    this.code = code
    this.cancelled = options.cancelled ?? code === 'RUNTIME_INSTALL_CANCELLED'
  }
}

/** True for the rejection caused by `cancel()` (not a user-visible error). */
export function isRuntimeInstallCancelled(error: unknown): boolean {
  return error instanceof RuntimeInstallError && (error.cancelled || error.code === 'RUNTIME_INSTALL_CANCELLED')
}

function cancelError(): RuntimeInstallError {
  return new RuntimeInstallError('RUNTIME_INSTALL_CANCELLED', '已取消安装推理引擎', { cancelled: true })
}

function toInstallError(error: unknown): RuntimeInstallError {
  if (error instanceof RuntimeInstallError) return error
  if (error instanceof Error && error.name === 'AbortError') return cancelError()
  return new RuntimeInstallError('RUNTIME_INSTALL_FAILED', `安装推理引擎失败：${describeError(error)}`, { cause: error })
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as { cause?: unknown }).cause
    if (cause instanceof Error && cause.message !== '' && cause.message !== error.message) {
      return `${error.message}（${cause.message}）`
    }
    return error.message
  }
  return String(error)
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Marker file placed in the install directory after a verified extraction. */
export const RUNTIME_INSTALL_MARKER = '.dsh-runtime.json'

const MAX_REDIRECTS = 5
const MAX_ARCHIVE_ENTRIES = 10_000
const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024
const MAX_EXTRACTED_BYTES = 1536 * 1024 * 1024
const DOWNLOAD_PROGRESS_START = 0.02
const DOWNLOAD_PROGRESS_END = 0.85
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

function defaultUserAgent(): string {
  return `dsh-local-models/${PLUGIN_VERSION} (llama.cpp runtime installer; +https://github.com/LCCYDWSTW/dsh-local-models)`
}

function roundProgress(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000
}

function relativeInside(root: string, target: string): string | undefined {
  const relative = path.relative(path.resolve(root), path.resolve(target))
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return undefined
  return relative
}

function assertWithin(root: string, target: string, label: string): void {
  if (relativeInside(root, target) === undefined) {
    throw new RuntimeInstallError('RUNTIME_ARCHIVE_UNSAFE', `拒绝访问${label}之外的路径：${target}`)
  }
}

function isSafeRelativePath(rel: string): boolean {
  if (rel === '' || rel.startsWith('/') || rel.includes('\\') || rel.includes('\0')) return false
  if (/^[A-Za-z]:/.test(rel)) return false
  return rel.split('/').every(part => part !== '' && part !== '.' && part !== '..' && !part.includes(':'))
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw cancelError()
}

async function discardResponse(response: Response): Promise<void> {
  try {
    await response.body?.cancel()
  } catch {
    // The body may already be closed; nothing else to release.
  }
}

// ---------------------------------------------------------------------------
// Archive safety helpers (zip + tar.gz)
// ---------------------------------------------------------------------------

interface ArchiveEntry {
  /** Normalised POSIX path relative to the archive root (never absolute). */
  path: string
  kind: 'file' | 'dir' | 'symlink' | 'hardlink'
  data?: Uint8Array
  mode?: number
  /** Symlink: relative target; hardlink: archive-root-relative target. */
  linkname?: string
}

/**
 * Normalise an archive entry path and reject anything that could escape the
 * extraction directory. Backslashes are treated as separators so Windows-style
 * traversal in a tar or zip is rejected on every host.
 */
export function normalizeArchivePath(raw: string): string {
  if (raw.includes('\0')) {
    throw new RuntimeInstallError('RUNTIME_ARCHIVE_UNSAFE', '归档条目包含非法控制字符，已拒绝解压')
  }
  let value = raw.replace(/\\/g, '/')
  value = value.replace(/^(?:\.\/)+/, '')
  if (value === '' || value === '.') return ''
  if (value.startsWith('/')) {
    throw new RuntimeInstallError('RUNTIME_ARCHIVE_UNSAFE', `归档条目使用绝对路径，已拒绝解压：${raw}`)
  }
  if (/^[A-Za-z]:/.test(value)) {
    throw new RuntimeInstallError('RUNTIME_ARCHIVE_UNSAFE', `归档条目包含盘符路径，已拒绝解压：${raw}`)
  }
  const parts: string[] = []
  for (const part of value.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      throw new RuntimeInstallError('RUNTIME_ARCHIVE_UNSAFE', `归档条目试图越出解压目录，已拒绝解压：${raw}`)
    }
    if (part.includes(':')) {
      throw new RuntimeInstallError('RUNTIME_ARCHIVE_UNSAFE', `归档条目包含非法字符，已拒绝解压：${raw}`)
    }
    parts.push(part)
  }
  return parts.join('/')
}

function archiveUnsafe(message: string): RuntimeInstallError {
  return new RuntimeInstallError('RUNTIME_ARCHIVE_UNSAFE', message)
}

function archiveInvalid(message: string, cause?: unknown): RuntimeInstallError {
  return new RuntimeInstallError('RUNTIME_ARCHIVE_INVALID', message, cause === undefined ? {} : { cause })
}

function decodeTarText(data: Uint8Array): string {
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8').replace(/\0+$/, '')
}

function tarFieldString(tar: Uint8Array, start: number, length: number): string {
  let end = start
  const limit = Math.min(tar.byteLength, start + length)
  while (end < limit && tar[end] !== 0) end += 1
  return Buffer.from(tar.buffer, tar.byteOffset + start, end - start).toString('utf8')
}

function tarNumber(tar: Uint8Array, start: number, length: number): number {
  const slice = tar.subarray(start, Math.min(tar.byteLength, start + length))
  if (slice.byteLength === 0) return 0
  const first = slice[0]!
  if ((first & 0x80) !== 0) {
    // GNU base-256 encoding. The top bit is the marker; bit 6 would be the sign.
    if ((first & 0x40) !== 0) throw archiveInvalid('tar 数字字段为负数，归档无效')
    let value = 0n
    for (let index = 0; index < slice.byteLength; index += 1) {
      const byte = index === 0 ? first & 0x7f : slice[index]!
      value = (value << 8n) | BigInt(byte)
    }
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw archiveInvalid('tar 数字字段超出安全范围')
    return Number(value)
  }
  const text = Buffer.from(slice.buffer, slice.byteOffset, slice.byteLength).toString('ascii').replace(/\0.*$/, '').trim()
  if (text === '') return 0
  if (!/^[0-7]+$/.test(text)) throw archiveInvalid('tar 数字字段格式无效，归档可能已损坏')
  const value = Number.parseInt(text, 8)
  if (!Number.isSafeInteger(value)) throw archiveInvalid('tar 数字字段超出安全范围')
  return value
}

function isZeroBlock(block: Uint8Array): boolean {
  for (let index = 0; index < block.byteLength; index += 1) {
    if (block[index] !== 0) return false
  }
  return true
}

function verifyTarChecksum(tar: Uint8Array, headerStart: number): void {
  const stored = tarNumber(tar, headerStart + 148, 8)
  let unsigned = 0
  let signed = 0
  for (let index = 0; index < 512; index += 1) {
    const byte = index >= 148 && index < 156 ? 32 : tar[headerStart + index]!
    unsigned += byte
    signed += byte < 128 ? byte : byte - 256
  }
  if (stored !== unsigned && stored !== signed) {
    throw archiveInvalid('tar 头部校验和错误，归档可能已损坏')
  }
}

function parsePaxSize(text: string): number {
  if (!/^\d+$/.test(text)) throw archiveInvalid('PAX size 字段无效')
  const value = Number(text)
  if (!Number.isSafeInteger(value)) throw archiveInvalid('PAX size 字段超出安全范围')
  return value
}

function parsePaxRecords(data: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {}
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  let position = 0
  while (position < buf.byteLength) {
    if (buf[position] === 0) break
    const space = buf.indexOf(0x20, position)
    if (space < 0) throw archiveInvalid('PAX 记录格式无效')
    const lengthText = buf.subarray(position, space).toString('ascii')
    if (!/^\d+$/.test(lengthText)) throw archiveInvalid('PAX 记录长度无效')
    const recordLength = Number(lengthText)
    if (!Number.isSafeInteger(recordLength) || recordLength <= 0 || position + recordLength > buf.byteLength) {
      throw archiveInvalid('PAX 记录长度超出归档范围')
    }
    let record = buf.subarray(space + 1, position + recordLength).toString('utf8')
    if (record.endsWith('\n')) record = record.slice(0, -1)
    const equals = record.indexOf('=')
    if (equals > 0) out[record.slice(0, equals)] = record.slice(equals + 1)
    position += recordLength
  }
  return out
}

function tarPadding(size: number): number {
  return Math.ceil(size / 512) * 512
}

/** Parse a gzip-compressed tar archive into validated file entries. */
function readTarGzEntries(gz: Uint8Array): ArchiveEntry[] {
  if (gz.byteLength >= 18) {
    const isize = new DataView(gz.buffer, gz.byteOffset, gz.byteLength).getUint32(gz.byteLength - 4, true)
    if (isize > MAX_EXTRACTED_BYTES) throw archiveUnsafe('解压后的内容超过安全上限，已拒绝解压')
  }
  let tar: Uint8Array
  try {
    tar = gunzipSync(gz)
  } catch (error) {
    throw archiveInvalid(`解压失败：运行时压缩包不是有效的 tar.gz（${describeError(error)}）`, error)
  }
  if (tar.byteLength > MAX_EXTRACTED_BYTES) throw archiveUnsafe('解压后的内容超过安全上限，已拒绝解压')

  const entries: ArchiveEntry[] = []
  const seen = new Set<string>()
  let offset = 0
  let total = 0
  let entryCount = 0
  let pendingLongName: string | undefined
  let pendingLongLink: string | undefined
  let pendingPax: Record<string, string> | undefined

  while (offset + 512 <= tar.byteLength) {
    const headerStart = offset
    const header = tar.subarray(offset, offset + 512)
    if (isZeroBlock(header)) break
    verifyTarChecksum(tar, headerStart)
    offset = headerStart + 512
    const type = String.fromCharCode(tar[headerStart + 156] ?? 0)
    const rawSize = tarNumber(tar, headerStart + 124, 12)
    const mode = tarNumber(tar, headerStart + 100, 8)
    const nameField = tarFieldString(tar, headerStart, 100)
    const prefixField = tarFieldString(tar, headerStart + 345, 155)
    const linkField = tarFieldString(tar, headerStart + 157, 100)

    // GNU long name/link and PAX extended headers describe the *next* entry.
    if (type === 'L' || type === 'K' || type === 'x' || type === 'g') {
      if (rawSize > MAX_EXTRACTED_BYTES || offset + rawSize > tar.byteLength) throw archiveInvalid('tar 元数据块无效或归档被截断')
      const data = tar.subarray(offset, offset + rawSize)
      offset += tarPadding(rawSize)
      if (type === 'L') pendingLongName = decodeTarText(data)
      else if (type === 'K') pendingLongLink = decodeTarText(data)
      else if (type === 'x') pendingPax = parsePaxRecords(data)
      else parsePaxRecords(data) // global PAX attributes are parsed for validity and otherwise ignored
      continue
    }

    const pax = pendingPax ?? {}
    const effectiveSize = pax.size !== undefined ? parsePaxSize(pax.size) : rawSize
    if (effectiveSize > MAX_EXTRACTED_BYTES) throw archiveUnsafe('tar 归档条目过大，已拒绝解压')
    if (offset + effectiveSize > tar.byteLength) throw archiveInvalid('tar 归档被截断')
    const data = tar.subarray(offset, offset + effectiveSize)
    offset += tarPadding(effectiveSize)

    let rawName: string
    if (pax.path !== undefined) rawName = pax.path
    else if (pendingLongName !== undefined) rawName = pendingLongName
    else rawName = prefixField === '' ? nameField : `${prefixField}/${nameField}`
    const linkName = pax.linkpath ?? pendingLongLink ?? linkField
    pendingLongName = undefined
    pendingLongLink = undefined
    pendingPax = undefined

    if (type === '5') {
      // Directories are recreated from file parents; only validate the path.
      normalizeArchivePath(rawName)
      continue
    }
    if (type !== '0' && type !== '\0' && type !== '7' && type !== '2' && type !== '1') {
      throw archiveUnsafe(`tar 归档包含不支持的条目类型（${JSON.stringify(type)}）：${rawName}`)
    }
    const normalised = normalizeArchivePath(rawName)
    if (normalised === '') continue
    if (seen.has(normalised)) throw archiveUnsafe(`归档包含重复条目：${normalised}`)
    seen.add(normalised)
    entryCount += 1
    if (entryCount > MAX_ARCHIVE_ENTRIES) throw archiveUnsafe('归档条目过多，已拒绝解压')
    total += effectiveSize
    if (total > MAX_EXTRACTED_BYTES) throw archiveUnsafe('解压后的内容超过安全上限，已拒绝解压')

    if (type === '2') entries.push({ path: normalised, kind: 'symlink', mode, linkname: linkName })
    else if (type === '1') entries.push({ path: normalised, kind: 'hardlink', mode, linkname: linkName })
    else entries.push({ path: normalised, kind: 'file', data, mode })
  }

  if (entries.length === 0) throw archiveInvalid('tar 归档中没有任何文件')
  return entries
}

/** Decompress and validate a zip archive in memory. */
function readZipEntries(zip: Uint8Array): ArchiveEntry[] {
  const meta: Array<{ rawName: string; path: string; size: number }> = []
  const seen = new Set<string>()
  let total = 0
  let count = 0
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(zip, {
      filter(info) {
        count += 1
        if (count > MAX_ARCHIVE_ENTRIES) throw archiveUnsafe('归档条目过多，已拒绝解压')
        const looksLikeDirectory = info.name.endsWith('/') || info.name.endsWith('\\')
        const normalised = normalizeArchivePath(info.name)
        if (normalised === '' || looksLikeDirectory) return false
        // Reject unix symlinks/special files stored in the zip metadata; accept
        // directory entries with or without a trailing slash and skip them.
        const unixMode = (info.attrs >>> 16) & 0xffff
        const fileType = unixMode & 0o170000
        if (fileType === 0o040000) return false
        if (fileType === 0o120000) throw archiveUnsafe(`归档条目是符号链接，已拒绝解压：${info.name}`)
        if (fileType !== 0 && fileType !== 0o100000) throw archiveUnsafe(`归档包含特殊文件，已拒绝解压：${info.name}`)
        if (seen.has(normalised)) throw archiveUnsafe(`归档包含重复条目：${normalised}`)
        if (!Number.isSafeInteger(info.originalSize) || info.originalSize < 0) throw archiveUnsafe(`归档条目大小无效：${info.name}`)
        total += info.originalSize
        if (total > MAX_EXTRACTED_BYTES) throw archiveUnsafe('解压后的内容超过安全上限，已拒绝解压')
        seen.add(normalised)
        meta.push({ rawName: info.name, path: normalised, size: info.originalSize })
        return true
      },
    })
  } catch (error) {
    if (error instanceof RuntimeInstallError) throw error
    throw archiveInvalid(`解压失败：运行时 zip 压缩包无效（${describeError(error)}）`, error)
  }
  if (meta.length === 0) throw archiveInvalid('运行时 zip 压缩包中没有任何文件')
  return meta.map(item => {
    const data = files[item.rawName]
    if (data === undefined || data.byteLength !== item.size) {
      throw archiveInvalid(`zip 条目解压结果与声明大小不符：${item.path}`)
    }
    return { path: item.path, kind: 'file' as const, data }
  })
}

interface PlannedArchive {
  entries: ArchiveEntry[]
  executable: string
  root: string
}

/**
 * Return the wrapper folder (e.g. `llama-b13146/`) declared by the manifest to
 * strip while extracting. Only an explicit `archiveRoot` is stripped: flat
 * archives that happen to keep every file below a single folder such as `bin/`
 * must keep that folder so `bin/llama-server` stays addressable.
 */
function detectArchiveRoot(entries: ArchiveEntry[], asset: RuntimeAsset): string {
  if (entries.length === 0) return ''
  if (asset.archiveRoot === undefined) return ''
  const root = asset.archiveRoot.replace(/\/+$/, '')
  if (root === '') return ''
  const paths = entries.map(entry => entry.path)
  return paths.some(candidate => candidate.startsWith(`${root}/`)) ? root : ''
}

function resolveSymlinkTarget(linkname: string, relPath: string, root: string): string {
  const raw = linkname.replace(/\\/g, '/')
  if (raw === '' || raw.includes('\0') || raw.includes(':')) throw archiveUnsafe(`符号链接目标无效，已拒绝解压：${relPath}`)
  let target = raw
  if (root !== '' && target.startsWith(`${root}/`)) target = target.slice(root.length + 1)
  if (target.startsWith('/') || /^[A-Za-z]:/.test(target)) {
    throw archiveUnsafe(`符号链接指向绝对路径，已拒绝解压：${relPath} -> ${linkname}`)
  }
  const directory = path.posix.dirname(relPath)
  const resolved = path.posix.normalize(directory === '.' ? target : `${directory}/${target}`)
  if (resolved === '..' || resolved.startsWith('../') || path.posix.isAbsolute(resolved) || /^[A-Za-z]:/.test(resolved)) {
    throw archiveUnsafe(`符号链接越出安装目录，已拒绝解压：${relPath} -> ${linkname}`)
  }
  if (resolved === relPath) throw archiveUnsafe(`符号链接指向自身，已拒绝解压：${relPath}`)
  const base = directory === '.' ? '' : directory
  const relative = path.posix.relative(base, resolved)
  return relative === '' ? '.' : relative
}

function resolveHardlinkTarget(linkname: string, root: string): string {
  const raw = linkname.replace(/\\/g, '/')
  if (raw === '' || raw.includes('\0')) throw archiveUnsafe('硬链接目标无效，已拒绝解压')
  let target = normalizeArchivePath(raw)
  if (target === '') throw archiveUnsafe('硬链接目标无效，已拒绝解压')
  if (root !== '' && target.startsWith(`${root}/`)) target = target.slice(root.length + 1)
  if (target === '') throw archiveUnsafe('硬链接目标无效，已拒绝解压')
  return target
}

/** Strip the wrapper root, validate links and locate the llama-server binary. */
function planArchive(entries: ArchiveEntry[], asset: RuntimeAsset): PlannedArchive {
  const root = detectArchiveRoot(entries, asset)
  const prefix = root === '' ? '' : `${root}/`
  const planned: ArchiveEntry[] = []
  for (const entry of entries) {
    if (prefix !== '' && !entry.path.startsWith(prefix)) continue
    const rel = prefix === '' ? entry.path : entry.path.slice(prefix.length)
    if (rel === '') continue
    if (normalizeArchivePath(rel) !== rel) throw archiveUnsafe(`归档条目路径无效：${entry.path}`)
    if (entry.kind === 'symlink') {
      planned.push({ ...entry, path: rel, linkname: resolveSymlinkTarget(entry.linkname ?? '', rel, root) })
    } else if (entry.kind === 'hardlink') {
      planned.push({ ...entry, path: rel, linkname: resolveHardlinkTarget(entry.linkname ?? '', root) })
    } else if (entry.kind === 'file') {
      if (entry.data === undefined) throw archiveInvalid(`归档条目缺少内容：${entry.path}`)
      planned.push({ ...entry, path: rel })
    }
  }
  if (planned.length === 0) throw archiveInvalid('运行时压缩包中没有任何文件')

  const exeName = path.posix.basename(asset.executable)
  const files = planned.filter(entry => entry.kind === 'file')
  let executable: string | undefined
  const exact = files.find(entry => entry.path === asset.executable) ?? files.find(entry => entry.path === `bin/${exeName}`)
  if (exact !== undefined) executable = exact.path
  else {
    const byName = files
      .filter(entry => path.posix.basename(entry.path) === exeName)
      .sort((left, right) => left.path.split('/').length - right.path.split('/').length || left.path.localeCompare(right.path))
    if (byName.length > 0) executable = byName[0]!.path
  }
  if (executable === undefined) {
    throw new RuntimeInstallError('RUNTIME_EXECUTABLE_MISSING', `运行时压缩包中找不到 ${exeName}，无法完成安装`)
  }
  return { entries: planned, executable, root }
}

// ---------------------------------------------------------------------------
// RuntimeInstaller
// ---------------------------------------------------------------------------

export class RuntimeInstaller {
  /** Absolute directory that receives `<dirName>/` (usually `<dataDir>/runtime`). */
  readonly runtimeDir: string
  readonly platform: string
  readonly arch: string
  readonly backend: RuntimeBackendPreference
  readonly manifest: RuntimeManifest

  private readonly allowedHosts: Set<string>
  private readonly userAgent: string
  private readonly log?: Logger
  private readonly fetchImpl: (input: string | URL, init?: RequestInit) => Promise<Response>
  private readonly chmodImpl: (file: string, mode: number) => Promise<void>
  private readonly symlinkImpl: (target: string, linkPath: string) => Promise<void>
  private readonly listeners = new Set<RuntimeInstallerListener>()

  private state: RuntimeInstallerStatus
  private inflight: Promise<RuntimeInstallResult> | undefined
  private abortController: AbortController | undefined

  constructor(options: RuntimeInstallerOptions) {
    const runtimeDir = options.runtimeDir ?? options.store?.runtimeDir
    if (runtimeDir === undefined || runtimeDir.trim() === '') {
      throw new Error('RuntimeInstaller requires store.runtimeDir or runtimeDir')
    }
    this.runtimeDir = path.resolve(runtimeDir)
    this.platform = options.platform ?? process.platform
    this.arch = options.arch ?? process.arch
    this.backend = options.backend ?? 'auto'
    this.manifest = options.manifest ?? RUNTIME_MANIFEST
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(this.manifest.dirName)) {
      throw new Error(`RuntimeInstaller: unsafe manifest.dirName: ${this.manifest.dirName}`)
    }
    this.allowedHosts = new Set((options.allowedHosts ?? RUNTIME_DOWNLOAD_HOSTS).map(host => host.toLowerCase()))
    this.userAgent = options.userAgent ?? defaultUserAgent()
    this.log = options.log
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
    this.chmodImpl = options.chmod ?? ((file, mode) => fsChmod(file, mode))
    this.symlinkImpl = options.symlink ?? ((target, linkPath) => fsSymlink(target, linkPath))
    if (options.onChange !== undefined) this.listeners.add(options.onChange)

    this.state = {
      state: 'idle',
      status: 'idle',
      phase: 'idle',
      progress: 0,
      inProgress: false,
      ready: false,
      version: this.manifest.tag,
      platform: this.platform,
      arch: this.arch,
      updatedAt: new Date().toISOString(),
    }
    const installed = this.probeInstalledSync()
    if (installed !== undefined) this.setReadyFromInstalled(installed)
  }

  /** True when the pinned manifest has an asset for this platform/arch. */
  get installSupported(): boolean {
    return runtimeAssetsFor(this.platform, this.arch, 'auto', this.manifest).length > 0
  }

  /** Ordered assets this installer would try (`auto` = Vulkan then CPU fallback). */
  candidates(): RuntimeAsset[] {
    return runtimeAssetsFor(this.platform, this.arch, this.backend, this.manifest)
  }

  /** Current immutable-by-copy status snapshot; safe to expose through the API. */
  status(): RuntimeInstallerStatus {
    return { ...this.state }
  }

  /** Subscribe to status changes (progress updates included). */
  subscribe(listener: RuntimeInstallerListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * Install the pinned runtime. Concurrent calls share one in-flight attempt;
   * a valid existing installation is reused unless `{ force: true }` is given.
   */
  install(options: RuntimeInstallOptions = {}): Promise<RuntimeInstallResult> {
    if (this.inflight !== undefined) return this.inflight
    const force = options.force === true
    let task: Promise<RuntimeInstallResult>
    task = this.runInstall(force).finally(() => {
      if (this.inflight === task) {
        this.inflight = undefined
        this.abortController = undefined
      }
    })
    this.inflight = task
    return task
  }

  /**
   * Abort an in-flight install and wait until its work directory has been
   * removed. Resolves even when no install is running. A pre-existing install
   * is left untouched and the state returns to `ready`.
   */
  async cancel(): Promise<void> {
    const task = this.inflight
    if (task === undefined) return
    const controller = this.abortController
    if (controller !== undefined && !controller.signal.aborted) controller.abort(cancelError())
    try {
      await task
    } catch {
      // Cancellation is reported through install()'s rejection and status().
    }
    if (this.inflight === task) {
      this.inflight = undefined
      this.abortController = undefined
    }
  }

  /** Re-check the disk and refresh ready/idle state without downloading. */
  async refresh(): Promise<RuntimeInstallerStatus> {
    if (this.inflight !== undefined) return this.status()
    const installed = this.probeInstalledSync()
    if (installed !== undefined) {
      if (
        this.state.state !== 'ready'
        || this.state.installedPath !== installed.installedPath
        || this.state.executablePath !== installed.executablePath
      ) {
        this.setReadyFromInstalled(installed)
      }
      return this.status()
    }
    if (this.state.state === 'ready' || this.state.installedPath !== undefined) {
      this.setState({
        state: 'idle', phase: 'idle', progress: 0, inProgress: false, ready: false, error: undefined,
        installedPath: undefined, executablePath: undefined, backend: undefined, assetId: undefined,
        downloadedBytes: 0, totalBytes: undefined,
      })
    }
    return this.status()
  }

  /** Read-only probe: is a usable llama-server currently installed by us? */
  getInstalled(): InstalledRuntime | undefined {
    return this.probeInstalledSync()
  }

  /** Async alias of `getInstalled()` for callers that always await. */
  async detectInstalled(): Promise<InstalledRuntime | undefined> {
    return this.probeInstalledSync()
  }

  /** Cancel any in-flight work and drop listeners. */
  async dispose(): Promise<void> {
    await this.cancel()
    this.listeners.clear()
  }

  // -------------------------------------------------------------------------
  // State transitions
  // -------------------------------------------------------------------------

  private setState(patch: Partial<RuntimeInstallerStatus>): void {
    const state = patch.state ?? this.state.state
    this.state = {
      ...this.state,
      ...patch,
      state,
      status: state,
      updatedAt: new Date().toISOString(),
    }
    this.emit()
  }

  private emit(): void {
    if (this.listeners.size === 0) return
    const snapshot = this.status()
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot)
      } catch (error) {
        this.log?.warn(`local-models: runtime installer listener failed: ${describeError(error)}`)
      }
    }
  }

  private setReadyFromInstalled(installed: InstalledRuntime, extra: Partial<RuntimeInstallerStatus> = {}): void {
    this.setState({
      state: 'ready',
      phase: 'ready',
      progress: 1,
      inProgress: false,
      ready: true,
      error: undefined,
      installedPath: installed.installedPath,
      executablePath: installed.executablePath,
      version: this.manifest.tag,
      backend: installed.backend,
      assetId: installed.assetId,
      ...extra,
    })
  }

  private fail(error: RuntimeInstallError, previous?: InstalledRuntime): void {
    const existing = this.probeInstalledSync() ?? previous
    this.setState({
      state: 'error',
      phase: 'error',
      inProgress: false,
      error: error.message,
      ready: existing !== undefined,
      installedPath: existing?.installedPath,
      executablePath: existing?.executablePath,
      ...(existing !== undefined ? { backend: existing.backend, assetId: existing.assetId } : {}),
    })
    this.log?.error?.(`local-models: runtime install failed: ${error.message}`)
  }

  private cancelState(): void {
    const existing = this.probeInstalledSync()
    if (existing !== undefined) {
      this.setReadyFromInstalled(existing, { downloadedBytes: 0, totalBytes: undefined })
    } else {
      this.setState({
        state: 'idle', phase: 'cancelled', progress: 0, inProgress: false, ready: false, error: undefined,
        installedPath: undefined, executablePath: undefined, backend: undefined, assetId: undefined,
        downloadedBytes: 0, totalBytes: undefined,
      })
    }
  }

  // -------------------------------------------------------------------------
  // Install flow
  // -------------------------------------------------------------------------

  private async runInstall(force: boolean): Promise<RuntimeInstallResult> {
    const previous = this.probeInstalledSync()
    const candidates = runtimeAssetsFor(this.platform, this.arch, this.backend, this.manifest)
    if (candidates.length === 0) {
      const error = new RuntimeInstallError(
        'RUNTIME_INSTALL_UNSUPPORTED',
        `当前平台 ${this.platform}/${this.arch} 暂不支持自动安装官方推理引擎，请手动安装 llama.cpp 并在配置中指定 llama-server 路径`,
      )
      this.fail(error, previous)
      throw error
    }
    if (!force && previous !== undefined) {
      this.setReadyFromInstalled(previous, { downloadedBytes: 0, totalBytes: undefined })
      return { ...previous, reused: true, downloadedBytes: 0 }
    }

    const controller = new AbortController()
    this.abortController = controller
    this.setState({
      state: 'installing',
      phase: 'checking',
      progress: 0.02,
      inProgress: true,
      error: undefined,
      ready: previous !== undefined,
      installedPath: previous?.installedPath,
      executablePath: previous?.executablePath,
      backend: previous?.backend,
      assetId: previous?.assetId,
      downloadedBytes: 0,
      totalBytes: undefined,
    })

    const failures: RuntimeInstallError[] = []
    try {
      for (let index = 0; index < candidates.length; index += 1) {
        const asset = candidates[index]!
        throwIfAborted(controller.signal)
        if (index > 0) {
          this.setState({
            phase: 'checking', progress: 0.02, downloadedBytes: 0, totalBytes: asset.size,
            assetId: asset.id, backend: asset.backend, error: undefined,
          })
        }
        try {
          const result = await this.installAsset(asset, controller.signal)
          this.setReadyFromInstalled(result, { downloadedBytes: asset.size, totalBytes: asset.size })
          return result
        } catch (error) {
          const failure = toInstallError(error)
          if (failure.cancelled || controller.signal.aborted) {
            this.cancelState()
            throw failure.cancelled ? failure : cancelError()
          }
          failures.push(failure)
          const remaining = candidates.slice(index + 1)
          this.log?.warn(
            `local-models: runtime asset ${asset.id} failed: ${failure.message}`
            + (remaining.length > 0 ? `; trying fallback ${remaining.map(item => item.id).join(', ')}` : ''),
          )
        }
      }
      const first = failures[0] ?? new RuntimeInstallError('RUNTIME_INSTALL_FAILED', '安装推理引擎失败')
      let finalError = first
      if (failures.length > 1) {
        const last = failures[failures.length - 1]!
        const fallback = candidates[candidates.length - 1]!
        finalError = new RuntimeInstallError(
          first.code,
          `${first.message}；备用运行时（${fallback.label}）同样失败：${last.message}`,
          { cause: first },
        )
      }
      this.fail(finalError, previous)
      throw finalError
    } catch (error) {
      const installError = toInstallError(error)
      if (installError.cancelled) {
        this.cancelState()
        throw installError
      }
      if (!(error instanceof RuntimeInstallError)) this.fail(installError, previous)
      throw error
    }
  }

  private assertPinnedAsset(asset: RuntimeAsset): void {
    if (!/^[0-9a-f]{64}$/i.test(asset.sha256)) {
      throw new RuntimeInstallError('RUNTIME_INSTALL_FAILED', `运行时清单中 ${asset.id} 的 SHA-256 无效`)
    }
    if (!Number.isSafeInteger(asset.size) || asset.size <= 0) {
      throw new RuntimeInstallError('RUNTIME_INSTALL_FAILED', `运行时清单中 ${asset.id} 的大小无效`)
    }
    if (!isSafeRelativePath(asset.executable)) {
      throw new RuntimeInstallError('RUNTIME_INSTALL_FAILED', `运行时清单中 ${asset.id} 的可执行文件路径无效`)
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(asset.file)) {
      throw new RuntimeInstallError('RUNTIME_INSTALL_FAILED', `运行时清单中 ${asset.id} 的归档文件名无效`)
    }
    if (asset.archiveRoot !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(asset.archiveRoot)) {
      throw new RuntimeInstallError('RUNTIME_INSTALL_FAILED', `运行时清单中 ${asset.id} 的归档根目录无效`)
    }
    if (asset.archive !== 'zip' && asset.archive !== 'tar.gz') {
      throw new RuntimeInstallError('RUNTIME_INSTALL_FAILED', `运行时清单中 ${asset.id} 的归档格式不受支持`)
    }
  }

  private async installAsset(asset: RuntimeAsset, signal: AbortSignal): Promise<RuntimeInstallResult> {
    this.assertPinnedAsset(asset)
    const runtimeDir = this.runtimeDir
    const installDir = runtimeInstallDir(runtimeDir, this.manifest)
    assertWithin(runtimeDir, installDir, '运行时目录')

    await mkdir(runtimeDir, { recursive: true })
    await this.pruneStaleWorkDirs(runtimeDir).catch(() => undefined)

    const workDir = await mkdtemp(path.join(runtimeDir, '.install-'))
    const archivePath = path.join(workDir, asset.file)
    const stageDir = path.join(workDir, 'stage')
    try {
      await mkdir(stageDir, { recursive: true })

      this.setState({
        phase: 'downloading', progress: DOWNLOAD_PROGRESS_START, downloadedBytes: 0,
        totalBytes: asset.size, assetId: asset.id, backend: asset.backend, error: undefined,
      })
      await this.downloadAsset(asset, archivePath, signal, bytes => {
        const fraction = Math.min(1, bytes / asset.size)
        this.setState({
          progress: roundProgress(DOWNLOAD_PROGRESS_START + fraction * (DOWNLOAD_PROGRESS_END - DOWNLOAD_PROGRESS_START)),
          downloadedBytes: bytes,
        })
      })
      throwIfAborted(signal)

      this.setState({ phase: 'verifying', progress: 0.87 })
      await this.verifyArchive(asset, archivePath, signal)
      throwIfAborted(signal)

      this.setState({ phase: 'extracting', progress: 0.9 })
      const layout = await this.extractArchive(asset, archivePath, stageDir, signal)
      throwIfAborted(signal)

      this.setState({ phase: 'finalizing', progress: 0.97 })
      const stagedExecutable = path.resolve(stageDir, ...layout.executable.split('/'))
      assertWithin(stageDir, stagedExecutable, '解压目录')
      const executableInfo = await stat(stagedExecutable).catch(() => undefined)
      if (executableInfo === undefined || !executableInfo.isFile() || executableInfo.size === 0) {
        throw new RuntimeInstallError('RUNTIME_EXECUTABLE_MISSING', `安装后的 ${layout.executable} 无效（不存在、不是文件或为空）`)
      }
      if (this.platform !== 'win32') await this.chmodImpl(stagedExecutable, 0o755)

      const marker: RuntimeInstallMarker = {
        schema: 1,
        tag: this.manifest.tag,
        releaseUrl: this.manifest.releaseUrl,
        assetId: asset.id,
        file: asset.file,
        sha256: asset.sha256,
        size: asset.size,
        backend: asset.backend,
        platform: this.platform,
        arch: this.arch,
        executable: layout.executable,
        installedAt: new Date().toISOString(),
      }
      await writeFile(path.join(stageDir, RUNTIME_INSTALL_MARKER), `${JSON.stringify(marker, null, 2)}\n`, 'utf8')

      await this.swapInstall(stageDir, installDir)

      const result: RuntimeInstallResult = {
        installedPath: installDir,
        executablePath: path.join(installDir, ...layout.executable.split('/')),
        version: this.manifest.tag,
        platform: this.platform,
        arch: this.arch,
        backend: asset.backend,
        assetId: asset.id,
        sha256: asset.sha256,
        verified: true,
        marker,
        reused: false,
        downloadedBytes: asset.size,
      }
      this.log?.info(`local-models: installed llama.cpp ${this.manifest.tag} (${asset.id}) into ${installDir}`)
      return result
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(error => {
        this.log?.warn(`local-models: could not clean up ${workDir}: ${describeError(error)}`)
      })
    }
  }

  /** Best-effort cleanup of work/backup folders left behind by a crashed process. */
  private async pruneStaleWorkDirs(runtimeDir: string): Promise<void> {
    const entries = await readdir(runtimeDir, { withFileTypes: true }).catch(() => [])
    const cutoff = Date.now() - 60 * 60 * 1000
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (!entry.name.startsWith('.install-') && !entry.name.startsWith('.old-')) continue
      const full = path.join(runtimeDir, entry.name)
      try {
        const info = await stat(full)
        if (info.mtimeMs < cutoff) await rm(full, { recursive: true, force: true })
      } catch {
        // Ignore races with other installers / antivirus locks.
      }
    }
  }

  // -------------------------------------------------------------------------
  // Download
  // -------------------------------------------------------------------------

  private assertAllowedUrl(url: URL): void {
    if (url.username !== '' || url.password !== '') {
      throw new RuntimeInstallError('RUNTIME_DOWNLOAD_BLOCKED', `下载地址不能包含用户名或密码：${url.hostname}`)
    }
    const host = url.hostname.toLowerCase()
    if (!this.allowedHosts.has(host)) {
      throw new RuntimeInstallError(
        'RUNTIME_DOWNLOAD_BLOCKED',
        `下载地址不在允许的主机列表中，已拒绝：${host}（仅允许 GitHub 官方发布域名）`,
      )
    }
    if (url.protocol === 'https:') return
    if (url.protocol === 'http:' && LOOPBACK_HOSTS.has(host)) return
    throw new RuntimeInstallError('RUNTIME_DOWNLOAD_BLOCKED', `下载地址必须使用 HTTPS：${url.protocol}//${host}`)
  }

  /**
   * Try the pinned release URL first and the GitHub asset API second. Both
   * go through the same allow-list and redirect validation. Digest checks
   * happen later and never fall back: a checksum mismatch fails the install.
   */
  private async downloadAsset(
    asset: RuntimeAsset,
    destination: string,
    signal: AbortSignal,
    onProgress: (bytes: number) => void,
  ): Promise<void> {
    const sources: Array<{ url: string; label: string }> = [{ url: asset.url, label: 'GitHub Releases' }]
    if (asset.apiUrl !== '' && asset.apiUrl !== asset.url) {
      sources.push({ url: asset.apiUrl, label: 'GitHub Asset API' })
    }
    let firstError: RuntimeInstallError | undefined
    for (let index = 0; index < sources.length; index += 1) {
      throwIfAborted(signal)
      const source = sources[index]!
      try {
        await this.downloadFrom(source.url, asset, destination, signal, onProgress)
        return
      } catch (error) {
        const failure = toInstallError(error)
        if (failure.cancelled || signal.aborted) throw cancelError()
        await rm(destination, { force: true }).catch(() => undefined)
        if (firstError === undefined) firstError = failure
        if (index < sources.length - 1) {
          this.log?.warn(`local-models: runtime download via ${source.label} failed (${failure.message}); trying fallback source`)
        } else if (firstError !== failure) {
          throw new RuntimeInstallError(
            firstError.code,
            `${firstError.message}；备用下载地址同样失败：${failure.message}`,
            { cause: firstError },
          )
        }
      }
    }
    throw firstError ?? new RuntimeInstallError('RUNTIME_DOWNLOAD_FAILED', '下载推理引擎失败')
  }

  /** Stream one URL (following vetted redirects) into `destination`. */
  private async downloadFrom(
    source: string,
    asset: RuntimeAsset,
    destination: string,
    signal: AbortSignal,
    onProgress: (bytes: number) => void,
  ): Promise<void> {
    let current: URL
    try {
      current = new URL(source)
    } catch {
      throw new RuntimeInstallError('RUNTIME_DOWNLOAD_BLOCKED', `下载地址无效：${source}`)
    }
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      this.assertAllowedUrl(current)
      let response: Response
      try {
        response = await this.fetchImpl(current.href, {
          method: 'GET',
          redirect: 'manual',
          signal,
          headers: {
            'user-agent': this.userAgent,
            accept: 'application/octet-stream',
            'accept-encoding': 'identity',
          },
        })
      } catch (error) {
        if (signal.aborted) throw cancelError()
        throw new RuntimeInstallError('RUNTIME_DOWNLOAD_FAILED', `无法连接下载服务器 ${current.hostname}：${describeError(error)}`, { cause: error })
      }
      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location')
        await discardResponse(response)
        if (location === null || location === '') {
          throw new RuntimeInstallError('RUNTIME_DOWNLOAD_BLOCKED', `下载服务器 ${current.hostname} 返回了缺少 Location 的重定向`)
        }
        let next: URL
        try {
          next = new URL(location, current)
        } catch {
          throw new RuntimeInstallError('RUNTIME_DOWNLOAD_BLOCKED', `下载服务器 ${current.hostname} 返回了无效的重定向地址`)
        }
        this.assertAllowedUrl(next)
        current = next
        continue
      }
      if (!response.ok) {
        await discardResponse(response)
        const statusText = response.statusText === '' ? '' : ` ${response.statusText}`
        throw new RuntimeInstallError('RUNTIME_DOWNLOAD_HTTP', `下载服务器返回 HTTP ${response.status}${statusText}（${current.hostname}）`)
      }
      if (response.body === null) {
        throw new RuntimeInstallError('RUNTIME_DOWNLOAD_FAILED', '下载响应没有内容')
      }
      const declaredText = response.headers.get('content-length')
      if (declaredText !== null) {
        const declared = Number(declaredText)
        if (Number.isFinite(declared) && declared >= 0 && declared !== asset.size) {
          await discardResponse(response)
          throw new RuntimeInstallError(
            'RUNTIME_SIZE_MISMATCH',
            `下载文件大小不符：预期 ${asset.size} 字节，服务器声明 ${declared} 字节`,
          )
        }
      }

      const reader = response.body.getReader()
      let handle: FileHandle | undefined
      let bytes = 0
      try {
        handle = await open(destination, 'w')
        while (true) {
          if (signal.aborted) throw cancelError()
          const { done, value } = await reader.read()
          if (done) break
          if (value === undefined || value.byteLength === 0) continue
          bytes += value.byteLength
          if (bytes > asset.size) {
            throw new RuntimeInstallError('RUNTIME_SIZE_MISMATCH', `下载内容超过预期大小（${asset.size} 字节），已中止`)
          }
          await writeChunk(handle, value)
          onProgress(bytes)
        }
      } catch (error) {
        try {
          await reader.cancel()
        } catch {
          // Already aborted/closed.
        }
        if (signal.aborted) throw cancelError()
        if (error instanceof RuntimeInstallError) throw error
        throw new RuntimeInstallError('RUNTIME_DOWNLOAD_FAILED', `下载中断：${describeError(error)}`, { cause: error })
      } finally {
        try {
          reader.releaseLock()
        } catch {
          // Lock already released by cancel().
        }
        if (handle !== undefined) await handle.close().catch(() => undefined)
      }
      if (bytes !== asset.size) {
        throw new RuntimeInstallError('RUNTIME_SIZE_MISMATCH', `下载不完整：收到 ${bytes} / ${asset.size} 字节`)
      }
      onProgress(asset.size)
      return
    }
    throw new RuntimeInstallError('RUNTIME_DOWNLOAD_BLOCKED', `下载重定向次数超过上限（${MAX_REDIRECTS} 次）`)
  }

  // -------------------------------------------------------------------------
  // Verification + extraction
  // -------------------------------------------------------------------------

  private async verifyArchive(asset: RuntimeAsset, archivePath: string, signal: AbortSignal): Promise<void> {
    const info = await stat(archivePath)
    if (info.size !== asset.size) {
      throw new RuntimeInstallError('RUNTIME_SIZE_MISMATCH', `下载文件大小不符：预期 ${asset.size} 字节，实际 ${info.size} 字节`)
    }
    const digest = await sha256File(archivePath, signal)
    if (digest !== asset.sha256.toLowerCase()) {
      throw new RuntimeInstallError(
        'RUNTIME_CHECKSUM_MISMATCH',
        `SHA-256 校验失败：下载的运行时文件与锁定清单不一致（预期 ${asset.sha256.slice(0, 12)}…，实际 ${digest.slice(0, 12)}…）。已拒绝安装，文件可能下载损坏或被篡改。`,
      )
    }
  }

  private async extractArchive(
    asset: RuntimeAsset,
    archivePath: string,
    stageDir: string,
    signal: AbortSignal,
  ): Promise<{ executable: string; root: string }> {
    throwIfAborted(signal)
    let raw: Buffer
    try {
      raw = await readFile(archivePath)
    } catch (error) {
      throw archiveInvalid(`读取下载的压缩包失败：${describeError(error)}`, error)
    }
    if (raw.byteLength > MAX_ARCHIVE_BYTES) {
      throw archiveInvalid(`压缩包超过 ${Math.round(MAX_ARCHIVE_BYTES / 1024 / 1024)} MiB 的安全上限`)
    }
    const bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
    const entries = asset.archive === 'zip' ? readZipEntries(bytes) : readTarGzEntries(bytes)
    throwIfAborted(signal)
    const plan = planArchive(entries, asset)
    await this.materializeArchive(plan, stageDir, signal)
    return { executable: plan.executable, root: plan.root }
  }

  private async materializeArchive(plan: PlannedArchive, stageDir: string, signal: AbortSignal): Promise<void> {
    const root = path.resolve(stageDir)
    const targetFor = (relative: string): string => {
      const destination = path.resolve(root, ...relative.split('/'))
      assertWithin(root, destination, '解压目录')
      return destination
    }
    const writeRegular = async (relative: string, data: Uint8Array, mode: number | undefined): Promise<void> => {
      throwIfAborted(signal)
      const destination = targetFor(relative)
      await mkdir(path.dirname(destination), { recursive: true })
      await writeFile(destination, data)
      if (this.platform !== 'win32' && mode !== undefined) await this.chmodImpl(destination, mode & 0o777)
    }

    const files = new Map<string, ArchiveEntry>()
    for (const entry of plan.entries) {
      if (entry.kind !== 'file') continue
      files.set(entry.path, entry)
      await writeRegular(entry.path, entry.data ?? new Uint8Array(0), entry.mode)
    }
    for (const entry of plan.entries) {
      if (entry.kind !== 'hardlink') continue
      throwIfAborted(signal)
      const source = files.get(entry.linkname ?? '')
      if (source === undefined) {
        throw archiveInvalid(`硬链接目标不存在：${entry.path} -> ${entry.linkname ?? ''}`)
      }
      await writeRegular(entry.path, source.data ?? new Uint8Array(0), source.mode)
    }
    // Symlinks are created only after every regular file so no write can ever
    // be redirected through a link; their targets were validated to stay inside.
    for (const entry of plan.entries) {
      if (entry.kind !== 'symlink') continue
      throwIfAborted(signal)
      const destination = targetFor(entry.path)
      await mkdir(path.dirname(destination), { recursive: true })
      try {
        await this.symlinkImpl(entry.linkname ?? '', destination)
      } catch (error) {
        throw new RuntimeInstallError('RUNTIME_INSTALL_FAILED', `创建符号链接失败：${entry.path}（${describeError(error)}）`, { cause: error })
      }
    }
    if (this.platform !== 'win32') {
      // Always leave llama-server executable on POSIX even if the archive lost its mode bits.
      await this.chmodImpl(targetFor(plan.executable), 0o755)
    }
  }

  /** Atomically swap the staged tree into `installDir`, restoring the old tree on failure. */
  private async swapInstall(stageDir: string, installDir: string): Promise<void> {
    const parent = path.dirname(installDir)
    await mkdir(parent, { recursive: true })
    const backup = path.join(parent, `.old-${this.manifest.dirName}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`)
    let hadExisting = false
    try {
      await stat(installDir)
      hadExisting = true
    } catch {
      hadExisting = false
    }
    if (hadExisting) await rename(installDir, backup)
    try {
      await rename(stageDir, installDir)
    } catch (error) {
      if (hadExisting) {
        try {
          await rename(backup, installDir)
        } catch (rollbackError) {
          this.log?.error?.(`local-models: could not restore previous runtime from ${backup}: ${describeError(rollbackError)}`)
        }
      }
      throw new RuntimeInstallError('RUNTIME_INSTALL_FAILED', `替换运行时目录失败：${describeError(error)}`, { cause: error })
    }
    if (hadExisting) {
      await rm(backup, { recursive: true, force: true }).catch(error => {
        this.log?.warn(`local-models: could not remove old runtime backup ${backup}: ${describeError(error)}`)
      })
    }
  }

  // -------------------------------------------------------------------------
  // Detection
  // -------------------------------------------------------------------------

  private probeInstalledSync(): InstalledRuntime | undefined {
    const installDir = runtimeInstallDir(this.runtimeDir, this.manifest)
    try {
      let marker = readMarkerSync(installDir)
      if (marker !== undefined && marker.tag !== this.manifest.tag) marker = undefined
      const expectedName = runtimeExecutableName(this.platform)
      const candidates: string[] = []
      if (marker !== undefined && isSafeRelativePath(marker.executable)) candidates.push(marker.executable)
      for (const fallback of [expectedName, `bin/${expectedName}`]) {
        if (!candidates.includes(fallback)) candidates.push(fallback)
      }
      for (const relative of candidates) {
        const executablePath = path.resolve(installDir, ...relative.split('/'))
        if (relativeInside(installDir, executablePath) === undefined) continue
        let info
        try {
          info = statSync(executablePath)
        } catch {
          continue
        }
        if (!info.isFile() || info.size <= 0) continue
        const asset = marker === undefined ? undefined : runtimeAssetById(marker.assetId, this.manifest)
        const verified = marker !== undefined
          && asset !== undefined
          && marker.tag === this.manifest.tag
          && marker.sha256 === asset.sha256
          && marker.size === asset.size
        return {
          installedPath: installDir,
          executablePath,
          version: this.manifest.tag,
          platform: this.platform,
          arch: this.arch,
          backend: marker?.backend ?? asset?.backend,
          assetId: marker?.assetId ?? asset?.id,
          sha256: marker?.sha256,
          verified,
          marker,
        }
      }
    } catch {
      // Missing directory/permissions simply mean "not installed".
    }
    return undefined
  }
}

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

function readMarkerSync(installDir: string): RuntimeInstallMarker | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path.join(installDir, RUNTIME_INSTALL_MARKER), 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    const marker = parsed as Partial<RuntimeInstallMarker>
    if (
      typeof marker.tag !== 'string'
      || typeof marker.executable !== 'string'
      || typeof marker.assetId !== 'string'
      || typeof marker.sha256 !== 'string'
      || typeof marker.size !== 'number'
      || typeof marker.backend !== 'string'
      || typeof marker.platform !== 'string'
      || typeof marker.arch !== 'string'
      || typeof marker.installedAt !== 'string'
    ) {
      return undefined
    }
    return marker as RuntimeInstallMarker
  } catch {
    return undefined
  }
}

async function sha256File(file: string, signal: AbortSignal): Promise<string> {
  const hash = createHash('sha256')
  const stream = createReadStream(file)
  try {
    for await (const chunk of stream) {
      throwIfAborted(signal)
      hash.update(chunk as Buffer)
    }
  } finally {
    stream.destroy()
  }
  return hash.digest('hex')
}

async function writeChunk(handle: FileHandle, chunk: Uint8Array): Promise<void> {
  let offset = 0
  while (offset < chunk.byteLength) {
    const { bytesWritten } = await handle.write(chunk, offset, chunk.byteLength - offset)
    if (bytesWritten <= 0) throw new Error('short write while saving the runtime archive')
    offset += bytesWritten
  }
}
