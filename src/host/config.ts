/** Configuration schema and resolved defaults for dsh-local-models. */
import path from 'node:path'
import os from 'node:os'

import z from '@deepseek-ai/schemastery'

import { DATA_DIR_NAME, PROVIDER_ID } from '../shared/constants.js'
import type { ModelMode } from '../shared/contracts.js'

export interface RuntimeSettings {
  executable: string
  extraArgs: string[]
  startupTimeoutSeconds: number
  memoryMarginMiB: number
}

/** Public configuration accepted by the plugin row. */
export interface Config {
  provider: string
  providerName: string
  dataDir: string
  /** Hugging Face origin for search/detail/download. Empty uses HF_ENDPOINT or huggingface.co. */
  hfEndpoint: string
  contextWindow: number
  maxTokens: number
  defaultMode: ModelMode
  maxLoadedModels: number
  lightSystemPrompt: string
  runtime: RuntimeSettings
}

/** Config after environment-dependent paths have been resolved. */
export interface ResolvedConfig extends Config {
  resolvedDataDir: string
  dshHome: string
}

export const DEFAULT_RUNTIME: RuntimeSettings = {
  executable: '',
  extraArgs: [],
  startupTimeoutSeconds: 120,
  memoryMarginMiB: 512,
}

export const ConfigSchema: z<Config> = z.object({
  provider: z.string().default(PROVIDER_ID)
    .description('Provider route recorded in sessions. Do not change it after using a local model.'),
  providerName: z.string().default('本地模型')
    .description('Provider group name shown in the native model selector.'),
  dataDir: z.string().default('')
    .description('Data directory for models and the runtime. Empty means $DSH_HOME/local-models.'),
  hfEndpoint: z.string().default('')
    .description('Hugging Face origin used for search, details and downloads (for example https://hf-mirror.com). Empty falls back to HF_ENDPOINT, then https://huggingface.co.'),
  contextWindow: z.number().min(512).max(1048576).default(8192)
    .description('Default context window for installed local models.'),
  maxTokens: z.number().min(1).max(131072).default(1024)
    .description('Default maximum reply tokens for installed local models.'),
  defaultMode: z.union([
    z.const('light').description('Clean chat: a short system prompt and no tool definitions.'),
    z.const('standard').description('Full DSH prompt and tools; best for capable models.'),
  ]).default('light').description('Default conversation mode for new models.'),
  maxLoadedModels: z.number().min(1).max(8).default(1)
    .description('How many local models the router may keep loaded at once.'),
  lightSystemPrompt: z.string().default('你是一个乐于助人的中文助手。回答简洁、准确，不使用工具或特殊标记。')
    .description('System prompt used by light chat mode.'),
  runtime: z.object({
    executable: z.string().default('').description('Absolute path to llama-server; empty auto-detects it.'),
    extraArgs: z.array(z.string()).default([]).description('Extra arguments appended to the router process.'),
    startupTimeoutSeconds: z.number().min(10).max(600).default(120)
      .description('Seconds to wait for the router to become healthy.'),
    memoryMarginMiB: z.number().min(0).max(65536).default(512)
      .description('VRAM the router should keep free per device.'),
  }).default(DEFAULT_RUNTIME).description('Managed llama.cpp runtime.'),
})

export function dshHome(): string {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

export function resolveConfig(config: Partial<Config> | undefined): ResolvedConfig {
  const home = dshHome()
  const raw = config ?? {}
  const dataDir = (raw.dataDir ?? '').trim() || path.join(home, DATA_DIR_NAME)
  const runtime: RuntimeSettings = {
    ...DEFAULT_RUNTIME,
    ...(raw.runtime ?? {}),
    extraArgs: Array.isArray(raw.runtime?.extraArgs) ? [...raw.runtime!.extraArgs] : [],
  }
  return {
    provider: (raw.provider ?? PROVIDER_ID).trim() || PROVIDER_ID,
    providerName: (raw.providerName ?? '本地模型').trim() || '本地模型',
    dataDir,
    hfEndpoint: (raw.hfEndpoint ?? '').trim() || (process.env.HF_ENDPOINT ?? '').trim(),
    resolvedDataDir: path.resolve(dataDir),
    dshHome: home,
    contextWindow: raw.contextWindow ?? 8192,
    maxTokens: raw.maxTokens ?? 1024,
    defaultMode: raw.defaultMode === 'standard' ? 'standard' : 'light',
    maxLoadedModels: Math.max(1, Math.min(8, Math.floor(raw.maxLoadedModels ?? 1))),
    lightSystemPrompt: raw.lightSystemPrompt ?? '你是一个乐于助人的中文助手。回答简洁、准确，不使用工具或特殊标记。',
    runtime,
  }
}
