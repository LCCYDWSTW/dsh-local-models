# Changelog

All notable changes to `dsh-local-models` are documented here. Versions follow
[Semantic Versioning](https://semver.org/); the release tag is `v<version>`.

## 1.2.0 — 2026-12-19

Clearer model provenance in the library and a minimum-memory hint in the UI.
Installation, the `local-models` provider, vision GGUF support, llama-server
behaviour and the conditional compaction bridge are unchanged.

### Added

- **Source provenance for catalog results** — `CatalogModel` gains `publisher`
  (repository owner/upload account; the UI's 发布者), `modelVendor` (the
  original model brand when identifiable, e.g. `Qwen`) and `publisherKind`
  (`official` only when the publisher is the original vendor's recognized
  account, otherwise `community`). The old `vendor` field is kept for wire
  compatibility only.
- **Built-in vendor registry** (`src/host/catalog/provenance.ts`) — pure,
  offline rules for Qwen, DeepSeek, Meta, Google, Mistral, Microsoft, OpenAI,
  Hugging Face, OpenGVLab, OpenBMB, NVIDIA, IBM, Moonshot AI, Zhipu and
  AllenAI (official handles plus name/repo-id patterns, with guards such as
  `ollama`/`TinyLlama` not counting as Meta). Unknown brands are not guessed:
  online results leave `modelVendor` unset and become `community`.
- **Provenance UI** — the compact Publisher dropdown is kept (no chip wall) and
  now filters by repository owner for every source. Result cards and details
  show a **原厂官方 / Official** or **第三方社区 / Third-party** badge after the
  publisher chip, plus a `原厂：X` / `Vendor: X` chip when the original vendor
  differs from the publisher; a short legend appears under the filter and in
  the detail view. The **Vision** badge remains capability-only (paired
  `mmproj`) and is unrelated to provenance.
- **Installed model cards show provenance too** — `modelView()` derives
  `publisher` / `modelVendor` / `publisherKind` at read time from the recorded
  `source`/`repoId` (curated entries use the vendor as hint) without writing
  these fields back to `models.json`. Local imports and direct-URL downloads
  have no repository provenance and show no source badge. Older installed
  models pick the derived labels up after refresh/reload.
- **Minimum memory estimate** — client-side estimate from the variant file size
  (including a paired `mmproj`):
  `sizeBytes + max(sizeBytes × 0.15, 768 MiB)`. It is compared with dedicated
  VRAM when `hardware.vramBytes > 0`, otherwise total system RAM; `tooLarge`
  means the estimate is strictly greater. Result cards show a warning chip only
  when oversized; the detail header always shows the chip when computable and
  adds a warning sentence when oversized; every quantization row shows the
  chip with a warning style when oversized. Hardware facts are passed from
  `LocalModelsPage` to `CatalogView`/`AddView` → `DetailHeader`/`QuantList`.
- Tests: `tests/provenance.test.ts` (7 tests); new source-classification and
  filter assertions in `tests/catalog-parse.test.ts` / `tests/catalog.test.ts`;
  `tests/client.test.mjs` now has 27 tests.

### Changed

- **Publisher semantics** — curated entries now expose `publisher` = the owner
  of `repoId` (e.g. `Qwen`, `unsloth`, `ggml-org`, `bartowski`) and
  `modelVendor` = the original brand; online results expose the repository
  owner as `publisher` and use the same classifier. The Publisher filter now
  matches the repository owner for every source, while free-text search still
  matches brand/model names. The search request field keeps the legacy name
  `vendor`.
- **Curated provenance** — only 2 of the 10 curated entries are `official`
  (`Qwen/Qwen3-8B-GGUF`, `Qwen/Qwen2.5-0.5B-Instruct-GGUF`); the other 8 are
  `community` (the two `ggml-org` vision entries, four `unsloth` text entries,
  two `bartowski` text entries).
- **UI helpers** — `estimateMinMemoryBytes`, `machineMemoryTarget` and
  `machineMemoryFit` in `src/client/pure.ts`; new locale keys for provenance
  badges/legend and the memory hint.
- **Documentation** — both READMEs now explain official vs. third-party vs.
  community uploads (including the `Qwen4-35B-A3B` search example), the
  minimum-memory formula and its limits; architecture, development, security,
  contribution guide and issue/PR templates are updated.

### Verified

- **Real search classification** — for `Qwen4-35B-A3B`, repositories from
  `unsloth`, `ggml-org`, `strata-engine`, `liu19750505`, `ISTA-DASLab` and
  `ukisai` were classified as `modelVendor: Qwen` with
  `publisherKind: community`; only a `Qwen/...` owner is `official`. Also
  checked: `unsloth/gemma-3-1b-it-GGUF` → Google/community,
  `google/gemma…` → official, `ggml-org/SmolVLM…` → Hugging Face/community,
  `HuggingFaceTB/SmolVLM…` → official. 2 of 10 curated entries are official.
- **Tests** — with all optional real models configured:
  **175/175 pass**. CI default (no test models): **173 pass + 2 skipped**.
  `npm run verify` passed (49 text files scanned, 0 warnings).
- Existing verification claims are unchanged: Windows 11 + RTX 4060 8 GB for
  text/vision, SmolVLM-256M Q8_0 + Q8_0 projector only for real-image
  recognition, Qwen2.5-VL-3B metadata/files only (no hardware image test),
  b12823 for real chat, b13146 install + `--version`, and no macOS/Linux
  end-to-end runs.

### Limitations

- Provenance is a **rule-based hint**, not platform certification,
  endorsement or a quality/security rating. New or unknown original vendors
  are not recognized (`modelVendor` unset, publisher `community`); `community`
  does not mean malicious or low quality. Always verify the repository,
  license and checksums yourself.
- The minimum memory chip is only a **lower bound** derived from file size: it
  ignores the configured context window, KV-cache growth, image tokens, GPU
  layers/backend, drivers and other processes, so real usage can be higher.
  It never disables a download or start. Examples on an 8 GB VRAM machine:
  2.77 GB Qwen2.5-VL-3B → about 3.3 GB; SmolVLM-256M → about 1 GB; the
  38–932.9 GB `Qwen4-35B-A3B` results all trigger the warning. The legacy
  `vendor` field is kept only for wire compatibility.

## 1.1.0 — 2026-12-18

Local vision GGUF support. Installation, the `local-models` provider route,
llama-server behaviour and the conditional compaction bridge are unchanged;
existing models do not need to be downloaded again.

### Added

- **Local vision GGUF models** — a GGUF model paired with a vision projector
  (`mmproj`) can be downloaded or imported, started and used for image
  recognition in a normal DSH conversation. Vision models advertise
  `inputModalities: ['text', 'image']`; the adapter reads retained user images
  through DSH's attachment service (`readImageRequest`, longest side ≤ 1280 px,
  ≤ 1280×1280 pixels, 4 MiB hard / 3 MiB target), converts them to
  `image_url` data URLs and sends them only to the loopback llama-server.
  Text-only models keep the previous placeholder behaviour.
