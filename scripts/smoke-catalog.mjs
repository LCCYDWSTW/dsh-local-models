#!/usr/bin/env node
/**
 * Manual live smoke test for the catalog + curated data (+ optional real
 * download). Unit tests use mocks; this script talks to the real hubs and is
 * intentionally NOT part of `npm test`.
 *
 * Run with tsx (it imports the TypeScript host modules):
 *   npx tsx scripts/smoke-catalog.mjs
 *   npx tsx scripts/smoke-catalog.mjs --skip-hf            # ModelScope only
 *   HF_ENDPOINT=https://hf-mirror.com npx tsx scripts/smoke-catalog.mjs
 *   npx tsx scripts/smoke-catalog.mjs --download-small --prefer=modelscope
 *
 * Checks:
 *   1. curated data offline: 8 entries, recommended quants, every file pinned.
 *   2. Hugging Face search + pinned-commit detail for the first curated repo
 *      (files/size/SHA-256 must equal the bundled data).
 *   3. ModelScope search + pinned-commit detail for the same repo.
 *   4. Range probe (16 bytes, must be 206 + "GGUF") for every curated source
 *      of that repo, following redirects manually without forwarding auth.
 *   5. --download-small: really download the smallest curated model through
 *      DownloadManager into a temp data dir, verify, install and clean up.
 */
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { CatalogService, CURATED_GENERATED_AT, curatedVariants } from '../src/host/catalog.ts'
import { DownloadManager } from '../src/host/downloads.ts'
import { resolveConfig } from '../src/host/config.ts'
import { ModelStore } from '../src/host/store.ts'
import { CURATED_ENTRIES } from '../src/host/curated-data.ts'

const args = process.argv.slice(2)
const hasFlag = name => args.includes(name)
const argValue = (name, fallback = '') => {
  const hit = args.find(item => item.startsWith(`${name}=`))
  if (hit) return hit.slice(name.length + 1)
  const idx = args.indexOf(name)
  if (idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1]
  return fallback
}
const skipHf = hasFlag('--skip-hf')
const skipMs = hasFlag('--skip-ms')
const downloadSmall = hasFlag('--download-small')
const prefer = argValue('--prefer', 'modelscope') === 'huggingface' ? 'huggingface' : 'modelscope'
const UA = 'dsh-local-models/1.0 smoke (+https://github.com/LCCYDWSTW/dsh-local-models)'
const failures = []
function fail(message) {
  failures.push(message)
  console.log(`  FAIL ${message}`)
}
function pass(message) {
  console.log(`  PASS ${message}`)
}
function mb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
function sameFiles(a, b) {
  if (a.length !== b.length) return false
  const left = [...a].sort((x, y) => x.path.localeCompare(y.path))
  const right = [...b].sort((x, y) => x.path.localeCompare(y.path))
  return left.every((file, i) => file.path === right[i].path && file.sizeBytes === right[i].sizeBytes && (file.sha256 ?? '') === (right[i].sha256 ?? ''))
}

async function probeRange(url, label) {
  try {
    let current = url
    for (let hop = 0; hop <= 4; hop += 1) {
      const response = await fetch(current, {
        headers: { Range: 'bytes=0-15', 'Accept-Encoding': 'identity', 'User-Agent': UA, Accept: 'application/octet-stream' },
        redirect: 'manual',
        signal: AbortSignal.timeout(25_000),
      })
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location')
        await response.body?.cancel().catch(() => undefined)
        if (!location) throw new Error('redirect without Location')
        current = new URL(location, current).toString()
        continue
      }
      const buf = Buffer.from(await response.arrayBuffer())
      const range = response.headers.get('content-range') ?? ''
      const magic = buf.subarray(0, 4).toString('ascii')
      const ok = response.status === 206 && /^bytes 0-15\/\d+/.test(range) && magic === 'GGUF'
      if (ok) pass(`${label}: 206 ${range}, magic=GGUF`)
      else fail(`${label}: status=${response.status} content-range="${range}" magic=${JSON.stringify(magic)}`)
      return ok
    }
    fail(`${label}: too many redirects`)
    return false
  } catch (error) {
    fail(`${label}: ${error?.message || error}`)
    return false
  }
}

