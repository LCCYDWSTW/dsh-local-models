/**
 * Same-origin management API served through the DSH web server. The Web
 * server enforces authentication and request-source checks before this
 * handler runs; this module validates JSON and dispatches to Host services.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'

import { API_PREFIX, PLUGIN_VERSION } from '../shared/constants.js'
import type {
  ActionResult,
  ApiOk,
  CategoryActionRequest,
  CatalogSource,
  DetailRequest,
  DownloadAction,
  DownloadActionRequest,
  DownloadRequest,
  DownloadTask,
  HardwareInfo,
  ImportRequest,
  InstalledModel,
  InstalledModelView,
  LocalModelsState,
  ModelActionRequest,
  ModelMode,
  ModelUpdateRequest,
  RepoDetail,
  RuntimeActionRequest,
  RuntimeInfo,
  SearchRequest,
  SearchResult,
} from '../shared/contracts.js'
import { normalizeReasoningLevel, reasoningLevelsFor } from '../shared/reasoning.js'
import { canUseStandardMode, MIN_STANDARD_MODE_CONTEXT } from '../shared/model-mode.js'
import type { ResolvedConfig } from './config.js'
import { classifyProvenance } from './catalog/provenance.js'
import { errorCode, errorMessage, HttpError, readJsonBody, requiredString, sendError, sendJson, asObject, optionalPositiveInt, optionalString } from './http.js'
import type { ImportOutcome } from './import.js'
import type { Logger, RuntimeManager } from './runtime-contract.js'
import type { ModelStore } from './store.js'

/** Catalog operations the API needs; implemented by src/host/catalog.ts. */
export interface CatalogFacade {
  search(request: SearchRequest): Promise<SearchResult>
  detail(request: DetailRequest): Promise<RepoDetail>
}

/** Download operations the API needs; implemented by src/host/downloads.ts. */
export interface DownloadsFacade {
  list(): DownloadTask[]
  enqueue(request: DownloadRequest): Promise<DownloadTask>
  action(id: string, action: DownloadAction): Promise<ActionResult>
}

/** Optional official-runtime installer status. */
export interface RuntimeInstallStatus {
  state?: string
  inProgress?: boolean
  progress?: number
  phase?: string
  error?: string
}

/** Runtime installer facade, adapted in index.ts to the concrete installer. */
export interface RuntimeInstallerFacade {
  status(): RuntimeInstallStatus
  install(): Promise<void>
  cancel?(): Promise<void>
  /** False on platforms without a pinned build; defaults to supported for API mocks. */
  installSupported?: boolean
}

export interface ApiDependencies {
  config: ResolvedConfig
  store: ModelStore
  runtime: RuntimeManager
  catalog: CatalogFacade
  downloads: DownloadsFacade
  log: Logger
  hardware(): Promise<HardwareInfo>
  importModel(request: ImportRequest): Promise<ImportOutcome>
  notifyModelsChanged(): Promise<void>
  /** Called after the settings page polls state; used for deferred host maintenance. */
  onStateRead?(): void
  installer?: RuntimeInstallerFacade
}

const CATALOG_SOURCES: readonly CatalogSource[] = ['curated', 'huggingface', 'modelscope']

function parseSource(value: unknown): CatalogSource {
  if (typeof value === 'string' && (CATALOG_SOURCES as readonly string[]).includes(value)) return value as CatalogSource
  throw new HttpError(400, 'INVALID_REQUEST', '未知的模型来源')
}

function parseSearchRequest(value: unknown): SearchRequest {
  const body = asObject(value)
  const source = parseSource(body.source)
  const query = optionalString(body, 'query') ?? ''
  const vendor = optionalString(body, 'vendor')
  const page = optionalPositiveInt(body, 'page', 10_000) ?? 1
  const limit = optionalPositiveInt(body, 'limit', 50) ?? 20
  return { source, query, vendor, page, limit }
}

function parseDetailRequest(value: unknown): DetailRequest {
  const body = asObject(value)
  return {
    source: parseSource(body.source),
    repoId: requiredString(body, 'repoId'),
    revision: optionalString(body, 'revision'),
  }
}

function parseDownloadRequest(value: unknown): DownloadRequest {
  const body = asObject(value)
  const kind = body.kind
  if (kind === 'url') {
    return {
      kind: 'url',
      url: requiredString(body, 'url'),
      name: optionalString(body, 'name'),
      sha256: optionalString(body, 'sha256'),
    }
  }
  if (kind === 'repo') {
    return {
      kind: 'repo',
      source: parseSource(body.source),
      repoId: requiredString(body, 'repoId'),
      quant: requiredString(body, 'quant'),
      revision: optionalString(body, 'revision'),
    }
  }
  throw new HttpError(400, 'INVALID_REQUEST', '下载请求必须指定来源类型')
}

