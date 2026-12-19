/**
 * Pure publisher / original-vendor recognition for catalog results.
 *
 * `publisher` is always the repository owner (the uploader account).
 * `modelVendor` is the original model brand when we can identify it with a
 * known rule; `publisherKind` is `official` only when the repository owner is
 * one of that vendor's own accounts. Everything else — community quantizers,
 * labs, individuals, and anything we cannot identify — is `community`.
 * No network / filesystem access here; the registry is data, not truth about
 * every model in the world, so unknown brands are left undefined.
 */
import type { PublisherKind } from '../../shared/contracts.js'

export interface VendorRule {
  id: string
  /** Canonical display name shown as the model brand (e.g. `Qwen`). */
  vendor: string
  /** Account handles (lowercase) that count as this vendor's official publisher. */
  officialHandles: readonly string[]
  /** Brand/family pattern tested against lowercased name + repoId + tags. */
  pattern: RegExp
  /** Additional names/aliases (lowercase) accepted as a curated vendor hint. */
  aliases: readonly string[]
}

/**
 * Order matters for pattern inference: more specific family names first.
 * DeepSeek precedes Qwen so `DeepSeek-R1-Distill-Qwen-7B` (a DeepSeek model
 * distilled from Qwen) resolves to DeepSeek, while `Qwen3-8B` stays Qwen.
 * Official publisher handles are looked up separately and always win.
 */
export const VENDOR_RULES: readonly VendorRule[] = [
  {
    id: 'deepseek',
    vendor: 'DeepSeek',
    officialHandles: ['deepseek-ai', 'deepseek'],
    pattern: /deepseek/i,
    aliases: ['deepseek', 'deepseek ai', 'deepseek-ai'],
  },
  {
    id: 'qwen',
    vendor: 'Qwen',
    officialHandles: ['qwen', 'qwenlm'],
    pattern: /(?:^|[^a-z0-9])qwen(?:\d|[._-]|$)|(?:^|[^a-z0-9])qwq(?:\d|[._-]|$)/i,
    aliases: ['qwen', 'qwenlm', 'qwen lm', 'tongyi qianwen', 'alibaba qwen'],
  },
  {
    id: 'meta',
    vendor: 'Meta',
    officialHandles: ['meta-llama'],
    // Boundary guards keep `ollama` / `tinyllama` from being called Meta.
    pattern: /(?:^|[^a-z0-9])(?:code)?llama(?:\d|[._-]|$)/i,
    aliases: ['meta', 'meta llama', 'meta-llama', 'llama'],
  },
  {
    id: 'google',
    vendor: 'Google',
    officialHandles: ['google', 'google-deepmind'],
    // Covers gemma, paligemma, recurrentgemma, codegemma, shieldgemma, medgemma, …
    pattern: /gemma/i,
    aliases: ['google', 'google deepmind', 'google-deepmind', 'gemma'],
  },
  {
    id: 'mistral',
    vendor: 'Mistral',
    officialHandles: ['mistralai'],
    pattern: /mistral|mixtral|codestral|devstral|magistral|mathstral|pixtral|ministral/i,
    aliases: ['mistral', 'mistral ai', 'mistralai'],
  },
  {
    id: 'microsoft',
    vendor: 'Microsoft',
    officialHandles: ['microsoft'],
    pattern: /(?:^|[^a-z0-9])phi[-_.](?:\d+(?:\.\d+)?|mini|vision|small|medium|multimodal|reasoning)(?=$|[^a-z0-9])/i,
    aliases: ['microsoft', 'phi', 'microsoft phi'],
  },
  {
    id: 'openai',
    vendor: 'OpenAI',
    officialHandles: ['openai'],
    pattern: /gpt[-_.]?oss/i,
    aliases: ['openai', 'gpt-oss', 'gpt oss'],
  },
  {
    id: 'huggingface',
    vendor: 'Hugging Face',
    officialHandles: ['huggingfacetb', 'huggingface'],
    pattern: /smolvlm|smollm|idefics/i,
    aliases: ['hugging face', 'huggingface', 'huggingfacetb', 'huggingface tb', 'smolvlm', 'smollm'],
  },
  {
    id: 'opengvlab',
    vendor: 'OpenGVLab',
    officialHandles: ['opengvlab'],
    pattern: /internvl/i,
    aliases: ['opengvlab', 'internvl'],
  },
  {
    id: 'openbmb',
    vendor: 'OpenBMB',
    officialHandles: ['openbmb'],
    pattern: /minicpm/i,
    aliases: ['openbmb', 'minicpm'],
  },
  {
    id: 'nvidia',
    vendor: 'NVIDIA',
    officialHandles: ['nvidia'],
    pattern: /nemotron/i,
    aliases: ['nvidia', 'nemotron'],
  },
  {
    id: 'ibm',
    vendor: 'IBM',
    officialHandles: ['ibm', 'ibm-granite'],
    pattern: /granite/i,
    aliases: ['ibm', 'ibm granite', 'ibm-granite', 'granite'],
  },
  {
    id: 'moonshot',
    vendor: 'Moonshot AI',
    officialHandles: ['moonshotai'],
    pattern: /(?:^|[^a-z0-9])kimi(?:\d|[-_.]|$)|moonshot/i,
    aliases: ['moonshot ai', 'moonshotai', 'moonshot', 'kimi'],
  },
  {
    id: 'zhipu',
    vendor: 'Zhipu',
    officialHandles: ['zai-org', 'zhipuai', 'thudm'],
    pattern: /(?:^|[^a-z0-9])(?:chat)?glm(?:\d|[-_.]|$)/i,
    aliases: ['zhipu', 'zhipu ai', 'z.ai', 'zai-org', 'thudm', 'glm', 'chatglm'],
  },
  {
    id: 'allenai',
    vendor: 'AllenAI',
    officialHandles: ['allenai'],
    pattern: /(?:^|[^a-z0-9])(?:olmoe?|molmo)(?:\d|[-_.]|$)/i,
    aliases: ['allenai', 'allen ai', 'olmo', 'molmo'],
  },
]

