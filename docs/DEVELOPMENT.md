# Development guide

This guide covers building, testing, manually exercising and releasing `dsh-local-models`. For the module map and data flows see [ARCHITECTURE.md](ARCHITECTURE.md); for contribution rules see [CONTRIBUTING.md](../CONTRIBUTING.md).

## 1. Prerequisites

- **Node.js 24** (CI and the verified build use it). `package.json` accepts `node >= 22.19`, but Node 24 is the supported development toolchain (the test runner relies on modern `node:test` and TypeScript execution through `tsx`).
- **npm** (the repository commits `package-lock.json` and uses `npm ci`).
- **Git**.
- To run the plugin: **DeepSeek Harness 0.3.0-rc.3** (Desktop, or `dsh web`).
- Optional for the runtime integration test: a real `.gguf` file and a usable `llama-server`.
- Optional for live checks: network access to Hugging Face / ModelScope; `gh` for the GitHub Releases manifest check; `HF_TOKEN` / `MODELSCOPE_API_TOKEN` only if you hit rate limits.

No GPU is required for unit tests. Nothing in `npm test` calls the public internet.

## 2. Quick start

```bash
npm ci
npm run build
npm test
npm run verify
```

`npm test` runs a build first and then the whole suite; `npm run verify` must run after a build because it checks the emitted `lib/` artifacts and the release files.

| Script | What it does |
| --- | --- |
| `npm run clean` | Removes `lib/`. |
| `npm run build` | `clean` → `tsc -p tsconfig.json` (Host + shared → `lib/host`, `lib/shared`, `.d.ts`) → `tsdown --config tsdown.config.ts` (browser client → `lib/client.js` + source map). |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit`; checks the Host graph only (the client is built by tsdown/esbuild and is covered by its tests). |
| `npm test` | Build, then `node scripts/run-tests.mjs`. |
| `npm run test:unit` | Run the test runner without rebuilding (use after a build). |
| `npm run build:curated` | Regenerate `src/host/curated-data.ts` from live Hugging Face + ModelScope metadata. |
| `npm run pack` | Build, then `npm pack` (creates `dsh-local-models-<version>.tgz`). |
| `npm run verify` | Release preflight: package manifest/exports, required files, built bundle markers, icon, locale files, and a scan for local paths/secrets in sources and READMEs. |

`lib/` is **tracked on purpose** so a GitHub checkout can be linked or installed without a build step; after changing `src/`, run `npm run build` and commit the refreshed output with your change. `release/` and `*.tgz` are git-ignored. Do not commit `node_modules/`.

## 3. Repository layout

```text
src/
  shared/        contracts.ts (wire/persist types), constants.ts (ids, version, route),
                 reasoning.ts (reasoningFamily, thinking levels, QWEN4_SERVER_EFFORT, QWEN35_THINKING_BUDGET),
                 model-mode.ts (32K standard guard)
  host/          Node-side plugin; entry src/host/index.ts
    catalog/     HF + ModelScope clients, curated accessors, quant parsing, paths, errors
    runtime*     router manager, contract, manifest, installer
    adapter*     DSH LLM adapter, history mapping, SSE parsing
    downloads*   durable download queue + verification (two lanes)
    bundles.ts   pinned attached asset-bundle presets (download-only sidecars)
    store.ts     ModelStore (models.json)
    compaction.ts  compaction-basic policy bridge
  client/        browser settings page (React, bundled by tsdown)
