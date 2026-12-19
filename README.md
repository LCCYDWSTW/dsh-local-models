# dsh-local-models

Local GGUF models for DeepSeek Harness: search, download, run, and chat with them from the native model selector.

[简体中文](README.zh.md) · [Architecture](docs/ARCHITECTURE.md) · [Development](docs/DEVELOPMENT.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

[![CI](https://github.com/LCCYDWSTW/dsh-local-models/actions/workflows/ci.yml/badge.svg)](https://github.com/LCCYDWSTW/dsh-local-models/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **Independent community plugin.** Not affiliated with, endorsed by, or supported by DeepSeek, Hugging Face, ModelScope, the llama.cpp project, or any model publisher. See [Non-affiliation and license](#non-affiliation-and-license).

## What it is

`dsh-local-models` adds a **Settings → Local models** page to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) and a native DSH LLM provider called `local-models`. From that page you can search a pinned curated list, Hugging Face or ModelScope, download a GGUF quantization with resume and checksum verification, import an existing `.gguf` file, and start or stop a model on a llama.cpp `llama-server` runtime managed by the plugin. Since **1.2.0** it also runs **local vision GGUF models**: a model paired with a vision projector (`mmproj`) can accept image attachments in a normal DSH conversation and answer them on this machine. **1.2.1** adds a download-only **attached asset-bundle** task for the community Qwen4-35B-A3B Strata 8GB kit — it appears in the download list but is not a model (see [Attached asset bundles](#attached-asset-bundles)). **1.2.2** corrects the online size and memory hints — online sizes are whole-repository totals labelled **Repo total / 仓库合计**, never a one-file VRAM warning, and Qwen4 Engram rows use **Full load / 全量载入** wording (see [Minimum memory estimate](#minimum-memory-estimate)) — and adds an `hfEndpoint` setting for Hugging Face mirrors. **1.3.0** adds custom model organization (categories, display names, selector visibility and default thinking effort), a **Qwen4 thinking-effort selector**, a Qwen4-only **low-memory runtime preset**, and a **standard-mode guard** that requires at least 32K context. **1.3.1** adds Qwen3.5's two-state **关 / 开** thinking switch (via `chat_template_kwargs.enable_thinking`) alongside Qwen4's four levels and caps Qwen3.5 thinking at a 512-token budget.

Installed models are advertised through DSH's own LLM registry, so they show up in the normal model selector in the composer and in the `/model` popup — there is no separate chat window. Prompts and image attachments go only to the local runtime: no cloud API key is needed for a local model, and the plugin sends no telemetry.

The plugin is a DSH **bundle**: the Host half registers the LLM adapter and the settings API, and the browser half registers one settings section. Model weights, vision projectors, the llama.cpp runtime and the optional attached bundle files are never shipped in this repository or package; they are downloaded only on demand.

## Features

- **Settings page** — *Model library*, *Installed* and *Add model* tabs, live engine/hardware status, task progress, bilingual (Chinese/English) copy and light/dark-aware styling. On the Installed tab, active downloads stay at the top while completed download records collapse behind an expandable summary; removing a record never deletes model files.
- **Model organization (1.3.0)** — user-defined categories (none are pre-created) are stored in display order in `models.json`. The Installed tab groups cards under category headers and offers an inline **Manage categories** manager (create/rename/delete — deleting unassigns models and never deletes them or their files). Each card has one-click **category chips** and a directly visible **Show in model selector** checkbox; **Organize** edits the display name (1–80 characters) and, for Qwen4, the default thinking level. The native selector omits models with `showInSelector: false`, sorts by saved category order (uncategorized last, then store order) and shows the category as a neutral DSH badge. Renaming a category moves its models; category names are 1–32 characters and `未分类` / `uncategorized` / `ungrouped` are reserved. Hidden models stay installed and still resolve for existing sessions. See [Model organization and Qwen4 thinking](#model-organization-and-qwen4-thinking-130).
- **Curated catalog** — ten pinned GGUF models covering text and vision: Qwen, DeepSeek, Llama, Gemma, Mistral, Phi, gpt-oss, plus two `ggml-org` vision models (`Qwen2.5-VL-3B-Instruct`, `SmolVLM-256M-Instruct`). Three models are under 1 GB at their recommended quantization; the two vision entries include their paired `mmproj` projector in the shown size. Every curated file is pinned to a commit, byte size and SHA-256, and each curated entry locks both a Hugging Face and a ModelScope source (sizes and hashes must agree). If the first source fails, the download automatically tries the other one.
- **Live discovery** — search public Hugging Face and ModelScope repositories (text and vision: GGUF repos in the `image-text-to-text` / `visual-question-answering` pipelines are accepted), inspect a repository and its GGUF files, group quantizations (including multi-part shards, with a vision variant listing and counting its auto-paired `mmproj`), filter the current results by publisher in a compact dropdown, and see license metadata before downloading. Results and details show the **publisher** (repository owner) plus an **Official** or **Third-party** badge and the original model vendor when it differs; a short legend explains the distinction. See [How to tell official, third-party and community uploads](#how-to-tell-official-third-party-and-community-uploads).
- **Source provenance (1.2.0)** — every catalog result is classified into an original model vendor (`modelVendor`), a repository publisher (`publisher`, the owner/upload account), and a publisher kind: `official` only when the owner is that vendor's recognized official account, otherwise `community` (third-party quantizers, labs, individuals, and unrecognized brands). The Publisher dropdown filters by repository owner for every source. These are built-in recognition rules, not platform certification or a quality rating. *Vision* badges remain a separate, capability-only signal.
- **Size scope and memory hints (1.2.0, corrected in 1.2.2)** — estimates use only model-scope sizes: a curated card/detail uses its recommended-variant size (including a paired `mmproj`), and each quantization row uses that variant's own size. Online search/detail sizes are repository totals across all quantizations/files (`sizeScope: 'repo'`) and are shown as **仓库合计 / Repo total** with a tooltip; they never produce a fit warning. Qwen4 Engram/ultra-sparse MoE rows are labelled **全量载入 / Full load** (informational, not a minimum-VRAM warning). See [Minimum memory estimate](#minimum-memory-estimate).
- **Attached asset bundles (1.2.1)** — a download-only preset can appear in the same task list as models without becoming one. The first preset is the **Qwen4-35B-A3B Strata 8GB kit**: six pinned files (35,580,272,742 bytes ≈ 33.14 GiB) — the Unsloth `UD-IQ4_XS` shards, the `MTP` `Q8_0` draft head, `mmproj-F16`, and the Strata Windows CUDA 13 engine archive and installer — downloaded into `<dataDir>/qwen4-8gb-strata/`. An existing preset folder is adopted once at startup; complete files are skipped, partial files resume with HTTP Range, and every file is checked against its pinned size + SHA-256 (no `GGUF` magic is required). Bundle files are never moved into `models/` or offered to the model selector. See [Attached asset bundles](#attached-asset-bundles).
- **Safe, resumable downloads** — persisted across restarts, HTTP `Range` resume (`206` is validated, a `200` restarts only that file), pause/resume/cancel/retry/dismiss, size + SHA-256 + `GGUF` header checks for model files, manual redirect following with per-origin auth, and a direct-URL mode with optional SHA-256. A vision variant is a multi-file download: the main model and its paired `mmproj` are downloaded, verified and installed together. Model downloads run one at a time; an attached asset bundle uses one separate transfer lane and is verified by exact size + SHA-256 without the `GGUF` requirement.
- **Managed llama.cpp runtime** — one-click install of the pinned official llama.cpp release **b13146** for Windows x64, Linux x64 and macOS arm64/x64: manifest-pinned asset URLs, byte length and SHA-256 checked before extraction, path-safe zip/tar.gz extraction, staged atomic replacement and no admin rights. An existing `llama-server` (detected or configured) can be used instead; build b12823 drove the 1.2.x load/chat runs, and build b13146 drove the 1.3.0 Qwen4 and Qwen3.5 runs and the 1.3.1 Qwen3.5 thinking test. Qwen4 requires a Qwen4-capable build.
- **Router lifecycle** — a single lazily started `llama-server` router serves all installed models; start/stop a model, reload the preset after changes, load on first chat use, poll state, and release VRAM deterministically (including the whole child process tree).
- **Native LLM adapter** — streaming text, reasoning parts, tool calls/results and token usage, with exactly one terminal `finish` chunk even on errors or cancellation.
- **Local vision GGUF** — a GGUF model with a paired `mmproj` vision projector can be downloaded or imported like a text model. The adapter then advertises `inputModalities: ['text', 'image']`; DSH hands image attachments to the plugin, which asks the local attachment service for a request image (longest side ≤ 1280 px, at most 1280×1280 pixels, 4 MiB hard limit / 3 MiB target) and sends it to the loopback llama-server as an `image_url` data URL. Images are never uploaded to a cloud service. Only models with a paired projector accept images; text-only models keep their previous behaviour and render images as placeholder text.
- **Light and standard modes** — *Light* sends a short persona plus plain user/assistant chat and no tools (best for small models); *Standard* forwards DSH's full instructions, tool definitions, and tool traffic for agent-style use. Since **1.3.0**, standard mode requires at least **32K context**: the **标准** button is disabled for 8K/4K models with the note `标准模式需 ≥32K 上下文`, the API rejects `setMode: 'standard'` with `STANDARD_MODE_CONTEXT_TOO_SMALL`, and a legacy small-context `standard` selection falls back to `light` on load. Over-length prompts get an actionable Chinese hint on HTTP and SSE errors.
- **Thinking levels & low-memory preset (1.3.0; Qwen3.5 added in 1.3.1)** — Qwen4 models expose DSH's native thinking selector with four efforts (**关 / 低 / 中 / 高** → `reasoning_effort` `none` / `low` / `high` / `xhigh`; raw `medium` is rejected by the template, so **中** maps to `high`). Qwen3.5 models expose a binary **关 / 开** switch sent as explicit `chat_template_kwargs.enable_thinking` (`false` / `true`), defaulting to 关 because b13146's template/server default is on; both families save a per-model default. Qwen3-VL and other unverified families get no fake options. The generated preset uses `reasoning-budget = -1` for Qwen4, `512` for Qwen3.5 (leaving room for the answer under the default 1024-token reply) and `0` for everything else. Qwen4 also gets a Qwen4-only low-memory placement policy (`mmap`, lazy loading, CPU embedding override, `n-cpu-moe = 41`, `fit`, q8_0 KV caches, `parallel = 1`); the author's b13146 run loaded Qwen4-35B-A3B UD-IQ2_XXS on an 8 GB VRAM / 15.2 GB RAM laptop. Qwen4 needs a Qwen4-capable runtime (b13146; b12823 fails with `unknown pre-tokenizer type: 'qwen4'`) and a user-installed model. See [Model organization and Qwen4 thinking](#model-organization-and-qwen4-thinking-130).
- **Local import by reference** — register an existing `.gguf` path without copying or moving it. For a vision model, also enter the absolute path of its paired `mmproj` GGUF. Deleting the model only removes the entry; the original files are left alone.
- **Compaction compatibility (conditional)** — when the active profile exposes a top-level, live `compaction-basic` row that DSH's config editor can address, the plugin best-effort maintains per-model `compaction-basic` policies for its own provider. DSH Desktop 0.3.0-rc.3 embeds compaction inside agent presets, which the editor cannot address, so there the plugin safely skips this; switching an existing large conversation to a small-context local model can still fail with `MODEL_SWITCH_COMPACTION_FAILED` — **start a new conversation for the local model**. See [Compaction compatibility](#compaction-compatibility).
- **Privacy-first defaults** — loopback-only inference (prompts and request images included) with a fresh random API key per router start, same-origin authenticated settings API, no telemetry, no tokens sent to redirects.

## Requirements and verified scope

- **DeepSeek Harness 0.3.0-rc.3** — declared as `engines.dsh: ^0.3.0-rc.3`. Other DSH versions may work but are not verified.
- **Node.js ≥ 22.19** is required by the package; the CI workflow and the verified build use **Node 24**.
- A 64-bit platform covered by the runtime installer (see the table below), or a compatible `llama-server` you install yourself.
- **pnpm** for installing the plugin from the CLI (DSH Desktop/Web's Plugins page uses the package manager supplied by DSH).
- **GGUF text models** and **vision GGUF models with a paired `mmproj` projector** are supported (architectures supported by llama.cpp). Audio/video input, image editing or generation, training and fine-tuning are out of scope for 1.3.1.
- **Attached asset bundles (1.2.1)** are download-only; the one preset contains Strata Windows CUDA 13 kit files, but the plugin does not install or run Strata and does not load the kit's files through `llama-server`. (Separately, 1.3.0 can run a user-installed Qwen4 GGUF such as UD-IQ2_XXS through the normal runtime — see [Model organization and Qwen4 thinking](#model-organization-and-qwen4-thinking-130).) See [Attached asset bundles](#attached-asset-bundles).

**Tested in a real app**

- **Windows 11 x64 + NVIDIA GeForce RTX 4060 Laptop GPU (8 GB VRAM)** with DSH Desktop 0.3.0-rc.3, exercised through the real plugin API: the plugin was installed from an absolute local directory and enabled; the *Local models* settings section registered live; the curated catalog exposed all 10 entries; a real ModelScope search succeeded; a local Qwen3-1.7B GGUF was imported by reference and went through start → chat → stop on the managed `llama-server` router (build b12823); the curated Qwen2.5-0.5B-Instruct download (491 MB) was fetched through the ModelScope fallback and passed the size, SHA-256 and GGUF checks; pause/resume and mode switching worked; deleting an external import kept the original file, and re-importing it worked. The pinned b13146 runtime installed successfully and passed its `--version` check; **b12823** (`$DSH_HOME/tools/llama-b12823`) drove the original 1.2.x load/chat run. In 1.3.0–1.3.1, **b13146** (`<dataDir>/runtime/llama-b13146`) was used for the Qwen4 and Qwen3.5 live runs described below.
- **Real vision inference (SmolVLM only)** — on the same Windows 11 + RTX 4060 8 GB machine, build **b12823** loaded `SmolVLM-256M-Instruct-Q8_0.gguf` together with `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf` through the real runtime preset (`mmproj = …`) and `POST /v1/chat/completions`. A red-background image showing **42** was answered with **“42”** and its background with **“Red”**; plain-text chat also worked. After loading, about **393 MiB** of VRAM was in use (Windows Task Manager), returning to about **10 MiB** after unload. **Qwen2.5-VL-3B-Instruct was not run on real hardware this round** — only its metadata and files are pinned on both hubs in the same format.
- **Attached bundle adoption (download only)** — on the same Windows 11 x64 machine, an existing `<dataDir>/qwen4-8gb-strata/` folder was adopted as task `bundle-qwen4-strata-8gb` when the plugin reloaded; the log showed `已接入附加下载任务：Qwen4-35B-A3B · Strata 8GB 套件（6 个文件）`. The bundle and a Qwen4 Q4_K_M model download ran concurrently (one model lane + one bundle lane). At the point checked, 2/6 files were complete — the engine archive and installer, both SHA-256-matched to the pinned values — and the MTP file had resumed via HTTP Range and was growing. This exercised the download/verification task only: the kit was not run, and no model was installed from it.
- **Qwen4 live run and thinking checks (1.3.0)** — on the same Windows 11 + RTX 4060 8 GB machine (15.2 GB RAM, Vulkan), **b13146** loaded **Qwen4-35B-A3B UD-IQ2_XXS** (two shards, `mmproj` excluded / text-only) at a 4096-token context window with the new low-memory preset and replied. Load was about **33 s** directly with **~4.1 GiB VRAM**; a short cold request took about **48 s including load**, and a warm second short reply **1.1 s**. Thinking checks against the same runtime/model: `none` produced no reasoning, `low` and `high` produced reasoning, and raw `medium` returned **HTTP 400** (the template accepts `low` / `high` / `xhigh`), which is why **中** maps to `high`. **Qwen3-VL's** template reported `supports_reasoning_effort=false` and produced no reasoning with `enable_thinking`; it is not offered effort options. These are local test observations, not a claim for every 8 GB machine, and the 30 GB UD-IQ4_XS kit was not runnable here.
- **Qwen3.5 live smoke (1.3.0)** — with b13146 at 8K context and a paired `mmproj`, `Qwen3.5-9B` and `Qwen3.5-4B` (unsloth Q4_K_M) plus `Huihui-Qwen3.5-9B-abliterated` and `Huihui-Qwen3.5-4B-abliterated` (mradermacher Q4_K_M) all loaded and replied **“在”**; loads took about 46 s / 10 s / 39 s / 9 s. They were installed locally through the plugin and are **not bundled**. This was light-chat smoke only; standard mode and thinking were not verified for them in 1.3.0 (thinking was added and live-tested in 1.3.1, below).
- **Qwen3.5 thinking live test (1.3.1)** — on **Qwen3.5-4B official** with b13146 at a **4096-token test context** and a paired `mmproj`, thinking budget 512 and `max_tokens` 1024: `enable_thinking: true` with the prompt “用一句话解释为什么天空是蓝色的。” produced `reasoning_content` (1,816 chars) plus a complete 43-character final answer in 9.5 s with `finish_reason = stop`; `enable_thinking: false` produced a short direct answer in about 0.8 s with no reasoning. Without the cap, unlimited thinking consumed the whole default 1024-token reply (`finish_reason = length`, ~3,467 chars of `reasoning_content`, empty content). All four locally installed Qwen3.5 GGUF templates (`Qwen3.5-9B`, `Qwen3.5-4B` unsloth; `Huihui-Qwen3.5-9B-abliterated`, `Huihui-Qwen3.5-4B-abliterated` mradermacher) were inspected: each contains `enable_thinking` and none contains `reasoning_effort` / `supports_reasoning_effort`. Live thinking on/off was exercised on **Qwen3.5-4B official** only; the other three are covered by template inspection and family inference. Qwen3.5 is still not bundled. (The earlier 1.3.0 four-model light smoke above remains the 8K-context test.)
- **Source classification on real search results** — the reported `Qwen4-35B-A3B` case was re-checked against live search: repositories from `unsloth`, `ggml-org`, `strata-engine`, `liu19750505`, `ISTA-DASLab` and `ukisai` were classified as `modelVendor: Qwen` with `publisherKind: community`; only a `Qwen/...` owner would be `official`. Similarly `unsloth/gemma-3-1b-it-GGUF` → Google/community, `google/gemma…` → official, `ggml-org/SmolVLM…` → Hugging Face/community, `HuggingFaceTB/SmolVLM…` → official. Of the 10 curated entries only the two `Qwen/...` ones are `official`; the other eight are `community`.
- The automated suite runs offline against local mock servers (plus opt-in real-runtime integration tests that need real GGUF models and `llama-server`). On that Windows machine the suite has **186 test cases** (184 in 1.3.0 plus two in 1.3.1). The last local run, with no test GGUF environment set, was **184 passed + 2 skipped, 0 failed** — both skips are the opt-in real-runtime tests (`tests/runtime.test.ts`, `tests/vision.test.ts`). A fully populated 186/186 run is not claimed. The five 1.3.0 tests are in `tests/adapter-raw.test.ts` (category order, hidden-model omission, badge, Qwen4 reasoning options), `tests/history.test.ts` (`reasoning_effort` mapping), `tests/runtime-unit.test.ts` (Qwen4 preset), and `tests/store.test.ts` (category/metadata persistence; 32K standard-mode fallback). 1.3.1 adds `tests/adapter-raw.test.ts` 33 tests (Qwen3.5 关/开 efforts and a saved 开 default) and `tests/history.test.ts` 15 tests (Qwen3.5 `enable_thinking` mapping, explicit `false` by default), and extends the preset test in `tests/runtime-unit.test.ts` (17 tests) for Qwen3.5's `reasoning-budget = 512` without a new count. `tests/catalog-parse.test.ts` (19), `tests/client.test.mjs` (28), `tests/downloads.test.ts` (18), `tests/store.test.ts` (5) and `tests/provenance.test.ts` (7) are unchanged. The real-vision evidence remains the 1.2.1 SmolVLM run described above.
- The settings UI is covered by client logic/copy tests; no pixel-level, screenshot-by-screenshot visual review — including of the composer's thinking selector — is claimed for this release.

**Not verified end-to-end**

- **macOS and Linux** were not run end-to-end on real hardware. Their runtime installer paths have unit tests and a real macOS archive extraction was validated, but a full application/chat session was not exercised there.
- GPU backends other than the pinned assets (for example CUDA builds) and other runtimes (Ollama, LM Studio, node-llama-cpp) are not integrated. You can point `runtime.executable` at another `llama-server` build that supports the router API.
- **The attached Qwen4 Strata kit was still not run in 1.3.1.** The plugin only adopts, downloads and verifies it; no Strata install or benchmark reproduction was exercised, and its engine/installer were not run. Separately, Qwen4-35B-A3B **UD-IQ2_XXS** — a user-installed two-shard GGUF, text-only with the projector excluded — was loaded and replied via the plugin with b13146 (see above). The kit's 30 GB UD-IQ4_XS set was not runnable on the test machine. The upstream benchmarking hardware (8 GB VRAM + 32 GB RAM + NVMe + Strata 0.1.74) is not a claim about this repository's test machine or about 15 GB-RAM machines.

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

> **1.3.1 is distributed through GitHub Releases, not npm.** The release workflow packs the plugin and attaches it to a GitHub Release and needs no npm token. The package is not currently installable by its name from the npm registry.

The install entry point is DSH's own **Plugins** page (DSH 0.3.0-rc.3: sidebar → **Plugins** → **Add plugin**; Chinese UI: 侧边栏「插件」→「添加插件」). The dialog reads the package spec you type and installs it with pnpm, so the plugin becomes a profile dependency of DSH rather than a folder copied by hand.

### Option A — GitHub Release archive (recommended)

1. Open the [Releases](https://github.com/LCCYDWSTW/dsh-local-models/releases) page and download the release assets:
   - `dsh-local-models-1.3.1.tgz` — the package produced by `npm pack` (built Host and browser files included);
   - `SHA256SUMS.txt` — the SHA-256 of the archive.
   Optionally verify it: `sha256sum -c SHA256SUMS.txt` on Linux/macOS, or `Get-FileHash .\dsh-local-models-1.3.1.tgz -Algorithm SHA256` in PowerShell.
   Use the release `.tgz` for installation. The automatically generated "Source code" archives are repository snapshots rather than the artifact CI built and verified for this release.
2. In DSH, open **Plugins** in the sidebar and choose **Add plugin**.
3. In the package/address field enter the **absolute path** to the downloaded file, for example `C:\Users\you\Downloads\dsh-local-models-1.3.1.tgz` or `/home/you/Downloads/dsh-local-models-1.3.1.tgz`. Choose **Install**.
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
dsh plugin --profile web add "C:\Users\you\Downloads\dsh-local-models-1.3.1.tgz"
# or a built checkout directory:
dsh plugin --profile web add "C:\dev\dsh-local-models"
```

Use the profile you actually boot (a bare `dsh web` boots `web`). For DSH Desktop, use the **Plugins** page in the app: the Desktop application owns its own profile. CLI installation requires `pnpm` on `PATH`; the Web/Desktop plugin manager supplies its own package manager.

### What has been verified for installation

- In DSH 0.3.0-rc.3 (Desktop), the plugin is installed and enabled from an **absolute local directory** in the desktop profile, recorded as a `link:` dependency.
- The 0.3.0-rc.3 plugin manager's Add plugin dialog accepts a package name, a Git address, a tarball, and an absolute local path; its spec parser (which accepts local `.tgz` paths, tarball URLs and Git URLs) was read while writing this guide.
- **Installing directly from a Git URL was not exercised for 1.3.1.** Registry installation is unavailable because the package is not on npm. For the best-tested route, use Option A's local `.tgz` path or Option B's local directory.

### Verify and update

- The **Plugins** page should list `dsh-local-models` version 1.3.1, enabled, with the `local-models` row active.
- To update, remove the plugin on the Plugins page and install the new release `.tgz` (or re-add the rebuilt directory). Your models, downloads and runtime live outside the package and survive a reinstall.
- To uninstall, remove the plugin on the Plugins page. The data directory is **not** deleted automatically — see [Data directory](#data-directory) if you also want to remove weights and runtime.

## First use

1. Open **Settings** and choose **Local models**. The page shows the detected hardware, the engine status and the data directory.
2. **Get an inference engine.** If no `llama-server` is found, the banner offers **Install runtime**. It downloads the pinned llama.cpp **b13146** asset for your platform from GitHub Releases, verifies its byte length and SHA-256, extracts it safely under `<dataDir>/runtime/llama-b13146/` and picks it up automatically — no administrator rights and no DSH restart. If your network cannot reach GitHub Releases, install llama.cpp yourself (build b12823 drove the 1.2.x load/chat runs; the pinned b13146 drove the 1.3.0–1.3.1 Qwen4 and Qwen3.5 runs), then set `runtime.executable` or `DSH_LLAMA_SERVER` and press **Detect again**.
3. **Pick a model.** In **Model library** choose **Curated** (offline, pinned), **Hugging Face**, or **ModelScope**. Optionally filter by publisher in the compact dropdown (shown when the current results have more than one publisher), open a result, read its license, pick a quantization (the recommended one is marked), then **Download**. Vision-capable repos and models carry a small **Vision** (视觉) badge; a vision quantization row says it includes the paired vision projector and shows the combined size.
4. **Wait for the download.** The task moves to the **Installed** tab. Model downloads run one at a time; an attached asset bundle has its own lane (see [Attached asset bundles](#attached-asset-bundles)). You can pause, resume, cancel, retry or dismiss tasks. Progress is persisted; after a DSH restart, interrupted tasks come back paused and can be resumed. A model download only completes after the expected size, the SHA-256 (when known) and the `GGUF` file header have been verified for every file — the main model and, for a vision variant, its auto-paired `mmproj`. An attached bundle task is verified by exact size + pinned SHA-256 only and is not installed as a model. Completed download records then collapse under an expandable summary; removing a record never deletes model files.
5. **Load the model.** Press **Start** on the Installed card to preload it, or just select it in the composer — the first request loads it on demand. **Stop** unloads it and frees its VRAM. By default only one local model is kept loaded (`maxLoadedModels`).
6. **Chat with it.** Pick the model in the composer's model selector or through the `/model` popup. It appears under the provider group named by `providerName` (default `本地模型`; set it to e.g. `Local models` in the config for an English group label).
7. **Choose a mode.** Each model is set to **Light** (轻聊) or **Standard** (标准) on its Installed card. Light sends a short persona plus plain user/assistant text and no tools. Standard sends DSH's full instructions, the active tool schemas, and maps tool calls/results. Light is the default and the safer choice for small models. **Standard requires a model with at least 32K context**; for 8K/4K models the button is disabled with the note `标准模式需 ≥32K 上下文`.
8. **Organize models and tune thinking (1.3.0; Qwen3.5 added in 1.3.1).** In the Installed tab, use **Manage categories** to create/rename/delete categories (deleting one unassigns its models; nothing is deleted). Each card has one-click category chips and a **Show in model selector** checkbox; **Organize** edits the display name and, for Qwen4 and Qwen3.5 models, the default thinking level. Qwen4 models expose **关 / 低 / 中 / 高** in the composer's native thinking selector; Qwen3.5 models expose **关 / 开**. See [Model organization and Qwen4 thinking](#model-organization-and-qwen4-thinking-130).
9. **Add other models.** The **Add model** tab can import an existing local `.gguf` file (registered by path; never copied or deleted), download from a direct `http(s)` URL (optionally with your own SHA-256), or read a Hugging Face / ModelScope repository ID and pick one of its GGUF files. For a local vision model, also fill in the optional **Vision projector (mmproj) path** field with the projector's absolute `.gguf` path. Direct-link downloads are single-file only, so a vision model must come from a repository download or local import.
10. **Vision (image input).** Select a vision model in the composer (it advertises `['text', 'image']` in the selector) and attach an image as usual. The plugin reads the attachment through DSH's attachment service, prepares a request image (longest side ≤ 1280 px, ≤ 1280×1280 pixels, 4 MiB hard limit / 3 MiB target), and sends it to the loopback llama-server as an `image_url` data URL. The image never leaves the machine. Text-only models do not get this capability and show images as placeholder text. Models need a paired, compatible `mmproj`; without one the vision request fails with a clear load/unsupported-content error rather than guessing.

> **Tip:** model downloads can be large (several GB) and a download cannot complete without enough free disk space. The `models/` directory, the partial files and the installed runtime share the data directory shown on the page; `dataDir` can be moved to another drive in the config.

## Model organization and Qwen4 thinking (1.3.0)

*(Qwen3.5's 关 / 开 thinking switch was added in 1.3.1; the rest of this section is from 1.3.0.)*

### Model organization

Organization is local metadata stored in `models.json`; **no categories are pre-created** (a fresh file has `categories: []`). Use **Manage categories** (管理分类) on the Installed tab to create, rename or delete categories, then assign models per card.

- **Persistence** — `models.json` stores a top-level `categories: string[]` in display order, and each model may carry `category?: string`, `showInSelector?: boolean` and `reasoningDefault?: 'off' | 'low' | 'medium' | 'high'`. Older files without these fields stay valid and load with `categories: []` and the defaults (shown in the selector, thinking off).
- **Rules** — category names are trimmed and 1–32 characters; `未分类`, `uncategorized` and `ungrouped` are reserved; duplicate names are rejected (case-insensitively). Renaming a category moves every model assigned to it. Deleting a category unassigns its models back to **Uncategorized** — models and files are kept. Display names are trimmed and 1–80 characters with no control characters.
- **Installed tab** — cards are grouped under category headers, uncategorized last. Each card has one-click **category chips** (no dropdown) and a directly visible **Show in model selector** checkbox. **Organize** (整理) holds display-name editing and, for Qwen4 and Qwen3.5 models, the default thinking level.
- **Native model selector** — `showInSelector: false` models are omitted; the rest are sorted by the saved category order (uncategorized last, then store order) and get a DSH-native neutral badge with the category beside the model name. Hidden models remain installed and `resolveModel` still resolves them for existing sessions.
- **Download records** — active tasks stay at the top; completed records collapse into an expandable “N completed download records” summary. Removing a record never deletes model files.

### Thinking levels (Qwen4 and Qwen3.5)

Two verified families expose DSH's native reasoning selector through `LlmResolvedModelInfo.reasoning`; other models (including Qwen3-VL) get none. The default comes from the model's saved `reasoningDefault`, or `off` for older entries.

**Qwen4 — four levels.** For Qwen4 models, `resolveModel()` advertises **关 / 低 / 中 / 高** (`off` / `low` / `medium` / `high`). DSH sends the chosen level with each request and `reasoningRequestFields()` adds the OpenAI-compatible `reasoning_effort` field:

| DSH effort | `reasoning_effort` sent to llama-server |
| --- | --- |
| 关 / Off | `none` |
| 低 / Low | `low` |
| 中 / Medium | `high` |
| 高 / High | `xhigh` |

Qwen4's chat template accepts `low` / `high` / `xhigh` (and `none`) but rejects `medium` with HTTP 400, so **中** maps to `high`; no selectable option returns that error. The generated preset uses `reasoning-budget = -1` for Qwen4 models, so thinking is controlled per request rather than globally. Verified against b13146 + Qwen4 UD-IQ2_XXS: `none` produced no reasoning, `low`/`high` produced reasoning, and raw `medium` returned HTTP 400.

**Qwen3.5 — two states, 关 / 开 (added in 1.3.1).** `reasoningLevelsFor()` returns `['off', 'high']` and `reasoningEffortName()` labels them **关 / 开**. Qwen3.5's chat template has no `reasoning_effort` support (`supports_reasoning_effort=false`) and accepts only a boolean, so `reasoningRequestFields()` sends `chat_template_kwargs: { enable_thinking: true }` for 开 / `high`, and an **explicit** `enable_thinking: false` for 关 / `off`, a legacy default or any tier Qwen3.5 does not offer (b13146's template/server default is on). The generated preset uses `reasoning-budget = 512` for Qwen3.5 so thinking leaves room for the answer under the default 1024-token reply. Live-tested on **Qwen3.5-4B official** with b13146, a paired `mmproj`, and a **4096-token test context** at budget 512: thinking on (prompt “用一句话解释为什么天空是蓝色的。”) produced 1,816 characters of `reasoning_content` plus a 43-character final answer in 9.5 s with `finish_reason = stop`; thinking off produced a short direct answer in about 0.8 s with no reasoning.

The generated preset uses `reasoning-budget = 0` for all other models, so they get no thinking budget. Qwen3-VL is not offered effort options: its current template reported `supports_reasoning_effort=false` and produced no reasoning when `enable_thinking` was toggled, so it gets no selector rather than fake choices. Reasoning chunks are still parsed if a build emits them.

### Qwen4 low-memory preset

For models detected as Qwen4 by `isQwen4Model()` (name/family contains `qwen4`), `buildModelsPreset()` adds a per-section placement policy: `load-mode = mmap`, `lazy-mode = on`, `override-tensor = per_layer_token_embd=CPU`, `n-gpu-layers = 99`, `n-cpu-moe = 41`, `moe-cache-mib = 2048`, `fit = on`, `fit-target = 512`, `cache-type-k = q8_0`, `cache-type-v = q8_0`, `parallel = 1`. Other models keep the default placement. This is a runtime policy only; the plugin does not download Qwen4 or select a runtime for it.

- **Runtime requirement** — the `llama-server` build must understand Qwen4. b13146 does; b12823 fails with `unknown pre-tokenizer type: 'qwen4'`. If detection picks an older build, set `runtime.executable` to a Qwen4-capable one (for example the installed b13146).
- **Author's local test (not a general promise)** — Windows 11 x64, RTX 4060 Laptop 8 GB VRAM, 15.2 GB RAM, Vulkan, b13146, **Qwen4-35B-A3B UD-IQ2_XXS** (two shards, `mmproj` excluded → text-only), a **4096-token context window** (a local setting, not a plugin default): loaded and replied; about **33 s** to load directly and **~4.1 GiB VRAM**; a short cold request took about **48 s including load**, and a warm second short reply **1.1 s**. A different GPU, RAM or runtime can behave very differently — this does not mean Qwen4 works on every 8 GB machine.
- **Not run** — the 30 GB **UD-IQ4_XS** / Strata 8GB kit was not runnable here. The attached Strata preset is unchanged and still download-only; Qwen4 UD-IQ2_XXS was a separately user-installed model (see [Attached asset bundles](#attached-asset-bundles)).

## Attached asset bundles

An **attached asset bundle** is a preset set of upstream files that the plugin downloads and verifies beside the model store, without installing it as a local model. The current preset is the **Qwen4-35B-A3B Strata 8GB kit** (`qwen4-strata-8gb`), the raw input set for the community wiseaser 8 GB VRAM route. It is a **download kit**, not a model runtime or a Strata installer.

**What is downloaded.** Six pinned files, **35,580,272,742 bytes** in total (≈33.14 GiB / 35.58 GB), all relative to `<dataDir>/qwen4-8gb-strata/`:

| Path under `qwen4-8gb-strata/` | Bytes | SHA-256 |
| --- | ---: | --- |
| `engine/strata-engine-0.1.84-windows-x86_64-cuda-cuda13.tar.gz` | 532,961,619 | `17ad9e29bb3670d3708f717fd2371aa0da441836ab61e0a35051c57bda917740` |
| `engine/Strata-0.2.34-windows-x64-setup.exe` | 104,681,235 | `fed079fb50131d6e96654a50648bc5dc18c7d3dd854b5df823032df44901466b` |
| `models/MTP/mtp-Qwen4-35B-A3B-Q8_0.gguf` | 2,006,805,984 | `09ee7bbed8eb6e8108c4d5eadbfb34f24e899a74ebae65a6675e7b0d660d7cf6` |
| `models/mmproj-F16.gguf` | 899,283,200 | `3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6` |
| `models/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf` | 11,520,258,240 | `419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4` |
| `models/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf` | 20,516,282,464 | `9ac1d6d207656af457571f7acd06896f0af1a71c40cd14ea1c99d2c1d2bd1832` |

Sources: `hf-mirror.com` for the MTP head, `mmproj` and shard 2 (`unsloth/Qwen4-35B-A3B-GGUF`), ModelScope for shard 1 (same repository), and the GitHub `Niko1221/Strata` release `v0.2.34` for the engine archive and installer. The preset URLs are fixed, so `HF_ENDPOINT` / `MODELSCOPE_ENDPOINT` do not rewrite them. The task's source label in the list is `Hugging Face`, its quant is `UD-IQ4_XS` and its vendor is `Strata 8GB`. The plugin does not extract the engine archive; a separately extracted `engine/strata-engine-0.1.84-cuda13/` folder is not one of the six pinned files.

- **How it appears.** At startup, if `<dataDir>/qwen4-8gb-strata/` already exists (for example from an earlier manual/external fetch) and the preset id is not yet in `<dataDir>/downloads/bundles.json` (`{ version: 1, adopted: [...] }`), the plugin registers a normal queued task `bundle-qwen4-strata-8gb` and persists a `bundle` plan in `downloads.json`. Existing files at the target paths count as partial or complete: complete files are skipped, partial files resume with HTTP Range, then all six are checked against the pinned size and SHA-256. A fresh install with no such folder gets no extra task, and the task list has no separate Add-bundle button. The marker prevents re-adoption after cancel or dismiss.
- **In the task list.** The row shows `Qwen4-35B-A3B · Strata 8GB 套件`, meta `Hugging Face · UD-IQ4_XS · Strata 8GB`, progress, speed/ETA and `文件 x/6`, with the normal pause/resume/cancel/retry/dismiss actions. On completion it shows `已完成` and offers `移除记录`; the downloaded files are kept.
- **Scheduling.** Normal model downloads still run one at a time. The bundle has its own lane, so one bundle transfer can run alongside one model transfer (at most two concurrent transfers). Pausing keeps the bytes already in the bundle folder and resume continues with HTTP Range; after a DSH restart an interrupted bundle task comes back paused. `waitForIdle` covers both lanes.
- **Cancel and dismiss.** Cancel removes only unfinished bundle files and leaves completed files (and any separately extracted engine) in place. Dismiss (only after completion or error) keeps every downloaded file. To reclaim disk space, delete `<dataDir>/qwen4-8gb-strata/` yourself.
- **Not a model.** Bundle files stream directly into the bundle folder, are not moved into `models/`, and never enter `models.json`, the `local-models` provider or the model selector; no `onModelsChanged` event fires. Verification requires the exact size + SHA-256 but not the `GGUF` magic, since the kit contains a `.tar.gz` and a `.exe`.
- **What it is not.** The plugin does not extract the engine, run the installer, convert or prepare the GGUF trunk/pack, start Strata, or load the kit's files through `llama-server`. Strata itself must still prepare and use the files. The community benchmark used **8 GB VRAM + 32 GB RAM + NVMe + Strata 0.1.74**; these pinned inputs include the newer engine 0.1.84 and installer 0.2.34. This repository/plugin does not claim that the kit runs on 15 GB-RAM machines. (The 1.3.0 Qwen4 UD-IQ2_XXS run used a separately user-installed model, not this kit — see [Model organization and Qwen4 thinking](#model-organization-and-qwen4-thinking-130).) The engine archive and installer are third-party upstream binaries; this project does not execute or endorse them.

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
- **Vision projectors (`mmproj`)** are paired automatically with a quantization: one projector per variant, preferring the same quant as the main model, otherwise the order `Q8_0` → `F16` → `BF16` → other known quants. The chosen projector is listed in the variant note and counted in its size; the catalog only auto-selects one (there is no manual projector picker in the UI). For catalog/repository model downloads, MTP heads, `dflash` files and other non-projector auxiliary files are still skipped; the attached Qwen4 Strata bundle is a separate preset that includes one pinned MTP head explicitly.
- A **quantity of memory** rule of thumb: `file size + KV cache + compute buffers + working overhead`, not just the file size. KV cache grows with the configured `contextWindow` and the model's layers/heads; downloads use the configured `contextWindow` default of 8192. If loading fails or the machine starts swapping, choose a smaller model/quantization or lower `contextWindow` before downloading. The Model library also shows an automatic lower-bound hint — see [Minimum memory estimate](#minimum-memory-estimate).
- On the verified 8 GB RTX 4060 laptop, Qwen3-1.7B Q4_K_M was the end-to-end test model. Do not assume an 8 B model at Q4 fits in 8 GB VRAM: its file alone is ~5 GB before KV cache and overhead.

### Minimum memory estimate

Since 1.2.0 the Model library shows a **lower-bound** memory estimate. Since 1.2.2, sizes carry an explicit scope so only a loadable variant is ever compared with this machine:

- **Model-scope sizes are the only inputs.** Curated cards and details use the recommended variant's size (including its paired `mmproj`). Every quantization row uses that variant's own size (all shards plus its paired `mmproj`); rows are the authoritative per-variant numbers.
- `estimate = sizeBytes + max(sizeBytes × 0.15, 768 MiB)` — the variant's file bytes plus a KV-cache/compute margin of at least 15% or 768 MiB, whichever is larger. The machine pool is dedicated VRAM when `hardware.vramBytes > 0`, otherwise total system RAM (`totalMemoryBytes`). `tooLarge` means the estimate is strictly greater than that pool.
- **Online search/detail sizes are whole-repository totals, not a file size.** Hugging Face (`gguf.totalFileSize`) and ModelScope (`file_size`) report the repository aggregate across all quantizations and files (`sizeScope: 'repo'`). The card and detail chip is therefore labelled **Repo total** / **仓库合计**, with a tooltip explaining it is the whole-repo total and not one quantization. No fit warning is computed from it and it is never put into the formula: 932.9 GB is a repository total (not a “932.9 GB file”), and the reported 1 TB warning (and the 315.8 GB on another card) is not a VRAM requirement — there is no such minimum for the repository.
- **Where hints show:** a curated result card shows a warning chip (`Min VRAM ~X` / `Min RAM ~X`) only when the recommended-variant estimate exceeds the machine; a curated detail header shows the chip when computable and adds a warning sentence when oversized. Every quantization row shows its own chip: normal rows use `Min VRAM ~X` / `Min RAM ~X` and a warning style when oversized. Online cards/details show no fit chip; open the repository detail and use its quantization rows. Add-model repository views use the same detail header/quantization list.
- **Qwen4 Engram exception — full load, not a minimum.** Ultra-sparse MoE models detected as `qwen4` plus `a3b`/`35b`/`engram` in the name/repoId/family (for example `Qwen4-35B-A3B`, `huihui-ai/Qwen4-35B-A3B-abliterated`) can tier experts and embeddings to RAM/SSD in engines that support it. For these, a row's chip is informational **Full load ~X VRAM/RAM** / **全量载入约 X 显存/内存** (no alert icon, no warning style), and the detail view shows `catalog.fit.offloadHint`: a full load is not a minimum VRAM requirement. Since 1.3.0 the generated preset gives Qwen4 models a Qwen4-only low-memory placement policy (`n-cpu-moe`, CPU embedding override, lazy mmap loading — see [Model organization and Qwen4 thinking](#model-organization-and-qwen4-thinking-130)); other models keep the default placement, and the chip itself still does not guarantee a load. Qwen4 per-quant numbers exist only in the detail list — for example a Q4_K_M row of about 31.2 GiB shows a ~35.9 GiB full-load chip. This is not a claim that the 30 GB UD-IQ4_XS kit or every 35B variant runs on 15 GB-RAM machines (the UD-IQ2_XXS local run is described above).
- **It is a hint, not a measurement.** It is derived only from file size, so it can be wrong in both directions: it ignores the configured context window, KV-cache growth, image tokens, GPU layers/backend, drivers and other processes. Real usage can be higher; treat the number as a minimum. Nothing is disabled and download/run behaviour is unchanged. If hardware facts are unavailable (or the size is unknown) the hint is omitted.
- Examples from the verified 8 GB VRAM machine: the 2.77 GB `Qwen2.5-VL-3B-Instruct` variant (including its projector) estimates at about 3.3 GB; `SmolVLM-256M-Instruct` at about 1 GB. An online `Qwen4-35B-A3B` result shows its repository total — for example **仓库合计 / Repo total 932.9 GB** on the ModelScope result from the report — with no warning; its per-quantization numbers come only from the detail rows.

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

The three sub-1 GB entries at the recommended quantization are Qwen2.5-0.5B-Instruct, Gemma 3 1B IT and SmolVLM-256M-Instruct. The last two rows are the vision entries (both from `ggml-org`, each pinned on both hubs); the projector files (`mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf` and `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf`) are included in their sizes. Real-machine image recognition has so far been verified only for SmolVLM-256M (see [Requirements and verified scope](#requirements-and-verified-scope)); Qwen2.5-VL-3B is metadata/file-pinned but not yet image-tested on hardware. Only the two `Qwen/...` entries are from the model vendor's official account — the other eight are third-party conversions; see [How to tell official, third-party and community uploads](#how-to-tell-official-third-party-and-community-uploads). The curated list is offline searchable; it is regenerated and pinned by `npm run build:curated` (see [Development](docs/DEVELOPMENT.md)). License identifiers come from the upstream repository metadata; always read the license link shown on the model page before downloading.

## Model sources, licensing and checksums

### Where models come from

| Source | What it is | Notes |
| --- | --- | --- |
| **Curated** | Ten models (eight text + two vision) baked into the plugin as pinned metadata (commits, file list, sizes, SHA-256, license). | Works without a network for browsing. Downloads use both pinned upstreams (Hugging Face and ModelScope) with automatic fallback. The preferred source is Hugging Face unless `DSH_LOCAL_MODELS_PREFER_SOURCE=modelscope` is set. |
| **Hugging Face** | Live public model search and repository detail via the Hugging Face Hub API. | GGUF repositories; public repositories. Text and vision tasks (`text-generation`, `image-text-to-text`, `visual-question-answering`) are accepted. Set `hfEndpoint` in the plugin config (or `HF_ENDPOINT` when `hfEndpoint` is empty) to a compatible mirror, for example `https://hf-mirror.com`; the config value takes precedence. Direct access to huggingface.co was unreliable on the network this release was tested on; ModelScope worked. |
| **ModelScope** | Live public model search and repository detail via the ModelScope APIs. | Public repositories only; text and vision tasks are accepted. `MODELSCOPE_ENDPOINT` overrides the default `https://www.modelscope.cn`. Worked on the current network. |
| **Direct URL** | Paste an `http(s)` link to a `.gguf` file. | Optional SHA-256; the plugin always checks the `GGUF` header and the received size when the server reports one. No `Authorization` header is ever added to a user-supplied URL. **Single file only** — it cannot attach a `mmproj`; use a repository download or local import for vision models. |
| **Local import** | An absolute path to an existing `.gguf` file, plus an optional absolute path to its paired `mmproj` GGUF (`mmprojPath`). | Registered by reference. The extension, `GGUF` header and size are validated for both files; the main file must not be a projector, and the projector name must contain `mmproj` or `projector`. A projector already used by another model, or a main model already imported, is a conflict (no silent upgrade of old records). Nothing is copied or moved. |

The source selector carries a short hint under it: *Curated* is the built-in, verified catalog and works offline; *Hugging Face* and *ModelScope* run live searches over public repositories, where the **publisher** is the author or organisation that uploaded the repository — not necessarily the original model vendor. The **Publisher** dropdown lists only publishers from the current results for the selected source (default option: **All publishers**) and filters by repository owner (the owner segment of `repoId`). A fresh unfiltered search replaces the list instead of accumulating names from earlier queries; switching the source clears both the publisher filter and its choices. With a single publisher and no filter active, the dropdown is hidden. The wire field is still named `vendor` for compatibility; the library's new `publisher` / `modelVendor` / `publisherKind` fields and the Official/Third-party badges are described in [How to tell official, third-party and community uploads](#how-to-tell-official-third-party-and-community-uploads).

When a repository is opened, its files are grouped into quantization variants. For live sources the plugin reads the repository tree at a pinned commit and uses the tree's SHA-256 digests when the source provides them; if no digest is available, the variant notes that integrity cannot be checked beyond size and the `GGUF` header.

Vision repositories are recognized from the upstream task/pipeline metadata and GGUF evidence; their models carry a **Vision** badge and `inputModalities: ['text', 'image']`. For each quantization the plugin auto-pairs exactly one `mmproj` projector (same-quant projector first, then `Q8_0`, `F16`, `BF16`, other known quants), adds it to the variant files with `role: 'mmproj'`, and counts it in the variant and model size. Only a variant with such a paired projector advertises image input; a bare `mmproj` is never a loadable model on its own.

**Gated or private repositories are not downloadable in 1.3.1.** If a repository requires accepting a license or signing in, the page links to the model page instead. Accept the terms and download the file yourself, then use **Add model → Import a local file**.

### Licenses

- The **plugin code** is MIT — see [LICENSE](LICENSE).
- **Model weights** are not distributed in this repository or package. Each model is governed by its own license and acceptable-use terms (the curated list includes Apache-2.0, MIT, the Llama 3.1 Community License and the Gemma Terms of Use). Downloading a model does not grant rights beyond its license; read the license link shown before downloading.
- **Attached bundle files** are not distributed in this repository or package either. The Qwen4 Strata 8GB kit downloads raw upstream files (the Unsloth Qwen4 inputs from the listed hf-mirror/ModelScope URLs, plus the Strata engine archive/installer from the GitHub release). Each file keeps its own upstream license and terms; the plugin's download and SHA-256 verification grants no rights and is not an endorsement.
- **llama.cpp** is MIT-licensed and is downloaded on demand from the official `ggml-org/llama.cpp` GitHub Releases; no binary is bundled. See [NOTICE](NOTICE) for third-party notices.
- **fflate** (zip/tar.gz parsing) is MIT-licensed and is the plugin's only runtime dependency.
- Model and service names are used only to identify them and remain the property of their owners.

### Integrity checks

- Curated downloads are pinned to an exact commit, every file's byte size and SHA-256.
- Live repository downloads use the source's per-file SHA-256 when provided; the size and GGUF magic are always checked. For a vision variant, both the main model and its paired `mmproj` pass the same checks and resume independently.
- Attached bundle files are checked against the preset's pinned byte size and SHA-256; `GGUF` magic is deliberately not required because the kit also contains a `.tar.gz` engine and a `.exe` installer. The plugin verifies these files but never executes or installs them.
- The runtime installer verifies the archive's byte size and SHA-256 against the pinned manifest before it extracts anything, restricts redirects to GitHub-owned hosts, and rejects absolute paths, `..`, drive letters and escaping symlinks/hardlinks in archives.
- Model downloads go to `partial/<taskId>/<n>.part` first; a model only appears in the registry after all files pass verification and are moved into `models/<modelId>/`. Bundle files instead stream directly to their target paths under `<dataDir>/qwen4-8gb-strata/`; they are verified in place and never moved into `models/` or added to `models.json`.

## How to tell official, third-party and community uploads

A familiar model name in the search box does not mean the result comes from the model's maker: repositories are created by many different accounts. Since 1.2.0 the library classifies every result on three axes, and the catalog, details and installed-model cards show the result:

| Term | Field | Meaning |
| --- | --- | --- |
| **Original model vendor** (原厂) | `modelVendor` | The brand/family that made the model, e.g. `Qwen`, `DeepSeek`, `Google`. Shown only when it can be identified by a built-in rule; never guessed for unknown brands. |
| **Publisher** (发布者) | `publisher` | The account that owns/uploads the repository — the owner segment of `repoId`. The Publisher dropdown filters by this value for every source. |
| **Official** (原厂官方) | `publisherKind: 'official'` | The publisher is a recognized official account of that original model vendor (for example `Qwen` for Qwen models or `Google` for Gemma). |
| **Third-party / community** (第三方/社区) | `publisherKind: 'community'` | Everything else: third-party quantizers, conversion organizations, labs, individual uploads, and vendors the rules do not recognize. |

**The `Qwen4-35B-A3B` search example.** When that query was run against the live hubs, the results came from accounts such as `unsloth`, `ggml-org`, `strata-engine`, `liu19750505`, `ISTA-DASLab` and `ukisai` — not from `Qwen`. All of those show `modelVendor: Qwen` with the **Third-party** badge: they are Qwen-family models uploaded by a third-party team, a conversion organization, a lab or an individual. Only a repository owned by `Qwen/...` (or `qwenlm`) is marked **Official**. `ggml-org` is the llama.cpp project's organization, not Qwen's official account; `unsloth` is a third-party team; the rest are individuals or labs. The same logic gives `unsloth/gemma-3-1b-it-GGUF` → vendor Google, third-party; `google/gemma…` → Google, official; `ggml-org/SmolVLM-256M-Instruct-GGUF` → vendor Hugging Face, third-party; `HuggingFaceTB/SmolVLM…` → Hugging Face, official.

**Why the same model has so many publishers.** Vendors often publish only full-precision checkpoints (for example safetensors); usable GGUF quantizations are commonly converted and published by projects like `ggml-org`, quantization teams like `unsloth` or `bartowski`, labs, or individuals. The provenance badge is not a quality ranking — a well-maintained third-party quantization can be the best way to run a model locally, and a familiar publisher name is not a security review.

**In the curated list** only two of the ten entries are marked Official: `Qwen/Qwen3-8B-GGUF` and `Qwen/Qwen2.5-0.5B-Instruct-GGUF`. The other eight are Third-party: the `ggml-org` vision entries (`Qwen2.5-VL-3B-Instruct`, `SmolVLM-256M-Instruct`), the `unsloth` entries (`DeepSeek-R1-Distill-Qwen-7B`, `Phi-4-mini-instruct`, `Gemma 3 1B IT`, `gpt-oss-20b`) and the `bartowski` entries (`Llama 3.1 8B Instruct`, `Mistral 7B Instruct v0.3`).

In the interface and API:

- The **Publisher** dropdown stays a compact select and filters by repository owner (`Qwen`, `unsloth`, `ggml-org`, `bartowski`, …) for every source. Free-text search still matches brand/model names, so querying `Qwen` finds Qwen-family models from any publisher. The wire request field is still called `vendor` for compatibility; the new UI and docs use `publisher` and `modelVendor`.
- Result cards and details show the publisher chip, then an **Official** or **Third-party** badge, plus a `Vendor: X` chip when the model vendor differs from the publisher. A short legend under the filter and in the detail view repeats the definitions. The **Vision** badge only means a paired `mmproj` projector; it says nothing about provenance.
- Installed model cards use the same badges. The Host derives them at read time from the recorded `source`/`repoId` (using the curated vendor as a hint) and does not write them back to `models.json`. Local imports and direct-URL downloads have no repository provenance and show no source badge. Older installed models get the derived labels after a refresh/reload.
- Recognition is a **built-in rule set**, not a platform certification, endorsement or quality rating. The registry currently covers Qwen (`qwen`, `qwenlm`), DeepSeek (`deepseek-ai`, `deepseek`), Meta (`meta-llama`), Google (`google`, `google-deepmind`), Mistral (`mistralai`), Microsoft (`microsoft`), OpenAI (`openai`), Hugging Face (`huggingfacetb`, `huggingface`), OpenGVLab, OpenBMB, NVIDIA, IBM, Moonshot AI, Zhipu and AllenAI, with small guards against false positives (for example `ollama` or `TinyLlama` are not treated as Meta). A new or obscure original vendor may not be recognized: for online results `modelVendor` is then left unset and the publisher is `community`; curated entries with an unknown brand keep the supplied brand label but are still `community`. **`community` does not mean malicious or low quality, and `official` is not a security certification.** Verify the repository, license and checksums yourself.

## Configuration

The plugin's defaults are shipped in [`cordis.patch.yml`](cordis.patch.yml) as the row `id: local-models`. Override any value in the profile's own `cordis.patch.yml` (for example `<DSH_HOME>/profiles/web/cordis.patch.yml`, or the Desktop profile's patch file) with a later row using the same id:

```yaml
- id: local-models
  config:
    provider: local-models
    providerName: Local models
    dataDir: ''
    hfEndpoint: ''
    contextWindow: 8192
    maxTokens: 1024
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
| `hfEndpoint` | `''` | Hugging Face origin for live search, details and download URLs (for example `https://hf-mirror.com`). Empty uses the `HF_ENDPOINT` environment variable, then `https://huggingface.co`; this setting takes precedence over the environment variable. |
| `contextWindow` | `8192` | Default context window for newly downloaded models (512–1,048,576). Also the value used when the router builds models.ini and when the compaction policy is calculated. Import clamps to the GGUF header's native context when one is found. |
| `maxTokens` | `1024` | Default maximum reply length (1–131,072) for newly installed models; also input to the compaction policy. |
| `defaultMode` | `light` | `light` or `standard` mode for newly installed models; `standard` is only applied to models with ≥32K context (smaller models are normalized to `light`). Existing models keep their own `mode`, which can be changed in the UI. |
| `maxLoadedModels` | `1` | How many local models the router may keep loaded at once (1–8, passed as `--models-max`). |
| `lightSystemPrompt` | a short Chinese assistant prompt | System prompt used by Light mode. |
| `runtime.executable` | `''` | Absolute path to `llama-server` (a file, a directory containing it, or `bin/llama-server`). Empty means auto-detect. |
| `runtime.extraArgs` | `[]` | Extra arguments appended to the router process command line. Use arguments accepted by your `llama-server` build. |
| `runtime.startupTimeoutSeconds` | `120` | Seconds to wait for the router to become healthy and for a model load to finish (10–600). |
| `runtime.memoryMarginMiB` | `512` | VRAM the router should keep free per device (`--models-memory-margin`; 0–65536). |

`contextWindow`, `maxTokens` and `defaultMode` are applied when a model is downloaded or imported. Existing entries keep the values recorded in `models.json`; changing the config later only affects newly installed models. Since 1.3.0 the settings page exposes per-model **mode** (standard only for ≥32K models), display name, category and selector visibility, and since 1.3.1 default thinking effort for Qwen4 and Qwen3.5; per-model context/max-token editing is still done by installing with the desired config values.

### Runtime detection order

When `runtime.executable` is empty, the plugin probes `llama-server` candidates with `--version` in this order and uses the first runnable one:

1. `runtime.executable` (also accepts a directory; expands `llama-server.exe` / `llama-server` and `bin/…`);
2. the `DSH_LLAMA_SERVER` environment variable;
3. `$DSH_HOME/tools/llama-*/llama-server(.exe)` (newest numeric build first — this is where DSH's own tools live);
4. runtimes installed by this plugin under `<dataDir>/runtime`;
5. `llama-server` on `PATH`.

The chosen executable must support the llama-server **router API** the plugin relies on: `--models-preset`, `/health`, `GET /models`, `POST /models/load`, and `POST /models/unload?wait=1`. Build b12823 drove the 1.2.x load/chat runs; in 1.3.0 build b13146 loaded and replied with Qwen4 UD-IQ2_XXS and the Qwen3.5 smoke models, and in 1.3.1 it drove the Qwen3.5 thinking test. Qwen4 requires a Qwen4-capable build — b12823 fails with `unknown pre-tokenizer type: 'qwen4'` — so point `runtime.executable` at a newer one if needed.

### Environment variables

| Variable | Default | Effect |
| --- | --- | --- |
| `DSH_HOME` | `~/.dsh` | DSH home. The default data directory is `$DSH_HOME/local-models`; DSH's `tools/llama-*` runtimes are also searched there. There is no separate `DSH_LOCAL_MODELS_HOME` variable; use `config.dataDir` for a custom location. |
| `DSH_LOCAL_MODELS_PREFER_SOURCE` | unset (Hugging Face first) | Set to `modelscope` to try the ModelScope source first for curated downloads; any other value keeps Hugging Face first. |
| `DSH_LLAMA_SERVER` | unset | Path to a `llama-server` executable, used after `runtime.executable` in detection. |
| `HF_ENDPOINT` | `https://huggingface.co` | Fallback Hugging Face-compatible origin for search, detail and download URLs (for example `https://hf-mirror.com`) when `config.hfEndpoint` is empty. |
| `MODELSCOPE_ENDPOINT` | `https://www.modelscope.cn` | ModelScope origin override. |
| `HF_TOKEN` | unset | Optional Hugging Face token for public API rate limits. Sent only to the configured Hugging Face origin, never to redirects or other hosts. |
| `MODELSCOPE_API_TOKEN` | unset | Optional ModelScope token; same first-party-only rule. |

There is no dedicated environment variable for the plugin's data or runtime path; use `dataDir` and `runtime.executable` (or `DSH_HOME` / `DSH_LLAMA_SERVER`). Gated model downloads remain unsupported even when a token is set.

## Privacy and security

- **Local inference by default.** A request for a local model goes from the DSH Host to a `llama-server` process on `127.0.0.1`, started by the plugin with a fresh random API key for each router run. The plugin opens no other listening socket. The port is chosen dynamically and the key is never exposed to the browser or written to logs.
- **Images stay local too.** For a vision model, image attachments are read through DSH's local attachment service, prepared as a request image and sent only to the loopback `llama-server` as an `image_url` data URL. The plugin does not upload or forward image data, and never logs image bytes or prompts.
- **No telemetry, no cloud forwarding.** The plugin does not send prompts, conversations or model files to Hugging Face, ModelScope, DeepSeek or anyone else. Search terms and repository IDs go only to the catalog source you selected (Curated searches stay local). DSH features outside this plugin are governed by DSH's own settings.
- **Explicit downloads.** Model weights, vision projectors (`mmproj`), the llama.cpp runtime and attached bundle files are never in this repository or package. Model and runtime downloads happen only after you click the corresponding action. The Qwen4 Strata bundle is auto-adopted only when its `<dataDir>/qwen4-8gb-strata/` folder already exists; a fresh install with no such folder downloads nothing.
- **Checksums and safe archives.** Curated files are checked against pinned size and SHA-256; attached bundle files are checked against their pinned size and SHA-256; the runtime archive is checked against the manifest before extraction; archive entries with absolute paths, `..`, drive letters or escaping links are rejected. Redirects are followed manually with an allow-list and per-origin Authorization.
- **No repository code is run.** Only `.gguf` data files are downloaded from model repositories. The attached Qwen4 Strata bundle additionally downloads a pinned Windows engine archive and installer from the GitHub `Niko1221/Strata` release into the bundle folder; the plugin only stores and verifies them and never extracts, executes, installs or loads them. Model-card scripts, READMEs, executables and other repository files are never executed.
- **Scoped settings API.** The management API is registered on DSH's own authenticated, same-origin Web route at `/dsh-local-models/api`; the plugin adds no unauthenticated listener.
- **Local imports stay yours.** Imported files are referenced by absolute path and are never copied. “Delete” on a local import only removes the registry entry; only files under `models/<id>/` managed by the plugin are deleted.
- **Tokens stay first-party.** `HF_TOKEN` / `MODELSCOPE_API_TOKEN` are only attached to requests to the matching configured origin; redirect handlers drop them when the host changes.
- **Model files are untrusted input.** A malicious GGUF — main model or `mmproj` projector — could exploit a parser bug in llama.cpp. Both files are passed to llama-server; prefer curated sources, keep the pinned runtime updated, and load only models from publishers you trust. Bundle GGUF files are only downloaded and verified, not loaded by this plugin; the bundle's engine archive and installer are unexecuted third-party binaries whose SHA-256 pins only match the upstream bytes.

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
- **Platform coverage.** Only Windows 11 x64 + NVIDIA RTX 4060 8 GB has been run end-to-end. macOS/Linux runtime installers are unit-tested and a real macOS archive extraction was validated, but no real macOS/Linux end-to-end session exists. One-click runtime install covers only Windows x64, Linux x64 and macOS arm64/x64; other targets need `runtime.executable`. Only the pinned Vulkan/CPU (and macOS Metal-enabled) builds are provided; no CUDA asset is bundled by the runtime installer. The optional attached Strata kit contains a Windows CUDA 13 engine/installer, but the plugin does not install or run it.
- **Vision scope.** Image input works only for GGUF vision models that llama.cpp supports and that are paired with a compatible `mmproj`; the plugin does not validate architecture compatibility up front, so a missing or mismatched projector makes loading fail (with a diagnostic). Video/audio input, image editing/generation, training and fine-tuning, and third-party runtimes are not supported. Only one projector is auto-selected per variant — there is no manual projector picker. A `mmproj` file cannot be loaded on its own as a language model.
- **Vision memory and context.** A vision request must fit the image tokens into the context window alongside the conversation, and VRAM/RAM grows with the main model + projector + context. The verified SmolVLM-256M pair used about 393 MiB VRAM, but that is not a general bound.
- **Vision verification is partial.** Real image inference was verified only with `SmolVLM-256M-Instruct-Q8_0.gguf` + `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf` on build b12823. `Qwen2.5-VL-3B-Instruct` is pinned on both hubs in the same format but was not image-tested on real hardware this round. Vision-model tool calling / standard-mode behaviour depends on the model template and llama.cpp.
- **Source labels are rule-based, not certification.** The Official / Third-party badge and the original-vendor chip come from a fixed in-plugin registry of vendors and official account handles, plus name/repo-id patterns. New or unknown original vendors are not identified (`modelVendor` unset, publisher `community`), and an official badge only says "this owner is on our list for that brand" — it is not a quality, safety or licensing review. `community` does not mean malicious or low quality. The legacy `vendor` field is still accepted on the wire for compatibility (curated: brand hint; online: uploader); it is not a reliable provenance field.
- **The memory chip is only a lower bound, and only model-scope sizes feed it.** `sizeBytes + max(sizeBytes × 0.15, 768 MiB)` uses a curated recommended-variant size or one quantization row's file size (including a paired `mmproj`), comparing it with reported VRAM, or total RAM when no VRAM is known. Online repository totals (`sizeScope: 'repo'`) are labelled **Repo total** and never produce a warning; Qwen4 Engram rows show informational **Full load** chips, not a minimum-VRAM requirement. The estimate ignores the configured context window, KV-cache size, image tokens, backend/GPU offload, drivers and other running processes, so actual usage can be higher and a "fits" estimate is not a guarantee. It never prevents a download or start. Since 1.3.0 Qwen4 models get a Qwen4-only low-memory placement policy (see [Model organization and Qwen4 thinking](#model-organization-and-qwen4-thinking-130)); other models keep the default placement.
- **Public repositories only.** Gated or private models cannot be downloaded in 1.3.0; download them yourself and import the file.
- **No per-model context editor.** `contextWindow` / `maxTokens` are fixed at install or import time from the config (imports clamp to the native GGUF context when one is found). Since 1.3.0 the UI can change mode, display name, category and selector visibility per model, and the default thinking effort for Qwen4 and Qwen3.5 (1.3.1); context/max tokens still need a new install or a `models.json` edit while DSH is stopped.
- **Standard mode needs ≥32K context.** A real DSH standard-mode request was about 24,188 tokens (full prompt + tools) on an 8K-context Qwen3-VL and failed with `CONTEXT_WINDOW_EXCEEDED`, so models below 32,768 tokens cannot use standard mode: the button is disabled with `标准模式需 ≥32K 上下文`, the API returns `STANDARD_MODE_CONTEXT_TOO_SMALL`, legacy small-context `standard` records hydrate to `light`, and `defaultMode: standard` is normalized to `light` for them. Over-length prompts still get an actionable Chinese hint (context window, new conversation/shorter content, 32K for standard).
- **Thinking options cover Qwen4 and Qwen3.5 only.** Qwen4 gets four levels (关 / 低 / 中 / 高); Qwen3.5 gets a binary 关 / 开 switch (`chat_template_kwargs.enable_thinking`, explicit false when off, `reasoning-budget = 512`). Qwen3-VL's template reported `supports_reasoning_effort=false` and is deliberately not offered options; other models get no selector either. Qwen4's **中** maps to the template's `high` because raw `medium` returns HTTP 400. Reasoning chunks are still parsed if a build emits them.
- **Qwen3.5 thinking verification is limited.** Templates of all four installed Qwen3.5 GGUFs (unsloth 9B/4B, mradermacher Huihui 9B/4B-abliterated) were inspected and all contain `enable_thinking`; live thinking on/off was exercised only on **Qwen3.5-4B official** (b13146, 4096-token test context). The switch is binary — no low/medium/high tiers — and thinking adds latency (9.5 s in the tested on request).
- **Qwen4 low-memory preset is Qwen4-specific and not a guarantee.** It is applied by name/family (`qwen4` in name or family) and was verified with Qwen4-35B-A3B UD-IQ2_XXS on one RTX 4060 Laptop 8 GB / 15.2 GB RAM machine at 4096 context; other hardware or models can behave differently. The runtime must support Qwen4 (b13146; older builds such as b12823 fail with `unknown pre-tokenizer type: 'qwen4'`). The plugin does not auto-download Qwen4 or auto-select a runtime for it. The 30 GB UD-IQ4_XS kit and the attached Strata preset were not run.
- **Qwen3.5 local models are user-installed and not bundled.** The 1.3.0 light smoke — Qwen3.5-9B/4B (unsloth) and Huihui-Qwen3.5-9B/4B-abliterated (mradermacher) all replied `在` at 8K context — is unchanged. 1.3.1 adds the thinking test on Qwen3.5-4B official; standard mode and thinking were not verified for the other three models.
- **Tool calling is model-dependent.** Standard mode sends DSH tools, but small models may ignore or misuse them; Light mode never sends tools.
- **Downloader limits.** Model downloads run one at a time; one attached bundle may run alongside one model download, so at most two transfers run concurrently. Resume depends on the source honouring HTTP Range; large models need free disk in `dataDir`; HF direct connectivity was unstable on the tested network while ModelScope worked (curated downloads fall back automatically; bundle preset URLs are fixed). Direct-link downloads are single-file and cannot pair an `mmproj`; use a repository download or local import for vision models.
- **Attached bundle limits.** The Qwen4 Strata 8GB preset is the only bundle; it is adopted only when its folder already exists at startup, there is no separate Add-bundle button, and it never becomes a model. The plugin does not extract/install/run Strata or load the kit's files; it does not convert/prepare the GGUF trunk/pack. The 1.3.0 UD-IQ2_XXS Qwen4 run used a separately user-installed model, not this kit. The 8 GB VRAM / 32 GB RAM / NVMe / Strata 0.1.74 benchmark is upstream's, not a claim for 15 GB-RAM machines. Qwen4 memory chips are full-load figures, not a minimum requirement, and do not imply the kit runs here. Engine/installer files are unexecuted third-party binaries. See [Attached asset bundles](#attached-asset-bundles).
- **No auto-update / npm release.** 1.3.1 is distributed as a GitHub Release archive and installed locally; update by reinstalling. A pixel-level visual review of the settings page and composer thinking selector was not performed for this release (logic/copy tests cover the former; the selector was not visually inspected).
- **Runtime pin.** The managed runtime is fixed to llama.cpp b13146; compatibility with future router API changes is not guaranteed. Use `runtime.executable` for a custom build.

## Data directory

Unless `dataDir` is set, the plugin stores everything under `$DSH_HOME/local-models` (usually `~/.dsh/local-models`). The directory is outside the plugin package, so reinstalling or upgrading the plugin keeps your models and downloads.

```text
<DSH_HOME>/local-models/
├─ models.json                  # installed-model registry + category order: { version, models, categories }
├─ models/<modelId>/<files>     # managed downloads; one directory per model
├─ downloads/downloads.json     # persisted download queue and task state
├─ downloads/bundles.json       # one-time bundle adoption marker { version: 1, adopted: [...] }
├─ partial/<taskId>/<n>.part    # resumable partial files for model tasks; removed after success/cancel
├─ qwen4-8gb-strata/            # optional attached bundle (download-only; never a model)
│  ├─ engine/…                  # Strata Windows CUDA 13 engine archive + installer (not extracted)
│  └─ models/…                  # UD-IQ4_XS shards, MTP Q8_0 head and mmproj-F16
├─ runtime/llama-b13146/        # installed pinned llama.cpp runtime + .dsh-runtime.json marker
├─ runtime/models.ini           # generated llama-server preset (rebuilt on changes / removed on dispose)
├─ logs/plugin.log              # plugin boot and lifecycle diagnostics
├─ logs/runtime.log             # llama-server router stdout/stderr (rotated at ~4 MiB)
└─ logs/…                       # other logs created as needed
```

- Managed downloads are placed in `models/<modelId>/`; the model's primary file, any shards and any paired `mmproj` are recorded in `models.json` (with `role` and `inputModalities`). A vision model's `sizeBytes` is the total of all its files.
- A model imported from a local path lives wherever you put it. Only its absolute path is recorded; no bytes are copied and **Delete** never removes the original file.
- `downloads/downloads.json` is inside `downloads/`, not at the root of the data directory. A restart parks in-flight tasks as **paused**; pressing **Resume** continues with HTTP Range from the partial file.
- Attached bundle files live under `<dataDir>/qwen4-8gb-strata/`, outside `models/`, and are not recorded in `models.json`. The task is adopted once at startup only when that folder exists; the marker is `downloads/bundles.json`. Completion, cancel and dismiss keep downloaded files (cancel removes only unfinished files). Delete the folder yourself to reclaim the space; the plugin never extracts the engine archive or runs the installer.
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
No. 1.3.1 drives `llama-server` from llama.cpp only (managed, or one you point it at), and uses its router API. In-process inference and other runtimes are not supported. The attached Strata kit is only downloaded, not run through this plugin.

**Which llama-server builds work?**
Any build that supports `--models-preset` and the `/models/load` + `/models/unload` router endpoints. Build b12823 drove the 1.2.x load/chat runs; build b13146 loaded and replied with Qwen4 UD-IQ2_XXS and the Qwen3.5 smoke models in 1.3.0, and drove the Qwen3.5 thinking test in 1.3.1. Qwen4 needs a Qwen4-capable build — b12823 fails with `unknown pre-tokenizer type: 'qwen4'`. An older build without the router API is detected but cannot be used for starting models.

**Why does switching to my local model fail with `MODEL_SWITCH_COMPACTION_FAILED`?**
DSH's `compaction-basic` keeps a 65,536-token headroom by default, which does not fit a small-context local model. The plugin can only write valid per-model `compaction-basic` policies when the profile has a top-level, active `compaction-basic` row that DSH's config editor can address; DSH Desktop 0.3.0-rc.3 embeds compaction inside agent presets, so that bridge is safely skipped there. **Start a new conversation with the local model** (or add manual `modelPolicies` as shown in [Compaction compatibility](#compaction-compatibility)).

**Where are my model files? What happens if I uninstall the plugin?**
Everything is under `$DSH_HOME/local-models` (or `dataDir`); imports stay where you put them, and the optional attached bundle is under `<dataDir>/qwen4-8gb-strata/`. Uninstalling the plugin does not delete this directory.

**Hugging Face search or downloads fail. What can I do?**
Direct access to huggingface.co was unstable on the network this release was tested on, while ModelScope worked. Choose **ModelScope** as the source, or set `hfEndpoint: https://hf-mirror.com` in the `local-models` config (or set `HF_ENDPOINT` when `hfEndpoint` is empty) and restart DSH. The configured origin is used for Hugging Face search, details and download URLs. Curated downloads automatically try the other pinned source when the preferred one fails; set `DSH_LOCAL_MODELS_PREFER_SOURCE=modelscope` to prefer ModelScope first.

**Can I use a vision model (mmproj) or images?**
Yes, for GGUF vision models that llama.cpp supports and that are paired with a compatible `mmproj` projector — for example the curated `SmolVLM-256M-Instruct` or `Qwen2.5-VL-3B-Instruct` (real-image verification so far covers SmolVLM only). Use a repository download (the projector is auto-paired), or **Add model → Import a local file** with both the main model path and the vision-projector path; a direct-link download is single-file and cannot attach a projector. The model then declares `inputModalities: ['text', 'image']` and accepts image attachments in DSH. Video/audio input, image generation or editing, and training are not supported. A missing or mismatched projector fails to load with a diagnostic.

**Do I need to re-download my models after upgrading?**
No. Existing models and their metadata stay valid. A model without a paired `mmproj` simply remains text-only (`inputModalities` defaults to `['text']`). To gain image input, download a vision variant from the catalog or import a local model together with its projector. Upgrading to 1.3.1 does not add or remove any model: existing Qwen3.5 models gain the 关/开 selector with 关 (off) as the default, `showInSelector` defaults to shown, `reasoningDefault` to off, and categories start empty (none are pre-created). A small-context model previously saved as `standard` falls back to `light` on load; an existing `qwen4-8gb-strata/` folder is still adopted once as a separate download task.

**What is the `Qwen4-35B-A3B · Strata 8GB 套件` task? Does it install a model or run Qwen4?**
It is an attached asset-bundle download task, not a model. If `<dataDir>/qwen4-8gb-strata/` already exists at startup, the plugin adopts it once and downloads/verifies the six pinned files of the community wiseaser 8 GB route into that folder (35,580,272,742 bytes). It does not enter `models.json` or the model selector, and the plugin does not extract the Strata engine, run the installer, convert the GGUF trunk/pack or load the kit's files through `llama-server`. The benchmark used 8 GB VRAM + 32 GB RAM + NVMe + Strata 0.1.74; this plugin does not claim the kit runs on 15 GB-RAM machines. (A separately user-installed Qwen4 UD-IQ2_XXS GGUF was run through the normal 1.3.0 runtime path, not from this kit — see [Model organization and Qwen4 thinking](#model-organization-and-qwen4-thinking-130).) See [Attached asset bundles](#attached-asset-bundles).

**Why are there so many publishers for the same model? Which ones are official?**
Model vendors often publish only full-precision weights, while the GGUF files people actually run are converted by third-party teams, conversion organizations, labs and individuals. The library therefore distinguishes the **publisher** (the repository owner) from the **original model vendor** and only marks a result **Official** when the owner is the vendor's recognized official account; everything else is **Third-party**. For `Qwen4-35B-A3B` results from `unsloth`, `ggml-org` or individual accounts, the vendor is Qwen but the badge is Third-party — only `Qwen/...` is official. Among the curated entries only `Qwen/Qwen3-8B-GGUF` and `Qwen/Qwen2.5-0.5B-Instruct-GGUF` are Official. The badge is rule-based and not a quality or security certification; see [How to tell official, third-party and community uploads](#how-to-tell-official-third-party-and-community-uploads).

**Why does the card say “Repo total” / “仓库合计”?**
Online search and detail results report the size of every GGUF file in the repository added together, not the size of one loadable quantization. Since 1.2.2 that number is labelled **Repo total / 仓库合计** with a tooltip and is never compared with your VRAM — so a 932.9 GB ModelScope repository value does not produce a 1 TB or 999 GB warning, and the 315.8 GB figure on another card is not a minimum-VRAM requirement either. Open the repository detail to see per-quantization rows; those row sizes are the ones to compare.

**What does “Min VRAM ~X” / “Min RAM ~X” mean? Is it reliable?**
It is a lower-bound estimate from one loadable variant's file size: `size + max(size × 15%, 768 MiB)` for the weights plus cache/compute headroom. It is compared with your VRAM when the probe reports dedicated VRAM, otherwise with total system RAM. Curated result cards only warn when the recommended-variant estimate exceeds your machine; curated detail headers and every quantization row show the chip, and a row's chip is authoritative for that quantization. Online cards/details show only the repository total and no fit chip. It is not a measurement: context window, KV cache, image tokens, GPU layers and drivers can raise real usage, so a green-ish estimate is not a guarantee. The hint never disables or changes any download or run action.

**What is “Full load ~X” / “全量载入约 X” on Qwen4 rows?**
For Qwen4 ultra-sparse MoE/Engram models (`Qwen4-35B-A3B` and variants), the chip shows the same size-plus-margin calculation but labels it a **full load** estimate rather than a minimum VRAM requirement. Experts and the embedding table can be tiered offloaded to RAM/SSD by engines that support it (the community benchmark is 8 GB VRAM + 32 GB RAM + NVMe + Strata 0.1.74), so the whole model does not have to fit in VRAM at once. Since 1.3.0 the plugin's generated preset does apply a Qwen4-only low-memory placement policy (`n-cpu-moe`, CPU embedding override, lazy mmap loading) — see [Model organization and Qwen4 thinking](#model-organization-and-qwen4-thinking-130) — verified with UD-IQ2_XXS on one 8 GB VRAM / 15.2 GB RAM laptop at 4096 context. A Q4_K_M row of about 31.2 GiB still shows ~35.9 GiB full-load, not “minimum VRAM”; the 30 GB UD-IQ4_XS kit and other 35B variants were not run here, and this is not a claim that any 35B variant runs on 15 GB-RAM machines. Per-quantization numbers come only from the detail rows, not from search cards.

**Why is a gated model not downloadable?**
1.3.1 only downloads public repositories. Accept the license and download the file on the model page, then import the `.gguf` with **Add model → Import a local file**.

**Can I change the context window of an installed model?**
The context window is stored when the model is installed (downloads use `config.contextWindow`, default 8192; imports are clamped to the GGUF header's native context when it is found). Change the config before downloading, or edit the recorded value in `models.json` while DSH is stopped. The UI exposes per-model **mode** (standard only for ≥32K models), display name, category, selector visibility and — for Qwen4 and Qwen3.5 — default thinking effort; a per-model context editor is not part of 1.3.1.

**How do I organize models into categories?**
On the Installed tab open **Manage categories** to create/rename/delete categories (deleting one only unassigns its models). Use the one-click category chips on each card to assign a category; **Organize** edits the display name and, for Qwen4 and Qwen3.5, the default thinking level. Categories are user-created — none are pre-created — and stored in `models.json` in display order. The native selector sorts by that order and shows the category as a badge; untick **Show in model selector** to hide a model there without uninstalling it.

**Why is the Standard button disabled?**
Standard mode sends DSH's complete prompt and tool definitions — a real request was about 24,188 tokens before any conversation — so it requires ≥32K context. For 8K/4K models the button is disabled with `标准模式需 ≥32K 上下文`, the API rejects `setMode: 'standard'` with `STANDARD_MODE_CONTEXT_TOO_SMALL`, and legacy small-context `standard` records fall back to `light`. Use **Light** for those models, or install a model with ≥32K context.

**How do I turn thinking on or change its level?**
Qwen4 models show DSH's native selector with **关 / 低 / 中 / 高**; server mapping is `reasoning_effort` `none` / `low` / `high` / `xhigh` (the template rejects `medium`, so **中** → `high`). Qwen3.5 models show a binary **关 / 开** switch sent as `chat_template_kwargs.enable_thinking` (explicit `false` when off, because b13146's template/server default is on); its thinking budget is capped at 512 tokens so the answer still fits. The card's **Organize** panel sets each model's default (关/开 for Qwen3.5). Other models, including Qwen3-VL, have no options. Qwen4 also needs a Qwen4-capable runtime such as b13146.

**Why can't I select a model I just downloaded?**
Installed models are announced through DSH's `llm/models-updated` event so the selector refreshes automatically. If the selector looks stale, reopen it or restart DSH. Make sure the bundle is enabled on the Plugins page and the `local-models` row is running. Since 1.3.0, also check the card's **Show in model selector** checkbox — a model hidden there stays installed but is omitted from the selector. An attached asset bundle is not a model and will never appear in the selector — only a completed model download or import does.

**Is my model kept loaded forever?**
No. The router is started lazily, `maxLoadedModels` defaults to 1, and **Stop** unloads the model and releases VRAM. The router process itself is released when the plugin is disposed, and stopping/restarting DSH tears down the process tree.

**Where do I report bugs or request features?**
Use the repository's [issue templates](https://github.com/LCCYDWSTW/dsh-local-models/issues/new/choose). Report security problems privately via GitHub Security Advisories; see [SECURITY.md](SECURITY.md).

## Non-affiliation and license

`dsh-local-models` is an independent community project. It is **not affiliated with, endorsed by, or supported by** DeepSeek, Hugging Face, ModelScope, the llama.cpp project, Unsloth, wiseaser, the Strata project, or any model publisher. Names of model families and services are used only to identify them.

- The plugin source is licensed under the **MIT License** — see [LICENSE](LICENSE).
- **No model weights** are distributed in this repository or package. Weights, the llama.cpp runtime and the optional attached bundle files are downloaded from their original sources under their own licenses and terms; see [NOTICE](NOTICE) and the license link shown for each model.
- llama.cpp is MIT-licensed; `fflate` is MIT-licensed. The full original notices for dependencies are in [NOTICE](NOTICE).

If you use this project, you are responsible for complying with the licenses and acceptable-use terms of any model you download and with the terms of the services you use to obtain it.
