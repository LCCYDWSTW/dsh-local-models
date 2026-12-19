/**
 * Durable model registry and small atomic-file helpers. The store owns only
 * files below the resolved data directory; custom local imports are recorded
 * by absolute path and are never copied or deleted.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { InstalledModel, ModelInputModality, ModelMode } from '../shared/contracts.js'
import { canUseStandardMode } from '../shared/model-mode.js'
import type { ResolvedConfig } from './config.js'

const MODELS_FILE = 'models.json'

/**
 * Normalize advertised input modalities. Local models are always text-capable,
 * so the only valid shapes are `['text']` and `['text', 'image']`; missing,
 * empty or unknown values fall back to text-only instead of failing a load.
 */
export function normalizeInputModalities(value: unknown): ModelInputModality[] {
  const hasImage = Array.isArray(value) && value.some(item => item === 'image')
  return hasImage ? ['text', 'image'] : ['text']
}

function hydrateModel(model: InstalledModel): InstalledModel {
  const mode: ModelMode = model.mode === 'standard' && !canUseStandardMode(model.contextWindow)
    ? 'light'
    : model.mode
  return { ...model, mode, inputModalities: normalizeInputModalities(model.inputModalities) }
}

function cloneModel(model: InstalledModel): InstalledModel {
  return {
    ...model,
    ...(model.inputModalities === undefined ? {} : { inputModalities: [...model.inputModalities] }),
    files: model.files.map(file => ({ ...file })),
  }
}

export interface ModelStoreOptions {
  dataDir: string
  defaultContextWindow: number
  defaultMaxTokens: number
  defaultMode: ModelMode
}

/** Return a filesystem-safe slug for a model id. */
export function slugify(value: string, fallback = 'local-model'): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug.length > 0 ? slug : fallback
}

/** Pick an unused model id with a short deterministic suffix. */
export function uniqueId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  const root = slugify(base)
  if (!used.has(root)) return root
  for (let n = 2; n < 10_000; n += 1) {
    const candidate = `${root}-${n}`
    if (!used.has(candidate)) return candidate
  }
  return `${root}-${Date.now().toString(36)}`
}

export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
}

/** Write a JSON file atomically in the same directory. */
export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await ensureDir(path.dirname(file))
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(tmp, file)
}

/** Read JSON, returning a fallback for a missing or unreadable file. */
export async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const text = await readFile(file, 'utf8')
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

/** Persistent registry of installed local models. */
export class ModelStore {
  readonly dataDir: string
  readonly modelsDir: string
  readonly downloadsDir: string
  readonly partialDir: string
  readonly logsDir: string
  readonly runtimeDir: string
  readonly modelsFile: string

  private readonly defaults: Pick<ModelStoreOptions, 'defaultContextWindow' | 'defaultMaxTokens' | 'defaultMode'>
  private models: InstalledModel[] = []
  private categories: string[] = []
  private writeChain: Promise<void> = Promise.resolve()

  constructor(options: ModelStoreOptions) {
    this.dataDir = path.resolve(options.dataDir)
    this.modelsDir = path.join(this.dataDir, 'models')
    this.downloadsDir = path.join(this.dataDir, 'downloads')
    this.partialDir = path.join(this.dataDir, 'partial')
    this.logsDir = path.join(this.dataDir, 'logs')
    this.runtimeDir = path.join(this.dataDir, 'runtime')
    this.modelsFile = path.join(this.dataDir, MODELS_FILE)
    this.defaults = {
      defaultContextWindow: options.defaultContextWindow,
      defaultMaxTokens: options.defaultMaxTokens,
      defaultMode: options.defaultMode,
    }
  }

  static fromConfig(config: ResolvedConfig, options: { dataDir?: string } = {}): ModelStore {
    return new ModelStore({
      dataDir: options.dataDir ?? config.resolvedDataDir,
      defaultContextWindow: config.contextWindow,
      defaultMaxTokens: config.maxTokens,
      defaultMode: config.defaultMode,
    })
  }

  async load(): Promise<void> {
    await Promise.all([
      ensureDir(this.dataDir),
      ensureDir(this.modelsDir),
      ensureDir(this.downloadsDir),
      ensureDir(this.partialDir),
      ensureDir(this.logsDir),
      ensureDir(this.runtimeDir),
    ])
    const data = await readJson<{ models?: InstalledModel[]; categories?: unknown }>(this.modelsFile, { models: [] })
    // Older records may predate `inputModalities`; default them to text-only in
    // memory without rewriting models.json until an update is saved.
    this.models = Array.isArray(data.models) ? data.models.filter(isInstalledModel).map(hydrateModel) : []
    this.categories = normalizeCategories(data.categories)
  }

  /**
   * Synchronous variant used by the plugin's synchronous apply() hook. The
   * registry is tiny; all heavy work (downloads, model loading) stays async.
   */
  loadSync(): void {
    for (const dir of [this.dataDir, this.modelsDir, this.downloadsDir, this.partialDir, this.logsDir, this.runtimeDir]) {
      mkdirSync(dir, { recursive: true })
    }
    try {
      const parsed = JSON.parse(readFileSync(this.modelsFile, 'utf8')) as { models?: InstalledModel[]; categories?: unknown }
      this.models = Array.isArray(parsed.models) ? parsed.models.filter(isInstalledModel).map(hydrateModel) : []
      this.categories = normalizeCategories(parsed.categories)
    } catch {
      this.models = []
      this.categories = []
    }
  }

