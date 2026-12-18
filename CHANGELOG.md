# Changelog

All notable changes to `dsh-local-models` are documented here. Versions follow
[Semantic Versioning](https://semver.org/); the release tag is `v<version>`.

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
