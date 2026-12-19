/**
 * Small, self-contained presentational primitives for the Local models page:
 * inline icons, chips, progress bar, notices, empty states, and the shared
 * quantization list. No host UI primitives are imported — every control is
 * plain React + CSS from `styles.ts`.
 */
import type { ReactNode } from 'react'
import type { HardwareInfo, QuantVariant } from '../shared/contracts'
import type { Translate } from './locales'
import { basename, formatBytes, machineMemoryFit, variantHasMmproj, type MachineMemoryFit } from './pure'

type IconProps = { size?: number }

function Svg({ size = 16, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

/** Stacked layers — the Local models mark and nav glyph. */
export function IconLayers({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M2.2 5.2 8 2.3l5.8 2.9L8 8.1 2.2 5.2Z" />
      <path d="M2.2 8.3 8 11.2l5.8-2.9" />
      <path d="M2.2 11.2 8 14.1l5.8-2.9" />
    </Svg>
  )
}
export function IconSearch({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <circle cx="7" cy="7" r="4.2" />
      <path d="m10.2 10.2 3.1 3.1" />
    </Svg>
  )
}
export function IconRefresh({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M13.2 6.1A5.4 5.4 0 0 0 3.4 5" />
      <path d="M2.8 9.9A5.4 5.4 0 0 0 12.6 11" />
      <path d="M13.4 3.1v3.2h-3.2" />
      <path d="M2.6 12.9v-3.2h3.2" />
    </Svg>
  )
}
export function IconClose({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </Svg>
  )
}
export function IconArrowRight({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M3 8h10M9 4l4 4-4 4" />
    </Svg>
  )
}
export function IconArrowLeft({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M13 8H3M7 4 3 8l4 4" />
    </Svg>
  )
}
export function IconDownload({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M8 2.5v7.3M4.9 6.9 8 10l3.1-3.1" />
      <path d="M2.8 11.2v1.6c0 .5.4.9.9.9h8.6c.5 0 .9-.4.9-.9v-1.6" />
    </Svg>
  )
}
export function IconCheck({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="m3 8.4 3.1 3.1L13 4.6" />
    </Svg>
  )
}
export function IconAlert({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M8 2.2 14.2 13H1.8L8 2.2Z" />
      <path d="M8 6.1v3.3" />
      <circle cx="8" cy="11.1" r="0.55" fill="currentColor" stroke="none" />
    </Svg>
  )
}
export function IconInfo({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 7.4v3.1" />
      <circle cx="8" cy="5.1" r="0.55" fill="currentColor" stroke="none" />
    </Svg>
  )
}
export function IconFolder({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M2.2 4.4c0-.5.4-.9.9-.9h2.7l1.3 1.5h5.8c.5 0 .9.4.9.9v6.1c0 .5-.4.9-.9.9H3.1a.9.9 0 0 1-.9-.9V4.4Z" />
    </Svg>
  )
}
export function IconLink({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M6.7 9.3a2.8 2.8 0 0 0 4 0l1.9-1.9a2.8 2.8 0 0 0-4-4l-1 1" />
      <path d="M9.3 6.7a2.8 2.8 0 0 0-4 0L3.4 8.6a2.8 2.8 0 0 0 4 4l1-1" />
    </Svg>
  )
}
export function IconPackage({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M8 1.9 13.4 4.8v6.4L8 14.1 2.6 11.2V4.8L8 1.9Z" />
      <path d="M2.8 5 8 7.9 13.2 5M8 7.9v6" />
    </Svg>
  )
}
export function IconTrash({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M2.8 4.4h10.4M6 4.4V3c0-.4.3-.7.7-.7h2.6c.4 0 .7.3.7.7v1.4" />
      <path d="M4.1 4.4 4.6 13c0 .4.4.8.9.8h5c.5 0 .9-.4.9-.8l.5-8.6" />
      <path d="M6.6 7v4M9.4 7v4" />
    </Svg>
  )
}
export function IconPlay({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M5 3.3v9.4L12.6 8 5 3.3Z" fill="currentColor" stroke="none" />
    </Svg>
  )
}
export function IconStop({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="3.6" y="3.6" width="8.8" height="8.8" rx="1.6" fill="currentColor" stroke="none" />
    </Svg>
  )
}
export function IconLock({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="3" y="7" width="10" height="6.6" rx="1.4" />
      <path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" />
    </Svg>
  )
}
export function IconSpark({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M8 1.8 9.3 5.9 13.4 7.2 9.3 8.5 8 12.6 6.7 8.5 2.6 7.2 6.7 5.9 8 1.8Z" />
    </Svg>
  )
}
/** Eye glyph marking a vision (image-input) model or projector hint. */
export function IconEye({ size = 16 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M1.7 8c1.2-2.3 3.6-3.9 6.3-3.9S13.1 5.7 14.3 8c-1.2 2.3-3.6 3.9-6.3 3.9S2.9 10.3 1.7 8Z" />
      <circle cx="8" cy="8" r="2" />
    </Svg>
  )
}

/** A small status pill with a semantic tone. */
export function Chip({ tone = 'neutral', children, className }: { tone?: string; children: ReactNode; className?: string }) {
  return <span className={`lm-chip lm-chipTone-${tone}${className === undefined ? '' : ` ${className}`}`}>{children}</span>
}

/** A thin horizontal progress bar with accessible values. */
export function ProgressBar({ value, tone = 'info', indeterminate = false, label }: { value: number; tone?: string; indeterminate?: boolean; label: string }) {
  const clamped = Math.min(100, Math.max(0, Math.round(value)))
  return (
    <div
      className={`lm-progress lm-progressTone-${tone}${indeterminate ? ' lm-progressIndeterminate' : ''}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : clamped}
    >
      <div className="lm-progressFill" style={{ width: `${clamped}%` }} />
    </div>
  )
}

/** Inline role=status feedback line used for every action result. */
export function Notice({ kind, text, onDismiss, dismissLabel }: { kind: 'success' | 'error' | 'info'; text: string; onDismiss: () => void; dismissLabel: string }) {
  const icon = kind === 'success' ? <IconCheck size={14} /> : kind === 'error' ? <IconAlert size={14} /> : <IconInfo size={14} />
  return (
    <div className={`lm-notice lm-notice${kind === 'success' ? 'Success' : kind === 'error' ? 'Error' : 'Info'}`} role="status" aria-live="polite">
      <span className="lm-noticeIcon">{icon}</span>
      <span className="lm-noticeText">{text}</span>
      <button type="button" className="lm-iconBtn" onClick={onDismiss} aria-label={dismissLabel}>
        <IconClose size={13} />
      </button>
    </div>
  )
}

/** Centered empty/error state with an icon and optional actions. */
export function StateBlock({ tone, icon, title, body, children }: { tone?: 'error'; icon: ReactNode; title: string; body?: string; children?: ReactNode }) {
  return (
    <div className={`lm-state${tone === 'error' ? ' lm-stateError' : ''}`}>
      <span className="lm-stateIcon">{icon}</span>
      <h3 className="lm-stateTitle">{title}</h3>
      {body === undefined ? null : <p className="lm-stateBody">{body}</p>}
      {children === undefined ? null : <div className="lm-stateActions">{children}</div>}
    </div>
  )
}

/** “最小显存/内存约 X” chip text for one fit estimate. */
export function fitNeedText(t: Translate, fit: MachineMemoryFit): string {
  return t(fit.target === 'vram' ? 'catalog.fit.minVram' : 'catalog.fit.minRam', { size: formatBytes(fit.needBytes) })
}

/** “全量载入约 X 显存/内存” for models whose full-load estimate is not a VRAM minimum (Engram offload capable). */
export function fitFullLoadText(t: Translate, fit: MachineMemoryFit): string {
  return t(fit.target === 'vram' ? 'catalog.fit.fullLoadVram' : 'catalog.fit.fullLoadRam', { size: formatBytes(fit.needBytes) })
}

/** Title for a warning fit chip: explains the estimate and this machine's pool. */
export function fitWarnTitle(t: Translate, fit: MachineMemoryFit): string {
  return t(fit.target === 'vram' ? 'catalog.fit.warnTitleVram' : 'catalog.fit.warnTitleRam', {
    available: formatBytes(fit.availableBytes),
  })
}

/** Compact detail note shown when the estimate exceeds this machine's memory. */
export function fitNoteText(t: Translate, fit: MachineMemoryFit): string {
  return t(fit.target === 'vram' ? 'catalog.fit.noteVram' : 'catalog.fit.noteRam', {
    available: formatBytes(fit.availableBytes),
  })
}

/** Download button state shared by catalog detail and repository lookup. */
export interface QuantListProps {
  t: Translate
  variants: readonly QuantVariant[]
  gated: boolean
  busyKey: string | null
  onDownload: (variant: QuantVariant) => void
  /** Hardware facts for the minimum-memory hint; omitted means no hint. */
  hardware?: HardwareInfo
  /**
   * True for Engram/ultra-sparse MoE models where experts and the embedding
   * table can be tiered offloaded. Their chips then describe a full-load
   * figure (informational) instead of a minimum-VRAM requirement/warning.
   */
  offloadHint?: boolean
}

/**
 * The selectable quantization rows. Each row owns its download button; while
 * one download request is in flight every row's button is disabled so a double
 * click cannot enqueue the same variant twice.
 */
export function QuantList({ t, variants, gated, busyKey, onDownload, hardware, offloadHint = false }: QuantListProps) {
  if (variants.length === 0) {
    return <p className="lm-note">{t('catalog.detail.noVariants')}</p>
  }
  return (
    <div className="lm-quantList">
      {variants.map((variant, index) => {
        const busy = busyKey === variant.id
        const hasMmproj = variantHasMmproj(variant)
        // The hint names the main model file, never the projector filename.
        const mainFile = variant.files.find(file => file.role !== 'mmproj') ?? variant.files[0]
        const firstFile = mainFile?.path ?? ''
        const fileCount = variant.files.length
        const fit = machineMemoryFit(variant.sizeBytes, hardware)
        const warn = fit !== undefined && fit.tooLarge && !offloadHint
        const key = variant.id.length > 0 ? variant.id : `variant-${index}`
        return (
          <div className="lm-variant" key={key}>
            <div className="lm-variantMain">
              <div className="lm-variantTitleRow">
                <span className="lm-variantLabel">{variant.label.length > 0 ? variant.label : variant.id}</span>
                {variant.recommended === true
                  ? <span className="lm-badge lm-badgeBrand">{t('catalog.detail.recommended')}</span>
                  : null}
                {hasMmproj
                  ? (
                    <span className="lm-badge lm-badgeVision" title={t('catalog.detail.includesMmprojHint')}>
                      <IconEye size={11} />{t('catalog.detail.includesMmproj')}
                    </span>
                  )
                  : null}
              </div>
              {variant.note === undefined || variant.note.length === 0 ? null : <p className="lm-variantNote">{variant.note}</p>}
              {firstFile.length === 0
                ? null
                : (
                  <span className="lm-variantFiles" title={variant.files.filter(file => file.role !== 'mmproj').map(file => file.path).join('\n')}>
                    {basename(firstFile)}
                    {fileCount > 1 ? ` · ${t('catalog.detail.files', { n: fileCount })}` : ''}
                  </span>
                )}
            </div>
            <div className="lm-variantSide">
              <span className="lm-variantSize">{formatBytes(variant.sizeBytes)}</span>
              {fit !== undefined
                ? (
                  <span
                    className={`lm-fitChip${warn ? ' lm-fitChipWarn' : ''}`}
                    title={offloadHint ? t('catalog.fit.offloadHint') : fit.tooLarge ? fitWarnTitle(t, fit) : t('catalog.fit.estimateHint')}
                  >
                    {warn ? <IconAlert size={11} /> : null}
                    {offloadHint ? fitFullLoadText(t, fit) : fitNeedText(t, fit)}
                  </span>
                )
                : null}
              <button
                type="button"
                className="lm-btn lm-btnPrimary lm-btnSm"
                disabled={gated || busyKey !== null}
                onClick={() => onDownload(variant)}
              >
                {busy ? <span className="lm-spinner" aria-hidden="true" /> : <IconDownload size={13} />}
                {busy ? t('catalog.detail.starting') : t('catalog.detail.download')}
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
