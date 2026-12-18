#!/usr/bin/env node
/**
 * Build the bundled offline curated catalog.
 *
 * For every seed the script fetches live metadata from Hugging Face and
 * ModelScope, pins the current commit, collects every `.gguf` file with its
 * size and SHA-256, and requires both hubs to agree byte-for-byte on the file
 * set before writing `src/host/curated-data.ts`.
 *
 * Usage:
 *   node scripts/build-curated.mjs
 *   HF_ENDPOINT=https://hf-mirror.com node scripts/build-curated.mjs
 *   node scripts/build-curated.mjs --hf-endpoint https://huggingface.co --out src/host/curated-data.ts
 *   node scripts/build-curated.mjs --only Qwen/Qwen3-8B-GGUF
 *
 * No tokens are required: every seeded repository is public. Tokens (if set
 * in HF_TOKEN / MODELSCOPE_API_TOKEN) are only sent to the matching first-party
 * origin, never to a redirect target or another host.
 */
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_OUT = path.join(ROOT, 'src/host/curated-data.ts')
const UA = 'dsh-local-models/1.0 (+https://github.com/LCCYDWSTW/dsh-local-models) curated-builder'

const args = process.argv.slice(2)
function argValue(name, fallback = '') {
  const eq = args.find(item => item.startsWith(`${name}=`))
  if (eq) return eq.slice(name.length + 1)
  const idx = args.indexOf(name)
  if (idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1]
  return fallback
}
const HF_ENDPOINT = (argValue('--hf-endpoint', process.env.HF_ENDPOINT || 'https://huggingface.co')).replace(/\/+$/, '')
const MS_ENDPOINT = (argValue('--ms-endpoint', process.env.MODELSCOPE_ENDPOINT || 'https://www.modelscope.cn')).replace(/\/+$/, '')
const OUT = path.resolve(ROOT, argValue('--out', DEFAULT_OUT))
const ONLY = argValue('--only', '')
const TIMEOUT_MS = Number(argValue('--timeout-ms', '25000')) || 25000

const HF_TOKEN = (process.env.HF_TOKEN || '').trim()
const MS_TOKEN = (process.env.MODELSCOPE_API_TOKEN || '').trim()

/**
 * The curated catalog: public GGUF models including paired vision models. A
 * vision seed needs at least one `mmproj` projector in its file list; the
 * runtime passes that projector to llama-server and the adapter advertises
 * image input for the installed model.
 */
