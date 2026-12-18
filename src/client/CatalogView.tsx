/**
 * "Model library" tab: source switcher, debounced search with cancellation,
 * vendor chips, result cards, and the repository detail view with quantization
 * rows. Starting a download hands off to the page, which moves to Installed.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CatalogModel, QuantVariant, RepoDetail, SearchResult } from '../shared/contracts'
import { api, errorMessage } from './api'
import { SOURCE_LABEL_KEYS, type Translate } from './locales'
import {
  filterByVendor,
  catalogPageUrl,
  formatBytes,
  formatCount,
  formatDate,
  isAbortError,
  isGatedError,
  isHttpUrl,
  isVisionCatalog,
  SEARCH_DEBOUNCE_MS,
  SOURCES,
  uniqueVendors,
  type SourceId,
  type TabId,
} from './pure'
import {
  IconAlert,
  IconArrowLeft,
  IconArrowRight,
  IconDownload,
  IconEye,
  IconInfo,
  IconLock,
  IconSearch,
  IconSpark,
  QuantList,
  StateBlock,
} from './ui'

interface CatalogViewProps {
  t: Translate
  notify: (kind: 'success' | 'error' | 'info', text: string) => void
  switchTab: (tab: TabId) => void
  refresh: () => Promise<unknown>
}

interface DetailTarget {
  source: SourceId
  repoId: string
  revision?: string
  name: string
}

type LoadStatus = 'loading' | 'ready' | 'error'

function mergeVendors(current: readonly string[], items: readonly CatalogModel[]): string[] {
  return uniqueVendors([...current.map(vendor => ({ vendor })), ...items])
}

function SkeletonGrid() {
  return (
    <div className="lm-grid" aria-hidden="true">
      {[0, 1, 2, 3].map(index => (
        <div className="lm-skelCard" key={index}>
          <div className="lm-skelLine lm-skelLineTall" style={{ width: '62%' }} />
          <div className="lm-skelLine" style={{ width: '38%' }} />
          <div className="lm-skelLine" style={{ width: '94%' }} />
          <div className="lm-skelLine" style={{ width: '76%' }} />
          <div className="lm-skelLine" style={{ width: '54%' }} />
        </div>
      ))}
    </div>
  )
}

/** One result card. Kept as a button so Enter and Space activate it for free. */
function ResultCard({ item, t, onOpen }: { item: CatalogModel; t: Translate; onOpen: () => void }) {
  const title = item.name.length > 0 ? item.name : item.repoId
  const showRepo = item.repoId.length > 0 && item.repoId !== title
  return (
    <button type="button" className="lm-result" onClick={onOpen}>
      <span className="lm-resultTop">
        <span className="lm-resultName">{title}</span>
        <span className="lm-resultArrow"><IconArrowRight size={15} /></span>
      </span>
      {showRepo ? <span className="lm-resultRepo lm-mono">{item.repoId}</span> : null}
      {item.description !== undefined && item.description.length > 0
        ? <span className="lm-resultDesc">{item.description}</span>
        : null}
      <span className="lm-resultMeta">
        {item.vendor !== undefined && item.vendor.length > 0
          ? <span className="lm-badge lm-badgeBrand">{item.vendor}</span>
          : null}
        {isVisionCatalog(item)
          ? (
            <span className="lm-badge lm-badgeVision" title={t('catalog.visionHint')}>
              <IconEye size={11} />{t('catalog.visionBadge')}
            </span>
          )
          : null}
        {item.params !== undefined && item.params.length > 0
          ? <span className="lm-metaChip" title={t('catalog.detail.params')}>{item.params}</span>
          : null}
        {item.sizeBytes !== undefined && item.sizeBytes > 0
          ? <span className="lm-metaChip" title={t('catalog.detail.size')}>{formatBytes(item.sizeBytes)}</span>
          : null}
        {item.license !== undefined && item.license.length > 0
          ? <span className="lm-metaChip" title={t('catalog.detail.license')}>{item.license}</span>
          : null}
        {item.gated === true
          ? <span className="lm-badge lm-badgeWarn"><IconLock size={11} />{t('catalog.detail.gatedBadge')}</span>
          : null}
        {item.downloads !== undefined && item.downloads > 0
          ? (
            <span className="lm-metaStat" title={t('catalog.detail.downloads', { n: formatCount(item.downloads) })}>
              <IconDownload size={11} />{formatCount(item.downloads)}
            </span>
          )
          : null}
        {item.likes !== undefined && item.likes > 0
          ? (
            <span className="lm-metaStat" title={t('catalog.detail.likes', { n: formatCount(item.likes) })}>
              <IconSpark size={11} />{formatCount(item.likes)}
            </span>
          )
          : null}
      </span>
    </button>
  )
}

