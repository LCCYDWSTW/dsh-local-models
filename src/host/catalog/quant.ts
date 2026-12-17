/**
 * Pure helpers for understanding GGUF repository files: quantization labels,
 * split shards, auxiliary files, and human-friendly model names / parameter
 * counts. No I/O and no network here, so this module is cheap to unit test.
 */
import type { CatalogFile, QuantVariant } from '../../shared/contracts.js'

export interface ParsedGgufFile {
  /** Canonical quant label, e.g. Q4_K_M, IQ4_XS, UD-Q4_K_XL, Q8_0, BF16. */
  quant: string
  /** Repository directory that contains the file ('' for repository root). */
  directory: string
  /** 1-based shard index when the file name ends with -00001-of-00003. */
  shardIndex?: number
  /** Total shards when the file name ends with -00001-of-00003. */
  shardTotal?: number
  /** File name without .gguf and without the shard suffix. */
  baseStem: string
}

/**
 * Known quant tokens. Order matters: longer forms first so that MXFP4_MOE is
 * not truncated to MXFP4 and IQ4_XS wins over a bare Q4.
 */
const QUANT_TOKEN = /(?:^|[-_.])((?:UD[-_])?(?:MXFP4(?:_MOE)?|IQ\d(?:_[A-Z0-9]{1,4})*|TQ\d(?:_[A-Z0-9]{1,4})*|Q\d(?:_[A-Z0-9]{1,4})*|BF16|F16|F32))(?:[-_.]|$)/gi

export const PREFERRED_QUANTS: readonly string[] = [
  'Q4_K_M',
  'UD-Q4_K_XL',
  'Q4_K_S',
  'UD-Q4_K_M',
  'Q5_K_M',
  'UD-Q5_K_XL',
  'Q4_K_XL',
  'Q5_K_S',
  'Q6_K',
  'UD-Q6_K_XL',
  'Q8_0',
  'UD-Q8_K_XL',
  'Q3_K_M',
  'IQ4_XS',
  'Q4_0',
  'Q5_0',
  'F16',
  'BF16',
  'F32',
]

function canonicalQuant(token: string): string {
  const upper = token.toUpperCase()
  return upper.startsWith('UD_') ? `UD-${upper.slice(3)}` : upper
}

/** Extract the right-most quant token from a file base name or directory. */
export function extractQuantToken(text: string): string | undefined {
  const source = text.replace(/\.gguf$/i, '')
  const re = new RegExp(QUANT_TOKEN.source, 'gi')
  let found: string | undefined
  let match: RegExpExecArray | null
  while ((match = re.exec(source)) !== null) {
    if (match[1]) found = canonicalQuant(match[1])
    if (match.index === re.lastIndex) re.lastIndex += 1
  }
  return found
}

/** True for GGUF files that are not standalone chat models (projectors, MTP heads...). */
export function isAuxiliaryGgufPath(path: string): boolean {
  const lower = path.replace(/\\/g, '/').toLowerCase()
  if (!lower.endsWith('.gguf')) return false
  if (/(^|[-_./])mmproj|projector/.test(lower)) return true
  if (/(^|[-_./])mtp([-_.]|$)/.test(lower)) return true
  if (/dflash/.test(lower)) return true
  return false
}

/**
 * Parse a repository GGUF path into a quant group hint and optional shard
 * information. Returns undefined for non-GGUF, auxiliary, or unlabelled files.
 */