  list(): InstalledModel[] {
    return this.models.map(cloneModel)
  }

  /** User-defined categories in their display order. */
  listCategories(): string[] {
    return [...this.categories]
  }

  /** Append one already-validated category name. */
  async addCategory(name: string): Promise<void> {
    if (this.categories.includes(name)) throw new Error(`Category "${name}" already exists`)
    this.categories.push(name)
    await this.persist()
  }

  /** Rename a category and move every model assigned to it. */
  async renameCategory(from: string, to: string): Promise<boolean> {
    if (from === to) return this.categories.includes(from)
    const index = this.categories.indexOf(from)
    if (index < 0) return false
    if (this.categories.includes(to)) throw new Error(`Category "${to}" already exists`)
    this.categories[index] = to
    for (const model of this.models) {
      if (model.category === from) model.category = to
    }
    await this.persist()
    return true
  }

  /** Remove a category; its models stay installed and become uncategorized. */
  async deleteCategory(name: string): Promise<boolean> {
    const index = this.categories.indexOf(name)
    if (index < 0) return false
    this.categories.splice(index, 1)
    for (const model of this.models) {
      if (model.category === name) delete model.category
    }
    await this.persist()
    return true
  }

  get(id: string): InstalledModel | undefined {
    const found = this.models.find(model => model.id === id)
    return found === undefined ? undefined : cloneModel(found)
  }

  has(id: string): boolean {
    return this.models.some(model => model.id === id)
  }

  suggestId(base: string): string {
    return uniqueId(base, this.models.map(model => model.id))
  }

  /** Fill missing metadata in one imported or installed model. */
  prepare(model: Omit<InstalledModel, 'contextWindow' | 'maxTokens' | 'mode' | 'installedAt' | 'sizeBytes'> & Partial<Pick<InstalledModel, 'contextWindow' | 'maxTokens' | 'mode' | 'installedAt' | 'sizeBytes'>>): InstalledModel {
    return {
      ...model,
      inputModalities: normalizeInputModalities(model.inputModalities),
      contextWindow: model.contextWindow ?? this.defaults.defaultContextWindow,
      maxTokens: model.maxTokens ?? this.defaults.defaultMaxTokens,
      mode: model.mode ?? this.defaults.defaultMode,
      installedAt: model.installedAt ?? new Date().toISOString(),
      sizeBytes: model.sizeBytes ?? model.files.reduce((sum, file) => sum + file.sizeBytes, 0),
    }
  }

  async add(model: InstalledModel): Promise<InstalledModel> {
    if (this.has(model.id)) throw new Error(`Model "${model.id}" already exists`)
    this.models.push(cloneModel(hydrateModel(model)))
    await this.persist()
    return this.get(model.id)!
  }

  async update(id: string, patch: Partial<InstalledModel>): Promise<InstalledModel | undefined> {
    const index = this.models.findIndex(model => model.id === id)
    if (index < 0) return undefined
    const current = this.models[index]!
    const next: InstalledModel = hydrateModel({
      ...current,
      ...patch,
      id: current.id,
      inputModalities: normalizeInputModalities(patch.inputModalities ?? current.inputModalities),
      files: (patch.files ?? current.files).map(file => ({ ...file })),
    })
    this.models[index] = next
    await this.persist()
    return this.get(id)
  }

  async remove(id: string): Promise<InstalledModel | undefined> {
    const index = this.models.findIndex(model => model.id === id)
    if (index < 0) return undefined
    const [removed] = this.models.splice(index, 1)
    await this.persist()
    return removed === undefined ? undefined : cloneModel(removed)
  }

  /** Serialize persistence without clobbering concurrent updates. */
  persist(): Promise<void> {
    this.writeChain = this.writeChain
      .catch(() => undefined)
      .then(() => writeJsonAtomic(this.modelsFile, { version: 1, models: this.models, categories: this.categories }))
    return this.writeChain
  }

  /** Remove a managed model directory after checking it stays under modelsDir. */
  async removeManagedFiles(model: InstalledModel): Promise<void> {
    if (!model.managed) return
    const target = path.dirname(model.primaryFile)
    const root = path.resolve(this.modelsDir)
    const resolved = path.resolve(target)
    const relative = path.relative(root, resolved)
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`Refusing to delete a path outside the managed models directory: ${resolved}`)
    }
    if (existsSync(resolved)) await rm(resolved, { recursive: true, force: true })
  }
}

function normalizeCategories(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const name = raw.trim()
    if (name.length === 0 || name.length > 40 || out.includes(name)) continue
    out.push(name)
  }
  return out
}

function isInstalledModel(value: unknown): value is InstalledModel {
  if (value === null || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  return typeof candidate.id === 'string'
    && typeof candidate.name === 'string'
    && typeof candidate.primaryFile === 'string'
    && Array.isArray(candidate.files)
    && typeof candidate.contextWindow === 'number'
    && typeof candidate.maxTokens === 'number'
    && (candidate.mode === 'light' || candidate.mode === 'standard')
}
