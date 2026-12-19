/**
 * "Installed" tab: live download tasks (progress, speed, ETA, pause / resume /
 * cancel / retry / dismiss) followed by installed model cards with runtime
 * state, chat-mode switch, start / stop and inline delete confirmation.
 */
import { useCallback, useState } from 'react'
import type {
  DownloadAction,
  DownloadTask,
  InstalledModelView,
  LocalModelsState,
  ModelMode,
} from '../shared/contracts'
import { api, errorMessage } from './api'
import {
  DOWNLOAD_STATUS_KEYS,
  MODE_LABEL_KEYS,
  MODEL_STATUS_KEYS,
  ORIGIN_LABEL_KEYS,
  type Translate,
} from './locales'
import {
  downloadPercent,
  downloadStatusTone,
  formatBytes,
  formatContext,
  formatEta,
  formatSpeed,
  isVisionInstalled,
  modelVendorOf,
  modelStatusTone,
  publisherKindOf,
  publisherOf,
  showModelVendor,
  type TabId,
} from './pure'
import {
  Chip,
  IconAlert,
  IconArrowRight,
  IconDownload,
  IconEye,
  IconFolder,
  IconLayers,
  IconPlay,
  IconStop,
  IconTrash,
  ProgressBar,
  StateBlock,
} from './ui'

interface InstalledViewProps {
  t: Translate
  state: LocalModelsState
  notify: (kind: 'success' | 'error' | 'info', text: string) => void
  switchTab: (tab: TabId) => void
  refresh: () => Promise<LocalModelsState | null>
}

function originLabel(t: Translate, task: Pick<DownloadTask, 'source'>): string {
  return t(ORIGIN_LABEL_KEYS[task.source] ?? 'installed.source.local')
}

/** Download row actions allowed by the task's current status. */
function taskActions(status: DownloadTask['status']): DownloadAction[] {
  switch (status) {
    case 'queued': return ['cancel']
    case 'downloading': return ['pause', 'cancel']
    case 'verifying': return ['cancel']
    case 'paused': return ['resume', 'cancel']
    case 'error': return ['retry', 'dismiss']
    case 'completed': return ['dismiss']
  }
}

function taskActionLabel(t: Translate, action: DownloadAction): string {
  switch (action) {
    case 'pause': return t('downloads.pause')
    case 'resume': return t('downloads.resume')
    case 'cancel': return t('downloads.cancel')
    case 'retry': return t('downloads.retry')
    case 'dismiss': return t('downloads.dismiss')
  }
}

