# dsh-local-models

Local GGUF models for DeepSeek Harness: search, download, run, and chat with them from the native model selector.

[简体中文](README.zh.md) · [Architecture](docs/ARCHITECTURE.md) · [Development](docs/DEVELOPMENT.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

[![CI](https://github.com/LCCYDWSTW/dsh-local-models/actions/workflows/ci.yml/badge.svg)](https://github.com/LCCYDWSTW/dsh-local-models/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **Independent community plugin.** Not affiliated with, endorsed by, or supported by DeepSeek, Hugging Face, ModelScope, the llama.cpp project, or any model publisher. See [Non-affiliation and license](#non-affiliation-and-license).

## What it is

`dsh-local-models` adds a **Settings → Local models** page to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) and a native DSH LLM provider called `local-models`. From that page you can search a pinned curated list, Hugging Face or ModelScope, download a GGUF quantization with resume and checksum verification, import an existing `.gguf` file, and start or stop a model on a llama.cpp `llama-server` runtime managed by the plugin. Since **1.1.0** it also runs **local vision GGUF models**: a model paired with a vision projector (`mmproj`) can accept image attachments in a normal DSH conversation and answer them on this machine.

Installed models are advertised through DSH's own LLM registry, so they show up in the normal model selector in the composer and in the `/model` popup — there is no separate chat window. Prompts and image attachments go only to the local runtime: no cloud API key is needed for a local model, and the plugin sends no telemetry.

The plugin is a DSH **bundle**: the Host half registers the LLM adapter and the settings API, and the browser half registers one settings section. Model weights, vision projectors and the llama.cpp runtime are never shipped in this repository or package; they are downloaded only when you ask for them.

## Features

- **Settings page** — *Model library*, *Installed* and *Add model* tabs, live engine/hardware status, task progress, bilingual (Chinese/English) copy and light/dark-aware styling.
- **Curated catalog** — ten pinned GGUF models covering text and vision: Qwen, DeepSeek, Llama, Gemma, Mistral, Phi, gpt-oss, plus two `ggml-org` vision models (`Qwen2.5-VL-3B-Instruct`, `SmolVLM-256M-Instruct`). Three models are under 1 GB at their recommended quantization; the two vision entries include their paired `mmproj` projector in the shown size. Every curated file is pinned to a commit, byte size and SHA-256, and each curated entry locks both a Hugging Face and a ModelScope source (sizes and hashes must agree). If the first source fails, the download automatically tries the other one.
- **Live discovery** — search public Hugging Face and ModelScope repositories (text and vision: GGUF repos in the `image-text-to-text` / `visual-question-answering` pipelines are accepted), inspect a repository and its GGUF files, group quantizations (including multi-part shards, with a vision variant listing and counting its auto-paired `mmproj`), filter the current results by publisher in a compact dropdown, and see license metadata before downloading. *Vision* badges mark image-capable models, and the hint under the source selector explains that online results are public repositories whose publisher is the uploader (author or organisation), not necessarily the original model vendor.
- **Safe, resumable downloads** — one queue, persisted across restarts, HTTP `Range` resume (`206` is validated, a `200` restarts only that file), pause/resume/cancel/retry/dismiss, size + SHA-256 + `GGUF` header checks, manual redirect following with per-origin auth, and a direct-URL mode with optional SHA-256. A vision variant is a multi-file download: the main model and its paired `mmproj` are downloaded, verified and installed together.
- **Managed llama.cpp runtime** — one-click install of the pinned official llama.cpp release **b13146** for Windows x64, Linux x64 and macOS arm64/x64: manifest-pinned asset URLs, byte length and SHA-256 checked before extraction, path-safe zip/tar.gz extraction, staged atomic replacement and no admin rights. An existing `llama-server` (detected or configured) can be used instead; build b12823 drove the verified load/chat run, and build b13146 was installed and checked with `--version`.
- **Router lifecycle** — a single lazily started `llama-server` router serves all installed models; start/stop a model, reload the preset after changes, load on first chat use, poll state, and release VRAM deterministically (including the whole child process tree).
- **Native LLM adapter** — streaming text, reasoning parts, tool calls/results and token usage, with exactly one terminal `finish` chunk even on errors or cancellation.
- **Local vision GGUF** — a GGUF model with a paired `mmproj` vision projector can be downloaded or imported like a text model. The adapter then advertises `inputModalities: ['text', 'image']`; DSH hands image attachments to the plugin, which asks the local attachment service for a request image (longest side ≤ 1280 px, at most 1280×1280 pixels, 4 MiB hard limit / 3 MiB target) and sends it to the loopback llama-server as an `image_url` data URL. Images are never uploaded to a cloud service. Only models with a paired projector accept images; text-only models keep their previous behaviour and render images as placeholder text.
- **Light and standard modes** — *Light* sends a short persona plus plain user/assistant chat and no tools (best for small models); *Standard* forwards DSH's full instructions, tool definitions, and tool traffic for agent-style use.
- **Local import by reference** — register an existing `.gguf` path without copying or moving it. For a vision model, also enter the absolute path of its paired `mmproj` GGUF. Deleting the model only removes the entry; the original files are left alone.
- **Compaction compatibility (conditional)** — when the active profile exposes a top-level, live `compaction-basic` row that DSH's config editor can address, the plugin best-effort maintains per-model `compaction-basic` policies for its own provider. DSH Desktop 0.3.0-rc.3 embeds compaction inside agent presets, which the editor cannot address, so there the plugin safely skips this; switching an existing large conversation to a small-context local model can still fail with `MODEL_SWITCH_COMPACTION_FAILED` — **start a new conversation for the local model**. See [Compaction compatibility](#compaction-compatibility).
- **Privacy-first defaults** — loopback-only inference (prompts and request images included) with a fresh random API key per router start, same-origin authenticated settings API, no telemetry, no tokens sent to redirects.

## Requirements and verified scope

- **DeepSeek Harness 0.3.0-rc.3** — declared as `engines.dsh: ^0.3.0-rc.3`. Other DSH versions may work but are not verified.
- **Node.js ≥ 22.19** is required by the package; the CI workflow and the verified build use **Node 24**.
- A 64-bit platform covered by the runtime installer (see the table below), or a compatible `llama-server` you install yourself.
- **pnpm** for installing the plugin from the CLI (DSH Desktop/Web's Plugins page uses the package manager supplied by DSH).
- **GGUF text models** and **vision GGUF models with a paired `mmproj` projector** are supported (architectures supported by llama.cpp). Audio/video input, image editing or generation, training and fine-tuning are out of scope for 1.1.0.

**Tested in a real app**

- **Windows 11 x64 + NVIDIA GeForce RTX 4060 Laptop GPU (8 GB VRAM)** with DSH Desktop 0.3.0-rc.3, exercised through the real plugin API: the plugin was installed from an absolute local directory and enabled; the *Local models* settings section registered live; the curated catalog exposed all 10 entries; a real ModelScope search succeeded; a local Qwen3-1.7B GGUF was imported by reference and went through start → chat → stop on the managed `llama-server` router (build b12823); the curated Qwen2.5-0.5B-Instruct download (491 MB) was fetched through the ModelScope fallback and passed the size, SHA-256 and GGUF checks; pause/resume and mode switching worked; deleting an external import kept the original file, and re-importing it worked. The pinned b13146 runtime installed successfully and passed its `--version` check; it was not used for a chat run. **b12823** (`$DSH_HOME/tools/llama-b12823`) drove the actual load/chat run, while **b13146** (`<dataDir>/runtime/llama-b13146`) was installed and verified with `--version`.
- **Real vision inference (SmolVLM only)** — on the same Windows 11 + RTX 4060 8 GB machine, build **b12823** loaded `SmolVLM-256M-Instruct-Q8_0.gguf` together with `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf` through the real runtime preset (`mmproj = …`) and `POST /v1/chat/completions`. A red-background image showing **42** was answered with **“42”** and its background with **“Red”**; plain-text chat also worked. After loading, about **393 MiB** of VRAM was in use (Windows Task Manager), returning to about **10 MiB** after unload. **Qwen2.5-VL-3B-Instruct was not run on real hardware this round** — only its metadata and files are pinned on both hubs in the same format.
- The automated suite runs offline against local mock servers (plus opt-in real-runtime integration tests that need real GGUF models and `llama-server`). On that Windows machine, with all optional real models configured, the full local suite passed **165/165 tests** — including the text runtime integration and the new SmolVLM real-image integration (`tests/vision.test.ts`: DSH adapter → attachment reader → real llama-server with `mmproj`). In CI, where no test models are configured, both real-runtime integration tests are skipped: **163 passed + 2 skipped**.
- The settings UI is covered by client logic/copy tests; no pixel-level, screenshot-by-screenshot visual review is claimed for this release.

**Not verified end-to-end**

- **macOS and Linux** were not run end-to-end on real hardware. Their runtime installer paths have unit tests and a real macOS archive extraction was validated, but a full application/chat session was not exercised there.
- GPU backends other than the pinned assets (for example CUDA builds) and other runtimes (Ollama, LM Studio, node-llama-cpp) are not integrated. You can point `runtime.executable` at another `llama-server` build that supports the router API.

**Compaction caveat on DSH Desktop 0.3.0-rc.3**

- The automatic `compaction-basic` policy bridge only works when `compaction-basic` is a top-level, active profile row that DSH's config editor can address. In the default Desktop composition it is nested inside agent presets and cannot be edited that way, so the plugin safely skips it. Switching an existing cloud conversation to a small-context local model may then fail with `MODEL_SWITCH_COMPACTION_FAILED` — **open a new conversation with the local model**. See [Compaction compatibility](#compaction-compatibility) and [Known limitations](#known-limitations).

### Auto-installed runtime assets

| Host | Asset tried first | Fallback |
| --- | --- | --- |
| Windows x64 | `llama-b13146-bin-win-vulkan-x64.zip` (Vulkan) | `llama-b13146-bin-win-cpu-x64.zip` (CPU) |
| Linux x64 | `llama-b13146-bin-ubuntu-vulkan-x64.tar.gz` (Vulkan) | `llama-b13146-bin-ubuntu-x64.tar.gz` (CPU) |
| macOS arm64 | `llama-b13146-bin-macos-arm64.tar.gz` (Metal-enabled macOS build) | — |
| macOS x64 | `llama-b13146-bin-macos-x64.tar.gz` (Metal-enabled macOS build) | — |

`auto` prefers the Vulkan asset and falls back to the CPU asset when installing the Vulkan asset fails. Other platform/architecture combinations are not covered by one-click installation; set `runtime.executable` to a `llama-server` binary instead. The full manifest, with sizes and SHA-256 digests, lives in [`src/host/runtime-manifest.ts`](src/host/runtime-manifest.ts).

## Installation

> **1.1.0 is distributed through GitHub Releases, not npm.** The release workflow packs the plugin and attaches it to a GitHub Release and needs no npm token. The package is not currently installable by its name from the npm registry.

The install entry point is DSH's own **Plugins** page (DSH 0.3.0-rc.3: sidebar → **Plugins** → **Add plugin**; Chinese UI: 侧边栏「插件」→「添加插件」). The dialog reads the package spec you type and installs it with pnpm, so the plugin becomes a profile dependency of DSH rather than a folder copied by hand.

### Option A — GitHub Release archive (recommended)

1. Open the [Releases](https://github.com/LCCYDWSTW/dsh-local-models/releases) page and download the release assets:
   - `dsh-local-models-1.1.0.tgz` — the package produced by `npm pack` (built Host and browser files included);
   - `SHA256SUMS.txt` — the SHA-256 of the archive.
   Optionally verify it: `sha256sum -c SHA256SUMS.txt` on Linux/macOS, or `Get-FileHash .\dsh-local-models-1.1.0.tgz -Algorithm SHA256` in PowerShell.
   Use the release `.tgz` for installation. The automatically generated "Source code" archives are repository snapshots rather than the artifact CI built and verified for this release.
2. In DSH, open **Plugins** in the sidebar and choose **Add plugin**.
3. In the package/address field enter the **absolute path** to the downloaded file, for example `C:\Users\you\Downloads\dsh-local-models-1.1.0.tgz` or `/home/you/Downloads/dsh-local-models-1.1.0.tgz`. Choose **Install**.
4. DSH inspects the package, installs it (with its single runtime dependency, `fflate`), and offers **Enable now** (立即启用). Enable the bundle. Restart DSH only if the dialog asks you to.
5. Open **Settings → Local models** (设置 → 本地模型) to confirm the page is there.

### Option B — local plugin directory

This is also the development install path. From a checkout:

```bash
git clone https://github.com/LCCYDWSTW/dsh-local-models.git
cd dsh-local-models
npm ci
npm run build
```

Then use **Plugins → Add plugin** and enter the absolute path of that directory, for example `C:\dev\dsh-local-models`. DSH records it as a `link:` dependency. The repository tracks the built `lib/` output, so a fresh clone can also be linked before running a build; after changing sources, run `npm run build` again and restart DSH. An extracted release archive is already built and can be added the same way.

### Option C — CLI for a `dsh web` profile

The 0.3.0-rc.3 CLI forwards everything after the profile name to pnpm:

```powershell
dsh plugin --profile web add "C:\Users\you\Downloads\dsh-local-models-1.1.0.tgz"
# or a built checkout directory:
dsh plugin --profile web add "C:\dev\dsh-local-models"
```

Use the profile you actually boot (a bare `dsh web` boots `web`). For DSH Desktop, use the **Plugins** page in the app: the Desktop application owns its own profile. CLI installation requires `pnpm` on `PATH`; the Web/Desktop plugin manager supplies its own package manager.

### What has been verified for installation

- In DSH 0.3.0-rc.3 (Desktop), the plugin is installed and enabled from an **absolute local directory** in the desktop profile, recorded as a `link:` dependency.
- The 0.3.0-rc.3 plugin manager's Add plugin dialog accepts a package name, a Git address, a tarball, and an absolute local path; its spec parser (which accepts local `.tgz` paths, tarball URLs and Git URLs) was read while writing this guide.
- **Installing directly from a Git URL was not exercised for 1.1.0.** Registry installation is unavailable because the package is not on npm. For the best-tested route, use Option A's local `.tgz` path or Option B's local directory.

### Verify and update

- The **Plugins** page should list `dsh-local-models` version 1.1.0, enabled, with the `local-models` row active.
- To update, remove the plugin on the Plugins page and install the new release `.tgz` (or re-add the rebuilt directory). Your models, downloads and runtime live outside the package and survive a reinstall.
- To uninstall, remove the plugin on the Plugins page. The data directory is **not** deleted automatically — see [Data directory](#data-directory) if you also want to remove weights and runtime.

## First use

1. Open **Settings** and choose **Local models**. The page shows the detected hardware, the engine status and the data directory.
2. **Get an inference engine.** If no `llama-server` is found, the banner offers **Install runtime**. It downloads the pinned llama.cpp **b13146** asset for your platform from GitHub Releases, verifies its byte length and SHA-256, extracts it safely under `<dataDir>/runtime/llama-b13146/` and picks it up automatically — no administrator rights and no DSH restart. If your network cannot reach GitHub Releases, install llama.cpp yourself (build b12823 drove the verified load/chat run; b13146 was installed and checked with `--version`), then set `runtime.executable` or `DSH_LLAMA_SERVER` and press **Detect again**.
3. **Pick a model.** In **Model library** choose **Curated** (offline, pinned), **Hugging Face**, or **ModelScope**. Optionally filter by publisher in the compact dropdown (shown when the current results have more than one publisher), open a result, read its license, pick a quantization (the recommended one is marked), then **Download**. Vision-capable repos and models carry a small **Vision** (视觉) badge; a vision quantization row says it includes the paired vision projector and shows the combined size.
4. **Wait for the download.** The task moves to the **Installed** tab. One download runs at a time; you can pause, resume, cancel, retry or dismiss tasks. Progress is persisted; after a DSH restart, interrupted tasks come back paused and can be resumed. A download only completes after the expected size, the SHA-256 (when known) and the `GGUF` file header have been verified for every file — the main model and, for a vision variant, its auto-paired `mmproj`.
5. **Load the model.** Press **Start** on the Installed card to preload it, or just select it in the composer — the first request loads it on demand. **Stop** unloads it and frees its VRAM. By default only one local model is kept loaded (`maxLoadedModels`).
6. **Chat with it.** Pick the model in the composer's model selector or through the `/model` popup. It appears under the provider group named by `providerName` (default `本地模型`; set it to e.g. `Local models` in the config for an English group label).
7. **Choose a mode.** Each model is set to **Light** (轻聊) or **Standard** (标准) on its Installed card. Light sends a short persona plus plain user/assistant text and no tools. Standard sends DSH's full instructions, the active tool schemas, and maps tool calls/results. Light is the default and the safer choice for small models.
8. **Add other models.** The **Add model** tab can import an existing local `.gguf` file (registered by path; never copied or deleted), download from a direct `http(s)` URL (optionally with your own SHA-256), or read a Hugging Face / ModelScope repository ID and pick one of its GGUF files. For a local vision model, also fill in the optional **Vision projector (mmproj) path** field with the projector's absolute `.gguf` path. Direct-link downloads are single-file only, so a vision model must come from a repository download or local import.
9. **Vision (image input).** Select a vision model in the composer (it advertises `['text', 'image']` in the selector) and attach an image as usual. The plugin reads the attachment through DSH's attachment service, prepares a request image (longest side ≤ 1280 px, ≤ 1280×1280 pixels, 4 MiB hard limit / 3 MiB target), and sends it to the loopback llama-server as an `image_url` data URL. The image never leaves the machine. Text-only models do not get this capability and show images as placeholder text. Models need a paired, compatible `mmproj`; without one the vision request fails with a clear load/unsupported-content error rather than guessing.

> **Tip:** model downloads can be large (several GB) and a download cannot complete without enough free disk space. The `models/` directory, the partial files and the installed runtime share the data directory shown on the page; `dataDir` can be moved to another drive in the config.

## Choosing a quantization

A quantization trades model quality for memory and disk use. The page marks one variant as **Recommended** and lists the size of each variant; the recommended variant is chosen by a fixed preference order that starts with `Q4_K_M`, then `UD-Q4_K_XL`, `Q4_K_S`, `UD-Q4_K_M`, `Q5_K_M`, and so on. For a vision model, the displayed variant size includes its auto-paired `mmproj` projector.

| Variant | What to expect | When to pick it |
| --- | --- | --- |
| **Q4_K_M** | The usual sweet spot for local chat: good quality at roughly a quarter of 16-bit size. | Default choice; start here unless you have a specific reason not to. |
| **Q5_K_M**, **Q6_K** | Noticeably better preservation than Q4, at a larger size and lower speed. | You have spare VRAM/RAM and want better quality. |
| **Q8_0** | Near-lossless relative to 16-bit, but roughly twice the size of Q4. | Plenty of memory; comparing against the original model. |
| **Q3_K_M**, **IQ4_XS** | Smaller and faster, with a visible quality cost. | Tight memory budgets. Newer `llama.cpp` builds handle the IQ variants best. |
| **Q2_K**, **IQ2_***, **IQ1_***, other 2–3-bit variants | Smallest files, largest quality loss; small models can become incoherent or loop. | Last resort on very constrained hardware. |
| **F16**, **BF16**, **F32** | Full-precision weights; mostly impractical for local use. | Evaluation only. |
| **UD-*** and other publisher-specific labels | Dynamic or custom quantizations from the publisher; size and quality vary. | Compare the listed size and notes; treat it like any other variant. |

Other rules the plugin applies:

- **Multi-part models** (`…-00001-of-0000N.gguf` and friends) are grouped into one variant; **all shards are downloaded** and count toward the displayed size. The preset points at the first shard.
- **Vision projectors (`mmproj`)** are paired automatically with a quantization: one projector per variant, preferring the same quant as the main model, otherwise the order `Q8_0` → `F16` → `BF16` → other known quants. The chosen projector is listed in the variant note and counted in its size; the catalog only auto-selects one (there is no manual projector picker in the UI). MTP heads, `dflash` files and other non-projector auxiliary files are still skipped.
- A **quantity of memory** rule of thumb: `file size + KV cache + compute buffers + working overhead`, not just the file size. KV cache grows with the configured `contextWindow` and the model's layers/heads; 1.1.0 downloads use the configured `contextWindow` default of 8192. If loading fails or the machine starts swapping, choose a smaller model/quantization or lower `contextWindow` before downloading.
- On the verified 8 GB RTX 4060 laptop, Qwen3-1.7B Q4_K_M was the end-to-end test model. Do not assume an 8 B model at Q4 fits in 8 GB VRAM: its file alone is ~5 GB before KV cache and overhead.

### The bundled curated catalog

Snapshot generated 2026-12-18 (the generated file records the exact timestamp). Sizes are the sum of pinned file bytes, in decimal GB; for vision entries the recommended size includes the auto-paired `mmproj`. The download page also shows each variant. Every model is available from both pinned sources.

| Model | Params | License | Recommended | Files size |
| --- | --- | --- | --- | --- |
| Qwen3-8B | 8B | Apache-2.0 | Q4_K_M | 5.03 GB |
| Qwen2.5-0.5B-Instruct | 0.5B | Apache-2.0 | Q4_K_M | 0.49 GB |
| DeepSeek-R1-Distill-Qwen-7B | 7B | Apache-2.0 | Q4_K_M | 4.68 GB |
| Llama 3.1 8B Instruct | 8B | Llama 3.1 Community License | Q4_K_M | 4.92 GB |
| Gemma 3 1B IT | 1B | Gemma Terms of Use | Q4_K_M | 0.81 GB |
| Mistral 7B Instruct v0.3 | 7B | Apache-2.0 | Q4_K_M | 4.37 GB |
| Phi-4-mini-instruct | 3.8B | MIT | Q4_K_M | 2.49 GB |
| gpt-oss-20b | 20B (MoE) | Apache-2.0 | Q4_K_M | 11.62 GB |
| Qwen2.5-VL-3B-Instruct | 3B | Apache-2.0 | Q4_K_M + mmproj Q8_0 | 2.77 GB (1,840.5 + 805.6 MiB) |
| SmolVLM-256M-Instruct | 256M | Apache-2.0 | Q8_0 + mmproj Q8_0 | 0.28 GB (≈266 MiB: 166.9 + 99 MiB) |

The three sub-1 GB entries at the recommended quantization are Qwen2.5-0.5B-Instruct, Gemma 3 1B IT and SmolVLM-256M-Instruct. The last two rows are the vision entries (both from `ggml-org`, each pinned on both hubs); the projector files (`mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf` and `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf`) are included in their sizes. Real-machine image recognition has so far been verified only for SmolVLM-256M (see [Requirements and verified scope](#requirements-and-verified-scope)); Qwen2.5-VL-3B is metadata/file-pinned but not yet image-tested on hardware. The curated list is offline searchable; it is regenerated and pinned by `npm run build:curated` (see [Development](docs/DEVELOPMENT.md)). License identifiers come from the upstream repository metadata; always read the license link shown on the model page before downloading.

## Model sources, licensing and checksums

### Where models come from

| Source | What it is | Notes |
| --- | --- | --- |
| **Curated** | Ten models (eight text + two vision) baked into the plugin as pinned metadata (commits, file list, sizes, SHA-256, license). | Works without a network for browsing. Downloads use both pinned upstreams (Hugging Face and ModelScope) with automatic fallback. The preferred source is Hugging Face unless `DSH_LOCAL_MODELS_PREFER_SOURCE=modelscope` is set. |
| **Hugging Face** | Live public model search and repository detail via the Hugging Face Hub API. | GGUF repositories; public repositories. Text and vision tasks (`text-generation`, `image-text-to-text`, `visual-question-answering`) are accepted. `HF_ENDPOINT` can point at a compatible mirror (for example `https://hf-mirror.com`). Direct access to huggingface.co was unreliable on the current network; ModelScope worked. |
| **ModelScope** | Live public model search and repository detail via the ModelScope APIs. | Public repositories only; text and vision tasks are accepted. `MODELSCOPE_ENDPOINT` overrides the default `https://www.modelscope.cn`. Worked on the current network. |
| **Direct URL** | Paste an `http(s)` link to a `.gguf` file. | Optional SHA-256; the plugin always checks the `GGUF` header and the received size when the server reports one. No `Authorization` header is ever added to a user-supplied URL. **Single file only** — it cannot attach a `mmproj`; use a repository download or local import for vision models. |
| **Local import** | An absolute path to an existing `.gguf` file, plus an optional absolute path to its paired `mmproj` GGUF (`mmprojPath`). | Registered by reference. The extension, `GGUF` header and size are validated for both files; the main file must not be a projector, and the projector name must contain `mmproj` or `projector`. A projector already used by another model, or a main model already imported, is a conflict (no silent upgrade of old records). Nothing is copied or moved. |

The source selector carries a short hint under it: *Curated* is the built-in, verified catalog and works offline; *Hugging Face* and *ModelScope* run live searches over public repositories, where the **publisher** is the author or organisation that uploaded the repository — not necessarily the original model vendor. The **Publisher** dropdown lists only publishers from the current results for the selected source (default option: **All publishers**). A fresh unfiltered search replaces the list instead of accumulating names from earlier queries; switching the source clears both the publisher filter and its choices. With a single publisher and no filter active, the dropdown is hidden. This UI filter uses the existing `vendor` field of the search API.

When a repository is opened, its files are grouped into quantization variants. For live sources the plugin reads the repository tree at a pinned commit and uses the tree's SHA-256 digests when the source provides them; if no digest is available, the variant notes that integrity cannot be checked beyond size and the `GGUF` header.

Vision repositories are recognized from the upstream task/pipeline metadata and GGUF evidence; their models carry a **Vision** badge and `inputModalities: ['text', 'image']`. For each quantization the plugin auto-pairs exactly one `mmproj` projector (same-quant projector first, then `Q8_0`, `F16`, `BF16`, other known quants), adds it to the variant files with `role: 'mmproj'`, and counts it in the variant and model size. Only a variant with such a paired projector advertises image input; a bare `mmproj` is never a loadable model on its own.

**Gated or private repositories are not downloadable in 1.1.0.** If a repository requires accepting a license or signing in, the page links to the model page instead. Accept the terms and download the file yourself, then use **Add model → Import a local file**.

### Licenses

- The **plugin code** is MIT — see [LICENSE](LICENSE).
- **Model weights** are not distributed in this repository or package. Each model is governed by its own license and acceptable-use terms (the curated list includes Apache-2.0, MIT, the Llama 3.1 Community License and the Gemma Terms of Use). Downloading a model does not grant rights beyond its license; read the license link shown before downloading.
- **llama.cpp** is MIT-licensed and is downloaded on demand from the official `ggml-org/llama.cpp` GitHub Releases; no binary is bundled. See [NOTICE](NOTICE) for third-party notices.
- **fflate** (zip/tar.gz parsing) is MIT-licensed and is the plugin's only runtime dependency.
- Model and service names are used only to identify them and remain the property of their owners.

### Integrity checks

- Curated downloads are pinned to an exact commit, every file's byte size and SHA-256.
- Live repository downloads use the source's per-file SHA-256 when provided; the size and GGUF magic are always checked. For a vision variant, both the main model and its paired `mmproj` pass the same checks and resume independently.
- The runtime installer verifies the archive's byte size and SHA-256 against the pinned manifest before it extracts anything, restricts redirects to GitHub-owned hosts, and rejects absolute paths, `..`, drive letters and escaping symlinks/hardlinks in archives.
- Downloads go to `partial/<taskId>/<n>.part` first; a model only appears in the registry after all files pass verification and are moved into `models/<modelId>/`.

## Configuration

The plugin's defaults are shipped in [`cordis.patch.yml`](cordis.patch.yml) as the row `id: local-models`. Override any value in the profile's own `cordis.patch.yml` (for example `<DSH_HOME>/profiles/web/cordis.patch.yml`, or the Desktop profile's patch file) with a later row using the same id:

```yaml
- id: local-models
  config:
    provider: local-models
    providerName: Local models
    dataDir: ''
    contextWindow: 16384
    maxTokens: 2048
    defaultMode: light
    maxLoadedModels: 1
    lightSystemPrompt: 'You are a helpful assistant. Answer concisely and accurately. Do not use tools or special markup.'
    runtime:
      executable: ''
      extraArgs: []
      startupTimeoutSeconds: 120
      memoryMarginMiB: 512
```

| Key | Default | Meaning |
| --- | --- | --- |
| `provider` | `local-models` | Provider route recorded in sessions and registered with DSH's LLM registry. **Do not change it after you have used a local model** — existing sessions refer to the old route. |
| `providerName` | `本地模型` | Group label shown in the native model selector and `/model` popup. |
| `dataDir` | `''` | Data directory for installed models, downloads and the runtime. Empty means `$DSH_HOME/local-models`. An absolute path is recommended. |
| `contextWindow` | `8192` | Default context window for newly downloaded models (512–1,048,576). Also the value used when the router builds models.ini and when the compaction policy is calculated. Import clamps to the GGUF header's native context when one is found. |
| `maxTokens` | `1024` | Default maximum reply length (1–131,072) for newly installed models; also input to the compaction policy. |
| `defaultMode` | `light` | `light` or `standard` mode for newly installed models. Existing models keep their own `mode`, which can be changed in the UI. |
| `maxLoadedModels` | `1` | How many local models the router may keep loaded at once (1–8, passed as `--models-max`). |
| `lightSystemPrompt` | a short Chinese assistant prompt | System prompt used by Light mode. |
| `runtime.executable` | `''` | Absolute path to `llama-server` (a file, a directory containing it, or `bin/llama-server`). Empty means auto-detect. |
| `runtime.extraArgs` | `[]` | Extra arguments appended to the router process command line. Use arguments accepted by your `llama-server` build. |
| `runtime.startupTimeoutSeconds` | `120` | Seconds to wait for the router to become healthy and for a model load to finish (10–600). |
| `runtime.memoryMarginMiB` | `512` | VRAM the router should keep free per device (`--models-memory-margin`; 0–65536). |

`contextWindow`, `maxTokens` and `defaultMode` are applied when a model is downloaded or imported. Existing entries keep the values recorded in `models.json`; changing the config later only affects newly installed models. In 1.1.0 the settings page exposes per-model **mode**; per-model context/max-token editing is done by installing with the desired config values.

### Runtime detection order

When `runtime.executable` is empty, the plugin probes `llama-server` candidates with `--version` in this order and uses the first runnable one:

1. `runtime.executable` (also accepts a directory; expands `llama-server.exe` / `llama-server` and `bin/…`);
2. the `DSH_LLAMA_SERVER` environment variable;
3. `$DSH_HOME/tools/llama-*/llama-server(.exe)` (newest numeric build first — this is where DSH's own tools live);
4. runtimes installed by this plugin under `<dataDir>/runtime`;
5. `llama-server` on `PATH`.

The chosen executable must support the llama-server **router API** the plugin relies on: `--models-preset`, `/health`, `GET /models`, `POST /models/load`, and `POST /models/unload?wait=1`. Build b12823 was verified for load/chat and build b13146 was installed and checked with `--version`.

### Environment variables

| Variable | Default | Effect |
| --- | --- | --- |
| `DSH_HOME` | `~/.dsh` | DSH home. The default data directory is `$DSH_HOME/local-models`; DSH's `tools/llama-*` runtimes are also searched there. There is no separate `DSH_LOCAL_MODELS_HOME` variable; use `config.dataDir` for a custom location. |
| `DSH_LOCAL_MODELS_PREFER_SOURCE` | unset (Hugging Face first) | Set to `modelscope` to try the ModelScope source first for curated downloads; any other value keeps Hugging Face first. |
| `DSH_LLAMA_SERVER` | unset | Path to a `llama-server` executable, used after `runtime.executable` in detection. |
| `HF_ENDPOINT` | `https://huggingface.co` | Hugging Face-compatible origin for search, detail and download URLs (for example `https://hf-mirror.com`). |
| `MODELSCOPE_ENDPOINT` | `https://www.modelscope.cn` | ModelScope origin override. |
| `HF_TOKEN` | unset | Optional Hugging Face token for public API rate limits. Sent only to the configured Hugging Face origin, never to redirects or other hosts. |
| `MODELSCOPE_API_TOKEN` | unset | Optional ModelScope token; same first-party-only rule. |

There is no dedicated environment variable for the plugin's data or runtime path; use `dataDir` and `runtime.executable` (or `DSH_HOME` / `DSH_LLAMA_SERVER`). Gated model downloads remain unsupported even when a token is set.

## Privacy and security

- **Local inference by default.** A request for a local model goes from the DSH Host to a `llama-server` process on `127.0.0.1`, started by the plugin with a fresh random API key for each router run. The plugin opens no other listening socket. The port is chosen dynamically and the key is never exposed to the browser or written to logs.
- **Images stay local too.** For a vision model, image attachments are read through DSH's local attachment service, prepared as a request image and sent only to the loopback `llama-server` as an `image_url` data URL. The plugin does not upload or forward image data, and never logs image bytes or prompts.
- **No telemetry, no cloud forwarding.** The plugin does not send prompts, conversations or model files to Hugging Face, ModelScope, DeepSeek or anyone else. Search terms and repository IDs go only to the catalog source you selected (Curated searches stay local). DSH features outside this plugin are governed by DSH's own settings.
- **Explicit downloads.** Model weights, vision projectors (`mmproj`) and the llama.cpp runtime are fetched only after you click the corresponding action. No weights, projectors or llama.cpp binaries are in this repository or package.
- **Checksums and safe archives.** Curated files are checked against pinned size and SHA-256; the runtime archive is checked against the manifest before extraction; archive entries with absolute paths, `..`, drive letters or escaping links are rejected. Redirects are followed manually with an allow-list and per-origin Authorization.
- **No repository code is run.** Only `.gguf` data files are downloaded from model repositories. Model-card scripts, READMEs, executables and other repository files are never executed.
- **Scoped settings API.** The management API is registered on DSH's own authenticated, same-origin Web route at `/dsh-local-models/api`; the plugin adds no unauthenticated listener.
- **Local imports stay yours.** Imported files are referenced by absolute path and are never copied. “Delete” on a local import only removes the registry entry; only files under `models/<id>/` managed by the plugin are deleted.
- **Tokens stay first-party.** `HF_TOKEN` / `MODELSCOPE_API_TOKEN` are only attached to requests to the matching configured origin; redirect handlers drop them when the host changes.
- **Model files are untrusted input.** A malicious GGUF — main model or `mmproj` projector — could exploit a parser bug in llama.cpp. Both files are passed to llama-server; prefer curated sources, keep the pinned runtime updated, and load only models from publishers you trust.

To report a vulnerability, read [SECURITY.md](SECURITY.md) and use GitHub Security Advisories — please do not open a public issue for a vulnerability that could expose other users.

## Compaction compatibility

DSH's `compaction-basic` plugin reserves a large `headroomTokens` value (65,536 by default), sized for cloud models. With a local model whose context window is 8K, that budget is negative, so **switching an existing conversation to a small-context local model** can fail with `MODEL_SWITCH_COMPACTION_FAILED` before the request ever reaches this plugin's adapter.

### What the plugin can do

When DSH's optional `configEditor` service is present **and** the profile exposes a directly addressable, active, top-level `compaction-basic` row (an entry with a live fiber), the plugin makes a best-effort attempt to keep `modelPolicies` entries for its own provider (`local-models`) in step with the installed models:

- `headroomTokens` = `min(2048, max(64, floor((contextWindow − maxTokens) × 0.2)))`
- `maxTokens` = `max(64, min(maxTokens, 1024, floor(contextWindow / 8)))`
- `thresholdRatio` = `0.8`, `retainRatio` = `0.16`, `provider` = configured provider, `model` = the installed model id
- models whose `contextWindow − maxTokens` is below 512 are skipped, because no valid compaction budget can be built for them

Only entries for this plugin's own provider are replaced; other providers' policies and every other `compaction-basic` setting are preserved.

The attempt runs after the installed-model set changes (a successful run records a local signature; if a run fails, the next trigger tries again) and from the settings page's state poll (`GET /state`, through `onStateRead`). It is deliberately not issued from the plugin's startup transaction: DSH's ConfigEditor rejects edits queued from inside that loader/HMR transaction, so the first safe attempt comes from an ordinary HTTP request context. Transient "entry no longer available / no longer active" and nested-HMR errors are retried a few times with backoff; a persistent failure is logged as a warning only and never blocks model operations.

### What this means on DSH Desktop 0.3.0-rc.3

In the default DSH Desktop composition, `compaction-basic` is **not a top-level profile row**. It is embedded in the plugin list of each agent preset (`preset-standard`, `preset-ptc`, `preset-cordis`, …), inside a `compaction` group. DSH's ConfigEditor can only address top-level profile rows; those nested entries have no live fiber and cannot be edited by the plugin. The plugin detects this (`entry.fiber === undefined`), leaves the preset untouched and returns quietly — this is the normal, expected outcome on DSH Desktop 0.3.0-rc.3. **Do not expect the automatic policies to be present there.**

**Workaround:** start a **new conversation** and select the local model there. `MODEL_SWITCH_COMPACTION_FAILED` happens when an existing (usually large) conversation is re-targeted to a model with a small context window; a fresh conversation with the local model has no large history to compact. If a conversation already failed to switch, its previous request header is left intact; use a new conversation for the local model instead.

### Manual policies for advanced users (optional)

If you want compaction to work when switching an existing conversation on DSH Desktop, add a matching `modelPolicies` entry to the `compaction-basic` plugin inside the agent preset you use (in the Desktop profile's patch layer, e.g. the `preset-standard` → `plugins` → `compaction` group → `compaction-basic` entry; this is an advanced profile edit — back up your profile first). For an installed model with `contextWindow = 8192` and `maxTokens = 1024`, the formulas above give `headroomTokens = 1433` and `maxTokens = 1024`:

```yaml
# Example: add under the compaction-basic entry inside the preset you use.
config:
  modelPolicies:
    - provider: local-models
      model: qwen3-1-7b        # the installed model id (see models.json)
      thresholdRatio: 0.8
      headroomTokens: 1433
      retainRatio: 0.16
      maxTokens: 1024
```

`modelPolicies` overrides are exact `(provider, model)` routes; keep the other policy fields as shown and never set both `retainRatio` and `retainTokens` for one policy. This is DSH `compaction-basic` configuration, separate from this plugin's own config; see DSH's `compaction-basic` documentation for the authoritative field semantics. The plugin's implementation lives in [`src/host/compaction.ts`](src/host/compaction.ts).

## Known limitations

- **DSH 0.3.0-rc.3 only.** The plugin relies on that release's `llm`, `webServer`, `configEditor` and client-slot APIs; other DSH versions are untested.
- **Compaction on existing conversations.** The automatic policy bridge is skipped on the default DSH Desktop composition (preset-embedded `compaction-basic`); switching an existing large conversation to a small-context local model may fail with `MODEL_SWITCH_COMPACTION_FAILED`. Start a new conversation with the local model, or add manual policies as described in [Compaction compatibility](#compaction-compatibility).
- **Platform coverage.** Only Windows 11 x64 + NVIDIA RTX 4060 8 GB has been run end-to-end. macOS/Linux runtime installers are unit-tested and a real macOS archive extraction was validated, but no real macOS/Linux end-to-end session exists. One-click runtime install covers only Windows x64, Linux x64 and macOS arm64/x64; other targets need `runtime.executable`. Only the pinned Vulkan/CPU (and macOS Metal-enabled) builds are provided; no CUDA asset is bundled.
- **Vision scope.** Image input works only for GGUF vision models that llama.cpp supports and that are paired with a compatible `mmproj`; the plugin does not validate architecture compatibility up front, so a missing or mismatched projector makes loading fail (with a diagnostic). Video/audio input, image editing/generation, training and fine-tuning, and third-party runtimes are not supported. Only one projector is auto-selected per variant — there is no manual projector picker. A `mmproj` file cannot be loaded on its own as a language model.
- **Vision memory and context.** A vision request must fit the image tokens into the context window alongside the conversation, and VRAM/RAM grows with the main model + projector + context. The verified SmolVLM-256M pair used about 393 MiB VRAM, but that is not a general bound.
- **Vision verification is partial.** Real image inference was verified only with `SmolVLM-256M-Instruct-Q8_0.gguf` + `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf` on build b12823. `Qwen2.5-VL-3B-Instruct` is pinned on both hubs in the same format but was not image-tested on real hardware this round. Vision-model tool calling / standard-mode behaviour depends on the model template and llama.cpp.
- **Public repositories only.** Gated or private models cannot be downloaded in 1.1.0; download them yourself and import the file.
- **No per-model context editor.** `contextWindow` / `maxTokens` are fixed at install or import time from the config (imports clamp to the native GGUF context when one is found). Only the conversation mode can be changed per model in the UI.
- **No model-side thinking.** The generated preset sets `reasoning-budget = 0` for every router model, so reasoning models do not get a thinking budget; reasoning chunks are still parsed if a build emits them.
- **Tool calling is model-dependent.** Standard mode sends DSH tools, but small models may ignore or misuse them; Light mode never sends tools.
- **Downloader limits.** One download at a time; resume depends on the source honouring HTTP Range; large models need free disk in `dataDir`; HF direct connectivity was unstable on the tested network while ModelScope worked (curated downloads fall back automatically). Direct-link downloads are single-file and cannot pair an `mmproj`; use a repository download or local import for vision models.
- **No auto-update / npm release.** 1.1.0 is distributed as a GitHub Release archive and installed locally; update by reinstalling. A pixel-level visual review of the settings page was not performed for this release (logic/copy tests cover it).
- **Runtime pin.** The managed runtime is fixed to llama.cpp b13146; compatibility with future router API changes is not guaranteed. Use `runtime.executable` for a custom build.

## Data directory

Unless `dataDir` is set, the plugin stores everything under `$DSH_HOME/local-models` (usually `~/.dsh/local-models`). The directory is outside the plugin package, so reinstalling or upgrading the plugin keeps your models and downloads.

```text
<DSH_HOME>/local-models/
├─ models.json                  # installed-model registry (source, license, file paths, context, mode, …)
├─ models/<modelId>/<files>     # managed downloads; one directory per model
├─ downloads/downloads.json     # persisted download queue and task state
├─ partial/<taskId>/<n>.part    # resumable partial files; removed after success/cancel
├─ runtime/llama-b13146/        # installed pinned llama.cpp runtime + .dsh-runtime.json marker
├─ runtime/models.ini           # generated llama-server preset (rebuilt on changes / removed on dispose)
├─ logs/plugin.log              # plugin boot and lifecycle diagnostics
├─ logs/runtime.log             # llama-server router stdout/stderr (rotated at ~4 MiB)
└─ logs/…                       # other logs created as needed
```

- Managed downloads are placed in `models/<modelId>/`; the model's primary file, any shards and any paired `mmproj` are recorded in `models.json` (with `role` and `inputModalities`). A vision model's `sizeBytes` is the total of all its files.
- A model imported from a local path lives wherever you put it. Only its absolute path is recorded; no bytes are copied and **Delete** never removes the original file.
- `downloads/downloads.json` is inside `downloads/`, not at the root of the data directory. A restart parks in-flight tasks as **paused**; pressing **Resume** continues with HTTP Range from the partial file.
- Removing a plugin from DSH does not delete the data directory. To remove everything, uninstall the plugin and then delete the data directory manually (this deletes all downloaded models and the runtime).

The Host's internal layout, flows and APIs are described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Development and testing

```bash
npm ci
npm run build     # clean, tsc (Host), tsdown (browser client)
npm test          # build + all tests via node:test and tsx
npm run verify    # package/release preflight
```

- `npm test` runs the TypeScript and JavaScript suites under `tests/` through `node --import tsx --test`; no external network or GPU is required. Tests use loopback mock HTTP servers and temporary directories. A runtime integration test runs only when `DSH_LOCAL_MODELS_TEST_GGUF` (or `DSH_TEST_GGUF`) points at a real GGUF and a usable `llama-server` is found.
- `npm run typecheck` checks the Host type graph without emitting; `npm run test:unit` runs the test runner without rebuilding.
- CI (`.github/workflows/ci.yml`) runs **Node 24** on Ubuntu and Windows: `npm ci` → `npm run build` → `npm test` → `npm run verify`.
- Manual/live checks that are not part of `npm test`: `npx tsx scripts/smoke-catalog.mjs` (live catalog search and optional small download), `node scripts/verify-runtime-manifest.mjs --live` (manifest vs. GitHub Releases) and `node scripts/build-curated.mjs` (regenerate curated data).
- Detailed build layout, test map, how to release and how to refresh curated/runtime pins: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). Contribution rules: [CONTRIBUTING.md](CONTRIBUTING.md).

## FAQ

**Is this an official DeepSeek plugin?**
No. It is an independent community plugin; see [Non-affiliation and license](#non-affiliation-and-license).

**Do I need an API key or an internet connection?**
No API key is needed for local models. You need a connection to download a model and (if none is present) the llama.cpp runtime; after that, chat runs locally. Catalog search needs a connection only for the Hugging Face / ModelScope sources.

**Does it work with Ollama, LM Studio or node-llama-cpp?**
No. 1.1.0 drives `llama-server` from llama.cpp only (managed, or one you point it at), and uses its router API. In-process inference and other runtimes are not supported.

**Which llama-server builds work?**
Any build that supports `--models-preset` and the `/models/load` + `/models/unload` router endpoints. Build b12823 was used for a real load/chat run; build b13146 was installed and verified with `--version`. An older build without the router API is detected but cannot be used for starting models.

**Why does switching to my local model fail with `MODEL_SWITCH_COMPACTION_FAILED`?**
DSH's `compaction-basic` keeps a 65,536-token headroom by default, which does not fit a small-context local model. The plugin can only write valid per-model `compaction-basic` policies when the profile has a top-level, active `compaction-basic` row that DSH's config editor can address; DSH Desktop 0.3.0-rc.3 embeds compaction inside agent presets, so that bridge is safely skipped there. **Start a new conversation with the local model** (or add manual `modelPolicies` as shown in [Compaction compatibility](#compaction-compatibility)).

**Where are my model files? What happens if I uninstall the plugin?**
Everything is under `$DSH_HOME/local-models` (or `dataDir`); imports stay where you put them. Uninstalling the plugin does not delete this directory.

**Hugging Face search or downloads fail. What can I do?**
Direct access to huggingface.co was unstable on the network this release was tested on, while ModelScope worked. Choose **ModelScope** as the source, or set `HF_ENDPOINT` to a compatible mirror and restart DSH. Curated downloads automatically try the other pinned source when the preferred one fails; set `DSH_LOCAL_MODELS_PREFER_SOURCE=modelscope` to prefer ModelScope first.

**Can I use a vision model (mmproj) or images?**
Yes, for GGUF vision models that llama.cpp supports and that are paired with a compatible `mmproj` projector — for example the curated `SmolVLM-256M-Instruct` or `Qwen2.5-VL-3B-Instruct` (real-image verification so far covers SmolVLM only). Use a repository download (the projector is auto-paired), or **Add model → Import a local file** with both the main model path and the vision-projector path; a direct-link download is single-file and cannot attach a projector. The model then declares `inputModalities: ['text', 'image']` and accepts image attachments in DSH. Video/audio input, image generation or editing, and training are not supported. A missing or mismatched projector fails to load with a diagnostic.

**Do I need to re-download my models after upgrading?**
No. Existing models and their metadata stay valid. A model without a paired `mmproj` simply remains text-only (`inputModalities` defaults to `['text']`). To gain image input, download a vision variant from the catalog or import a local model together with its projector.

**Why is a gated model not downloadable?**
1.1.0 only downloads public repositories. Accept the license and download the file on the model page, then import the `.gguf` with **Add model → Import a local file**.

**Can I change the context window of an installed model?**
The context window is stored when the model is installed (downloads use `config.contextWindow`, default 8192; imports are clamped to the GGUF header's native context when it is found). Change the config before downloading, or edit the recorded value in `models.json` while DSH is stopped. The UI exposes per-model **mode**; a per-model context editor is not part of 1.1.0.

**Why can't I select a model I just downloaded?**
Installed models are announced through DSH's `llm/models-updated` event so the selector refreshes automatically. If the selector looks stale, reopen it or restart DSH. Make sure the bundle is enabled on the Plugins page and the `local-models` row is running.

**Is my model kept loaded forever?**
No. The router is started lazily, `maxLoadedModels` defaults to 1, and **Stop** unloads the model and releases VRAM. The router process itself is released when the plugin is disposed, and stopping/restarting DSH tears down the process tree.

**Where do I report bugs or request features?**
Use the repository's [issue templates](https://github.com/LCCYDWSTW/dsh-local-models/issues/new/choose). Report security problems privately via GitHub Security Advisories; see [SECURITY.md](SECURITY.md).

## Non-affiliation and license

`dsh-local-models` is an independent community project. It is **not affiliated with, endorsed by, or supported by** DeepSeek, Hugging Face, ModelScope, the llama.cpp project, or any model publisher. Names of model families and services are used only to identify them.

- The plugin source is licensed under the **MIT License** — see [LICENSE](LICENSE).
- **No model weights** are distributed in this repository or package. Weights and the llama.cpp runtime are downloaded from their original sources under their own licenses and terms; see [NOTICE](NOTICE) and the license link shown for each model.
- llama.cpp is MIT-licensed; `fflate` is MIT-licensed. The full original notices for dependencies are in [NOTICE](NOTICE).

If you use this project, you are responsible for complying with the licenses and acceptable-use terms of any model you download and with the terms of the services you use to obtain it.