export const SEEDS = [
  {
    id: 'qwen3-8b',
    repoId: 'Qwen/Qwen3-8B-GGUF',
    name: 'Qwen3-8B',
    vendor: 'Qwen',
    family: 'Qwen3',
    params: '8B',
    description: '通义千问 Qwen3 8B 官方 GGUF：中文与通用对话均衡，Apache-2.0 许可；推荐 4-bit 量化，适合 8–16GB 内存的机器。',
    tags: ['qwen', 'qwen3', 'chat', 'multilingual'],
  },
  {
    id: 'qwen2.5-0.5b-instruct',
    repoId: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF',
    name: 'Qwen2.5-0.5B-Instruct',
    vendor: 'Qwen',
    family: 'Qwen2.5',
    params: '0.5B',
    description: '超轻量中文指令模型：推荐 4-bit 量化仅约 0.4GB，适合低配设备、快速体验与离线小助手。',
    tags: ['qwen', 'qwen2.5', 'tiny', 'chinese'],
  },
  {
    id: 'deepseek-r1-distill-qwen-7b',
    repoId: 'unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF',
    name: 'DeepSeek-R1-Distill-Qwen-7B',
    vendor: 'DeepSeek',
    family: 'DeepSeek-R1',
    params: '7B',
    description: 'DeepSeek-R1 推理能力蒸馏到 Qwen 7B 的版本，适合本地推理、数学与代码任务，Apache-2.0 许可。',
    tags: ['deepseek', 'reasoning', 'qwen'],
  },
  {
    id: 'llama-3.1-8b-instruct',
    repoId: 'bartowski/Meta-Llama-3.1-8B-Instruct-GGUF',
    name: 'Llama 3.1 8B Instruct',
    vendor: 'Meta',
    family: 'Llama 3.1',
    params: '8B',
    description: 'Meta Llama 3.1 8B 指令模型（社区 GGUF 量化）；使用前请阅读并遵守 Llama 3.1 社区许可与可接受使用政策。',
    tags: ['meta', 'llama', 'llama3.1', 'chat'],
  },
  {
    id: 'gemma-3-1b-it',
    repoId: 'unsloth/gemma-3-1b-it-GGUF',
    name: 'Gemma 3 1B IT',
    vendor: 'Google',
    family: 'Gemma 3',
    params: '1B',
    description: 'Google Gemma 3 1B 指令模型：推荐量化约 0.7GB，可在低内存设备运行；使用前请遵守 Gemma 使用条款。',
    tags: ['google', 'gemma', 'gemma3', 'tiny'],
  },
  {
    id: 'mistral-7b-instruct-v0.3',
    repoId: 'bartowski/Mistral-7B-Instruct-v0.3-GGUF',
    name: 'Mistral 7B Instruct v0.3',
    vendor: 'Mistral',
    family: 'Mistral 7B',
    params: '7B',
    description: 'Mistral AI 7B 指令模型，Apache-2.0 许可；经典 7B 基座，英文能力突出、生态成熟。',
    tags: ['mistral', 'mistral7b', 'chat'],
  },
  {
    id: 'phi-4-mini-instruct',
    repoId: 'unsloth/Phi-4-mini-instruct-GGUF',
    name: 'Phi-4-mini-instruct',
    vendor: 'Microsoft',
    family: 'Phi-4',
    params: '3.8B',
    description: 'Microsoft Phi-4-mini 指令模型，MIT 许可：小体积下兼顾推理、数学与代码能力，适合轻量问答。',
    tags: ['microsoft', 'phi', 'phi4', 'mit'],
  },
  {
    id: 'gpt-oss-20b',
    repoId: 'unsloth/gpt-oss-20b-GGUF',
    name: 'gpt-oss-20b',
    vendor: 'OpenAI',
    family: 'gpt-oss',
    params: '20B (MoE)',
    description: 'OpenAI 开源 gpt-oss 20B 混合专家模型（约 3.6B 激活参数），Apache-2.0 许可；擅长推理与工具调用，建议 16GB 以上内存。',
    tags: ['openai', 'gpt-oss', 'moe', 'reasoning'],
  },
  {
    id: 'qwen2.5-vl-3b-instruct',
    repoId: 'ggml-org/Qwen2.5-VL-3B-Instruct-GGUF',
    name: 'Qwen2.5-VL-3B-Instruct',
    vendor: 'Qwen',
    family: 'Qwen2.5-VL',
    params: '3B',
    description: '通义千问 Qwen2.5-VL 3B 视觉语言模型（llama.cpp GGUF）：读图并用中文或英文回答，Apache-2.0 许可；推荐 Q4_K_M 加配套视觉投影文件，适合约 8GB 显存的机器。',
    tags: ['qwen', 'qwen2.5-vl', 'vision', 'multimodal', 'image', 'chinese'],
  },
  {
    id: 'smolvlm-256m-instruct',
    repoId: 'ggml-org/SmolVLM-256M-Instruct-GGUF',
    name: 'SmolVLM-256M-Instruct',
    vendor: 'Hugging Face',
    family: 'SmolVLM',
    params: '256M',
    description: '超轻量视觉语言模型 SmolVLM 256M（llama.cpp GGUF）：约 0.3GB 即可让本地对话“看图”，适合低配设备与快速试用，Apache-2.0 许可。',
    tags: ['smolvlm', 'vision', 'multimodal', 'image', 'tiny', 'chinese'],
  },
]