/** One row of the download queue. */
function TaskRow({
  task,
  t,
  pending,
  onAction,
}: {
  task: DownloadTask
  t: Translate
  pending: { id: string; action: DownloadAction } | null
  onAction: (task: DownloadTask, action: DownloadAction) => void
}) {
  const busy = pending !== null && pending.id === task.id
  const tone = downloadStatusTone(task.status)
  const indeterminate = task.status === 'queued' || task.status === 'verifying'
  const percent = downloadPercent(task)
  const showProgress = task.status !== 'completed'
  const metaParts = [originLabel(t, task), task.quant, task.params, task.vendor].filter((part): part is string => typeof part === 'string' && part.length > 0)
  const speed = formatSpeed(task.bytesPerSecond)
  const eta = formatEta(task.etaSeconds)
  return (
    <div className={`lm-task${task.status === 'completed' ? ' lm-taskCompleted' : ''}`} aria-busy={busy || undefined}>
      <div className="lm-taskTop">
        <div className="lm-taskIdentity">
          <span className="lm-taskName">{task.name.length > 0 ? task.name : task.modelId}</span>
          {metaParts.length > 0 ? <span className="lm-taskMeta">{metaParts.join(' · ')}</span> : null}
        </div>
        <Chip tone={tone}>
          {task.status === 'downloading' || task.status === 'verifying' || task.status === 'queued'
            ? <span className="lm-spinner" aria-hidden="true" />
            : null}
          {t(DOWNLOAD_STATUS_KEYS[task.status])}
        </Chip>
      </div>

      {showProgress
        ? (
          <>
            <ProgressBar
              value={percent}
              tone={tone}
              indeterminate={indeterminate}
              label={t('downloads.progressLabel', { name: task.name.length > 0 ? task.name : task.modelId })}
            />
            <div className="lm-taskStats">
              {task.totalBytes > 0
                ? (
                  <span>
                    {t('downloads.bytes', {
                      done: formatBytes(task.downloadedBytes),
                      total: formatBytes(task.totalBytes),
                    })}
                  </span>
                )
                : null}
              {task.totalBytes > 0 && (speed.length > 0 || eta.length > 0) ? <span className="lm-taskStatSep">·</span> : null}
              {speed.length > 0 ? <span>{speed}</span> : null}
              {speed.length > 0 && eta.length > 0 ? <span className="lm-taskStatSep">·</span> : null}
              {eta.length > 0 ? <span>{t('downloads.eta', { eta })}</span> : null}
              {task.filesTotal > 0
                ? (
                  <>
                    {(task.totalBytes > 0 || speed.length > 0 || eta.length > 0) ? <span className="lm-taskStatSep">·</span> : null}
                    <span>{t('downloads.files', { done: task.filesDone, total: task.filesTotal })}</span>
                  </>
                )
                : null}
            </div>
            {task.status === 'paused'
              ? <p className="lm-taskHint">{t('downloads.pausedHint')}</p>
              : task.status === 'verifying'
                ? <p className="lm-taskHint">{t('downloads.verifyingHint')}</p>
                : null}
            {task.status === 'error' && task.error !== undefined && task.error.length > 0
              ? <p className="lm-taskError" role="status">{task.error}</p>
              : null}
          </>
        )
        : null}

      <div className="lm-taskActions">
        {taskActions(task.status).map(action => {
          const isPending = busy && pending?.action === action
          const primary = action === 'resume' || action === 'retry'
          const danger = action === 'cancel'
          return (
            <button
              key={action}
              type="button"
              className={`lm-btn lm-btnXs ${primary ? 'lm-btnPrimary' : danger ? 'lm-btnDanger' : 'lm-btnSecondary'}`}
              disabled={busy}
              aria-busy={isPending || undefined}
              onClick={() => onAction(task, action)}
            >
              {isPending ? <span className="lm-spinner" aria-hidden="true" /> : null}
              {taskActionLabel(t, action)}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** One installed model card. */
function ModelCard({
  model,
  t,
  runtimeAvailable,
  pending,
  confirming,
  onStart,
  onStop,
  onSetMode,
  onAskDelete,
  onCancelDelete,
  onConfirmDelete,
}: {
  model: InstalledModelView
  t: Translate
  runtimeAvailable: boolean
  pending: { id: string; action: 'start' | 'stop' | 'delete' | 'setMode' } | null
  confirming: boolean
  onStart: (model: InstalledModelView) => void
  onStop: (model: InstalledModelView) => void
  onSetMode: (model: InstalledModelView, mode: ModelMode) => void
  onAskDelete: (model: InstalledModelView) => void
  onCancelDelete: () => void
  onConfirmDelete: (model: InstalledModelView) => void
}) {
  const busy = pending !== null && pending.id === model.id
  const busyAction = busy ? pending?.action : undefined
  const starting = busyAction === 'start'
  const stopping = busyAction === 'stop'
  const status = model.runtimeStatus
  const statusKey = MODEL_STATUS_KEYS[status] ?? 'installed.status.unloaded'
  const tone = modelStatusTone(status)
  const canStop = status === 'loaded' || status === 'loading' || status === 'sleeping'
  const canStart = runtimeAvailable && status !== 'missing'
  const startLabel = status === 'error' ? t('installed.retryStart') : t('installed.start')
  const startDisabled = !canStart || busy || confirming
  const startTitle = !runtimeAvailable ? t('installed.runtimeMissingHint') : undefined
  const origin = t(ORIGIN_LABEL_KEYS[model.source] ?? 'installed.source.local')
  const publisher = publisherOf(model)
  const kind = publisherKindOf(model)
  const modelVendor = modelVendorOf(model)
  const showVendor = showModelVendor(model)
  // Repository provenance replaces the legacy mixed `vendor` label; imports
  // without provenance keep showing whatever vendor metadata they have.
  const legacyVendor = publisher.length === 0 && modelVendor.length === 0 ? model.vendor : undefined
  const subParts = [origin, model.quant, model.params, legacyVendor].filter((part): part is string => typeof part === 'string' && part.length > 0)
  const size = model.sizeBytes > 0
    ? model.sizeBytes
    : model.files.reduce((sum, file) => sum + (Number.isFinite(file.sizeBytes) ? file.sizeBytes : 0), 0)
  const runtimeMessage = typeof model.runtimeMessage === 'string' && model.runtimeMessage.trim().length > 0
    ? model.runtimeMessage.trim()
    : undefined
  const showError = status === 'error' || status === 'missing'
  const errorText = runtimeMessage ?? t(statusKey)
  const modeBusy = busy && busyAction === 'setMode'
  const deleting = busy && busyAction === 'delete'
  const vision = isVisionInstalled(model)
  return (
    <div className="lm-model" aria-busy={busy || undefined}>
      <div className="lm-modelTop">
        <div className="lm-modelIdentity">
          <span className="lm-modelName" title={model.primaryFile}>{model.name.length > 0 ? model.name : model.id}</span>
          {subParts.length > 0 ? <span className="lm-modelSub">{subParts.join(' · ')}</span> : null}
        </div>
        <Chip tone={tone}>
          {status === 'loading' ? <span className="lm-spinner" aria-hidden="true" /> : <span className="lm-dot" aria-hidden="true" />}
          {t(statusKey)}
        </Chip>
      </div>
      {model.description !== undefined && model.description.length > 0
        ? <p className="lm-modelDesc">{model.description}</p>
        : null}
      <div className="lm-modelMeta">
        {publisher.length > 0
          ? <span className="lm-badge lm-badgeBrand" title={t('catalog.origin.publisherTitle')}>{publisher}</span>
          : null}
        {kind === 'official'
          ? <span className="lm-badge lm-badgeOfficial" title={t('catalog.origin.officialTitle')}>{t('catalog.origin.official')}</span>
          : null}
        {kind === 'community'
          ? <span className="lm-badge lm-badgeCommunity" title={t('catalog.origin.communityTitle')}>{t('catalog.origin.community')}</span>
          : null}
        {showVendor
          ? (
            <span className="lm-metaChip" title={t('catalog.origin.vendorTitle')}>
              {t('catalog.origin.vendor', { vendor: modelVendor })}
            </span>
          )
          : null}
        {vision
          ? (
            <span className="lm-badge lm-badgeVision" title={t('installed.visionHint')}>
              <IconEye size={11} />{t('installed.visionBadge')}
            </span>
          )
          : null}
        <span className="lm-metaChip" title={t('catalog.detail.size')}>{formatBytes(size)}</span>
        <span className="lm-metaChip">{t('installed.context', { context: formatContext(model.contextWindow) })}</span>
        {model.license !== undefined && model.license.length > 0
          ? <span className="lm-metaChip" title={t('catalog.detail.license')}>{model.license}</span>
          : null}
      </div>
      {showError
        ? (
          <p className="lm-modelError" role="status">
            <span aria-hidden="true" style={{ flex: '0 0 auto', display: 'inline-flex', marginTop: '1px' }}><IconAlert size={13} /></span>
            <span>{errorText}</span>
          </p>
        )
        : null}
      <div className="lm-modelBottom">
        <div className="lm-mode">
          <span className="lm-modeLabel">{t('installed.mode.label')}</span>
          <div className="lm-modeSeg" role="group" aria-label={t('installed.mode.label')}>
            {(['light', 'standard'] as const).map(mode => (
              <button
                key={mode}
                type="button"
                className="lm-modeBtn"
                aria-pressed={model.mode === mode}
                disabled={busy || confirming}
                title={t(mode === 'light' ? 'installed.mode.lightHint' : 'installed.mode.standardHint')}
                onClick={() => onSetMode(model, mode)}
              >
                {t(MODE_LABEL_KEYS[mode])}
              </button>
            ))}
          </div>
          {modeBusy ? <span className="lm-spinner" aria-hidden="true" aria-label={t('installed.mode.saving')} /> : null}
        </div>
        <div className="lm-modelActions">
          {(canStop && !starting) || stopping
            ? (
              <button
                type="button"
                className="lm-btn lm-btnSecondary lm-btnSm"
                disabled={busy || confirming}
                aria-busy={stopping || undefined}
                onClick={() => onStop(model)}
              >
                {stopping
                  ? <span className="lm-spinner" aria-hidden="true" />
                  : <IconStop size={13} />}
                {stopping ? t('installed.stopping') : t('installed.stop')}
              </button>
            )
            : (
              <button
                type="button"
                className="lm-btn lm-btnPrimary lm-btnSm"
                disabled={startDisabled}
                aria-busy={starting || undefined}
                title={startTitle}
                onClick={() => onStart(model)}
              >
                {starting
                  ? <span className="lm-spinner" aria-hidden="true" />
                  : <IconPlay size={13} />}
                {starting ? t('installed.starting') : startLabel}
              </button>
            )}
          <button
            type="button"
            className="lm-btn lm-btnDanger lm-btnSm"
            disabled={busy || confirming}
            onClick={() => onAskDelete(model)}
          >
            <IconTrash size={13} />{t('installed.delete')}
          </button>
        </div>
      </div>
      {confirming
        ? (
          <div className="lm-confirm">
            <div className="lm-confirmText">
              <span className="lm-confirmTitle">{t('installed.deleteConfirmTitle', { name: model.name })}</span>
              <span className="lm-confirmBody">
                {model.managed ? t('installed.deleteConfirmManaged') : t('installed.deleteConfirmLocal')}
              </span>
            </div>
            <div className="lm-confirmActions">
              <button
                type="button"
                className="lm-btn lm-btnSecondary lm-btnSm"
                disabled={deleting}
                onClick={onCancelDelete}
              >
                {t('installed.cancel')}
              </button>
              <button
                type="button"
                className="lm-btn lm-btnDanger lm-btnSm"
                disabled={deleting}
                aria-busy={deleting || undefined}
                onClick={() => onConfirmDelete(model)}
              >
                {deleting ? <span className="lm-spinner" aria-hidden="true" /> : null}
                {deleting ? t('installed.deleting') : t('installed.deleteConfirm')}
              </button>
            </div>
          </div>
        )
        : null}
    </div>
  )
}

/** The Installed tab. */
export function InstalledView({ t, state, notify, switchTab, refresh }: InstalledViewProps) {
  const [taskPending, setTaskPending] = useState<{ id: string; action: DownloadAction } | null>(null)
  const [modelPending, setModelPending] = useState<{ id: string; action: 'start' | 'stop' | 'delete' | 'setMode' } | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const runTask = useCallback(async (task: DownloadTask, action: DownloadAction) => {
    if (taskPending !== null) return
    setTaskPending({ id: task.id, action })
    try {
      await api.downloadAction(task.id, action)
      const name = task.name.length > 0 ? task.name : task.modelId
      const message = action === 'pause'
        ? t('action.downloadPaused', { name })
        : action === 'resume'
          ? t('action.downloadResumed', { name })
          : action === 'cancel'
            ? t('action.downloadCancelled', { name })
            : action === 'retry'
              ? t('action.downloadRetried', { name })
              : t('action.downloadDismissed')
      notify('success', message)
      await refresh()
    } catch (failure) {
      notify('error', t('feedback.actionFailed', { message: errorMessage(t, failure) }))
    } finally {
      setTaskPending(null)
    }
  }, [taskPending, notify, refresh, t])

  const runModel = useCallback(async (
    model: InstalledModelView,
    action: 'start' | 'stop' | 'delete' | 'setMode',
    mode?: ModelMode,
  ) => {
    if (modelPending !== null) return
    setModelPending({ id: model.id, action })
    try {
      await api.modelAction({ id: model.id, action, ...(mode !== undefined ? { mode } : {}) })
      if (action === 'start') notify('success', t('action.started', { name: model.name }))
      else if (action === 'stop') notify('success', t('action.stopped', { name: model.name }))
      else if (action === 'delete') {
        notify('success', t('action.deleted', { name: model.name }))
        setConfirmDeleteId(null)
      } else if (mode !== undefined) {
        notify('success', t('action.modeSaved', { name: model.name, mode: t(MODE_LABEL_KEYS[mode]) }))
      }
      await refresh()
    } catch (failure) {
      notify('error', t('feedback.actionFailed', { message: errorMessage(t, failure) }))
    } finally {
      setModelPending(null)
    }
  }, [modelPending, notify, refresh, t])

  const models = state.models
  const tasks = [...state.downloads].sort((left, right) => Number(left.status === 'completed') - Number(right.status === 'completed'))

  return (
    <div className="lm-panel">
      {tasks.length > 0
        ? (
          <section aria-label={t('installed.downloadsTitle')}>
            <div className="lm-sectionHead">
              <h3 className="lm-sectionTitle">{t('installed.downloadsTitle')}</h3>
            </div>
            <div className="lm-tasks" style={{ marginTop: '8px' }}>
              {tasks.map(task => (
                <TaskRow
                  key={task.id}
                  task={task}
                  t={t}
                  pending={taskPending}
                  onAction={(target, action) => { void runTask(target, action) }}
                />
              ))}
            </div>
          </section>
        )
        : null}

      <section aria-label={t('installed.title')}>
        <div className="lm-sectionHead">
          <h3 className="lm-sectionTitle">{t('installed.title')}</h3>
        </div>
        {!state.runtime.available && models.length > 0
          ? <p className="lm-note" style={{ marginTop: '6px' }}>{t('installed.runtimeMissingHint')}</p>
          : null}
        {models.length === 0
          ? (
            <div style={{ marginTop: '8px' }}>
              <StateBlock
                icon={tasks.length > 0 ? <IconDownload size={20} /> : <IconLayers size={20} />}
                title={t('installed.empty.title')}
                body={t('installed.empty.body')}
              >
                <button type="button" className="lm-btn lm-btnSecondary lm-btnSm" onClick={() => switchTab('catalog')}>
                  {t('installed.empty.browse')}<IconArrowRight size={13} />
                </button>
                <button type="button" className="lm-btn lm-btnGhost lm-btnSm" onClick={() => switchTab('add')}>
                  <IconFolder size={13} />{t('installed.empty.import')}
                </button>
              </StateBlock>
            </div>
          )
          : (
            <div className="lm-models" style={{ marginTop: '8px' }}>
              {models.map(model => (
                <ModelCard
                  key={model.id}
                  model={model}
                  t={t}
                  runtimeAvailable={state.runtime.available}
                  pending={modelPending}
                  confirming={confirmDeleteId === model.id}
                  onStart={target => { void runModel(target, 'start') }}
                  onStop={target => { void runModel(target, 'stop') }}
                  onSetMode={(target, mode) => {
                    if (target.mode === mode) return
                    void runModel(target, 'setMode', mode)
                  }}
                  onAskDelete={target => setConfirmDeleteId(target.id)}
                  onCancelDelete={() => setConfirmDeleteId(null)}
                  onConfirmDelete={target => { void runModel(target, 'delete') }}
                />
              ))}
            </div>
          )}
      </section>
    </div>
  )
}
