/** Import an existing local `.gguf` file by reference without copying it. */
import { open, stat } from 'node:fs/promises'
import path from 'node:path'

import type { ImportRequest, InstalledModel } from '../shared/contracts.js'
import type { ResolvedConfig } from './config.js'
import { readGgufSummary, type GgufSummary } from './gguf.js'
import { HttpError } from './http.js'
import { slugify, type ModelStore } from './store.js'

export interface ImportOutcome {
  model: InstalledModel
  usedContextWindow: number
  nativeContextLength?: number
}

async function assertGguf(pathname: string): Promise<void> {
  let handle
  try {
    handle = await open(pathname, 'r')
    const head = Buffer.alloc(4)
    const { bytesRead } = await handle.read(head, 0, 4, 0)
    if (bytesRead !== 4 || head.toString('ascii') !== 'GGUF') {
      throw new HttpError(400, 'NOT_A_GGUF', '这个文件不是有效的 GGUF 模型（缺少 GGUF 文件头）')
    }
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'UNREADABLE_MODEL', `无法读取模型文件：${error instanceof Error ? error.message : String(error)}`)
  } finally {
    await handle?.close().catch(() => undefined)
  }
}

/** Validate and register a local `.gguf` path. External files are never deleted. */
export async function importLocalGguf(
  store: ModelStore,
  config: ResolvedConfig,
  request: ImportRequest,
): Promise<ImportOutcome> {
  const rawPath = request.path.trim()
  if (!rawPath) throw new HttpError(400, 'INVALID_REQUEST', '请填写本机 GGUF 文件的绝对路径')
  if (!path.isAbsolute(rawPath)) {
    throw new HttpError(400, 'INVALID_PATH', '请填写绝对路径，例如 D:\\models\\my-model.gguf')
  }
  const resolvedPath = path.resolve(rawPath)
  if (!/\.gguf$/i.test(resolvedPath)) {
    throw new HttpError(400, 'INVALID_PATH', '只支持扩展名为 .gguf 的模型文件')
  }
  if (/\.mmproj[-._]/i.test(path.basename(resolvedPath)) || /^mmproj[-._]/i.test(path.basename(resolvedPath))) {
    throw new HttpError(400, 'INVALID_PATH', '这是视觉投影文件（mmproj），不是可加载的语言模型')
  }

  let info
  try {
    info = await stat(resolvedPath)
  } catch {
    throw new HttpError(400, 'MODEL_NOT_FOUND', `找不到模型文件：${resolvedPath}`)
  }
  if (!info.isFile()) throw new HttpError(400, 'INVALID_PATH', '路径指向的不是文件')
  if (info.size < 1024) throw new HttpError(400, 'INVALID_MODEL', '模型文件过小，无法作为 GGUF 模型加载')

  const existing = store.list().find(model =>
    !model.managed && path.resolve(model.primaryFile).toLowerCase() === resolvedPath.toLowerCase())
  if (existing !== undefined) {
    throw new HttpError(409, 'ALREADY_IMPORTED', `这个模型文件已经导入为「${existing.name}」`)
  }

  await assertGguf(resolvedPath)
  const summary: GgufSummary = await readGgufSummary(resolvedPath).catch(() => ({}))
  const fallbackName = path.basename(resolvedPath, path.extname(resolvedPath))
  const name = (request.name?.trim() || summary.name?.trim() || fallbackName).slice(0, 120)
  const nativeContext = summary.contextLength !== undefined && summary.contextLength >= 512
    ? Math.floor(summary.contextLength)
    : undefined
  const requestedContext = request.contextWindow ?? config.contextWindow
  const contextWindow = Math.max(512, Math.min(requestedContext, nativeContext ?? requestedContext))
  const maxTokens = Math.max(1, Math.min(request.maxTokens ?? config.maxTokens, contextWindow - 1))
  const id = store.suggestId(slugify(name))
  const model = store.prepare({
    id,
    name,
    description: `本机文件 · ${fallbackName}`,
    source: 'local',
    files: [{ role: 'model', path: resolvedPath, sizeBytes: info.size }],
    primaryFile: resolvedPath,
    contextWindow,
    maxTokens,
    mode: request.mode ?? config.defaultMode,
    managed: false,
    verified: true,
    installedAt: new Date().toISOString(),
    sizeBytes: info.size,
  })
  const added = await store.add(model)
  return { model: added, usedContextWindow: contextWindow, nativeContextLength: nativeContext }
}
