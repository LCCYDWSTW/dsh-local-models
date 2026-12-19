/**
 * Pure catalog helpers: quant grouping + mmproj projector pairing, modality
 * helpers, URL builders, HF / ModelScope mappers and sanity checks on the
 * generated curated data. No network.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  chooseProjectorForVariant,
  extractQuantToken,
  formatParamCount,
  groupQuantVariants,
  guessParams,
  displayModelName,
  inputModalitiesForVariants,
  isAuxiliaryGgufPath,
  isProjectorGgufPath,
  parseGgufPath,
  parseProjectorPath,
  pickRecommendedVariant,
  PROJECTOR_QUANT_PREFERENCE,
  variantHasProjector,
  variantsHaveProjector,
} from '../src/host/catalog/quant.js'
import {
  buildHfSearchUrl,
  hasHfGgufEvidence,
  hfFilesFromTree,
  hfLicenseOf,
  hfModelFromDetail,
  hfResolveUrl,
  mapHfSearchItem,
} from '../src/host/catalog/hf.js'
import type { HfModelRaw, HfTreeEntry } from '../src/host/catalog/hf.js'
import {
  buildMsSearchUrl,
  hasMsGgufEvidence,
  mapMsSearchItem,
  msFilesFromListing,
  msLicenseOf,
  msModelFromDetail,
  msRepoFileUrl,
} from '../src/host/catalog/ms.js'
import type { MsLegacyFile, MsSearchItemRaw } from '../src/host/catalog/ms.js'
import { isSafeRelativePath, normalizeRelativePath } from '../src/host/catalog/paths.js'
import { CURATED_ENTRIES, CURATED_GENERATED_AT } from '../src/host/curated-data.js'
import { curatedDetail, curatedModel, curatedVariants, findCuratedEntry } from '../src/host/catalog/curated.js'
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

  // Projectors / MTP / dflash are never parsed as model quant groups.
  assert.equal(parseGgufPath('mmproj-F16.gguf'), undefined)
  assert.equal(parseGgufPath('mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf'), undefined)
  assert.equal(parseGgufPath('projector-mmproj-BF16.gguf'), undefined)
  assert.equal(parseGgufPath('MTP/mtp-Qwen4-35B-A3B-Q4_K.gguf'), undefined)
  assert.equal(parseGgufPath('MTP/dflash-Qwen4-35B-A3B-Q4_K_M.gguf'), undefined)
  assert.equal(parseGgufPath('README.md'), undefined)
  assert.equal(parseGgufPath('model.gguf'), undefined)
  assert.equal(parseGgufPath('tokenizer.json'), undefined)
  assert.equal(isAuxiliaryGgufPath('mmproj-F16.gguf'), true)
  assert.equal(isAuxiliaryGgufPath('Qwen3-8B-Q4_K_M.gguf'), false)
})

test('projector names: only mmproj / projector count; MTP/dflash and models never do', () => {
  for (const path of [
    'mmproj-F16.gguf',
    'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
    'Qwen2.5-VL/mmproj-Q8_0.gguf',
    'mmproj/model.gguf',
    'projector-x.gguf',
    'some-model-projector.gguf',
  ]) {
    assert.equal(isProjectorGgufPath(path), true, path)
    assert.ok(parseProjectorPath(path), path)
  }
  for (const path of [
    'Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
    'MTP/mtp-Qwen4-35B-A3B-Q4_K.gguf',
    'MTP/dflash-Qwen4-35B-A3B-Q4_K_M.gguf',
    'README.md',
  ]) {
    assert.equal(isProjectorGgufPath(path), false, path)
    assert.equal(parseProjectorPath(path), undefined, path)
  }
  const f16 = parseProjectorPath('mmproj-Qwen2.5-VL-3B-Instruct-f16.gguf')
  assert.equal(f16?.quant, 'F16')
  assert.equal(f16?.directory, '')
  const q8 = parseProjectorPath('mmproj-SmolVLM-256M-Instruct-Q8_0.gguf')
  assert.equal(q8?.quant, 'Q8_0')
  const dirQuant = parseProjectorPath('Q8_0/mmproj.gguf')
  assert.equal(dirQuant?.quant, 'Q8_0')
  assert.equal(dirQuant?.directory, 'Q8_0')
  assert.equal(parseProjectorPath('mmproj.gguf')?.quant, undefined)
  assert.deepEqual([...PROJECTOR_QUANT_PREFERENCE].slice(0, 3), ['Q8_0', 'F16', 'BF16'])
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

test('groupQuantVariants: single mmproj pairs with every variant, role + size + note, MTP/incomplete dropped', () => {
  const files: CatalogFile[] = [
    { path: 'Q4_K_M/Model-Q4_K_M-00001-of-00002.gguf', sizeBytes: 100, sha256: SHA_A },
    { path: 'Q4_K_M/Model-Q4_K_M-00002-of-00002.gguf', sizeBytes: 50, sha256: SHA_B },
    { path: 'Q8_0/Model-Q8_0.gguf', sizeBytes: 200, sha256: SHA_C },
    { path: 'Q5_K_M/Model-Q5_K_M-00001-of-00002.gguf', sizeBytes: 90, sha256: SHA_D },
    { path: 'mmproj-F16.gguf', sizeBytes: 10, sha256: SHA_A },
    { path: 'MTP/mtp-Model-Q4_K_M.gguf', sizeBytes: 10, sha256: SHA_B },
    { path: 'MTP/dflash-Model-Q4_K_M.gguf', sizeBytes: 11, sha256: SHA_C },
    { path: 'README.md', sizeBytes: 5 },
  ]
  const variants = groupQuantVariants(files)
  assert.deepEqual(variants.map(v => v.id), ['Q4_K_M', 'Q8_0'])
  const q4 = variants[0]!
  assert.equal(q4.recommended, true)
  assert.equal(q4.sizeBytes, 160, 'size includes the paired projector')
  assert.deepEqual(q4.files.map(f => f.path), [
    'Q4_K_M/Model-Q4_K_M-00001-of-00002.gguf',
    'Q4_K_M/Model-Q4_K_M-00002-of-00002.gguf',
    'mmproj-F16.gguf',
  ])
  assert.equal(q4.files[0]!.role, undefined, 'model files keep omitted role (backward compatible)')
  assert.equal(q4.files[2]!.role, 'mmproj')
  assert.equal(q4.files[2]!.sha256, SHA_A)
  assert.match(q4.note ?? '', /2 个分片/)
  assert.match(q4.note ?? '', /含视觉投影文件 mmproj-F16\.gguf/)
  assert.ok(!(q4.note ?? '').includes('/'), 'notes must not contain absolute paths')

  const q8 = variants[1]!
  assert.equal(q8.sizeBytes, 210)
  assert.deepEqual(q8.files.map(f => f.path), ['Q8_0/Model-Q8_0.gguf', 'mmproj-F16.gguf'])
  assert.equal(q8.files.filter(f => f.role === 'mmproj').length, 1)
  assert.match(q8.note ?? '', /含视觉投影文件 mmproj-F16\.gguf/)

  assert.equal(pickRecommendedVariant(variants)?.id, 'Q4_K_M')
  assert.equal(variants[1]!.recommended, undefined)
  assert.equal(variants.some(v => v.id === 'Q5_K_M'), false, 'incomplete shard set still dropped')
  assert.equal(variants.some(v => v.files.some(f => f.path.includes('MTP'))), false, 'MTP/dflash stay excluded')
  assert.equal(variantHasProjector(q4), true)
  assert.equal(variantsHaveProjector(variants), true)
  assert.deepEqual(inputModalitiesForVariants(variants), ['text', 'image'])
})

test('groupQuantVariants: a repository with only projectors yields no variants', () => {
  assert.deepEqual(groupQuantVariants([{ path: 'mmproj-F16.gguf', sizeBytes: 10, sha256: SHA_A }]), [])
  assert.deepEqual(groupQuantVariants([]), [])
  assert.deepEqual(groupQuantVariants([{ path: 'Q4_K_M/m.gguf', sizeBytes: 0, sha256: SHA_A }]), [])
})

test('projector selection: exact quant match wins; otherwise Q8_0 > F16 > BF16; one per variant', () => {
  const files: CatalogFile[] = [
    { path: 'mmproj-F16.gguf', sizeBytes: 100, sha256: SHA_A },
    { path: 'mmproj-BF16.gguf', sizeBytes: 110, sha256: SHA_B },
    { path: 'mmproj-Q8_0.gguf', sizeBytes: 90, sha256: SHA_C },
    { path: 'Model-Q4_K_M.gguf', sizeBytes: 1000, sha256: SHA_A },
    { path: 'Model-Q8_0.gguf', sizeBytes: 2000, sha256: SHA_B },
    { path: 'Model-F16.gguf', sizeBytes: 3000, sha256: SHA_C },
    { path: 'Model-BF16.gguf', sizeBytes: 2500, sha256: SHA_D },
  ]
  const variants = groupQuantVariants(files)
  const byId = new Map(variants.map(v => [v.id, v]))
  assert.deepEqual(variants.map(v => v.id), ['Q4_K_M', 'Q8_0', 'F16', 'BF16'])
  const projectorOf = (id: string): string => byId.get(id)!.files.filter(f => f.role === 'mmproj').map(f => f.path).join(',')

  // Q4_K_M has no same-quant projector → Q8_0 wins over F16 and BF16.
  assert.equal(projectorOf('Q4_K_M'), 'mmproj-Q8_0.gguf')
  assert.equal(byId.get('Q4_K_M')!.sizeBytes, 1090)
  assert.match(byId.get('Q4_K_M')!.note ?? '', /含视觉投影文件 mmproj-Q8_0\.gguf/)
  // Exact quant matches win (Q8_0 → Q8_0, F16 → F16, BF16 → BF16).
  assert.equal(projectorOf('Q8_0'), 'mmproj-Q8_0.gguf')
  assert.equal(projectorOf('F16'), 'mmproj-F16.gguf')
  assert.equal(projectorOf('BF16'), 'mmproj-BF16.gguf')
  assert.equal(byId.get('Q8_0')!.sizeBytes, 2090)
  assert.equal(byId.get('F16')!.sizeBytes, 3100)
  assert.equal(byId.get('BF16')!.sizeBytes, 2610)
  for (const variant of variants) {
    assert.equal(variant.files.filter(f => f.role === 'mmproj').length, 1, `${variant.id} must carry exactly one projector`)
    assert.equal(variant.files[variant.files.length - 1]!.role, 'mmproj')
    assert.match(variant.note ?? '', /共 3 个|2 个候选|含视觉投影文件/)
  }
  // Notes only mention basenames, never the repository path prefix.
  assert.ok(!(byId.get('Q4_K_M')!.note ?? '').includes('Model-Q4_K_M'))

  // Exported helper: same-directory pool beats the global Q8_0 preference.
  const helperPick = chooseProjectorForVariant(
    [
      { path: 'Root/mmproj-Q8_0.gguf', directory: 'Root', quant: 'Q8_0', baseStem: 'mmproj-Q8_0' },
      { path: 'Dir/mmproj-F16.gguf', directory: 'Dir', quant: 'F16', baseStem: 'mmproj-F16' },
    ],
    { directory: 'Dir', quant: 'Q4_K_M', otherVariantDirectories: ['Dir', 'Root'] },
  )
  assert.equal(helperPick?.projector.path, 'Dir/mmproj-F16.gguf')
  assert.equal(helperPick?.reason, 'same-directory')
})

test('projector selection: same-directory projector is preferred, other variant dirs are not borrowed', () => {
  const variants = groupQuantVariants([
    { path: 'Q4_K_M/Model-Q4_K_M.gguf', sizeBytes: 1000, sha256: SHA_A },
    { path: 'Q8_0/Model-Q8_0.gguf', sizeBytes: 2000, sha256: SHA_B },
    { path: 'Q6_K/Model-Q6_K.gguf', sizeBytes: 900, sha256: SHA_C },
    { path: 'Q4_K_M/mmproj-F16.gguf', sizeBytes: 300, sha256: SHA_A },
    { path: 'Q8_0/mmproj-Q8_0.gguf', sizeBytes: 200, sha256: SHA_B },
    { path: 'mmproj-BF16.gguf', sizeBytes: 250, sha256: SHA_C },
  ])
  const byId = new Map(variants.map(v => [v.id, v]))
  const pick = (id: string): string => byId.get(id)!.files.filter(f => f.role === 'mmproj').map(f => f.path).join(',')

  assert.equal(pick('Q4_K_M'), 'Q4_K_M/mmproj-F16.gguf', 'its own-directory F16 projector beats the global Q8_0')
  assert.equal(byId.get('Q4_K_M')!.sizeBytes, 1300)
  assert.equal(pick('Q8_0'), 'Q8_0/mmproj-Q8_0.gguf')
  assert.equal(byId.get('Q8_0')!.sizeBytes, 2200)
  // Q6_K has no local projector; it must not steal Q4_K_M's or Q8_0's projectors.
  assert.equal(pick('Q6_K'), 'mmproj-BF16.gguf')
  assert.equal(byId.get('Q6_K')!.sizeBytes, 1150)
  for (const variant of variants) {
    assert.equal(variant.files.filter(f => f.role === 'mmproj').length, 1)
    assert.match(variant.note ?? '', /含视觉投影文件/)
  }
})

test('projector selection: BF16 is not mistaken for an exact F16 match', () => {
  const withQ8 = groupQuantVariants([
    { path: 'Model-F16.gguf', sizeBytes: 1000, sha256: SHA_A },
    { path: 'mmproj-BF16.gguf', sizeBytes: 110, sha256: SHA_B },
    { path: 'mmproj-Q8_0.gguf', sizeBytes: 90, sha256: SHA_C },
  ])
  const f16 = withQ8.find(v => v.id === 'F16')!
  // F16 has no exact projector → Q8_0 preference beats BF16 (BF16 base contains "f16" as a substring).
  assert.deepEqual(f16.files.map(f => f.path), ['Model-F16.gguf', 'mmproj-Q8_0.gguf'])
  assert.equal(f16.files[1]!.role, 'mmproj')
  assert.equal(f16.sizeBytes, 1090)
  assert.match(f16.note ?? '', /含视觉投影文件 mmproj-Q8_0\.gguf（2 个候选中选定）/)

  const onlyBf16 = groupQuantVariants([
    { path: 'Model-F16.gguf', sizeBytes: 1000, sha256: SHA_A },
    { path: 'mmproj-BF16.gguf', sizeBytes: 110, sha256: SHA_B },
  ])
  assert.deepEqual(onlyBf16[0]!.files.map(f => f.path), ['Model-F16.gguf', 'mmproj-BF16.gguf'], 'only available projector is still paired')
  assert.equal(onlyBf16[0]!.sizeBytes, 1110)
})

test('projector selection: nested projector under the variant directory is used', () => {
  const variants = groupQuantVariants([
    { path: 'Q4_K_M/model.gguf', sizeBytes: 1000, sha256: SHA_A },
    { path: 'Q4_K_M/mmproj/mmproj-Q8_0.gguf', sizeBytes: 150, sha256: SHA_B },
    { path: 'mmproj-F16.gguf', sizeBytes: 300, sha256: SHA_C },
  ])
  assert.equal(variants.length, 1)
  const variant = variants[0]!
  assert.equal(variant.id, 'Q4_K_M')
  assert.equal(variant.sizeBytes, 1150)
  assert.deepEqual(variant.files.map(f => f.path), ['Q4_K_M/model.gguf', 'Q4_K_M/mmproj/mmproj-Q8_0.gguf'])
  assert.equal(variant.files[1]!.role, 'mmproj')
  assert.match(variant.note ?? '', /含视觉投影文件 mmproj-Q8_0\.gguf（2 个候选中选定）/)
})

test('groupQuantVariants: duplicate quant labels get unique ids; missing sha is flagged; no-projector shape unchanged', () => {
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
  // Legacy text-only repo: no projector role, no projector note, text modality.
  for (const variant of variants) {
    assert.equal(variant.files.some(f => f.role !== undefined), false)
    assert.ok(!(variant.note ?? '').includes('视觉投影'))
  }
  assert.equal(variantsHaveProjector(variants), false)
  assert.equal(variantHasProjector(q8), false)
  assert.deepEqual(inputModalitiesForVariants(variants), ['text'])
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
  // Only filter=gguf is sent: HF ANDs multiple filter values, which would
  // exclude vision-only GGUF repos. Task filtering happens in mapHfSearchItem.
  assert.deepEqual(url.searchParams.getAll('filter'), ['gguf'])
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

const HF_TEXT_RAW: HfModelRaw = {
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

test('mapHfSearchItem: text keeps prior behaviour, visual GGUF accepted with image modality, others filtered', () => {
  const mapped = mapHfSearchItem(HF_TEXT_RAW, 'https://hf.example')
  assert.ok(mapped)
  assert.equal(mapped.source, 'huggingface')
  assert.equal(mapped.repoId, 'Qwen/Qwen3-8B-GGUF')
  assert.equal(mapped.name, 'Qwen3-8B')
  assert.equal(mapped.vendor, 'Qwen')
  assert.equal(mapped.publisher, 'Qwen')
  assert.equal(mapped.modelVendor, 'Qwen')
  assert.equal(mapped.publisherKind, 'official')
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
  assert.deepEqual(mapped.inputModalities, ['text'])

  // Visual pipeline + GGUF evidence → accepted with image modality.
  const visualRaw: HfModelRaw = {
    ...HF_TEXT_RAW,
    id: 'unsloth/Qwen2.5-VL-3B-Instruct-GGUF',
    author: 'unsloth',
    pipeline_tag: 'image-text-to-text',
    tags: ['gguf', 'image-text-to-text', 'conversational'],
  }
  const visual = mapHfSearchItem(visualRaw, 'https://hf.example')
  assert.ok(visual)
  assert.equal(visual.repoId, 'unsloth/Qwen2.5-VL-3B-Instruct-GGUF')
  assert.deepEqual(visual.inputModalities, ['text', 'image'])
  assert.equal(visual.vendor, 'unsloth', 'legacy vendor stays the uploader')
  assert.equal(visual.publisher, 'unsloth')
  assert.equal(visual.modelVendor, 'Qwen')
  assert.equal(visual.publisherKind, 'community')
  assert.equal(hasHfGgufEvidence(visualRaw), true)

  const vqa = mapHfSearchItem({ ...visualRaw, pipeline_tag: 'visual-question-answering', tags: ['visual-question-answering', 'gguf'] })
  assert.ok(vqa)
  assert.deepEqual(vqa.inputModalities, ['text', 'image'])
  assert.equal(vqa.publisherKind, 'community')
  assert.equal(vqa.modelVendor, 'Qwen')

  // Unknown brand / community personal upload: never claim official or invent a vendor.
  const unknown = mapHfSearchItem(
    {
      ...HF_TEXT_RAW,
      id: 'Test/Demo-7B-GGUF',
      author: 'Test',
      tags: ['gguf', 'text-generation'],
    },
    'https://hf.example',
  )
  assert.ok(unknown)
  assert.equal(unknown.vendor, 'Test')
  assert.equal(unknown.publisher, 'Test')
  assert.equal(unknown.modelVendor, undefined)
  assert.equal(unknown.publisherKind, 'community')

  // Evidence may come from library_name, gguf metadata, siblings or -GGUF id.
  assert.ok(mapHfSearchItem({ ...visualRaw, tags: ['image-text-to-text'], library_name: 'gguf' }))
  assert.ok(mapHfSearchItem({ ...visualRaw, tags: ['image-text-to-text'] }))
  assert.ok(mapHfSearchItem({ ...visualRaw, tags: ['image-text-to-text'], gguf: undefined, siblings: [{ rfilename: 'a-Q4_K_M.gguf' }] }))
  assert.ok(mapHfSearchItem({ ...visualRaw, tags: ['image-text-to-text'], gguf: undefined, id: 'org/Some-VL-GGUF' }))

  // Visual pipeline without any GGUF evidence is rejected.
  assert.equal(
    mapHfSearchItem({ ...visualRaw, id: 'org/Some-VL', tags: ['image-text-to-text'], library_name: 'transformers', gguf: undefined, siblings: undefined }),
    undefined,
  )
  // No pipeline tag but visual tags + GGUF evidence.
  assert.deepEqual(mapHfSearchItem({ ...visualRaw, pipeline_tag: undefined })?.inputModalities, ['text', 'image'])
  // Visual pipeline with gated/private still rejected.
  assert.equal(mapHfSearchItem({ ...visualRaw, gated: 'manual' }), undefined)
  assert.equal(mapHfSearchItem({ ...visualRaw, private: true }), undefined)

  // Text pipeline keeps permissive legacy rules (no gguf tag required).
  assert.equal(mapHfSearchItem({ ...HF_TEXT_RAW, tags: ['text-generation'] })?.repoId, 'Qwen/Qwen3-8B-GGUF')

  // Rejected pipelines: audio, pure image generation, video, other.
  assert.equal(mapHfSearchItem({ ...HF_TEXT_RAW, pipeline_tag: 'automatic-speech-recognition' }), undefined)
  assert.equal(mapHfSearchItem({ ...HF_TEXT_RAW, pipeline_tag: 'text-to-image' }), undefined)
  assert.equal(mapHfSearchItem({ ...visualRaw, pipeline_tag: 'text-to-image', tags: ['gguf', 'text-to-image'] }), undefined)
  assert.equal(mapHfSearchItem({ ...HF_TEXT_RAW, pipeline_tag: 'video-text-to-text', tags: ['gguf'] }), undefined)
  assert.equal(mapHfSearchItem({ ...HF_TEXT_RAW, gated: 'manual' }), undefined)
  assert.equal(mapHfSearchItem({ ...HF_TEXT_RAW, gated: 'auto' }), undefined)
  assert.equal(mapHfSearchItem({ ...HF_TEXT_RAW, private: true }), undefined)
  assert.equal(mapHfSearchItem({ ...HF_TEXT_RAW, pipeline_tag: undefined, tags: ['gguf'] }), undefined)
  // No pipeline tag but a text-generation tag is accepted (legacy text rule).
  assert.equal(mapHfSearchItem({ ...HF_TEXT_RAW, pipeline_tag: undefined, tags: ['gguf', 'text-generation'] })?.repoId, 'Qwen/Qwen3-8B-GGUF')
  assert.deepEqual(mapHfSearchItem({ ...HF_TEXT_RAW, pipeline_tag: undefined, tags: ['gguf', 'text-generation'] })?.inputModalities, ['text'])
  // License fallback from tags.
  assert.equal(hfLicenseOf({ ...HF_TEXT_RAW, cardData: {}, tags: ['license:mit'] }), 'mit')

  // Detail helper maps visual repos too (gated flag handled by caller).
  const detailModel = hfModelFromDetail({ ...visualRaw, gated: false, private: false })
  assert.ok(detailModel)
  assert.deepEqual(detailModel.inputModalities, ['text', 'image'])
  assert.deepEqual(hfModelFromDetail(HF_TEXT_RAW)?.inputModalities, ['text'])
})

test('hfFilesFromTree extracts LFS sha256 and skips non-files', () => {
  const entries: HfTreeEntry[] = [
    { type: 'directory', path: 'Q4_K_M', size: 0 },
    { type: 'file', path: 'Q8_0/model-Q8_0.gguf', size: 300, lfs: { oid: SHA_C } },
    { type: 'file', path: 'Q4_K_M/model-Q4_K_M.gguf', size: 100, lfs: { oid: SHA_A.toUpperCase() } },
    { type: 'file', path: 'Q4_K_M/small.gguf', size: 50, oid: 'b'.repeat(40) },
    { type: 'file', path: 'mmproj-F16.gguf', size: 20, lfs: { oid: SHA_D } },
    { type: 'file', path: 'README.md', size: 10 },
    { type: 'file', path: 'zero.gguf', size: 0 },
  ]
  const files = hfFilesFromTree(entries)
  assert.deepEqual([...files.map(f => f.path)].sort(), [
    'Q4_K_M/model-Q4_K_M.gguf',
    'Q4_K_M/small.gguf',
    'Q8_0/model-Q8_0.gguf',
    'mmproj-F16.gguf',
  ])
  const byPath = new Map(files.map(f => [f.path, f]))
  assert.equal(byPath.get('Q4_K_M/model-Q4_K_M.gguf')!.sha256, SHA_A)
  assert.equal(byPath.get('Q4_K_M/small.gguf')!.sha256, undefined)
  assert.equal(byPath.get('Q8_0/model-Q8_0.gguf')!.sizeBytes, 300)
  assert.equal(byPath.get('mmproj-F16.gguf')!.sha256, SHA_D)
})

test('ModelScope URL builders and search/detail mapping (text + visual)', () => {
  const searchUrl = new URL(buildMsSearchUrl('https://www.modelscope.cn', { query: 'qwen', vendor: 'Qwen', page: 2, limit: 20 }))
  assert.equal(searchUrl.origin + searchUrl.pathname, 'https://www.modelscope.cn/openapi/v1/models')
  assert.equal(searchUrl.searchParams.get('search'), 'qwen')
  assert.equal(searchUrl.searchParams.get('owner'), 'Qwen')
  assert.equal(searchUrl.searchParams.get('page_number'), '2')
  assert.equal(searchUrl.searchParams.get('page_size'), '20')
  assert.equal(searchUrl.searchParams.get('sort'), 'downloads')
  assert.deepEqual(searchUrl.searchParams.getAll('filter.library'), ['gguf'])
  // Only the first filter.task is honoured upstream, so none is sent; tasks are filtered in mapMsSearchItem.
  assert.deepEqual(searchUrl.searchParams.getAll('filter.task'), [])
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
  assert.equal(mapped.publisher, 'Qwen')
  assert.equal(mapped.modelVendor, 'Qwen')
  assert.equal(mapped.publisherKind, 'official')
  assert.equal(mapped.license, 'apache-2.0')
  assert.equal(mapped.params, '8.2B')
  assert.equal(mapped.sizeBytes, 4096)
  assert.equal(mapped.licenseUrl, 'https://www.modelscope.cn/models/Qwen/Qwen3-8B-GGUF')
  assert.deepEqual(mapped.inputModalities, ['text'])

  // Visual task + GGUF evidence → accepted, image modality.
  const visualRaw: MsSearchItemRaw = {
    ...raw,
    id: 'unsloth/Qwen2.5-VL-3B-Instruct-GGUF',
    display_name: 'Qwen2.5-VL-3B-Instruct-GGUF',
    tasks: ['image-text-to-text'],
    tags: ['library:gguf', 'library:pytorch', 'custom_tag:vision'],
  }
  const visual = mapMsSearchItem(visualRaw, 'https://www.modelscope.cn')
  assert.ok(visual)
  assert.equal(visual.name, 'Qwen2.5-VL-3B-Instruct')
  assert.deepEqual(visual.inputModalities, ['text', 'image'])
  assert.equal(visual.vendor, 'unsloth', 'legacy vendor stays the uploader')
  assert.equal(visual.publisher, 'unsloth')
  assert.equal(visual.modelVendor, 'Qwen')
  assert.equal(visual.publisherKind, 'community')
  assert.equal(hasMsGgufEvidence(visualRaw, visualRaw.id!), true)
  // Evidence from a -GGUF id or a plain gguf tag is enough as well.
  assert.ok(mapMsSearchItem({ ...visualRaw, id: 'org/VL-GGUF', tags: [] }))
  assert.ok(mapMsSearchItem({ ...visualRaw, id: 'org/vlm', tags: ['gguf'] }))
  assert.ok(mapMsSearchItem({ ...visualRaw, tasks: ['visual-question-answering'] }))
  // Tasks in tags (`task:image-text-to-text`) are understood when `tasks` is absent.
  const tagTask = mapMsSearchItem({ ...visualRaw, tasks: undefined, tags: ['library:gguf', 'task:image-text-to-text'] })
  assert.ok(tagTask)
  assert.deepEqual(tagTask.inputModalities, ['text', 'image'])
  assert.equal(tagTask.publisherKind, 'community')
  assert.equal(tagTask.modelVendor, 'Qwen')

  // Visual without GGUF evidence is rejected.
  assert.equal(mapMsSearchItem({ ...visualRaw, id: 'org/vlm', tags: [] }), undefined)
  assert.equal(mapMsSearchItem({ ...visualRaw, id: 'org/vlm', tags: ['library:transformers'] }), undefined)
  // Unsupported tasks: audio, pure image generation, classification.
  assert.equal(mapMsSearchItem({ ...raw, tasks: ['automatic-speech-recognition'] }), undefined)
  assert.equal(mapMsSearchItem({ ...raw, tasks: ['text-to-image'], tags: ['library:gguf'], id: 'org/gen-GGUF' }), undefined)
  assert.equal(mapMsSearchItem({ ...raw, tasks: ['text-classification'], tags: ['library:gguf'], id: 'org/cls-GGUF' }), undefined)
  assert.equal(mapMsSearchItem({ ...raw, tasks: ['image-text-to-text'], tags: [], id: 'org/vl' }), undefined)
  // Gated / private never pass, including visual repos.
  assert.equal(mapMsSearchItem({ ...raw, gated: true }), undefined)
  assert.equal(mapMsSearchItem({ ...raw, private: true }), undefined)
  assert.equal(mapMsSearchItem({ ...visualRaw, gated: true }), undefined)
  assert.equal(mapMsSearchItem({ ...visualRaw, private: true }), undefined)
  // Legacy hits without any task keep the previous text assumption.
  assert.equal(mapMsSearchItem({ ...raw, tasks: undefined, tags: ['gguf'] })?.repoId, 'Qwen/Qwen3-8B-GGUF')
  assert.deepEqual(mapMsSearchItem({ ...raw, tasks: undefined, tags: ['gguf'] })?.inputModalities, ['text'])
  assert.equal(msLicenseOf({ tags: ['license:mit'] }), 'mit')

  // Detail mapping preserves visual modalities and never turns text into vision.
  assert.deepEqual(msModelFromDetail(visualRaw, 'https://www.modelscope.cn')?.inputModalities, ['text', 'image'])
  assert.deepEqual(msModelFromDetail(raw, 'https://www.modelscope.cn')?.inputModalities, ['text'])
  assert.deepEqual(msModelFromDetail({ ...raw, tasks: undefined }, 'https://www.modelscope.cn')?.inputModalities, ['text'])
})

test('msFilesFromListing keeps blobs with SHA-256 and skips trees/non-GGUF', () => {
  const raw: MsLegacyFile[] = [
    { Path: 'Q4_K_M', Type: 'tree', Size: 0 },
    { Path: 'Q4_K_M/model-00001-of-00002.gguf', Type: 'blob', Size: 100, Sha256: SHA_A.toUpperCase(), IsLFS: true },
    { Path: 'Q4_K_M/model-00002-of-00002.gguf', Type: 'blob', Size: 200, IsLFS: false },
    { Path: 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf', Type: 'blob', Size: 50, Sha256: SHA_C },
    { Path: 'README.md', Type: 'blob', Size: 10 },
    { Path: 'bad.gguf', Type: 'blob', Size: 0 },
  ]
  const files = msFilesFromListing(raw)
  assert.deepEqual([...files.map(f => f.path)].sort(), [
    'Q4_K_M/model-00001-of-00002.gguf',
    'Q4_K_M/model-00002-of-00002.gguf',
    'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
  ])
  const byPath = new Map(files.map(f => [f.path, f]))
  assert.equal(byPath.get('Q4_K_M/model-00001-of-00002.gguf')!.sha256, SHA_A)
  assert.equal(byPath.get('Q4_K_M/model-00002-of-00002.gguf')!.sha256, undefined)
  assert.equal(byPath.get('mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf')!.sizeBytes, 50)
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

test('generated curated data: visual seeds pair mmproj, text seeds keep legacy shape, modalities set', () => {
  assert.ok(CURATED_GENERATED_AT.length > 10)
  assert.equal(Number.isNaN(Date.parse(CURATED_GENERATED_AT)), false)
  assert.ok(CURATED_ENTRIES.length >= 6 && CURATED_ENTRIES.length <= 10, `count=${CURATED_ENTRIES.length}`)
  assert.equal(CURATED_ENTRIES.length, 10)
  const vendors = new Set(CURATED_ENTRIES.map(entry => entry.vendor))
  for (const vendor of ['Qwen', 'DeepSeek', 'Meta', 'Google', 'Mistral', 'Microsoft', 'OpenAI']) {
    assert.ok(vendors.has(vendor), `vendor ${vendor}`)
  }
  const visualIds = new Set(['qwen2.5-vl-3b-instruct', 'smolvlm-256m-instruct'])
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
      assert.ok(!pathLikeAbsolute(file.path), `curated paths must be relative: ${file.path}`)
    }

    const variants = curatedVariants(entry)
    assert.ok(variants.length > 0, `${entry.repoId} variants`)
    const recommended = pickRecommendedVariant(variants)
    assert.ok(recommended?.recommended, `${entry.repoId} recommended`)
    assert.equal(recommended, variants[0])
    // Q4_K_M is always preferred when the model actually has a Q4_K_M variant;
    // SmolVLM only ships F16/Q8_0, so its recommended quant is Q8_0.
    if (variants.some(v => v.id === 'Q4_K_M')) {
      assert.equal(recommended.id, 'Q4_K_M', `${entry.repoId} recommended quant`)
    } else {
      assert.equal(entry.id, 'smolvlm-256m-instruct')
      assert.equal(recommended.id, 'Q8_0', `${entry.repoId} recommended quant`)
    }

    const isVisual = visualIds.has(entry.id)
    assert.equal(variantsHaveProjector(variants), isVisual, `${entry.repoId} projector presence`)
    const curated = curatedModel(entry)
    assert.deepEqual(curated.inputModalities, isVisual ? ['text', 'image'] : ['text'])
    assert.equal(curated.publisher, entry.repoId.slice(0, entry.repoId.indexOf('/')), `${entry.repoId} publisher is repo owner`)
    assert.equal(curated.modelVendor, entry.vendor, `${entry.repoId} canonical modelVendor`)
    assert.equal(curated.vendor, entry.vendor, `${entry.repoId} legacy vendor preserved`)
    // Current seed: only Qwen's own two official uploads are official; all
    // community quantizers (unsloth, bartowski, ggml-org) stay community.
    const expectedKind = entry.id === 'qwen3-8b' || entry.id === 'qwen2.5-0.5b-instruct' ? 'official' : 'community'
    assert.equal(curated.publisherKind, expectedKind, `${entry.repoId} publisherKind`)

    for (const variant of variants) {
      const mmproj = variant.files.filter(f => f.role === 'mmproj')
      const modelFiles = variant.files.filter(f => f.role !== 'mmproj')
      assert.ok(modelFiles.length > 0, `${entry.repoId} ${variant.id} model files`)
      assert.equal(mmproj.length, isVisual ? 1 : 0, `${entry.repoId} ${variant.id} projector count`)
      assert.equal(variant.sizeBytes, variant.files.reduce((sum, file) => sum + file.sizeBytes, 0), `${entry.repoId} ${variant.id} size includes mmproj`)
      if (mmproj.length === 1) {
        const projector = mmproj[0]!
        assert.equal(isProjectorGgufPath(projector.path), true)
        assert.equal(variant.files[variant.files.length - 1]!.role, 'mmproj', 'projector is appended last')
        assert.match(variant.note ?? '', /含视觉投影文件/)
        const base = projector.path.slice(projector.path.lastIndexOf('/') + 1)
        assert.ok((variant.note ?? '').includes(base), `${variant.id} note should name ${base}`)
        assert.ok(!(variant.note ?? '').includes('mmproj-') || !(variant.note ?? '').includes('/'), 'note must not leak a path')
      } else {
        assert.ok(!(variant.note ?? '').includes('视觉投影'), `${entry.repoId} ${variant.id} text note unchanged`)
      }
      // Shard completeness applies to model files only (a projector is never a shard).
      for (const file of modelFiles) {
        const match = /-(\d{5})-of-(\d{5})\.gguf$/i.exec(file.path)
        if (match) assert.equal(modelFiles.length, Number(match[2]), `${entry.repoId} ${variant.id} shards`)
      }
    }
    if (recommended.sizeBytes <= 1024 * 1024 * 1024) hasSmallRecommended = true

    const detail = curatedDetail(entry)
    assert.equal(detail.model.source, 'curated')
    assert.equal(detail.model.curated, true)
    assert.equal(detail.revision, entry.revision)
    assert.equal(detail.variants[0]!.recommended, true)
    assert.deepEqual(detail.model.inputModalities, isVisual ? ['text', 'image'] : ['text'])
    if (isVisual) {
      assert.match(detail.note ?? '', /含视觉投影文件/)
    } else {
      assert.ok(!(detail.note ?? '').includes('视觉投影'))
    }
    assert.equal(findCuratedEntry(entry.repoId)?.id, entry.id)
    assert.equal(findCuratedEntry(entry.id)?.repoId, entry.repoId)
  }
  assert.ok(hasSmallRecommended, 'at least one curated model must be <= 1 GB at its recommended quant')
  assert.equal(findCuratedEntry('no/such-curated-model'), undefined)

  // Visual seed 1: Qwen2.5-VL-3B — Q4_K_M pairs with the Q8_0 projector (not F16).
  const qwenVl = findCuratedEntry('qwen2.5-vl-3b-instruct')!
  const qwenVariants = curatedVariants(qwenVl)
  assert.deepEqual(qwenVariants.map(v => v.id), ['Q4_K_M', 'Q8_0', 'F16'])
  const q4 = qwenVariants.find(v => v.id === 'Q4_K_M')!
  assert.equal(q4.recommended, true)
  assert.deepEqual(q4.files.map(f => [f.path, f.role ?? 'model']), [
    ['Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf', 'model'],
    ['mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf', 'mmproj'],
  ])
  assert.equal(q4.sizeBytes, 1_929_901_056 + 844_757_728)
  assert.equal(curatedModel(qwenVl).publisher, 'ggml-org')
  assert.equal(curatedModel(qwenVl).modelVendor, 'Qwen')
  assert.equal(curatedModel(qwenVl).publisherKind, 'community', 'ggml-org upload of Qwen2.5-VL is community')
  assert.equal(qwenVl.vendor, 'Qwen', 'curated brand field unchanged')
  assert.match(q4.note ?? '', /含视觉投影文件 mmproj-Qwen2\.5-VL-3B-Instruct-Q8_0\.gguf（2 个候选中选定）/)
  const q8 = qwenVariants.find(v => v.id === 'Q8_0')!
  assert.deepEqual(q8.files.map(f => [f.path, f.role ?? 'model']), [
    ['Qwen2.5-VL-3B-Instruct-Q8_0.gguf', 'model'],
    ['mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf', 'mmproj'],
  ])
  assert.equal(q8.sizeBytes, 3_285_474_304 + 844_757_728)
  const f16 = qwenVariants.find(v => v.id === 'F16')!
  assert.deepEqual(f16.files.map(f => [f.path, f.role ?? 'model']), [
    ['Qwen2.5-VL-3B-Instruct-f16.gguf', 'model'],
    ['mmproj-Qwen2.5-VL-3B-Instruct-f16.gguf', 'mmproj'],
  ])
  assert.equal(f16.sizeBytes, 6_178_315_264 + 1_338_428_128)

  // Visual seed 2: SmolVLM-256M — recommended Q8_0 pairs with the Q8_0 projector.
  const smol = findCuratedEntry('smolvlm-256m-instruct')!
  const smolVariants = curatedVariants(smol)
  assert.deepEqual(smolVariants.map(v => v.id), ['Q8_0', 'F16'])
  const smolQ8 = smolVariants.find(v => v.id === 'Q8_0')!
  assert.equal(smolQ8.recommended, true)
  assert.equal(pickRecommendedVariant(smolVariants)?.id, 'Q8_0')
  assert.deepEqual(smolQ8.files.map(f => [f.path, f.role ?? 'model']), [
    ['SmolVLM-256M-Instruct-Q8_0.gguf', 'model'],
    ['mmproj-SmolVLM-256M-Instruct-Q8_0.gguf', 'mmproj'],
  ])
  assert.equal(smolQ8.sizeBytes, 175_054_528 + 103_769_856)
  assert.equal(curatedModel(smol).publisher, 'ggml-org')
  assert.equal(curatedModel(smol).modelVendor, 'Hugging Face')
  assert.equal(curatedModel(smol).publisherKind, 'community', 'ggml-org is not Hugging FaceTB')
  assert.equal(smol.vendor, 'Hugging Face')
  assert.ok(smolQ8.sizeBytes <= 1024 * 1024 * 1024)
  assert.match(smolQ8.note ?? '', /推荐；.*含视觉投影文件 mmproj-SmolVLM-256M-Instruct-Q8_0\.gguf/)
  const smolF16 = smolVariants.find(v => v.id === 'F16')!
  assert.deepEqual(smolF16.files.map(f => [f.path, f.role ?? 'model']), [
    ['SmolVLM-256M-Instruct-f16.gguf', 'model'],
    ['mmproj-SmolVLM-256M-Instruct-f16.gguf', 'mmproj'],
  ])
  assert.equal(smolF16.sizeBytes, 327_809_728 + 190_031_616)
})

function pathLikeAbsolute(value: string): boolean {
  return value.startsWith('/') || /^[A-Za-z]:/.test(value) || value.includes('\\')
}

test('online size is a repository aggregate; parameter counts never become byte sizes', () => {
  // HF search/detail: gguf.total is a parameter count (here 56.4B), never a
  // byte size. gguf.totalFileSize covers the repository and is marked as such.
  const qwen4Hf: HfModelRaw = {
    ...HF_TEXT_RAW,
    id: 'unsloth/Qwen4-35B-A3B-GGUF',
    author: 'unsloth',
    tags: ['gguf', 'text-generation'],
    gguf: { total: 56_376_690_560, totalFileSize: 112_810_988_000 } as HfModelRaw['gguf'],
  }
  const mapped = mapHfSearchItem(qwen4Hf, 'https://hf-mirror.com')
  assert.ok(mapped)
  assert.equal(mapped.params, '35B', 'HF labels keep the model-name parameter count; raw.gguf.total is 56.4B with Engram')
  assert.equal(qwen4Hf.gguf?.total, 56_376_690_560)
  assert.equal(mapped.sizeBytes, 112_810_988_000)
  assert.equal(mapped.sizeScope, 'repo', 'online size is a repository aggregate, not one quantization')
  const onlyParams = mapHfSearchItem({ ...qwen4Hf, gguf: { total: 56_376_690_560 } as HfModelRaw['gguf'] }, 'https://hf-mirror.com')
  assert.ok(onlyParams)
  assert.equal(onlyParams.sizeBytes, undefined, 'a parameter count must never be reported as bytes')
  assert.equal(onlyParams.sizeScope, undefined)

  // ModelScope search reports the repository storage in file_size; keep it
  // visible as an aggregate and never let it masquerade as one variant.
  const qwen4Ms: MsSearchItemRaw = {
    id: 'unsloth/Qwen4-35B-A3B-GGUF',
    display_name: 'Qwen4-35B-A3B-GGUF',
    downloads: 13_900_000,
    likes: 127,
    tasks: ['text-generation'],
    file_size: 932_900_000_000,
    params: 56_400_000_000,
    tags: ['gguf', 'license:apache-2.0'],
    gated: false,
    private: false,
  }
  const msMapped = mapMsSearchItem(qwen4Ms, 'https://www.modelscope.cn')
  assert.ok(msMapped)
  assert.equal(msMapped.sizeBytes, 932_900_000_000)
  assert.equal(msMapped.sizeScope, 'repo')
  assert.equal(msMapped.params, '56.4B')

  // Curated entries keep the recommended variant size and mark it as a model.
  const curated = curatedModel(CURATED_ENTRIES[0]!)
  assert.equal(curated.sizeScope, 'model')
  assert.ok(curated.sizeBytes !== undefined && curated.sizeBytes > 0)
})