function parseDownloadAction(value: unknown): DownloadActionRequest {
  const body = asObject(value)
  const action = requiredString(body, 'action')
  const allowed: readonly DownloadAction[] = ['pause', 'resume', 'cancel', 'retry', 'dismiss']
  if (!(allowed as readonly string[]).includes(action)) {
    throw new HttpError(400, 'INVALID_REQUEST', '未知的下载操作')
  }
  return { id: requiredString(body, 'id'), action: action as DownloadAction }
}

function parseModelAction(value: unknown): ModelActionRequest {
  const body = asObject(value)
  const action = requiredString(body, 'action')
  const allowed = ['start', 'stop', 'delete', 'setMode'] as const
  if (!(allowed as readonly string[]).includes(action)) {
    throw new HttpError(400, 'INVALID_REQUEST', '未知的模型操作')
  }
  const id = requiredString(body, 'id')
  if (action === 'setMode') {
    const mode = body.mode
    if (mode !== 'light' && mode !== 'standard') {
      throw new HttpError(400, 'INVALID_REQUEST', '对话模式必须是 light 或 standard')
    }
    return { id, action, mode: mode as ModelMode }
  }
  return { id, action: action as 'start' | 'stop' | 'delete' }
}

/** User-facing display-name validation for rename requests. */
function parseDisplayName(value: unknown): string {
  if (typeof value !== 'string') throw new HttpError(400, 'INVALID_NAME', '显示名称必须是文字')
  const name = value.trim()
  if (name.length === 0) throw new HttpError(400, 'INVALID_NAME', '显示名称不能为空')
  if (name.length > 80) throw new HttpError(400, 'INVALID_NAME', '显示名称最多 80 个字符')
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new HttpError(400, 'INVALID_NAME', '显示名称不能包含换行或控制字符')
  return name
}

/** Trim and validate a category label. Reserved labels are rejected so the
 * UI's built-in “uncategorized” bucket cannot collide with a custom group. */
function parseCategoryLabel(value: unknown, field: '分类名称' | '新分类名称'): string {
  if (typeof value !== 'string') throw new HttpError(400, 'INVALID_CATEGORY', `${field}必须是文字`)
  const name = value.trim()
  if (name.length === 0) throw new HttpError(400, 'INVALID_CATEGORY', `${field}不能为空`)
  if (name.length > 32) throw new HttpError(400, 'INVALID_CATEGORY', `${field}最多 32 个字符`)
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new HttpError(400, 'INVALID_CATEGORY', `${field}不能包含换行或控制字符`)
  const reserved = ['未分类', 'uncategorized', 'ungrouped']
  if (reserved.includes(name.toLocaleLowerCase())) {
    throw new HttpError(400, 'INVALID_CATEGORY', '“未分类”是保留名称，请换一个名称')
  }
  return name
}

function parseModelUpdate(value: unknown): ModelUpdateRequest {
  const body = asObject(value)
  const request: ModelUpdateRequest = { id: requiredString(body, 'id') }
  if (body.name !== undefined) request.name = parseDisplayName(body.name)
  if (body.category !== undefined) {
    if (body.category === null) request.category = null
    else {
      const raw = typeof body.category === 'string' ? body.category.trim() : ''
      request.category = raw === '' ? null : parseCategoryLabel(body.category, '分类名称')
    }
  }
  if (body.showInSelector !== undefined) {
    if (typeof body.showInSelector !== 'boolean') {
      throw new HttpError(400, 'INVALID_REQUEST', '“在模型选择器中显示”必须是布尔值')
    }
    request.showInSelector = body.showInSelector
  }
  if (body.reasoningDefault !== undefined) {
    const level = normalizeReasoningLevel(body.reasoningDefault)
    if (level === undefined) throw new HttpError(400, 'INVALID_REASONING_LEVEL', '思考档位必须是 off、low、medium 或 high')
    request.reasoningDefault = level
  }
  return request
}