- **Two curated vision models (curated 8 → 10)** — `Qwen2.5-VL-3B-Instruct`
  (recommended Q4_K_M + `mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf`, 2.77 GB
  total) and `SmolVLM-256M-Instruct` (recommended Q8_0 + `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf`,
  ≈266 MiB total), both from `ggml-org`, pinned on Hugging Face and ModelScope
  with matching files, sizes and SHA-256. Vision sizes include the paired
  projector.
- **Vision-aware catalog** — Hugging Face / ModelScope search accepts GGUF
  text and vision repositories (`image-text-to-text`,
  `visual-question-answering`); results and details carry a **Vision** badge
  and image-input description, and quantization rows say when a
  vision projector is included. For each variant one `mmproj` is auto-paired
  (same quant first, then `Q8_0 → F16 → BF16 → other known quants`), recorded
  as `role: 'mmproj'`, listed in the note and counted in the size.
- **Multi-file downloads** — a vision variant's plan includes the paired
  `mmproj`; both files use the existing queue, Range resume, size + SHA-256 +
  `GGUF` header checks and atomic install. `InstalledModel.files` records
  `{role:'model'}` and `{role:'mmproj'}`, `primaryFile` stays the main model,
  and `sizeBytes` is the total.
- **Local import with a projector** — Add model → local import now takes an
  optional vision projector (`mmproj`) absolute path alongside the main
  `.gguf`. Both files are validated (absolute, exists, `.gguf`, GGUF header;
  main must not be a projector, projector name must contain `mmproj` or
  `projector`), recorded by reference without copying, and conflicting main
  models or already-used projectors are rejected (no silent upgrade).