export function parseGgufPath(path: string): ParsedGgufFile | undefined {
  if (typeof path !== 'string') return undefined
  const normalized = path.replace(/\\/g, '/')
  if (!normalized.toLowerCase().endsWith('.gguf')) return undefined
  if (isAuxiliaryGgufPath(normalized)) return undefined

  const parts = normalized.split('/')
  const base = parts.pop() ?? ''
  const directory = parts.join('/')
  const lowerBase = base.toLowerCase()

  let shardIndex: number | undefined
  let shardTotal: number | undefined
  const shardMatch = /[-_.](\d{5})-of-(\d{5})\.gguf$/i.exec(base)
  if (shardMatch) {
    shardIndex = Number(shardMatch[1])
    shardTotal = Number(shardMatch[2])
    if (!Number.isInteger(shardIndex) || !Number.isInteger(shardTotal) || shardIndex < 1 || shardTotal < 1 || shardIndex > shardTotal) {
      return undefined
    }
  }
  const baseStem = base
    .replace(/\.gguf$/i, '')
    .replace(/[-_.]\d{5}-of-\d{5}$/i, '')

  let quant = extractQuantToken(baseStem)
  if (quant === undefined && directory.length > 0) {
    const segments = directory.split('/').filter(Boolean).reverse()
    for (const segment of segments) {
      const candidate = extractQuantToken(segment)
      if (candidate !== undefined) {
        quant = candidate
        break
      }
    }
  }
  if (quant === undefined) return undefined
  if (lowerBase.length === 0) return undefined
  return { quant, directory, shardIndex, shardTotal, baseStem }
}

interface GroupFile extends ParsedGgufFile {
  file: CatalogFile
}

interface VariantGroup {
  quant: string
  directory: string
  files: GroupFile[]
  sharded: boolean
  shardTotal?: number
}

function preferenceIndex(quant: string): number {
  const index = PREFERRED_QUANTS.indexOf(quant)
  return index < 0 ? PREFERRED_QUANTS.length : index
}

function cloneCatalogFile(file: CatalogFile): CatalogFile {
  return {
    path: file.path,
    sizeBytes: file.sizeBytes,
    ...(file.sha256 ? { sha256: file.sha256.toLowerCase() } : {}),
  }
}

/**
 * Group repository files into selectable quantization variants.
 *
 * - Shards named `*-00001-of-0000N.gguf` are grouped as one variant; an
 *   incomplete or inconsistent shard set is dropped rather than offered as a
 *   half-downloadable model.
 * - mmproj projectors, MTP/dflash drafter files and unlabelled GGUF files are
 *   skipped.
 * - The recommended variant is the first in PREFERRED_QUANTS order; variants
 *   are returned in that preference order (unknown quants afterwards, by size).
 */
