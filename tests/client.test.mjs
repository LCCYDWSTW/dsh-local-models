/**
 * Client-side tests for the Local models settings page.
 *
 * These run with plain `node --test` (Node 24 type stripping) against the
 * dependency-free client helpers, the dictionaries, the CSS string, and — when
 * `lib/client.js` has been built — the actual browser bundle with a mocked
 * module loader. They never touch the Host, the profile, or the network.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import * as pure from '../src/client/pure.ts'
import {
  DOWNLOAD_STATUS_KEYS,
  MODE_LABEL_KEYS,
  MODEL_STATUS_KEYS,
  NS,
  ORIGIN_LABEL_KEYS,
  SOURCE_LABEL_KEYS,
  TAB_LABEL_KEYS,
  en,
  zh,
} from '../src/client/locales.ts'
import { STYLES } from '../src/client/styles.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const CLIENT_DIR = path.join(ROOT, 'src', 'client')

/** Read every client source file as text. */
function clientSources() {
  const names = readdirSync(CLIENT_DIR).filter(name => /\.(ts|tsx)$/.test(name))
  return names.map(name => ({ name, text: readFileSync(path.join(CLIENT_DIR, name), 'utf8') }))
}

const ALLOWED_TOKENS = new Set([
  '--dsw-alias-bg-base',
  '--dsw-alias-bg-layer-1',
  '--dsw-alias-bg-layer-2',
  '--dsw-alias-bg-overlay',
  '--dsw-alias-border-l1',
  '--dsw-alias-border-l2',
  '--dsw-alias-brand-primary',
  '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary',
  '--dsw-alias-state-error-primary',
  '--dsw-alias-state-idle-primary',
  '--dsw-alias-state-success-primary',
  '--dsw-alias-state-warn-primary',
  '--dsw-specific-sidebar-fill',
])

// ── Pure helpers: formatting ─────────────────────────────────────────────

test('formatBytes uses compact binary units and handles absent values', () => {
  assert.equal(pure.formatBytes(0), '0 B')
  assert.equal(pure.formatBytes(undefined), '—')
  assert.equal(pure.formatBytes(null), '—')
  assert.equal(pure.formatBytes(-1), '—')
  assert.equal(pure.formatBytes(Number.NaN), '—')
  assert.equal(pure.formatBytes(1024), '1 KB')
  assert.equal(pure.formatBytes(1536), '1.5 KB')
  assert.equal(pure.formatBytes(512 * 1024 ** 2), '512 MB')
  assert.equal(pure.formatBytes(2.5 * 1024 ** 2), '2.5 MB')
  assert.equal(pure.formatBytes(4.7 * 1024 ** 3), '4.7 GB')
  assert.equal(pure.formatBytes(1024 ** 4), '1 TB')
})

test('formatCount compacts downloads and likes', () => {
  assert.equal(pure.formatCount(0), '0')
  assert.equal(pure.formatCount(999), '999')
  assert.equal(pure.formatCount(1000), '1k')
  assert.equal(pure.formatCount(1234), '1.2k')
  assert.equal(pure.formatCount(1_500_000), '1.5m')
  assert.equal(pure.formatCount(2_000_000_000), '2b')
  assert.equal(pure.formatCount(undefined), '')
  assert.equal(pure.formatCount(-5), '')
})

test('speed, ETA, progress and context formatting', () => {
  assert.equal(pure.formatSpeed(0), '')
  assert.equal(pure.formatSpeed(undefined), '')
  assert.equal(pure.formatSpeed(1024 * 1024), '1 MB/s')
  assert.equal(pure.formatEta(0), '')
  assert.equal(pure.formatEta(59), '0:59')
  assert.equal(pure.formatEta(83), '1:23')
  assert.equal(pure.formatEta(3661), '1:01:01')
  assert.equal(pure.progressPercent(50, 100), 50)
  assert.equal(pure.progressPercent(0, 100), 0)
  assert.equal(pure.progressPercent(150, 100), 100)
  assert.equal(pure.progressPercent(5, 0), 0)
  assert.equal(pure.progressPercent(-1, 10), 0)
  assert.equal(pure.normalizePercent(0.5), 50)
  assert.equal(pure.normalizePercent(1), 100)
  assert.equal(pure.normalizePercent(42), 42)
  assert.equal(pure.normalizePercent(undefined), 0)
  assert.equal(pure.formatContext(8192), '8K')
  assert.equal(pure.formatContext(131072), '128K')
  assert.equal(pure.formatContext(2048), '2K')
  assert.equal(pure.formatContext(1536), '1.5K')
  assert.equal(pure.formatContext(512), '512')
  assert.equal(pure.formatContext(0), '—')
  assert.equal(pure.formatDate('2026-12-18T00:00:00.000Z'), '2026-12-18')
  assert.equal(pure.formatDate('not-a-date'), '')
  assert.equal(pure.formatDate(undefined), '')
})