const RULES_BY_HANDLE = new Map<string, VendorRule>()
const RULES_BY_ALIAS = new Map<string, VendorRule>()

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

for (const rule of VENDOR_RULES) {
  for (const handle of rule.officialHandles) {
    const key = normalizeKey(handle)
    if (!RULES_BY_HANDLE.has(key)) RULES_BY_HANDLE.set(key, rule)
  }
  for (const alias of [rule.id, rule.vendor, ...rule.aliases]) {
    const key = normalizeKey(alias)
    if (key && !RULES_BY_ALIAS.has(key)) RULES_BY_ALIAS.set(key, rule)
  }
}

export interface ProvenanceInput {
  repoId: string
  name?: string
  /** Curated catalog vendor value (brand hint), e.g. `Qwen`, `Hugging Face`. */
  vendorHint?: string
  /** Optional tags; used to infer a brand when name/repoId are inconclusive. */
  tags?: readonly string[]
}

export interface Provenance {
  /** Repository owner exactly as written in repoId (`owner/name`). */
  publisher?: string
  /** Original model vendor/brand, only when known or explicitly hinted. */
  modelVendor?: string
  publisherKind: PublisherKind
}

/**
 * Owner segment of `owner/name`, preserving original case. Returns undefined
 * for anything that is not a two-segment, whitespace-free repository id.
 */
export function publisherFromRepoId(repoId: string): string | undefined {
  if (typeof repoId !== 'string') return undefined
  const trimmed = repoId.trim()
  const match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(trimmed)
  return match ? match[1] : undefined
}

/** Resolve a curated vendor/brand hint through canonical names and aliases. */
export function resolveVendorHint(hint: string | undefined): VendorRule | undefined {
  if (typeof hint !== 'string') return undefined
  const key = normalizeKey(hint)
  if (!key) return undefined
  return RULES_BY_ALIAS.get(key)
}

/** Rule whose official account handles include this publisher, if any. */
export function officialVendorRuleForPublisher(publisher: string | undefined): VendorRule | undefined {
  if (typeof publisher !== 'string') return undefined
  const key = normalizeKey(publisher)
  if (!key) return undefined
  return RULES_BY_HANDLE.get(key)
}

/** First vendor rule whose family pattern matches the given text. */
export function inferVendorRule(text: string): VendorRule | undefined {
  if (typeof text !== 'string' || !text) return undefined
  const lower = text.toLowerCase()
  for (const rule of VENDOR_RULES) {
    if (rule.pattern.test(lower)) return rule
  }
  return undefined
}

/**
 * Classify one repository into publisher / original vendor / kind.
 *
 * - With `vendorHint` (curated): brand comes from the hint (canonical rule or
 *   the supplied label for unknown brands); `official` only when the repo
 *   owner is an official handle of that hinted brand.
 * - Without a hint (online): an official publisher account identifies its own
 *   vendor; otherwise pattern inference picks the original brand (community).
 *   No match → no `modelVendor`; never fabricate a vendor.
 */
export function classifyProvenance(input: ProvenanceInput): Provenance {
  if (input === null || typeof input !== 'object') return { publisherKind: 'community' }
  const repoId = typeof input.repoId === 'string' ? input.repoId : ''
  const publisher = publisherFromRepoId(repoId)
  const publisherKey = publisher?.toLowerCase()
  const hint = typeof input.vendorHint === 'string' ? input.vendorHint.trim() : ''

  if (hint) {
    const rule = resolveVendorHint(hint)
    if (rule !== undefined) {
      const official = publisherKey !== undefined && rule.officialHandles.includes(publisherKey)
      return {
        ...(publisher !== undefined ? { publisher } : {}),
        modelVendor: rule.vendor,
        publisherKind: official ? 'official' : 'community',
      }
    }
    // Unknown brand hint: keep the supplied label, but never claim official.
    return {
      ...(publisher !== undefined ? { publisher } : {}),
      modelVendor: hint.replace(/\s+/g, ' '),
      publisherKind: 'community',
    }
  }

  const officialRule = publisherKey !== undefined ? RULES_BY_HANDLE.get(publisherKey) : undefined
  if (officialRule !== undefined) {
    return {
      ...(publisher !== undefined ? { publisher } : {}),
      modelVendor: officialRule.vendor,
      publisherKind: 'official',
    }
  }

  const tagsText = Array.isArray(input.tags)
    ? input.tags.filter((tag): tag is string => typeof tag === 'string').join(' ')
    : ''
  const name = typeof input.name === 'string' ? input.name : ''
  const inferred = inferVendorRule(`${name} ${repoId} ${tagsText}`)
  return {
    ...(publisher !== undefined ? { publisher } : {}),
    ...(inferred !== undefined ? { modelVendor: inferred.vendor } : {}),
    publisherKind: 'community',
  }
}