function fail(message) {
  console.error(`\n[build-curated] ERROR: ${message}`)
  process.exitCode = 1
  throw new Error(message)
}

function encodeRepo(repoId) {
  return repoId.split('/').map(encodeURIComponent).join('/')
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function requestJson(url, { tokenFor = null, label = '' } = {}) {
  let lastError
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const headers = { Accept: 'application/json', 'User-Agent': UA }
      if (tokenFor) headers.Authorization = `Bearer ${tokenFor}`
      const response = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (response.status === 429 || response.status >= 500) {
        lastError = new Error(`HTTP ${response.status}`)
        if (attempt < 3) {
          await sleep(400 * attempt)
          continue
        }
        throw lastError
      }
      if (!response.ok) {
        const body = (await response.text().catch(() => '')).slice(0, 300)
        throw new Error(`HTTP ${response.status} ${body}`)
      }
      return { json: await response.json(), headers: response.headers }
    } catch (error) {
      lastError = error
      if (attempt < 3) {
        await sleep(500 * attempt)
        continue
      }
    }
  }
  fail(`${label || '请求'}失败：${lastError?.message || '未知网络错误'}`)
}

function checkSha(value) {
  return typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value) ? value.toLowerCase() : undefined
}

function collectGgufFiles(entries) {
  const byPath = new Map()
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object') continue
    if (entry.type !== 'file') continue
    const filePath = typeof entry.path === 'string' ? entry.path : ''
    if (!filePath.toLowerCase().endsWith('.gguf')) continue
    const size = Number(entry.size)
    if (!Number.isFinite(size) || size <= 0) fail(`文件 ${filePath} 缺少有效大小`)
    const sha = checkSha(entry.lfs?.oid)
    if (!sha) fail(`文件 ${filePath} 缺少 LFS SHA-256（curated 数据要求逐文件锁定 SHA-256）`)
    if (byPath.has(filePath)) fail(`文件路径重复：${filePath}`)
    byPath.set(filePath, { path: filePath, sizeBytes: size, sha256: sha })
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path))
}

