/** Import an existing local `.gguf` file (plus an optional mmproj projector) by reference without copying. */
import type { Stats } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import path from 'node:path'

import type { ImportRequest, InstalledFile, InstalledModel, ModelInputModality } from '../shared/contracts.js'
import type { ResolvedConfig } from './config.js'
import { readGgufSummary, type GgufSummary } from './gguf.js'
import { HttpError } from './http.js'
import { normalizeInputModalities, slugify, type ModelStore } from './store.js'

export interface ImportOutcome {
  model: InstalledModel
  usedContextWindow: number
  nativeContextLength?: number
}

/**
 * Projector files are recognised by name: `mmproj` or `projector` (any case)
 * somewhere in the basename. The same rule rejects a projector passed as the
 * main model and requires the optional mmprojPath to look like a projector, so
 * the two roles cannot be confused at import time.
 */
function isProjectorName(filePath: string): boolean {
  const base = path.basename(filePath).toLowerCase()
  return base.includes('mmproj') || base.includes('projector')
}

/** Validate that a raw path is a non-empty absolute `.gguf` path and return its resolved form. */
function resolveGgufPath(raw: string, role: 'model' | 'mmproj'): string {
  const value = raw.trim()
  if (!value) {
    throw new HttpError(400, 'INVALID_REQUEST', role === 'mmproj'
      ? '请填写本机视觉投影文件（mmproj）的绝对路径'
      : '请填写本机 GGUF 文件的绝对路径')
  }
  if (!path.isAbsolute(value)) {
    throw new HttpError(400, 'INVALID_PATH', role === 'mmproj'
      ? '视觉投影文件请填写绝对路径，例如 D:\\models\\mmproj-F16.gguf'
      : '请填写绝对路径，例如 D:\\models\\my-model.gguf')
  }
  const resolved = path.resolve(value)
  if (!/\.gguf$/i.test(resolved)) {
    throw new HttpError(400, 'INVALID_PATH', role === 'mmproj'
      ? '视觉投影文件只支持扩展名为 .gguf 的文件'
      : '只支持扩展名为 .gguf 的模型文件')
  }
  return resolved
}

async function assertGguf(pathname: string, label: string): Promise<void> {
  let handle
  try {
    handle = await open(pathname, 'r')
    const head = Buffer.alloc(4)
    const { bytesRead } = await handle.read(head, 0, 4, 0)
    if (bytesRead !== 4 || head.toString('ascii') !== 'GGUF') {
      throw new HttpError(400, 'NOT_A_GGUF', `${label}不是有效的 GGUF 文件（缺少 GGUF 文件头）`)
    }
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'UNREADABLE_MODEL', `无法读取${label}：${error instanceof Error ? error.message : String(error)}`)
  } finally {
    await handle?.close().catch(() => undefined)
  }
}

/** Compare two resolved paths the way the existing import duplicate check does (case-insensitive). */
function samePath(left: string, right: string): boolean {
  return path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase()
}

/**
 * Validate and register a local `.gguf` path, optionally paired with a local
 * GGUF vision projector. External files are recorded by absolute path and are
 * never copied, moved or deleted.
 */
