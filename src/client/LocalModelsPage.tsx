/**
 * The Local models settings page: header + engine state, install banner,
 * three tabs (library / installed / add), a 1.2 s state poll that pauses while
 * the document is hidden, and a single role=status feedback line for every
 * action. Tab views stay mounted after first visit so searches, drafts and a
 * repository detail survive switching tabs.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { SETTINGS_TAB_STORAGE_KEY } from '../shared/constants'
import type { DownloadTask, LocalModelsState, RuntimeInfo } from '../shared/contracts'
import { api, errorMessage } from './api'
import { TAB_LABEL_KEYS, type Translate } from './locales'
import {
  canInstallRuntime,
  formatBytes,
  isAbortError,
  isDownloadOpen,
  normalizePercent,
  POLL_MS,
  runtimeTone,
  TABS,
  type TabId,
} from './pure'
import { AddView } from './AddView'
import { CatalogView } from './CatalogView'
import { InstalledView } from './InstalledView'
import { STYLES } from './styles'
import {
  Chip,
  IconAlert,
  IconInfo,
  IconLayers,
  IconRefresh,
  Notice,
  ProgressBar,
  StateBlock,
} from './ui'

export interface LocalModelsPageProps {
  t: Translate
  /** Leave the settings panel; supplied by the settings shell. Unused here. */
  close?: () => void
}

type NoticeState = { kind: 'success' | 'error' | 'info'; text: string; seq: number }
type RuntimeAction = 'install' | 'detect'

interface ViewState {
  tab: TabId
  visited: TabId[]
}

/** Read (without consuming) the one-shot tab another surface may leave for us. */
function readStoredTab(): TabId | null {
  try {
    if (typeof window !== 'undefined') {
      const stored = window.localStorage.getItem(SETTINGS_TAB_STORAGE_KEY)
      if (stored === 'catalog' || stored === 'installed' || stored === 'add') return stored
    }
  } catch {
    // Storage may be unavailable (private mode); the default tab still works.
  }
  return null
}

/** Initial tab and the set of views mounted so far. */
function initialView(): ViewState {
  const tab: TabId = readStoredTab() ?? 'catalog'
  return { tab, visited: [tab] }
}

/** Initial skeleton shown before the first state answer arrives. */
function InitialSkeleton({ label }: { label: string }) {
  return (
    <>
      <div className="lm-loadingRow" role="status">
        <span className="lm-spinner" aria-hidden="true" />{label}
      </div>
      <div className="lm-grid" aria-hidden="true">
        {[0, 1, 2, 3].map(index => (
          <div className="lm-skelCard" key={index}>
            <div className="lm-skelLine lm-skelLineTall" style={{ width: '58%' }} />
            <div className="lm-skelLine" style={{ width: '34%' }} />
            <div className="lm-skelLine" style={{ width: '92%' }} />
            <div className="lm-skelLine" style={{ width: '72%' }} />
          </div>
        ))}
      </div>
    </>
  )
}

function EngineChip({ t, runtime }: { t: Translate; runtime: RuntimeInfo }) {
  const tone = runtimeTone(runtime)
  const pct = normalizePercent(runtime.installProgress)
  const label = tone === 'installing'
    ? t('engine.installingPct', { pct })
    : tone === 'running'
      ? t('engine.running')
      : tone === 'ready'
        ? t('engine.ready')
        : tone === 'error'
          ? t('engine.error')
          : t('engine.missing')
  const chipTone = tone === 'running' || tone === 'ready'
    ? 'success'
    : tone === 'installing'
      ? 'info'
      : tone === 'error'
        ? 'error'
        : 'warn'
  const title = [
    runtime.version !== undefined && runtime.version.length > 0 ? `llama.cpp ${runtime.version}` : undefined,
    runtime.message,
    runtime.executablePath,
  ].filter((part): part is string => typeof part === 'string' && part.length > 0).join(' · ')
  return (
    <Chip tone={chipTone} className="lm-engineChip">
      <span className="lm-engineChipInner" title={title.length > 0 ? title : undefined} aria-label={t('engine.statusAria', { status: label })}>
        {tone === 'installing' ? <span className="lm-spinner" aria-hidden="true" /> : <span className="lm-dot" aria-hidden="true" />}
        {label}
      </span>
    </Chip>
  )
}

