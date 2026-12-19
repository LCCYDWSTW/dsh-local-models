/**
 * dsh-local-models Host plugin.
 *
 * Wires the model registry, catalog, downloader, managed llama-server runtime,
 * and DSH LLM adapter together, then serves the settings page's same-origin
 * management API through DSH's own authenticated web server.
 */
import type { Context } from '@deepseek-ai/cordis'
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'

import { API_PREFIX } from '../shared/constants.js'
import type { ImportRequest, RuntimeInfo } from '../shared/contracts.js'
import { LocalModelsAdapter } from './adapter.js'
import { createApiHandler, type RuntimeInstallerFacade } from './api.js'
import { CatalogService } from './catalog.js'
import { syncCompactionPolicies, type CompactionConfigEditor } from './compaction.js'
import { ConfigSchema, resolveConfig, type Config as LocalModelsConfig } from './config.js'
import { DownloadManager } from './downloads.js'
import type { AttachmentStoreLike } from './history.js'
import { importLocalGguf } from './import.js'
import type { Logger, RuntimeManager } from './runtime-contract.js'
import { createRuntimeManager } from './runtime.js'
import { RuntimeInstaller } from './runtime-installer.js'
import { ModelStore } from './store.js'

/** Plugin name shown in loader diagnostics. */
export const name = 'local-models'

/** The LLM registry must be present before the adapter can register. */
export const inject = ['llm']

/** Validated configuration schema for the bundle row. */
export const Config = ConfigSchema

interface WebServerLike {
  register(route: {
    kind: 'exact' | 'prefix'
    path: string
    handler: (req: IncomingMessage, res: ServerResponse, peer?: unknown) => void | Promise<void>
    auth?: 'required' | 'anonymous' | 'deny' | { required: boolean } | unknown
  }): () => void
}

interface LlmRegistryLike {
  registerAdapter(providers: string[], adapter: unknown): (() => void) & { replace?: (routes: string[]) => void }
}

interface CtxLike {
  llm: LlmRegistryLike
  logger: { info(message: string): void; warn(message: string): void; error(message: string): void }
  effect(fn: () => unknown, label?: string): unknown
  on(event: string, listener: (...args: unknown[]) => unknown): () => void
  get(service: string): unknown
  inject(services: string[], callback: (ctx: CtxLike) => void): void
  emit(event: string, ...args: unknown[]): void
}

function makeLogger(ctx: CtxLike, sink?: (message: string) => void): Logger {
  const write = (level: string, message: string): void => {
    try { sink?.(`${level} ${message}`) } catch { /* ignore */ }
  }
  return {
    info: (message: string) => {
      try { ctx.logger.info(message) } catch { /* logging never breaks the service */ }
      write('INFO', message)
    },
    warn: (message: string) => {
      try { ctx.logger.warn(message) } catch { /* ignore */ }
      write('WARN', message)
    },
    error: (message: string) => {
      try { ctx.logger.error(message) } catch { /* ignore */ }
      write('ERROR', message)
    },
  }
}

/**
 * Compose and start the plugin. Runtime/settings state lives outside the
 * package under the resolved data directory, so upgrading the plugin keeps
 * models and downloads intact.
 */