/** Fetch model info + pinned file tree from the Hugging Face API. */
async function fetchHuggingFace(seed) {
  const base = `${HF_ENDPOINT}/api/models/${encodeRepo(seed.repoId)}`
  const { json: raw } = await requestJson(base, { tokenFor: HF_TOKEN, label: `Hugging Face ${seed.repoId}` })
  if (!raw || typeof raw !== 'object') fail(`Hugging Face ${seed.repoId}: 详情格式异常`)
  const gated = raw.gated === true || (typeof raw.gated === 'string' && raw.gated.trim() !== '' && raw.gated.toLowerCase() !== 'false')
  if (gated || raw.private === true) fail(`Hugging Face ${seed.repoId}: 仓库为私有或 gated，不能进入公开精选`)
  if (raw.disabled === true) fail(`Hugging Face ${seed.repoId}: 仓库已停用`)
  if (!/^[0-9a-f]{40}$/i.test(String(raw.sha || ''))) fail(`Hugging Face ${seed.repoId}: 缺少有效的提交哈希 sha`)
  const revision = String(raw.sha).toLowerCase()
  const licenseRaw = raw.cardData?.license || (Array.isArray(raw.tags) ? raw.tags.find(tag => typeof tag === 'string' && tag.startsWith('license:'))?.slice(8) : '') || raw.cardData?.license_name
  if (!licenseRaw || typeof licenseRaw !== 'string') fail(`Hugging Face ${seed.repoId}: 无许可证信息（cardData.license）`)
  const pipeline = raw.pipeline_tag
  if (pipeline && !['text-generation', 'text2text-generation', 'conversational', 'image-text-to-text', 'visual-question-answering'].includes(pipeline)) {
    fail(`Hugging Face ${seed.repoId}: pipeline_tag=${pipeline} 不是受支持的文本或多模态生成模型`)
  }

  const entries = []
  let next = `${base}/tree/${revision}?recursive=true&expand=true&limit=100`
  let pages = 0
  const seenUrls = new Set()
  while (next && pages < 50) {
    if (seenUrls.has(next)) fail(`Hugging Face ${seed.repoId}: tree 分页游标循环`)
    seenUrls.add(next)
    const { json: page, headers } = await requestJson(next, { tokenFor: HF_TOKEN, label: `Hugging Face ${seed.repoId} tree` })
    if (!Array.isArray(page)) fail(`Hugging Face ${seed.repoId}: tree 响应不是数组`)
    entries.push(...page)
    const link = headers.get('link') || ''
    const match = /<([^>]+)>\s*;\s*rel="?next"?/i.exec(link)
    if (match) {
      const cursor = new URL(match[1])
      const endpoint = new URL(HF_ENDPOINT)
      cursor.protocol = endpoint.protocol
      cursor.host = endpoint.host
      next = cursor.toString()
    } else {
      next = null
    }
    pages += 1
  }
  if (next) fail(`Hugging Face ${seed.repoId}: tree 超过 50 页，拒绝截断`)

  const files = collectGgufFiles(entries)
  if (files.length === 0) fail(`Hugging Face ${seed.repoId}: 没有找到 .gguf 文件`)
  return {
    source: 'huggingface',
    repoId: seed.repoId,
    revision,
    license: licenseRaw.toLowerCase(),
    downloads: Number(raw.downloads) || 0,
    likes: Number(raw.likes) || 0,
    updatedAt: raw.lastModified || undefined,
    pageUrl: `https://huggingface.co/${seed.repoId}`,
    files,
  }
}

/** Fetch model info + pinned recursive file list from the ModelScope APIs. */
async function fetchModelScope(seed) {
  const base = `${MS_ENDPOINT}/openapi/v1/models/${encodeRepo(seed.repoId)}`
  const { json: envelope } = await requestJson(base, { tokenFor: MS_TOKEN, label: `ModelScope ${seed.repoId}` })
  if (!envelope || envelope.success !== true || !envelope.data) fail(`ModelScope ${seed.repoId}: 详情响应异常 ${JSON.stringify(envelope).slice(0, 200)}`)
  const data = envelope.data
  if (data.gated === true || data.private === true) fail(`ModelScope ${seed.repoId}: 仓库为私有或 gated，不能进入公开精选`)
  const licenseRaw = data.license || (Array.isArray(data.tags) ? data.tags.find(tag => typeof tag === 'string' && tag.startsWith('license:'))?.slice(8) : '')
  if (!licenseRaw || typeof licenseRaw !== 'string') fail(`ModelScope ${seed.repoId}: 无许可证信息`)

  const { json: commitEnv } = await requestJson(`${MS_ENDPOINT}/api/v1/models/${encodeRepo(seed.repoId)}/commits?Ref=master&PageSize=1`, { tokenFor: MS_TOKEN, label: `ModelScope ${seed.repoId} commits` })
  const revision = commitEnv?.Data?.Commit?.[0]?.Id
  if (commitEnv?.Code !== 200 || !/^[0-9a-f]{40}$/i.test(String(revision || ''))) fail(`ModelScope ${seed.repoId}: 无法解析 master 的提交哈希`)
  const { json: listing } = await requestJson(`${MS_ENDPOINT}/api/v1/models/${encodeRepo(seed.repoId)}/repo/files?Revision=${revision}&Recursive=true`, { tokenFor: MS_TOKEN, label: `ModelScope ${seed.repoId} files` })
  const rawFiles = listing?.Data?.Files
  if (listing?.Code !== 200 || !Array.isArray(rawFiles)) fail(`ModelScope ${seed.repoId}: 文件列表响应异常`)
  if (rawFiles.length >= 3000) fail(`ModelScope ${seed.repoId}: 文件数达到 3000 上限，自动解析不可靠`)
  const files = []
  for (const file of rawFiles) {
    if (!file || file.Type === 'tree') continue
    const filePath = typeof file.Path === 'string' ? file.Path : ''
    if (!filePath.toLowerCase().endsWith('.gguf')) continue
    const size = Number(file.Size)
    if (!Number.isFinite(size) || size <= 0) fail(`ModelScope ${seed.repoId}: ${filePath} 缺少有效大小`)
    const sha = checkSha(file.Sha256)
    if (!sha) fail(`ModelScope ${seed.repoId}: ${filePath} 缺少 SHA-256`)
    files.push({ path: filePath, sizeBytes: size, sha256: sha })
  }
  files.sort((a, b) => a.path.localeCompare(b.path))
  if (files.length === 0) fail(`ModelScope ${seed.repoId}: 没有找到 .gguf 文件`)
  return {
    source: 'modelscope',
    repoId: seed.repoId,
    revision: String(revision).toLowerCase(),
    license: licenseRaw.toLowerCase(),
    downloads: Number(data.downloads) || 0,
    likes: Number(data.likes) || 0,
    updatedAt: data.last_modified || undefined,
    pageUrl: `https://www.modelscope.cn/models/${seed.repoId}`,
    files,
    totalSize: Number(data.file_size) || undefined,
  }
}