/** Detail card shared by the library and the repository lookup. */
export function DetailHeader({ detail, t }: { detail: RepoDetail; t: Translate }) {
  const model = detail.model
  const title = model.name.length > 0 ? model.name : model.repoId
  const pageUrl = detail.pageUrl
  const licenseUrl = model.licenseUrl
  const tags: string[] = []
  if (model.family !== undefined && model.family.length > 0 && model.family !== model.vendor) tags.push(model.family)
  if (Array.isArray(model.tags)) {
    for (const tag of model.tags) {
      if (typeof tag === 'string' && tag.length > 0 && tag.length <= 28 && !tags.includes(tag)) tags.push(tag)
    }
  }
  const updated = formatDate(model.updatedAt)
  const safePageUrl = pageUrl !== undefined && isHttpUrl(pageUrl) ? pageUrl : undefined
  const safeLicenseUrl = licenseUrl !== undefined && isHttpUrl(licenseUrl) ? licenseUrl : undefined
  const vision = isVisionCatalog(model)
  return (
    <div className="lm-detailCard">
      <h3 className="lm-detailTitle">{title}</h3>
      {model.repoId.length > 0 && model.repoId !== title
        ? <div className="lm-detailRepo lm-mono">{model.repoId}</div>
        : null}
      {model.description !== undefined && model.description.length > 0
        ? <p className="lm-detailDesc">{model.description}</p>
        : null}
      <div className="lm-detailMeta">
        {model.vendor !== undefined && model.vendor.length > 0
          ? <span className="lm-badge lm-badgeBrand">{model.vendor}</span>
          : null}
        {vision
          ? (
            <span className="lm-badge lm-badgeVision" title={t('catalog.visionHint')}>
              <IconEye size={11} />{t('catalog.visionBadge')}
            </span>
          )
          : null}
        {model.params !== undefined && model.params.length > 0
          ? <span className="lm-metaChip" title={t('catalog.detail.params')}>{model.params}</span>
          : null}
        {model.sizeBytes !== undefined && model.sizeBytes > 0
          ? <span className="lm-metaChip" title={t('catalog.detail.size')}>{formatBytes(model.sizeBytes)}</span>
          : null}
        <span className="lm-metaChip" title={t('catalog.detail.license')}>
          {model.license !== undefined && model.license.length > 0 ? model.license : t('catalog.detail.unknownLicense')}
        </span>
        {model.gated === true
          ? <span className="lm-badge lm-badgeWarn"><IconLock size={11} />{t('catalog.detail.gatedBadge')}</span>
          : null}
        {model.downloads !== undefined && model.downloads > 0
          ? <span className="lm-metaStat"><IconDownload size={11} />{t('catalog.detail.downloads', { n: formatCount(model.downloads) })}</span>
          : null}
        {model.likes !== undefined && model.likes > 0
          ? <span className="lm-metaStat"><IconSpark size={11} />{t('catalog.detail.likes', { n: formatCount(model.likes) })}</span>
          : null}
        {updated.length > 0
          ? <span className="lm-metaStat">{t('catalog.detail.updated', { date: updated })}</span>
          : null}
      </div>
      {vision
        ? (
          <p className="lm-visionLine">
            <span className="lm-visionIcon" aria-hidden="true"><IconEye size={13} /></span>
            <span>{t('catalog.detail.visionLine')}</span>
          </p>
        )
        : null}
      {tags.length > 0
        ? <div className="lm-tagRow">{tags.map(tag => <span className="lm-tag" key={tag}>{tag}</span>)}</div>
        : null}
      {(safePageUrl !== undefined || safeLicenseUrl !== undefined)
        ? (
          <div className="lm-detailLinks">
            {safePageUrl !== undefined
              ? (
                <a className="lm-link" href={safePageUrl} target="_blank" rel="noreferrer noopener">
                  {t('catalog.detail.openPage')}<IconArrowRight size={12} />
                </a>
              )
              : null}
            {safeLicenseUrl !== undefined
              ? (
                <a className="lm-link" href={safeLicenseUrl} target="_blank" rel="noreferrer noopener">
                  {t('catalog.detail.license')}{model.license !== undefined && model.license.length > 0 ? ` · ${model.license}` : ''}<IconArrowRight size={12} />
                </a>
              )
              : null}
          </div>
        )
        : null}
    </div>
  )
}