function parseCategoryAction(value: unknown): CategoryActionRequest {
  const body = asObject(value)
  const action = requiredString(body, 'action')
  if (action === 'create') {
    return { action: 'create', name: parseCategoryLabel(body.name, '分类名称') }
  }
  if (action === 'rename') {
    return {
      action: 'rename',
      from: parseCategoryLabel(body.from, '分类名称'),
      to: parseCategoryLabel(body.to, '新分类名称'),
    }
  }
  if (action === 'delete') {
    return { action: 'delete', name: parseCategoryLabel(body.name, '分类名称') }
  }
  throw new HttpError(400, 'INVALID_REQUEST', '未知的分类操作')
}

  function parseImportRequest(value: unknown): ImportRequest {
    const body = asObject(value)
    const request: ImportRequest = { path: requiredString(body, 'path') }
    const mmprojPath = optionalString(body, 'mmprojPath')
    if (mmprojPath !== undefined) request.mmprojPath = mmprojPath
    const name = optionalString(body, 'name')
  if (name !== undefined) request.name = name
  const contextWindow = optionalPositiveInt(body, 'contextWindow', 1_048_576)
  if (contextWindow !== undefined) request.contextWindow = contextWindow
  const maxTokens = optionalPositiveInt(body, 'maxTokens', 131_072)
  if (maxTokens !== undefined) request.maxTokens = maxTokens
  if (body.mode === 'light' || body.mode === 'standard') request.mode = body.mode
  return request
}

function parseRuntimeAction(value: unknown): RuntimeActionRequest {
  const body = asObject(value)
  const action = requiredString(body, 'action')
  if (action !== 'detect' && action !== 'install') {
    throw new HttpError(400, 'INVALID_REQUEST', '未知的引擎操作')
  }
  return { action }
}

/** Adapt a persisted model to the view sent to the settings page. */
export function modelView(
  model: ReturnType<ModelStore['list']>[number],
  runtime: RuntimeManager,
  ): InstalledModelView {
  const state = runtime.states()[model.id]
  // Repository provenance is display-only and derived on read, so existing
  // installed models gain publisher/vendor labels without rewriting models.json.
  const provenance = model.repoId !== undefined
    && (model.source === 'curated' || model.source === 'huggingface' || model.source === 'modelscope')
    ? classifyProvenance({
        repoId: model.repoId,
        name: model.name,
        ...(model.source === 'curated' && model.vendor !== undefined ? { vendorHint: model.vendor } : {}),
      })
    : undefined
  return {
    ...model,
    ...(provenance?.publisher !== undefined ? { publisher: provenance.publisher } : {}),
    ...(provenance?.modelVendor !== undefined ? { modelVendor: provenance.modelVendor } : {}),
    ...(provenance !== undefined ? { publisherKind: provenance.publisherKind } : {}),
    runtimeStatus: state?.state ?? 'unloaded',
    ...(state?.message === undefined ? {} : { runtimeMessage: state.message }),
  }
}