function compareSources(seed, hf, ms) {
  if (hf.license.toLowerCase() !== ms.license.toLowerCase()) {
    fail(`${seed.repoId}: 两站许可证不一致（HF=${hf.license}，ModelScope=${ms.license}）`)
  }
  const hfMap = new Map(hf.files.map(file => [file.path, file]))
  const msMap = new Map(ms.files.map(file => [file.path, file]))
  const problems = []
  for (const [filePath, file] of hfMap) {
    const other = msMap.get(filePath)
    if (!other) problems.push(`ModelScope 缺少 ${filePath}`)
    else if (other.sizeBytes !== file.sizeBytes) problems.push(`${filePath} 大小不一致（HF=${file.sizeBytes}，MS=${other.sizeBytes}）`)
    else if (other.sha256 !== file.sha256) problems.push(`${filePath} SHA-256 不一致（HF=${file.sha256}，MS=${other.sha256}）`)
  }
  for (const filePath of msMap.keys()) {
    if (!hfMap.has(filePath)) problems.push(`Hugging Face 缺少 ${filePath}`)
  }
  if (problems.length > 0) {
    fail(`${seed.repoId}: 两站文件集不一致，拒绝写入精选：\n  - ${problems.slice(0, 12).join('\n  - ')}${problems.length > 12 ? `\n  - …共 ${problems.length} 项` : ''}`)
  }
}