test('URL, SHA-256 and path validators', () => {
  assert.equal(pure.isHttpUrl('https://huggingface.co/a/b'), true)
  assert.equal(pure.isHttpUrl('http://127.0.0.1:8080/x.gguf'), true)
  assert.equal(pure.isHttpUrl('ftp://example.com/x.gguf'), false)
  assert.equal(pure.isHttpUrl('not a url'), false)
  assert.equal(pure.isHttpUrl(''), false)
  assert.equal(pure.isSha256('a'.repeat(64)), true)
  assert.equal(pure.isSha256('A'.repeat(64)), true)
  assert.equal(pure.isSha256('a'.repeat(63)), false)
  assert.equal(pure.isSha256('g'.repeat(64)), false)
  assert.equal(pure.isSha256(''), false)
  assert.equal(pure.basename('/models/qwen.gguf'), 'qwen.gguf')
  assert.equal(pure.basename('C:\\models\\qwen.gguf'), 'qwen.gguf')
  assert.equal(pure.basename('qwen.gguf'), 'qwen.gguf')
  assert.equal(pure.isAbortError({ name: 'AbortError' }), true)
  assert.equal(pure.isAbortError({ code: 'ABORT_ERR' }), true)
  assert.equal(pure.isAbortError(new Error('x')), false)
  assert.equal(pure.isAbortError(null), false)
  assert.equal(pure.catalogPageUrl('huggingface', 'Qwen/Qwen3-4B-GGUF'), 'https://huggingface.co/Qwen/Qwen3-4B-GGUF')
  assert.equal(pure.catalogPageUrl('modelscope', 'Qwen/Qwen3-4B-GGUF'), 'https://modelscope.cn/models/Qwen/Qwen3-4B-GGUF')
  assert.equal(pure.catalogPageUrl('curated', 'Qwen/Qwen3-4B-GGUF'), undefined)
  assert.equal(pure.catalogPageUrl('huggingface', '  '), undefined)
  assert.equal(pure.catalogPageUrl('huggingface', 'a b/c?d'), 'https://huggingface.co/a%20b/c%3Fd')
  assert.equal(pure.isGatedError({ code: 'gated', message: 'x' }), true)
  assert.equal(pure.isGatedError({ message: 'Hugging Face：该仓库为受限（gated）或私有模型，暂不支持自动下载' }), true)
  assert.equal(pure.isGatedError({ code: 'INTERNAL_ERROR', message: 'ModelScope：无权访问该仓库' }), true)
  assert.equal(pure.isGatedError(new Error('not found')), false)
  assert.equal(pure.isGatedError(null), false)
})

test('vision helpers detect image input, mmproj pairs and GGUF paths', () => {
  assert.equal(pure.supportsImage(['text', 'image']), true)
  assert.equal(pure.supportsImage(['text']), false)
  assert.equal(pure.supportsImage(undefined), false)
  assert.equal(pure.supportsImage(null), false)
  assert.equal(pure.isVisionInstalled({ inputModalities: ['text', 'image'], files: [] }), true)
  assert.equal(pure.isVisionInstalled({ inputModalities: ['text'], files: [] }), false)
  assert.equal(pure.isVisionInstalled({ inputModalities: undefined, files: [] }), false)
  assert.equal(pure.isVisionInstalled({
    inputModalities: undefined,
    files: [
      { role: 'model', path: 'D:\\models\\m.gguf', sizeBytes: 1 },
      { role: 'mmproj', path: 'D:\\models\\m-mmproj.gguf', sizeBytes: 1 },
    ],
  }), true)
  assert.equal(pure.isVisionInstalled({
    files: [{ role: 'model', path: 'D:\\models\\m.gguf', sizeBytes: 1 }],
  }), false)
  assert.equal(pure.isVisionCatalog({ inputModalities: ['text', 'image'] }), true)
  assert.equal(pure.isVisionCatalog({ inputModalities: ['text'] }), false)
  assert.equal(pure.isVisionCatalog({}), false)
  assert.equal(pure.variantHasMmproj({
    files: [
      { path: 'a.gguf', sizeBytes: 1, role: 'model' },
      { path: 'b.gguf', sizeBytes: 1, role: 'mmproj' },
    ],
  }), true)
  assert.equal(pure.variantHasMmproj({ files: [{ path: 'a.gguf', sizeBytes: 1, role: 'model' }] }), false)
  assert.equal(pure.variantHasMmproj({ files: [{ path: 'a.gguf', sizeBytes: 1 }] }), false)
  assert.equal(pure.variantHasMmproj({ files: [] }), false)
  assert.equal(pure.cleanPathInput('  "D:\\models\\m.gguf"  '), 'D:\\models\\m.gguf')
  assert.equal(pure.cleanPathInput('  D:\\models\\m.gguf  '), 'D:\\models\\m.gguf')
  assert.equal(pure.isGgufPath('D:\\models\\m.gguf'), true)
  assert.equal(pure.isGgufPath('D:\\models\\m.GGUF'), true)
  assert.equal(pure.isGgufPath('D:\\models\\m.bin'), false)
  assert.equal(pure.isGgufPath(''), false)
})