/** The install / error / missing-runtime banner. Renders nothing when usable. */
function EngineBanner({
  t,
  runtime,
  busy,
  onInstall,
  onDetect,
}: {
  t: Translate
  runtime: RuntimeInfo
  busy: RuntimeAction | null
  onInstall: () => void
  onDetect: () => void
}) {
  const tone = runtimeTone(runtime)
  if (tone === 'running' || tone === 'ready') return null

  const installSupported = runtime.installSupported === true
  const canInstall = canInstallRuntime(runtime) && installSupported
  const detectButton = (
    <button
      type="button"
      className="lm-btn lm-btnSecondary lm-btnSm"
      disabled={busy !== null}
      aria-busy={busy === 'detect' || undefined}
      onClick={onDetect}
    >
      {busy === 'detect' ? <span className="lm-spinner" aria-hidden="true" /> : null}
      {busy === 'detect' ? t('banner.detecting') : t('banner.detect')}
    </button>
  )
  const installButton = canInstall
    ? (
      <button
        type="button"
        className="lm-btn lm-btnPrimary lm-btnSm"
        disabled={busy !== null}
        aria-busy={busy === 'install' || undefined}
        onClick={onInstall}
      >
        {busy === 'install' ? <span className="lm-spinner" aria-hidden="true" /> : null}
        {busy === 'install' ? t('engine.installing') : tone === 'error' ? t('banner.retryInstall') : t('banner.install')}
      </button>
    )
    : null

  if (tone === 'installing') {
    const pct = normalizePercent(runtime.installProgress)
    return (
      <div className="lm-banner lm-bannerInfo" role="status">
        <span className="lm-bannerIcon"><IconInfo size={15} /></span>
        <div className="lm-bannerBody">
          <p className="lm-bannerTitle">{t('banner.installing.title')}</p>
          <p className="lm-bannerText">{t('banner.installing.body')}</p>
          <div className="lm-bannerProgress">
            <ProgressBar value={pct} tone="info" indeterminate={runtime.installProgress === undefined} label={t('banner.installing.title')} />
            <span className="lm-bannerProgressText">{pct}%</span>
          </div>
        </div>
      </div>
    )
  }

  if (tone === 'error') {
    const detail = runtime.installError !== undefined && runtime.installError.length > 0
      ? runtime.installError
      : runtime.message !== undefined && runtime.message.length > 0
        ? runtime.message
        : t('banner.missing.body')
    return (
      <div className="lm-banner lm-bannerError" role="status">
        <span className="lm-bannerIcon"><IconAlert size={15} /></span>
        <div className="lm-bannerBody">
          <p className="lm-bannerTitle">{t('banner.installError.title')}</p>
          <p className="lm-bannerText">{detail}</p>
          <div className="lm-bannerActions">{installButton}{detectButton}</div>
        </div>
      </div>
    )
  }

  // tone === 'missing'
  return (
    <div className="lm-banner lm-bannerWarn">
      <span className="lm-bannerIcon"><IconAlert size={15} /></span>
      <div className="lm-bannerBody">
        <p className="lm-bannerTitle">{t('banner.missing.title')}</p>
        <p className="lm-bannerText">{installSupported ? t('banner.missing.body') : t('banner.noInstaller')}</p>
        <div className="lm-bannerActions">{installButton}{detectButton}</div>
      </div>
    </div>
  )
}