async function main() {
  if (args.includes('--help') || args.includes('-h')) {
    console.log('用法：node scripts/build-curated.mjs [--hf-endpoint URL] [--ms-endpoint URL] [--only repoId] [--out file]')
    return
  }
  const seeds = ONLY ? SEEDS.filter(seed => seed.repoId === ONLY || seed.id === ONLY) : SEEDS
  if (seeds.length === 0) fail(`--only ${ONLY} 未匹配任何种子`)
  console.log(`[build-curated] Hugging Face: ${HF_ENDPOINT}`)
  console.log(`[build-curated] ModelScope:  ${MS_ENDPOINT}`)
  console.log(`[build-curated] 构建 ${seeds.length} 个精选模型（要求两站文件、大小、SHA-256 与许可证一致）\n`)

  const entries = []
  for (const seed of seeds) {
    process.stdout.write(`  • ${seed.name} (${seed.repoId}) … `)
    const hf = await fetchHuggingFace(seed)
    const ms = await fetchModelScope(seed)
    compareSources(seed, hf, ms)
    const files = hf.files.map(file => ({ path: file.path, sizeBytes: file.sizeBytes, sha256: file.sha256 }))
    const entry = {
      id: seed.id,
      name: seed.name,
      vendor: seed.vendor,
      family: seed.family,
      ...(seed.params ? { params: seed.params } : {}),
      ...(seed.description ? { description: seed.description } : {}),
      ...(seed.tags ? { tags: seed.tags } : {}),
      repoId: seed.repoId,
      revision: hf.revision,
      license: hf.license,
      licenseUrl: hf.pageUrl,
      pageUrl: hf.pageUrl,
      ...(hf.downloads ? { downloads: hf.downloads } : {}),
      ...(hf.likes ? { likes: hf.likes } : {}),
      ...(hf.updatedAt ? { updatedAt: hf.updatedAt } : {}),
      fileSize: files.reduce((sum, file) => sum + file.sizeBytes, 0),
      sources: [
        { source: 'huggingface', repoId: seed.repoId, revision: hf.revision, pageUrl: hf.pageUrl },
        { source: 'modelscope', repoId: seed.repoId, revision: ms.revision, pageUrl: ms.pageUrl },
      ],
      files,
    }
    entries.push(entry)
    const totalMb = Math.round(entry.fileSize / 1024 / 1024)
    console.log(`OK  ${files.length} 个 GGUF 文件 / ${totalMb} MB / ${hf.license} / HF ${hf.revision.slice(0, 8)} ↔ MS ${ms.revision.slice(0, 8)}`)
  }

  if (ONLY) {
    // Partial rebuild: keep existing entries for all other seeds.
    try {
      const existing = await readFile(OUT, 'utf8')
      const marker = 'export const CURATED_ENTRIES: CuratedEntry[] = '
      const start = existing.indexOf(marker)
      if (start >= 0) {
        const oldJson = existing.slice(start + marker.length).trim().replace(/;$/, '')
        const oldEntries = JSON.parse(oldJson)
        if (Array.isArray(oldEntries)) {
          const merged = []
          for (const seed of SEEDS) {
            const fresh = entries.find(entry => entry.repoId === seed.repoId)
            const old = oldEntries.find(entry => entry.repoId === seed.repoId)
            if (fresh) merged.push(fresh)
            else if (old) merged.push(old)
          }
          entries.length = 0
          entries.push(...merged)
        }
      }
    } catch (error) {
      fail(`--only 需要可读取的现有 ${OUT}，但读取/解析失败：${error.message}`)
    }
  }

  const generatedAt = new Date().toISOString()
  const content = [
    '/**',
    ' * AUTO-GENERATED by scripts/build-curated.mjs — DO NOT EDIT BY HAND.',
    ' *',
    ' * Each entry was validated against live Hugging Face and ModelScope metadata at',
    ' * build time: pinned commits, every .gguf file with size + SHA-256, license, and',
    ' * byte-identical file sets across both hubs. Refresh with:',
    ' *   node scripts/build-curated.mjs',
    ' * (set HF_ENDPOINT for a Hugging Face-compatible mirror if needed).',
    ' *',
    ` * Generated at: ${generatedAt}`,
    ' */',
    "import type { CuratedEntry } from './catalog/curated.js'",
    '',
    `export const CURATED_GENERATED_AT = ${JSON.stringify(generatedAt)}`,
    '',
    `export const CURATED_ENTRIES: CuratedEntry[] = ${JSON.stringify(entries, null, 2)}`,
    '',
  ].join('\n')
  await writeFile(OUT, content, 'utf8')
  console.log(`\n[build-curated] 已写入 ${path.relative(ROOT, OUT)}（${entries.length} 个精选模型，${Math.round(content.length / 1024)} KB）`)
}

main().catch(error => {
  if (!process.exitCode) process.exitCode = 1
  if (error && !String(error.message || '').includes('ERROR')) console.error(error)
})