- **Vision UI** — a small **Vision** (视觉) badge on vision catalog results,
  details and installed models; "includes vision projector" hints; an
  optional mmproj path field in Add model. Text-only models get no extra
  badge; no local paths are shown.
- **Optional real vision integration test** (`tests/vision.test.ts`, gated by
  `DSH_LOCAL_MODELS_TEST_VISION_GGUF` and
  `DSH_LOCAL_MODELS_TEST_VISION_MMPROJ`): DSH adapter → attachment reader →
  real llama-server with a paired projector → image answers, using
  `tests/fixtures/vision-red-42.png`.
- Documentation: vision support across both READMEs, architecture, development
  guide, security policy, contribution guide and issue/PR templates.

### Changed

- Curated catalog grew from 8 to 10 entries (eight text + two vision);
  three entries are now under 1 GB at the recommended quantization.
- Contract additions: `CatalogFile.role?`, `CatalogModel.inputModalities?`,
  `InstalledModel.inputModalities?`, `ImportRequest.mmprojPath?`. Older
  `models.json` entries without `inputModalities` remain text-only.
- `mmproj` files are no longer "skipped auxiliary files": they are paired,
  verified and passed to llama-server through the generated `models.ini`
  (`mmproj = …`) when present. MTP / `dflash` and other non-projector
  auxiliary files are still skipped. Direct-link downloads remain
  single-file and cannot attach a projector.
- Tests: **165/165 pass** with all optional real models configured (text
  runtime integration + SmolVLM vision integration). Without test models
  (CI default): **163 passed + 2 skipped**.

### Verified

- Windows 11 x64 + RTX 4060 8 GB laptop, DSH Desktop 0.3.0-rc.3, build
  **b12823**: `SmolVLM-256M-Instruct-Q8_0.gguf` +
  `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf`, loaded through the real preset
  (`mmproj = …`) and `/v1/chat/completions`. A red-background image showing
  **42** was answered "42" and "Red"; plain text still worked. About 393 MiB
  VRAM after load, returning to ~10 MiB after unload (Windows Task Manager).
- `Qwen2.5-VL-3B-Instruct` is metadata/file-pinned on both hubs in the same
  format but was **not** image-tested on real hardware this round.
- Build **b13146** remains install + `--version` verified; macOS/Linux remain
  without real end-to-end runs.

### Limitations

- Vision requires GGUF architectures supported by llama.cpp and a compatible
  paired `mmproj`; the plugin does not validate architecture compatibility up
  front. A missing projector fails file validation, a mismatched projector
  surfaces as a llama-server load diagnostic. One projector is auto-selected
  per variant (no manual picker); a projector cannot be loaded alone.
- Video/audio input, image editing or generation, training and third-party
  runtimes remain out of scope. Vision requests must fit image tokens into the
  context window; VRAM/RAM grows with model + projector + context. Image
  requests need DSH's attachment service (`readImageRequest`); without it,
  image-bearing vision requests fail with a clear `UNSUPPORTED_CONTENT` error.

## 1.0.1 — 2026-12-18

Model library filter and source-clarity update. Installation, the managed
runtime and compaction compatibility are unchanged from 1.0.0.

### Changed

- **Publisher dropdown replaces the vendor chip wall.** The Model library
  filter is now a compact **Publisher** select (中文「发布者」) with an
  **All publishers** /「全部发布者」 default instead of a row of vendor chips.
  It lists only publishers from the current results for the selected source:
  a fresh unfiltered search replaces the old list with the new results'
  publishers (names no longer accumulate across queries), a publisher-filtered
  search keeps the current choices usable, and switching the source clears
  both the publisher filter and its choices. The dropdown appears when the
  current results have more than one publisher or a publisher filter is
  active.
- **Source explanation.** A short hint under the source selector now states
  that *Curated* is the built-in, verified, offline-browsable catalog, while
  *Hugging Face* / *ModelScope* are live searches of public repositories
  whose publisher is the author or organisation that uploaded the repository
  — not necessarily the original model vendor.

