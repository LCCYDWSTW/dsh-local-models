/**
 * "Add model" tab: import a local .gguf path, download from a direct link
 * (optional SHA-256), or look up a Hugging Face / ModelScope repository by ID
 * and pick one of its quantizations. All three call the same Host API the
 * library uses, so validation, progress and persistence behave identically.
 */
import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import type { HardwareInfo, QuantVariant, RepoDetail } from '../shared/contracts'
import { api, errorMessage } from './api'
import { DetailHeader } from './CatalogView'
import {
  SOURCE_LABEL_KEYS,
  type LocaleKey,
  type Translate,
} from './locales'
import { cleanPathInput, isGgufPath, isHttpUrl, isOffloadMoEModel, isSha256, type TabId } from './pure'
import {
  IconFolder,
  IconLink,
  IconLock,
  IconPackage,
  QuantList,
} from './ui'

interface AddViewProps {
  t: Translate
  notify: (kind: 'success' | 'error' | 'info', text: string) => void
  switchTab: (tab: TabId) => void
  refresh: () => Promise<unknown>
  /** Hardware facts for the minimum-memory hint; omitted means no hint. */
  hardware?: HardwareInfo
}

/** Validation failures carry a dictionary key; transport failures carry the error. */
type Failure = { key: LocaleKey; field?: 'path' | 'mmproj' } | { error: unknown } | null

function failureText(t: Translate, failure: Failure): string | null {
  if (failure === null) return null
  if ('key' in failure) return t(failure.key)
  return errorMessage(t, failure.error)
}

/** Repository IDs on both sources look like `owner/name`. */
const REPO_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/

const REPO_SOURCES = ['huggingface', 'modelscope'] as const
type RepoSource = (typeof REPO_SOURCES)[number]