// ── Pure helpers: filtering and status mapping ───────────────────────────

test('vendor helpers keep first-seen order and filter case-insensitively', () => {
  const items = [
    { vendor: 'Qwen', repoId: 'a/1' },
    { vendor: 'qwen', repoId: 'b/2' },
    { vendor: '  ', repoId: 'c/3' },
    { vendor: 'DeepSeek', repoId: 'd/4' },
    { repoId: 'e/5' },
  ]
  assert.deepEqual(pure.uniqueVendors(items), ['Qwen', 'DeepSeek'])
  assert.deepEqual(pure.filterByVendor(items, null).map(item => item.repoId), ['a/1', 'b/2', 'c/3', 'd/4', 'e/5'])
  assert.deepEqual(pure.filterByVendor(items, 'qwen').map(item => item.repoId), ['a/1', 'b/2'])
  assert.deepEqual(pure.filterByVendor(items, 'deepseek').map(item => item.repoId), ['d/4'])
  assert.deepEqual(pure.filterByVendor(items, 'nope'), [])
})

test('download progress and tones follow the shared contracts', () => {
  assert.equal(pure.downloadPercent({ downloadedBytes: 50, totalBytes: 100, status: 'downloading' }), 50)
  assert.equal(pure.downloadPercent({ downloadedBytes: 10, totalBytes: 100, status: 'verifying' }), 100)
  assert.equal(pure.downloadPercent({ downloadedBytes: 10, totalBytes: 100, status: 'completed' }), 100)
  assert.equal(pure.downloadPercent({ downloadedBytes: 0, totalBytes: 0, status: 'queued' }), 0)
  assert.equal(pure.downloadStatusTone('paused'), 'warn')
  assert.equal(pure.downloadStatusTone('error'), 'error')
  assert.equal(pure.downloadStatusTone('completed'), 'success')
  assert.equal(pure.downloadStatusTone('downloading'), 'info')
  assert.equal(pure.downloadStatusTone('queued'), 'info')
  assert.equal(pure.downloadStatusTone('verifying'), 'info')
  assert.equal(pure.modelStatusTone('loaded'), 'success')
  assert.equal(pure.modelStatusTone('loading'), 'info')
  assert.equal(pure.modelStatusTone('error'), 'error')
  assert.equal(pure.modelStatusTone('missing'), 'error')
  assert.equal(pure.modelStatusTone('unloaded'), 'neutral')
  assert.equal(pure.modelStatusTone('sleeping'), 'info')
  assert.equal(pure.isDownloadActive('downloading'), true)
  assert.equal(pure.isDownloadActive('paused'), true)
  assert.equal(pure.isDownloadActive('completed'), false)
  assert.equal(pure.isDownloadOpen('completed'), false)
  assert.equal(pure.isDownloadOpen('error'), true)
})

test('runtime state derives the chip tone and install eligibility', () => {
  assert.equal(pure.runtimeTone({ available: true, ready: true }), 'running')
  assert.equal(pure.runtimeTone({ available: true, ready: false }), 'ready')
  assert.equal(pure.runtimeTone({ available: false, ready: false, installInProgress: true, installProgress: 0.4 }), 'installing')
  assert.equal(pure.runtimeTone({ available: false, ready: false, installError: 'boom' }), 'error')
  assert.equal(pure.runtimeTone({ available: false, ready: false }), 'missing')
  assert.equal(pure.canInstallRuntime({ available: false, installInProgress: false, installSupported: true }), true)
  assert.equal(pure.canInstallRuntime({ available: false, installInProgress: true }), false)
  assert.equal(pure.canInstallRuntime({ available: true, ready: true }), false)
  assert.equal(pure.canInstallRuntime({ available: false, installSupported: false }), false)
  assert.equal(pure.canInstallRuntime({ available: false }), false)
})

// ── Pure helpers: API error parsing ──────────────────────────────────────

test('parseApiError reads the Host envelope and tolerates fallbacks', () => {
  assert.deepEqual(
    pure.parseApiError(400, { ok: false, error: { code: 'bad_request', message: '  nope  ' } }),
    { code: 'bad_request', message: 'nope' },
  )
  assert.deepEqual(
    pure.parseApiError(502, { error: 'gateway down' }),
    { code: 'http_502', message: 'gateway down' },
  )
  assert.deepEqual(
    pure.parseApiError(500, { message: 'server says no' }),
    { code: 'http_500', message: 'server says no' },
  )
  assert.deepEqual(pure.parseApiError(404, undefined), { code: 'http_404', message: '' })
  assert.deepEqual(pure.parseApiError(0, 'plain text'), { code: 'request_failed', message: '' })
  assert.deepEqual(
    pure.parseApiError(409, { ok: false, error: { message: 'conflict' } }),
    { code: 'http_409', message: 'conflict' },
  )
})