### Added

- A client test covering the compact publisher select (not the old chip
  markup), the `发布者` / `Publisher` and `全部发布者` / `All publishers`
  labels, the source hint copy, and the list reset rules.

### Tests

- With `DSH_LOCAL_MODELS_TEST_GGUF` set, the full `npm test` run passes
  **122/122** tests (one more client test than 1.0.0). Without a test GGUF the
  runtime integration test is skipped: CI reports **121 passed + 1 skipped**.

### Unchanged

- Installation from a GitHub Release `.tgz` or local directory, environment
  variables, the `local-models` provider route, llama-server behaviour (build
  b12823 verified for load/chat; build b13146 installed and `--version`
  verified), and the conditional `compaction-basic` compatibility bridge.

## 1.0.0 — 2026-12-18

First public release. Targets DeepSeek Harness 0.3.0-rc.3 on Node.js 22.19+
(CI and the verified build use Node 24), with a Windows 11 x64 + RTX 4060 8 GB
end-to-end verification.

### Added

- **Settings → Local models page** with *Model library*, *Installed* and *Add
  model* tabs: curated discovery, Hugging Face and ModelScope search,
  quantization selection, licence/gated hints, installed-model management,
  download tasks and local import.
- **Native DSH LLM provider (`local-models`)** so installed models appear in
  the composer's model selector and the `/model` popup, with streaming chat,
  reasoning blocks, tool calls and token usage.
- **Curated catalog** — eight pinned GGUF models covering Qwen, DeepSeek,
  Llama, Gemma, Mistral, Phi and gpt-oss, including two under 1 GB at the
  recommended quantization. Each entry locks a commit on both Hugging Face and
  ModelScope (identical file sets, sizes and SHA-256) and falls back to the
  other source automatically.
- **Live discovery** for public Hugging Face and ModelScope repositories,
  including GGUF-only filtering, shard grouping and a recommended variant.
- **Resumable downloads** — persisted single-worker queue, HTTP Range resume
  with `Content-Range` validation, pause/resume/cancel/retry/dismiss, redirects
  followed manually with first-party-only auth, size + SHA-256 + `GGUF` header
  verification, and direct-URL downloads with an optional SHA-256.
- **Managed llama.cpp runtime** — on-demand installation of the pinned official
  llama.cpp **b13146** for Windows x64, Linux x64 and macOS arm64/x64 with
  manifest-pinned URLs, size/SHA-256 verification, path-safe zip/tar.gz
  extraction, staged atomic replacement and CPU fallback; or use an existing
  `llama-server` (build b12823 verified for load/chat; b13146 installed and
  `--version` verified). Existing runtimes are detected from config,
  `DSH_LLAMA_SERVER`, `$DSH_HOME/tools/llama-*`, managed installs and `PATH`.
- **Router lifecycle** — a lazily started `llama-server` router serves every
  installed model; start/stop, first-use loading, preset reload, state polling,
  load diagnostics and full process-tree cleanup on stop/dispose.
- **Light and standard chat modes** — Light sends a short persona and plain
  text without tools; Standard forwards DSH instructions, tool schemas and tool
  traffic. Per-model mode switching is available on the Installed tab.
- **Local import by reference** — register an absolute `.gguf` path without
  copying; deleting the model leaves the original file in place and it can be
  imported again.
- **Conditional compaction compatibility** — best-effort per-model
  `compaction-basic` policies (with a bounded headroom and output cap) are
  written for this provider only when the profile exposes a directly
  addressable, active, top-level `compaction-basic` row. Preset-embedded
  compaction rows (the default DSH Desktop 0.3.0-rc.3 composition) are left
  untouched; switching an existing large conversation to a small-context local
  model may still report `MODEL_SWITCH_COMPACTION_FAILED` — start a new
  conversation for the local model.
- **Chinese and English UI** with light/dark-aware styling built on DSH theme
  tokens, an original icon, and a DSH-native `settings.section` registration.
- **Public repository materials** — English and Chinese READMEs, architecture
  and development guides, contribution guide, security policy, third-party
  notices, CI (Node 24, Ubuntu and Windows), a tag-triggered GitHub Release
  workflow (npm pack + SHA256SUMS, no npm token required), and issue/PR
  templates.
