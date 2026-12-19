/**
 * Preset asset bundles — files downloaded beside the model store, not installed
 * into models/ and not offered to the LLM provider.
 *
 * The bundle reuses the durable DownloadManager (resume, verify, pause/cancel),
 * but keep its own target directory under the data dir. Only presets listed
 * here can be adopted from an existing folder; plans restored from disk are
 * validated independently in downloads.ts.
 */
/** One file of a preset bundle, relative to the bundle's target directory. */
export interface BundleFilePlan {
  path: string
  url: string
  sizeBytes: number
  sha256: string
}

export interface BundlePreset {
  /** Stable identifier used for adoption and dedupe. */
  id: string
  /** Fixed task id so a restart can find the same adopted task. */
  taskId: string
  /** Non-installed identifier; never appears in ModelStore. */
  modelId: string
  name: string
  /** Relative to the data directory; validated against reserved folders. */
  targetDir: string
  /** Origin label shown in the task list. */
  source: 'huggingface' | 'modelscope'
  quant: string
  vendor: string
  description: string
  files: BundleFilePlan[]
}

/**
 * The community 8 GB route from wiseaser/qwen4-35b-on-8gb-vram-80toks:
 * Unsloth UD-IQ4_XS shards + MTP Q8_0 draft head + F16 vision projector, plus
 * the Strata Windows CUDA 13 engine and installer. The benchmark itself ran
 * Strata 0.1.74 on 8 GB VRAM + 32 GB RAM; these are the upstream inputs and
 * the newer engine (0.1.84) from the same Strata release train.
 */
export const STRATA_QWEN4_BUNDLE: BundlePreset = {
  id: 'qwen4-strata-8gb',
  taskId: 'bundle-qwen4-strata-8gb',
  modelId: 'qwen4-35b-a3b-strata-8gb',
  name: 'Qwen4-35B-A3B · Strata 8GB 套件',
  targetDir: 'qwen4-8gb-strata',
  source: 'huggingface',
  quant: 'UD-IQ4_XS',
  vendor: 'Strata 8GB',
  description: 'wiseaser 8GB 实测方案文件：Unsloth UD-IQ4_XS 两分片 + MTP Q8_0 + mmproj-F16 + Strata Windows CUDA13 引擎/安装包。仅下载到 qwen4-8gb-strata/，不注册为已安装模型。',
  files: [
    {
      path: 'engine/strata-engine-0.1.84-windows-x86_64-cuda-cuda13.tar.gz',
      url: 'https://github.com/Niko1221/Strata/releases/download/v0.2.34/strata-engine-0.1.84-windows-x86_64-cuda-cuda13.tar.gz',
      sizeBytes: 532961619,
      sha256: '17ad9e29bb3670d3708f717fd2371aa0da441836ab61e0a35051c57bda917740',
    },
    {
      path: 'engine/Strata-0.2.34-windows-x64-setup.exe',
      url: 'https://github.com/Niko1221/Strata/releases/download/v0.2.34/Strata-0.2.34-windows-x64-setup.exe',
      sizeBytes: 104681235,
      sha256: 'fed079fb50131d6e96654a50648bc5dc18c7d3dd854b5df823032df44901466b',
    },
    {
      path: 'models/MTP/mtp-Qwen4-35B-A3B-Q8_0.gguf',
      url: 'https://hf-mirror.com/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/MTP/mtp-Qwen4-35B-A3B-Q8_0.gguf',
      sizeBytes: 2006805984,
      sha256: '09ee7bbed8eb6e8108c4d5eadbfb34f24e899a74ebae65a6675e7b0d660d7cf6',
    },
    {
      path: 'models/mmproj-F16.gguf',
      url: 'https://hf-mirror.com/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/mmproj-F16.gguf',
      sizeBytes: 899283200,
      sha256: '3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6',
    },
    {
      path: 'models/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf',
      url: 'https://hf-mirror.com/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf',
      sizeBytes: 11520258240,
      sha256: '419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4',
    },
    {
      path: 'models/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf',
      url: 'https://www.modelscope.cn/models/unsloth/Qwen4-35B-A3B-GGUF/resolve/master/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf',
      sizeBytes: 20516282464,
      sha256: '9ac1d6d207656af457571f7acd06896f0af1a71c40cd14ea1c99d2c1d2bd1832',
    },
  ],
}

export const BUNDLE_PRESETS: readonly BundlePreset[] = [STRATA_QWEN4_BUNDLE]