export async function apply(rawCtx: Context, rawConfig: LocalModelsConfig): Promise<void> {
  const ctx = rawCtx as unknown as CtxLike
  const config = resolveConfig(rawConfig)
  const bootLog = (message: string): void => {
    try {
      mkdirSync(path.join(config.resolvedDataDir, 'logs'), { recursive: true })
      appendFileSync(
        path.join(config.resolvedDataDir, 'logs', 'plugin.log'),
        `${new Date().toISOString()} ${message}\n`,
        'utf8',
      )
    } catch { /* diagnostics must never break startup */ }
  }
  const log = makeLogger(ctx, bootLog)
  bootLog(`apply start — provider=${config.provider}`)
  const store = ModelStore.fromConfig(config)
  await store.load()
  bootLog(`models loaded — count=${store.list().length}`)

  let compactionEditor: CompactionConfigEditor | undefined
  let compactionTimer: ReturnType<typeof setTimeout> | undefined
  let lastCompactionModelSignature: string | undefined
  let lastCompactionWarning: string | undefined
  let disposed = false
  const compactionModelSignature = (): string => JSON.stringify(
    store.list().map(model => [model.id, model.contextWindow, model.maxTokens]),
  )

  const runtime = createRuntimeManager({ config, store, logger: log })
  const catalog = new CatalogService({ logger: log, ...(config.hfEndpoint ? { hfEndpoint: config.hfEndpoint } : {}) })
  const installer = new RuntimeInstaller({ store, log })

  const runCompactionSync = (attempt = 0): void => {
    if (disposed || compactionEditor === undefined) return
    void syncCompactionPolicies(compactionEditor, config.provider, store.list(), log)
      .then(() => {
        lastCompactionModelSignature = compactionModelSignature()
        lastCompactionWarning = undefined
      })
      .catch(error => {
        const message = error instanceof Error ? error.message : String(error)
        // ConfigEditorEdit runs a DSH HMR transaction. A model change that
        // arrives during startup/recomposition can land inside the enclosing
        // transaction; retry after the loader settles rather than giving up.
        if (/HMR transactions cannot be nested/i.test(message) && attempt < 4) {
          if (compactionTimer !== undefined) clearTimeout(compactionTimer)
          compactionTimer = setTimeout(() => {
            compactionTimer = undefined
            runCompactionSync(attempt + 1)
          }, 800 * (attempt + 1))
          compactionTimer.unref?.()
          return
        }
        if (message !== lastCompactionWarning) {
          lastCompactionWarning = message
          log.warn(`local-models: could not update compaction policies: ${message}`)
        }
      })
  }

  const scheduleCompactionSync = (delayMs = 250): void => {
    if (disposed || compactionEditor === undefined) return
    if (compactionModelSignature() === lastCompactionModelSignature) return
    if (compactionTimer !== undefined) clearTimeout(compactionTimer)
    compactionTimer = setTimeout(() => {
      compactionTimer = undefined
      runCompactionSync()
    }, delayMs)
    compactionTimer.unref?.()
  }

  // The API handler and adapter read the live store; all mutations go through
  // the store so in-memory and on-disk views stay consistent.
  const notifyModelsUpdated = (): void => {
    try {
      ctx.emit('llm/models-updated', config.provider)
    } catch (error) {
      log.warn(`local-models: could not broadcast model catalog update: ${error instanceof Error ? error.message : String(error)}`)
    }
    scheduleCompactionSync()
  }

  const downloads = new DownloadManager({
    store,
    catalog,
    config,
    log,
    onModelsChanged: notifyModelsUpdated,
  })

  // Attachments is an optional service. `ctx.get` does not cross service
  // injection scopes in this composition, so resolve it through a scoped
  // optional injection (the same pattern as webServer below) and let the
  // adapter read the current handle lazily when a vision request needs it.
  // Never part of `inject`: text-only deployments and downloads still work
  // without any attachment provider, and images fail clearly at request time.
  let attachments: AttachmentStoreLike | undefined
  try {
    ctx.inject(['attachments'], (hostCtx) => {
      try {
        attachments = hostCtx.get('attachments') as AttachmentStoreLike | undefined
        bootLog(`attachments injected — service=${attachments === undefined ? 'undefined' : 'present'}`)
        hostCtx.effect(() => () => { attachments = undefined }, 'local-models: release attachments handle')
      } catch {
        attachments = undefined
      }
    })
  } catch {
    attachments = undefined
  }

  const adapter = new LocalModelsAdapter({
    providerName: config.providerName,
    runtime,
    models: store,
    categories: () => store.listCategories(),
    lightSystemPrompt: config.lightSystemPrompt,
    resolveAttachments: () => attachments,
  })

  // Register the provider before doing slower init work so the catalog can
  // render as soon as DSH asks for it.
  ctx.effect(
    () => ctx.llm.registerAdapter([config.provider], adapter),
    'local-models: register LLM provider',
  )

  await runtime.init().catch(error => {
    log.warn(`local-models: runtime init failed: ${error instanceof Error ? error.message : String(error)}`)
  })
  bootLog(`runtime init done — available=${runtime.info().available}`)
  try {
    await downloads.init()
  } catch (error) {
    log.warn(`local-models: downloads init failed: ${error instanceof Error ? error.message : String(error)}`)
  }
  bootLog(`downloads init done — count=${downloads.list().length}`)

  const installerFacade: RuntimeInstallerFacade = {
    status: () => installer.status(),
    installSupported: installer.installSupported,
    install: async () => {
      await installer.install()
      await runtime.detectRuntime().catch(() => undefined)
    },
    cancel: async () => {
      await installer.cancel()
    },
  }

  const api = createApiHandler({
    config,
    store,
    runtime,
    catalog,
    downloads,
    log,
    hardware: () => runtime.sampleHardware(),
    importModel: (request: ImportRequest) => importLocalGguf(store, config, request),
    notifyModelsChanged: async () => { notifyModelsUpdated() },
    onStateRead: () => scheduleCompactionSync(80),
    installer: installerFacade,
  })

  // Optional service: wait for DSH's web server in browser-facing profiles.
  // A headless composition without it still gets the adapter and runtime, just
  // no settings UI API. `ctx.get` does not cross service injection scopes, so
  // the optional dependency is acquired through `ctx.inject`.
  ctx.inject(['webServer'], (hostCtx) => {
    try {
      const webServer = hostCtx.get('webServer') as WebServerLike
      bootLog(`webServer injected — service=${webServer === undefined ? 'undefined' : 'present'}`)
      hostCtx.effect(
        () => webServer.register({
          kind: 'prefix',
          // Prefix routes match `p` and `p/<anything>`; a trailing slash in
          // `p` would only match paths containing a doubled slash.
          path: API_PREFIX,
          auth: 'required',
          handler: api,
        }),
        'local-models: settings API',
      )
      bootLog(`settings API registered at ${API_PREFIX}`)
    } catch (error) {
      bootLog(`settings API registration failed — ${error instanceof Error ? error.message : String(error)}`)
    }
  })

  // Optional: keep DSH's context-compaction budget valid for short local
  // contexts. The editor is only present in a configurable profile.
  ctx.inject(['configEditor'], (hostCtx) => {
    try {
      bootLog('configEditor injected')
      compactionEditor = hostCtx.get('configEditor') as CompactionConfigEditor
      bootLog(`configEditor service=${compactionEditor === undefined ? 'undefined' : 'present'}`)
      // Do not edit config from this apply callback: the loader's HMR
      // transaction is inherited through timers, so the edit would be rejected
      // as nested. The settings page's state poll invokes `onStateRead` from an
      // ordinary HTTP request context, where the write can run safely.
    } catch (error) {
      bootLog(`compaction sync unavailable — ${error instanceof Error ? error.message : String(error)}`)
    }
  })

  ctx.effect(() => async () => {
    disposed = true
    if (compactionTimer !== undefined) {
      clearTimeout(compactionTimer)
      compactionTimer = undefined
    }
    await Promise.allSettled([
      installer.dispose(),
      downloads.dispose(),
      runtime.dispose(),
    ])
  }, 'local-models: release runtime and downloads')

  log.info(`local-models: ready — provider=${config.provider}, data=${config.resolvedDataDir}, models=${store.list().length}`)
  bootLog('apply complete')
}

export { ConfigSchema, resolveConfig } from './config.js'
export { ModelStore } from './store.js'
export { LocalModelsAdapter } from './adapter.js'
export { CatalogService } from './catalog.js'
export { DownloadManager } from './downloads.js'
export { RuntimeInstaller } from './runtime-installer.js'
export { createRuntimeManager } from './runtime.js'
export type { RuntimeInfo, RuntimeManager }

export default { name, inject, Config, apply }