/** Build the management API handler. */
export function createApiHandler(deps: ApiDependencies): (req: IncomingMessage, res: ServerResponse, peer?: unknown) => Promise<void> {
  const prefix = `${API_PREFIX}/`

  async function buildState(): Promise<LocalModelsState> {
    await deps.runtime.refresh().catch(error => {
      deps.log.warn(`local-models: runtime refresh failed: ${errorMessage(error)}`)
    })
    const baseRuntime = deps.runtime.info()
    let runtime: RuntimeInfo = baseRuntime
    if (deps.installer !== undefined) {
      const status = deps.installer.status()
      const installing = status.inProgress === true || status.state === 'installing'
      runtime = {
        ...baseRuntime,
        installSupported: deps.installer.installSupported ?? baseRuntime.installSupported ?? true,
        ...(installing ? { installInProgress: true } : {}),
        ...(typeof status.progress === 'number' ? { installProgress: status.progress } : {}),
        ...(status.error !== undefined && status.error !== '' ? { installError: status.error } : {}),
      }
    }
    const hardware = await deps.hardware().catch(() => ({
      platform: process.platform,
      arch: process.arch,
      totalMemoryBytes: 0,
      freeMemoryBytes: 0,
    }))
    return {
      version: PLUGIN_VERSION,
      provider: deps.config.provider,
      providerName: deps.config.providerName,
      dataDir: deps.config.resolvedDataDir,
      runtime,
      hardware,
      categories: deps.store.listCategories(),
      models: deps.store.list().map(model => modelView(model, deps.runtime)),
      downloads: deps.downloads.list(),
    }
  }

  async function handleModelAction(request: ModelActionRequest): Promise<ActionResult> {
    const model = deps.store.get(request.id)
    if (model === undefined) throw new HttpError(404, 'MODEL_NOT_FOUND', '找不到这个本地模型')

    if (request.action === 'setMode') {
      const mode = request.mode ?? 'light'
      if (mode === 'standard' && !canUseStandardMode(model.contextWindow)) {
        throw new HttpError(
          400,
          'STANDARD_MODE_CONTEXT_TOO_SMALL',
          `标准模式会把完整的 DSH 提示和工具定义发给模型，需要至少 ${MIN_STANDARD_MODE_CONTEXT / 1024}K 上下文；当前模型只有 ${model.contextWindow} tokens，请使用「轻聊」。`,
        )
      }
      const updated = await deps.store.update(model.id, { mode })
      if (updated === undefined) throw new HttpError(404, 'MODEL_NOT_FOUND', '找不到这个本地模型')
      return { message: mode === 'light' ? '已切换为轻聊模式' : '已切换为标准（工具）模式', model: modelView(updated, deps.runtime) }
    }

    if (request.action === 'start') {
      await deps.runtime.startModel(model.id)
      await deps.runtime.refresh().catch(() => undefined)
      return { message: `「${model.name}」已启动`, model: modelView(model, deps.runtime) }
    }

    if (request.action === 'stop') {
      await deps.runtime.stopModel(model.id)
      await deps.runtime.refresh().catch(() => undefined)
      return { message: `「${model.name}」已关闭，显存已释放`, model: modelView(model, deps.runtime) }
    }

    // Delete: stop an active model first, forget it, then delete only files we
    // own. External imports are never removed from disk.
    const state = deps.runtime.states()[model.id]
    if (state !== undefined && (state.state === 'loaded' || state.state === 'loading')) {
      await deps.runtime.stopModel(model.id)
    }
    const removed = await deps.store.remove(model.id)
    if (removed !== undefined) {
      await deps.store.removeManagedFiles(removed).catch(error => {
        deps.log.warn(`local-models: could not remove model files: ${errorMessage(error)}`)
      })
    }
    await deps.runtime.reloadModels?.().catch(error => {
      deps.log.warn(`local-models: could not refresh runtime preset after delete: ${errorMessage(error)}`)
    })
    await deps.notifyModelsChanged()
    return { message: removed?.managed ? `已删除「${model.name}」及其权重文件` : `已从列表移除「${model.name}」（本机文件仍保留在原处）` }
  }

  async function handleModelUpdate(request: ModelUpdateRequest): Promise<ActionResult> {
    const model = deps.store.get(request.id)
    if (model === undefined) throw new HttpError(404, 'MODEL_NOT_FOUND', '找不到这个本地模型')
    if (request.category !== undefined && request.category !== null
      && !deps.store.listCategories().includes(request.category)) {
      throw new HttpError(400, 'CATEGORY_NOT_FOUND', `分类「${request.category}」不存在，请先创建`)
    }
    if (request.reasoningDefault !== undefined && !reasoningLevelsFor(model).includes(request.reasoningDefault)) {
      throw new HttpError(400, 'REASONING_UNSUPPORTED', '这个模型不提供思考档位')
    }
    const patch: Partial<InstalledModel> = {}
    if (request.name !== undefined) patch.name = request.name
    if (request.category !== undefined) patch.category = request.category === null ? undefined : request.category
    if (request.showInSelector !== undefined) patch.showInSelector = request.showInSelector
    if (request.reasoningDefault !== undefined) patch.reasoningDefault = request.reasoningDefault
    const updated = await deps.store.update(model.id, patch)
    if (updated === undefined) throw new HttpError(404, 'MODEL_NOT_FOUND', '找不到这个本地模型')
    await deps.notifyModelsChanged()
    return { message: `已更新「${updated.name}」的设置`, model: modelView(updated, deps.runtime) }
  }

  async function handleCategoryAction(request: CategoryActionRequest): Promise<ActionResult> {
    const categories = deps.store.listCategories()
    const sameName = (left: string, right: string): boolean => left.toLocaleLowerCase() === right.toLocaleLowerCase()
    if (request.action === 'create') {
      if (categories.some(name => sameName(name, request.name))) {
        throw new HttpError(409, 'CATEGORY_EXISTS', `已经有名为「${request.name}」的分类了`)
      }
      await deps.store.addCategory(request.name)
      await deps.notifyModelsChanged()
      return { message: `已添加分类「${request.name}」` }
    }
    if (request.action === 'rename') {
      if (!categories.includes(request.from)) throw new HttpError(404, 'CATEGORY_NOT_FOUND', '找不到要改名的分类')
      if (request.from === request.to) return { message: '分类名称没有变化' }
      if (categories.some(name => name !== request.from && sameName(name, request.to))) {
        throw new HttpError(409, 'CATEGORY_EXISTS', `已经有名为「${request.to}」的分类了`)
      }
      await deps.store.renameCategory(request.from, request.to)
      await deps.notifyModelsChanged()
      return { message: `分类已改名为「${request.to}」` }
    }
    if (!categories.includes(request.name)) throw new HttpError(404, 'CATEGORY_NOT_FOUND', '找不到要删除的分类')
    await deps.store.deleteCategory(request.name)
    await deps.notifyModelsChanged()
    return { message: `已删除分类「${request.name}」，其中的模型已移到「未分类」` }
  }

  return async function handleApi(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase()
    const url = new URL(req.url ?? '/', 'http://localhost')
    const pathname = url.pathname
    if (!pathname.startsWith(prefix)) {
      sendError(res, 404, 'NOT_FOUND', '接口不存在')
      return
    }
    const endpoint = pathname.slice(prefix.length)

    try {
      if (endpoint === 'state') {
        if (method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', '只支持 GET')
        const state = await buildState()
        const body: ApiOk<LocalModelsState> = { ok: true, data: state }
        sendJson(res, 200, body)
        try { deps.onStateRead?.() } catch { /* maintenance must not break state reads */ }
        return
      }
      if (method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', '只支持 POST')
      const raw = await readJsonBody(req)
      const body = asObject(raw)

      if (endpoint === 'search') {
        const result = await deps.catalog.search(parseSearchRequest(body))
        sendJson(res, 200, { ok: true, data: result } satisfies ApiOk<SearchResult>)
        return
      }
      if (endpoint === 'detail') {
        const result = await deps.catalog.detail(parseDetailRequest(body))
        sendJson(res, 200, { ok: true, data: result } satisfies ApiOk<RepoDetail>)
        return
      }
      if (endpoint === 'downloads') {
        const task = await deps.downloads.enqueue(parseDownloadRequest(body))
        sendJson(res, 200, { ok: true, data: { task } })
        return
      }
      if (endpoint === 'downloads/action') {
        const request = parseDownloadAction(body)
        const result = await deps.downloads.action(request.id, request.action)
        sendJson(res, 200, { ok: true, data: result } satisfies ApiOk<ActionResult>)
        return
      }
      if (endpoint === 'models/action') {
        const result = await handleModelAction(parseModelAction(body))
        sendJson(res, 200, { ok: true, data: result } satisfies ApiOk<ActionResult>)
        return
      }
      if (endpoint === 'models/update') {
        const result = await handleModelUpdate(parseModelUpdate(body))
        sendJson(res, 200, { ok: true, data: result } satisfies ApiOk<ActionResult>)
        return
      }
      if (endpoint === 'categories/action') {
        const result = await handleCategoryAction(parseCategoryAction(body))
        sendJson(res, 200, { ok: true, data: result } satisfies ApiOk<ActionResult>)
        return
      }
      if (endpoint === 'import') {
        const outcome = await deps.importModel(parseImportRequest(body))
        await deps.notifyModelsChanged()
        const view = modelView(outcome.model, deps.runtime)
        sendJson(res, 200, { ok: true, data: { model: view } })
        return
      }
      if (endpoint === 'runtime') {
        const request = parseRuntimeAction(body)
        if (request.action === 'detect') {
          const runtime = await deps.runtime.detectRuntime()
          sendJson(res, 200, { ok: true, data: { runtime } })
          return
        }
        if (deps.installer === undefined || deps.installer.installSupported === false) {
          throw new HttpError(501, 'RUNTIME_INSTALL_UNSUPPORTED', '当前平台暂不支持自动安装推理引擎，请手动安装 llama.cpp 并在配置中指定 llama-server 路径')
        }
        await deps.installer.install()
        const runtime = await deps.runtime.detectRuntime()
        sendJson(res, 200, { ok: true, data: { runtime } })
        return
      }
      throw new HttpError(404, 'NOT_FOUND', '接口不存在')
    } catch (error) {
      if (error instanceof HttpError) {
        sendError(res, error.status, error.code, error.message)
        return
      }
      const message = errorMessage(error)
      const domainCode = error !== null && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
        ? (error as { code: string }).code
        : undefined
      const normalizedCode = (domainCode ?? errorCode(error)).toUpperCase().replace(/[^A-Z0-9_]/g, '_')
      const status = normalizedCode === 'NOT_FOUND' || normalizedCode === 'UNKNOWN_MODEL' || normalizedCode === 'MODEL_FILE_MISSING'
        ? 404
        : normalizedCode === 'DUPLICATE' || normalizedCode === 'ALREADY_IMPORTED' || normalizedCode === 'INVALID_STATE'
          ? 409
          : domainCode !== undefined
            ? 400
            : 500
      deps.log.warn(`local-models: API ${endpoint} failed: ${message}`)
      sendError(res, status, normalizedCode, message)
    }
  }
}