/** The Local models settings page. */
export function LocalModelsPage({ t }: LocalModelsPageProps) {
  const [state, setState] = useState<LocalModelsState | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [view, setView] = useState<ViewState>(initialView)
  const [notice, setNotice] = useState<NoticeState | null>(null)
  const [runtimeBusy, setRuntimeBusy] = useState<RuntimeAction | null>(null)

  const noticeSeq = useRef(0)
  const stateSeq = useRef(0)
  const appliedSeq = useRef(0)
  const pollAbort = useRef<AbortController | null>(null)
  const pollInFlight = useRef(false)
  const refreshCount = useRef(0)
  const prevStatuses = useRef<Map<string, DownloadTask['status']> | null>(null)
  const mounted = useRef(true)

  // The stored tab is single-use; consume it after mount (not in the state
  // initializer, which React may run twice in development).
  useEffect(() => {
    try {
      window.localStorage.removeItem(SETTINGS_TAB_STORAGE_KEY)
    } catch {
      // Storage may be unavailable; nothing to consume.
    }
  }, [])

  const notify = useCallback((kind: 'success' | 'error' | 'info', text: string) => {
    noticeSeq.current += 1
    setNotice({ kind, text, seq: noticeSeq.current })
  }, [])

  const switchTab = useCallback((tab: TabId) => {
    setView(previous => previous.tab === tab
      ? previous
      : { tab, visited: previous.visited.includes(tab) ? previous.visited : [...previous.visited, tab] })
  }, [])

  const fetchState = useCallback(async (signal?: AbortSignal): Promise<LocalModelsState | null> => {
    const seq = ++stateSeq.current
    try {
      const next = await api.getState(signal)
      if (signal?.aborted) return null
      if (seq >= appliedSeq.current) {
        appliedSeq.current = seq
        setState(next)
        setLoadError(null)
      }
      return next
    } catch (failure) {
      if (isAbortError(failure) || signal?.aborted) return null
      if (seq >= appliedSeq.current) setLoadError(failure)
      return null
    }
  }, [])

  const refresh = useCallback(async (): Promise<LocalModelsState | null> => {
    refreshCount.current += 1
    setRefreshing(true)
    try {
      return await fetchState()
    } finally {
      refreshCount.current -= 1
      if (refreshCount.current === 0) setRefreshing(false)
    }
  }, [fetchState])

  // Initial load, then a poll that skips while the document is hidden and
  // catches up as soon as it becomes visible again. One request at a time.
  useEffect(() => {
    mounted.current = true
    const tick = (): void => {
      if (!mounted.current) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      if (pollInFlight.current) return
      const controller = new AbortController()
      pollAbort.current = controller
      pollInFlight.current = true
      void fetchState(controller.signal).finally(() => {
        pollInFlight.current = false
        if (pollAbort.current === controller) pollAbort.current = null
      })
    }
    tick()
    const timer = window.setInterval(tick, POLL_MS)
    const onVisibility = (): void => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      mounted.current = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      pollAbort.current?.abort()
    }
  }, [fetchState])

  // Tell the user once when a task they watched reaches "completed".
  useEffect(() => {
    if (state === null) return
    const previous = prevStatuses.current
    const next = new Map<string, DownloadTask['status']>()
    for (const task of state.downloads) {
      next.set(task.id, task.status)
      const before = previous?.get(task.id)
      if (before !== undefined && before !== 'completed' && task.status === 'completed') {
        notify('success', t('action.downloadCompleted', { name: task.name.length > 0 ? task.name : task.modelId }))
      }
    }
    prevStatuses.current = next
  }, [state, t, notify])

  const installRuntime = useCallback(async () => {
    if (runtimeBusy !== null) return
    setRuntimeBusy('install')
    try {
      await api.runtime('install')
      const next = await refresh()
      if (next !== null && next.runtime.available) notify('success', t('action.installDone'))
      else if (next !== null && next.runtime.installError !== undefined && next.runtime.installError.length > 0) {
        notify('error', t('feedback.actionFailed', { message: next.runtime.installError }))
      } else notify('info', t('action.installStarted'))
    } catch (failure) {
      notify('error', t('feedback.actionFailed', { message: errorMessage(t, failure) }))
    } finally {
      setRuntimeBusy(null)
    }
  }, [runtimeBusy, refresh, notify, t])

  const detectRuntime = useCallback(async () => {
    if (runtimeBusy !== null) return
    setRuntimeBusy('detect')
    try {
      await api.runtime('detect')
      const next = await refresh()
      if (next !== null && next.runtime.available) notify('success', t('action.detectFound'))
      else notify('info', t('action.detectDone'))
    } catch (failure) {
      notify('error', t('feedback.actionFailed', { message: errorMessage(t, failure) }))
    } finally {
      setRuntimeBusy(null)
    }
  }, [runtimeBusy, refresh, notify, t])

  const hardwareParts: string[] = []
  if (state !== null) {
    const hardware = state.hardware
    if (hardware.gpuName !== undefined && hardware.gpuName.length > 0) {
      hardwareParts.push(hardware.vramBytes !== undefined && hardware.vramBytes > 0
        ? t('hardware.gpu', { gpu: hardware.gpuName, vram: formatBytes(hardware.vramBytes) })
        : hardware.gpuName)
    } else if (hardware.cpu !== undefined && hardware.cpu.length > 0) {
      hardwareParts.push(hardware.cpu)
    }
    if (hardware.totalMemoryBytes > 0) {
      hardwareParts.push(t('hardware.ram', { memory: formatBytes(hardware.totalMemoryBytes) }))
    }
  }

  const openDownloads = state === null ? 0 : state.downloads.filter(task => isDownloadOpen(task.status)).length
  const initialError = state === null && loadError !== null
  const loadingInitial = state === null && loadError === null

  return (
    <div className="lm-root">
      <style>{STYLES}</style>

      <header className="lm-header">
        <div className="lm-heading">
          <div className="lm-titleRow">
            <span className="lm-mark" aria-hidden="true"><IconLayers size={18} /></span>
            <h2 className="lm-title">{t('title')}</h2>
          </div>
          <p className="lm-intro">{t('intro')}</p>
          {hardwareParts.length > 0
            ? (
              <div className="lm-hardware">
                <span>{t('hardware.thisMachine')}</span>
                {hardwareParts.map((part, index) => (
                  <span key={`${part}-${index}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                    <span className="lm-hardwareSep" aria-hidden="true">·</span>
                    <span>{part}</span>
                  </span>
                ))}
              </div>
            )
            : null}
        </div>
        <div className="lm-headerSide">
          {state !== null ? <EngineChip t={t} runtime={state.runtime} /> : null}
          {state !== null
            ? (
              <button
                type="button"
                className="lm-btn lm-btnSecondary lm-btnSm"
                disabled={refreshing}
                aria-busy={refreshing || undefined}
                onClick={() => { void refresh() }}
              >
                {refreshing ? <span className="lm-spinner" aria-hidden="true" /> : <IconRefresh size={14} />}
                {refreshing ? t('refreshing') : t('refresh')}
              </button>
            )
            : null}
        </div>
      </header>

      {notice !== null
        ? (
          <Notice
            kind={notice.kind}
            text={notice.text}
            dismissLabel={t('feedback.dismiss')}
            onDismiss={() => setNotice(null)}
          />
        )
        : null}

      {initialError
        ? (
          <StateBlock
            tone="error"
            icon={<IconAlert size={20} />}
            title={t('feedback.stateErrorTitle')}
            body={errorMessage(t, loadError)}
          >
            <button type="button" className="lm-btn lm-btnSecondary lm-btnSm" onClick={() => { void refresh() }}>
              {t('feedback.retry')}
            </button>
          </StateBlock>
        )
        : loadingInitial
          ? (
            <div className="lm-panel">
              <InitialSkeleton label={t('feedback.loading')} />
            </div>
          )
          : state !== null
            ? (
              <>
                <EngineBanner
                  t={t}
                  runtime={state.runtime}
                  busy={runtimeBusy}
                  onInstall={() => { void installRuntime() }}
                  onDetect={() => { void detectRuntime() }}
                />

                {loadError !== null
                  ? (
                    <div className="lm-notice lm-noticeError" role="status">
                      <span className="lm-noticeIcon"><IconAlert size={14} /></span>
                      <span className="lm-noticeText">{t('feedback.offline')}</span>
                      <button
                        type="button"
                        className="lm-btn lm-btnSecondary lm-btnXs"
                        onClick={() => { void refresh() }}
                      >
                        {t('feedback.retry')}
                      </button>
                    </div>
                  )
                  : null}

                <div className="lm-tabs" role="tablist" aria-label={t('tabs.label')}>
                  {TABS.map(tab => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      id={`lm-tab-${tab}`}
                      className="lm-tab"
                      aria-selected={view.tab === tab}
                      aria-controls={`lm-panel-${tab}`}
                      onClick={() => switchTab(tab)}
                    >
                      {t(TAB_LABEL_KEYS[tab])}
                      {tab === 'installed'
                        ? <span className="lm-tabCount">{state.models.length}</span>
                        : null}
                      {tab === 'installed' && openDownloads > 0
                        ? (
                          <span
                            className="lm-tabDot"
                            role="img"
                            aria-label={t('tab.downloadsBadgeTitle', { n: openDownloads })}
                          />
                        )
                        : null}
                    </button>
                  ))}
                </div>

                {view.visited.includes('catalog')
                  ? (
                    <div role="tabpanel" id="lm-panel-catalog" aria-labelledby="lm-tab-catalog" hidden={view.tab !== 'catalog'}>
                      <CatalogView t={t} notify={notify} switchTab={switchTab} refresh={refresh} hardware={state.hardware} />
                    </div>
                  )
                  : null}
                {view.visited.includes('installed')
                  ? (
                    <div role="tabpanel" id="lm-panel-installed" aria-labelledby="lm-tab-installed" hidden={view.tab !== 'installed'}>
                      <InstalledView t={t} state={state} notify={notify} switchTab={switchTab} refresh={refresh} />
                    </div>
                  )
                  : null}
                {view.visited.includes('add')
                  ? (
                    <div role="tabpanel" id="lm-panel-add" aria-labelledby="lm-tab-add" hidden={view.tab !== 'add'}>
                      <AddView t={t} notify={notify} switchTab={switchTab} refresh={refresh} hardware={state.hardware} />
                    </div>
                  )
                  : null}

                <footer className="lm-footer">
                  {state.dataDir.length > 0
                    ? (
                      <span className="lm-footerItem">
                        <span>{t('footer.dataDir')}</span>
                        <span className="lm-footerValue lm-mono" title={state.dataDir}>{state.dataDir}</span>
                      </span>
                    )
                    : null}
                  <span className="lm-footerItem">
                    <span>{t('footer.provider')}</span>
                    <span className="lm-footerValue">{state.providerName.length > 0 ? state.providerName : state.provider}</span>
                  </span>
                  {state.version.length > 0
                    ? <span className="lm-footerItem">{t('footer.version', { version: state.version })}</span>
                    : null}
                  <span className="lm-footerSpacer" />
                  <span className="lm-footerItem">{t('footer.localOnly')}</span>
                </footer>
              </>
            )
            : null}
    </div>
  )
}