async function main() {
  console.log(`dsh-local-models catalog smoke — ${new Date().toISOString()}`)
  console.log(`curated generated at: ${CURATED_GENERATED_AT}`)
  const hfEndpoint = process.env.HF_ENDPOINT || 'https://huggingface.co'
  const msEndpoint = process.env.MODELSCOPE_ENDPOINT || 'https://www.modelscope.cn'
  console.log(`Hugging Face endpoint: ${hfEndpoint}${skipHf ? ' (skipped)' : ''}`)
  console.log(`ModelScope endpoint:  ${msEndpoint}${skipMs ? ' (skipped)' : ''}\n`)

  // ---------------------------------------------------------------- offline
  console.log('1) Bundled curated data (offline)')
  console.log(`   entries: ${CURATED_ENTRIES.length}`)
  let small = null
  for (const entry of CURATED_ENTRIES) {
    const variants = curatedVariants(entry)
    const recommended = variants.find(variant => variant.recommended) ?? variants[0]
    const badFile = entry.files.find(file => !/^[0-9a-f]{64}$/.test(file.sha256 ?? '') || !(file.sizeBytes > 0))
    console.log(`   • ${entry.name.padEnd(28)} ${entry.vendor.padEnd(9)} rec=${recommended?.id ?? 'NONE'} ${recommended ? mb(recommended.sizeBytes) : ''} variants=${variants.length} license=${entry.license}`)
    if (!recommended) fail(`${entry.repoId}: no variant`)
    if (badFile) fail(`${entry.repoId}: file ${badFile.path} lacks size/SHA-256`)
    if (entry.sources.length !== 2) fail(`${entry.repoId}: expected both HF and ModelScope sources`)
    if (recommended && recommended.sizeBytes <= 1024 * 1024 * 1024 && (small === null || recommended.sizeBytes < small.recommended.sizeBytes)) {
      small = { entry, recommended }
    }
  }
  if (CURATED_ENTRIES.length >= 6 && CURATED_ENTRIES.length <= 10) pass(`curated count ${CURATED_ENTRIES.length} (6–10)`)
  else fail(`curated count ${CURATED_ENTRIES.length} outside 6–10`)
  if (small) pass(`small curated model: ${small.entry.name} · ${small.recommended.id} = ${mb(small.recommended.sizeBytes)} (<= 1 GB)`)
  else fail('no curated recommended variant <= 1 GB')

  const reader = new CatalogService({ tokens: {}, preferSource: 'huggingface', timeoutMs: 20_000, retries: 1 })
  const first = CURATED_ENTRIES.find(entry => entry.id === 'qwen3-8b') ?? CURATED_ENTRIES[0]
  const firstVariants = curatedVariants(first)
  const firstRecommended = firstVariants.find(variant => variant.recommended) ?? firstVariants[0]
  const pinnedFiles = firstRecommended.files

  // -------------------------------------------------------------- HF live
  if (!skipHf) {
    console.log('\n2) Hugging Face live')
    try {
      const found = await reader.search({ source: 'huggingface', query: 'qwen', limit: 3 })
      if (found.items.length > 0 && found.items.every(item => item.source === 'huggingface' && item.gated === false)) {
        pass(`search qwen → ${found.items.length} items: ${found.items.map(item => item.repoId).join(', ')}`)
      } else {
        fail(`search qwen returned unexpected items: ${JSON.stringify(found.items.map(item => item.repoId))}`)
      }
    } catch (error) {
      fail(`search: ${error.message}`)
    }
    try {
      const pinned = first.sources.find(source => source.source === 'huggingface')
      const detail = await reader.detail({ source: 'huggingface', repoId: first.repoId, revision: pinned.revision })
      const variant = detail.variants.find(item => item.id === firstRecommended.id)
      if (detail.revision === pinned.revision && variant && sameFiles(variant.files, pinnedFiles)) {
        pass(`pinned HF detail ${first.repoId}@${pinned.revision.slice(0, 8)}: ${detail.variants.length} variants, ${firstRecommended.id} files/sizes/SHA-256 match bundled data`)
      } else {
        fail(`pinned HF detail mismatch for ${first.repoId}@${pinned.revision}: revision=${detail.revision} variant=${Boolean(variant)}`)
      }
    } catch (error) {
      fail(`pinned detail: ${error.message}`)
    }
  }

  // -------------------------------------------------------------- MS live
  if (!skipMs) {
    console.log('\n3) ModelScope live')
    try {
      const found = await reader.search({ source: 'modelscope', query: 'qwen', limit: 3 })
      if (found.items.length > 0 && found.items.every(item => item.source === 'modelscope' && item.gated === false)) {
        pass(`search qwen → ${found.items.length} items: ${found.items.map(item => item.repoId).join(', ')}`)
      } else {
        fail(`search qwen returned unexpected items: ${JSON.stringify(found.items.map(item => item.repoId))}`)
      }
    } catch (error) {
      fail(`search: ${error.message}`)
    }
    try {
      const pinned = first.sources.find(source => source.source === 'modelscope')
      const detail = await reader.detail({ source: 'modelscope', repoId: first.repoId, revision: pinned.revision })
      const variant = detail.variants.find(item => item.id === firstRecommended.id)
      if (detail.revision === pinned.revision && variant && sameFiles(variant.files, pinnedFiles)) {
        pass(`pinned MS detail ${first.repoId}@${pinned.revision.slice(0, 8)}: ${detail.variants.length} variants, ${firstRecommended.id} files/sizes/SHA-256 match bundled data`)
      } else {
        fail(`pinned MS detail mismatch for ${first.repoId}@${pinned.revision}: revision=${detail.revision} variant=${Boolean(variant)}`)
      }
    } catch (error) {
      fail(`pinned detail: ${error.message}`)
    }
  }

  // ----------------------------------------------------- Range probe both
  if (!skipHf || !skipMs) {
    console.log('\n4) Download endpoint Range probe (16 bytes, expect 206 + GGUF)')
    try {
      const plan = await reader.downloadPlan({ source: 'curated', repoId: first.repoId, quant: firstRecommended.id })
      for (let index = 0; index < plan.sources.length; index += 1) {
        const ref = plan.sources[index]
        if ((ref.source === 'huggingface' && skipHf) || (ref.source === 'modelscope' && skipMs)) continue
        const request = reader.resolveFileRequest(plan, plan.files[0], index)
        await probeRange(request.url, `${ref.source} ${path.basename(plan.files[0].path)}`)
      }
    } catch (error) {
      fail(`plan/range probe: ${error.message}`)
    }
  }

  // ------------------------------------------------- optional real download
  if (downloadSmall && small) {
    console.log(`\n5) Real download of smallest curated model: ${small.entry.name} · ${small.recommended.id} (${mb(small.recommended.sizeBytes)}), prefer=${prefer}`)
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'dsh-local-models-smoke-'))
    let manager
    try {
      const store = new ModelStore({ dataDir, defaultContextWindow: 8192, defaultMaxTokens: 1024, defaultMode: 'light' })
      await store.load()
      const config = resolveConfig({ dataDir })
      const catalog = new CatalogService({ tokens: {}, preferSource: prefer, timeoutMs: 20_000, retries: 1 })
      let changes = 0
      manager = new DownloadManager({ store, catalog, config, onModelsChanged: () => { changes += 1 } })
      await manager.init()
      const task = await manager.enqueue({ kind: 'repo', source: 'curated', repoId: small.entry.repoId, quant: small.recommended.id })
      console.log(`   task ${task.id} → modelId ${task.modelId}, total ${mb(task.totalBytes)}`)
      const startedAt = Date.now()
      let lastPrint = 0
      for (;;) {
        const current = manager.get(task.id)
        if (current === undefined) throw new Error('task disappeared')
        const elapsed = Date.now() - startedAt
        if (elapsed - lastPrint >= 1500 || current.status === 'completed' || current.status === 'error') {
          lastPrint = elapsed
          const pct = current.totalBytes > 0 ? ((current.downloadedBytes / current.totalBytes) * 100).toFixed(1) : '?'
          console.log(`   [${current.status}] ${pct}% ${mb(current.downloadedBytes)}/${mb(current.totalBytes)}${current.bytesPerSecond ? ` @ ${mb(current.bytesPerSecond)}/s` : ''}${current.phase ? ` (${current.phase})` : ''}${current.error ? ` — ${current.error}` : ''}`)
        }
        if (current.status === 'completed' || current.status === 'error' || current.status === 'paused') break
        await new Promise(resolve => setTimeout(resolve, 250))
      }
      await manager.waitForIdle(30_000)
      const done = manager.get(task.id)
      if (done?.status === 'completed') {
        const installed = store.get(task.modelId)
        if (installed && installed.verified && installed.files.length === small.recommended.files.length) {
          let bytesOk = true
          for (const file of installed.files) {
            const onDisk = await stat(file.path)
            if (onDisk.size !== file.sizeBytes) bytesOk = false
            const digest = createHash('sha256').update(await readFile(file.path)).digest('hex')
            if (digest !== file.sha256) bytesOk = false
          }
          if (bytesOk && changes === 1) pass(`downloaded, verified (size + SHA-256), installed as ${installed.id} in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`)
          else fail(`installed but on-disk verification failed or callback count=${changes}`)
        } else {
          fail(`task completed but install record missing/unverified: ${JSON.stringify({ has: Boolean(installed), verified: installed?.verified })}`)
        }
      } else {
        fail(`download did not complete: status=${done?.status} error=${done?.error ?? ''}`)
      }
    } catch (error) {
      fail(`real download: ${error.message}`)
    } finally {
      if (manager) await manager.dispose().catch(() => undefined)
      if (!hasFlag('--keep-download')) await rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
      else console.log(`   kept dataDir: ${dataDir}`)
    }
  } else if (downloadSmall) {
    console.log('\n5) --download-small skipped: no curated recommended variant <= 1 GB')
  }

  console.log('')
  if (failures.length === 0) {
    console.log('SMOKE OK — all checked sections passed.')
  } else {
    console.log(`SMOKE FAILED — ${failures.length} failure(s):`)
    for (const failure of failures) console.log(`  - ${failure}`)
    process.exitCode = 1
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