export function groupQuantVariants(files: readonly CatalogFile[]): QuantVariant[] {
  const shardGroups = new Map<string, VariantGroup>()
  const singleGroups: VariantGroup[] = []

  for (const file of Array.isArray(files) ? files : []) {
    if (file === null || typeof file !== 'object') continue
    if (typeof file.path !== 'string' || !Number.isFinite(file.sizeBytes) || file.sizeBytes <= 0) continue
    const parsed = parseGgufPath(file.path)
    if (parsed === undefined) continue
    const item: GroupFile = { ...parsed, file }
    if (parsed.shardIndex !== undefined && parsed.shardTotal !== undefined) {
      const key = `${parsed.quant}\u0000${parsed.directory.toLowerCase()}\u0000${parsed.shardTotal}`
      let group = shardGroups.get(key)
      if (group === undefined) {
        group = { quant: parsed.quant, directory: parsed.directory, files: [], sharded: true, shardTotal: parsed.shardTotal }
        shardGroups.set(key, group)
      }
      group.files.push(item)
    } else {
      singleGroups.push({ quant: parsed.quant, directory: parsed.directory, files: [item], sharded: false })
    }
  }

  const complete: VariantGroup[] = []
  for (const group of shardGroups.values()) {
    const total = group.shardTotal ?? 0
    if (total < 1 || group.files.length !== total) continue
    const seen = new Set<number>()
    let valid = true
    for (const file of group.files) {
      const index = file.shardIndex ?? 0
      if (index < 1 || index > total || seen.has(index)) {
        valid = false
        break
      }
      seen.add(index)
    }
    if (!valid || seen.size !== total) continue
    group.files.sort((a, b) => (a.shardIndex ?? 0) - (b.shardIndex ?? 0))
    complete.push(group)
  }
  complete.push(...singleGroups)

  // Quants appearing more than once (e.g. two directories) get stable ids.
  const quantCounts = new Map<string, number>()
  for (const group of complete) quantCounts.set(group.quant, (quantCounts.get(group.quant) ?? 0) + 1)

  interface Built {
    variant: QuantVariant
    pref: number
    order: number
  }
  const built: Built[] = []
  const usedIds = new Set<string>()
  const usedLabels = new Set<string>()
  let order = 0

  for (const group of complete) {
    const duplicateQuant = (quantCounts.get(group.quant) ?? 0) > 1
    let id = group.quant
    let label = group.quant
    if (duplicateQuant) {
      const hint = (group.directory || group.files[0]?.baseStem || 'root').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'root'
      id = `${group.quant}@${hint}`
      label = `${group.quant} · ${hint}`
      let n = 2
      while (usedIds.has(id)) {
        id = `${group.quant}@${hint}-${n}`
        n += 1
      }
    }
    while (usedIds.has(id)) {
      id = `${id}-${usedIds.size + 1}`
    }
    if (usedLabels.has(label)) {
      let n = 2
      const baseLabel = label
      while (usedLabels.has(label)) {
        label = `${baseLabel} (${n})`
        n += 1
      }
    }
    usedIds.add(id)
    usedLabels.add(label)

    const orderedFiles = [...group.files].sort((a, b) => {
      if (group.sharded) return (a.shardIndex ?? 0) - (b.shardIndex ?? 0)
      return a.file.path.localeCompare(b.file.path)
    })
    const variantFiles = orderedFiles.map(item => cloneCatalogFile(item.file))
    const sizeBytes = variantFiles.reduce((sum, file) => sum + file.sizeBytes, 0)
    const anySha = variantFiles.some(file => Boolean(file.sha256))
    const notes: string[] = []
    if (group.sharded) notes.push(`共 ${variantFiles.length} 个分片，需全部下载`)
    if (!anySha) notes.push('源未提供 SHA-256，下载完成后无法做完整性校验')
    built.push({
      variant: {
        id,
        label,
        files: variantFiles,
        sizeBytes,
        ...(notes.length > 0 ? { note: notes.join('；') } : {}),
      },
      pref: preferenceIndex(group.quant),
      order: order++,
    })
  }

  built.sort((a, b) => {
    if (a.pref !== b.pref) return a.pref - b.pref
    if (a.variant.sizeBytes !== b.variant.sizeBytes) return a.variant.sizeBytes - b.variant.sizeBytes
    return a.order - b.order
  })

  return built.map((item, index) => {
    const variant: QuantVariant = { ...item.variant, files: item.variant.files.map(file => ({ ...file })) }
    if (index === 0) {
      variant.recommended = true
      variant.note = variant.note ? `推荐；${variant.note}` : '推荐'
    }
    return variant
  })
}

/** Return the recommended variant (or the first one when none is marked). */
export function pickRecommendedVariant(variants: readonly QuantVariant[]): QuantVariant | undefined {
  return variants.find(variant => variant.recommended) ?? variants[0]
}

/** Strip a repository prefix and a trailing -GGUF suffix for display. */
export function displayModelName(value: string): string {
  const base = value.includes('/') ? value.slice(value.lastIndexOf('/') + 1) : value
  const stripped = base
    .replace(/\.gguf$/i, '')
    .replace(/[-_.]gguf$/i, '')
    .trim()
  return stripped || base || value
}

/** Guess a parameter count such as 8B / 0.5B / 30B-A3B from a name. */
export function guessParams(name: string): string | undefined {
  const re = /(?:^|[-_ .])(\d+(?:\.\d+)?)\s*([bm])(?=$|[-_ .])/gi
  let found: string | undefined
  let match: RegExpExecArray | null
  while ((match = re.exec(name)) !== null) {
    if (match[1] && match[2]) found = `${match[1]}${match[2].toUpperCase()}`
    if (match.index === re.lastIndex) re.lastIndex += 1
  }
  return found
}

/** Format a raw parameter count (e.g. 56376690560 → 56.4B). */
export function formatParamCount(count: unknown): string | undefined {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) return undefined
  const units: Array<[number, string]> = [
    [1_000_000_000_000, 'T'],
    [1_000_000_000, 'B'],
    [1_000_000, 'M'],
  ]
  for (const [divisor, suffix] of units) {
    if (count >= divisor) return `${(count / divisor).toFixed(1).replace(/\.0$/, '')}${suffix}`
  }
  return String(Math.round(count))
}