test('classifyApiResponse distinguishes ok, Host error and the SPA fallback', () => {
  assert.deepEqual(pure.classifyApiResponse(true, 200, { ok: true, data: { x: 1 } }), { kind: 'ok', data: { x: 1 } })
  assert.deepEqual(pure.classifyApiResponse(true, 200, { ok: true, data: null }), { kind: 'ok', data: null })
  assert.deepEqual(
    pure.classifyApiResponse(true, 200, { ok: false, error: { code: 'bad', message: 'broken' } }),
    { kind: 'api', code: 'bad', message: 'broken', status: 200 },
  )
  assert.equal(pure.classifyApiResponse(true, 200, '<html>fallback</html>').kind, 'bad_response')
  assert.equal(pure.classifyApiResponse(true, 200, undefined).kind, 'bad_response')
  assert.equal(pure.classifyApiResponse(true, 200, { hello: 'world' }).kind, 'bad_response')
  assert.deepEqual(
    pure.classifyApiResponse(false, 500, { ok: false, error: { code: 'internal', message: 'oops' } }),
    { kind: 'api', code: 'internal', message: 'oops', status: 500 },
  )
  assert.deepEqual(
    pure.classifyApiResponse(false, 503, undefined),
    { kind: 'api', code: 'http_503', message: '', status: 503 },
  )
})

// ── Dictionaries ─────────────────────────────────────────────────────────

test('zh and en cover the same keys with matching placeholders', () => {
  assert.equal(NS, 'local-models')
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  const placeholder = /\{(\w+)\}/g
  for (const key of Object.keys(zh)) {
    assert.ok(typeof zh[key] === 'string' && zh[key].length > 0, `zh.${key} is empty`)
    assert.ok(typeof en[key] === 'string' && en[key].length > 0, `en.${key} is empty`)
    const zhVars = [...zh[key].matchAll(placeholder)].map(match => match[1]).sort()
    const enVars = [...en[key].matchAll(placeholder)].map(match => match[1]).sort()
    assert.deepEqual(enVars, zhVars, `placeholder mismatch for ${key}`)
    assert.equal(/[\u4e00-\u9fff]/.test(en[key]), false, `en.${key} should not contain Chinese`)
  }
  assert.equal(zh.nav, '本地模型')
  assert.equal(en.nav, 'Local models')
  assert.equal(zh['tab.installed'], '已安装')
  assert.equal(en['tab.add'], 'Add model')
  assert.equal(zh['installed.mode.light'], '轻聊')
  assert.equal(en['installed.mode.light'], 'Light')
  assert.equal(zh['installed.mode.standard'], '标准')
  assert.equal(en['installed.mode.standard'], 'Standard')
})

test('status and source key maps all resolve in both dictionaries', () => {
  const maps = [
    SOURCE_LABEL_KEYS, TAB_LABEL_KEYS, ORIGIN_LABEL_KEYS, MODE_LABEL_KEYS, MODEL_STATUS_KEYS, DOWNLOAD_STATUS_KEYS,
  ]
  for (const map of maps) {
    for (const value of Object.values(map)) {
      assert.ok(value in zh, `missing zh key ${value}`)
      assert.ok(value in en, `missing en key ${value}`)
    }
  }
  assert.deepEqual(Object.keys(SOURCE_LABEL_KEYS), ['curated', 'huggingface', 'modelscope'])
  assert.deepEqual(Object.keys(TAB_LABEL_KEYS), ['catalog', 'installed', 'add'])
  assert.deepEqual(Object.keys(ORIGIN_LABEL_KEYS), ['curated', 'huggingface', 'modelscope', 'url', 'local'])
  assert.deepEqual(Object.keys(MODE_LABEL_KEYS), ['light', 'standard'])
  assert.deepEqual(Object.keys(MODEL_STATUS_KEYS), ['unloaded', 'loading', 'loaded', 'sleeping', 'error', 'missing'])
  assert.deepEqual(Object.keys(DOWNLOAD_STATUS_KEYS), ['queued', 'downloading', 'verifying', 'paused', 'error', 'completed'])
})

test('every dotted literal used by the client is a dictionary key or a slot name', () => {
  const nonLocale = new Set(['settings.section', 'settings.section.icon'])
  for (const { name, text } of clientSources()) {
    if (name === 'locales.ts') continue
    for (const match of text.matchAll(/'([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+)'/g)) {
      const literal = match[1]
      if (nonLocale.has(literal)) continue
      assert.ok(literal in zh, `${name} references unknown locale key: ${literal}`)
    }
  }
})