/** The Library tab. */
export function CatalogView({ t, notify, switchTab, refresh }: CatalogViewProps) {
  const [source, setSource] = useState<SourceId>('curated')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [vendor, setVendor] = useState<string | null>(null)
  const [items, setItems] = useState<CatalogModel[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [status, setStatus] = useState<LoadStatus>('loading')
  const [error, setError] = useState<unknown>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [retryTick, setRetryTick] = useState(0)
  const [vendors, setVendors] = useState<Record<SourceId, string[]>>({ curated: [], huggingface: [], modelscope: [] })
  const [detailFor, setDetailFor] = useState<DetailTarget | null>(null)
  const [detail, setDetail] = useState<RepoDetail | null>(null)
  const [detailStatus, setDetailStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [detailError, setDetailError] = useState<unknown>(null)
  const [detailBusyKey, setDetailBusyKey] = useState<string | null>(null)

  const searchSeq = useRef(0)
  const detailSeq = useRef(0)
  const detailAbort = useRef<AbortController | null>(null)
  const loadingMoreRef = useRef(false)
  const mounted = useRef(true)

  // Typing settles before the search runs; Enter and the clear button bypass it.
  useEffect(() => {
    if (query.trim() === debouncedQuery) return undefined
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [query, debouncedQuery])

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++searchSeq.current
    loadingMoreRef.current = false
    setStatus('loading')
    setError(null)
    setItems([])
    setPage(1)
    setHasMore(false)
    setNote(null)
    setLoadingMore(false)
    setDetailFor(null)
    setDetail(null)
    setDetailError(null)
    setDetailStatus('idle')
    setDetailBusyKey(null)
    api.search({
      source,
      ...(debouncedQuery.length > 0 ? { query: debouncedQuery } : {}),
      ...(vendor !== null ? { vendor } : {}),
      page: 1,
      limit: 12,
    }, controller.signal).then((result: SearchResult) => {
      if (seq !== searchSeq.current) return
      setItems(result.items)
      setPage(result.page > 0 ? result.page : 1)
      setHasMore(result.hasMore)
      setNote(result.note ?? null)
      setStatus('ready')
      // A fresh, unfiltered search replaces the publisher list so names from
      // older queries do not pile up. A publisher-filtered search keeps the
      // choices that produced the filter so the select stays usable.
      setVendors(previous => ({
        ...previous,
        [source]: vendor === null ? mergeVendors([], result.items) : mergeVendors(previous[source], result.items),
      }))
    }).catch((failure: unknown) => {
      if (isAbortError(failure) || seq !== searchSeq.current) return
      setError(failure)
      setStatus('error')
    })
    return () => controller.abort()
  }, [source, debouncedQuery, vendor, retryTick])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      searchSeq.current += 1
      detailSeq.current += 1
      detailAbort.current?.abort()
    }
  }, [])

  const clearQuery = useCallback(() => {
    setQuery('')
    setDebouncedQuery('')
  }, [])

  const clearFilters = useCallback(() => {
    setQuery('')
    setDebouncedQuery('')
    setVendor(null)
  }, [])

  const changeSource = useCallback((next: SourceId) => {
    if (next === source) return
    setSource(next)
    setVendor(null)
    setVendors(previous => ({ ...previous, [next]: [] }))
  }, [source])

  const loadMore = useCallback(() => {
    if (loadingMoreRef.current || status !== 'ready' || !hasMore) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    const seq = searchSeq.current
    const nextPage = page + 1
    api.search({
      source,
      ...(debouncedQuery.length > 0 ? { query: debouncedQuery } : {}),
      ...(vendor !== null ? { vendor } : {}),
      page: nextPage,
      limit: 12,
    }).then((result: SearchResult) => {
      if (!mounted.current || seq !== searchSeq.current) return
      setItems(previous => {
        const seen = new Set(previous.map(item => `${item.source}:${item.repoId}`))
        return [...previous, ...result.items.filter(item => !seen.has(`${item.source}:${item.repoId}`))]
      })
      setPage(result.page > 0 ? result.page : nextPage)
      setHasMore(result.hasMore)
      if (result.note !== undefined) setNote(result.note)
      if (vendor === null) {
        setVendors(previous => ({ ...previous, [source]: mergeVendors(previous[source], result.items) }))
      }
    }).catch((failure: unknown) => {
      if (isAbortError(failure) || !mounted.current || seq !== searchSeq.current) return
      notify('error', t('feedback.actionFailed', { message: errorMessage(t, failure) }))
    }).finally(() => {
      loadingMoreRef.current = false
      if (mounted.current && seq === searchSeq.current) setLoadingMore(false)
    })
  }, [source, debouncedQuery, vendor, page, hasMore, status, notify, t])

  const loadDetail = useCallback((target: DetailTarget) => {
    detailAbort.current?.abort()
    const controller = new AbortController()
    detailAbort.current = controller
    const seq = ++detailSeq.current
    setDetailFor(target)
    setDetail(null)
    setDetailError(null)
    setDetailStatus('loading')
    setDetailBusyKey(null)
    api.detail({
      source: target.source,
      repoId: target.repoId,
      ...(target.revision !== undefined ? { revision: target.revision } : {}),
    }, controller.signal).then((result: RepoDetail) => {
      if (seq !== detailSeq.current) return
      setDetail(result)
      setDetailStatus('ready')
    }).catch((failure: unknown) => {
      if (isAbortError(failure) || seq !== detailSeq.current) return
      setDetailError(failure)
      setDetailStatus('error')
    })
  }, [])

  const closeDetail = useCallback(() => {
    detailAbort.current?.abort()
    detailSeq.current += 1
    setDetailFor(null)
    setDetail(null)
    setDetailError(null)
    setDetailStatus('idle')
    setDetailBusyKey(null)
  }, [])

  const openDetail = useCallback((item: CatalogModel) => {
    loadDetail({
      source: item.source,
      repoId: item.repoId,
      ...(item.revision !== undefined ? { revision: item.revision } : {}),
      name: item.name,
    })
  }, [loadDetail])

  const retryDetail = useCallback(() => {
    if (detailFor === null) return
    loadDetail(detailFor)
  }, [detailFor, loadDetail])

  const download = useCallback(async (variant: QuantVariant) => {
    if (detail === null || detailBusyKey !== null) return
    setDetailBusyKey(variant.id)
    const revision = detail.revision ?? detail.model.revision
    try {
      const result = await api.startDownload({
        kind: 'repo',
        source: detail.model.source,
        repoId: detail.model.repoId,
        quant: variant.id,
        ...(revision !== undefined ? { revision } : {}),
      })
      setDetailBusyKey(null)
      notify('success', t('action.downloadStarted', { name: result.task.name }))
      await refresh()
      switchTab('installed')
    } catch (failure) {
      setDetailBusyKey(null)
      notify('error', t('feedback.actionFailed', { message: errorMessage(t, failure) }))
    }
  }, [detail, detailBusyKey, notify, refresh, switchTab, t])

  const storedVendors = vendors[source]
  const sourceVendors = vendor !== null && !storedVendors.includes(vendor)
    ? [vendor, ...storedVendors]
    : storedVendors
  const showVendorFilter = vendor !== null || sourceVendors.length > 1

  if (detailFor !== null) {
    return (
      <div className="lm-detail">
        <div>
          <button type="button" className="lm-btn lm-btnGhost lm-btnSm" onClick={closeDetail}>
            <IconArrowLeft size={14} />{t('catalog.detail.back')}
          </button>
        </div>
        {detailStatus === 'loading'
          ? (
            <div className="lm-detailCard">
              <h3 className="lm-detailTitle">{detailFor.name.length > 0 ? detailFor.name : detailFor.repoId}</h3>
              <div className="lm-detailRepo lm-mono">{detailFor.repoId}</div>
              <div className="lm-loadingRow" role="status">
                <span className="lm-spinner" aria-hidden="true" />{t('catalog.detail.loading')}
              </div>
              <div className="lm-skelLine" style={{ width: '88%' }} />
              <div className="lm-skelLine" style={{ width: '64%' }} />
            </div>
          )
          : detailStatus === 'error'
            ? (isGatedError(detailError)
              ? (() => {
                const pageUrl = catalogPageUrl(detailFor.source, detailFor.repoId)
                return (
                  <StateBlock
                    icon={<IconLock size={20} />}
                    title={t('catalog.detail.gated.title')}
                    body={errorMessage(t, detailError)}
                  >
                    {pageUrl !== undefined
                      ? (
                        <a className="lm-link" href={pageUrl} target="_blank" rel="noreferrer noopener">
                          {t('catalog.detail.openPage')}<IconArrowRight size={12} />
                        </a>
                      )
                      : null}
                    <button type="button" className="lm-btn lm-btnSecondary lm-btnSm" onClick={retryDetail}>
                      {t('catalog.detail.retry')}
                    </button>
                  </StateBlock>
                )
              })()
              : (
              <StateBlock
                tone="error"
                icon={<IconAlert size={20} />}
                title={t('catalog.detail.error')}
                body={errorMessage(t, detailError)}
              >
                <button type="button" className="lm-btn lm-btnSecondary lm-btnSm" onClick={retryDetail}>
                  {t('catalog.detail.retry')}
                </button>
              </StateBlock>
              ))
            : detail !== null
              ? (
                <>
                  <DetailHeader detail={detail} t={t} />
                  {detail.note !== undefined && detail.note.length > 0 ? <p className="lm-note">{detail.note}</p> : null}
                  {detail.model.gated === true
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
                  <div className="lm-sectionHead">
                    <h3 className="lm-sectionTitle">{t('catalog.detail.quantizations')}</h3>
                    <span className="lm-sectionHint">{t('catalog.detail.quantizationsHint')}</span>
                  </div>
                  <QuantList
                    t={t}
                    variants={detail.variants}
                    gated={detail.model.gated === true}
                    busyKey={detailBusyKey}
                    onDownload={variant => { void download(variant) }}
                  />
                </>
              )
              : null}
      </div>
    )
  }

  return (
    <div className="lm-panel">
      <div className="lm-toolbar">
        <form
          className="lm-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            setDebouncedQuery(query.trim())
          }}
        >
          <span className="lm-searchIcon"><IconSearch size={15} /></span>
          <input
            className="lm-searchInput"
            type="search"
            value={query}
            aria-label={t('catalog.search.label')}
            placeholder={t('catalog.search.placeholder')}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
          {status === 'loading'
            ? <span className="lm-searchSpinner" aria-hidden="true"><span className="lm-spinner" /></span>
            : null}
          {query.length > 0
            ? (
              <button type="button" className="lm-iconBtn" onClick={clearQuery} aria-label={t('catalog.search.clear')}>
                <ClearGlyph />
              </button>
            )
            : null}
        </form>
        <div className="lm-filterRow">
          <span className="lm-filterLabel">{t('catalog.source.label')}</span>
          <div className="lm-seg" role="group" aria-label={t('catalog.source.label')}>
            {SOURCES.map(option => (
              <button
                key={option}
                type="button"
                className="lm-segBtn"
                aria-pressed={source === option}
                onClick={() => changeSource(option)}
              >
                {t(SOURCE_LABEL_KEYS[option])}
              </button>
            ))}
          </div>
        </div>
        <p className="lm-filterHint">
          {source === 'curated'
            ? t('catalog.source.hint.curated')
            : t('catalog.source.hint.live')}
        </p>
        {showVendorFilter
          ? (
            <div className="lm-filterRow lm-vendorRow">
              <label className="lm-filterLabel" htmlFor="lm-vendor-filter">{t('catalog.vendor.label')}</label>
              <select
                id="lm-vendor-filter"
                className="lm-select lm-vendorSelect"
                aria-label={t('catalog.vendor.label')}
                value={vendor ?? ''}
                onChange={event => setVendor(event.target.value === '' ? null : event.target.value)}
              >
                <option value="">{t('catalog.vendor.all')}</option>
                {sourceVendors.map(option => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </div>
          )
          : null}
      </div>

      {status === 'loading'
        ? (
          <>
            <div className="lm-loadingRow" role="status">
              <span className="lm-spinner" aria-hidden="true" />{t('catalog.search.loading')}
            </div>
            <SkeletonGrid />
          </>
        )
        : status === 'error'
          ? (
            <StateBlock
              tone="error"
              icon={<IconAlert size={20} />}
              title={t('catalog.error.title')}
              body={errorMessage(t, error)}
            >
              <button type="button" className="lm-btn lm-btnSecondary lm-btnSm" onClick={() => setRetryTick(value => value + 1)}>
                {t('catalog.error.retry')}
              </button>
            </StateBlock>
          )
          : (() => {
            const visible = filterByVendor(items, vendor)
            if (visible.length === 0) {
              return (
                <StateBlock
                  icon={<IconSearch size={20} />}
                  title={t('catalog.empty.title')}
                  body={t('catalog.empty.body')}
                >
                  {(query.length > 0 || vendor !== null)
                    ? (
                      <button type="button" className="lm-btn lm-btnSecondary lm-btnSm" onClick={clearFilters}>
                        {t('catalog.empty.reset')}
                      </button>
                    )
                    : null}
                </StateBlock>
              )
            }
            return (
              <>
                {note !== null && note.length > 0
                  ? (
                    <p className="lm-note lm-inlineActions">
                      <IconInfo size={13} />{note}
                    </p>
                  )
                  : null}
                <div className="lm-grid">
                  {visible.map(item => (
                    <ResultCard
                      key={`${item.source}:${item.repoId}`}
                      item={item}
                      t={t}
                      onOpen={() => openDetail(item)}
                    />
                  ))}
                </div>
                {hasMore
                  ? (
                    <div className="lm-inlineActions" style={{ justifyContent: 'center' }}>
                      <button type="button" className="lm-btn lm-btnSecondary lm-btnSm" disabled={loadingMore} onClick={loadMore}>
                        {loadingMore ? <span className="lm-spinner" aria-hidden="true" /> : null}
                        {loadingMore ? t('catalog.loadingMore') : t('catalog.loadMore')}
                      </button>
                    </div>
                  )
                  : null}
              </>
            )
          })()}
    </div>
  )
}

/** A small local x glyph so the search clear button stays inside the field. */
function ClearGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true" focusable="false">
      <path d="m4 4 8 8M12 4l-8 8" />
    </svg>
  )
}