/** The Add model tab. */
export function AddView({ t, notify, switchTab, refresh, hardware }: AddViewProps) {
  // ── Import a local file ───────────────────────────────────────────────
  const [importPath, setImportPath] = useState('')
  const [importMmproj, setImportMmproj] = useState('')
  const [importName, setImportName] = useState('')
  const [importBusy, setImportBusy] = useState(false)
  const [importFailure, setImportFailure] = useState<Failure>(null)

  // ── Download from a direct URL ────────────────────────────────────────
  const [url, setUrl] = useState('')
  const [urlName, setUrlName] = useState('')
  const [sha, setSha] = useState('')
  const [urlBusy, setUrlBusy] = useState(false)
  const [urlFailure, setUrlFailure] = useState<Failure>(null)

  // ── Look up a repository ──────────────────────────────────────────────
  const [repoSource, setRepoSource] = useState<RepoSource>('huggingface')
  const [repoId, setRepoId] = useState('')
  const [repoBusy, setRepoBusy] = useState(false)
  const [repoFailure, setRepoFailure] = useState<Failure>(null)
  const [repoDetail, setRepoDetail] = useState<RepoDetail | null>(null)
  const [repoVariantBusyKey, setRepoVariantBusyKey] = useState<string | null>(null)

  const submitImport = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (importBusy) return
    const raw = cleanPathInput(importPath)
    if (raw.length === 0) {
      setImportFailure({ key: 'add.import.required', field: 'path' })
      return
    }
    if (!isGgufPath(raw)) {
      setImportFailure({ key: 'add.import.invalid', field: 'path' })
      return
    }
    const mmprojRaw = cleanPathInput(importMmproj)
    if (mmprojRaw.length > 0 && !isGgufPath(mmprojRaw)) {
      setImportFailure({ key: 'add.import.mmprojInvalid', field: 'mmproj' })
      return
    }
    setImportFailure(null)
    setImportBusy(true)
    const name = importName.trim()
    try {
      const result = await api.importModel({
        path: raw,
        ...(mmprojRaw.length > 0 ? { mmprojPath: mmprojRaw } : {}),
        ...(name.length > 0 ? { name } : {}),
      })
      const imported = result.model?.name ?? (name.length > 0 ? name : raw)
      notify('success', t('add.import.success', { name: imported }))
      setImportPath('')
      setImportMmproj('')
      setImportName('')
      await refresh()
      switchTab('installed')
    } catch (failure) {
      setImportFailure({ error: failure })
    } finally {
      setImportBusy(false)
    }
  }, [importBusy, importPath, importMmproj, importName, notify, refresh, switchTab, t])

  const submitUrl = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (urlBusy) return
    const value = url.trim()
    if (value.length === 0) {
      setUrlFailure({ key: 'add.url.required' })
      return
    }
    if (!isHttpUrl(value)) {
      setUrlFailure({ key: 'add.url.invalid' })
      return
    }
    const digest = sha.trim()
    if (digest.length > 0 && !isSha256(digest)) {
      setUrlFailure({ key: 'add.url.shaInvalid' })
      return
    }
    setUrlFailure(null)
    setUrlBusy(true)
    const name = urlName.trim()
    try {
      const result = await api.startDownload({
        kind: 'url',
        url: value,
        ...(name.length > 0 ? { name } : {}),
        ...(digest.length > 0 ? { sha256: digest.toLowerCase() } : {}),
      })
      notify('success', t('add.url.started', { name: result.task.name }))
      setUrl('')
      setUrlName('')
      setSha('')
      await refresh()
      switchTab('installed')
    } catch (failure) {
      setUrlFailure({ error: failure })
    } finally {
      setUrlBusy(false)
    }
  }, [urlBusy, url, urlName, sha, notify, refresh, switchTab, t])

  const submitRepo = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (repoBusy) return
    const value = repoId.trim()
    if (value.length === 0) {
      setRepoFailure({ key: 'add.repo.required' })
      return
    }
    if (!REPO_ID_PATTERN.test(value)) {
      setRepoFailure({ key: 'add.repo.invalid' })
      return
    }
    setRepoFailure(null)
    setRepoBusy(true)
    setRepoDetail(null)
    setRepoVariantBusyKey(null)
    try {
      const detail = await api.detail({ source: repoSource, repoId: value })
      setRepoDetail(detail)
    } catch (failure) {
      setRepoFailure({ error: failure })
    } finally {
      setRepoBusy(false)
    }
  }, [repoBusy, repoId, repoSource])

  const changeRepoSource = useCallback((next: RepoSource) => {
    if (next === repoSource) return
    setRepoSource(next)
    setRepoDetail(null)
    setRepoVariantBusyKey(null)
    setRepoFailure(null)
  }, [repoSource])

  const downloadVariant = useCallback(async (variant: QuantVariant) => {
    if (repoDetail === null || repoVariantBusyKey !== null) return
    setRepoVariantBusyKey(variant.id)
    const revision = repoDetail.revision ?? repoDetail.model.revision
    try {
      const result = await api.startDownload({
        kind: 'repo',
        source: repoDetail.model.source,
        repoId: repoDetail.model.repoId,
        quant: variant.id,
        ...(revision !== undefined ? { revision } : {}),
      })
      setRepoVariantBusyKey(null)
      notify('success', t('action.downloadStarted', { name: result.task.name }))
      await refresh()
      switchTab('installed')
    } catch (failure) {
      setRepoVariantBusyKey(null)
      notify('error', t('feedback.actionFailed', { message: errorMessage(t, failure) }))
    }
  }, [repoDetail, repoVariantBusyKey, notify, refresh, switchTab, t])

  const importError = failureText(t, importFailure)
  const importField = importFailure !== null && 'key' in importFailure ? importFailure.field : undefined
  const urlError = failureText(t, urlFailure)
  const repoError = failureText(t, repoFailure)

  return (
    <div className="lm-add">
      <p className="lm-addIntro">{t('add.intro')}</p>

      {/* 1 — Import a local .gguf file */}
      <section className="lm-addCard" aria-labelledby="lm-add-import-title">
        <div className="lm-addHead">
          <span className="lm-addIcon"><IconFolder size={15} /></span>
          <div className="lm-addTitleWrap">
            <h3 className="lm-addTitle" id="lm-add-import-title">{t('add.import.title')}</h3>
            <p className="lm-addDesc">{t('add.import.desc')}</p>
          </div>
        </div>
        <form className="lm-form" onSubmit={event => { void submitImport(event) }} noValidate>
          <div className="lm-field">
            <label className="lm-label" htmlFor="lm-import-path">{t('add.import.pathLabel')}</label>
            <input
              id="lm-import-path"
              className="lm-input lm-inputMono"
              type="text"
              value={importPath}
              placeholder={t('add.import.pathPlaceholder')}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              disabled={importBusy}
              aria-invalid={(importFailure !== null && importField !== 'mmproj') || undefined}
              aria-describedby={importError !== null ? 'lm-import-error' : undefined}
              onChange={event => setImportPath(event.target.value)}
            />
          </div>
          <div className="lm-field">
            <label className="lm-label" htmlFor="lm-import-mmproj">{t('add.import.mmprojLabel')}</label>
            <input
              id="lm-import-mmproj"
              className="lm-input lm-inputMono"
              type="text"
              value={importMmproj}
              placeholder={t('add.import.mmprojPlaceholder')}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              disabled={importBusy}
              aria-invalid={importField === 'mmproj' || undefined}
              aria-describedby={`lm-import-mmproj-hint${importError !== null ? ' lm-import-error' : ''}`}
              onChange={event => setImportMmproj(event.target.value)}
            />
            <p className="lm-fieldHint" id="lm-import-mmproj-hint">{t('add.import.mmprojHint')}</p>
          </div>
          <div className="lm-field">
            <label className="lm-label" htmlFor="lm-import-name">{t('add.import.nameLabel')}</label>
            <input
              id="lm-import-name"
              className="lm-input"
              type="text"
              value={importName}
              placeholder={t('add.import.namePlaceholder')}
              autoComplete="off"
              spellCheck={false}
              disabled={importBusy}
              onChange={event => setImportName(event.target.value)}
            />
          </div>
          {importError !== null
            ? <p className="lm-fieldError" id="lm-import-error" role="status">{importError}</p>
            : null}
          <div className="lm-formActions">
            <button type="submit" className="lm-btn lm-btnPrimary" disabled={importBusy} aria-busy={importBusy || undefined}>
              {importBusy ? <span className="lm-spinner" aria-hidden="true" /> : <IconFolder size={14} />}
              {importBusy ? t('add.import.busy') : t('add.import.submit')}
            </button>
          </div>
        </form>
      </section>

      {/* 2 — Download from a direct link */}
      <section className="lm-addCard" aria-labelledby="lm-add-url-title">
        <div className="lm-addHead">
          <span className="lm-addIcon"><IconLink size={15} /></span>
          <div className="lm-addTitleWrap">
            <h3 className="lm-addTitle" id="lm-add-url-title">{t('add.url.title')}</h3>
            <p className="lm-addDesc">{t('add.url.desc')}</p>
          </div>
        </div>
        <form className="lm-form" onSubmit={event => { void submitUrl(event) }} noValidate>
          <div className="lm-field">
            <label className="lm-label" htmlFor="lm-url-url">{t('add.url.urlLabel')}</label>
            <input
              id="lm-url-url"
              className="lm-input lm-inputMono"
              type="url"
              value={url}
              placeholder={t('add.url.urlPlaceholder')}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              disabled={urlBusy}
              aria-invalid={urlFailure !== null || undefined}
              aria-describedby={urlError !== null ? 'lm-url-error' : undefined}
              onChange={event => setUrl(event.target.value)}
            />
          </div>
          <div className="lm-formRow">
            <div className="lm-field">
              <label className="lm-label" htmlFor="lm-url-name">{t('add.url.nameLabel')}</label>
              <input
                id="lm-url-name"
                className="lm-input"
                type="text"
                value={urlName}
                placeholder={t('add.url.namePlaceholder')}
                autoComplete="off"
                spellCheck={false}
                disabled={urlBusy}
                onChange={event => setUrlName(event.target.value)}
              />
            </div>
            <div className="lm-field">
              <label className="lm-label" htmlFor="lm-url-sha">{t('add.url.shaLabel')}</label>
              <input
                id="lm-url-sha"
                className="lm-input lm-inputMono"
                type="text"
                value={sha}
                placeholder={t('add.url.shaPlaceholder')}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={urlBusy}
                aria-invalid={urlFailure !== null || undefined}
                aria-describedby={urlError !== null ? 'lm-url-error' : undefined}
                onChange={event => setSha(event.target.value)}
              />
            </div>
          </div>
          {urlError !== null
            ? <p className="lm-fieldError" id="lm-url-error" role="status">{urlError}</p>
            : null}
          <div className="lm-formActions">
            <button type="submit" className="lm-btn lm-btnPrimary" disabled={urlBusy} aria-busy={urlBusy || undefined}>
              {urlBusy ? <span className="lm-spinner" aria-hidden="true" /> : <IconLink size={14} />}
              {urlBusy ? t('add.url.busy') : t('add.url.submit')}
            </button>
          </div>
        </form>
      </section>

      {/* 3 — Look up a repository */}
      <section className="lm-addCard" aria-labelledby="lm-add-repo-title">
        <div className="lm-addHead">
          <span className="lm-addIcon"><IconPackage size={15} /></span>
          <div className="lm-addTitleWrap">
            <h3 className="lm-addTitle" id="lm-add-repo-title">{t('add.repo.title')}</h3>
            <p className="lm-addDesc">{t('add.repo.desc')}</p>
          </div>
        </div>
        <form className="lm-form" onSubmit={event => { void submitRepo(event) }} noValidate>
          <div className="lm-formRow">
            <div className="lm-field">
              <label className="lm-label" htmlFor="lm-repo-source">{t('add.repo.sourceLabel')}</label>
              <select
                id="lm-repo-source"
                className="lm-select"
                value={repoSource}
                disabled={repoBusy}
                onChange={event => changeRepoSource(event.target.value === 'modelscope' ? 'modelscope' : 'huggingface')}
              >
                {REPO_SOURCES.map(option => (
                  <option key={option} value={option}>{t(SOURCE_LABEL_KEYS[option])}</option>
                ))}
              </select>
            </div>
            <div className="lm-field">
              <label className="lm-label" htmlFor="lm-repo-id">{t('add.repo.repoLabel')}</label>
              <input
                id="lm-repo-id"
                className="lm-input lm-inputMono"
                type="text"
                value={repoId}
                placeholder={t('add.repo.repoPlaceholder')}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={repoBusy}
                aria-invalid={repoFailure !== null || undefined}
                aria-describedby={repoError !== null ? 'lm-repo-error' : undefined}
                onChange={event => setRepoId(event.target.value)}
              />
            </div>
          </div>
          {repoError !== null
            ? <p className="lm-fieldError" id="lm-repo-error" role="status">{repoError}</p>
            : null}
          <div className="lm-formActions">
            <button type="submit" className="lm-btn lm-btnPrimary" disabled={repoBusy} aria-busy={repoBusy || undefined}>
              {repoBusy ? <span className="lm-spinner" aria-hidden="true" /> : <IconPackage size={14} />}
              {repoBusy ? t('add.repo.busy') : t('add.repo.submit')}
            </button>
          </div>
        </form>

        {repoDetail !== null
          ? (
            <div className="lm-repoResult">
              <div className="lm-repoResultHead">
                <h4 className="lm-repoResultTitle">{t('add.repo.resultTitle')}</h4>
                <button
                  type="button"
                  className="lm-btn lm-btnGhost lm-btnXs"
                  onClick={() => { setRepoDetail(null); setRepoVariantBusyKey(null) }}
                >
                  {t('add.repo.close')}
                </button>
              </div>
              <DetailHeader detail={repoDetail} t={t} hardware={hardware} />
              {repoDetail.note !== undefined && repoDetail.note.length > 0
                ? <p className="lm-note">{repoDetail.note}</p>
                : null}
              {repoDetail.model.gated === true
                ? (
                  <div className="lm-gatedBanner">
                    <span className="lm-bannerIcon"><IconLock size={14} /></span>
                    <span>
                      <span className="lm-gatedTitle">{t('catalog.detail.gated.title')}</span>
                      <span className="lm-gatedBody">{t('catalog.detail.gated.body')}</span>
                    </span>
                  </div>
                )
                : null}
              <QuantList
                t={t}
                variants={repoDetail.variants}
                gated={repoDetail.model.gated === true}
                busyKey={repoVariantBusyKey}
                hardware={hardware}
                offloadHint={isOffloadMoEModel(repoDetail.model)}
                onDownload={variant => { void downloadVariant(variant) }}
              />
            </div>
          )
          : null}
      </section>
    </div>
  )
}
