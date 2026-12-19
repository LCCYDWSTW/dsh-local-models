/**
 * Publisher / original-vendor provenance tests (pure functions, no network).
 * `publisherKind` is `official` only for a brand's own account; community
 * quantizers of the same brand stay `community`, and unknown brands are never
 * fabricated.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  VENDOR_RULES,
  classifyProvenance,
  inferVendorRule,
  officialVendorRuleForPublisher,
  publisherFromRepoId,
  resolveVendorHint,
} from '../src/host/catalog/provenance.js'
import { modelView } from '../src/host/api.js'
import type { InstalledModel } from '../src/shared/contracts.js'

test('publisherFromRepoId: owner preserved as written; invalid ids rejected', () => {
  assert.equal(publisherFromRepoId('Qwen/Qwen3-8B-GGUF'), 'Qwen')
  assert.equal(publisherFromRepoId('unsloth/Qwen4-35B-A3B-GGUF'), 'unsloth')
  assert.equal(publisherFromRepoId('HuggingFaceTB/SmolVLM-256M-Instruct-GGUF'), 'HuggingFaceTB')
  assert.equal(publisherFromRepoId('ISTA-DASLab/DeepSeek-V4.1-Flash-1017-GSQ-RCO-GGUF'), 'ISTA-DASLab')
  assert.equal(publisherFromRepoId('google-deepmind/foo'), 'google-deepmind')
  assert.equal(publisherFromRepoId('  Qwen/Qwen3-8B-GGUF  '), 'Qwen')
  for (const bad of ['', 'noslash', '/leading', 'trailing/', 'a/b/c', 'a /b', 'a/ b', 'a//b', 'a\\b', 'foo@bar/baz', 'a?b/c', 'a/b c', 'a/b?c', 123 as never, null as never, undefined as never]) {
    assert.equal(publisherFromRepoId(bad), undefined, String(bad))
  }
})

test('screenshot Qwen4 cases: every third-party upload is Qwen + community; only Qwen/... is official', () => {
  const cases: Array<[string, string]> = [
    ['unsloth/Qwen4-35B-A3B-GGUF', 'unsloth'],
    ['ggml-org/Qwen4-35B-A3B-GGUF', 'ggml-org'],
    ['strata-engine/Qwen4-35B-A3B-Strata', 'strata-engine'],
    ['liu19750505/Qwen4-35B-A3B-gguf', 'liu19750505'],
    ['ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF', 'ISTA-DASLab'],
    ['ukisai/Swift-Qwen4-35B-A3B-GGUF', 'ukisai'],
  ]
  for (const [repoId, publisher] of cases) {
    const name = repoId.slice(repoId.indexOf('/') + 1)
    const provenance = classifyProvenance({ repoId, name, tags: ['gguf', 'image-text-to-text'] })
    assert.equal(provenance.publisher, publisher, repoId)
    assert.equal(provenance.modelVendor, 'Qwen', repoId)
    assert.equal(provenance.publisherKind, 'community', repoId)
  }
  // Tags (base_model) can identify the brand when the name alone is unclear.
  assert.equal(
    classifyProvenance({ repoId: 'strata-engine/Qwen4-35B-A3B-Strata', name: 'Strata', tags: ['base_model:Qwen/Qwen4-35B-A3B'] }).modelVendor,
    'Qwen',
  )

  for (const repoId of ['Qwen/Qwen4-35B-A3B-GGUF', 'Qwen/Qwen3-8B-GGUF', 'Qwen/Qwen2.5-0.5B-Instruct-GGUF', 'qwen/Qwen3-4B-GGUF']) {
    const provenance = classifyProvenance({ repoId, name: repoId.slice(repoId.indexOf('/') + 1) })
    assert.equal(provenance.publisher, repoId.slice(0, repoId.indexOf('/')), repoId)
    assert.equal(provenance.modelVendor, 'Qwen', repoId)
    assert.equal(provenance.publisherKind, 'official', repoId)
  }
})

test('curated-style vendor hints: canonical brand, official only for that brand account', () => {
  const hintCases: Array<{ repoId: string; hint: string; vendor: string; kind: 'official' | 'community' }> = [
    { repoId: 'Qwen/Qwen3-8B-GGUF', hint: 'Qwen', vendor: 'Qwen', kind: 'official' },
    { repoId: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF', hint: 'Qwen', vendor: 'Qwen', kind: 'official' },
    { repoId: 'unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF', hint: 'DeepSeek', vendor: 'DeepSeek', kind: 'community' },
    { repoId: 'bartowski/Meta-Llama-3.1-8B-Instruct-GGUF', hint: 'Meta', vendor: 'Meta', kind: 'community' },
    { repoId: 'unsloth/gemma-3-1b-it-GGUF', hint: 'Google', vendor: 'Google', kind: 'community' },
    { repoId: 'bartowski/Mistral-7B-Instruct-v0.3-GGUF', hint: 'Mistral', vendor: 'Mistral', kind: 'community' },
    { repoId: 'unsloth/Phi-4-mini-instruct-GGUF', hint: 'Microsoft', vendor: 'Microsoft', kind: 'community' },
    { repoId: 'unsloth/gpt-oss-20b-GGUF', hint: 'OpenAI', vendor: 'OpenAI', kind: 'community' },
    { repoId: 'ggml-org/SmolVLM-256M-Instruct-GGUF', hint: 'Hugging Face', vendor: 'Hugging Face', kind: 'community' },
    { repoId: 'ggml-org/Qwen2.5-VL-3B-Instruct-GGUF', hint: 'Qwen', vendor: 'Qwen', kind: 'community' },
    { repoId: 'HuggingFaceTB/SmolVLM-256M-Instruct-GGUF', hint: 'Hugging Face', vendor: 'Hugging Face', kind: 'official' },
    { repoId: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B-GGUF', hint: 'DeepSeek', vendor: 'DeepSeek', kind: 'official' },
    { repoId: 'meta-llama/Llama-3.1-8B-Instruct-GGUF', hint: 'Meta', vendor: 'Meta', kind: 'official' },
    { repoId: 'google/gemma-3-4b-it', hint: 'Google', vendor: 'Google', kind: 'official' },
    { repoId: 'mistralai/Mistral-7B-Instruct-v0.3', hint: 'Mistral AI', vendor: 'Mistral', kind: 'official' },
    { repoId: 'microsoft/Phi-4-mini-instruct', hint: 'Microsoft', vendor: 'Microsoft', kind: 'official' },
    { repoId: 'openai/gpt-oss-20b', hint: 'OpenAI', vendor: 'OpenAI', kind: 'official' },
  ]
  for (const item of hintCases) {
    const p = classifyProvenance({ repoId: item.repoId, vendorHint: item.hint })
    assert.equal(p.publisher, item.repoId.slice(0, item.repoId.indexOf('/')), item.repoId)
    assert.equal(p.modelVendor, item.vendor, `${item.repoId} / ${item.hint}`)
    assert.equal(p.publisherKind, item.kind, `${item.repoId} / ${item.hint}`)
  }

  // Alias resolution.
  assert.equal(resolveVendorHint('Mistral AI')?.vendor, 'Mistral')
  assert.equal(resolveVendorHint('mistral')?.vendor, 'Mistral')
  assert.equal(resolveVendorHint('huggingface')?.vendor, 'Hugging Face')
  assert.equal(resolveVendorHint('Hugging Face')?.vendor, 'Hugging Face')
  assert.equal(resolveVendorHint('meta')?.vendor, 'Meta')
  assert.equal(resolveVendorHint('Qwen')?.vendor, 'Qwen')
  assert.equal(resolveVendorHint('Unknown Brand'), undefined)

  // A hint never promotes another brand's account to official.
  const crossBrand = classifyProvenance({ repoId: 'google/Some-Qwen-GGUF', name: 'Some-Qwen', vendorHint: 'Qwen' })
  assert.equal(crossBrand.modelVendor, 'Qwen')
  assert.equal(crossBrand.publisherKind, 'community')
  const crossBrandOfficial = classifyProvenance({ repoId: 'google/Some-Weird-Model', vendorHint: 'Qwen' })
  assert.equal(crossBrandOfficial.publisherKind, 'community')

  // Unknown hint keeps the supplied label but is always community, even for a
  // known official account (we cannot verify an unregistered brand).
  const unknownHint = classifyProvenance({ repoId: 'someone/Acme-Chat-GGUF', vendorHint: 'Acme Labs' })
  assert.equal(unknownHint.modelVendor, 'Acme Labs')
  assert.equal(unknownHint.publisherKind, 'community')
  const unknownHintOfficialAccount = classifyProvenance({ repoId: 'google/Acme-Chat-GGUF', vendorHint: 'Acme Labs' })
  assert.equal(unknownHintOfficialAccount.modelVendor, 'Acme Labs')
  assert.equal(unknownHintOfficialAccount.publisherKind, 'community')
  // Empty hint behaves like an online (no-hint) classification.
  assert.equal(classifyProvenance({ repoId: 'unsloth/Qwen4-35B-A3B-GGUF', name: 'Qwen4-35B-A3B', vendorHint: '  ' }).modelVendor, 'Qwen')
})

test('online inference: reviewer cases for Gemma, SmolVLM, Llama, Mistral, Phi, gpt-oss', () => {
  const check = (repoId: string, publisher: string, modelVendor: string | undefined, kind: 'official' | 'community') => {
    const name = repoId.slice(repoId.indexOf('/') + 1)
    const p = classifyProvenance({ repoId, name, tags: ['gguf'] })
    assert.deepEqual(
      { publisher: p.publisher, modelVendor: p.modelVendor, publisherKind: p.publisherKind },
      { publisher, modelVendor, publisherKind: kind },
      repoId,
    )
    return p
  }

  check('unsloth/gemma-3-1b-it-GGUF', 'unsloth', 'Google', 'community')
  check('google/gemma-3-4b-it', 'google', 'Google', 'official')
  check('google/gemma-3-1b-it-GGUF', 'google', 'Google', 'official')
  check('unsloth/gemma-3-4b-it-GGUF', 'unsloth', 'Google', 'community')
  check('ggml-org/SmolVLM-256M-Instruct-GGUF', 'ggml-org', 'Hugging Face', 'community')
  check('ggml-org/SmolVLM2-2.2B-Instruct-GGUF', 'ggml-org', 'Hugging Face', 'community')
  check('HuggingFaceTB/SmolVLM-256M-Instruct-GGUF', 'HuggingFaceTB', 'Hugging Face', 'official')
  check('HuggingFaceTB/SmolLM2-1.7B-Instruct', 'HuggingFaceTB', 'Hugging Face', 'official')
  check('unsloth/SmolLM2-1.7B-Instruct-GGUF', 'unsloth', 'Hugging Face', 'community')
  check('unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF', 'unsloth', 'DeepSeek', 'community')
  check('unsloth/DeepSeek-R1-Distill-Llama-8B-GGUF', 'unsloth', 'DeepSeek', 'community')
  check('deepseek-ai/DeepSeek-R1-Distill-Qwen-7B-GGUF', 'deepseek-ai', 'DeepSeek', 'official')
  check('deepseek-ai/DeepSeek-V4.1-Flash-1214-GGUF', 'deepseek-ai', 'DeepSeek', 'official')
  check('bartowski/Meta-Llama-3.1-8B-Instruct-GGUF', 'bartowski', 'Meta', 'community')
  check('bartowski/Llama-3.2-3B-Instruct-GGUF', 'bartowski', 'Meta', 'community')
  check('meta-llama/Llama-3.1-8B-Instruct', 'meta-llama', 'Meta', 'official')
  check('unsloth/Llama-3.2-1B-Instruct-GGUF', 'unsloth', 'Meta', 'community')
  check('bartowski/Mistral-7B-Instruct-v0.3-GGUF', 'bartowski', 'Mistral', 'community')
  check('unsloth/Mistral-Small-3.2-24B-Instruct-2506-GGUF', 'unsloth', 'Mistral', 'community')
  check('unsloth/Devstral-Small-2-24B-Instruct-2512-GGUF', 'unsloth', 'Mistral', 'community')
  check('mistralai/Mistral-7B-Instruct-v0.3', 'mistralai', 'Mistral', 'official')
  check('unsloth/Phi-4-mini-instruct-GGUF', 'unsloth', 'Microsoft', 'community')
  check('bartowski/microsoft_Phi-4-mini-instruct-GGUF', 'bartowski', 'Microsoft', 'community')
  check('microsoft/Phi-4-mini-instruct', 'microsoft', 'Microsoft', 'official')
  check('unsloth/gpt-oss-20b-GGUF', 'unsloth', 'OpenAI', 'community')
  check('ggml-org/gpt-oss-20b-GGUF', 'ggml-org', 'OpenAI', 'community')
  check('openai/gpt-oss-20b', 'openai', 'OpenAI', 'official')

  // Optional registry extras.
  check('nvidia/Nemotron-4-340B-Instruct', 'nvidia', 'NVIDIA', 'official')
  check('unsloth/Nemotron-3.5-Bolt-E4B-GGUF', 'unsloth', 'NVIDIA', 'community')
  check('zai-org/GLM-4.7-Flash', 'zai-org', 'Zhipu', 'official')
  check('unsloth/GLM-4.7-Flash-GGUF', 'unsloth', 'Zhipu', 'community')
  check('thudm/GLM-4-9B-Chat', 'thudm', 'Zhipu', 'official')
  check('moonshotai/Kimi-K2-Instruct', 'moonshotai', 'Moonshot AI', 'official')
  check('unsloth/Kimi-K2-Instruct-GGUF', 'unsloth', 'Moonshot AI', 'community')
  check('ibm-granite/granite-3.1-8b-instruct', 'ibm-granite', 'IBM', 'official')
  check('ibm/granite-3.1-8b-instruct', 'ibm', 'IBM', 'official')
  check('unsloth/granite-3.1-8b-instruct-GGUF', 'unsloth', 'IBM', 'community')
  check('allenai/OLMo-2-1124-7B-Instruct', 'allenai', 'AllenAI', 'official')
  check('unsloth/OLMo-2-1124-7B-Instruct-GGUF', 'unsloth', 'AllenAI', 'community')
  check('OpenBMB/MiniCPM5-15B', 'OpenBMB', 'OpenBMB', 'official')
  check('unsloth/MiniCPM5-15B-GGUF', 'unsloth', 'OpenBMB', 'community')
  check('OpenGVLab/InternVL3-8B', 'OpenGVLab', 'OpenGVLab', 'official')
  check('unsloth/InternVL3-8B-GGUF', 'unsloth', 'OpenGVLab', 'community')
})

test('unknown brands / near-miss names: no fabricated vendor; never official for community accounts', () => {
  const unknownCases = [
    // personal upload with no recognizable brand
    ['someone/My-Tiny-Chat-GGUF', 'My-Tiny-Chat'],
    ['liu19750505/QwenFree-Chat', 'QwenFree-Chat'], // not Qwen<digit> / QwQ / Qwen token
    ['org/Storyteller-7B-GGUF', 'Storyteller-7B'],
    ['org/PhiGraphics-GGUF', 'PhiGraphics'], // "phi" embedded in a word
    ['org/Graphite-7B-GGUF', 'Graphite-7B'], // not granite
    ['ollama/Ollama-Companion-GGUF', 'Ollama-Companion'], // "ollama" is not "llama"
    ['org/TinyLlama-1.1B-Chat-GGUF', 'TinyLlama-1.1B-Chat'], // TinyLlama is a separate community project
    ['org/GlassModel-GGUF', 'GlassModel'], // starts like GLM but not a GLM token
    ['org/LlamaGen-3B-GGUF', 'LlamaGen-3B'], // llama followed by a letter, not a version token
  ]
  for (const [repoId, name] of unknownCases) {
    const p = classifyProvenance({ repoId, name })
    assert.equal(p.publisher, repoId.slice(0, repoId.indexOf('/')), repoId)
    assert.equal(p.publisherKind, 'community', repoId)
  }
  for (const [repoId, name] of unknownCases.filter(([repoId]) => !repoId.startsWith('ollama/') && !repoId.startsWith('org/GlassModel'))) {
    assert.equal(classifyProvenance({ repoId, name }).modelVendor, undefined, `${repoId} should not be assumed to be any vendor`)
  }
  // `ollama/...` is still a community publisher, never Meta; similarly unknown.
  assert.equal(classifyProvenance({ repoId: 'ollama/Ollama-Companion-GGUF', name: 'Ollama-Companion' }).modelVendor, undefined)
  assert.equal(classifyProvenance({ repoId: 'org/GlassModel-GGUF', name: 'GlassModel' }).modelVendor, undefined)

  // A community account is never `official`, even with a vendor-ish name.
  assert.equal(classifyProvenance({ repoId: 'Qwen-Fan/Qwen3-8B-GGUF', name: 'Qwen3-8B-GGUF' }).publisherKind, 'community')
  assert.equal(classifyProvenance({ repoId: 'Qwen-Fan/Qwen3-8B-GGUF', name: 'Qwen3-8B-GGUF' }).modelVendor, 'Qwen')
  assert.equal(classifyProvenance({ repoId: 'meta-llama-fan/Llama-3-GGUF', name: 'Llama-3-GGUF' }).publisherKind, 'community')
  assert.equal(classifyProvenance({ repoId: 'not-qwen/Qwen3-8B-GGUF', name: 'Qwen3-8B-GGUF' }).publisherKind, 'community')

  // Invalid repo ids never claim official or fabricate a publisher.
  const invalid = classifyProvenance({ repoId: 'no-slash-Qwen3-8B', name: 'Qwen3-8B' })
  assert.equal(invalid.publisher, undefined)
  assert.equal(invalid.publisherKind, 'community')
  assert.equal(invalid.modelVendor, 'Qwen', 'brand can still be inferred from the name')

  const empty = classifyProvenance({ repoId: '', name: '' })
  assert.deepEqual(empty, { publisherKind: 'community' })
})

test('official accounts and registry sanity', () => {
  assert.equal(officialVendorRuleForPublisher('Qwen')?.vendor, 'Qwen')
  assert.equal(officialVendorRuleForPublisher('qwen')?.vendor, 'Qwen')
  assert.equal(officialVendorRuleForPublisher('QwenLM')?.vendor, 'Qwen')
  assert.equal(officialVendorRuleForPublisher('unsloth'), undefined)
  assert.equal(officialVendorRuleForPublisher('deepseek-ai')?.vendor, 'DeepSeek')
  assert.equal(officialVendorRuleForPublisher('meta-llama')?.vendor, 'Meta')
  assert.equal(officialVendorRuleForPublisher('meta'), undefined, '"meta" is a curated hint, not an official account')
  assert.equal(officialVendorRuleForPublisher('huggingface')?.vendor, 'Hugging Face')
  assert.equal(officialVendorRuleForPublisher('HuggingFaceTB')?.vendor, 'Hugging Face')
  assert.equal(officialVendorRuleForPublisher('google-deepmind')?.vendor, 'Google')
  assert.equal(officialVendorRuleForPublisher('mistralai')?.vendor, 'Mistral')
  assert.equal(officialVendorRuleForPublisher('microsoft')?.vendor, 'Microsoft')
  assert.equal(officialVendorRuleForPublisher('openai')?.vendor, 'OpenAI')
  assert.equal(officialVendorRuleForPublisher(undefined), undefined)

  // Registry invariants: canonical vendors are unique; every official handle
  // belongs to exactly one rule; curated vendor names all resolve.
  const vendors = VENDOR_RULES.map(rule => rule.vendor)
  assert.equal(new Set(vendors).size, vendors.length)
  const handles = VENDOR_RULES.flatMap(rule => rule.officialHandles)
  assert.equal(new Set(handles).size, handles.length, 'official handles must not collide')
  for (const name of ['Qwen', 'DeepSeek', 'Meta', 'Google', 'Mistral', 'Microsoft', 'OpenAI', 'Hugging Face']) {
    assert.ok(resolveVendorHint(name), `curated vendor ${name} must resolve`)
  }
  for (const rule of VENDOR_RULES) {
    assert.ok(rule.officialHandles.length > 0, rule.vendor)
    assert.ok(rule.pattern instanceof RegExp)
    for (const handle of rule.officialHandles) assert.equal(handle, handle.toLowerCase())
    // Display names are also accepted as curated hints (but are not accounts).
    assert.equal(resolveVendorHint(rule.vendor)?.vendor, rule.vendor, `vendor alias ${rule.vendor}`)
  }
  assert.equal(inferVendorRule('unsloth/Qwen4-35B-A3B-GGUF')?.vendor, 'Qwen')
  assert.equal(inferVendorRule('nothing recognizable'), undefined)
  // Deterministic: repeated calls agree.
  const repoId = 'ggml-org/SmolVLM-256M-Instruct-GGUF'
  assert.deepEqual(classifyProvenance({ repoId }), classifyProvenance({ repoId }))
  // @ts-expect-error guard: classifier tolerates malformed input at runtime
  assert.deepEqual(classifyProvenance(null), { publisherKind: 'community' })
})

test('installed-model views derive provenance on read without persisting it', () => {
  const base: InstalledModel = {
    id: 'm',
    name: 'Model',
    source: 'curated',
    files: [{ role: 'model', path: 'C:/models/m.gguf', sizeBytes: 1024 }],
    primaryFile: 'C:/models/m.gguf',
    contextWindow: 4096,
    maxTokens: 512,
    mode: 'light',
    sizeBytes: 1024,
    managed: true,
    verified: true,
    installedAt: '2026-12-19T00:00:00.000Z',
  }
  // Only `states()` is read by modelView; the runtime itself is not started.
  const runtime = { states: () => ({}) } as never

  const curatedCommunity = modelView({ ...base, repoId: 'ggml-org/Qwen2.5-VL-3B-Instruct-GGUF', vendor: 'Qwen' }, runtime)
  assert.equal(curatedCommunity.publisher, 'ggml-org')
  assert.equal(curatedCommunity.modelVendor, 'Qwen')
  assert.equal(curatedCommunity.publisherKind, 'community')
  assert.equal(curatedCommunity.runtimeStatus, 'unloaded')

  const curatedOfficial = modelView({ ...base, repoId: 'Qwen/Qwen3-8B-GGUF', vendor: 'Qwen' }, runtime)
  assert.equal(curatedOfficial.publisher, 'Qwen')
  assert.equal(curatedOfficial.modelVendor, 'Qwen')
  assert.equal(curatedOfficial.publisherKind, 'official')

  const onlineCommunity = modelView({ ...base, id: 'o', source: 'huggingface', repoId: 'unsloth/Qwen4-35B-A3B-GGUF', vendor: 'unsloth' }, runtime)
  assert.equal(onlineCommunity.publisher, 'unsloth')
  assert.equal(onlineCommunity.modelVendor, 'Qwen')
  assert.equal(onlineCommunity.publisherKind, 'community')

  for (const source of ['local', 'url'] as const) {
    const imported = modelView({ ...base, id: source, source }, runtime)
    assert.equal(imported.publisher, undefined)
    assert.equal(imported.modelVendor, undefined)
    assert.equal(imported.publisherKind, undefined)
  }
})