tests/           node:test suites (TypeScript via tsx, plus client.test.mjs)
scripts/         maintenance + smoke + preflight scripts
docs/            this guide, ARCHITECTURE.md
.github/         CI/release workflows and issue/PR templates
cordis.patch.yml Default plugin row (id: local-models)
locale/          en.json / zh.json bundle metadata
```

`src/host/**` and `src/shared/**` are compiled by `tsc` (NodeNext, strict, declarations). `src/client/**` is excluded from `tsconfig.json` and bundled by `tsdown`:

- `lib/client.js` is wrapped in DSH's module loader format
  (`window.__ModuleLoader__.load({ id: "dsh-local-models", factory: (require) => { … return module.exports; } })`);
- React and `react/jsx-runtime` remain external module-table imports; everything else is inlined;
- `npm run verify` asserts the module-loader banner/footer, presence of `apply`/`inject`, and that no DSH client primitive package is imported as a module.

The package `files` list is `lib`, `cordis.patch.yml`, `locale/*.json`, `docs`, `icon.svg`, the two READMEs, `LICENSE`, `NOTICE`, `SECURITY.md` and `CHANGELOG.md`. At install time DSH reads `package.json` (`main`, `exports`, `dsh.bundle.patch`, `dsh.client`) and the `cordis.patch.yml` row.

## 4. Tests

Run everything, or a focused file:

```bash
npm test
node --import tsx --test tests/compaction.test.ts
node --import tsx --test tests/client.test.mjs
npm run typecheck
```

`scripts/run-tests.mjs` finds every `tests/*.test.{ts,mjs,js}` and runs it with `node --import tsx --test --test-concurrency=1`. Tests use loopback HTTP mock servers and `mkdtemp` directories; they must not reach the public internet.

| Suite | Covers |
| --- | --- |
| `tests/adapter.test.ts` | The adapter end to end against a local OpenAI-SSE mock: auth/attribution headers, light/standard request bodies, streaming text/reasoning/tool calls, usage, errors, cancellation, mode switching. |
| `tests/adapter-raw.test.ts` | **33 tests** — pure adapter pieces: SSE parsing, history shaping, chunk translation, usage/error classification, URL joining, metadata reads, pre-load cancellation. 1.3.0 adds `LocalModelsAdapter hides selector-opt-out models, orders categories, labels badges and exposes thinking efforts` (category ordering, hidden-model omission, neutral `badge`, Qwen4 `reasoning` efforts/default, and no fake `reasoning` for Qwen3-VL/plain models). 1.3.1 adds `Qwen3.5 models expose the binary enable_thinking switch as 关/开 efforts` (exactly `[off, high]` labelled 关/开; a saved `high` default is exposed as 开). |
| `tests/catalog-parse.test.ts` | **19 tests** — quant parsing/grouping, projector (`mmproj`) parsing/pairing and preference order, vision `inputModalities`, URL builders, response mappers, source-classification/provenance mapping, generated curated-data sanity (10 entries incl. 2 vision, 2 official, no network). Includes `online size is a repository aggregate; parameter counts never become byte sizes`: HF `gguf.totalFileSize` and ModelScope `file_size` map to `sizeScope: 'repo'`, curated maps to `'model'`, and HF `gguf.total` (a parameter count) never becomes a size. |
| `tests/catalog.test.ts` | `CatalogService` with mock HF/ModelScope servers: search (text + vision pipelines), publisher-owner filtering, provenance fields, detail/tree pagination, projector pairing/role/size, gated errors, retries, cache, curated search and vision plans. |
| `tests/downloads.test.ts` | **18 tests** — `DownloadManager` against local mock servers: URL/repo plans, multi-file plans incl. `role: 'mmproj'`, Range resume, 200 restart, SHA-256/magic checks, pause/resume/cancel/retry/dismiss, persistence across restart, traversal rejection. Also bundle plans: one-time adoption + marker, direct in-place transfer, Range resume, size/SHA-256 verification without GGUF magic, no `ModelStore`/`onModelsChanged`, cancel/dismiss semantics, and the six-file Strata preset pin. |
| `tests/runtime-unit.test.ts` | **17 tests** — runtime units: preset generation, `--version` parsing, candidate priority, router model extraction, load diagnostics, error formatting, hardware parsing/caching, process-tree termination. 1.3.0 adds `Qwen4 presets carry the low-memory Engram and MoE offload policy`: `isQwen4Model()`, the eleven Qwen4 preset lines, `reasoning-budget = -1` for Qwen4 and `0` for Qwen3/Qwen3-VL. 1.3.1 extends that test with Qwen3.5's `reasoning-budget = 512` and asserts the Qwen4 low-memory policy does not leak to Qwen3.5 (no new test count). |
| `tests/runtime-installer.test.ts` | Offline installer tests with tiny synthetic zip/tar.gz archives: manifest pinning and ordering, install/reuse, concurrent installs, progress, fallbacks, checksum/size rejection, archive traversal/symlink rejection, host allow-list, cancellation, platform support. |
| `tests/runtime.test.ts` | Real `llama-server` text integration: load → chat → unload, concurrency, cancel, failure diagnosis, dispose. **Skipped** when no test GGUF is found (or no runtime can be detected). |
| `tests/vision.test.ts` | Opt-in real **vision** integration: DSH image message → attachment reader → `image_url` → managed router with a paired `mmproj` → answers “42” and “Red” for the red-42 fixture; checks modalities, request-image budgets, state and unload. **Skipped** unless both vision env variables are set. |
| `tests/compaction.test.ts` | Compaction policy maths, merge preservation, sync behaviour with a config editor stub, best-effort failure handling, and that preset-embedded rows without a live fiber are left untouched (8 tests). |
| `tests/history.test.ts` | **15 tests** — vision request shaping: `supportsImageInput` / modalities, `IMAGE_REQUEST_LIMITS` and proportional targets, retained image collection, `readImageRequest` calls, data-URL conversion, placeholder degradation and attachment errors. 1.3.0 adds `reasoningRequestFields maps the four DSH Qwen4 tiers to template-safe server levels` (`none`/`low`/`high`/`xhigh`, medium→high, legacy default none, no field for Qwen3-VL/plain models). 1.3.1 adds `reasoningRequestFields uses the Qwen3.5 binary chat_template_kwargs.enable_thinking switch` (on → `true`; off/undefined/unsupported tier → explicit `false`; saved `high` default → `true`; Qwen3-VL → `{}`). |
| `tests/import.test.ts` | Local import with/without `mmprojPath`: path/naming/header validation, no copy, recorded roles and `inputModalities`, duplicate main/projector conflicts (no silent upgrade), native-context clamping. |
| `tests/store.test.ts` | **5 tests** — store record normalization (`inputModalities` defaults/validation for older records, file roles, update/removal) plus two 1.3.0 tests: `custom categories and model display metadata persist through rename, delete and reload` (category order, rename moves models, delete unassigns, reload/loadSync round-trip) and `standard chat mode is only allowed for 32K+ models and legacy small-context picks hydrate to light` (add-time normalization, 32768 boundary, legacy file hydration). |
| `tests/provenance.test.ts` | Publisher/model-vendor classification rules (7 tests): official handles, vendor inference and aliases, unknown brands stay `community`, curated hint semantics, guarded names (`ollama`, `TinyLlama`, …), `publisherFromRepoId`. |
| `tests/client.test.mjs` | **28 tests**: client pure helpers (including the minimum-memory estimate/fit and `isRepoAggregateSize`/`isOffloadMoEModel`), dictionary completeness, key copy, publisher dropdown/source-hint wiring, provenance badges/legend, memory-chip/scope wiring, vision badge/import-field wiring and bundle-related checks (plain Node test). Includes `repository totals never drive fit warnings; Qwen4 Engram hints use full-load wording`: aggregate totals are excluded from `ResultCard`/`DetailHeader` fit, aggregate chips use the Repo total label, `QuantList` gets `offloadHint` from both views and defaults to `false`, and Engram rows use the full-load chips without warning styling. |

### Runtime integration test

`tests/runtime.test.ts` reads a GGUF path from `DSH_LOCAL_MODELS_TEST_GGUF`, falling back to `DSH_TEST_GGUF`. There is no hard-coded machine path: when neither variable points at an existing file larger than 1 MiB, the test is skipped with a message (it does not fail). A usable `llama-server` must be detectable (or configured via the runtime environment) for the test to pass. The test creates its own temporary data directory, so it never touches your real `local-models` data. A real run takes roughly 40–60 seconds.

### Vision integration test

`tests/vision.test.ts` is opt-in and skipped unless both variables point at real files (≥ 1 KiB):

- `DSH_LOCAL_MODELS_TEST_VISION_GGUF` — a vision GGUF, e.g. `SmolVLM-256M-Instruct-Q8_0.gguf`;
- `DSH_LOCAL_MODELS_TEST_VISION_MMPROJ` — its paired projector, e.g. `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf`.

It uses the committed fixture `tests/fixtures/vision-red-42.png` (red background, number 42), runs the real `LocalModelsAdapter` → attachment reader → managed `llama-server` router → `/v1/chat/completions`, and asserts the modalities, image budgets and answers. It skips when no runtime is detected. The release-machine vision verification used these two SmolVLM Q8_0 files on build b12823 (about 393 MiB VRAM after load; back to ~10 MiB after unload); Qwen2.5-VL-3B has only pinned metadata/files so far.

```powershell
$env:DSH_LOCAL_MODELS_TEST_GGUF = 'D:\models\Qwen3-1.7B-Q4_K_M.gguf'
npm run test:unit
```

```powershell
$env:DSH_LOCAL_MODELS_TEST_VISION_GGUF = 'D:\models\SmolVLM-256M-Instruct-Q8_0.gguf'
$env:DSH_LOCAL_MODELS_TEST_VISION_MMPROJ = 'D:\models\mmproj-SmolVLM-256M-Instruct-Q8_0.gguf'
npm run test:unit
```

The suite has **186 test cases** (179 in 1.2.2, plus 5 in 1.3.0 and 2 in 1.3.1). On the release machine's Windows run with no test GGUF environment set, the suite passed **184 tests with 2 skipped — 184 passed + 2 skipped, 0 failed**. Both skipped tests are the opt-in real-runtime integration tests (`tests/runtime.test.ts` and `tests/vision.test.ts`); a fully populated 186/186 run is not claimed. The 1.3.0 additions are one adapter test (`adapter-raw` 32), one effort-mapping test (`history` 14), the Qwen4 preset test (`runtime-unit` 17) and two store tests (`store` 5). 1.3.1 adds one adapter test (`adapter-raw` 33) and one effort-mapping test (`history` 15), and extends the preset test for Qwen3.5's `reasoning-budget = 512` (`runtime-unit` stays 17). `client.test.mjs` remains 28, and its dictionary-completeness checks cover the new locale keys. No pixel-level visual review of the new UI or the composer thinking selector was performed (the selector was not visually inspected).

To reproduce locally: set `DSH_LOCAL_MODELS_TEST_GGUF` (and a usable `llama-server`) for the text integration, or leave it unset for the CI-equivalent run (both real-runtime tests then skip); a fully populated 186-test run additionally needs the two `DSH_LOCAL_MODELS_TEST_VISION_*` variables shown above. There are no new environment variables in 1.3.0 or 1.3.1. The new tests use only loopback mock servers and temporary directories — the real Qwen4 / Qwen3.5 models and the 35.58 GB Strata kit are never downloaded by `npm test`. Real-model checks in 1.3.0–1.3.1 (Qwen4 UD-IQ2_XXS and Qwen3.5 smoke with b13146; the Qwen3.5-4B thinking test at 4096-token test context) were manual, not part of the suite.

### Standard-mode guard and Qwen4 testing caveats

- The 32K guard comes from a real DSH standard-mode request of about 24,188 tokens (full prompt + tools) on an 8K-context Qwen3-VL failing with `CONTEXT_WINDOW_EXCEEDED`. `MIN_STANDARD_MODE_CONTEXT` / `canUseStandardMode()` live in `src/shared/model-mode.ts`; `tests/store.test.ts` covers add-time normalization and legacy hydration. The API `setMode` rejection (`STANDARD_MODE_CONTEXT_TOO_SMALL`) and the disabled UI button with `installed.mode.standardNeedsContext` / `installed.mode.standardUnavailable` are wired in `src/host/api.ts` / `InstalledView.tsx`; update both dictionaries and the guard together.
- Qwen4 and Qwen3.5 thinking tests are unit-level (`tests/history.test.ts`, `tests/adapter-raw.test.ts`, `tests/runtime-unit.test.ts`); they do **not** prove a particular `llama-server` build accepts the mapped fields. That was checked manually against b13146: Qwen4 raw `medium` → HTTP 400, `none`/`low`/`high` behave as documented; Qwen3.5 `chat_template_kwargs.enable_thinking` was live-tested on **Qwen3.5-4B official** only (b13146, **4096-token test context**, `mmproj`, `reasoning-budget = 512`: on → reasoning + complete answer; off → direct answer). All four locally installed Qwen3.5 GGUF templates were inspected and contain `enable_thinking` but no `reasoning_effort` / `supports_reasoning_effort`; the other three models were not live-tested with thinking. Qwen3-VL's template reported `supports_reasoning_effort=false`, which is why it is excluded. The Qwen4 low-memory preset is a fixed option list with a unit test; it is not a hardware guarantee.
- The 30 GB UD-IQ4_XS / Strata kit remains download-only and was not run. The UD-IQ2_XXS Qwen4 run used a separately installed model; the runtime must support Qwen4 (b12823 fails with `unknown pre-tokenizer type: 'qwen4'`).

### Attached bundle tests and manual adoption check

Both bundle tests are in `tests/downloads.test.ts` and are always run (no optional model required):

- `asset bundle: adopts an existing folder once, resumes and verifies in place, never installs a model` — builds a temporary `dataDir` with an existing bundle folder (one complete 48 KiB non-GGUF engine file and one half-written model file), starts a local mock CDN and calls `DownloadManager.init()` with a test preset. It asserts adoption as one task, the complete file being skipped, the partial file resuming with `Range`, exact size/SHA-256 verification without requiring GGUF magic, no `ModelStore` entry and no `models/<id>/` directory, no `onModelsChanged` call, the completed plan dropped from `downloads.json`, and `downloads/bundles.json` recording the adopted id. It then dismisses the task, restarts the manager and checks the files are kept and the task is not adopted again.
- `Strata Qwen4 bundle preset: six pinned files, safe relative paths and upstream checksums` — asserts the six pinned paths (engine archive, installer, MTP head, `mmproj-F16`, both `UD-IQ4_XS` shards), safe relative paths, 64-hex SHA-256, HTTPS URLs, positive sizes, and the 35,580,272,742-byte total.

To exercise adoption manually on a **throwaway** `dataDir` (not your real one): with DSH stopped, create `<dataDir>/qwen4-8gb-strata/` or place an earlier partial kit there, then start DSH. Check for `已接入附加下载任务：Qwen4-35B-A3B · Strata 8GB 套件（6 个文件）` in `logs/plugin.log`, a normal task in `/state` and the Installed tab, the adopted id in `downloads/bundles.json`, and `plan.kind = 'bundle'` in `downloads/downloads.json`. A fresh `dataDir` with no such folder must show no extra task, and `models.json` must stay unchanged with no `models/qwen4-35b-a3b-strata-8gb/` directory. This path can download up to 35.58 GB, so it is not part of `npm test`; use the mock tests for routine checks. To repeat the adoption test, remove the id from the test data directory's `downloads/bundles.json` marker. The engine archive is never extracted or executed by the plugin; a separately extracted `engine/strata-engine-0.1.84-cuda13/` is not part of the six files.

## 5. Manual testing in DSH

1. Build: `npm run build`.
2. Install the plugin in one of these ways:
   - **Plugins → Add plugin** with the absolute path of this checkout as the spec (records a `link:` dependency — the development install), or
   - install a packed `.tgz` (`npm run pack`), or
   - for a `dsh web` profile: `dsh plugin --profile web add "<absolute path>"`.
   Enable the bundle and follow any restart prompt. Rebuilding `lib/` while DSH is running is not guaranteed to reload either half; restart DSH after rebuilding to test a new build.
3. Open **Settings → Local models**.
4. Useful paths for debugging:
   - `<DSH_HOME>/profiles/<profile>/cordis.patch.yml` — profile config (override the `local-models` row here);
   - `<dataDir>/logs/plugin.log` — boot breadcrumbs (`apply start`, runtime detection, API registration, compaction sync);
   - `<dataDir>/logs/runtime.log` — the `llama-server` router log (model load failures, OOM, …);
   - `<dataDir>/models.json`, `<dataDir>/downloads/downloads.json` — persisted state to inspect while the app is stopped.
5. If the settings section does not appear, confirm the Plugins page shows `dsh-local-models` enabled, the `local-models` row is active, and the browser console/DSH Host log has no module-loader error.

For repeated iteration on the Host side you can drive the same API directly, for example `GET http://127.0.0.1:<dsh-web-port>/dsh-local-models/api/state` with DSH's session credentials; the route requires DSH's normal authentication (`auth: 'required'`).

## 6. Common changes

### Configuration fields

1. Add the field and description in `src/host/config.ts` (`ConfigSchema`, interface, defaults, `resolveConfig` clamping).
2. Mirror the default in `cordis.patch.yml` (and in the docs' configuration table, both READMEs).
3. Thread it to the consumer (runtime args, adapter options, store defaults, …).
4. Add tests (config parsing/clamping, and the consumer).
5. Update `docs/ARCHITECTURE.md` if the field changes behaviour or data layout.

Remember: `contextWindow`, `maxTokens` and `defaultMode` are read when a model is installed; changing them later does not rewrite existing `models.json` records.

### Refreshing the curated catalog

`src/host/curated-data.ts` is generated; **do not edit it by hand**. Seeds live in `scripts/build-curated.mjs` (`SEEDS`).

```bash
npm run build:curated            # all seeds; needs network access to both hubs
node scripts/build-curated.mjs --only Qwen/Qwen3-8B-GGUF
HF_ENDPOINT=https://hf-mirror.com npm run build:curated
```

The script pins the current commit on both Hugging Face and ModelScope, collects every `.gguf` file with size and SHA-256 (including `mmproj` projectors), and requires the two hubs to agree on the file set before writing the file. Vision seeds (e.g. the `ggml-org` SmolVLM and Qwen2.5-VL entries) additionally need their projector files pinned; the quant grouping then pairs one projector per variant and counts it in the size. Tokens (if set) are sent only to the matching origin. After regenerating: inspect the diff (`CURATED_GENERATED_AT`, revisions, sizes, licenses, projector pairing), run `node --import tsx --test tests/catalog-parse.test.ts tests/catalog.test.ts`, and update the catalog table in both READMEs if entries or sizes changed. The generated file is shipped inside the package, so a refresh is a normal code change.

Live smoke test (optional, talks to real hubs and is **not** part of `npm test`):

```bash
npx tsx scripts/smoke-catalog.mjs
npx tsx scripts/smoke-catalog.mjs --skip-hf          # ModelScope only
npx tsx scripts/smoke-catalog.mjs --download-small --prefer=modelscope
```

### Updating the pinned llama.cpp runtime

The pin lives in `src/host/runtime-manifest.ts` (`RUNTIME_RELEASE_TAG`, `RUNTIME_RELEASE_PUBLISHED_AT`, `ASSET_SPECS`). To move to a newer official release:

1. Read the GitHub release and its assets (e.g. `gh api repos/ggml-org/llama.cpp/releases/tags/<tag>`); pick the Windows x64 Vulkan/CPU, Linux x64 Vulkan/CPU and macOS arm64/x64 assets.
2. Update the tag, published time and each asset's file name, asset id, size, SHA-256, backend, archive type, executable and wrapper directory. The file-name pattern and asset-id/label expectations are enforced by `validateRuntimeManifest()`.
3. Update the bundled tests (`tests/runtime-installer.test.ts` has a few assertions on the pinned tag/marker) and the docs that mention the build (READMEs, SECURITY.md, NOTICE).
4. Verify the pin offline, then live, then optionally install and run it:
   ```bash
   node scripts/verify-runtime-manifest.mjs
   node scripts/verify-runtime-manifest.mjs --live
   node scripts/verify-runtime-manifest.mjs --install --backend=cpu --run
   node scripts/verify-runtime-manifest.mjs --install --run --keep --dir=<path>
   ```
   `--live` compares the manifest with the GitHub Releases API (falling back to the authenticated `gh` CLI); `--install` downloads the asset into a temporary directory and runs the real installer; `--run` executes `llama-server --version`. Use `--force` to reinstall a present copy.

### Downloads, catalog and runtime internals

- Download plan shape and source fallback: `src/host/catalog.ts` (`downloadPlan`, `resolveFileRequest`, `CatalogDownloadPlan` in `catalog/types.ts`), consumed by `src/host/downloads.ts`. A repo plan's `files` may contain a `role: 'mmproj'` file that downloads/verifies/installs like any other file. Always add a local mock-server test; never make a default test depend on the network.
- Hugging Face origin: `Config.hfEndpoint` (default `''`; `resolveConfig` falls back to `HF_ENDPOINT`) is passed from `index.ts` to `CatalogService`, which defaults to `https://huggingface.co`. It is used for live HF search/detail/tree/page/download URLs and the HF auth origin; curated pinned sources are not rewritten. When documenting a mirror, use the public example `https://hf-mirror.com` — never a personal profile path or token.
- Attached asset bundles: presets live only in `src/host/bundles.ts` (`BUNDLE_PRESETS`, currently `STRATA_QWEN4_BUNDLE`). Each file must pin a safe relative path, positive byte size, 64-hex SHA-256 and a credential-free `https` URL; `id`/`taskId`/`modelId` are stable and `targetDir` must stay outside `models/`, `partial/`, `downloads/`, `logs/` and `runtime/`. `DownloadManager` adopts an existing preset folder once at init (`downloads/bundles.json` marker), validates restored bundle plans in `validateStoredPlan()`, streams bytes directly to the target paths, verifies size + SHA-256 without GGUF magic, and never calls `ModelStore`, `onModelsChanged`, the runtime installer or any extractor. The downloader runs one model lane + one bundle lane (at most 2 transfers). When changing a preset, update the pin test in `tests/downloads.test.ts`, both READMEs, CHANGELOG and NOTICE; never add unpinned URLs, credentials, or code that extracts/runs the acquired archive or installer. To repeat adoption on a test data dir, remove the preset id from `downloads/bundles.json`.
- Vision pairing: `groupQuantVariants()` / `chooseProjectorForVariant()` in `src/host/catalog/quant.ts` (same quant first, then `Q8_0 → F16 → BF16 → other`, one projector per variant, included in `sizeBytes`); `inputModalitiesForVariants()` drives the catalog's `inputModalities`; the curated data must keep projector files pinned on both hubs.
- Local vision import: `src/host/import.ts` (`mmprojPath`, projector-name and conflict rules, no copy); `tests/import.test.ts` and `tests/store.test.ts` cover it.
- Image input: `src/host/history.ts` (`IMAGE_REQUEST_LIMITS`, `prepareImageUrls`, `readImageRequest`, `image_url` data URLs, placeholder degradation, `UNSUPPORTED_CONTENT` errors), `src/host/adapter.ts` (`resolveAttachments`), and optional `attachments` service injection in `src/host/index.ts`. `tests/history.test.ts` and `tests/vision.test.ts` cover the non-network and real paths.
- Runtime vision: `buildModelsPreset()` writes `mmproj = <path>` for models with a projector file; `ensureModelLoaded()` checks the projector exists and surfaces llama-server load diagnostics when the projector is missing or mismatched.
- Provenance: `src/host/catalog/provenance.ts` (`VENDOR_RULES`, `classifyProvenance`, `resolveVendorHint`, `publisherFromRepoId`); HF/ModelScope mappers and curated entries attach `publisher`/`modelVendor`/`publisherKind`; `modelView()` derives the same fields for installed cards without persisting them. `query` may match brand names, while the legacy `vendor` search field matches the repository owner. Add a rule/test when a new vendor registry entry is needed, and never turn a rule into a claim of platform certification. `tests/provenance.test.ts`, `catalog-parse`/`catalog` and `client.test.mjs` cover it.
- Size scope and memory hint: `estimateMinMemoryBytes`, `machineMemoryTarget`, `machineMemoryFit`, `isRepoAggregateSize` and `isOffloadMoEModel` in `src/client/pure.ts` (15% / 768 MiB floor; VRAM when reported, else total RAM). `CatalogModel.sizeScope: 'model' | 'repo'` is set by the mappers (`curatedModel` → `'model'`; HF `gguf.totalFileSize` and ModelScope `file_size` → `'repo'`; HF `gguf.total` is a parameter count, never bytes). `ResultCard`/`DetailHeader` compute no fit for aggregates or Engram/offload models and label aggregates Repo total; `QuantList` always fits each `variant.sizeBytes` and shows informational Full-load wording when `offloadHint` is true. `LocalModelsPage` passes `state.hardware` to `CatalogView`/`AddView` → result cards, `DetailHeader` and `QuantList`; both views pass `offloadHint`. It is advisory only: never disable actions or gate downloads/runs, and never feed a repository aggregate into the formula. Keep the copy/labels in both dictionaries (`catalog.detail.repoSize*`, `catalog.fit.fullLoad*`, `catalog.fit.offloadHint`) and the caveats in the READMEs accurate if the formula or scope rules change.
- Runtime launch args/preset: `src/host/runtime.ts` (`buildModelsPreset`, `startRouterInternal`). Behaviour that depends on router responses should be covered by `tests/runtime-unit.test.ts` or the integration test.
- Model organization: `ModelStore` owns `category` / `showInSelector` / `reasoningDefault` and the top-level `categories` array; validation (display names 1–80, category labels 1–32, reserved names, duplicate checks, existing-category checks) lives in `api.ts` (`parseDisplayName`, `parseCategoryLabel`, `parseModelUpdate`, `parseCategoryAction`). `LocalModelsAdapter.listModels()` consumes `listCategories()` for sorting/badges; `resolveModel()` still resolves hidden models. Update both READMEs, `tests/store.test.ts`, `tests/adapter-raw.test.ts` and the locale dictionaries together.
- Thinking effort: `src/shared/reasoning.ts` (`reasoningFamily`, `supportsReasoning`, `reasoningLevelsFor`, `reasoningEffortName`, `isToggleReasoningModel`, `QWEN4_SERVER_EFFORT`, `QWEN35_THINKING_BUDGET`); `resolveModel().reasoning`, `api.ts` `reasoningLevelsFor(...).includes(...)` validation, `history.reasoningRequestFields()` and the per-model `reasoning-budget` in `buildModelsPreset()` must agree. Qwen4 keeps four efforts + `reasoning_effort`; Qwen3.5 exposes two (`off`/`high` as 关/开) and uses `chat_template_kwargs.enable_thinking` with explicit `false` off and `reasoning-budget = 512`. Do not add effort options for a family whose template has not been verified; `medium` is mapped to `high` only for Qwen4.
- Standard-mode guard: `MIN_STANDARD_MODE_CONTEXT` / `canUseStandardMode()` in `src/shared/model-mode.ts` feed the store hydration (`hydrateModel`), `api.ts` `setMode` rejection and the `InstalledView` disable note. Keep the 32K threshold, the UI copy and both READMEs consistent; never offer standard mode to small-context models.
- Runtime installer: pinned manifest + allow-listed hosts + safe extraction. New archive types/paths need traversal and symlink tests.
- Compaction bridge: `src/host/compaction.ts`; `syncCompactionPolicies` is called from `index.ts` on model-set changes and from the `GET /state` read hook (`onStateRead`), never from the startup transaction. It may only edit a **top-level, live** `compaction-basic` row (`entry.fiber !== undefined`); DSH Desktop 0.3.0-rc.3 embeds compaction in agent presets (nested entries have no live fiber) and is intentionally left untouched. Keep it best-effort and never let a config-edit failure break model operations. If you change the eligibility rules or formulas, update both READMEs and the tests in `tests/compaction.test.ts`.
- Client: `src/client/locales.ts` has both dictionaries; any new key must be added to both (the client test enforces coverage). Use only the `--dsw-alias-*` tokens in `styles.ts`; do not import DSH client primitives.

## 7. CI and release

### CI (`.github/workflows/ci.yml`)

Triggers on pushes to `main`, on pull requests, and on manual dispatch. It runs Node 24 on `ubuntu-latest` and `windows-latest` (fail-fast disabled):

`npm ci` → `npm run build` → `npm test` → `npm run verify`

No secrets are needed. Tests are offline; the text and vision runtime integration tests are skipped because no test GGUFs/projectors are present on the runners, so CI is expected to report **184 passed + 2 skipped** out of **186 test cases** (the 1.3.1 release machine reported the same 184/2 with no test GGUF env; a fully populated local run needs optional real models/fixtures and is not claimed). The Qwen4/Qwen3.5 preset, category/store, reasoning-mapping and adapter tests run in CI with tiny mock files; no network or GPU is required.

### Release (`.github/workflows/release.yml`)

The release is driven by a version tag. There is **no npm publish step and no npm token** — the deliverable is the packed `.tgz` attached to a GitHub Release.

1. Bump the version in all four files:
   - `package.json` → `version`;
   - `package-lock.json` → the root package `version` (refresh together with `package.json`: e.g. `npm install --package-lock-only`, or `npm version <x.y.z> --no-git-tag-version`, which updates both);
   - `src/shared/constants.ts` → `PLUGIN_VERSION` (the version shown on the page and in `/state`);
   - `CHANGELOG.md` → add a new dated section at the top (keep the existing style: `Added` / `Changed` / `Fixed`), and write `release/RELEASE_NOTES-<version>.md`.
   Update the README install filenames if the version is mentioned there, and any pinned notes in docs.
2. Run locally: `npm ci`, `npm test`, `npm run verify`.
3. Commit the release, then create and push a tag matching the package version with a leading `v`:
   ```bash
   git tag v1.3.1
   git push origin main
   git push origin v1.3.1
   ```
4. The workflow (permissions `contents: write`) checks that the tag equals `package.json`'s version (fails before building on a mismatch), runs `npm ci`, `npm run build`, `npm test`, `npm run verify`, runs `npm pack`, writes `SHA256SUMS.txt`, and attaches both files to the GitHub Release for that tag. The built-in `GITHUB_TOKEN` is used through `GH_TOKEN`; no repository secrets are required.
5. Re-running the workflow for the same tag uploads the assets again (the workflow creates the release if missing and uploads with `--clobber` otherwise).
6. Check the release page: `dsh-local-models-<version>.tgz`, `SHA256SUMS.txt`, and generated release notes. Test the install once from the release archive (see README → Installation).

Do **not** commit tarballs, local data directories, logs or credentials. `lib/` is tracked intentionally: commit the freshly rebuilt output together with source changes, and never commit a stale or partial `lib/`. The release artifact is produced by CI from the tagged commit (same tracked `lib/`).

## 8. Before you open a pull request

- `npm run build`, `npm test`, `npm run verify` all pass locally.
- New behaviour has tests; bug fixes have a regression test.
- Both README languages and `docs/` are updated if user-visible behaviour or config changes.
- `CHANGELOG.md` has an entry under `Unreleased` (or the next version) for user-visible changes.
- `git diff --check` is clean; no secrets, local paths (`C:\Users\…`), tokens, model weights, runtime binaries or `node_modules` are included, and the tracked `lib/` matches the current `src/`.
- Read [CONTRIBUTING.md](../CONTRIBUTING.md) for scope, commit and issue conventions.
