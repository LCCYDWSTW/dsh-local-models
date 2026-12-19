/**
 * Scoped styles for the Local models settings page.
 *
 * Every class is prefixed `lm-`. Colors come only from the 14 host theme
 * tokens (`--dsw-alias-*`) listed by the live Theme inspector, mixed with
 * `color-mix()` for tints, so light and dark palettes both come from the host.
 * The layout is single-column under 760px and was checked against a 390px
 * viewport: no fixed-width rows, wrapping flex/grid tracks, and breakable long
 * names and paths.
 */
export const STYLES = `
.lm-root {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.5;
  padding-bottom: 4px;
}
.lm-root *,
.lm-root *::before,
.lm-root *::after { box-sizing: border-box; }
.lm-root button,
.lm-root input,
.lm-root select { font-family: inherit; }
.lm-srOnly {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}
.lm-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }

/* ── Header ─────────────────────────────────────────────── */
.lm-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px 18px;
  flex-wrap: wrap;
  min-width: 0;
}
.lm-heading { flex: 1 1 260px; min-width: 0; }
.lm-titleRow { display: flex; align-items: center; gap: 9px; min-width: 0; }
.lm-mark {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 9px;
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-layer-1));
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, var(--dsw-alias-border-l1));
}
.lm-title { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; line-height: 1.3; }
.lm-intro {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--dsw-alias-label-secondary);
  max-width: 68ch;
}
.lm-hardware {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 8px;
  margin-top: 8px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary);
}
.lm-hardwareSep { opacity: 0.55; }
.lm-headerSide { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: 0 0 auto; }

/* ── Chips ──────────────────────────────────────────────── */
.lm-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  vertical-align: middle;
}
.lm-chipTone-neutral {
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-2);
  border-color: var(--dsw-alias-border-l1);
}
.lm-chipTone-info {
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, var(--dsw-alias-border-l1));
}
.lm-chipTone-success {
  color: var(--dsw-alias-state-success-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 28%, var(--dsw-alias-border-l1));
}
.lm-chipTone-warn {
  color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, var(--dsw-alias-border-l1));
}
.lm-chipTone-error {
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, var(--dsw-alias-border-l1));
}
.lm-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  flex: 0 0 auto;
}
.lm-engineChip { height: 28px; padding: 0 11px; font-size: 12px; gap: 6px; }
.lm-engineChipInner { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
.lm-chipCount {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 14%, transparent);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

/* ── Buttons ────────────────────────────────────────────── */
.lm-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  flex: 0 0 auto;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease, opacity 0.15s ease;
}
.lm-btn:hover { background: var(--dsw-alias-bg-layer-2); }
.lm-btn:active { opacity: 0.82; }
.lm-btn:disabled { opacity: 0.5; cursor: default; }
.lm-btn:disabled:hover { background: transparent; }
.lm-btn:focus-visible,
.lm-segBtn:focus-visible,
.lm-modeBtn:focus-visible,
.lm-tab:focus-visible,
.lm-iconBtn:focus-visible,
.lm-result:focus-visible,
.lm-link:focus-visible,
.lm-input:focus-visible,
.lm-select:focus-visible,
.lm-searchInput:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.lm-btnPrimary {
  background: var(--dsw-alias-label-primary);
  border-color: var(--dsw-alias-label-primary);
  color: var(--dsw-alias-bg-base);
}
.lm-btnPrimary:hover { background: var(--dsw-alias-label-primary); opacity: 0.88; }
.lm-btnPrimary:disabled:hover { background: var(--dsw-alias-label-primary); opacity: 0.5; }
.lm-btnSecondary {
  background: var(--dsw-alias-bg-layer-1);
  border-color: var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-primary);
}
.lm-btnSecondary:hover { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l2); }
.lm-btnGhost { color: var(--dsw-alias-label-secondary); }
.lm-btnGhost:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.lm-btnDanger {
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, var(--dsw-alias-border-l1));
}
.lm-btnDanger:hover {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 13%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 48%, var(--dsw-alias-border-l1));
}
.lm-btnSm { height: 28px; padding: 0 10px; font-size: 12.5px; border-radius: 7px; }
.lm-btnXs { height: 26px; padding: 0 8px; font-size: 12px; border-radius: 6px; gap: 4px; }
.lm-btnWide { width: 100%; }
.lm-iconBtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  flex: 0 0 auto;
  transition: background 0.15s ease, color 0.15s ease;
}
.lm-iconBtn:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.lm-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-brand-primary);
  font-size: 12px;
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
}
.lm-link:hover { text-decoration: underline; text-underline-offset: 2px; }

/* ── Spinner ────────────────────────────────────────────── */
.lm-spinner {
  display: inline-block;
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  border-radius: 50%;
  border: 1.5px solid currentColor;
  border-right-color: transparent;
  animation: lm-spin 0.75s linear infinite;
}
@keyframes lm-spin { to { transform: rotate(360deg); } }

/* ── Feedback notice ────────────────────────────────────── */
.lm-notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 10px 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12.5px;
  line-height: 1.55;
}
.lm-noticeSuccess {
  color: var(--dsw-alias-state-success-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 26%, var(--dsw-alias-border-l1));
}
.lm-noticeError {
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 28%, var(--dsw-alias-border-l1));
}
.lm-noticeInfo { color: var(--dsw-alias-label-primary); }
.lm-noticeIcon { display: inline-flex; margin-top: 1px; flex: 0 0 auto; }
.lm-noticeText { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; color: var(--dsw-alias-label-primary); }
.lm-noticeError .lm-noticeText { color: inherit; }
.lm-noticeSuccess .lm-noticeText { color: inherit; }
.lm-notice .lm-iconBtn { margin: -4px -3px -4px 0; }

/* ── Engine banner ──────────────────────────────────────── */
.lm-banner {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  padding: 13px 14px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.lm-bannerWarn {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 6%, var(--dsw-alias-bg-layer-1));
}
.lm-bannerError {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, var(--dsw-alias-bg-layer-1));
}
.lm-bannerInfo {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, var(--dsw-alias-bg-layer-1));
}
.lm-bannerIcon {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: color-mix(in srgb, currentColor 12%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-state-warn-primary);
}
.lm-bannerError .lm-bannerIcon { color: var(--dsw-alias-state-error-primary); }
.lm-bannerInfo .lm-bannerIcon { color: var(--dsw-alias-brand-primary); }
.lm-bannerBody { flex: 1 1 auto; min-width: 0; }
.lm-bannerTitle { margin: 1px 0 0; font-size: 13px; font-weight: 600; line-height: 1.45; color: var(--dsw-alias-label-primary); }
.lm-bannerText { margin: 3px 0 0; font-size: 12px; line-height: 1.65; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-bannerActions { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 10px; }
.lm-bannerProgress { margin-top: 10px; display: flex; flex-direction: column; gap: 5px; }
.lm-bannerProgressText { font-size: 11.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }

/* ── Tabs ───────────────────────────────────────────────── */
.lm-tabs {
  display: flex;
  align-items: stretch;
  gap: 2px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  overflow-x: auto;
  scrollbar-width: none;
  margin-top: -2px;
}
.lm-tabs::-webkit-scrollbar { display: none; }
.lm-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 8px 8px 0 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  flex: 0 0 auto;
  transition: color 0.15s ease, background 0.15s ease, border-color 0.15s ease;
}
.lm-tab:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); }
.lm-tab[aria-selected="true"] {
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
  border-bottom-color: var(--dsw-alias-brand-primary);
}
.lm-tab:focus-visible { outline-offset: -3px; }
.lm-tabCount {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.lm-tab[aria-selected="true"] .lm-tabCount { color: var(--dsw-alias-label-primary); }
.lm-tabDot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary);
  flex: 0 0 auto;
}
.lm-panel { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.lm-panel[hidden] { display: none; }

/* ── Toolbar and filters ────────────────────────────────── */
.lm-toolbar { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.lm-search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  padding: 0 8px 0 11px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  transition: border-color 0.15s ease;
  min-width: 0;
}
.lm-search:focus-within { border-color: var(--dsw-alias-brand-primary); }
.lm-searchIcon { display: inline-flex; flex: 0 0 auto; }
.lm-searchInput {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.4;
}
.lm-searchInput::placeholder { color: var(--dsw-alias-label-secondary); opacity: 0.78; }
.lm-searchInput:focus-visible { outline: none; }
.lm-searchInput::-webkit-search-cancel-button,
.lm-searchInput::-webkit-search-decoration {
  -webkit-appearance: none;
  appearance: none;
  display: none;
}
.lm-searchSpinner { flex: 0 0 auto; color: var(--dsw-alias-label-secondary); display: inline-flex; }
.lm-filterRow { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; min-width: 0; }
.lm-filterLabel { font-size: 11.5px; color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
.lm-filterHint { margin: -4px 0 0; font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-vendorRow { gap: 6px 8px; }
.lm-originNote { margin: 0; font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 9px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
  flex-wrap: wrap;
  max-width: 100%;
}
.lm-segBtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.lm-segBtn:hover { color: var(--dsw-alias-label-primary); }
.lm-segBtn[aria-pressed="true"],
.lm-segBtn[aria-selected="true"] {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  border-color: var(--dsw-alias-border-l1);
}
/* ── Section headings ───────────────────────────────────── */
.lm-sectionHead { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; min-width: 0; }
.lm-sectionTitle { margin: 0; font-size: 13px; font-weight: 600; line-height: 1.45; }
.lm-sectionHint { font-size: 11.5px; color: var(--dsw-alias-label-secondary); }

/* ── Catalog cards ──────────────────────────────────────── */
.lm-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; min-width: 0; }
.lm-result {
  display: flex;
  flex-direction: column;
  gap: 7px;
  width: 100%;
  min-width: 0;
  padding: 13px 14px;
  text-align: left;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.lm-result:hover {
  border-color: var(--dsw-alias-border-l2);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 55%, var(--dsw-alias-bg-layer-1));
}
.lm-resultTop { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; min-width: 0; }
.lm-resultName {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.lm-resultArrow { flex: 0 0 auto; color: var(--dsw-alias-label-secondary); margin-top: 2px; transition: color 0.15s ease, transform 0.15s ease; }
.lm-result:hover .lm-resultArrow { color: var(--dsw-alias-brand-primary); transform: translateX(1px); }
.lm-resultRepo {
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
  line-height: 1.5;
}
.lm-resultDesc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.lm-resultMeta { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 7px; margin-top: 1px; min-width: 0; }
.lm-metaChip {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 5px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lm-metaStat {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
  white-space: nowrap;
}
.lm-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 20px;
  padding: 0 6px;
  border-radius: 5px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  flex: 0 0 auto;
}
.lm-badgeBrand {
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, var(--dsw-alias-bg-layer-1));
}
.lm-badgeWarn {
  color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, var(--dsw-alias-bg-layer-1));
}
.lm-badgeVision {
  gap: 3px;
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-layer-1));
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, var(--dsw-alias-border-l1));
}
.lm-badgeOfficial {
  color: var(--dsw-alias-state-success-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, var(--dsw-alias-bg-layer-1));
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-success-primary) 28%, var(--dsw-alias-border-l1));
}
.lm-badgeCommunity {
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l1);
}
.lm-fitChip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 20px;
  padding: 0 6px;
  border-radius: 5px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  max-width: 100%;
  font-variant-numeric: tabular-nums;
  flex: 0 0 auto;
}
.lm-fitChipWarn {
  color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, var(--dsw-alias-border-l1));
}
.lm-fitNote {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  padding: 6px 9px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.lm-fitNoteIcon { display: inline-flex; flex: 0 0 auto; margin-top: 1px; color: var(--dsw-alias-state-warn-primary); }

/* ── Skeleton and states ────────────────────────────────── */
.lm-skelCard {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 14px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
}
.lm-skelLine {
  height: 10px;
  border-radius: 5px;
  background: var(--dsw-alias-bg-layer-2);
  animation: lm-pulse 1.4s ease-in-out infinite;
}
.lm-skelLineTall { height: 13px; }
@keyframes lm-pulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
.lm-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
  padding: 30px 18px 28px;
  border-radius: 12px;
  border: 1px dashed var(--dsw-alias-border-l1);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 60%, transparent);
  min-width: 0;
}
.lm-stateIcon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  margin-bottom: 4px;
  border-radius: 12px;
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-2);
}
.lm-stateError .lm-stateIcon { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, var(--dsw-alias-bg-layer-1)); }
.lm-stateTitle { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.45; }
.lm-stateBody { margin: 0; max-width: 46ch; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-stateActions { display: flex; flex-wrap: wrap; justify-content: center; gap: 7px; margin-top: 8px; }
.lm-loadingRow { display: inline-flex; align-items: center; gap: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; padding: 10px 2px; }
.lm-note { margin: 0; font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }

/* ── Detail ─────────────────────────────────────────────── */
.lm-detail { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.lm-detailCard {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 16px 16px 15px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
}
.lm-detailTitle { margin: 0; font-size: 20px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
.lm-detailRepo { font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-detailDesc { margin: 0; font-size: 13px; line-height: 1.7; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; white-space: pre-line; }
.lm-tagRow { display: flex; flex-wrap: wrap; gap: 5px; }
.lm-tag {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 5px;
  border: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 1;
  white-space: nowrap;
}
.lm-detailMeta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 12px; }
.lm-visionLine {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 1px 0 0;
  min-width: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}
.lm-visionIcon { display: inline-flex; flex: 0 0 auto; margin-top: 2px; color: var(--dsw-alias-brand-primary); }
.lm-detailLinks { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; }
.lm-quantList { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.lm-variant {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
  padding: 11px 12px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
  transition: border-color 0.15s ease;
}
.lm-variant:hover { border-color: var(--dsw-alias-border-l2); }
.lm-variantMain { flex: 1 1 210px; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.lm-variantTitleRow { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.lm-variantLabel { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.lm-variantNote { margin: 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-variantFiles { font-size: 10.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-variantSide { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; flex: 0 0 auto; }
.lm-variantSize { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.lm-gatedBanner {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-state-warn-primary);
  font-size: 12px;
  line-height: 1.6;
}
.lm-gatedBanner .lm-bannerIcon { width: 22px; height: 22px; border-radius: 6px; }
.lm-gatedTitle { display: block; font-weight: 600; color: var(--dsw-alias-label-primary); }
.lm-gatedBody { display: block; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }

/* ── Progress ───────────────────────────────────────────── */
.lm-progress {
  position: relative;
  width: 100%;
  height: 6px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  overflow: hidden;
}
.lm-progressFill {
  height: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-brand-primary);
  transition: width 0.35s ease;
  min-width: 0;
}
.lm-progressTone-success .lm-progressFill { background: var(--dsw-alias-state-success-primary); }
.lm-progressTone-error .lm-progressFill { background: var(--dsw-alias-state-error-primary); }
.lm-progressTone-warn .lm-progressFill { background: var(--dsw-alias-state-warn-primary); }
.lm-progressIndeterminate .lm-progressFill {
  width: 35% !important;
  animation: lm-slide 1.3s ease-in-out infinite;
}
@keyframes lm-slide { 0% { transform: translateX(-110%); } 100% { transform: translateX(300%); } }

/* ── Download tasks ─────────────────────────────────────── */
.lm-tasks, .lm-models { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.lm-task {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 13px;
  border-radius: 11px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
}
.lm-taskTop { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; min-width: 0; }
.lm-taskIdentity { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.lm-taskName { font-size: 13px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.lm-taskMeta { font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; line-height: 1.5; }
.lm-taskStats { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font-size: 11.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.lm-taskStatSep { opacity: 0.55; }
.lm-taskActions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.lm-taskError { margin: 0; font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
.lm-taskHint { margin: 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.lm-taskCompleted { opacity: 0.92; }

/* ── Installed model cards ──────────────────────────────── */
.lm-model {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 14px 14px 12px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
  transition: border-color 0.15s ease;
}
.lm-model:hover { border-color: var(--dsw-alias-border-l2); }
.lm-modelTop { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; min-width: 0; }
.lm-modelIdentity { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 200px; }
.lm-modelName { font-size: 14px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.lm-modelSub { display: flex; align-items: center; flex-wrap: wrap; gap: 3px 7px; font-size: 11px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-modelDesc { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.lm-modelMeta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 7px; min-width: 0; }
.lm-modelBottom { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; padding-top: 8px; margin-top: 1px; border-top: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
.lm-modelActions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.lm-modelError {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 28%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-state-error-primary);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.lm-mode { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.lm-modeLabel { font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.lm-modeSeg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
}
.lm-modeBtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 24px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.lm-modeBtn:hover { color: var(--dsw-alias-label-primary); }
.lm-modeBtn[aria-pressed="true"] {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  border-color: var(--dsw-alias-border-l1);
  font-weight: 600;
}
.lm-modeBtn:disabled { opacity: 0.55; cursor: default; }
.lm-confirm {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 10px 11px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, var(--dsw-alias-bg-layer-1));
  min-width: 0;
}
.lm-confirmText { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 200px; }
.lm-confirmTitle { font-size: 12px; font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; }
.lm-confirmBody { font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-confirmActions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: 0 0 auto; }

/* ── Add model ──────────────────────────────────────────── */
.lm-add { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.lm-addIntro { margin: 0; font-size: 13px; line-height: 1.65; color: var(--dsw-alias-label-secondary); max-width: 68ch; }
.lm-addCard {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 15px 15px 14px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
}
.lm-addHead { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
.lm-addIcon {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 9px;
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1));
}
.lm-addTitleWrap { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.lm-addTitle { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.45; }
.lm-addDesc { margin: 0; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-form { display: flex; flex-direction: column; gap: 9px; min-width: 0; }
.lm-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.lm-label { font-size: 11.5px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.lm-input, .lm-select {
  width: 100%;
  height: 36px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.4;
  outline: 0;
  transition: border-color 0.15s ease;
  min-width: 0;
}
.lm-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: 0.7; }
.lm-input:hover, .lm-select:hover { border-color: var(--dsw-alias-border-l2); }
.lm-input:focus, .lm-select:focus { border-color: var(--dsw-alias-brand-primary); outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent); outline-offset: 0; }
.lm-input:disabled, .lm-select:disabled { opacity: 0.6; cursor: default; }
.lm-select.lm-vendorSelect {
  width: auto;
  min-width: 160px;
  max-width: min(290px, 100%);
  height: 30px;
  padding: 0 9px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12px;
  cursor: pointer;
}
.lm-inputMono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; }
.lm-fieldError { margin: 0; font-size: 11.5px; line-height: 1.5; color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
.lm-fieldHint { margin: 0; font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-formRow { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 9px; }
.lm-formActions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-top: 2px; }
.lm-repoResult { display: flex; flex-direction: column; gap: 9px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
.lm-repoResultHead { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; min-width: 0; }
.lm-repoResultTitle { margin: 0; font-size: 12.5px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.lm-repoResultMeta { font-size: 11px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-inlineActions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* ── Footer ─────────────────────────────────────────────── */
.lm-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 14px;
  padding-top: 10px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  font-size: 11px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary);
  min-width: 0;
}
.lm-footerItem { display: inline-flex; align-items: baseline; gap: 5px; min-width: 0; max-width: 100%; }
.lm-footerValue { color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; word-break: break-word; }
.lm-footerSpacer { flex: 1 1 auto; }

/* ── Responsive ─────────────────────────────────────────── */
/* ── Model groups, metadata editor and collapsed records ──── */
.lm-quickRow { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; min-width: 0; }
.lm-quickGroup { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.lm-quickLabel { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.lm-choiceChips { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
.lm-choiceChip { height: 24px; padding: 0 9px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11.5px; cursor: pointer; }
.lm-choiceChip:hover:not(:disabled) { color: var(--dsw-alias-label-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, var(--dsw-alias-border-l1)); }
.lm-choiceChip[aria-pressed="true"] { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1)); font-weight: 500; }
.lm-choiceChip:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.lm-choiceChip:disabled { opacity: 0.55; cursor: default; }
.lm-quickToggle { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; white-space: nowrap; }
.lm-quickToggle .lm-check { margin-top: 0; }
.lm-modelGroups { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.lm-categoryGroup { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.lm-categoryHead { display: flex; align-items: baseline; gap: 6px; padding-bottom: 4px; border-bottom: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
.lm-categoryTitle { font-size: 12.5px; font-weight: 600; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.lm-records { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 8px 12px; background: var(--dsw-alias-bg-layer-1); min-width: 0; }
.lm-recordsSummary { display: flex; align-items: center; gap: 6px; cursor: pointer; list-style: none; user-select: none; }
.lm-recordsSummary::-webkit-details-marker { display: none; }
.lm-recordsSummary::before { content: '▸'; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.lm-records[open] > .lm-recordsSummary::before { content: '▾'; }
.lm-recordsSummary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 4px; }
.lm-organize { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 10px; border: 1px dashed var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); min-width: 0; }
.lm-organizeRow { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 8px; min-width: 0; }
.lm-organizeGrow { flex: 1 1 190px; min-width: 0; }
.lm-organizeSave { flex: 0 0 auto; margin-bottom: 1px; }
.lm-organize .lm-input, .lm-organize .lm-select { height: 32px; font-size: 12.5px; }
.lm-organizeHint { margin-top: -3px; }
.lm-checkRow { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; padding-top: 2px; }
.lm-check { margin-top: 2px; width: 14px; height: 14px; accent-color: var(--dsw-alias-brand-primary); flex: 0 0 auto; }
.lm-checkText { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.lm-checkLabel { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.lm-catManager { display: flex; flex-direction: column; gap: 8px; margin-top: 9px; padding: 11px 12px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); min-width: 0; }
.lm-catHead { display: flex; align-items: center; gap: 6px; }
.lm-catRows { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.lm-catRow { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; padding: 5px 7px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2); min-width: 0; }
.lm-catRowActions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.lm-catRenameInput { flex: 1 1 150px; min-width: 0; height: 30px; font-size: 12px; }
.lm-catAddRow { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.lm-catAddRow .lm-input { flex: 1 1 180px; min-width: 0; height: 32px; font-size: 12.5px; }

@media (max-width: 760px) {
  .lm-grid { grid-template-columns: minmax(0, 1fr); }
  .lm-title { font-size: 19px; }
  .lm-headerSide { width: 100%; }
  .lm-formRow { grid-template-columns: minmax(0, 1fr); }
  .lm-state { padding: 24px 14px 22px; }
}
@media (max-width: 480px) {
  .lm-root { gap: 13px; }
  .lm-header { gap: 10px; }
  .lm-title { font-size: 18px; }
  .lm-intro { font-size: 12.5px; }
  .lm-headerSide { gap: 6px; }
  .lm-engineChip { height: 26px; padding: 0 9px; font-size: 11.5px; }
  .lm-result { padding: 12px; }
  .lm-detailCard { padding: 13px; }
  .lm-detailTitle { font-size: 17px; }
  .lm-variant { padding: 10px; }
  .lm-variantSide { width: 100%; justify-content: space-between; }
  .lm-variantSide .lm-btn { flex: 1 1 auto; }
  .lm-task { padding: 11px; }
  .lm-model { padding: 12px 11px 10px; }
  .lm-addCard { padding: 13px 12px 12px; }
  .lm-modelBottom { align-items: flex-start; flex-direction: column; }
  .lm-modelActions { width: 100%; }
  .lm-modelActions .lm-btn { flex: 1 1 auto; }
  .lm-taskActions .lm-btn { flex: 1 1 auto; }
  .lm-confirmActions { width: 100%; }
  .lm-confirmActions .lm-btn { flex: 1 1 auto; }
  .lm-formActions .lm-btn { flex: 1 1 auto; }
  .lm-addHead { gap: 8px; }
  .lm-addIcon { width: 26px; height: 26px; border-radius: 8px; }
  .lm-banner { padding: 11px 11px; gap: 9px; }
  .lm-bannerActions .lm-btn { flex: 1 1 auto; }
  .lm-stateActions { width: 100%; }
  .lm-stateActions .lm-btn { flex: 1 1 auto; }
  .lm-footer { font-size: 10.5px; }
}
@media (max-width: 390px) {
  .lm-title { font-size: 17px; }
  .lm-titleRow { gap: 7px; }
  .lm-mark { width: 27px; height: 27px; border-radius: 8px; }
  .lm-tab { height: 34px; padding: 0 9px; font-size: 12.5px; }
  .lm-segBtn { padding: 0 8px; font-size: 11.5px; }
  .lm-resultName { font-size: 13px; }
  .lm-variantSide { gap: 7px; }
  .lm-modelActions .lm-btn, .lm-taskActions .lm-btn { min-width: 0; }
  .lm-footerItem { flex-wrap: wrap; }
}
@media (prefers-reduced-motion: reduce) {
  .lm-spinner, .lm-skelLine, .lm-progressIndeterminate .lm-progressFill, .lm-progressFill { animation: none !important; transition: none !important; }
  .lm-resultArrow { transition: none !important; }
}
`