// ── Styles: token discipline and responsive rules ────────────────────────

test('styles use only the 14 host theme tokens and no literal colors', () => {
  const tokens = [...STYLES.matchAll(/var\((--[a-z0-9-]+)\)/g)].map(match => match[1])
  assert.ok(tokens.length > 20, 'expected many token references')
  for (const token of tokens) assert.ok(ALLOWED_TOKENS.has(token), `non-theme token used: ${token}`)
  for (const needed of ['--dsw-alias-brand-primary', '--dsw-alias-label-primary', '--dsw-alias-bg-layer-1', '--dsw-alias-border-l1', '--dsw-alias-state-error-primary', '--dsw-alias-state-success-primary', '--dsw-alias-state-warn-primary']) {
    assert.ok(tokens.includes(needed), `expected token ${needed}`)
  }
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(STYLES), false, 'hex color literal in styles')
  assert.equal(/\brgba?\s*\(|\bhsla?\s*\(/.test(STYLES), false, 'rgb/hsl color literal in styles')
  assert.equal(
    /(?:^|[;{\s])(?:color|background(?:-color)?|border(?:-color)?)\s*:\s*(?:white|black|red|green|blue|gray|grey)\b/m.test(STYLES),
    false,
    'named color in styles',
  )
})

test('every CSS class is lm-prefixed and the page has 760/480/390 responsive rules', () => {
  const classes = [...STYLES.matchAll(/\.([A-Za-z][A-Za-z0-9_-]*)/g)].map(match => match[1])
  assert.ok(classes.length > 50)
  for (const name of classes) assert.ok(name.startsWith('lm-'), `class without lm- prefix: ${name}`)
  assert.ok(STYLES.includes('@media (max-width: 760px)'))
  assert.ok(STYLES.includes('@media (max-width: 480px)'))
  assert.ok(STYLES.includes('@media (max-width: 390px)'))
  assert.ok(STYLES.includes('@media (prefers-reduced-motion: reduce)'))
  assert.ok(STYLES.includes('grid-template-columns: repeat(2, minmax(0, 1fr))'))
  assert.ok(STYLES.includes('grid-template-columns: minmax(0, 1fr)'))
  assert.ok(STYLES.includes('overflow-wrap: anywhere'))
  assert.ok(STYLES.includes('overflow-x: auto'))
})

// ── Source conventions ───────────────────────────────────────────────────

test('client imports no host UI packages and never writes the DOM directly', () => {
  const sources = clientSources()
  assert.ok(sources.some(source => source.name === 'index.tsx'))
  for (const { name, text } of sources) {
    assert.equal(text.includes('@deepseek-ai/dsh-client-ui-primitives'), false, `${name} imports host primitives`)
    assert.equal(text.includes("from '@deepseek-ai/"), false, `${name} has a runtime DSH import`)
    for (const forbidden of ['document.createElement', 'innerHTML', 'appendChild', 'insertAdjacentHTML', 'outerHTML', 'document.write', 'querySelector']) {
      assert.equal(text.includes(forbidden), false, `${name} contains DOM write ${forbidden}`)
    }
  }
})

test('index.tsx registers the section and icon with returned disposers and a locale seat', () => {
  const text = readFileSync(path.join(CLIENT_DIR, 'index.tsx'), 'utf8')
  assert.ok(text.includes("ctx.effect(() => ctx.locale.register(NS, { zh, en })"))
  assert.ok(text.includes("ctx.slots.inject('settings.section'"))
  assert.ok(text.includes("ctx.slots.inject('settings.section.icon'"))
  assert.ok(text.includes("name: 'settings.section'"))
  assert.ok(text.includes("name: 'settings.section.icon'"))
  assert.ok(text.includes("id: 'local-models'"))
  assert.ok(text.includes('order: 15'))
  assert.ok(text.includes('locale: NS'))
  assert.ok(text.includes("label: () => t('nav')"))
  // Both inject callbacks must return the register handle so the slot owner
  // can dispose the registration when the declaration collapses.
  const returned = [...text.matchAll(/ctx\.slots\.inject\('[^']+', \(\) => \{\s*return ctx\.slots\.register\(/g)]
  assert.equal(returned.length, 2, 'both slot inject callbacks must return ctx.slots.register(...)')
})

test('api.ts targets every management route through the shared prefix', () => {
  const text = readFileSync(path.join(CLIENT_DIR, 'api.ts'), 'utf8')
  assert.ok(text.includes("from '../shared/constants'"))
  assert.ok(text.includes('API_PREFIX'))
  for (const route of ["'/state'", "'/search'", "'/detail'", "'/downloads'", "'/downloads/action'", "'/models/action'", "'/import'", "'/runtime'"]) {
    assert.ok(text.includes(route), `api.ts missing route ${route}`)
  }
  assert.ok(text.includes('class LmApiError extends Error'))
  assert.ok(text.includes('export function errorMessage'))
  assert.ok(text.includes('classifyApiResponse'))
})

test('polling, search debounce and accessibility hooks are wired in the page sources', () => {
  const page = readFileSync(path.join(CLIENT_DIR, 'LocalModelsPage.tsx'), 'utf8')
  const catalog = readFileSync(path.join(CLIENT_DIR, 'CatalogView.tsx'), 'utf8')
  const installed = readFileSync(path.join(CLIENT_DIR, 'InstalledView.tsx'), 'utf8')
  const add = readFileSync(path.join(CLIENT_DIR, 'AddView.tsx'), 'utf8')
  const all = page + catalog + installed + add
  assert.ok(pure.POLL_MS === 1200)
  assert.ok(pure.SEARCH_DEBOUNCE_MS > 0)
  assert.ok(page.includes('window.setInterval(tick, POLL_MS)'))
  assert.ok(page.includes('visibilitychange'))
  assert.ok(page.includes('new AbortController()'))
  assert.ok(page.includes("role=\"status\""))
  assert.ok(catalog.includes('new AbortController()'))
  assert.ok(catalog.includes('window.setTimeout'))
  assert.ok(catalog.includes('controller.abort()'))
  assert.ok(catalog.includes("role=\"search\""))
  assert.ok(catalog.includes('aria-pressed'))
  assert.ok(catalog.includes('QuantList'))
  assert.ok(installed.includes('role="progressbar"') === false) // ProgressBar lives in ui.tsx
  assert.ok(readFileSync(path.join(CLIENT_DIR, 'ui.tsx'), 'utf8').includes('role="progressbar"'))
  assert.ok(installed.includes('lm-confirm'))
  assert.ok(installed.includes('aria-pressed={model.mode === mode}'))
  assert.ok(add.includes('lm-import-path'))
  assert.ok(add.includes('lm-url-sha'))
  assert.ok(add.includes('lm-repo-id'))
  assert.ok(add.includes('noValidate'))
  assert.ok(all.includes('aria-busy'))
  assert.ok(all.includes('aria-invalid'))
  assert.ok(page.includes('SETTINGS_TAB_STORAGE_KEY'))
  assert.ok(page.includes('localStorage'))
})

test('catalog publisher filter is a compact select and the source hint explains online publishers', () => {
  const catalog = readFileSync(path.join(CLIENT_DIR, 'CatalogView.tsx'), 'utf8')
  assert.ok(catalog.includes('className="lm-select lm-vendorSelect"'))
  assert.ok(catalog.includes('<select'))
  assert.ok(catalog.includes('htmlFor="lm-vendor-filter"'))
  assert.equal(catalog.includes('lm-chipBtn'), false, 'the accumulated vendor chip wall must stay removed')
  assert.equal(catalog.includes('className="lm-chips"'), false, 'the accumulated vendor chip wall must stay removed')
  assert.ok(catalog.includes("t('catalog.source.hint.curated')"))
  assert.ok(catalog.includes("t('catalog.source.hint.live')"))
  // Fresh unfiltered searches replace the publisher list; switching source
  // clears the old choices so unrelated authors do not pile up.
  assert.ok(catalog.includes('vendor === null ? mergeVendors([], result.items) : mergeVendors(previous[source], result.items)'))
  assert.ok(catalog.includes('setVendors(previous => ({ ...previous, [next]: [] }))'))
  assert.equal(zh['catalog.vendor.label'], '发布者')
  assert.equal(en['catalog.vendor.label'], 'Publisher')
  assert.equal(zh['catalog.vendor.all'], '全部发布者')
  assert.equal(en['catalog.vendor.all'], 'All publishers')
  assert.ok(zh['catalog.source.hint.live'].includes('不一定是模型原厂'))
  assert.ok(en['catalog.source.hint.live'].includes('not necessarily the original model vendor'))
  assert.ok(STYLES.includes('.lm-select.lm-vendorSelect'))
  assert.equal(STYLES.includes('.lm-chipBtn'), false, 'chip styles are dead once the compact select is used')
})

test('vision copy is present and the old text-only limitation is gone', () => {
  assert.equal(zh['installed.visionBadge'], '视觉')
  assert.equal(en['installed.visionBadge'], 'Vision')
  assert.equal(zh['catalog.visionBadge'], '视觉')
  assert.equal(en['catalog.visionBadge'], 'Vision')
  assert.ok(zh['catalog.detail.visionLine'].includes('支持图片输入'))
  assert.ok(en['catalog.detail.visionLine'].includes('Accepts image input'))
  assert.ok(zh['catalog.detail.includesMmproj'].includes('视觉投影'))
  assert.ok(en['catalog.detail.includesMmproj'].toLowerCase().includes('vision projector'))
  assert.ok(zh['add.import.mmprojLabel'].includes('mmproj'))
  assert.ok(en['add.import.mmprojLabel'].includes('mmproj'))
  assert.ok(zh['add.import.mmprojHint'].includes('纯文字模型留空'))
  assert.ok(zh['add.import.mmprojHint'].includes('配套'))
  assert.ok(en['add.import.mmprojHint'].toLowerCase().includes('text-only'))
  assert.ok(zh['add.intro'].includes('mmproj') && zh['add.intro'].includes('视觉'))
  assert.ok(en['add.intro'].toLowerCase().includes('mmproj') && en['add.intro'].toLowerCase().includes('vision'))
  assert.ok(zh['add.intro'].includes('llama.cpp'), 'architecture caveat must stay')
  assert.ok(en['add.intro'].includes('llama.cpp'), 'architecture caveat must stay')
  assert.ok(zh['intro'].includes('视觉'))
  assert.ok(en['intro'].toLowerCase().includes('vision'))
  assert.ok(zh['add.url.desc'].includes('视觉模型需要配套 mmproj'))
  assert.ok(en['add.url.desc'].toLowerCase().includes('vision models need a paired mmproj'))
  assert.ok(zh['add.repo.desc'].includes('mmproj'))
  assert.ok(zh['catalog.detail.quantizationsHint'].includes('mmproj'))
  assert.ok(en['catalog.detail.quantizationsHint'].includes('mmproj'))

  const copy = [...Object.values(zh), ...Object.values(en)].join('\n')
  for (const stale of [
    '仅支持 GGUF 文字模型',
    '只支持 GGUF 文字模型',
    '不支持图片',
    '不支持视觉输入',
    '不支持视觉/图片输入',
    'no image input',
    'no image/vision input',
    'vision/image input',
    'text-only:',
  ]) {
    assert.equal(copy.includes(stale), false, `stale text-only copy must be gone: ${stale}`)
  }
})

test('vision badges are conditional and the mmproj import field feeds ImportRequest', () => {
  const installed = readFileSync(path.join(CLIENT_DIR, 'InstalledView.tsx'), 'utf8')
  const catalog = readFileSync(path.join(CLIENT_DIR, 'CatalogView.tsx'), 'utf8')
  const add = readFileSync(path.join(CLIENT_DIR, 'AddView.tsx'), 'utf8')
  const ui = readFileSync(path.join(CLIENT_DIR, 'ui.tsx'), 'utf8')

  // Installed cards: only vision models (modality list or an mmproj file) get the badge.
  assert.ok(installed.includes('isVisionInstalled(model)'))
  assert.ok(installed.includes('lm-badgeVision'))
  assert.ok(installed.includes("t('installed.visionBadge')"))
  assert.ok(installed.includes("t('installed.visionHint')"))
  assert.match(installed, /\{vision\s*\?\s*\(/)

  // Library cards and detail: conditional on the catalog modality list.
  assert.ok(catalog.includes('isVisionCatalog(item)'))
  assert.ok(catalog.includes('isVisionCatalog(model)'))
  assert.ok(catalog.includes('lm-badgeVision'))
  assert.ok(catalog.includes("t('catalog.visionBadge')"))
  assert.ok(catalog.includes("t('catalog.detail.visionLine')"))
  assert.match(catalog, /\{isVisionCatalog\(item\)\s*\?\s*\(/)
  assert.match(catalog, /\{vision\s*\?\s*\(/)

  // Quant rows: short mmproj hint; the displayed filename never picks the projector.
  assert.ok(ui.includes('variantHasMmproj(variant)'))
  assert.ok(ui.includes("t('catalog.detail.includesMmproj')"))
  assert.ok(ui.includes("t('catalog.detail.includesMmprojHint')"))
  assert.ok(ui.includes("file.role !== 'mmproj'"))
  assert.ok(ui.includes("variant.files.find(file => file.role !== 'mmproj')"))

  // Add model: optional mmproj field, .gguf validation, conditional request field.
  assert.ok(add.includes('id="lm-import-mmproj"'))
  assert.ok(add.includes("t('add.import.mmprojLabel')"))
  assert.ok(add.includes("t('add.import.mmprojHint')"))
  assert.ok(add.includes("'add.import.mmprojInvalid'"))
  assert.ok(add.includes("importMmproj"))
  assert.ok(add.includes('isGgufPath(mmprojRaw)'))
  assert.ok(add.includes('mmprojRaw.length > 0 ? { mmprojPath: mmprojRaw } : {}'))
  assert.ok(add.includes("setImportMmproj('')"))

  // Styles: one compact badge style and a wrapping detail line, using tokens only.
  assert.ok(STYLES.includes('.lm-badgeVision'))
  assert.ok(STYLES.includes('.lm-visionLine'))
  assert.ok(STYLES.includes('.lm-fieldHint'))

  // Contract fields this UI depends on.
  const contracts = readFileSync(path.join(ROOT, 'src', 'shared', 'contracts.ts'), 'utf8')
  assert.ok(contracts.includes('inputModalities?: ModelInputModality[]'))
  assert.ok(contracts.includes('mmprojPath?: string'))
  assert.ok(contracts.includes("role?: 'model' | 'mmproj'"))

  // No regression: the compact publisher select stays; no vendor chip wall returns.
  assert.ok(catalog.includes('className="lm-select lm-vendorSelect"'))
  assert.equal(catalog.includes('lm-chipBtn'), false)
  assert.equal(STYLES.includes('.lm-chipBtn'), false)
})

// ── Built bundle smoke test (only when `lib/client.js` exists) ────────────

const bundlePath = path.join(ROOT, 'lib', 'client.js')
const hasBundle = existsSync(bundlePath)

test('built client bundle is a module-loader factory with React as the only external', { skip: !hasBundle }, () => {
  const code = readFileSync(bundlePath, 'utf8')
  assert.ok(code.startsWith('window.__ModuleLoader__.load({id:`dsh-local-models`'))
  const requires = [...code.matchAll(/require\(["']([^"']+)["']\)/g)].map(match => match[1]).sort()
  assert.deepEqual([...new Set(requires)].sort(), ['react', 'react/jsx-runtime'])
  assert.equal(code.includes('@deepseek-ai/'), false, 'bundle must not require DSH client packages')
  for (const needle of ['settings.section', 'settings.section.icon', 'local-models', 'dsh-local-models/api', 'lm-root']) {
    assert.ok(code.includes(needle), `bundle missing ${needle}`)
  }
})

test('built client bundle registers through the module loader and returns disposers', { skip: !hasBundle }, () => {
  const code = readFileSync(bundlePath, 'utf8')
  let loaded = null
  const fakeWindow = { __ModuleLoader__: { load(entry) { loaded = entry } } }
  // eslint-disable-next-line no-new-func
  new Function('window', code)(fakeWindow)
  assert.ok(loaded !== null, 'bundle never called __ModuleLoader__.load')
  assert.equal(loaded.id, 'dsh-local-models')
  assert.equal(typeof loaded.factory, 'function')

  // React is the only external; top-level evaluation never calls a hook, so a
  // bare stub is enough to materialize the exports.
  const exports = loaded.factory(name => {
    assert.ok(name === 'react' || name === 'react/jsx-runtime', `unexpected require ${name}`)
    return {}
  })
  assert.equal(typeof exports.apply, 'function')
  assert.deepEqual(exports.inject, ['slots', 'locale'])
  assert.equal(exports.default.apply, exports.apply)
  assert.deepEqual(exports.default.inject, ['slots', 'locale'])

  const calls = { effects: [], locales: [], injects: [], registers: [] }
  const disposer = () => {}
  const ctx = {
    effect(fn, label) {
      calls.effects.push(label)
      fn()
    },
    locale: {
      register(ns, dictionaries) {
        calls.locales.push({ ns, dictionaries })
        return disposer
      },
      bind() {
        return key => `t:${key}`
      },
    },
    slots: {
      inject(key, callback) {
        calls.injects.push({ key, result: callback() })
      },
      register(options, component) {
        calls.registers.push({ options, component })
        return disposer
      },
    },
  }
  exports.apply(ctx)

  assert.deepEqual(calls.injects.map(item => item.key), ['settings.section', 'settings.section.icon'])
  assert.ok(calls.injects.every(item => item.result === disposer), 'inject callbacks must return the register disposer')
  assert.deepEqual(calls.effects, ['local-models: dictionaries'])
  assert.equal(calls.locales.length, 1)
  assert.equal(calls.locales[0].ns, 'local-models')
  assert.deepEqual(Object.keys(calls.locales[0].dictionaries), ['zh', 'en'])
  assert.equal(calls.registers.length, 2)

  const section = calls.registers.find(item => item.options.name === 'settings.section')
  const icon = calls.registers.find(item => item.options.name === 'settings.section.icon')
  assert.ok(section !== undefined && icon !== undefined)
  assert.equal(section.options.id, 'local-models')
  assert.equal(section.options.order, 15)
  assert.equal(section.options.locale, 'local-models')
  assert.equal(typeof section.options.label, 'function')
  assert.equal(section.options.label(), 't:nav')
  assert.equal(typeof section.component, 'function')
  assert.equal(icon.options.id, 'local-models')
  assert.equal(icon.options.order, 15)
  assert.equal(typeof icon.component, 'function')
})