export async function importLocalGguf(
  store: ModelStore,
  config: ResolvedConfig,
  request: ImportRequest,
): Promise<ImportOutcome> {
  if (request === null || typeof request !== 'object') {
    throw new HttpError(400, 'INVALID_REQUEST', '导入请求无效')
  }
  const mainPath = resolveGgufPath(typeof request.path === 'string' ? request.path : '', 'model')
  if (isProjectorName(mainPath)) {
    throw new HttpError(400, 'INVALID_PATH', '这是视觉投影文件（mmproj / projector），不是可加载的语言模型；请把它填在“视觉投影文件”一栏')
  }
  // A blank mmprojPath means "no projector" (same as omitting the field).
  const rawMmproj = typeof request.mmprojPath === 'string' ? request.mmprojPath.trim() : ''
  let mmprojPath: string | undefined
  if (rawMmproj !== '') {
    mmprojPath = resolveGgufPath(rawMmproj, 'mmproj')
    // Check "same file" before the projector-name rule so a user pointing at
    // the main model gets the precise error instead of a naming complaint.
    if (samePath(mmprojPath, mainPath)) {
      throw new HttpError(400, 'INVALID_REQUEST', '视觉投影文件不能与主模型使用同一个文件')
    }
    if (!isProjectorName(mmprojPath)) {
      throw new HttpError(400, 'INVALID_PATH', '视觉投影文件名需包含 mmproj 或 projector（例如 mmproj-F16.gguf），以免与主模型混淆')
    }
  }

  let info: Stats
  try {
    info = await stat(mainPath)
  } catch {
    throw new HttpError(400, 'MODEL_NOT_FOUND', `找不到模型文件：${mainPath}`)
  }
  if (!info.isFile()) throw new HttpError(400, 'INVALID_PATH', '路径指向的不是文件')
  if (info.size < 1024) throw new HttpError(400, 'INVALID_MODEL', '模型文件过小，无法作为 GGUF 模型加载')

  let mmprojInfo: Stats | undefined
  if (mmprojPath !== undefined) {
    try {
      mmprojInfo = await stat(mmprojPath)
    } catch {
      throw new HttpError(400, 'MMPROJ_NOT_FOUND', `找不到视觉投影文件：${mmprojPath}`)
    }
    if (!mmprojInfo.isFile()) throw new HttpError(400, 'INVALID_PATH', '视觉投影路径指向的不是文件')
    if (mmprojInfo.size < 1024) throw new HttpError(400, 'INVALID_MODEL', '视觉投影文件过小，无法作为 GGUF 投影文件加载')
  }

  const existingModels = store.list()
  const existing = existingModels.find(model => !model.managed && samePath(model.primaryFile, mainPath))
  if (existing !== undefined) {
    // Even if the old record was text-only, importing the same primary model
    // again is rejected rather than silently changing its files/modalities.
    throw new HttpError(409, 'ALREADY_IMPORTED', `这个模型文件已经导入为「${existing.name}」`)
  }
  if (mmprojPath !== undefined) {
    const conflict = existingModels.find(model => model.files.some(file => samePath(file.path, mmprojPath)))
    if (conflict !== undefined) {
      throw new HttpError(409, 'ALREADY_IMPORTED', `这个视觉投影文件已经与已导入模型「${conflict.name}」关联；如需更换请先移除该模型记录`)
    }
  }

  await assertGguf(mainPath, '模型文件')
  if (mmprojPath !== undefined) await assertGguf(mmprojPath, '视觉投影文件（mmproj）')
  const summary: GgufSummary = await readGgufSummary(mainPath).catch(() => ({}))
  const fallbackName = path.basename(mainPath, path.extname(mainPath))
  const name = (request.name?.trim() || summary.name?.trim() || fallbackName).slice(0, 120)
  const nativeContext = summary.contextLength !== undefined && summary.contextLength >= 512
    ? Math.floor(summary.contextLength)
    : undefined
  const requestedContext = request.contextWindow ?? config.contextWindow
  const contextWindow = Math.max(512, Math.min(requestedContext, nativeContext ?? requestedContext))
  const maxTokens = Math.max(1, Math.min(request.maxTokens ?? config.maxTokens, contextWindow - 1))
  const id = store.suggestId(slugify(name))
  const files: InstalledFile[] = [{ role: 'model', path: mainPath, sizeBytes: info.size }]
  if (mmprojPath !== undefined && mmprojInfo !== undefined) {
    files.push({ role: 'mmproj', path: mmprojPath, sizeBytes: mmprojInfo.size })
  }
  const inputModalities: ModelInputModality[] = normalizeInputModalities(files.some(file => file.role === 'mmproj') ? ['text', 'image'] : ['text'])
  const model = store.prepare({
    id,
    name,
    description: `本机文件 · ${fallbackName}`,
    source: 'local',
    inputModalities,
    files,
    primaryFile: mainPath,
    contextWindow,
    maxTokens,
    mode: request.mode ?? config.defaultMode,
    managed: false,
    verified: true,
    installedAt: new Date().toISOString(),
    sizeBytes: files.reduce((sum, file) => sum + file.sizeBytes, 0),
  })
  const added = await store.add(model)
  return { model: added, usedContextWindow: contextWindow, nativeContextLength: nativeContext }
}
