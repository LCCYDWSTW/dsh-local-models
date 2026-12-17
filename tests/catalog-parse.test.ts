/**
 * Pure catalog helpers: quant parsing/grouping, URL builders, response
 * mappers and sanity checks on the generated curated data. No network.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  extractQuantToken,
  formatParamCount,
  groupQuantVariants,
  guessParams,
  displayModelName,
  isAuxiliaryGgufPath,
  parseGgufPath,
  pickRecommendedVariant,
} from '../src/host/catalog/quant.js'
import {
  buildHfSearchUrl,
  hfFilesFromTree,
  hfLicenseOf,
  hfResolveUrl,
  mapHfSearchItem,
} from '../src/host/catalog/hf.js'
import type { HfModelRaw, HfTreeEntry } from '../src/host/catalog/hf.js'
import {
  buildMsSearchUrl,
  mapMsSearchItem,
  msFilesFromListing,
  msLicenseOf,
  msRepoFileUrl,
} from '../src/host/catalog/ms.js'
import type { MsLegacyFile, MsSearchItemRaw } from '../src/host/catalog/ms.js'
import { isSafeRelativePath, normalizeRelativePath } from '../src/host/catalog/paths.js'
import { CURATED_ENTRIES, CURATED_GENERATED_AT } from '../src/host/curated-data.js'
import { curatedDetail, curatedVariants, findCuratedEntry } from '../src/host/catalog/curated.js'
import type { CatalogFile } from '../src/shared/contracts.js'

const SHA_A = 'a'.repeat(64)
const SHA_B = 'b'.repeat(64)
const SHA_C = 'c'.repeat(64)
const SHA_D = 'd'.repeat(64)

test('parseGgufPath: quant labels, directories, shards and skips', () => {
  assert.deepEqual(
    { quant: parseGgufPath('Qwen3-8B-Q4_K_M.gguf')?.quant, dir: parseGgufPath('Qwen3-8B-Q4_K_M.gguf')?.directory },
    { quant: 'Q4_K_M', dir: '' },
  )
  const shard = parseGgufPath('Q4_K_M/Qwen3-8B-Q4_K_M-00001-of-00003.gguf')
  assert.equal(shard?.quant, 'Q4_K_M')
  assert.equal(shard?.directory, 'Q4_K_M')
  assert.equal(shard?.shardIndex, 1)
  assert.equal(shard?.shardTotal, 3)
  assert.equal(shard?.baseStem, 'Qwen3-8B-Q4_K_M')

  assert.equal(parseGgufPath('UD-Q4_K_XL/Qwen3-8B-UD-Q4_K_XL.gguf')?.quant, 'UD-Q4_K_XL')
  assert.equal(parseGgufPath('gemma-3-1b-it-IQ4_XS.gguf')?.quant, 'IQ4_XS')
  assert.equal(parseGgufPath('model-Q8_0.gguf')?.quant, 'Q8_0')
  assert.equal(parseGgufPath('Qwen3-8B-F16.gguf')?.quant, 'F16')
  assert.equal(parseGgufPath('gpt-oss-20b-MXFP4_MOE.gguf')?.quant, 'MXFP4_MOE')
  assert.equal(parseGgufPath('UD-IQ1_S/model-00002-of-00002.gguf')?.quant, 'UD-IQ1_S')

  // Directory-only quant label (file name has no quant token).
  assert.equal(parseGgufPath('Q8_0/model.gguf')?.quant, 'Q8_0')
  assert.equal(parseGgufPath('UD-Q4_K_XL/weights.gguf')?.quant, 'UD-Q4_K_XL')

  // Not standalone models / not GGUF / unlabelled.
  assert.equal(parseGgufPath('mmproj-F16.gguf'), undefined)
  assert.equal(parseGgufPath('projector-mmproj-BF16.gguf'), undefined)
  assert.equal(parseGgufPath('MTP/mtp-Qwen4-35B-A3B-Q4_K.gguf'), undefined)
  assert.equal(parseGgufPath('MTP/dflash-Qwen4-35B-A3B-Q4_K_M.gguf'), undefined)
  assert.equal(parseGgufPath('README.md'), undefined)
  assert.equal(parseGgufPath('model.gguf'), undefined)
  assert.equal(parseGgufPath('tokenizer.json'), undefined)
  assert.equal(isAuxiliaryGgufPath('mmproj-F16.gguf'), true)
  assert.equal(isAuxiliaryGgufPath('Qwen3-8B-Q4_K_M.gguf'), false)
})

test('extractQuantToken picks the right-most token and ignores model names', () => {
  assert.equal(extractQuantToken('Qwen3-8B-Q4_K_M'), 'Q4_K_M')
  assert.equal(extractQuantToken('Qwen2.5-0.5B-Instruct-Q8_0'), 'Q8_0')
  assert.equal(extractQuantToken('Qwen3-30B-A3B-UD-Q4_K_XL'), 'UD-Q4_K_XL')
  assert.equal(extractQuantToken('Qwen3.8-Flash-Next-UD-Q5_K_XL'), 'UD-Q5_K_XL')
  assert.equal(extractQuantToken('gemma-3-1b-it-IQ4_XS'), 'IQ4_XS')
  assert.equal(extractQuantToken('Qwen3-8B-Instruct'), undefined)
  assert.equal(extractQuantToken('gemma-3-1b-it'), undefined)
  assert.equal(extractQuantToken('gpt-oss-20b'), undefined)
})

test('groupQuantVariants: split shards grouped, incomplete sets dropped, auxiliaries skipped', () => {
  const files: CatalogFile[] = [
    { path: 'Q4_K_M/Model-Q4_K_M-00001-of-00002.gguf', sizeBytes: 100, sha256: SHA_A },
    { path: 'Q4_K_M/Model-Q4_K_M-00002-of-00002.gguf', sizeBytes: 50, sha256: SHA_B },
    { path: 'Q8_0/Model-Q8_0.gguf', sizeBytes: 200, sha256: SHA_C },
    { path: 'Q5_K_M/Model-Q5_K_M-00001-of-00002.gguf', sizeBytes: 90, sha256: SHA_D },
    { path: 'mmproj-F16.gguf', sizeBytes: 10, sha256: SHA_A },
    { path: 'MTP/mtp-Model-Q4_K_M.gguf', sizeBytes: 10, sha256: SHA_B },
    { path: 'README.md', sizeBytes: 5 },
  ]
  const variants = groupQuantVariants(files)
  assert.deepEqual(variants.map(v => v.id), ['Q4_K_M', 'Q8_0'])
  const q4 = variants[0]!
  assert.equal(q4.recommended, true)
  assert.equal(q4.sizeBytes, 150)
  assert.deepEqual(q4.files.map(f => f.path), [
    'Q4_K_M/Model-Q4_K_M-00001-of-00002.gguf',
    'Q4_K_M/Model-Q4_K_M-00002-of-00002.gguf',
  ])
  assert.match(q4.note ?? '', /2 个分片/)
  assert.equal(pickRecommendedVariant(variants)?.id, 'Q4_K_M')
  assert.equal(variants[1]!.recommended, undefined)
  assert.equal(variants.some(v => v.id === 'Q5_K_M'), false)
})

test('groupQuantVariants: duplicate quant labels get unique ids; missing sha is flagged', () => {
  const variants = groupQuantVariants([
    { path: 'set1/model-Q4_K_M.gguf', sizeBytes: 100, sha256: SHA_A },
    { path: 'set2/model-Q4_K_M.gguf', sizeBytes: 120, sha256: SHA_B },
    { path: 'Q8_0/model-Q8_0.gguf', sizeBytes: 200 },
  ])
  const q4 = variants.filter(v => v.id.startsWith('Q4_K_M@'))
  assert.equal(q4.length, 2)
  assert.notEqual(q4[0]!.id, q4[1]!.id)
  assert.equal(variants[0]!.recommended, true)
  assert.equal(variants.length, 3)
  const q8 = variants.find(v => v.id === 'Q8_0')!
  assert.match(q8.note ?? '', /SHA-256/)
})

test('groupQuantVariants: rejects empty input / invalid sizes', () => {
  assert.deepEqual(groupQuantVariants([]), [])
  assert.deepEqual(groupQuantVariants([{ path: 'Q4_K_M/m.gguf', sizeBytes: 0, sha256: SHA_A }]), [])
})

test('guessParams / displayModelName / formatParamCount', () => {
  assert.equal(guessParams('Qwen/Qwen3-8B-GGUF'), '8B')
  assert.equal(guessParams('Qwen2.5-0.5B-Instruct'), '0.5B')
  assert.equal(guessParams('DeepSeek-R1-Distill-Qwen-7B'), '7B')
  assert.equal(guessParams('Llama-3.1-8B-Instruct'), '8B')
  assert.equal(guessParams('gemma-3-1b-it'), '1B')
  assert.equal(guessParams('gpt-oss-20b'), '20B')
  assert.equal(guessParams('Qwen3-30B-A3B'), '30B')
  assert.equal(guessParams('no-params-here'), undefined)
  assert.equal(displayModelName('Qwen/Qwen3-8B-GGUF'), 'Qwen3-8B')
  assert.equal(displayModelName('unsloth/gemma-3-1b-it-GGUF'), 'gemma-3-1b-it')
  assert.equal(displayModelName('bartowski/Phi-4-mini-instruct-GGUF'), 'Phi-4-mini-instruct')
  assert.equal(formatParamCount(56_376_690_560), '56.4B')
  assert.equal(formatParamCount(500_000_000), '500M')
  assert.equal(formatParamCount(0), undefined)
  assert.equal(formatParamCount('x'), undefined)
})

test('HF URL builders and search mapping', () => {
  const url = new URL(buildHfSearchUrl('https://huggingface.co', { query: 'qwen 3', vendor: 'Qwen', fetchLimit: 24 }))
  assert.equal(url.origin + url.pathname, 'https://huggingface.co/api/models')
  assert.equal(url.searchParams.get('search'), 'qwen 3')
  assert.equal(url.searchParams.get('author'), 'Qwen')
  assert.deepEqual(url.searchParams.getAll('filter'), ['gguf', 'text-generation'])
  assert.equal(url.searchParams.get('sort'), 'downloads')
  assert.equal(url.searchParams.get('direction'), '-1')
  assert.equal(url.searchParams.get('limit'), '24')
  for (const key of ['cardData', 'gguf', 'downloadsAllTime', 'pipeline_tag', 'sha']) {
    assert.ok(url.searchParams.getAll('expand').includes(key), `expand ${key}`)
  }
  assert.equal(
    hfResolveUrl('https://huggingface.co', 'Qwen/Qwen3-8B-GGUF', 'a'.repeat(40), 'Q4_K_M/Qwen3 8B.gguf'),
    `https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/${'a'.repeat(40)}/Q4_K_M/Qwen3%208B.gguf`,
  )
})

test('mapHfSearchItem filters gated/private/non-text and maps metadata', () => {
  const raw: HfModelRaw = {
    id: 'Qwen/Qwen3-8B-GGUF',
    author: 'Qwen',
    likes: 12,
    downloads: 345,
    pipeline_tag: 'text-generation',
    gated: false,
    sha: 'a'.repeat(40),
    lastModified: '2026-01-02T03:04:05Z',
    tags: ['gguf', 'text-generation', 'license:apache-2.0'],
    gguf: { total: 1000, totalFileSize: 2000, architecture: 'qwen3' },
    cardData: { license: 'apache-2.0', short_description: 'A helpful model', base_model: ['Qwen/Qwen3-8B'] },
  }
  const mapped = mapHfSearchItem(raw, 'https://hf.example')
  assert.ok(mapped)
  assert.equal(mapped.source, 'huggingface')
  assert.equal(mapped.repoId, 'Qwen/Qwen3-8B-GGUF')
  assert.equal(mapped.name, 'Qwen3-8B')
  assert.equal(mapped.vendor, 'Qwen')
  assert.equal(mapped.family, 'Qwen3-8B')
  assert.equal(mapped.description, 'A helpful model')
  assert.equal(mapped.license, 'apache-2.0')
  assert.equal(mapped.licenseUrl, 'https://hf.example/Qwen/Qwen3-8B-GGUF')
  assert.equal(mapped.gated, false)
  assert.equal(mapped.params, '8B')
  assert.equal(mapped.sizeBytes, 2000)
  assert.equal(mapped.downloads, 345)
  assert.equal(mapped.likes, 12)
  assert.equal(mapped.revision, 'a'.repeat(40))
  assert.equal(mapped.curated, false)

  assert.equal(mapHfSearchItem({ ...raw, gated: 'manual' }), undefined)
  assert.equal(mapHfSearchItem({ ...raw, gated: 'auto' }), undefined)
  assert.equal(mapHfSearchItem({ ...raw, private: true }), undefined)
  assert.equal(mapHfSearchItem({ ...raw, pipeline_tag: 'automatic-speech-recognition' }), undefined)
  assert.equal(mapHfSearchItem({ ...raw, pipeline_tag: 'image-text-to-text' }), undefined)
  assert.equal(mapHfSearchItem({ ...raw, pipeline_tag: undefined, tags: ['gguf'] }), undefined)
  // No pipeline tag but a text-generation tag is accepted.
  assert.equal(mapHfSearchItem({ ...raw, pipeline_tag: undefined, tags: ['gguf', 'text-generation'] })?.id, undefined)
  assert.equal(mapHfSearchItem({ ...raw, pipeline_tag: undefined, tags: ['gguf', 'text-generation'] })?.repoId, 'Qwen/Qwen3-8B-GGUF')
  // License fallback from tags.
  assert.equal(hfLicenseOf({ ...raw, cardData: {}, tags: ['license:mit'] }), 'mit')
})

test('hfFilesFromTree extracts LFS sha256 and skips non-files', () => {
  const entries: HfTreeEntry[] = [
    { type: 'directory', path: 'Q4_K_M', size: 0 },
    { type: 'file', path: 'Q8_0/model-Q8_0.gguf', size: 300, lfs: { oid: SHA_C } },
    { type: 'file', path: 'Q4_K_M/model-Q4_K_M.gguf', size: 100, lfs: { oid: SHA_A.toUpperCase() } },
    { type: 'file', path: 'Q4_K_M/small.gguf', size: 50, oid: 'b'.repeat(40) },
    { type: 'file', path: 'README.md', size: 10 },
    { type: 'file', path: 'zero.gguf', size: 0 },
  ]
  const files = hfFilesFromTree(entries)
  assert.deepEqual(files.map(f => f.path), ['Q4_K_M/model-Q4_K_M.gguf', 'Q4_K_M/small.gguf', 'Q8_0/model-Q8_0.gguf'])
  assert.equal(files[0]!.sha256, SHA_A)
  assert.equal(files[1]!.sha256, undefined)
  assert.equal(files[2]!.sizeBytes, 300)
})

test('ModelScope URL builders and search/detail mapping', () => {
  const searchUrl = new URL(buildMsSearchUrl('https://www.modelscope.cn', { query: 'qwen', vendor: 'Qwen', page: 2, limit: 20 }))
  assert.equal(searchUrl.origin + searchUrl.pathname, 'https://www.modelscope.cn/openapi/v1/models')
  assert.equal(searchUrl.searchParams.get('search'), 'qwen')
  assert.equal(searchUrl.searchParams.get('owner'), 'Qwen')
  assert.equal(searchUrl.searchParams.get('page_number'), '2')
  assert.equal(searchUrl.searchParams.get('page_size'), '20')
  assert.equal(searchUrl.searchParams.get('sort'), 'downloads')
  assert.deepEqual(searchUrl.searchParams.getAll('filter.library'), ['gguf'])
  assert.deepEqual(searchUrl.searchParams.getAll('filter.task'), ['text-generation'])
  assert.equal(
    msRepoFileUrl('https://www.modelscope.cn', 'Qwen/Qwen3-8B-GGUF', 'a'.repeat(40), 'Q4_K_M/model 1.gguf'),
    `https://www.modelscope.cn/api/v1/models/Qwen/Qwen3-8B-GGUF/repo?Revision=${'a'.repeat(40)}&FilePath=Q4_K_M%2Fmodel+1.gguf`,
  )

  const raw: MsSearchItemRaw = {
    id: 'Qwen/Qwen3-8B-GGUF',
    display_name: 'Qwen3-8B-GGUF',
    downloads: 10,
    likes: 2,
    license: 'apache-2.0',
    tasks: ['text-generation'],
    file_size: 4096,
    params: 8_190_000_000,
    tags: ['gguf', 'license:apache-2.0'],
    last_modified: '2026-02-03T04:05:06Z',
    gated: false,
    private: false,
  }
  const mapped = mapMsSearchItem(raw, 'https://www.modelscope.cn')
  assert.ok(mapped)
  assert.equal(mapped.source, 'modelscope')
  assert.equal(mapped.name, 'Qwen3-8B')
  assert.equal(mapped.vendor, 'Qwen')
  assert.equal(mapped.license, 'apache-2.0')
  assert.equal(mapped.params, '8.2B')
  assert.equal(mapped.sizeBytes, 4096)
  assert.equal(mapped.licenseUrl, 'https://www.modelscope.cn/models/Qwen/Qwen3-8B-GGUF')
  assert.equal(mapMsSearchItem({ ...raw, gated: true }), undefined)
  assert.equal(mapMsSearchItem({ ...raw, private: true }), undefined)
  assert.equal(mapMsSearchItem({ ...raw, tasks: ['image-text-to-text'] }), undefined)
  assert.equal(mapMsSearchItem({ ...raw, tasks: undefined })?.repoId, 'Qwen/Qwen3-8B-GGUF')
  assert.equal(msLicenseOf({ tags: ['license:mit'] }), 'mit')
})

test('msFilesFromListing keeps blobs with SHA-256 and skips trees/non-GGUF', () => {
  const raw: MsLegacyFile[] = [
    { Path: 'Q4_K_M', Type: 'tree', Size: 0 },
    { Path: 'Q4_K_M/model-00001-of-00002.gguf', Type: 'blob', Size: 100, Sha256: SHA_A.toUpperCase(), IsLFS: true },
    { Path: 'Q4_K_M/model-00002-of-00002.gguf', Type: 'blob', Size: 200, IsLFS: false },
    { Path: 'README.md', Type: 'blob', Size: 10 },
    { Path: 'bad.gguf', Type: 'blob', Size: 0 },
  ]
  const files = msFilesFromListing(raw)
  assert.deepEqual(files.map(f => f.path), ['Q4_K_M/model-00001-of-00002.gguf', 'Q4_K_M/model-00002-of-00002.gguf'])
  assert.equal(files[0]!.sha256, SHA_A)
  assert.equal(files[1]!.sha256, undefined)
})

test('repository paths are validated against traversal', () => {
  assert.equal(isSafeRelativePath('Q4_K_M/model.gguf'), true)
  assert.equal(isSafeRelativePath('a\\b.gguf'), true)
  assert.equal(normalizeRelativePath('a\\b.gguf'), 'a/b.gguf')
  for (const bad of ['', '/etc/passwd', '../evil.gguf', 'a/../../evil.gguf', 'a//b.gguf', 'a/./b.gguf', 'C:\\evil.gguf', 'a\0b.gguf']) {
    assert.equal(isSafeRelativePath(bad), false, bad)
  }
  assert.throws(() => normalizeRelativePath('../evil.gguf'))
})

test('generated curated data is real, pinned, dual-source and covers the promised vendors', () => {
  assert.ok(CURATED_GENERATED_AT.length > 10)
  assert.equal(Number.isNaN(Date.parse(CURATED_GENERATED_AT)), false)
  assert.ok(CURATED_ENTRIES.length >= 6 && CURATED_ENTRIES.length <= 10, `count=${CURATED_ENTRIES.length}`)
  const vendors = new Set(CURATED_ENTRIES.map(entry => entry.vendor))
  for (const vendor of ['Qwen', 'DeepSeek', 'Meta', 'Google', 'Mistral', 'Microsoft', 'OpenAI']) {
    assert.ok(vendors.has(vendor), `vendor ${vendor}`)
  }
  let hasSmallRecommended = false
  for (const entry of CURATED_ENTRIES) {
    assert.match(entry.repoId, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
    assert.equal(entry.sources.length, 2, entry.repoId)
    assert.deepEqual(entry.sources.map(s => s.source), ['huggingface', 'modelscope'])
    for (const source of entry.sources) {
      assert.match(source.revision, /^[0-9a-f]{40}$/, `${entry.repoId} ${source.source}`)
      assert.equal(source.repoId, entry.repoId)
      assert.match(source.pageUrl, /^https:\/\//)
    }
    assert.ok(entry.license.length > 0)
    assert.ok(entry.files.length > 0)
    for (const file of entry.files) {
      assert.ok(file.path.toLowerCase().endsWith('.gguf'), file.path)
      assert.match(file.sha256 ?? '', /^[0-9a-f]{64}$/, `${entry.repoId} ${file.path}`)
      assert.ok(file.sizeBytes > 0)
    }
    const variants = curatedVariants(entry)
    assert.ok(variants.length > 0, `${entry.repoId} variants`)
    const recommended = pickRecommendedVariant(variants)
    assert.ok(recommended?.recommended, `${entry.repoId} recommended`)
    assert.equal(recommended.id, 'Q4_K_M', `${entry.repoId} should recommend a 4-bit K quant`)
    // Declared shard counts must match the files actually pinned.
    for (const variant of variants) {
      for (const file of variant.files) {
        const match = /-(\d{5})-of-(\d{5})\.gguf$/i.exec(file.path)
        if (match) assert.equal(variant.files.length, Number(match[2]), `${entry.repoId} ${variant.id}`)
      }
    }
    if (recommended.sizeBytes <= 1024 * 1024 * 1024) hasSmallRecommended = true
    const detail = curatedDetail(entry)
    assert.equal(detail.model.source, 'curated')
    assert.equal(detail.model.curated, true)
    assert.equal(detail.revision, entry.revision)
    assert.equal(detail.variants.find(v => v.recommended)?.id, 'Q4_K_M')
    assert.equal(detail.variants[0]!.recommended, true)
    assert.equal(findCuratedEntry(entry.repoId)?.id, entry.id)
    assert.equal(findCuratedEntry(entry.id)?.repoId, entry.repoId)
  }
  assert.ok(hasSmallRecommended, 'at least one curated model must be <= 1 GB at its recommended quant')
  assert.equal(findCuratedEntry('no/such-curated-model'), undefined)
})
